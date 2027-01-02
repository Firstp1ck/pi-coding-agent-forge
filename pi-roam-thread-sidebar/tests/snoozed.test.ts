// Snoozing in a real Pi and Chromium: the menu on a card and in the row menu, a time of one's own, the shelf, waking by
// hand and by the clock, and where the focus goes. Needs `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx, type EpochMs, sessionOf, uuidv7 } from "@earendil-works/pi-roam/v1";
import type { InputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { BROWSER_SKIP, type Browser, DESKTOP, PHONE, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SettlementStore } from "../src/settlement-store.ts";
import { SNOOZED as SNOOZED_MARK } from "../src/snooze.ts";
import { away, card, hover, link, names, noErrors, openMenu, rail, still } from "./page.ts";
import type { World } from "./world.ts";

type Rail = World & { readonly browser: Browser };

const name = "Require login for uploads";
const other = "Refactor product grid";
const SNOOZED = '[data-thread-shelf="snoozed"]';
const HEAD = `${SNOOZED} > button`;
const MENU = "[data-thread-snooze-menu]";
const DIALOG = "[data-thread-snooze-dialog]";
const choice = (id: string) => `[data-thread-snooze-choice="${id}"]`;
const active = (browser: Browser) => names(browser, "[data-thread-list] > ul");
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const press = async (browser: Browser, key: "Enter" | "Escape") => {
	const code = { key, code: key, windowsVirtualKeyCode: key === "Enter" ? 13 : 27 };
	await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...code, ...(key === "Enter" ? { text: "\r" } : {}) });
	await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...code });
};
const left = (w: Rail, of: string) => w.browser.wait(`!document.querySelector('[data-thread-list] > ul ${card(w, of)}')`);
const back = (w: Rail, of: string) => w.browser.wait(`document.querySelector('[data-thread-list] > ul ${card(w, of)}')`);
const inShelf = (w: Rail, of: string) => w.browser.wait(`document.querySelector('${SNOOZED} ${card(w, of)}')`);
const count = (browser: Browser) => browser.evaluate<string>(`document.querySelector('${HEAD} span:nth-child(2)').textContent`);

/** Opens the menu of the clock on `of`'s card. */
async function clock(w: Rail, of: string): Promise<void> {
	const { browser } = w;
	await hover(browser, card(w, of));
	await browser.wait(`document.querySelector('${card(w, of)} [data-thread-snooze]')?.checkVisibility()`);
	await browser.click(`${card(w, of)} [data-thread-snooze]`);
	await browser.wait(`document.querySelector('${MENU}')`);
	await still(browser, `${MENU} ${choice("forever")}`);
}

async function pick(w: Rail, of: string, id: string): Promise<void> {
	await clock(w, of);
	await w.browser.click(`${MENU} ${choice(id)}`);
	await left(w, of);
}

async function fromRowMenu(w: Rail, of: string, action: string): Promise<void> {
	await openMenu(w, of);
	const item = `[data-coding-menu] [data-coding-action="firstpick.thread-sidebar.${action}"]`;
	await still(w.browser, item);
	await w.browser.click(item);
}

/** Types into a field as React hears it. */
const fill = (browser: Browser, selector: string, value: string) =>
	browser.evaluate(`(() => {
		const field = document.querySelector('${selector}');
		Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value").set.call(field, ${JSON.stringify(value)});
		field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
	})()`);

/** Lets the page's clock be put ahead (`window.ahead`, in ms) and holds its half-minute timer, for `tick` to fire. */
const holdTime = (browser: Browser) =>
	browser.evaluate(`(() => {
		const [Real, every] = [Date, window.setInterval];
		window.ahead = 0;
		window.ticks = [];
		window.Date = class extends Real {
			constructor(...at) { if (at.length === 0) super(Real.now() + window.ahead); else super(...at); }
			static now() { return Real.now() + window.ahead; }
		};
		window.setInterval = (call, ms, ...rest) => ms === 30_000 ? window.ticks.push(call) : every(call, ms, ...rest);
	})()`);
const ahead = (browser: Browser, ms: number) => browser.evaluate(`void (window.ahead += ${ms})`);
const tick = (browser: Browser) => browser.evaluate(`window.ticks.forEach((call) => call())`);
const timeLeft = (w: Rail, of: string) => w.browser.evaluate<string>(`document.querySelector('${card(w, of)} [data-thread-left] > :nth-child(2)').textContent`);

/** Makes `of`'s snooze end in `ms`. */
const endsIn = (w: Rail, of: string, ms: number) =>
	w.page.server.host.root(
		async (own) =>
			(await own.get(SettlementStore, {})).snooze(
				{ person: w.page.as.person, session: sessionOf(w.at.get(of)!), until: (Date.now() + ms) as EpochMs, failed: false },
				own,
			),
		ctx,
	);

/** Waits until nothing is left of `of`'s snooze. */
async function over(w: Rail, of: string): Promise<void> {
	const session = sessionOf(w.at.get(of)!);
	const kept = () =>
		w.page.server.host.root(
			async (own) => (await (await own.get(SettlementStore, {})).snoozes.of.page({ person: w.page.as.person }, 50, own)).items.some((each) => each.session === session),
			ctx,
		);
	for (let tries = 0; tries < 60 && (await kept()); tries++) await pause(50);
	assert.equal(await kept(), false);
}

describe("Snoozed", { skip: BROWSER_SKIP }, () => {
	it("takes a session from the clock on its card and gives it back by hand; there is no shelf while it is empty", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		const before = await active(browser);
		assert.equal(await browser.evaluate(`document.querySelector('${SNOOZED}')`), null);
		await clock(w, name);
		const offered = await browser.evaluate<string[]>(`[...document.querySelectorAll('${MENU} [data-thread-snooze-choice]')].map((e) => e.innerText)`);
		assert.ok(offered.some((words) => /^In 1 hour\s+\d{1,2}:\d\d$/.test(words)), `${offered}`);
		assert.ok(offered.some((words) => /^Next week|^Tomorrow/.test(words)));
		assert.deepEqual(offered.slice(-2), ["Indefinitely", "Custom…"]);
		await browser.click(`${MENU} ${choice("after-180")}`);
		await left(w, name);
		assert.equal(await count(browser), "1", "its number shows while it is folded");
		assert.deepEqual(await names(browser, SNOOZED), []);
		await pick(w, other, "forever");
		await browser.click(HEAD);
		await inShelf(w, other);
		assert.deepEqual(await names(browser, SNOOZED), [name, other], "the next to wake first");
		assert.deepEqual(
			await browser.evaluate(`[...document.querySelectorAll('${SNOOZED} [data-thread-left] > :nth-child(2)')].map((e) => e.textContent)`),
			["3h", "∞"],
		);
		assert.equal(Math.round((await browser.box(card(w, name))).height), 36, "one line");
		// Kept over a reload, open too.
		await w.page.open("/?app=pi.coding.app");
		await inShelf(w, name);
		assert.equal(await count(browser), "2");
		await hover(browser, card(w, name));
		await browser.wait(`document.querySelector("[data-thread-hover-card]")?.textContent.includes("Comes back")`);
		await browser.wait(`document.querySelector('${card(w, name)} [data-thread-wake]')?.checkVisibility()`);
		await browser.click(`${card(w, name)} [data-thread-wake]`);
		await back(w, name);
		await fromRowMenu(w, other, "wake");
		await back(w, other);
		await browser.wait(`!document.querySelector('${SNOOZED}')`);
		assert.deepEqual([...(await active(browser))].sort(), [...before].sort());
		noErrors(w);
	});

	it("takes the times from the row menu, and gives the focus to the neighbour", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await fromRowMenu(w, name, "snooze");
		await browser.wait(`document.querySelector('${DIALOG} ${choice("forever")}')`);
		await still(browser, `${DIALOG} ${choice("forever")}`);
		await browser.click(`${DIALOG} ${choice("forever")}`);
		await left(w, name);
		await browser.wait(`!document.querySelector('${DIALOG}')`);
		await browser.wait(`document.activeElement.closest("[data-thread-card]")`);
		noErrors(w);
	});

	it("takes a date and time or a duration of one's own, and says what is wrong with one", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await clock(w, name);
		await browser.click(`${MENU} ${choice("custom")}`);
		await browser.wait(`document.querySelector('${DIALOG} [data-thread-snooze-date]')`);
		await still(browser, `${DIALOG} [data-thread-snooze-go]`);
		await fill(browser, "[data-thread-snooze-date]", "2020-01-01");
		await browser.click("[data-thread-snooze-go]");
		await browser.wait(`document.querySelector('${DIALOG}').innerText.includes("in the future")`);
		await browser.click('[data-thread-snooze-mode="duration"]');
		await browser.wait(`document.querySelector("[data-thread-snooze-amount]")`);
		assert.ok(!(await browser.text(DIALOG)).includes("in the future"));
		await fill(browser, "[data-thread-snooze-amount]", "0");
		await browser.click("[data-thread-snooze-go]");
		await browser.wait(`document.querySelector('${DIALOG}').innerText.includes("positive duration")`);
		await fill(browser, "[data-thread-snooze-amount]", "1,5");
		await fill(browser, "[data-thread-snooze-unit]", "days");
		await browser.click("[data-thread-snooze-go]");
		await left(w, name);
		await browser.wait(`!document.querySelector('${DIALOG}')`);
		await browser.click(HEAD);
		await inShelf(w, name);
		assert.equal(await browser.evaluate(`document.querySelector('${SNOOZED} [data-thread-left] > :nth-child(2)').textContent`), "2d");
		noErrors(w);
	});

	it("says the time left from the moment of a snooze, whenever the others were last told the time", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await pick(w, other, "after-180");
		await holdTime(browser);
		await browser.click(HEAD);
		await inShelf(w, other);
		assert.equal(await timeLeft(w, other), "3h");
		await ahead(browser, 20_000);
		await pick(w, name, "after-60");
		await inShelf(w, name);
		assert.equal(await timeLeft(w, name), "1h");
		await ahead(browser, 61_000);
		await tick(browser);
		await browser.wait(`document.querySelector('${card(w, name)} [data-thread-left] > :nth-child(2)').textContent === "59m"`);
		// Another time for one whose card stays.
		await ahead(browser, 20_000);
		await fromRowMenu(w, other, "snooze");
		await browser.wait(`document.querySelector('${DIALOG} ${choice("after-60")}')`);
		await still(browser, `${DIALOG} ${choice("after-60")}`);
		await browser.click(`${DIALOG} ${choice("after-60")}`);
		await browser.wait(`document.querySelector('${card(w, other)} [data-thread-left] > :nth-child(2)').textContent !== "3h"`);
		assert.equal(await timeLeft(w, other), "1h");
		// The device's clock is put right, back by 20 minutes: 80 are left of the hour.
		await ahead(browser, -20 * 60_000);
		await tick(browser);
		assert.equal(await timeLeft(w, other), "2h");
		noErrors(w);
	});

	it("starts a time of one's own an hour from when it is asked for, however long the times stood open", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await holdTime(browser);
		await fromRowMenu(w, name, "snooze");
		await browser.wait(`document.querySelector('${DIALOG} ${choice("custom")}')`);
		await still(browser, `${DIALOG} ${choice("custom")}`);
		await ahead(browser, 62 * 60_000);
		await browser.click(`${DIALOG} ${choice("custom")}`);
		await browser.wait(`document.querySelector("[data-thread-snooze-date]")`);
		const minutes = await browser.evaluate<number>(
			`(new Date(document.querySelector("[data-thread-snooze-date]").value + "T" + document.querySelector("[data-thread-snooze-time]").value) - new Date()) / 60_000`,
		);
		assert.ok(minutes > 58 && minutes <= 60, `${minutes} minutes`);
		noErrors(w);
	});

	it("gives the keyboard the dialog its menu opened, and the menu's button once that closes, as the details do", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		for (const action of ["snooze", "details"]) {
			// Opened by a press, the menu fades out, and gives the focus back only then.
			await openMenu(w, name);
			const item = `[data-coding-menu] [data-coding-action="firstpick.thread-sidebar.${action}"]`;
			await still(browser, item);
			await browser.wait(`document.querySelector("[data-coding-menu]").getAnimations({ subtree: true }).length === 0`);
			await browser.evaluate(`document.querySelector('${item}').focus()`);
			await press(browser, "Enter");
			await browser.wait(`document.querySelector('[role="dialog"]') && !document.querySelector('[role="menu"]')`);
			// The dialog takes the focus in the next frame.
			await browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
			assert.ok(await browser.evaluate(`document.activeElement.closest('[role="dialog"]') !== null`), `${action}: the focus is in the dialog`);
			await press(browser, "Escape");
			await browser.wait(`!document.querySelector('[role="dialog"]')`);
			assert.ok(await browser.evaluate(`document.activeElement.matches('${card(w, name)} [data-coding-more]')`), `${action}: the focus is back`);
		}
		noErrors(w);
	});

	it("opens no dialog over what the person did since: another menu, its own again, another dialog, another session", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		const MENUS = '[role="menu"]';
		const item = (action: string) => `[data-coding-menu][data-open] [data-coding-action="firstpick.thread-sidebar.${action}"]`;
		// A slow fade: time enough for the next press, whatever the machine is doing.
		await browser.evaluate(`void document.head.append(Object.assign(document.createElement("style"), { textContent: "[data-coding-menu] { transition: opacity 1.5s !important; } [data-coding-menu][data-closed] { opacity: 0; }" }))`);
		const ask = async (action: string) => {
			await browser.wait(`!document.querySelector('${MENUS}')`);
			await hover(browser, card(w, name));
			await browser.click(`${card(w, name)} [data-coding-more]`);
			await browser.wait(`document.querySelector('${item(action)}')`);
			await still(browser, item(action));
			await browser.click(item(action));
			await browser.wait(`document.querySelector("[data-coding-menu][data-closed]")`);
			await browser.evaluate(`void (window.asked = document.querySelector("[data-coding-menu]"))`);
		};
		const more = async (of: string) => {
			await hover(browser, card(w, of));
			await browser.click(`${card(w, of)} [data-coding-more]`);
			await browser.wait(`document.querySelector("[data-coding-menu][data-open]")`);
		};
		const gone = async () => {
			await browser.wait("!window.asked.isConnected");
			await browser.evaluate("new Promise((done) => requestAnimationFrame(() => setTimeout(done)))");
		};
		const dialogs = () => browser.evaluate<number>(`document.querySelectorAll('[role="dialog"]').length`);
		for (const action of ["snooze", "details"]) {
			await ask(action);
			await more(other);
			await gone();
			assert.equal(await dialogs(), 0, `${action}: another menu is open`);
			assert.ok(await browser.evaluate(`document.querySelector("[data-coding-menu][data-open]") !== null`));
			const next = action === "snooze" ? "details" : "snooze";
			await still(browser, item(next));
			await browser.click(item(next));
			await browser.wait(`document.querySelector('[role="dialog"]')`);
			assert.equal(await dialogs(), 1, `${next}: the last one asked for, alone`);
			assert.ok(await browser.evaluate(`document.querySelector('${next === "details" ? "[data-thread-details]" : DIALOG}') !== null`));
			await press(browser, "Escape");
			await browser.wait(`!document.querySelector('[role="dialog"]')`);

			await ask(action);
			await more(name);
			await press(browser, "Escape");
			await gone();
			assert.equal(await dialogs(), 0, `${action}: its menu was opened again and left`);

			const to = action === "snooze" ? other : "Update setup steps";
			await ask(action);
			await browser.click(link(w, to));
			await browser.wait(`location.pathname.includes("${w.at.get(to)}")`);
			await gone();
			assert.equal(await dialogs(), 0, `${action}: another session is open`);
		}
		noErrors(w);
	});

	it("keeps the time being typed while the person edits the menu's times", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await clock(w, name);
		await browser.click(`${MENU} ${choice("custom")}`);
		await browser.wait(`document.querySelector('${DIALOG} [data-thread-snooze-date]')`);
		await still(browser, `${DIALOG} [data-thread-snooze-go]`);
		await browser.click('[data-thread-snooze-mode="duration"]');
		await browser.wait(`document.querySelector("[data-thread-snooze-amount]")`);
		await fill(browser, "[data-thread-snooze-amount]", "0.75");
		await fill(browser, "[data-thread-snooze-unit]", "days");
		await browser.click("[data-thread-snooze-edit]");
		await browser.wait(`document.querySelector("[data-thread-snooze-back]")`);
		await still(browser, "[data-thread-snooze-back]");
		await browser.click("[data-thread-snooze-back]");
		await browser.wait(`document.querySelector("[data-thread-snooze-go]")`);
		assert.deepEqual(
			await browser.evaluate(`["amount", "unit"].map((field) => document.querySelector("[data-thread-snooze-" + field + "]")?.value)`),
			["0.75", "days"],
		);
		noErrors(w);
	});

	it("offers the times the person chose, kept in the browser", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		const option = (id: string) => `[data-thread-snooze-option="${id}"]`;
		await clock(w, name);
		await browser.click(`${MENU} ${choice("custom")}`);
		await browser.wait(`document.querySelector("[data-thread-snooze-edit]")`);
		await still(browser, "[data-thread-snooze-edit]");
		await browser.click("[data-thread-snooze-edit]");
		await browser.wait(`document.querySelector('${option("after-60")}')`);
		await still(browser, `${option("after-60")} button`);
		await browser.click(`${option("after-60")} button`);
		await browser.wait(`!document.querySelector('${option("after-60")}')`);
		await fill(browser, "[data-thread-snooze-amount]", "45");
		await browser.click("[data-thread-snooze-add]");
		await browser.wait(`document.querySelector('${option("after-45")}')`);
		await w.page.open("/?app=pi.coding.app");
		await browser.wait(`document.querySelector('${card(w, name)} [data-thread-branch]')`);
		await clock(w, name);
		assert.match(await browser.text(`${MENU} ${choice("after-45")}`), /In 45 minutes/);
		assert.equal(await browser.evaluate(`document.querySelector('${MENU} ${choice("after-60")}')`), null);
		noErrors(w);
	});

	it("brings a session back on top at its time, marked until the reader opened it and moved on", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await pick(w, other, "forever");
		await endsIn(w, other, 1_500);
		await back(w, other);
		await browser.wait(`document.querySelector('${card(w, other)} [data-thread-woke]')`);
		assert.equal((await active(browser))[1], other, "below the pinned one");
		await browser.click(link(w, other));
		await browser.wait(`document.querySelector('${card(w, other)}[data-selected]')`);
		await pause(500);
		assert.equal((await active(browser))[1], other, "it stays while it is read");
		await browser.click(link(w, name));
		await over(w, other);
		assert.equal(await browser.evaluate(`document.querySelector("[data-thread-woke]")`), null);
		noErrors(w);
	});

	it("marks a woken session beside its status, and keeps it while the reader only filters the list", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		const unread = "Disk and memory check";
		await pick(w, unread, "forever");
		await w.state(unread, 60 * 5, "unread");
		await endsIn(w, unread, 300);
		await browser.wait(`document.querySelector('[data-thread-list] > ul ${card(w, unread)} [data-thread-woke]')`);
		assert.match(await browser.text(`${card(w, unread)} [data-thread-status]`), /Unread/);
		await browser.click(link(w, unread));
		await browser.wait(`document.querySelector('${card(w, unread)}[data-selected]')`);
		await browser.click("[data-thread-filter]");
		await browser.click(`[data-thread-choice="${w.at.get("field-guide")}"]`);
		await browser.wait(`!document.querySelector('${card(w, unread)}')`);
		await pause(500);
		await browser.click("[data-thread-scope]");
		await browser.wait(`document.querySelectorAll("[data-thread-list] > ul [data-thread-card]")[1]?.dataset.threadCard === "${w.at.get(unread)}"`);
		await browser.click(link(w, name));
		await over(w, unread);
		noErrors(w);
	});

	it("knows a woken session as seen from the project folders too", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await pick(w, other, "forever");
		await endsIn(w, other, 300);
		await browser.wait(`document.querySelector('${card(w, other)} [data-thread-woke]')`);
		await browser.click("[data-thread-filter]");
		await browser.click('[data-thread-choice="folders"]');
		await browser.click(`[data-coding-fold="${w.at.get("webshop")}"]`);
		const row = (of: string) => `[data-coding-rail] a[data-coding-row][href*="${w.at.get(of)}"]`;
		await browser.wait(`document.querySelector('${row(other)}')?.checkVisibility()`);
		await still(browser, row(other));
		await browser.click(row(other));
		await browser.wait(`location.pathname.includes("${w.at.get(other)}")`);
		await pause(300);
		await browser.click(row(name));
		await over(w, other);
		noErrors(w);
	});

	it("leaves a way to a working session that stands behind many snoozed ones", async () => {
		const w = await rail({ viewport: DESKTOP, many: 205 });
		const { browser } = w;
		const { host } = w.page.server;
		const { person } = w.page.as;
		const store = await thingsStore(host, ctx);
		const until = (Date.now() + 3_600_000) as EpochMs;
		for (let n = 1; n <= 205; n++) {
			const row = w.at.get(`Follow-up task ${n}`)!;
			await w.state(`Follow-up task ${n}`, 0, "working");
			await host.root(async (own) => (await own.get(SettlementStore, {})).snooze({ person, session: sessionOf(row), until, failed: false }, own), ctx);
			await store.setMark({ person, workspace: row, row, mark: SNOOZED_MARK.name, value: true }, ctx);
		}
		await w.state("Add expiring share links", 60, "working");
		await w.page.open("/?app=pi.coding.app");
		const working = '[data-thread-shelf="working"]';
		await browser.wait(`document.querySelector('${HEAD} span:nth-child(2)')?.textContent === "205"`);
		await browser.click(`${working} > button`);
		await browser.click(`${working} [data-thread-more]`);
		await browser.wait(`document.querySelector('${working} ${card(w, "Add expiring share links")}')`);
		noErrors(w);
	});

	it("stays back for a failure that is gone before the reader looked, and for a second one", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await pick(w, name, "forever");
		await w.state(name, 0, "failed");
		await browser.wait(`document.querySelector('[data-thread-list] > ul ${card(w, name)} [data-thread-woke]')`);
		await pause(300);
		await w.state(name, 0);
		await pause(500);
		await back(w, name);
		// Failed as it is snoozed: only the next failure counts.
		const failed = "Update setup steps";
		await w.state(failed, 62, "failed");
		await pick(w, failed, "forever");
		await w.state(failed, 62, "failed");
		await pause(500);
		await w.state(failed, 0, "working");
		await pause(500);
		await w.state(failed, 0, "failed");
		await back(w, failed);
		noErrors(w);
	});

	it("can be snoozed again while the woken session is open", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await pick(w, other, "forever");
		await endsIn(w, other, 300);
		await back(w, other);
		await browser.click(link(w, other));
		await browser.wait(`document.querySelector('${card(w, other)}[data-selected]')`);
		await pick(w, other, "forever");
		// Open, it stays in view on the folded shelf.
		await inShelf(w, other);
		await browser.click(link(w, name));
		await browser.wait(`!document.querySelector('${SNOOZED} ${card(w, other)}')`);
		await pause(500);
		assert.equal(await count(browser), "1");
		noErrors(w);
	});

	it("gives a session back for a failure and for a message, and lets a working one go on", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		const busy = "Add expiring share links";
		await browser.click('[data-thread-shelf="working"] > button');
		await browser.wait(`document.querySelector('${card(w, busy)}')`);
		await clock(w, busy);
		await browser.click(`${MENU} ${choice("forever")}`);
		await browser.wait(`document.querySelector('${SNOOZED}') && !document.querySelector('[data-thread-shelf="working"]')`);
		await pick(w, name, "forever");
		await w.state(name, 0, "failed");
		await back(w, name);
		await pick(w, other, "forever");
		const author = { kind: "plugin", plugin: "firstpick.thread-sidebar", name: "Nightly" } as unknown as InputAuthor;
		await w.page.server.host.root(
			async (own) => (await own.get(SessionControl, { session: sessionOf(w.at.get(other)!) })).send({ text: "News.", author, requestId: uuidv7() }, own),
			ctx,
		);
		await back(w, other);
		// The failure has a mark until the reader looked; a message ended the snooze for good.
		const marked = await browser.evaluate<string[]>(`[...document.querySelectorAll("[data-thread-card]:has([data-thread-woke])")].map((e) => e.dataset.threadCard)`);
		assert.deepEqual(marked, [w.at.get(name)]);
	});

	it("shows its clock beside Settle, clear of the menu button", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await browser.wait(`document.querySelector('${card(w, name)} [data-thread-settle]')`);
		await away(browser);
		assert.equal(await browser.evaluate(`document.querySelector('${card(w, name)} [data-thread-snooze]').checkVisibility()`), false);
		await hover(browser, card(w, name));
		await browser.wait(`document.querySelector('${card(w, name)} [data-thread-snooze]').checkVisibility()`);
		const [snooze, settle, more] = [
			await browser.box(`${card(w, name)} [data-thread-snooze]`),
			await browser.box(`${card(w, name)} [data-thread-settle]`),
			await browser.box(`${card(w, name)} [data-coding-more]`),
		];
		assert.ok(snooze.x + snooze.width <= settle.x && settle.x + settle.width <= more.x, JSON.stringify({ snooze, settle, more }));
		noErrors(w);
	});

	it("is a Viewer's too, from a phone's row sheet, in German", async () => {
		const w = await rail({ viewport: PHONE, reader: true, language: "de" });
		const { browser } = w;
		await browser.click(`${card(w, name)} [data-coding-more]`);
		const item = '[data-coding-action="firstpick.thread-sidebar.snooze"]';
		await browser.wait(`document.querySelector('${item}')`);
		await still(browser, item);
		await browser.click(item);
		await browser.wait(`document.querySelector('${DIALOG} ${choice("forever")}')`);
		await still(browser, `${DIALOG} ${choice("forever")}`);
		assert.match(await browser.text(DIALOG), /In 1 Stunde/);
		await browser.click(`${DIALOG} ${choice("forever")}`);
		await left(w, name);
		await browser.wait(`document.querySelector('${SNOOZED}')?.innerText.includes("Zurückgestellt")`);
		await browser.wait(`!document.querySelector('${DIALOG}') && document.activeElement !== document.body`);
		assert.ok(
			await browser.evaluate(`document.activeElement.matches("[data-coding-drawer] [data-thread-card] a")`),
			"the neighbour has the focus, not what is behind the drawer",
		);
		noErrors(w);
	});
});
