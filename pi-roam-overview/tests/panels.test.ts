// The terminal drawer, the right panel and "Open a surface": the pure parts, then all of it in a real browser.

import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { BROWSER_SKIP, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import type { PaneGroupId, PaneId, PaneNode } from "@earendil-works/pi-roam/v1/web/layout";
import { browserRoute, localUrl } from "../src/web/local-url.ts";
import { intoPanel, LAUNCHER, partsOf, TERMINALS } from "../src/web/panels.ts";
import { type World, world } from "./world.ts";

describe("an address of the Browser surface", () => {
	it("is one on this device, however it is typed", () => {
		assert.equal(localUrl("5173"), "http://localhost:5173/");
		assert.equal(localUrl(":5173/cart?x=1"), "http://localhost:5173/cart?x=1");
		assert.equal(localUrl(" localhost:3000 "), "http://localhost:3000/");
		assert.equal(localUrl("http://127.0.0.1:8080/a#b"), "http://127.0.0.1:8080/a#b");
	});
	it("is no other", () => {
		for (const text of [
			"",
			"example.com",
			"https://localhost:3000",
			"http://localhost.example.com",
			"http://localhost@example.com",
			"http://me:secret@localhost:3000",
			"javascript:alert(1)",
			"file:///etc/passwd",
			"192.168.1.4:3000",
		])
			assert.equal(localUrl(text), undefined, text);
	});
	it("is checked again where a link names it", () => {
		assert.deepEqual(browserRoute.parse([]), { value: undefined, inner: [] });
		assert.equal(browserRoute.parse([btoa("http://example.com/")]), undefined);
		assert.equal(browserRoute.parse(["no base64!"]), undefined);
	});
	it("keeps its place in the page's address without a slash", () => {
		for (const text of ["http://localhost:1/", "localhost:5173/ä/b?q=~~~>>>???&r=ü#x", "127.0.0.1:80/a/b/c"]) {
			const url = localUrl(text)!;
			const piece = browserRoute.format(url);
			assert.match(piece.join("/"), /^[\w-]+$/);
			assert.deepEqual(browserRoute.parse(piece), { value: url, inner: [] });
		}
	});
});

describe("a session's panes", () => {
	const CHAT = "transcript" as PaneId;
	const FILES = "side:pi.files.pane" as PaneId;
	const GONE = "side:some.plugin.pane" as PaneId;
	const group = (id: string, ...tabs: PaneId[]): PaneNode => ({
		kind: "group",
		paneGroup: id as PaneGroupId,
		tabs,
		active: tabs[0] ?? null,
		pending: null,
	});
	const beside = (...children: PaneNode[]): PaneNode => ({
		kind: "split",
		direction: "row",
		children,
		sizes: children.map(() => 1 / children.length),
	});
	const NONE = { drawer: false, panel: false };
	const listed = new Set([CHAT, FILES, TERMINALS, LAUNCHER]);

	it("are the drawer's or the panel's", () => {
		const tree = beside(group("a", CHAT), group("b", TERMINALS), group("c", FILES));
		assert.deepEqual(partsOf(tree, CHAT, NONE, listed).shown, { drawer: true, panel: true });
		const hidden = partsOf(tree, CHAT, { drawer: false, panel: true }, listed);
		assert.deepEqual([...hidden.out], [FILES]);
		assert.deepEqual(hidden.shown, { drawer: true, panel: false });
	});
	it("are none of the panel while their plugin is off", () => {
		const parts = partsOf(beside(group("a", CHAT), group("b", GONE)), CHAT, NONE, listed);
		assert.equal(parts.panel.size, 0);
		assert.equal(parts.shown.panel, false);
	});
	it("leave the terminals' own group, but not a drawer with other tabs", () => {
		const own = beside(group("a", CHAT), group("b", TERMINALS, FILES));
		assert.deepEqual(intoPanel(own, CHAT, FILES), { kind: "split", pane: FILES, paneGroup: "a", edge: "right" });
		const shared = beside(group("a", CHAT), group("b", TERMINALS, GONE, FILES));
		assert.equal(intoPanel(shared, CHAT, FILES), undefined);
	});
});

describe("the drawer and the panel", { skip: BROWSER_SKIP }, () => {
	let w: World;
	let server: ChildProcess;
	let port: string;
	let diff: string;
	const LIST = "[data-overview-surfaces]";
	const TERMINALS = "[data-terminals-pane]";
	const FILES = '[data-coding-view="side:pi.files.pane"]';
	const PROMPT = "[data-transcript] ~ * [contenteditable], [contenteditable]";
	const there = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;
	const gone = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) === null`;
	const wait = (expression: string) => w.page.browser.wait(expression);
	const button = (part: string) => `[data-overview-part=${part}]`;
	const pressed = (part: string, on: boolean) =>
		wait(`document.querySelector('${button(part)}')?.getAttribute("aria-pressed") === "${on}"`);
	const surface = (id: string) => `[data-surface=${id}]`;
	const key = async (letter: string, modifiers = 0) => {
		const event = {
			key: letter,
			code: `Key${letter.toUpperCase()}`,
			windowsVirtualKeyCode: letter.toUpperCase().charCodeAt(0),
			modifiers,
		};
		await w.page.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event });
		await w.page.browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
	};
	const CTRL = 2;
	const ALT = 1;
	const shot = (name: string) => w.page.browser.screenshot(join(process.env.SHOTS ?? "/tmp", `${name}.png`));
	const width = () =>
		w.page.browser.evaluate<number>(`document.querySelector("[data-transcript]").getBoundingClientRect().width`);

	before(async () => {
		w = await world({
			viewport: { width: 1600, height: 900, phone: false },
			script: ["First.", "Second.", "Third."],
		});
		await writeFile(
			join(w.folder, "dev.cjs"),
			`require("node:http").createServer((_, answer) => answer.setHeader("content-type", "text/html").end("<h1>The shop</h1>")).listen(0, "127.0.0.1", function () { require("node:fs").writeFileSync("port.txt", String(this.address().port)); });`,
		);
		server = spawn(process.execPath, ["dev.cjs"], { cwd: w.folder, stdio: "ignore" });
		while (!existsSync(join(w.folder, "port.txt"))) await new Promise((done) => setTimeout(done, 50));
		port = readFileSync(join(w.folder, "port.txt"), "utf8");
		await w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
		await wait(`${there(button("panel"))} && ${there("[data-transcript]")}`);
	});
	after(async () => {
		server?.kill();
		await w?.page.close(ctx);
	});

	it("have a button each after the overview's, their keys in the tooltip", async () => {
		const titles = await w.page.browser.evaluate<string[]>(
			`[...document.querySelectorAll("[data-overview-toggle], [data-overview-part]")].map((each) => each.title)`,
		);
		assert.deepEqual(titles, [
			"Show or hide the overview",
			"Toggle terminal drawer (Ctrl+J)",
			"Toggle right panel (Ctrl+Alt+B)",
		]);
		await pressed("drawer", false);
		await pressed("panel", false);
	});

	it("the panel starts with the launcher, which says what can't be opened and why", async () => {
		const wide = await width();
		await w.page.browser.click(button("panel"));
		await wait(there(LIST));
		await pressed("panel", true);
		await wait(`${there(`${surface("pullRequest")}:not([aria-disabled])`)}`);
		await wait(`document.querySelector("${LIST} [aria-label^=Browser]") !== null`);
		await shot("launcher");
		diff = await w.page.browser.evaluate<string>(
			`document.querySelector("${surface("diff")} > :nth-child(2)").innerText.trim()`,
		);
		const off = await w.page.browser.evaluate<string[]>(
			`[...document.querySelectorAll("${LIST} [data-surface][aria-disabled]")].map((each) => each.dataset.surface)`,
		);
		assert.deepEqual(off, ["linked", "subagents", "sideChat"]);
		assert.equal(
			await w.page.browser.evaluate<string>(`document.querySelector("${surface("sideChat")}").title`),
			"Available after the first message.",
		);
		assert.ok((await width()) < wide);
		// Hidden and back, by its key.
		await key("b", CTRL | ALT);
		await wait(gone(LIST));
		assert.equal(await width(), wide);
		await key("b", CTRL | ALT);
		await wait(there(LIST));
	});

	it("a letter opens its surface in the launcher's place, and Back returns to the chat", async () => {
		await key("f");
		await wait(`${there(FILES)} && ${gone(LIST)}`);
		assert.equal(
			await w.page.browser.evaluate<boolean>(
				`[...document.querySelectorAll("[data-pane-tab]")].some((tab) => tab.innerText.includes("Open a surface"))`,
			),
			false,
		);
		await w.page.browser.evaluate("history.back()");
		await wait(`!location.pathname.includes("pi.files.pane")`);
		assert.equal(await w.page.browser.evaluate<boolean>(gone(LIST)), true);
	});

	it("the drawer opens under the chat and goes, the panel staying", async () => {
		await key("j", CTRL);
		await wait(there(TERMINALS));
		await pressed("drawer", true);
		await shot("drawer-and-panel");
		await w.page.browser.click(button("drawer"));
		await wait(gone(TERMINALS));
		await pressed("drawer", false);
		await wait(there(FILES));
	});

	it("a hidden panel stays hidden over a reload, and comes back with its tabs", async () => {
		await w.page.browser.click(button("panel"));
		await wait(gone(FILES));
		await w.page.browser.reload();
		await wait(there(button("panel")));
		await new Promise((done) => setTimeout(done, 1500));
		assert.equal(await w.page.browser.evaluate<boolean>(gone(FILES)), true);
		await w.page.browser.click(button("panel"));
		await wait(there(FILES));
	});

	it("opening a view of a hidden panel brings it back", async () => {
		await w.page.browser.click(button("panel"));
		await wait(gone(FILES));
		await w.page.browser.evaluate(
			`[...document.querySelectorAll("[data-overview-float] button")].find((each) => each.innerText.startsWith("Changes")).click()`,
		);
		await wait(there('[data-coding-view="side:pi.vcs.changes"]'));
		await pressed("panel", true);
		assert.equal(
			await w.page.browser.evaluate(
				`document.querySelector('[data-pane-tab="side:pi.vcs.changes"]').innerText.trim()`,
			),
			diff,
			"the tab is named as the launcher's row",
		);
	});

	const closeAll = async () => {
		for (;;) {
			const close = `[...document.querySelectorAll("[data-pane-tab]")].flatMap((tab) => [...tab.parentElement.querySelectorAll('button[aria-label^="Close"]')])[0]`;
			if (!(await w.page.browser.evaluate<boolean>(`!!(${close})`))) break;
			await w.page.browser.evaluate(`(${close}).click()`);
			await new Promise((done) => setTimeout(done, 200));
		}
		await pressed("panel", false);
	};
	const openLauncher = async () => {
		await closeAll();
		await w.page.browser.click(button("panel"));
		await wait(there(LIST));
	};

	it("the panel opens right of the chat while the drawer is open, and the drawer stays the terminals' own", async () => {
		const box = (selector: string) =>
			w.page.browser.evaluate<DOMRect>(
				`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`,
			);
		await closeAll();
		await w.page.browser.click(button("drawer"));
		await wait(there(TERMINALS));
		await w.page.browser.click(button("panel"));
		await wait(there(LIST));
		const chat = await box("[data-transcript]");
		assert.ok((await box(LIST)).left >= chat.right, "right of the chat");
		assert.ok((await box(TERMINALS)).top >= chat.bottom, "the drawer under it");
		await shot("launcher-and-drawer");
		await w.page.browser.click(surface("files"));
		await wait(`${there(FILES)} && ${gone(LIST)}`);
		assert.ok((await box(FILES)).left >= (await box("[data-transcript]")).right);
		assert.equal(await w.page.browser.evaluate<boolean>(there(TERMINALS)), true);
	});

	it("a view opened while the drawer is hidden goes to the panel", async () => {
		await closeAll();
		await w.page.browser.click(button("drawer"));
		await wait(there(TERMINALS));
		await w.page.browser.click(button("drawer"));
		await wait(gone(TERMINALS));
		await w.page.browser.evaluate(
			`[...document.querySelectorAll("[data-overview-float] button")].find((each) => each.innerText.startsWith("Changes")).click()`,
		);
		const CHANGES = '[data-coding-view="side:pi.vcs.changes"]';
		await wait(there(CHANGES));
		await wait(
			`document.querySelector(${JSON.stringify(CHANGES)}).getBoundingClientRect().left >= document.querySelector("[data-transcript]").getBoundingClientRect().right`,
		);
		assert.equal(await w.page.browser.evaluate<boolean>(gone(TERMINALS)), true);
	});

	const CHANGES = '[data-coding-view="side:pi.vcs.changes"]';
	const openChanges = async () => {
		const row = `[...document.querySelectorAll("[data-overview-float] button")].find((each) => each.innerText.startsWith("Changes"))`;
		await wait(`!!${row}`);
		await w.page.browser.evaluate(`${row}.click()`);
	};
	const rightOfChat = (selector: string) =>
		`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().left >= document.querySelector("[data-transcript]").getBoundingClientRect().right`;
	const openDrawerMenu = async () => {
		await wait(there(TERMINALS));
		await w.page.browser.evaluate(
			`document.querySelector("${TERMINALS}").closest("[data-pane-group]").setAttribute("data-test-drawer", "")`,
		);
		await w.page.browser.click("[data-test-drawer] [data-coding-add]");
		await wait(there("[data-coding-add-menu]"));
	};
	const addToDrawer = async (part: string) => {
		await openDrawerMenu();
		await w.page.browser.click(`[data-coding-add-item="${part}"]`);
	};
	const visible = (selector: string) =>
		`(document.querySelector(${JSON.stringify(selector)})?.getClientRects().length ?? 0) > 0`;

	it("a view opened while the drawer shows goes to the panel, one picked from the drawer's + stays there", async () => {
		await closeAll();
		await w.page.browser.click(button("drawer"));
		await wait(there(TERMINALS));
		await openChanges();
		await wait(there(CHANGES));
		await wait(rightOfChat(CHANGES));
		await pressed("drawer", true);
		await pressed("panel", true);
		await addToDrawer("pi.files.pane");
		await wait(there(`[data-test-drawer] ${FILES}`));
		await new Promise((done) => setTimeout(done, 500));
		assert.equal(await w.page.browser.evaluate<boolean>(there(`[data-test-drawer] ${FILES}`)), true);
	});

	it("a view a link names goes to the panel, not to the hidden drawer", async () => {
		await closeAll();
		await w.page.browser.click(button("drawer"));
		await wait(there(TERMINALS));
		await w.page.browser.click(button("drawer"));
		await wait(gone(TERMINALS));
		const base = await w.page.browser.evaluate<string>(`location.pathname.split("/-/")[0]`);
		await w.page.open(`${base}/-/~side/pi.files.pane`);
		await wait(there(FILES));
		await wait(rightOfChat(FILES));
		await pressed("drawer", false);
		// Added to the drawer by hand, it is still there after a reload.
		await closeAll();
		await w.page.browser.click(button("drawer"));
		await addToDrawer("pi.files.pane");
		await wait(there(`[data-test-drawer] ${FILES}`));
		await w.page.browser.reload();
		await wait(there(FILES));
		await new Promise((done) => setTimeout(done, 1000));
		assert.equal(await w.page.browser.evaluate<boolean>(rightOfChat(FILES)), false);
	});

	it("New… given up in the drawer keeps nothing for the next view", async () => {
		await closeAll();
		await w.page.browser.click(button("drawer"));
		await openDrawerMenu();
		await w.page.browser.click("[data-coding-add-new]");
		await wait(there('[role="dialog"]'));
		const press = { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 };
		await w.page.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...press });
		await w.page.browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...press });
		await wait(gone('[role="dialog"]'));
		await openChanges();
		await wait(there(CHANGES));
		await wait(rightOfChat(CHANGES));
		await pressed("drawer", true);
	});

	it("the panel shows with one press while the chat is zoomed", async () => {
		await closeAll();
		await w.page.browser.click(button("panel"));
		await wait(visible(LIST));
		await w.page.browser.click("[data-transcript]");
		const semicolon = { key: ";", code: "Semicolon", windowsVirtualKeyCode: 186, modifiers: CTRL };
		await w.page.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...semicolon });
		await w.page.browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...semicolon });
		await key("z");
		await wait(`!(${visible(LIST)})`);
		await pressed("panel", false);
		await w.page.browser.click(button("panel"));
		await wait(visible(LIST));
		await pressed("panel", true);
	});

	it("the command shows a launcher hidden before", async () => {
		await closeAll();
		await w.page.browser.click(button("panel"));
		await wait(visible(LIST));
		await w.page.browser.click(button("panel"));
		await wait(gone(LIST));
		await key("k", CTRL);
		await wait(`document.activeElement?.matches("input, [contenteditable]") && ${there('[role="dialog"]')}`);
		await w.page.browser.call("Input.insertText", { text: "Open a surface" });
		await wait(`document.querySelector('[role="dialog"]').innerText.includes("Open a surface")`);
		await w.page.browser.enter();
		await wait(visible(LIST));
		await pressed("panel", true);
	});

	it("a link shows no page of the reader's device before they agree", async () => {
		const url = `http://localhost:${port}/linked`;
		const base = await w.page.browser.evaluate<string>(`location.pathname.split("/-/")[0]`);
		const at = `${base}/-/~side/firstpick.overview.browser/${browserRoute.format(url).join("/")}`;
		await w.page.open(at);
		await wait(`document.body.innerText.includes("A link wants to show ${url}")`);
		assert.equal(await w.page.browser.evaluate<boolean>(gone("iframe")), true);
		await w.page.browser.evaluate(
			`[...document.querySelectorAll('[data-coding-view="side:firstpick.overview.browser"] button')].find((each) => each.innerText === "Open").click()`,
		);
		await wait(there(`iframe[src="${url}"]`));
		await w.page.browser.reload();
		await wait(there(`iframe[src="${url}"]`));
	});

	it("the browser shows a server of the folder, and no page of another machine", async () => {
		await openLauncher();
		const more = `document.querySelector("${LIST} [aria-label^=Browser]")`;
		await wait(`!!${more}`);
		await w.page.browser.evaluate(`${more}.click()`);
		const item = `[...document.querySelectorAll("[data-overview-menu] button")].find((each) => each.innerText.includes(":${port}"))`;
		await wait(`!!(${item})`);
		await w.page.browser.evaluate(`(${item}).click()`);
		const frame = `document.querySelector('iframe[src="http://localhost:${port}/"]')`;
		await wait(`${frame} !== null`);
		await new Promise((done) => setTimeout(done, 800));
		await shot("browser");
		// A frame of another site is a target of its own; one the page's CSP blocks has no address.
		const { targetInfos } = (await w.page.browser.call("Target.getTargets")) as {
			targetInfos: readonly { type: string; url: string }[];
		};
		assert.ok(
			targetInfos.some((each) => each.url === `http://localhost:${port}/`),
			JSON.stringify(targetInfos),
		);
		await w.page.browser.type('[aria-label="Address on this device"]', "example.com");
		await w.page.browser.enter();
		await wait(`document.body.innerText.includes("Only http pages of this device open here")`);
	});

	it("a side chat knows the conversation and leaves it as it was", async () => {
		await w.page.browser.type(PROMPT, "What is this?");
		await w.page.browser.enter();
		await wait(`document.querySelectorAll("[data-transcript-answer] time").length === 1`);
		await openLauncher();
		await wait(there(`${surface("sideChat")}:not([aria-disabled])`));
		await w.page.browser.click(surface("sideChat"));
		const PANE = "[data-subagents-pane]";
		await wait(`${there(PANE)} && ${gone(LIST)}`);
		await wait(`document.querySelector("${PANE}").innerText.includes("First.")`);
		await w.page.browser.type(`${PANE} [contenteditable]`, "And aside?");
		await w.page.browser.enter();
		await wait(`document.querySelectorAll("${PANE} [data-transcript-answer] time").length === 2`);
		await shot("side-chat");
		// The answer beside is not one of the session's to read.
		await new Promise((done) => setTimeout(done, 1000));
		await shot("side-chat-later");
		const main = `document.querySelector('[data-transcript="1"]').innerText`;
		assert.equal(await w.page.browser.evaluate<boolean>(`${main}.includes("And aside?")`), false);
		// Hidden while the next one is made, the panel stays hidden.
		await openLauncher();
		await wait(there(`${surface("sideChat")}:not([aria-disabled])`));
		await w.page.browser.evaluate(
			`document.querySelector("${surface("sideChat")}").click(); document.querySelector("${button("panel")}").click()`,
		);
		await wait(`[...document.querySelectorAll("button")].some((each) => each.innerText.startsWith("Subagents"))`);
		await new Promise((done) => setTimeout(done, 1000));
		await pressed("panel", false);
		assert.equal(await w.page.browser.evaluate<boolean>(gone(PANE)), true);

		// So does a launcher covered by the zoomed chat.
		await openLauncher();
		await wait(there(`${surface("sideChat")}:not([aria-disabled])`));
		await w.page.browser.click("[data-transcript]");
		await w.page.browser.evaluate(`{
			const press = (init) => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
			press({ key: ";", code: "Semicolon", ctrlKey: true });
			document.querySelector("${surface("sideChat")}").click();
			press({ key: "z", code: "KeyZ" });
		}`);
		await wait(`!(${visible(LIST)})`);
		await wait(`document.body.innerText.includes("Subagents3") || document.body.innerText.includes("Subagents · 3")`);
		await new Promise((done) => setTimeout(done, 1000));
		assert.equal(await w.page.browser.evaluate<boolean>(gone(PANE)), true);
		await pressed("panel", false);
		assert.deepEqual(w.page.server.errors, []);
	});

	it("without a folder, the launcher says so", async () => {
		await w.page.server.host.root(async (own) => {
			const store = await thingsStore(w.page.server.host, own);
			for (const { thing } of await store.placesIn(w.claude, own)) {
				if ((await store.thing(thing, own))?.kind !== AgentKind.name) continue;
				const agent = await own.get(AgentKind.contract, { workspace: w.claude, thing });
				await agent.moveLocation!({ location: null }, own);
			}
		}, ctx);
		await w.page.open(`/at/w/${w.claude}?from=pi.coding.app`);
		await wait(`${there(button("panel"))} && ${there("[data-transcript]")}`);
		await w.page.browser.click(button("panel"));
		for (const id of ["diff", "pullRequest"])
			await wait(
				`document.querySelector("${surface(id)}[aria-disabled]")?.title === "This conversation works in no folder."`,
			);
	});
});
