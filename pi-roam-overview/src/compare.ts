// What the Changes pane compares a branch with, where a person picked that. Pi Roam's own git backend always takes the
// default branch and has no setting for it, so this stands in front of it: the same backend, but the stack reaches back
// to where the branch left the picked one.

import { contribute, epochOf, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { type VcsBackend, VcsBackends } from "@earendil-works/pi-roam/v1/server/vcs";
import { type Revision, STACK_MAX } from "@earendil-works/pi-roam/v1/vcs";
import { commitsSince, pickedBase } from "./git.ts";
import { overviewPlugin } from "./plugin.ts";
import { shellIn } from "./shell.ts";

/** Hash, short hash, author, author time, subject, a record end: `revisionsOf` reads it. */
const LOG_FORMAT = "%H%x00%h%x00%an%x00%at%x00%s%x1e";

export function revisionsOf(log: string): Revision[] {
	return log.split("\x1e").flatMap((record): Revision[] => {
		const [revision, short, author, at, title] = record.replace(/^\n/, "").split("\0");
		if (!revision || short === undefined || author === undefined || title === undefined) return [];
		return [
			{
				revision,
				kind: "commit",
				short: short.slice(0, 40),
				title: title.slice(0, 500),
				author: author.slice(0, 200),
				at: epochOf(Number(at) * 1000),
			},
		];
	});
}

function comparing(theirs: VcsBackend): VcsBackend {
	return {
		...theirs,
		name: overviewPlugin.id("git"),
		// Right in front of the one it wraps, and behind another system's that goes before git.
		priority: theirs.priority + 0.5,
		stack: async (env, root, context) => {
			const stack = await theirs.stack(env, root, context);
			const shell = shellIn(env, root, context);
			const base = await pickedBase(shell, stack.branch);
			if (base === undefined) return stack;
			const commits = revisionsOf(await commitsSince(shell, base.revision, LOG_FORMAT, STACK_MAX + 1));
			return {
				...stack,
				base: { name: base.name, revision: base.revision },
				revisions: [
					...stack.revisions.filter((revision) => revision.kind === "working"),
					...commits.slice(0, STACK_MAX),
				],
				cut: commits.length > STACK_MAX,
			};
		},
	};
}

/** Only while there is a git backend to wrap: without one, the pane keeps asking to turn Git on. */
export function contributeCompare(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, overviewPlugin.id("compare"), (self) => {
		const backends = self.registry(VcsBackends);
		const ours = self.writable<readonly VcsBackend[]>([]);
		self.contribute(VcsBackends, ours);
		let theirs: VcsBackend | undefined;
		const wrap = (value: typeof backends.value) => {
			const found = value?.get("git")?.value;
			if (found === theirs) return;
			theirs = found;
			ours.set(found === undefined ? [] : [comparing(found)]);
		};
		wrap(backends.value);
		self.on(backends, ({ value }) => wrap(value));
	});
}
