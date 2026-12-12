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

  async function openSavedSession(entry) {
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
    } finally {
      await file.close();
    }
    if (await sessionFolderMissing(entry.cwd)) {
      throw historyError(404, "The original working folder is missing. Restore it and refresh the sidebar to reopen this session.");
    }
    return findOpen(entry.path) || resume(entry);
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
    async open({ sessionPath, sessionId }) {
      const entry = catalog.get(sessionPath);
      if (!entry || entry.id !== sessionId) throw historyError(409, "Refresh the sidebar before opening this session.");
      return openOnce(sessionPath, () => openSavedSession(entry));
    },
  };
}
