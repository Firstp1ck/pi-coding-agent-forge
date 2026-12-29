// How the person arranged the card on this device: which items show, the blocks' order, whether the floating card is
// open and which usage groups are folded.

import { useSyncExternalStore } from "react";
import type { CommitModel } from "../commit-draft.ts";

export const ITEMS = [
	"environment",
	"workspace",
	"openIn",
	"scripts",
	"branch",
	"git",
	"changes",
	"repositories",
	"servers",
	"lineage",
	"usage",
	"context",
	"load",
] as const;
export type Item = (typeof ITEMS)[number];

/** The movable blocks: every item but `changes`, which stays with the git actions. */
export const BLOCKS: readonly Item[] = ITEMS.filter((item) => item !== "changes");

const OFF_BY_DEFAULT: ReadonlySet<Item> = new Set(["load"]);

export type Prefs = {
	readonly shown: Partial<Record<Item, boolean>>;
	readonly order: readonly Item[];
	/** The card beside a wide transcript: open until closed. */
	readonly inline: boolean;
	readonly foldedUsage: boolean;
	/** Null tracks the newest Luna offered to the current session. */
	readonly commitModel: CommitModel | null;
};

const DEFAULTS: Prefs = { shown: {}, order: [], inline: true, foldedUsage: false, commitModel: null };
const KEY = "firstpick.overview";

let prefs = read();
const listeners = new Set<() => void>();

function read(): Prefs {
	try {
		return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Prefs>) };
	} catch {
		return DEFAULTS;
	}
}

export function setPrefs(change: Partial<Prefs>): void {
	prefs = { ...prefs, ...change };
	try {
		localStorage.setItem(KEY, JSON.stringify(prefs));
	} catch {
		// A full or refused storage keeps the choice for this page.
	}
	for (const listener of listeners) listener();
}

export function resetPrefs(): void {
	setPrefs({ shown: {}, order: [] });
}

const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};

export function usePrefs(): Prefs {
	return useSyncExternalStore(subscribe, () => prefs);
}

export const isShown = (from: Prefs, item: Item) => from.shown[item] ?? !OFF_BY_DEFAULT.has(item);

/** The saved order first; a block it never mentions keeps its default neighbor. */
export function orderOf(from: Prefs): Item[] {
	const order = [...new Set(from.order.filter((item) => BLOCKS.includes(item)))];
	BLOCKS.forEach((item, index) => {
		if (order.includes(item)) return;
		const before = BLOCKS[index - 1];
		order.splice(before === undefined ? 0 : order.indexOf(before) + 1, 0, item);
	});
	return order;
}

export function moved(order: readonly Item[], item: Item, to: number): Item[] {
	const next = order.filter((each) => each !== item);
	next.splice(Math.max(0, Math.min(to, next.length)), 0, item);
	return next;
}
