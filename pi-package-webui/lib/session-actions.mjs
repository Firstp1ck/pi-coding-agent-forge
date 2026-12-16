import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { lstat, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { SessionManager } from "@earendil-works/pi-coding-agent";

const SESSION_DIR_BLOCK_MESSAGE = "sessionPath must stay inside the Pi session directory";

export function normalizeSessionFilePath(value) {
  const text = String(value || "").trim();
  return text ? path.resolve(text) : "";
}

/**
 * Resolve symlinks where possible so confinement checks compare canonical paths.
 * For paths that do not exist yet (e.g. a brand-new session file), realpath the
 * nearest existing ancestor and re-append the rest, so a symlinked session
 * directory (such as ~/.pi pointing into a dotfiles repo) still canonicalizes
 * instead of silently comparing against the unresolved path.
 */
export function canonicalSessionPath(value) {
  const resolved = normalizeSessionFilePath(value);
  if (!resolved) return "";
  try {
    return realpathSync(resolved);
  } catch {
    const tail = [];
    let current = resolved;
    while (true) {
      const parent = path.dirname(current);
      if (parent === current) return resolved;
      tail.unshift(path.basename(current));
      current = parent;
      try {
        return path.join(realpathSync(current), ...tail);
      } catch {
        // keep walking up
      }
    }
  }
}

/**
 * Comparison key for one saved conversation file.
 *
 * Uses the native realpath so Windows short names and drive-letter case
 * collapse onto the same key, and folds case on Windows where the file system
 * treats differently cased names as one file. Use it only to compare or index
 * paths; never open or mutate the returned string.
 */
export function sessionPathKey(value) {
  const resolved = normalizeSessionFilePath(value);
  if (!resolved) return "";
  let canonical;
  try {
    canonical = realpathSync.native(resolved);
  } catch {
    canonical = canonicalSessionPath(resolved);
  }
  return process.platform === "win32" ? canonical.toLowerCase() : canonical;
}

/** Empty/missing allowedDirs means no confinement is configured for this call. */
export function isSessionPathAllowed(sessionPath, allowedDirs = []) {
  const dirs = (allowedDirs || []).map((dir) => canonicalSessionPath(dir)).filter(Boolean);
  if (!dirs.length) return true;
  const target = canonicalSessionPath(sessionPath);
  if (!target) return false;
  return dirs.some((dir) => {
    const relative = path.relative(dir, target);
    return Boolean(relative) && !relative.startsWith("..") && !path.isAbsolute(relative);
  });
}

export function collectOpenSessionFiles(tabs = []) {
  const files = new Set();
  for (const tab of tabs) {
    for (const candidate of [tab?.lastState?.sessionFile, tab?.sessionFile]) {
      const normalized = normalizeSessionFilePath(candidate);
      if (normalized) files.add(normalized);
    }
  }
  return files;
}

export function validateSessionDelete(sessionPath, { openSessionFiles, currentSessionFile, confirmed, allowedDirs } = {}) {
  if (confirmed !== true) {
    return {
      allowed: false,
      reason: "confirmation_required",
      message: "Session delete requires explicit confirmation (confirmed: true).",
    };
  }

  const target = normalizeSessionFilePath(sessionPath);
  if (!target) {
    return { allowed: false, reason: "invalid_path", message: "sessionPath is required" };
  }
  if (!target.endsWith(".jsonl")) {
    return { allowed: false, reason: "invalid_path", message: "sessionPath must point to a .jsonl session file" };
  }
  if (!isSessionPathAllowed(target, allowedDirs)) {
    return { allowed: false, reason: "outside_session_dir", message: SESSION_DIR_BLOCK_MESSAGE };
  }
  if (openSessionFiles?.has(target)) {
    return {
      allowed: false,
      reason: "session_in_use",
      message: "Cannot delete a session that is open in a Web UI tab. Close that tab first.",
    };
  }
  const activePath = normalizeSessionFilePath(currentSessionFile);
  if (activePath && activePath === target) {
    return {
      allowed: false,
      reason: "active_session",
      message: "Cannot delete the active session for this tab. Switch to another session first.",
    };
  }
  return { allowed: true, sessionPath: target };
}

export async function renameSessionMetadata(sessionPath, name, sessionDir, { allowedDirs } = {}) {
  const trimmed = String(name || "").trim();
  if (!trimmed) throw new Error("name is required");
  const targetPath = normalizeSessionFilePath(sessionPath);
  if (!targetPath.endsWith(".jsonl")) throw new Error("sessionPath must point to a .jsonl session file");
  if (!isSessionPathAllowed(targetPath, allowedDirs)) throw new Error(SESSION_DIR_BLOCK_MESSAGE);
  const targetStats = await stat(targetPath).catch(() => null);
  if (!targetStats?.isFile()) throw new Error(`Session file not found: ${targetPath}`);

  const manager = SessionManager.open(targetPath, sessionDir);
  const previousName = manager.getSessionName();
  const entryId = manager.appendSessionInfo(trimmed);
  return {
    sessionPath: manager.getSessionFile() || targetPath,
    name: trimmed,
    entryId,
    previousName,
  };
}

export const DEFAULT_TRASH_TIMEOUT_MS = 15_000;
const TRASH_KILL_GRACE_MS = 1_000;

function removalError(code, message, details = {}) {
  return Object.assign(new Error(message), { code, ...details });
}

function runTrashCommand(targetPath, { command, args = [], timeoutMs }) {
  return new Promise((resolve) => {
    const trashArgs = [...args, ...(targetPath.startsWith("-") ? ["--", targetPath] : [targetPath])];
    let child;
    let settled = false;
    let stderr = "";
    let timer;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    try {
      child = spawn(command, trashArgs, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    } catch (error) {
      finish({ kind: error?.code === "ENOENT" ? "unavailable" : "failed", error });
      return;
    }
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk) => { stderr = (stderr + chunk).slice(-400); });
    child.once("error", (error) => finish({ kind: error?.code === "ENOENT" ? "unavailable" : "failed", error, stderr }));
    let timedOut = false;
    child.once("close", (code, signal) => finish(timedOut
      ? { kind: "timeout", stderr }
      : { kind: code === 0 ? "exited" : "failed", code, signal, stderr }));
    timer = setTimeout(() => {
      timedOut = true;
      try { child.kill("SIGKILL"); } catch { /* already gone */ }
      // A helper that ignores SIGKILL on an unresponsive mount must not hold the request.
      setTimeout(() => finish({ kind: "timeout", stderr }), TRASH_KILL_GRACE_MS).unref?.();
    }, timeoutMs);
    timer.unref?.();
  });
}

function trashFailureHint(result) {
  const parts = [];
  if (result.error?.message) parts.push(result.error.message);
  if (Number.isInteger(result.code)) parts.push(`exit ${result.code}`);
  if (result.signal) parts.push(result.signal);
  const stderr = String(result.stderr || "").trim();
  if (stderr) parts.push(stderr.split("\n")[0] || stderr);
  return parts.join(" · ").slice(0, 200);
}

/**
 * Move a saved conversation to the system trash, or remove it permanently only
 * when no trash helper is installed.
 *
 * Contract:
 * - Runs the trash helper asynchronously with `timeoutMs`; the helper is killed
 *   on timeout and the call fails with code `trash_timeout`.
 * - A nonzero exit, a timeout, an exit-0 helper that left the file in place, or
 *   a file that vanished during a failed attempt all fail without a second
 *   destructive attempt (codes `trash_failed`, `trash_timeout`, `trash_ambiguous`).
 * - Only when the helper is unavailable (spawn `ENOENT`) does it call `verify()`
 *   for fresh validation and then `unlink`. `verify` must throw to refuse.
 *
 * Resolves `{ sessionPath, method: "trash" | "unlink" }`.
 */
export async function removeSessionFile(targetPath, {
  trash = { command: "trash" },
  timeoutMs = DEFAULT_TRASH_TIMEOUT_MS,
  verify,
} = {}) {
  const result = await runTrashCommand(targetPath, { ...trash, timeoutMs });
  const stillPresent = async () => Boolean(await lstat(targetPath).catch(() => null));
  if (result.kind === "exited") {
    if (!(await stillPresent())) return { sessionPath: targetPath, method: "trash" };
    throw removalError("trash_ambiguous", "The trash helper reported success but the session file is still present.");
  }
  if (result.kind === "timeout") {
    throw removalError("trash_timeout", "The trash helper did not finish in time. The session file may or may not have moved to the trash.");
  }
  if (result.kind === "failed") {
    const hint = trashFailureHint(result);
    const gone = !(await stillPresent());
    throw removalError(
      gone ? "trash_ambiguous" : "trash_failed",
      gone
        ? `The trash helper failed and the session file is no longer present${hint ? ` (trash: ${hint})` : ""}.`
        : `The trash helper could not move the session file${hint ? ` (trash: ${hint})` : ""}.`,
    );
  }
  if (verify) await verify();
  await unlink(targetPath);
  return { sessionPath: targetPath, method: "unlink" };
}

/**
 * Legacy single-file removal used by `POST /api/session-delete`.
 *
 * Refuses paths outside `allowedDirs` (linked roots are resolved first) and a
 * final path that is itself a symbolic link, even one that points inside the
 * allowed root. `confirm` runs synchronously right before the removal starts,
 * with no await in between, so the caller can recheck ownership; it must throw
 * to refuse. `verify` runs before a permanent unlink, as in `removeSessionFile`.
 */
export async function deleteSessionFile(sessionPath, { allowedDirs, trash, timeoutMs, verify, confirm } = {}) {
  const targetPath = normalizeSessionFilePath(sessionPath);
  if (!targetPath) throw new Error("sessionPath is required");
  const linkStats = await lstat(targetPath).catch(() => null);
  if (linkStats?.isSymbolicLink()) {
    throw removalError("symlink", "Session files that are symbolic links cannot be deleted from the Web UI.", { statusCode: 403 });
  }
  if (!isSessionPathAllowed(targetPath, allowedDirs)) throw new Error(SESSION_DIR_BLOCK_MESSAGE);
  if (!linkStats?.isFile()) throw new Error(`Session file not found: ${targetPath}`);
  const unchanged = async () => {
    const current = await lstat(targetPath).catch(() => null);
    if (!current?.isFile() || current.isSymbolicLink() || current.ino !== linkStats.ino || current.dev !== linkStats.dev) {
      throw removalError("changed", "Session file changed before it could be removed.");
    }
  };
  confirm?.();
  return removeSessionFile(targetPath, {
    trash,
    timeoutMs,
    verify: async () => {
      await unchanged();
      await verify?.();
      confirm?.();
    },
  });
}
