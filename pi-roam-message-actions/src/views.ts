// Which conversation an element on the page belongs to. An answer's foot gets the answer alone from Pi; the composer's
// part of this plugin knows the session and what the person may do there. Both stand in one conversation's view.
//
// The one file that relies on markup Pi's docs don't promise (DEVELOPMENT.md, "Upgrading Pi Roam").

import type { EntryId } from "@earendil-works/pi-roam/v1/worker";
import { useCallback, useSyncExternalStore } from "react";
import type { Command } from "./commands.ts";
import { SKILL } from "./own.ts";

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

/** A skill's chip in a view: what the card stands at, the skill's name, and what has the focus again after it. */
export type SkillChip = { readonly element: Element; readonly name: string; readonly focus: HTMLElement | null };

const SKILL_CHIP = `[data-mention-type="${SKILL}"]`;

/** What Pi draws a sent mention in that opens nothing by itself. */
const SENT = "span[data-mention-copy]";

/** The text field of a composer. */
const FIELD = "[contenteditable=true], [contenteditable=plaintext-only]";

/** What makes a sent skill's chip a button for the keyboard and a screen reader. */
const AS_BUTTON = { role: "button", tabindex: "0", "aria-haspopup": "dialog" } as const;

/**
 * Calls `press` for each press on a skill's chip in `view`: by pointer; by Enter or Space on a sent one, which becomes
 * a button for it; by Alt+Down on one selected in the composer. A press on the chip `shown` stands at closes that card,
 * as any press outside it does, and opens none. Answers how to stop.
 */
export function followSkillChips(
	view: Element,
	shown: () => Element | undefined,
	press: (chip: SkillChip) => void,
): () => void {
	const on = new AbortController();
	const chipAt = (target: EventTarget | null) => (target instanceof Element ? target.closest(SKILL_CHIP) : null);
	let closing: Element | null = null;
	// Ahead of the card's own listener, at the document: the card is gone by the click.
	const started = ({ target }: Event) => {
		const chip = chipAt(target);
		closing = chip !== null && chip === shown() ? chip : null;
	};
	window.addEventListener("pointerdown", started, { capture: true, signal: on.signal });
	const listen = (type: "click" | "keydown", heard: (event: Event) => void) =>
		view.addEventListener(type, heard, { signal: on.signal });
	const open = (element: Element) => {
		const name = element.textContent.trim().replace(/^@/, "");
		if (name !== "") press({ element, name, focus: element.closest<HTMLElement>(`${FIELD}, ${SENT}`) });
	};
	listen("click", ({ target }) => {
		const chip = chipAt(target);
		if (chip !== null && chip !== closing) open(chip);
		closing = null;
	});
	listen("keydown", (event) => {
		const { key, altKey, target } = event as KeyboardEvent;
		if (!(target instanceof Element)) return;
		const chip =
			key === "Enter" || key === " "
				? target.matches(SENT) && target.querySelector(SKILL_CHIP)
				: key === "ArrowDown" && altKey && target.matches(FIELD) && target.querySelector(`[data-chip-id][data-selected] ${SKILL_CHIP}`);
		if (!chip) return;
		event.preventDefault();
		open(chip);
	});
	const buttons = new Set<Element>();
	const mark = () => {
		for (const button of buttons) if (!button.isConnected) buttons.delete(button);
		for (const chip of view.querySelectorAll(`${SENT} ${SKILL_CHIP}`)) {
			const sent = chip.closest(SENT)!;
			if (buttons.has(sent)) continue;
			buttons.add(sent);
			for (const [name, value] of Object.entries(AS_BUTTON)) sent.setAttribute(name, value);
		}
	};
	mark();
	const unwatch = watchView(view, mark);
	return () => {
		on.abort();
		unwatch();
		for (const button of buttons) for (const name of Object.keys(AS_BUTTON)) button.removeAttribute(name);
	};
}

/** Calls `look` after `view`'s markup changed: once per frame at most, as an answer being written changes it often. */
export function watchView(view: Element, look: () => void): () => void {
	let frame = 0;
	const observer = new MutationObserver(() => {
		if (frame !== 0) return;
		frame = requestAnimationFrame(() => {
			frame = 0;
			look();
		});
	});
	observer.observe(view, { childList: true, subtree: true });
	return () => {
		observer.disconnect();
		cancelAnimationFrame(frame);
	};
}
