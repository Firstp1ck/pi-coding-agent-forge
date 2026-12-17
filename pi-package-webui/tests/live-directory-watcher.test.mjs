import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { watch as fsWatch } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  createBoundedLinuxRecursiveWatcher,
  createSharedDirectoryWatcherPool,
  sharedDirectoryWatcherPool,
} from "../lib/live-directory-watcher.mjs";
import { createGitLiveWatcher } from "../lib/git-live-watcher.mjs";
import { createWorkspaceFilesLiveWatcher } from "../lib/workspace-files-live-watcher.mjs";

function makeFakeWatch() {
  const created = [];
  function fakeWatch(root, options, listener) {
    const watcher = new EventEmitter();
    watcher.root = root;
    watcher.options = options;
    watcher.listener = listener;
    watcher.closeCount = 0;
    watcher.closed = false;
    watcher.close = () => {
      watcher.closeCount += 1;
      watcher.closed = true;
    };
    created.push(watcher);
    return watcher;
  }
  return { fakeWatch, created };
}

test("shared pool creates one underlying watcher per canonical root and refcounts close cleanly", () => {
  const { fakeWatch, created } = makeFakeWatch();
  const pool = createSharedDirectoryWatcherPool(fakeWatch);
  const root = path.resolve("/tmp/pi-webui-shared-root");
  const aliasVariant = path.join(root, "nested", "..");

  const eventsA = [];
  const eventsB = [];
  const handleA = pool.watch(root, { recursive: true, persistent: false }, (type, file) => eventsA.push([type, file]));
  const handleB = pool.watch(aliasVariant, { recursive: true, persistent: false }, (type, file) => eventsB.push([type, file]));

  assert.equal(created.length, 1, "two subscribers on the same canonical root must share one underlying watcher");
  assert.equal(pool.watchedRootCount(), 1);
  assert.equal(pool.subscriberCount(root), 2);
  assert.deepEqual(created[0].options, { recursive: true, persistent: false });

  created[0].listener("change", "a.txt");
  assert.deepEqual(eventsA, [["change", "a.txt"]]);
  assert.deepEqual(eventsB, [["change", "a.txt"]]);

  // Double-closing subscriber A must be idempotent and keep the underlying watcher open for B.
  handleA.close();
  handleA.close();
  assert.equal(created[0].closed, false);
  assert.equal(pool.subscriberCount(root), 1);

  created[0].listener("rename", "b.txt");
  assert.deepEqual(eventsA, [["change", "a.txt"]]);
  assert.deepEqual(eventsB, [["change", "a.txt"], ["rename", "b.txt"]]);

  // Closing the last subscriber releases the underlying watcher.
  handleB.close();
  assert.equal(created[0].closed, true);
  assert.equal(created[0].closeCount, 1);
  assert.equal(pool.watchedRootCount(), 0);
  assert.equal(pool.subscriberCount(root), 0);

  // Subscribing again creates a fresh underlying watcher.
  const handleC = pool.watch(root, { recursive: true, persistent: false }, () => {});
  assert.equal(created.length, 2);
  assert.equal(created[1].closed, false);
  handleC.close();
  assert.equal(created[1].closed, true);
});

test("git-live-watcher and workspace-files-live-watcher share one underlying watcher per root and preserve independent semantics", async () => {
  const { fakeWatch, created } = makeFakeWatch();
  const root = path.resolve("/tmp/pi-webui-git-and-files-shared");
  const gitChanges = [];
  const fileChanges = [];
  const gitErrors = [];
  const fileErrors = [];

  const gitWatcher = createGitLiveWatcher({
    watch: fakeWatch,
    debounceMs: 15,
    onChange: (event) => gitChanges.push(event),
    onError: (event) => gitErrors.push(event),
  });
  const filesWatcher = createWorkspaceFilesLiveWatcher({
    watch: fakeWatch,
    debounceMs: 40,
    onChange: (event) => fileChanges.push(event),
    onError: (event) => fileErrors.push(event),
  });

  assert.equal(gitWatcher.subscribe("tab-1", root), true);
  assert.equal(filesWatcher.subscribe("tab-1", `${root}${path.sep}`), true);
  assert.equal(created.length, 1, "git and workspace watchers must share one OS watcher on the same canonical root");

  created[0].listener("change", "README.md");
  await delay(25);
  assert.equal(gitChanges.length, 1, "git watcher keeps its own shorter debounce");
  assert.equal(fileChanges.length, 0, "workspace watcher keeps its own independent debounce");
  await delay(35);
  assert.equal(fileChanges.length, 1);
  assert.deepEqual(fileChanges[0].tabIds, ["tab-1"]);
  assert.equal(gitChanges[0].root, root);

  // Unsubscribing one consumer keeps the shared watcher alive for the other.
  assert.equal(gitWatcher.unsubscribe("tab-1"), true);
  assert.equal(created[0].closed, false);

  // Re-subscribe gitWatcher and verify shared error fan-out cleans up both consumers.
  assert.equal(gitWatcher.subscribe("tab-1", root), true);
  assert.equal(created.length, 1);
  created[0].emit("error", new Error("ENOSPC simulated"));
  assert.equal(created[0].closed, true);
  assert.equal(gitErrors.length, 1);
  assert.equal(fileErrors.length, 1);
  assert.equal(gitWatcher.watchedRootCount(), 0);
  assert.equal(filesWatcher.watchedRootCount(), 0);

  // Both consumers can cleanly resubscribe afterward.
  assert.equal(gitWatcher.subscribe("tab-1", root), true);
  assert.equal(filesWatcher.subscribe("tab-1", root), true);
  assert.equal(created.length, 2);

  gitWatcher.closeAll();
  assert.equal(created[1].closed, false);
  filesWatcher.closeAll();
  assert.equal(created[1].closed, true);
});

test("distinct watch stubs stay isolated in sharedDirectoryWatcherPool while default fs.watch shares one pool", () => {
  const stubA = makeFakeWatch();
  const stubB = makeFakeWatch();
  const root = path.resolve("/tmp/pi-webui-isolated-stubs");

  const watcherA = createGitLiveWatcher({ watch: stubA.fakeWatch });
  const watcherB = createWorkspaceFilesLiveWatcher({ watch: stubB.fakeWatch });

  assert.equal(watcherA.subscribe("tab-a", root), true);
  assert.equal(watcherB.subscribe("tab-b", root), true);
  assert.equal(stubA.created.length, 1);
  assert.equal(stubB.created.length, 1);
  assert.notEqual(sharedDirectoryWatcherPool(stubA.fakeWatch), sharedDirectoryWatcherPool(stubB.fakeWatch));
  assert.equal(sharedDirectoryWatcherPool(), sharedDirectoryWatcherPool(fsWatch));

  watcherA.closeAll();
  assert.equal(stubA.created[0].closed, true);
  assert.equal(stubB.created[0].closed, false, "closing one stub pool must not affect a distinct stub pool");
  watcherB.closeAll();
  assert.equal(stubB.created[0].closed, true);
});

test("a throwing subscriber listener does not block sibling subscribers on the same shared watcher", () => {
  const { fakeWatch, created } = makeFakeWatch();
  const pool = createSharedDirectoryWatcherPool(fakeWatch);
  const root = path.resolve("/tmp/pi-webui-throwing-listener");
  const received = [];

  const handleA = pool.watch(root, { recursive: true, persistent: false }, () => {
    throw new Error("boom");
  });
  const handleB = pool.watch(root, { recursive: true, persistent: false }, (type, file) => {
    received.push([type, file]);
  });

  assert.doesNotThrow(() => created[0].listener("change", "safe.txt"));
  assert.deepEqual(received, [["change", "safe.txt"]]);

  handleA.close();
  handleB.close();
  assert.equal(created[0].closed, true);
});

test("underlying watcher close without error evicts the pool entry and lets consumers resubscribe", () => {
  const { fakeWatch, created } = makeFakeWatch();
  const root = path.resolve("/tmp/pi-webui-native-close");
  const gitErrors = [];
  const fileErrors = [];

  const gitWatcher = createGitLiveWatcher({
    watch: fakeWatch,
    onChange: () => {},
    onError: (entry) => gitErrors.push(entry),
  });
  const filesWatcher = createWorkspaceFilesLiveWatcher({
    watch: fakeWatch,
    onChange: () => {},
    onError: (entry) => fileErrors.push(entry),
  });

  assert.equal(gitWatcher.subscribe("tab-1", root), true);
  assert.equal(filesWatcher.subscribe("tab-1", root), true);
  assert.equal(created.length, 1);

  // Underlying native watcher closes without emitting an error.
  created[0].emit("close");
  assert.equal(gitWatcher.watchedRootCount(), 0);
  assert.equal(filesWatcher.watchedRootCount(), 0);
  assert.equal(gitErrors.length, 0);
  assert.equal(fileErrors.length, 0);

  // Resubscribing must open a fresh underlying watcher rather than reusing the dead one.
  assert.equal(gitWatcher.subscribe("tab-1", root), true);
  assert.equal(filesWatcher.subscribe("tab-1", root), true);
  assert.equal(created.length, 2);

  gitWatcher.closeAll();
  filesWatcher.closeAll();
  assert.equal(created[1].closed, true);
});

test("bounded Linux recursive watcher expands non-excluded dirs asynchronously, respects caps and ignores symlinks", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-linux-watch-"));
  const outside = await mkdtemp(path.join(tmpdir(), "webui-linux-watch-out-"));
  t.after(async () => {
    await rm(base, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  });

  await mkdir(path.join(base, "src", "nested"), { recursive: true });
  await mkdir(path.join(base, ".git", "refs", "heads"), { recursive: true });
  await mkdir(path.join(base, ".git", "objects", "ab"), { recursive: true });
  await mkdir(path.join(base, "node_modules", "pkg", "deep"), { recursive: true });
  await mkdir(path.join(base, ".cache", "sub"), { recursive: true });
  await mkdir(path.join(outside, "escaped"), { recursive: true });
  await symlink(outside, path.join(base, "linked-outside"), "dir").catch(() => {});

  const { fakeWatch, created } = makeFakeWatch();
  const events = [];
  const budget = { active: 0, maxTotal: 32 };
  const handle = createBoundedLinuxRecursiveWatcher(
    base,
    { recursive: true, persistent: false },
    (type, filename) => events.push([type, filename]),
    { watchImpl: fakeWatch, maxWatchesPerRoot: 32, budget },
  );

  // Synchronous subscribe attaches only root so the event loop is never blocked.
  assert.equal(created.length, 1);
  assert.equal(created[0].root, base);
  assert.deepEqual(created[0].options, { recursive: false, persistent: false });

  // Wait for the cooperative async BFS scan to finish.
  await delay(60);
  const watchedPaths = new Set(created.map((item) => item.root));
  assert.equal(watchedPaths.has(base), true);
  assert.equal(watchedPaths.has(path.join(base, "src")), true);
  assert.equal(watchedPaths.has(path.join(base, "src", "nested")), true);
  assert.equal(watchedPaths.has(path.join(base, ".git")), true);
  assert.equal(watchedPaths.has(path.join(base, ".git", "refs")), true);
  assert.equal(watchedPaths.has(path.join(base, ".git", "refs", "heads")), true);
  assert.equal(watchedPaths.has(path.join(base, ".git", "objects")), false, ".git/objects must be excluded");
  assert.equal(watchedPaths.has(path.join(base, "node_modules")), false, "node_modules must be excluded");
  assert.equal(watchedPaths.has(path.join(base, ".cache")), false, ".cache must be excluded");
  assert.equal(watchedPaths.has(path.join(base, "linked-outside")), false, "symlinks must not be traversed");
  assert.equal(budget.active, created.length);

  // Nested events forward paths relative to root; ".." never escapes above root.
  const nestedWatcher = created.find((item) => item.root === path.join(base, "src", "nested"));
  nestedWatcher.listener("change", "file.mjs");
  assert.deepEqual(events.at(-1), ["change", path.join("src", "nested", "file.mjs")]);
  created[0].listener("rename", "..");
  await delay(30);
  assert.equal(created.some((item) => item.root === path.dirname(base)), false, "rename '..' must never watch parent");

  // Dynamically created subdirectory is discovered and watched on rename.
  const addedDir = path.join(base, "src", "added");
  await mkdir(addedDir, { recursive: true });
  const srcWatcher = created.find((item) => item.root === path.join(base, "src"));
  srcWatcher.listener("rename", "added");
  await delay(40);
  assert.equal(created.some((item) => item.root === addedDir), true, "new subdirectory should be watched dynamically");

  handle.close();
  assert.equal(budget.active, 0, "closing must release every watch from the shared budget");
  assert.equal(created.every((item) => item.closed), true);
});

test("bounded Linux watcher stops cleanly at per-root cap, handles subdir ENOSPC, and honors real fs events", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-linux-cap-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  await mkdir(path.join(base, ".git", "refs", "heads"), { recursive: true });
  for (let i = 0; i < 12; i += 1) await mkdir(path.join(base, `dir-${i}`), { recursive: true });

  // 1. Per-root cap reserves the entire .git metadata subtree (.git/refs/heads) before sibling workspace dirs.
  const { fakeWatch, created } = makeFakeWatch();
  const budget = { active: 0, maxTotal: 64 };
  const capped = createBoundedLinuxRecursiveWatcher(base, { recursive: true, persistent: false }, () => {}, {
    watchImpl: fakeWatch,
    maxWatchesPerRoot: 5,
    budget,
  });
  await delay(60);
  assert.equal(capped.watchedDirectoryCount(), 5, "watcher must stop at maxWatchesPerRoot");
  assert.equal(budget.active, 5);
  assert.equal(created.some((item) => item.root === path.join(base, ".git")), true, ".git must be prioritized before budget exhaustion");
  assert.equal(created.some((item) => item.root === path.join(base, ".git", "refs")), true, ".git/refs must be prioritized before workspace siblings");
  assert.equal(created.some((item) => item.root === path.join(base, ".git", "refs", "heads")), true, ".git/refs/heads must be prioritized before workspace siblings");
  capped.close();
  assert.equal(budget.active, 0);

  // 1b. Workspace rename events arriving while initial root readdir is still pending
  // must not consume capacity ahead of .git/refs/** discovery.
  {
    const raceFake = makeFakeWatch();
    const raceBudget = { active: 0, maxTotal: 64 };
    let releaseRootReaddir = null;
    let rootReaddirStarted = false;
    const gatedReaddir = async (dir, opts) => {
      if (dir === base && !rootReaddirStarted) {
        rootReaddirStarted = true;
        await new Promise((resolve) => { releaseRootReaddir = resolve; });
      }
      return readdir(dir, opts);
    };
    const raceWatcher = createBoundedLinuxRecursiveWatcher(base, { recursive: true, persistent: false }, () => {}, {
      watchImpl: raceFake.fakeWatch,
      readdirImpl: gatedReaddir,
      maxWatchesPerRoot: 5,
      budget: raceBudget,
    });
    for (let i = 0; i < 20 && !releaseRootReaddir; i += 1) await delay(5);
    assert.equal(typeof releaseRootReaddir, "function", "initial root readdir should be pending");

    // Deliver four workspace directory rename events while root readdir is still blocked.
    for (let i = 0; i < 4; i += 1) raceFake.created[0].listener("rename", `dir-${i}`);
    await delay(30);
    assert.equal(raceWatcher.watchedDirectoryCount(), 1, "workspace rename events must wait for initial .git discovery");

    releaseRootReaddir();
    await delay(80);
    const watched = new Set(raceFake.created.map((item) => item.root));
    assert.equal(raceWatcher.watchedDirectoryCount(), 5);
    assert.equal(watched.has(path.join(base, ".git")), true, ".git must still be watched after early workspace events");
    assert.equal(watched.has(path.join(base, ".git", "refs")), true, ".git/refs must still be watched");
    assert.equal(watched.has(path.join(base, ".git", "refs", "heads")), true, ".git/refs/heads must still be watched");
    raceWatcher.close();
    assert.equal(raceBudget.active, 0);
  }

  // 2. ENOSPC on a subdirectory degrades gracefully without tearing down root.
  let calls = 0;
  const errors = [];
  const enospcWatch = (dir, opts, listener) => {
    calls += 1;
    if (calls > 2) {
      const err = new Error("ENOSPC: System limit for number of file watchers reached");
      err.code = "ENOSPC";
      throw err;
    }
    return fakeWatch(dir, opts, listener);
  };
  const degraded = createBoundedLinuxRecursiveWatcher(base, { recursive: true, persistent: false }, () => {}, {
    watchImpl: enospcWatch,
    maxWatchesPerRoot: 32,
    budget,
  });
  degraded.on("error", (err) => errors.push(err));
  await delay(60);
  assert.equal(errors.length, 0, "subdirectory ENOSPC must not tear down the root watcher");
  assert.equal(degraded.watchedDirectoryCount(), 2, "already-attached root and first subdir remain active");
  degraded.close();
  assert.equal(budget.active, 0);

  // 3. Real OS fs.watch integration on Linux catches root, nested, and .git/refs/heads updates under a tight cap.
  if (process.platform === "linux") {
    const seen = [];
    const pool = createSharedDirectoryWatcherPool(fsWatch, {
      platform: "linux",
      maxLinuxWatchesPerRoot: 5,
      maxLinuxWatchesTotal: 16,
    });
    const realHandle = pool.watch(base, { recursive: true, persistent: false }, (_type, filename) => {
      if (filename) seen.push(filename);
    });
    t.after(() => {
      realHandle.close();
      pool.closeAll();
    });
    await delay(100);
    assert.equal(pool.activeLinuxWatchCount(), 5);
    await writeFile(path.join(base, ".git", "refs", "heads", "main"), "1111111111111111111111111111111111111111\n");
    for (let i = 0; i < 20 && !seen.some((f) => f.includes(path.join(".git", "refs", "heads", "main"))); i += 1) {
      await delay(25);
    }
    assert.ok(
      seen.some((f) => f.includes(path.join(".git", "refs", "heads", "main"))),
      `expected .git/refs/heads/main event under cap=5, saw ${JSON.stringify(seen)}`,
    );
    realHandle.close();
    assert.equal(pool.activeLinuxWatchCount(), 0);
  }
});

test("bounded Linux watcher enforces shared total budget on root admission with subdir eviction", async (t) => {
  const rootA = await mkdtemp(path.join(tmpdir(), "webui-linux-budget-a-"));
  const rootB = await mkdtemp(path.join(tmpdir(), "webui-linux-budget-b-"));
  const rootC = await mkdtemp(path.join(tmpdir(), "webui-linux-budget-c-"));
  t.after(async () => {
    await rm(rootA, { recursive: true, force: true });
    await rm(rootB, { recursive: true, force: true });
    await rm(rootC, { recursive: true, force: true });
  });
  await mkdir(path.join(rootA, "sub"), { recursive: true });

  const { fakeWatch } = makeFakeWatch();
  const pool = createSharedDirectoryWatcherPool(fakeWatch, {
    useLinuxBoundedRecursive: true,
    maxLinuxWatchesPerRoot: 4,
    maxLinuxWatchesTotal: 2,
  });
  t.after(() => pool.closeAll());

  // Root A expands to root + sub = 2 watches (at maxTotal).
  const handleA = pool.watch(rootA, { recursive: true, persistent: false }, () => {});
  await delay(60);
  assert.equal(pool.activeLinuxWatchCount(), 2);
  assert.equal(pool.watchedRootCount(), 1);

  // Root B reclaims Root A's non-root subdir watch so both roots fit within maxTotal=2.
  const handleB = pool.watch(rootB, { recursive: true, persistent: false }, () => {});
  assert.equal(pool.activeLinuxWatchCount(), 2, "active watches must stay within maxTotal");
  assert.equal(pool.watchedRootCount(), 2);

  // Root C cannot fit because both slots are occupied by root watches; admission must fail with ENOSPC.
  assert.throws(
    () => pool.watch(rootC, { recursive: true, persistent: false }, () => {}),
    (err) => err?.code === "ENOSPC",
    "root admission must enforce the shared total watch cap",
  );
  assert.equal(pool.activeLinuxWatchCount(), 2, "failed root admission must not exceed maxTotal");
  assert.equal(pool.watchedRootCount(), 2);

  // Releasing Root A frees a slot so Root C can subscribe cleanly.
  handleA.close();
  assert.equal(pool.activeLinuxWatchCount(), 1);
  const handleC = pool.watch(rootC, { recursive: true, persistent: false }, () => {});
  assert.equal(pool.activeLinuxWatchCount(), 2);
  handleB.close();
  handleC.close();
  assert.equal(pool.activeLinuxWatchCount(), 0);
});

test("bounded Linux watcher reconciles deleted/recreated directories and handles creation bursts on real Linux fs", {
  skip: process.platform !== "linux",
}, async (t) => {
  // 1. Deleting and recreating a watched directory (including nested subdirs) must release stale watches and re-attach.
  const base = await mkdtemp(path.join(tmpdir(), "webui-linux-recreate-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  await mkdir(path.join(base, "src", "nested"), { recursive: true });

  const events = [];
  const budget = { active: 0, maxTotal: 32 };
  const handle = createBoundedLinuxRecursiveWatcher(
    base,
    { recursive: true, persistent: false },
    (type, filename) => {
      if (filename) events.push([type, filename]);
    },
    { watchImpl: fsWatch, maxWatchesPerRoot: 3, budget },
  );
  t.after(() => handle.close());

  for (let i = 0; i < 40 && handle.watchedDirectoryCount() < 3; i += 1) await delay(20);
  assert.equal(handle.watchedDirectoryCount(), 3, "expected root, src, and src/nested to be watched");

  // Delete src while watcher is at its cap (3/3): both src and src/nested watches must be released.
  await rm(path.join(base, "src"), { recursive: true, force: true });
  for (let i = 0; i < 40 && handle.watchedDirectoryCount() !== 1; i += 1) await delay(25);
  assert.equal(handle.watchedDirectoryCount(), 1, "deleting src must release stale src and src/nested watches");
  assert.equal(budget.active, 1);

  // Recreate src and write a file inside it: new inode must be watched and emit events.
  await mkdir(path.join(base, "src"), { recursive: true });
  for (let i = 0; i < 40 && handle.watchedDirectoryCount() < 2; i += 1) await delay(25);
  assert.equal(handle.watchedDirectoryCount(), 2, "recreated src directory must be re-watched");

  events.length = 0;
  await writeFile(path.join(base, "src", "after.txt"), "recreated-content");
  for (let i = 0; i < 40 && !events.some(([, file]) => file === path.join("src", "after.txt")); i += 1) {
    await delay(25);
  }
  assert.ok(
    events.some(([, file]) => file === path.join("src", "after.txt")),
    `expected event for src/after.txt after delete/recreate, saw ${JSON.stringify(events)}`,
  );
  handle.close();
  assert.equal(budget.active, 0);

  // 2. Rapid burst of 300 directories (> old 256 limit) must discover and watch every directory.
  const burstRoot = await mkdtemp(path.join(tmpdir(), "webui-linux-burst-"));
  t.after(() => rm(burstRoot, { recursive: true, force: true }));
  const burstEvents = [];
  const burstBudget = { active: 0, maxTotal: 512 };
  const burstHandle = createBoundedLinuxRecursiveWatcher(
    burstRoot,
    { recursive: true, persistent: false },
    (type, filename) => {
      if (filename) burstEvents.push([type, filename]);
    },
    { watchImpl: fsWatch, maxWatchesPerRoot: 512, budget: burstBudget },
  );
  t.after(() => burstHandle.close());
  await delay(40);
  assert.equal(burstHandle.watchedDirectoryCount(), 1);

  await Promise.all(Array.from({ length: 300 }, (_, i) => mkdir(path.join(burstRoot, `dir-${i}`))));
  for (let i = 0; i < 80 && burstHandle.watchedDirectoryCount() < 301; i += 1) await delay(25);
  assert.equal(burstHandle.watchedDirectoryCount(), 301, "all 300 burst-created directories must be watched");

  burstEvents.length = 0;
  await writeFile(path.join(burstRoot, "dir-299", "probe.txt"), "ok");
  for (let i = 0; i < 40 && !burstEvents.some(([, file]) => file === path.join("dir-299", "probe.txt")); i += 1) {
    await delay(25);
  }
  assert.ok(
    burstEvents.some(([, file]) => file === path.join("dir-299", "probe.txt")),
    `expected event in dir-299 after 300-dir burst, saw ${JSON.stringify(burstEvents)}`,
  );
  burstHandle.close();
  assert.equal(burstBudget.active, 0);

  // 3. Queue overflow triggers coalesced parent rescan instead of dropping discoveries.
  const overflowRoot = await mkdtemp(path.join(tmpdir(), "webui-linux-overflow-"));
  t.after(() => rm(overflowRoot, { recursive: true, force: true }));
  const overflowEvents = [];
  const overflowBudget = { active: 0, maxTotal: 128 };
  const overflowHandle = createBoundedLinuxRecursiveWatcher(
    overflowRoot,
    { recursive: true, persistent: false },
    (type, filename) => {
      if (filename) overflowEvents.push([type, filename]);
    },
    {
      watchImpl: fsWatch,
      maxWatchesPerRoot: 128,
      budget: overflowBudget,
      concurrentStatLimit: 4,
      pendingCheckQueueLimit: 8,
    },
  );
  t.after(() => overflowHandle.close());
  await delay(40);

  await Promise.all(Array.from({ length: 40 }, (_, i) => mkdir(path.join(overflowRoot, `ov-${i}`))));
  for (let i = 0; i < 80 && overflowHandle.watchedDirectoryCount() < 41; i += 1) await delay(25);
  assert.equal(overflowHandle.watchedDirectoryCount(), 41, "parent rescan fallback must watch all 40 overflowed directories");

  overflowEvents.length = 0;
  await writeFile(path.join(overflowRoot, "ov-39", "probe.txt"), "ok");
  for (let i = 0; i < 40 && !overflowEvents.some(([, file]) => file === path.join("ov-39", "probe.txt")); i += 1) {
    await delay(25);
  }
  assert.ok(
    overflowEvents.some(([, file]) => file === path.join("ov-39", "probe.txt")),
    `expected event in ov-39 after queue overflow rescan, saw ${JSON.stringify(overflowEvents)}`,
  );
  overflowHandle.close();
  assert.equal(overflowBudget.active, 0);
});
