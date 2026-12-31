// Open terminals under a change of theme and font, in a real browser. Only in the sandbox: `npm run test:terminal`.

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import type { LookPart } from "../src/look.ts";
import { Mine } from "../src/own.ts";
import { world } from "./world.ts";

const SKIP =
	BROWSER_SKIP || (process.env.PI_ROAM_SANDBOX === "1" ? false : "only in the sandbox (npm run test:terminal)");
const BY = { kind: "manual" } as const;
const SCREEN = `document.querySelector("[data-terminal-screen]")`;

describe("an open terminal", { skip: SKIP }, () => {
	let w: Awaited<ReturnType<typeof world>>;
	const evaluate = <T>(expression: string) => w.page.browser.evaluate<T>(expression);
	const wait = (expression: string) => w.page.browser.wait(`!!(${expression})`);
	const change = async (look: LookPart) => {
		const client = await w.page.server.client(w.page.as, ctx);
		await client.root(async (own) => (await own.get(Mine, {})).change!(look, own), ctx);
		await client.close(ctx);
	};
	/** The cell the terminal reckons with, and the one its font draws now. */
	const cells = `(() => {
		const screen = ${SCREEN};
		const probe = document.createElement("span");
		probe.textContent = "W".repeat(100);
		probe.style.cssText = "position:absolute;visibility:hidden";
		screen.append(probe);
		const drawn = probe.getBoundingClientRect().width / 100;
		probe.remove();
		return { reckoned: Number.parseFloat(screen.style.getPropertyValue("--cell-width")), drawn };
	})()`;

	before(async () => {
		w = await world({ viewport: DESKTOP, plugins: [TEST_MODEL_PROVIDER] });
		const { server } = w.page;
		const store = await thingsStore(server.host, ctx);
		let machine: MachineId | undefined;
		for (const { thing } of await store.placesIn(store.pi, ctx))
			if ((await store.thing(thing, ctx))?.kind === ThisDevice.name) machine = thing as unknown as MachineId;
		const provider = await testModelProvider(
			server,
			{ workspace: store.pi, by: await owner(server, ctx), name: "Models" },
			ctx,
		);
		const folder = join(server.home, "shop");
		await mkdir(folder, { recursive: true });
		const project = await store.makeWorkspace(
			{ kind: Project.name, workspace: store.pi, name: "shop", input: { folder }, by: BY },
			ctx,
		);
		const session = await store.makeWorkspace(
			{
				kind: SessionWorkspace.name,
				workspace: project,
				name: "Work",
				input: {
					model: { provider, model: "faux-1", thinking: "off" },
					location: { kind: "folder", location: { machine, folder } },
				},
				by: BY,
			},
			ctx,
		);
		await w.page.open(`/at/w/${session}?from=pi.coding.app`);
		await wait(`document.querySelector("[data-composer], textarea, [role=textbox]")`);
		await evaluate(`void document.querySelector("[role=textbox], textarea").focus()`);
		// New terminal: Ctrl+Shift+T.
		await w.page.browser.call("Input.dispatchKeyEvent", {
			type: "keyDown",
			key: "T",
			code: "KeyT",
			windowsVirtualKeyCode: 84,
			modifiers: 10,
		});
		await wait(`${SCREEN}?.innerText.trim() !== "" && ${SCREEN}?.style.getPropertyValue("--cell-width")`);
	});
	after(() => w?.close());

	it("takes the theme's background and text", async () => {
		await change({ dark: "tokyo-night" });
		await wait(`getComputedStyle(${SCREEN}.parentElement).backgroundColor === "rgb(26, 27, 38)"`);
		await change({ dark: "matrix" });
		await wait(`getComputedStyle(${SCREEN}.parentElement).backgroundColor === "rgb(6, 21, 13)"`);
	});

	it("measures its cells again for another size of monospace text", async () => {
		const before = await evaluate<{ reckoned: number; drawn: number }>(cells);
		assert.ok(Math.abs(before.reckoned - before.drawn) < 0.05, JSON.stringify(before));
		await change({ codeSize: 20 });
		await wait(
			`((cell) => cell.drawn > ${before.drawn} * 1.2 && Math.abs(cell.reckoned - cell.drawn) < 0.05)(${cells})`,
		);
		await wait(`${SCREEN}.style.maxBlockSize === ""`);
		await change({ codeSize: 0 });
		await wait(`((cell) => Math.abs(cell.reckoned - ${before.drawn}) < 0.05)(${cells})`);
	});
});
