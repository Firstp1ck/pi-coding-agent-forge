// The snapshots' scripts in real repositories: what a revert puts back, what it leaves alone, and when it is refused.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, describe, it } from "node:test";
import { CHECK, ENDED, REVERT, SAVE, UNDO } from "../src/scripts.ts";

const base = mkdtempSync(join(tmpdir(), "message-actions-"));
after(() => rmSync(base, { recursive: true, force: true }));

let main: string;
let tree: string;
let made = 0;

const git = (cwd: string, ...args: string[]) =>
	execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" }).trim();
const sh = (script: string, values: Record<string, string>, cwd = tree) =>
	execFileSync("sh", ["-c", script], { cwd, encoding: "utf8", env: { PATH: process.env.PATH, HOME: base, SESSION: "one", ...values } })
		.trim()
		.split("\n")
		.at(-1)!;
const write = (path: string, text: string) => writeFileSync(join(tree, path), text);
const read = (path: string) => readFileSync(join(tree, path), "utf8");
const status = () => git(tree, "status", "--porcelain=v1", "--untracked-files=all");
const state = (entry: string) => {
	const said = sh(CHECK, { ENTRY: entry });
	assert.match(said, /^ready \d+ /);
	return said.split(" ")[2]!;
};
/** Moves a session's snapshots or its end into the past: the scripts count in seconds. */
const age = (ref: string, seconds: number) => {
	const full = `refs/worktree/pi-roam-message-actions/${ref}`;
	const date = `${Math.floor(Date.now() / 1000) - seconds} +0000`;
	const parents = git(tree, "show", "-s", "--format=%P", full).split(" ").filter(Boolean).flatMap((parent) => ["-p", parent]);
	const env = { ...process.env, GIT_COMMITTER_DATE: date, GIT_AUTHOR_DATE: date };
	const message = git(tree, "show", "-s", "--format=%B", full);
	const commit = execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit-tree", `${full}^{tree}`, ...parents, "-m", message], {
		cwd: tree, encoding: "utf8", env,
	}).trim();
	git(tree, "update-ref", full, commit);
};

beforeEach(() => {
	made += 1;
	main = join(base, `main-${made}`);
	tree = join(base, `tree ${made}`);
	mkdirSync(main);
	git(main, "init", "-q", "-b", "main");
	writeFileSync(join(main, "a.txt"), "a\n");
	writeFileSync(join(main, "b.txt"), "b\n");
	writeFileSync(join(main, ".gitignore"), "ignored/\n");
	git(main, "add", "-A");
	git(main, "commit", "-qm", "first");
	git(main, "worktree", "add", "-q", tree, "-b", "work");
});

describe("the count", () => {
	it("has each file once whose content, staging or both would change", () => {
		const count = () => sh(CHECK, { ENTRY: "1" }).split(" ")[1];
		sh(SAVE, { ENTRIES: "1" });
		assert.equal(count(), "0");
		write("a.txt", "staged\n");
		git(tree, "add", "a.txt");
		assert.equal(count(), "1", "both");
		write("a.txt", "a\n");
		assert.equal(count(), "1", "its staging alone");
		write("b.txt", "changed\n");
		assert.equal(count(), "2");
		assert.match(sh(REVERT, { ENTRY: "1", STATE: state("1") }), /^done /);
		assert.equal(git(tree, "show", ":a.txt"), "a");
		assert.equal(count(), "0");
	});
});

describe("a revert", () => {
	it("puts back changed, deleted, added and staged files, and nothing Git ignores", () => {
		write("a.txt", "mine\n");
		write("new ünd space.txt", "untracked\n");
		write("run.sh", "#!/bin/sh\n");
		chmodSync(join(tree, "run.sh"), 0o755);
		git(tree, "add", "run.sh");
		const before = status();
		assert.equal(sh(SAVE, { ENTRIES: "5" }), "ok");
		assert.equal(status(), before, "saving changes nothing the person sees");
		write("a.txt", "agent\n");
		rmSync(join(tree, "b.txt"));
		rmSync(join(tree, "new ünd space.txt"));
		mkdirSync(join(tree, "deep/er"), { recursive: true });
		write("deep/er/added.txt", "agent\n");
		chmodSync(join(tree, "run.sh"), 0o644);
		mkdirSync(join(tree, "ignored"));
		write("ignored/cache", "kept\n");
		git(tree, "add", "-A");
		const said = sh(CHECK, { ENTRY: "5" });
		assert.match(said, /^ready 5 /);
		const done = sh(REVERT, { ENTRY: "5", STATE: said.split(" ")[2]! });
		assert.match(done, /^done [0-9a-f]{40}$/);
		assert.deepEqual([read("a.txt"), read("b.txt"), read("new ünd space.txt")], ["mine\n", "b\n", "untracked\n"]);
		assert.equal(existsSync(join(tree, "deep")), false);
		assert.equal(statSync(join(tree, "run.sh")).mode & 0o111, 0o111);
		assert.equal(read("ignored/cache"), "kept\n");
		assert.equal(status(), before);
		assert.equal(sh(UNDO, { ENTRY: "5", BACKUP: done.split(" ")[1]! }), "ok");
		assert.deepEqual([read("a.txt"), existsSync(join(tree, "b.txt")), read("deep/er/added.txt")], ["agent\n", false, "agent\n"]);
		assert.match(status(), /^A {2}deep\/er\/added.txt$/m, "staged again too");
	});

	it("keeps a message's first snapshot, and finds a change made in the same second as the last one", () => {
		write("a.txt", "1\n");
		git(tree, "add", "a.txt");
		write("a.txt", "2\n");
		assert.equal(sh(SAVE, { ENTRIES: "5 6" }), "ok");
		write("a.txt", "3\n");
		assert.equal(sh(SAVE, { ENTRIES: "5" }), "ok");
		sh(REVERT, { ENTRY: "6", STATE: state("6") });
		assert.equal(read("a.txt"), "2\n");
		assert.equal(git(tree, "show", ":a.txt"), "1", "the staged content is apart from the file's");
	});

	it("does nothing once the files changed after they were checked", () => {
		sh(SAVE, { ENTRIES: "5" });
		write("a.txt", "agent\n");
		const checked = state("5");
		write("a.txt", "mine since\n");
		assert.equal(sh(REVERT, { ENTRY: "5", STATE: checked }), "no changed");
		assert.equal(read("a.txt"), "mine since\n");
	});

	it("puts back a saved file that Git ignores by now, what stood there kept first", () => {
		write("c.txt", "saved\n");
		mkdirSync(join(tree, "sub"));
		write("sub/d.txt", "saved\n");
		sh(SAVE, { ENTRIES: "5" });
		rmSync(join(tree, "sub"), { recursive: true });
		write(".gitignore", "ignored/\nc.txt\nsub\n");
		write("c.txt", "ignored now\n");
		write("sub", "a file now\n");
		const done = sh(REVERT, { ENTRY: "5", STATE: state("5") });
		assert.match(done, /^done /);
		assert.deepEqual([read("c.txt"), read("sub/d.txt")], ["saved\n", "saved\n"]);
		const backup = done.split(" ")[1]!;
		assert.equal(git(tree, "show", `${backup}:c.txt`), "ignored now");
		assert.equal(git(tree, "show", `${backup}:sub`), "a file now");
		assert.equal(sh(UNDO, { ENTRY: "5", BACKUP: backup }), "ok");
		assert.deepEqual([read("c.txt"), read("sub")], ["ignored now\n", "a file now\n"]);
	});

	it("never touches what Git ignored at the message, also where it doesn't any more", () => {
		write(".gitignore", "ignored/\n.env\n*.log\n");
		git(tree, "commit", "-qam", "ignore");
		mkdirSync(join(tree, "ignored"));
		for (const path of ["ignored/x", ".env", "a [b] *.log"]) write(path, "secret\n");
		sh(SAVE, { ENTRIES: "5" });
		write(".gitignore", "\n");
		write("agent.txt", "agent\n");
		git(tree, "add", "-A");
		assert.match(sh(CHECK, { ENTRY: "5" }), /^ready 5 /, "the three stay, but are staged now");
		assert.match(sh(REVERT, { ENTRY: "5", STATE: state("5") }), /^done /);
		for (const path of ["ignored/x", ".env", "a [b] *.log"]) assert.equal(read(path), "secret\n", path);
		assert.equal(existsSync(join(tree, "agent.txt")), false);
		assert.equal(status(), "");
	});

	it("leaves nothing of its own behind but its refs", () => {
		sh(SAVE, { ENTRIES: "5" });
		sh(REVERT, { ENTRY: "5", STATE: state("5") });
		const dir = git(tree, "rev-parse", "--absolute-git-dir");
		assert.deepEqual(execFileSync("ls", [dir], { encoding: "utf8" }).match(/pi-roam/g), null);
		assert.equal(git(main, "for-each-ref", "refs/worktree"), "", "the refs are the worktree's own");
	});
});

describe("files can't go back", () => {
	it("in the main folder, outside Git, without a snapshot, or during a merge", () => {
		assert.equal(sh(SAVE, { ENTRIES: "5" }, main), "no main-folder");
		assert.equal(sh(SAVE, { ENTRIES: "5" }, base), "no not-git");
		assert.equal(sh(CHECK, { ENTRY: "5" }), "no no-snapshot");
		writeFileSync(join(git(tree, "rev-parse", "--absolute-git-dir"), "MERGE_HEAD"), "");
		assert.equal(sh(CHECK, { ENTRY: "5" }), "no in-progress");
	});

	it("once the branch has another commit", () => {
		sh(SAVE, { ENTRIES: "5" });
		write("a.txt", "agent\n");
		git(tree, "commit", "-qam", "second");
		assert.equal(sh(CHECK, { ENTRY: "5" }), "no head-moved");
	});

	it("in a worktree with a repository inside", () => {
		mkdirSync(join(tree, "inner"));
		git(join(tree, "inner"), "init", "-q");
		git(join(tree, "inner"), "commit", "-qm", "x", "--allow-empty");
		assert.equal(sh(SAVE, { ENTRIES: "5" }), "no unsupported");
	});

	it("while or after another session worked there, but where that was over before the message", () => {
		sh(SAVE, { ENTRIES: "3", SESSION: "two" });
		age("s/two/3", 100);
		sh(SAVE, { ENTRIES: "5" });
		age("s/one/5", 50);
		assert.equal(sh(CHECK, { ENTRY: "5" }), "no shared", "it started before and never ended");
		sh(ENDED, { SESSION: "two" });
		assert.equal(sh(CHECK, { ENTRY: "5" }), "no shared", "it ended since");
		age("end/two", 80);
		assert.match(sh(CHECK, { ENTRY: "5" }), /^ready 0 /);
		sh(SAVE, { ENTRIES: "4", SESSION: "two" });
		assert.equal(sh(CHECK, { ENTRY: "5" }), "no shared", "it started again since");
	});
});
