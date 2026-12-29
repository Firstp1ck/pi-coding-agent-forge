// A branch's pull request through the machine's `gh`, signed in as whoever the machine's `gh` is.

import type { PullRequest, PullRequestRead } from "./contract.ts";
import { refused, type Shell } from "./shell.ts";

const FIELDS =
	"number,title,url,state,isDraft,mergeable,headRefName,baseRefName,additions,deletions,changedFiles,statusCheckRollup";

const FAILED = new Set(["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"]);
const SETTLED = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);

/** A check run (`status`, `conclusion`) or a commit status (`state`) as `gh` reports it. */
type Check = { name?: string; context?: string; status?: string; conclusion?: string; state?: string };

export function checksOf(rollup: readonly Check[]): PullRequest["checks"] {
	let passed = 0;
	let pending = 0;
	const failing: string[] = [];
	for (const check of rollup) {
		const verdict = check.conclusion || check.state || "";
		if (FAILED.has(verdict)) failing.push(check.name ?? check.context ?? "check");
		else if (SETTLED.has(verdict)) passed++;
		else pending++;
	}
	return { passed, pending, failed: failing.length, failing: failing.slice(0, 20) };
}

export async function readPullRequest(shell: Shell): Promise<PullRequestRead> {
	const out = await shell.run(["gh", "pr", "view", "--json", FIELDS], { timeout: 30_000 });
	if (out.code !== 0) {
		if (/no pull requests found|no default remote|not on any branch/i.test(out.stderr)) return { kind: "none" };
		if (out.code === 127) return { kind: "unavailable", why: "gh is not installed" };
		return { kind: "unavailable", why: out.stderr.trim().split("\n")[0] ?? "" };
	}
	const found = JSON.parse(out.stdout) as {
		number: number;
		title: string;
		url: string;
		state: string;
		isDraft: boolean;
		mergeable: string;
		headRefName: string;
		baseRefName: string;
		additions: number;
		deletions: number;
		changedFiles: number;
		statusCheckRollup: Check[] | null;
	};
	return {
		kind: "found",
		pr: {
			number: found.number,
			title: found.title,
			url: found.url,
			state: found.state === "MERGED" ? "merged" : found.state === "CLOSED" ? "closed" : "open",
			draft: found.isDraft,
			conflicting: found.mergeable === "CONFLICTING",
			head: found.headRefName,
			base: found.baseRefName,
			additions: found.additions,
			deletions: found.deletions,
			files: found.changedFiles,
			checks: checksOf(found.statusCheckRollup ?? []),
		},
	};
}

export async function gh(shell: Shell, args: readonly string[]): Promise<string> {
	const out = await shell.run(["gh", ...args], { timeout: 120_000 });
	if (out.code !== 0) throw refused(`gh ${args[0]} ${args[1]}`, out);
	return out.stdout || out.stderr;
}
