import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { appendFile, chmod, mkdir, mkdtemp, readFile, rename, rm, symlink, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { inspect } from "node:util";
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
  let catalogScans = 0;
  const history = createSessionHistory({
    root: sessDir,
    customDir: sessDir,
    findOpen: () => null,
    resume: () => null,
    now: () => fakeNow,
    onFileScan: () => { scans += 1; },
    scanHooks: { onScanStart: () => { catalogScans += 1; } },
  });

  // 1. Warm completes -> consumed once within 5s (at exact boundary) when disk is unchanged,
  //    without running another catalog scan; a second listCatalog() runs a fresh scan (one-shot).
  const warmed = await history.warm();
  assert.equal(warmed?.complete, true);
  assert.equal(catalogScans, 1);
  assert.equal(scans, 1);

  fakeNow += WARM_RESULT_TTL_MS; // Exactly at 5s boundary -> still valid while unchanged
  const consumed = await history.listCatalog();
  assert.deepEqual(consumed.sessions.map((s) => s.id), ["a"], "first listCatalog consumes one-shot warm result");
  assert.equal(catalogScans, 1, "unchanged warm handoff avoids an additional catalog scan");
  assert.equal(scans, 1);

  // Add a second file between first and second consumption: second listCatalog() runs a fresh scan
  // because warm handoff is strictly one-shot, and unchanged a.jsonl warm-hits scanCache.
  const fileB = path.join(sessDir, "b.jsonl");
  await writeFile(fileB, makeSessionContent({ id: "b", cwd: base, prompt: "Added later" }));
  await delay(40);

  const secondList = await history.listCatalog();
  assert.deepEqual(secondList.sessions.map((s) => s.id).sort(), ["a", "b"], "warm handoff is strictly one-shot");
  assert.equal(catalogScans, 2, "second listCatalog runs a fresh scan after one-shot consumption");
  assert.equal(scans, 2, "only new file b.jsonl scanned; unchanged a.jsonl warm-hit scanCache");

  // 1b. Adding a new file AFTER warm() and BEFORE first listCatalog() must be immediately visible.
  await history.warm();
  assert.equal(catalogScans, 3);
  assert.equal(scans, 2);
  const fileBeforeFirst = path.join(sessDir, "b-before-first.jsonl");
  await writeFile(fileBeforeFirst, makeSessionContent({ id: "b-before-first", cwd: base, prompt: "Added before first read" }));
  await delay(40);

  const immediateFirst = await history.listCatalog();
  assert.equal(immediateFirst.complete, true);
  assert.deepEqual(
    immediateFirst.sessions.map((s) => s.id).sort(),
    ["a", "b", "b-before-first"],
    "new file created after warm() and before first listCatalog() must be immediately visible",
  );
  assert.equal(catalogScans, 4);
  assert.equal(scans, 3, "only the newly added file is read; prior unchanged files warm-hit scanCache");
  await rm(fileBeforeFirst);
  await delay(40);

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

test("warm() discovery freshness detects external additions, replacements, removals, root swaps, and empty-dir transitions in flat and per-project layouts", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-hist-warm-freshness-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const workCwd = path.join(base, "work");
  await mkdir(workCwd);

  // --- A. Flat layout (including empty root, replacements, removals, and root swap/symlink repoint) ---
  const emptyFlat = path.join(base, "empty-flat");
  await mkdir(emptyFlat);
  await delay(40);

  let emptyFlatCatalogScans = 0;
  const emptyFlatHistory = createSessionHistory({
    root: emptyFlat,
    customDir: emptyFlat,
    findOpen: () => null,
    resume: () => null,
    scanHooks: { onScanStart: () => { emptyFlatCatalogScans += 1; } },
  });
  const emptyWarmed = await emptyFlatHistory.warm();
  assert.equal(emptyWarmed?.complete, true);
  assert.deepEqual(emptyWarmed?.sessions, []);
  assert.equal(emptyFlatCatalogScans, 1);

  // Unchanged empty root uses warm handoff (0 extra catalog scans), then expires one-shot.
  const emptyFirst = await emptyFlatHistory.listCatalog();
  assert.equal(emptyFirst.complete, true);
  assert.deepEqual(emptyFirst.sessions, []);
  assert.equal(emptyFlatCatalogScans, 1, "unchanged empty root reuses warm handoff");
  const emptySecond = await emptyFlatHistory.listCatalog();
  assert.equal(emptySecond.complete, true);
  assert.equal(emptyFlatCatalogScans, 2, "empty root warm handoff is one-shot");

  // Warm empty root, then add first session immediately (without delay) -> visible on first read.
  await emptyFlatHistory.warm();
  assert.equal(emptyFlatCatalogScans, 3);
  const firstFlatFile = path.join(emptyFlat, "first.jsonl");
  await writeFile(firstFlatFile, makeSessionContent({ id: "first", cwd: workCwd, prompt: "First in empty root" }));
  const afterFirstAdd = await emptyFlatHistory.listCatalog();
  assert.equal(afterFirstAdd.complete, true);
  assert.deepEqual(afterFirstAdd.sessions.map((s) => s.id), ["first"]);
  assert.equal(emptyFlatCatalogScans, 4);

  // Warm with 1 session, then atomically replace it and remove another -> detected immediately.
  await delay(40);
  const flatScans = [];
  let flatCatalogScans = 0;
  const flatHistory = createSessionHistory({
    root: emptyFlat,
    customDir: emptyFlat,
    findOpen: () => null,
    resume: () => null,
    onFileScan: (file) => flatScans.push(path.basename(file)),
    scanHooks: { onScanStart: () => { flatCatalogScans += 1; } },
  });
  await flatHistory.warm();
  assert.equal(flatCatalogScans, 1);
  assert.deepEqual(flatScans, ["first.jsonl"]);
  flatScans.length = 0;

  const replacementTmp = path.join(base, "replacement.tmp");
  await writeFile(replacementTmp, makeSessionContent({ id: "first-replaced", cwd: workCwd, prompt: "Atomically replaced" }));
  await rename(replacementTmp, firstFlatFile);
  const afterAtomicReplace = await flatHistory.listCatalog();
  assert.equal(afterAtomicReplace.complete, true);
  assert.deepEqual(afterAtomicReplace.sessions.map((s) => s.id), ["first-replaced"]);
  assert.equal(flatCatalogScans, 2);

  // Root deleted/unmounted after warm() -> never returns stale complete: true; recovers with 0 rescans.
  await delay(40);
  await flatHistory.warm();
  flatScans.length = 0;
  const movedRoot = path.join(base, "empty-flat-moved");
  await rename(emptyFlat, movedRoot);
  const missingRoot = await flatHistory.listCatalog();
  assert.equal(missingRoot.complete, false);
  assert.deepEqual(missingRoot.sessions, []);
  await rename(movedRoot, emptyFlat);
  const recoveredRoot = await flatHistory.listCatalog();
  assert.equal(recoveredRoot.complete, true);
  assert.deepEqual(recoveredRoot.sessions.map((s) => s.id), ["first-replaced"]);
  assert.deepEqual(flatScans, [], "unchanged file warm-hits scanCache on recovery");

  // Root replaced with a brand-new directory at the same path after warm() -> detected via inode change.
  await delay(40);
  await flatHistory.warm();
  const oldRootBackup = path.join(base, "empty-flat-old");
  await rename(emptyFlat, oldRootBackup);
  await mkdir(emptyFlat);
  await writeFile(path.join(emptyFlat, "swapped.jsonl"), makeSessionContent({ id: "swapped", cwd: workCwd, prompt: "New root" }));
  const afterRootReplace = await flatHistory.listCatalog();
  assert.equal(afterRootReplace.complete, true);
  assert.deepEqual(afterRootReplace.sessions.map((s) => s.id), ["swapped"]);

  // Symlinked configured root repointed to another directory after warm() -> detected via canonicalRoot check.
  const targetA = path.join(base, "link-target-a");
  const targetB = path.join(base, "link-target-b");
  const rootLink = path.join(base, "root-link");
  await mkdir(targetA);
  await mkdir(targetB);
  await writeFile(path.join(targetA, "ta.jsonl"), makeSessionContent({ id: "ta", cwd: workCwd, prompt: "Target A" }));
  await writeFile(path.join(targetB, "tb.jsonl"), makeSessionContent({ id: "tb", cwd: workCwd, prompt: "Target B" }));
  await symlink(targetA, rootLink, process.platform === "win32" ? "junction" : "dir");
  await delay(40);

  const linkedHistory = createSessionHistory({
    root: rootLink,
    customDir: rootLink,
    findOpen: () => null,
    resume: () => null,
  });
  assert.deepEqual((await linkedHistory.warm())?.sessions.map((s) => s.id), ["ta"]);
  await rm(rootLink);
  await symlink(targetB, rootLink, process.platform === "win32" ? "junction" : "dir");
  const afterRepoint = await linkedHistory.listCatalog();
  assert.equal(afterRepoint.complete, true);
  assert.deepEqual(afterRepoint.sessions.map((s) => s.id), ["tb"]);

  // --- B. Per-project layout (empty root, existing project, empty project, new project, removals, dir replacement) ---
  const emptyProjRoot = path.join(base, "empty-proj-root");
  await mkdir(emptyProjRoot);
  await delay(40);

  const emptyProjHistory = createSessionHistory({
    root: emptyProjRoot,
    customDir: undefined,
    findOpen: () => null,
    resume: () => null,
  });
  assert.deepEqual((await emptyProjHistory.warm())?.sessions, []);
  const firstProjDir = path.join(emptyProjRoot, "--proj-first--");
  await mkdir(firstProjDir);
  await writeFile(path.join(firstProjDir, "p0.jsonl"), makeSessionContent({ id: "p0", cwd: workCwd, prompt: "First proj" }));
  const fromEmptyProj = await emptyProjHistory.listCatalog();
  assert.equal(fromEmptyProj.complete, true);
  assert.deepEqual(fromEmptyProj.sessions.map((s) => s.id), ["p0"]);

  const projRoot = path.join(base, "proj-root");
  const projA = path.join(projRoot, "--proj-a--");
  const projEmpty = path.join(projRoot, "--proj-empty--");
  await mkdir(projA, { recursive: true });
  await mkdir(projEmpty, { recursive: true });
  await symlink(projA, path.join(projRoot, "--proj-a-link--"), process.platform === "win32" ? "junction" : "dir");
  const projAFile1 = path.join(projA, "a1.jsonl");
  await writeFile(projAFile1, makeSessionContent({ id: "a1", cwd: workCwd, prompt: "Proj A 1" }));
  await delay(40);

  const projScans = [];
  let projCatalogScans = 0;
  const projHistory = createSessionHistory({
    root: projRoot,
    customDir: undefined,
    findOpen: () => null,
    resume: () => null,
    onFileScan: (file) => projScans.push(path.basename(file)),
    scanHooks: { onScanStart: () => { projCatalogScans += 1; } },
  });

  // Unchanged per-project tree (including empty project dir + symlink alias) uses warm handoff with 0 extra scans.
  await projHistory.warm();
  assert.equal(projCatalogScans, 1);
  assert.deepEqual(projScans, ["a1.jsonl"]);
  projScans.length = 0;

  const unchangedProj = await projHistory.listCatalog();
  assert.equal(unchangedProj.complete, true);
  assert.deepEqual(unchangedProj.sessions.map((s) => s.id), ["a1"]);
  assert.equal(projCatalogScans, 1, "unchanged per-project tree reuses warm handoff without extra scan");
  assert.deepEqual(projScans, []);

  // Second listCatalog runs fresh scan (one-shot) with 0 file rescans.
  const oneShotSecond = await projHistory.listCatalog();
  assert.equal(oneShotSecond.complete, true);
  assert.equal(projCatalogScans, 2);
  assert.deepEqual(projScans, []);

  // 1) New file added inside existing project dir after warm().
  await projHistory.warm();
  assert.equal(projCatalogScans, 3);
  projScans.length = 0;
  const projAFile2 = path.join(projA, "a2.jsonl");
  await writeFile(projAFile2, makeSessionContent({ id: "a2", cwd: workCwd, prompt: "Proj A 2" }));
  const afterExistingProjAdd = await projHistory.listCatalog();
  assert.equal(afterExistingProjAdd.complete, true);
  assert.deepEqual(afterExistingProjAdd.sessions.map((s) => s.id).sort(), ["a1", "a2"]);
  assert.equal(projCatalogScans, 4);
  assert.deepEqual(projScans, ["a2.jsonl"], "only new file in existing project dir is scanned");

  // 2) New file added inside previously EMPTY project dir after warm().
  await delay(40);
  await projHistory.warm();
  assert.equal(projCatalogScans, 5);
  projScans.length = 0;
  const projEmptyFile = path.join(projEmpty, "e1.jsonl");
  await writeFile(projEmptyFile, makeSessionContent({ id: "e1", cwd: workCwd, prompt: "In empty project" }));
  const afterEmptyProjAdd = await projHistory.listCatalog();
  assert.equal(afterEmptyProjAdd.complete, true);
  assert.deepEqual(afterEmptyProjAdd.sessions.map((s) => s.id).sort(), ["a1", "a2", "e1"]);
  assert.equal(projCatalogScans, 6);
  assert.deepEqual(projScans, ["e1.jsonl"], "empty project dir stamp catches first session added there");

  // 3) Brand-new project directory created after warm().
  await delay(40);
  await projHistory.warm();
  assert.equal(projCatalogScans, 7);
  projScans.length = 0;
  const projNew = path.join(projRoot, "--proj-new--");
  await mkdir(projNew);
  const projNewFile = path.join(projNew, "n1.jsonl");
  await writeFile(projNewFile, makeSessionContent({ id: "n1", cwd: workCwd, prompt: "New project dir" }));
  const afterNewProjDir = await projHistory.listCatalog();
  assert.equal(afterNewProjDir.complete, true);
  assert.deepEqual(afterNewProjDir.sessions.map((s) => s.id).sort(), ["a1", "a2", "e1", "n1"]);
  assert.equal(projCatalogScans, 8);
  assert.deepEqual(projScans, ["n1.jsonl"]);

  // 4) File removed inside existing project dir after warm().
  await delay(40);
  await projHistory.warm();
  projScans.length = 0;
  await rm(projAFile2);
  const afterFileRemove = await projHistory.listCatalog();
  assert.equal(afterFileRemove.complete, true);
  assert.deepEqual(afterFileRemove.sessions.map((s) => s.id).sort(), ["a1", "e1", "n1"]);
  assert.deepEqual(projScans, [], "file removal does not rescan remaining cached files");

  // 5) Entire project dir removed after warm().
  await delay(40);
  await projHistory.warm();
  projScans.length = 0;
  await rm(projNew, { recursive: true });
  const afterDirRemove = await projHistory.listCatalog();
  assert.equal(afterDirRemove.complete, true);
  assert.deepEqual(afterDirRemove.sessions.map((s) => s.id).sort(), ["a1", "e1"]);
  assert.deepEqual(projScans, []);

  // 6) Existing project dir replaced at same path after warm().
  await delay(40);
  await projHistory.warm();
  projScans.length = 0;
  const projEmptyBackup = path.join(base, "proj-empty-backup");
  await rename(projEmpty, projEmptyBackup);
  await mkdir(projEmpty);
  await writeFile(path.join(projEmpty, "e2.jsonl"), makeSessionContent({ id: "e2", cwd: workCwd, prompt: "Replaced dir" }));
  const afterDirReplace = await projHistory.listCatalog();
  assert.equal(afterDirReplace.complete, true);
  assert.deepEqual(afterDirReplace.sessions.map((s) => s.id).sort(), ["a1", "e2"]);
  assert.deepEqual(projScans, ["e2.jsonl"]);
});

test("warm() handoff rejects failed freshness checks, including unreadable directories, without returning stale complete results", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-hist-warm-fail-"));
  const projRoot = path.join(base, "sessions");
  const projA = path.join(projRoot, "--proj-a--");
  const projB = path.join(projRoot, "--proj-b--");
  await mkdir(projA, { recursive: true });
  await mkdir(projB, { recursive: true });
  t.after(async () => {
    await chmod(projRoot, 0o755).catch(() => {});
    await chmod(projB, 0o755).catch(() => {});
    await rm(base, { recursive: true, force: true });
  });

  await writeFile(path.join(projA, "a.jsonl"), makeSessionContent({ id: "a", cwd: base, prompt: "Alpha" }));
  await writeFile(path.join(projB, "b.jsonl"), makeSessionContent({ id: "b", cwd: base, prompt: "Beta" }));
  await delay(40);

  // 1. Platform-independent freshness check failure falls back cleanly to a fresh scan with 0 rescans.
  let catalogScans = 0;
  let shouldFailCheck = true;
  const scanned = [];
  const history = createSessionHistory({
    root: projRoot,
    customDir: undefined,
    findOpen: () => null,
    resume: () => null,
    onFileScan: (file) => scanned.push(path.basename(file)),
    scanHooks: {
      onScanStart: () => { catalogScans += 1; },
      onBeforeWarmCheck: () => {
        if (shouldFailCheck) {
          shouldFailCheck = false;
          throw new Error("simulated stat failure");
        }
      },
    },
  });
  const warmed = await history.warm();
  assert.equal(warmed?.complete, true);
  assert.equal(catalogScans, 1);
  scanned.length = 0;

  const afterInjectedFail = await history.listCatalog();
  assert.equal(afterInjectedFail.complete, true);
  assert.deepEqual(afterInjectedFail.sessions.map((s) => s.id).sort(), ["a", "b"]);
  assert.equal(catalogScans, 2, "failed freshness check must fall back to a fresh scan");
  assert.deepEqual(scanned, [], "fallback scan warm-hits unchanged files");

  // 2. Real unreadable project directory or root after warm() returns complete: false and recovers cleanly.
  if (canEnforceChmod) {
    await history.warm();
    await chmod(projB, 0o000);
    const partialSubdir = await history.listCatalog();
    assert.equal(partialSubdir.complete, false, "unreadable project dir after warm() must not serve stale complete result");
    assert.deepEqual(partialSubdir.sessions.map((s) => s.id), ["a"]);
    await chmod(projB, 0o755);
    scanned.length = 0;
    const recoveredSubdir = await history.listCatalog();
    assert.equal(recoveredSubdir.complete, true);
    assert.deepEqual(recoveredSubdir.sessions.map((s) => s.id).sort(), ["a", "b"]);
    assert.deepEqual(scanned, [], "recovery after unreadable project dir warm-hits unchanged files");

    await delay(40);
    await history.warm();
    await chmod(projRoot, 0o000);
    const unreadableRoot = await history.listCatalog();
    assert.equal(unreadableRoot.complete, false, "unreadable root after warm() must not serve stale complete result");
    assert.deepEqual(unreadableRoot.sessions, []);
    await chmod(projRoot, 0o755);
    scanned.length = 0;
    const recoveredRoot = await history.listCatalog();
    assert.equal(recoveredRoot.complete, true);
    assert.deepEqual(recoveredRoot.sessions.map((s) => s.id).sort(), ["a", "b"]);
    assert.deepEqual(scanned, [], "recovery after unreadable root warm-hits unchanged files");
  }
});

test("warm() handoff coalesces simultaneous consumers and guards against invalidation, expiry, or drift during awaited validation", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-hist-warm-race-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const sessDir = path.join(base, "sessions");
  await mkdir(sessDir);
  const fileA = path.join(sessDir, "a.jsonl");
  await writeFile(fileA, makeSessionContent({ id: "a", cwd: base, prompt: "Initial A" }));
  await delay(40);

  // 1. Many simultaneous consumers coalesce onto one healthy warm check with 0 extra catalog scans.
  const gate1 = createGate();
  let checkCount1 = 0;
  let scanCount1 = 0;
  const h1 = createSessionHistory({
    root: sessDir,
    customDir: sessDir,
    findOpen: () => null,
    resume: () => null,
    scanHooks: {
      onScanStart: () => { scanCount1 += 1; },
      onBeforeWarmCheck: async () => {
        checkCount1 += 1;
        await gate1.wait();
      },
    },
  });
  await h1.warm();
  assert.equal(scanCount1, 1);

  const consumers1 = [
    h1.listCatalog(),
    h1.listCatalog(),
    h1.listCatalog(),
    h1.listCatalog(),
    h1.list(),
  ];
  await gate1.reached;
  gate1.release();
  const [c1, c2, c3, c4, c5] = await Promise.all(consumers1);
  assert.equal(checkCount1, 1, "simultaneous consumers share one warm freshness check");
  assert.equal(scanCount1, 1, "healthy coalesced warm handoff performs zero extra catalog scans");
  assert.deepEqual(c1.sessions.map((s) => s.id), ["a"]);
  assert.deepEqual(c2, c1);
  assert.deepEqual(c3, c1);
  assert.deepEqual(c4, c1);
  assert.deepEqual(c5, c1.sessions);
  c1.sessions[0].title = "MUTATED";
  assert.equal(c2.sessions[0].title, "Initial A", "each coalesced consumer receives an independent clone");

  // One-shot guarantee: next listCatalog after the coalesced wave runs a fresh scan.
  await h1.listCatalog();
  assert.equal(scanCount1, 2);

  // 2. Many simultaneous consumers when disk drifted share one check and one single fresh scan.
  const gate2 = createGate();
  let checkCount2 = 0;
  let scanCount2 = 0;
  const fileScans2 = [];
  const h2 = createSessionHistory({
    root: sessDir,
    customDir: sessDir,
    findOpen: () => null,
    resume: () => null,
    onFileScan: (file) => fileScans2.push(path.basename(file)),
    scanHooks: {
      onScanStart: () => { scanCount2 += 1; },
      onBeforeWarmCheck: async () => {
        checkCount2 += 1;
        await gate2.wait();
      },
    },
  });
  await h2.warm();
  assert.equal(scanCount2, 1);
  fileScans2.length = 0;

  const p2a = h2.listCatalog();
  const p2b = h2.listCatalog();
  const p2c = h2.listCatalog();
  const p2d = h2.listCatalog();
  await gate2.reached;
  const fileB = path.join(sessDir, "b.jsonl");
  await writeFile(fileB, makeSessionContent({ id: "b", cwd: base, prompt: "Added during check" }));
  gate2.release();
  const driftedResults = await Promise.all([p2a, p2b, p2c, p2d]);
  assert.equal(checkCount2, 1, "simultaneous consumers share one check before fallback");
  assert.equal(scanCount2, 2, "failed warm check falls back to exactly one shared fresh scan");
  assert.deepEqual(fileScans2, ["b.jsonl"], "shared fallback scan reads only the new file");
  for (const res of driftedResults) {
    assert.equal(res.complete, true);
    assert.deepEqual(res.sessions.map((s) => s.id).sort(), ["a", "b"]);
  }
  await rm(fileB);
  await delay(40);

  // 3. Invalidation during awaited validation (both before and after stat match) rejects warm handoff,
  //    never lets pre-invalidation results leak, and coalesces with new-generation callers.
  const gate3 = createGate();
  let scanCount3 = 0;
  const h3 = createSessionHistory({
    root: sessDir,
    customDir: sessDir,
    findOpen: () => null,
    resume: () => null,
    scanHooks: {
      onScanStart: () => { scanCount3 += 1; },
      onAfterWarmCheck: async () => {
        // Stamps already matched on disk, then invalidate() fires before handoff completes.
        await gate3.wait();
      },
    },
  });
  await h3.warm();
  assert.equal(scanCount3, 1);

  const oldGenA = h3.listCatalog();
  const oldGenB = h3.listCatalog();
  await gate3.reached;
  await writeFile(fileA, makeSessionContent({ id: "a", cwd: base, prompt: "Initial A", name: "Post-Invalidation Title" }));
  h3.invalidate([fileA]);
  const newGenC = h3.listCatalog();
  gate3.release();
  const [r3a, r3b, r3c] = await Promise.all([oldGenA, oldGenB, newGenC]);
  assert.equal(r3a.sessions[0].title, "Post-Invalidation Title");
  assert.equal(r3b.sessions[0].title, "Post-Invalidation Title");
  assert.equal(r3c.sessions[0].title, "Post-Invalidation Title");
  assert.equal(h3.findEntry(fileA)?.title, "Post-Invalidation Title");
  assert.ok(scanCount3 >= 2 && scanCount3 <= 3, `expected bounded post-invalidation scan count, got ${scanCount3}`);

  // 4. TTL expiry occurring during awaited validation also rejects the warm result.
  await delay(40);
  let clock4 = 50_000;
  let scanCount4 = 0;
  const gate4 = createGate();
  const h4 = createSessionHistory({
    root: sessDir,
    customDir: sessDir,
    findOpen: () => null,
    resume: () => null,
    now: () => clock4,
    scanHooks: {
      onScanStart: () => { scanCount4 += 1; },
      onBeforeWarmCheck: async () => {
        await gate4.wait();
      },
    },
  });
  await h4.warm();
  assert.equal(scanCount4, 1);
  const expiringRead = h4.listCatalog();
  await gate4.reached;
  clock4 += WARM_RESULT_TTL_MS + 1;
  gate4.release();
  const expiringRes = await expiringRead;
  assert.equal(expiringRes.complete, true);
  assert.equal(scanCount4, 2, "warm result expiring during validation must trigger a fresh scan");

  // 5. Repeated warm() call after external creation detects drift and refreshes instead of peeking stale result.
  const h5 = createSessionHistory({
    root: sessDir,
    customDir: sessDir,
    findOpen: () => null,
    resume: () => null,
  });
  assert.deepEqual((await h5.warm())?.sessions.map((s) => s.id), ["a"]);
  const fileC = path.join(sessDir, "c.jsonl");
  await writeFile(fileC, makeSessionContent({ id: "c", cwd: base, prompt: "Before second warm" }));
  const secondWarm = await h5.warm();
  assert.equal(secondWarm?.complete, true);
  assert.deepEqual(secondWarm?.sessions.map((s) => s.id).sort(), ["a", "c"]);
});

function scheduleNestedMicrotasks(depth, fn) {
  let chain = Promise.resolve();
  for (let i = 0; i < depth; i += 1) {
    chain = chain.then(() => {});
  }
  return chain.then(fn);
}

test("warm() handoff and peek enforce final generation and TTL guards across the outer await boundary", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-hist-warm-outer-await-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const sessDir = path.join(base, "sessions");
  await mkdir(sessDir);
  const fileA = path.join(sessDir, "a.jsonl");

  // 1. Invalidation landing during the outer await after consumeWarmResult() finishes
  //    (for coalesced listCatalog() and warm() callers sharing activeWarmCheck) must
  //    fall through to a fresh shared scan and never return the pre-invalidation title.
  let listObservedPending = false;
  let listObservedSettled = false;
  for (let depth = 1; depth <= 12; depth += 1) {
    await writeFile(fileA, makeSessionContent({ id: "a", cwd: base, prompt: "Prompt", name: "Before" }));
    await delay(40);

    let scanCount = 0;
    let armed = false;
    let p1;
    let p2;
    let w1;
    let p1PendingAtInvalidate = false;
    let p2PendingAtInvalidate = false;
    let w1PendingAtInvalidate = false;
    let invalidateDone = Promise.resolve();

    const history = createSessionHistory({
      root: sessDir,
      customDir: sessDir,
      findOpen: () => null,
      resume: () => null,
      scanHooks: {
        onScanStart: () => { scanCount += 1; },
        onAfterWarmCheck: () => {
          if (!armed) return;
          armed = false;
          invalidateDone = scheduleNestedMicrotasks(depth, () => {
            p1PendingAtInvalidate = inspect(p1).includes("<pending>");
            p2PendingAtInvalidate = inspect(p2).includes("<pending>");
            w1PendingAtInvalidate = inspect(w1).includes("<pending>");
            writeFileSync(fileA, makeSessionContent({ id: "a", cwd: base, prompt: "Prompt", name: "After" }));
            history.invalidate([fileA]);
          });
        },
      },
    });

    const initialWarm = await history.warm();
    assert.equal(initialWarm?.sessions[0]?.title, "Before");
    assert.equal(scanCount, 1);

    armed = true;
    p1 = history.listCatalog();
    p2 = history.listCatalog();
    w1 = history.warm();
    const [r1, r2, rw] = await Promise.all([p1, p2, w1]);
    await invalidateDone;

    if (p1PendingAtInvalidate) {
      listObservedPending = true;
      assert.equal(r1.sessions[0].title, "After", `listCatalog() caller 1 returned stale warm title at microtask depth ${depth}`);
      assert.equal(scanCount, 2, `listCatalog() must fall through to one shared fresh scan at microtask depth ${depth}`);
    } else {
      listObservedSettled = true;
    }
    if (p2PendingAtInvalidate) {
      assert.equal(r2.sessions[0].title, "After", `listCatalog() caller 2 returned stale warm title at microtask depth ${depth}`);
      assert.equal(scanCount, 2, `coalesced listCatalog() callers must share one fresh scan at microtask depth ${depth}`);
    }
    if (w1PendingAtInvalidate) {
      assert.equal(rw?.sessions[0]?.title, "After", `coalesced warm() returned stale warm title at microtask depth ${depth}`);
      assert.equal(scanCount, 2, `coalesced warm() must share one fresh scan at microtask depth ${depth}`);
    }
  }
  assert.equal(listObservedPending, true, "sweep must exercise invalidation before listCatalog() settles");
  assert.equal(listObservedSettled, true, "sweep must span past listCatalog() settlement");

  // 2. Equivalent outer-await invalidation during warm() peek (peekFreshWarmResult) must
  //    not return the stale warm snapshot; it must fall through to a fresh scan.
  let warmObservedPending = false;
  let warmObservedSettled = false;
  for (let depth = 1; depth <= 12; depth += 1) {
    await writeFile(fileA, makeSessionContent({ id: "a", cwd: base, prompt: "Prompt", name: "Before" }));
    await delay(40);

    let scanCount = 0;
    let armed = false;
    let warmPeek;
    let pendingAtInvalidate = false;
    let invalidateDone = Promise.resolve();

    const history = createSessionHistory({
      root: sessDir,
      customDir: sessDir,
      findOpen: () => null,
      resume: () => null,
      scanHooks: {
        onScanStart: () => { scanCount += 1; },
        onAfterWarmCheck: () => {
          if (!armed) return;
          armed = false;
          invalidateDone = scheduleNestedMicrotasks(depth, () => {
            pendingAtInvalidate = inspect(warmPeek).includes("<pending>");
            writeFileSync(fileA, makeSessionContent({ id: "a", cwd: base, prompt: "Prompt", name: "After" }));
            history.invalidate([fileA]);
          });
        },
      },
    });

    const initialWarm = await history.warm();
    assert.equal(initialWarm?.sessions[0]?.title, "Before");
    assert.equal(scanCount, 1);

    armed = true;
    warmPeek = history.warm();
    const res = await warmPeek;
    await invalidateDone;

    if (pendingAtInvalidate) {
      warmObservedPending = true;
      assert.equal(res?.sessions[0]?.title, "After", `warm() peek returned stale warm title at microtask depth ${depth}`);
      assert.equal(scanCount, 2, `warm() peek must fall through to a fresh scan at microtask depth ${depth}`);
    } else {
      warmObservedSettled = true;
    }
  }
  assert.equal(warmObservedPending, true, "sweep must exercise invalidation before warm() peek settles");
  assert.equal(warmObservedSettled, true, "sweep must span past warm() peek settlement");

  // 3. TTL expiry landing during the outer await before listCatalog() returns must
  //    also reject the expired warm result and run a fresh scan.
  let ttlObservedPending = false;
  let ttlObservedSettled = false;
  for (let depth = 1; depth <= 12; depth += 1) {
    await writeFile(fileA, makeSessionContent({ id: "a", cwd: base, prompt: "Prompt", name: "Before" }));
    await delay(40);

    let fakeNow = 100_000;
    let scanCount = 0;
    let armed = false;
    let readPromise;
    let pendingAtExpiry = false;
    let expiryDone = Promise.resolve();

    const history = createSessionHistory({
      root: sessDir,
      customDir: sessDir,
      findOpen: () => null,
      resume: () => null,
      now: () => fakeNow,
      scanHooks: {
        onScanStart: () => { scanCount += 1; },
        onAfterWarmCheck: () => {
          if (!armed) return;
          armed = false;
          expiryDone = scheduleNestedMicrotasks(depth, () => {
            pendingAtExpiry = inspect(readPromise).includes("<pending>");
            fakeNow += WARM_RESULT_TTL_MS + 1;
          });
        },
      },
    });

    await history.warm();
    assert.equal(scanCount, 1);

    armed = true;
    readPromise = history.listCatalog();
    const res = await readPromise;
    await expiryDone;

    if (pendingAtExpiry) {
      ttlObservedPending = true;
      assert.equal(res.complete, true);
      assert.equal(scanCount, 2, `expired warm handoff during outer await must trigger fresh scan at microtask depth ${depth}`);
    } else {
      ttlObservedSettled = true;
    }
  }
  assert.equal(ttlObservedPending, true, "TTL sweep must exercise expiry before listCatalog() settles");
  assert.equal(ttlObservedSettled, true, "TTL sweep must span past listCatalog() settlement");
});

test("overlapping disk cache load and discovery waits for cache, honors pre-load invalidation, and prunes deleted entries", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-hist-cache-overlap-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const sessRoot = path.join(base, "sessions");
  const projA = path.join(sessRoot, "--proj-a--");
  const projB = path.join(sessRoot, "--proj-b--");
  const cacheFile = path.join(base, "cache", "history.v1.json");
  await mkdir(projA, { recursive: true });
  await mkdir(projB, { recursive: true });

  const fileA = path.join(projA, "a.jsonl");
  const fileB = path.join(projA, "b.jsonl");
  const fileC = path.join(projB, "c.jsonl");
  await writeFile(fileA, makeSessionContent({ id: "a", cwd: base, prompt: "Alpha", name: "Alpha v1", ts: "2026-03-01T10:00:00.000Z" }));
  await writeFile(fileB, makeSessionContent({ id: "b", cwd: base, prompt: "Beta", name: "Beta v1", ts: "2026-03-01T11:00:00.000Z" }));
  await writeFile(fileC, makeSessionContent({ id: "c", cwd: base, prompt: "Gamma", name: "Gamma v1", ts: "2026-03-01T12:00:00.000Z" }));
  await delay(40);

  // Seed persisted v1 disk cache.
  const seed = createSessionHistory({ root: sessRoot, cacheFile, findOpen: () => null, resume: () => null });
  const seeded = await seed.listCatalog();
  await seed.flushCache();
  assert.equal(seeded.complete, true);
  assert.deepEqual(seeded.sessions.map((s) => s.id), ["c", "b", "a"]);

  // 1. Discovery starts concurrently while disk cache load is paused, and the
  //    scanner waits for cache load before partitioning (zero file rescans).
  const loadGate1 = createGate();
  let scanStartedBeforeCacheReleased = false;
  let cacheReleased = false;
  const scans1 = [];
  const h1 = createSessionHistory({
    root: sessRoot,
    cacheFile,
    findOpen: () => null,
    resume: () => null,
    onFileScan: (file) => scans1.push(path.basename(file)),
    scanHooks: {
      onBeforeDiskCacheLoad: async () => {
        await loadGate1.wait();
        cacheReleased = true;
      },
      onScanStart: () => {
        if (!cacheReleased) scanStartedBeforeCacheReleased = true;
      },
    },
  });
  const list1Promise = h1.listCatalog();
  await loadGate1.reached;
  await delay(10);
  assert.equal(scanStartedBeforeCacheReleased, true, "discovery should start without waiting serially for disk cache load");
  loadGate1.release();
  const list1 = await list1Promise;
  assert.equal(list1.complete, true);
  assert.deepEqual(scans1, [], "scanner must await overlapping disk cache load before partitioning so unchanged files warm-hit");
  assert.deepEqual(list1, seeded);

  // 2. Targeted invalidate([fileA]) arriving while both disk cache load and
  //    discovery are in flight drops fileA via preLoadInvalidatedKeys +
  //    mutationGeneration retry, rescans only fileA, and warm-hits B and C.
  const loadGate2 = createGate();
  const scanGate2 = createGate();
  let scanStarts2 = 0;
  const scans2 = [];
  const h2 = createSessionHistory({
    root: sessRoot,
    cacheFile,
    findOpen: () => null,
    resume: () => null,
    onFileScan: (file) => scans2.push(path.basename(file)),
    scanHooks: {
      onBeforeDiskCacheLoad: async () => {
        await loadGate2.wait();
      },
      onScanStart: async () => {
        scanStarts2 += 1;
        if (scanStarts2 === 1) await scanGate2.wait();
      },
    },
  });
  const list2Promise = h2.listCatalog();
  await Promise.all([loadGate2.reached, scanGate2.reached]);
  await writeFile(fileA, makeSessionContent({ id: "a", cwd: base, prompt: "Alpha", name: "Alpha v2", ts: "2026-03-01T10:00:00.000Z" }));
  await delay(40);
  h2.invalidate([fileA]);
  scanGate2.release();
  loadGate2.release();
  const list2 = await list2Promise;
  await h2.flushCache();
  assert.equal(list2.complete, true);
  assert.equal(scanStarts2, 2, "superseded overlapping scan must retry at the new generation");
  assert.deepEqual(scans2, ["a.jsonl"], "only pre-load invalidated fileA is rescanned; B and C warm-hit");
  assert.equal(list2.sessions.find((s) => s.id === "a")?.title, "Alpha v2");

  // 3. Empty-path invalidate([]) during overlapping cache load + discovery also
  //    retries cleanly and observes an on-disk edit without rescanning unchanged files.
  const loadGate3 = createGate();
  const scans3 = [];
  const h3 = createSessionHistory({
    root: sessRoot,
    cacheFile,
    findOpen: () => null,
    resume: () => null,
    onFileScan: (file) => scans3.push(path.basename(file)),
    scanHooks: {
      onBeforeDiskCacheLoad: async () => {
        await loadGate3.wait();
      },
    },
  });
  const list3Promise = h3.listCatalog();
  await loadGate3.reached;
  await writeFile(fileB, makeSessionContent({ id: "b", cwd: base, prompt: "Beta", name: "Beta v2", ts: "2026-03-01T11:00:00.000Z" }));
  await delay(40);
  h3.invalidate([]);
  loadGate3.release();
  const list3 = await list3Promise;
  await h3.flushCache();
  assert.equal(list3.complete, true);
  assert.deepEqual(scans3, ["b.jsonl"]);
  assert.equal(list3.sessions.find((s) => s.id === "b")?.title, "Beta v2");

  // 4. Offline file deletion prunes the removed entry from the persisted cache
  //    with zero rescans of surviving files; subsequent fresh restart warm-hits cleanly.
  await rm(fileC);
  const scans4 = [];
  const h4 = createSessionHistory({
    root: sessRoot,
    cacheFile,
    findOpen: () => null,
    resume: () => null,
    onFileScan: (file) => scans4.push(path.basename(file)),
  });
  const list4 = await h4.listCatalog();
  await h4.flushCache();
  assert.equal(list4.complete, true);
  assert.deepEqual(scans4, [], "deleting fileC must not rescan surviving cached files");
  assert.deepEqual(list4.sessions.map((s) => s.id), ["b", "a"]);
  const persistedAfterPrune = JSON.parse(await readFile(cacheFile, "utf8"));
  assert.deepEqual(
    persistedAfterPrune.entries.map((row) => path.basename(row[0])).sort(),
    ["a.jsonl", "b.jsonl"],
    "stale disk cache entry for deleted fileC must be pruned",
  );

  const scans5 = [];
  const h5 = createSessionHistory({
    root: sessRoot,
    cacheFile,
    findOpen: () => null,
    resume: () => null,
    onFileScan: (file) => scans5.push(path.basename(file)),
  });
  const list5 = await h5.listCatalog();
  assert.equal(list5.complete, true);
  assert.deepEqual(scans5, []);
  assert.deepEqual(list5, list4);
});

test("flat discovery preserves localeCompare tie order when sortTime matches", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-hist-tie-order-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const sessDir = path.join(base, "sessions");
  await mkdir(sessDir);
  const ts = "2026-03-01T10:00:00.000Z";
  const names = ["alpha.jsonl", "Beta.jsonl", "gamma.jsonl", "10.jsonl", "2.jsonl", "delta.jsonl"];
  for (const name of names) {
    const id = name.replace(/\.jsonl$/, "");
    await writeFile(path.join(sessDir, name), makeSessionContent({ id, cwd: base, prompt: `Prompt ${id}`, ts }));
  }
  const catalog = await scanSessionHistoryCatalog({ root: sessDir, customDir: sessDir, withRevision: true });
  assert.equal(catalog.complete, true);
  const expectedOrder = [...names]
    .sort((a, b) => b.localeCompare(a))
    .map((name) => name.replace(/\.jsonl$/, ""));
  assert.deepEqual(catalog.sessions.map((s) => s.id), expectedOrder);
});

test("warm scan handles malformed NUL-byte absolute cwd like sessionFolderMissing across first and later folder-check batches", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-hist-nul-cwd-"));
  t.after(() => rm(base, { recursive: true, force: true }));

  // 1. Minimal reproduction: one valid session beside one session whose absolute
  //    cwd contains a NUL byte (plus a missing-folder neighbor), across cold,
  //    in-memory warm, and fresh-instance persisted disk-cache warm scans.
  const smallSessDir = path.join(base, "small-sessions");
  const smallGoodDir = path.join(base, "small-good");
  const smallMissingDir = path.join(base, "small-missing");
  const smallCacheFile = path.join(base, "small-cache.v1.json");
  await mkdir(smallSessDir);
  await mkdir(smallGoodDir);

  const smallGoodFile = path.join(smallSessDir, "good.jsonl");
  const smallNulFile = path.join(smallSessDir, "nul-cwd.jsonl");
  const smallMissingFile = path.join(smallSessDir, "missing.jsonl");
  const smallNulCwd = path.join(base, "bad\0dir");

  await writeFile(smallGoodFile, makeSessionContent({ id: "good", cwd: smallGoodDir, prompt: "Good session", ts: "2026-03-01T10:00:00.000Z" }));
  await writeFile(smallNulFile, makeSessionContent({ id: "nul-cwd", cwd: smallNulCwd, prompt: "Malformed cwd session", ts: "2026-03-01T11:00:00.000Z" }));
  await writeFile(smallMissingFile, makeSessionContent({ id: "missing", cwd: smallMissingDir, prompt: "Missing folder session", ts: "2026-03-01T12:00:00.000Z" }));
  await delay(40);

  const smallScans = [];
  const smallHistory = createSessionHistory({
    root: smallSessDir,
    customDir: smallSessDir,
    cacheFile: smallCacheFile,
    findOpen: () => null,
    resume: () => null,
    onFileScan: (file) => smallScans.push(path.basename(file)),
  });

  const smallCold = await smallHistory.listCatalog();
  await smallHistory.flushCache();
  assert.equal(smallCold.complete, true);
  assert.deepEqual(smallCold.sessions.map((s) => s.id), ["nul-cwd", "good"]);
  assert.deepEqual(smallCold.hiddenPaths, [canonicalSessionPath(smallMissingFile)]);

  smallScans.length = 0;
  const smallWarm = await smallHistory.listCatalog();
  assert.equal(smallWarm.complete, true);
  assert.deepEqual(smallScans, [], "in-memory warm scan must not rescan unchanged files");
  assert.deepEqual(smallWarm.sessions.map((s) => s.id), ["nul-cwd", "good"]);
  assert.deepEqual(smallWarm.hiddenPaths, [canonicalSessionPath(smallMissingFile)]);

  const restartScans = [];
  const restartedHistory = createSessionHistory({
    root: smallSessDir,
    customDir: smallSessDir,
    cacheFile: smallCacheFile,
    findOpen: () => null,
    resume: () => null,
    onFileScan: (file) => restartScans.push(path.basename(file)),
  });
  const persistedWarm = await restartedHistory.listCatalog();
  assert.equal(persistedWarm.complete, true);
  assert.deepEqual(restartScans, [], "fresh-instance disk-cache warm scan must not rescan unchanged files");
  assert.deepEqual(persistedWarm.sessions.map((s) => s.id), ["nul-cwd", "good"]);
  assert.deepEqual(persistedWarm.hiddenPaths, [canonicalSessionPath(smallMissingFile)]);

  // 2. Boundary beyond FOLDER_CHECK_CONCURRENCY (64): verify synchronous statCb
  //    throws both in the initial pool pump (index 0) and in a later batch
  //    dispatched from an async callback (index >= FOLDER_CHECK_CONCURRENCY),
  //    with valid and missing neighbors before and after.
  const batchSessDir = path.join(base, "batch-sessions");
  const batchMissingDir = path.join(base, "batch-missing");
  await mkdir(batchSessDir);

  const fillerCount = FOLDER_CHECK_CONCURRENCY + 6;
  const expectedVisibleIds = [];
  const earlyNulCwd = path.join(base, "early\0nul");
  const lateNulCwd = path.join(base, "late\0nul");
  const afterGoodDir = path.join(base, "after-good");
  await mkdir(afterGoodDir);

  // Flat discovery sorts names descending; z-999 lands at index 0 (first batch),
  // z-000..z-069 fill and exceed FOLDER_CHECK_CONCURRENCY, m-missing sits after
  // them, and a-003/a-002/a-001 land strictly beyond the first batch.
  await writeFile(
    path.join(batchSessDir, "z-999-nul-early.jsonl"),
    makeSessionContent({ id: "nul-early", cwd: earlyNulCwd, prompt: "Early NUL cwd" }),
  );
  expectedVisibleIds.push("nul-early");

  for (let i = 0; i < fillerCount; i += 1) {
    const label = String(i).padStart(3, "0");
    const dir = path.join(base, `batch-good-${label}`);
    await mkdir(dir);
    const id = `good-${label}`;
    await writeFile(
      path.join(batchSessDir, `z-${label}.jsonl`),
      makeSessionContent({ id, cwd: dir, prompt: `Batch good ${label}` }),
    );
    expectedVisibleIds.push(id);
  }

  const batchMissingFile = path.join(batchSessDir, "m-missing.jsonl");
  await writeFile(
    batchMissingFile,
    makeSessionContent({ id: "batch-missing", cwd: batchMissingDir, prompt: "Batch missing" }),
  );
  await writeFile(
    path.join(batchSessDir, "a-003-nul-late.jsonl"),
    makeSessionContent({ id: "nul-late", cwd: lateNulCwd, prompt: "Late NUL cwd" }),
  );
  expectedVisibleIds.push("nul-late");
  await writeFile(
    path.join(batchSessDir, "a-002-good-after.jsonl"),
    makeSessionContent({ id: "good-after", cwd: afterGoodDir, prompt: "Good after late NUL" }),
  );
  expectedVisibleIds.push("good-after");
  await writeFile(
    path.join(batchSessDir, "a-001-nul-last.jsonl"),
    makeSessionContent({ id: "nul-last", cwd: path.join(base, "last\0nul"), prompt: "Final NUL cwd" }),
  );
  expectedVisibleIds.push("nul-last");
  await delay(40);

  expectedVisibleIds.sort();
  const batchCache = new Map();
  const batchCold = await scanSessionHistoryCatalog({
    root: batchSessDir,
    customDir: batchSessDir,
    cache: batchCache,
    withRevision: true,
  });
  assert.equal(batchCold.complete, true);
  assert.deepEqual(batchCold.sessions.map((s) => s.id).sort(), expectedVisibleIds);
  assert.deepEqual(batchCold.hiddenPaths, [canonicalSessionPath(batchMissingFile)]);
  const cachedUniqueCwds = new Set(
    [...batchCache.values()].map((entry) => entry.meta?.cwd || entry.meta?.missingFolderCwd).filter(Boolean),
  );
  assert.ok(
    cachedUniqueCwds.size > FOLDER_CHECK_CONCURRENCY,
    `expected more than ${FOLDER_CHECK_CONCURRENCY} unique cached cwds, got ${cachedUniqueCwds.size}`,
  );

  const batchWarmScans = [];
  const batchWarm = await scanSessionHistoryCatalog({
    root: batchSessDir,
    customDir: batchSessDir,
    cache: batchCache,
    withRevision: true,
    onFileScan: (file) => batchWarmScans.push(file),
  });
  assert.equal(batchWarm.complete, true);
  assert.deepEqual(batchWarmScans, [], "multi-batch warm scan must not rescan unchanged files");
  assert.deepEqual(batchWarm.sessions.map((s) => s.id).sort(), expectedVisibleIds);
  assert.deepEqual(batchWarm.hiddenPaths, [canonicalSessionPath(batchMissingFile)]);
});
