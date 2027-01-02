// A session's worker: it tells the server which inputs the session accepted, and settles the session when it is idle.
//
// The session's own store is the one source. An input is there, in order, before its sender is answered, whoever sent it:
// a person, another agent or server code, with a page open or not. The commits only wake the report; what it says is read
// from the store from where the server knows it, so a restart, a crash or a lost answer repeats a read and loses nothing.

import {
	type Context,
	contribute,
	defineFacet,
	deny,
	allow,
	constant,
	invalid,
	type PersonId,
	type Reference,
	reportError,
	type SessionId,
	SessionRequests,
	until,
} from "@earendil-works/pi-roam/v1";
import { type InputAuthor, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import {
	admitBySessionAccess,
	type ConversationId,
	type EntryId,
	InboxDoc,
	LiveDoc,
	type Tx,
	WorkerBusy,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { messages } from "./messages.ts";
import { threadSidebar } from "./plugin.ts";
import { keepReporting, Wake } from "./reporting.ts";
import { InputCheck, InputFeed, Settling } from "./settlement.ts";

const PAGE = 100;
const RETRY_MS = [500, 2_000, 10_000, 30_000];

/** The submissions of placed inputs by their entries. An input keeps its submission's place however long it waited. */
type Placed = Map<number, number>;

export default defineFacet((host) => {
	const placed: Placed = new Map();
	contribute(host, threadSidebar.id("inputs"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		const harness = self.registry(SessionHarness);
		// The worker stays up until what it accepted is reported.
		const busy = self.writable(0);
		self.contribute(WorkerBusy, busy);
		self.onLive(async (ctx) => {
			const feed = runtime.value.host.hold(InputFeed, {}, ctx);
			const wake = new Wake();
			let detach: (() => void) | undefined;
			const attach = (open: OpenHarness | undefined) => {
				detach?.();
				const observed = open?.durable.observeCommits({
					advance: ({ changes }) => {
						for (const change of changes)
							if (change.type === "submission" && change.value.type === "input" && change.value.status === "placed") placed.set(change.value.entry, change.value.id);
						if (changes.some(isAccepted)) wake.wake();
					},
					end: () => {},
				});
				detach = () => observed?.detach();
				wake.wake();
			};
			const usable = () => (harness.value?.closing === false ? harness.value : undefined);
			const opened = await harness.watch(ctx);
			const connected = await feed.state.watch(ctx);
			opened.start(async () => attach(harness.value));
			connected.start(async (call) => {
				if (call.kind === "value" && call.value.kind === "live") wake.wake();
			});
			attach(harness.value);
			try {
				await keepReporting(
					wake,
					{
						state: () => (usable() === undefined ? "nothing" : feed.state.value.kind === "live" ? "ready" : "apart"),
						report: async (context) => {
							const open = usable();
							if (open !== undefined) await report(open, feed, placed, context);
						},
						busy: (value) => busy.set(value ? 1 : 0),
						failed: (error) => reportError("thread-sidebar: the session's inputs weren't reported yet", error, ctx),
						retryMs: RETRY_MS,
					},
					ctx,
				);
			} finally {
				detach?.();
				await Promise.all([opened.stop(), connected.stop()]);
			}
		});
	});

	host.serve(
		InputCheck,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const feed = self.get(InputFeed, {});
			return {
				check: async (ctx) => {
					await report(await working(harness, ctx), feed, placed, ctx);
					return null;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("thread-sidebar: the server's")),
		},
	);

	host.serve(
		Settling,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const feed = self.get(InputFeed, {});
			const requests = self.get(SessionRequests, { session: self.registry(WorkerRuntime).value.session });
			const refuse = (why: "stillWorking" | "waitsForAnswer" | "newInput") =>
				invalid("args", `thread-sidebar: not settled: ${why}`, { message: messages.message(why) });
			return {
				settle: async (ctx) => {
					const open = await working(harness, ctx);
					const before = await look(open, ctx);
					if (before.busy) throw refuse("stillWorking");
					// Only a run raises a request. Any run between the two looks left entries, which the second one sees.
					if ((await requests.page({ closed: false, limit: 1 }, ctx)).rows.length > 0) throw refuse("waitsForAnswer");
					const now = await look(open, ctx);
					if (now.busy) throw refuse("stillWorking");
					// An input from here on is after `through`: reported before this lands it refuses it, after it it reopens.
					if (now.through !== before.through || !(await feed.settle({ through: now.through }, ctx))) throw refuse("newInput");
					return null;
				},
			};
		},
		{ admit: admitBySessionAccess(Settling) },
	);
});

type Change = Parameters<Parameters<OpenHarness["durable"]["observeCommits"]>[0]["advance"]>[0]["changes"][number];

/** Whether a commit's change is an input the session took, waiting for its turn or placed. */
function isAccepted(change: Change): boolean {
	return (
		change.type === "submission" &&
		change.value.type === "input" &&
		(change.value.status === "queued" || change.value.status === "placed")
	);
}

/** The session's harness, ready; refused once the session's work ended. */
async function working(harness: Parameters<typeof until<OpenHarness | undefined>>[0], context: Context): Promise<OpenHarness> {
	const open = await until(harness, (value) => value !== undefined, context);
	if (open === undefined || open.closing) throw invalid("args", "thread-sidebar: this session's work ended");
	await open.ready(context);
	return open;
}

/** Tells the server the newest message and input after the place it knows. Safe to repeat. */
async function report(
	open: OpenHarness,
	feed: Pick<Reference<typeof InputFeed>, "known" | "report">,
	placed: Placed,
	context: Context,
): Promise<void> {
	const known = await feed.known({}, context);
	const { input, message, read, writers } = await newestInput(open, known, placed, context);
	if (input > known || read > known)
		await feed.report({ input, read, message, persons: [...writers.persons], agents: [...writers.agents] }, context);
	for (const entry of placed.keys()) if (entry <= read) placed.delete(entry);
}

async function* conversations(tx: Tx): AsyncGenerator<ConversationId> {
	let cursor: Parameters<Tx["scanConversations"]>[2];
	do {
		const page = await tx.scanConversations({}, PAGE, cursor);
		for (const { id } of page.items) yield id;
		cursor = page.next;
	} while (cursor !== undefined);
}

const UNDONE = ["pending", "running", "waiting", "sleeping", "completing"] as const;

/**
 * In one commit: whether anything of the session is under way (a run or a queued input of any conversation, a task that
 * runs, waits for an approval or sleeps until a time), and the newest place of its order.
 */
function look(open: OpenHarness, context: Context): Promise<{ readonly busy: boolean; readonly through: number }> {
	return open.durable.commit(async (tx) => {
		let through = 0;
		let busy = false;
		for await (const id of conversations(tx)) {
			through = Math.max(through, (await tx.latestEntryId(id)) ?? 0);
			if ((await tx.doc(LiveDoc, id)).run !== undefined) busy = true;
			if ((await tx.doc(InboxDoc, id)).items.some((item) => item.mode !== "write")) busy = true;
		}
		for (const status of UNDONE) if (!busy && (await tx.scanTasks({ status }, 1)).items.length > 0) busy = true;
		return { busy, through };
	}, context);
}

/** The newest places after a known one, 0 where there is none: of any input, of a message, and of all that was read. */
type Newest = { readonly input: number; readonly message: number; readonly read: number };

/** Who sent messages: persons, and other sessions' agents by their session. */
type WrittenBy = { readonly persons: Set<PersonId>; readonly agents: Set<SessionId> };

function note(writers: WrittenBy, author: InputAuthor | undefined): void {
	if (author?.kind === "person") writers.persons.add(author.person);
	if (author?.kind === "agent") writers.agents.add(author.session);
}

/** Whether an input comes from outside the session, not from one of its own agents. */
function isMessage(author: InputAuthor | undefined): boolean {
	return author?.kind === "person" || author?.kind === "agent" || author?.kind === "plugin";
}

/** In one commit: the newest input and message after `known`, placed or queued, and who wrote the messages since. */
function newestInput(
	open: OpenHarness,
	known: number,
	placed: Placed,
	context: Context,
): Promise<Newest & { readonly writers: WrittenBy }> {
	return open.durable.commit(async (tx) => {
		let input = 0;
		let message = 0;
		let read = known;
		const writers: WrittenBy = { persons: new Set(), agents: new Set() };
		for await (const conversationId of conversations(tx)) {
			for (const item of (await tx.doc(InboxDoc, conversationId)).items) {
				if (item.mode === "write") continue;
				input = Math.max(input, item.id);
				const author = inputAuthor(item.entry);
				note(writers, author);
				if (isMessage(author)) message = Math.max(message, item.id);
			}
			const latest = (await tx.latestEntryId(conversationId)) ?? 0;
			if (latest <= known) continue;
			read = Math.max(read, latest);
			const newest = await newestPlaced(tx, conversationId, known, placed, writers);
			input = Math.max(input, newest.input);
			message = Math.max(message, newest.message);
		}
		return { input, message, read, writers };
	}, context);
}

/**
 * The newest input entry of a conversation after `known`, whatever kind its sender gave it, and its newest message. Adds
 * who wrote the messages to `writers`.
 */
async function newestPlaced(
	tx: Tx,
	conversationId: ConversationId,
	known: number,
	placed: Placed,
	writers: WrittenBy,
): Promise<Omit<Newest, "read">> {
	let input = 0;
	let message = 0;
	// Durable's ids are its counter's numbers; the one after a known place is a bound, no entry's name.
	const minEntryId = (known + 1) as EntryId;
	let cursor: Parameters<Tx["scanEntries"]>[2];
	do {
		const page = await tx.scanEntries({ conversationId, minEntryId, order: "descending" }, PAGE, cursor);
		for (const entry of page.items) {
			// Everything from here on was submitted before the newest message found. It is read on for its writers, but not
			// through the whole past of a session looked at for the first time.
			if (known === 0 && entry.id <= message) return { input, message };
			const author = inputAuthor(entry);
			if (author === undefined) continue;
			input = Math.max(input, entry.id);
			note(writers, author);
			if (isMessage(author)) message = Math.max(message, placed.get(entry.id) ?? entry.id);
		}
		cursor = page.next;
	} while (cursor !== undefined);
	return { input, message };
}
