// The window on the page: one's own password, being let in and letting others in, writing, handing the agent a message in two steps, and the form the agent's
// tool opens.

import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx, Question, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import { agentAsks, callAnswer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import type { KeyId } from "../src/contract.ts";
import { peopleChatPlugin } from "../src/plugin.ts";
import { AskForChat } from "../src/request.ts";
import {
	ANSWER,
	asCaller,
	ask,
	conversation,
	idle,
	keysOf,
	letIn,
	notes,
	PASSWORD,
	pageWorld,
	read,
	say,
	setUp,
	start,
	startOver,
	texts,
} from "./world.ts";

let w: Awaited<ReturnType<typeof pageWorld>>;
const TOGGLE = "[data-people-chat-toggle]";
const WINDOW = "[data-people-chat]";
const UNLOCK = "[data-people-chat-gate=unlock]";
const NEW = "[data-people-chat-gate=new]";
const WAITING = "[data-people-chat-gate=waiting]";
/** A message in the window: the notes between them are rows too. */
const ROW = `${WINDOW} li[data-people-chat-message]`;
const SHEET = "[data-people-chat-ask=sheet]";
const has = (selector: string, text: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.innerText.includes(${JSON.stringify(text)})`;
const CALL = callAnswer("codemode", {
	code: 'return await tools.firstpick__people_chat__ask({ why: "What you agreed on about the rows." })',
});

before(async () => {
	w = await pageWorld({
		viewport: { width: 1500, height: 900, phone: false },
		script: [ANSWER, CALL, "I asked for it.", ANSWER],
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

/** Types into the two fields of a new password. */
const choose = async (root: string, password: string) => {
	for (const at of [1, 2]) await w.page.browser.type(`${root} ${NEW} label:nth-of-type(${at}) input`, password);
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
	await browser.wait(`document.activeElement === document.querySelector("${WINDOW} ${NEW} input")`);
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

it("takes a password of one's own, and opens the chat once someone in it hands over its key", async () => {
	const { browser, server } = w.page;
	const { session, ben } = w.people;
	const second = `${WINDOW} ${NEW} label:nth-of-type(2) input`;
	await choose(WINDOW, "too short");
	await browser.wait(has(WINDOW, "At least 12 characters"));
	await browser.type(`${WINDOW} ${NEW} label:nth-of-type(1) input`, " no longer");
	await browser.enter();
	await browser.wait(has(WINDOW, "not the same"));
	await browser.type(second, " no longer");
	await browser.enter();
	await browser.wait(`document.querySelector("${WINDOW} ${WAITING}")`);
	assert.equal(await browser.evaluate(`document.body.innerText.includes("lunch order")`), false);
	await letIn(server, session, ben);
	await browser.wait(has(WINDOW, "Is the lunch order in?"));
	await browser.wait(has(`${WINDOW} [data-people-chat-note=joined]`, "Ada can now read this chat"));
	await browser.wait(`!document.querySelector("[data-people-chat-new]")`);
	await browser.wait(focused(`${WINDOW} textarea`));
});

it("asks for the password again once locked, and takes a new one for a forgotten one", async () => {
	const { browser, server } = w.page;
	const { session, ben } = w.people;
	await browser.click(`${WINDOW} [data-people-chat-lock]`);
	await browser.wait(focused(`${WINDOW} ${UNLOCK} input`));
	assert.equal(await browser.evaluate(`document.body.innerText.includes("lunch order")`), false);
	await enter(WINDOW, "not the password");
	await browser.wait(has(WINDOW, "That is not your"));
	await enter(WINDOW, "too short no longer");
	await browser.wait(focused(`${WINDOW} textarea`));
	await browser.click(`${WINDOW} [data-people-chat-lock]`);
	await browser.click(`${WINDOW} [data-people-chat-forgot]`);
	await choose(WINDOW, PASSWORD);
	await browser.wait(`document.querySelector("${WINDOW} ${WAITING}")`);
	await letIn(server, session, ben);
	await browser.wait(has(WINDOW, "Is the lunch order in?"));
	assert.deepEqual(await notes(server, session, ben), ["Ben started", "Ada joined", "Ada again"]);
});

it("lets others in without a press, and gives the chat a new key when one of them loses access", async () => {
	const { browser, server } = w.page;
	const { session, ben, vic } = w.people;
	await setUp(server, session, vic);
	await asCaller(server, session, vic, async (chat, own) => until(chat.grants!, (grants) => grants.length === 1, own));
	assert.deepEqual(await texts(server, session, vic), ["Is the lunch order in?"]);
	await browser.wait(has(`${WINDOW} ol`, "Vic can now read this chat"));
	const store = await thingsStore(server.host, ctx);
	const workspace = session as string as WorkspaceId;
	await store.unsetRole({ workspace, party: { kind: "person", person: vic.person } }, ctx);
	await browser.wait(has(`${WINDOW} ol`, "Vic no longer has access. The chat has a new key."));
	assert.equal((await keysOf(server, session, ben)).size, 2);
	await browser.wait(has(WINDOW, "Is the lunch order in?"));
});

it("sends with Enter to the people, and shows what the others write", async () => {
	const { browser, server } = w.page;
	await browser.type(`${WINDOW} textarea`, "Yes, pizza at noon");
	await browser.enter();
	await browser.wait(
		`${has(`${WINDOW} ol`, "Yes, pizza at noon")} && !document.querySelector("${WINDOW} textarea").value`,
	);
	assert.equal((await texts(server, w.people.session, w.people.ben)).at(-1), "Yes, pizza at noon");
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
	await browser.evaluate(`document.querySelectorAll("${SHEET} li[data-people-chat-message] input")[1].click()`);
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
	await browser.wait(`document.querySelectorAll("${ROW}").length === 3`);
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
	await browser.wait(`document.querySelectorAll("${ROW}").length === 58`);
	await browser.evaluate(`${rows}.scrollTop = 0`);
	await browser.wait(`document.querySelector("${ROW} p").innerText !== "…"`);
	await say(server, session, ben, "below the fold");
	await browser.wait(`document.querySelector("[data-people-chat-new='1']")`);
	assert.ok(await browser.evaluate(`${rows}.scrollTop < 40`));
	await browser.evaluate(`${rows}.scrollTop = ${rows}.scrollHeight`);
	await browser.wait(`!document.querySelector("[data-people-chat-new]")`);
	await browser.click(TOGGLE);
});

it("starts over once nobody can read it any more, and drops what was there", async () => {
	const { browser, server } = w.page;
	const { session, ada, ben } = w.people;
	await browser.click(TOGGLE);
	await browser.click(`${WINDOW} [data-people-chat-lock]`);
	await browser.click(`${WINDOW} [data-people-chat-forgot]`);
	await choose(WINDOW, "a third password");
	await browser.wait(has(`${WINDOW} ${WAITING}`, "Can let you in: Ben"));
	assert.equal(await browser.evaluate(`document.querySelector("${WINDOW} ${WAITING} button") === null`), true);
	await setUp(server, session, ben, "Ben's new password");
	await browser.wait(`document.querySelector("${WINDOW} [data-people-chat-gate=lost] button")`);
	await browser.click(`${WINDOW} [data-people-chat-gate=lost] button`);
	await browser.click(`${WINDOW} [data-people-chat-gate=start] button`);
	await browser.type(`${WINDOW} textarea`, "fresh start");
	await browser.enter();
	await browser.wait(has(`${WINDOW} ol`, "fresh start"));
	assert.equal((await read(server, session, ada)).length, 1);
	// Ben has a key pair already: he is let in without opening anything.
	await browser.wait(has(`${WINDOW} ol`, "Ben can now read this chat"));
	assert.deepEqual(await texts(server, session, ben), ["fresh start"]);
	await asCaller(server, session, ada, (chat, own) =>
		chat.startOver!({ epoch: "an older key" as KeyId, older: true }, own),
	);
	assert.equal((await read(server, session, ada)).length, 1);
});

it("drops what was picked when someone else starts over, and starts a chat from the agent's request", async () => {
	const { browser, server } = w.page;
	const { session, ada, ben } = w.people;
	await browser.click(`${ROW} button`);
	await browser.wait(`document.querySelectorAll("${WINDOW} input:checked").length === 1`);
	// Ada and Ben forgot their passwords on other pages: this one asks her for the new one.
	await startOver(server, session, ada, ben);
	await enter(WINDOW, PASSWORD);
	await browser.wait(`document.querySelector("${WINDOW} [data-people-chat-gate=start]")`);
	// Not by the script, which counts answers: the agent reads what was sent before and its notice in one turn or two.
	await agentAsks(server.host, session, AskForChat, { input: {}, why: "To set the chat up." }, ctx);
	await browser.wait(`document.querySelector("[data-people-chat-ask=card] button:last-child")`);
	await browser.click("[data-people-chat-ask=card] button:last-child");
	await browser.wait(`document.querySelector("${SHEET} [data-people-chat-gate=start] button")`);
	await browser.click(`${SHEET} [data-people-chat-gate=start] button`);
	await browser.wait(`!document.querySelector("${SHEET}") && !document.querySelector("[data-people-chat-ask=card]")`);
	await idle(server, session);
	// The window opens the new chat too, with nothing picked.
	await browser.wait(`document.querySelector("${WINDOW} textarea")`);
	assert.equal(await browser.evaluate(`document.querySelector("${WINDOW} [data-people-chat-sharer]") === null`), true);
	assert.deepEqual(await read(server, session, ben), []);
});

it("counts a message as new while a dialog covers the window, until the dialog is gone", async () => {
	const { browser, server } = w.page;
	await browser.wait(has(`${WINDOW} ol`, "Ben can now read this chat"));
	await browser.click("[data-coding-here]");
	await browser.settled("[role=dialog] [data-sheet-close]");
	await say(server, w.people.session, w.people.ben, "Written behind a dialog");
	await browser.wait(has(`${WINDOW} ol`, "Written behind a dialog"));
	assert.ok(await browser.evaluate(`document.querySelector("[data-people-chat-new='1']") !== null`));
	await browser.click("[role=dialog] [data-sheet-close]");
	await browser.wait(`!document.querySelector("[data-people-chat-new]")`);
});

it("counts a message as new while something covers its text alone", async () => {
	const { browser, server } = w.page;
	// Over the list but for a strip at its end and one at its start, as the Overview plugin's card can lie.
	await browser.evaluate(`(() => {
		const { left, top, width, height } = document.querySelector("${WINDOW} [data-people-chat-rows]").getBoundingClientRect();
		const cover = document.body.appendChild(document.createElement("div"));
		cover.id = "cover";
		cover.style = "position:fixed;z-index:1000;left:" + (left + 60) + "px;top:" + top + "px;width:" + width + "px;height:" + (height - 8) + "px";
		const find = document.elementFromPoint;
		window.looks = 0;
		document.elementFromPoint = (x, y) => { window.looks++; return find.call(document, x, y); };
	})()`);
	await say(server, w.people.session, w.people.ben, "Written under a card");
	await browser.wait(has(`${WINDOW} ol`, "Written under a card"));
	await browser.evaluate("window.looks = 0");
	const dot = `document.querySelector("[data-people-chat-new='1']")`;
	await browser.wait(`window.looks > 2 || !${dot}`);
	assert.ok(await browser.evaluate(`${dot} !== null`));
	await browser.evaluate(`document.querySelector("#cover").remove()`);
	await browser.wait(`!document.querySelector("[data-people-chat-new]")`);
	await browser.evaluate("delete document.elementFromPoint");
});

it("stores a message once when its answer is lost and it is sent again", async () => {
	const { browser, server } = w.page;
	const { session, ada } = w.people;
	const before = (await read(server, session, ada)).length;
	// The link goes right after the message, whose frame is larger than those that only confirm something.
	const loseAnswer = `(() => {
		const { send } = WebSocket.prototype;
		WebSocket.prototype.send = function (data) {
			send.call(this, data);
			if (data.byteLength < 100) return;
			WebSocket.prototype.send = send;
			this.close();
		};
	})()`;
	await browser.type(`${WINDOW} textarea`, "Only once");
	await browser.evaluate(loseAnswer);
	await browser.enter();
	await browser.wait(has(`${WINDOW} ol`, "Only once"));
	const field = `document.querySelector("${WINDOW} textarea")`;
	await browser.wait(`!document.querySelector("${WINDOW} form button[type=submit]").disabled`);
	assert.equal(await browser.evaluate(`${field}.value`), "Only once");
	await browser.type(`${WINDOW} textarea`, "");
	await browser.enter();
	await browser.wait(`${field}.value === ""`);
	assert.equal((await read(server, session, ada)).length, before + 1);
	// Edited after a lost answer, the same words again are another message, also when the field was never empty.
	await browser.type(`${WINDOW} textarea`, "Said twice");
	await browser.evaluate(loseAnswer);
	await browser.enter();
	await browser.wait(has(`${WINDOW} ol`, "Said twice"));
	await browser.wait(`!document.querySelector("${WINDOW} form button[type=submit]").disabled`);
	await browser.type(`${WINDOW} textarea`, " changed");
	await browser.evaluate(`${field}.select()`);
	await browser.call("Input.insertText", { text: "Said twice" });
	assert.equal(await browser.evaluate(`${field}.value`), "Said twice");
	await browser.enter();
	await browser.wait(`${field}.value === ""`);
	assert.equal((await read(server, session, ada)).length, before + 3);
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

it("opens over the chat from another view on a phone, and looks pressed only while it shows", async () => {
	const { browser } = w.page;
	const pressed = (on: boolean) => `document.querySelector("${TOGGLE}").getAttribute("aria-pressed") === "${on}"`;
	await browser.wait(pressed(false));
	await browser.click("[data-coding-add]");
	const files = `[...document.querySelectorAll("[data-things-row-sheet] button")].find((each) => each.innerText === "Files")`;
	await browser.wait(files);
	await browser.evaluate(`${files}.click()`);
	await browser.wait(`document.querySelector("[data-transcript]")?.checkVisibility() !== true`);
	await browser.wait(`!document.querySelector("[data-things-row-sheet]")`);
	await browser.click(TOGGLE);
	await browser.wait(`document.querySelector("${WINDOW} ${UNLOCK}")?.checkVisibility() && ${pressed(true)}`);
	await browser.wait(`document.querySelector("${WINDOW}").contains(document.activeElement)`);
	await browser.click(TOGGLE);
	await browser.wait(`!document.querySelector("${WINDOW}") && ${pressed(false)}`);
});
