// Writes `docs/screenshots/`.

import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { publicScreenshot } from "../../dev/pi-roam/screenshot.mts";
import { SETTINGS, world } from "./world.ts";

const SHOTS = process.env.SHOTS ?? fileURLToPath(new URL("../docs/screenshots/", import.meta.url));
mkdirSync(SHOTS, { recursive: true });
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

for (const { file, viewport, colorScheme, ball, after } of [
	{ file: "themes-dark", viewport: DESKTOP, colorScheme: "dark", ball: "Tokyo Night in dark mode" },
	{ file: "themes-light", viewport: DESKTOP, colorScheme: "light", ball: "Rosé Pine in light mode" },
	{
		file: "fonts",
		viewport: DESKTOP,
		colorScheme: "dark",
		ball: "Catppuccin in dark mode",
		after: `document.querySelector("[data-appearance] section:last-child").scrollIntoView()`,
	},
	{
		file: "editor",
		viewport: DESKTOP,
		colorScheme: "dark",
		ball: "Everforest Dark in dark mode",
		after: `[...document.querySelectorAll("[data-appearance] button")].find((each) => each.innerText.trim() === "Create theme").click()`,
	},
	{ file: "phone", viewport: PHONE, colorScheme: "dark", ball: "Dracula in dark mode" },
] as const) {
	const { page, close } = await world({ viewport, colorScheme });
	const { browser } = page;
	try {
		await page.open(SETTINGS);
		const button = `document.querySelector('[aria-label="Use ${ball}"]')`;
		await browser.wait(`!!${button}`);
		await browser.evaluate(`${button}.click()`);
		await browser.wait(`${button}.getAttribute("aria-pressed") === "true"`);
		await pause(700);
		if (after !== undefined) await browser.evaluate(`void ${after}`);
		await pause(700);
		await publicScreenshot(page, (png) => writeFileSync(`${SHOTS}/${file}.png`, png));
	} finally {
		await close();
	}
}
process.exit(0);
