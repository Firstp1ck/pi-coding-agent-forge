// A limits request that is due again and answered slowly: it is made once, and holds up no consent.

import assert from "node:assert/strict";
import { it } from "node:test";
import { DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { world } from "./world.ts";

it("asks once while a due read is out, and lets the person stop it or allow another meanwhile", async () => {
	const w = await world({ viewport: DESKTOP, fill: async () => {} });
	const { browser } = w.page;
	const now = Date.now;
	const of = (account: string, rest: string) => `document.querySelector('[data-usage-account="${account}"] ${rest}')`;
	const press = async (button: string) => {
		await browser.wait(`${button} && !${button}.disabled`);
		await browser.evaluate(`${button}.click()`);
	};
	let answer = () => {};
	try {
		// The page looks for due reads every 10 seconds: here that often, and each look is counted.
		await browser.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `{
				const every = window.setInterval;
				window.looks = 0;
				window.setInterval = (run, ms, ...rest) =>
					ms === 10_000 ? every(() => { window.looks++; run(); }, 50) : every(run, ms, ...rest);
				window.calls = 0;
				const send = WebSocket.prototype.send;
				WebSocket.prototype.send = function (data) {
					if (new TextDecoder().decode(data).includes('{"account":"codex","fresh":true}')) window.calls++;
					send.call(this, data);
				};
			}`,
		});
		await w.page.open("/?app=pi.coding.app&modal=firstpick.usage.page/limits");
		await press(of("codex", "[data-usage-limits=off] button"));
		await browser.wait(of("codex", "[data-usage-limit]"));
		Date.now = () => now() + 60_000;
		w.limits.status = 503;
		await press(`document.querySelector("[data-usage-refresh]")`);
		await browser.wait(of("codex", "[data-usage-kept]"));

		// Due now, and its answer held.
		w.limits.status = 200;
		w.limits.held = new Promise((done) => {
			answer = done;
		});
		const asked = w.asked.length;
		const calls = await browser.evaluate<number>("window.calls");
		assert.ok(calls > 0, "the page's calls are counted");
		Date.now = () => now() + 120_000;
		await browser.evaluate("{ const real = Date.now; Date.now = () => real() + 120_000; }");
		await browser.wait(`window.calls > ${calls}`);
		const looks = await browser.evaluate<number>("window.looks");
		await browser.wait(`window.looks > ${looks + 5}`);
		assert.equal(await browser.evaluate("window.calls"), calls + 1);
		assert.equal(w.asked.length, asked + 1);

		const stop = of("codex", '[aria-label^="Stop"]');
		const allow = of("antigravity", "[data-usage-limits=off] button");
		assert.deepEqual(await browser.evaluate(`[${stop}.disabled, ${allow}.disabled]`), [false, false]);
		await press(stop);
		await browser.wait(of("codex", "[data-usage-limits=off]"));
		await press(allow);
		await browser.wait(of("antigravity", "[data-usage-limit]"));
		// The late answer brings back nothing.
		answer();
		await browser.evaluate("new Promise((done) => setTimeout(done, 200))");
		assert.equal(await browser.evaluate(`!!${of("codex", "[data-usage-limits=off]")}`), true);
	} finally {
		answer();
		Date.now = now;
		await w.close();
	}
});
