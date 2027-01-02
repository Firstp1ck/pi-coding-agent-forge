// The conversation's list on the page: where it is, and which entry is being read in it. And the message field's place.
//
// The one file that relies on markup Pi's docs don't promise (DEVELOPMENT.md, "Upgrading Pi Roam").

import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { EntryId } from "@earendil-works/pi-roam/v1/worker";

/** A conversation's list: what scrolls, the rows in it, and the box around both, which a rail is positioned in. */
export type Transcript = { readonly scroller: HTMLElement; readonly rows: Element; readonly box: HTMLElement };

/** The row's entry, on each row that shows one: `entry:<id>`. Runs, gaps and the top edge have other anchors. */
const ANCHOR = "data-scroll-anchor";

/** Within this many pixels of its end, the list is at its end (Pi's own measure). */
const AT_END = 4;

/** How far below the place a jump puts a message the reading line is, in pixels. */
const BELOW_JUMP = 16;

/** The list of `conversation` inside `frame`, one session's: every session's main conversation has the same key. */
export function transcriptIn(frame: Element, conversation: ConversationKey): Transcript | undefined {
	const scroller = frame.querySelector<HTMLElement>(
		`[data-transcript="${CSS.escape(conversation)}"] [data-transcript-scroller]`,
	);
	const rows = scroller?.querySelector("[data-selectable]");
	const box = scroller?.parentElement;
	return scroller && rows && box ? { scroller, rows, box } : undefined;
}

/** Calls `look` with the list each time it is another one, `undefined` while there is none. Answers how to stop. */
export function followTranscript(
	frame: Element,
	conversation: ConversationKey,
	look: (transcript: Transcript | undefined) => void,
): () => void {
	let now: Transcript | undefined;
	let waiting = 0;
	const find = () => {
		waiting = 0;
		const found = transcriptIn(frame, conversation);
		if (found?.rows === now?.rows) return;
		now = found;
		look(found);
	};
	const observer = new MutationObserver(() => {
		// First and cheap: an answer being written changes the page with each token.
		if (waiting !== 0 || now?.rows.isConnected === true) return;
		waiting = requestAnimationFrame(find);
	});
	observer.observe(frame, { childList: true, subtree: true });
	find();
	return () => {
		observer.disconnect();
		cancelAnimationFrame(waiting);
	};
}

/** Calls `look` after the list scrolled or its rows came or went, at most once per frame. Answers how to stop. */
export function followReading({ scroller, rows }: Transcript, look: () => void): () => void {
	let waiting = 0;
	const later = () => {
		waiting ||= requestAnimationFrame(() => {
			waiting = 0;
			look();
		});
	};
	const observer = new MutationObserver(later);
	observer.observe(rows, { childList: true });
	scroller.addEventListener("scroll", later, { passive: true });
	return () => {
		observer.disconnect();
		scroller.removeEventListener("scroll", later);
		cancelAnimationFrame(waiting);
	};
}

/** The pixels of a line, for a wheel that counts in lines (Firefox's can). */
const LINE = 20;

/** Turns the wheel over the list as `event` did over something in front of it. */
export function turnWheel({ scroller }: Transcript, event: WheelEvent): void {
	const { deltaY, deltaMode } = event;
	const unit = { [WheelEvent.DOM_DELTA_LINE]: LINE, [WheelEvent.DOM_DELTA_PAGE]: scroller.clientHeight }[deltaMode] ?? 1;
	// Told first, the list takes the scroll for the reader's. Otherwise it goes back to its end while an answer is written.
	scroller.dispatchEvent(new WheelEvent("wheel", { deltaY, deltaMode }));
	scroller.scrollBy({ top: deltaY * unit, behavior: "instant" });
}

/**
 * Whether an Escape at `target` would stop the run: the message field's panel takes what nobody took before it. A list
 * of completions open at the field (it names it in `aria-controls`) does, and ignores a key that is taken already.
 */
export const stopsRun = (target: EventTarget | null) =>
	target instanceof Element && target.closest("[data-composer]") !== null && !target.hasAttribute("aria-controls");

/**
 * What is being read: the list's `end`, the entry whose row lies at the reading line (`at`), or, with no entry's row
 * at or above it, the first one below it (`before`). `undefined`: no row shows an entry.
 */
export type Reading =
	| { readonly kind: "end" }
	| { readonly kind: "at" | "before"; readonly entry: EntryId }
	| undefined;

export function readingIn({ scroller, rows }: Transcript): Reading {
	// Standing on its end (no scroll anchoring in the browser), its position counts from there.
	const end = scroller.dataset.reversed === undefined ? scroller.scrollHeight - scroller.clientHeight : 0;
	if (end - scroller.scrollTop <= AT_END) return { kind: "end" };
	const line = scroller.getBoundingClientRect().top + scroller.clientHeight / 4 + BELOW_JUMP;
	const { children } = rows;
	// The first row that starts below the line. By halves: hundreds of rows can be drawn.
	let low = 0;
	let high = children.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (children[middle]!.getBoundingClientRect().top <= line) low = middle + 1;
		else high = middle;
	}
	for (let at = low - 1; at >= 0; at--) {
		const entry = entryOf(children[at]!);
		if (entry !== undefined) return { kind: "at", entry };
	}
	for (let at = low; at < children.length; at++) {
		const entry = entryOf(children[at]!);
		if (entry !== undefined) return { kind: "before", entry };
	}
	return undefined;
}

function entryOf(row: Element): EntryId | undefined {
	const id = /^entry:([1-9]\d*)$/.exec(row.getAttribute(ANCHOR) ?? "")?.[1];
	return id === undefined ? undefined : (Number(id) as EntryId);
}
