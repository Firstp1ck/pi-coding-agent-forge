// What a subagent's row under Lineage tells on hover and focus, over a side chat (listed as a subagent) whose model is a
// local stand-in that answers when the test lets it.

import assert from "node:assert/strict";
import { createServer, type ServerResponse } from "node:http";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { world } from "./world.ts";

const chunk = (delta: object, finish: string | null) =>
	`data: ${JSON.stringify({ id: "fixture", object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
const answer = (response: ServerResponse, text: string) =>
	response
		.writeHead(200, { "Content-Type": "text/event-stream" })
		.end(`${chunk({ role: "assistant", content: text }, null)}${chunk({}, "stop")}data: [DONE]\n\n`);

it(
	"tells a subagent's name, model and run on hover and focus, and still opens it on a click",
	{ skip: BROWSER_SKIP, timeout: 90_000 },
	async () => {
		const held: ServerResponse[] = [];
		const endpoint = createServer((request, response) => {
			request.resume().on("end", () => held.push(response));
		});
		await new Promise<void>((done) => endpoint.listen(0, "127.0.0.1", done));
		const address = endpoint.address();
		assert.ok(address !== null && typeof address !== "string");
		const w = await world({
			viewport: { width: 1600, height: 900, phone: false },
			commitEndpoint: `http://127.0.0.1:${address.port}/v1`,
		});
		try {
			const { browser } = w.page;
			const asked = async (count: number) => {
				while (held.length < count) await new Promise((done) => setTimeout(done, 50));
				return held[count - 1]!;
			};
			const PANE = "[data-subagents-pane]";
			const DETAILS = `document.querySelector("[data-overview-subagent]")`;
			const LINEAGE = `document.querySelector('[data-overview-float] [data-overview-block="lineage"]')`;
			const ROW = `[...(${LINEAGE}?.querySelectorAll("button") ?? [])].find((each) => each.innerText.startsWith("Side chat"))`;
			const move = (x: number, y: number) => browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
			const hover = async () => {
				await browser.wait(`!!(${ROW})`);
				// The pull request loads later and moves the row.
				await browser.wait(`document.querySelector("[data-overview-pr]") !== null`);
				const at = await browser.evaluate<{ x: number; y: number }>(
					`(() => { const row = ${ROW}; row.scrollIntoView({ block: "nearest" }); const box = row.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; })()`,
				);
				await move(at.x, at.y);
				await browser.wait(`${DETAILS} !== null`);
			};
			/** Only once the run ended: until then its row is among the running ones. */
			const expand = async () => {
				const previous = `[...(${LINEAGE}?.querySelectorAll("button") ?? [])].find((each) => each.innerText.startsWith("Previous agents"))`;
				await browser.wait(`!!(${previous})`);
				// The card keeps it open while another view covers it.
				await browser.evaluate(`void (${ROW} ?? ${previous}.click())`);
			};
			const leave = async () => {
				await move(1, 1);
				await browser.wait(`${DETAILS} === null`);
			};
			const shot = async (name: string) => {
				if (process.env.SHOTS === undefined) return;
				await new Promise((done) => setTimeout(done, 500));
				await browser.screenshot(join(process.env.SHOTS, `${name}.png`));
			};

			await w.page.open(`/at/w/${w.claude}?from=pi.coding.app`);
			await browser.wait(`document.querySelector("[contenteditable]") !== null`);
			await browser.type("[contenteditable]", "First question");
			await browser.enter();
			answer(await asked(1), "First answer");
			await browser.wait(`document.querySelectorAll("[data-transcript-answer] time").length === 1`);
			await browser.click("[data-overview-part=panel]");
			await browser.wait(`document.querySelector("[data-surface=sideChat]:not([aria-disabled])") !== null`);
			await browser.click("[data-surface=sideChat]");
			await browser.wait(`document.querySelector("${PANE}")?.innerText.includes("First answer")`);
			await browser.type(`${PANE} [contenteditable]`, "Aside");
			await browser.enter();
			const aside = await asked(2);

			await browser.click("[data-overview-part=panel]");
			await hover();
			await browser.wait(
				`/^Side chat\\s.*claude-test · High\\s+Running\\s+\\d+s$/s.test(${DETAILS}.innerText.trim())`,
			);
			assert.equal(await browser.evaluate(`${DETAILS}.querySelector("[data-provider-mark]") !== null`), true);
			const before = await browser.evaluate<string>(`${DETAILS}.innerText`);
			await browser.wait(`${DETAILS}.innerText !== ${JSON.stringify(before)}`);
			assert.equal(
				await browser.evaluate(
					`${DETAILS}.getBoundingClientRect().right <= ${ROW}.getBoundingClientRect().left && ${DETAILS}.getBoundingClientRect().left >= 0`,
				),
				true,
			);
			await shot("subagent-running");

			// The run ends while the details show: its row goes under Previous agents, the details with it.
			answer(aside, "Beside.");
			await browser.wait(`${DETAILS} === null`);

			await expand();
			await browser.wait(`!!(${ROW})`);
			await hover();
			await browser.wait(`/Done\\s+now$/.test(${DETAILS}.innerText.trim())`);
			await shot("subagent-done");
			await leave();

			await browser.evaluate(
				`${ROW}.previousElementSibling?.focus() ?? ${ROW}.parentElement.previousElementSibling.focus()`,
			);
			const tab = { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 };
			await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...tab });
			await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...tab });
			await browser.wait(`document.activeElement === ${ROW} && ${DETAILS} !== null`);
			assert.equal(
				await browser.evaluate(
					`${ROW}.getAttribute("aria-describedby") === ${DETAILS}.closest('[role="tooltip"]').id`,
				),
				true,
			);
			await browser.escape();
			await browser.wait(`${DETAILS} === null`);

			await browser.evaluate(`${ROW}.click()`);
			await browser.wait(`document.querySelector("${PANE}")?.innerText.includes("Beside.")`);

			await browser.type(`${PANE} [contenteditable]`, "Again");
			await browser.enter();
			(await asked(3)).writeHead(400).end("no such thing");
			await browser.click("[data-overview-part=panel]");
			await expand();
			await hover();
			await browser.wait(`${DETAILS}.querySelector('[data-state="failed"]') !== null`);
			await shot("subagent-failed");
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.page.close(ctx);
			endpoint.closeAllConnections();
			endpoint.close();
		}
	},
);
