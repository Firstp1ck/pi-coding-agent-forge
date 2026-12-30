// Project scripts in a terminal, in a real browser. Only in the sandbox: `npm run test:terminal`.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { type World, world } from "./world.ts";

const SKIP =
	BROWSER_SKIP || (process.env.PI_ROAM_SANDBOX === "1" ? false : "only in the sandbox (npm run test:terminal)");
const SHARED = new URL("../../pi-roam-message-actions/src/terminal.ts", import.meta.url);

it("has the same terminal code as Message Actions", { skip: !existsSync(SHARED) }, () => {
	assert.equal(readFileSync(new URL("../src/terminal.ts", import.meta.url), "utf8"), readFileSync(SHARED, "utf8"));
});

describe("a project script", { skip: SKIP }, () => {
	let w: World;
	const CARD = `document.querySelector("[data-overview-float]")`;
	const PANE = `document.querySelector("[data-terminals-pane]")`;
	const press = async (name: string) => {
		const found = `[...document.querySelectorAll("[data-overview-float], [data-overview-menu]")].flatMap((root) => [...root.querySelectorAll("button")]).find((each) => each.innerText.trim() === ${JSON.stringify(name)} || each.getAttribute("aria-label") === ${JSON.stringify(name)})`;
		await w.page.browser.wait(`!!(${found}) && !(${found}).disabled`);
		await w.page.browser.evaluate(`(${found}).click()`);
	};
	const appears = async (file: string) => {
		while (!existsSync(join(w.folder, file))) await new Promise((done) => setTimeout(done, 50));
	};
	before(async () => {
		w = await world({ viewport: DESKTOP, shells: true });
		const scripts = { hello: "echo hello > hello.txt", serve: "node server.cjs" };
		await writeFile(join(w.folder, "package.json"), JSON.stringify({ scripts }));
		await writeFile(
			join(w.folder, "server.cjs"),
			'require("node:http").createServer(() => {}).listen(0, () => require("node:fs").writeFileSync("up.txt", String(process.stdout.isTTY)));\n',
		);
		await w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
		await w.page.browser.wait(`${CARD}?.innerText.includes("perf/library-speedups")`);
	});
	after(() => w?.page.close(ctx));

	it("runs in a terminal that opens beside the chat, with no log", async () => {
		await press("Project scripts");
		await press("hello");
		await w.page.browser.wait(`${PANE} !== null && ${PANE}.innerText.includes("hello")`);
		await appears("hello.txt");
		await new Promise((done) => setTimeout(done, 1_000));
		assert.equal(
			await w.page.browser.evaluate<boolean>(`document.querySelector("[data-overview-run]") === null`),
			true,
		);
	});

	it("that serves goes on there, on a real terminal, and is listed as a server", async () => {
		await press("Project scripts");
		await press("serve");
		await appears("up.txt");
		assert.equal(readFileSync(join(w.folder, "up.txt"), "utf8"), "true");
		await w.page.browser.wait(`${CARD}?.innerText.includes("Servers")`);
		assert.deepEqual(w.page.server.errors, []);
	});
});
