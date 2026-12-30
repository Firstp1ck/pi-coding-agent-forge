// The README's pictures, from a real Pi with a scripted model: `npm run screenshots`.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { type Browser, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { CARD, publicScreenshot } from "../../dev/pi-roam/screenshot.mts";
import { mouse, pause, type Point } from "./hands.ts";
import { type World, world } from "./world.ts";
import { worktree } from "./worktree.ts";

const OUT = new URL("../docs/screenshots/", import.meta.url);
mkdirSync(OUT, { recursive: true });

const shot = (w: World, name: string, clip?: Parameters<typeof publicScreenshot>[2]) =>
	publicScreenshot(w.page, (png) => writeFileSync(new URL(name, OUT), png), clip);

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
	const w = await world({ viewport: CARD, colorScheme, turns: 1, folder });
	for (const name of ["import.ts", "import.test.ts", "limits.ts"]) writeFileSync(join(folder, name), "changed since\n");
	const { browser } = w;
	try {
		await w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
		await browser.wait(`document.querySelector("[data-fork-edit-fork]") && document.querySelector("[data-fork-edit-edit]")`);
		await pause(800);
		const near = ({ x, y }: Point) => ({ x: Math.max(0, x - 210), y: y - 90, width: 420, height: 130 });
		await shot(w, `fork-${colorScheme}.png`, near(await rest(browser, "[data-fork-edit-fork]")));
		const pencil = await rest(browser, "[data-fork-edit-edit]");
		await shot(w, `edit-${colorScheme}.png`, { ...near(pencil), x: pencil.x - 330 });
		// Both buttons at once: the keyboard's focus on the pencil, the pointer on Fork.
		await browser.evaluate(`document.querySelector("[data-fork-edit-edit]").focus({ focusVisible: true })`);
		await rest(browser, "[data-fork-edit-fork]");
		await shot(w, `buttons-${colorScheme}.png`);
		await browser.evaluate("document.activeElement.blur()");
		await rest(browser, "[data-fork-edit-edit]");
		await mouse(browser, "Pressed", pencil);
		await mouse(browser, "Released", pencil);
		await browser.wait(`document.querySelector("[data-fork-edit-files]:not([data-fork-edit-files=checking])")`);
		await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
		await pause(500);
		await shot(w, `dialog-${colorScheme}.png`);
	} finally {
		await w.page.close(ctx);
	}
}

const w = await world({ viewport: PHONE, colorScheme: "dark", turns: 1 });
try {
	await w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
	await w.browser.wait(`document.querySelector("[data-fork-edit-edit]")`);
	await pause(800);
	await shot(w, "phone-dark.png");
	await w.browser.evaluate(`document.querySelector("[data-fork-edit-edit]").click()`);
	await pause(900);
	await shot(w, "phone-dialog-dark.png");
} finally {
	await w.page.close(ctx);
}
