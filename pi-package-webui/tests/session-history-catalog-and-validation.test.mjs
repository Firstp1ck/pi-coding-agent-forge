import assert from "node:assert/strict";
import { appendFile, chmod, mkdir, mkdtemp, readFile, rename, rm, symlink, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { canonicalSessionPath, sessionPathKey } from "../lib/session-actions.mjs";
import {
  HISTORY_CACHE_VERSION,
  WARM_RESULT_TTL_MS,
  createSessionHistory,
  validateSavedSessionTarget,
} from "../lib/server/session-history.mjs";
import { FOLDER_CHECK_CONCURRENCY, scanSessionHistoryCatalog } from "../lib/server/session-history-scanner.mjs";

function makeSessionContent({ id, cwd, prompt = "Hello task", name, ts = "2026-03-01T10:00:00.000Z" }) {
  const lines = [
    { type: "session", version: 3, id, timestamp: ts, cwd },
    { type: "message", id: "u1", parentId: null, timestamp: ts, message: { role: "user", content: prompt } },
  ];
  if (name) {
    lines.push({ type: "session_info", id: "s1", parentId: "u1", timestamp: ts, name });
  }
  return `${lines.map((item) => JSON.stringify(item)).join("\n")}\n`;
}

function createGate() {
  let arrived;
  let release;
  const reached = new Promise((resolve) => { arrived = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  return {
    reached,
    async wait() {
      arrived();
      await gate;
    },
    release() {
      release();
    },
  };
}

const canEnforceChmod = process.platform !== "win32" && (typeof process.getuid !== "function" || process.getuid() !== 0);

test("clean empty directory is complete; missing root is incomplete and preserves cached entries for warm recovery", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-hist-root-"));
  t.after(() => rm(base, { recursive: true, force: true }));

  const emptyRoot = path.join(base, "empty");
  await mkdir(emptyRoot);
  const emptyResult = await scanSessionHistoryCatalog({ root: emptyRoot, customDir: emptyRoot });
  assert.deepEqual(emptyResult, { sessions: [], complete: true, hiddenPaths: [] });

  const sessDir = path.join(base, "sessions");
  const movedAway = path.join(base, "sessions-unmounted");
  const cacheFile = path.join(base, "cache", "history.v1.json");
  await mkdir(sessDir);
  const fileA = path.join(sessDir, "a.jsonl");
  await writeFile(fileA, makeSessionContent({ id: "a", cwd: base, prompt: "Alpha" }));
  await delay(40);

  const scanned = [];
  const history = createSessionHistory({
    root: sessDir,
    customDir: sessDir,
    cacheFile,
    findOpen: () => null,
    resume: () => null,
    onFileScan: (file) => scanned.push(path.basename(file)),
  });
  const initial = await history.listCatalog();
  await history.flushCache();
  assert.equal(initial.complete, true);
  assert.equal(initial.sessions.length, 1);
  assert.deepEqual(scanned, ["a.jsonl"]);

  // Simulate root becoming temporarily unavailable (unmounted / missing).
  await rename(sessDir, movedAway);
  scanned.length = 0;
  const missingResult = await history.listCatalog();
  assert.equal(missingResult.complete, false);
  assert.deepEqual(missingResult.sessions, []);
  assert.deepEqual(missingResult.hiddenPaths, []);
  assert.deepEqual(scanned, []);

  // Restore root: cached entry must still be intact and warm-hit with zero file reads.
  await rename(movedAway, sessDir);
  const recovered = await history.listCatalog();
  assert.equal(recovered.complete, true);
  assert.equal(recovered.sessions.length, 1);
  assert.equal(recovered.sessions[0].id, "a");
  assert.deepEqual(scanned, [], "failed root scan must not clear or prune cached entries");

  // Also verify fresh restart while root is missing keeps disk cache entries until root recovers.
  await rename(sessDir, movedAway);
  const restartScans = [];
  const restarted = createSessionHistory({
    root: sessDir,
    customDir: sessDir,
    cacheFile,
    findOpen: () => null,
    resume: () => null,
    onFileScan: (file) => restartScans.push(path.basename(file)),
  });
  const missingAfterRestart = await restarted.listCatalog();
  assert.equal(missingAfterRestart.complete, false);
  await rename(movedAway, sessDir);
  const recoveredAfterRestart = await restarted.listCatalog();
  assert.equal(recoveredAfterRestart.complete, true);
  assert.equal(recoveredAfterRestart.sessions[0].id, "a");
  assert.deepEqual(restartScans, [], "disk cache survives an initial unavailable root scan");
});

test("inaccessible subdirectory or file marks scan incomplete without pruning cache and recovers with warm hits", { skip: !canEnforceChmod }, async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-hist-perm-"));
  const sessRoot = path.join(base, "sessions");
  const projA = path.join(sessRoot, "--proj-a--");
  const projB = path.join(sessRoot, "--proj-b--");
  await mkdir(projA, { recursive: true });
  await mkdir(projB, { recursive: true });
  const fileA = path.join(projA, "a.jsonl");
  const fileB = path.join(projB, "b.jsonl");
  t.after(async () => {
    await chmod(projB, 0o755).catch(() => {});
    await chmod(fileB, 0o600).catch(() => {});
    await rm(base, { recursive: true, force: true });
  });

  await writeFile(fileA, makeSessionContent({ id: "a", cwd: base, prompt: "Alpha" }));
  await writeFile(fileB, makeSessionContent({ id: "b", cwd: base, prompt: "Beta" }));
  await delay(40);

  const scanned = [];
  const cache = new Map();
  const run = () => {
    scanned.length = 0;
    return scanSessionHistoryCatalog({
      root: sessRoot,
      customDir: undefined,
      cache,
      withRevision: true,
      onFileScan: (file) => scanned.push(path.basename(file)),
    });
  };

  const healthy = await run();
  assert.equal(healthy.complete, true);
  assert.deepEqual(healthy.sessions.map((s) => s.id).sort(), ["a", "b"]);

  // Make projB unreadable -> discovery fails on projB, scan is incomplete, cache keeps fileB.
  await chmod(projB, 0o000);
  const partialDir = await run();
  assert.equal(partialDir.complete, false);
  assert.deepEqual(partialDir.sessions.map((s) => s.id), ["a"]);
  assert.equal(cache.has(canonicalSessionPath(fileB)), true, "incomplete discovery must not prune unseen cached entries");

  // Restore projB -> both files warm-hit with zero file reads.
  await chmod(projB, 0o755);
  const afterDirRecovery = await run();
  assert.equal(afterDirRecovery.complete, true);
  assert.deepEqual(afterDirRecovery.sessions.map((s) => s.id).sort(), ["a", "b"]);
  assert.deepEqual(scanned, [], "recovered directory warm-hits unchanged cached files");

  // Make fileB unreadable (chmod bumps ctime so stats miss cache -> open fails with EACCES).
  await chmod(fileB, 0o000);
  const partialFile = await run();
  assert.equal(partialFile.complete, false);
  assert.deepEqual(partialFile.sessions.map((s) => s.id), ["a"]);
  assert.notEqual(cache.get(canonicalSessionPath(fileB))?.meta, null, "open failure must never cache negative null");

  // Restore fileB -> scans cleanly and completes.
  await chmod(fileB, 0o600);
  const afterFileRecovery = await run();
  assert.equal(afterFileRecovery.complete, true);
  assert.deepEqual(afterFileRecovery.sessions.map((s) => s.id).sort(), ["a", "b"]);
});

test("short reads, mid-read inode swaps, and post-read mutations mark scan incomplete and never cache negative", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-hist-midread-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const file = path.join(base, "target.jsonl");
  const original = makeSessionContent({ id: "orig", cwd: base, prompt: "Original prompt" });
  await writeFile(file, original);
  await delay(40);

  const cache = new Map();
  // Seed good cache entry first, then force a rescan by touching the file on each case.
  const first = await scanSessionHistoryCatalog({ root: base, customDir: base, cache, withRevision: true });
  assert.equal(first.complete, true);
  assert.equal(first.sessions[0].id, "orig");
  const priorCached = cache.get(canonicalSessionPath(file));
  assert.ok(priorCached?.meta?.id === "orig");

  // Case 1: Short / interrupted read (file truncated to 0 after open, before read).
  const v2 = makeSessionContent({ id: "v2", cwd: base, prompt: "Version two content" });
  await writeFile(file, v2);
  await delay(40);
  const shortReadRes = await scanSessionHistoryCatalog({
    root: base,
    customDir: base,
    cache,
    withRevision: true,
    hooks: {
      onBeforeRead: async (target) => {
        await truncate(target, 0);
      },
    },
  });
  assert.equal(shortReadRes.complete, false);
  assert.deepEqual(shortReadRes.sessions, []);
  assert.equal(cache.get(canonicalSessionPath(file))?.meta?.id, "orig", "short read preserves prior good cache entry and never caches null");

  // Case 2: Mid-read inode swap (atomic rename after read, before post-read stat recheck).
  const v3 = makeSessionContent({ id: "v3", cwd: base, prompt: "Version three content" });
  await writeFile(file, v3);
  await delay(40);
  const swapRes = await scanSessionHistoryCatalog({
    root: base,
    customDir: base,
    cache,
    withRevision: true,
    hooks: {
      onAfterRead: async (target) => {
        const replacement = `${target}.replacement`;
        await writeFile(replacement, makeSessionContent({ id: "swapped", cwd: base, prompt: "Swapped" }));
        await rename(replacement, target);
      },
    },
  });
  assert.equal(swapRes.complete, false);
  assert.deepEqual(swapRes.sessions, []);
  assert.equal(cache.get(canonicalSessionPath(file))?.meta?.id, "orig", "inode swap preserves prior good cache entry");

  // Case 3: In-place append during read (same inode, stat tuple changes before post-read recheck).
  await delay(40);
  const mutateRes = await scanSessionHistoryCatalog({
    root: base,
    customDir: base,
    cache,
    withRevision: true,
    hooks: {
      onAfterRead: async (target) => {
        await appendFile(target, `${JSON.stringify({ type: "session_info", name: "Mid-read rename" })}\n`);
      },
    },
  });
  assert.equal(mutateRes.complete, false);
  assert.deepEqual(mutateRes.sessions, []);
  assert.equal(cache.get(canonicalSessionPath(file))?.meta?.id, "orig", "mid-read stat mismatch preserves prior cache");

  // Next clean scan observes the stable file completely.
  await delay(40);
  const cleanRes = await scanSessionHistoryCatalog({ root: base, customDir: base, cache, withRevision: true });
  assert.equal(cleanRes.complete, true);
  assert.equal(cleanRes.sessions.length, 1);
  assert.equal(cleanRes.sessions[0].id, "swapped");
  assert.equal(cleanRes.sessions[0].title, "Mid-read rename");
});

test("hidden folders are reported across fresh scans, cached sentinels, and final folder checks, and recover on restore", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-hist-hidden-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const sessDir = path.join(base, "sessions");
  const folderA = path.join(base, "proj-a");
  const folderB = path.join(base, "proj-b");
  await mkdir(sessDir);
  await mkdir(folderA);
  // folderB starts missing.
  const fileA = path.join(sessDir, "a.jsonl");
  const fileB = path.join(sessDir, "b.jsonl");
  const fileBroken = path.join(sessDir, "malformed.jsonl");
  await writeFile(fileA, makeSessionContent({ id: "a", cwd: folderA, prompt: "Visible A" }));
  await writeFile(fileB, makeSessionContent({ id: "b", cwd: folderB, prompt: "Hidden B" }));
  await writeFile(fileBroken, "not-json\n{\"type\":\"message\"}\n");
  await delay(40);

  const scanned = [];
  const history = createSessionHistory({
    root: sessDir,
    customDir: sessDir,
    findOpen: () => null,
    resume: () => null,
    onFileScan: (file) => scanned.push(path.basename(file)),
  });

  // Cold scan: fileB is hidden (missing folderB), malformed.jsonl is skipped without marking incomplete.
  const cold = await history.listCatalog();
  assert.equal(cold.complete, true);
  assert.deepEqual(cold.sessions.map((s) => s.id), ["a"]);
  assert.deepEqual(cold.hiddenPaths, [canonicalSessionPath(fileB)]);

  // Warm scan: fileB hits cached missingFolderCwd sentinel with zero reads and stays in hiddenPaths.
  scanned.length = 0;
  const warm = await history.listCatalog();
  assert.equal(warm.complete, true);
  assert.deepEqual(scanned, []);
  assert.deepEqual(warm.sessions.map((s) => s.id), ["a"]);
  assert.deepEqual(warm.hiddenPaths, [canonicalSessionPath(fileB)]);

  // Remove folderA after caching fileA -> final folder check hides fileA with zero file reads!
  await rm(folderA, { recursive: true });
  scanned.length = 0;
  const bothHidden = await history.listCatalog();
  assert.equal(bothHidden.complete, true);
  assert.deepEqual(scanned, []);
  assert.deepEqual(bothHidden.sessions, []);
  assert.deepEqual(bothHidden.hiddenPaths, [canonicalSessionPath(fileA), canonicalSessionPath(fileB)].sort());

  // Restore both folders -> fileA warm-hits, fileB scans full metadata, hiddenPaths empties.
  await mkdir(folderA);
  await mkdir(folderB);
  scanned.length = 0;
  const restored = await history.listCatalog();
  assert.equal(restored.complete, true);
  assert.deepEqual(restored.sessions.map((s) => s.id).sort(), ["a", "b"]);
  assert.deepEqual(restored.hiddenPaths, []);
  assert.deepEqual(scanned, ["b.jsonl"], "fileA stays warm-cached while restored fileB reads full metadata once");
});

test("truncate -> scan -> restart -> restore recovers original ID and rejects replacement ID", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-hist-trunc-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const sessDir = path.join(base, "sessions");
  const cacheFile = path.join(base, "cache.v1.json");
  await mkdir(sessDir);
  const file = path.join(sessDir, "thread.jsonl");
  const originalContent = makeSessionContent({ id: "orig-thread", cwd: base, prompt: "Original thread" });
  await writeFile(file, originalContent);
  await delay(40);

  const first = createSessionHistory({ root: sessDir, customDir: sessDir, cacheFile, findOpen: () => null, resume: () => null });
  const initial = await first.listCatalog();
  await first.flushCache();
  assert.equal(initial.complete, true);
  assert.equal(initial.sessions[0].id, "orig-thread");

  // Truncate file to partial invalid header, scan, and persist cache.
  await writeFile(file, '{"type":"session","id":"orig-');
  await delay(40);
  const truncated = await first.listCatalog();
  await first.flushCache();
  assert.equal(truncated.complete, true);
  assert.deepEqual(truncated.sessions, []);

  // Restart with a fresh instance sharing the persisted cache.
  const second = createSessionHistory({ root: sessDir, customDir: sessDir, cacheFile, findOpen: () => null, resume: () => null });
  assert.deepEqual((await second.listCatalog()).sessions, []);

  // Restore original content -> original ID recovers cleanly.
  await writeFile(file, originalContent);
  await delay(40);
  const recovered = await second.listCatalog();
  assert.equal(recovered.complete, true);
  assert.equal(recovered.sessions[0].id, "orig-thread");
  const validOrig = await second.validateTarget({ sessionPath: file, sessionId: "orig-thread" });
  assert.equal(validOrig.ok, true);

  // Replace with a different ID at the same path -> original ID is never accepted.
  await writeFile(file, makeSessionContent({ id: "replacement-thread", cwd: base, prompt: "New thread" }));
  await delay(40);
  const rejectedOrig = await second.validateTarget({ sessionPath: file, sessionId: "orig-thread" });
  assert.equal(rejectedOrig.ok, false);
  assert.equal(rejectedOrig.status, "unavailable");
  assert.equal(rejectedOrig.reason, "id_mismatch");
  const validReplacement = await second.validateTarget({ sessionPath: file, sessionId: "replacement-thread" });
  assert.equal(validReplacement.ok, true);
});

test("canonical cache roots match across symlinked profile roots with zero rescans", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-hist-canon-root-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const realDir = path.join(base, "real");
  const linkedDir = path.join(base, "linked");
  const cacheFile = path.join(base, "cache.v1.json");
  await mkdir(realDir);
  await symlink(realDir, linkedDir, process.platform === "win32" ? "junction" : "dir");
  await writeFile(path.join(realDir, "a.jsonl"), makeSessionContent({ id: "a", cwd: base }));
  await delay(40);

  const first = createSessionHistory({ root: linkedDir, customDir: linkedDir, cacheFile, findOpen: () => null, resume: () => null });
  await first.list();
  await first.flushCache();
  const saved = JSON.parse(await readFile(cacheFile, "utf8"));
  assert.equal(saved.version, HISTORY_CACHE_VERSION);
  assert.equal(saved.root, canonicalSessionPath(realDir), "disk cache stores canonical root");

  // Reopen via realDir (and via linkedDir) -> zero rescans for both.
  for (const rootVariant of [realDir, linkedDir]) {
    const scans = [];
    const instance = createSessionHistory({
      root: rootVariant,
      customDir: rootVariant,
      cacheFile,
      findOpen: () => null,
      resume: () => null,
      onFileScan: (file) => scans.push(file),
    });
    const list = await instance.list();
    assert.equal(list.length, 1);
    assert.deepEqual(scans, [], `canonical root match for ${path.basename(rootVariant)} must warm-hit`);
  }
});

test("concurrent reads coalesce by generation, chain after invalidation, bound retries, and order disk saves", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-hist-coalesce-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const sessDir = path.join(base, "sessions");
  const cacheFile = path.join(base, "cache.v1.json");
  await mkdir(sessDir);
  const file = path.join(sessDir, "one.jsonl");
  await writeFile(file, makeSessionContent({ id: "one", cwd: base, prompt: "First" }));
  await delay(40);

  // 1. Three concurrent calls at the same mutationGeneration share one single scan.
  const gate1 = createGate();
  let scanCount = 0;
  const history = createSessionHistory({
    root: sessDir,
    customDir: sessDir,
    cacheFile,
    findOpen: () => null,
    resume: () => null,
    onFileScan: async () => {
      scanCount += 1;
      if (scanCount === 1) await gate1.wait();
    },
  });
  const p1 = history.listCatalog();
  const p2 = history.listCatalog();
  const p3 = history.list();
  await gate1.reached;
  gate1.release();
  const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
  assert.equal(scanCount, 1, "simultaneous reads at one generation share a single scan");
  assert.equal(r1.sessions[0].id, "one");
  assert.deepEqual(r2, r1);
  assert.deepEqual(r3, r1.sessions);
  // Defensive clone check: mutating r1 must not mutate r2.
  r1.sessions[0].title = "MUTATED";
  assert.equal(r2.sessions[0].title, "First");
  await history.flushCache();

  // 2. Empty-path invalidate([]) during an in-flight scan chains one fresh scan shared by overlapping callers.
  const gate2 = createGate();
  let gen2Scans = 0;
  const history2 = createSessionHistory({
    root: sessDir,
    customDir: sessDir,
    findOpen: () => null,
    resume: () => null,
    onFileScan: async () => {
      gen2Scans += 1;
      if (gen2Scans === 1) await gate2.wait();
    },
  });
  const callerA = history2.listCatalog();
  await gate2.reached;
  await writeFile(file, makeSessionContent({ id: "one", cwd: base, prompt: "First", name: "Updated Title" }));
  history2.invalidate([]); // Empty path list still bumps mutationGeneration!
  const callerB = history2.listCatalog();
  gate2.release();
  const [resA, resB] = await Promise.all([callerA, callerB]);
  assert.equal(gen2Scans, 2, "one superseded scan + one shared retry scan for both callers");
  assert.equal(resA.sessions[0].title, "Updated Title");
  assert.equal(resB.sessions[0].title, "Updated Title");

  // 3. Continuous invalidations exceeding MAX_SCAN_ATTEMPTS (3) fail cleanly with 503.
  let attemptCount = 0;
  const busyHistory = createSessionHistory({
    root: sessDir,
    customDir: sessDir,
    findOpen: () => null,
    resume: () => null,
    onFileScan: async () => {
      attemptCount += 1;
      busyHistory.invalidate([file]);
    },
  });
  await assert.rejects(busyHistory.listCatalog(), { statusCode: 503 });
  assert.equal(attemptCount, 3);

  // 4. Ordered diskSaveChain: an earlier save pauses while invalidate queues a second save;
  // final cache on disk reflects the later invalidation, never the older snapshot.
  const file2 = path.join(sessDir, "two.jsonl");
  await writeFile(file2, makeSessionContent({ id: "two", cwd: base, prompt: "Second" }));
  await delay(40);
  const saveGate = createGate();
  const saveOrder = [];
  const orderedHistory = createSessionHistory({
    root: sessDir,
    customDir: sessDir,
    cacheFile,
    findOpen: () => null,
    resume: () => null,
    scanHooks: {
      onBeforeDiskSave: async ({ entries }) => {
        saveOrder.push(entries.length);
        if (saveOrder.length === 1) await saveGate.wait();
      },
    },
  });
  await orderedHistory.list(); // schedules save #1 (2 entries)
  await saveGate.reached;
  await rm(file2);
  orderedHistory.invalidate([file2]); // schedules save #2 (1 entry) AFTER save #1
  assert.deepEqual(saveOrder, [2], "second disk save must wait for first save in diskSaveChain");
  saveGate.release();
  await orderedHistory.flushCache();
  assert.deepEqual(saveOrder, [2, 1], "disk saves execute strictly in order");
  const finalDisk = JSON.parse(await readFile(cacheFile, "utf8"));
  assert.deepEqual(finalDisk.entries.map((row) => path.basename(row[0])), ["one.jsonl"]);
});

test("warm() provides one-shot 5s handoff, shares in-flight scans, expires on slow boot, and never overwrites newer catalogs", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-hist-warm-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const sessDir = path.join(base, "sessions");
  await mkdir(sessDir);
  const file = path.join(sessDir, "a.jsonl");
  await writeFile(file, makeSessionContent({ id: "a", cwd: base, prompt: "Warm me" }));
  await delay(40);

  let fakeNow = 10_000;
  let scans = 0;
  const history = createSessionHistory({
    root: sessDir,
    customDir: sessDir,
    findOpen: () => null,
    resume: () => null,
    now: () => fakeNow,
    onFileScan: () => { scans += 1; },
  });

  // 1. Warm completes -> consumed once within 5s without another scan.
  const warmed = await history.warm();
  assert.equal(warmed?.complete, true);
  assert.equal(scans, 1);

  // Add a second file on disk without calling invalidate: because warmResult is consumed
  // directly within 5s at the same generation, the first listCatalog() consumes the warmed
  // snapshot without scanning disk again; the second listCatalog() runs a fresh scan and sees it!
  const fileB = path.join(sessDir, "b.jsonl");
  await writeFile(fileB, makeSessionContent({ id: "b", cwd: base, prompt: "Added later" }));
  await delay(40);

  fakeNow += WARM_RESULT_TTL_MS; // Exactly at 5s boundary -> still valid
  const consumed = await history.listCatalog();
  assert.deepEqual(consumed.sessions.map((s) => s.id), ["a"], "first listCatalog consumes one-shot warm result");
  assert.equal(scans, 1);

  const secondList = await history.listCatalog();
  assert.deepEqual(secondList.sessions.map((s) => s.id).sort(), ["a", "b"], "warm handoff is strictly one-shot");
  assert.equal(scans, 2, "only new file b.jsonl scanned; unchanged a.jsonl warm-hit scanCache");

  // 2. Slow boot exceeding 5s expires warmResult and reuses validated scanCache (0 unchanged-file reads).
  const slowScans = [];
  let slowNow = 20_000;
  const slowBoot = createSessionHistory({
    root: sessDir,
    customDir: sessDir,
    findOpen: () => null,
    resume: () => null,
    now: () => slowNow,
    onFileScan: (f) => slowScans.push(path.basename(f)),
  });
  await slowBoot.warm();
  assert.equal(slowScans.length, 2);
  slowScans.length = 0;

  // Add fileC and advance clock past 5 seconds (5001 ms).
  const fileC = path.join(sessDir, "c.jsonl");
  await writeFile(fileC, makeSessionContent({ id: "c", cwd: base, prompt: "Slow boot file" }));
  await delay(40);
  slowNow += WARM_RESULT_TTL_MS + 1;

  const afterSlowBoot = await slowBoot.listCatalog();
  assert.deepEqual(afterSlowBoot.sessions.map((s) => s.id).sort(), ["a", "b", "c"], "expired warm result triggers fresh listing");
  assert.deepEqual(slowScans, ["c.jsonl"], "unchanged files reuse validated scanCache with zero rescans");

  // 3. listCatalog() arriving while warm() is in flight shares the scan and consumes the handoff.
  const gate = createGate();
  let sharedScans = 0;
  const sharedHistory = createSessionHistory({
    root: sessDir,
    customDir: sessDir,
    findOpen: () => null,
    resume: () => null,
    now: () => fakeNow,
    onFileScan: async (f) => {
      sharedScans += 1;
      if (sharedScans === 1) await gate.wait();
    },
  });
  const warmPending = sharedHistory.warm();
  await gate.reached;
  const listPending = sharedHistory.listCatalog();
  gate.release();
  const [warmRes, listRes] = await Promise.all([warmPending, listPending]);
  assert.equal(sharedScans, 3, "in-flight warm scan is shared with concurrent listCatalog");
  assert.deepEqual(listRes, warmRes);

  // Because listCatalog already consumed the in-flight warm scan, warmResult must NOT be cached for a second list.
  const fileD = path.join(sessDir, "d.jsonl");
  await writeFile(fileD, makeSessionContent({ id: "d", cwd: base, prompt: "After shared warm" }));
  await delay(40);
  const nextList = await sharedHistory.listCatalog();
  assert.equal(nextList.sessions.some((s) => s.id === "d"), true, "shared in-flight warm must not leave a stale warmResult behind");

  // 4. Invalidation during warm() discards the late warm result and never replaces a newer catalog.
  const lateGate = createGate();
  let lateCalls = 0;
  const lateHistory = createSessionHistory({
    root: sessDir,
    customDir: sessDir,
    findOpen: () => null,
    resume: () => null,
    now: () => fakeNow,
    onFileScan: async () => {
      lateCalls += 1;
      if (lateCalls === 1) await lateGate.wait();
    },
  });
  const staleWarm = lateHistory.warm();
  await lateGate.reached;
  await writeFile(file, makeSessionContent({ id: "a", cwd: base, prompt: "Warm me", name: "Newer After Invalidate" }));
  lateHistory.invalidate([file]);
  const newerList = lateHistory.listCatalog();
  lateGate.release();
  const [staleWarmRes, newerRes] = await Promise.all([staleWarm, newerList]);
  assert.equal(staleWarmRes, null, "superseded warm resolves to null");
  assert.equal(newerRes.sessions.find((s) => s.id === "a")?.title, "Newer After Invalidate");
  assert.equal(lateHistory.findEntry(file)?.title, "Newer After Invalidate", "late warm cannot overwrite newer catalog");

  // 5. Incomplete warm (missing root) never caches warmResult; recovery listCatalog scans cleanly.
  const tempRoot = path.join(base, "disappearing");
  const missingWarmHistory = createSessionHistory({
    root: tempRoot,
    customDir: tempRoot,
    findOpen: () => null,
    resume: () => null,
    now: () => fakeNow,
  });
  const incompleteWarm = await missingWarmHistory.warm();
  assert.equal(incompleteWarm?.complete, false);
  await mkdir(tempRoot);
  await writeFile(path.join(tempRoot, "fresh.jsonl"), makeSessionContent({ id: "fresh", cwd: base }));
  const recovered = await missingWarmHistory.listCatalog();
  assert.equal(recovered.complete, true);
  assert.deepEqual(recovered.sessions.map((s) => s.id), ["fresh"]);

  // 6. Throwing warm resolves to null (best-effort) without unhandled rejection.
  const failingWarm = createSessionHistory({
    root: sessDir,
    customDir: sessDir,
    findOpen: () => null,
    resume: () => null,
    onFileScan: () => { throw new Error("boom"); },
  });
  assert.equal(await failingWarm.warm(), null);
});

test("bounded saved-target validation enforces exact flat and per-project membership without full scans or realpath shortcuts", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-hist-validate-"));
  const outside = await mkdtemp(path.join(tmpdir(), "webui-hist-validate-out-"));
  t.after(async () => {
    await rm(base, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  });

  // --- A. Flat (customDir) layout ---
  const flatReal = path.join(base, "flat-real");
  const flatLinked = path.join(base, "flat-linked");
  const externalAliasToFlat = path.join(outside, "alias-to-flat");
  const flatNested = path.join(flatReal, "nested");
  const workCwd = path.join(base, "workspace");
  await mkdir(flatNested, { recursive: true });
  await mkdir(workCwd);
  await symlink(flatReal, flatLinked, process.platform === "win32" ? "junction" : "dir");
  await symlink(flatReal, externalAliasToFlat, process.platform === "win32" ? "junction" : "dir");
  await symlink(flatReal, path.join(flatReal, "selflink"), process.platform === "win32" ? "junction" : "dir");

  const flatValid = path.join(flatReal, "valid.jsonl");
  const flatNestedFile = path.join(flatNested, "deep.jsonl");
  const flatNonJsonl = path.join(flatReal, "plain.txt");
  const flatDirNamedJsonl = path.join(flatReal, "dir.jsonl");
  const outsideFile = path.join(outside, "escape.jsonl");
  await writeFile(flatValid, `\nnot-json\nnull\n${makeSessionContent({ id: "flat-1", cwd: workCwd, prompt: "Flat prompt" })}`);
  await writeFile(flatNestedFile, makeSessionContent({ id: "nested-1", cwd: workCwd }));
  await writeFile(flatNonJsonl, makeSessionContent({ id: "plain-1", cwd: workCwd }));
  await mkdir(flatDirNamedJsonl);
  await writeFile(outsideFile, makeSessionContent({ id: "out-1", cwd: workCwd }));

  let flatFileLinkCreated = true;
  const flatFileSymlink = path.join(flatReal, "symlink-to-valid.jsonl");
  try {
    await symlink(flatValid, flatFileSymlink, "file");
  } catch (error) {
    if (error?.code === "EPERM") flatFileLinkCreated = false;
    else throw error;
  }

  // Cold history instance (never scanned!) validates target with 0 full scans.
  let flatScans = 0;
  const flatHistory = createSessionHistory({
    root: flatLinked,
    customDir: flatLinked,
    findOpen: () => null,
    resume: () => null,
    onFileScan: () => { flatScans += 1; },
  });

  // Accepts via both linked configured root and canonical real root.
  const okViaLinked = await flatHistory.validateTarget({
    sessionPath: path.join(flatLinked, "valid.jsonl"),
    sessionId: "flat-1",
  });
  assert.equal(okViaLinked.ok, true);
  assert.equal(okViaLinked.status, "valid");
  assert.equal(okViaLinked.path, canonicalSessionPath(flatValid));
  assert.equal(okViaLinked.key, sessionPathKey(flatValid));
  assert.equal(okViaLinked.id, "flat-1");
  assert.equal(okViaLinked.cwd, workCwd);
  assert.match(okViaLinked.revision, /^r1\./);
  assert.equal(flatScans, 0, "cold validation must never run a full scan");

  const okViaReal = await flatHistory.validateTarget({ sessionPath: flatValid, sessionId: "flat-1", cwd: workCwd });
  assert.equal(okViaReal.ok, true);

  // Fast action right after offline rename + invalidate still validates cold with 0 full scans.
  await appendFile(flatValid, `${JSON.stringify({ type: "session_info", name: "Renamed Offline" })}\n`);
  flatHistory.invalidate([flatValid]);
  const afterRename = await flatHistory.validateTarget({ sessionPath: flatValid, sessionId: "flat-1" });
  assert.equal(afterRename.ok, true);
  assert.notEqual(afterRename.revision, okViaLinked.revision);
  assert.equal(flatScans, 0);

  // Rejects nested file in flat mode, bounce symlink (no realpath shortcut!), external alias dir, non-jsonl, dir, outside, traversal.
  assert.deepEqual(
    await flatHistory.validateTarget({ sessionPath: flatNestedFile, sessionId: "nested-1" }),
    { ok: false, status: "unavailable", reason: "invalid_depth" },
  );
  assert.deepEqual(
    await flatHistory.validateTarget({ sessionPath: path.join(flatReal, "selflink", "valid.jsonl"), sessionId: "flat-1" }),
    { ok: false, status: "unavailable", reason: "invalid_depth" },
  );
  assert.deepEqual(
    await flatHistory.validateTarget({ sessionPath: path.join(externalAliasToFlat, "valid.jsonl"), sessionId: "flat-1" }),
    { ok: false, status: "unavailable", reason: "outside_root" },
  );
  assert.deepEqual(
    await flatHistory.validateTarget({ sessionPath: flatNonJsonl, sessionId: "plain-1" }),
    { ok: false, status: "unavailable", reason: "invalid_path" },
  );
  assert.deepEqual(
    await flatHistory.validateTarget({ sessionPath: flatDirNamedJsonl, sessionId: "flat-1" }),
    { ok: false, status: "unavailable", reason: "not_regular_file" },
  );
  assert.deepEqual(
    await flatHistory.validateTarget({ sessionPath: outsideFile, sessionId: "out-1" }),
    { ok: false, status: "unavailable", reason: "outside_root" },
  );
  assert.deepEqual(
    await flatHistory.validateTarget({ sessionPath: `${flatReal}${path.sep}nested${path.sep}..${path.sep}valid.jsonl`, sessionId: "flat-1" }),
    { ok: false, status: "unavailable", reason: "invalid_path" },
  );
  assert.deepEqual(
    await flatHistory.validateTarget({ sessionPath: "valid.jsonl", sessionId: "flat-1" }),
    { ok: false, status: "unavailable", reason: "invalid_path" },
  );
  if (flatFileLinkCreated) {
    assert.deepEqual(
      await flatHistory.validateTarget({ sessionPath: flatFileSymlink, sessionId: "flat-1" }),
      { ok: false, status: "unavailable", reason: "symlink" },
    );
  }

  // Reservations integration: active mutation blocks target validation as busy.
  const release = flatHistory.reservations.reserveMutation([sessionPathKey(flatValid)]);
  const busy = await flatHistory.validateTarget({ sessionPath: flatValid, sessionId: "flat-1" });
  assert.equal(busy.ok, false);
  assert.equal(busy.status, "busy");
  assert.equal(busy.reason, "mutating");
  release();

  // Hidden working folder check vs ID mismatch precedence.
  await rm(workCwd, { recursive: true });
  const hiddenRes = await flatHistory.validateTarget({ sessionPath: flatValid, sessionId: "flat-1" });
  assert.equal(hiddenRes.ok, false);
  assert.equal(hiddenRes.status, "hidden");
  assert.equal(hiddenRes.reason, "missing_folder");
  assert.equal(hiddenRes.id, "flat-1");
  const mismatchBeatsHidden = await flatHistory.validateTarget({ sessionPath: flatValid, sessionId: "wrong-id" });
  assert.deepEqual(mismatchBeatsHidden, { ok: false, status: "unavailable", reason: "id_mismatch" });
  await mkdir(workCwd);
  assert.equal((await flatHistory.validateTarget({ sessionPath: flatValid, sessionId: "flat-1" })).ok, true);

  // Cached hit alone CANNOT authorize a replaced file!
  await flatHistory.list();
  assert.equal(flatHistory.findEntry(flatValid)?.id, "flat-1");
  await writeFile(flatValid, makeSessionContent({ id: "replaced-id", cwd: workCwd }));
  const replacedCheck = await flatHistory.validateTarget({ sessionPath: flatValid, sessionId: "flat-1" });
  assert.deepEqual(replacedCheck, { ok: false, status: "unavailable", reason: "id_mismatch" });

  // Mid-read truncate and atomic replace during bounded validation fail as unavailable.
  const shortValidate = await flatHistory.validateTarget({
    sessionPath: flatValid,
    sessionId: "replaced-id",
    hooks: { onBeforeRead: async (target) => truncate(target, 0) },
  });
  assert.deepEqual(shortValidate, { ok: false, status: "unavailable", reason: "short_read" });

  await writeFile(flatValid, makeSessionContent({ id: "replaced-id", cwd: workCwd }));
  const swapValidate = await flatHistory.validateTarget({
    sessionPath: flatValid,
    sessionId: "replaced-id",
    hooks: {
      onAfterRead: async (target) => {
        const next = `${target}.swap`;
        await writeFile(next, makeSessionContent({ id: "replaced-id", cwd: workCwd, prompt: "Swapped" }));
        await rename(next, target);
      },
    },
  });
  assert.deepEqual(swapValidate, { ok: false, status: "unavailable", reason: "changed" });

  // --- B. Default per-project (non-flat) layout ---
  const projRoot = path.join(base, "sessions");
  const projA = path.join(projRoot, "--proj-a--");
  const projANested = path.join(projA, "deep");
  await mkdir(projANested, { recursive: true });
  const projValid = path.join(projA, "session.jsonl");
  const projStrayRoot = path.join(projRoot, "stray.jsonl");
  const projDeepFile = path.join(projANested, "deep.jsonl");
  await writeFile(projValid, makeSessionContent({ id: "proj-1", cwd: workCwd }));
  await writeFile(projStrayRoot, makeSessionContent({ id: "stray-1", cwd: workCwd }));
  await writeFile(projDeepFile, makeSessionContent({ id: "deep-1", cwd: workCwd }));

  // Symlinked project dirs: valid depth-1 alias vs escaping dir vs deep dir vs root bounce.
  await symlink(projA, path.join(projRoot, "--proj-a-link--"), process.platform === "win32" ? "junction" : "dir");
  await symlink(outside, path.join(projRoot, "--proj-escape--"), process.platform === "win32" ? "junction" : "dir");
  await symlink(projANested, path.join(projRoot, "--proj-deep-link--"), process.platform === "win32" ? "junction" : "dir");
  await symlink(projRoot, path.join(projRoot, "--proj-root-link--"), process.platform === "win32" ? "junction" : "dir");

  const okProj = await validateSavedSessionTarget({
    root: projRoot,
    customDir: undefined,
    sessionPath: projValid,
    sessionId: "proj-1",
  });
  assert.equal(okProj.ok, true);
  assert.equal(okProj.path, canonicalSessionPath(projValid));

  // Depth-1 project dir symlink pointing to a valid depth-1 project dir inside root is accepted and canonicalized.
  const okProjLink = await validateSavedSessionTarget({
    root: projRoot,
    customDir: undefined,
    sessionPath: path.join(projRoot, "--proj-a-link--", "session.jsonl"),
    sessionId: "proj-1",
  });
  assert.equal(okProjLink.ok, true);
  assert.equal(okProjLink.path, canonicalSessionPath(projValid));

  // Depth 1 stray file, depth 3 nested file, escaping symlink dir, deep symlink dir, root-bounce symlink dir all rejected!
  assert.deepEqual(
    await validateSavedSessionTarget({ root: projRoot, sessionPath: projStrayRoot, sessionId: "stray-1" }),
    { ok: false, status: "unavailable", reason: "invalid_depth" },
  );
  assert.deepEqual(
    await validateSavedSessionTarget({ root: projRoot, sessionPath: projDeepFile, sessionId: "deep-1" }),
    { ok: false, status: "unavailable", reason: "invalid_depth" },
  );
  assert.deepEqual(
    await validateSavedSessionTarget({
      root: projRoot,
      sessionPath: path.join(projRoot, "--proj-escape--", "escape.jsonl"),
      sessionId: "out-1",
    }),
    { ok: false, status: "unavailable", reason: "outside_root" },
  );
  assert.deepEqual(
    await validateSavedSessionTarget({
      root: projRoot,
      sessionPath: path.join(projRoot, "--proj-deep-link--", "deep.jsonl"),
      sessionId: "deep-1",
    }),
    { ok: false, status: "unavailable", reason: "invalid_depth" },
  );
  assert.deepEqual(
    await validateSavedSessionTarget({
      root: projRoot,
      sessionPath: path.join(projRoot, "--proj-root-link--", "stray.jsonl"),
      sessionId: "stray-1",
    }),
    { ok: false, status: "unavailable", reason: "outside_root" },
  );

  // Confirm scanner discovery agrees with validateSavedSessionTarget on this exact per-project tree!
  // Intentional skips (stray root file, escaping/deep/root-bounce symlink dirs, non-jsonl symlink, dangling symlink)
  // must keep complete: true.
  await symlink(path.join(projRoot, "--does-not-exist--"), path.join(projRoot, "--dangling--"), process.platform === "win32" ? "junction" : "dir");
  const projCatalog = await scanSessionHistoryCatalog({ root: projRoot, customDir: undefined, withRevision: true });
  assert.equal(projCatalog.complete, true);
  assert.deepEqual(projCatalog.sessions.map((s) => s.id), ["proj-1"]);
});

test("validateTarget accepts configured symlink root inside canonical root in flat and per-project modes", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-hist-inner-link-"));
  t.after(() => rm(base, { recursive: true, force: true }));

  const workCwd = path.join(base, "workspace");
  await mkdir(workCwd);

  // --- Flat mode: sessions/configured -> sessions ---
  const flatCanonical = path.join(base, "flat-sessions");
  const flatConfigured = path.join(flatCanonical, "configured");
  const flatOtherLink = path.join(flatCanonical, "otherlink");
  const flatNested = path.join(flatCanonical, "nested");
  await mkdir(flatNested, { recursive: true });
  await symlink(flatCanonical, flatConfigured, process.platform === "win32" ? "junction" : "dir");
  await symlink(flatCanonical, flatOtherLink, process.platform === "win32" ? "junction" : "dir");

  const flatFileA = path.join(flatCanonical, "a.jsonl");
  const flatDeepFile = path.join(flatNested, "deep.jsonl");
  await writeFile(flatFileA, makeSessionContent({ id: "a", cwd: workCwd, prompt: "Flat A" }));
  await writeFile(flatDeepFile, makeSessionContent({ id: "deep", cwd: workCwd, prompt: "Flat Deep" }));

  let flatFileLinkCreated = true;
  const flatFileSymlink = path.join(flatCanonical, "symlink-a.jsonl");
  try {
    await symlink(flatFileA, flatFileSymlink, "file");
  } catch (error) {
    if (error?.code === "EPERM") flatFileLinkCreated = false;
    else throw error;
  }

  const flatHistory = createSessionHistory({
    root: flatConfigured,
    customDir: flatConfigured,
    findOpen: () => null,
    resume: () => null,
  });
  const flatCatalog = await flatHistory.listCatalog();
  assert.equal(flatCatalog.complete, true);
  assert.deepEqual(flatCatalog.sessions.map((s) => s.id), ["a"]);
  assert.equal(flatCatalog.sessions[0].path, canonicalSessionPath(flatFileA));

  // Valid via configured alias inside canonical root AND via canonical path.
  const flatViaAlias = await flatHistory.validateTarget({
    sessionPath: path.join(flatConfigured, "a.jsonl"),
    sessionId: "a",
    cwd: workCwd,
  });
  assert.equal(flatViaAlias.ok, true);
  assert.equal(flatViaAlias.status, "valid");
  assert.equal(flatViaAlias.path, canonicalSessionPath(flatFileA));
  assert.equal(flatViaAlias.key, sessionPathKey(flatFileA));
  assert.equal(flatViaAlias.id, "a");
  assert.equal(flatViaAlias.cwd, workCwd);

  const flatViaCanonical = await flatHistory.validateTarget({
    sessionPath: flatFileA,
    sessionId: "a",
    cwd: workCwd,
  });
  assert.equal(flatViaCanonical.ok, true);
  assert.equal(flatViaCanonical.path, canonicalSessionPath(flatFileA));

  // Containment, depth, nofollow, ID and cwd checks remain strict via the alias.
  assert.deepEqual(
    await flatHistory.validateTarget({ sessionPath: path.join(flatConfigured, "configured", "a.jsonl"), sessionId: "a" }),
    { ok: false, status: "unavailable", reason: "invalid_depth" },
  );
  assert.deepEqual(
    await flatHistory.validateTarget({ sessionPath: path.join(flatOtherLink, "a.jsonl"), sessionId: "a" }),
    { ok: false, status: "unavailable", reason: "invalid_depth" },
  );
  assert.deepEqual(
    await flatHistory.validateTarget({ sessionPath: path.join(flatConfigured, "nested", "deep.jsonl"), sessionId: "deep" }),
    { ok: false, status: "unavailable", reason: "invalid_depth" },
  );
  assert.deepEqual(
    await flatHistory.validateTarget({ sessionPath: path.join(flatConfigured, "a.jsonl"), sessionId: "wrong-id" }),
    { ok: false, status: "unavailable", reason: "id_mismatch" },
  );
  assert.deepEqual(
    await flatHistory.validateTarget({ sessionPath: path.join(flatConfigured, "a.jsonl"), sessionId: "a", cwd: base }),
    { ok: false, status: "unavailable", reason: "cwd_mismatch" },
  );
  if (flatFileLinkCreated) {
    assert.deepEqual(
      await flatHistory.validateTarget({ sessionPath: path.join(flatConfigured, "symlink-a.jsonl"), sessionId: "a" }),
      { ok: false, status: "unavailable", reason: "symlink" },
    );
  }

  // --- Per-project (nested) mode: sessions/configured -> sessions ---
  const projCanonical = path.join(base, "proj-sessions");
  const projConfigured = path.join(projCanonical, "configured");
  const projDir = path.join(projCanonical, "proj");
  const projDeepDir = path.join(projDir, "deep");
  const projDirAlias = path.join(projCanonical, "proj-alias");
  await mkdir(projDeepDir, { recursive: true });
  await symlink(projCanonical, projConfigured, process.platform === "win32" ? "junction" : "dir");
  await symlink(projDir, projDirAlias, process.platform === "win32" ? "junction" : "dir");

  const projFileA = path.join(projDir, "a.jsonl");
  const projDeepFile = path.join(projDeepDir, "deep.jsonl");
  const projStrayFile = path.join(projCanonical, "stray.jsonl");
  await writeFile(projFileA, makeSessionContent({ id: "a", cwd: workCwd, prompt: "Project A" }));
  await writeFile(projDeepFile, makeSessionContent({ id: "deep", cwd: workCwd, prompt: "Project Deep" }));
  await writeFile(projStrayFile, makeSessionContent({ id: "stray", cwd: workCwd, prompt: "Stray" }));

  let projFileLinkCreated = true;
  const projFileSymlink = path.join(projDir, "symlink-a.jsonl");
  try {
    await symlink(projFileA, projFileSymlink, "file");
  } catch (error) {
    if (error?.code === "EPERM") projFileLinkCreated = false;
    else throw error;
  }

  const projHistory = createSessionHistory({
    root: projConfigured,
    customDir: undefined,
    findOpen: () => null,
    resume: () => null,
  });
  const projCatalog = await projHistory.listCatalog();
  assert.equal(projCatalog.complete, true);
  assert.deepEqual(projCatalog.sessions.map((s) => s.id), ["a"]);
  assert.equal(projCatalog.sessions[0].path, canonicalSessionPath(projFileA));

  // Valid via configured alias inside canonical root, via project-dir alias, and via canonical path.
  const projViaAlias = await projHistory.validateTarget({
    sessionPath: path.join(projConfigured, "proj", "a.jsonl"),
    sessionId: "a",
    cwd: workCwd,
  });
  assert.equal(projViaAlias.ok, true);
  assert.equal(projViaAlias.status, "valid");
  assert.equal(projViaAlias.path, canonicalSessionPath(projFileA));
  assert.equal(projViaAlias.key, sessionPathKey(projFileA));
  assert.equal(projViaAlias.id, "a");
  assert.equal(projViaAlias.cwd, workCwd);

  const projViaDirAlias = await projHistory.validateTarget({
    sessionPath: path.join(projConfigured, "proj-alias", "a.jsonl"),
    sessionId: "a",
    cwd: workCwd,
  });
  assert.equal(projViaDirAlias.ok, true);
  assert.equal(projViaDirAlias.path, canonicalSessionPath(projFileA));

  const projViaCanonical = await projHistory.validateTarget({
    sessionPath: projFileA,
    sessionId: "a",
    cwd: workCwd,
  });
  assert.equal(projViaCanonical.ok, true);
  assert.equal(projViaCanonical.path, canonicalSessionPath(projFileA));

  // Double bounce, depth-3 nested, root-level stray, file symlink, ID and cwd mismatches are rejected.
  assert.deepEqual(
    await projHistory.validateTarget({ sessionPath: path.join(projConfigured, "configured", "proj", "a.jsonl"), sessionId: "a" }),
    { ok: false, status: "unavailable", reason: "invalid_depth" },
  );
  assert.deepEqual(
    await projHistory.validateTarget({ sessionPath: path.join(projConfigured, "proj", "deep", "deep.jsonl"), sessionId: "deep" }),
    { ok: false, status: "unavailable", reason: "invalid_depth" },
  );
  const strayViaAlias = await projHistory.validateTarget({
    sessionPath: path.join(projConfigured, "stray.jsonl"),
    sessionId: "stray",
  });
  assert.equal(strayViaAlias.ok, false);
  assert.equal(strayViaAlias.status, "unavailable");
  assert.deepEqual(
    await projHistory.validateTarget({ sessionPath: projStrayFile, sessionId: "stray" }),
    { ok: false, status: "unavailable", reason: "invalid_depth" },
  );
  assert.deepEqual(
    await projHistory.validateTarget({ sessionPath: path.join(projConfigured, "proj", "a.jsonl"), sessionId: "wrong-id" }),
    { ok: false, status: "unavailable", reason: "id_mismatch" },
  );
  assert.deepEqual(
    await projHistory.validateTarget({ sessionPath: path.join(projConfigured, "proj", "a.jsonl"), sessionId: "a", cwd: base }),
    { ok: false, status: "unavailable", reason: "cwd_mismatch" },
  );
  if (projFileLinkCreated) {
    assert.deepEqual(
      await projHistory.validateTarget({ sessionPath: path.join(projConfigured, "proj", "symlink-a.jsonl"), sessionId: "a" }),
      { ok: false, status: "unavailable", reason: "symlink" },
    );
  }
});

test("first relative segment starting with '..' is rejected consistently across discovery, disk cache, and bounded validation in both layouts", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-hist-dotdot-prefix-"));
  t.after(() => rm(base, { recursive: true, force: true }));

  const workCwd = path.join(base, "workspace");
  await mkdir(workCwd);

  // --- Flat layout: ..thread.jsonl rejected, valid siblings & alias retained ---
  const flatRoot = path.join(base, "flat-sessions");
  const flatConfigured = path.join(flatRoot, "configured");
  const flatCacheFile = path.join(base, "flat-cache.v1.json");
  await mkdir(flatRoot);
  await symlink(flatRoot, flatConfigured, process.platform === "win32" ? "junction" : "dir");

  const flatValid = path.join(flatRoot, "valid.jsonl");
  const flatSingleDot = path.join(flatRoot, ".dot.jsonl");
  const flatInnerDots = path.join(flatRoot, "a..b.jsonl");
  const flatLeadingDotDot = path.join(flatRoot, "..thread.jsonl");
  await writeFile(flatValid, makeSessionContent({ id: "flat-valid", cwd: workCwd, prompt: "Valid flat" }));
  await writeFile(flatSingleDot, makeSessionContent({ id: "flat-dot", cwd: workCwd, prompt: "Single dot flat" }));
  await writeFile(flatInnerDots, makeSessionContent({ id: "flat-inner-dots", cwd: workCwd, prompt: "Inner dots flat" }));
  await writeFile(flatLeadingDotDot, makeSessionContent({ id: "flat-dotdot", cwd: workCwd, prompt: "Leading dotdot flat" }));
  await delay(40);

  const flatHistory = createSessionHistory({
    root: flatConfigured,
    customDir: flatConfigured,
    cacheFile: flatCacheFile,
    findOpen: () => null,
    resume: () => null,
  });
  const flatCatalog = await flatHistory.listCatalog();
  await flatHistory.flushCache();
  assert.equal(flatCatalog.complete, true);
  assert.deepEqual(
    flatCatalog.sessions.map((entry) => entry.id).sort(),
    ["flat-dot", "flat-inner-dots", "flat-valid"],
    "flat discovery must reject ..thread.jsonl while retaining valid siblings",
  );

  // Bounded validation agrees for both canonical and configured-alias paths.
  assert.equal(
    (await flatHistory.validateTarget({ sessionPath: flatLeadingDotDot, sessionId: "flat-dotdot" })).ok,
    false,
  );
  assert.equal(
    (await flatHistory.validateTarget({ sessionPath: path.join(flatConfigured, "..thread.jsonl"), sessionId: "flat-dotdot" })).ok,
    false,
  );
  assert.equal(
    (await flatHistory.validateTarget({ sessionPath: path.join(flatConfigured, "valid.jsonl"), sessionId: "flat-valid" })).ok,
    true,
  );

  // Poison disk cache with a well-formed entry for ..thread.jsonl; reload must reject it and rewrite cleanly.
  const flatRawCache = JSON.parse(await readFile(flatCacheFile, "utf8"));
  const flatValidRow = flatRawCache.entries.find((row) => path.basename(row[0]) === "valid.jsonl");
  assert.ok(flatValidRow);
  flatRawCache.entries.push([
    canonicalSessionPath(flatLeadingDotDot),
    flatValidRow[1],
    {
      path: canonicalSessionPath(flatLeadingDotDot),
      id: "flat-dotdot",
      cwd: workCwd,
      hasMessages: true,
      title: "Poisoned flat",
      modified: "2026-03-01T10:00:00.000Z",
      sortTime: Date.parse("2026-03-01T10:00:00.000Z"),
    },
  ]);
  await writeFile(flatCacheFile, JSON.stringify(flatRawCache));

  const flatReloadScans = [];
  const flatReloaded = createSessionHistory({
    root: flatConfigured,
    customDir: flatConfigured,
    cacheFile: flatCacheFile,
    findOpen: () => null,
    resume: () => null,
    onFileScan: (file) => flatReloadScans.push(path.basename(file)),
  });
  const flatReloadCatalog = await flatReloaded.listCatalog();
  await flatReloaded.flushCache();
  assert.deepEqual(flatReloadScans, [], "valid cached siblings must still warm-hit after dropping poisoned ..thread.jsonl row");
  assert.deepEqual(
    flatReloadCatalog.sessions.map((entry) => entry.id).sort(),
    ["flat-dot", "flat-inner-dots", "flat-valid"],
  );
  const flatCleanedCache = JSON.parse(await readFile(flatCacheFile, "utf8"));
  assert.equal(
    flatCleanedCache.entries.some((row) => path.basename(row[0]) === "..thread.jsonl"),
    false,
    "disk cache must purge ..thread.jsonl entry",
  );

  // --- Per-project layout: ..project/session.jsonl rejected, valid project & alias retained ---
  const projRoot = path.join(base, "proj-sessions");
  const projConfigured = path.join(projRoot, "configured");
  const projCacheFile = path.join(base, "proj-cache.v1.json");
  const projValidDir = path.join(projRoot, "project-a");
  const projDotDotDir = path.join(projRoot, "..project");
  await mkdir(projValidDir, { recursive: true });
  await mkdir(projDotDotDir, { recursive: true });
  await symlink(projRoot, projConfigured, process.platform === "win32" ? "junction" : "dir");
  await symlink(projDotDotDir, path.join(projRoot, "alias-to-dotdot"), process.platform === "win32" ? "junction" : "dir");

  const projValidFile = path.join(projValidDir, "session.jsonl");
  const projDotDotFile = path.join(projDotDotDir, "session.jsonl");
  await writeFile(projValidFile, makeSessionContent({ id: "proj-valid", cwd: workCwd, prompt: "Valid project" }));
  await writeFile(projDotDotFile, makeSessionContent({ id: "proj-dotdot", cwd: workCwd, prompt: "Dotdot project" }));
  await delay(40);

  const projHistory = createSessionHistory({
    root: projConfigured,
    customDir: undefined,
    cacheFile: projCacheFile,
    findOpen: () => null,
    resume: () => null,
  });
  const projCatalog = await projHistory.listCatalog();
  await projHistory.flushCache();
  assert.equal(projCatalog.complete, true);
  assert.deepEqual(
    projCatalog.sessions.map((entry) => entry.id),
    ["proj-valid"],
    "per-project discovery must reject ..project/session.jsonl (and symlinks targeting it)",
  );

  assert.equal(
    (await projHistory.validateTarget({ sessionPath: projDotDotFile, sessionId: "proj-dotdot" })).ok,
    false,
  );
  assert.equal(
    (await projHistory.validateTarget({ sessionPath: path.join(projConfigured, "..project", "session.jsonl"), sessionId: "proj-dotdot" })).ok,
    false,
  );
  assert.equal(
    (await projHistory.validateTarget({ sessionPath: path.join(projConfigured, "project-a", "session.jsonl"), sessionId: "proj-valid" })).ok,
    true,
  );

  // Poison per-project disk cache with ..project/session.jsonl and verify reload purges it.
  const projRawCache = JSON.parse(await readFile(projCacheFile, "utf8"));
  const projValidRow = projRawCache.entries.find((row) => row[2]?.id === "proj-valid");
  assert.ok(projValidRow);
  projRawCache.entries.push([
    canonicalSessionPath(projDotDotFile),
    projValidRow[1],
    {
      path: canonicalSessionPath(projDotDotFile),
      id: "proj-dotdot",
      cwd: workCwd,
      hasMessages: true,
      title: "Poisoned project",
      modified: "2026-03-01T10:00:00.000Z",
      sortTime: Date.parse("2026-03-01T10:00:00.000Z"),
    },
  ]);
  await writeFile(projCacheFile, JSON.stringify(projRawCache));

  const projReloadScans = [];
  const projReloaded = createSessionHistory({
    root: projConfigured,
    customDir: undefined,
    cacheFile: projCacheFile,
    findOpen: () => null,
    resume: () => null,
    onFileScan: (file) => projReloadScans.push(path.basename(file)),
  });
  const projReloadCatalog = await projReloaded.listCatalog();
  await projReloaded.flushCache();
  assert.deepEqual(projReloadScans, []);
  assert.deepEqual(projReloadCatalog.sessions.map((entry) => entry.id), ["proj-valid"]);
  const projCleanedCache = JSON.parse(await readFile(projCacheFile, "utf8"));
  assert.equal(
    projCleanedCache.entries.some((row) => row[0].includes("..project")),
    false,
    "disk cache must purge ..project/session.jsonl entry",
  );
});

test("createSessionHistory tracks server-only hiddenPathKeys and catalogVisibility across warm, partial scans, recovery, and invalidation", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-hist-visibility-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const sessDir = path.join(base, "sessions");
  const movedAway = path.join(base, "sessions-unmounted");
  const folderVisible = path.join(base, "proj-visible");
  const folderHidden = path.join(base, "proj-hidden");
  await mkdir(sessDir);
  await mkdir(folderVisible);
  // folderHidden starts missing.
  const fileVisible = path.join(sessDir, "visible.jsonl");
  const fileHidden = path.join(sessDir, "hidden.jsonl");
  await writeFile(fileVisible, makeSessionContent({ id: "vis", cwd: folderVisible, prompt: "Visible" }));
  await writeFile(fileHidden, makeSessionContent({ id: "hid", cwd: folderHidden, prompt: "Hidden" }));
  await delay(40);

  const history = createSessionHistory({
    root: sessDir,
    customDir: sessDir,
    findOpen: () => null,
    resume: () => null,
  });

  // Before any scan, visibility reports ready: false.
  assert.equal(history.catalogVisibility().ready, false);
  assert.equal(history.hiddenPathKeys().size, 0);

  // warm() populates both hiddenPathKeys and visiblePathKeys.
  const warmed = await history.warm();
  assert.equal(warmed?.complete, true);
  const hiddenKey = sessionPathKey(fileHidden);
  const visibleKey = sessionPathKey(fileVisible);
  const returnedHidden = history.hiddenPathKeys();
  assert.deepEqual([...returnedHidden], [hiddenKey]);
  // Defensive copy check: mutating returned Set cannot alter internal state.
  returnedHidden.clear();
  assert.deepEqual([...history.hiddenPathKeys()], [hiddenKey]);

  const vis1 = history.catalogVisibility();
  assert.equal(vis1.ready, true);
  assert.equal(vis1.complete, true);
  assert.deepEqual([...vis1.visiblePathKeys], [visibleKey]);
  assert.deepEqual([...vis1.hiddenPathKeys], [hiddenKey]);

  // Empty invalidate([]) and targeted invalidate([fileVisible]) mark catalog stale
  // and keep known hidden keys intact until a fresh scan completes.
  history.invalidate([]);
  assert.deepEqual([...history.hiddenPathKeys()], [hiddenKey]);
  const visAfterEmptyInvalidation = history.catalogVisibility();
  assert.equal(visAfterEmptyInvalidation.stale, true);
  assert.equal(visAfterEmptyInvalidation.ready, false);
  assert.equal(visAfterEmptyInvalidation.complete, false);

  history.invalidate([fileVisible]);
  assert.deepEqual([...history.hiddenPathKeys()], [hiddenKey]);
  assert.equal(history.catalogVisibility().stale, true);
  assert.equal(history.catalogVisibility().ready, false);
  assert.equal(history.catalogVisibility().complete, false);

  // Partial / incomplete scan (root temporarily unmounted) preserves known hidden keys.
  await rename(sessDir, movedAway);
  const partial = await history.listCatalog();
  assert.equal(partial.complete, false);
  assert.deepEqual([...history.hiddenPathKeys()], [hiddenKey], "incomplete scan must not drop known hidden keys");
  assert.equal(history.catalogVisibility().complete, false);
  assert.equal(history.catalogVisibility().stale, false);

  // Restore root and hidden folder -> recovery removes hiddenKey and promotes it to visiblePathKeys.
  await rename(movedAway, sessDir);
  await mkdir(folderHidden);
  const recovered = await history.listCatalog();
  assert.equal(recovered.complete, true);
  assert.equal(history.hiddenPathKeys().size, 0);
  assert.equal(history.catalogVisibility().ready, true);
  assert.equal(history.catalogVisibility().complete, true);
  assert.equal(history.catalogVisibility().stale, false);
  assert.deepEqual([...history.catalogVisibility().visiblePathKeys].sort(), [hiddenKey, visibleKey].sort());

  // Removing folderHidden + bounded validateTarget records hiddenKey; restoring + validateTarget clears it.
  await rm(folderHidden, { recursive: true });
  const valHidden = await history.validateTarget({ sessionPath: fileHidden, sessionId: "hid" });
  assert.equal(valHidden.status, "hidden");
  assert.equal(history.hiddenPathKeys().has(hiddenKey), true);

  await mkdir(folderHidden);
  const valOk = await history.validateTarget({ sessionPath: fileHidden, sessionId: "hid" });
  assert.equal(valOk.ok, true);
  assert.equal(history.hiddenPathKeys().has(hiddenKey), false);

  // Targeted invalidation on a hidden path MUST preserve hiddenKey and mark
  // catalog stale (not ready/complete), even through a failed refresh, until
  // verified visibility or explicit verified deletion clears it.
  await rm(folderHidden, { recursive: true });
  const hiddenScan = await history.listCatalog();
  assert.equal(hiddenScan.complete, true);
  assert.equal(history.hiddenPathKeys().has(hiddenKey), true);
  assert.equal(history.catalogVisibility().ready, true);
  assert.equal(history.catalogVisibility().complete, true);

  history.invalidate([fileHidden]);
  assert.equal(
    history.hiddenPathKeys().has(hiddenKey),
    true,
    "targeted invalidation must preserve known hidden keys",
  );
  const visStale = history.catalogVisibility();
  assert.equal(visStale.stale, true, "targeted invalidation must mark catalog stale");
  assert.equal(visStale.ready, false, "stale catalog must not report ready");
  assert.equal(visStale.complete, false, "stale catalog must not report complete");
  assert.equal(visStale.hiddenPathKeys.has(hiddenKey), true);

  // Failed/incomplete refresh while root is unavailable still preserves hiddenKey.
  await rename(sessDir, movedAway);
  const failedRefresh = await history.listCatalog();
  assert.equal(failedRefresh.complete, false);
  assert.equal(
    history.hiddenPathKeys().has(hiddenKey),
    true,
    "failed refresh after targeted invalidation must preserve known hidden keys",
  );
  assert.equal(history.catalogVisibility().complete, false);

  // Recovery while folder is still missing confirms hiddenKey and restores ready/complete.
  await rename(movedAway, sessDir);
  const stillHiddenRefresh = await history.listCatalog();
  assert.equal(stillHiddenRefresh.complete, true);
  assert.equal(history.hiddenPathKeys().has(hiddenKey), true);
  assert.equal(history.catalogVisibility().ready, true);
  assert.equal(history.catalogVisibility().complete, true);
  assert.equal(history.catalogVisibility().stale, false);

  // Only verified visibility or explicit verified deletion clears hiddenKey.
  await rm(fileHidden);
  history.invalidate([fileHidden], { deleted: true });
  assert.equal(
    history.hiddenPathKeys().has(hiddenKey),
    false,
    "explicit verified deletion clears the deleted hidden key",
  );
  assert.equal(history.catalogVisibility().stale, true);
  assert.equal(history.catalogVisibility().ready, false);
  assert.equal(history.catalogVisibility().complete, false);

  // Subsequent clean scan recovers ready/complete with only visible file.
  const afterDeletion = await history.listCatalog();
  assert.equal(afterDeletion.complete, true);
  assert.equal(history.hiddenPathKeys().size, 0);
  assert.deepEqual([...history.catalogVisibility().visiblePathKeys], [visibleKey]);
});

test("warm scan checks many unique cwds in bounded parallel without deduplication loss or bypassing validation", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-hist-cwd-parallel-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const sessDir = path.join(base, "sessions");
  await mkdir(sessDir);

  const uniqueCount = 96;
  const visibleCwds = [];
  const missingCwds = [];
  for (let i = 0; i < uniqueCount; i += 1) {
    const dir = path.join(base, `proj-${String(i).padStart(3, "0")}`);
    if (i % 3 === 0) {
      missingCwds.push(dir);
    } else {
      await mkdir(dir);
      visibleCwds.push(dir);
    }
  }

  // Write 2 files per unique cwd (192 files total) to verify both dedup and bounded concurrency.
  const allCwds = [...visibleCwds, ...missingCwds];
  for (let i = 0; i < allCwds.length; i += 1) {
    const cwd = allCwds[i];
    for (let copy = 0; copy < 2; copy += 1) {
      const id = `s-${i}-${copy}`;
      await writeFile(
        path.join(sessDir, `${id}.jsonl`),
        makeSessionContent({ id, cwd, prompt: `Task ${id}` }),
      );
    }
  }
  await delay(40);

  const cache = new Map();
  // Cold seed first.
  const cold = await scanSessionHistoryCatalog({ root: sessDir, customDir: sessDir, cache, withRevision: true });
  assert.equal(cold.complete, true);
  assert.equal(cold.sessions.length, visibleCwds.length * 2);
  assert.equal(cold.hiddenPaths.length, missingCwds.length * 2);

  // Warm scan with instrumented checkFolder to observe concurrency and deduplication.
  let inFlight = 0;
  let maxInFlight = 0;
  const checkedCounts = new Map();
  const rescanned = [];
  const missingSet = new Set(missingCwds);
  const warm = await scanSessionHistoryCatalog({
    root: sessDir,
    customDir: sessDir,
    cache,
    withRevision: true,
    onFileScan: (file) => rescanned.push(file),
    checkFolder: async (cwd) => {
      checkedCounts.set(cwd, (checkedCounts.get(cwd) || 0) + 1);
      inFlight += 1;
      if (inFlight > maxInFlight) maxInFlight = inFlight;
      await delay(5);
      inFlight -= 1;
      return missingSet.has(cwd);
    },
  });

  assert.equal(warm.complete, true);
  assert.deepEqual(rescanned, [], "warm scan performs zero file reads for unchanged sessions");
  assert.equal(warm.sessions.length, visibleCwds.length * 2);
  assert.equal(warm.hiddenPaths.length, missingCwds.length * 2);
  assert.equal(checkedCounts.size, uniqueCount, "every unique cwd (visible + cached hidden) is checked live");
  for (const [cwd, count] of checkedCounts) {
    assert.equal(count, 1, `cwd ${cwd} must be checked exactly once per scan`);
  }
  assert.ok(maxInFlight > 1, `expected parallel folder checks, got maxInFlight=${maxInFlight}`);
  assert.ok(
    maxInFlight <= FOLDER_CHECK_CONCURRENCY,
    `maxInFlight (${maxInFlight}) must not exceed FOLDER_CHECK_CONCURRENCY (${FOLDER_CHECK_CONCURRENCY})`,
  );
});

test("complete scan preserves hiddenPathKeys across malformed-header omissions until positive visibility or verified deletion", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-hist-hidden-malformed-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const sessDir = path.join(base, "sessions");
  const folderVisible = path.join(base, "proj-visible");
  const folderHiddenA = path.join(base, "proj-hidden-a");
  const folderHiddenB = path.join(base, "proj-hidden-b");
  await mkdir(sessDir);
  await mkdir(folderVisible);

  const fileVisible = path.join(sessDir, "vis.jsonl");
  const fileHiddenA = path.join(sessDir, "hid-a.jsonl");
  const fileHiddenB = path.join(sessDir, "hid-b.jsonl");
  const validHiddenAContent = makeSessionContent({ id: "hid-a", cwd: folderHiddenA, prompt: "Hidden A" });
  const validHiddenBContent = makeSessionContent({ id: "hid-b", cwd: folderHiddenB, prompt: "Hidden B" });
  await writeFile(fileVisible, makeSessionContent({ id: "vis", cwd: folderVisible, prompt: "Visible" }));
  await writeFile(fileHiddenA, validHiddenAContent);
  await writeFile(fileHiddenB, validHiddenBContent);
  await delay(40);

  const history = createSessionHistory({
    root: sessDir,
    customDir: sessDir,
    findOpen: () => null,
    resume: () => null,
  });

  // 1. Initial complete scan records both hidden keys.
  const initial = await history.listCatalog();
  assert.equal(initial.complete, true);
  const keyA = sessionPathKey(fileHiddenA);
  const keyB = sessionPathKey(fileHiddenB);
  assert.equal(history.hiddenPathKeys().has(keyA), true);
  assert.equal(history.hiddenPathKeys().has(keyB), true);

  // 2. Rewrite both hidden files with malformed headers (intentional omission on a complete scan)
  //    and run targeted invalidation followed by a complete scan -> hidden evidence MUST remain!
  await writeFile(fileHiddenA, '{"type":"session","id":"hid-a-truncated');
  await writeFile(fileHiddenB, "not-valid-json\n");
  await delay(40);
  history.invalidate([fileHiddenA, fileHiddenB]);
  assert.equal(history.hiddenPathKeys().has(keyA), true);
  assert.equal(history.hiddenPathKeys().has(keyB), true);

  const afterMalformedScan = await history.listCatalog();
  assert.equal(afterMalformedScan.complete, true, "malformed headers are intentional omissions on a complete scan");
  assert.deepEqual(afterMalformedScan.sessions.map((s) => s.id), ["vis"]);
  assert.equal(
    history.hiddenPathKeys().has(keyA),
    true,
    "complete scan omitting malformed-header file must keep previously known hiddenPathKeys",
  );
  assert.equal(
    history.hiddenPathKeys().has(keyB),
    true,
    "complete scan omitting malformed-header file must keep previously known hiddenPathKeys",
  );
  assert.equal(history.catalogVisibility().hiddenPathKeys.has(keyA), true);
  assert.equal(history.catalogVisibility().hiddenPathKeys.has(keyB), true);

  // 3. Path A: Positive visibility (restore valid header and working folder) clears keyA only.
  await mkdir(folderHiddenA);
  await writeFile(fileHiddenA, validHiddenAContent);
  await delay(40);
  history.invalidate([fileHiddenA]);
  const afterVisibleRecovery = await history.listCatalog();
  assert.equal(afterVisibleRecovery.complete, true);
  assert.deepEqual(afterVisibleRecovery.sessions.map((s) => s.id).sort(), ["hid-a", "vis"]);
  assert.equal(history.hiddenPathKeys().has(keyA), false, "positive visibility clears hiddenPathKeys");
  assert.equal(history.hiddenPathKeys().has(keyB), true, "unrelated omitted hidden key stays hidden");

  // 4. Path B: Verified deletion clears keyB and subsequent complete scan keeps it cleared.
  await rm(fileHiddenB);
  history.invalidate([fileHiddenB], { deleted: true });
  assert.equal(history.hiddenPathKeys().has(keyB), false, "verified deletion clears hiddenPathKeys");
  const afterDeletion = await history.listCatalog();
  assert.equal(afterDeletion.complete, true);
  assert.equal(history.hiddenPathKeys().size, 0);
});
