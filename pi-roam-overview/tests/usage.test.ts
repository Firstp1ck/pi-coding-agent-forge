// Usage limits and lineage in a real browser: nothing is read before the person allows it, then the subscription's
// windows show. Anthropic is stood in for, and the sign-in is made up.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { type World, world } from "./world.ts";

let w: World;
const asked: string[] = [];
let refusing = false;
const real = globalThis.fetch;
const now = Date.now;
/** The server's clock, `minutes` off the page's. */
const serverClock = (minutes: number) => {
	Date.now = () => now() + minutes * 60_000;
};
const CARD = `document.querySelector("[data-overview-float]")`;
const shows = (text: string) => w.page.browser.wait(`${CARD}?.innerText.includes(${JSON.stringify(text)})`);
const press = async (text: string) => {
	const found = `[...${CARD}.querySelectorAll("button")].find((each) => each.innerText.trim().split("\\n")[0] === ${JSON.stringify(text)})`;
	await w.page.browser.wait(`!!(${found})`);
	await w.page.browser.evaluate(`(${found}).click()`);
};

before(async () => {
	// This device's requests are the server's own `fetch`, taken at its start: replaced before.
	const later = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
	globalThis.fetch = (input, init) => {
		const url = String(input instanceof Request ? input.url : input);
		if (!url.startsWith("https://api.anthropic.com/")) return real(input, init);
		asked.push(url);
		if (refusing) return Promise.resolve(new Response("{}", { status: 429, headers: { "retry-after": "300" } }));
		return Promise.resolve(
			Response.json({
				five_hour: { utilization: 7, resets_at: later(3) },
				seven_day: { utilization: 11, resets_at: later(90) },
				limits: [{ kind: "weekly_scoped", percent: 3, scope: { model: { display_name: "Fable" } } }],
			}),
		);
	};
	w = await world({ viewport: DESKTOP });
	const claude = join(w.page.server.home, ".claude");
	await mkdir(claude, { recursive: true });
	await writeFile(
		join(claude, ".credentials.json"),
		JSON.stringify({ claudeAiOauth: { accessToken: "made-up", expiresAt: Date.now() + 30 * 24 * 3_600_000 } }),
	);
	await w.page.open(`/at/w/${w.claude}?from=pi.coding.app`);
	await shows("perf/library-speedups");
});
after(async () => {
	globalThis.fetch = real;
	Date.now = now;
	await w.page.close(ctx);
});

it("reads no sign-in until the person allows it, then shows what is left of each window", async () => {
	await shows("Pi reads Claude Code's sign-in");
	assert.equal(asked.length, 0);
	// 20 minutes ago, for the next test.
	serverClock(-20);
	await press("Allow");
	for (const text of ["Session", "93%", "Weekly", "89%", "Fable", "97%"]) await shows(text);
	assert.equal(asked.length, 1);
	serverClock(0);
});

const ROW = `${CARD}?.querySelector("button:has([data-brand])")`;
const look = () => w.page.browser.evaluate(`window.dispatchEvent(new Event("focus"))`);

it("keeps the numbers while Anthropic refuses to answer, with their age beside the name and the reason in the tooltip", async () => {
	refusing = true;
	await look();
	await w.page.browser.wait(`/^As of .+\\. Anthropic answered 429\\. Next try .+\\.$/.test(${ROW}?.title)`);
	for (const text of ["93%", "89%", "97%"]) await shows(text);
	assert.match(await w.page.browser.evaluate<string>(`${ROW}.innerText`), /^Claude\n+.*\d:\d\d/);
	assert.equal(await w.page.browser.evaluate(`${CARD}.innerText.includes("429")`), false);
	await w.page.browser.screenshot(join(process.env.SHOTS ?? "/tmp", "usage-kept.png"));
	assert.equal(asked.length, 2);
});

it("says when it tries again once no number holds any more", async () => {
	serverClock(8 * 24 * 60);
	await look();
	await shows("Temporarily unavailable. Next try");
	assert.equal(await w.page.browser.evaluate(`${CARD}.innerText.includes("429")`), false);
	assert.match(await w.page.browser.evaluate<string>(`${ROW}.title`), /^Anthropic answered 429\. Next try/);
	await w.page.browser.screenshot(join(process.env.SHOTS ?? "/tmp", "usage-none.png"));
	serverClock(0);
	refusing = false;
});

it("lists the registered subagent under lineage, running until its worker reports it", async () => {
	await shows("Lineage · 1 running");
	await shows("reviewer");
	await w.page.browser.screenshot(join(process.env.SHOTS ?? "/tmp", "usage.png"));
});

it("moves a block with the keyboard", async () => {
	const first = `${CARD}.querySelector("[data-overview-block]").dataset.overviewBlock`;
	assert.equal(await w.page.browser.evaluate<string>(first), "environment");
	await w.page.browser.evaluate(
		`${CARD}.querySelector('[data-overview-block="workspace"] button').dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", altKey: true, bubbles: true }))`,
	);
	await w.page.browser.wait(`${first} === "workspace"`);
});

it("opens the Changes pane from the changes row, and the card steps aside for it", async () => {
	await w.page.browser.evaluate(
		`[...${CARD}.querySelectorAll("button")].find((each) => each.innerText.startsWith("Changes")).click()`,
	);
	await w.page.browser.wait(`document.body.innerText.includes("cart.js")`);
	await w.page.browser.wait(`!${CARD}`);
	await w.page.browser.screenshot(join(process.env.SHOTS ?? "/tmp", "changes.png"));
});

it("opens over the narrow transcript from the title bar, and closes on Escape", async () => {
	await w.page.browser.click("[data-overview-toggle]");
	await w.page.browser.wait(`${CARD}?.dataset.overviewFloat === "popover"`);
	await shows("Lineage");
	await w.page.browser.screenshot(join(process.env.SHOTS ?? "/tmp", "popover.png"));
	await w.page.browser.escape();
	await w.page.browser.wait(`!${CARD}`);
});

it("shows the card as a side tab of its own", async () => {
	const path = await w.page.browser.evaluate<string>("location.pathname");
	const tab = path.replace(/~side\/.*$/, "~side/firstpick.overview.card");
	await w.page.open(`${tab}?from=pi.coding.app`);
	await w.page.browser.wait(
		`document.body.innerText.includes("Overview") && document.body.innerText.includes("Lineage")`,
	);
	await w.page.browser.screenshot(join(process.env.SHOTS ?? "/tmp", "tab.png"));
});
