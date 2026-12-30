// Which conversation an element on the page belongs to. An answer's foot gets the answer alone from Pi; the composer's
// part of this plugin knows the session and what the person may do there. Both stand in one conversation's view.
//
// The one file that relies on markup Pi's docs don't promise (DEVELOPMENT.md, "Upgrading Pi Roam").

import type { EntryId } from "@earendil-works/pi-roam/v1/worker";
import { useCallback, useSyncExternalStore } from "react";
import type { Command } from "./commands.ts";

/** A conversation's view: its transcript and its composer. */
const VIEW = "[data-attach-drop]";

/** A row of the transcript, and the entry it shows. */
const ROW = "data-scroll-anchor";

/** A person's message in a row, the reader's own or another's; one on its way has no entry yet. */
const OWN = '[data-transcript-user="own"]';
const SAID = `[${ROW}^="entry:"] :is(${OWN}, [data-transcript-user="person"])`;

/** What a conversation's view offers its answers. Each answers why it failed, nothing once it is done. */
export type Offers = {
	/** A new session that ends with the answer `entry`. */
	readonly fork: (entry: EntryId) => Promise<string | undefined>;
	/** `command` in a terminal where the conversation works. */
	readonly run: (command: Command) => Promise<string | undefined>;
};

const offers = new Map<Element, Partial<Offers>>();
const listeners = new Set<() => void>();
const changed = () => {
	for (const listener of listeners) listener();
};

/** The view `element` stands in. */
export const viewOf = (element: Element | null): Element | undefined => element?.closest(VIEW) ?? undefined;

/** The entry the row around `element` shows. */
export function entryOf(element: Element): EntryId | undefined {
	const anchor = element.closest(`[${ROW}]`)?.getAttribute(ROW);
	const id = Number(anchor?.match(/^entry:([1-9]\d*)$/)?.[1]);
	return Number.isSafeInteger(id) ? (id as EntryId) : undefined;
}

/** Offers `act` as `name` to the answers in `view`; answers how to take it back. */
export function offer<Name extends keyof Offers>(view: Element, name: Name, act: Offers[Name]): () => void {
	offers.set(view, { ...offers.get(view), [name]: act });
	changed();
	return () => {
		const { [name]: now, ...others } = offers.get(view) ?? {};
		if (now !== act) return;
		if (Object.keys(others).length > 0) offers.set(view, others as Partial<Offers>);
		else offers.delete(view);
		changed();
	};
}

/** What is offered to `view`'s answers as `name`, if anything. */
export function useOffer<Name extends keyof Offers>(view: Element | undefined, name: Name): Partial<Offers>[Name] {
	const subscribe = useCallback((listener: () => void) => {
		listeners.add(listener);
		return () => void listeners.delete(listener);
	}, []);
	return useSyncExternalStore(subscribe, () => (view === undefined ? undefined : offers.get(view)?.[name]));
}

/** A person's message on the page: its entry, and whether the reader wrote it. */
export type Said = { readonly entry: EntryId; readonly own: boolean };

/** The messages people wrote in `view`. */
export function saidIn(view: Element): ReadonlyMap<Element, Said> {
	const found = new Map<Element, Said>();
	for (const message of view.querySelectorAll(SAID)) {
		const entry = entryOf(message);
		if (entry !== undefined) found.set(message, { entry, own: message.matches(OWN) });
	}
	return found;
}

/** An answer's code blocks around `element` (its foot): what each shows, and where its Copy button stands. */
export function codeBlocks(element: Element): readonly { readonly code: string; readonly actions: Element }[] {
	const answer = element.closest("[data-transcript-answer]");
	return [...(answer?.querySelectorAll("[data-transcript-markdown] [data-code-snippet]") ?? [])].flatMap((block) => {
		const actions = block.querySelector("button[data-copy-state]")?.parentElement;
		return actions ? [{ code: block.querySelector("pre")?.textContent ?? "", actions }] : [];
	});
}
