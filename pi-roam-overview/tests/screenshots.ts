// Writes `docs/screenshots/`: the card beside a session on a desktop, in both colour schemes (the light one with the
// machine's load turned on), and over a phone's transcript. They are published, so the machine's host name and the
// account's name are replaced by made-up ones before each capture.

import { mkdirSync } from "node:fs";
import { hostname } from "node:os";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { world } from "./world.ts";

const SHOTS = fileURLToPath(new URL("../docs/screenshots/", import.meta.url));
mkdirSync(SHOTS, { recursive: true });
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

for (const { file, viewport, colorScheme, load } of [
	{ file: "desktop-dark", viewport: DESKTOP, colorScheme: "dark", load: false },
	{ file: "desktop-light", viewport: DESKTOP, colorScheme: "light", load: true },
	{ file: "phone-dark", viewport: PHONE, colorScheme: "dark", load: false },
] as const) {
	const { page, session } = await world({ viewport, colorScheme });
	const { browser } = page;
	try {
		await page.open(`/at/w/${session}?from=pi.coding.app`);
		if (load) {
			await browser.evaluate(`localStorage.setItem("firstpick.overview", '{"shown":{"load":true}}')`);
			await browser.reload();
		}
		await pause(5000);
		if (viewport.phone) {
			await browser.click("[data-overview-toggle]");
			await pause(3000);
		}
		const names = [
			[hostname(), "workstation"],
			[page.as.name, "Ada"],
		];
		await browser.evaluate(`(() => {
			const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
			while (texts.nextNode()) for (const [real, shown] of ${JSON.stringify(names)}) {
				const node = texts.currentNode;
				if (node.nodeValue.includes(real)) node.nodeValue = node.nodeValue.replaceAll(real, shown);
			}
			for (const each of document.querySelectorAll("body *"))
				if (each.children.length === 0 && each.textContent === ${JSON.stringify(page.as.name.slice(0, 1))}) each.textContent = "A";
		})()`);
		await browser.screenshot(`${SHOTS}${file}.png`);
	} finally {
		await page.close(ctx);
	}
}
process.exit(0);
