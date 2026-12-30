// "Fork from this response" on the server: a new session beside the old one, made as the person who asks (their Make
// there, their Use of the machine), then its history copied by the server from one session's worker to the other's.

import {
	allow,
	BACKGROUND_CONTEXT,
	constant,
	type Ctx,
	defineFacet,
	deny,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
	sessionOf,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { callerKey, ServerRuntime, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { EntryId, EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import { nextBatch } from "./copy.ts";
import { messages } from "./messages.ts";
import { Forks, History, type Target } from "./own.ts";
import { serveRuns } from "./run-server.ts";

/** The longest name a workspace may have. */
const NAME_MAX = 200;

export default defineFacet((host) => {
	serveRuns(host);
	host.serve(
		Forks,
		({ session }, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			return {
				fork: async (target, ctx) => {
					const { parent, name, ...input } = await source(session, ctx);
					const above = await ctx.get(Workspace, { workspace: parent });
					const make = withTicks(above, "make");
					if (make === undefined)
						throw forbidden("message-actions: a fork needs Make where the session is", { message: messages.message("noParent") });
					const made = await make.makeWorkspace(
						{ kind: SessionWorkspace.name, name: `${name.slice(0, NAME_MAX - 5)} fork`, input },
						ctx,
					);
					const fork = sessionOf(made.workspace);
					try {
						await runtime.value.host.root((root) => copy(session, target, fork, root), ctx);
					} catch (error) {
						// Half a history is no fork.
						await withTicks(above, "move")
							?.removeWorkspace({ workspace: made.workspace }, ctx)
							.catch((failed) => reportError("message-actions: removing an unfinished fork", failed, BACKGROUND_CONTEXT));
						throw error;
					}
					return { session: fork };
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({}) : deny("message-actions: a person forks a session")),
		},
	);
});

/** What `session`'s fork is made with, read as the person who asks: refused without Read on the session's agents. */
async function source(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	if (ctx.principal === undefined) throw forbidden("message-actions: a person forks a session");
	const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(ctx.principal) });
	const answer = await until(access.answer, (now) => now !== undefined, ctx);
	if (answer?.ticks.includes("read") !== true) throw forbidden("message-actions: you may not read this session");
	const here = await ctx.get(Workspace, { workspace: session });
	const info = await until(here.info!, (now) => now !== undefined, ctx);
	if (!info?.present || info.parent === null)
		throw invalid("args", "message-actions: the session has no place to fork it in", { message: messages.message("noParent") });
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: answer.agentThing as never });
	const model = await until(agent.model!, (now) => now !== undefined, ctx);
	const location = await until(agent.location!, (now) => now !== undefined, ctx);
	return {
		parent: info.parent,
		name: info.name,
		model: model ?? null,
		// The same folder: the fork goes on with the same files.
		location: location === null || location === undefined ? null : { kind: "folder" as const, location },
		// A private conversation's copy is private too, or it isn't made; any other follows the place's defaults.
		...(info.private ? { shared: false } : {}),
	};
}

/** Copies `target`'s conversation of session `from`, up to and with that answer, into the new session `to`. */
async function copy(from: SessionId, target: Target, to: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const source = await ctx.get(History, { session: from });
	const fork = await ctx.get(History, { session: to });
	const names: [EntryId, EntryId][] = [];
	for (let after: EntryId | undefined; after !== target.entry; ) {
		const page = await source.read!({ ...target, ...(after === undefined ? {} : { after }) }, ctx);
		// Durable's records, as the source's worker read them.
		let entries = page.entries as EntryRecord[];
		if (entries.length === 0) throw invalid("args", "message-actions: the answer is not in the conversation");
		after = entries.at(-1)!.id;
		while (entries.length > 0) {
			const { batch, covers } = nextBatch(entries, names);
			entries = entries.slice(covers);
			if (batch.length === 0) continue;
			const ids = await fork.append!({ after: names.at(-1)?.[1] ?? null, entries: batch.map(({ entry }) => entry) }, ctx);
			batch.forEach(({ from }, at) => names.push([from, ids[at]!]));
		}
	}
}
