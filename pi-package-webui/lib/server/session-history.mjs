import { open, stat } from "node:fs/promises";
import path from "node:path";
import { canonicalSessionPath, isSessionPathAllowed } from "../session-actions.mjs";
import { scanSessionHistory, sessionFolderMissing } from "./session-history-scanner.mjs";

function historyError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

export async function listSessionHistory({ root, customDir }) {
  return scanSessionHistory({ root, customDir });
}

// Bound both the extra read and the synchronous SDK projection on the server.
const MAX_SNAPSHOT_BYTES = 8 * 1024 * 1024;

export async function readSavedSessionSnapshot(file, entry, sdk) {
  if (!sdk.parseSessionEntries || !sdk.migrateSessionEntries || !sdk.buildSessionContext) return null;
  const before = await file.stat();
  if (!before.isFile() || before.size > MAX_SNAPSHOT_BYTES) return null;
  const bytes = Buffer.alloc(before.size);
  const { bytesRead } = await file.read(bytes, 0, bytes.length, 0);
  const after = await file.stat();
  if (bytesRead !== before.size || before.size !== after.size ||
      before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs) return null;

  const parsed = sdk.parseSessionEntries(bytes.toString("utf8"));
  const header = parsed[0];
  if (header?.type !== "session" || header.id !== entry.id || header.cwd !== entry.cwd) return null;
  sdk.migrateSessionEntries(parsed);
  const entries = parsed.slice(1);
  const byId = new Map();
  // Pi walks parent links without a cycle guard. Only project append-only trees.
  for (const item of entries) {
    if (!item?.id || item.type === "session" || byId.has(item.id) ||
        (item.parentId && !byId.has(item.parentId))) return null;
    byId.set(item.id, item);
  }
  return sdk.buildSessionContext(entries, entries.at(-1)?.id, byId).messages;
}

export function createSessionHistory({ root, customDir, findOpen, resume }) {
  const opening = new Map();
  const scanCache = new Map();
  let catalog = new Map();
  let loading;

  async function openOnce(sessionPath, launch) {
    if (!sessionPath) return launch();
    const key = canonicalSessionPath(sessionPath);
    if (opening.has(key)) return opening.get(key);
    const current = findOpen(key);
    if (current) return current;
    const pending = Promise.resolve().then(launch).finally(() => opening.delete(key));
    opening.set(key, pending);
    return pending;
  }

  async function openSavedSession(entry, prepareSnapshot) {
    if (!isSessionPathAllowed(entry.path, [root])) throw historyError(403, "Session is outside the Pi session directory.");
    const info = await stat(entry.path).catch(() => null);
    if (!info?.isFile()) throw historyError(404, "Saved session no longer exists.");
    // SessionManager.open can migrate a file or create a new session. Validate
    // the selected identity read-only before asking Pi to resume it.
    const file = await open(entry.path, "r");
    let deferPrime = false;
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
      if (prepareSnapshot) deferPrime = await prepareSnapshot(file, entry);
    } finally {
      await file.close();
    }
    return findOpen(entry.path) || resume(entry, { deferPrime });
  }

  return {
    openOnce,
    list() {
      // A mutation can finish while a scan is still reading the old file.
      // A later request must observe a scan that started after that mutation.
      const next = (loading || Promise.resolve()).catch(() => {}).then(() => scanSessionHistory({ root, customDir, cache: scanCache })).then(entries => {
        catalog = new Map(entries.map(entry => [entry.path, entry]));
        return entries;
      }).finally(() => { if (loading === next) loading = null; });
      loading = next;
      return next;
    },
    async open({ sessionPath, sessionId }, prepareSnapshot) {
      const entry = catalog.get(sessionPath);
      if (!entry || entry.id !== sessionId) throw historyError(409, "Refresh the sidebar before opening this session.");
      return openOnce(sessionPath, () => openSavedSession(entry, prepareSnapshot));
    },
  };
}
