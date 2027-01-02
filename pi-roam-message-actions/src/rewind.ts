// "Edit from here" on the session's worker. Entries are never changed or removed: the session goes on in a fork of its
// main conversation that ends before the message, which becomes the main one (Pi's own rule for an edit and resend:
// "Who is main" in its target-api). What came after stays in the store, in the conversation that was main before.

import {
	BACKGROUND_CONTEXT,
	type Context,
	type FacetHost,
	forbidden,
	invalid,
	type PersonId,
	type PiRoamPrincipal,
	reportError,
	until,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { conversationId, conversationKey, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { ChatEntry } from "@earendil-works/pi-roam/v1/sessions";
import {
	AgentDoc,
	type AgentState,
	admitBySessionAccess,
	type ConversationId,
	defineDoc,
	type EntryId,
	type EntryRecord,
	InboxDoc,
	LiveDoc,
	type Tx,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { checkFiles, type Place, revertFiles } from "./files.ts";
import { messages } from "./messages.ts";
import { type NoFiles, Rewind, type Target } from "./own.ts";
import { messageActionsPlugin } from "./plugin.ts";
import { said } from "./said.ts";
import { entryBefore, entryIn, opened, registriesOf } from "./session.ts";

/** The rewind that made a conversation, by the id its caller gave it: a page whose call never answered finds it by that. */
const MadeByDoc = defineDoc<{ id: string | null }>({
	kind: messageActionsPlugin.id("made-by"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ id: null }),
	checkpointWhen: () => true,
});

/** Serves `Rewind` on the session's worker. */
export function serveRewind(host: FacetHost<PiRoamPrincipal>): void {
	let turn: Promise<unknown> = Promise.resolve();
	host.serve(
		Rewind,
		({ session }, _principal, { granted }, self) => {
			const registries = registriesOf(self);
			const runtime = self.registry(WorkerRuntime);
			const person = (principal: PiRoamPrincipal | undefined): PersonId => {
				if (principal?.kind !== "person" || !granted.has("send"))
					throw forbidden("message-actions: editing a message needs a person with Send and Configure on the session's agents");
				return principal.person;
			};
			/** The session, for a target in its main conversation. */
			const at = async ({ conversation }: Pick<Target, "conversation">, context: Context) => {
				const now = await opened(registries, context);
				if (conversationId(conversation) !== now.main) throw refusal("notYours");
				return { ...now, place: { open: now.open, session, conversation } satisfies Place };
			};
			return {
				look: async (target, ctx) => {
					const who = person(ctx.principal);
					const { open, main } = await at(target, ctx);
					return open.durable.commit(async (tx) => {
						await assertIdle(tx, main);
						const entry = await own(tx, main, target.entry, who);
						return { ...said(entry), last: (await tx.latestEntryId(main))! };
					}, ctx);
				},
				files: async (target, ctx) => {
					const who = person(ctx.principal);
					const { open, main, place } = await at(target, ctx);
					await open.durable.commit((tx) => own(tx, main, target.entry, who), ctx);
					if (await isWorking(open, ctx)) return { kind: "none", why: "working" };
					return checkFiles(place, target.entry, ctx);
				},
				rewind: (target, ctx) => {
					const who = person(ctx.principal);
					// One at a time, and never cut off half-way by the page that asked going away.
					const next = turn.then(async () => {
						const { open, known, main, place } = await at(target, ctx);
						const agent = open.objects === undefined ? undefined : withTicks(open.objects.agent, "configure");
						if (agent === undefined) throw forbidden("message-actions: the session's agents may not change its main conversation");
						const check = async (tx: Tx) => {
							await assertIdle(tx, main);
							if ((await tx.latestEntryId(main)) !== target.last) throw refusal("moved");
							return own(tx, main, target.entry, who);
						};
						await open.durable.commit(check, ctx);
						if (target.files !== undefined && (await isWorking(open, ctx))) throw refusal("working");
						const kept = BACKGROUND_CONTEXT;
						const reverted = target.files === undefined ? undefined : await revertFiles(place, target.entry, target.files, kept);
						if (typeof reverted === "string") throw refusal(reverted);
						try {
							const fork = await open.durable.commit(async (tx) => {
								await check(tx);
								const fork = await forkBefore(tx, main, target.entry);
								(await tx.doc(MadeByDoc, fork)).id = target.id;
								return fork;
							}, kept);
							const conversation = conversationKey(fork);
							await runtime.value.host.root(async (as) => {
								await agent.setMain({ conversation }, as);
							}, kept);
							const compaction = known.conversations.get(known.main)?.compaction;
							if (compaction !== undefined && compaction !== null)
								await runtime.value.host.root((as) => agent.setCompaction({ conversation, compaction: compaction as never }, as), kept);
							await until(registries.settings, (now) => now?.known === true && now.main === conversation, kept);
							return { conversation };
						} catch (error) {
							// Still the old conversation: its files too.
							const now = registries.settings.value;
							if (reverted !== undefined && now?.known === true && now.main === known.main)
								await reverted.undo(kept).catch((failed) => reportError("message-actions: putting the files back", failed, kept));
							throw error;
						}
					});
					turn = next.catch(() => {});
					return next;
				},
				madeBy: async (target, ctx) => {
					const { open, main } = await at(target, ctx);
					return open.durable.commit(async (tx) => ({ id: (await tx.doc(MadeByDoc, main)).id }), ctx);
				},
			};
		},
		{ admit: admitBySessionAccess(Rewind) },
	);
}

/** A refusal in the reader's words. */
function refusal(why: "busy" | "queued" | "moved" | "notYours" | NoFiles) {
	return invalid("args", `message-actions: ${why}`, { message: messages.message(why) });
}

/** Refuses while the agent works, or messages wait for it: they would be left behind. */
async function assertIdle(tx: Tx, conversation: ConversationId): Promise<void> {
	const live = await tx.doc(LiveDoc, conversation);
	if (live.run !== undefined || live.compactions !== undefined) throw refusal("busy");
	if (((await tx.doc(InboxDoc, conversation)).items ?? []).length > 0) throw refusal("queued");
}

/** How long a run that just ended may take to leave Durable's list of what runs, in milliseconds. */
const SETTLES = 1_500;

/** Whether anything of the session runs that may write files: a subagent, or a task of a plugin. */
async function isWorking({ active }: OpenHarness, context: Context): Promise<boolean> {
	try {
		return await until(active, (now) => !now, withAbortSignal(AbortSignal.timeout(SETTLES), context));
	} catch (error) {
		if (context.abortSignal?.aborted === true) throw error;
		return true;
	}
}

/** Entry `id` of `conversation`: a message `person` wrote there, to the agent or (chat mode) to the people. */
async function own(tx: Tx, conversation: ConversationId, id: EntryId, person: PersonId): Promise<EntryRecord> {
	const entry = await entryIn(tx, conversation, id);
	const author = ChatEntry.is(entry) ? entry.data.author : inputAuthor(entry);
	if (entry === undefined || author?.kind !== "person" || author.person !== person) throw refusal("notYours");
	return entry;
}

/**
 * A top-level conversation with what `source` holds before `entry`, idle, its agent as it is now (a fork has the one of
 * its entry: the model chosen since would be gone).
 */
async function forkBefore(tx: Tx, source: ConversationId, entry: EntryId): Promise<ConversationId> {
	const before = await entryBefore(tx, source, entry);
	// JSON by its kind; copied out of the document's draft.
	const agent = JSON.parse(JSON.stringify(await tx.doc(AgentDoc, source))) as AgentState;
	const ownership = { ownership: { kind: "ownerless" } } as const;
	const fork = before === undefined ? await tx.createConversation(ownership) : await tx.forkConversation(source, before, ownership);
	const own = await tx.doc(AgentDoc, fork.id);
	for (const field of Object.keys(own) as (keyof AgentState)[]) delete own[field];
	Object.assign(own, agent);
	return fork.id;
}
