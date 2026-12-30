// The README's pictures, from a real Pi with a scripted model: `npm run screenshots`.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { type Browser, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { mouse, pause, type Point } from "./hands.ts";
import { world } from "./world.ts";
import { worktree } from "./worktree.ts";

const OUT = new URL("../docs/screenshots/", import.meta.url);
mkdirSync(OUT, { recursive: true });

async function shot(browser: Browser, name: string, clip?: { x: number; y: number; width: number; height: number }) {
	const { data } = (await browser.call("Page.captureScreenshot", {
		format: "png",
		...(clip === undefined ? {} : { clip: { ...clip, scale: 2 } }),
	})) as { data: string };
	writeFileSync(new URL(name, OUT), Buffer.from(data, "base64"));
}

/** Rests the pointer on `selector`. */
async function rest(browser: Browser, selector: string): Promise<Point> {
	const { x, y, width, height } = await browser.box(selector);
	const at = { x: x + width / 2, y: y + height / 2 };
	await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...at });
	await pause(900);
	return at;
}

for (const colorScheme of ["dark", "light"] as const) {
	const folder = worktree();
	const w = await world({ viewport: { width: 900, height: 620, phone: false }, colorScheme, turns: 1, folder });
	for (const name of ["import.ts", "import.test.ts", "limits.ts"]) writeFileSync(join(folder, name), "changed since\n");
	const { browser } = w;
	try {
		await w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
		await browser.wait(`document.querySelector("[data-fork-edit-fork]") && document.querySelector("[data-fork-edit-edit]")`);
		await pause(800);
		const near = ({ x, y }: Point) => ({ x: Math.max(0, x - 210), y: y - 90, width: 420, height: 130 });
		await shot(browser, `fork-${colorScheme}.png`, near(await rest(browser, "[data-fork-edit-fork]")));
		const pencil = await rest(browser, "[data-fork-edit-edit]");
		await shot(browser, `edit-${colorScheme}.png`, { ...near(pencil), x: pencil.x - 330 });
		await mouse(browser, "Pressed", pencil);
		await mouse(browser, "Released", pencil);
		await browser.wait(`document.querySelector("[data-fork-edit-files]:not([data-fork-edit-files=checking])")`);
		await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
		await pause(500);
		await shot(browser, `dialog-${colorScheme}.png`);
	} finally {
		await w.page.close(ctx);
	}
}

const w = await world({ viewport: PHONE, colorScheme: "dark", turns: 1 });
try {
	await w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
	await w.browser.wait(`document.querySelector("[data-fork-edit-edit]")`);
	await pause(800);
	await shot(w.browser, "phone-dark.png");
	await w.browser.evaluate(`document.querySelector("[data-fork-edit-edit]").click()`);
	await pause(900);
	await shot(w.browser, "phone-dialog-dark.png");
} finally {
	await w.page.close(ctx);
}
