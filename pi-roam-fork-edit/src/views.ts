// Which conversation an element on the page belongs to. An answer's foot gets the answer alone from Pi; the composer's
// part of this plugin knows the session and what the person may do there. Both stand in one conversation's view.
//
// The one file that relies on markup Pi's docs don't promise (DEVELOPMENT.md, "Upgrading Pi Roam").

import type { EntryId } from "@earendil-works/pi-roam/v1/worker";
import { useCallback, useSyncExternalStore } from "react";

/** A conversation's view: its transcript and its composer. */
const VIEW = "[data-attach-drop]";

/** A row of the transcript, and the entry it shows. */
const ROW = "data-scroll-anchor";

/** The reader's own message in a row; one on its way has no entry yet. */
const OWN = `[${ROW}^="entry:"] [data-transcript-user="own"]`;

/** What a conversation's view offers its answers: forking at one. Answers why it failed, nothing once it is done. */
export type Fork = (entry: EntryId) => Promise<string | undefined>;

const forks = new Map<Element, Fork>();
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

/** Offers `fork` to the answers in `view`; answers how to take it back. */
export function offerFork(view: Element, fork: Fork): () => void {
	forks.set(view, fork);
	changed();
	return () => {
		if (forks.get(view) === fork) forks.delete(view);
		changed();
	};
}

/** The fork offered to `view`'s answers, if any. */
export function useFork(view: Element | undefined): Fork | undefined {
	const subscribe = useCallback((listener: () => void) => {
		listeners.add(listener);
		return () => void listeners.delete(listener);
	}, []);
	return useSyncExternalStore(subscribe, () => (view === undefined ? undefined : forks.get(view)));
}

/** The reader's own messages in `view`, each with its entry. */
export function ownMessages(view: Element): ReadonlyMap<Element, EntryId> {
	const found = new Map<Element, EntryId>();
	for (const message of view.querySelectorAll(OWN)) {
		const entry = entryOf(message);
		if (entry !== undefined) found.set(message, entry);
	}
	return found;
}
