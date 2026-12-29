// What the browser tests share: a page over the made-up world, and the hands and eyes on it.

import assert from "node:assert/strict";
import { afterEach } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import type { Browser } from "@earendil-works/pi-roam/v1/testing";
import { LONG, type World, world } from "./world.ts";

let opened: World | undefined;

/** Has `made`'s page closed after the case. */
export function closing(made: World): World {
	opened = made;
	return made;
}

afterEach(async () => {
	const page = opened?.page;
	opened = undefined;
	await page?.close(ctx);
});

/** A world with the Coding app open (its drawer on a phone) and the thread list drawn, branches in. */
export async function rail(options: Parameters<typeof world>[0]): Promise<World & { readonly browser: Browser }> {
	const made = closing(await world(options));
	const { browser } = made.page;
	await made.page.open("/?app=pi.coding.app");
	await browser.wait(`document.querySelector("[data-coding-rail]")`);
	if (options.viewport.phone) {
		await browser.click("[data-coding-rail-open]");
		await browser.wait(`document.querySelector("[data-coding-drawer]")`);
		await still(browser, "[data-thread-filter]");
	}
	// Every place named and the first branch read: from here on no card changes its height.
	await browser.wait(
		`document.querySelector("[data-thread-branch]") && [...document.querySelectorAll("[data-thread-card]")].every((e) => e.querySelector("[data-thread-project]"))`,
	);
	return { ...made, browser };
}

export const card = (w: World, name: string) => `[data-thread-card="${w.at.get(name)}"]`;
export const link = (w: World, name: string) => `${card(w, name)} [data-coding-row]`;
export const shown = "(e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })";

export async function hover(browser: Browser, selector: string): Promise<void> {
	const { x, y, width, height } = await browser.box(selector);
	await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + width / 2, y: y + height / 2 });
}

export const away = (browser: Browser) => browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 800, y: 400 });

export async function tab(browser: Browser, back = false): Promise<void> {
	const press = { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9, modifiers: back ? 8 : 0 };
	await browser.call("Input.dispatchKeyEvent", { type: "rawKeyDown", ...press });
	await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...press });
}

export const style = (browser: Browser, selector: string, property: string) =>
	browser.evaluate<string>(
		`getComputedStyle(document.querySelector(${JSON.stringify(selector)}))[${JSON.stringify(property)}]`,
	);

export const names = (browser: Browser, within = "[data-thread-list]") =>
	browser.evaluate<string[]>(
		`[...document.querySelectorAll('${within} [data-thread-card] [data-coding-row-name]')].map((e) => e.textContent)`,
	);

export async function openMenu(w: World & { readonly browser: Browser }, name: string): Promise<void> {
	const { browser } = w;
	await browser.wait(`!document.querySelector("[data-coding-menu]")`);
	await hover(browser, card(w, name));
	await browser.click(`${card(w, name)} [data-coding-more]`);
	await browser.wait(`document.querySelector('[data-coding-menu] [data-coding-action$="pin"]')`);
}

/** Presses Show Archive in the sidebar's options. */
export async function showArchive(browser: Browser): Promise<void> {
	await browser.click("[data-thread-filter]");
	await browser.click('[data-thread-choice="archive"]');
	await browser.wait(`!document.querySelector("[data-thread-filter-menu]")`);
}

/** Waits until `selector` stands still (a drawer or a sheet sliding in; a working mark's animation never ends). */
export async function still(browser: Browser, selector: string): Promise<void> {
	for (let before = ""; ; ) {
		const now = JSON.stringify(await browser.box(selector));
		if (now === before) return;
		before = now;
		await browser.evaluate("new Promise((done) => setTimeout(done, 120))");
	}
}

export const noErrors = (w: World) => {
	assert.deepEqual(w.page.browser.errors, []);
	assert.deepEqual(w.page.server.errors, []);
};

export const fits = (browser: Browser, frame: string) =>
	browser.evaluate<boolean>(
		`(() => { const e = document.querySelector("${frame} [data-coding-rail-scroll]"); return e.scrollWidth <= e.clientWidth; })()`,
	);
