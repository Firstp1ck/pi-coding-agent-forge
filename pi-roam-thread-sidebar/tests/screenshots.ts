// Writes `docs/screenshots/`: the thread list in both colour schemes, in a phone's drawer and as project folders, and a
// session's details on hover and in their sheet, over the tests' made-up rows. Names after the command write those alone
// (`npm run screenshots -- hover-dark hover-light`).

import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as ctx, sessionOf } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { SettlementStore } from "../src/settlement-store.ts";
import { world } from "./world.ts";

const SHOTS = fileURLToPath(new URL("../docs/screenshots/", import.meta.url));
const SHOWN = "Add expiring share links";
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

const LOOKED_AT = "Require login for uploads";
const only = process.argv.slice(2);

type Look = "list" | "folders" | "hover" | "details" | "settled";

const LOOKS: readonly {
	readonly file: string;
	readonly viewport: Viewport;
	readonly colorScheme: "dark" | "light";
	readonly look: Look;
	readonly plugin?: false;
}[] = [
	{ file: "desktop-dark", viewport: DESKTOP, colorScheme: "dark", look: "list" },
	{ file: "desktop-light", viewport: DESKTOP, colorScheme: "light", look: "list" },
	{ file: "settled-dark", viewport: DESKTOP, colorScheme: "dark", look: "settled" },
	{ file: "settled-light", viewport: DESKTOP, colorScheme: "light", look: "settled" },
	{ file: "phone-drawer-dark", viewport: PHONE, colorScheme: "dark", look: "list" },
	{ file: "project-folders-dark", viewport: DESKTOP, colorScheme: "dark", look: "folders" },
	{ file: "host-default-dark", viewport: DESKTOP, colorScheme: "dark", look: "list", plugin: false },
	{ file: "hover-dark", viewport: DESKTOP, colorScheme: "dark", look: "hover" },
	{ file: "hover-light", viewport: DESKTOP, colorScheme: "light", look: "hover" },
	{ file: "details-phone-dark", viewport: PHONE, colorScheme: "dark", look: "details" },
];

for (const { file, viewport, colorScheme, look, plugin = true } of LOOKS) {
	if (only.length > 0 && !only.includes(file)) continue;
	const { page, at, state } = await world({ viewport, colorScheme, plugin, pinned: false });
	const { browser } = page;
	try {
		if (viewport.phone) {
			await page.open("/?app=pi.coding.app");
			await browser.click("[data-coding-rail-open]");
		} else {
			await page.open(`/at/w/${at.get(SHOWN)}?from=pi.coding.app`);
			await browser.wait(`document.querySelector("[data-coding-row][data-active]")`);
			// The opened session's worker reports itself idle; then its row is made working again, as while it runs.
			await pause(6000);
			await state(SHOWN, 0, "working");
			await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 900, y: 500 });
		}
		const looked = `[data-thread-card="${at.get(LOOKED_AT)}"]`;
		if (look === "hover") {
			await browser.wait(`document.querySelector('${looked} [data-thread-branch]')`);
			const { x, y, width, height } = await browser.box(looked);
			await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + width / 2, y: y + height / 2 });
			await browser.wait(`document.querySelector("[data-thread-hover-card]")`);
		}
		if (look === "details") {
			await browser.wait(`document.querySelector('${looked} [data-thread-branch]')`);
			await pause(1000);
			await browser.click(`${looked} [data-coding-more]`);
			await pause(1000);
			await browser.click('[data-coding-menu-sheet] [data-coding-action="firstpick.thread-sidebar.details"]');
		}
		if (look === "settled") {
			for (const name of ["Update setup steps", "Refactor product grid", "Require login for uploads"]) {
				const session = sessionOf(at.get(name)!);
				await page.server.host.root(
					async (own) => (await own.get(SettlementStore, {})).settle({ session, through: 1 }, own),
					ctx,
				);
				await pause(20);
			}
			await browser.click('[data-thread-shelf="settled"] > button');
			await browser.click("[data-thread-filter]");
			await browser.click('[data-thread-choice="archive"]');
			// The pointer on a card: its Settle button beside the menu's.
			const { x, y } = await browser.box(`[data-thread-card="${at.get("Disk and memory check")}"]`);
			await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + 60, y: y + 30 });
		}
		if (look === "folders") {
			await browser.click("[data-thread-filter]");
			await browser.click('[data-thread-choice="folders"]');
			await browser.click(`[data-coding-fold="${at.get("field-guide")}"]`);
			await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 900, y: 500 });
		}
		await pause(2000);
		await browser.screenshot(`${SHOTS}${file}.png`);
	} finally {
		await page.close(ctx);
	}
}
process.exit(0);
