// The overview plugin's contract: `Overview { workspace }`, the object an overview card reads and acts through, and the
// shapes it answers. Data only: every facet imports it.

import {
	arr,
	bool,
	int,
	lit,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	Server,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { LocationInput } from "@earendil-works/pi-roam/v1/harness";
import { TerminalId } from "@earendil-works/pi-roam/v1/terminals";
import { COMMIT_MESSAGE_LIMIT, CommitModel } from "./commit-draft.ts";
import { overviewPlugin } from "./plugin.ts";

const LineCounts = { additions: int({ min: 0 }), deletions: int({ min: 0 }) };

/** Added and removed lines, and the files they are in. */
export const Totals = obj({ files: int({ min: 0 }), ...LineCounts });
export type Totals = Static<typeof Totals>;

export const CHANGE_KINDS = ["code", "tests", "generated", "docs"] as const;
const CategoryLines = obj(LineCounts);
export const ChangeBreakdown = obj({
	code: CategoryLines,
	tests: CategoryLines,
	generated: CategoryLines,
	docs: CategoryLines,
});
export type ChangeBreakdown = Static<typeof ChangeBreakdown>;

export const Branch = obj({ name: str(), current: bool(), remote: bool() });
export type Branch = Static<typeof Branch>;

export const Worktree = obj({ path: str(), name: str(), branch: str(), current: bool(), main: bool() });
export type Worktree = Static<typeof Worktree>;

/** A repository beside the session's own: a submodule, or a child of a folder that is no repository. */
export const Repository = obj({ name: str(), path: str(), branch: str(), totals: Totals });
export type Repository = Static<typeof Repository>;

export const Git = obj({
	root: str(),
	/** `""`: a detached head, whose short id is `head`. */
	branch: str(),
	head: str(),
	upstream: str(),
	ahead: int({ min: 0 }),
	behind: int({ min: 0 }),
	hasRemote: bool(),
	worktrees: arr(Worktree),
	branches: arr(Branch),
	/** What is not committed. */
	dirty: Totals,
	/** The default branch as the repository tells it, such as `origin/main`; `""`: none found. */
	defaultBranch: str(),
	/**
	 * Every change since the branch left the one it is compared with: the default branch, or the one a person picked in
	 * the Changes pane (`name` `""`: none found, so the uncommitted ones).
	 */
	base: obj({ name: str(), totals: Totals, breakdown: opt(ChangeBreakdown) }),
});
export type Git = Static<typeof Git>;

/**
 * What the checked-out branch (`""`: a detached head, which can't be compared) is compared with: the branch a person
 * `picked`, by its full ref, or the `automatic` one; and every branch it can be.
 */
export const Bases = obj({
	branch: str(),
	automatic: str(),
	picked: str(),
	refs: arr(obj({ ref: str(), name: str(), remote: bool() })),
});
export type Bases = Static<typeof Bases>;

export const Editor = obj({ id: str(), label: str() });
export type Editor = Static<typeof Editor>;

/** A project script: kept for a project (`id`), or offered by a file of it (`source`, `id` `""`). */
export const Script = obj({
	id: str(),
	name: str(),
	command: str(),
	source: oneOf("saved", "t3.json", "package.json"),
});
export type Script = Static<typeof Script>;

/** One start of a script: still running, or ended with `exit` (`-1`: unknown, such as after a kill). */
export const Run = obj({ run: str(), name: str(), command: str(), running: bool(), exit: int(), at: int() });
export type Run = Static<typeof Run>;

export const Snapshot = obj({
	platform: oneOf("posix", "windows"),
	/** The machine's own host name, `""` when it says none. */
	hostname: str(),
	git: union([Git, nul()]),
	repositories: arr(Repository),
	/** Editors found on the machine; only This device, whose screen they open on, offers any. */
	editors: arr(Editor),
	thisDevice: bool(),
	scripts: arr(Script),
	runs: arr(Run),
});
export type Snapshot = Static<typeof Snapshot>;

export const Checks = obj({
	passed: int({ min: 0 }),
	failed: int({ min: 0 }),
	pending: int({ min: 0 }),
	failing: arr(str()),
});
export type Checks = Static<typeof Checks>;

export const PullRequest = obj({
	number: int(),
	title: str(),
	url: str(),
	state: oneOf("open", "closed", "merged"),
	draft: bool(),
	conflicting: bool(),
	head: str(),
	base: str(),
	additions: int({ min: 0 }),
	deletions: int({ min: 0 }),
	files: int({ min: 0 }),
	checks: Checks,
});
export type PullRequest = Static<typeof PullRequest>;

/** `unavailable`: why `gh` can't say (not installed, not signed in, no GitHub remote). */
export const PullRequestRead = union([
	obj({ kind: lit("none") }),
	obj({ kind: lit("unavailable"), why: str() }),
	obj({ kind: lit("found"), pr: PullRequest }),
]);
export type PullRequestRead = Static<typeof PullRequestRead>;

export const DevServer = obj({ port: int(), pid: int(), command: str(), folder: str() });
export type DevServer = Static<typeof DevServer>;

export const Load = union([
	obj({ kind: lit("unavailable") }),
	obj({
		kind: lit("ready"),
		cpu: num(),
		cpus: int(),
		memoryUsed: num(),
		memoryTotal: num(),
		diskUsed: num(),
		diskTotal: num(),
	}),
]);
export type Load = Static<typeof Load>;

/** `google`: the plan a session's model provider is signed in to, by the model. */
export const UsageProvider = oneOf("claude", "codex", "google");
export type UsageProvider = Static<typeof UsageProvider>;

/** One limit of a subscription: the share used (0 to 100), when its window ends and how long it is (`0`: unknown). */
export const UsageWindow = obj({
	id: str(),
	label: str(),
	kind: oneOf("session", "weekly", "model"),
	used: num(),
	resetsAt: int(),
	seconds: int(),
});
export type UsageWindow = Static<typeof UsageWindow>;

/**
 * `off`: the reader has not allowed the sign-in to be read. `ready` with `failed`: the last read failed, for this reason,
 * and the windows are those of `at` that haven't ended since. `next`: when the provider is asked again, for a failure
 * that passes by itself.
 */
export const Usage = union([
	obj({ kind: lit("off") }),
	obj({ kind: lit("unavailable"), why: str(), next: opt(int()) }),
	obj({ kind: lit("ready"), at: int(), windows: arr(UsageWindow), failed: opt(str()), next: opt(int()) }),
]);
export type Usage = Static<typeof Usage>;

/** A script started in `terminal`; without one it runs in the background, with a log (`Run`). */
export const Started = obj({ terminal: opt(TerminalId) });

/** What a command that changed something said. */
export const Done = obj({ output: str() });

/**
 * A commit that was made. `unpushed`: why the push asked for with it may not have sent it. The remote has commits this
 * branch doesn't, which a pull brings in (`behind`) or which could not be fetched (`unfetched`); it `failed` otherwise,
 * never ran (`stopped`), or can't be told to have sent it (`unconfirmed`).
 */
export const Committed = obj({
	output: str(),
	unpushed: opt(oneOf("behind", "unfetched", "failed", "stopped", "unconfirmed")),
});
export type Committed = Static<typeof Committed>;

const At = { at: LocationInput };
const CommitBase = obj({ branch: str(), head: str() });

/**
 * The overview at `workspace`, a session or the place a start screen makes one in, for a person present there who may
 * use (Use) the machine the location names: every read and action runs on that machine at the folder, anew at each call.
 */
export const Overview = overviewPlugin.remote("overview", {
	version: 7,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		snapshot: method(obj(At), Snapshot),
		pullRequest: method(obj(At), PullRequestRead),

		checkout: method(obj({ ...At, branch: str({ min: 1, max: 300 }), remote: bool() }), Done),
		createBranch: method(obj({ ...At, branch: str({ min: 1, max: 300 }) }), Done),
		/** A new worktree of the repository on a branch of its own (made when missing); answers its folder. */
		addWorktree: method(obj({ ...At, branch: str({ min: 1, max: 300 }) }), obj({ folder: str() })),
		bases: method(obj(At), Bases),
		/** Picks a branch of `bases`, for everyone who looks at the checked-out branch there; `""`: automatic again. */
		setBase: method(obj({ ...At, ref: str({ max: 400 }) })),
		init: method(obj(At), Done),
		/** Asks a model through the session's worker: refused at any other place. */
		draftCommit: method(
			obj({ ...At, model: CommitModel, expected: CommitBase }),
			str({ min: 1, max: COMMIT_MESSAGE_LIMIT }),
		),
		commit: method(
			obj({ ...At, message: str({ min: 1, max: 20_000 }), push: bool(), expected: opt(CommitBase) }),
			Committed,
		),
		push: method(obj(At), Done),
		pull: method(obj(At), Done),
		createPr: method(obj({ ...At, title: str({ max: 300 }), draft: bool() }), Done),
		markReady: method(obj({ ...At, number: int() }), Done),
		merge: method(obj({ ...At, number: int(), how: oneOf("merge", "squash", "rebase") }), Done),

		openIn: method(obj({ ...At, editor: str({ max: 40 }) })),

		saveScript: method(
			obj({ ...At, id: str({ max: 64 }), name: str({ min: 1, max: 100 }), command: str({ min: 1, max: 4000 }) }),
		),
		removeScript: method(obj({ ...At, id: str({ max: 64 }) })),
		runScript: method(obj({ ...At, name: str({ min: 1, max: 100 }), command: str({ min: 1, max: 4000 }) }), Started),
		stopRun: method(obj({ ...At, run: str({ max: 64 }) })),
		forgetRun: method(obj({ ...At, run: str({ max: 64 }) })),
		runLog: method(obj({ ...At, run: str({ max: 64 }) }), Done),

		servers: method(obj(At), arr(DevServer)),
		stopServer: method(obj({ ...At, pid: int({ min: 2 }) })),
		load: method(obj(At), Load),

		/** `model`, for `google` alone: the session's model whose plan is meant. */
		usage: method(obj({ ...At, provider: UsageProvider, model: opt(CommitModel) }), Usage),
		/** Allows (or stops) using `provider`'s sign-in to ask for its usage, for this person. */
		allowUsage: method(obj({ ...At, provider: UsageProvider, model: opt(CommitModel), on: bool() })),
	},
});
