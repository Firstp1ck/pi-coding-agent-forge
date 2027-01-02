// The message to edit on its way into the composer. The rewind moves the session to another conversation, whose
// composer is a new one: it takes the message once it shows, also when the old one, or the whole page, is gone before
// the call answered.

import { Composer, type ComposerActions, type ComposerChip, type ComposerValue } from "@earendil-works/elanor-react";
import type { JsonValue, PersonId, SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { MentionChip } from "@earendil-works/pi-roam/v1/web/mentions";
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

/** A draft for the conversation that the rewind `id` makes as it leaves `left`. */
export type Handed = { readonly id: string; readonly left: ConversationKey; readonly draft: Draft };

/**
 * Where a person's draft on its way in a session is kept in the browser. Not a page slot: a slot makes room in a full
 * storage by evicting other records, the person's saved drafts among them, and answers a tab what it read before
 * another tab took the draft.
 */
export const handedKey = (person: PersonId, session: SessionId): string => `${messageActionsPlugin.id("handed-draft")}:${person}:${session}`;

/** The drafts browser storage had no room for: they last as long as the page. */
const unstored = new Map<string, string>();

/** The draft kept at `key` now, whichever tab wrote it. */
export function handedAt(key: string): Handed | undefined {
	try {
		const handed = JSON.parse(unstored.get(key) ?? localStorage.getItem(key) ?? "null") as unknown;
		return isHanded(handed) ? handed : undefined;
	} catch {
		return undefined;
	}
}

/** A record of browser storage is anything; what a chip names is checked again by the composer that draws it. */
function isHanded(value: unknown): value is Handed {
	const { id, left, draft } = (value ?? {}) as Partial<Record<keyof Handed, unknown>>;
	const isPart = (part: unknown) => {
		const { kind, id, label } = (part ?? {}) as Partial<MentionChip>;
		return typeof part === "string" || [kind, id, label].every((text) => typeof text === "string");
	};
	return typeof id === "string" && typeof left === "string" && Array.isArray(draft) && draft.every(isPart);
}

/** Drops the draft of the rewind `id` at `key`. */
export function dropHanded(key: string, id: string): void {
	if (handedAt(key)?.id !== id) return;
	unstored.delete(key);
	try {
		localStorage.removeItem(key);
	} catch {
		// No storage: it was in `unstored` alone.
	}
}

/** Missing where the page is not served over HTTPS or from this device. */
const locks = () => navigator.locks as LockManager | undefined;

/** How this page lets go of the keys it holds: the tab that asked for a rewind is the first to take its draft. */
const holds = new Map<string, () => void>();

function letGo(key: string): void {
	holds.get(key)?.();
	holds.delete(key);
}

/** Holds `key` against the other tabs until `letGo`, or until the page goes; takes it from a tab that still does. */
function hold(key: string): Promise<void> {
	return new Promise((held) => {
		let end = () => {};
		const asked = locks()?.request(key, { steal: true }, () => {
			const ended = new Promise<void>((done) => {
				end = done;
			});
			holds.set(key, end);
			held();
			return ended;
		});
		if (asked === undefined) return held();
		asked.catch(() => {
			if (holds.get(key) === end) holds.delete(key);
			held();
		});
	});
}

/** Keeps `handed` at `key`, in place of any before; answers how to take it back. */
export async function hand(key: string, handed: Handed): Promise<() => void> {
	await hold(key);
	const before = handedAt(key);
	if (before !== undefined) dropHanded(key, before.id);
	const text = JSON.stringify(handed);
	try {
		localStorage.setItem(key, text);
	} catch {
		unstored.set(key, text);
	}
	return () => {
		dropHanded(key, handed.id);
		letGo(key);
	};
}

/**
 * Puts the draft of the rewind `id` into the composer of the conversation it made, before what is written there, if no
 * other tab did and `isStill` that composer shown; whether it did. The composer stores it before the record goes.
 */
export async function take(key: string, id: string, actions: ComposerActions<ComposerChip>, isStill: () => boolean): Promise<boolean> {
	const put = () => {
		const handed = handedAt(key);
		if (!isStill() || handed?.id !== id) return false;
		const draft = actions.getValue().length > 0 ? [...handed.draft, "\n\n"] : handed.draft;
		if (!actions.insert(draft, { at: { start: 0, end: 0 } })) return false;
		dropHanded(key, id);
		return true;
	};
	const shared = locks();
	if (shared !== undefined && !holds.has(key)) return shared.request(key, put);
	const taken = put();
	if (taken) letGo(key);
	return taken;
}
