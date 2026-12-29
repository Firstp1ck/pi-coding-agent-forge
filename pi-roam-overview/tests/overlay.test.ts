// The card is an overlay inside the chat: at the top right of a long, scrolling transcript, taking no room from it.

import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { type World, world } from "./world.ts";

let w: World;
const CARD = `document.querySelector("[data-overview-float]")`;
const ANSWER = Array.from({ length: 60 }, (_, line) => `Line ${line + 1} of a long answer about the library.`).join(
	"\n\n",
);

/** The chat's boxes: the transcript, its scroller and the card. */
const boxes = () =>
	w.page.browser.evaluate<{
		inside: boolean;
		transcript: DOMRect;
		scroller: DOMRect;
		scrollbar: number;
		card: DOMRect | null;
	}>(`(() => {
		const transcript = document.querySelector("[data-transcript]");
		const scroller = [...transcript.querySelectorAll("*")].find((each) => each.scrollHeight > each.clientHeight + 100 && getComputedStyle(each).overflowY !== "visible");
		const card = ${CARD};
		return { inside: card !== null && transcript.contains(card), transcript: transcript.getBoundingClientRect().toJSON(), scroller: scroller.getBoundingClientRect().toJSON(), scrollbar: scroller.offsetWidth - scroller.clientWidth, card: card?.getBoundingClientRect().toJSON() ?? null };
	})()`);

before(async () => {
	w = await world({ viewport: { width: 1920, height: 1000, phone: false }, script: [ANSWER] });
	await w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
	await w.page.browser.wait(`${CARD}?.innerText.includes("perf/library-speedups")`);
	await w.page.browser.type("[contenteditable], textarea", "tell me more");
	await w.page.browser.enter();
	await w.page.browser.wait(`document.body.innerText.includes("Line 60 of a long answer")`);
});
after(() => w.page.close(ctx));

it("lies over the chat at its top right, clear of the scrollbar, and takes no width from it", async () => {
	const open = await boxes();
	await w.page.browser.screenshot(join(process.env.SHOTS ?? "/tmp", "overlay.png"));
	assert.ok(open.inside, "the card is inside the transcript");
	assert.ok(open.card !== null);
	assert.ok(open.card.top >= open.transcript.top && open.card.top < open.transcript.top + 24);
	assert.ok(open.card.right <= open.scroller.right - open.scrollbar, "left of the scrollbar");
	assert.ok(open.card.right > open.scroller.right - 48, "at the right");
	await w.page.browser.click("[data-overview-toggle]");
	await w.page.browser.wait(`!${CARD}`);
	const closed = await boxes();
	assert.equal(closed.scroller.width, open.scroller.width);
	assert.equal(closed.scroller.right, open.scroller.right);
});
