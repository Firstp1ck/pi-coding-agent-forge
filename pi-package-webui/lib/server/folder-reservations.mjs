import { realpathSync } from "node:fs";
import path from "node:path";
import { pathInside } from "../git-worktrees.mjs";

/** The real path, also for a folder that does not exist yet. Synchronous, so a check and what it allows cannot be separated. */
function canonicalFolder(folder) {
  const missing = [];
  for (let current = path.resolve(folder); ; current = path.dirname(current)) {
    try {
      return path.join(realpathSync(current), ...missing);
    } catch (error) {
      if (path.dirname(current) === current) throw error;
      missing.unshift(path.basename(current));
    }
  }
}

const overlap = (left, right) => pathInside(left, right) || pathInside(right, left);

/**
 * Keeps a rewind and everything else that Web UI does in the same folder apart.
 *
 * Work that may change files or a session registers a use for as long as it
 * runs. A rewind takes a hold. Neither can start while the other overlaps it,
 * so work that was admitted earlier and is still pending also blocks a rewind.
 */
export function createFolderReservations({ makeHttpError }) {
  const uses = new Set();
  const holds = new Set();
  const conflicts = (hold, use) => (use.tabId && use.tabId === hold.tabId) || hold.folders.some((folder) => overlap(folder, use.folder));

  /** @returns a function that ends the use and may be called more than once. */
  function use({ folder, tabId = "" }) {
    const entry = { folder: canonicalFolder(folder), tabId };
    for (const hold of holds) if (conflicts(hold, entry)) throw makeHttpError(409, hold.message);
    uses.add(entry);
    return () => { uses.delete(entry); };
  }

  function assertFree(candidate, own = null) {
    for (const entry of uses) if (conflicts(candidate, entry)) throw makeHttpError(409, "Something else in this thread or its folder is still starting or finishing. Try again in a moment.");
    for (const other of holds) {
      if (other === own) continue;
      if (other.tabId === candidate.tabId || candidate.folders.some((folder) => conflicts(other, { folder }))) throw makeHttpError(409, other.message);
    }
  }

  /** Hold a thread. `addFolder` extends the hold to every overlapping folder. */
  function hold({ tabId, message }) {
    const entry = { tabId, message, folders: [] };
    assertFree(entry);
    holds.add(entry);
    return {
      addFolder(folder) {
        const folders = [canonicalFolder(folder)];
        assertFree({ ...entry, folders }, entry);
        entry.folders.push(...folders);
      },
      release() { holds.delete(entry); },
    };
  }

  return { use, hold };
}
