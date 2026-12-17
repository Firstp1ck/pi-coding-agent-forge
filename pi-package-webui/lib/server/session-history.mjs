import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { canonicalSessionPath, isSessionPathAllowed, sessionPathKey } from "../session-actions.mjs";
import { createSessionPathReservations } from "./session-file-actions.mjs";
import { scanSessionHistory, sessionFolderMissing } from "./session-history-scanner.mjs";

const HISTORY_CACHE_VERSION = 1;
// A scan that overlapped a mutation is repeated so no response reflects the
// file before the mutation. Bound the retries so a busy writer cannot stall it.
const MAX_SCAN_ATTEMPTS = 3;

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
  return process.platform === "win32" ? file.toLowerCase() : file;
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

function isValidCachedScanMeta(meta) {
  if (meta === null) return true;
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return false;
  if (typeof meta.missingFolderCwd === "string") return true;
  return typeof meta.id === "string"
    && typeof meta.cwd === "string"
    && typeof meta.title === "string"
    && typeof meta.modified === "string"
    && typeof meta.hasMessages === "boolean";
}

async function loadDiskScanCache(cacheFile, expectedRoot, flat, scanCache) {
  if (!cacheFile) return;
  try {
    const raw = JSON.parse(await readFile(cacheFile, "utf8"));
    if (raw?.version !== HISTORY_CACHE_VERSION || raw.root !== expectedRoot || raw.flat !== flat || !Array.isArray(raw.entries)) return;
    for (const row of raw.entries) {
      if (!Array.isArray(row) || row.length !== 3) continue;
      const [file, statTuple, meta] = row;
      if (typeof file !== "string" || !Array.isArray(statTuple) || statTuple.length !== 5) continue;
      if (!isValidCachedScanMeta(meta)) continue;
      const stats = {
        dev: BigInt(statTuple[0]),
        ino: BigInt(statTuple[1]),
        size: BigInt(statTuple[2]),
        mtimeNs: BigInt(statTuple[3]),
        ctimeNs: BigInt(statTuple[4]),
      };
      scanCache.set(file, { stats, meta });
    }
  } catch {
    scanCache.clear();
  }
}

async function saveDiskScanCache(cacheFile, expectedRoot, flat, scanCache) {
  if (!cacheFile) return;
  const entries = [];
  for (const [file, { stats, meta }] of scanCache) {
    entries.push([
      file,
      [String(stats.dev), String(stats.ino), String(stats.size), String(stats.mtimeNs), String(stats.ctimeNs)],
      meta,
    ]);
  }
  const payload = JSON.stringify({ version: HISTORY_CACHE_VERSION, root: expectedRoot, flat, entries });
  const dir = path.dirname(cacheFile);
  const tmpFile = `${cacheFile}.${process.pid}.${Date.now()}.tmp`;
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(tmpFile, payload, { encoding: "utf8", mode: 0o600 });
    await rename(tmpFile, cacheFile);
  } catch {
    await rm(tmpFile, { force: true }).catch(() => {});
  }
}

/**
 * Saved-session catalog for one WebUI server.
 *
 * `reservations` (from `createSessionPathReservations`) is shared with every
 * other path that opens or mutates saved sessions, so launches, deletes and
 * offline renames of one canonical file never overlap. `invalidate()` must run
 * after each mutation: it drops the file from the catalog and scan cache,
 * forces any overlapping scan to repeat, and orders the corrected disk-cache
 * write after older writes.
 */
export function createSessionHistory({ root, customDir, cacheFile, findOpen, resume, reservations = createSessionPathReservations(), onFileScan }) {
  const scanCache = new Map();
  const flat = Boolean(customDir);
  let catalog = new Map();
  let catalogByKey = new Map();
  let loading;
  let diskCacheLoaded = false;
  let diskSaveChain = Promise.resolve();
  let mutationGeneration = 0;

  function scheduleDiskCacheSave() {
    if (!cacheFile) return;
    const snapshot = new Map(scanCache);
    diskSaveChain = diskSaveChain
      .catch(() => {})
      .then(() => saveDiskScanCache(cacheFile, root, flat, snapshot));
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

  return {
    openOnce,
    reservations,
    findEntry,
    peek(sessionPath) {
      return catalog.get(sessionPath) || null;
    },
    flushCache() {
      return diskSaveChain;
    },
    /**
     * Forget mutated files. Overlapping scans repeat, the catalog and scan
     * cache drop the files, and the corrected disk cache is written after any
     * write that an older scan scheduled.
     */
    invalidate(sessionPaths = []) {
      mutationGeneration += 1;
      const keys = new Set(sessionPaths.filter(Boolean).map((item) => sessionPathKey(item)));
      if (!keys.size) return;
      for (const [file] of catalog) if (keys.has(scannedPathKey(file))) catalog.delete(file);
      for (const key of keys) catalogByKey.delete(key);
      let removed = false;
      for (const file of [...scanCache.keys()]) {
        if (keys.has(scannedPathKey(file))) {
          scanCache.delete(file);
          removed = true;
        }
      }
      if (removed) scheduleDiskCacheSave();
    },
    list() {
      // A mutation can finish while a scan is still reading the old file.
      // A later request must observe a scan that started after that mutation.
      const next = (loading || Promise.resolve()).catch(() => {}).then(async () => {
        if (cacheFile && !diskCacheLoaded) {
          diskCacheLoaded = true;
          await loadDiskScanCache(cacheFile, root, flat, scanCache);
        }
        for (let attempt = 1; ; attempt += 1) {
          const generation = mutationGeneration;
          let mutated = false;
          const entries = await scanSessionHistory({
            root,
            customDir,
            cache: scanCache,
            onFileScan,
            withRevision: true,
            onCacheMutation: () => { mutated = true; },
          });
          if (generation !== mutationGeneration) {
            if (attempt < MAX_SCAN_ATTEMPTS) continue;
            throw historyError(503, "Saved sessions changed while loading. Refresh the sidebar.");
          }
          catalog = new Map(entries.map(entry => [entry.path, entry]));
          catalogByKey = new Map(entries.map(entry => [scannedPathKey(entry.path), entry]));
          if (mutated && cacheFile) scheduleDiskCacheSave();
          return entries;
        }
      }).finally(() => { if (loading === next) loading = null; });
      loading = next;
      return next;
    },
    async open({ sessionPath, sessionId }, prepareSnapshot) {
      const entry = findEntry(sessionPath);
      if (!entry || entry.id !== sessionId) throw historyError(409, "Refresh the sidebar before opening this session.");
      return openOnce(entry.path, () => openSavedSession(entry, prepareSnapshot), { requireFile: true });
    },
  };
}
