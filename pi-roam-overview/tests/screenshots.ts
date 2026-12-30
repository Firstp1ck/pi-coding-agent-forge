// Writes `docs/screenshots/`: the card beside a session on a desktop, in both colour schemes (the light one with the
// machine's load turned on), and over a phone's transcript. They are published, so the machine's host name and the
// account's name are replaced by made-up ones before each capture.

import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as ctx, sessionOf } from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { publicScreenshot } from "../../dev/pi-roam/screenshot.mts";
import { world } from "./world.ts";

const SHOTS = fileURLToPath(new URL("../docs/screenshots/", import.meta.url));
mkdirSync(SHOTS, { recursive: true });
/** Long enough that its question is scrolled away, in lines short enough to stand beside the card. */
const ANSWER = `The slow part is the lookup, not the parsing.

**What I changed**

- The cart is a \`Map\` now.
- One pass over the rows.
- No copy per request.

\`\`\`js
const cart = new Map();
for (const row of rows) {
  cart.set(row.id, row);
}
\`\`\`

**Measured on 10,000 rows**

| Step | Before | After |
| --- | --- | --- |
| Load | 410 ms | 96 ms |
| Find | 38 ms | 1 ms |
| Save | 120 ms | 74 ms |

**Still open**

- The unit check on #11 fails.
- \`notes.txt\` isn't committed.`;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

for (const { file, viewport, colorScheme, load } of [
	{ file: "desktop-dark", viewport: DESKTOP, colorScheme: "dark", load: false },
	{ file: "desktop-light", viewport: DESKTOP, colorScheme: "light", load: true },
	{ file: "phone-dark", viewport: PHONE, colorScheme: "dark", load: false },
] as const) {
	const { page, session } = await world({ viewport, colorScheme, script: [ANSWER] });
	const { browser } = page;
	try {
		await page.server.host.root(async (own) => {
			const control = await own.get(SessionControl, { session: sessionOf(session) });
			await control.send({ text: "Why is the library slow?", author: page.as, requestId: "screenshot" }, own);
		}, ctx);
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
		await publicScreenshot(page, (png) => writeFileSync(`${SHOTS}${file}.png`, png));
	} finally {
		await page.close(ctx);
	}
}
process.exit(0);
