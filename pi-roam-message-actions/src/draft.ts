// The message to edit on its way into the composer. The rewind moves the session to another conversation, whose
// composer is a new one: it takes the message once it shows, also when the old one, or the whole page, is gone before
// the call answered.

import { Composer, type ComposerActions, type ComposerChip, type ComposerValue } from "@earendil-works/elanor-react";
import type { JsonValue, PersonId, SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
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

/** A draft for the conversation that the rewind `id` makes as it leaves `left`, whose newest entry was `last` then. */
export type Handed = { readonly id: string; readonly left: ConversationKey; readonly last: EntryId; readonly draft: Draft };

/**
 * Where a person's drafts on their way in a session are kept in the browser, one record per rewind: of two that are out
 * at once, either can be the one that happens. Not a page slot: a slot makes room in a full storage by evicting other
 * records, the person's saved drafts among them, and answers a tab what it read before another tab took the draft.
 */
export const handedKey = (person: PersonId, session: SessionId): string => `${messageActionsPlugin.id("handed-draft")}:${person}:${session}`;
const recordKey = (at: string, id: string) => `${at}:${id}`;

/** The drafts browser storage had no room for: they last as long as the page. */
const unstored = new Map<string, string>();

/** The draft kept as `key` now, whichever tab wrote it. */
function handedAs(key: string): Handed | undefined {
	try {
		const handed = JSON.parse(unstored.get(key) ?? localStorage.getItem(key) ?? "null") as unknown;
		return isHanded(handed) ? handed : undefined;
	} catch {
		return undefined;
	}
}

/** The drafts kept at `at`; a record that is none goes. */
export function handedAt(at: string): readonly Handed[] {
	let stored: readonly string[] = [];
	try {
		stored = Object.keys(localStorage);
	} catch {
		// No storage: they are in `unstored` alone.
	}
	return [...new Set([...stored, ...unstored.keys()])].flatMap((key) => {
		if (!key.startsWith(at)) return [];
		const handed = handedAs(key);
		if (handed === undefined) remove(key);
		return handed ?? [];
	});
}

/** A record of browser storage is anything; what a chip names is checked again by the composer that draws it. */
function isHanded(value: unknown): value is Handed {
	const { id, left, last, draft } = (value ?? {}) as Partial<Record<keyof Handed, unknown>>;
	const isPart = (part: unknown) => {
		const { kind, id, label } = (part ?? {}) as Partial<MentionChip>;
		return typeof part === "string" || [kind, id, label].every((text) => typeof text === "string");
	};
	return [id, left].every((text) => typeof text === "string") && typeof last === "number" && Array.isArray(draft) && draft.every(isPart);
}

function remove(key: string): void {
	unstored.delete(key);
	try {
		localStorage.removeItem(key);
	} catch {
		// No storage: it was in `unstored` alone.
	}
}

/** Missing where the page is not served over HTTPS or from this device. */
const locks = () => navigator.locks as LockManager | undefined;

/** How this page lets go of the records it holds: the tab that asked for a rewind is the first to take its draft. */
const holds = new Map<string, () => void>();

/** Drops the draft of the rewind `id` at `at`. */
export function dropHanded(at: string, id: string): void {
	const key = recordKey(at, id);
	remove(key);
	holds.get(key)?.();
	holds.delete(key);
}

/** Holds `key`, which no other tab knows yet, until `dropHanded` or until the page goes. */
function hold(key: string): Promise<void> {
	return new Promise((held) => {
		const asked = locks()?.request(key, () => {
			held();
			return new Promise<void>((done) => void holds.set(key, done));
		});
		if (asked === undefined) held();
		else asked.catch(() => held());
	});
}

/** Keeps `handed` at `at`. */
export async function hand(at: string, handed: Handed): Promise<void> {
	const key = recordKey(at, handed.id);
	await hold(key);
	const text = JSON.stringify(handed);
	try {
		localStorage.setItem(key, text);
	} catch {
		unstored.set(key, text);
	}
}

/**
 * Puts the draft of the rewind `id` into the composer of the conversation it made, before what is written there, if no
 * other tab did and `isStill` that composer shown; whether it did. The composer stores it before the record goes.
 */
export async function take(at: string, id: string, actions: ComposerActions<ComposerChip>, isStill: () => boolean): Promise<boolean> {
	const key = recordKey(at, id);
	const put = () => {
		const handed = handedAs(key);
		if (!isStill() || handed === undefined) return false;
		const draft = actions.getValue().length > 0 ? [...handed.draft, "\n\n"] : handed.draft;
		if (!actions.insert(draft, { at: { start: 0, end: 0 } })) return false;
		dropHanded(at, id);
		return true;
	};
	const shared = locks();
	return shared === undefined || holds.has(key) ? put() : shared.request(key, put);
}
