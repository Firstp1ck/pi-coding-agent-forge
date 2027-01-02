// The message to edit on its way into the composer. The rewind moves the session to another conversation, whose
// composer is a new one: it takes the message once it shows, also when the old one, or the whole page, is gone before
// the call answered.

import { Composer, type ComposerActions, type ComposerChip, type ComposerValue } from "@earendil-works/elanor-react";
import type { JsonValue } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { plugin, type SlotHandle, type StoredSlotValue } from "@earendil-works/pi-roam/v1/web";
import type { MentionChip } from "@earendil-works/pi-roam/v1/web/mentions";
import type { EntryId } from "@earendil-works/pi-roam/v1/worker";
import type { Look } from "./own.ts";
import { messageActionsPlugin } from "./plugin.ts";

export type Draft = ComposerValue<ComposerChip>;

/** A message's words with its mentions as chips again, each where its words stand. */
export function draftOf({ said, mentions }: Pick<Look, "said" | "mentions">): Draft {
	const parts: (string | ComposerChip)[] = [];
	let from = 0;
	for (const { type, subject, label, at, end } of mentions) {
		if (at < from || said.slice(at, end) !== `@${label}`) continue;
		if (at > from) parts.push(said.slice(from, at));
		// The subject was sent as JSON and checked then; the draft checks it again before it draws the chip.
		const chip: MentionChip = { kind: "mention", id: crypto.randomUUID(), label, type, subject: subject as JsonValue };
		parts.push(chip);
		from = end;
	}
	if (from < said.length) parts.push(said.slice(from));
	return parts;
}

/** `message`, then what the composer held already. */
export const before = (message: Draft, draft: Draft): Draft =>
	draft.some((part) => typeof part !== "string" || part.trim() !== "") ? [...message, "\n\n", ...draft] : message;

/** Whether a file of the draft is still uploading: its chip can't move to another composer. */
export const isUploading = (draft: Draft): boolean =>
	draft.some((part) => Composer.isChip(part) && (part as { readonly kind?: string }).kind === "upload");

/** A draft for the conversation a session goes on in after `left`, whose newest entry was `last` when it was asked. */
export type Handed = { readonly left: ConversationKey; readonly last: EntryId; readonly draft: Draft };

/** Each session's draft on its way. Stored before the rewind is asked for: it can happen after the page has gone. */
export const HandedDraft = plugin(messageActionsPlugin.name).pageSlot<StoredSlotValue>("handed-draft", {
	initial: null,
	stored: { version: 1, parse: (value) => (isHanded(value) ? (value as StoredSlotValue) : undefined), evict: "last" },
});
type Slot = SlotHandle<StoredSlotValue>;

/** A record of browser storage is anything; what a chip names is checked again by the composer that draws it. */
function isHanded(value: unknown): boolean {
	const { left, last, draft } = (value ?? {}) as Partial<Record<keyof Handed, unknown>>;
	const isPart = (part: unknown) => {
		const { kind, id, label } = (part ?? {}) as Partial<MentionChip>;
		return typeof part === "string" || [kind, id, label].every((text) => typeof text === "string");
	};
	return typeof left === "string" && typeof last === "number" && Array.isArray(draft) && draft.every(isPart);
}

/** Written by `hand` or checked by `isHanded`. */
const handedIn = (slot: Slot) => slot.read() as unknown as Handed | null;

/** Keeps `handed`; answers how to take it back. */
export function hand(slot: Slot, handed: Handed): () => void {
	slot.set(handed as unknown as StoredSlotValue);
	return () => {
		if (handedIn(slot) === handed) slot.remove();
	};
}

/** Puts the draft kept for a session into the composer of its main conversation `conversation`; whether there was one. */
export function take(slot: Slot, conversation: ConversationKey, actions: ComposerActions<ComposerChip>): boolean {
	const handed = handedIn(slot);
	if (handed === null || handed.left === conversation || !actions.insert(handed.draft)) return false;
	slot.remove();
	return true;
}

/** Drops the draft once `conversation` has an entry newer than it was asked at: that rewind was refused. */
export function dropRefused(slot: Slot, conversation: ConversationKey, entries: readonly EntryId[]): void {
	const handed = handedIn(slot);
	if (handed?.left === conversation && entries.some((entry) => entry > handed.last)) slot.remove();
}
