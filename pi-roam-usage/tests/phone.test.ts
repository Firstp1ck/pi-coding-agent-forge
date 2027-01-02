// What a phone needs of the page: names that leave room for the numbers, and explanations at a tap.

import assert from "node:assert/strict";
import { it } from "node:test";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import { pi, piEntry } from "./histories.ts";
import { world } from "./world.ts";

it("keeps a cost beside each model however long a name is, and explains the estimate at a tap", async () => {
	const usage = { input: 4000, output: 0, cost: { total: 1 } };
	const w = await world({
		viewport: PHONE,
		fill: async (home) => {
			const at = Date.now() - 60_000;
			await pi(home, "long", [piEntry("long", "example", "model".repeat(40), at, usage)]);
			await pi(home, "short", [piEntry("short", "example", "short", at, usage)]);
		},
	});
	const { browser } = w.page;
	try {
		await w.page.open("/?app=pi.coding.app&modal=firstpick.usage.page");
		await browser.wait(`document.querySelectorAll("[data-usage-by] tbody tr").length === 2`);
		const costs = await browser.evaluate<number[]>(
			`[...document.querySelectorAll("[data-usage-by] tbody tr")].map((row) => row.cells[2].getBoundingClientRect().right)`,
		);
		assert.ok(
			costs.every((right) => right <= PHONE.width),
			`costs end at ${costs}`,
		);
		const explained = `[...document.querySelectorAll("[role=dialog]")].some((each) => each.ariaLabel === "API estimate" && each.checkVisibility())`;
		assert.equal(await browser.evaluate(explained), false);
		const box = await browser.box('[data-usage] [aria-label^="API estimate"]');
		const touchPoints = [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }];
		await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints });
		await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
		await browser.wait(explained);
	} finally {
		await w.close();
	}
});

it("names the quarter hour before the last 24 hours by its span, in the row and under the pointer", async () => {
	// Between two quarters, or the page's clock could pass one meanwhile.
	const until = Math.floor(Date.now() / 900_000) * 900_000 + 300_000;
	const usage = { input: 4000, output: 0, cost: { total: 1 } };
	const w = await world({
		viewport: PHONE,
		fill: async (home) => {
			for (const [name, at] of [
				["first", until - 86_400_000],
				["last", until - 60_000],
			] as const)
				await pi(home, name, [piEntry(name, "example", name, at, usage)]);
		},
	});
	const { browser } = w.page;
	try {
		await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: `Date.now = () => ${until}` });
		await w.page.open("/?app=pi.coding.app&modal=firstpick.usage.page/cost/24h");
		const hour = `[...document.querySelectorAll("[data-usage] button")].find((each) => each.innerText.trim() === "Hour")`;
		await browser.wait(`!!${hour}`);
		await browser.evaluate(`${hour}.click()`);
		await browser.wait(`document.querySelectorAll("[data-usage-by=day] tbody tr").length === 2`);
		const [last, first] = await browser.evaluate<string[]>(
			`[...document.querySelectorAll("[data-usage-by] tbody tr")].map((row) => row.cells[0].innerText)`,
		);
		assert.match(first!, /^(\d\d:(00|15|30|45) [AP]M)–(?!\1)\d\d:(00|15|30|45) [AP]M$/);
		assert.match(last!, /^\d\d:\d\d [AP]M$/);
		assert.equal(
			await browser.evaluate(
				`(({ scrollWidth, clientWidth }) => scrollWidth <= clientWidth)(document.querySelector("[data-usage-by]").parentElement)`,
			),
			true,
		);
		await browser.evaluate(`document.querySelector("[data-usage-chart]").scrollIntoView({ block: "center" })`);
		const box = await browser.box("[data-usage-chart] svg");
		const at = { x: box.x + 1, y: box.y + box.height / 2 };
		await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...at });
		await browser.wait(`document.querySelector("[data-usage-tip] strong")?.innerText === ${JSON.stringify(first)}`);
	} finally {
		await w.close();
	}
});
