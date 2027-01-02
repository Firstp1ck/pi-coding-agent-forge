// What a person does in the browser checks, and what is asked of the page after it.

import type { Browser } from "@earendil-works/pi-roam/v1/testing";
import type { EntryId } from "@earendil-works/pi-roam/v1/worker";

export const RAIL = "[data-prompt-rail]";
export const LINES = "[data-prompt-rail-line]";
export const CARD = "[data-prompt-rail-card]";
export const SCROLLER = "[data-transcript-scroller]";
export const lineOf = (entry: EntryId) => `[data-prompt-rail-line="${entry}"]`;
export const rowOf = (entry: EntryId) => `[data-scroll-anchor="entry:${entry}"]`;

/** A page expression: the page has painted its next frame. */
export const PAINTED = "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))";

export const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

export const count = (browser: Browser, selector: string) =>
	browser.evaluate<number>(`document.querySelectorAll(${JSON.stringify(selector)}).length`);

/** The entry whose line is marked current. */
export const current = (browser: Browser) =>
	browser.evaluate<number>(`Number(document.querySelector("${RAIL} [aria-current]")?.dataset.promptRailLine)`);

export const isCurrent = (entry: EntryId) => `document.querySelector(${JSON.stringify(`${lineOf(entry)}[aria-current]`)}) !== null`;

/** Whether the rail is displayed. */
export const displayed = (browser: Browser) =>
	browser.evaluate<boolean>(`(document.querySelector("${RAIL}")?.getClientRects().length ?? 0) > 0`);

/** How far down the list's view `entry`'s row starts, as a part of its height. */
export const placeOf = (browser: Browser, entry: EntryId) =>
	browser.evaluate<number>(`(() => {
		const list = document.querySelector("${SCROLLER}").getBoundingClientRect();
		const row = document.querySelector(${JSON.stringify(rowOf(entry))})?.getBoundingClientRect();
		return row === undefined ? NaN : (row.top - list.top) / list.height;
	})()`);

/** Right of the chat's column: over a run's line, a wheel event sent this way scrolls nothing. */
const ASIDE = { x: 1240, y: 400 };

/** Scrolls the list by `by` pixels as a wheel does, the pointer beside the chat's column. */
export async function wheel(browser: Browser, by: number, { x, y } = ASIDE): Promise<void> {
	await browser.call("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: by });
	await pause(300);
	await browser.evaluate(PAINTED);
}

/** Rests the pointer on `entry`'s line, which the rail scrolls into its view first, as a person would. */
export async function pointAt(browser: Browser, entry: EntryId) {
	await browser.evaluate(`(() => {
		const line = document.querySelector(${JSON.stringify(lineOf(entry))});
		const rail = line.closest("${RAIL}");
		const [outer, inner] = [rail.getBoundingClientRect(), line.getBoundingClientRect()];
		if (inner.top < outer.top || inner.bottom > outer.bottom) rail.scrollTop += inner.top - outer.top;
	})()`);
	const { x, y, width, height } = await browser.box(lineOf(entry));
	const at = { x: x + width / 2, y: y + height / 2 };
	await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...at });
	await pause(300);
	return at;
}

/** A finger put down at `at` and lifted, or drawn `by` pixels down first. */
export async function touch(browser: Browser, { x, y }: { readonly x: number; readonly y: number }, by = 0): Promise<void> {
	const send = (type: string, touchPoints: readonly object[]) => browser.call("Input.dispatchTouchEvent", { type, touchPoints });
	await send("touchStart", [{ x, y }]);
	for (let step = 1; by !== 0 && step <= 10; step++) await send("touchMove", [{ x, y: y + (by * step) / 10 }]);
	await send("touchEnd", []);
	await browser.evaluate(PAINTED);
}

export async function away(browser: Browser): Promise<void> {
	await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...ASIDE });
	await browser.evaluate(PAINTED);
}

export const click = async (browser: Browser, entry: EntryId) => pressAt(browser, await pointAt(browser, entry));

export async function pressAt(browser: Browser, at: { readonly x: number; readonly y: number }, clickCount = 1): Promise<void> {
	for (const type of ["mousePressed", "mouseReleased"])
		await browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount });
}

const CODES: Readonly<Record<string, number>> = { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, ArrowUp: 38, ArrowDown: 40, Home: 36, End: 35 };

/** A key pressed and let go, `repeats` times more as a key held down. */
export async function press(browser: Browser, key: string, shift = false, repeats = 0): Promise<void> {
	const event = { key, code: key, windowsVirtualKeyCode: CODES[key], modifiers: shift ? 8 : 0 };
	await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event, ...(key === "Enter" ? { text: "\r" } : {}) });
	for (let time = 0; time < repeats; time++) {
		// The page draws between two repeats.
		await browser.evaluate(PAINTED);
		await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event, autoRepeat: true });
	}
	await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
	await browser.evaluate(PAINTED);
}
