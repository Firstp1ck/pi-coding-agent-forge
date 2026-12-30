// The icon in the sidebar's foot, where Thread Sidebar draws one.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { world } from "./world.ts";

const ICON = '[data-thread-foot-action="firstpick.usage.open"]';

it("declares the foot's registry as Thread Sidebar does", async () => {
	const declared = async (path: string) => {
		const text = await readFile(new URL(path, import.meta.url), "utf8");
		const type = /export type FootAction = \{[\s\S]*?\n\};/.exec(text)?.[0].replace(/\s*\/\*\*.*?\*\//g, "");
		const registry = /\.registry<[^(]*\(\s*("[^"]+"),\s*\{\s*(version: \d+)/.exec(text)?.slice(1);
		assert.ok(type !== undefined && registry !== undefined, path);
		return { type, registry };
	};
	assert.deepEqual(
		await declared("../src/web/foot.ts"),
		await declared("../../pi-roam-thread-sidebar/src/contract.web.ts"),
	);
});

for (const [name, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const)
	it(`opens from the foot on a ${name}, and leaves out the button below Search`, async () => {
		const w = await world({ viewport, threadSidebar: true });
		const { browser } = w.page;
		try {
			await w.page.open("/?app=pi.coding.app");
			await browser.wait(`document.querySelector("[data-coding-rail]")`);
			if (viewport.phone) {
				await browser.click("[data-coding-rail-open]");
				await browser.wait(`document.querySelector("[data-coding-drawer]")`);
			}
			await browser.wait(`document.querySelector('${ICON}')`);
			await new Promise((done) => setTimeout(done, 500));
			if (process.env.SHOTS !== undefined) await browser.screenshot(join(process.env.SHOTS, `foot-${name}.png`));
			assert.equal(await browser.evaluate(`document.querySelector("[data-usage-open]")`), null);
			await browser.click(ICON);
			await browser.wait(`document.querySelector("[data-usage-total]")`);
			await browser.click("[data-usage-close]");
			await browser.wait(`!document.querySelector("[data-usage]") && !location.search.includes("modal")`);
		} finally {
			await w.close();
		}
	});
