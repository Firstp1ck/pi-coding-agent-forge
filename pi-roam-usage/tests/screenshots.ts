// Writes `docs/screenshots/`: the three views over made-up histories, one of them light, and one on a phone.

import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { publicScreenshot } from "../../dev/pi-roam/screenshot.mts";
import { world } from "./world.ts";

const SHOTS = process.env.SHOTS ?? fileURLToPath(new URL("../docs/screenshots/", import.meta.url));
mkdirSync(SHOTS, { recursive: true });
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

for (const { file, viewport, colorScheme, piece } of [
	{ file: "cost-dark", viewport: DESKTOP, colorScheme: "dark", piece: "" },
	{ file: "tokens-light", viewport: DESKTOP, colorScheme: "light", piece: "/tokens" },
	{ file: "limits-dark", viewport: DESKTOP, colorScheme: "dark", piece: "/limits" },
	{ file: "phone-dark", viewport: PHONE, colorScheme: "dark", piece: "" },
] as const) {
	const { page, close } = await world({ viewport, colorScheme });
	const { browser } = page;
	try {
		await page.open(`/?app=pi.coding.app&modal=firstpick.usage.page${piece}`);
		if (piece === "/limits") {
			for (const account of ["codex", "claude", "antigravity"]) {
				const button = `document.querySelector('[data-usage-account="${account}"] [data-usage-limits=off] button')`;
				await browser.wait(`${button} && !${button}.disabled`);
				await browser.evaluate(`${button}.click()`);
				await browser.wait(`document.querySelector('[data-usage-account="${account}"] [data-usage-limit]')`);
			}
		} else await browser.wait(`document.querySelector("[data-usage-total]")`);
		await pause(1500);
		await publicScreenshot(page, (png) => writeFileSync(`${SHOTS}/${file}.png`, png));
	} finally {
		await close();
	}
}
process.exit(0);
