// Reading before anyone looks: as the plugin starts, and what a page gets while the next read is under way.

import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { dirname } from "node:path";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { DESKTOP, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { Usage } from "../src/own.ts";
import * as made from "./histories.ts";
import { type World, world } from "./world.ts";

const use = { in: 1000, cached: 0, out: 10 };
const session = (name: string) => made.codexEntries(name, "gpt-6.1-sol", Date.now() - 3_600_000, [use]);

let w: World;
before(async () => {
	w = await world({ viewport: DESKTOP, fill: async (home) => void (await made.codex(home, "a", session("a"))) });
});
after(() => w.close());

/** The tokens the server answers, and whether newer ones are being read. */
async function ask(shown: boolean) {
	const { server } = w.page;
	const store = await thingsStore(server.host, ctx);
	let machine: MachineId | undefined;
	for (const { thing } of await store.placesIn(store.pi, ctx))
		if ((await store.thing(thing, ctx))?.kind === ThisDevice.name) machine = thing as unknown as MachineId;
	const client = await server.client(w.page.as, ctx);
	try {
		return await client.root(async (own) => {
			const usage = await own.get(Usage, { machine: machine! });
			const range = { range: "7d", until: Date.now(), timeZone: "UTC" } as const;
			const answer = await usage.history!({ ...range, fresh: false, shown }, own);
			assert.equal(answer.kind, "ready");
			if (answer.kind !== "ready") throw new Error("not ready");
			return { input: answer.report.used.reduce((sum, { input }) => sum + input, 0), newer: answer.newer };
		}, ctx);
	} finally {
		await client.close(ctx);
	}
}

it("reads this device as the plugin starts, without a page asking", async () => {
	const root = dirname(w.page.server.home);
	const read = async () => (await readdir(root, { recursive: true })).some((path) => path.endsWith("history.json"));
	for (let tries = 0; !(await read()); tries++) {
		assert.ok(tries < 100, "nothing was read");
		await new Promise((done) => setTimeout(done, 100));
	}
	assert.deepEqual(await ask(false), { input: 1000, newer: false });
});

it("gives the last answer at once while it reads what is new, then the new one", async () => {
	await made.codex(w.home, "b", session("b"));
	assert.deepEqual(await ask(false), { input: 1000, newer: false });
	const now = Date.now;
	// The server runs in this process: a minute later.
	Date.now = () => now() + 61_000;
	try {
		assert.deepEqual(await ask(false), { input: 1000, newer: true });
		assert.deepEqual(await ask(true), { input: 2000, newer: false });
	} finally {
		Date.now = now;
	}
});
