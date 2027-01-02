// Follows one conversation's prompts in Durable: its history read once, then each commit as it is stored.

import type { Context, FollowAttachment, FollowObserver } from "@earendil-works/pi-roam/v1";
import type { ConversationId, EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import type { Prompt } from "./own.ts";
import { fold, NOTHING } from "./prompts.ts";

/** How many entries a page of the history has: one entry can hold megabytes of a tool's output. */
const PAGE_ENTRIES = 50;

/** The prompts of conversation `id`, for `observer`; none for an id the session has no conversation of. */
export async function followPrompts(
	durable: Pick<OpenHarness["durable"], "conversation" | "observeCommits">,
	id: ConversationId,
	observer: FollowObserver<unknown>,
	context: Context,
): Promise<FollowAttachment<Prompt[]>> {
	const conversation = await durable.conversation(id, context);
	if (conversation === undefined) return { value: [], detach: () => {} };
	let folded = NOTHING;
	// What is stored while the history is read: part of it may be in the pages too.
	let kept: EntryRecord[] | undefined = [];
	const observation = durable.observeCommits({
		advance: ({ changes }, at) => {
			const entries = changes
				.flatMap((change) => (change.type === "entry" && change.value.conversationId === id ? [change.value] : []))
				// Durable leaves the order of one commit's entries open.
				.sort((a, b) => a.id - b.id);
			if (kept !== undefined) {
				kept.push(...entries);
				return;
			}
			const before = folded.prompts;
			folded = entries.reduce(fold, folded);
			const value = folded.prompts;
			if (value === before) return;
			// Told as the tail that changed: a prompt or an answer only ever changes the list's end.
			const same = value.findIndex((prompt, index) => prompt !== before[index]);
			const splice = ["p", [], same, before.length - same, value.slice(same)] as const;
			observer.advance({ kind: "value", value, ops: [splice], retired: false }, at);
		},
		end: (end) => observer.end(end),
	});
	try {
		let last = 0;
		let cursor: Parameters<typeof conversation.entries>[2];
		do {
			context.abortSignal?.throwIfAborted();
			// Includes what a fork inherits from the conversation it was made from.
			const page = await conversation.entries({ order: "ascending" }, PAGE_ENTRIES, cursor, context);
			folded = page.items.reduce(fold, folded);
			last = page.items.at(-1)?.id ?? last;
			cursor = page.next;
		} while (cursor !== undefined);
		context.abortSignal?.throwIfAborted();
		folded = kept.filter((entry) => entry.id > last).reduce(fold, folded);
		kept = undefined;
	} catch (error) {
		// Nobody else can: the follow gets its detach only with the value.
		observation.detach();
		throw error;
	}
	return { value: folded.prompts, detach: () => observation.detach() };
}
