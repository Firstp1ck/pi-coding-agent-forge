// What the server makes of the programs' and endpoints' answers.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { changesOf } from "../src/change-counts.ts";
import { COMMIT_CONTEXT_LIMIT, latestLuna } from "../src/commit-draft.ts";
import { branchesOf, commitContext, confirmsPush, worktreesOf } from "../src/git.ts";
import { checksOf } from "../src/github.ts";
import { scriptsOfPackage, scriptsOfT3 } from "../src/scripts.ts";
import { loadOf, serversOf } from "../src/system.ts";
import { claudeWindows, codexWindows } from "../src/usage.ts";

it("breaks down tracked and untracked line counts, including a renamed test and a binary", () => {
	const tracked = [
		"3\t1\tsrc/a.ts",
		"-\t-\tpicture.png",
		"2\t3\t",
		"lib/runner.ts",
		"tests/runner\tnew\nname.ts",
		"7\t2\tpackages/app/pnpm-lock.yaml",
		"1\t1\tgenerated/tests/bundle.test.ts",
		"",
	].join("\0");
	const untracked = ["4\t0\tdocs/CLI", "1\t0\tREADME.MD", "1\t0\tsrc/a.spec.ts", ""].join("\0");
	assert.deepEqual(changesOf(tracked, untracked), {
		totals: { files: 8, additions: 19, deletions: 7 },
		breakdown: {
			code: { additions: 3, deletions: 1 },
			tests: { additions: 3, deletions: 3 },
			generated: { additions: 8, deletions: 3 },
			docs: { additions: 5, deletions: 0 },
		},
	});
});

it("ignores incomplete paths or renames at the shell output limit", () => {
	assert.deepEqual(changesOf("2\t1\ta.ts\0" + "7\t0\tREADME.m").totals, { files: 1, additions: 2, deletions: 1 });
	assert.deepEqual(changesOf(["7\t0\t", "old.ts", "new"].join("\0")).totals, { files: 0, additions: 0, deletions: 0 });
});

it("reads worktrees, leaving out prunable ones", () => {
	const porcelain =
		"worktree /r\nHEAD a\nbranch refs/heads/main\n\nworktree /w/x\nHEAD b\ndetached\n\nworktree /gone\nprunable yes\n";
	assert.deepEqual(worktreesOf(porcelain, "/w/x"), [
		{ path: "/r", name: "r", branch: "main", current: false, main: true },
		{ path: "/w/x", name: "x", branch: "", current: true, main: false },
	]);
});

it("lists a remote branch only without a local one of its name", () => {
	const refs = "refs/heads/main\nrefs/remotes/origin/HEAD\nrefs/remotes/origin/main\nrefs/remotes/origin/topic/a";
	assert.deepEqual(
		branchesOf(refs, "main").map((branch) => [branch.name, branch.remote]),
		[
			["main", false],
			["origin/topic/a", true],
		],
	);
});

it("chooses the latest general-purpose Luna numerically and has no fallback", () => {
	const provider = (name: string, ...models: string[]) => ({
		provider: name as ProviderId,
		models: models.map((model) => ({ model: model as ModelId })),
	});
	const a = provider("a", "gpt-5.9-luna", "gpt-7-luna-specialist", "claude-example");
	const b = provider("b", "gpt-5.10-luna");
	assert.deepEqual(latestLuna([a, b]), { provider: b.provider, model: "gpt-5.10-luna" });
	assert.equal(latestLuna([provider("c", "gpt-7-luna-specialist", "gpt-7")]), undefined);
});

it("bounds both the changed-path summary and the patch", async () => {
	const output = (stdout: string) => ({ code: 0, stdout, stderr: "" });
	const draft = await commitContext(
		{
			folder: "/test",
			run: async () => ({ code: 1, stdout: "", stderr: "" }),
			sh: async () => assert.fail("no attributes command without filters"),
			must: async (args, options) => {
				assert.equal(options?.env?.GIT_NO_LAZY_FETCH, "1");
				const text = args.includes("status") ? " M fixture.txt\n".repeat(500) : "+tracked line\n".repeat(2_000);
				return output(text.slice(0, options?.limit));
			},
		},
		"fixture-commit",
	);
	assert.equal(draft.length, COMMIT_CONTEXT_LIMIT);
	assert.match(draft, /Changed paths.*fixture\.txt.*….*Tracked patch.*\+tracked line.*…$/s);
});

it("confirms an actual update of the intended source branch, not deletion or another ref", () => {
	assert.equal(confirmsPush("*\trefs/heads/topic:refs/heads/topic\t[new branch]", "topic"), true);
	assert.equal(confirmsPush("=\tHEAD:refs/heads/topic\t[up to date]", "topic"), true);
	assert.equal(confirmsPush(" \trefs/heads/main:refs/heads/main\ta..b", "topic"), false);
	assert.equal(confirmsPush("-\t:refs/heads/topic\t[deleted]", "topic"), false);
});

it("sorts checks into passed, pending and failed", () => {
	const checks = checksOf([
		{ name: "unit", status: "COMPLETED", conclusion: "FAILURE" },
		{ name: "lint", status: "COMPLETED", conclusion: "SKIPPED" },
		{ name: "e2e", status: "IN_PROGRESS", conclusion: "" },
		{ context: "ci/old", state: "SUCCESS" },
	]);
	assert.deepEqual(checks, { passed: 2, pending: 1, failed: 1, failing: ["unit"] });
});

it("offers a project file's scripts", () => {
	assert.deepEqual(scriptsOfT3('{"scripts":[{"name":"Dev","command":"vite","icon":"play"}]}'), [
		{ id: "", name: "Dev", command: "vite", source: "t3.json" },
	]);
	assert.deepEqual(scriptsOfPackage('{"scripts":{"test":"x"}}', "pnpm"), [
		{ id: "", name: "test", command: "pnpm run test", source: "package.json" },
	]);
	assert.deepEqual(scriptsOfPackage("not json", "npm"), []);
});

it("keeps only servers working below the folder", () => {
	const output = [
		'LISTEN 0 511 *:5173 *:* users:(("node",pid=10,fd=3))',
		'LISTEN 0 511 127.0.0.1:80 0.0.0.0:* users:(("nginx",pid=11,fd=3))',
		'LISTEN 0 511 [::]:4000 [::]:* users:(("node",pid=12,fd=3))',
		"---",
		"10\t/w/app/web\tnode vite ",
		"11\t/srv\tnginx",
		"12\t/w/app-other\tnode",
	].join("\n");
	assert.deepEqual(serversOf(output, "/w/app"), [{ port: 5173, pid: 10, folder: "/w/app/web", command: "node vite" }]);
});

it("measures the load from two samples", () => {
	const load = loadOf(
		"cpu 100 0 100 800 0 0 0 0\ncpu 150 0 150 900 0 0 0 0\nMemTotal: 1000 kB\nMemAvailable: 250 kB\n8\n/dev/x 100 60 40 60% /",
	);
	assert.deepEqual(load, {
		kind: "ready",
		cpu: 50,
		cpus: 8,
		memoryUsed: 768_000,
		memoryTotal: 1_024_000,
		diskUsed: 61_440,
		diskTotal: 102_400,
	});
});

it("reads Claude's and Codex's windows", () => {
	const claude = claudeWindows({
		five_hour: { utilization: 7, resets_at: null },
		seven_day: null,
		limits: [{ kind: "weekly_scoped", percent: 3, scope: { model: { display_name: "Fable" } } }],
	});
	assert.deepEqual(
		claude.map((window) => [window.label, window.used]),
		[
			["Session", 7],
			["Fable", 3],
		],
	);
	const codex = codexWindows({
		rate_limit: {
			primary_window: { used_percent: 20, limit_window_seconds: 18_000, reset_at: 5 },
			secondary_window: { used_percent: 40, limit_window_seconds: 604_800, reset_at: 9 },
		},
	});
	assert.deepEqual(
		codex.map((window) => [window.label, window.used, window.resetsAt]),
		[
			["Session", 20, 5000],
			["Weekly", 40, 9000],
		],
	);
});
