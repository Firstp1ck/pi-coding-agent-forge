// The page in a real browser over made-up histories: its three views, what it asks before it uses a sign-in, and who
// may read a machine's usage at all.

import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { type Ctx, BACKGROUND_CONTEXT as ctx, type PiRoamPrincipal, type Reference } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { DESKTOP, person, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { Usage } from "../src/own.ts";
import { type World, world } from "./world.ts";

let w: World;
const view = `document.querySelector("[data-usage]")`;
const shows = (text: string) => w.page.browser.wait(`${view}?.innerText.includes(${JSON.stringify(text)})`);
const press = async (text: string) => {
	const button = `[...document.querySelectorAll("[data-usage] button, [role=menuitem]")].find((each) => each.innerText.trim() === ${JSON.stringify(text)})`;
	await w.page.browser.wait(`!!(${button}) && !(${button}).disabled`);
	await w.page.browser.evaluate(`(${button}).click()`);
};
const total = () => w.page.browser.evaluate<string>(`document.querySelector("[data-usage-total]").innerText`);

before(async () => {
	w = await world({ viewport: DESKTOP });
	await w.page.open("/?app=pi.coding.app");
});
after(() => w.close());

it("opens from the sidebar with what the programs used in 30 days and what it would cost", async () => {
	await w.page.browser.wait(`document.querySelector("[data-usage-open]")`);
	await w.page.browser.evaluate(`document.querySelector("[data-usage-open]").click()`);
	for (const text of ["Daily cost", "Codex", "Claude Code", "Antigravity", "Pi Roam", "API estimate", "gpt-6.3-astra"])
		await shows(text);
	assert.match(await total(), /^\$1,\d{3}\.\d\d$/);
	// The model on the person's own machine has no price, and the page says so.
	await shows("909K tokens are of models without a known price");
	await shows("No price");
	assert.equal(w.asked.length, 0);
});

it("changes view, time and grouping, each in the address and none a step back", async () => {
	await press("Tokens");
	await shows("Daily processed tokens");
	assert.match(await total(), /B$/);
	await press("Past 24h");
	await shows("Hourly processed tokens");
	await w.page.browser.wait(`location.search.endsWith("modal=firstpick.usage.page/tokens/24h")`);
	await press("30 days");
	await shows("Daily processed tokens");
	await press("Day");
	await w.page.browser.wait(`document.querySelector("[data-usage-by=day] tbody").rows.length > 5`);
});

it("shows no total of the last range under the one just chosen", async () => {
	const { browser } = w.page;
	// What the page asks from here on waits in the browser until it is let go.
	await browser.evaluate(`(() => {
		const send = WebSocket.prototype.send;
		const held = [];
		WebSocket.prototype.send = function (data) { held.push([this, data]); };
		window.letGo = () => {
			WebSocket.prototype.send = send;
			for (const [socket, data] of held) send.call(socket, data);
		};
	})()`);
	const seen = `document.querySelector("[data-usage-total]").checkVisibility({ visibilityProperty: true })`;
	const before = await total();
	assert.equal(await browser.evaluate(seen), true);
	try {
		await press("7 days");
		await browser.wait(`document.querySelector("[data-usage-view]").getAttribute("aria-busy") === "true"`);
		assert.equal(await browser.evaluate(seen), false);
		await shows("Reading the histories");
	} finally {
		await browser.evaluate("window.letGo()");
	}
	await browser.wait(seen);
	assert.notEqual(await total(), before);
	await press("30 days");
	await browser.wait(`document.querySelector("[data-usage-total]").innerText === ${JSON.stringify(before)}`);
});

it("shows one program alone", async () => {
	await w.page.browser.evaluate(`document.querySelector('[data-usage] [aria-label^="Providers"]').click()`);
	await press("Claude Code");
	await w.page.browser.wait(`document.querySelectorAll("[data-usage-source]").length === 1`);
	await w.page.browser.evaluate(`document.querySelector('[data-usage] [aria-label^="Providers"]').click()`);
	await press("All providers");
	await w.page.browser.wait(`document.querySelectorAll("[data-usage-source]").length === 5`);
});

it("says a day's numbers under the pointer", async () => {
	const box = await w.page.browser.box("[data-usage-chart] svg");
	const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	await w.page.browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...at });
	await w.page.browser.wait(`document.querySelector("[data-usage-tip]")?.innerText.includes("Codex")`);
});

it("uses no sign-in before the person allows it, sends each to its own company, and stops again", async () => {
	await press("Limits");
	await shows("Pi uses Claude Code's sign-in on this machine");
	await shows("Pi uses Codex's sign-in on this machine");
	assert.equal(w.asked.length, 0);
	const button = (account: string, of: string) => `document.querySelector('[data-usage-account="${account}"] ${of}')`;
	for (const account of ["claude", "codex", "antigravity"]) {
		const allow = button(account, "[data-usage-limits=off] button");
		await w.page.browser.wait(`${allow} && !${allow}.disabled`);
		await w.page.browser.evaluate(`${allow}.click()`);
		await w.page.browser.wait(`${button(account, "[data-usage-limit]")}`);
	}
	for (const text of ["94%", "82%", "Fable", "97%", "96%", "6d 6h", "Claude and GPT session", "100%"])
		await shows(text);
	assert.deepEqual(
		w.asked.map(({ url, authorization }) => [new URL(url).host, authorization]),
		[
			["api.anthropic.com", "Bearer made-up-claude"],
			["chatgpt.com", "Bearer made-up-codex"],
		],
	);
	// What was read stays when the next read fails, with its time and why, and a refused provider is left alone.
	const now = Date.now;
	Date.now = () => now() + 6 * 60_000;
	w.limits.status = 429;
	const refresh = `document.querySelector('[data-usage] [aria-label="Refresh"]')`;
	await w.page.browser.evaluate(`${refresh}.click()`);
	await w.page.browser.wait(
		`/^As of .+ The limits were refused\\..* Next try .+\\.$/.test(${button("claude", "[data-usage-kept]")}?.innerText)`,
	);
	await shows("94%");
	const asked = w.asked.length;
	await w.page.browser.evaluate(`${refresh}.click()`);
	await new Promise((done) => setTimeout(done, 300));
	assert.equal(w.asked.length, asked);
	// When the next try is due, the open page asks by itself.
	w.limits.status = 200;
	Date.now = () => now() + 36 * 60_000;
	await w.page.browser.evaluate("(() => { const real = Date.now; Date.now = () => real() + 36 * 60_000; })()");
	await w.page.browser.wait(
		`${button("claude", "[data-usage-limit]")} && !document.querySelector("[data-usage-kept]")`,
	);
	assert.deepEqual(
		w.asked
			.slice(asked)
			.map(({ url }) => new URL(url).host)
			.sort(),
		["api.anthropic.com", "chatgpt.com"],
	);
	Date.now = now;
	const stop = button("claude", '[aria-label^="Stop"]');
	await w.page.browser.wait(`${stop} && !${stop}.disabled`);
	await w.page.browser.evaluate(`${stop}.click()`);
	await w.page.browser.wait(`${button("claude", "[data-usage-limits=off]")}`);
	assert.equal(await w.page.browser.evaluate(`${view}.innerText.includes("94%")`), false);
	assert.doesNotMatch(await w.page.browser.evaluate<string>("document.documentElement.outerHTML"), /made-up-c/);
});

it("closes on Escape, back where it was opened", async () => {
	await w.page.browser.escape();
	await w.page.browser.wait(`!${view} && !location.search.includes("modal")`);
});

it("tells nobody who may not use the machine", async () => {
	const { server } = w.page;
	const store = await thingsStore(server.host, ctx);
	let machine: MachineId | undefined;
	for (const { thing } of await store.placesIn(store.pi, ctx))
		if ((await store.thing(thing, ctx))?.kind === ThisDevice.name) machine = thing as unknown as MachineId;
	const range = { range: "7d", until: Date.now(), timeZone: "UTC", fresh: false, shown: false } as const;
	const calls = {
		history: (usage: Reference<typeof Usage>, own: Ctx<PiRoamPrincipal>) => usage.history!(range, own),
		limits: (usage: Reference<typeof Usage>, own: Ctx<PiRoamPrincipal>) =>
			usage.limits!({ account: "claude", fresh: false }, own),
		allow: (usage: Reference<typeof Usage>, own: Ctx<PiRoamPrincipal>) =>
			usage.allow!({ account: "claude", on: false }, own),
	};
	/** How each call ends for `as`: `answered`, or the refusal's code. */
	const ends = async (as: PiRoamPrincipal) => {
		const client = await server.client(as, ctx);
		try {
			return await client.root(async (own) => {
				const usage = await own.get(Usage, { machine: machine! });
				const each = Object.values(calls).map((call) =>
					call(usage, own).then(
						() => "answered",
						(error: { code?: string }) => error.code,
					),
				);
				return Promise.all(each);
			}, ctx);
		} finally {
			await client.close(ctx);
		}
	};
	const viewer = await person(server, { name: "Vic", in: [store.pi], role: "viewer" }, ctx);
	const nobody = await person(server, { name: "Out" }, ctx);
	assert.deepEqual(await ends(w.page.as), ["answered", "answered", "answered"]);
	assert.deepEqual(await ends(viewer), ["forbidden", "forbidden", "forbidden"]);
	assert.deepEqual(await ends(nobody), ["forbidden", "forbidden", "forbidden"]);
});
