// What the card reads of git, and what it does with it. Reads run hardened (no locks, no fsmonitor, no external diff),
// since a repository's configuration is untrusted; a commit, checkout or pull is the person's own act and runs their
// hooks.

import { invalid } from "@earendil-works/pi-roam/v1";
import { changesOf } from "./change-counts.ts";
import { COMMIT_CONTEXT_LIMIT } from "./commit-draft.ts";
import type { Bases, Branch, Git, Repository, Worktree } from "./contract.ts";
import { messages } from "./messages.ts";
import { type Output, refused, type Shell } from "./shell.ts";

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

const BASES = ["origin/main", "origin/master", "main", "master"];

/** The trimmed stdout of a read, `""` when it failed. */
async function read(shell: Shell, ...args: string[]): Promise<string> {
	const out = await shell.run([...READ, ...args]);
	return out.code === 0 ? out.stdout.trim() : "";
}

/** Emit numstat records for up to 500 untracked paths, never printing their contents. */
const UNTRACKED = String.raw`
cd "$1" || exit 1
git --no-optional-locks -c core.fsmonitor=false ls-files -z --others --exclude-standard |
	LC_ALL=C awk 'BEGIN { RS = ORS = sprintf("%c", 0) } { print } NR == 500 { exit }' |
	xargs -0 sh -c '
		for file do
			count=0
			if [ ! -L "$file" ] && [ -f "$file" ]; then
				count=$(grep -Ic "" -- "$file" 2>/dev/null) || count=0
			fi
			printf "%s\t0\t%s\000" "$count" "$file"
		done
	' sh`;

/** Keep the NUL separators and literal paths Git emits with `-z`. */
async function trackedOf(shell: Shell, from: string, folder?: string): Promise<string> {
	const place = folder === undefined ? [] : ["-C", folder];
	const out = await shell.run([
		...READ,
		...place,
		"diff",
		"--no-ext-diff",
		"--no-textconv",
		"--no-relative",
		"--numstat",
		"-z",
		from,
		"--",
	]);
	return out.code === 0 ? out.stdout : "";
}

async function untrackedOf(shell: Shell, root: string): Promise<string> {
	const out = await shell.sh(UNTRACKED, [root]);
	return out.code === 0 ? out.stdout : "";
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

/** A branch to compare with, and the commit the checked-out one left it at. */
type Base = { readonly name: string; readonly revision: string };

/** The default branch, as far as the repository tells; none for the default branch itself without a remote. */
async function automaticBase(shell: Shell, branch: string): Promise<Base | undefined> {
	const originHead = await read(shell, "symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD");
	for (const name of [originHead, ...BASES]) {
		// The branch is no base of itself.
		if (name === "" || name === branch) continue;
		const revision = await read(shell, "merge-base", "HEAD", name);
		if (revision !== "") return { name, revision };
	}
	return undefined;
}

/** A pick is kept in the repository's configuration: it is the branch's, in any session, and goes when that is deleted. */
const pickKey = (branch: string) => `branch.${branch}.pi-roam-base`;

const branchRef = /^refs\/(?:heads|remotes)\/(.+)$/;

/** The full ref kept for `branch`, `""` without one. */
async function keptRef(shell: Shell, branch: string): Promise<string> {
	return branch === "" ? "" : read(shell, "config", "--local", "--get", pickKey(branch));
}

/** What a person picked to compare `branch`, checked out, with; none once that branch is gone. */
export async function pickedBase(shell: Shell, branch: string): Promise<Base | undefined> {
	const ref = await keptRef(shell, branch);
	// The configuration is the repository's, so this may be anything: a branch's full name alone is passed on.
	const name = branchRef.exec(ref)?.[1];
	if (name === undefined) return undefined;
	const revision = await read(shell, "merge-base", "HEAD", ref);
	return revision === "" ? undefined : { name, revision };
}

/** What the checked-out branch is compared with, and what it can be. */
export async function readBases(shell: Shell): Promise<Bases> {
	const branch = await read(shell, "symbolic-ref", "--quiet", "--short", "HEAD");
	const [automatic, kept, picked, refs] = await Promise.all([
		automaticBase(shell, branch),
		keptRef(shell, branch),
		pickedBase(shell, branch),
		read(shell, "for-each-ref", "--sort=-committerdate", "--format=%(refname)", "refs/heads", "refs/remotes"),
	]);
	const all = refs.split("\n").flatMap((ref) => {
		const name = branchRef.exec(ref)?.[1];
		const remote = ref.startsWith("refs/remotes/");
		if (name === undefined || (remote ? ref.endsWith("/HEAD") : name === branch)) return [];
		return [{ ref, name, remote }];
	});
	return {
		branch,
		automatic: automatic?.name ?? "",
		picked: picked === undefined ? "" : kept,
		refs: [...all.filter((each) => !each.remote), ...all.filter((each) => each.remote)],
	};
}

/** Compares the checked-out branch with `ref` from now on, or with the default branch again (`""`). */
export async function setBase(shell: Shell, ref: string): Promise<void> {
	const { branch, refs } = await readBases(shell);
	if (branch === "")
		throw invalid("args", "overview: detached head", { message: messages.message("compareDetached") });
	if (ref === "") {
		if ((await keptRef(shell, branch)) !== "")
			await shell.must(["git", "config", "--local", "--unset-all", pickKey(branch)]);
		return;
	}
	const found = refs.find((each) => each.ref === ref);
	if (found === undefined)
		throw invalid("args", `overview: no branch ${ref}`, { message: messages.message("noBranchFound") });
	if ((await read(shell, "merge-base", "HEAD", ref)) === "")
		throw invalid("args", `overview: nothing in common with ${ref}`, {
			message: messages.message("compareUnrelated", found.name),
		});
	await shell.must(["git", "config", "--local", "--replace-all", pickKey(branch), ref]);
}

/** The commits from `revision` to the checked-out one, newest first, at most `count`, each as `format` says. */
export async function commitsSince(shell: Shell, revision: string, format: string, count: number): Promise<string> {
	const out = await shell.must(
		[...READ, "log", "--no-show-signature", `--format=${format}`, "-n", String(count), `${revision}..HEAD`, "--"],
		{ limit: 4 * 1024 * 1024 },
	);
	return out.stdout;
}

/** The repository holding the shell's folder, none outside any. */
export async function readGit(shell: Shell): Promise<Git | null> {
	const root = await read(shell, "rev-parse", "--show-toplevel");
	if (root === "") return null;
	const [branch, head, upstream, remotes, worktrees, refs, untracked] = await Promise.all([
		read(shell, "symbolic-ref", "--quiet", "--short", "HEAD"),
		read(shell, "rev-parse", "--verify", "--quiet", "--short", "HEAD"),
		read(shell, "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"),
		read(shell, "remote"),
		read(shell, "worktree", "list", "--porcelain"),
		read(shell, "for-each-ref", "--sort=-committerdate", "--format=%(refname)", "refs/heads", "refs/remotes"),
		untrackedOf(shell, root),
	]);
	const counts =
		upstream === "" ? "0\t0" : await read(shell, "rev-list", "--left-right", "--count", "HEAD...@{upstream}");
	const [ahead, behind] = counts.split(/\s+/).map(Number);
	const dirty = changesOf(head === "" ? "" : await trackedOf(shell, "HEAD"), untracked);
	const [automatic, picked] = await Promise.all([automaticBase(shell, branch), pickedBase(shell, branch)]);
	const from = picked ?? automatic;
	const base =
		from === undefined
			? { name: "", ...dirty }
			: { name: from.name, ...changesOf(await trackedOf(shell, from.revision), untracked) };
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
		dirty: dirty.totals,
		defaultBranch: automatic?.name ?? "",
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
				trackedOf(shell, "HEAD", path),
			]);
			return { name, path, branch, totals: changesOf(stat).totals };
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

/** `behind`: the remote has commits of this branch that a pull brings in, now fetched; `unfetched`: they can't be. */
export type Pushed =
	| { readonly kind: "pushed"; readonly output: string }
	| { readonly kind: "behind" | "unfetched" | "failed"; readonly out: Output };

/** Pushes. Refused since the remote moved on, it fetches, so that what is missing here can be pulled; it merges nothing. */
export async function tryPush(shell: Shell): Promise<Pushed> {
	// Let Git choose the destination and refspec. When unset, opt in to tracking a new upstream on first push.
	const setup = await shell.run([...READ, "config", "--get", "push.autoSetupRemote"], { limit: 1 });
	const args = setup.code === 1 ? ["-c", "push.autoSetupRemote=true"] : [];
	const out = await shell.run(["git", ...args, "push", "--porcelain"], { ...SLOW, env: { LC_ALL: "C" } });
	if (out.code === 0) return { kind: "pushed", output: out.stdout + out.stderr };
	// "[remote rejected]" is a hook's or a rule's word, which no pull changes.
	if (!out.stdout.split("\n").some((line) => line.startsWith("!") && line.includes("\t[rejected]")))
		return { kind: "failed", out };
	// A pull helps only where it brings in the very branch the push goes to.
	const [upstream, destination] = await Promise.all([
		read(shell, "rev-parse", "--symbolic-full-name", "@{upstream}"),
		read(shell, "rev-parse", "--symbolic-full-name", "@{push}"),
	]);
	if (upstream === "" || upstream !== destination) return { kind: "failed", out };
	if ((await shell.run(["git", "fetch"], SLOW)).code !== 0) return { kind: "unfetched", out };
	const behind = await read(shell, "rev-list", "--count", "HEAD..@{upstream}");
	return { kind: Number(behind) > 0 ? "behind" : "failed", out };
}

/** As `tryPush`, refused unless it pushed. */
export async function push(shell: Shell): Promise<string> {
	const done = await tryPush(shell);
	if (done.kind === "pushed") return done.output;
	if (done.kind === "failed") throw refused("git push", done.out);
	throw invalid("args", `overview: push refused, ${done.kind}`, {
		message: messages.message(done.kind === "behind" ? "pushBehind" : "pushUnfetched", false),
	});
}

export function confirmsPush(output: string, branch: string) {
	return output.split("\n").some((line) => {
		const [flag, mapping] = line.split("\t");
		const source = mapping?.split(":", 1)[0];
		return [" ", "=", "*", "+"].includes(flag ?? "") && (source === "HEAD" || source === `refs/heads/${branch}`);
	});
}

/** What a pull stopped in the middle of: a merge, or a rebase where the configuration asks for one. */
async function stoppedIn(shell: Shell): Promise<"merge" | "rebase" | undefined> {
	if ((await read(shell, "rev-parse", "--verify", "--quiet", "MERGE_HEAD")) !== "") return "merge";
	return (await read(shell, "rev-parse", "--verify", "--quiet", "REBASE_HEAD")) === "" ? undefined : "rebase";
}

/** Brings in the upstream's commits, merged with local ones. One that can't be finished is undone. */
export async function pull(shell: Shell): Promise<string> {
	const before = await stoppedIn(shell);
	// Without a choice in the configuration, Git refuses to pull into a branch with commits of its own.
	const ff = (await read(shell, "config", "--get", "pull.ff")) === "" ? ["--ff"] : [];
	const out = await shell.run(["git", "pull", ...ff, "--no-edit"], SLOW);
	if (out.code === 0) return out.stdout + out.stderr;
	// One under way before is the person's own: Git refused the pull, and undoing it would lose their work.
	const stopped = before === undefined ? await stoppedIn(shell) : undefined;
	if (stopped === undefined) throw refused("git pull", out);
	const files = (await read(shell, "diff", "--name-only", "--diff-filter=U")).split("\n").filter(Boolean);
	// The card can't resolve conflicts, and an agent may be working in this folder.
	await shell.must(["git", stopped, "--abort"], SLOW);
	if (files.length === 0) throw refused("git pull", out);
	throw invalid("args", "overview: pull has conflicts", {
		message: messages.message("pullConflicts", files.length, files.slice(0, 5).join(", ")),
	});
}
