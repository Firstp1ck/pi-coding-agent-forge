// A session's entries for a fork, on its worker: read out of one session, written into another. The server's alone.

import { allow, constant, deny, type FacetHost, invalid, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { AssistantEntry, type EntryDraft, type EntryId } from "@earendil-works/pi-roam/v1/worker";
import { messages } from "./messages.ts";
import { type CopiedEntry, History } from "./own.ts";
import { entryIn, opened, registriesOf } from "./session.ts";

/** How many entries a page has at most, and about how much text: an entry can hold megabytes of pictures. */
const PAGE_ENTRIES = 100;
const PAGE_SIZE = 4_000_000;

/** Serves `History` on the session's worker. */
export function serveHistory(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		History,
		(_params, _principal, _admitted, self) => {
			const registries = registriesOf(self);
			return {
				read: async ({ conversation, entry, after }, ctx) => {
					const { open, main } = await opened(registries, ctx);
					return open.durable.commit(async (tx) => {
						const answer = conversationId(conversation) === main ? await entryIn(tx, main, entry) : undefined;
						// An answer that calls tools is a step: a fork there would wait for results that never come.
						const calls = answer?.model?.some(
							({ content }) => Array.isArray(content) && content.some((part) => part.type === "toolCall"),
						);
						if (!AssistantEntry.is(answer) || calls === true)
							throw invalid("args", `message-actions: entry ${entry} is no finished answer`, { message: messages.message("notAnswer") });
						const range = {
							conversationId: main,
							order: "ascending",
							maxEntryId: entry,
							...(after === undefined ? {} : { minEntryId: (after + 1) as EntryId }),
						} as const;
						const { items } = await tx.scanEntries(range, PAGE_ENTRIES);
						let size = 0;
						const fits = items.findIndex((item) => (size += JSON.stringify(item).length) > PAGE_SIZE);
						return { entries: fits < 0 ? [...items] : items.slice(0, Math.max(1, fits)) };
					}, ctx);
				},
				append: async ({ after, entries }, ctx) => {
					const { open, main } = await opened(registries, ctx);
					return open.durable.commit(async (tx) => {
						if (((await tx.latestEntryId(main)) ?? null) !== after)
							throw invalid("args", "message-actions: the new session was written to while its history was copied");
						const ids: EntryId[] = [];
						for (const entry of entries) ids.push((await tx.appendEntry(main, draftOf(entry))).id);
						return ids;
					}, ctx);
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("message-actions: the server alone copies a session's history")),
		},
	);
}

/** Durable's own shape: the entry was read from another session's store (`read`), through the server. */
const draftOf = (entry: CopiedEntry) => entry as unknown as EntryDraft;
