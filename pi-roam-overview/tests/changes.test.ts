import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { world } from "./world.ts";

it(
	"shows the Changes breakdown on hover and focus without replacing the row's click action",
	{ skip: BROWSER_SKIP },
	async () => {
		const { page, session, folder } = await world({ viewport: DESKTOP });
		const { browser } = page;
		const trigger = '[data-overview-float] [data-overview-block="git"] > button:last-child';
		const lines = 'document.querySelector("[data-overview-change-lines]")';
		const popup = `${lines}.closest('[role="tooltip"]')`;
		const row = `document.querySelector(${JSON.stringify(trigger)})`;
		const move = (x: number, y: number) => browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
		try {
			await mkdir(join(folder, "tests"));
			await writeFile(join(folder, "tests", "cart\tnew\ntests.js"), "// first\n// second\n");
			await writeFile(join(folder, "yarn.lock"), "# generated\n");
			await page.open(`/at/w/${session}?from=pi.coding.app`);
			await browser.wait(`${row}?.textContent.includes("Changes vs origin/main+26-1")`);
			// The pull request loads later and moves the row.
			await browser.wait(`document.querySelector("[data-overview-pr]") !== null`);
			await browser.evaluate(`${row}.scrollIntoView({block: "nearest"})`);
			const rect = await browser.box(trigger);
			await move(rect.x + rect.width / 2, rect.y + rect.height / 2);
			await browser.wait(`${lines} !== null`);
			assert.deepEqual(await browser.evaluate(`[...${lines}.children].map(each => each.textContent)`), [
				"Code+22-1",
				"Tests+2-0",
				"Generated+1-0",
				"Docs+1-0",
				"Total+26-1",
			]);
			if (process.env.SHOTS !== undefined) {
				await browser.wait(`${popup} !== null && getComputedStyle(${popup}).opacity === "1"`);
				await browser.screenshot(join(process.env.SHOTS, "overview-change-breakdown.png"));
			}
			await move(1, 1);
			await browser.wait(`${lines} === null`);

			await browser.evaluate(`${row}.previousElementSibling.querySelector("button:last-child").focus()`);
			const tab = { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 };
			await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...tab });
			await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...tab });
			await browser.wait(`document.activeElement === ${row} && ${lines} !== null`);
			assert.equal(await browser.evaluate(`${row}.getAttribute("aria-describedby") === ${popup}?.id`), true);
			await browser.escape();
			await browser.wait(`${lines} === null`);

			await browser.click(trigger);
			await browser.wait('document.querySelector("[data-vcs-pane]") !== null');
		} finally {
			await page.close(ctx);
		}
	},
);
