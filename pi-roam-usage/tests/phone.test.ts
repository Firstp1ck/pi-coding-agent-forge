// What a phone needs of the page: names that leave room for the numbers.

import assert from "node:assert/strict";
import { it } from "node:test";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import { pi, piEntry } from "./histories.ts";
import { world } from "./world.ts";

it("keeps a cost beside each model however long a name is", async () => {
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
	} finally {
		await w.close();
	}
});
