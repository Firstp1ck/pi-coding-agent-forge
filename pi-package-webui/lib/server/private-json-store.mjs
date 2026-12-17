import { randomUUID } from "node:crypto";
import { lstat, mkdir, open, readFile, readdir, rename, rm, rmdir, stat } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export const DEFAULT_LOCK_TIMEOUT_MS = 2_000;
export const DEFAULT_LOCK_RETRY_MS = 25;
export const DEFAULT_LOCK_INVALID_RECORD_GRACE_MS = 1_000;
export const DEFAULT_WINDOWS_RETRY_ATTEMPTS = 12;
export const DEFAULT_WINDOWS_RMDIR_ATTEMPTS = 8;

const DEFAULT_FS_OPS = Object.freeze({
  lstat,
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  rm,
  rmdir,
  stat,
});

const fileMutationQueues = new Map();

function createStoreError(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra });
}

function isWindowsTransientError(error, platform) {
  return platform === "win32" && ["EACCES", "EBUSY", "EPERM"].includes(error?.code);
}

function defaultIsPidAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code !== "ESRCH";
  }
}

function lockRecordNameMetadata(name) {
  const match = name.match(/^(\d+)-(\d+)-[^/]+\.json$/);
  if (!match) return {};
  const ownerPid = Number(match[1]);
  const createdAt = Number(match[2]);
  return {
    ownerPid: Number.isSafeInteger(ownerPid) && ownerPid > 0 ? ownerPid : undefined,
    createdAt: Number.isSafeInteger(createdAt) && createdAt > 0 ? createdAt : undefined,
  };
}

export function lockDirectoryFor(storageFile) {
  return `${path.resolve(storageFile)}.lock`;
}

/**
 * Serializes in-process async mutations targeting the same resolved file path.
 */
export function enqueueFileMutation(storageFile, mutation) {
  const queueKey = path.resolve(storageFile);
  const previous = fileMutationQueues.get(queueKey) || Promise.resolve();
  const current = previous.catch(() => {}).then(mutation);
  fileMutationQueues.set(queueKey, current);
  return current.finally(() => {
    if (fileMutationQueues.get(queueKey) === current) {
      fileMutationQueues.delete(queueKey);
    }
  });
}

async function renameWithRetry(source, target, {
  fsOps = DEFAULT_FS_OPS,
  platform = process.platform,
  sleep = delay,
  maxAttempts = DEFAULT_WINDOWS_RETRY_ATTEMPTS,
} = {}) {
  let lastError;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      await fsOps.rename(source, target);
      return;
    } catch (error) {
      lastError = error;
      if (!isWindowsTransientError(error, platform) || attempt + 1 >= maxAttempts) throw error;
      await sleep(25 * (attempt + 1));
    }
  }
  throw lastError;
}

async function rmdirWithRetry(directory, {
  fsOps = DEFAULT_FS_OPS,
  platform = process.platform,
  sleep = delay,
  maxAttempts = DEFAULT_WINDOWS_RMDIR_ATTEMPTS,
} = {}) {
  let lastError;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      await fsOps.rmdir(directory);
      return;
    } catch (error) {
      if (error?.code === "ENOENT" || error?.code === "ENOTEMPTY" || error?.code === "EEXIST") {
        return;
      }
      lastError = error;
      if (!isWindowsTransientError(error, platform) || attempt + 1 >= maxAttempts) throw error;
      await sleep(20 * (attempt + 1));
    }
  }
  throw lastError;
}

async function syncDirectoryBestEffort(directory, { fsOps = DEFAULT_FS_OPS } = {}) {
  let handle;
  try {
    handle = await fsOps.open(directory, "r");
    await handle.sync();
  } catch {
    // Directory fsync is unsupported on some platforms and filesystems.
  } finally {
    await handle?.close().catch(() => {});
  }
}

async function readLockRecords(lockDirectory, { fsOps = DEFAULT_FS_OPS } = {}) {
  const names = (await fsOps.readdir(lockDirectory))
    .filter((name) => name.endsWith(".json"))
    .sort();
  const records = await Promise.all(names.map(async (name) => {
    const recordFile = path.join(lockDirectory, name);
    const nameMetadata = lockRecordNameMetadata(name);
    try {
      const [rawText, fileStat] = await Promise.all([
        fsOps.readFile(recordFile, "utf8"),
        fsOps.stat(recordFile),
      ]);
      const value = JSON.parse(rawText);
      const valid = Number.isSafeInteger(value?.pid)
        && value.pid > 0
        && typeof value?.token === "string"
        && value.token.length > 0
        && (value.state === "pending" || value.state === "active");
      const createdAt = Number.isSafeInteger(value?.createdAt) && value.createdAt > 0
        ? value.createdAt
        : nameMetadata.createdAt;
      return {
        ...value,
        ownerPid: nameMetadata.ownerPid,
        createdAt,
        name,
        recordFile,
        mtimeMs: fileStat.mtimeMs,
        valid,
      };
    } catch (error) {
      if (error?.code === "ENOENT") return undefined;
      const fileStat = await fsOps.stat(recordFile).catch(() => undefined);
      return { ...nameMetadata, name, recordFile, mtimeMs: fileStat?.mtimeMs, valid: false };
    }
  }));
  return records.filter(Boolean);
}

async function writeLockRecordAtomic(recordFile, value, options) {
  const { fsOps = DEFAULT_FS_OPS } = options;
  const temporaryFile = `${recordFile}.${process.pid}.${randomUUID()}.tmp`;
  let handle;
  try {
    handle = await fsOps.open(temporaryFile, "wx", 0o600);
    await handle.writeFile(`${JSON.stringify(value)}\n`, "utf8");
    await handle.sync();
    await handle.close();
    handle = undefined;
    await renameWithRetry(temporaryFile, recordFile, options);
  } catch (error) {
    await handle?.close().catch(() => {});
    await fsOps.rm(temporaryFile, { force: true }).catch(() => {});
    throw error;
  }
}

async function createLockEntryWithRetry(lockDirectory, recordFile, ownRecord, deadline, options) {
  const {
    fsOps = DEFAULT_FS_OPS,
    platform = process.platform,
    now = Date.now,
    sleep = delay,
    retryMs = DEFAULT_LOCK_RETRY_MS,
  } = options;

  while (true) {
    let handle;
    try {
      await fsOps.mkdir(lockDirectory, { mode: 0o700 }).catch((error) => {
        if (error?.code !== "EEXIST") throw error;
      });
      handle = await fsOps.open(recordFile, "wx", 0o600);
      await handle.writeFile(`${JSON.stringify(ownRecord)}\n`, "utf8");
      await handle.sync();
      await handle.close();
      return;
    } catch (error) {
      await handle?.close().catch(() => {});
      await fsOps.rm(recordFile, { force: true }).catch(() => {});
      const retryableDirectoryRace = error?.code === "ENOENT" || isWindowsTransientError(error, platform);
      if (!retryableDirectoryRace) throw error;
      if (now() >= deadline) {
        throw createStoreError("PRIVATE_STORE_LOCK_TIMEOUT", "Timed out creating private store lock record", { cause: error });
      }
      await sleep(Math.max(1, Math.min(retryMs, deadline - now())));
    }
  }
}

async function releaseLock(lockDirectory, recordFile, options) {
  const { fsOps = DEFAULT_FS_OPS } = options;
  const errors = [];
  try {
    await fsOps.rm(recordFile, { force: true });
  } catch (error) {
    errors.push(error);
  }
  try {
    await rmdirWithRetry(lockDirectory, options);
  } catch (error) {
    errors.push(error);
  }
  if (errors.length === 1) return errors[0];
  if (errors.length > 1) {
    return createStoreError("PRIVATE_STORE_LOCK_CLEANUP_FAILED", "Lock cleanup encountered multiple errors", {
      causes: errors,
    });
  }
  return null;
}

/**
 * Runs `operation` under a cross-process directory lock with bounded stale-owner
 * recovery, lock-directory race retry, and post-commit cleanup error separation.
 *
 * When `operation` succeeds, a lock-cleanup failure does not turn a committed
 * mutation into a failed write: `onCleanupError` is notified instead.
 */
export async function withPrivateFileLock(storageFile, operation, {
  timeoutMs = DEFAULT_LOCK_TIMEOUT_MS,
  retryMs = DEFAULT_LOCK_RETRY_MS,
  invalidRecordGraceMs = DEFAULT_LOCK_INVALID_RECORD_GRACE_MS,
  fsOps = DEFAULT_FS_OPS,
  platform = process.platform,
  now = Date.now,
  sleep = delay,
  isPidAlive = defaultIsPidAlive,
  onCleanupError,
} = {}) {
  const resolved = path.resolve(storageFile);
  const lockDirectory = lockDirectoryFor(resolved);
  await fsOps.mkdir(path.dirname(resolved), { recursive: true, mode: 0o700 });

  const deadline = now() + Math.max(0, timeoutMs);
  const createdAt = now();
  const token = `${process.pid}-${createdAt}-${randomUUID()}`;
  const recordFile = path.join(lockDirectory, `${token}.json`);
  const ownRecord = { pid: process.pid, token, state: "pending", createdAt };
  const ioOptions = { fsOps, platform, now, sleep, retryMs };

  await createLockEntryWithRetry(lockDirectory, recordFile, ownRecord, deadline, ioOptions);

  let acquired = false;
  let operationSucceeded = false;
  let result;
  try {
    while (!acquired) {
      let records;
      try {
        records = await readLockRecords(lockDirectory, { fsOps });
      } catch (error) {
        if (error?.code === "ENOENT" || isWindowsTransientError(error, platform)) {
          if (now() >= deadline) {
            throw createStoreError("PRIVATE_STORE_LOCK_TIMEOUT", "Timed out waiting for private store lock", { cause: error });
          }
          await createLockEntryWithRetry(lockDirectory, recordFile, ownRecord, deadline, ioOptions);
          continue;
        }
        throw error;
      }

      if (!records.some((record) => record.token === token)) {
        if (now() >= deadline) {
          throw createStoreError("PRIVATE_STORE_LOCK_TIMEOUT", "Timed out restoring private store lock record");
        }
        await createLockEntryWithRetry(lockDirectory, recordFile, ownRecord, deadline, ioOptions);
        continue;
      }

      let removedStaleRecord = false;
      for (const record of records) {
        const ownerPid = record.valid ? record.pid : record.ownerPid;
        const ownerDead = Number.isSafeInteger(ownerPid) && ownerPid > 0 ? !isPidAlive(ownerPid) : false;
        const recordAgeMs = Math.max(
          Number.isFinite(record.mtimeMs) ? now() - record.mtimeMs : 0,
          Number.isSafeInteger(record.createdAt) ? now() - record.createdAt : 0,
        );
        const invalidRecordIsStale = !record.valid && (ownerDead || recordAgeMs >= invalidRecordGraceMs);
        if ((record.valid && ownerDead) || invalidRecordIsStale) {
          await fsOps.rm(record.recordFile, { force: true }).catch(() => {});
          removedStaleRecord = true;
        }
      }
      if (removedStaleRecord) continue;

      const active = records.filter((record) => record.valid && record.state === "active");
      if (active.length === 1 && active[0].token === token) {
        acquired = true;
        break;
      }
      if (active.length === 0 && records[0]?.token === token && records[0]?.valid) {
        ownRecord.state = "active";
        try {
          await writeLockRecordAtomic(recordFile, ownRecord, ioOptions);
        } catch (error) {
          if (error?.code === "ENOENT" || isWindowsTransientError(error, platform)) {
            if (now() >= deadline) {
              throw createStoreError("PRIVATE_STORE_LOCK_TIMEOUT", "Timed out activating private store lock", { cause: error });
            }
            await createLockEntryWithRetry(lockDirectory, recordFile, ownRecord, deadline, ioOptions);
            continue;
          }
          throw error;
        }
        continue;
      }

      if (now() >= deadline) {
        throw createStoreError("PRIVATE_STORE_LOCK_TIMEOUT", "Timed out waiting for private store lock");
      }
      await sleep(Math.max(1, Math.min(retryMs, deadline - now())));
    }

    result = await operation();
    operationSucceeded = true;
    return result;
  } finally {
    const cleanupError = await releaseLock(lockDirectory, recordFile, ioOptions);
    if (cleanupError) {
      if (operationSucceeded) {
        onCleanupError?.(cleanupError);
      }
    }
  }
}

/**
 * Atomically writes a JSON document with private permissions (0700 dir, 0600 file),
 * flushes the temp file before replacement, and retries transient Windows rename errors.
 *
 * Returns `{ byteLength, committed: true, cleanupError }` so callers can distinguish
 * post-commit cleanup warnings from uncommitted write failures.
 */
export async function writeAtomicJson(storageFile, value, {
  maxBytes = null,
  indent = 2,
  fsOps = DEFAULT_FS_OPS,
  platform = process.platform,
  sleep = delay,
  onCleanupError,
} = {}) {
  const resolved = path.resolve(storageFile);
  const serialized = `${indent === null ? JSON.stringify(value) : JSON.stringify(value, null, indent)}\n`;
  const byteLength = Buffer.byteLength(serialized, "utf8");
  if (Number.isSafeInteger(maxBytes) && maxBytes > 0 && byteLength > maxBytes) {
    throw createStoreError(
      "STORAGE_LIMIT_EXCEEDED",
      `Serialized store size ${byteLength} bytes exceeds limit ${maxBytes} bytes`,
      { byteLength, maxBytes },
    );
  }

  const directory = path.dirname(resolved);
  await fsOps.mkdir(directory, { recursive: true, mode: 0o700 });
  const temporaryFile = path.join(
    directory,
    `.${path.basename(resolved)}.${process.pid}.${Date.now()}.${randomUUID()}.tmp`,
  );

  let handle;
  let committed = false;
  try {
    handle = await fsOps.open(temporaryFile, "wx", 0o600);
    await handle.writeFile(serialized, "utf8");
    await handle.sync();
    await handle.close();
    handle = undefined;
    await renameWithRetry(temporaryFile, resolved, { fsOps, platform, sleep });
    committed = true;
  } catch (error) {
    await handle?.close().catch(() => {});
    if (!committed) {
      await fsOps.rm(temporaryFile, { force: true }).catch(() => {});
    }
    throw error;
  }

  let cleanupError = null;
  try {
    await syncDirectoryBestEffort(directory, { fsOps });
  } catch (error) {
    cleanupError = error;
    onCleanupError?.(error);
  }

  return { byteLength, committed: true, cleanupError };
}

/**
 * Reads and strictly validates a JSON object file without creating missing parents.
 */
export async function readStrictJsonFile(storageFile, {
  maxBytes = null,
  fsOps = DEFAULT_FS_OPS,
} = {}) {
  const resolved = path.resolve(storageFile);
  let linkStat;
  try {
    linkStat = await fsOps.lstat(resolved);
  } catch (error) {
    if (error?.code === "ENOENT") return { status: "missing", value: null, byteLength: 0 };
    return { status: "error", code: "READ_FAILED", error };
  }

  let fileStat = linkStat;
  if (linkStat.isSymbolicLink()) {
    try {
      fileStat = await fsOps.stat(resolved);
    } catch (error) {
      return { status: "error", code: "READ_FAILED", error };
    }
  }
  if (!fileStat.isFile()) {
    return {
      status: "error",
      code: "CORRUPT_STORE",
      error: createStoreError("CORRUPT_STORE", `Store path is not a regular file: ${resolved}`),
    };
  }
  if (Number.isSafeInteger(maxBytes) && maxBytes > 0 && fileStat.size > maxBytes) {
    return {
      status: "error",
      code: "STORAGE_LIMIT_EXCEEDED",
      error: createStoreError(
        "STORAGE_LIMIT_EXCEEDED",
        `Store file size ${fileStat.size} bytes exceeds limit ${maxBytes} bytes`,
        { byteLength: fileStat.size, maxBytes },
      ),
    };
  }

  let text;
  try {
    text = await fsOps.readFile(resolved, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return { status: "missing", value: null, byteLength: 0 };
    return { status: "error", code: "READ_FAILED", error };
  }

  const byteLength = Buffer.byteLength(text, "utf8");
  if (Number.isSafeInteger(maxBytes) && maxBytes > 0 && byteLength > maxBytes) {
    return {
      status: "error",
      code: "STORAGE_LIMIT_EXCEEDED",
      error: createStoreError(
        "STORAGE_LIMIT_EXCEEDED",
        `Store file size ${byteLength} bytes exceeds limit ${maxBytes} bytes`,
        { byteLength, maxBytes },
      ),
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { status: "error", code: "CORRUPT_STORE", error };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      status: "error",
      code: "CORRUPT_STORE",
      error: createStoreError("CORRUPT_STORE", "Store file must contain a JSON object"),
    };
  }
  return { status: "ok", value: parsed, byteLength };
}
