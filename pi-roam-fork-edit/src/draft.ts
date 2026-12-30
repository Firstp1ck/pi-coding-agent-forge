// The message to edit on its way into the composer. The rewind moves the session to another conversation, whose
// composer is a new one: it takes the message once it shows, also when the old one is gone before the call answered.

import { Composer, type ComposerActions, type ComposerChip, type ComposerValue } from "@earendil-works/elanor-react";
import type { JsonValue, SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { MentionChip } from "@earendil-works/pi-roam/v1/web/mentions";
import type { Look } from "./own.ts";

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

const waiting = new Map<SessionId, { readonly left: ConversationKey; readonly draft: Draft }>();

/** Keeps `draft` for the conversation `session` goes on in after `left`; answers how to take it back. */
export function hand(session: SessionId, left: ConversationKey, draft: Draft): () => void {
	const handed = { left, draft };
	waiting.set(session, handed);
	return () => {
		if (waiting.get(session) === handed) waiting.delete(session);
	};
}

/** Puts the draft kept for `session` into the composer of its main conversation `conversation`; whether there was one. */
export function take(session: SessionId, conversation: ConversationKey, actions: ComposerActions<ComposerChip>): boolean {
	const handed = waiting.get(session);
	if (handed === undefined || handed.left === conversation || !actions.insert(handed.draft)) return false;
	waiting.delete(session);
	return true;
}
