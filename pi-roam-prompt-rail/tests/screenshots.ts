// The README's pictures, from a real Pi with a made-up history: `npm run screenshots`.

import { mkdirSync, writeFileSync } from "node:fs";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { CARD as CARD_SIZE, publicScreenshot } from "../../dev/pi-roam/screenshot.mts";
import { CARD, click, isCurrent, pause, pointAt, RAIL } from "./hands.ts";
import { answered, said } from "./history.ts";
import { world } from "./world.ts";

const OUT = new URL("../docs/screenshots/", import.meta.url);
mkdirSync(OUT, { recursive: true });

// `browser.wait` waits without an end: a picture that never comes must not keep the run going.
setTimeout(() => {
	console.error("screenshots: not done after 3 minutes");
	process.exit(1);
}, 3 * 60_000).unref();

/** The site's card, wide enough for the rail beside the sidebar. */
const WIDE = { ...CARD_SIZE, width: 1280, height: Math.round((1280 * CARD_SIZE.height) / CARD_SIZE.width) };

const TALK = [
	["Why does the nightly import lose rows?", "The importer drops rows with more than 200 characters in the name. It does so **without a warning**, so the log looks clean."],
	["Where is that limit set?", "In one place, `limits.ts`. The importer and the preview both read it from there."],
	["Which rows did we lose last night?", "Three rows, all from the same supplier. Their names have between 212 and 260 characters."],
	["Raise the limit to 500 and add a test for a long name", "Done. The limit is 500 characters now, and a new test imports a name of exactly that length. All 12 tests pass."],
	["Does the preview cut long names?", "No. It wraps them onto a second line, so nothing is hidden."],
	["Write a warning to the log when a row is dropped", "Each dropped row now gets one line in the log, with its number and the reason."],
	["Can we import the three lost rows again without the rest?", "Yes. Start the importer with the three row numbers. It skips every row that is already there, so a second run does no harm."],
	["Add that to the docs", "I added a short section, *Import single rows*, with the command and an example."],
	["What happens if the file is empty?", "The importer stops with a message and changes nothing. There was no test for it, so I added one."],
	["Is the importer slower now?", "No. The same file takes 41 seconds, as before."],
	["Summarize the changes for the release notes", "Rows with long names are imported, dropped rows are logged, and single rows can be imported again."],
] as const;

for (const colorScheme of ["dark", "light"] as const) {
	const w = await world({ viewport: WIDE, colorScheme });
	const { browser } = w;
	const shot = (name: string, clip?: Parameters<typeof publicScreenshot>[2]) =>
		publicScreenshot(w.page, (png) => writeFileSync(new URL(name, OUT), png), clip);
	try {
		const ids = await w.seed(TALK.flatMap(([prompt, answer]) => [said(prompt), answered(answer)]));
		await w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
		await browser.wait(`document.querySelector("${RAIL}") !== null`);
		await pause(1200);
		// Reading the eighth prompt, the pointer on the fourth.
		await click(browser, ids[14]!);
		await browser.wait(isCurrent(ids[14]!));
		await browser.evaluate("document.activeElement.blur()");
		const { x, y } = await pointAt(browser, ids[6]!);
		await browser.wait(`document.querySelector("${CARD}") !== null`);
		await pause(900);
		await shot(`rail-${colorScheme}.png`);
		await shot(`card-${colorScheme}.png`, { x: x - 16, y: y - 75, width: 400, height: 150 });
	} finally {
		await w.page.close(ctx);
	}
}
