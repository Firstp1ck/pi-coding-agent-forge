import { constants as fsConstants } from "node:fs";
import { lstat, mkdir, open, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { canonicalSessionPath, isSessionPathAllowed, normalizeSessionFilePath, sessionPathKey } from "../session-actions.mjs";
import { createSessionPathReservations, sessionFileMatchesRevisionSync } from "./session-file-actions.mjs";
import {
  canonicalRootPrefix,
  isCanonicalPathAtDepth,
  scanSessionHistory,
  scanSessionHistoryCatalog,
  sessionFileRevision,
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
const INVALID_CACHE_META = Symbol("invalidCacheMeta");
const IS_WIN32 = process.platform === "win32";
const READ_NOFOLLOW_FLAGS = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW || 0);
const RESUME_HEADER_READ_BYTES = 64 * 1024;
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

function historyError(statusCode, message, extra = {}) {
  return Object.assign(new Error(message), { statusCode, ...extra });
}

function statsMatchExact(a, b) {
  return Boolean(a && b)
    && a.dev === b.dev
    && a.ino === b.ino
    && a.size === b.size
    && a.mtimeNs === b.mtimeNs
    && a.ctimeNs === b.ctimeNs;
}

function isPathInsideCanonicalRoot(canonicalRoot, target) {
  const relative = path.relative(canonicalRoot, target);
  return Boolean(relative) && !relative.startsWith("..") && !path.isAbsolute(relative);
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
  if (meta === null) return null;
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return INVALID_CACHE_META;
  if (Object.hasOwn(meta, "missingFolderCwd")) {
    if (Object.keys(meta).length !== 1) return INVALID_CACHE_META;
    if (typeof meta.missingFolderCwd !== "string" || !meta.missingFolderCwd || !path.isAbsolute(meta.missingFolderCwd)) {
      return INVALID_CACHE_META;
    }
    return { missingFolderCwd: meta.missingFolderCwd };
  }
  if (
    meta.path !== file ||
    typeof meta.id !== "string" || !meta.id ||
    typeof meta.cwd !== "string" || !meta.cwd || !path.isAbsolute(meta.cwd) ||
    typeof meta.title !== "string" ||
    typeof meta.hasMessages !== "boolean" ||
    typeof meta.sortTime !== "number" || !Number.isFinite(meta.sortTime)
  ) {
    return INVALID_CACHE_META;
  }
  if (meta.modified !== undefined) {
    if (typeof meta.modified !== "string" || !meta.modified || !Number.isFinite(Date.parse(meta.modified))) {
      return INVALID_CACHE_META;
    }
  }
  return {
    path: meta.path,
    id: meta.id,
    cwd: meta.cwd,
    hasMessages: meta.hasMessages,
    title: meta.title,
    modified: meta.modified,
    sortTime: meta.sortTime,
  };
}

async function loadDiskScanCache(cacheFile, expectedRoot, flat, onBeforeDiskCacheLoad) {
  const entries = new Map();
  if (!cacheFile) return { entries, dirty: false };
  if (onBeforeDiskCacheLoad) {
    await onBeforeDiskCacheLoad({ cacheFile, root: expectedRoot, flat });
  }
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
  const rows = raw.entries;
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (!Array.isArray(row) || row.length !== 3) {
      dirty = true;
      continue;
    }
    const file = row[0];
    if (
      typeof file !== "string" ||
      !file.endsWith(".jsonl") ||
      !isCanonicalPathAtDepth(rootPrefix, file, expectedDepth)
    ) {
      dirty = true;
      continue;
    }
    const stats = parseCachedStatTuple(row[1]);
    if (!stats) {
      dirty = true;
      continue;
    }
    const validatedMeta = validateCachedScanMeta(file, row[2]);
    if (validatedMeta === INVALID_CACHE_META) {
      dirty = true;
      continue;
    }
    if (entries.has(file)) dirty = true;
    entries.set(file, { stats, meta: validatedMeta });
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
  verifyOpenOwner,
  resume,
  onResumed,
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
        const { entries, dirty } = await loadDiskScanCache(cacheFile, root, flat, scanHooks?.onBeforeDiskCacheLoad);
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
      // Overlap disk cache loading with filesystem discovery; the scanner awaits
      // `prepareCache` right before its first cache lookup.
      const cacheLoadPromise = cacheFile && !diskCacheLoaded ? ensureDiskCacheLoaded() : null;
      let workingCache = null;
      let cacheCloned = false;
      const getReadableCache = () => workingCache ?? scanCache;
      const ensureWritableCache = () => {
        if (!cacheCloned) {
          workingCache = new Map(scanCache);
          cacheCloned = true;
        }
        return workingCache;
      };
      const cacheView = {
        get: (key) => getReadableCache().get(key),
        set: (key, value) => ensureWritableCache().set(key, value),
        delete: (key) => ensureWritableCache().delete(key),
        keys: () => getReadableCache().keys(),
        get size() { return getReadableCache().size; },
      };
      let mutated = false;
      let discoveryStamp = null;
      let result;
      try {
        result = await scanSessionHistoryCatalog({
          root,
          customDir,
          cache: cacheView,
          prepareCache: cacheLoadPromise ? () => cacheLoadPromise : undefined,
          onFileScan,
          withRevision: true,
          onCacheMutation: () => { mutated = true; },
          isStale: () => scanGeneration !== mutationGeneration,
          hooks: scanHooks,
          onDiscoveryStamp: initiatedByWarm ? (stamp) => { discoveryStamp = stamp; } : undefined,
        });
      } finally {
        if (cacheLoadPromise) await cacheLoadPromise;
      }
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
        if (hiddenPathKeys.size > 0) {
          for (const key of nextCatalogByKey.keys()) hiddenPathKeys.delete(key);
        }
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
      throw historyError(409, "This conversation is being changed. Refresh the sidebar and try again.", { code: "TARGET_BUSY" });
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

  function sameActivation(a, b) {
    return Boolean(a && b)
      && a.boot === b.boot
      && a.catalogId === b.catalogId
      && a.workspaceId === b.workspaceId
      && a.activationGeneration === b.activationGeneration;
  }

  function verifyLiveOwner(verified) {
    if (typeof verifyOpenOwner === "function") {
      return verifyOpenOwner(verified);
    }
    const tab = findOpen ? findOpen(verified.path) : null;
    if (!tab) return { status: "none" };
    if (tab.closing) {
      return {
        status: "conflict",
        code: "TARGET_BUSY",
        reason: "closing",
        tab,
        message: "This conversation is closing. Try again once it has closed.",
      };
    }
    const ownerSavedTarget = tab.organizationTarget?.kind === "saved" ? tab.organizationTarget : null;
    const ownerSavedId = ownerSavedTarget?.sessionId || null;
    const ownerSavedKey = ownerSavedTarget?.path ? sessionPathKey(ownerSavedTarget.path) : "";
    const ownerRpcId = typeof tab.sessionId === "string" && tab.sessionId ? tab.sessionId : null;
    if (
      (ownerSavedId && ownerSavedId !== verified.id)
      || (ownerSavedKey && ownerSavedKey !== verified.key)
      || (ownerRpcId && ownerRpcId !== verified.id)
    ) {
      return {
        status: "mismatch",
        code: "SESSION_IDENTITY_MISMATCH",
        reason: "identity_mismatch",
        tab,
        ownerSessionId: ownerRpcId || ownerSavedId,
        message: "Another conversation is already open for this session file path. Refresh the sidebar and try again.",
      };
    }
    return { status: "match", tab, needsReconcile: false };
  }

  function assertOnResumedOutcome(recorded) {
    if (!recorded || typeof recorded !== "object" || recorded.ok !== false) return;
    const code = typeof recorded.code === "string" && recorded.code ? recorded.code : "SESSION_IDENTITY_MISMATCH";
    if (code === "STORE_READ_ONLY" || code === "LOCK_TIMEOUT" || code === "STORAGE_LIMIT_EXCEEDED") {
      return;
    }
    throw historyError(
      code === "STORE_SHUTTING_DOWN" ? 503 : 409,
      recorded.message || "Conversation ownership changed while opening. Refresh the sidebar and try again.",
      { code },
    );
  }

  function assertResumedTabMatches(tab, verified, { expectedGeneration = null, expectedActivation = null } = {}) {
    if (!tab || typeof tab !== "object" || tab.closing) {
      throw historyError(409, "Saved session is no longer open. Refresh the sidebar and try again.", { code: "STALE_IDENTITY" });
    }
    const strict = typeof verifyOpenOwner === "function";
    const live = verifyLiveOwner(verified);
    if (strict) {
      if (live.status !== "match" || live.tab !== tab) {
        throw historyError(
          409,
          live.message || "Conversation ownership changed while opening. Refresh the sidebar and try again.",
          { code: live.code || "SESSION_IDENTITY_MISMATCH" },
        );
      }
      if (
        expectedGeneration !== null
        && expectedGeneration !== undefined
        && live.generation !== undefined
        && live.generation !== null
        && live.generation !== expectedGeneration
      ) {
        throw historyError(409, "Conversation changed while opening. Refresh the sidebar and try again.", { code: "STALE_IDENTITY" });
      }
      if (expectedActivation && live.activation && !sameActivation(expectedActivation, live.activation)) {
        throw historyError(409, "Workspace changed while opening. Refresh the sidebar and try again.", { code: "STALE_ACTIVATION" });
      }
      return live;
    }
    if (live.status === "mismatch" || live.status === "conflict") {
      throw historyError(
        409,
        live.message || "Another conversation is already open for this session file path. Refresh the sidebar and try again.",
        { code: live.code || "SESSION_IDENTITY_MISMATCH" },
      );
    }
    if (live.status === "match" && live.tab !== tab) {
      throw historyError(409, "Another conversation now owns this session file path. Refresh the sidebar and try again.", { code: "SESSION_IDENTITY_MISMATCH" });
    }
    if (tab.organizationTarget?.kind === "saved") {
      const targetKey = tab.organizationTarget.path ? sessionPathKey(tab.organizationTarget.path) : "";
      if (tab.organizationTarget.sessionId !== verified.id || (targetKey && targetKey !== verified.key)) {
        throw historyError(409, "Conversation identity changed while opening. Refresh the sidebar and try again.", { code: "SESSION_IDENTITY_MISMATCH" });
      }
    }
    if (typeof tab.sessionId === "string" && tab.sessionId && tab.sessionId !== verified.id) {
      throw historyError(409, "Conversation identity changed while opening. Refresh the sidebar and try again.", { code: "SESSION_IDENTITY_MISMATCH" });
    }
    if (typeof tab.sessionFile === "string" && tab.sessionFile && sessionPathKey(tab.sessionFile) !== verified.key) {
      throw historyError(409, "Conversation path changed while opening. Refresh the sidebar and try again.", { code: "SESSION_IDENTITY_MISMATCH" });
    }
    return live;
  }

  async function inspectResumeFile(targetPath, {
    key,
    expectedSessionId = null,
    expectedCwd = null,
    keepHandle = false,
    catalogTitle = undefined,
    outsideMessage = "Session is outside the Pi session directory.",
  } = {}) {
    if (!isSessionPathAllowed(targetPath, [root])) {
      throw historyError(403, outsideMessage, { code: "OUTSIDE_SESSION_DIR" });
    }
    let linkStats;
    try {
      linkStats = await lstat(targetPath, { bigint: true });
    } catch (error) {
      if (error?.code === "ENOENT" || error?.code === "ENOTDIR") {
        throw historyError(404, reservations.wasDeleted(key) ? "This conversation was deleted." : "Saved session no longer exists.", { code: "MISSING" });
      }
      throw error;
    }
    if (linkStats.isSymbolicLink()) {
      throw historyError(403, "Session files that are symbolic links cannot be opened from the Web UI.", { code: "SYMLINK_FORBIDDEN" });
    }
    if (!linkStats.isFile()) {
      throw historyError(400, "sessionPath must point to a regular session file", { code: "INVALID_PATH" });
    }

    const canonicalRoot = await realpath(root).catch(() => null);
    let canonicalPath;
    try {
      canonicalPath = await realpath(targetPath);
    } catch (error) {
      if (error?.code === "ENOENT" || error?.code === "ENOTDIR") {
        throw historyError(404, reservations.wasDeleted(key) ? "This conversation was deleted." : "Saved session no longer exists.", { code: "MISSING" });
      }
      throw error;
    }
    if (!canonicalRoot || !canonicalPath.endsWith(".jsonl") || !isPathInsideCanonicalRoot(canonicalRoot, canonicalPath)) {
      throw historyError(403, outsideMessage, { code: "OUTSIDE_SESSION_DIR" });
    }
    const canonicalKey = sessionPathKey(canonicalPath);
    if (!canonicalKey || canonicalKey !== key) {
      throw historyError(409, "Saved session changed. Refresh the sidebar and try again.", { code: "SESSION_CHANGED" });
    }

    let handle;
    try {
      handle = await open(targetPath, READ_NOFOLLOW_FLAGS);
    } catch (error) {
      if (error?.code === "ELOOP") {
        throw historyError(403, "Session files that are symbolic links cannot be opened from the Web UI.", { code: "SYMLINK_FORBIDDEN" });
      }
      if (error?.code === "ENOENT" || error?.code === "ENOTDIR") {
        throw historyError(404, reservations.wasDeleted(key) ? "This conversation was deleted." : "Saved session no longer exists.", { code: "MISSING" });
      }
      throw error;
    }

    let released = false;
    const closeHandle = async () => {
      if (released) return;
      released = true;
      await handle.close().catch(() => {});
    };

    try {
      const beforeStats = await handle.stat({ bigint: true });
      if (!beforeStats.isFile() || !statsMatchExact(linkStats, beforeStats)) {
        throw historyError(409, "Saved session changed. Refresh the sidebar and try again.", { code: "SESSION_CHANGED" });
      }
      const toRead = Number(beforeStats.size < BigInt(RESUME_HEADER_READ_BYTES) ? beforeStats.size : BigInt(RESUME_HEADER_READ_BYTES));
      const buffer = Buffer.allocUnsafe(toRead);
      let filled = 0;
      while (filled < toRead) {
        const { bytesRead } = await handle.read(buffer, filled, toRead - filled, filled);
        if (!bytesRead) {
          throw historyError(409, "Saved session changed. Refresh the sidebar and try again.", { code: "SESSION_CHANGED" });
        }
        filled += bytesRead;
      }
      const newlineIndex = buffer.indexOf(10, 0);
      if (newlineIndex < 0 && beforeStats.size > BigInt(RESUME_HEADER_READ_BYTES)) {
        throw historyError(409, "Cannot read the saved session header.", { code: "INVALID_HEADER" });
      }
      const firstLine = (newlineIndex >= 0 ? buffer.subarray(0, newlineIndex) : buffer.subarray(0, filled))
        .toString("utf8")
        .replace(/\r$/, "");
      let header;
      try {
        header = JSON.parse(firstLine);
      } catch {
        throw historyError(409, "Cannot read the saved session header.", { code: "INVALID_HEADER" });
      }
      if (
        header?.type !== "session"
        || typeof header.id !== "string"
        || !header.id
        || typeof header.cwd !== "string"
        || !path.isAbsolute(header.cwd)
      ) {
        throw historyError(409, "Saved session changed. Refresh the sidebar and try again.", { code: "INVALID_HEADER" });
      }
      if ((expectedSessionId && header.id !== expectedSessionId) || (expectedCwd && header.cwd !== expectedCwd)) {
        throw historyError(409, "Saved session changed. Refresh the sidebar and try again.", { code: "SESSION_IDENTITY_MISMATCH" });
      }

      const afterStats = await handle.stat({ bigint: true });
      const afterPath = await lstat(targetPath, { bigint: true }).catch(() => null);
      if (
        !afterStats.isFile()
        || !afterPath
        || afterPath.isSymbolicLink()
        || !afterPath.isFile()
        || !statsMatchExact(beforeStats, afterStats)
        || !statsMatchExact(afterStats, afterPath)
      ) {
        throw historyError(409, "Saved session changed. Refresh the sidebar and try again.", { code: "SESSION_CHANGED" });
      }

      if (await sessionFolderMissing(header.cwd)) {
        throw historyError(404, "The original working folder is missing. Restore it and refresh the sidebar to reopen this session.", { code: "MISSING_WORKING_FOLDER" });
      }

      const verified = {
        path: canonicalPath,
        key: canonicalKey,
        id: header.id,
        cwd: header.cwd,
        revision: sessionFileRevision(afterStats),
        ...(catalogTitle !== undefined ? { title: catalogTitle } : {}),
      };
      if (!keepHandle) {
        await closeHandle();
        return { verified, handle: null };
      }
      return { verified, handle, closeHandle };
    } catch (error) {
      await closeHandle();
      throw error;
    }
  }

  /**
   * Single verified Pi Resume operation shared by sidebar (`POST /api/tabs/history`)
   * and picker (`POST /api/switch-session`). Holds the canonical path reservation
   * while verifying the file, header identity, working folder, and any live or
   * pending owner; prepares snapshots only for a verified new launch; re-verifies
   * before spawning; and records organization once.
   */
  async function resumeSaved({
    sessionPath,
    sessionId,
    requireCatalog = false,
    prepareSnapshot,
    source = "sidebar",
  } = {}) {
    let targetPath;
    let expectedSessionId = null;
    let expectedCwd = null;
    let catalogTitle;
    const outsideMessage = source === "picker"
      ? "sessionPath must stay inside the Pi session directory"
      : "Session is outside the Pi session directory.";

    if (requireCatalog) {
      if (typeof sessionPath !== "string" || !sessionPath.trim() || typeof sessionId !== "string" || !sessionId.trim()) {
        throw historyError(409, "Refresh the sidebar before opening this session.", { code: "STALE_CATALOG" });
      }
      const entry = findEntry(sessionPath);
      if (!entry || entry.id !== sessionId) {
        throw historyError(409, "Refresh the sidebar before opening this session.", { code: "STALE_CATALOG" });
      }
      const requestedNormalized = normalizeSessionFilePath(sessionPath);
      if (requestedNormalized && requestedNormalized !== entry.path) {
        const requestedLink = await lstat(requestedNormalized).catch(() => null);
        if (requestedLink?.isSymbolicLink()) {
          throw historyError(403, "Session files that are symbolic links cannot be opened from the Web UI.", { code: "SYMLINK_FORBIDDEN" });
        }
      }
      if (!isSessionPathAllowed(entry.path, [root])) {
        throw historyError(403, outsideMessage, { code: "OUTSIDE_SESSION_DIR" });
      }
      targetPath = entry.path;
      expectedSessionId = entry.id;
      expectedCwd = entry.cwd;
      catalogTitle = entry.title;
    } else {
      targetPath = normalizeSessionFilePath(sessionPath);
      if (!targetPath) {
        throw historyError(400, "sessionPath is required", { code: "INVALID_PATH" });
      }
      if (!targetPath.endsWith(".jsonl")) {
        throw historyError(400, "sessionPath must point to a .jsonl session file", { code: "INVALID_PATH" });
      }
      if (sessionId !== undefined && sessionId !== null) {
        if (typeof sessionId !== "string" || !sessionId.trim()) {
          throw historyError(400, "sessionId must be a non-empty string", { code: "INVALID_SESSION_ID" });
        }
        expectedSessionId = sessionId.trim();
      }
      if (!isSessionPathAllowed(targetPath, [root])) {
        throw historyError(403, outsideMessage, { code: "OUTSIDE_SESSION_DIR" });
      }
    }

    const key = sessionPathKey(targetPath);
    if (!key) {
      throw historyError(400, "sessionPath is required", { code: "INVALID_PATH" });
    }
    if (reservations.isMutating(key)) {
      throw historyError(409, "This conversation is being changed. Refresh the sidebar and try again.", { code: "TARGET_BUSY" });
    }

    // Reject symlink files before inspecting or joining the target file's reservation.
    const preLink = await lstat(targetPath).catch(() => null);
    if (preLink?.isSymbolicLink()) {
      throw historyError(403, "Session files that are symbolic links cannot be opened from the Web UI.", { code: "SYMLINK_FORBIDDEN" });
    }
    if (reservations.isMutating(key)) {
      throw historyError(409, "This conversation is being changed. Refresh the sidebar and try again.", { code: "TARGET_BUSY" });
    }

    const pendingInfo = reservations.pendingOpenInfo(key);
    if (pendingInfo) {
      const meta = pendingInfo.meta;
      if (meta?.kind !== "resume" && meta?.kind !== "undo") {
        throw historyError(409, "This conversation is being opened. Try again when it has opened.", { code: "TARGET_BUSY" });
      }
      if (meta.expectedSessionId && expectedSessionId && meta.expectedSessionId !== expectedSessionId) {
        throw historyError(409, "Saved session changed. Refresh the sidebar and try again.", { code: "SESSION_IDENTITY_MISMATCH" });
      }
      let pendingIdentity;
      try {
        pendingIdentity = await meta.identityReady;
      } catch {
        throw historyError(409, "This conversation is being opened. Refresh the sidebar and try again.", { code: "TARGET_BUSY" });
      }
      if (
        !pendingIdentity
        || (pendingIdentity.key && pendingIdentity.key !== key)
        || (expectedSessionId && pendingIdentity.id !== expectedSessionId)
        || (expectedCwd && pendingIdentity.cwd && pendingIdentity.cwd !== expectedCwd)
      ) {
        throw historyError(409, "Saved session changed. Refresh the sidebar and try again.", { code: "SESSION_IDENTITY_MISMATCH" });
      }
      // Independently verify the current file on disk matches the pending launch's
      // verified identity before joining, so a replacement or legacy path-only caller
      // can never join a stale in-flight launch.
      const inspectedJoin = await inspectResumeFile(targetPath, {
        key,
        expectedSessionId: expectedSessionId || pendingIdentity.id,
        expectedCwd: expectedCwd || pendingIdentity.cwd,
        keepHandle: false,
        catalogTitle,
        outsideMessage,
      });
      const tab = await pendingInfo.promise;
      const verifiedJoin = inspectedJoin.verified;
      const liveAfter = assertResumedTabMatches(tab, verifiedJoin);
      return {
        tab,
        launched: false,
        reused: true,
        joinedPending: true,
        verifiedSaved: verifiedJoin,
        ownerGeneration: liveAfter.generation ?? null,
        ownerActivation: liveAfter.activation ?? null,
        snapshotMessages: null,
      };
    }

    let resolveIdentity;
    let rejectIdentity;
    let identitySettled = false;
    const identityReady = new Promise((resolve, reject) => {
      resolveIdentity = resolve;
      rejectIdentity = reject;
    });
    identityReady.catch(() => {});

    const resultPromise = Promise.resolve().then(async () => {
      try {
        const inspected = await inspectResumeFile(targetPath, {
          key,
          expectedSessionId,
          expectedCwd,
          keepHandle: typeof prepareSnapshot === "function",
          catalogTitle,
          outsideMessage,
        });
        const { verified, handle, closeHandle } = inspected;
        identitySettled = true;
        resolveIdentity(verified);

        let snapshotMessages = null;
        let sessionName;
        try {
          const owner = verifyLiveOwner(verified);
          if (owner.status === "match") {
            const expectedGeneration = owner.generation ?? null;
            const expectedActivation = owner.activation ?? null;
            if (closeHandle) await closeHandle();
            if (typeof onResumed === "function") {
              const recorded = await onResumed({
                tab: owner.tab,
                verifiedSaved: { path: verified.path, sessionId: verified.id },
                launched: false,
                needsReconcile: Boolean(owner.needsReconcile),
              });
              assertOnResumedOutcome(recorded);
            }
            const liveAfter = assertResumedTabMatches(owner.tab, verified, { expectedGeneration, expectedActivation });
            return {
              tab: owner.tab,
              launched: false,
              reused: true,
              joinedPending: false,
              verifiedSaved: verified,
              ownerGeneration: liveAfter.generation ?? expectedGeneration,
              ownerActivation: liveAfter.activation ?? expectedActivation,
              snapshotMessages: null,
            };
          }
          if (owner.status !== "none") {
            throw historyError(
              409,
              owner.message || "Another conversation is already open for this session file path. Refresh the sidebar and try again.",
              { code: owner.code || "SESSION_IDENTITY_MISMATCH" },
            );
          }

          if (typeof prepareSnapshot === "function") {
            const prepared = await prepareSnapshot(handle, verified);
            if (Array.isArray(prepared)) {
              snapshotMessages = prepared;
            } else if (prepared && typeof prepared === "object") {
              if (Array.isArray(prepared.messages)) snapshotMessages = prepared.messages;
              if (typeof prepared.sessionName === "string" && prepared.sessionName.trim()) {
                sessionName = prepared.sessionName.trim();
              }
            }
          }
        } finally {
          if (closeHandle) await closeHandle();
        }

        let launchRevision = verified.revision;
        if (typeof prepareSnapshot === "function") {
          if (reservations.isMutating(verified.key)) {
            throw historyError(409, "This conversation is being changed. Refresh the sidebar and try again.", { code: "TARGET_BUSY" });
          }
          const rechecked = await inspectResumeFile(verified.path, {
            key: verified.key,
            expectedSessionId: verified.id,
            expectedCwd: verified.cwd,
            keepHandle: false,
            catalogTitle: verified.title,
            outsideMessage,
          });
          if (rechecked.verified.revision !== verified.revision) {
            snapshotMessages = null;
            launchRevision = rechecked.verified.revision;
          }
          const ownerAfterPrep = verifyLiveOwner(verified);
          if (ownerAfterPrep.status === "match") {
            const expectedGeneration = ownerAfterPrep.generation ?? null;
            const expectedActivation = ownerAfterPrep.activation ?? null;
            if (typeof onResumed === "function") {
              const recorded = await onResumed({
                tab: ownerAfterPrep.tab,
                verifiedSaved: { path: verified.path, sessionId: verified.id },
                launched: false,
                needsReconcile: Boolean(ownerAfterPrep.needsReconcile),
              });
              assertOnResumedOutcome(recorded);
            }
            const liveAfter = assertResumedTabMatches(ownerAfterPrep.tab, verified, { expectedGeneration, expectedActivation });
            return {
              tab: ownerAfterPrep.tab,
              launched: false,
              reused: true,
              joinedPending: false,
              verifiedSaved: verified,
              ownerGeneration: liveAfter.generation ?? expectedGeneration,
              ownerActivation: liveAfter.activation ?? expectedActivation,
              snapshotMessages: null,
            };
          }
          if (ownerAfterPrep.status !== "none") {
            throw historyError(
              409,
              ownerAfterPrep.message || "Another conversation is already open for this session file path. Refresh the sidebar and try again.",
              { code: ownerAfterPrep.code || "SESSION_IDENTITY_MISMATCH" },
            );
          }
        }

        const beforeLaunch = () => {
          if (reservations.isMutating(verified.key)) {
            throw historyError(409, "This conversation is being changed. Refresh the sidebar and try again.", { code: "TARGET_BUSY" });
          }
          if (!sessionFileMatchesRevisionSync(verified.path, launchRevision)) {
            throw historyError(409, "Saved session changed. Refresh the sidebar and try again.", { code: "SESSION_CHANGED" });
          }
          const liveNow = verifyLiveOwner(verified);
          if (liveNow.status !== "none") {
            throw historyError(
              409,
              liveNow.message || "Another conversation is already open for this session file path. Refresh the sidebar and try again.",
              { code: liveNow.code || "SESSION_IDENTITY_MISMATCH" },
            );
          }
        };
        beforeLaunch();

        const hasSnapshot = Boolean(snapshotMessages?.length);
        const deferPrime = source === "picker" ? hasSnapshot : true;
        const tab = await resume(verified, {
          deferPrime,
          verifiedSaved: { path: verified.path, sessionId: verified.id },
          sessionName,
          hasSnapshot,
          source,
          beforeLaunch,
        });
        const liveAfterLaunch = assertResumedTabMatches(tab, verified);
        return {
          tab,
          launched: true,
          reused: false,
          joinedPending: false,
          verifiedSaved: verified,
          ownerGeneration: liveAfterLaunch.generation ?? null,
          ownerActivation: liveAfterLaunch.activation ?? null,
          snapshotMessages: hasSnapshot ? snapshotMessages : null,
        };
      } catch (error) {
        if (!identitySettled) {
          identitySettled = true;
          rejectIdentity(error);
        }
        throw error;
      }
    });

    const tabPromise = resultPromise.then((res) => res.tab);
    tabPromise.catch(() => {});
    reservations.trackOpen(key, tabPromise, {
      kind: "resume",
      expectedSessionId,
      expectedCwd,
      identityReady,
      resultPromise,
    });
    const result = await resultPromise;
    assertResumedTabMatches(result.tab, result.verifiedSaved, {
      expectedGeneration: result.ownerGeneration,
      expectedActivation: result.ownerActivation,
    });
    return result;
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
    resumeSaved,
    async open({ sessionPath, sessionId }, prepareSnapshot) {
      const result = await resumeSaved({
        sessionPath,
        sessionId,
        requireCatalog: true,
        prepareSnapshot,
        source: "sidebar",
      });
      return result.tab;
    },
  };
}
