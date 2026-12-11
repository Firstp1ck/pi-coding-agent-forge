import { spawnSync } from "node:child_process";
import path from "node:path";

const WINDOWS_TREE_KILL_TIMEOUT_MS = 5_000;
const GROUP_POLL_INTERVAL_MS = 25;
const DEFAULT_STOP_GRACE_MS = 1_500;
const DEFAULT_STOP_KILL_TIMEOUT_MS = 3_000;

function directKill(target, signal) {
  try {
    return target?.kill?.(signal) ?? false;
  } catch {
    return false;
  }
}

function windowsTaskkillCommand() {
  const windowsRoot = process.env.SystemRoot || process.env.WINDIR;
  return windowsRoot ? path.join(windowsRoot, "System32", "taskkill.exe") : "taskkill.exe";
}

function validPid(value) {
  const pid = Number(value);
  // PID 1 would turn a group signal into kill(-1), which targets every
  // process this user may signal.
  return Number.isInteger(pid) && pid > 1 ? pid : null;
}

function windowsTreeKill(pid) {
  try {
    const result = spawnSync(windowsTaskkillCommand(), ["/PID", String(pid), "/T", "/F"], {
      windowsHide: true,
      stdio: "ignore",
      timeout: WINDOWS_TREE_KILL_TIMEOUT_MS,
    });
    return !result.error && result.status === 0;
  } catch {
    return false;
  }
}

/**
 * Terminate a spawned process and its descendants.
 *
 * POSIX children must be spawned detached so their PID is also their process
 * group ID. Windows has no equivalent Node signal API, so taskkill /T /F is
 * used instead of child.kill(), which only terminates the direct child.
 *
 * This legacy helper returns false once the direct leader has exited. Owners
 * that must also reap surviving descendants use stopProcessTree().
 */
export function terminateProcessTree(target, signal = "SIGTERM") {
  const hasExited = (target?.exitCode !== undefined && target.exitCode !== null)
    || (target?.signalCode !== undefined && target.signalCode !== null);
  if (!target || hasExited) return false;
  const pid = Number(target.pid);

  if (process.platform === "win32" && Number.isInteger(pid) && pid > 0) {
    if (windowsTreeKill(pid)) return true;
    return directKill(target, "SIGKILL");
  }

  if (Number.isInteger(pid) && pid > 0) {
    try {
      process.kill(-pid, signal);
      return true;
    } catch {
      // Fall back when the child is not a process-group leader.
    }
  }
  return directKill(target, signal);
}

/**
 * Signal a whole owned process group, even when its leader already exited.
 *
 * @param {number} pid Process-group ID (the PID of a child spawned with
 *   `detached: true` on POSIX).
 * @param {NodeJS.Signals} [signal="SIGTERM"] POSIX signal. Windows always uses
 *   a forced `taskkill /T /F` because it has no graceful group signal.
 * @returns {boolean} Whether the signal was delivered to at least one member.
 */
export function terminateProcessGroup(pid, signal = "SIGTERM") {
  const groupId = validPid(pid);
  if (!groupId) return false;
  if (process.platform === "win32") return windowsTreeKill(groupId);
  try {
    process.kill(-groupId, signal);
    return true;
  } catch {
    return false;
  }
}

/**
 * Report whether any member of a POSIX process group still exists.
 *
 * @returns {boolean|undefined} `undefined` on Windows, where group membership
 *   cannot be probed without native helpers.
 */
export function processGroupExists(pid) {
  const groupId = validPid(pid);
  if (!groupId) return false;
  if (process.platform === "win32") return undefined;
  try {
    process.kill(-groupId, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

function processExists(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

function isChildProcessLike(target) {
  return !!target && typeof target === "object";
}

function leaderExited(target, pid) {
  if (isChildProcessLike(target)) {
    if ((target.exitCode !== undefined && target.exitCode !== null)
      || (target.signalCode !== undefined && target.signalCode !== null)) return true;
    // A ChildProcess-like object without an event API (tests, snapshots) can
    // only be probed by PID.
    if (typeof target.once !== "function") return !processExists(pid);
    return false;
  }
  return !processExists(pid);
}

function stdioClosed(target) {
  const streams = Array.isArray(target?.stdio) ? target.stdio : [target?.stdin, target?.stdout, target?.stderr];
  return streams.every((stream) => !stream || stream.destroyed || stream.closed);
}

function delay(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

/**
 * Stop an owned process tree and confirm the outcome.
 *
 * Sends SIGTERM to the process group, waits up to `graceMs` for the leader to
 * exit and the group to empty, then escalates to SIGKILL on the whole group —
 * even if the leader already exited while descendants survive — and waits up
 * to `killTimeoutMs` more. The promise always resolves; incomplete cleanup is
 * reported as `ok: false` with an `error` instead of a rejection so
 * fire-and-forget callers can never produce an unhandled rejection.
 *
 * @param {import("node:child_process").ChildProcess|number} target Spawned
 *   child (preferably `detached: true` on POSIX) or a bare process-group PID.
 * @param {{ graceMs?: number, killTimeoutMs?: number, waitForClose?: boolean }} [options]
 *   `waitForClose` additionally waits for the child's stdio pipes to close,
 *   which proves no surviving descendant still holds them.
 * @returns {Promise<{ ok: boolean, exited: boolean, groupEmpty: boolean,
 *   closed: boolean, timedOut: boolean, signal: string|null, error: Error|null }>}
 */
export async function stopProcessTree(target, {
  graceMs = DEFAULT_STOP_GRACE_MS,
  killTimeoutMs = DEFAULT_STOP_KILL_TIMEOUT_MS,
  waitForClose = false,
} = {}) {
  const pid = validPid(typeof target === "number" ? target : target?.pid);
  if (!pid) {
    // Never spawned (or spawn failed): there is no process to reap.
    return { ok: true, exited: true, groupEmpty: true, closed: true, timedOut: false, signal: null, error: null };
  }
  const child = isChildProcessLike(target) && typeof target.once === "function" ? target : null;
  let exited = leaderExited(target, pid);
  let closed = !waitForClose || (child ? exited && stdioClosed(child) : true);
  const listeners = [];
  if (child) {
    const onExit = () => { exited = true; };
    const onClose = () => { exited = true; closed = true; };
    child.once("exit", onExit);
    child.once("close", onClose);
    listeners.push(["exit", onExit], ["close", onClose]);
  }
  const groupEmpty = () => {
    const exists = processGroupExists(pid);
    // Windows cannot probe membership; taskkill /T is the best available proof.
    return exists === undefined ? exited : !exists;
  };
  const done = () => {
    exited = exited || leaderExited(target, pid);
    return exited && closed && groupEmpty();
  };
  const waitUntil = async (deadline) => {
    while (!done()) {
      if (Date.now() >= deadline) return false;
      await delay(Math.min(GROUP_POLL_INTERVAL_MS, Math.max(1, deadline - Date.now())));
    }
    return true;
  };
  const signalTree = (signal) => {
    const delivered = terminateProcessGroup(pid, signal);
    // A leader that was not spawned detached is not a group leader; signal it
    // directly so the stop still reaches the owned process.
    if (!delivered && !exited) {
      if (child) directKill(child, process.platform === "win32" ? "SIGKILL" : signal);
      else { try { process.kill(pid, signal); } catch { /* already gone */ } }
    }
  };

  let signal = null;
  try {
    if (done()) return { ok: true, exited, groupEmpty: true, closed, timedOut: false, signal, error: null };
    signal = "SIGTERM";
    signalTree(signal);
    if (await waitUntil(Date.now() + Math.max(0, Number(graceMs) || 0))) {
      return { ok: true, exited, groupEmpty: true, closed, timedOut: false, signal, error: null };
    }
    signal = "SIGKILL";
    signalTree(signal);
    if (await waitUntil(Date.now() + Math.max(0, Number(killTimeoutMs) || 0))) {
      return { ok: true, exited, groupEmpty: true, closed, timedOut: false, signal, error: null };
    }
    const empty = groupEmpty();
    const missing = [!exited && "leader still running", !empty && "process group still has members", !closed && "stdio pipes still open"].filter(Boolean);
    return {
      ok: false,
      exited,
      groupEmpty: empty,
      closed,
      timedOut: true,
      signal,
      error: Object.assign(new Error(`Process tree ${pid} did not stop after SIGTERM and SIGKILL: ${missing.join(", ")}`), {
        code: "PROCESS_TREE_STOP_INCOMPLETE",
        pid,
      }),
    };
  } catch (error) {
    return { ok: false, exited, groupEmpty: false, closed, timedOut: false, signal, error };
  } finally {
    for (const [event, listener] of listeners) child.off?.(event, listener);
  }
}
