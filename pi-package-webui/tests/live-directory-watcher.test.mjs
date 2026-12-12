import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { watch as fsWatch } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createSharedDirectoryWatcherPool, sharedDirectoryWatcherPool } from "../lib/live-directory-watcher.mjs";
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
