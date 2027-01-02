// The shared readings as the page's limits, and what a restart leaves of them, on a real Pi and its database.

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { PHONE, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { limitOf, limitsOf } from "../src/limits.ts";
import { type Limits, Usage } from "../src/own.ts";
import { world } from "./world.ts";

const DAY = 86_400;

it("names a limit by how long it runs, and by what it is for where that is a model's", () => {
	const window = { id: "a", label: "Weekly", kind: "weekly", used: 120, resetsAt: 5, seconds: 7 * DAY } as const;
	assert.deepEqual(limitOf(window), { id: "a", kind: "weekly", used: 100, resetsAt: 5, seconds: 7 * DAY });
	assert.equal(limitOf({ ...window, seconds: 5 * 3600 }).kind, "session");
	assert.equal(limitOf({ ...window, seconds: 30 * DAY }).kind, "monthly");
	assert.equal(limitOf({ ...window, seconds: 0 }).kind, "other");
	assert.equal(limitOf({ ...window, kind: "model", label: "Fable" }).scope, "Fable");
	assert.deepEqual(
		limitOf({ id: "monthly", label: "Monthly", kind: "model", used: 4, resetsAt: 5, seconds: 30 * DAY }),
		{
			id: "monthly",
			kind: "monthly",
			used: 4,
			resetsAt: 5,
			seconds: 30 * DAY,
		},
	);
});

it("says why limits are missing in words of the page's", () => {
	assert.deepEqual(limitsOf({ kind: "unavailable", why: "made-up", code: "none" }), { kind: "none" });
	assert.deepEqual(limitsOf({ kind: "unavailable", why: "made-up", code: "refused", next: 7 }), {
		kind: "unavailable",
		why: "refused",
		next: 7,
	});
	assert.deepEqual(limitsOf({ kind: "ready", at: 1, windows: [] }), { kind: "unavailable", why: "no-subscription" });
});

it("has the last limits after a restart while the provider refuses, not after the last person stopped it", async () => {
	const w = await world({ viewport: PHONE, fill: async () => {} });
	const now = Date.now;
	const started: TestServer[] = [];
	try {
		let server: TestServer = w.page.server;
		const store = await thingsStore(server.host, ctx);
		let machine: MachineId | undefined;
		for (const { thing } of await store.placesIn(store.pi, ctx))
			if ((await store.thing(thing, ctx))?.kind === ThisDevice.name) machine = thing as unknown as MachineId;
		const call = async (on?: boolean): Promise<Limits> => {
			const client = await server.client(w.page.as, ctx);
			try {
				return await client.root(async (own) => {
					const usage = await own.get(Usage, { machine: machine! });
					if (on !== undefined) await usage.allow!({ account: "codex", on }, own);
					return usage.limits!({ account: "codex", fresh: false }, own);
				}, ctx);
			} finally {
				await client.close(ctx);
			}
		};
		const restart = async () => {
			server = await server.restart(ctx);
			started.push(server);
		};
		assert.equal((await call()).kind, "off");
		const first = await call(true);
		assert.ok(first.kind === "ready" && first.failed === undefined);
		w.limits.status = 429;
		Date.now = () => now() + 2 * 60_000;
		await call();
		assert.equal(w.asked.length, 2);

		await restart();
		const kept = await call();
		assert.ok(kept.kind === "ready");
		assert.deepEqual([kept.at, kept.limits, kept.failed], [first.at, first.limits, "refused"]);
		assert.ok(kept.next !== undefined && kept.next > Date.now());
		assert.equal(w.asked.length, 2);

		assert.equal((await call(false)).kind, "off");
		await restart();
		assert.equal((await call(true)).kind, "unavailable");
		assert.equal(w.asked.length, 3);
	} finally {
		Date.now = now;
		for (const each of started.reverse()) await each.close(ctx);
		await w.close();
	}
});
