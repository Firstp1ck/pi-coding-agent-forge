import { mkdir, open, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { canonicalSessionPath, isSessionPathAllowed, normalizeSessionFilePath, sessionPathKey } from "../session-actions.mjs";
import { createSessionPathReservations } from "./session-file-actions.mjs";
import {
  canonicalRootPrefix,
  isCanonicalPathAtDepth,
  scanSessionHistory,
  scanSessionHistoryCatalog,
  sessionFolderMissing,
  validateSavedSessionTarget,
  verifySessionHistoryDiscoveryStamp,
} from "./session-history-scanner.mjs";

export const HISTORY_CACHE_VERSION = 1;
export const WARM_RESULT_TTL_MS = 5_000;
// A scan that overlapped a mutation is repeated so no response reflects the
// file before the mutation. Bound the retries so a busy writer cannot stall it.
const MAX_SCAN_ATTEMPTS = 3;

const UNSIGNED_INT_RE = /^(?:0|[1-9]\d*)$/;
const SIGNED_INT_RE = /^(?:0|-?[1-9]\d*)$/;
const IS_WIN32 = process.platform === "win32";
let diskSaveSeq = 0;

export { validateSavedSessionTarget };

/**
 * Comparison key for a path the scanner produced (scan cache and catalog keys).
 * The scanner already resolved it with the native realpath, so applying
 * `sessionPathKey`'s case fold gives the same key without touching the file
 * system. Invalidation runs on every close; a realpath per cached file made it
 * scale with the whole history. A disk-cache path that is no longer canonical
 * may miss here, but the scanner never looks it up and prunes it on the next
 * scan.
 */
function scannedPathKey(file) {
  return IS_WIN32 ? file.toLowerCase() : file;
}

function historyError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

export async function listSessionHistory({ root, customDir }) {
  return scanSessionHistory({ root, customDir });
}

// Bound both the extra disk read and the synchronous SDK projection on the server.
// Large compacted sessions (10–44 MiB on disk) routinely project to < 1 MiB of active messages.
export const MAX_SNAPSHOT_BYTES = 64 * 1024 * 1024;
const SNAPSHOT_CHUNK_BYTES = 256 * 1024;

async function readParsedSessionEntries(file, size, sdk) {
  if (size <= SNAPSHOT_CHUNK_BYTES) {
    const bytes = Buffer.allocUnsafe(size);
    let filled = 0;
    while (filled < size) {
      const { bytesRead } = await file.read(bytes, filled, size - filled, filled);
      if (!bytesRead) return null;
      filled += bytesRead;
    }
    return sdk.parseSessionEntries(bytes.toString("utf8"));
  }
  const parsed = [];
  const buffer = Buffer.allocUnsafe(SNAPSHOT_CHUNK_BYTES);
  let offset = 0;
  let carry = null;
  while (offset < size) {
    const { bytesRead } = await file.read(buffer, 0, Math.min(buffer.length, size - offset), offset);
    if (!bytesRead) return null;
    const chunk = buffer.subarray(0, bytesRead);
    let start = 0;
    while (start < bytesRead) {
      const nl = chunk.indexOf(10, start);
      const end = nl < 0 ? bytesRead : nl;
      const part = chunk.subarray(start, end);
      if (nl < 0 && offset + end < size) {
        carry = carry ? Buffer.concat([carry, part]) : Buffer.from(part);
      } else {
        const lineBuf = carry ? Buffer.concat([carry, part]) : part;
        carry = null;
        if (lineBuf.length) {
          const line = lineBuf.toString("utf8").trim();
          if (line) {
            try { parsed.push(JSON.parse(line)); }
            catch { /* Match SessionManager: skip malformed or partial JSONL lines. */ }
          }
        }
      }
      start = end + 1;
    }
    offset += bytesRead;
  }
  return parsed;
}

export async function readSavedSessionSnapshot(file, entry, sdk, { maxBytes = MAX_SNAPSHOT_BYTES, meta = null } = {}) {
  if (!sdk?.parseSessionEntries || !sdk?.migrateSessionEntries || !sdk?.buildSessionContext) return null;
  const before = await file.stat();
  if (!before.isFile() || before.size > maxBytes) return null;
  const parsed = await readParsedSessionEntries(file, before.size, sdk);
  const after = await file.stat();
  if (!parsed || before.size !== after.size ||
      before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs) return null;

  const header = parsed[0];
  if (header?.type !== "session" || header.id !== entry.id || header.cwd !== entry.cwd) return null;
  sdk.migrateSessionEntries(parsed);
  const entries = parsed.slice(1);
  const byId = new Map();
  let sessionName;
  // Pi walks parent links without a cycle guard. Only project append-only trees.
  for (const item of entries) {
    if (!item?.id || item.type === "session" || byId.has(item.id) ||
        (item.parentId && !byId.has(item.parentId))) return null;
    if (item.type === "session_info") {
      const trimmed = typeof item.name === "string" ? item.name.trim() : "";
      sessionName = trimmed || undefined;
    }
    byId.set(item.id, item);
  }
  if (meta && typeof meta === "object") meta.sessionName = sessionName;
  return sdk.buildSessionContext(entries, entries.at(-1)?.id, byId).messages;
}

async function resolveCanonicalRoot(value) {
  const normalized = normalizeSessionFilePath(value);
  if (!normalized) return "";
  try {
    return await realpath(normalized);
  } catch {
    return canonicalSessionPath(normalized);
  }
}

function parseCachedStatTuple(statTuple) {
  if (!Array.isArray(statTuple) || statTuple.length !== 5) return null;
  const [devRaw, inoRaw, sizeRaw, mtimeRaw, ctimeRaw] = statTuple;
  if (
    typeof devRaw !== "string" || !UNSIGNED_INT_RE.test(devRaw) ||
    typeof inoRaw !== "string" || !UNSIGNED_INT_RE.test(inoRaw) ||
    typeof sizeRaw !== "string" || !UNSIGNED_INT_RE.test(sizeRaw) ||
    typeof mtimeRaw !== "string" || !SIGNED_INT_RE.test(mtimeRaw) ||
    typeof ctimeRaw !== "string" || !SIGNED_INT_RE.test(ctimeRaw)
  ) {
    return null;
  }
  try {
    return {
      dev: BigInt(devRaw),
      ino: BigInt(inoRaw),
      size: BigInt(sizeRaw),
      mtimeNs: BigInt(mtimeRaw),
      ctimeNs: BigInt(ctimeRaw),
    };
  } catch {
    return null;
  }
}

function validateCachedScanMeta(file, meta) {
  if (meta === null) return { valid: true, value: null };
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return { valid: false };
  if (Object.prototype.hasOwnProperty.call(meta, "missingFolderCwd")) {
    if (Object.keys(meta).length !== 1) return { valid: false };
    if (typeof meta.missingFolderCwd !== "string" || !meta.missingFolderCwd || !path.isAbsolute(meta.missingFolderCwd)) {
      return { valid: false };
    }
    return { valid: true, value: { missingFolderCwd: meta.missingFolderCwd } };
  }
  if (
    meta.path !== file ||
    typeof meta.id !== "string" || !meta.id ||
    typeof meta.cwd !== "string" || !meta.cwd || !path.isAbsolute(meta.cwd) ||
    typeof meta.title !== "string" ||
    typeof meta.hasMessages !== "boolean" ||
    typeof meta.sortTime !== "number" || !Number.isFinite(meta.sortTime)
  ) {
    return { valid: false };
  }
  if (meta.modified !== undefined) {
    if (typeof meta.modified !== "string" || !meta.modified || !Number.isFinite(Date.parse(meta.modified))) {
      return { valid: false };
    }
  }
  return {
    valid: true,
    value: {
      path: meta.path,
      id: meta.id,
      cwd: meta.cwd,
      hasMessages: meta.hasMessages,
      title: meta.title,
      modified: meta.modified,
      sortTime: meta.sortTime,
    },
  };
}

async function loadDiskScanCache(cacheFile, expectedRoot, flat) {
  const entries = new Map();
  if (!cacheFile) return { entries, dirty: false };
  let text;
  try {
    text = await readFile(cacheFile, "utf8");
  } catch (error) {
    return { entries, dirty: error?.code !== "ENOENT" };
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return { entries, dirty: true };
  }
  if (
    !raw || typeof raw !== "object" || Array.isArray(raw) ||
    raw.version !== HISTORY_CACHE_VERSION ||
    raw.flat !== flat ||
    typeof raw.root !== "string" || !raw.root || !path.isAbsolute(raw.root) ||
    !Array.isArray(raw.entries)
  ) {
    return { entries, dirty: true };
  }
  const expectedCanonicalRoot = await resolveCanonicalRoot(expectedRoot);
  if (!expectedCanonicalRoot) {
    return { entries, dirty: true };
  }
  let dirty = false;
  if (raw.root !== expectedCanonicalRoot) {
    const cachedCanonicalRoot = await resolveCanonicalRoot(raw.root);
    if (
      !cachedCanonicalRoot ||
      scannedPathKey(cachedCanonicalRoot) !== scannedPathKey(expectedCanonicalRoot)
    ) {
      return { entries, dirty: true };
    }
    dirty = true;
  }

  const rootPrefix = canonicalRootPrefix(expectedCanonicalRoot);
  const expectedDepth = flat ? 1 : 2;
  for (const row of raw.entries) {
    if (!Array.isArray(row) || row.length !== 3) {
      dirty = true;
      continue;
    }
    const [file, statTuple, meta] = row;
    if (
      typeof file !== "string" ||
      !file.endsWith(".jsonl") ||
      !isCanonicalPathAtDepth(rootPrefix, file, expectedDepth)
    ) {
      dirty = true;
      continue;
    }
    const stats = parseCachedStatTuple(statTuple);
    if (!stats) {
      dirty = true;
      continue;
    }
    const validated = validateCachedScanMeta(file, meta);
    if (!validated.valid) {
      dirty = true;
      continue;
    }
    if (entries.has(file)) dirty = true;
    entries.set(file, { stats, meta: validated.value });
  }
  return { entries, dirty };
}

async function saveDiskScanCache(cacheFile, expectedRoot, flat, scanCache, onBeforeDiskSave) {
  if (!cacheFile) return;
  const canonicalRoot = await resolveCanonicalRoot(expectedRoot);
  const entries = [];
  for (const [file, { stats, meta }] of scanCache) {
    entries.push([
      file,
      [String(stats.dev), String(stats.ino), String(stats.size), String(stats.mtimeNs), String(stats.ctimeNs)],
      meta,
    ]);
  }
  const payload = JSON.stringify({ version: HISTORY_CACHE_VERSION, root: canonicalRoot || expectedRoot, flat, entries });
  const dir = path.dirname(cacheFile);
  const tmpFile = `${cacheFile}.${process.pid}.${Date.now()}.${++diskSaveSeq}.tmp`;
  try {
    if (onBeforeDiskSave) {
      await onBeforeDiskSave({ cacheFile, root: canonicalRoot || expectedRoot, flat, entries });
    }
    await mkdir(dir, { recursive: true });
    await writeFile(tmpFile, payload, { encoding: "utf8", mode: 0o600 });
    await rename(tmpFile, cacheFile);
  } catch {
    await rm(tmpFile, { force: true }).catch(() => {});
  }
}

function cloneCatalogResult(result) {
  const source = result.sessions;
  const sessions = new Array(source.length);
  for (let i = 0; i < source.length; i += 1) {
    const entry = source[i];
    sessions[i] = {
      path: entry.path,
      id: entry.id,
      cwd: entry.cwd,
      title: entry.title,
      modified: entry.modified,
      revision: entry.revision,
      hasMessages: entry.hasMessages,
    };
  }
  return {
    sessions,
    complete: Boolean(result.complete),
    hiddenPaths: result.hiddenPaths.slice(),
  };
}

/**
 * Saved-session catalog for one WebUI server.
 *
 * `reservations` (from `createSessionPathReservations`) is shared with every
 * other path that opens or mutates saved sessions, so launches, deletes and
 * offline renames of one canonical file never overlap. `invalidate()` must run
 * after each mutation: it drops the file from the catalog and scan cache,
 * clears any warmed result, forces any overlapping scan to repeat, and orders
 * the corrected disk-cache write after older writes.
 */
export function createSessionHistory({
  root,
  customDir,
  cacheFile,
  findOpen,
  resume,
  reservations = createSessionPathReservations(),
  onFileScan,
  now = Date.now,
  warmTtlMs = WARM_RESULT_TTL_MS,
  scanHooks,
}) {
  let scanCache = new Map();
  const flat = Boolean(customDir);
  let catalog = new Map();
  let catalogByKey = catalog;
  let hiddenPathKeys = new Set();
  let catalogComplete = false;
  let catalogGeneration = -1;
  let diskCacheLoaded = false;
  let diskCacheLoadPromise = null;
  let diskCacheDirty = false;
  let diskSaveChain = Promise.resolve();
  let mutationGeneration = 0;
  const preLoadInvalidatedKeys = new Set();
  let activeScan = null;
  let warmResult = null;
  let activeWarmCheck = null;

  function scheduleDiskCacheSave() {
    if (!cacheFile) return;
    const snapshot = new Map(scanCache);
    diskSaveChain = diskSaveChain
      .catch(() => {})
      .then(() => saveDiskScanCache(cacheFile, root, flat, snapshot, scanHooks?.onBeforeDiskSave));
  }

  async function ensureDiskCacheLoaded() {
    if (!cacheFile || diskCacheLoaded) return;
    if (!diskCacheLoadPromise) {
      diskCacheLoadPromise = (async () => {
        const { entries, dirty } = await loadDiskScanCache(cacheFile, root, flat);
        let invalidatedAny = false;
        if (preLoadInvalidatedKeys.size > 0) {
          for (const file of entries.keys()) {
            if (preLoadInvalidatedKeys.has(scannedPathKey(file))) {
              entries.delete(file);
              invalidatedAny = true;
            }
          }
          preLoadInvalidatedKeys.clear();
        }
        scanCache = entries;
        diskCacheLoaded = true;
        if (dirty || invalidatedAny) diskCacheDirty = true;
      })();
    }
    await diskCacheLoadPromise;
  }

  function isWarmAgeValid(completedAt) {
    const age = now() - completedAt;
    return age >= 0 && age <= warmTtlMs;
  }

  function isWarmCandidateEligible(candidate) {
    if (!candidate) return false;
    return (
      candidate.generation === mutationGeneration &&
      Boolean(candidate.result?.complete) &&
      Boolean(candidate.discoveryStamp) &&
      isWarmAgeValid(candidate.completedAt)
    );
  }

  function isWarmOutcomeCurrent(outcome) {
    return (
      Boolean(outcome?.ok) &&
      outcome.generation === mutationGeneration &&
      isWarmAgeValid(outcome.completedAt)
    );
  }

  function takeEligibleWarmResult() {
    if (!warmResult) return null;
    const candidate = warmResult;
    warmResult = null;
    return isWarmCandidateEligible(candidate) ? candidate : null;
  }

  async function verifyWarmCandidate(candidate) {
    const fresh = await verifySessionHistoryDiscoveryStamp(candidate.discoveryStamp, scanHooks);
    if (!fresh || candidate.generation !== mutationGeneration) {
      return false;
    }
    return isWarmAgeValid(candidate.completedAt);
  }

  /**
   * Validate and consume the one-shot `warm()` handoff. Simultaneous callers at
   * the same `mutationGeneration` coalesce onto one in-flight freshness check;
   * callers recheck `isWarmOutcomeCurrent` immediately before returning so any
   * disk change, check error, TTL expiry, or invalidation through the outer
   * await falls back to a shared fresh scan.
   */
  function consumeWarmResult() {
    if (activeWarmCheck && activeWarmCheck.generation === mutationGeneration) {
      return activeWarmCheck.promise;
    }
    const candidate = takeEligibleWarmResult();
    if (!candidate) return null;
    const record = {
      generation: candidate.generation,
      promise: null,
    };
    const promise = (async () => {
      try {
        const fresh = await verifyWarmCandidate(candidate);
        if (!fresh || candidate.generation !== mutationGeneration) {
          return { ok: false, generation: candidate.generation, completedAt: candidate.completedAt, result: null };
        }
        return { ok: true, generation: candidate.generation, completedAt: candidate.completedAt, result: candidate.result };
      } finally {
        if (activeWarmCheck === record) activeWarmCheck = null;
      }
    })();
    record.promise = promise;
    activeWarmCheck = record;
    return promise;
  }

  function peekFreshWarmResult() {
    if (activeWarmCheck && activeWarmCheck.generation === mutationGeneration) {
      return activeWarmCheck.promise;
    }
    if (!warmResult) return null;
    const candidate = warmResult;
    if (!isWarmCandidateEligible(candidate)) {
      warmResult = null;
      return null;
    }
    return (async () => {
      const fresh = await verifyWarmCandidate(candidate);
      if (!fresh || candidate.generation !== mutationGeneration) {
        if (warmResult === candidate) warmResult = null;
        return { ok: false, generation: candidate.generation, completedAt: candidate.completedAt, result: null };
      }
      return { ok: true, generation: candidate.generation, completedAt: candidate.completedAt, result: candidate.result };
    })();
  }

  function startScan({ initiatedByWarm }) {
    const scanGeneration = mutationGeneration;
    const record = {
      generation: scanGeneration,
      initiatedByWarm,
      consumedByList: !initiatedByWarm,
      promise: null,
    };
    const promise = (async () => {
      await ensureDiskCacheLoaded();
      if (scanGeneration !== mutationGeneration) {
        return { stale: true, generation: scanGeneration, result: null };
      }
      let workingCache = scanCache;
      let cacheCloned = false;
      const ensureWritableCache = () => {
        if (!cacheCloned) {
          workingCache = new Map(scanCache);
          cacheCloned = true;
        }
        return workingCache;
      };
      const cacheView = {
        get: (key) => workingCache.get(key),
        set: (key, value) => ensureWritableCache().set(key, value),
        delete: (key) => ensureWritableCache().delete(key),
        keys: () => workingCache.keys(),
        get size() { return workingCache.size; },
      };
      let mutated = false;
      let discoveryStamp = null;
      const result = await scanSessionHistoryCatalog({
        root,
        customDir,
        cache: cacheView,
        onFileScan,
        withRevision: true,
        onCacheMutation: () => { mutated = true; },
        isStale: () => scanGeneration !== mutationGeneration,
        hooks: scanHooks,
        onDiscoveryStamp: initiatedByWarm ? (stamp) => { discoveryStamp = stamp; } : undefined,
      });
      if (scanGeneration !== mutationGeneration) {
        return { stale: true, generation: scanGeneration, result: null };
      }
      if (cacheCloned) {
        scanCache = workingCache;
      }
      if (scanGeneration >= catalogGeneration) {
        catalogGeneration = scanGeneration;
        const nextCatalog = new Map();
        const nextCatalogByKey = IS_WIN32 ? new Map() : nextCatalog;
        for (const entry of result.sessions) {
          nextCatalog.set(entry.path, entry);
          if (IS_WIN32) nextCatalogByKey.set(scannedPathKey(entry.path), entry);
        }
        catalog = nextCatalog;
        catalogByKey = nextCatalogByKey;
        catalogComplete = Boolean(result.complete);
        // Preserve previously known hidden keys across both partial and complete
        // omissions (such as malformed headers); clear a key only on positive
        // visibility here/in validateTarget or confirmed deletion.
        for (const key of nextCatalogByKey.keys()) hiddenPathKeys.delete(key);
        for (const hiddenPath of result.hiddenPaths) {
          hiddenPathKeys.add(scannedPathKey(hiddenPath));
        }
      }
      const shouldSave = Boolean(cacheFile) && (mutated || (diskCacheDirty && result.complete));
      if (diskCacheDirty && result.complete) diskCacheDirty = false;
      if (shouldSave) scheduleDiskCacheSave();
      if (record.initiatedByWarm && !record.consumedByList) {
        warmResult = result.complete && discoveryStamp
          ? { generation: scanGeneration, completedAt: now(), result, discoveryStamp }
          : null;
      }
      return { stale: false, generation: scanGeneration, result };
    })().finally(() => {
      if (activeScan === record) activeScan = null;
    });
    record.promise = promise;
    activeScan = record;
    return record;
  }

  /**
   * Launch one conversation at most once at a time. Inside the reservation the
   * file is checked again when `requireFile` is set (the caller saw it exist)
   * or this server deleted it, so a launch that lost a race against a delete or
   * an external removal never lets Pi create a new, empty conversation there.
   * A never-saved conversation (no `requireFile`, no tombstone) still launches.
   */
  async function openOnce(sessionPath, launch, { requireFile = false } = {}) {
    if (!sessionPath) return launch();
    const canonical = canonicalSessionPath(sessionPath);
    const key = sessionPathKey(sessionPath);
    if (reservations.isMutating(key)) {
      throw historyError(409, "This conversation is being changed. Refresh the sidebar and try again.");
    }
    const pending = reservations.pendingOpen(key);
    if (pending) return pending;
    const current = findOpen(canonical);
    if (current) return current;
    const guarded = Promise.resolve().then(async () => {
      if ((requireFile || reservations.wasDeleted(key)) && !(await stat(sessionPath).catch(() => null))?.isFile()) {
        throw historyError(404, reservations.wasDeleted(key) ? "This conversation was deleted." : "Saved session no longer exists.");
      }
      return launch();
    });
    return reservations.trackOpen(key, guarded);
  }

  async function openSavedSession(entry, prepareSnapshot) {
    if (!isSessionPathAllowed(entry.path, [root])) throw historyError(403, "Session is outside the Pi session directory.");
    const info = await stat(entry.path).catch(() => null);
    if (!info?.isFile()) throw historyError(404, "Saved session no longer exists.");
    // SessionManager.open can migrate a file or create a new session. Validate
    // the selected identity read-only before asking Pi to resume it.
    const file = await open(entry.path, "r");
    try {
      const buffer = Buffer.alloc(64 * 1024);
      const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
      let header;
      try { header = JSON.parse(buffer.toString("utf8", 0, bytesRead).split("\n", 1)[0]); }
      catch { throw historyError(409, "Cannot read the saved session header."); }
      if (header?.type !== "session" || header.id !== entry.id || header.cwd !== entry.cwd || !path.isAbsolute(entry.cwd)) {
        throw historyError(409, "Saved session changed. Refresh the sidebar and try again.");
      }
      if (await sessionFolderMissing(entry.cwd)) {
        throw historyError(404, "The original working folder is missing. Restore it and refresh the sidebar to reopen this session.");
      }
      if (prepareSnapshot) await prepareSnapshot(file, entry);
    } finally {
      await file.close();
    }
    // Saved session identity and folder are already validated above; prime Pi in
    // the background so both snapshot opens and Unsettle return without blocking.
    return findOpen(entry.path) || resume(entry, { deferPrime: true });
  }

  function findEntry(sessionPath) {
    if (!sessionPath) return null;
    return catalog.get(sessionPath) || catalogByKey.get(sessionPathKey(sessionPath)) || null;
  }

  /**
   * Read the full history catalog, coalescing concurrent reads for the same
   * `mutationGeneration` and consuming a fresh one-shot `warm()` result once.
   *
   * Returns `{ sessions, complete, hiddenPaths }`. Callers must keep
   * `hiddenPaths` server-only.
   */
  async function listCatalog() {
    let staleWaits = 0;
    for (let attempt = 1; ; attempt += 1) {
      if (warmResult || activeWarmCheck) {
        const warmCheck = consumeWarmResult();
        if (warmCheck) {
          const warmed = await warmCheck;
          if (isWarmOutcomeCurrent(warmed)) {
            return cloneCatalogResult(warmed.result);
          }
        }
      }
      while (activeScan && activeScan.generation !== mutationGeneration) {
        if (staleWaits >= MAX_SCAN_ATTEMPTS) {
          throw historyError(503, "Saved sessions changed while loading. Refresh the sidebar.");
        }
        staleWaits += 1;
        await activeScan.promise.catch(() => {});
        if (warmResult || activeWarmCheck) {
          const warmCheckAfterWait = consumeWarmResult();
          if (warmCheckAfterWait) {
            const warmedAfterWait = await warmCheckAfterWait;
            if (isWarmOutcomeCurrent(warmedAfterWait)) {
              return cloneCatalogResult(warmedAfterWait.result);
            }
          }
        }
      }

      let scan;
      if (activeScan && activeScan.generation === mutationGeneration) {
        activeScan.consumedByList = true;
        scan = activeScan;
      } else {
        scan = startScan({ initiatedByWarm: false });
      }
      const outcome = await scan.promise;
      if (!outcome.stale && outcome.generation === mutationGeneration) {
        return cloneCatalogResult(outcome.result);
      }
      if (attempt >= MAX_SCAN_ATTEMPTS) {
        throw historyError(503, "Saved sessions changed while loading. Refresh the sidebar.");
      }
    }
  }

  /**
   * Best-effort startup warmup. Shares an in-flight scan at the current
   * generation or caches its complete result for one `list()`/`listCatalog()`
   * handoff within `warmTtlMs` (5 s) when discovery stamps remain unchanged.
   * Never rejects unhandled and never lets a superseded result replace a newer
   * catalog.
   */
  async function warm() {
    try {
      if (warmResult || activeWarmCheck) {
        const existingCheck = peekFreshWarmResult();
        if (existingCheck) {
          const existing = await existingCheck;
          if (isWarmOutcomeCurrent(existing)) {
            return cloneCatalogResult(existing.result);
          }
          if (warmResult && !isWarmCandidateEligible(warmResult)) {
            warmResult = null;
          }
        }
      }

      let waits = 0;
      while (activeScan && activeScan.generation !== mutationGeneration) {
        if (waits >= MAX_SCAN_ATTEMPTS) return null;
        waits += 1;
        await activeScan.promise.catch(() => {});
        if (warmResult || activeWarmCheck) {
          const afterWaitCheck = peekFreshWarmResult();
          if (afterWaitCheck) {
            const afterWait = await afterWaitCheck;
            if (isWarmOutcomeCurrent(afterWait)) {
              return cloneCatalogResult(afterWait.result);
            }
            if (warmResult && !isWarmCandidateEligible(warmResult)) {
              warmResult = null;
            }
          }
        }
      }

      const scan = activeScan && activeScan.generation === mutationGeneration
        ? activeScan
        : startScan({ initiatedByWarm: true });
      const outcome = await scan.promise;
      if (outcome.stale || outcome.generation !== mutationGeneration) {
        if (warmResult?.generation === scan.generation) warmResult = null;
        return null;
      }
      return cloneCatalogResult(outcome.result);
    } catch {
      if (warmResult?.generation === mutationGeneration) warmResult = null;
      return null;
    }
  }

  /**
   * Bounded single-target validation against the scanner's exact membership
   * and identity rules, without running a full catalog scan or trusting cached
   * entries alone.
   */
  async function validateTarget({ sessionPath, sessionId, cwd, hooks } = {}) {
    const result = await validateSavedSessionTarget({
      root,
      customDir,
      sessionPath,
      sessionId,
      cwd,
      reservations,
      hooks,
    });
    if (result.status === "hidden" && result.key) {
      hiddenPathKeys.add(result.key);
    } else if (result.ok && result.key) {
      hiddenPathKeys.delete(result.key);
    }
    return result;
  }

  return {
    openOnce,
    reservations,
    findEntry,
    peek(sessionPath) {
      return catalog.get(sessionPath) || null;
    },
    /**
     * Server-only snapshot of canonical hidden path keys (sessions whose
     * working folder was absent on the latest scan or validation). Never
     * expose these keys to browser clients.
     */
    hiddenPathKeys() {
      return new Set(hiddenPathKeys);
    },
    /**
     * Server-only catalog visibility state for filtering organization reads
     * without running an extra scan. Marks the catalog stale after any
     * invalidation until a scan completes at the current generation.
     */
    catalogVisibility() {
      const stale = catalogGeneration >= 0 && catalogGeneration !== mutationGeneration;
      return {
        ready: catalogGeneration >= 0 && !stale,
        complete: catalogGeneration >= 0 && !stale && catalogComplete,
        stale,
        hiddenPathKeys: new Set(hiddenPathKeys),
        visiblePathKeys: new Set(catalogByKey.keys()),
      };
    },
    flushCache() {
      return diskSaveChain;
    },
    /**
     * Forget mutated files. Overlapping scans repeat, any warmed handoff is
     * cleared, the catalog and scan cache drop the files, and the corrected
     * disk cache is written after any write that an older scan scheduled.
     *
     * Known hidden path keys stay preserved across invalidation and subsequent
     * failed/incomplete refreshes so targeted invalidation never exposes a
     * hidden session. Pass `{ deleted: true }` only after verified deletion.
     */
    invalidate(sessionPaths = [], { deleted = false } = {}) {
      mutationGeneration += 1;
      warmResult = null;
      activeWarmCheck = null;
      const keys = new Set(sessionPaths.filter(Boolean).map((item) => sessionPathKey(item)));
      if (!keys.size) return;
      if (deleted === true) {
        for (const key of keys) hiddenPathKeys.delete(key);
      }
      if (!diskCacheLoaded) {
        for (const key of keys) preLoadInvalidatedKeys.add(key);
      }
      if (IS_WIN32) {
        for (const [file] of catalog) if (keys.has(scannedPathKey(file))) catalog.delete(file);
        for (const key of keys) catalogByKey.delete(key);
      } else {
        for (const key of keys) catalog.delete(key);
      }
      let removed = false;
      if (IS_WIN32) {
        for (const file of [...scanCache.keys()]) {
          if (keys.has(scannedPathKey(file))) {
            scanCache.delete(file);
            removed = true;
          }
        }
      } else {
        for (const key of keys) {
          if (scanCache.delete(key)) removed = true;
        }
      }
      if (removed) scheduleDiskCacheSave();
    },
    listCatalog,
    async list() {
      return (await listCatalog()).sessions;
    },
    warm,
    validateTarget,
    async open({ sessionPath, sessionId }, prepareSnapshot) {
      const entry = findEntry(sessionPath);
      if (!entry || entry.id !== sessionId) throw historyError(409, "Refresh the sidebar before opening this session.");
      return openOnce(entry.path, () => openSavedSession(entry, prepareSnapshot), { requireFile: true });
    },
  };
}
