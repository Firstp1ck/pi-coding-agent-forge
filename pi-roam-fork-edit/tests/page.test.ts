// Fork and Edit in a real Pi and Chromium. Needs `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx, type SessionId } from "@earendil-works/pi-roam/v1";
import { ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import { BROWSER_SKIP, type Browser, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { pause, press, PROMPT } from "./hands.ts";
import { worktree } from "./worktree.ts";
import { eventually, FIRST, LATER, QUESTIONS, type World, world } from "./world.ts";

let opened: World | undefined;
afterEach(async () => {
	const page = opened?.page;
	opened = undefined;
	await page?.close(ctx);
});

const EDIT = "[data-fork-edit-edit]";
const DIALOG = "[data-fork-edit-dialog]";
const FORK = "[data-fork-edit-fork]";
const there = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;
const count = (browser: Browser, selector: string) => browser.evaluate<number>(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
const text = (browser: Browser, selector: string) => browser.evaluate<string>(`document.querySelector(${JSON.stringify(selector)})?.innerText.trim() ?? ""`);
const enabled = (selector: string) => `document.querySelector(${JSON.stringify(selector)})?.matches(":not(:disabled):not([aria-disabled=true])") === true`;
const click = (browser: Browser, selector: string, nth = 0) =>
	browser.evaluate(`document.querySelectorAll(${JSON.stringify(selector)})[${nth}].click()`);

async function chat(options: Partial<Parameters<typeof world>[0]> = {}): Promise<World> {
	const w = await world({ viewport: DESKTOP, turns: 2, ...options });
	opened = w;
	await w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
	await w.browser.wait(`document.querySelectorAll("[data-transcript-answer] time").length === ${options.turns ?? 2}`);
	await pause(300);
	return w;
}

const said = async (w: World, session?: SessionId) => {
	const conversation = session === undefined ? await w.main() : ROOT_MAIN;
	return (await w.transcript(conversation, session)).filter(({ kind }) => kind !== "pi.system").map((entry) => entry.text.replace(/<sender [^>]*\/>/, ""));
};
const noErrors = (w: World) => {
	assert.deepEqual(w.browser.errors, []);
	assert.deepEqual(w.page.server.errors, []);
};

describe("the fork button", { skip: BROWSER_SKIP }, () => {
	it("stands between Copy and Quote under each answer, and opens a new session that ends with that answer", async () => {
		const w = await chat();
		const { browser } = w;
		await browser.wait(`document.querySelectorAll("${FORK}").length === 2`);
		const labels = await browser.evaluate<string[]>(
			`[...document.querySelector("[data-transcript-answer-foot]").querySelectorAll("button")].map((button) => button.getAttribute("aria-label"))`,
		);
		assert.deepEqual(labels.map((label) => label.split(" ")[0]), ["Copy", "Fork", "Quote"]);
		await click(browser, FORK, 0);
		await browser.wait(`!location.pathname.includes("${w.session}")`);
		await browser.wait(`document.querySelectorAll("[data-transcript-answer] time").length === 1`);
		const fork = (await browser.evaluate<string>("location.pathname")).split("/").findLast((part) => /^[0-9a-f-]{36}$/.test(part)) as SessionId;
		assert.deepEqual(await said(w, fork), [QUESTIONS[0], FIRST]);
		assert.deepEqual(await said(w), [QUESTIONS[0], FIRST, QUESTIONS[1], LATER], "the first session is as it was");
		assert.match(await browser.evaluate("document.body.innerText"), /Nightly import fork/);
		noErrors(w);
	});

	it("goes on from there: the new session's agent answers with what was said before", async () => {
		const w = await chat({ script: [FIRST, "From the fork."], turns: 1 });
		const { browser } = w;
		await browser.wait(there(FORK));
		await click(browser, FORK, 0);
		await browser.wait(`!location.pathname.includes("${w.session}") && document.querySelectorAll("[data-transcript-answer] time").length === 1`);
		await pause(500);
		await browser.wait(there(PROMPT));
		await browser.evaluate(`document.querySelector("${PROMPT}").focus()`);
		await browser.call("Input.insertText", { text: "Go on" });
		await press(browser, "Enter");
		await browser.wait(`document.querySelectorAll("[data-transcript-answer] time").length === 2`);
		assert.match(await browser.evaluate("document.body.innerText"), /Go on[\s\S]*From the fork\./);
		noErrors(w);
	});
});

describe("edit from here", { skip: BROWSER_SKIP }, () => {
	it("goes back to before the message, its words and then the old draft in the composer", async () => {
		const w = await chat();
		const { browser } = w;
		await browser.wait(`document.querySelectorAll("${EDIT}").length === 2`);
		await browser.evaluate(`document.querySelector("${PROMPT}").focus()`);
		await browser.call("Input.insertText", { text: "A draft" });
		await click(browser, EDIT, 1);
		await browser.wait(there(DIALOG));
		assert.match(await text(browser, DIALOG), /^Edit from here\?/);
		await browser.wait(there("[data-fork-edit-files=none]"));
		assert.equal(await browser.evaluate(enabled("[data-fork-edit-revert]")), false);
		await browser.wait(enabled("[data-fork-edit-keep]"));
		await click(browser, "[data-fork-edit-keep]");
		await browser.wait(`!${there(DIALOG)} && document.querySelectorAll("${EDIT}").length === 1`);
		await browser.wait(`document.querySelector("${PROMPT}")?.innerText.includes("A draft")`);
		assert.equal((await text(browser, PROMPT)).replace(/\n+/g, "\n"), `${QUESTIONS[1]}\nA draft`);
		assert.notEqual(await w.main(), ROOT_MAIN);
		assert.deepEqual(await said(w), [QUESTIONS[0], FIRST]);
		assert.deepEqual((await w.transcript()).length > 3, true, "nothing is deleted");
		await browser.wait(`document.activeElement?.matches("${PROMPT}")`);
		await press(browser, "Enter");
		await browser.wait(`document.querySelectorAll("${EDIT}").length === 2`);
		noErrors(w);
	});

	it("goes back to the very start from the first message, and again after that", async () => {
		const w = await chat();
		const { browser } = w;
		await browser.wait(`document.querySelectorAll("${EDIT}").length === 2`);
		await click(browser, EDIT, 0);
		await browser.wait(enabled("[data-fork-edit-keep]"));
		await click(browser, "[data-fork-edit-keep]");
		await browser.wait(`document.querySelectorAll("${EDIT}").length === 0 && (document.querySelector("${PROMPT}")?.innerText.trim() ?? "") !== ""`);
		assert.deepEqual(await said(w), []);
		await browser.evaluate(`document.querySelector("${PROMPT}").focus()`);
		await press(browser, "Enter");
		await browser.wait(`document.querySelectorAll("[data-transcript-answer] time").length === 1`);
		assert.deepEqual(await said(w), [QUESTIONS[0], FIRST]);
		await browser.wait(there(EDIT));
		await click(browser, EDIT, 0);
		await browser.wait(enabled("[data-fork-edit-keep]"));
		await click(browser, "[data-fork-edit-cancel]");
		await browser.wait(`!${there(DIALOG)}`);
		assert.deepEqual(await said(w), [QUESTIONS[0], FIRST], "Cancel changes nothing");
		noErrors(w);
	});

	it("puts the files back too in a Git worktree, if asked", async () => {
		const folder = worktree();
		const w = await chat({ folder, turns: 1 });
		const { browser } = w;
		// What an agent's tool would have done after the first message.
		writeFileSync(join(folder, "a.txt"), "agent\n");
		writeFileSync(join(folder, "new.txt"), "agent\n");
		await browser.wait(there(EDIT));
		await click(browser, EDIT, 0);
		await browser.wait(there("[data-fork-edit-files=ready]"));
		assert.match(await text(browser, "[data-fork-edit-files]"), /^2 files/);
		await click(browser, "[data-fork-edit-revert]");
		await eventually(async () => (await w.main()) !== ROOT_MAIN || (await browser.evaluate(there("[data-fork-edit-problem]"))));
		assert.equal(await text(browser, "[data-fork-edit-problem]"), "");
		assert.equal(readFileSync(join(folder, "a.txt"), "utf8"), "first\n");
		assert.throws(() => readFileSync(join(folder, "new.txt")));
		await eventually(async () => (await text(browser, PROMPT)) === QUESTIONS[0]);
		noErrors(w);
	});

	it("is not there for someone who may only take part", async () => {
		const w = await chat({ role: "participant" });
		await w.browser.wait(there(PROMPT));
		await pause(500);
		assert.deepEqual([await count(w.browser, EDIT), await count(w.browser, FORK)], [0, 0]);
	});

	it("shows on a phone without hovering, its dialog inside the screen", async () => {
		const w = await chat({ viewport: PHONE, turns: 1 });
		const { browser } = w;
		await browser.wait(there(EDIT));
		await click(browser, EDIT, 0);
		await browser.wait(there("[data-fork-edit-files=none]"));
		await pause(300);
		const box = await browser.box(DIALOG);
		assert.ok(box.x >= 0 && box.x + box.width <= PHONE.width, JSON.stringify(box));
		noErrors(w);
	});
});
