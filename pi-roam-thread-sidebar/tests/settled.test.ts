// Settled and Archive in a real Pi and Chromium: a session settled and reopened by hand and by new work, where the focus
// goes, what is refused, and Pi's Archive beside it. Needs `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx, SelectionList, sessionOf, uuidv7, Workspace } from "@earendil-works/pi-roam/v1";
import type { InputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { BROWSER_SKIP, type Browser, callAnswer, DESKTOP, owner, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { Every, SettledShelf } from "../src/own.ts";
import { SettlementStore } from "../src/settlement-store.ts";
import { away, card, hover, link, names, noErrors, openMenu, rail, showArchive, still, style, tab } from "./page.ts";
import type { World } from "./world.ts";

type Rail = World & { readonly browser: Browser };

const SETTLED = '[data-thread-shelf="settled"]';
const HEAD = `${SETTLED} > button`;
const settle = "firstpick.thread-sidebar.settle";
const reopen = "firstpick.thread-sidebar.reopen";

const inSettled = (w: World, name: string) => `document.querySelector('${SETTLED} ${card(w, name)}')`;
const count = (browser: Browser) => browser.evaluate<string>(`document.querySelector('${HEAD} span:nth-child(2)').textContent`);
const counted = (browser: Browser, value: string) =>
	browser.wait(`document.querySelector('${HEAD} span:nth-child(2)').textContent === ${JSON.stringify(value)}`);
/** Waits until `name` has left the list of active ones: settled, as its folded shelf tells nothing. */
const left = (w: Rail, name: string) => w.browser.wait(`!document.querySelector('[data-thread-list] > ul ${card(w, name)}')`);
const back = (w: Rail, name: string) => w.browser.wait(`document.querySelector('[data-thread-list] > ul ${card(w, name)}')`);
/** The settled shelves the page holds, and Pi's lists read for them. */
const reading = (w: World) => {
	const { host } = w.page.server;
	return [
		host.references(SettledShelf).value.length,
		host.references(SelectionList).value.filter(({ params }) => params.selection === Every.name).length,
	];
};
const letGo = async (w: Rail) => {
	// Far less than the thirty seconds a page keeps other holds.
	for (let tries = 0; tries < 40 && `${reading(w)}` !== "0,0"; tries++) await pause(50);
	assert.deepEqual(reading(w), [0, 0]);
};
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const active = (browser: Browser) => names(browser, "[data-thread-list] > ul");
const settledNames = (browser: Browser) => names(browser, SETTLED);
/** The session whose card has the focus. */
const focused = (browser: Browser) =>
	browser.evaluate<string | null>(`document.activeElement.closest("[data-thread-card]")?.querySelector("[data-coding-row-name]").textContent ?? null`);

async function choose(w: Rail, name: string, action: string): Promise<void> {
	await openMenu(w, name);
	const item = `[data-coding-menu] [data-coding-action="${action}"]`;
	// A menu near the window's edge grows from there: a click on its way would meet the item beside.
	await still(w.browser, item);
	await w.browser.click(item);
}

/** Settles `name` in the server's store, as its worker does. */
const settleAtOnce = (w: World, name: string) =>
	w.page.server.host.root(
		async (own) => (await own.get(SettlementStore, {})).settle({ session: sessionOf(w.at.get(name)!), through: 1 }, own),
		ctx,
	);

const automation = { kind: "plugin", plugin: "firstpick.thread-sidebar", name: "Nightly" } as unknown as InputAuthor;
const send = (w: World, name: string, text: string) =>
	w.page.server.host.root(
		async (own) =>
			(await own.get(SessionControl, { session: sessionOf(w.at.get(name)!) })).send({ text, author: automation, requestId: uuidv7() }, own),
		ctx,
	);

describe("Settled", { skip: BROWSER_SKIP }, () => {
	const name = "Require login for uploads";

	it("stands where Archive was: there while empty, folded, with no number; Archive is out of the page", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		assert.equal(await count(browser), "");
		assert.equal(await browser.evaluate(`document.querySelector('${HEAD}').ariaExpanded`), "false");
		assert.equal(await browser.evaluate(`document.querySelector("[data-coding-archive]").checkVisibility()`), false);
		// Out of the Tab order: the shelf's head is followed by the foot.
		await browser.evaluate(`document.querySelector('${HEAD}').focus()`);
		await tab(browser);
		assert.equal(await browser.evaluate(`document.activeElement.closest("[data-coding-archive]") === null`), true);
		assert.equal(await browser.evaluate(`document.activeElement.closest("[data-coding-rail]") === null`), true);
		const { nodes } = (await browser.call("Accessibility.getFullAXTree", {})) as {
			nodes: { ignored: boolean; name?: { value: string } }[];
		};
		const said = nodes.filter(({ ignored }) => !ignored).map((node) => node.name?.value);
		assert.ok(said.includes("Settled") && !said.includes("Archive"));
		noErrors(w);
	});

	it("takes a session from the row menu and gives it back, the focus on its neighbour, the same after a reload", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		const before = await active(browser);
		await browser.wait(`document.querySelector('${card(w, name)} [data-thread-settle]')`);
		await choose(w, name, settle);
		await left(w, name);
		assert.deepEqual(await active(browser), before.filter((other) => other !== name));
		await browser.wait(`document.activeElement.closest("[data-thread-card]")`);
		// Its worker reported in between, which moves a session without messages up: a neighbour of either place.
		assert.ok(["Update setup steps", "Site favorites and download page"].includes((await focused(browser)) ?? "none"));
		assert.deepEqual(await settledNames(browser), [], "folded");
		assert.equal(await count(browser), "", "no number while folded");
		await browser.click(HEAD);
		await browser.wait(inSettled(w, name));
		assert.equal(await count(browser), "1");
		await still(browser, card(w, name));
		const box = await browser.box(card(w, name));
		assert.deepEqual([Math.round(box.width), Math.round(box.height)], [239, 36], "one line");
		await w.page.open("/?app=pi.coding.app");
		await browser.wait(`document.querySelectorAll("[data-thread-list] > ul > li").length === ${before.length - 1}`);
		assert.deepEqual([await count(browser), await browser.evaluate(`document.querySelector('${HEAD}').ariaExpanded`)], ["", "false"]);
		await browser.click(HEAD);
		await browser.wait(inSettled(w, name));
		await browser.wait(`document.querySelector('${card(w, name)} [data-thread-settle="reopen"]')`);
		await choose(w, name, reopen);
		await counted(browser, "");
		await back(w, name);
		assert.deepEqual([...(await active(browser))].sort(), [...before].sort());
		// The shelf is empty: its head is what is left of it.
		await browser.wait(`document.activeElement === document.querySelector('${HEAD}')`);
		noErrors(w);
	});

	it("keeps the session open that is being read, folded too, and opening one doesn't reopen it", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await browser.click(link(w, name));
		await browser.wait(`document.querySelector('${card(w, name)}[data-selected]')`);
		const path = await browser.evaluate<string>("location.pathname");
		await browser.wait(`document.querySelector('${card(w, name)} [data-thread-settle]')`);
		await choose(w, name, settle);
		await browser.wait(`${inSettled(w, name)}?.dataset.selected === ""`);
		assert.equal(await browser.evaluate("location.pathname"), path);
		assert.ok(await browser.evaluate(`document.querySelector("textarea, [contenteditable='true']") !== null`), "its composer is there");
		// Another one read: it leaves the folded shelf, and comes back to view by opening it.
		await browser.click(link(w, "Refactor product grid"));
		await browser.wait(`!${inSettled(w, name)}`);
		await browser.click(HEAD);
		await browser.click(link(w, name));
		await browser.wait(`${inSettled(w, name)}?.dataset.selected === ""`);
		await browser.evaluate("new Promise((done) => setTimeout(done, 1500))");
		assert.equal(await count(browser), "1", "still settled");
		noErrors(w);
	});

	it("gives a session back for a message no page sent, and keeps it for a refused one", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await browser.wait(`document.querySelector('${card(w, name)} [data-thread-settle]')`);
		await choose(w, name, settle);
		await left(w, name);
		await browser.click(HEAD);
		await counted(browser, "1");
		await assert.rejects(send(w, name, ""));
		await browser.evaluate("new Promise((done) => setTimeout(done, 800))");
		assert.equal(await count(browser), "1");
		await send(w, name, "The nightly build failed.");
		await counted(browser, "");
		await browser.wait(`document.querySelector('${card(w, name)}')`);
	});

	it("has a button under the pointer, apart from the menu's and the details", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		const button = `${card(w, name)} [data-thread-settle]`;
		await browser.wait(`document.querySelector('${button}')`);
		await away(browser);
		assert.equal(await browser.evaluate(`document.querySelector('${button}').checkVisibility()`), false);
		await hover(browser, card(w, name));
		await browser.wait(`document.querySelector('${button}').checkVisibility()`);
		const [settling, more, whole] = [
			await browser.box(button),
			await browser.box(`${card(w, name)} [data-coding-more]`),
			await browser.box(card(w, name)),
		];
		assert.ok(settling.x + settling.width <= more.x, "beside the menu's");
		assert.ok(settling.x >= whole.x && settling.y >= whole.y && settling.y + settling.height <= whole.y + whole.height);
		// The details come beside the card and leave the button in reach.
		await browser.wait(`document.querySelector("[data-thread-hover-card]")`);
		assert.equal(await browser.evaluate(`document.querySelector('${button}').tabIndex`), -1);
		await browser.click(button);
		await left(w, name);
		await browser.wait(`!document.querySelector("[data-thread-hover-card]")`);
		noErrors(w);
	});

	it("shows its details like any other card, with the project and branch its one line leaves out", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await settleAtOnce(w, name);
		await browser.click(HEAD);
		await browser.wait(`document.querySelector('${card(w, name)} [data-thread-settle="reopen"]')`);
		await still(browser, card(w, name));
		await hover(browser, card(w, name));
		await browser.wait(`document.querySelector("[data-thread-hover-card]")?.textContent.includes("feature/disable-uploads-for-signed-out-users")`);
		assert.ok((await browser.text("[data-thread-hover-card]")).includes("webshop"));
		await away(browser);
		await choose(w, name, "firstpick.thread-sidebar.details");
		await browser.wait(`document.querySelector('[data-thread-details="${w.at.get(name)}"]')?.checkVisibility()`);
		noErrors(w);
	});

	it("takes a pinned session off the top and puts it back there", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		const pinned = "Release checklist";
		await settleAtOnce(w, pinned);
		await left(w, pinned);
		assert.ok(!(await active(browser)).includes(pinned));
		await browser.click(HEAD);
		await browser.wait(`document.querySelector('${SETTLED} ${card(w, pinned)} [data-thread-pin]')`);
		await browser.wait(`document.querySelector('${card(w, pinned)} [data-thread-settle="reopen"]')`);
		await choose(w, pinned, reopen);
		await back(w, pinned);
		assert.equal((await active(browser))[0], pinned);
		noErrors(w);
	});

	it("says why a working session stays, in the menu and under its card, in the reader's language", async () => {
		const w = await rail({ viewport: DESKTOP, language: "de", script: [callAnswer("bash", { command: "sleep 20" }), "Fertig."] });
		const { browser } = w;
		const words = "Diese Sitzung arbeitet noch.";
		await send(w, "Site favorites and download page", "Go.");
		await browser.click('[data-thread-shelf="working"] > button');
		const busy = '[data-thread-shelf="working"] ' + card(w, "Site favorites and download page");
		await browser.wait(`document.querySelector('${busy} [data-thread-settle]')`);
		await choose(w, "Site favorites and download page", settle);
		await browser.wait(`document.querySelector("[data-coding-menu]")?.textContent.includes("${words}")`);
		await browser.escape();
		await browser.wait(`!document.querySelector("[data-coding-menu]")`);
		await hover(browser, busy);
		await browser.click(`${busy} [data-thread-settle]`);
		await browser.wait(`document.querySelector('${busy} [data-thread-refused]')?.textContent.includes("${words}")`);
		assert.equal(await count(browser), "");
		noErrors(w);
	});

	it("opens with ten and shows more on request; the list above stays full", async () => {
		const w = await rail({ viewport: DESKTOP, many: 75 });
		const { browser } = w;
		for (let n = 1; n <= 40; n++) {
			await settleAtOnce(w, `Follow-up task ${n}`);
			// No two in one millisecond: they are listed by when they were settled.
			await new Promise((done) => setTimeout(done, 3));
		}
		await browser.wait(`document.querySelectorAll("[data-thread-list] > ul > li").length === 42`);
		await browser.click(HEAD);
		await browser.wait(`document.querySelectorAll('${SETTLED} [data-thread-card]').length === 10`);
		assert.equal(await count(browser), "40");
		assert.equal((await settledNames(browser))[0], "Follow-up task 40");
		await browser.click(`${SETTLED} [data-thread-more]`);
		await browser.wait(`document.querySelectorAll('${SETTLED} [data-thread-card]').length === 35`);
		await browser.click(`${SETTLED} [data-thread-more]`);
		await browser.wait(`document.querySelectorAll('${SETTLED} [data-thread-card]').length === 40`);
		assert.equal(await browser.evaluate(`document.querySelector('${SETTLED} [data-thread-more]')`), null);
		noErrors(w);
	});

	it("keeps the open session in view from far down, folded and open, and reads nothing for it while folded", async () => {
		const w = await rail({ viewport: DESKTOP, many: 45 });
		const { browser } = w;
		const deep = "Follow-up task 1";
		for (let n = 1; n <= 45; n++) {
			await settleAtOnce(w, `Follow-up task ${n}`);
			await pause(3);
		}
		await w.page.open(`/at/w/${w.at.get(deep)}?from=pi.coding.app`);
		await browser.wait(`${inSettled(w, deep)}?.dataset.selected === ""`);
		assert.deepEqual([await settledNames(browser), await count(browser), reading(w)], [[deep], "", [0, 0]]);
		const held = w.page.server.host
			.references(Workspace)
			.value.map(({ params }) => [...w.at].find(([, id]) => id === params.workspace)?.[0])
			.filter((of) => of?.startsWith("Follow-up task"));
		assert.deepEqual([...new Set(held)], [deep]);
		// Open: after the ten newest, as it is older than they are, and in its place once they reach it. Never twice.
		await browser.click(HEAD);
		await counted(browser, "45");
		const newest = Array.from({ length: 10 }, (_, n) => `Follow-up task ${45 - n}`);
		assert.deepEqual(await settledNames(browser), [...newest, deep]);
		for (const shown of [35, 45]) {
			await browser.click(`${SETTLED} [data-thread-more]`);
			await browser.wait(`document.querySelectorAll('${SETTLED} [data-thread-card]').length >= ${shown}`);
		}
		const all = await settledNames(browser);
		assert.deepEqual([all.length, all.filter((other) => other === deep).length, all.at(-1)], [45, 1, deep]);
		await browser.click(HEAD);
		await browser.wait(`document.querySelectorAll('${SETTLED} [data-thread-card]').length === 1`);
		await browser.click(link(w, "Refactor product grid"));
		await browser.wait(`document.querySelectorAll('${SETTLED} [data-thread-card]').length === 0`);
		await letGo(w);
		noErrors(w);
	});

	it("reads Pi's list only while it is open: not for a page, a route or a place, and lets go of it when folded", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await settleAtOnce(w, name);
		await settleAtOnce(w, "Update setup steps");
		await left(w, "Update setup steps");
		const quiet = async (when: string) => {
			await pause(300);
			assert.deepEqual([await count(browser), reading(w)], ["", [0, 0]], when);
		};
		await quiet("as the page opens");
		await browser.click(link(w, "Refactor product grid"));
		await browser.wait(`document.querySelector('${card(w, "Refactor product grid")}[data-selected]')`);
		await quiet("another session opened");
		await browser.click(HEAD);
		await counted(browser, "2");
		assert.deepEqual(reading(w), [1, 1]);
		await browser.click(HEAD);
		await counted(browser, "");
		await letGo(w);
		assert.deepEqual(await settledNames(browser), []);
		const scope = async (key: string) => {
			await browser.click("[data-thread-filter]");
			await browser.click(`[data-thread-choice="${key}"]`);
			await browser.wait(`!document.querySelector("[data-thread-filter-menu]")`);
		};
		await scope(w.at.get("field-guide")!);
		await browser.wait(`document.querySelector("[data-thread-scope]")`);
		await quiet("another place, after it was open once");
		await browser.evaluate("history.back()");
		await quiet("back");
		noErrors(w);
	});

	it("shows the new place's sessions alone when the place changes under it", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await settleAtOnce(w, name);
		await settleAtOnce(w, "Update setup steps");
		await browser.click(HEAD);
		await counted(browser, "2");
		// Every state the shelf is drawn in, with the place it stands under.
		await browser.evaluate(`(() => {
			window.drawn = [];
			const note = () => {
				const names = [...document.querySelectorAll('${SETTLED} [data-coding-row-name]')].map((e) => e.textContent);
				const now = JSON.stringify([document.querySelector("[data-thread-scope]") !== null, names, document.querySelector('${HEAD} span:nth-child(2)').textContent, document.querySelector("[data-thread-reading]") !== null]);
				if (now !== drawn.at(-1)) drawn.push(now);
			};
			new MutationObserver(note).observe(document.querySelector("[data-thread-list]"), { subtree: true, childList: true, characterData: true, attributes: true });
			note();
		})()`);
		await browser.click("[data-thread-filter]");
		await browser.click(`[data-thread-choice="${w.at.get("field-guide")}"]`);
		await counted(browser, "1");
		await browser.wait(inSettled(w, "Update setup steps"));
		const drawn = (await browser.evaluate<string[]>("window.drawn")).map((each) => JSON.parse(each) as [boolean, string[], string, boolean]);
		const under = drawn.filter(([scoped]) => scoped);
		assert.ok(under.length > 0);
		for (const [, names, number] of under) {
			assert.ok(!names.includes(name), `an old row under the new place: ${JSON.stringify(under)}`);
			assert.ok(number !== "2", "nor its number");
		}
		assert.deepEqual(under.at(-1), [true, ["Update setup steps"], "1", false]);
		// The old place's list went with it.
		for (let tries = 0; tries < 40 && `${reading(w)}` !== "1,1"; tries++) await pause(50);
		assert.deepEqual(reading(w), [1, 1]);
		noErrors(w);
	});

	it("can be folded while it still reads, which ends the reading, and says that it is empty only once it knows", async () => {
		const w = await rail({ viewport: DESKTOP, many: 1_500 });
		const { browser } = w;
		await browser.evaluate(`(async () => {
			const head = document.querySelector('${HEAD}');
			head.click();
			while (document.querySelector("[data-thread-reading]") === null) await new Promise(requestAnimationFrame);
			head.click();
		})()`);
		await letGo(w);
		assert.equal(await count(browser), "");
		await browser.click(HEAD);
		await browser.wait(`document.querySelector('${SETTLED}').innerText.includes("No settled sessions")`);
		await browser.click(HEAD);
		await letGo(w);
		// One settled, the last in Pi's list: everything the shelf says on the way to it.
		await settleAtOnce(w, "Follow-up task 1500");
		const said = await browser.evaluate<string[]>(`(async () => {
			const said = new Set();
			const note = () => said.add(document.querySelector('${SETTLED}').textContent);
			const watch = new MutationObserver(note);
			watch.observe(document.querySelector('${SETTLED}'), { subtree: true, childList: true, characterData: true });
			document.querySelector('${HEAD}').click();
			while (document.querySelector('${card(w, "Follow-up task 1500")}') === null) await new Promise(requestAnimationFrame);
			watch.disconnect();
			return [...said];
		})()`);
		assert.ok(said.some((words) => words.includes("Loading settled sessions")), `${said}`);
		assert.ok(said.every((words) => !words.includes("No settled sessions")), `${said}`);
		assert.equal(await count(browser), "1");
		noErrors(w);
	});

	it("loses a place's sessions as it is made private, while it is open", async () => {
		const w = await rail({ viewport: DESKTOP, reader: true });
		const { browser } = w;
		await settleAtOnce(w, name);
		await settleAtOnce(w, "Update setup steps");
		await browser.click(HEAD);
		await counted(browser, "2");
		const { page, at } = w;
		const theOwner = await owner(page.server, ctx);
		const client = await page.server.client(theOwner, ctx);
		await client.root(
			async (own) => (await own.get(Workspace, { workspace: at.get("field-guide")! })).setPrivate!({ private: true }, own),
			ctx,
			{ principal: theOwner },
		);
		await counted(browser, "1");
		assert.deepEqual(await settledNames(browser), [name]);
		await client.close(ctx);
		noErrors(w);
	});

	it("isn't a Viewer's to change, who sees it all the same", async () => {
		const w = await rail({ viewport: DESKTOP, reader: true });
		const { browser } = w;
		await settleAtOnce(w, name);
		await left(w, name);
		await browser.click(HEAD);
		await browser.wait(inSettled(w, name));
		await browser.evaluate("new Promise((done) => setTimeout(done, 800))");
		assert.equal(await browser.evaluate(`document.querySelector("[data-thread-settle]")`), null);
		await openMenu(w, "Refactor product grid");
		assert.equal(await browser.evaluate(`document.querySelector('[data-coding-menu] [data-coding-action="${settle}"]')`), null);
		noErrors(w);
	});

	it("is in a phone's row sheet", async () => {
		const w = await rail({ viewport: PHONE });
		const { browser } = w;
		await browser.wait(`document.querySelector('${card(w, name)} [data-thread-settle]')`);
		assert.equal(await browser.evaluate(`document.querySelector('${card(w, name)} [data-thread-settle]').checkVisibility()`), false);
		assert.ok((await browser.box(HEAD)).height >= 40);
		await browser.click(`${card(w, name)} [data-coding-more]`);
		await browser.wait(`document.querySelector('[data-coding-action="${settle}"]')`);
		await still(browser, `[data-coding-action="${settle}"]`);
		await browser.click(`[data-coding-action="${settle}"]`);
		await left(w, name);
		// Two frames on: a drawer that finds nothing focused takes the focus itself.
		await browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
		assert.ok(await focused(browser), "a neighbour has the focus");
		await browser.wait(`!document.querySelector("[data-coding-menu-sheet]")`);
		await browser.click(HEAD);
		await browser.wait(inSettled(w, name));
		await still(browser, card(w, name));
		const [whole, title, time, more] = [
			await browser.box(card(w, name)),
			await browser.box(`${link(w, name)} [data-coding-row-name]`),
			await browser.box(`${card(w, name)} [data-thread-status]`),
			await browser.box(`${card(w, name)} [data-coding-more]`),
		];
		assert.ok(more.width >= 44 && more.height >= 44 && whole.height >= more.height, JSON.stringify({ whole, more }));
		assert.ok(time.x + time.width <= more.x, "the time ends before the menu button");
		assert.ok(title.width > 80 && title.x + title.width <= more.x);
		noErrors(w);
	});
});

describe("Archive beside Settled", { skip: BROWSER_SKIP }, () => {
	const name = "Refactor product grid";
	const ARCHIVE = "pi.coding.archive";
	const FOLD = "[data-coding-archive-fold]";
	const archivedRow = (w: World, of: string) => `document.querySelector('[data-coding-archived-row="${w.at.get(of)}"]')`;

	it("shows below it on request, kept over a reload, and goes again", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await showArchive(browser);
		await browser.wait(`document.querySelector("${FOLD}").checkVisibility()`);
		assert.ok((await browser.box(FOLD)).y > (await browser.box(HEAD)).y);
		assert.ok(await browser.evaluate(`document.activeElement === document.querySelector("[data-thread-filter]")`), "the focus is back");
		await browser.evaluate(`document.querySelector('${HEAD}').focus()`);
		await tab(browser);
		assert.ok(await browser.evaluate(`document.activeElement.matches("${FOLD}")`));
		await w.page.open("/?app=pi.coding.app");
		await browser.wait(`document.querySelector("${FOLD}")?.checkVisibility()`);
		await browser.click("[data-thread-filter]");
		await browser.wait(`document.querySelector('[data-thread-choice="archive"]')?.ariaChecked === "true"`);
		await browser.click('[data-thread-choice="archive"]');
		await browser.wait(`!document.querySelector("${FOLD}").checkVisibility()`);
		noErrors(w);
	});

	it("takes a settled session and gives it back settled; an active one active", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await settleAtOnce(w, name);
		await left(w, name);
		await browser.click(HEAD);
		await browser.wait(inSettled(w, name));
		await showArchive(browser);
		await browser.click(FOLD);
		for (const [of, back] of [[name, inSettled(w, name)], ["Site favorites and download page", `document.querySelector('[data-thread-list] > ul ${card(w, "Site favorites and download page")}')`]] as const) {
			await choose(w, of, ARCHIVE);
			await browser.wait(`${archivedRow(w, of)}?.checkVisibility()`);
			await browser.wait(`!document.querySelector('${card(w, of)}')`);
			if (of === name) assert.equal(await count(browser), "");
			await browser.click(`[data-coding-archived-row="${w.at.get(of)}"]`);
			await browser.wait(back);
		}
		noErrors(w);
	});

	it("is always in the project folders, whatever the list shows", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		assert.equal(await style(browser, '[data-coding-section="pi.coding.places"]', "display"), "none");
		await browser.click("[data-thread-filter]");
		await browser.click('[data-thread-choice="folders"]');
		await browser.wait(`document.querySelector("${FOLD}").checkVisibility()`);
		await browser.click("[data-thread-filter]");
		await browser.wait(`document.querySelector('[data-thread-choice="threads"]')`);
		assert.equal(await browser.evaluate(`document.querySelector('[data-thread-choice="archive"]')`), null);
		noErrors(w);
	});
});
