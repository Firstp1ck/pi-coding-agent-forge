// The sidebar in a real Pi and Chromium: the flat list and its geometry, the host's own actions through it, what a
// restricted reader sees, and that nothing leaks out of the rail. Needs `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { rename } from "node:fs/promises";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { BROWSER_SKIP, type Browser, DESKTOP, PHONE, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { away, card, closing, fits, hover, link, names, noErrors, openMenu, rail, showArchive, shown, still, style, tab } from "./page.ts";
import { LONG, type World, world } from "./world.ts";

describe("the thread list", { skip: BROWSER_SKIP }, () => {
	it("is the default: every project's sessions flat, pinned first, then by activity, working ones on their shelf", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		assert.deepEqual(await names(browser), [
			"Release checklist",
			"Site favorites and download page",
			"Require login for uploads",
			"Update setup steps",
			LONG,
			"Refactor product grid",
			"Disk and memory check",
		]);
		// One start for all: no card is indented under a project.
		const starts = await browser.evaluate<number[]>(
			`[...document.querySelectorAll("[data-thread-card] [data-coding-row-name]")].map((e) => Math.round(e.getBoundingClientRect().left))`,
		);
		assert.deepEqual(new Set(starts), new Set([18]));
		// The host's tree and Pinned are out of the page, their rows with them.
		assert.equal(
			await browser.evaluate(
				`[...document.querySelectorAll("[data-coding-places] [data-coding-row], [data-coding-pinned]")].filter(${shown}).length`,
			),
			0,
		);
		assert.equal(await browser.text('[data-thread-shelf="working"] > button span:nth-child(2)'), "1");
		await browser.click('[data-thread-shelf="working"] > button');
		await browser.wait(`document.querySelector('[data-thread-shelf="working"][data-open] ${card(w, "Add expiring share links")}')`);
		assert.equal(
			await browser.evaluate(`document.querySelector('${card(w, "Add expiring share links")} [data-thread-status]').dataset.threadStatus`),
			"working",
		);
		noErrors(w);
	});

	it("names each session's real project, branch or machine, provider, status and age", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		const at = async (name: string) =>
			browser.evaluate<Record<string, string | null>>(`(() => {
				const e = document.querySelector('${card(w, name)}');
				return {
					project: e.querySelector("[data-thread-project]").textContent,
					branch: e.querySelector("[data-thread-branch]")?.textContent ?? null,
					machine: e.querySelector("[data-thread-machine]")?.checkVisibility() ? "shown" : null,
					provider: e.querySelector("[data-thread-provider] [aria-label], [data-thread-provider][aria-label]")?.ariaLabel ?? null,
					status: e.querySelector("[data-thread-status]").dataset.threadStatus,
					pin: e.querySelector("[data-thread-pin]") === null ? null : "pinned",
				};
			})()`);
		await browser.wait(`document.querySelectorAll("[data-thread-branch]").length >= 5`);
		await browser.wait(`document.querySelectorAll("[data-thread-provider]").length >= 7`);
		const expected = {
			"Release checklist": { project: "field-guide", branch: "docs/setup-steps", pin: "pinned", status: "idle" },
			"Site favorites and download page": { project: "webshop", branch: "feature/site-favorites", status: "idle" },
			"Require login for uploads": {
				project: "webshop",
				branch: "feature/disable-uploads-for-signed-out-users",
				status: "idle",
			},
			"Update setup steps": { project: "field-guide", branch: "docs/setup-steps", status: "failed" },
			[LONG]: { project: "field-guide", branch: null, machine: "shown", status: "idle" },
			"Disk and memory check": { project: "No project", branch: null, machine: null, status: "unread" },
		};
		for (const [name, facts] of Object.entries(expected)) {
			const found = await at(name);
			for (const [fact, value] of Object.entries(facts)) assert.equal(found[fact], value, `${name}: ${fact}`);
		}
		assert.equal((await at("Release checklist")).provider, "Bravo Models");
		assert.equal((await at("Site favorites and download page")).provider, "Alpha Models");
		noErrors(w);
	});

	it("keeps the reference's geometry: 256 px, the toolbar at 76, cards of 78 px every 83, metadata at the end", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		const middle = async (selector: string) => {
			const { x, y, width, height } = await browser.box(selector);
			return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
		};
		assert.equal((await browser.box("[data-coding-sidebar]")).width, 256);
		assert.equal((await middle("[data-coding-sidebar] [data-coding-rail-collapse]")).y, 26);
		assert.deepEqual(await middle("[data-command-menu-button]").then(({ y }) => y), 76);
		assert.deepEqual(await middle("[data-thread-filter]"), { x: 177, y: 76 });
		assert.deepEqual(await middle("[data-coding-new-more]"), { x: 205, y: 76 });
		assert.deepEqual(await middle("[data-coding-new]"), { x: 233, y: 76 });
		const cards = await browser.evaluate<{ x: number; y: number; width: number; height: number }[]>(
			`[...document.querySelectorAll("[data-thread-list] > ul > li")].map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })`,
		);
		cards.slice(0, 6).forEach((box, index) => {
			assert.ok(Math.abs(box.y - (102 + 83 * index)) <= 1, `card ${index} at ${box.y}`);
			assert.deepEqual([box.x, box.width, Math.round(box.height)], [8, 239, 78]);
		});
		// The age, the status and the provider end in one column.
		const ends = await browser.evaluate<number[]>(
			`[...document.querySelectorAll("[data-thread-status], [data-thread-provider]")].map((e) => Math.round(e.getBoundingClientRect().right))`,
		);
		assert.deepEqual(new Set(ends), new Set([237]));
		for (const [selector, y] of [['[data-thread-shelf="settled"] > button', 835], ["[data-coding-pi-settings]", 880]] as const)
			assert.ok(Math.abs((await middle(selector)).y - y) <= 1, selector);
		const long = `${link(w, LONG)} [data-coding-row-name]`;
		assert.ok(
			await browser.evaluate(`(() => { const e = document.querySelector('${long}'); return e.scrollWidth > e.clientWidth; })()`),
		);
		assert.equal(await style(browser, long, "textOverflow"), "ellipsis");
		noErrors(w);
	});

	it("opens a session from anywhere on its card and tells selected, hovered and focused apart", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		const name = "Refactor product grid";
		const surface = (of: string) => `${card(w, of)} > :has(> [data-coding-row])`;
		// On the branch, off the name: the words around the host's row take no press.
		const box = await browser.box(card(w, name));
		for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
			await browser.call("Input.dispatchMouseEvent", {
				type,
				x: box.x + 20,
				y: box.y + 62,
				button: "left",
				buttons: 1,
				clickCount: 1,
			});
		}
		await browser.wait(`document.querySelector('${card(w, name)}[data-selected]')`);
		assert.ok((await browser.evaluate<string>("location.pathname")).includes(w.at.get(name)!));
		await away(browser);
		const other = "Require login for uploads";
		const plain = await style(browser, surface(other), "backgroundColor");
		const selected = await style(browser, surface(name), "backgroundColor");
		await hover(browser, card(w, other));
		const hovered = await style(browser, surface(other), "backgroundColor");
		assert.equal(new Set([plain, hovered, selected]).size, 3);
		await hover(browser, card(w, name));
		assert.equal(await style(browser, surface(name), "backgroundColor"), selected);
		await away(browser);
		await browser.evaluate(`document.querySelector('${link(w, other)}').focus()`);
		await tab(browser);
		await tab(browser, true);
		assert.equal(await style(browser, surface(other), "outlineStyle"), "solid");
		const ring = await browser.box(surface(other));
		const width = Number.parseFloat(await style(browser, surface(other), "outlineWidth"));
		assert.ok(ring.x - width >= 0 && ring.x + ring.width + width <= 256, "the ring is not clipped");
		noErrors(w);
	});

	it("pins, unpins, renames and archives through the host's own row menu, the focus staying in the list", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		const name = "Refactor product grid";
		const inList = () => browser.evaluate<string | null>(`document.activeElement.closest("[data-thread-card]")?.dataset.threadCard ?? null`);
		await openMenu(w, name);
		const offered = await browser.evaluate<string[]>(
			`[...document.querySelectorAll("[data-coding-menu] [data-coding-action]")].map((e) => e.dataset.codingAction.split(".").at(-1))`,
		);
		for (const action of ["pin", "rename", "move", "share", "settings", "archive", "remove"])
			assert.ok(offered.includes(action), `${action} in ${offered}`);
		await browser.click('[data-coding-menu] [data-coding-action$=".pin"]');
		await browser.wait(`document.querySelector('${card(w, name)} [data-thread-pin]')`);
		assert.deepEqual((await names(browser)).slice(0, 2), [name, "Release checklist"]);

		await openMenu(w, name);
		await browser.click('[data-coding-menu] [data-coding-action$="pin"]');
		await browser.wait(`!document.querySelector('${card(w, name)} [data-thread-pin]')`);

		await openMenu(w, name);
		await browser.click('[data-coding-menu] [data-coding-action$=".rename"]');
		const field = `${card(w, name)} input`;
		await browser.wait(`document.activeElement === document.querySelector('${field}')`);
		const [input, outer] = [await browser.box(field), await browser.box(card(w, name))];
		assert.ok(input.x >= outer.x && input.x + input.width <= outer.x + outer.width && input.width > 120);
		await browser.call("Input.insertText", { text: "Product grid, second try" });
		await browser.enter();
		await browser.wait(`document.querySelector('${link(w, name)}')?.textContent === "Product grid, second try"`);

		// Archived by keyboard: the next card takes the focus, and the native Archive lists the session.
		await browser.evaluate(`document.querySelector('${card(w, name)} [data-coding-more]').focus()`);
		await browser.enter();
		await browser.wait(`document.querySelector('[data-coding-menu] [data-coding-action$=".archive"]')`);
		await browser.evaluate(`document.querySelector('[data-coding-menu] [data-coding-action$=".archive"]').focus()`);
		await browser.enter();
		await browser.wait(`!document.querySelector('${card(w, name)}')`);
		await browser.wait(`document.activeElement.closest("[data-thread-card]")`);
		assert.equal(await inList(), w.at.get("Disk and memory check"));
		await showArchive(browser);
		await browser.click("[data-coding-archive-fold]");
		await browser.wait(`document.querySelector('[data-coding-archived-row="${w.at.get(name)}"]')?.checkVisibility()`);
		noErrors(w);
	});

	it("filters by project through the server and back", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await browser.click("[data-thread-filter]");
		await browser.wait(`document.querySelectorAll("[data-thread-filter-menu] [role=menuitemradio]").length === 3`);
		await browser.click(`[data-thread-choice="${w.at.get("field-guide")}"]`);
		await browser.wait(`document.querySelectorAll("[data-thread-list] [data-thread-card]").length === 3`);
		assert.deepEqual(await names(browser), ["Release checklist", "Update setup steps", LONG]);
		assert.equal(await browser.text("[data-thread-scope]"), "field-guide");
		const chip = await browser.evaluate<string>(`document.querySelector("[data-thread-scope]").getAttribute("aria-label")`);
		assert.equal(chip, "field-guide, show all projects", "its name has the words it shows");
		assert.equal(await browser.evaluate(`document.querySelector('[data-thread-shelf="working"]') === null`), true);
		await browser.reload();
		await browser.wait(`document.querySelectorAll("[data-thread-list] [data-thread-card]").length === 3`);
		await browser.click("[data-thread-scope]");
		await browser.wait(`document.querySelectorAll("[data-thread-list] [data-thread-card]").length === 7`);
		noErrors(w);
	});

	it("loads more on request and keeps the toolbar and the foot in place", async () => {
		const w = await rail({ viewport: { ...DESKTOP, height: 700 }, many: 60 });
		const { browser } = w;
		const count = `document.querySelectorAll("[data-thread-list] > ul > li").length`;
		assert.equal(await browser.evaluate(count), 50);
		assert.ok(await fits(browser, "[data-coding-sidebar]"));
		const fixed = async () => [await browser.box("[data-command-menu-button]"), await browser.box("[data-coding-rail-foot]")];
		const before = await fixed();
		await browser.evaluate(`document.querySelector("[data-thread-more]").scrollIntoView()`);
		assert.deepEqual(await fixed(), before);
		await browser.click("[data-thread-more]");
		await browser.wait(`${count} === 67`);
		noErrors(w);
	});
});

describe("a card's words", { skip: BROWSER_SKIP }, () => {
	const words = {
		en: { unread: "Unread", failed: "Failed", working: "Working", none: "No project", settled: "Settled" },
		de: {
			unread: "Ungelesen",
			failed: "Fehlgeschlagen",
			working: "Arbeitet",
			none: "Kein Projekt",
			settled: "Abgeschlossen",
		},
	} as const;
	for (const language of ["en", "de"] as const) {
		it(`say the status as it is, at the card's top right, in the browser's language (${language})`, async () => {
			const w = await rail({ viewport: DESKTOP, language });
			const { browser } = w;
			const said = words[language];
			await browser.click('[data-thread-shelf="working"] > button');
			await browser.wait(`document.querySelector('${card(w, "Add expiring share links")}')`);
			await away(browser);
			const status = {
				"Disk and memory check": said.unread,
				"Update setup steps": said.failed,
				"Add expiring share links": said.working,
			};
			for (const [name, word] of Object.entries(status)) {
				await browser.wait(`document.querySelector('${card(w, name)} [data-thread-status]').checkVisibility({ opacityProperty: true, visibilityProperty: true })`);
				const slot = `${card(w, name)} [data-thread-status]`;
				// `innerText`: the words as rendered, none that are hidden.
				assert.equal(await browser.evaluate(`document.querySelector('${slot}').innerText.trim()`), word, name);
				const [box, outer] = [await browser.box(slot), await browser.box(card(w, name))];
				assert.ok(box.width > 30 && Math.abs(box.x + box.width - (outer.x + outer.width - 10)) <= 1, `${name}: at the end`);
				assert.ok(Math.abs(box.y + box.height / 2 - (outer.y + 18)) <= 1, `${name}: on the first line`);
			}
			const text = await browser.evaluate<string>(`document.querySelector("[data-coding-sidebar]").innerText`);
			assert.ok(text.includes(said.none) && text.includes(said.settled), text);
			assert.ok(!/\b(Done|Fertig)\b/.test(text), "nothing claims an unread answer is a finished task");
			assert.equal(await browser.evaluate("document.documentElement.lang.slice(0, 2)"), language);
			noErrors(w);
		});
	}
});

describe("a card's branch", { skip: BROWSER_SKIP }, () => {
	const branch = (w: World, name: string) => `document.querySelector('${card(w, name)} [data-thread-branch]')?.dataset.threadBranch`;
	const machine = (w: World, name: string) => `document.querySelector('${card(w, name)} [data-thread-machine]')?.checkVisibility()`;

	it("is read once for each session's own card, also where two share a folder, and only for cards in view", async () => {
		const w = closing(await world({ viewport: DESKTOP, many: 40 }));
		const { browser } = w.page;
		// A read is the one call that sends a folder's path: counted on the page's socket.
		const folder = w.folders.get("webshop")!;
		await browser.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `globalThis.reads = 0; const send = WebSocket.prototype.send; WebSocket.prototype.send = function (data) { const text = typeof data === "string" ? data : new TextDecoder().decode(data); for (const at of text.matchAll(/${folder.replaceAll("/", "\\/")}(?![-\\w])/g)) globalThis.reads += 1; return send.call(this, data); };`,
		});
		await w.page.open("/?app=pi.coding.app");
		await browser.wait(`${branch(w, "Refactor product grid")} === "main" && ${branch(w, "Follow-up task 1")} === "main"`);
		await browser.evaluate("new Promise((done) => setTimeout(done, 1500))");
		const count = await browser.evaluate<{ reads: number; shown: number; cards: number }>(
			`({ reads, shown: document.querySelectorAll('[data-thread-branch="main"]').length, cards: document.querySelectorAll("[data-thread-card]").length })`,
		);
		assert.equal(count.reads, count.shown, JSON.stringify(count));
		assert.ok(count.shown > 1 && count.shown < 20 && count.cards === 47, JSON.stringify(count));
		noErrors(w);
	});

	it("follows its session to another folder and gives way to the machine without a repository", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		const name = "Refactor product grid";
		await browser.wait(`${branch(w, name)} === "main"`);
		await w.move(name, w.folders.get("webshop-favorites")!);
		await browser.wait(`${branch(w, name)} === "feature/site-favorites"`);
		await w.move(name, w.folders.get("notes")!);
		await browser.wait(`${branch(w, name)} === undefined && ${machine(w, name)}`);
		noErrors(w);
	});

	it("goes when a later read is refused, and comes back with a read that isn't", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		const name = "Site favorites and download page";
		const folder = w.folders.get("webshop-favorites")!;
		await browser.wait(`${branch(w, name)} === "feature/site-favorites"`);
		await rename(folder, `${folder}-away`);
		await w.state(name, 6);
		await browser.wait(`${branch(w, name)} === undefined && ${machine(w, name)}`);
		await rename(`${folder}-away`, folder);
		await w.state(name, 5);
		await browser.wait(`${branch(w, name)} === "feature/site-favorites"`);
		noErrors(w);
	});

	it("goes at once when the person loses the machine, with no new activity", async () => {
		const w = await rail({ viewport: DESKTOP, reader: true });
		const { browser } = w;
		await browser.wait(`${branch(w, "Refactor product grid")} === "main"`);
		await w.withdrawMachine();
		await browser.wait(`document.querySelector("[data-thread-branch]") === null`);
		assert.ok((await names(browser)).includes("Refactor product grid"), "the sessions stay");
		noErrors(w);
	});
});

describe("around the list", { skip: BROWSER_SKIP }, () => {
	it("has a Tab order that is what the eye sees", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await browser.evaluate(`document.querySelector("[data-command-menu-button]").focus()`);
		const order: string[] = [];
		for (let i = 0; i < 4; i++) {
			await tab(browser);
			order.push(
				await browser.evaluate(
					`(() => { const e = document.activeElement; return ["thread-filter", "coding-new-more", "coding-new", "coding-row"].find((m) => e.matches("[data-" + m + "]")) ?? e.outerHTML.slice(0, 90); })()`,
				),
			);
		}
		assert.deepEqual(order, ["thread-filter", "coding-new-more", "coding-new", "coding-row"]);
		noErrors(w);
	});

	it("opens Pi's own search, the start screen and the New menu with its project", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await browser.click("[data-command-menu-button]");
		await browser.wait(`document.activeElement?.matches('[role="dialog"] input, [role="combobox"]')`);
		await browser.escape();
		await browser.wait(`!document.activeElement?.matches('[role="dialog"] input, [role="combobox"]')`);
		await browser.click(link(w, "Disk and memory check"));
		await browser.wait(`document.querySelector('${card(w, "Disk and memory check")}[data-selected]')`);
		await browser.click("[data-coding-new]");
		await browser.wait(`location.pathname.includes("/~new/")`);
		await browser.click("[data-coding-new-more]");
		await browser.wait(`document.querySelector('[data-coding-new-menu] [data-coding-new-entry="pi.coding.project"]')`);
		noErrors(w);
	});

	it("opens the host's project folders from the filter menu, and back", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await browser.click("[data-thread-filter]");
		await browser.click('[data-thread-choice="folders"]');
		const fold = `[data-coding-fold="${w.at.get("field-guide")}"]`;
		await browser.wait(`document.querySelector('${fold}')?.checkVisibility() && !document.querySelector("[data-thread-list]")`);
		await browser.click('[data-coding-things-switch="content"]');
		await browser.wait(`document.querySelector("[data-coding-things-label]")?.checkVisibility()`);
		await browser.wait(`document.querySelector("[data-coding-pinned]")?.checkVisibility()`);
		await browser.click(`${fold}[aria-expanded="false"]`);
		await browser.wait(`document.querySelector('[data-coding-places] [data-coding-row="${w.at.get("Update setup steps")}"]')`);
		assert.ok(await fits(browser, "[data-coding-sidebar]"));
		await browser.click("[data-thread-filter]");
		await browser.click('[data-thread-choice="threads"]');
		await browser.wait(`document.querySelectorAll("[data-thread-list] [data-thread-card]").length === 7`);
		noErrors(w);
	});

	it("keeps filtered thread cards mounted while Pi's commands and the layers button change content", async () => {
		const w = await rail({ viewport: DESKTOP, language: "de" });
		const { browser } = w;
		const store = await thingsStore(w.page.server.host, ctx);
		const doc = await store.make(
			{ kind: DocumentKind.name, workspace: w.pi, name: "Project notes", input: {}, by: { kind: "manual" } },
			ctx,
		);
		const content = `[data-coding-rail] [data-coding-thing="${doc}"]`;
		const switchIs = (state: string) => `document.querySelector('[data-coding-things-switch="${state}"]')`;
		const command = async (label: string) => {
			await browser.click("[data-command-menu-button]");
			await browser.wait(`document.activeElement?.matches('[data-command-menu] input')`);
			await browser.call("Input.insertText", { text: label });
			const row = `[data-command-menu] [data-command-row="${label}"]`;
			await browser.wait(`document.querySelector('${row}')`);
			await browser.click(row);
			await browser.wait(`!document.querySelector('[data-command-menu]')`);
		};

		await browser.click("[data-thread-filter]");
		await browser.click(`[data-thread-choice="${w.at.get("field-guide")}"]`);
		await browser.wait(`document.querySelector("[data-thread-scope]")?.textContent === "field-guide"`);
		const list = `document.querySelector("[data-thread-list]")`;
		await browser.evaluate(`void (globalThis.testThreadList = ${list})`);
		const cardNames = ["Release checklist", "Update setup steps", LONG];
		const assertCards = async () => {
			assert.equal(await browser.evaluate(`${list} === globalThis.testThreadList && ${list}.checkVisibility()`), true);
			assert.deepEqual(await names(browser), cardNames);
			assert.equal(await browser.evaluate(`document.querySelector('[data-coding-fold="${w.at.get("field-guide")}"]')?.checkVisibility()`), false);
		};
		const docVisible = `document.querySelector('${content}')?.checkVisibility()`;
		await command("Dinge ausblenden");
		await browser.wait(switchIs("none"));
		await browser.wait(`!(${docVisible})`);
		await assertCards();

		await command("Inhalte anzeigen");
		await browser.wait(switchIs("content"));
		await assertCards();
		await browser.wait(docVisible);
		assert.equal(await browser.evaluate(`document.querySelector("[data-coding-archive]")?.checkVisibility()`), false);
		await showArchive(browser);
		await browser.wait(`document.querySelector("[data-coding-archive]")?.checkVisibility()`);
		assert.equal(await browser.evaluate(docVisible), true);

		await command("Alle Dinge anzeigen");
		await browser.wait(switchIs("all"));
		await browser.wait(`document.querySelector("[data-coding-things-label]")?.checkVisibility()`);
		await assertCards();
		await browser.click('[data-coding-things-switch="all"][aria-label="Dinge ausblenden"]');
		await browser.wait(switchIs("none"));
		await browser.wait(`!(${docVisible})`);
		await assertCards();
		await browser.click('[data-coding-things-switch="none"][aria-label="Inhalte anzeigen"]');
		await browser.wait(docVisible);
		await assertCards();
		noErrors(w);
	});

	it("keeps Settings, Inbox and Home in the foot, and the collapse control and its focus in place", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		await browser.click("[data-coding-pi-settings]");
		await browser.wait(`document.querySelector('[data-coding-pi-settings="on"]')`);
		await browser.click("[data-coding-inbox-entry]");
		await browser.wait(`document.querySelector('[data-coding-inbox-entry][aria-pressed="true"]')`);
		const before = await browser.box("[data-thread-sidebar-brand] [data-coding-rail-collapse]");
		await browser.click("[data-coding-rail-collapse]");
		await browser.wait(`document.querySelector("[data-coding-sidebar][data-collapsed]")`);
		assert.deepEqual(await browser.box("[data-thread-sidebar-expand] [data-coding-rail-collapse]"), before);
		assert.equal(await browser.evaluate(`document.querySelectorAll("[data-coding-rail-foot] [data-coding-rail-collapse]").length`), 0);
		// Tab follows what is drawn: New and Search come after it.
		await tab(browser);
		assert.equal(await browser.evaluate(`document.activeElement.closest("[data-coding-compact-top]") !== null`), true);
		await tab(browser, true);
		assert.ok((await browser.box("[data-coding-sidebar]")).width < 80);
		assert.equal(
			await browser.evaluate(`document.activeElement.matches('[data-thread-sidebar-expand] [data-coding-rail-collapse][aria-expanded="false"]')`),
			true,
		);
		await browser.enter();
		await browser.wait(`document.querySelector("[data-coding-sidebar]:not([data-collapsed])")`);
		assert.equal(
			await browser.evaluate(`document.activeElement.matches('[data-thread-sidebar-brand] [data-coding-rail-collapse]')`),
			true,
		);
		assert.equal(await browser.evaluate(`document.querySelector("[data-thread-sidebar-expand]")`), null);
		assert.equal((await browser.box("[data-coding-sidebar]")).width, 256);
		// Beside a session, whose tabs go up into the title row, it keeps its place too.
		await browser.click(link(w, "Refactor product grid"));
		await browser.wait(`document.querySelector('[data-title-row="up"]')`);
		await browser.click("[data-thread-sidebar-brand] [data-coding-rail-collapse]");
		await browser.wait(`document.querySelector("[data-thread-sidebar-expand] button")`);
		assert.deepEqual(await browser.box("[data-thread-sidebar-expand] [data-coding-rail-collapse]"), before);
		await browser.click("[data-thread-sidebar-expand] [data-coding-rail-collapse]");
		await browser.wait(`document.querySelector("[data-coding-sidebar]:not([data-collapsed])")`);
		await browser.click("[data-coding-pi-mark]");
		await browser.wait(`location.pathname === "/" && !document.querySelector("[data-coding-sidebar]")`);
		noErrors(w);
	});

	it("follows the dragged border, down to a narrow rail", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		const width = `document.querySelector("[data-coding-sidebar]").getBoundingClientRect().width`;
		await browser.drag("[data-coding-splitter]", 360, 450);
		await browser.wait(`Math.abs(${width} - 360) < 4`);
		await browser.drag("[data-coding-splitter]", 60, 450);
		await browser.wait(`${width} < 256`);
		assert.ok(await fits(browser, "[data-coding-sidebar]"));
		noErrors(w);
	});

	it("fits a phone's drawer: touch targets, the row sheet, Back and closing on a pick", async () => {
		const w = await rail({ viewport: PHONE });
		const { browser } = w;
		assert.ok(await browser.evaluate("document.documentElement.scrollWidth <= innerWidth"));
		assert.ok(await fits(browser, "[data-coding-drawer]"));
		for (const control of ["[data-coding-new]", "[data-coding-new-more]", "[data-thread-filter]", "[data-command-menu-button]", `${card(w, LONG)} [data-coding-more]`]) {
			const { width, height } = await browser.box(control);
			assert.ok(width >= 40 && height >= 40, `${control}: ${width} x ${height}`);
		}
		const [more, name] = [
			await browser.box(`${card(w, LONG)} [data-coding-more]`),
			await browser.box(`${card(w, LONG)} [data-coding-row-name]`),
		];
		assert.ok(name.x + name.width <= more.x, "the name ends before the menu button");
		await browser.click(`${card(w, LONG)} [data-coding-more]`);
		await browser.wait(`document.querySelector('[data-coding-menu-sheet] [data-coding-action$=".pin"]')`);
		await browser.back();
		// The host's own step: Back leaves the row sheet and the drawer under it.
		await browser.wait(`!document.querySelector("[data-coding-menu-sheet]") && !document.querySelector("[data-coding-drawer]")`);
		await browser.click("[data-coding-rail-open]");
		await still(browser, "[data-thread-filter]");
		await browser.click("[data-thread-filter]");
		const choice = `[data-thread-filter-menu] [data-thread-choice="${w.at.get("webshop")}"]`;
		await browser.wait(`document.querySelector('${choice}')`);
		await still(browser, choice);
		await browser.click(choice);
		await browser.wait(`document.querySelectorAll("[data-thread-list] > ul > li").length === 3`);
		await browser.click(link(w, "Refactor product grid"));
		await browser.wait(
			`location.pathname.includes(${JSON.stringify(w.at.get("Refactor product grid"))}) && !document.querySelector("[data-coding-drawer]")`,
		);
		noErrors(w);
	});

	it("gives another plugin's header action a row of its own and leaves its group in the list", async () => {
		const w = await rail({ viewport: DESKTOP, neighbour: true });
		const { browser } = w;
		const search = await browser.box("[data-command-menu-button]");
		const action = await browser.box("[data-neighbour-action]");
		assert.ok(action.y >= search.y + search.height && action.width > 200);
		await browser.click("[data-neighbour-action]");
		await browser.wait(`document.querySelector("[data-neighbour-action]").textContent.includes("pressed")`);
		assert.ok(await browser.evaluate(`document.querySelector("[data-neighbour-group]").checkVisibility()`));
		noErrors(w);
	});

	it("puts other plugins' icons in the foot, by their order between Pi's own and Home, collapsed too", async () => {
		const w = await rail({ viewport: DESKTOP, neighbour: true });
		const { browser } = w;
		const foot = () =>
			browser.evaluate<string[]>(
				`[...document.querySelectorAll("[data-coding-rail-foot] > *")].map((e) => e.dataset.threadFootAction ?? "")`,
			);
		const added = ["test.neighbour.first", "test.neighbour.second"];
		assert.deepEqual((await foot()).slice(-3), [...added, ""]);
		const [first, things] = [await browser.box(`[data-thread-foot-action="${added[0]}"]`), await browser.box("[data-coding-things-switch]")];
		assert.deepEqual([first.width, first.height, first.y], [things.width, things.height, things.y]);
		await browser.click(`[data-thread-foot-action="${added[0]}"]`);
		await browser.wait(`document.body.hasAttribute("data-neighbour-foot")`);
		await browser.click("[data-coding-rail-collapse]");
		await browser.wait(`document.querySelector("[data-coding-sidebar][data-collapsed]")`);
		assert.deepEqual((await foot()).slice(-3), [...added, ""]);
		noErrors(w);
	});

	it("shows a Viewer of one project that project alone", async () => {
		const w = closing(await world({ viewport: DESKTOP, viewer: true }));
		const { browser } = w.page;
		await w.page.open(`/at/w/${w.at.get("webshop")}?from=pi.coding.app`);
		const hers = ["Site favorites and download page", "Require login for uploads", "Refactor product grid"];
		await browser.wait(
			`[...document.querySelectorAll("[data-coding-row]")].some((e) => e.checkVisibility() && e.textContent.includes("Refactor product grid"))`,
		);
		const text = await browser.evaluate<string>("document.documentElement.outerHTML");
		for (const name of hers) assert.ok(text.includes(name), name);
		for (const name of ["field-guide", "Release checklist", "Update setup steps", "Disk and memory check"])
			assert.ok(!text.includes(name), `${name} is not hers to see`);
		noErrors(w);
	});

	it("styles nothing outside the rail", async () => {
		const w = await rail({ viewport: DESKTOP });
		const { browser } = w;
		const matched = `(() => {
			const sheet = [...document.styleSheets].find((s) => { try { return [...s.cssRules].some((r) => r.cssText.includes("data-thread-list")); } catch { return false; } });
			if (!sheet) return { rules: 0, total: 0, outside: ["no stylesheet"] };
			const selectors = [];
			const walk = (rules, parent) => { for (const r of rules) {
				const own = r.selectorText?.replaceAll("&", ":is(" + parent + ")").replace(/::[a-z-]+/g, "");
				if (own) selectors.push(own);
				if (r.cssRules) walk(r.cssRules, own ?? parent);
			} };
			walk(sheet.cssRules, ":root");
			const all = selectors.flatMap((s) => [...document.querySelectorAll(s)]);
			const inside = "[data-coding-sidebar], [data-coding-sidebar] + [data-coding-splitter], [data-coding-drawer-kept]";
			return { rules: selectors.length, total: all.length, outside: all.filter((e) => !e.closest(inside)).map((e) => e.outerHTML.slice(0, 120)) };
		})()`;
		const coding = await browser.evaluate<{ rules: number; total: number; outside: string[] }>(matched);
		assert.ok(coding.rules > 60 && coding.total > 100, JSON.stringify(coding).slice(0, 200));
		assert.deepEqual(coding.outside, []);
		await browser.click("[data-coding-pi-mark]");
		await browser.wait(`location.pathname === "/" && !document.querySelector("[data-coding-sidebar]")`);
		const home = await browser.evaluate<{ rules: number; total: number }>(matched);
		assert.ok(home.rules > 60);
		assert.equal(home.total, 0, "nothing on Home matches");
		noErrors(w);
	});
});
