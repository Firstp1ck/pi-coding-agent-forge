// What a person does in the browser checks: selecting text with the mouse, keys with modifiers, and what is asked of
// the page after it.

import type { Browser } from "@earendil-works/pi-roam/v1/testing";

/** The range of `text` in the first place `within` that has it (Pi draws a paragraph in several text nodes). */
const RANGE = (text: string, within: string) => `(() => {
	for (const root of document.querySelectorAll(${JSON.stringify(within)})) {
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		const nodes = [];
		while (walker.nextNode()) nodes.push(walker.currentNode);
		const from = nodes.map((node) => node.data).join("").indexOf(${JSON.stringify(text)});
		if (from < 0) continue;
		const range = document.createRange();
		let at = 0;
		for (const node of nodes) {
			const [start, end] = [from - at, from + ${text.length} - at];
			if (start >= 0 && start < node.length) range.setStart(node, start);
			if (end > 0 && end <= node.length) range.setEnd(node, end);
			at += node.length;
		}
		return range;
	}
	return undefined;
})()`;

export const ANSWERS = "[data-transcript-answer]";

/** Where `text` starts and ends on the page, at its line's middle. */
export async function spot(browser: Browser, text: string, within = ANSWERS) {
	await browser.wait(`${RANGE(text, within)} !== undefined`);
	return browser.evaluate<{ x1: number; y1: number; x2: number; y2: number }>(`(() => {
		const boxes = [...${RANGE(text, within)}.getClientRects()].filter((box) => box.width > 0);
		const [a, b] = [boxes[0], boxes.at(-1)];
		return { x1: a.left + 0.5, y1: a.top + a.height / 2, x2: b.right - 0.5, y2: b.top + b.height / 2 };
	})()`);
}

export type Point = { readonly x: number; readonly y: number };

export async function mouse(browser: Browser, type: "Moved" | "Pressed" | "Released", { x, y }: Point, clickCount = 1) {
	const buttons = type === "Released" ? 0 : 1;
	await browser.call("Input.dispatchMouseEvent", { type: `mouse${type}`, x, y, button: "left", buttons, clickCount });
}

/** Drags over the page from one point to another; `held` runs before the button is let go. */
export async function dragOver(browser: Browser, from: Point, to: Point, held?: () => Promise<void>): Promise<void> {
	await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...from });
	await mouse(browser, "Pressed", from);
	for (let step = 1; step <= 5; step++)
		await mouse(browser, "Moved", { x: from.x + ((to.x - from.x) * step) / 5, y: from.y + ((to.y - from.y) * step) / 5 });
	await held?.();
	await mouse(browser, "Released", to);
}

/** Selects `text` of an answer with the mouse. */
export async function select(browser: Browser, text: string, within = ANSWERS): Promise<void> {
	// A press on text selected before would drag it. (A text caret stays: it is the composer's.)
	await browser.evaluate("getSelection().isCollapsed || getSelection().removeAllRanges()");
	// The transcript follows its end as the composer grows a line: aimed once the words stand still.
	let at = await spot(browser, text, within);
	for (let before = ""; before !== JSON.stringify(at); at = await spot(browser, text, within)) {
		before = JSON.stringify(at);
		await pause(60);
	}
	const { x1, y1, x2, y2 } = at;
	await dragOver(browser, { x: x1, y: y1 }, { x: x2, y: y2 });
}

const CODES: Readonly<Record<string, number>> = { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, ArrowLeft: 37, ArrowRight: 39, Home: 36, End: 35, z: 90 };

/** Presses `key` with modifiers (`ctrl`, `shift`). */
export async function press(browser: Browser, key: string, ...held: readonly ("ctrl" | "shift")[]): Promise<void> {
	const modifiers = (held.includes("ctrl") ? 2 : 0) + (held.includes("shift") ? 8 : 0);
	const code = key.length === 1 ? `Key${key.toUpperCase()}` : key;
	const text = key === "Enter" ? { text: "\r" } : {};
	const event = { key, code, windowsVirtualKeyCode: CODES[key], modifiers };
	await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event, ...text });
	await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
}

export const write = (browser: Browser, text: string) => browser.call("Input.insertText", { text });

export const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

export const TOOLBAR = "[data-cite-toolbar]";
export const COMMENT = "[data-cite-comment]";
export const FIELD = "[data-cite-comment] textarea";
export const PROMPT = "[data-message]";
export const CHIP = "[data-cite-chip=composer]";

/** A composer's draft as a person reads it: its words, a chip as `[its label]`. */
export const draft = (browser: Browser, within = "") =>
	browser.evaluate<string>(`(() => {
		const prompt = document.querySelector(${JSON.stringify(`${within} ${PROMPT}`)});
		if (prompt === null) return "no composer";
		return [...prompt.childNodes].map((node) => node instanceof Text ? node.data : node.matches("[data-chip-id]") ? "[" + (node.querySelector("[data-chip-content] > *").innerText.trim()) + "]" : "").join("").replaceAll("\\u200b", "").replaceAll("\\u00a0", " ");
	})()`);
