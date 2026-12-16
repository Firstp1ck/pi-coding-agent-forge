import { EventEmitter } from "node:events";
import { watch as watchDirectory } from "node:fs";
import { lstat as lstatPath, readdir as readdirPath } from "node:fs/promises";
import path from "node:path";

const poolsByWatch = new WeakMap();

export const LINUX_WATCH_DEFAULT_MAX_PER_ROOT = 1_024;
export const LINUX_WATCH_DEFAULT_MAX_TOTAL = 8_192;
const LINUX_WATCH_SCAN_BATCH_SIZE = 16;
const LINUX_WATCH_CONCURRENT_STAT_LIMIT = 64;
const LINUX_WATCH_PENDING_CHECK_QUEUE_LIMIT = 2_048;

// High-churn, dependency, cache, and home-profile trees that inflate Linux
// inotify watch counts without representing user workspace edits.
const LINUX_WATCH_EXCLUDED_DIRS = new Set([
  "node_modules",
  ".cache",
  ".npm",
  ".pnpm-store",
  ".yarn",
  ".bun",
  ".cargo",
  ".rustup",
  ".gradle",
  ".venv",
  "venv",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
  ".tox",
  ".next",
  ".nuxt",
  ".turbo",
  ".parcel-cache",
  ".svelte-kit",
  ".nyc_output",
  "coverage",
  "test-results",
  "playwright-report",
  "target",
  ".local",
  ".mozilla",
  ".chromium",
  ".steam",
  ".wine",
  ".var",
  "Trash",
  ".Trash-1000",
  "lost+found",
]);

// Git updates always touch HEAD, index, refs, or packed-refs; watching the 256
// object fan-out directories or logs wastes watches without adding signal.
const LINUX_WATCH_EXCLUDED_GIT_SUBDIRS = new Set([
  "objects",
  "logs",
  "hooks",
  "rr-cache",
]);

function shouldExcludeLinuxSubdir(parentDir, name, { insideGitMetadata = false } = {}) {
  if (!name || name === "." || name === ".." || name.includes("/") || name.includes("\\")) return true;
  if (path.basename(parentDir) === ".git") return LINUX_WATCH_EXCLUDED_GIT_SUBDIRS.has(name);
  if (insideGitMetadata) return false;
  return LINUX_WATCH_EXCLUDED_DIRS.has(name);
}

function hasSameInode(entry, stats) {
  if (entry.ino === null || entry.ino === undefined || stats?.ino === null || stats?.ino === undefined) {
    return false;
  }
  return entry.ino === stats.ino && entry.dev === stats.dev;
}

/**
 * Non-blocking, bounded recursive watcher for Linux.
 *
 * Node's native `fs.watch(root, { recursive: true })` on Linux walks the entire
 * directory tree synchronously on the main event loop thread and registers an
 * inotify watch on every subdirectory (including `node_modules`, `.git/objects`,
 * and `~/.cache`), freezing the server for seconds and exhausting kernel
 * `max_user_watches` (`ENOSPC`) on large trees such as `$HOME`.
 *
 * This watcher enforces shared budget admission on the root watch, attaches
 * `root` immediately (one non-recursive watch), discovers and watches the
 * `.git` metadata subtree before general workspace directories, reconciles
 * deleted/replaced directory inodes on `rename`, and bounds dynamic bursts with
 * a coalesced parent-rescan fallback.
 */
export function createBoundedLinuxRecursiveWatcher(root, options, listener, {
  watchImpl = watchDirectory,
  readdirImpl = readdirPath,
  lstatImpl = lstatPath,
  maxWatchesPerRoot = LINUX_WATCH_DEFAULT_MAX_PER_ROOT,
  budget = { active: 0, maxTotal: LINUX_WATCH_DEFAULT_MAX_TOTAL },
  reclaimWatch = null,
  concurrentStatLimit = LINUX_WATCH_CONCURRENT_STAT_LIMIT,
  pendingCheckQueueLimit = LINUX_WATCH_PENDING_CHECK_QUEUE_LIMIT,
} = {}) {
  const persistent = options?.persistent !== false;
  const encoding = options?.encoding;
  const watchOptions = encoding ? { encoding, recursive: false, persistent } : { recursive: false, persistent };
  const handle = new EventEmitter();
  const dirWatchers = new Map();
  const rootGitDir = path.join(root, ".git");
  const rootGitPrefix = `${rootGitDir}${path.sep}`;
  const statConcurrency = Math.max(1, Number(concurrentStatLimit) || LINUX_WATCH_CONCURRENT_STAT_LIMIT);
  const checkQueueCap = Math.max(1, Number(pendingCheckQueueLimit) || LINUX_WATCH_PENDING_CHECK_QUEUE_LIMIT);
  const maxQueuedNormalDirs = Math.max(256, maxWatchesPerRoot * 4);

  const priorityDirsToAttach = [];
  const priorityScanQueue = [];
  const normalDirsToAttach = [];
  const normalScanQueue = [];
  const pendingCheckQueue = new Set();
  const inFlightStatChecks = new Set();
  const recheckAfterFlight = new Set();
  const rescanParents = new Set();

  let closed = false;
  let enospcHit = false;
  let draining = false;
  let rescanningParents = false;
  let rootScanned = false;
  let initialGitDiscoveryDone = false;
  let startTimer = null;
  let rescanTimer = null;

  function isRootGitPath(dirPath) {
    return dirPath === rootGitDir || dirPath.startsWith(rootGitPrefix);
  }

  function hasPendingGitPriorityWork() {
    return !initialGitDiscoveryDone || priorityDirsToAttach.length > 0 || priorityScanQueue.length > 0;
  }

  function canWatchMoreSubdirs() {
    return !closed && !enospcHit && dirWatchers.size < maxWatchesPerRoot && budget.active < budget.maxTotal;
  }

  function remainingSubdirCapacity() {
    if (!canWatchMoreSubdirs()) return 0;
    return Math.max(0, Math.min(maxWatchesPerRoot - dirWatchers.size, budget.maxTotal - budget.active));
  }

  function releaseWatcher(dirPath, watcher) {
    const current = dirWatchers.get(dirPath);
    if (current && current.watcher === watcher) {
      dirWatchers.delete(dirPath);
      if (budget.active > 0) budget.active -= 1;
    }
    try {
      watcher?.close?.();
    } catch {
      // Watcher may already be closed.
    }
  }

  function releaseSubtree(targetDir) {
    if (targetDir === root) return;
    const prefix = targetDir.endsWith(path.sep) ? targetDir : `${targetDir}${path.sep}`;
    for (const [watchedPath, entry] of [...dirWatchers.entries()]) {
      if (watchedPath === targetDir || watchedPath.startsWith(prefix)) {
        releaseWatcher(watchedPath, entry.watcher);
      }
    }
  }

  function clearScanQueues() {
    priorityDirsToAttach.length = 0;
    priorityScanQueue.length = 0;
    normalDirsToAttach.length = 0;
    normalScanQueue.length = 0;
  }

  function closeAllInternal({ emitClose = false } = {}) {
    if (closed) return;
    closed = true;
    if (startTimer) {
      clearImmediate(startTimer);
      startTimer = null;
    }
    if (rescanTimer) {
      clearImmediate(rescanTimer);
      rescanTimer = null;
    }
    clearScanQueues();
    pendingCheckQueue.clear();
    inFlightStatChecks.clear();
    recheckAfterFlight.clear();
    rescanParents.clear();
    for (const [dirPath, entry] of [...dirWatchers.entries()]) {
      releaseWatcher(dirPath, entry.watcher);
    }
    if (emitClose) handle.emit("close");
  }

  function attachSubdir(dirPath, stats = null) {
    if (!canWatchMoreSubdirs() || dirWatchers.has(dirPath)) return false;
    let watcher;
    try {
      watcher = watchImpl(dirPath, watchOptions, (eventType, filename) => forwardEvent(dirPath, eventType, filename));
    } catch (error) {
      if (error?.code === "ENOSPC" || error?.code === "EMFILE") enospcHit = true;
      return false;
    }
    dirWatchers.set(dirPath, {
      watcher,
      dev: stats?.dev ?? null,
      ino: stats?.ino ?? null,
    });
    budget.active += 1;
    watcher?.on?.("error", (error) => {
      if (error?.code === "ENOSPC" || error?.code === "EMFILE") enospcHit = true;
      releaseWatcher(dirPath, watcher);
    });
    watcher?.on?.("close", () => {
      releaseWatcher(dirPath, watcher);
    });
    return true;
  }

  function scheduleRescanParents() {
    if (closed || rescanTimer || rescanParents.size === 0) return;
    rescanTimer = setImmediate(() => {
      rescanTimer = null;
      void drainRescanParents();
    });
  }

  function enqueuePathCheck(parentDir, childPath) {
    if (closed) return;
    if (inFlightStatChecks.has(childPath)) {
      recheckAfterFlight.add(childPath);
      return;
    }
    if (pendingCheckQueue.has(childPath)) return;
    if (pendingCheckQueue.size >= checkQueueCap) {
      // Bound queued stat work under burst storms without dropping discovery:
      // mark the parent for a coalesced readdir reconciliation pass.
      rescanParents.add(parentDir);
      scheduleRescanParents();
      return;
    }
    pendingCheckQueue.add(childPath);
    pumpCheckQueue();
  }

  function pumpCheckQueue() {
    if (closed) return;
    while (inFlightStatChecks.size < statConcurrency && pendingCheckQueue.size > 0) {
      const next = pendingCheckQueue.values().next();
      if (next.done) break;
      const childPath = next.value;
      pendingCheckQueue.delete(childPath);
      inFlightStatChecks.add(childPath);
      void reconcilePath(childPath);
    }
  }

  async function reconcilePath(childPath) {
    try {
      let stats = null;
      try {
        stats = await lstatImpl(childPath);
      } catch {
        stats = null;
      }
      if (closed) return;

      const existing = dirWatchers.get(childPath);
      const isDir = Boolean(stats?.isDirectory?.());
      if (!isDir) {
        if (existing) releaseSubtree(childPath);
        return;
      }

      if (existing) {
        if (hasSameInode(existing, stats)) return;
        // Replaced directory (new inode) or unknown prior inode: tear down the
        // stale subtree watches so the replacement directory can be watched.
        releaseSubtree(childPath);
      }

      if (!canWatchMoreSubdirs()) return;
      if (!isRootGitPath(childPath) && hasPendingGitPriorityWork()) {
        // Defer non-.git event-driven attachments until initial .git metadata
        // discovery finishes so workspace bursts cannot starve .git/refs/**.
        if (normalDirsToAttach.length < maxQueuedNormalDirs) {
          normalDirsToAttach.push(childPath);
        }
        void drainScanQueue();
        return;
      }
      if (attachSubdir(childPath, stats)) {
        if (isRootGitPath(childPath)) priorityScanQueue.push(childPath);
        else normalScanQueue.push(childPath);
        void drainScanQueue();
      }
    } finally {
      inFlightStatChecks.delete(childPath);
      if (!closed && recheckAfterFlight.delete(childPath)) {
        if (pendingCheckQueue.size < checkQueueCap) {
          pendingCheckQueue.add(childPath);
        } else {
          rescanParents.add(path.dirname(childPath));
          scheduleRescanParents();
        }
      }
      if (!closed) {
        pumpCheckQueue();
        if (pendingCheckQueue.size === 0 && inFlightStatChecks.size === 0 && rescanParents.size > 0) {
          scheduleRescanParents();
        }
      }
    }
  }

  async function drainRescanParents() {
    if (closed || rescanningParents || inFlightStatChecks.size > 0) return;
    rescanningParents = true;
    try {
      while (!closed && rescanParents.size > 0) {
        const next = rescanParents.values().next();
        if (next.done) break;
        const parentDir = next.value;
        rescanParents.delete(parentDir);
        if (!dirWatchers.has(parentDir)) continue;

        let dirents = null;
        try {
          dirents = await readdirImpl(parentDir, { withFileTypes: true });
        } catch {
          dirents = null;
        }
        if (closed) break;

        if (!dirents) {
          if (parentDir !== root) releaseSubtree(parentDir);
          continue;
        }

        const insideGitMetadata = isRootGitPath(parentDir);
        const currentDirNames = new Set();
        const candidateDirs = [];
        for (const dirent of dirents) {
          if (!dirent.isDirectory()) continue;
          if (shouldExcludeLinuxSubdir(parentDir, dirent.name, { insideGitMetadata })) continue;
          currentDirNames.add(dirent.name);
          candidateDirs.push(path.join(parentDir, dirent.name));
        }

        for (const watchedPath of [...dirWatchers.keys()]) {
          if (watchedPath === root) continue;
          if (path.dirname(watchedPath) !== parentDir) continue;
          if (inFlightStatChecks.has(watchedPath) || pendingCheckQueue.has(watchedPath)) continue;
          if (!currentDirNames.has(path.basename(watchedPath))) {
            releaseSubtree(watchedPath);
          }
        }

        for (let i = 0; i < candidateDirs.length && !closed; i += LINUX_WATCH_SCAN_BATCH_SIZE) {
          const batch = candidateDirs.slice(i, i + LINUX_WATCH_SCAN_BATCH_SIZE);
          const statsList = await Promise.all(batch.map((childPath) => lstatImpl(childPath).catch(() => null)));
          if (closed) break;
          for (let j = 0; j < batch.length; j += 1) {
            const childPath = batch[j];
            if (inFlightStatChecks.has(childPath) || pendingCheckQueue.has(childPath)) continue;
            const stats = statsList[j];
            const existing = dirWatchers.get(childPath);
            if (!stats?.isDirectory?.()) {
              if (existing) releaseSubtree(childPath);
              continue;
            }
            if (existing) {
              if (hasSameInode(existing, stats)) continue;
              releaseSubtree(childPath);
            }
            if (!canWatchMoreSubdirs()) continue;
            if (!isRootGitPath(childPath) && hasPendingGitPriorityWork()) {
              if (normalDirsToAttach.length < maxQueuedNormalDirs) {
                normalDirsToAttach.push(childPath);
              }
              continue;
            }
            if (attachSubdir(childPath, stats)) {
              if (isRootGitPath(childPath)) priorityScanQueue.push(childPath);
              else normalScanQueue.push(childPath);
            }
          }
          if (i + LINUX_WATCH_SCAN_BATCH_SIZE < candidateDirs.length) {
            await new Promise((resolve) => setImmediate(resolve));
          }
        }
        if (!closed && (priorityScanQueue.length > 0 || normalScanQueue.length > 0 || normalDirsToAttach.length > 0)) {
          void drainScanQueue();
        }
      }
    } finally {
      rescanningParents = false;
      if (!closed && rescanParents.size > 0 && inFlightStatChecks.size === 0) scheduleRescanParents();
    }
  }

  function forwardEvent(dirPath, eventType, filename) {
    if (closed) return;
    const rawName = filename === null || filename === undefined ? "" : String(filename);
    const fullPath = rawName ? path.join(dirPath, rawName) : dirPath;
    const relative = path.relative(root, fullPath) || null;
    listener?.(eventType, relative);

    if (eventType === "rename" && rawName && !shouldExcludeLinuxSubdir(dirPath, rawName, { insideGitMetadata: isRootGitPath(dirPath) })) {
      const childPath = path.join(dirPath, rawName);
      // Always reconcile already-watched paths on rename even at cap so deleted
      // or replaced directories release stale watches and reclaim their slots.
      if (dirWatchers.has(childPath) || canWatchMoreSubdirs()) {
        enqueuePathCheck(dirPath, childPath);
      }
    }
  }

  async function attachCandidateBatch(sourceQueue, targetScanQueue) {
    const limit = Math.min(LINUX_WATCH_SCAN_BATCH_SIZE, remainingSubdirCapacity());
    if (limit <= 0) return;
    const batch = [];
    const seen = new Set();
    while (batch.length < limit && sourceQueue.length > 0) {
      const candidate = sourceQueue.shift();
      if (!dirWatchers.has(candidate) && !seen.has(candidate)) {
        seen.add(candidate);
        batch.push(candidate);
      }
    }
    if (batch.length === 0) return;
    const statsList = await Promise.all(batch.map((dir) => lstatImpl(dir).catch(() => null)));
    if (closed) return;
    for (let i = 0; i < batch.length; i += 1) {
      if (!canWatchMoreSubdirs()) break;
      const stats = statsList[i];
      if (!stats?.isDirectory?.()) continue;
      const dir = batch[i];
      if (attachSubdir(dir, stats)) targetScanQueue.push(dir);
    }
  }

  async function scanDirectoryBatch(sourceQueue, { priority }) {
    const batch = sourceQueue.splice(0, LINUX_WATCH_SCAN_BATCH_SIZE);
    if (batch.length === 0) return;
    const results = await Promise.all(batch.map((dir) => readdirImpl(dir, { withFileTypes: true }).catch(() => null)));
    if (closed) return;
    for (let i = 0; i < batch.length; i += 1) {
      const dir = batch[i];
      const dirents = results[i];
      if (!dirents) continue;
      for (const dirent of dirents) {
        // `dirent.isDirectory()` is false for symlinks, preventing loops and root escapes.
        if (!dirent.isDirectory()) continue;
        if (shouldExcludeLinuxSubdir(dir, dirent.name, { insideGitMetadata: priority || isRootGitPath(dir) })) continue;
        const childPath = path.join(dir, dirent.name);
        if (dirWatchers.has(childPath)) continue;
        if (priority || (dir === root && dirent.name === ".git")) {
          priorityDirsToAttach.push(childPath);
        } else if (normalDirsToAttach.length < maxQueuedNormalDirs) {
          normalDirsToAttach.push(childPath);
        }
      }
    }
  }

  async function drainScanQueue() {
    if (draining || closed) return;
    draining = true;
    try {
      while (!closed && canWatchMoreSubdirs()) {
        if (!rootScanned) {
          await scanDirectoryBatch([root], { priority: false });
          rootScanned = true;
        } else if (priorityDirsToAttach.length > 0) {
          await attachCandidateBatch(priorityDirsToAttach, priorityScanQueue);
        } else if (priorityScanQueue.length > 0) {
          await scanDirectoryBatch(priorityScanQueue, { priority: true });
        } else {
          initialGitDiscoveryDone = true;
          if (normalDirsToAttach.length > 0) {
            await attachCandidateBatch(normalDirsToAttach, normalScanQueue);
          } else if (normalScanQueue.length > 0) {
            await scanDirectoryBatch(normalScanQueue, { priority: false });
          } else {
            break;
          }
        }
        if (rootScanned && priorityDirsToAttach.length === 0 && priorityScanQueue.length === 0) {
          initialGitDiscoveryDone = true;
        }
        if (
          !closed
          && canWatchMoreSubdirs()
          && (
            !rootScanned
            || priorityDirsToAttach.length > 0
            || priorityScanQueue.length > 0
            || normalDirsToAttach.length > 0
            || normalScanQueue.length > 0
          )
        ) {
          await new Promise((resolve) => setImmediate(resolve));
        }
      }
      if (!canWatchMoreSubdirs()) {
        clearScanQueues();
        if (rootScanned) initialGitDiscoveryDone = true;
      }
    } finally {
      draining = false;
    }
  }

  function evictOneSubdirWatch() {
    if (closed || dirWatchers.size <= 1) return false;
    let fallbackPath = null;
    let fallbackEntry = null;
    let normalPath = null;
    let normalEntry = null;
    for (const [dirPath, entry] of dirWatchers.entries()) {
      if (dirPath === root) continue;
      fallbackPath = dirPath;
      fallbackEntry = entry;
      if (!isRootGitPath(dirPath)) {
        normalPath = dirPath;
        normalEntry = entry;
      }
    }
    const victimPath = normalPath ?? fallbackPath;
    const victimEntry = normalEntry ?? fallbackEntry;
    if (!victimPath || !victimEntry) return false;
    releaseWatcher(victimPath, victimEntry.watcher);
    return true;
  }

  // Enforce the shared watch budget on root admission as well, reclaiming one
  // non-root subdirectory watch from sibling pooled roots before failing.
  if (maxWatchesPerRoot < 1 || budget.active >= budget.maxTotal) {
    const reclaimed = maxWatchesPerRoot >= 1 && typeof reclaimWatch === "function" ? Boolean(reclaimWatch()) : false;
    if (!reclaimed || budget.active >= budget.maxTotal) {
      const error = new Error(
        `Linux directory watch budget exhausted (${budget.active}/${budget.maxTotal}) while watching ${root}`,
      );
      error.code = "ENOSPC";
      throw error;
    }
  }

  // Attach the root directory synchronously so invalid/missing roots fail
  // immediately with the same error contract as `fs.watch`, while costing
  // only a single inotify watch (< 0.1 ms).
  const rootWatcher = watchImpl(root, watchOptions, (eventType, filename) => forwardEvent(root, eventType, filename));
  dirWatchers.set(root, { watcher: rootWatcher, dev: null, ino: null });
  budget.active += 1;
  rootWatcher?.on?.("error", (error) => {
    if (closed) return;
    closeAllInternal();
    handle.emit("error", error);
  });
  rootWatcher?.on?.("close", () => {
    if (closed) return;
    closeAllInternal({ emitClose: true });
  });

  startTimer = setImmediate(() => {
    startTimer = null;
    void drainScanQueue();
  });

  handle.close = () => closeAllInternal();
  handle.watchedDirectoryCount = () => dirWatchers.size;
  handle.evictOneSubdirWatch = evictOneSubdirWatch;
  return handle;
}

function canonicalRoot(value) {
  const root = String(value || "").trim();
  return root ? path.resolve(root) : "";
}

function normalizeWatchOptions(options) {
  if (typeof options === "function" || options === null || options === undefined) {
    return { recursive: false, persistent: true };
  }
  if (typeof options === "string") {
    return { encoding: options, recursive: false, persistent: true };
  }
  return {
    ...options,
    recursive: Boolean(options.recursive),
    persistent: options.persistent !== false,
  };
}

function entryKey(root, options) {
  return `${root}\0${options.recursive ? 1 : 0}\0${options.persistent ? 1 : 0}`;
}

/**
 * Create a refcounted pool of underlying `fs.watch` handles keyed by canonical
 * root and watch flags (`recursive`, `persistent`). Each subscriber receives an
 * independent handle whose `close()` releases only its own subscription; the
 * underlying OS watcher closes when the last subscriber disconnects or on error.
 */
export function createSharedDirectoryWatcherPool(watchImpl = watchDirectory, poolOptions = {}) {
  if (typeof watchImpl !== "function") {
    throw new TypeError("watch implementation must be a function");
  }
  const entries = new Map();
  const useLinuxBoundedRecursive = poolOptions.useLinuxBoundedRecursive
    ?? (watchImpl === watchDirectory && (poolOptions.platform ?? process.platform) === "linux");
  const linuxBudget = {
    active: 0,
    maxTotal: Number.isInteger(poolOptions.maxLinuxWatchesTotal) && poolOptions.maxLinuxWatchesTotal > 0
      ? poolOptions.maxLinuxWatchesTotal
      : LINUX_WATCH_DEFAULT_MAX_TOTAL,
  };
  const maxLinuxWatchesPerRoot = Number.isInteger(poolOptions.maxLinuxWatchesPerRoot) && poolOptions.maxLinuxWatchesPerRoot > 0
    ? poolOptions.maxLinuxWatchesPerRoot
    : LINUX_WATCH_DEFAULT_MAX_PER_ROOT;

  function releaseEntry(entry) {
    if (entries.get(entry.key) === entry) entries.delete(entry.key);
    try {
      entry.watcher?.close?.();
    } catch {
      // The underlying watcher may already be closed after an error.
    }
  }

  function watch(rootValue, optionsOrListener, maybeListener) {
    const listener = typeof optionsOrListener === "function" ? optionsOrListener : maybeListener;
    const options = normalizeWatchOptions(typeof optionsOrListener === "function" ? undefined : optionsOrListener);
    const root = canonicalRoot(rootValue);
    if (!root) throw new Error("Directory watch root is required");
    const key = entryKey(root, options);

    let entry = entries.get(key);
    if (!entry) {
      entry = { key, root, watcher: null, subscribers: new Set() };
      entries.set(key, entry);
      const fanOut = (eventType, filename) => {
        for (const subscriber of [...entry.subscribers]) {
          if (subscriber.closed || typeof subscriber.listener !== "function") continue;
          try {
            subscriber.listener(eventType, filename);
          } catch {
            // One subscriber's callback error must not starve sibling subscribers.
          }
        }
      };
      const reclaimLinuxWatch = () => {
        for (const existing of entries.values()) {
          if (existing.watcher?.evictOneSubdirWatch?.()) return true;
        }
        return false;
      };
      try {
        entry.watcher = useLinuxBoundedRecursive && options.recursive
          ? createBoundedLinuxRecursiveWatcher(root, options, fanOut, {
              watchImpl,
              readdirImpl: poolOptions.readdirImpl || readdirPath,
              lstatImpl: poolOptions.lstatImpl || lstatPath,
              maxWatchesPerRoot: maxLinuxWatchesPerRoot,
              budget: linuxBudget,
              reclaimWatch: reclaimLinuxWatch,
            })
          : watchImpl(root, options, fanOut);
        entry.watcher?.on?.("error", (error) => {
          if (entries.get(key) !== entry) return;
          releaseEntry(entry);
          const active = [...entry.subscribers];
          entry.subscribers.clear();
          for (const subscriber of active) {
            if (subscriber.closed) continue;
            subscriber.closed = true;
            if (subscriber.handle.listenerCount("error") > 0) {
              try {
                subscriber.handle.emit("error", error);
              } catch {
                // Keep error fan-out isolated per subscriber.
              }
            }
          }
        });
        entry.watcher?.on?.("close", () => {
          if (entries.get(key) !== entry) return;
          entries.delete(key);
          const active = [...entry.subscribers];
          entry.subscribers.clear();
          for (const subscriber of active) {
            if (subscriber.closed) continue;
            subscriber.closed = true;
            try {
              subscriber.handle.emit("close");
            } catch {
              // Keep close fan-out isolated per subscriber.
            }
          }
        });
      } catch (error) {
        entries.delete(key);
        throw error;
      }
    }

    const handle = new EventEmitter();
    const subscriber = { handle, listener, closed: false };
    entry.subscribers.add(subscriber);
    handle.close = () => {
      if (subscriber.closed) return;
      subscriber.closed = true;
      entry.subscribers.delete(subscriber);
      if (entries.get(key) === entry && entry.subscribers.size === 0) {
        releaseEntry(entry);
      }
    };
    return handle;
  }

  function closeAll() {
    for (const entry of [...entries.values()]) {
      for (const subscriber of entry.subscribers) subscriber.closed = true;
      entry.subscribers.clear();
      releaseEntry(entry);
    }
  }

  return {
    watch,
    closeAll,
    watchedRootCount: () => entries.size,
    activeLinuxWatchCount: () => linuxBudget.active,
    subscriberCount: (rootValue, options = { recursive: true, persistent: false }) => {
      const root = canonicalRoot(rootValue);
      if (!root) return 0;
      const normalized = normalizeWatchOptions(options);
      return entries.get(entryKey(root, normalized))?.subscribers.size || 0;
    },
  };
}

/**
 * Return the shared directory-watcher pool associated with a given `watch`
 * implementation. Production callers sharing `node:fs`'s `watch` share one OS
 * handle per canonical root, while tests injecting distinct `watch` stubs stay
 * isolated automatically.
 */
export function sharedDirectoryWatcherPool(watchImpl = watchDirectory) {
  if (typeof watchImpl !== "function") {
    throw new TypeError("watch implementation must be a function");
  }
  let pool = poolsByWatch.get(watchImpl);
  if (!pool) {
    pool = createSharedDirectoryWatcherPool(watchImpl);
    poolsByWatch.set(watchImpl, pool);
  }
  return pool;
}
