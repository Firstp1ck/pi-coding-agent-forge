import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { lstatSync } from "node:fs";
import { lstat, open, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { normalizeSessionFilePath, sessionPathKey } from "../session-actions.mjs";
import { sessionFileRevision } from "./session-history-scanner.mjs";

export { sessionFileRevision };

const HEADER_READ_BYTES = 64 * 1024;

export function sessionActionError(statusCode, message, extra = {}) {
  return Object.assign(new Error(message), { statusCode, ...extra });
}

function revisionsEqual(a, b) {
  const left = Buffer.from(String(a || ""));
  const right = Buffer.from(String(b || ""));
  return left.length > 0 && left.length === right.length && timingSafeEqual(left, right);
}

async function canonicalRoots(roots) {
  const resolved = await Promise.all((roots || []).filter(Boolean).map((root) => realpath(root).catch(() => null)));
  return resolved.filter(Boolean);
}

function isInside(root, target) {
  const relative = path.relative(root, target);
  return Boolean(relative) && !relative.startsWith("..") && !path.isAbsolute(relative);
}

/**
 * Validate a saved conversation file read-only before a mutation.
 *
 * Requires a regular, non-symlink `.jsonl` file whose canonical path stays
 * under one of `roots` (linked profile roots are resolved first), whose open
 * handle and fresh path stat describe the same file, and whose header carries
 * `sessionId` (and `cwd` when given). When `revision` is given, both the handle
 * and the path stat must match it.
 *
 * Throws status errors: 400 invalid input, 403 outside roots or symlink,
 * 404 missing, 409 changed. Resolves `{ path, revision, header, stats }`.
 */
export async function inspectSessionFile(sessionPath, { roots, sessionId, cwd, revision } = {}) {
  const target = normalizeSessionFilePath(sessionPath);
  if (!target || !target.endsWith(".jsonl")) throw sessionActionError(400, "sessionPath must point to a .jsonl session file");
  const link = await lstat(target).catch(() => null);
  if (!link) throw sessionActionError(404, "Saved session no longer exists.", { code: "missing" });
  if (link.isSymbolicLink()) throw sessionActionError(403, "Session files that are symbolic links cannot be changed from the Web UI.");
  if (!link.isFile()) throw sessionActionError(400, "sessionPath must point to a regular session file");
  const resolved = await realpath(target).catch(() => null);
  const allowed = await canonicalRoots(roots);
  if (!resolved || !allowed.some((root) => isInside(root, resolved))) {
    throw sessionActionError(403, "sessionPath must stay inside the Pi session directory");
  }

  const handle = await open(target, "r").catch((error) => {
    if (error?.code === "ENOENT") throw sessionActionError(404, "Saved session no longer exists.", { code: "missing" });
    throw error;
  });
  try {
    const handleStats = await handle.stat({ bigint: true });
    const pathStats = await stat(target, { bigint: true }).catch(() => null);
    if (!pathStats) throw sessionActionError(404, "Saved session no longer exists.", { code: "missing" });
    const handleRevision = sessionFileRevision(handleStats);
    if (handleRevision !== sessionFileRevision(pathStats)) {
      throw sessionActionError(409, "Saved session changed. Refresh the sidebar and try again.", { code: "changed" });
    }
    if (revision !== undefined && !revisionsEqual(revision, handleRevision)) {
      throw sessionActionError(409, "Saved session changed. Refresh the sidebar and try again.", { code: "changed" });
    }
    const length = Number(handleStats.size < BigInt(HEADER_READ_BYTES) ? handleStats.size : BigInt(HEADER_READ_BYTES));
    const buffer = Buffer.alloc(length);
    const { bytesRead } = length ? await handle.read(buffer, 0, length, 0) : { bytesRead: 0 };
    let header = null;
    try { header = JSON.parse(buffer.toString("utf8", 0, bytesRead).split("\n", 1)[0]); }
    catch { header = null; }
    if (header?.type !== "session" || typeof header.id !== "string" || !header.id) {
      throw sessionActionError(409, "Cannot read the saved session header.", { code: "changed" });
    }
    if ((sessionId !== undefined && header.id !== sessionId) || (cwd !== undefined && header.cwd !== cwd)) {
      throw sessionActionError(409, "Saved session changed. Refresh the sidebar and try again.", { code: "changed" });
    }
    return { path: target, canonicalPath: resolved, revision: handleRevision, header, stats: handleStats };
  } finally {
    await handle.close().catch(() => {});
  }
}

/**
 * Synchronous last check before an irreversible step: true only when
 * `sessionPath` is still a regular, non-symlink file whose current revision
 * equals `revision`. It never throws; any doubt is `false`. Callers run the
 * full `inspectSessionFile` first and use this to close the gap after it.
 */
export function sessionFileMatchesRevisionSync(sessionPath, revision) {
  const target = normalizeSessionFilePath(sessionPath);
  if (!target) return false;
  let stats;
  try { stats = lstatSync(target, { bigint: true }); }
  catch { return false; }
  if (stats.isSymbolicLink() || !stats.isFile()) return false;
  return revisionsEqual(revision, sessionFileRevision(stats));
}

/**
 * Per-server reservations of canonical session paths.
 *
 * `opening` keys belong to launches (history open, Resume, Undo, workspace
 * load) and deduplicate concurrent opens of one conversation. `mutating` keys
 * belong to delete and offline rename. A key may hold only one kind at a time;
 * a conflicting request fails fast with 409 so a losing opener or writer never
 * recreates or rewrites a file another request is changing.
 *
 * `tombstones` remembers conversations this server deleted, so a launch that
 * lost the race reports the deletion instead of letting Pi create a new file at
 * the same path. Coordinates one WebUI server only; external writers do not
 * participate.
 */
export function createSessionPathReservations({ tombstoneLimit = 512 } = {}) {
  const opening = new Map();
  const openingMeta = new Map();
  const mutating = new Set();
  const tombstones = new Set();

  function busyError(kind) {
    return sessionActionError(409, kind === "mutating"
      ? "This conversation is being changed. Refresh the sidebar and try again."
      : "This conversation is being opened. Try again when it has opened.", { code: "busy" });
  }

  return {
    key: sessionPathKey,
    /** Returns the pending launch for `key`, or null. */
    pendingOpen(key) {
      return opening.get(key) || null;
    },
    /** Returns `{ promise, meta }` for a pending launch on `key`, or null. */
    pendingOpenInfo(key) {
      const promise = opening.get(key);
      if (!promise) return null;
      return { promise, meta: openingMeta.get(key) || null };
    },
    isBusy(key) {
      return Boolean(key) && (opening.has(key) || mutating.has(key));
    },
    isMutating(key) {
      return Boolean(key) && mutating.has(key);
    },
    /** True while any delete or offline rename holds a key; a workspace replacement must wait. */
    hasMutations() {
      return mutating.size > 0;
    },
    /** Register a launch with optional identity metadata. Throws 409 while the key is busy. */
    trackOpen(key, pending, meta = null) {
      if (mutating.has(key)) throw busyError("mutating");
      if (opening.has(key)) throw busyError("opening");
      opening.set(key, pending);
      if (meta !== null && meta !== undefined) openingMeta.set(key, meta);
      pending.finally(() => {
        if (opening.get(key) === pending) {
          opening.delete(key);
          openingMeta.delete(key);
        }
      }).catch(() => {});
      return pending;
    },
    /**
     * Reserve keys for a mutation. Throws 409 if any key is opening or mutating.
     * Returns an idempotent release function that must run on every exit.
     */
    reserveMutation(keys) {
      const unique = [...new Set((keys || []).filter(Boolean))];
      for (const key of unique) {
        if (opening.has(key)) throw busyError("opening");
        if (mutating.has(key)) throw busyError("mutating");
      }
      for (const key of unique) mutating.add(key);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        for (const key of unique) mutating.delete(key);
      };
    },
    markDeleted(key) {
      if (!key) return;
      tombstones.delete(key);
      tombstones.add(key);
      while (tombstones.size > tombstoneLimit) tombstones.delete(tombstones.values().next().value);
    },
    wasDeleted(key) {
      return Boolean(key) && tombstones.has(key);
    },
    clearDeleted(key) {
      tombstones.delete(key);
    },
  };
}

/**
 * Boot-scoped action tokens for live tabs.
 *
 * A token has an identity part bound to boot, tab, conversation id and session
 * path key, and an activity part bound to the tab's current activity
 * fingerprint. Rename and title suggestions verify identity only; close and
 * delete verify both, so new work, new input or a replaced conversation makes
 * an older confirmation stale.
 */
export function createActionTokens({ bootIdentity, secret = randomBytes(32) } = {}) {
  const mac = (label, value) => createHmac("sha256", secret).update(`${label}\0${bootIdentity}\0${value}`).digest("base64url").slice(0, 22);
  function issue({ tabId, sessionId, sessionKey, activity }) {
    const identity = mac("identity", JSON.stringify([tabId, sessionId || "", sessionKey || ""]));
    const activityPart = mac("activity", JSON.stringify([tabId, activity || ""]));
    return `a1.${identity}.${activityPart}`;
  }
  function verify(token, input, { activity = true } = {}) {
    const expected = issue(input).split(".");
    const actual = String(token || "").split(".");
    if (actual.length !== 3 || actual[0] !== "a1") return false;
    const same = (a, b) => {
      const left = Buffer.from(a);
      const right = Buffer.from(b);
      return left.length === right.length && timingSafeEqual(left, right);
    };
    if (!same(actual[1], expected[1])) return false;
    return !activity || same(actual[2], expected[2]);
  }
  return { issue, verify };
}
