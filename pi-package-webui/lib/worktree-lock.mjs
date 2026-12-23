import { randomUUID } from "node:crypto";
import { link, mkdir, open, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const LOCK_NAME = "lock";
const POLL_MS = 100;

/**
 * Identifies a running process beyond its reusable ID. Only Linux offers a
 * start time cheaply; elsewhere this is "" and the ID alone decides.
 */
async function processStart(pid) {
  if (process.platform !== "linux") return "";
  const [stat, boot] = await Promise.all([
    readFile(`/proc/${pid}/stat`, "utf8").catch(() => ""),
    readFile("/proc/sys/kernel/random/boot_id", "utf8").catch(() => ""),
  ]);
  const startedAt = stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19];
  return startedAt && boot ? `${boot.trim()}:${startedAt}` : "";
}

let ownIdentity = null;
export const currentProcess = () => ownIdentity ||= processStart(process.pid).then((start) => ({ pid: process.pid, start }));

/** Whether a recorded process still runs. Counts as running when that cannot be told. */
export async function processIsRunning({ pid, start } = {}) {
  if (!Number.isInteger(pid) || pid <= 1) return true;
  try {
    process.kill(pid, 0);
  } catch (error) {
    if (error?.code === "ESRCH") return false;
  }
  if (!start) return true;
  const now = await processStart(pid);
  return !now || now === start;
}

async function readLock(file) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    return { unreadable: true };
  }
}

/** Remove the lock of a process that no longer runs. */
async function breakDeadLock(file, dead) {
  // Two waiters may see the same dead lock. Only the one that creates this
  // marker may remove it, so the slower one cannot remove the winner's new lock.
  const marker = `${file}.break-${dead.token}`;
  let handle;
  try {
    handle = await open(marker, "wx", 0o600);
  } catch (error) {
    if (error.code === "EEXIST") return;
    throw error;
  }
  try {
    if ((await readLock(file))?.token === dead.token) await rm(file, { force: true });
  } finally {
    await handle.close();
    await rm(marker, { force: true });
  }
}

/**
 * Take the lock that all Web UI and Pi processes share for one worktree.
 *
 * @param busy creates the error to throw after `waitMs`, given the lock's file.
 * @returns a function that releases the lock and may be called more than once.
 */
export async function acquireWorktreeLock(directory, { waitMs, busy }) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const file = path.join(directory, LOCK_NAME);
  const token = randomUUID();
  const candidate = `${file}.${token}`;
  const deadline = Date.now() + waitMs;
  // Linking a complete file means nobody can read a half-written lock.
  await writeFile(candidate, JSON.stringify({ ...await currentProcess(), token }), { mode: 0o600, flag: "wx" });
  try {
    for (;;) {
      try {
        await link(candidate, file);
        break;
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
      }
      const holder = await readLock(file);
      if (holder?.token && !await processIsRunning(holder)) await breakDeadLock(file, holder);
      if (Date.now() >= deadline) throw busy(file);
      if (holder) await delay(POLL_MS);
    }
  } finally {
    await rm(candidate, { force: true });
  }
  return async () => {
    if ((await readLock(file))?.token === token) await rm(file, { force: true });
  };
}
