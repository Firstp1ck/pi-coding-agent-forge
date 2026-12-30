// Writes `docs/screenshots/`: the questions above the message field, one question and several, and the answered card,
// over the tests' made-up session.

import { writeFileSync } from "node:fs";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import { CARD, publicScreenshot } from "../../dev/pi-roam/screenshot.mts";
import { NEXT, option, PANEL, pause, press, world } from "./world.ts";

const OUT = new URL("../docs/screenshots/", import.meta.url);

for (const [viewport, colorScheme, prefix] of [
	[CARD, "dark", ""],
	[CARD, "light", ""],
	[PHONE, "dark", "phone-"],
] as const) {
	const w = await world({ viewport, colorScheme });
	const { browser } = w;
	const shot = async (name: string) => {
		await pause(600);
		await publicScreenshot(w.page, (png) => writeFileSync(new URL(`${prefix}${name}-${colorScheme}.png`, OUT), png));
	};
	try {
		await w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
		await browser.wait(`document.querySelector("${PANEL}")`);
		await pause(1_500);
		await browser.click(option("sqlite"));
		await shot("single");
		if (prefix !== "") continue;
		await browser.click(NEXT);
		await browser.wait(`document.querySelector("${option("types")}")`);
		await browser.click(option("types"));
		await browser.click(option("unit"));
		await shot("multi");
		await browser.click(NEXT);
		await browser.wait(`document.querySelector("${option("store")}")`);
		await press(browser, "1", true);
		await browser.click(NEXT);
		await browser.wait(`document.querySelector("[data-questionnaire-answers]")`);
		await pause(1_500);
		await shot("answered");
	} finally {
		await w.page.close(ctx);
	}
}
process.exit(0);
