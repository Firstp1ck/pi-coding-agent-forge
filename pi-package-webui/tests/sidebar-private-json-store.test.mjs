import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import * as fsPromises from "node:fs/promises";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import {
  lockDirectoryFor,
  readStrictJsonFile,
  withPrivateFileLock,
  writeAtomicJson,
} from "../lib/server/private-json-store.mjs";

const execFileAsync = promisify(execFile);
const storeModuleUrl = pathToFileURL(path.join(import.meta.dirname, "..", "lib", "server", "private-json-store.mjs")).href;

test("missing file read returns missing without creating directories or files", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "pi-private-json-missing-"));
  try {
    const missingDir = path.join(root, "never-created", "webui");
    const target = path.join(missingDir, "state.json");
    const result = await readStrictJsonFile(target);
    assert.equal(result.status, "missing");
    await assert.rejects(stat(missingDir), { code: "ENOENT" });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("atomic writes enforce private permissions, byte limits, and clean temp/lock artifacts", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "pi-private-json-atomic-"));
  try {
    const target = path.join(root, "private-dir", "store.json");
    const written = await withPrivateFileLock(target, () => writeAtomicJson(target, { version: 1, ok: true }, { maxBytes: 1024 }));
    assert.equal(written.committed, true);
    assert.ok(written.byteLength > 0);
    if (process.platform !== "win32") {
      assert.equal((await stat(path.dirname(target))).mode & 0o777, 0o700);
      assert.equal((await stat(target)).mode & 0o777, 0o600);
    }
    const entries = await readdir(path.dirname(target));
    assert.deepEqual(entries, ["store.json"]);

    await assert.rejects(
      writeAtomicJson(target, { payload: "x".repeat(500) }, { maxBytes: 100 }),
      (error) => error?.code === "STORAGE_LIMIT_EXCEEDED",
    );
    const preserved = await readStrictJsonFile(target);
    assert.equal(preserved.status, "ok");
    assert.deepEqual(preserved.value, { version: 1, ok: true });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("cross-process overlapping writers serialize cleanly under file lock", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "pi-private-json-xproc-"));
  try {
    const target = path.join(root, "counter.json");
    await writeAtomicJson(target, { count: 0, writers: [] });

    const workerScript = (workerId, holdMs) => `
      import { setTimeout as delay } from "node:timers/promises";
      import { readStrictJsonFile, withPrivateFileLock, writeAtomicJson } from ${JSON.stringify(storeModuleUrl)};
      await withPrivateFileLock(${JSON.stringify(target)}, async () => {
        const current = await readStrictJsonFile(${JSON.stringify(target)});
        await delay(${holdMs});
        const next = {
          count: current.value.count + 1,
          writers: [...current.value.writers, ${JSON.stringify(workerId)}],
        };
        await writeAtomicJson(${JSON.stringify(target)}, next);
      });
    `;

    await Promise.all(Array.from({ length: 6 }, (_, index) => execFileAsync(
      process.execPath,
      ["--input-type=module", "-e", workerScript(`w-${index}`, (index % 3) * 15)],
    )));

    const finalState = await readStrictJsonFile(target);
    assert.equal(finalState.status, "ok");
    assert.equal(finalState.value.count, 6);
    assert.equal(new Set(finalState.value.writers).size, 6);
    const artifacts = await readdir(root);
    assert.equal(artifacts.some((name) => name.endsWith(".lock") || name.endsWith(".tmp")), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("lock creation retries within deadline when concurrent release removes lock directory before exclusive open", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "pi-private-json-lockrace-"));
  try {
    const target = path.join(root, "raced.json");
    let injectedEnoent = 0;
    const fsOps = {
      ...fsPromises,
      async open(filePath, flags, mode) {
        if (flags === "wx" && filePath.includes(".lock") && injectedEnoent < 2) {
          injectedEnoent += 1;
          await fsPromises.rmdir(lockDirectoryFor(target)).catch(() => {});
          throw Object.assign(new Error("ENOENT: lock dir vanished"), { code: "ENOENT" });
        }
        return fsPromises.open(filePath, flags, mode);
      },
    };

    const result = await withPrivateFileLock(target, async () => {
      await writeAtomicJson(target, { recoveredRace: true });
      return "ok";
    }, { fsOps, timeoutMs: 1_000, retryMs: 5, sleep: async () => {} });

    assert.equal(result, "ok");
    assert.equal(injectedEnoent, 2, "must have retried through two concurrent lock-dir removals");
    const parsed = await readStrictJsonFile(target);
    assert.deepEqual(parsed.value, { recoveredRace: true });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Windows rename retries transient EBUSY/EACCES and Windows busy-directory rmdir cleanup separates post-commit cleanup error", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "pi-private-json-win-"));
  try {
    const target = path.join(root, "win-store.json");
    let renameFailures = 0;
    let rmdirCalls = 0;
    const cleanupErrors = [];
    const fsOps = {
      ...fsPromises,
      async rename(src, dst) {
        if (dst === path.resolve(target) && renameFailures < 3) {
          renameFailures += 1;
          throw Object.assign(new Error("EBUSY"), { code: renameFailures === 1 ? "EBUSY" : "EACCES" });
        }
        return fsPromises.rename(src, dst);
      },
      async rmdir(dirPath) {
        if (dirPath === lockDirectoryFor(target)) {
          rmdirCalls += 1;
          throw Object.assign(new Error("EBUSY: directory busy on Windows"), { code: "EBUSY" });
        }
        return fsPromises.rmdir(dirPath);
      },
    };

    const committed = await withPrivateFileLock(target, async () => {
      return writeAtomicJson(target, { version: 1, committedValue: 42 }, {
        fsOps,
        platform: "win32",
        sleep: async () => {},
      });
    }, {
      fsOps,
      platform: "win32",
      sleep: async () => {},
      onCleanupError: (error) => cleanupErrors.push(error),
    });

    assert.equal(committed.committed, true, "commit must succeed even when post-commit lock dir rmdir fails");
    assert.equal(renameFailures, 3, "Windows rename must retry transient EBUSY/EACCES");
    assert.ok(rmdirCalls >= 2, "Windows lock dir rmdir must retry busy directory");
    assert.equal(cleanupErrors.length, 1, "post-commit cleanup error must be surfaced separately via onCleanupError");
    assert.equal(cleanupErrors[0].code, "EBUSY");
    const persisted = await readStrictJsonFile(target);
    assert.deepEqual(persisted.value, { version: 1, committedValue: 42 });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("bounded lock recovery reclaims dead-PID and stale malformed locks without reclaiming live owner", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "pi-private-json-recovery-"));
  try {
    const target = path.join(root, "lock-test.json");
    const lockDir = lockDirectoryFor(target);
    await mkdir(lockDir, { recursive: true });

    const liveRecord = path.join(lockDir, "live.json");
    await writeFile(liveRecord, `${JSON.stringify({ pid: process.pid, token: "live", state: "active", createdAt: 1 })}\n`);
    await assert.rejects(
      withPrivateFileLock(target, () => "never", { timeoutMs: 30, retryMs: 5 }),
      (error) => error?.code === "PRIVATE_STORE_LOCK_TIMEOUT",
      "live owner lock must not be reclaimed by age alone",
    );
    await rm(liveRecord);

    const exited = spawn(process.execPath, ["-e", "process.exit(0)"], { stdio: "ignore" });
    const deadPid = exited.pid;
    await once(exited, "exit");
    const deadRecord = path.join(lockDir, `${deadPid}-${Date.now()}-dead.json`);
    await writeFile(deadRecord, `${JSON.stringify({ pid: deadPid, token: "dead", state: "active" })}\n`);
    assert.equal(await withPrivateFileLock(target, () => "recovered-dead", { timeoutMs: 250, retryMs: 5 }), "recovered-dead");

    await mkdir(lockDir, { recursive: true });
    const oldMalformed = path.join(lockDir, "malformed.json");
    await writeFile(oldMalformed, "{", "utf8");
    const past = new Date(Date.now() - 5_000);
    await utimes(oldMalformed, past, past);
    assert.equal(await withPrivateFileLock(target, () => "recovered-malformed", { timeoutMs: 250, retryMs: 5 }), "recovered-malformed");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
