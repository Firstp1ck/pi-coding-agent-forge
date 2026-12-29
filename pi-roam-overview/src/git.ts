// What the card reads of git, and what it does with it. Reads run hardened (no locks, no fsmonitor, no external diff),
// since a repository's configuration is untrusted; a commit, checkout or pull is the person's own act and runs their
// hooks.

import { invalid } from "@earendil-works/pi-roam/v1";
import { COMMIT_CONTEXT_LIMIT } from "./commit-draft.ts";
import type { Branch, Git, Repository, Totals, Worktree } from "./contract.ts";
import { messages } from "./messages.ts";
import type { Shell } from "./shell.ts";

const READ = [
	"git",
	"--no-optional-locks",
	"-c",
	"core.fsmonitor=false",
	"-c",
	"core.quotepath=off",
	"-c",
	"diff.external=",
	"-c",
	"color.ui=false",
];

const NONE: Totals = { files: 0, additions: 0, deletions: 0 };

const BASES = ["origin/main", "origin/master", "main", "master"];

/** The trimmed stdout of a read, `""` when it failed. */
async function read(shell: Shell, ...args: string[]): Promise<string> {
	const out = await shell.run([...READ, ...args]);
	return out.code === 0 ? out.stdout.trim() : "";
}

/** `--numstat` output as totals (a binary file counts as a file with no lines). */
export function totalsOf(numstat: string): Totals {
	let files = 0;
	let additions = 0;
	let deletions = 0;
	for (const line of numstat.split("\n")) {
		const [added, removed] = line.split("\t");
		if (removed === undefined) continue;
		files++;
		additions += Number(added) || 0;
		deletions += Number(removed) || 0;
	}
	return { files, additions, deletions };
}

/** The untracked text files' count and lines: the first 500, binaries counted as files only. */
const UNTRACKED = `
cd "$(git rev-parse --show-toplevel)" || exit 1
list=$(git --no-optional-locks -c core.fsmonitor=false -c core.quotepath=off ls-files --others --exclude-standard | head -n 500)
[ -z "$list" ] && { echo "0 0"; exit 0; }
printf '%s\\n' "$list" | {
	files=0; lines=0
	while IFS= read -r file; do
		files=$((files + 1))
		if [ -f "$file" ] && [ ! -L "$file" ]; then
			count=$(grep -Ic '' -- "$file" 2>/dev/null) && lines=$((lines + count))
		fi
	done
	echo "$files $lines"
}`;

/** Every change of the working tree against `from`, untracked files as added. */
async function changes(shell: Shell, from: string, untracked: Totals): Promise<Totals> {
	const tracked = totalsOf(await read(shell, "diff", "--no-ext-diff", "--no-textconv", "--numstat", from, "--"));
	return {
		files: tracked.files + untracked.files,
		additions: tracked.additions + untracked.additions,
		deletions: tracked.deletions,
	};
}

async function untrackedOf(shell: Shell): Promise<Totals> {
	const out = await shell.sh(UNTRACKED);
	const [files, additions] = out.stdout.trim().split(" ").map(Number);
	return { files: files || 0, additions: additions || 0, deletions: 0 };
}

export function worktreesOf(porcelain: string, root: string): Worktree[] {
	return porcelain
		.split("\n\n")
		.map((block) => block.split("\n"))
		.flatMap((lines, index) => {
			const path = lines.find((line) => line.startsWith("worktree "))?.slice(9);
			if (path === undefined || lines.includes("bare") || lines.some((line) => line.startsWith("prunable")))
				return [];
			const branch = lines.find((line) => line.startsWith("branch "))?.slice("branch refs/heads/".length) ?? "";
			return [{ path, name: baseName(path), branch, current: path === root, main: index === 0 }];
		});
}

export function baseName(path: string): string {
	return path.split(/[/\\]/).filter(Boolean).at(-1) ?? path;
}

/** Local branches, then remote ones without a local branch of their name; newest commit first. */
export function branchesOf(refs: string, current: string): Branch[] {
	const local: Branch[] = [];
	const remote: Branch[] = [];
	for (const ref of refs.split("\n")) {
		if (ref.startsWith("refs/heads/")) {
			const name = ref.slice("refs/heads/".length);
			local.push({ name, current: name === current, remote: false });
		} else if (ref.startsWith("refs/remotes/") && !ref.endsWith("/HEAD")) {
			remote.push({ name: ref.slice("refs/remotes/".length), current: false, remote: true });
		}
	}
	const names = new Set(local.map((branch) => branch.name));
	const others = remote.filter((branch) => !names.has(branch.name.slice(branch.name.indexOf("/") + 1)));
	return [...local, ...others].slice(0, 300);
}

/** The repository holding the shell's folder, none outside any. */
export async function readGit(shell: Shell): Promise<Git | null> {
	const root = await read(shell, "rev-parse", "--show-toplevel");
	if (root === "") return null;
	const [branch, head, upstream, remotes, worktrees, refs, originHead, untracked] = await Promise.all([
		read(shell, "symbolic-ref", "--quiet", "--short", "HEAD"),
		read(shell, "rev-parse", "--verify", "--quiet", "--short", "HEAD"),
		read(shell, "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"),
		read(shell, "remote"),
		read(shell, "worktree", "list", "--porcelain"),
		read(shell, "for-each-ref", "--sort=-committerdate", "--format=%(refname)", "refs/heads", "refs/remotes"),
		read(shell, "symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"),
		untrackedOf(shell),
	]);
	const counts =
		upstream === "" ? "0\t0" : await read(shell, "rev-list", "--left-right", "--count", "HEAD...@{upstream}");
	const [ahead, behind] = counts.split(/\s+/).map(Number);
	const dirty = head === "" ? untracked : await changes(shell, "HEAD", untracked);
	let base = { name: "", totals: dirty };
	for (const name of [originHead, ...BASES]) {
		// The branch is no base of itself.
		if (head === "" || name === "" || name === branch) continue;
		const merge = await read(shell, "merge-base", "HEAD", name);
		if (merge === "") continue;
		base = { name, totals: await changes(shell, merge, untracked) };
		break;
	}
	return {
		root,
		branch,
		head,
		upstream,
		ahead: ahead || 0,
		behind: behind || 0,
		hasRemote: remotes !== "",
		worktrees: worktreesOf(worktrees, root),
		branches: branchesOf(refs, branch),
		dirty,
		base,
	};
}

const NESTED = 'for dir in */; do [ -e "$dir.git" ] && basename "$dir"; done 2>/dev/null';

/** The submodules of a repository, or the repositories right below a folder that is none; at most 12. */
export async function readRepositories(shell: Shell, git: Git | null): Promise<Repository[]> {
	const found =
		git === null
			? await shell.sh(NESTED)
			: await shell.sh(
					'cd "$1" && [ -f .gitmodules ] && git config -f .gitmodules --get-regexp "path$" | cut -d" " -f2-',
					[git.root],
				);
	const names = found.stdout.split("\n").filter(Boolean).slice(0, 12);
	const base = git?.root ?? shell.folder;
	return Promise.all(
		names.map(async (name) => {
			const path = `${base}/${name}`;
			const [branch, stat] = await Promise.all([
				read(shell, "-C", path, "symbolic-ref", "--quiet", "--short", "HEAD"),
				read(shell, "-C", path, "diff", "--no-ext-diff", "--no-textconv", "--numstat", "HEAD", "--"),
			]);
			return { name, path, branch, totals: stat === "" ? NONE : totalsOf(stat) };
		}),
	);
}

/** A branch name as git takes it, and never an option. */
export async function checkBranch(shell: Shell, branch: string): Promise<void> {
	await shell.must(["git", "check-ref-format", "--branch", branch.startsWith("-") ? "-" : branch]);
}

const SLOW = { timeout: 120_000 };

export async function checkout(shell: Shell, branch: string, remote: boolean): Promise<string> {
	await checkBranch(shell, branch);
	const out = await shell.must(["git", "switch", ...(remote ? ["--track"] : []), branch], SLOW);
	return out.stdout + out.stderr;
}

export async function createBranch(shell: Shell, branch: string): Promise<string> {
	await checkBranch(shell, branch);
	const out = await shell.must(["git", "switch", "-c", branch], SLOW);
	return out.stdout + out.stderr;
}

/** A worktree of the repository beside its main checkout (`<name>-worktrees/<branch>`), on `branch`. */
export async function addWorktree(shell: Shell, git: Git, branch: string): Promise<string> {
	await checkBranch(shell, branch);
	const main = git.worktrees.find((tree) => tree.main)?.path ?? git.root;
	const folder = `${main}-worktrees/${branch.replaceAll("/", "-")}`;
	const exists = git.branches.some((each) => !each.remote && each.name === branch);
	const remote = git.branches.find((each) => each.remote && each.name.slice(each.name.indexOf("/") + 1) === branch);
	const args = exists
		? [folder, branch]
		: remote === undefined
			? ["-b", branch, folder]
			: ["--track", "-b", branch, folder, remote.name];
	await shell.must(["git", "worktree", "add", ...args], SLOW);
	return folder;
}

export async function commitBase(shell: Shell) {
	const [branch, head, oid] = await Promise.all([
		read(shell, "symbolic-ref", "--quiet", "--short", "HEAD"),
		read(shell, "rev-parse", "--verify", "--quiet", "--short", "HEAD"),
		read(shell, "rev-parse", "--verify", "--quiet", "HEAD"),
	]);
	return { branch, head, oid };
}

export async function canPush(shell: Shell, branch: string) {
	if (branch === "" || (await read(shell, "remote")) === "") return false;
	const upstream = await read(shell, "rev-parse", "--verify", "--quiet", "@{upstream}");
	return upstream === "" || (await read(shell, "rev-list", "--count", "HEAD..@{upstream}")) === "0";
}

const DRAFT_ENV = { GIT_NO_LAZY_FETCH: "1" };

/** Guard unstaged status/diff against clean and process filters, including Git LFS. */
async function safeDraftPaths(shell: Shell, oid: string): Promise<boolean> {
	const limit = 512 * 1024;
	const config = await shell.run(
		[
			...READ,
			"config",
			"--name-only",
			"--get-regexp",
			"^(filter\\..*\\.(clean|process|required)|extensions\\.partialclone|remote\\..*\\.promisor)$",
		],
		{ env: DRAFT_ENV, limit },
	);
	if (config.code === 1 && config.stdout === "") return true;
	if (
		config.code !== 0 ||
		config.stdout.length >= limit ||
		config.stdout
			.trimEnd()
			.split("\n")
			.some((key) => !key.startsWith("filter.") || /^filter\.(set|unset|unspecified)\./.test(key))
	)
		return false;
	// Global filter definitions are common even in repos that use none. Git quotes paths with line breaks,
	// and check-attr --stdin decodes that format. Summarize the stream on the machine so the output limit
	// never drops the tail of the scan. An empty path or line from any failed stage prevents a clear result.
	const attrs = await shell.sh(
		`
root=$(git rev-parse --show-toplevel) && [ -n "$root" ] && cd "$root" || exit 1
safe_git() { git --no-optional-locks -c core.fsmonitor=false -c core.quotePath=true "$@"; }
{
	for lookup in '' --cached; do
		{
			safe_git ls-files --cached || printf '\\n'
			[ -z "$1" ] || safe_git ls-tree -r --name-only "$1" || printf '\\n'
		} | safe_git check-attr $lookup --stdin filter || printf '\\n'
	done
} | LC_ALL=C awk '!/^.+: filter: (unspecified|unset)$/ { blocked = 1 } END { if (!blocked) print "clear" }'`,
		[oid],
		{ env: DRAFT_ENV, limit: 32 },
	);
	return attrs.code === 0 && attrs.stdout === "clear\n";
}

/** Read without staging, fetching objects, running filters, or reading untracked contents. */
export async function commitContext(shell: Shell, oid: string): Promise<string> {
	if (!(await safeDraftPaths(shell, oid)))
		throw invalid("args", "overview: can't safely read worktree for draft", {
			message: messages.message("commitUnsafePatch"),
		});
	const env = DRAFT_ENV;
	const statusLimit = 4_000;
	const status = await shell.must(
		[...READ, "status", "--porcelain=v1", "--ignore-submodules=dirty", "--untracked-files=all"],
		{
			env,
			limit: statusLimit + 1,
		},
	);
	if (status.stdout.trim() === "") return "";
	const excerpt = (text: string, max: number) =>
		text.length <= max ? text.trimEnd() : `${text.slice(0, max - 2).replace(/[\uD800-\uDBFF]$/u, "")}\n…`;
	const summary = `Changed paths (Git status):\n${excerpt(status.stdout, statusLimit)}\n\nTracked patch (may be partial):\n`;
	if (oid === "") return `${summary}No baseline commit; status only.`;
	const diffLimit = COMMIT_CONTEXT_LIMIT - summary.length;
	const diff = await shell.must(
		[
			...READ,
			"diff",
			"--no-ext-diff",
			"--no-textconv",
			"--no-relative",
			"--ignore-submodules=dirty",
			"--submodule=short",
			oid,
			"--",
		],
		{ env, limit: diffLimit + 1 },
	);
	return summary + (excerpt(diff.stdout, diffLimit) || "No tracked patch.");
}

export async function commit(shell: Shell, message: string): Promise<string> {
	await shell.must(["git", "add", "-A"], SLOW);
	try {
		return (await shell.must(["git", "commit", "-m", message], { ...SLOW, env: { LC_ALL: "C" } })).stdout;
	} catch (error) {
		throw invalid("args", "overview: staged changes but commit failed", {
			message: messages.message("commitStagedOnly", error instanceof Error ? error.message : ""),
		});
	}
}

export async function push(shell: Shell): Promise<string> {
	// Let Git choose the destination and refspec. When unset, opt in to tracking a new upstream on first push.
	const setup = await shell.run([...READ, "config", "--get", "push.autoSetupRemote"], { limit: 1 });
	const args = setup.code === 1 ? ["-c", "push.autoSetupRemote=true"] : [];
	const out = await shell.must(["git", ...args, "push", "--porcelain"], SLOW);
	return out.stdout + out.stderr;
}

export function confirmsPush(output: string, branch: string) {
	return output.split("\n").some((line) => {
		const [flag, mapping] = line.split("\t");
		const source = mapping?.split(":", 1)[0];
		return [" ", "=", "*", "+"].includes(flag ?? "") && (source === "HEAD" || source === `refs/heads/${branch}`);
	});
}

export async function pull(shell: Shell): Promise<string> {
	const out = await shell.must(["git", "pull", "--ff-only"], SLOW);
	return out.stdout + out.stderr;
}
