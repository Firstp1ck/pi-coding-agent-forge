// The hover details in a real Pi and Chromium: when they show and go, what they say and stop saying, that nothing under
// them changes, and the sheet for touch. Needs `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, type Browser, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { away, card, closing, hover, link, noErrors, openMenu, rail, still, tab } from "./page.ts";
import { LONG, type World, world } from "./world.ts";

const POPUP = "[data-thread-hover-card]";
const UPLOADS = "Require login for uploads";
const FAVORITES = "Site favorites and download page";
const FAILED = "Update setup steps";
const GRID = "Refactor product grid";

type Rail = World & { readonly browser: Browser };

const move = (browser: Browser, x: number, y: number, buttons = 0) =>
	browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, buttons, button: buttons === 0 ? "none" : "left" });
const pause = (browser: Browser, ms: number) => browser.evaluate(`new Promise((done) => setTimeout(done, ${ms}))`);
/** The session whose details show, by name; `null`: none. */
const showing = async (w: Rail) => {
	const id = await w.browser.evaluate<string | null>(`document.querySelector("${POPUP}")?.dataset.threadHoverCard ?? null`);
	return id === null ? null : ([...w.at].find(([, at]) => at === id)?.[0] ?? id);
};
const shows = (w: Rail, name: string) =>
	w.browser.wait(`document.querySelector('[data-thread-hover-card="${w.at.get(name)}"]')?.checkVisibility()`);
const gone = (w: Rail) => w.browser.wait(`document.querySelector("${POPUP}") === null`);
/** The facts shown, by name, as rendered. */
const facts = (browser: Browser, within = POPUP) =>
	browser.evaluate<Record<string, string>>(
		`Object.fromEntries([...document.querySelectorAll("${within} [data-thread-fact]")].map((e) => [e.dataset.threadFact, e.querySelector("dd").innerText.trim()]))`,
	);

async function open(w: Rail, name: string): Promise<void> {
	await hover(w.browser, card(w, name));
	await shows(w, name);
}

/** A steady glide, a frame a step: sent all together, the browser would merge them into one jump. */
async function glide(browser: Browser, from: readonly [number, number], to: readonly [number, number], steps = 24) {
	for (let step = 1; step <= steps; step++) {
		const share = step / steps;
		await move(browser, from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share);
		await browser.evaluate("new Promise((done) => requestAnimationFrame(done))");
	}
}

describe("the hover details", { skip: BROWSER_SKIP }, () => {
	it("say what is known of that session: its whole title, place, branch, folder, model, status and failure", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await browser.wait(`document.querySelectorAll("[data-thread-branch]").length >= 5`);
		await open(w, UPLOADS);
		const { status, ...rest } = await facts(browser);
		assert.deepEqual(rest, {
			project: "webshop",
			machine: "This device",
			branch: "feature/disable-uploads-for-signed-out-users",
			folder: w.folders.get("webshop-uploads"),
			model: "faux-1 · Bravo Models",
		});
		assert.match(status!, /^2\d ?m/);
		assert.ok((await browser.text(POPUP)).includes("Working folder"));

		await open(w, FAILED);
		assert.equal((await facts(browser)).status, "Failed: Connection lost");

		await open(w, LONG);
		const title = await browser.evaluate<{ text: string; cut: boolean }>(
			`(() => { const e = document.querySelector("${POPUP} p"); return { text: e.innerText, cut: e.scrollWidth > e.clientWidth + 1 }; })()`,
		);
		assert.deepEqual(title, { text: LONG, cut: false });
		assert.equal("branch" in (await facts(browser)), false, "no repository, no branch line");

		await open(w, "Disk and memory check");
		const scratch = await facts(browser);
		assert.deepEqual([scratch.project, scratch.status], ["No project", "Unread"]);
		noErrors(w);
	});

	it("wait for a rest, ignore a pointer passing by, and go at once from card to card", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		// Timed in the page: the moment the pointer arrived to the moment the details stand there.
		await browser.evaluate(`void (() => {
			addEventListener("pointermove", (e) => { const id = e.target.closest?.("[data-thread-card]")?.dataset.threadCard; if (id !== undefined && id !== globalThis.on) { globalThis.on = id; globalThis.since = performance.now(); } }, true);
			new MutationObserver(() => { const id = document.querySelector("${POPUP}")?.dataset.threadHoverCard; if (id !== globalThis.was) { globalThis.was = id; if (id !== undefined) globalThis.took = performance.now() - globalThis.since; } }).observe(document.body, { childList: true, subtree: true });
		})()`);
		for (const name of [FAVORITES, UPLOADS, FAILED, LONG, GRID]) {
			await hover(browser, card(w, name));
			await pause(browser, 120);
		}
		await away(browser);
		await pause(browser, 900);
		assert.equal(await browser.evaluate("globalThis.took === undefined"), true, "nothing flashed");

		await open(w, FAVORITES);
		const cold = await browser.evaluate<number>("globalThis.took");
		assert.ok(cold >= 590 && cold < 900, `${cold} ms`);
		await open(w, UPLOADS);
		const warm = await browser.evaluate<number>("globalThis.took");
		assert.ok(warm < 150, `${warm} ms`);
		assert.equal(await browser.evaluate(`document.querySelectorAll("${POPUP}").length`), 1);
		noErrors(w);
	});

	it("stand beside the card, 4 px off, top to top, and change nothing of it", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await browser.wait(`document.querySelectorAll("[data-thread-branch]").length >= 5`);
		const before = await browser.box(card(w, UPLOADS));
		await open(w, UPLOADS);
		await still(browser, POPUP);
		const [at, popup] = [await browser.box(card(w, UPLOADS)), await browser.box(POPUP)];
		assert.deepEqual(at, before);
		assert.ok(Math.abs(popup.x - (at.x + at.width + 4)) <= 1, `x ${popup.x}`);
		assert.ok(Math.abs(popup.y - at.y) <= 1, `y ${popup.y}`);
		assert.ok(popup.width <= 320);
		// The native menu button still takes the status's place, and still opens.
		assert.equal(await browser.evaluate(`getComputedStyle(document.querySelector('${card(w, UPLOADS)} [data-thread-status]')).visibility`), "hidden");
		await browser.click(`${card(w, UPLOADS)} [data-coding-more]`);
		await browser.wait(`document.querySelector("[data-coding-menu] [data-coding-action]")`);
		assert.equal(await showing(w), null);
		noErrors(w);
	});

	it("keep still while the pointer crosses the next card on its way to them, and stay with it there", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await browser.wait(`document.querySelectorAll("[data-thread-branch]").length >= 5`);
		await open(w, UPLOADS);
		await still(browser, POPUP);
		const [at, next, popup] = [await browser.box(card(w, UPLOADS)), await browser.box(card(w, FAILED)), await browser.box(POPUP)];
		const from = [at.x + at.width / 2, at.y + at.height / 2] as const;
		const to = [popup.x + 30, popup.y + popup.height - 10] as const;
		// The straight line leaves through the card below.
		const crossing = from[0] + ((to[0] - from[0]) * (next.y + 4 - from[1])) / (to[1] - from[1]);
		assert.ok(crossing < next.x + next.width, `the way crosses ${FAILED}`);
		await browser.evaluate(`void (globalThis.seen = new Set(), new MutationObserver(() => globalThis.seen.add(document.querySelector("${POPUP}")?.dataset.threadHoverCard ?? "none")).observe(document.body, { childList: true, subtree: true, attributes: true }))`);
		await browser.evaluate(`void (globalThis.crossed = 0, addEventListener("pointermove", (e) => { if (e.target.closest?.("[data-thread-card]")?.dataset.threadCard === "${w.at.get(FAILED)}") globalThis.crossed += 1; }, true))`);
		await glide(browser, from, to);
		assert.ok((await browser.evaluate<number>("globalThis.crossed")) >= 3, "the pointer was on the next card");
		await pause(browser, 700);
		assert.equal(await showing(w), UPLOADS);
		assert.deepEqual(await browser.evaluate("[...globalThis.seen].filter((id) => id !== document.querySelector('[data-thread-hover-card]').dataset.threadHoverCard)"), []);
		// Out of them onto a card: that card's. Out of both: none.
		await hover(browser, card(w, GRID));
		await shows(w, GRID);
		assert.equal((await facts(browser)).branch, "main");
		await away(browser);
		await gone(w);
		noErrors(w);
	});

	it("give way to a neighbour the pointer stops on, with nothing of the one before", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await browser.wait(`document.querySelectorAll("[data-thread-branch]").length >= 5`);
		await open(w, UPLOADS);
		// Every content the details ever have, with the card they say they are of.
		await browser.evaluate(`void (globalThis.log = [], new MutationObserver(() => { const e = document.querySelector("${POPUP}"); if (e) globalThis.log.push([e.dataset.threadHoverCard, e.querySelector("p").textContent, e.querySelector("[data-thread-fact=branch] dd")?.textContent ?? "", e.querySelector("[data-thread-fact=folder] dd")?.textContent ?? ""]); }).observe(document.body, { childList: true, subtree: true, characterData: true }))`);
		for (const name of [FAILED, LONG, GRID, FAVORITES]) await open(w, name);
		const folder = (name: string) => w.folders.get(name)!;
		const own: Record<string, readonly [string, string]> = {
			[UPLOADS]: ["feature/disable-uploads-for-signed-out-users", folder("webshop-uploads")],
			[FAILED]: ["docs/setup-steps", folder("field-guide")],
			[LONG]: ["", folder("notes")],
			[GRID]: ["main", folder("webshop")],
			[FAVORITES]: ["feature/site-favorites", folder("webshop-favorites")],
		};
		const log = await browser.evaluate<string[][]>("globalThis.log");
		assert.ok(log.length >= 4);
		for (const [id, title, branch, path] of log) {
			const name = [...w.at].find(([, at]) => at === id)![0];
			assert.deepEqual([title, branch, path], [name, ...own[name]!]);
		}
		noErrors(w);
	});

	it("open at once for the keyboard with a description, close on Escape and leave the focus alone", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await browser.evaluate(`document.querySelector("[data-coding-new]").focus()`);
		await tab(browser);
		await shows(w, "Release checklist");
		const row = link(w, "Release checklist");
		const focused = () => browser.evaluate<boolean>(`document.activeElement === document.querySelector('${row}')`);
		assert.ok(await focused());
		const described = () => browser.evaluate<string | null>(`(() => { const id = document.querySelector('${row}').getAttribute("aria-describedby"); return id === null ? null : document.getElementById(id)?.textContent ?? "dangling"; })()`);
		const words = (await described()) ?? "";
		for (const part of ["Release checklist", "Project", "field-guide", "Branch", "Working folder"]) assert.ok(words.includes(part), part);
		assert.equal(await browser.evaluate(`document.querySelector("${POPUP}").querySelectorAll("a, button, input, [tabindex]").length`), 0);
		await browser.escape();
		await gone(w);
		assert.ok(await focused(), "the focus stays");
		assert.equal(await described(), null);
		// No stop of its own: the next Tab is the row's menu button, as without the details.
		await tab(browser);
		assert.ok(await browser.evaluate(`document.activeElement.matches("[data-coding-more]")`));
		await tab(browser);
		await shows(w, FAVORITES);
		// Enter opens the session and puts them away.
		await browser.enter();
		await browser.wait(`document.querySelector('${card(w, FAVORITES)}[data-selected]')`);
		await gone(w);
		noErrors(w);
	});

	it("go for a click, a menu, a rename, a drag and a scroll, and stay away until the pointer left", async () => {
		const w = await rail({ viewport: { ...DESKTOP, height: 620 }, many: 20 });
		const { browser } = w;
		await open(w, UPLOADS);
		await browser.click(link(w, UPLOADS));
		await browser.wait(`document.querySelector('${card(w, UPLOADS)}[data-selected]')`);
		await gone(w);
		const box = await browser.box(card(w, UPLOADS));
		await move(browser, box.x + 40, box.y + 30);
		await pause(browser, 900);
		assert.equal(await showing(w), null, "still on the card just opened");

		// The context menu by its key, over details the pointer opened.
		await open(w, FAILED);
		await openMenu(w, FAILED);
		assert.equal(await showing(w), null);
		await still(browser, '[data-coding-menu] [data-coding-action$=".rename"]');
		await browser.click('[data-coding-menu] [data-coding-action$=".rename"]');
		await browser.wait(`document.activeElement === document.querySelector('${card(w, FAILED)} input')`);
		await away(browser);
		await hover(browser, card(w, FAILED));
		await pause(browser, 900);
		assert.equal(await showing(w), null, "not over a name being edited");
		await browser.escape();

		await open(w, GRID);
		const grid = await browser.box(card(w, GRID));
		await move(browser, grid.x + 60, grid.y + 30, 1);
		await gone(w);
		await move(browser, grid.x + 60, grid.y - 40, 1);
		await pause(browser, 900);
		assert.equal(await showing(w), null, "a drag looks at nothing");
		await away(browser);

		await open(w, GRID);
		await browser.call("Input.dispatchMouseEvent", { type: "mouseWheel", x: grid.x + 60, y: grid.y + 40, deltaX: 0, deltaY: 160 });
		await gone(w);
		await pause(browser, 900);
		assert.equal(await showing(w), null, "nor does a list moving under a resting pointer");
		noErrors(w);
	});

	it("stay in the window at its bottom edge and beside a narrow or a wide sidebar", async () => {
		const w = await rail({ viewport: { ...DESKTOP, width: 800, height: 520 }, many: 20 });
		const { browser } = w;
		const inside = async (name: string) => {
			await browser.evaluate(`document.querySelector('${card(w, name)}').scrollIntoView({ block: "nearest" })`);
			await still(browser, card(w, name));
			await open(w, name);
			await still(browser, POPUP);
			const [popup, at] = [await browser.box(POPUP), await browser.box(card(w, name))];
			assert.ok(popup.x >= at.x + at.width && popup.x + popup.width <= 800 - 7, `${name}: ${JSON.stringify(popup)}`);
			assert.ok(popup.y >= 7 && popup.y + popup.height <= 520 - 7, `${name}: ${JSON.stringify(popup)}`);
			assert.ok(await browser.evaluate(`(() => { const e = document.querySelector("${POPUP}"); return e.scrollWidth <= e.clientWidth + 1; })()`), "nothing runs out sideways");
			await away(browser);
			await gone(w);
		};
		await inside("Follow-up task 3");
		await browser.drag("[data-coding-splitter]", 60, 300);
		await inside(UPLOADS);
		await browser.drag("[data-coding-splitter]", 520, 300);
		await inside(UPLOADS);
		noErrors(w);
	});

	it("stay with the keyboard's row through the scroll that brings it into view", async () => {
		const w = await rail({ viewport: { ...DESKTOP, height: 520 }, many: 20 });
		const { browser } = w;
		const look = () =>
			browser.evaluate<{ row: string | null; shown: string | null; scroll: number; card: number; popup: number; bottom: number }>(`(() => {
				const active = document.activeElement, popup = document.querySelector("${POPUP}");
				return {
					row: active.matches("[data-coding-row]") ? active.closest("[data-thread-card]").dataset.threadCard : null,
					shown: popup?.dataset.threadHoverCard ?? null,
					scroll: document.querySelector("[data-coding-rail-scroll]").scrollTop,
					card: active.getBoundingClientRect().top - 32,
					popup: popup?.getBoundingClientRect().top ?? -1,
					bottom: popup?.getBoundingClientRect().bottom ?? -1,
				};
			})()`);
		// Down past the end of the window and back up under the toolbar, every row looked at once it all stands still.
		for (const [start, back] of [["Follow-up task 1", false], ["Follow-up task 12", true]] as const) {
			await browser.evaluate(`document.querySelector('${link(w, start)}').focus()`);
			await pause(browser, 250);
			let { scroll } = await look();
			let scrolled = 0;
			for (let step = 0; step < 16; step++) {
				await tab(browser, back);
				await pause(browser, 160);
				const now = await look();
				if (now.row === null) continue;
				if (now.scroll !== scroll) scrolled += 1;
				scroll = now.scroll;
				assert.equal(now.shown, now.row, `after ${step + 1} Tabs from ${start}`);
				// Beside its card, where the scroll left it, or held at the window's edge.
				assert.ok(Math.abs(now.popup - now.card) <= 1 || Math.abs(now.bottom - 512) <= 1, JSON.stringify(now));
			}
			assert.ok(scrolled >= 4, `${scrolled} of the rows were scrolled to`);
		}

		// Escape still closes them with the focus kept; a scroll brings nothing back, the next row does.
		const before = await look();
		assert.notEqual(before.shown, null);
		await browser.escape();
		await gone(w);
		assert.equal((await look()).row, before.row);
		await browser.evaluate(`document.querySelector("[data-coding-rail-scroll]").scrollBy(0, 12)`);
		await pause(browser, 250);
		assert.equal(await showing(w), null);
		await tab(browser);
		await tab(browser);
		await browser.wait(`document.querySelector("${POPUP}")?.dataset.threadHoverCard === document.activeElement.closest("[data-thread-card]").dataset.threadCard`);
		noErrors(w);
	});

	it("leave the keyboard's row once a scroll takes it out of view, under the toolbar too", async () => {
		const w = await rail({ viewport: { ...DESKTOP, height: 520 }, many: 20 });
		const { browser } = w;
		const name = "Follow-up task 5";
		const scroller = `document.querySelector("[data-coding-rail-scroll]")`;
		const at = () => browser.box(link(w, name));
		const again = async () => {
			await browser.evaluate(`document.querySelector('${link(w, name)}').blur()`);
			await browser.evaluate(`document.querySelector('${link(w, name)}').scrollIntoView({ block: "center" })`);
			await pause(browser, 150);
			await browser.evaluate(`document.querySelector('${link(w, name)}').focus()`);
			await shows(w, name);
		};
		await tab(browser);
		await again();
		await browser.evaluate(`${scroller}.scrollBy(0, 40)`);
		await pause(browser, 250);
		assert.equal(await showing(w), name, "a little further, still in view");

		const toolbar = await browser.evaluate<number>(`document.querySelector("[data-command-menu-button]").getBoundingClientRect().bottom`);
		await browser.evaluate(`${scroller}.scrollBy(0, ${(await at()).y - (toolbar - 30)})`);
		await gone(w);
		const covered = await at();
		assert.ok(covered.y > 0 && covered.y + covered.height <= toolbar, "covered by the toolbar, not yet out of the scroller");
		assert.ok(await browser.evaluate(`document.activeElement === document.querySelector('${link(w, name)}')`), "the focus stays");

		await again();
		await browser.evaluate(`${scroller}.scrollTo(0, 0)`);
		await gone(w);
		assert.ok((await at()).y > 480, "below the list's end");
		noErrors(w);
	});

	it("add their own word to the row's description and take only that one away", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		const row = `document.querySelector('${link(w, UPLOADS)}')`;
		const words = () => browser.evaluate<string | null>(`${row}.getAttribute("aria-describedby")`);
		const popup = () => browser.evaluate<string>(`document.querySelector("${POPUP}").id`);
		const close = async () => {
			await browser.escape();
			await gone(w);
			await away(browser);
			await pause(browser, 500);
		};
		await open(w, UPLOADS);
		assert.equal(await words(), await popup());
		await close();
		assert.equal(await words(), null, "nothing left where nothing was");

		// Another owner's: one there before, one taken away and one added while the details show.
		await browser.evaluate(`${row}.setAttribute("aria-describedby", "kept dropped")`);
		await open(w, UPLOADS);
		assert.equal(await words(), `kept dropped ${await popup()}`);
		await browser.evaluate(`${row}.setAttribute("aria-describedby", ${row}.getAttribute("aria-describedby").replace("dropped ", "") + " added")`);
		await close();
		assert.equal(await words(), "kept added");

		// And one that replaced the whole description.
		await open(w, UPLOADS);
		await browser.evaluate(`${row}.setAttribute("aria-describedby", "theirs")`);
		await close();
		assert.equal(await words(), "theirs");
		await browser.evaluate(`${row}.removeAttribute("aria-describedby")`);
		noErrors(w);
	});

	it("show a card the keyboard reaches clear of the toolbar", async () => {
		const w = await rail({ viewport: { ...DESKTOP, height: 520 }, many: 20 });
		const { browser } = w;
		await browser.evaluate(`document.querySelector('${link(w, "Follow-up task 9")}').focus()`);
		for (let step = 0; step < 12; step++) await tab(browser, true);
		const [toolbar, focused] = await browser.evaluate<[number, number]>(
			`[document.querySelector("[data-command-menu-button]").getBoundingClientRect().bottom, document.activeElement.closest("[data-thread-card]").getBoundingClientRect().top]`,
		);
		assert.ok(focused >= toolbar, `${focused} under ${toolbar}`);
		noErrors(w);
	});

	it("ask the server for nothing new", async () => {
		const w = closing(await world({ viewport: DESKTOP }));
		const { browser } = w.page;
		const ready = { ...w, browser };
		await browser.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `globalThis.sent = 0; const send = WebSocket.prototype.send; WebSocket.prototype.send = function (data) { globalThis.sent += 1; return send.call(this, data); };`,
		});
		await w.page.open("/?app=pi.coding.app");
		await browser.wait(`document.querySelectorAll("[data-thread-branch]").length >= 5 && document.querySelectorAll("[data-thread-provider]").length >= 7`);
		await pause(browser, 2000);
		const before = await browser.evaluate<number>("globalThis.sent");
		for (const name of [UPLOADS, FAILED, GRID]) await open(ready, name);
		await pause(browser, 500);
		assert.equal(await browser.evaluate("globalThis.sent"), before);
		noErrors(w);
	});

	it("lose the machine, the folder and the branch with the person's access, while they show", async () => {
		const w = await rail({ viewport: DESKTOP, reader: true });
		const { browser } = w;
		await browser.wait(`document.querySelector('${card(w, GRID)} [data-thread-branch]')`);
		await open(w, GRID);
		const before = await facts(browser);
		assert.deepEqual([before.branch, before.folder], ["main", w.folders.get("webshop")]);
		await w.withdrawMachine();
		await browser.wait(`document.querySelector("${POPUP} [data-thread-fact=folder], ${POPUP} [data-thread-fact=branch], ${POPUP} [data-thread-fact=machine]") === null`);
		assert.equal(await showing(w), GRID);
		assert.ok(!(await browser.evaluate<string>("document.body.innerText")).includes(w.folders.get("webshop")!));
		noErrors(w);
	});

	it("follow a session moved to another folder, while they show", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await browser.wait(`document.querySelector('${card(w, GRID)} [data-thread-branch="main"]')`);
		await open(w, GRID);
		await browser.evaluate(`void (globalThis.pairs = new Set(), new MutationObserver(() => { const f = (n) => document.querySelector("${POPUP} [data-thread-fact=" + n + "] dd")?.textContent ?? "-"; globalThis.pairs.add(f("folder").split("/").at(-1) + " " + f("branch")); }).observe(document.body, { childList: true, subtree: true, characterData: true }))`);
		await w.move(GRID, w.folders.get("webshop-favorites")!);
		await browser.wait(`document.querySelector("${POPUP} [data-thread-fact=branch] dd")?.textContent === "feature/site-favorites"`);
		const pairs = await browser.evaluate<string[]>("[...globalThis.pairs]");
		assert.ok(!pairs.includes("webshop-favorites main"), `the old branch never with the new folder: ${pairs}`);
		noErrors(w);
	});

	it("go when the sidebar closes and aren't offered in the project folders", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await open(w, UPLOADS);
		// As its key does it: the sidebar goes with the pointer where it was.
		await browser.evaluate(`document.querySelector("[data-thread-sidebar-brand] [data-coding-rail-collapse]").click()`);
		await browser.wait(`document.querySelector("[data-coding-sidebar][data-collapsed]")`);
		await gone(w);
		await browser.click("[data-thread-sidebar-expand] [data-coding-rail-collapse]");
		await browser.click("[data-thread-filter]");
		await browser.click('[data-thread-choice="folders"]');
		await browser.click(`[data-coding-fold="${w.at.get("webshop")}"]`);
		const row = `[data-coding-places] [data-coding-row="${w.at.get(UPLOADS)}"]`;
		await browser.wait(`document.querySelector('${row}')?.checkVisibility()`);
		await still(browser, row);
		await hover(browser, row);
		await pause(browser, 900);
		assert.equal(await showing(w), null);
		await browser.click(`:has(> [data-coding-row="${w.at.get(UPLOADS)}"]) [data-coding-more]`.replace(/^/, "[data-coding-places] "));
		await browser.wait(`document.querySelector('[data-coding-menu] [data-coding-action$=".rename"]')`);
		assert.equal(await browser.evaluate(`document.querySelector('[data-coding-menu] [data-coding-action="firstpick.thread-sidebar.details"]') === null`), true);
		noErrors(w);
	});
});

describe("the details sheet", { skip: BROWSER_SKIP }, () => {
	const ACTION = '[data-coding-action="firstpick.thread-sidebar.details"]';
	const SHEET = "[data-thread-details]";
	const said = { en: ["Session details", "Working folder", "Project"], de: ["Sitzungsdetails", "Arbeitsordner", "Projekt"] } as const;

	for (const language of ["en", "de"] as const) {
		it(`opens from the row's sheet on a phone, closes on Back and leaves the list as it was (${language})`, async () => {
			const w = await rail({ viewport: PHONE, language });
			const { browser } = w;
			// A finger resting on a card and a tap: no hover, the tap opens the session.
			const at = await browser.box(card(w, FAVORITES));
			await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: at.x + 40, y: at.y + 40 }] });
			await pause(browser, 300);
			await browser.call("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
			await pause(browser, 800);
			assert.equal(await showing(w), null);

			await browser.click(`${card(w, LONG)} [data-coding-more]`);
			const action = `[data-coding-menu-sheet] ${ACTION}`;
			await browser.wait(`document.querySelector('${action}')`);
			await still(browser, action);
			const target = await browser.box(action);
			assert.ok(target.height >= 40 && target.width >= 200);
			assert.ok((await browser.text(action)).includes(said[language][0]));
			await browser.click(action);
			await browser.wait(`document.querySelector('${SHEET}')?.checkVisibility() && document.querySelector("[data-coding-menu-sheet]") === null`);
			await still(browser, SHEET);
			const text = await browser.evaluate<string>(`document.querySelector('${SHEET}').innerText`);
			for (const words of [...said[language], LONG, w.folders.get("notes")!, "faux-1 · Alpha Models"]) assert.ok(text.includes(words), `${words} in ${text}`);
			assert.ok(await browser.evaluate(`document.documentElement.scrollWidth <= innerWidth && document.querySelector('${SHEET}').scrollWidth <= innerWidth`));
			await browser.back();
			await browser.wait(`document.querySelector('${SHEET}') === null`);
			if (!(await browser.evaluate(`document.querySelector("[data-coding-drawer]") !== null`))) await browser.click("[data-coding-rail-open]");
			await still(browser, link(w, FAVORITES));
			await browser.click(link(w, FAVORITES));
			await browser.wait(`location.pathname.includes(${JSON.stringify(w.at.get(FAVORITES))})`);
			noErrors(w);
		});
	}

	it("opens from the row menu on a desktop, live, and ends with its card", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await openMenu(w, GRID);
		await browser.click(`[data-coding-menu] ${ACTION}`);
		await browser.wait(`document.querySelector('${SHEET}')?.checkVisibility()`);
		assert.equal((await facts(browser, SHEET)).branch, "main");
		await browser.escape();
		await browser.wait(`document.querySelector('${SHEET}') === null`);
		await openMenu(w, GRID);
		await browser.click(`[data-coding-menu] ${ACTION}`);
		await browser.wait(`document.querySelector('${SHEET}')?.checkVisibility()`);
		// The session starts working: its card leaves the list for the folded shelf, and its sheet with it.
		await w.state(GRID, 0, "working");
		await browser.wait(`document.querySelector('${SHEET}') === null && document.querySelector('${card(w, GRID)}') === null`);
		await browser.click(link(w, UPLOADS));
		await browser.wait(`document.querySelector('${card(w, UPLOADS)}[data-selected]')`);
		noErrors(w);
	});
});
