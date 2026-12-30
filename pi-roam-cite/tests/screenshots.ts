// Writes `docs/screenshots/`: the toolbar, the comment, a chip being edited, the side chat and a sent citation, light
// and dark, and the toolbar and the comment on a phone, over the tests' made-up session. They are published, so the
// machine's and the account's names are replaced.

import { writeFileSync } from "node:fs";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { CARD, publicScreenshot } from "../../dev/pi-roam/screenshot.mts";
import { ANSWERS, CHIP, FIELD, PROMPT, pause, press, select, TOOLBAR, write } from "./hands.ts";
import { type World, world } from "./world.ts";

const SHOTS = fileURLToPath(new URL("../docs/screenshots/", import.meta.url));
// Copied there at the end: Pi marks a plugin whose folder changes while it runs.
const made = await mkdtemp(join(tmpdir(), "cite-shots-"));

async function on(options: Parameters<typeof world>[0], shoot: (w: World, shot: (name: string) => Promise<void>) => Promise<void>) {
	const w = await world(options);
	const { browser } = w;
	try {
		await w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
		await browser.wait(`document.querySelector("${ANSWERS} time") && document.querySelector("${PROMPT}")`);
		await pause(1500);
		await shoot(w, async (name) => {
			await pause(500);
			await publicScreenshot(w.page, (png) => writeFileSync(join(made, `${name}-${options.colorScheme}.png`), png));
		});
	} finally {
		await w.page.close(ctx);
	}
}

const PENCIL = `${CHIP} [data-cite-edit]`;
const field = (w: World) => w.browser.wait(`document.activeElement === document.querySelector("${FIELD}")`);

for (const colorScheme of ["light", "dark"] as const) {
	await on({ viewport: CARD, colorScheme }, async (w, shot) => {
		const { browser } = w;
		await browser.click(PROMPT);
		await write(browser, "Let's fix this first: ");
		await select(browser, "dropped without a warning");
		await browser.wait(`document.querySelector("[data-cite-ask]")`);
		await shot("toolbar");
		await browser.click("[data-cite]");
		await field(w);
		await shot("comment");
		await write(browser, "Why not log each one?");
		await press(browser, "Enter");
		await browser.wait(`document.querySelector("${CHIP}")`);
		await write(browser, "Then the limit.");
		await browser.click(PENCIL);
		await field(w);
		// Off the chip, whose tooltip would cover the field.
		await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 400 });
		await shot("edit");
		await press(browser, "Enter", "ctrl");
		await browser.wait(`document.querySelectorAll("${ANSWERS} time").length === 2`);
		// The transcript follows the answer to its end.
		await pause(1500);
		await browser.click("button:has(> [data-cite-chip=transcript])");
		await browser.wait(`document.querySelector("[data-cite-look]")`);
		await shot("sent");
	});
	await on({ viewport: { ...DESKTOP, height: 640 }, colorScheme }, async ({ browser }, shot) => {
		await select(browser, "reads the file twice");
		await browser.click("[data-cite-ask]");
		await browser.wait(`document.querySelector("[data-subagents-pane] ${CHIP}")`);
		await pause(3000);
		await write(browser, "Is that slow?");
		await shot("side-chat");
	});
}
await on({ viewport: PHONE, colorScheme: "dark" }, async (w, shot) => {
	const { browser } = w;
	await browser.evaluate(`getSelection().selectAllChildren(document.querySelector("${ANSWERS} [data-transcript-markdown] p"))`);
	await browser.wait(`document.querySelector("${TOOLBAR}")`);
	await shot("phone-toolbar");
	await browser.click("[data-cite]");
	await field(w);
	await shot("phone-comment");
});
await cp(made, SHOTS, { recursive: true });
await rm(made, { recursive: true });
process.exit(0);
