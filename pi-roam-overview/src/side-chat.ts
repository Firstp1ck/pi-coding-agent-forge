// "Ask in side chat" on the session's worker: a fork of a conversation, registered as the session's agents register a
// subagent, so it gets a tab, a composer and a place in the subagents' list. Unlike a subagent's spawn nothing carries a
// task to it or an answer back: it runs nothing until someone writes there, and an answer to a person is reported to
// nobody. (The main agent can write there as to any subagent; Pi then reports that answer to it.)
//
// The fork is owned by a task (the anchor) and not top-level: a top-level conversation has the main agent's own tools,
// and what a subagent of its own reported would go to the main agent. A registration that fails leaves the fork behind
// unregistered: a record that shares its parent's entries, that no list names and that nothing runs in.

import {
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	type FacetHost,
	forbidden,
	type Host,
	invalid,
	isChordError,
	type PiRoamPrincipal,
	type RegistryValue,
	reportError,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	type ConversationKey,
	conversationId,
	conversationKey,
	type ModelChoice,
} from "@earendil-works/pi-roam/v1/harness";
import type { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import {
	AgentDoc,
	type AgentState,
	admitBySessionAccess,
	type ConversationId,
	defineDoc,
	defineExtension,
	defineTask,
	type EntryId,
	hook,
	LiveDoc,
	section,
	ToolTask,
	type Tx,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import {
	type KnownSettings,
	type OpenHarness,
	SessionHarness,
	type SessionObjects,
	SessionSettings,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { messages } from "./messages.ts";
import { overviewPlugin } from "./plugin.ts";
import { SideChats } from "./side-chats.ts";

/** What owns a side chat's conversation: a background task of the conversation it was asked in, done at once. */
const Anchor = defineTask<null, { phase: "done" }, null>({
	name: overviewPlugin.id("side-chat"),
	version: 1,
	initial: () => ({ phase: "done" }),
	phases: {
		done: (_task, runtime, context) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), context),
	},
	abort: (_task, runtime, context) =>
		runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});

/**
 * Whether a conversation is a side chat: what its agent is told so by. `opening` stands from its first commit until its
 * tools are checked, and for good where the check fails or is cut off.
 */
const SideChatDoc = defineDoc<{ side: boolean; opening?: true }>({
	kind: overviewPlugin.id("side-chat"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ side: false }),
	checkpointWhen: () => true,
});

/**
 * What a side chat's agent is told. Pi tells every conversation a task owns that its final answer is a report, which is
 * so for a message of another agent only: Pi carries the answer to such a message back to its sender.
 */
const SIDE_CHAT_TEXT =
	"This conversation is a side chat. A person opened it beside another conversation of this session, to ask about it " +
	"without disturbing it, and it starts from what was said there. When a person writes here, answer that person, " +
	"here: no agent gets that answer. When the main agent or another agent writes here, your final answer to that " +
	"message is reported to that agent. Message an agent yourself only if the person asks you to.";

/** What a call in a side chat still opening answers its agent. */
const OPENING_TEXT =
	"This side chat's tools are not checked yet, so none runs here. Try again once; if the answer is the same, the side " +
	"chat could not be opened: ask the person to open another one.";

/**
 * What every conversation of the session gets: the anchors' task, the section a side chat alone shows, and the gate
 * that runs no tool in one still opening. (It is listed before its tools can be checked, so someone may write there.)
 */
export const SIDE_CHATS = defineExtension({
	name: overviewPlugin.id("side-chats"),
	tasks: [Anchor],
	sections: [
		section("side-chat", async ({ read, conversationId }, context) =>
			(await read.snapshot(SideChatDoc, conversationId, context))?.side === true ? SIDE_CHAT_TEXT : undefined,
		),
	],
	hooks: [
		hook(ToolTask, {
			// For a script's calls too. A read that fails blocks the call, as any throw here.
			beforeTool: async (_call, api, context) =>
				(await api.snapshot(SideChatDoc, api.conversationId, context))?.opening === true
					? { block: OPENING_TEXT }
					: undefined,
		}),
	],
});

/** How many names are tried when another registration takes one first. */
const NAME_TRIES = 5;

/** Serves `SideChats` on the session's worker. */
export function serveSideChats(host: FacetHost<PiRoamPrincipal>): void {
	// One at a time, so two asked at once see each other's names.
	const oneByOne = queue();
	host.serve(
		SideChats,
		(_params, _principal, { granted }, self) => {
			const harness = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			const runtime = self.registry(WorkerRuntime);
			return {
				open: async ({ conversation, name }, ctx) => {
					// A side chat is written to at once, so Configure alone doesn't open one; and only a person's page asks.
					if (ctx.principal?.kind !== "person" || !granted.has("send"))
						throw forbidden(
							"overview: opening a side chat needs a person with Send and Configure on the session's agents",
						);
					return oneByOne(async () => {
						const open = (await until(harness, (value) => value !== undefined, ctx))!;
						await open.ready(ctx);
						const known = await knownSettings(settings, ctx);
						const source = known.conversations.get(conversation);
						if (conversation !== known.main && source?.name === undefined)
							throw invalid("args", `overview: the session has no conversation ${conversation}`);
						const agent = open.objects === undefined ? undefined : withTicks(open.objects.agent, "spawn");
						if (agent === undefined)
							throw forbidden("overview: the session's agents may not start another conversation");
						const { fork, at, model } = await forked(open, conversationId(conversation), ctx);
						const key = conversationKey(fork);
						// Said to the settings too, which the harness makes the fork's agent match from now on.
						const chosen = {
							conversation: key,
							...(at === undefined ? {} : { forkedAt: at }),
							...(model === undefined ? {} : { model }),
							...(source?.tools === undefined ? {} : { tools: source.tools }),
						};
						const names = freeNames(name, known);
						for (let tried = 1; ; tried += 1) {
							const free = names.next().value;
							try {
								// Never cut off half-way by the page going: from here on it is a side chat, to check or to put away.
								await runtime.value.host.root(
									(as) => agent.addAgent({ ...chosen, name: free }, as),
									BACKGROUND_CONTEXT,
								);
								break;
							} catch (error) {
								// Its name may have been taken since the settings were read; anything else fails again and is said.
								if (tried === NAME_TRIES || !isChordError(error, "invalid")) throw error;
							}
						}
						try {
							// Its choices are applied before the person can write to it, and the next side chat sees its name.
							await until(settings, (now) => now?.known === true && now.conversations.has(key), ctx);
							await open.ready(ctx);
							if (await hasMoreTools(open, fork, conversationId(conversation), ctx)) {
								const message = messages.message("sideChatTools");
								throw forbidden("overview: the side chat would have tools its source does not have now", {
									message,
								});
							}
							await open.durable.commit(async (tx) => {
								delete (await tx.doc(SideChatDoc, fork)).opening;
							}, ctx);
						} catch (error) {
							await putAway(open.objects, key, runtime.value.host);
							throw error;
						}
						return { conversation: key };
					});
				},
			};
		},
		{ admit: admitBySessionAccess(SideChats) },
	);
}

/** The session's settings, once known. */
async function knownSettings(
	settings: RegistryValue<SessionSettings | undefined | null>,
	context: Context,
): Promise<KnownSettings> {
	const known = await until(settings, (value) => value !== undefined, context);
	if (known?.known !== true) throw invalid("args", "overview: this worker has no session's settings");
	return known;
}

/**
 * Forks conversation `source` where its last completed turn ended, idle, and answers the fork, that entry and the model
 * it runs on. Durable gives a fork the agent of that entry; this one gets its source's agent as it is now (its model,
 * thinking level, tools, extensions, compaction and instructions), in the same commit.
 */
async function forked({ durable }: OpenHarness, source: ConversationId, context: Context) {
	return durable.commit(async (tx) => {
		if ((await tx.conversation(source)) === undefined)
			throw invalid("args", `overview: conversation ${conversationKey(source)} is gone`);
		const at = await lastCompleted(tx, source);
		// JSON by its kind; copied out of the document's draft.
		const agent = JSON.parse(JSON.stringify(await tx.doc(AgentDoc, source))) as AgentState;
		const anchor = await tx.createTask(Anchor, null, {
			ownership: { kind: "conversation" },
			conversationId: source,
			background: true,
		});
		const ownership = { ownership: { kind: "task", taskId: anchor } } as const;
		const fork =
			at === undefined ? await tx.createConversation(ownership) : await tx.forkConversation(source, at, ownership);
		const own = await tx.doc(AgentDoc, fork.id);
		for (const field of Object.keys(own) as (keyof AgentState)[]) delete own[field];
		Object.assign(own, agent);
		Object.assign(await tx.doc(SideChatDoc, fork.id), { side: true, opening: true });
		return { fork: fork.id, at, model: choiceOf(agent) };
	}, context);
}

/** The model an agent runs on, as the session's settings name it (a provider is registered under its thing's id). */
function choiceOf({ model, thinkingLevel }: AgentState): ModelChoice | undefined {
	if (model === undefined) return undefined;
	return { provider: model.provider as ProviderId, model: model.modelId as ModelId, thinking: thinkingLevel ?? "off" };
}

/**
 * Whether `fork` can call a tool its `source` can't now. The settings say a subagent's tools, and the harness makes the
 * filter of both from them; what else narrows an agent (a plugin, in Durable itself) they don't know.
 */
async function hasMoreTools(
	{ durable }: OpenHarness,
	fork: ConversationId,
	source: ConversationId,
	context: Context,
): Promise<boolean> {
	const tools = async (id: ConversationId) => {
		const agent = await (await durable.conversation(id, context))!.agent(context);
		return new Set([...agent.tools, ...agent.callable, ...agent.deferred].map(({ name }) => name));
	};
	// The source last: a tool installed meanwhile is then no difference.
	const has = await tools(fork);
	const may = await tools(source);
	return [...has].some((name) => !may.has(name));
}

/**
 * Puts a registered side chat away that isn't opened after all, as the session's agents, whatever became of the page
 * that asked. Its tools go first: a person can restore an archived one, which then has no more than Pi gives every
 * subagent, and runs none of them (`opening` stands). (What the harness makes of the settings can be read only once they are registered.) A step that fails is
 * reported, and the other still taken: the call is refused either way.
 */
async function putAway(
	objects: SessionObjects | undefined,
	conversation: ConversationKey,
	host: Host<PiRoamPrincipal>,
): Promise<void> {
	const agent = objects?.agent;
	const steps: ((as: Ctx<PiRoamPrincipal>) => Promise<unknown> | undefined)[] = [
		(as) => agent && withTicks(agent, "spawn")?.setTools({ conversation, tools: [] }, as),
		(as) => agent && withTicks(agent, "archive")?.archiveAgent({ conversation, archived: true }, as),
	];
	for (const step of steps)
		try {
			await host.root(async (as) => step(as), BACKGROUND_CONTEXT);
		} catch (error) {
			reportError("overview: putting a side chat away", error, BACKGROUND_CONTEXT);
		}
}

/**
 * The entry a fork of `source` starts at: its newest; while it works, the newest before its turn under way, or that
 * turn's end where it answered already and only tasks after its answer run. None in its first turn.
 */
export async function lastCompleted(tx: Tx, source: ConversationId): Promise<EntryId | undefined> {
	const run = (await tx.doc(LiveDoc, source)).run;
	if (run === undefined) return tx.latestEntryId(source);
	if (run.afterRun?.summary !== undefined) return run.afterRun.summary.last;
	if (run.first === undefined) return undefined;
	const before = { conversationId: source, maxEntryId: (run.first - 1) as EntryId };
	return (await tx.scanEntries(before, 1)).items[0]?.id;
}

/** `name`, then `name 2`, `name 3`, …: those no subagent of the session holds that isn't archived. */
function* freeNames(name: string, { conversations }: KnownSettings): Generator<string, never> {
	const taken = new Set([...conversations.values()].flatMap((own) => (own.archived === true ? [] : [own.name])));
	for (let number = 1; ; number += 1) {
		const free = number === 1 ? name : `${name} ${number}`;
		if (free !== "main" && !taken.has(free)) yield free;
	}
}

/** Runs what it is given one after another, whether the one before failed or not. */
function queue(): <T>(work: () => Promise<T>) => Promise<T> {
	let last: Promise<unknown> = Promise.resolve();
	return (work) => {
		const next = last.then(work);
		last = next.catch(() => {});
		return next;
	};
}
