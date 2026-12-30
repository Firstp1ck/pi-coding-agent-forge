// The page where something is missing: no price list, nothing used.

import { it } from "node:test";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import { world } from "./world.ts";

const shown = (text: string) => `document.querySelector("[data-usage]")?.innerText.includes(${JSON.stringify(text)})`;

it("shows the tokens without a price list, and says why costs are missing", async () => {
	const w = await world({ viewport: PHONE, prices: undefined });
	try {
		await w.page.open("/?app=pi.coding.app&modal=firstpick.usage.page/tokens");
		await w.page.browser.wait(shown("The price list can't be read"));
		await w.page.browser.wait(`document.querySelector("[data-usage-total]").innerText.endsWith("B")`);
	} finally {
		await w.close();
	}
});

it("says so where nothing was used", async () => {
	const w = await world({ viewport: PHONE, fill: async () => {} });
	try {
		await w.page.open("/?app=pi.coding.app&modal=firstpick.usage.page");
		await w.page.browser.wait(shown("Nothing used in this time"));
	} finally {
		await w.close();
	}
});
