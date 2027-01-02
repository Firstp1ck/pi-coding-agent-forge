// More than one machine: what stands under "All environments" is all of them.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { pi, piEntry } from "./histories.ts";
import { HOME_IN } from "./second-machine/contract.ts";
import { holdCalls, SEEN, world } from "./world.ts";

it("shows no single machine's total as that of all environments", async () => {
	const second = await mkdtemp(join(tmpdir(), "usage-second-"));
	const before = process.env[HOME_IN];
	process.env[HOME_IN] = second;
	const used = (home: string, name: string, total: number) => {
		const usage = { input: 1000, output: 0, cost: { total } };
		return pi(home, name, [piEntry(name, "example", name, Date.now() - 60_000, usage)]);
	};
	await used(second, "second", 9);
	const w = await world({
		viewport: DESKTOP,
		plugins: [fileURLToPath(new URL("./second-machine", import.meta.url))],
		fill: async (home) => void (await used(home, "first", 2)),
	});
	const { browser } = w.page;
	const total = (amount: string) =>
		browser.wait(`${SEEN} && document.querySelector("[data-usage-total]").innerText === ${JSON.stringify(amount)}`);
	const choose = async (name: string) => {
		await browser.evaluate(`document.querySelector('[data-usage] [aria-label^="Environments"]').click()`);
		const item = `[...document.querySelectorAll("[role=menuitem]")].find((each) => each.innerText.trim() === ${JSON.stringify(name)})`;
		await browser.wait(`!!(${item})`);
		await browser.evaluate(`(${item}).click()`);
	};
	try {
		await w.page.open("/?app=pi.coding.app&modal=firstpick.usage.page");
		await total("$2.00");
		const letGo = await holdCalls(browser);
		try {
			await choose("All environments");
			await browser.wait(`document.querySelector('[data-usage] [aria-label="Environments: All environments"]')`);
			await browser.wait(`document.querySelector("[data-usage-view]").getAttribute("aria-busy") === "true"`);
			assert.equal(await browser.evaluate(SEEN), false);
			await browser.wait(`document.querySelector("[data-usage-view]").innerText.includes("Reading the histories")`);
		} finally {
			await letGo();
		}
		await total("$11.00");
		// Fewer machines need no wait: what they used is known.
		await choose("Second machine");
		await total("$9.00");
	} finally {
		await w.close();
		if (before === undefined) delete process.env[HOME_IN];
		else process.env[HOME_IN] = before;
		await rm(second, { recursive: true, force: true });
	}
});
