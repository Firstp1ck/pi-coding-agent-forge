import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { chmod, link, lstat, mkdir, mkdtemp, readFile, readdir, readlink, realpath, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { runRewindBackupCli } from "../lib/rewind-backup-cli.mjs";
import { captureRewindCheckpoint, foldersOverlap, previewRewindFiles, recordSessionPresence, requireRewindableWorktree, restoreRewindFiles } from "../lib/rewind-checkpoints.mjs";
import { acquireWorktreeLock } from "../lib/worktree-lock.mjs";
import { supportsRewindFileMetadata } from "../lib/rewind-file-metadata.mjs";

const skip = !supportsRewindFileMetadata() && "file checkpoint metadata requires Linux and GNU ls";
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
    restore: async (checkpoint, token) => {
      const result = await restoreRewindFiles({ cwd: tree, checkpoint, sessionId: "s1", token: token ?? (await previewRewindFiles({ cwd: tree, checkpoint, sessionId: "s1" })).token });
      t.after(result.release);
      return result;
    },
    mode: async (name) => ((await lstat(at(name))).mode & 0o7777).toString(8),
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

test("refuses to replace a directory with a file when the directory has an ACL", {
  skip: skip || spawnSync("setfacl", ["--version"], { encoding: "utf8" }).status !== 0 && "setfacl is unavailable",
}, async (t) => {
  const repo = await fixture(t, { swap: "checkpoint\n" });
  const checkpoint = await repo.capture();
  await unlink(repo.at("swap"));
  await repo.write("swap/recent.txt", "keep me\n");
  const acl = spawnSync("setfacl", ["-m", "u:65534:r-x", repo.at("swap")], { encoding: "utf8" });
  if (acl.status !== 0) return t.skip("test filesystem does not support ACLs");
  await assert.rejects(repo.preview(checkpoint), { code: "REWIND_UNSUPPORTED_PERMISSIONS" });
  assert.equal(await repo.read("swap/recent.txt"), "keep me\n");
});

test("refuses to capture or restore a staged state that would lose intent-to-add entries", { skip }, async (t) => {
  const repo = await fixture(t);
  const checkpoint = await repo.capture();
  await repo.write("intent.txt", "working copy\n");
  git(repo.tree, "add", "-N", "intent.txt");
  const indexBefore = git(repo.tree, "ls-files", "--stage", "intent.txt");
  await assert.rejects(repo.capture(), { code: "REWIND_UNSUPPORTED_INDEX" });
  await assert.rejects(repo.preview(checkpoint), { code: "REWIND_UNSUPPORTED_INDEX" });
  assert.equal(git(repo.tree, "ls-files", "--stage", "intent.txt"), indexBefore);
});

test("refuses to restore a checkpointed hard link that has since been replaced", { skip }, async (t) => {
  const repo = await fixture(t);
  await link(repo.at("a.txt"), repo.at("linked.txt"));
  const checkpoint = await repo.capture();
  await unlink(repo.at("a.txt"));
  await repo.write("a.txt", "independent replacement\n");
  await assert.rejects(repo.preview(checkpoint), { code: "REWIND_UNSUPPORTED_PERMISSIONS" });
  assert.equal(await repo.read("a.txt"), "independent replacement\n");
});

test("refuses snapshot writes when Git can put loose objects outside its private directory", { skip }, async (t) => {
  const repo = await fixture(t);
  const destination = path.join(repo.base, "other-objects");
  await mkdir(destination);
  const objects = git(repo.main, "rev-parse", "--path-format=absolute", "--git-path", "objects");
  const existing = new Set(await readdir(objects));
  const prefix = Array.from({ length: 256 }, (_, index) => index.toString(16).padStart(2, "0")).find((name) => !existing.has(name));
  assert.ok(prefix);
  await symlink(destination, path.join(objects, prefix), "dir");
  await assert.rejects(repo.capture(), { code: "REWIND_SHARED_OBJECT_STORE" });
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
  await assert.rejects(repo.preview({ ...checkpoint, version: 1 }), /not in a format/);
  await assert.rejects(repo.preview({ ...checkpoint, worktreePath: repo.main }), /another worktree/);
  git(repo.tree, "commit", "-qam", "agent commit");
  await assert.rejects(repo.preview(checkpoint), (error) => error.code === "REWIND_HEAD_CHANGED");
  assert.equal(await repo.read("a.txt"), "a later manual edit\n");
});

test("puts everything back when a restore fails half way", { skip: skip || process.getuid?.() === 0 && "root ignores file permissions" }, async (t) => {
  const repo = await fixture(t, { "locked/c.txt": "c1\n" });
  await chmod(repo.at("locked"), 0o555);
  const checkpoint = await repo.capture();
  await repo.write("a.txt", "agent\n");
  await repo.write("locked/c.txt", "agent\n");
  await repo.write("0-new.txt", "agent\n");
  // The folder forbids replacing its files, before and after the restore.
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

test("keeps private files private through a restore and its undo", { skip }, async (t) => {
  const repo = await fixture(t);
  const previousMask = process.umask(0o022);
  t.after(() => process.umask(previousMask));
  await repo.write("secret.env", "one\n");
  await repo.write("private/key", "key\n");
  await repo.write("mode-only.txt", "same\n");
  for (const [name, mode] of [["secret.env", 0o600], ["mode-only.txt", 0o640], ["private/key", 0o600], ["private", 0o700], ["dir", 0o750]]) await chmod(repo.at(name), mode);
  const checkpoint = await repo.capture();

  await repo.write("secret.env", "two\n");
  await chmod(repo.at("mode-only.txt"), 0o666);
  await chmod(repo.at("dir"), 0o777);
  await rm(repo.at("private"), { recursive: true });
  await repo.write("added/token", "agent\n");
  await chmod(repo.at("added/token"), 0o600);
  await chmod(repo.at("added"), 0o700);

  const preview = await repo.preview(checkpoint);
  assert.deepEqual([...preview.restored].sort(), ["mode-only.txt", "private/key", "secret.env"]);
  assert.deepEqual(preview.folders, ["dir"]);
  await chmod(repo.at("mode-only.txt"), 0o644);
  await assert.rejects(repo.restore(checkpoint, preview.token), (error) => error.code === "REWIND_FILES_CHANGED", "a permission change after the preview counts as a change");
  await chmod(repo.at("mode-only.txt"), 0o666);

  const result = await repo.restore(checkpoint);
  const modes = async (names) => Object.fromEntries(await Promise.all(names.map(async (name) => [name, await repo.mode(name)])));
  assert.deepEqual(await modes(["secret.env", "mode-only.txt", "private/key", "private", "dir"]), { "secret.env": "600", "mode-only.txt": "640", "private/key": "600", private: "700", dir: "750" });
  assert.equal(await repo.read("secret.env"), "one\n");
  await result.rollback();
  assert.deepEqual(await modes(["secret.env", "mode-only.txt", "added/token", "added", "dir"]), { "secret.env": "600", "mode-only.txt": "666", "added/token": "600", added: "700", dir: "777" });
  assert.equal(await repo.exists("private"), false);
});

test("refuses files whose links or permissions a restore would lose", { skip }, async (t) => {
  const repo = await fixture(t);
  const checkpoint = await repo.capture();
  await repo.write("a.txt", "agent\n");
  await link(repo.at("a.txt"), path.join(repo.base, "elsewhere"));
  await assert.rejects(repo.preview(checkpoint), /a\.txt has another hard link/);
  await unlink(path.join(repo.base, "elsewhere"));
  await chmod(repo.at("a.txt"), 0o4755);
  await assert.rejects(repo.preview(checkpoint), /a\.txt has special permission bits/);
  await chmod(repo.at("a.txt"), 0o644);
  if (spawnSync("setfacl", ["-m", `u:${process.getuid()}:r`, repo.at("a.txt")]).status === 0) await assert.rejects(repo.preview(checkpoint), /a\.txt has an access control list/);
  else t.diagnostic("setfacl is unavailable, so access control lists were not checked");
  assert.equal(await repo.read("a.txt"), "agent\n");
});

test("lists staging-only changes and files that are ignored by now", { skip }, async (t) => {
  const repo = await fixture(t);
  await repo.write("a.txt", "edited\n");
  await repo.write("data.sqlite", "rows before\n");
  const checkpoint = await repo.capture();
  git(repo.tree, "add", "a.txt");
  const preview = await repo.preview(checkpoint);
  assert.deepEqual([preview.restored, preview.deleted, preview.staged], [[], [], ["a.txt"]]);
  git(repo.tree, "reset", "-q");
  await assert.rejects(repo.restore(checkpoint, preview.token), (error) => error.code === "REWIND_FILES_CHANGED");

  await repo.write(".gitignore", "*.log\nbuild/\n*.sqlite\n");
  await repo.write("data.sqlite", "rows after\n");
  const ignored = await repo.preview(checkpoint);
  assert.deepEqual(ignored.ignored, ["data.sqlite"]);
  assert.ok(ignored.restored.includes("data.sqlite"));
});

test("only one process at a time saves or restores a worktree", { skip }, async (t) => {
  const repo = await fixture(t);
  const checkpoint = await repo.capture();
  await repo.write("a.txt", "agent\n");
  const { token } = await repo.preview(checkpoint);
  const stateDir = path.join(checkpoint.gitDir, "pi-webui-rewind");
  const lib = (name) => JSON.stringify(new URL(`../lib/${name}`, import.meta.url).href);
  const child = spawn(process.execPath, ["--input-type=module", "-e", `
    const { acquireWorktreeLock } = await import(${lib("worktree-lock.mjs")});
    await acquireWorktreeLock(${JSON.stringify(stateDir)}, { waitMs: 0, busy: () => new Error("busy") });
    console.log("held");
    setInterval(() => {}, 1000);
  `], { stdio: ["ignore", "pipe", "inherit"] });
  t.after(() => child.kill("SIGKILL"));
  await once(child.stdout, "data");
  await assert.rejects(captureRewindCheckpoint({ cwd: repo.tree, sessionId: "s1", lockWaitMs: 200 }), (error) => error.code === "REWIND_BUSY");
  child.kill("SIGKILL");
  await once(child, "exit");

  const restored = await repo.restore(checkpoint, token);
  let captured = false;
  const waiting = captureRewindCheckpoint({ cwd: repo.tree, sessionId: "s1" }).then(() => { captured = true; });
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(captured, false, "a prompt waits until the restore and the rewind after it are over");
  await restored.release();
  await waiting;

  const order = [];
  await Promise.all(Array.from({ length: 5 }, async (_, index) => {
    const release = await acquireWorktreeLock(stateDir, { waitMs: 5000, busy: () => new Error("busy") });
    order.push(`in ${index}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
    order.push(`out ${index}`);
    await release();
  }));
  for (let index = 0; index < order.length; index += 2) assert.equal(order[index].slice(3), order[index + 1].slice(4), order.join());
});

test("undoes a restore when another session opened meanwhile", { skip }, async (t) => {
  const repo = await fixture(t);
  const checkpoint = await repo.capture();
  await repo.write("a.txt", "agent\n");
  const { token } = await repo.preview(checkpoint);
  // The restore runs Git to write files, so a wrapper can open a session then.
  const bin = path.join(repo.base, "bin");
  await mkdir(bin);
  const realGit = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
  const record = path.join(checkpoint.gitDir, "pi-webui-rewind/sessions/other.json");
  await writeFile(path.join(bin, "git"), `#!/bin/sh\ncase "$*" in *checkout-index*) printf '%s' '{"sessionId":"other","pid":1,"startedAt":1,"endedAt":null}' > "${record}";; esac\nexec "${realGit}" "$@"\n`, { mode: 0o755 });
  const previousPath = process.env.PATH;
  process.env.PATH = `${bin}:${previousPath}`;
  try {
    await assert.rejects(repo.restore(checkpoint, token), /Another session has used this worktree/);
  } finally {
    process.env.PATH = previousPath;
  }
  assert.equal(await repo.read("a.txt"), "agent\n");
});

test("the documented recovery puts back files, permissions and staging of both states", { skip }, async (t) => {
  const repo = await fixture(t);
  const cli = async (...args) => {
    const lines = [];
    const code = await runRewindBackupCli(args, { cwd: repo.tree, log: (text) => lines.push(text), logError: (text) => lines.push(text) });
    return { code, text: lines.join("\n") };
  };
  const checkpoint = await repo.capture();
  await repo.write("staged.txt", "staged content\n");
  await chmod(repo.at("staged.txt"), 0o600);
  git(repo.tree, "add", "staged.txt");
  await repo.write("staged.txt", "newer than staged\n");
  await repo.write("untracked.txt", "untracked\n");
  const before = git(repo.tree, "status", "--porcelain");
  const restored = await repo.restore(checkpoint);
  await restored.release();
  assert.equal(git(repo.tree, "status", "--porcelain"), "");

  await repo.write("edited-since.txt", "current edit\n");
  const open = await cli(restored.backupRef);
  assert.equal(open.code, 1);
  assert.match(open.text, /session is still open/);
  await recordSessionPresence({ cwd: repo.tree, sessionId: "s1", open: false });

  assert.match((await cli()).text, new RegExp(restored.backupRef));
  const preview = await cli(restored.backupRef);
  for (const line of ['Restore: "staged.txt"', 'Restore: "untracked.txt"', 'Delete: "edited-since.txt"', 'Reset staging of: "staged.txt"']) assert.ok(preview.text.includes(line), preview.text);
  assert.equal(await repo.exists("staged.txt"), false, "the list alone changes nothing");
  assert.equal((await cli(restored.backupRef, "--apply", "wrong")).code, 1);

  const applied = await cli(...preview.text.match(/rewind-backup (\S+) (--apply) (\S+)/).slice(1));
  assert.equal(applied.code, 0, applied.text);
  assert.equal(git(repo.tree, "status", "--porcelain"), before);
  assert.equal(git(repo.tree, "show", ":staged.txt"), "staged content");
  assert.equal(await repo.read("staged.txt"), "newer than staged\n");
  assert.equal(await repo.mode("staged.txt"), "600");

  const undo = applied.text.match(/saved as (\S+)\.$/)[1];
  const back = await cli(...(await cli(undo)).text.match(/rewind-backup (\S+) (--apply) (\S+)/).slice(1));
  assert.equal(back.code, 0, back.text);
  assert.equal(await repo.read("edited-since.txt"), "current edit\n", "edits replaced by the recovery can be recovered too");
  assert.equal(await repo.exists("untracked.txt"), false);
});
