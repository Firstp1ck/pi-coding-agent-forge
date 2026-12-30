// The window on the page: its password, writing, handing the agent a message in two steps, and the form the agent's
// tool opens.

import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx, Question, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { peopleChatPlugin } from "../src/plugin.ts";
import { ANSWER, asCaller, ask, conversation, idle, PASSWORD, pageWorld, read, say, start, textOf } from "./world.ts";

let w: Awaited<ReturnType<typeof pageWorld>>;
const TOGGLE = "[data-people-chat-toggle]";
const WINDOW = "[data-people-chat]";
const UNLOCK = "[data-people-chat-gate=unlock]";
const SHEET = "[data-people-chat-ask=sheet]";
const has = (selector: string, text: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.innerText.includes(${JSON.stringify(text)})`;
const CALL = callAnswer("codemode", {
	code: 'return await tools.firstpick__people_chat__ask({ why: "What you agreed on about the rows." })',
});

before(async () => {
	w = await pageWorld({
		viewport: { width: 1500, height: 900, phone: false },
		script: [ANSWER, CALL, "I asked for it.", ANSWER, ANSWER, CALL, "I asked again.", ANSWER, ANSWER],
	});
	await start(w.page.server, w.people.session, w.people.ben);
	await say(w.page.server, w.people.session, w.people.ben, "Is the lunch order in?");
	await w.page.open(`/at/w/${w.people.session}?from=pi.coding.app`);
	await w.page.browser.wait(`document.querySelector("${TOGGLE}") && document.querySelector("[data-transcript]")`);
});
after(() => w?.page.close(ctx));

const enter = async (root: string, password: string) => {
	await w.page.browser.type(`${root} ${UNLOCK} input`, password);
	await w.page.browser.enter();
};

/** Another request to Ada, which makes her page read the open one again. */
const other = (key: string) =>
	w.page.server.host.root(async (own) => {
		const input = { question: "Proceed?" };
		const by = { kind: "plugin", plugin: peopleChatPlugin.name } as const;
		const asked = { workspace: w.people.session as string as WorkspaceId, input, why: "Test", by, key };
		await raiseAsServer(await own.get(Things, {}), Question, asked, own);
	}, ctx);

const focused = (selector: string) => `document.activeElement === document.querySelector(${JSON.stringify(selector)})`;

it("marks a new message on the button, and opens over the chat without moving it", async () => {
	const { browser } = w.page;
	await browser.wait(`document.querySelector("[data-people-chat-new='1']")`);
	const width = () => browser.evaluate<number>(`document.querySelector("[data-transcript]").clientWidth`);
	const closed = await width();
	await browser.click(TOGGLE);
	await browser.wait(`document.activeElement === document.querySelector("${WINDOW} ${UNLOCK} input")`);
	assert.equal(await width(), closed);
	assert.ok(
		await browser.evaluate(`(() => {
			const card = document.querySelector("${WINDOW}").getBoundingClientRect();
			const chat = document.querySelector("[data-transcript]").getBoundingClientRect();
			const box = document.querySelector("[data-composer]").getBoundingClientRect();
			return card.left >= chat.left && card.bottom <= box.top && card.top >= chat.top;
		})()`),
	);
});

it("shows nothing until the chat's password is entered", async () => {
	const { browser } = w.page;
	await enter(WINDOW, "not the password");
	await browser.wait(has(WINDOW, "That is not the password"));
	assert.equal(await browser.evaluate(`document.body.innerText.includes("lunch order")`), false);
	assert.equal(await browser.evaluate(`document.querySelector("[data-people-chat-new]") !== null`), true);
	await enter(WINDOW, PASSWORD);
	await browser.wait(has(WINDOW, "Is the lunch order in?"));
	await browser.wait(`!document.querySelector("[data-people-chat-new]")`);
	await browser.wait(focused(`${WINDOW} textarea`));
	await browser.click(`${WINDOW} [data-people-chat-lock]`);
	await browser.wait(focused(`${WINDOW} ${UNLOCK} input`));
	await enter(WINDOW, PASSWORD);
	await browser.wait(focused(`${WINDOW} textarea`));
});

it("sends with Enter to the people, and shows what the others write", async () => {
	const { browser, server } = w.page;
	await browser.type(`${WINDOW} textarea`, "Yes, pizza at noon");
	await browser.enter();
	await browser.wait(
		`${has(`${WINDOW} ol`, "Yes, pizza at noon")} && !document.querySelector("${WINDOW} textarea").value`,
	);
	const last = (await read(server, w.people.session, w.people.ben)).at(-1)!;
	assert.equal(await textOf(w.people.session, last), "Yes, pizza at noon");
	await say(server, w.people.session, w.people.ben, "The importer drops rows");
	await browser.wait(has(`${WINDOW} ol`, "The importer drops rows"));
	assert.doesNotMatch(await conversation(server, w.people.session), /pizza|lunch|importer drops/);
});

it("hands the agent a message only after picking it and pressing Send to Pi", async () => {
	const { browser, server } = w.page;
	await browser.click(`${WINDOW} li:last-child button`);
	await browser.wait(`document.activeElement === document.querySelector("${WINDOW} input:checked")`);
	const label = await browser.evaluate<string>(`document.activeElement.getAttribute("aria-label")`);
	assert.equal(label, "Include the message from Ben: The importer drops rows");
	assert.doesNotMatch(await conversation(server, w.people.session), /importer drops/);
	await browser.type(`${WINDOW} [data-people-chat-sharer] textarea`, "Find out why.");
	// Someone who goes on to Pi's message box while it is sent stays there.
	await browser.evaluate(`(() => {
		document.querySelector("${WINDOW} [data-people-chat-sharer] button[type=submit]").click();
		document.querySelector("[data-composer] [contenteditable], [data-composer] textarea").focus();
	})()`);
	await browser.wait(has(`${WINDOW} li:last-child`, "Sent to Pi by Ada"));
	await browser.wait(`!document.querySelector("${WINDOW} [data-people-chat-sharer]")`);
	assert.ok(await browser.evaluate(`document.activeElement.closest("[data-composer]") !== null`));
	await idle(server, w.people.session);
	const said = await conversation(server, w.people.session);
	assert.match(said, /Find out why\..*The importer drops rows/);
	assert.doesNotMatch(said, /pizza|lunch/);
});

it("stays open over a reload, but asks for the password again", async () => {
	const { browser } = w.page;
	await browser.reload();
	await browser.wait(`document.querySelector("${WINDOW} ${UNLOCK}")`);
	const kept = await browser.evaluate<string>("JSON.stringify({ ...localStorage, ...sessionStorage })");
	assert.doesNotMatch(kept, /correct horse|pizza/);
	await browser.click(`${WINDOW} header button:last-child`);
	await browser.wait(`!document.querySelector("${WINDOW}")`);
	assert.ok(await browser.evaluate(`document.activeElement === document.querySelector("${TOGGLE}")`));
});

it("lets the agent ask, and gives it what a person picked but never the password", async () => {
	const { browser, server } = w.page;
	const { session, ada } = w.people;
	await ask(server, session, ada, "Read what we agreed on.");
	await browser.wait(`document.querySelector("[data-people-chat-ask=card] button:last-child")`);
	await browser.screenshot(join(process.env.SHOTS ?? "/tmp", "people-chat-ask-card.png"));
	await browser.click("[data-people-chat-ask=card] button:last-child");
	await browser.wait(`document.querySelector("${SHEET} ${UNLOCK}")`);
	await enter(SHEET, PASSWORD);
	await browser.wait(has(SHEET, "Yes, pizza at noon"));
	await browser.click(`${SHEET} li:nth-child(2) input`);
	await browser.type(`${SHEET} [data-people-chat-sharer] textarea`, "Order it.");
	// Another request makes the page read this one again: what was picked and written stays.
	await other("other");
	await new Promise((done) => setTimeout(done, 1000));
	const kept = `[document.querySelectorAll("${SHEET} input:checked").length, document.querySelector("${SHEET} [data-people-chat-sharer] textarea")?.value]`;
	assert.deepEqual(await browser.evaluate(kept), [1, "Order it."]);
	await browser.screenshot(join(process.env.SHOTS ?? "/tmp", "people-chat-ask-sheet.png"));
	// Read again while the messages are on their way: the reply still gets in, and nothing goes twice.
	await browser.evaluate(`document.querySelector("${SHEET} [data-people-chat-sharer] button[type=submit]").click()`);
	for (let count = 0; count < 5; count++) await other(`meanwhile ${count}`);
	await browser.wait(`!document.querySelector("[data-people-chat-ask]")`);
	await idle(server, session);
	const said = await conversation(server, session);
	assert.match(said, /Yes, pizza at noon/);
	assert.doesNotMatch(said, /lunch|correct horse/);
});

it("keeps the place of someone reading back, and the badge until they are at the end", async () => {
	const { browser, server } = w.page;
	const { session, ben } = w.people;
	await browser.click(TOGGLE);
	await browser.wait(`document.querySelectorAll("${WINDOW} li").length === 3`);
	for (let count = 0; count < 55; count++) await say(server, session, ben, `note ${count}`);
	await browser.wait(has(`${WINDOW} ol`, "note 54"));
	const rows = `document.querySelector("${WINDOW} [data-people-chat-rows]")`;
	await browser.wait(`${rows}.scrollTop + ${rows}.clientHeight > ${rows}.scrollHeight - 40`);
	await browser.wait(`!document.querySelector("[data-people-chat-new]")`);
	await browser.reload();
	await browser.wait(`document.querySelector("${WINDOW} ${UNLOCK}")`);
	await enter(WINDOW, PASSWORD);
	await browser.wait(`document.querySelectorAll("${WINDOW} li").length === 50`);
	await browser.evaluate(`${rows}.scrollTop = 0`);
	await browser.click(`${WINDOW} [data-people-chat-rows] > button`);
	await browser.wait(`document.querySelectorAll("${WINDOW} li").length === 58`);
	await browser.evaluate(`${rows}.scrollTop = 0`);
	await browser.wait(`document.querySelector("${WINDOW} li p").innerText !== "…"`);
	await say(server, session, ben, "below the fold");
	await browser.wait(`document.querySelector("[data-people-chat-new='1']")`);
	assert.ok(await browser.evaluate(`${rows}.scrollTop < 40`));
	await browser.evaluate(`${rows}.scrollTop = ${rows}.scrollHeight`);
	await browser.wait(`!document.querySelector("[data-people-chat-new]")`);
	await browser.click(TOGGLE);
});

it("starts over with a new password, and drops what was there", async () => {
	const { browser, server } = w.page;
	const { session, ada } = w.people;
	await browser.click(TOGGLE);
	// The sheet's password holds for the page; the lock forgets it.
	await browser.click(`${WINDOW} [data-people-chat-lock]`);
	await browser.click(`${WINDOW} summary`);
	await browser.click(`${WINDOW} details button`);
	const first = `${WINDOW} [data-people-chat-gate=start] label:nth-of-type(1) input`;
	const second = `${WINDOW} [data-people-chat-gate=start] label:nth-of-type(2) input`;
	await browser.type(first, "too short");
	await browser.type(second, "too short");
	await browser.enter();
	await browser.wait(has(WINDOW, "At least 12 characters"));
	await browser.type(first, " no longer");
	await browser.enter();
	await browser.wait(has(WINDOW, "not the same"));
	await browser.type(second, " no longer");
	await browser.enter();
	await browser.type(`${WINDOW} textarea`, "fresh start");
	await browser.enter();
	await browser.wait(has(`${WINDOW} ol`, "fresh start"));
	assert.equal((await read(server, session, ada)).length, 1);
	// A page still on the old password can't write into the new chat.
	await assert.rejects(say(server, session, ada, "sealed with the old key"));
	await asCaller(server, session, ada, (chat, own) => chat.startOver!({ salt: "an older lock" }, own));
	assert.equal((await read(server, session, ada)).length, 1);
});

it("drops what was picked when someone else starts over, and starts a chat from the agent's request", async () => {
	const { browser, server } = w.page;
	const { session, ada, ben } = w.people;
	await browser.click(`${WINDOW} li:last-child button`);
	await browser.wait(`document.querySelectorAll("${WINDOW} input:checked").length === 1`);
	await asCaller(server, session, ada, async (chat, own) => {
		const lock = await until(chat.lock!, (now) => now !== null, own);
		await chat.startOver!({ salt: lock!.salt }, own);
	});
	await browser.wait(`document.querySelector("${WINDOW} [data-people-chat-gate=start]")`);
	await ask(server, session, ada, "Ask us to set the chat up.");
	await browser.wait(`document.querySelector("[data-people-chat-ask=card] button:last-child")`);
	await browser.click("[data-people-chat-ask=card] button:last-child");
	const field = (at: number) => `${SHEET} [data-people-chat-gate=start] label:nth-of-type(${at}) input`;
	await browser.type(field(1), "a third password");
	await browser.type(field(2), "a third password");
	await browser.enter();
	await browser.wait(`!document.querySelector("${SHEET}") && !document.querySelector("[data-people-chat-ask=card]")`);
	await idle(server, session);
	assert.doesNotMatch(await conversation(server, session), /a third password/);
	// The window has the new chat's key from the sheet, and nothing picked.
	await browser.wait(`document.querySelector("${WINDOW} textarea")`);
	assert.equal(await browser.evaluate(`document.querySelector("${WINDOW} [data-people-chat-sharer]") === null`), true);
	assert.deepEqual(await read(server, session, ben), []);
});

it("covers nothing on a phone until it is opened, and closes with a press outside", async () => {
	const { browser } = w.page;
	await browser.size({ width: 390, height: 780, phone: true });
	await browser.reload();
	await browser.wait(`document.querySelector("${TOGGLE}")`);
	assert.equal(await browser.evaluate(`document.querySelector("${WINDOW}") === null`), true);
	await browser.click(TOGGLE);
	await browser.wait(`document.querySelector("${WINDOW} ${UNLOCK}")`);
	assert.ok(await browser.evaluate(`document.documentElement.scrollWidth <= innerWidth`));
	assert.ok(
		await browser.evaluate(
			`document.querySelector("${WINDOW}").getBoundingClientRect().bottom <= document.querySelector("[data-composer]").getBoundingClientRect().top`,
		),
	);
	await browser.evaluate(`document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }))`);
	await browser.wait(`!document.querySelector("${WINDOW}")`);
});
