// Message Actions in a real Pi and Chromium. Needs `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx, type SessionId } from "@earendil-works/pi-roam/v1";
import { ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import { BROWSER_SKIP, type Browser, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { mouse, pause, press, PROMPT } from "./hands.ts";
import { worktree } from "./worktree.ts";
import type { EntryId } from "@earendil-works/pi-roam/v1/worker";
import { Rewind, Runs } from "../src/own.ts";
import { eventually, FIRST, LATER, QUESTIONS, type World, world } from "./world.ts";

let opened: World | undefined;
afterEach(async () => {
	const page = opened?.page;
	opened = undefined;
	await page?.close(ctx);
});

const EDIT = "[data-message-actions-edit]";
const DIALOG = "[data-message-actions-dialog]";
const FORK = "[data-message-actions-fork]";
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

describe("copy", { skip: BROWSER_SKIP }, () => {
	const COPY = "[data-message-actions-copy]";
	/** Lets the test read the clipboard. Chromium denies what such a grant leaves out: a press's write is in it too. */
	const allow = ({ browser }: World) =>
		browser.callBrowser("Browser.grantPermissions", {
			permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"],
			browserContextId: browser.context,
		});
	const pressCopy = async ({ browser }: World, message: string) => {
		const { x, y, width, height } = await browser.box(`${message} ${COPY}`);
		const at = { x: x + width / 2, y: y + height / 2 };
		await mouse(browser, "Pressed", at);
		await mouse(browser, "Released", at);
		await browser.wait(there(`${message} [data-message-actions-copy=copied]`));
	};
	const clipboard = ({ browser }: World) => browser.evaluate<string>("navigator.clipboard.readText()");

	it("copies the message as it was sent, its quote and line breaks too", async () => {
		const w = await chat({ turns: 1 });
		const { browser } = w;
		await allow(w);
		const words = "> It checks the **header** first\n\nWhy?\n\n1. One  two\n2. `a`\n3. b\n4. c\n5. d\n6. e\n7. f\n8. g";
		await w.say(words);
		await browser.wait(`document.querySelectorAll("${COPY}").length === 2`);
		await pause(300);
		const second = await browser.evaluate<string>(
			`"[data-scroll-anchor='" + [...document.querySelectorAll("[data-transcript-user=own]")].at(-1).closest("[data-scroll-anchor]").dataset.scrollAnchor + "']"`,
		);
		await browser.evaluate(`document.querySelector(${JSON.stringify(`${second} ${COPY}`)}).scrollIntoView({ block: "center" })`);
		await pause(300);
		await pressCopy(w, second);
		assert.equal(await clipboard(w), words);
		await browser.wait(`document.querySelectorAll("[data-message-actions-copy=idle]").length === 2`);
		noErrors(w);
	});

	it("stands before the pencil, which stays at the message's end", async () => {
		const { browser } = await chat({ turns: 1 });
		await browser.wait(there(EDIT));
		const [copy, edit, message] = [await browser.box(COPY), await browser.box(EDIT), await browser.box("[data-transcript-user=own]")];
		assert.ok(copy.x + copy.width <= edit.x, JSON.stringify({ copy, edit }));
		assert.ok(Math.abs(edit.x + edit.width - message.x - message.width) < 1, JSON.stringify({ edit, message }));
	});

	it("is there under another person's messages, for someone who may not edit", async () => {
		const w = await chat({ role: "participant", turns: 1 });
		const { browser } = w;
		await allow(w);
		await browser.wait(there(`[data-transcript-user=person] ${COPY}`));
		const [copy, message] = [await browser.box(COPY), await browser.box("[data-transcript-user=person]")];
		assert.ok(Math.abs(copy.x - message.x) < 1, JSON.stringify({ copy, message }));
		await pressCopy(w, "[data-transcript-user=person]");
		assert.equal(await clipboard(w), QUESTIONS[0]);
		assert.equal(await count(browser, EDIT), 0);
	});

	it("says so when the browser refuses", async () => {
		const { browser } = await chat({ turns: 1 });
		await browser.wait(there(COPY));
		await browser.evaluate(`navigator.clipboard.write = () => Promise.reject(new Error("refused"))`);
		await click(browser, COPY);
		await browser.wait(there("[data-message-actions-copy=failed]"));
		assert.equal(await browser.evaluate(`document.querySelector("${COPY}").getAttribute("aria-label")`), "Couldn't copy");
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
		await browser.wait(there("[data-message-actions-files=none]"));
		assert.equal(await browser.evaluate(enabled("[data-message-actions-revert]")), false);
		await browser.wait(enabled("[data-message-actions-keep]"));
		await click(browser, "[data-message-actions-keep]");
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

	/** Types a draft, asks to edit the second message, and presses for it right after `atPress`. */
	const draftAndPress = async ({ browser }: World, atPress = "") => {
		await browser.wait(`document.querySelectorAll("${EDIT}").length === 2`);
		await browser.evaluate(`document.querySelector("${PROMPT}").focus()`);
		await browser.call("Input.insertText", { text: "A draft" });
		await click(browser, EDIT, 1);
		await browser.wait(enabled("[data-message-actions-keep]"));
		await browser.evaluate(`{ ${atPress}; document.querySelector("[data-message-actions-keep]").click(); }`);
	};
	/** Lets `sends` more messages of `page` out, then none: each later one closes the connection, until `online`. */
	const offline = (sends: number, page = "window") => `{
		const { prototype } = ${page}.WebSocket;
		const { send } = prototype;
		let left = ${sends};
		${page}.online = () => void (prototype.send = send);
		prototype.send = function (data) {
			if (left > 0) send.call(this, data);
			left -= 1;
			if (left <= 0) ${page}.setTimeout(() => this.close());
		};
	}`;
	const reload = async ({ browser }: World) => {
		await browser.evaluate("window.before = true");
		await browser.call("Page.reload");
		await browser.wait(`window.before === undefined && ${there(PROMPT)}`);
	};
	const both = `${QUESTIONS[1]}\nA draft`;
	const read = (page = "window") => `(${page}.document.querySelector("${PROMPT}")?.innerText.trim().replace(/\\n+/g, "\\n") ?? "")`;
	const drafted = ({ browser }: World) => browser.evaluate<string>(read());
	const handed = `Object.keys(localStorage).some((key) => key.includes("handed-draft"))`;
	const rewound = (w: World) => eventually(async () => (await w.main()) !== ROOT_MAIN);

	it("brings the message and the draft back when the page goes before the new composer shows", async () => {
		const w = await chat();
		const { browser } = w;
		await draftAndPress(w, offline(1));
		await rewound(w);
		assert.notEqual(await drafted(w), both);
		await reload(w);
		await browser.wait(`${read()} === ${JSON.stringify(both)}`);
		assert.equal(await count(browser, EDIT), 1);
		await browser.wait(`!${handed}`);
		await reload(w);
		await browser.wait(`${read()} !== ""`);
		await pause(500);
		assert.equal(await drafted(w), both, "once");
		noErrors(w);
	});

	it("brings them back when the connection drops before the answer", async () => {
		const w = await chat();
		const { browser } = w;
		await draftAndPress(w, offline(1));
		await rewound(w);
		await browser.evaluate("online()");
		await browser.wait(`${read()} === ${JSON.stringify(both)}`);
	});

	it("gives a draft to the conversation its own rewind made, not to another's", async () => {
		const w = await chat();
		const { browser } = w;
		await draftAndPress(w, offline(0));
		await browser.wait(handed);
		await reload(w);
		await browser.wait(`document.querySelectorAll("${EDIT}").length === 2 && ${read()} === "A draft"`);
		assert.equal(await browser.evaluate(handed), true, "the rewind could still come");
		assert.equal(await w.main(), ROOT_MAIN);
		const link = await w.page.server.client(w.page.as, ctx);
		const entry = Number(await browser.evaluate(`document.querySelectorAll("${EDIT}")[1].dataset.messageActionsEdit`)) as EntryId;
		await link.root(async (own) => {
			const rewind = await own.get(Rewind, { session: w.session });
			const { last } = await rewind.look!({ conversation: ROOT_MAIN, entry }, own);
			await rewind.rewind!({ conversation: ROOT_MAIN, entry, last, id: "another" }, own);
		}, ctx);
		await browser.wait(`document.querySelectorAll("${EDIT}").length === 1 && !${handed}`);
		await pause(300);
		assert.equal(await drafted(w), "");
		noErrors(w);
	});

	it("gives it to one of two tabs, also when the other comes later", async () => {
		const w = await chat();
		const { browser } = w;
		await draftAndPress(w, offline(0));
		await browser.wait(handed);
		// The other tab opens with the draft on its way, and hears of the rewind only after this one took it.
		await browser.evaluate("void (window.other = window.open(location.href))");
		await browser.wait(`${read("other")} === "A draft" && other.document.querySelectorAll("${EDIT}").length === 2`);
		await browser.evaluate(offline(0, "other"));
		await browser.evaluate("online()");
		await browser.wait(enabled("[data-message-actions-keep]"));
		await click(browser, "[data-message-actions-keep]");
		await browser.wait(`${read()} === ${JSON.stringify(both)} && !${handed}`);
		assert.equal(await browser.evaluate(`other.document.querySelectorAll("${EDIT}").length`), 2);
		await browser.evaluate("other.online()");
		await browser.wait(`other.document.querySelectorAll("${EDIT}").length === 1 && ${read("other")} !== ""`);
		await pause(500);
		assert.equal(await browser.evaluate(read("other")), both);
		await reload(w);
		await browser.wait(`${read()} !== ""`);
		assert.equal(await drafted(w), both);
	});

	it("gives each of two tabs that press at once its own draft, or none", async () => {
		const w = await chat();
		const { browser } = w;
		const queue = (page: string) => `{
			const { prototype } = ${page}.WebSocket;
			const { send } = prototype;
			const queued = [];
			${page}.deliver = () => {
				prototype.send = send;
				for (const [socket, data] of queued) send.call(socket, data);
			};
			prototype.send = function (data) { queued.push([this, data]); };
		}`;
		const records = `Object.keys(localStorage).filter((key) => key.includes("handed-draft")).length`;
		await browser.wait(`document.querySelectorAll("${EDIT}").length === 2`);
		// A page opens another only after a person did something in it.
		await press(browser, "End");
		await browser.evaluate("void (window.other = window.open(location.href))");
		await browser.wait(`other.document.querySelectorAll("${EDIT}").length === 2 && other.document.querySelector("${PROMPT}") !== null`);
		await browser.evaluate(`{
			other.document.querySelector("${PROMPT}").focus();
			other.document.execCommand("insertText", false, "Another draft");
			other.document.querySelectorAll("${EDIT}")[1].click();
		}`);
		await browser.wait(`other.document.querySelector("[data-message-actions-keep]")?.matches(":not(:disabled)") === true`);
		await draftAndPress(w, queue("window"));
		await browser.wait(`${records} === 1`);
		await browser.evaluate(`{ ${queue("other")}; other.document.querySelector("[data-message-actions-keep]").click(); }`);
		await browser.wait(`${records} === 2`);
		await browser.evaluate("deliver()");
		await rewound(w);
		await browser.evaluate("other.deliver()");
		await browser.wait(`${read()} === ${JSON.stringify(both)} && ${records} === 0`);
		await browser.wait(`other.document.querySelectorAll("${EDIT}").length === 1`);
		await reload(w);
		await browser.wait(`${read()} !== ""`);
		assert.equal(await drafted(w), both);
	});

	it("forgets a rewind that never came once the chat goes on, or a record it can't read", async () => {
		const w = await chat();
		const { browser } = w;
		await draftAndPress(w, offline(0));
		await browser.wait(handed);
		const key = await browser.evaluate<string>(`Object.keys(localStorage).find((key) => key.includes("handed-draft"))`);
		await reload(w);
		await browser.wait(`document.querySelectorAll("${EDIT}").length === 2 && ${read()} === "A draft"`);
		assert.equal(await browser.evaluate(handed), true, "the rewind could still come");
		await w.say("Go on");
		await browser.wait(`!${handed}`);
		await browser.evaluate(`localStorage.setItem(${JSON.stringify(key)}, '{"id":"x"}')`);
		await reload(w);
		await browser.wait(`!${handed}`);
		assert.equal(await drafted(w), "A draft");
		noErrors(w);
	});

	it("keeps the saved draft when the rewind is refused and browser storage is full", async () => {
		const folder = worktree();
		const w = await chat({ folder });
		const { browser } = w;
		const long = "A long draft. ".repeat(100).trim();
		await browser.evaluate(`document.querySelector("${PROMPT}").focus()`);
		await browser.call("Input.insertText", { text: long });
		writeFileSync(join(folder, "a.txt"), "agent\n");
		await click(browser, EDIT, 1);
		await browser.wait(there("[data-message-actions-files=ready]"));
		await browser.evaluate(`{
			let size = 1 << 22;
			for (let at = 0; size >= 64; at += 1) try { localStorage.setItem("full" + at, "x".repeat(size)); } catch { size >>= 1; }
		}`);
		writeFileSync(join(folder, "new.txt"), "mine\n");
		await click(browser, "[data-message-actions-revert]");
		await browser.wait(there("[data-message-actions-problem]"));
		await reload(w);
		await browser.wait(`${read()} === ${JSON.stringify(long)}`);
		noErrors(w);
	});

	it("goes back to the very start from the first message, and again after that", async () => {
		const w = await chat();
		const { browser } = w;
		await browser.wait(`document.querySelectorAll("${EDIT}").length === 2`);
		await click(browser, EDIT, 0);
		await browser.wait(enabled("[data-message-actions-keep]"));
		await click(browser, "[data-message-actions-keep]");
		await browser.wait(`document.querySelectorAll("${EDIT}").length === 0 && (document.querySelector("${PROMPT}")?.innerText.trim() ?? "") !== ""`);
		assert.deepEqual(await said(w), []);
		await browser.evaluate(`document.querySelector("${PROMPT}").focus()`);
		await press(browser, "Enter");
		await browser.wait(`document.querySelectorAll("[data-transcript-answer] time").length === 1`);
		assert.deepEqual(await said(w), [QUESTIONS[0], FIRST]);
		await browser.wait(there(EDIT));
		await click(browser, EDIT, 0);
		await browser.wait(enabled("[data-message-actions-keep]"));
		await click(browser, "[data-message-actions-cancel]");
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
		await browser.wait(there("[data-message-actions-files=ready]"));
		assert.match(await text(browser, "[data-message-actions-files]"), /^2 files/);
		await click(browser, "[data-message-actions-revert]");
		await eventually(async () => (await w.main()) !== ROOT_MAIN || (await browser.evaluate(there("[data-message-actions-problem]"))));
		assert.equal(await text(browser, "[data-message-actions-problem]"), "");
		assert.equal(readFileSync(join(folder, "a.txt"), "utf8"), "first\n");
		assert.throws(() => readFileSync(join(folder, "new.txt")));
		await eventually(async () => (await text(browser, PROMPT)) === QUESTIONS[0]);
		noErrors(w);
	});

	it("shows what the next press reverts after files changed behind the dialog", async () => {
		const folder = worktree();
		const w = await chat({ folder, turns: 1 });
		const { browser } = w;
		writeFileSync(join(folder, "a.txt"), "agent\n");
		await browser.wait(there(EDIT));
		await click(browser, EDIT, 0);
		await browser.wait(there("[data-message-actions-files=ready]"));
		assert.match(await text(browser, "[data-message-actions-files]"), /^1 file /);
		writeFileSync(join(folder, "new.txt"), "mine\n");
		await click(browser, "[data-message-actions-revert]");
		await browser.wait(`${there("[data-message-actions-problem]")} && ${enabled("[data-message-actions-revert]")}`);
		assert.match(await text(browser, "[data-message-actions-problem]"), /nothing was reverted/);
		assert.match(await text(browser, "[data-message-actions-files]"), /^2 files /);
		assert.equal(await w.main(), ROOT_MAIN);
		assert.equal(readFileSync(join(folder, "new.txt"), "utf8"), "mine\n");
		await click(browser, "[data-message-actions-revert]");
		await eventually(async () => (await w.main()) !== ROOT_MAIN);
		assert.ok(!existsSync(join(folder, "new.txt")));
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
		await browser.wait(there("[data-message-actions-files=none]"));
		await pause(300);
		const box = await browser.box(DIALOG);
		assert.ok(box.x >= 0 && box.x + box.width <= PHONE.width, JSON.stringify(box));
		noErrors(w);
	});
});

describe("a skill's chip", { skip: BROWSER_SKIP }, () => {
	const CARD = "[data-message-actions-skill]";
	const SKILL = '[data-mention-type="pi.prompt.skill"]';
	const DRAFTED = `${PROMPT} ${SKILL}`;
	const SENT = `[data-transcript-user] ${SKILL}`;
	const VIEW = "[data-message-actions-skill-open]";
	const DESCRIPTION = "Review a diff for wrong results and lost data.";

	/** A folder with the skill `review`, in a folder of another name: the name is the file's to say, and `@review` finds no folder. */
	const withSkill = (folder = worktree()) => {
		mkdirSync(join(folder, ".pi/skills/diff-check"), { recursive: true });
		writeFileSync(
			join(folder, ".pi/skills/diff-check/SKILL.md"),
			`---\nname: review\ndescription: ${DESCRIPTION}\n---\n\nStart with the verdict.\n`,
		);
		return folder;
	};
	const pick = async ({ browser }: World) => {
		await browser.wait(there(PROMPT));
		await browser.evaluate(`document.querySelector("${PROMPT}").focus()`);
		await browser.call("Input.insertText", { text: "Use @review" });
		await browser.wait(`document.querySelector("[role=listbox]")?.innerText.includes("Review a diff")`);
		await press(browser, "Enter");
		await browser.wait(there(DRAFTED));
		await pause(200);
	};
	const pressAt = async (browser: Browser, selector: string) => {
		const { x, y, width, height } = await browser.box(selector);
		const at = { x: x + width / 2, y: y + height / 2 };
		await mouse(browser, "Pressed", at);
		await mouse(browser, "Released", at);
	};
	const read = (browser: Browser) => browser.wait(there("[data-message-actions-skill-text=read]"));

	it("shows in the composer what the skill does, and opens its file beside the chat", async () => {
		const w = await chat({ folder: withSkill(), turns: 1 });
		const { browser } = w;
		await pick(w);
		const row = await browser.box(PROMPT);
		await pressAt(browser, DRAFTED);
		await read(browser);
		assert.equal((await text(browser, CARD)).replace(/\n+/g, "\n"), `review\n${DESCRIPTION}\nView instructions`);
		// The card has the focus, no part of it: its description would show a ring.
		await browser.wait(`document.activeElement?.matches("${CARD}")`);
		assert.deepEqual(await browser.box(PROMPT), row, "the composer stands still");
		await pressAt(browser, DRAFTED);
		await browser.wait(`!${there(CARD)}`);
		await pause(300);
		assert.equal(await count(browser, CARD), 0, "a second press closes it");
		await pressAt(browser, DRAFTED);
		await browser.wait(enabled(VIEW));
		await pressAt(browser, VIEW);
		await browser.wait(`!${there(CARD)} && document.body.innerText.includes("Start with the verdict.")`);
		assert.match(await browser.evaluate("decodeURIComponent(location.href)"), /pi\.files\.file.*diff-check\/SKILL\.md/);
		assert.equal(await count(browser, DRAFTED), 1, "the draft is as it was");
		noErrors(w);
	});

	it("goes by keyboard in the composer, and the focus returns to the text", async () => {
		const w = await chat({ folder: withSkill(), turns: 1 });
		const { browser } = w;
		await pick(w);
		for (let step = 0; step < 3 && !(await browser.evaluate(there(`${PROMPT} [data-selected]`))); step += 1) await press(browser, "ArrowLeft");
		await browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40, modifiers: 1 });
		await read(browser);
		await press(browser, "Escape");
		await browser.wait(`!${there(CARD)} && document.activeElement?.matches("${PROMPT}")`);
		noErrors(w);
	});

	it("shows it in a sent message too, also by keyboard", async () => {
		const w = await chat({ folder: withSkill(), turns: 1 });
		const { browser } = w;
		await pick(w);
		await press(browser, "Enter");
		await browser.wait(there(SENT));
		await browser.wait(`document.querySelectorAll("[data-transcript-answer] time").length === 2`);
		await pause(300);
		await pressAt(browser, SENT);
		await read(browser);
		assert.match(await text(browser, CARD), new RegExp(DESCRIPTION));
		await press(browser, "Escape");
		await browser.wait(`!${there(CARD)}`);
		assert.equal(await browser.evaluate(`document.activeElement?.getAttribute("role") + document.activeElement?.textContent.trim()`), "button@review");
		await press(browser, "Enter");
		await browser.wait(enabled(VIEW));
		await click(browser, VIEW);
		await browser.wait(`document.body.innerText.includes("Start with the verdict.")`);
		noErrors(w);
	});

	it("says so when the skill is gone", async () => {
		const folder = withSkill();
		const w = await chat({ folder, turns: 1 });
		const { browser } = w;
		await pick(w);
		writeFileSync(join(folder, ".pi/skills/diff-check/SKILL.md"), "---\nname: other\ndescription: Another.\n---\n");
		await pause(1_500);
		await pressAt(browser, DRAFTED);
		await browser.wait(enabled(VIEW));
		await click(browser, VIEW);
		await browser.wait(`document.querySelector("${CARD}")?.innerText.includes("The agent finds no skill")`);
		assert.match(await text(browser, CARD), /No description is available/);
	});

	it("shows the description before a session exists, without a file to open", async () => {
		const w = await chat({ turns: 1 });
		const { browser } = w;
		withSkill(w.page.server.home);
		await w.page.open("/?app=pi.coding.app");
		await pick(w);
		await pressAt(browser, DRAFTED);
		await read(browser);
		assert.equal((await text(browser, CARD)).replace(/\n+/g, "\n"), `review\n${DESCRIPTION}`);
		noErrors(w);
	});
});

// These type commands into real shells: only where such a shell reaches nothing of the person's (`npm run test:terminal`).
const TERMINAL_SKIP = BROWSER_SKIP || (process.env.PI_ROAM_SANDBOX === "1" ? false : "terminal tests run only in the sandbox (npm run test:terminal)");

describe("the run button", { skip: TERMINAL_SKIP }, () => {
	const RUN = "[data-message-actions-run]";
	const answer = (folder: string) =>
		`Then:\n\n\`\`\`sh\ncd ${folder}\npwd > where.txt\nread -r line\necho "got $line" > got.txt\n\`\`\`\n\n\`\`\`ts\nrun();\n\`\`\`\n\n` +
		`\`\`\`bash\nfor name in one two; do\n  echo $name >> ${folder}/loop.txt\ndone\n\`\`\``;

	it("stands before Copy in shell blocks alone, and runs the block in a terminal beside the chat", async () => {
		const folder = worktree();
		const w = await chat({ folder, turns: 1, script: [answer(folder)] });
		const { browser } = w;
		await browser.wait(`document.querySelectorAll("${RUN}").length === 2`);
		const order = await browser.evaluate<string[]>(
			`[...document.querySelector("[data-code-snippet]").querySelectorAll("button")].sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x).map((button) => button.getAttribute("aria-label"))`,
		);
		assert.match(order.join(), /^Run in terminal,Copy/);
		assert.ok(!existsSync(join(folder, "where.txt")), "nothing runs unasked");
		await click(browser, RUN, 0);
		await browser.wait(there("[data-terminals-pane]"));
		await eventually(async () => existsSync(join(folder, "where.txt")));
		assert.equal(readFileSync(join(folder, "where.txt"), "utf8").trim(), folder);
		// `read` waits for the person: the block's next line is not its answer, and `line` no program, as it is in fish.
		await pause(1_000);
		assert.ok(!existsSync(join(folder, "got.txt")));
		await click(browser, RUN, 1);
		await eventually(async () => existsSync(join(folder, "loop.txt")) && readFileSync(join(folder, "loop.txt"), "utf8") === "one\ntwo\n");
		noErrors(w);
	});

	it("goes by each block's own language where two show the same, and runs a here-document's text as text", async () => {
		const folder = worktree();
		const block = (language: string, code: string) => `Next:\n\n\`\`\`${language}\n${code}\n\`\`\``;
		const same = `echo "x$BASH_VERSION" > ${folder}/same.txt`;
		const here = `cat > ${folder}/here.txt <<'END'\n$ touch ${folder}/ran\nEND`;
		const w = await chat({ folder, turns: 1, script: [[block("text", same), block("bash", same), block("fish", same), block("bash", here)].join("\n\n")] });
		const { browser } = w;
		await browser.wait(there(RUN));
		const runs = `[...document.querySelectorAll("[data-code-snippet]")].map((block) => block.querySelector("${RUN}") !== null)`;
		assert.deepEqual(await browser.evaluate(runs), [false, true, true, true]);
		const wrote = async (file: string) => {
			await eventually(async () => existsSync(join(folder, file)) && readFileSync(join(folder, file), "utf8").endsWith("\n"));
			return readFileSync(join(folder, file), "utf8");
		};
		await click(browser, RUN, 0);
		assert.match(await wrote("same.txt"), /^x\d/);
		await click(browser, RUN, 2);
		assert.equal(await wrote("here.txt"), `$ touch ${folder}/ran\n`);
		assert.ok(!existsSync(join(folder, "ran")));
		noErrors(w);
	});

	it("runs a block in the shell it is written for, whichever the person's is", async () => {
		const folder = worktree();
		const w = await chat({ folder, turns: 1 });
		const link = await w.page.server.client(w.page.as, ctx);
		const run = (text: string, syntax: "posix" | "fish") =>
			link.root(async (own) => (await own.get(Runs, { session: w.session })).run!({ conversation: ROOT_MAIN, text, syntax }, own), ctx);
		const wrote = async (file: string, expected: string) => {
			await eventually(async () => existsSync(join(folder, file)));
			await pause(200);
			assert.equal(readFileSync(join(folder, file), "utf8"), expected);
		};
		// In fish `read -r line` starts a program named `line`.
		const bin = join(folder, "bin");
		mkdirSync(bin);
		writeFileSync(join(bin, "line"), `#!/bin/sh\ntouch ${folder}/started\n`, { mode: 0o755 });
		await run(`PATH=${bin}:$PATH\necho asked > asked.txt\nread -r line\n`, "posix");
		await wrote("asked.txt", "asked\n");
		await pause(1_000);
		assert.ok(!existsSync(join(folder, "started")));
		await run('x="a!b!!"\necho "$x ${BASH_VERSION:+bash}" > bash.txt', "posix");
		await wrote("bash.txt", "a!b!! bash\n");
		await run("set -l x 1 2\necho (count $x) $FISH_VERSION[1] | string match -q '2 *'; and echo fish > fish.txt", "fish");
		await wrote("fish.txt", "fish\n");
		noErrors(w);
	});

	it("makes room at Pi's limit of eight by closing its own oldest terminal that waits at its prompt", async () => {
		const folder = worktree();
		const w = await chat({ folder, turns: 1 });
		const link = await w.page.server.client(w.page.as, ctx);
		const run = (text: string) =>
			link.root(async (own) => (await own.get(Runs, { session: w.session })).run!({ conversation: ROOT_MAIN, text, syntax: "posix" }, own), ctx);
		const opened = [await run("sleep 300")];
		for (let number = 1; number <= 9; number += 1) {
			opened.push(await run(`echo ${number} >> count.txt`));
			await eventually(async () => existsSync(join(folder, "count.txt")) && readFileSync(join(folder, "count.txt"), "utf8").endsWith(`${number}\n`));
			await pause(300);
		}
		assert.equal(new Set(opened.map(({ terminal }) => terminal)).size, 10);
		noErrors(w);
	});

	it("is not there for someone who may only watch the machine", async () => {
		const w = await chat({ role: "participant", turns: 1, script: ["```sh\nls\n```"] });
		await w.browser.wait(there("[data-code-snippet]"));
		await pause(800);
		assert.equal(await count(w.browser, RUN), 0);
	});

	it("runs nothing with hidden characters in it, and says so", async () => {
		const folder = worktree();
		const w = await chat({ folder, turns: 1, script: [`\`\`\`sh\ntouch ${folder}/a\u200b.txt\n\`\`\``] });
		await w.browser.wait(there(RUN));
		await click(w.browser, RUN);
		await w.browser.wait(there("[data-message-actions-error]"));
		assert.match(await text(w.browser, "[data-message-actions-error]"), /hidden control characters/);
	});
});
