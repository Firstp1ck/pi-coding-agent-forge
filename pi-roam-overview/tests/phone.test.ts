// The card and the launcher on a phone, which shows one view at a time.

import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type World, world } from "./world.ts";

describe("on a phone", { skip: BROWSER_SKIP }, () => {
	let w: World;
	const CARD = `document.querySelector("[data-overview-float]")`;
	const TOGGLE = "[data-overview-toggle]";
	const wait = (expression: string) => w.page.browser.wait(expression);
	const there = (selector: string) => wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
	const pressed = (on: boolean) => `document.querySelector("${TOGGLE}").getAttribute("aria-pressed") === "${on}"`;
	const shown = (title: string) =>
		`document.querySelector('[role="tab"][aria-selected="true"]')?.innerText.trim() === ${JSON.stringify(title)}`;
	const press = async (found: string) => {
		await wait(`!!(${found}) && !(${found}).disabled`);
		await w.page.browser.evaluate(`(${found}).click()`);
	};
	const button = (within: string, text: string) =>
		`[...document.querySelectorAll(${JSON.stringify(`${within} button`)})].find((each) => each.innerText.includes(${JSON.stringify(text)}))`;
	const shot = (name: string) => w.page.browser.screenshot(join(process.env.SHOTS ?? "/tmp", `${name}.png`));

	before(async () => {
		w = await world({ viewport: PHONE, script: ["First.", "Second."] });
		await w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
		await there("[data-transcript]");
		await there(TOGGLE);
	});
	after(() => w?.page.close(ctx));

	it("the button shows the card from another view, and is pressed only while the card shows", async () => {
		await w.page.browser.click(TOGGLE);
		await wait(`${CARD} !== null && ${pressed(true)}`);
		await press(button("[data-overview-float]", "Changes"));
		await wait(`${shown("Changes")} && ${pressed(false)}`);
		await w.page.browser.click(TOGGLE);
		await wait(`${shown("Chat")} && (${CARD}?.getClientRects().length ?? 0) > 0 && ${pressed(true)}`);
		await w.page.browser.click(TOGGLE);
		await wait(`${CARD} === null && ${pressed(false)}`);
	});

	it("keeps the name of a new worktree that Git refuses, to correct it", async () => {
		const input = `document.querySelector("[data-overview-float] form input")`;
		const submit = `document.querySelector("[data-overview-float] form [type=submit]")`;
		await w.page.browser.click(TOGGLE);
		await press(button("[data-overview-float]", "Local checkout"));
		await press(button("[data-overview-menu]", "New worktree"));
		await w.page.browser.type("[data-overview-float] form input", "bad name");
		await press(submit);
		await wait(`${CARD}.innerText.includes("'bad name'")`);
		await shot("phone-worktree-refused");
		assert.equal(await w.page.browser.evaluate(`${input}?.value`), "bad name");
		await w.page.browser.evaluate(`${input}.select()`);
		await w.page.browser.call("Input.insertText", { text: "good-name" });
		await press(submit);
		await wait(`${CARD}?.innerText.includes("good-name") && ${input} === null`);
		await w.page.browser.click(TOGGLE);
		await wait(`${CARD} === null`);
	});

	it("opens a side chat from the list of views, and Back returns to the chat", async () => {
		const surfaces = `[data-coding-add-item="firstpick.overview.surfaces"]`;
		await w.page.browser.type("[contenteditable]", "What is this?");
		await press(`document.querySelector('button[aria-label="Send"]')`);
		await wait(`document.querySelectorAll("[data-transcript-answer] time").length === 1`);
		await w.page.browser.click("[data-coding-add]");
		await there(surfaces);
		await w.page.browser.click(surfaces);
		await there("[data-surface=sideChat]:not([aria-disabled])");
		await shot("phone-surfaces");
		await w.page.browser.click("[data-surface=sideChat]");
		await wait(`document.querySelector("[data-subagents-pane]")?.innerText.includes("First.")`);
		await wait(
			`![...document.querySelectorAll('[role="tab"]')].some((tab) => tab.innerText.includes("Open a surface"))`,
		);
		await wait(shown("Side chat"));
		await w.page.browser.evaluate("history.back()");
		await wait(shown("Chat"));
		assert.deepEqual(w.page.server.errors, []);
	});
});
