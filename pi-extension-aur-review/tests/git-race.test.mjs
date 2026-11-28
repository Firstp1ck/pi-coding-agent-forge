import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";

function git(cwd, ...args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
}

test("untracked replacement between lstat and open fails the bounded hash safely", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "aur-review-hash-race-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  git(root, "init", "-q");
  git(root, "config", "user.email", "test@example.invalid");
  git(root, "config", "user.name", "AUR Review Test");
  await writeFile(path.join(root, "tracked.txt"), "base\n");
  git(root, "add", "tracked.txt");
  git(root, "commit", "-qm", "initial");

  const target = path.join(root, "untracked.txt");
  const replacement = path.join(root, "replacement.txt");
  await writeFile(target, "original\n");
  await writeFile(replacement, "replacement\n");

  const originalOpen = fs.promises.open;
  let armed = true;
  fs.promises.open = async (candidate, ...args) => {
    if (armed && path.resolve(String(candidate)) === target) {
      armed = false;
      await rename(replacement, target);
    }
    return await originalOpen.call(fs.promises, candidate, ...args);
  };
  syncBuiltinESMExports();
  try {
    const { captureGitSnapshot } = await import("../src/git.ts");
    await assert.rejects(() => captureGitSnapshot(root), /Untracked path changed while snapshotting: untracked\.txt/);
    assert.equal(armed, false, "test hook must replace the file after lstat and before open");
  } finally {
    fs.promises.open = originalOpen;
    syncBuiltinESMExports();
  }
});

test('cancelling while a decision temporary record is written cannot replace the pending record', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aur-decision-write-race-'));
  const prior = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = path.join(root, 'agent');
  const repo = path.join(root, 'repo');
  await fs.promises.mkdir(repo);
  t.after(async () => {
    if (prior === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = prior;
    await rm(root, { recursive: true, force: true });
  });
  git(repo, 'init', '-q');git(repo, 'config', 'user.email', 'fixture@example.invalid');git(repo, 'config', 'user.name', 'Fixture');
  await writeFile(path.join(repo, 'file.txt'), 'base\n');git(repo, 'add', '.');git(repo, 'commit', '-qm', 'base');
  await writeFile(path.join(repo, 'file.txt'), 'reviewed\n');
  const review = await import('../src/review.ts');
  for (const action of ['approve', 'decline']) {
    const displayed = await review.startReview(repo);
    const controller = new AbortController();
    const originalWrite = fs.promises.writeFile;
    let cancelled = false;
    fs.promises.writeFile = async (candidate, ...args) => {
      const result = await originalWrite(candidate, ...args);
      if (String(candidate).endsWith('.tmp')) { cancelled = true;controller.abort(); }
      return result;
    };
    syncBuiltinESMExports();
    try {
      await assert.rejects(action === 'approve'
        ? review.approveReview(repo, displayed, controller.signal)
        : review.declineReview(repo, 'Fix this line.', displayed, controller.signal), /abort/i);
      assert.equal(cancelled, true);
      assert.equal((await review.currentReview(repo)).decision.state, 'pending');
      assert.deepEqual((await fs.promises.readdir(path.join(root, 'agent/aur-review/v2/reviews'))).filter(n => n.endsWith('.tmp')), []);
    } finally { fs.promises.writeFile = originalWrite;syncBuiltinESMExports(); }
  }
});
