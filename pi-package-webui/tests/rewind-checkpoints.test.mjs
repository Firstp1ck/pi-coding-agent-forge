import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, lstat, mkdir, mkdtemp, readFile, readlink, realpath, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { captureRewindCheckpoint, foldersOverlap, previewRewindFiles, recordSessionPresence, requireRewindableWorktree, restoreRewindFiles } from "../lib/rewind-checkpoints.mjs";

const skip = process.platform === "win32" ? "file checkpoints are unavailable on Windows" : false;
const gitEnv = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "Fixture", GIT_AUTHOR_EMAIL: "fixture@example.invalid", GIT_COMMITTER_NAME: "Fixture", GIT_COMMITTER_EMAIL: "fixture@example.invalid" };
Object.assign(process.env, gitEnv);

function git(cwd, ...args) {
  const result = spawnSync("git", args, { cwd, env: gitEnv, encoding: "utf8" });
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

async function fixture(t, files = {}) {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), "pi-webui-rewind-")));
  t.after(() => rm(base, { recursive: true, force: true }));
  const main = path.join(base, "main");
  const tree = path.join(base, "tree");
  await mkdir(main);
  git(main, "init", "-q", "-b", "main");
  for (const [name, content] of Object.entries({ "a.txt": "a1\n", "dir/b.txt": "b1\n", ".gitignore": "*.log\nbuild/\n", ...files })) {
    await mkdir(path.dirname(path.join(main, name)), { recursive: true });
    await writeFile(path.join(main, name), content);
  }
  git(main, "add", "-A");
  git(main, "commit", "-qm", "base");
  git(main, "worktree", "add", "-q", "-b", "feature", tree);
  const at = (name) => path.join(tree, name);
  return {
    base, main, tree, at,
    read: (name) => readFile(at(name), "utf8"),
    write: async (name, content) => { await mkdir(path.dirname(at(name)), { recursive: true }); await writeFile(at(name), content); },
    exists: (name) => lstat(at(name)).then(() => true, () => false),
    capture: (sessionId = "s1") => captureRewindCheckpoint({ cwd: tree, sessionId }),
    preview: (checkpoint, sessionId = "s1") => previewRewindFiles({ cwd: tree, checkpoint, sessionId }),
    restore: async (checkpoint, token) => restoreRewindFiles({ cwd: tree, checkpoint, sessionId: "s1", token: token ?? (await previewRewindFiles({ cwd: tree, checkpoint, sessionId: "s1" })).token }),
  };
}

test("restores exact files, staged state, modes and links, and leaves ignored files alone", { skip }, async (t) => {
  const repo = await fixture(t);
  await repo.write("a.txt", "user edit before the prompt\n");
  await repo.write("staged.txt", "staged before\n");
  git(repo.tree, "add", "staged.txt");
  await repo.write("untracked.txt", "untracked before\n");
  await repo.write("tool.sh", "#!/bin/sh\n");
  await chmod(repo.at("tool.sh"), 0o755);
  await symlink("a.txt", repo.at("link"));
  await repo.write("build/cache.bin", "cache 1");
  const statusBefore = git(repo.tree, "status", "--porcelain");
  const headBefore = git(repo.tree, "rev-parse", "HEAD");
  const checkpoint = await repo.capture();
  assert.equal(git(repo.tree, "status", "--porcelain"), statusBefore, "a checkpoint must not change the user's index");

  await repo.write("a.txt", "agent edit\n");
  await unlink(repo.at("dir/b.txt"));
  await unlink(repo.at("untracked.txt"));
  await unlink(repo.at("link"));
  await repo.write("link", "now a file\n");
  await chmod(repo.at("tool.sh"), 0o644);
  await repo.write("new/deep/file.txt", "agent file\n");
  await repo.write("build/cache.bin", "cache 2");
  await repo.write("debug.log", "ignored output");
  git(repo.tree, "add", "-A");

  const preview = await repo.preview(checkpoint);
  assert.deepEqual(preview.deleted, ["new/deep/file.txt"]);
  assert.deepEqual([...preview.restored].sort(), ["a.txt", "dir/b.txt", "link", "tool.sh", "untracked.txt"]);
  assert.equal(await repo.read("a.txt"), "agent edit\n", "a preview must not write project files");

  const result = await repo.restore(checkpoint, preview.token);
  assert.equal(await repo.read("a.txt"), "user edit before the prompt\n");
  assert.equal(await repo.read("dir/b.txt"), "b1\n");
  assert.equal(await repo.read("untracked.txt"), "untracked before\n");
  assert.equal(await readlink(repo.at("link")), "a.txt");
  assert.equal((await lstat(repo.at("tool.sh"))).mode & 0o111, 0o111);
  assert.equal(await repo.exists("new"), false, "folders emptied by the restore should go too");
  assert.equal(await repo.read("build/cache.bin"), "cache 2");
  assert.equal(await repo.read("debug.log"), "ignored output");
  assert.equal(git(repo.tree, "status", "--porcelain"), statusBefore);
  assert.equal(git(repo.tree, "rev-parse", "HEAD"), headBefore);
  assert.equal(git(repo.main, "stash", "list"), "");

  await result.rollback();
  assert.equal(await repo.read("a.txt"), "agent edit\n");
  assert.equal(await repo.read("new/deep/file.txt"), "agent file\n");
  assert.equal(await repo.read("link"), "now a file\n");
  assert.equal(await repo.exists("untracked.txt"), false);
  assert.match(git(repo.tree, "status", "--porcelain"), /A {2}new\/deep\/file\.txt/);

  git(repo.tree, "restore", `--source=${result.backupRef}:worktree`, "--", ".");
  assert.equal(await repo.read("a.txt"), "agent edit\n", "the documented manual recovery command must work");
});

test("keeps the exact bytes when Git would convert line endings or run filters", { skip }, async (t) => {
  const repo = await fixture(t, { ".gitattributes": "* text=auto\n*.dat filter=broken\n" });
  git(repo.tree, "config", "core.autocrlf", "true");
  git(repo.tree, "config", "filter.broken.clean", "tr a-z A-Z");
  await repo.write("crlf.txt", "one\r\ntwo\r\n");
  await repo.write("mixed.dat", "lower\r\ncase\n");
  git(repo.tree, "add", "-A");
  const checkpoint = await repo.capture();
  await repo.write("crlf.txt", "changed\n");
  await repo.write("mixed.dat", "changed\n");
  await repo.restore(checkpoint);
  assert.equal(await repo.read("crlf.txt"), "one\r\ntwo\r\n");
  assert.equal(await repo.read("mixed.dat"), "lower\r\ncase\n");
});

test("handles changed ignore rules without losing files", { skip }, async (t) => {
  const repo = await fixture(t);
  await repo.write("secret.log", "ignored then");
  await repo.write("notes.txt", "notes before\n");
  const checkpoint = await repo.capture();
  await repo.write(".gitignore", "build/\nnotes.txt\n");
  await repo.write("notes.txt", "notes after\n");
  const preview = await repo.preview(checkpoint);
  assert.deepEqual(preview.kept, ["secret.log"], "a file that was ignored at the checkpoint must not be deleted");
  assert.ok(preview.restored.includes("notes.txt"), "a now-ignored file must still be listed");
  const result = await repo.restore(checkpoint, preview.token);
  assert.equal(await repo.read("secret.log"), "ignored then");
  assert.equal(await repo.read("notes.txt"), "notes before\n");
  await result.rollback();
  assert.equal(await repo.read("notes.txt"), "notes after\n");
});

test("swaps between files and folders, and refuses when an ignored file is in the way", { skip }, async (t) => {
  const repo = await fixture(t);
  await repo.write("thing", "a file\n");
  await repo.write("folder/inner.txt", "inner\n");
  const checkpoint = await repo.capture();
  await unlink(repo.at("thing"));
  await repo.write("thing/child.txt", "child\n");
  await rm(repo.at("folder"), { recursive: true });
  await repo.write("folder", "now a file\n");
  await repo.write("thing/run.log", "ignored output");
  await assert.rejects(repo.preview(checkpoint), /ignored file is in the way of thing/);
  assert.equal(await repo.read("thing/run.log"), "ignored output");
  await unlink(repo.at("thing/run.log"));
  await repo.restore(checkpoint);
  assert.equal(await repo.read("thing"), "a file\n");
  assert.equal(await repo.read("folder/inner.txt"), "inner\n");
});

test("refuses stale previews and changed history without touching files", { skip }, async (t) => {
  const repo = await fixture(t);
  const checkpoint = await repo.capture();
  await repo.write("a.txt", "agent\n");
  const { token } = await repo.preview(checkpoint);
  await repo.write("a.txt", "a later manual edit\n");
  await assert.rejects(repo.restore(checkpoint, token), (error) => error.code === "REWIND_FILES_CHANGED");
  assert.equal(await repo.read("a.txt"), "a later manual edit\n");
  await assert.rejects(repo.preview({ ...checkpoint, sessionId: "other" }), /belongs to another session/);
  await assert.rejects(repo.preview({ ...checkpoint, version: 2 }), /not in a format/);
  await assert.rejects(repo.preview({ ...checkpoint, worktreePath: repo.main }), /another worktree/);
  git(repo.tree, "commit", "-qam", "agent commit");
  await assert.rejects(repo.preview(checkpoint), (error) => error.code === "REWIND_HEAD_CHANGED");
  assert.equal(await repo.read("a.txt"), "a later manual edit\n");
});

test("puts everything back when a restore fails half way", { skip: skip || process.getuid?.() === 0 && "root ignores file permissions" }, async (t) => {
  const repo = await fixture(t, { "locked/c.txt": "c1\n" });
  const checkpoint = await repo.capture();
  await repo.write("a.txt", "agent\n");
  await repo.write("locked/c.txt", "agent\n");
  await repo.write("0-new.txt", "agent\n");
  await chmod(repo.at("locked"), 0o555);
  try {
    await assert.rejects(repo.restore(checkpoint), /were put back as they were/);
  } finally {
    await chmod(repo.at("locked"), 0o755);
  }
  assert.equal(await repo.read("a.txt"), "agent\n");
  assert.equal(await repo.read("locked/c.txt"), "agent\n");
  assert.equal(await repo.read("0-new.txt"), "agent\n");
});

test("refuses worktrees that another session used since the checkpoint", { skip }, async (t) => {
  const repo = await fixture(t);
  const presence = (sessionId, open, now) => recordSessionPresence({ cwd: repo.tree, sessionId, open, now });
  await presence("earlier", true);
  await presence("earlier", false, Date.now() - 1000);
  await presence("s1", true);
  const checkpoint = await repo.capture();
  await repo.preview(checkpoint);
  await presence("other", true);
  await assert.rejects(repo.preview(checkpoint), (error) => error.code === "REWIND_SHARED_WORKTREE");
  await presence("other", false);
  await assert.rejects(repo.preview(checkpoint), (error) => error.code === "REWIND_SHARED_WORKTREE", "closing the other session does not undo its edits");
  await new Promise((resolve) => setTimeout(resolve, 5));
  await repo.preview(await repo.capture());
  assert.equal(await recordSessionPresence({ cwd: repo.main, sessionId: "s1", open: true }), false);
});

test("refuses unsupported repositories", { skip }, async (t) => {
  const repo = await fixture(t);
  await assert.rejects(captureRewindCheckpoint({ cwd: repo.main, sessionId: "s1" }), (error) => error.code === "REWIND_MAIN_WORKTREE");
  await assert.rejects(requireRewindableWorktree(repo.base), (error) => error.code === "REWIND_NOT_WORKTREE");
  assert.equal(await requireRewindableWorktree(repo.at("dir")), repo.tree);
  git(repo.tree, "update-index", "--skip-worktree", "a.txt");
  await assert.rejects(repo.capture(), /told to skip/);
  git(repo.tree, "update-index", "--no-skip-worktree", "a.txt");
  await mkdir(repo.at("nested"));
  git(repo.at("nested"), "init", "-q");
  await assert.rejects(repo.capture(), /Git repository inside/);
  await writeFile(repo.at("nested/x"), "x");
  git(repo.at("nested"), "add", "x");
  git(repo.at("nested"), "commit", "-qm", "x");
  await assert.rejects(repo.capture(), /Git repository inside/);
  assert.equal(await foldersOverlap(repo.tree, repo.at("dir")), true);
  assert.equal(await foldersOverlap(repo.at("dir"), repo.tree), true);
  assert.equal(await foldersOverlap(repo.tree, repo.main), false);
});
