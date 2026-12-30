// A side chat started while the agent works: it knows what was said before that turn, and nothing of the turn.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { world } from "./world.ts";

const SHARED = new URL("../../pi-roam-cite/src/side-chat.ts", import.meta.url);

it("has the same side chat code as Cite", { skip: !existsSync(SHARED) }, () => {
	/** What follows the imports, without what each plugin's name and formatter make of it. */
	const code = (file: URL) =>
		readFileSync(file, "utf8")
			.replace(/^[\s\S]*?(?=\/\*\* What owns)/, "")
			.replace(/citePlugin|overviewPlugin/g, "plugin")
			.replace(/\b(cite|overview): /g, "")
			.replace(/[\s,()]+/g, "");
	assert.ok(code(new URL("../src/side-chat.ts", import.meta.url)) === code(SHARED), "change both");
});

const chunk = (delta: object, finish: string | null) =>
	`data: ${JSON.stringify({ id: "fixture", object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
const answer = (response: ServerResponse, text: string) =>
	response
		.writeHead(200, { "Content-Type": "text/event-stream" })
		.end(`${chunk({ role: "assistant", content: text }, null)}${chunk({}, "stop")}data: [DONE]\n\n`);

it("a side chat leaves out the turn under way", { skip: BROWSER_SKIP, timeout: 60_000 }, async () => {
	const asked: string[] = [];
	const held: ServerResponse[] = [];
	const endpoint = createServer((request, response) => {
		let body = "";
		request.setEncoding("utf8").on("data", (part) => {
			body += part;
		});
		request.on("end", () => {
			asked.push(body);
			// The main conversation's questions wait until the test lets them go.
			if (body.includes("Aside")) answer(response, "Beside.");
			else held.push(response);
		});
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
		const until = async (what: () => boolean) => {
			while (!what()) await new Promise((done) => setTimeout(done, 50));
		};
		const PANE = "[data-subagents-pane]";
		const START = "[data-surface=sideChat]";
		await w.page.open(`/at/w/${w.claude}?from=pi.coding.app`);
		await browser.wait(`document.querySelector("[data-overview-part=panel]") !== null`);
		await browser.wait(`document.querySelector("[contenteditable]") !== null`);
		await browser.type("[contenteditable]", "First question");
		await browser.enter();
		await until(() => held.length === 1);
		answer(held[0]!, "First answer");
		await browser.wait(`document.querySelectorAll("[data-transcript-answer] time").length === 1`);
		await browser.click("[data-overview-part=panel]");
		await browser.wait(`document.querySelector("${START}:not([aria-disabled])") !== null`);
		await browser.type("[contenteditable]", "Second question");
		await browser.enter();
		await until(() => held.length === 2);
		await browser.click(START);
		await browser.wait(`document.querySelector("${PANE}")?.innerText.includes("First answer")`);
		await browser.type(`${PANE} [contenteditable]`, "Aside");
		await browser.enter();
		await browser.wait(`document.querySelector("${PANE}").innerText.includes("Beside.")`);
		const aside = asked.find((body) => body.includes("Aside"))!;
		assert.ok(aside.includes("First answer"));
		assert.ok(!aside.includes("Second question"));
		assert.ok(aside.includes("This conversation is a side chat."));
		// The turn in the main conversation went on meanwhile.
		answer(held[1]!, "Second answer");
		await browser.wait(`document.querySelector("[data-transcript]").innerText.includes("Second answer")`);
		assert.deepEqual(w.page.server.errors, []);
	} finally {
		await w.page.close(ctx);
		endpoint.closeAllConnections();
		endpoint.close();
	}
});
