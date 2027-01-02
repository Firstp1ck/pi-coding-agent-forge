// Pulling into and pushing from a real checkout with a real remote beside it, as the card's buttons do.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pull, push, tryPush } from "../src/git.ts";
import { refused, type Shell } from "../src/shell.ts";

/** Git as on a machine of its own: nobody's settings, and no terminal. */
const ENV = {
	...process.env,
	GIT_CONFIG_GLOBAL: "/dev/null",
	GIT_CONFIG_NOSYSTEM: "1",
	GIT_AUTHOR_NAME: "Ada",
	GIT_AUTHOR_EMAIL: "ada@example.com",
	GIT_COMMITTER_NAME: "Ada",
	GIT_COMMITTER_EMAIL: "ada@example.com",
	GIT_EDITOR: "false",
};

function shellAt(folder: string): Shell {
	const run: Shell["run"] = async (argv, options) => {
		const { status, stdout, stderr } = spawnSync(argv[0]!, argv.slice(1), {
			cwd: folder,
			env: { ...ENV, ...options?.env },
			encoding: "utf8",
		});
		return { code: status ?? 127, stdout, stderr };
	};
	return {
		folder,
		run,
		sh: (script, args = []) => run(["/bin/sh", "-c", script, "sh", ...args]),
		must: async (argv) => {
			const out = await run(argv);
			if (out.code !== 0) throw refused(argv.join(" "), out);
			return out;
		},
	};
}

/** A checkout (`mine`) and a colleague's (`theirs`) of one remote, each with a commit the other doesn't have. */
async function diverged(t: { after(done: () => void): void }, theirFile = "b.txt") {
	const root = mkdtempSync(join(tmpdir(), "overview-pull-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const [mine, theirs] = [join(root, "mine"), join(root, "theirs")];
	const git = async (folder: string, ...args: string[]) =>
		(await shellAt(folder).must(["git", ...args])).stdout.trim();
	const commit = async (folder: string, file: string, text: string) => {
		writeFileSync(join(folder, file), text);
		await git(folder, "add", file);
		await git(folder, "commit", "-m", `${file}: ${text}`);
	};
	await git(root, "init", "--bare", "-b", "main", "origin.git");
	await git(root, "clone", "origin.git", "mine");
	await commit(mine, "a.txt", "start");
	await git(mine, "push", "-u", "origin", "HEAD:main");
	await git(root, "clone", "origin.git", "theirs");
	await commit(theirs, theirFile, "theirs");
	await git(theirs, "push");
	await commit(mine, "a.txt", "mine");
	return {
		mine,
		shell: shellAt(mine),
		git: (...args: string[]) => git(mine, ...args),
		text: (file: string) => readFileSync(join(mine, file), "utf8"),
	};
}

/** The refusal a person reads: its message's key and values. */
const said =
	(key: string, ...params: unknown[]) =>
	(error: unknown) => {
		const { message } = (error as { details: { message: { key: string; params: unknown[] } } }).details;
		assert.deepEqual([message.key, [...message.params]], [key, params]);
		return true;
	};

test("merges the remote's commits into a branch with commits of its own, ready to push", async (t) => {
	const { shell, git, text } = await diverged(t);
	writeFileSync(join(shell.folder, "draft.txt"), "not committed");
	await pull(shell);
	assert.deepEqual([text("a.txt"), text("b.txt"), text("draft.txt")], ["mine", "theirs", "not committed"]);
	assert.equal(
		await git("rev-list", "--left-right", "--count", "HEAD...@{upstream}"),
		"2\t0",
		"the commit and the merge",
	);
	await git("push");
	assert.equal(await git("rev-parse", "HEAD"), await git("rev-parse", "@{upstream}"));
});

test("only moves a branch forward that has no commits of its own", async (t) => {
	const { shell, git } = await diverged(t);
	await git("reset", "--hard", "HEAD~");
	await pull(shell);
	assert.equal(await git("rev-list", "--count", "--merges", "HEAD"), "0");
	assert.equal(await git("rev-parse", "HEAD"), await git("rev-parse", "@{upstream}"));
});

for (const rebase of ["false", "true"])
	test(`undoes a pull with conflicts and names the files (pull.rebase ${rebase})`, async (t) => {
		const { shell, git, text } = await diverged(t, "a.txt");
		await git("config", "pull.rebase", rebase);
		const head = await git("rev-parse", "HEAD");
		// Uncommitted work elsewhere outlasts it; a rebase refuses to start over changes of tracked files.
		writeFileSync(join(shell.folder, "draft.txt"), "not committed");
		await assert.rejects(pull(shell), said("pullConflicts", 1, "a.txt"));
		assert.equal(await git("rev-parse", "HEAD"), head);
		assert.equal(await git("branch", "--show-current"), "main");
		assert.equal(await git("status", "--porcelain"), "?? draft.txt");
		assert.equal(text("a.txt"), "mine");
	});

test("rebases where the configuration asks for it, and pulls nothing where it allows no merge", async (t) => {
	const { shell, git } = await diverged(t);
	await git("config", "pull.ff", "only");
	const head = await git("rev-parse", "HEAD");
	await assert.rejects(pull(shell));
	assert.equal(await git("rev-parse", "HEAD"), head);
	await git("config", "--unset", "pull.ff");
	await git("config", "pull.rebase", "true");
	await pull(shell);
	assert.equal(await git("rev-list", "--left-right", "--count", "HEAD...@{upstream}"), "1\t0");
});

test("leaves a merge alone that was under way before", async (t) => {
	const { shell, git, text } = await diverged(t, "a.txt");
	await git("fetch");
	await shell.run(["git", "merge", "@{upstream}"]);
	writeFileSync(join(shell.folder, "a.txt"), "half resolved");
	const merging = await git("rev-parse", "MERGE_HEAD");
	await assert.rejects(pull(shell));
	assert.equal(await git("rev-parse", "MERGE_HEAD"), merging);
	assert.equal(text("a.txt"), "half resolved");
});

test("refuses to overwrite uncommitted changes and keeps them", async (t) => {
	const { shell, git, text } = await diverged(t);
	writeFileSync(join(shell.folder, "b.txt"), "my own draft");
	const head = await git("rev-parse", "HEAD");
	await assert.rejects(pull(shell), /b\.txt/);
	assert.equal(text("b.txt"), "my own draft");
	assert.equal(await git("rev-parse", "HEAD"), head);
});

test("a push refused since the remote moved on fetches, for a pull to bring that in, and merges nothing", async (t) => {
	const { shell, git } = await diverged(t);
	const head = await git("rev-parse", "HEAD");
	assert.equal(await git("rev-list", "--count", "HEAD..@{upstream}"), "0", "not known here yet");
	assert.equal((await tryPush(shell)).kind, "behind");
	assert.equal(await git("rev-list", "--count", "HEAD..@{upstream}"), "1");
	assert.equal(await git("rev-parse", "HEAD"), head);
	await assert.rejects(push(shell), said("pushBehind", false));
	await pull(shell);
	assert.equal((await tryPush(shell)).kind, "pushed");
	assert.equal(await git("rev-parse", "HEAD"), await git("rev-parse", "@{upstream}"));
});

test("a push refused since the remote moved on says so when the fetch fails", async (t) => {
	const { shell, git } = await diverged(t);
	await git("config", "remote.origin.pushurl", await git("config", "remote.origin.url"));
	await git("config", "remote.origin.url", "/nowhere");
	assert.equal((await tryPush(shell)).kind, "unfetched");
	await assert.rejects(push(shell), said("pushUnfetched", false));
});

test("a push refused by a hook, or by a remote that is pulled from nowhere, promises no pull", async (t) => {
	const { shell, git } = await diverged(t);
	const origin = await git("config", "remote.origin.url");
	await git("remote", "add", "fork", origin);
	await git("config", "branch.main.pushRemote", "fork");
	assert.equal((await tryPush(shell)).kind, "failed");
	await git("config", "--unset", "branch.main.pushRemote");
	await pull(shell);
	writeFileSync(join(origin, "hooks", "pre-receive"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
	assert.equal((await tryPush(shell)).kind, "failed");
});
