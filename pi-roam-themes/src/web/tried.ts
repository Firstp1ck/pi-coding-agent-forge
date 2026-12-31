// What the page shows before it is stored: a slider being moved, a font being typed, a change on its way, a theme being
// edited. The hold that draws the page and the settings read it.

import { useSyncExternalStore } from "react";
import type { LookPart } from "../look.ts";
import type { Theme } from "../theme.ts";

type Tried = { readonly look: LookPart; readonly theme: Theme | undefined };

let tried: Tried = { look: {}, theme: undefined };
const readers = new Set<() => void>();

function set(next: Tried): void {
	tried = next;
	for (const read of readers) read();
}

export const tryTheme = (theme: Theme | undefined): void => set({ ...tried, theme });
export const tryLook = (part: LookPart): void => set({ ...tried, look: { ...tried.look, ...part } });

/** `part` was stored or refused: what is stored shows again, but where something newer is tried. */
export function settled(part: LookPart): void {
	const before = part as Readonly<Record<string, unknown>>;
	const left = Object.entries(tried.look).filter(([name, value]) => !(name in before && before[name] === value));
	set({ ...tried, look: Object.fromEntries(left) as LookPart });
}

export function useTried(): Tried {
	return useSyncExternalStore(follow, () => tried);
}

function follow(read: () => void): () => void {
	readers.add(read);
	return () => readers.delete(read);
}

let last: Promise<unknown> = Promise.resolve();

/** Runs a page's changes one after the other, so the later of two is the one that stays. */
export function inTurn<T>(call: () => Promise<T>): Promise<T> {
	const run = last.then(call, call);
	last = run.catch(() => undefined);
	return run;
}
