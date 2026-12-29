// Unsent messages in the sidebar, in a real Pi 1.10.0 as released and Chromium: a new thread's draft as a card that leads
// back to its start screen, the mark on a session's card, what makes them go, and where nothing is shown at all.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, type Browser, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { away, card, hover, link, names, noErrors, rail, still, style, tab } from "./page.ts";
import type { World } from "./world.ts";

type Rail = World & { readonly browser: Browser };

const FIELD = "[data-composer-field] [data-message]";
const START = "[data-coding-start-composer]";
const OTHER = "Disk and memory check";
const WORDS = "Compare the two cache layouts and write down which one survives a restart";

const draft = (place: string) => `[data-thread-draft="${place}"]`;
const preview = (place: string) => `${draft(place)} [data-thread-draft-preview]`;
const startAt = (place: string) => `[data-coding-start-composer="${place}"] ${FIELD}`;
const written = (field = FIELD) => `document.querySelector('${field}')?.innerText.trim()`;
const gone = (selector: string) => `!document.querySelector('${selector}')`;
const cards = `document.querySelectorAll("[data-thread-draft]").length`;
const pause = (browser: Browser, ms: number) => browser.evaluate(`new Promise((done) => setTimeout(done, ${ms}))`);

async function write(browser: Browser, field: string, text: string): Promise<void> {
	await browser.wait(`document.querySelector('${field}')`);
	await browser.click(field);
	await browser.wait(`document.activeElement?.matches("[data-message]")`);
	await browser.call("Input.insertText", { text });
}

/** Empties the field as a person does: all selected, then Backspace. */
async function clear(browser: Browser, field: string): Promise<void> {
	await browser.click(field);
	for (const press of [
		{ key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2, commands: ["selectAll"] },
		{ key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 },
	]) {
		await browser.call("Input.dispatchKeyEvent", { type: "rawKeyDown", ...press });
		await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...press });
	}
}

async function open(w: Rail, name: string): Promise<void> {
	// Its card comes first: it moves the others down.
	await w.browser.wait(`!${written(`${START} ${FIELD}`)} || document.querySelector("[data-thread-draft] [aria-current]")`);
	await w.browser.click(link(w, name));
	await w.browser.wait(`document.querySelector('${card(w, name)}[data-selected]') && ${gone(START)}`);
}

/** Opens a project's start screen without a page load, as Pi's own links do. */
async function startIn(w: Rail, place: string): Promise<void> {
	await w.browser.evaluate(
		`(() => { const a = document.body.appendChild(Object.assign(document.createElement("a"), { href: "/-/~new/${place}?app=pi.coding.app" })); a.click(); a.remove(); })()`,
	);
	await w.browser.wait(`document.querySelector('${startAt(place)}')`);
}

/** The names of the browser's stored records that hold `text`. */
const records = (browser: Browser, text: string) =>
	browser.evaluate<string[]>(
		`[localStorage, sessionStorage].flatMap((area) => Object.keys(area).filter((key) => area.getItem(key).includes(${JSON.stringify(text)})))`,
	);

describe("an unsent new thread", { skip: BROWSER_SKIP }, () => {
	it("has a Draft card once a thread is opened, which leads back to its text, and goes once it is cleared", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		const before = await names(browser);
		await write(browser, startAt(w.pi), "   ");
		await pause(browser, 200);
		assert.equal(await browser.evaluate(cards), 0, "spaces are no draft");
		await clear(browser, startAt(w.pi));
		await write(browser, startAt(w.pi), WORDS);
		await browser.wait(`document.querySelector('${draft(w.pi)} [aria-current="page"]')`);
		await open(w, OTHER);
		await browser.wait(`document.querySelector('${draft(w.pi)} a:not([aria-current])')`);
		assert.equal(await browser.text(preview(w.pi)), WORDS);
		assert.match(await browser.evaluate(`document.querySelector('${draft(w.pi)}').innerText`), /^No project\s+Draft\s/);
		// It stands as a session's card without a project does.
		const lines = (of: string, name: string) =>
			browser.evaluate<number[]>(`(() => {
				const [card, icon, end, name] = ['${of}', '${of} [aria-hidden]', '${of} :is([data-thread-status], [data-thread-draft-end])', '${of} ${name}'].map((s) => document.querySelector(s).getBoundingClientRect());
				return [card.height, card.left, icon.left, icon.top - card.top, end.right, name.top - card.top].map(Math.round);
			})()`);
		assert.deepEqual(await lines(draft(w.pi), "[data-thread-draft-preview]"), await lines(card(w, OTHER), "[data-coding-row-name]"));
		// The same document all along: no load, which would have lost the card.
		await browser.evaluate("globalThis.same = true");
		await browser.click(`${draft(w.pi)} a`);
		await browser.wait(`${written(startAt(w.pi))} === ${JSON.stringify(WORDS)}`);
		assert.equal(await browser.evaluate("globalThis.same"), true);
		await clear(browser, startAt(w.pi));
		await browser.wait(gone("[data-thread-drafts]"));
		await open(w, OTHER);
		assert.equal(await browser.evaluate(cards), 0);
		assert.deepEqual(await names(browser), before, "no session was made");
		noErrors(w);
	});

	it("loses its card with a reload, never its text: the composer has it, and then the card is back", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await write(browser, startAt(w.pi), WORDS);
		await open(w, OTHER);
		await browser.wait(`document.querySelector('${draft(w.pi)}')`);
		await browser.reload();
		await browser.wait(`document.querySelector('${card(w, OTHER)}[data-selected]') && document.querySelector('${FIELD}')`);
		await pause(browser, 400);
		assert.equal(await browser.evaluate(cards), 0);
		await browser.click("[data-coding-new]");
		await browser.wait(`${written(startAt(w.pi))} === ${JSON.stringify(WORDS)}`);
		await browser.wait(`document.querySelector('${preview(w.pi)}')?.textContent === ${JSON.stringify(WORDS)}`);
		noErrors(w);
	});

	it("is one per starting place, under its name and in its filter, each card with its own words", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		const [shop, docs] = [w.at.get("webshop")!, w.at.get("field-guide")!];
		await write(browser, startAt(w.pi), WORDS);
		// Straight from one start screen to the next: the words stay with the screen they were written on.
		await startIn(w, shop);
		await write(browser, startAt(shop), `Sort  the favourites\n${"by the day they were added ".repeat(12)}`);
		await startIn(w, docs);
		await write(browser, startAt(docs), "Rewrite the setup page");
		// A place picked in it is not where it started.
		await browser.click("[data-coding-start-places] button");
		const option = `[...document.querySelectorAll('[role="option"]')].find((e) => e.textContent.includes("webshop"))`;
		await browser.wait(option);
		await browser.evaluate(`${option}.click()`);
		await browser.wait(`document.querySelector("[data-coding-start-places]").textContent.includes("webshop")`);
		await open(w, OTHER);
		await browser.wait(`${cards} === 3`);
		const shown = await browser.evaluate<string[][]>(
			`[...document.querySelectorAll("[data-thread-draft]")].map((e) => [e.dataset.threadDraft, e.querySelector("a > span > span:nth-of-type(2)").textContent, e.querySelector("[data-thread-draft-preview]").textContent])`,
		);
		assert.deepEqual(shown.map(([place, name]) => [place, name]), [[w.pi, "No project"], [docs, "field-guide"], [shop, "webshop"]]);
		assert.deepEqual([shown[0]![2], shown[1]![2]], [WORDS, "Rewrite the setup page"]);
		const long = shown[2]![2]!;
		assert.ok(long.startsWith("Sort the favourites by the day") && long.endsWith("…") && long.length <= 121, long);
		assert.equal(await style(browser, preview(shop), "textOverflow"), "ellipsis");
		await browser.click("[data-thread-filter]");
		await browser.click(`[data-thread-choice="${shop}"]`);
		await browser.wait(`${cards} === 1 && document.querySelector('${draft(shop)}')`);
		await browser.click("[data-thread-scope]");
		await browser.wait(`${cards} === 3`);
		await browser.click(`${draft(docs)} a`);
		await browser.wait(`${written(startAt(docs))} === "Rewrite the setup page" && document.querySelector('${draft(docs)} [aria-current]')`);
		noErrors(w);
	});

	it("keeps the last words written in the very moment the screen changes, under their own place", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		const shop = w.at.get("webshop")!;
		await write(browser, startAt(w.pi), "First");
		await browser.evaluate(`(() => {
			document.execCommand("insertText", false, " and last");
			const a = document.body.appendChild(Object.assign(document.createElement("a"), { href: "/-/~new/${shop}?app=pi.coding.app" }));
			a.click(); a.remove();
		})()`);
		await browser.wait(`document.querySelector('${startAt(shop)}')`);
		await browser.wait(`document.querySelector('${preview(w.pi)}')?.textContent === "First and last"`);
		assert.equal(await browser.evaluate(cards), 1);
		assert.equal(await browser.evaluate(written(startAt(shop))!), "");
		await browser.click(`${draft(w.pi)} a`);
		await browser.wait(`${written(startAt(w.pi))} === "First and last"`);
		noErrors(w);
	});

	it("names a file and a long pasted text by their chips, never by the text inside", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await browser.click(startAt(w.pi));
		const paste = (fill: string) =>
			browser.evaluate(`(() => {
				const data = new DataTransfer();
				${fill};
				document.querySelector('${startAt(w.pi)}').dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
			})()`);
		await paste(`data.items.add(new File(["made up"], "measurements.csv", { type: "text/csv" }))`);
		await browser.wait(`document.querySelector('${preview(w.pi)}')?.textContent.includes("measurements.csv")`);
		await paste(`data.setData("text/plain", "marmalade\\n".repeat(400))`);
		await browser.wait(`document.querySelector('${startAt(w.pi)} [data-chip-kind="paste"]')`);
		await open(w, OTHER);
		const line = await browser.text(preview(w.pi));
		assert.match(line, /^Upload measurements\.csv .*Pasted 401 lines$/);
		assert.ok(!line.includes("marmalade"), line);
		await browser.click(`${draft(w.pi)} a`);
		await browser.wait(`document.querySelectorAll('${startAt(w.pi)} [data-chip-id]').length === 2`);
		noErrors(w);
	});

	it("loses its card as it is sent, and its session's card has no mark", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		const before = await browser.evaluate<string[]>(`[...document.querySelectorAll("[data-thread-card]")].map((e) => e.dataset.threadCard)`);
		await write(browser, startAt(w.pi), "Say done");
		await open(w, OTHER);
		await browser.click(`${draft(w.pi)} a`);
		await browser.wait(`${written(startAt(w.pi))} === "Say done"`);
		await browser.click(startAt(w.pi));
		await browser.enter();
		await browser.wait(`${gone(START)} && ${gone("[data-thread-drafts]")} && document.querySelector('[data-thread-card][data-selected]')`);
		const made = await browser.evaluate<string>(`document.querySelector('[data-thread-card][data-selected]').dataset.threadCard`);
		assert.ok(!before.includes(made), "a new session");
		await browser.wait(`/^ok$/m.test(document.body.innerText)`);
		assert.equal(await browser.evaluate(gone("[data-thread-unsent]")), true);
		await open(w, OTHER);
		assert.equal(await browser.evaluate(cards), 0);
		noErrors(w);
	});
});

describe("an unsent message in a session", { skip: BROWSER_SKIP }, () => {
	it("marks that session's card alone, without its words, until it is cleared or sent", async () => {
		const w = await rail({ viewport: DESKTOP, script: ["Done."] });
		const { browser } = w;
		const name = "Refactor product grid";
		const mark = `${card(w, name)} [data-thread-unsent]`;
		await open(w, name);
		await write(browser, FIELD, "Also the footer");
		await browser.wait(`document.querySelector('${mark}')`);
		await open(w, OTHER);
		await browser.wait(`document.querySelector('${FIELD}')`);
		assert.equal(await browser.text(mark), "Draft");
		assert.equal(await browser.evaluate(`document.querySelectorAll("[data-thread-unsent]").length`), 1);
		assert.equal(await browser.evaluate(cards), 0, "no card of its own");
		assert.ok(!(await browser.evaluate<string>(`document.querySelector("[data-coding-sidebar]").innerText`)).includes("Also the footer"));
		const [box, slot, outer] = [await browser.box(mark), await browser.box(`${card(w, name)} [data-thread-status]`), await browser.box(card(w, name))];
		assert.ok(box.x + box.width <= slot.x && Math.round(outer.height) === 78, JSON.stringify([box, slot, outer]));
		await open(w, name);
		await browser.wait(`${written()} === "Also the footer"`);
		await clear(browser, FIELD);
		await browser.wait(gone(mark));
		await write(browser, FIELD, "Say done");
		await browser.wait(`document.querySelector('${mark}')`);
		await browser.enter();
		await browser.wait(gone("[data-thread-unsent]"));
		noErrors(w);
	});
});

describe("where a draft isn't told for certain", { skip: BROWSER_SKIP }, () => {
	/** Puts a made-up composer with words in it on the page. */
	const place = (browser: Browser, html: string) =>
		browser.evaluate(`void document.body.append(Object.assign(document.createElement("div"), { className: "made-up", innerHTML: ${JSON.stringify(html)} }))`);
	const editor = '<div data-composer-field><div data-message>Made up</div></div>';

	it("shows none: other markup, a subagent's or a thing's composer in a session, an id that is none", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		const id = w.at.get(OTHER)!;
		await place(browser, `<div data-coding-session="${id}"><div data-coding-view="x">${editor}</div></div>`);
		await place(browser, `<div data-coding-session="${id}"><div data-message>Made up</div></div>`);
		await place(browser, `<div data-coding-start-composer="${w.at.get("webshop")}"><div data-composer-field><p>Made up</p></div></div>`);
		await place(browser, `<div data-coding-start-composer="">${editor}</div>`);
		await place(browser, editor);
		await pause(browser, 400);
		assert.equal(await browser.evaluate(`document.querySelector("[data-thread-draft], [data-thread-unsent]") === null`), true);
		// The same page tells them once the markup is Pi's.
		await place(browser, `<div data-coding-session="${id}">${editor}</div>`);
		await place(browser, `<div data-coding-start-composer="${w.at.get("webshop")}">${editor}</div>`);
		await browser.wait(`document.querySelector('${card(w, OTHER)} [data-thread-unsent]') && ${cards} === 1`);
	});

	it("shows no card at a place where the reader may start no session", async () => {
		const w = await rail({ viewport: DESKTOP, reader: true });
		await place(w.browser, `<div data-coding-start-composer="${w.at.get("webshop")}">${editor}</div>`);
		await place(w.browser, `<div data-coding-session="${w.at.get(OTHER)}">${editor}</div>`);
		await w.browser.wait(`document.querySelector('${card(w, OTHER)} [data-thread-unsent]')`);
		await pause(w.browser, 600);
		assert.equal(await w.browser.evaluate(cards), 0);
	});
});

describe("a draft's words", { skip: BROWSER_SKIP }, () => {
	it("are in Pi's own record alone: not in what the page sends, its address, its history or its console", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await browser.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `globalThis.sent = [];
				const note = (data) => sent.push(typeof data === "string" ? data : data instanceof ArrayBuffer || ArrayBuffer.isView(data) ? new TextDecoder().decode(data) : String(data));
				const send = WebSocket.prototype.send; WebSocket.prototype.send = function (data) { note(data); return send.call(this, data); };
				const get = globalThis.fetch; globalThis.fetch = function (to, init) { note(String(to?.url ?? to)); note(init?.body); return get.call(this, to, init); };
				const beacon = navigator.sendBeacon; navigator.sendBeacon = function (to, data) { note(String(to)); note(data); return beacon.call(this, to, data); };`,
		});
		await browser.reload();
		await write(browser, startAt(w.pi), WORDS);
		await open(w, OTHER);
		await write(browser, FIELD, "Marmalade for the session");
		await browser.wait(`document.querySelector("[data-thread-unsent]") && document.querySelector('${draft(w.pi)}')`);
		await browser.click(`${draft(w.pi)} a`);
		await browser.wait(`${written(startAt(w.pi))} === ${JSON.stringify(WORDS)}`);
		await pause(browser, 1_000);
		const sent = await browser.evaluate<string[]>("sent");
		assert.ok(sent.some((text) => text.includes(w.at.get(OTHER)!)), "the page's calls are heard");
		for (const words of ["Compare the two", "Marmalade"]) {
			assert.deepEqual(sent.filter((text) => text.includes(words)), []);
			assert.deepEqual((await records(browser, words)).map((name) => name.split(":")[2]), ["pi.transcript.draft"]);
			assert.ok(!(await browser.evaluate<string>("location.href + document.title + JSON.stringify(history.state)")).includes(words));
			assert.ok(!browser.console.some((line) => String(line).includes(words)));
		}
		noErrors(w);
	});
});

describe("a draft's card", { skip: BROWSER_SKIP }, () => {
	it("is reached and opened by keyboard, looks plain, hovered and current, and speaks German", async () => {
		const w = await rail({ viewport: DESKTOP, language: "de" });
		const { browser } = w;
		await write(browser, startAt(w.pi), WORDS);
		await open(w, OTHER);
		await away(browser);
		const at = `${draft(w.pi)} a`;
		assert.match(await browser.evaluate(`document.querySelector('${at}').innerText`), /^Kein Projekt\s+Entwurf\s/);
		assert.equal(await browser.evaluate(`document.querySelector("[data-thread-drafts]").ariaLabel`), "Entwürfe");
		const plain = await style(browser, at, "backgroundColor");
		assert.equal(await style(browser, at, "textDecorationLine"), "none");
		await hover(browser, draft(w.pi));
		const hovered = await style(browser, at, "backgroundColor");
		await away(browser);
		await browser.evaluate(`document.querySelector("[data-coding-new]").focus()`);
		await tab(browser);
		assert.equal(await browser.evaluate(`document.activeElement === document.querySelector('${at}')`), true);
		assert.equal(await style(browser, at, "outlineStyle"), "solid");
		await browser.enter();
		await browser.wait(`${written(startAt(w.pi))} === ${JSON.stringify(WORDS)} && document.querySelector('${at}[aria-current]')`);
		assert.equal(new Set([plain, hovered, await style(browser, at, "backgroundColor")]).size, 3);
		noErrors(w);
	});

	it("closes a phone's drawer, also over its own start screen", async () => {
		const w = await rail({ viewport: PHONE });
		const { browser } = w;
		const drawer = async () => {
			await browser.click("[data-coding-rail-open]");
			await browser.wait(`document.querySelector("[data-coding-drawer]") && document.querySelector('${draft(w.pi)}')`);
			await still(browser, draft(w.pi));
		};
		await browser.back();
		await browser.wait(gone("[data-coding-drawer]"));
		await write(browser, startAt(w.pi), WORDS);
		await drawer();
		assert.ok((await browser.box(`${draft(w.pi)} a`)).height >= 44);
		await browser.click(`${draft(w.pi)} a`);
		await browser.wait(gone("[data-coding-drawer]"));
		assert.equal(await browser.evaluate(written(startAt(w.pi))!), WORDS);
		await drawer();
		await browser.click(link(w, OTHER));
		await browser.wait(`${gone("[data-coding-drawer]")} && ${gone(START)}`);
		await drawer();
		await browser.click(`${draft(w.pi)} a`);
		await browser.wait(`${gone("[data-coding-drawer]")} && ${written(startAt(w.pi))} === ${JSON.stringify(WORDS)}`);
		noErrors(w);
	});
});
