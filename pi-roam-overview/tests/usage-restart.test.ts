// What a restart leaves of the usage limits, on a real Pi and its database: the last numbers and the wait, until nobody
// allows them any more. Anthropic is stood in for, and the sign-in is made up.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, owner, type TestServer } from "@earendil-works/pi-roam/v1/testing";
import { Overview, type Usage } from "../src/contract.ts";
import { world } from "./world.ts";

const HOUR = 3_600_000;

it(
	"has the last numbers after a restart while Anthropic refuses, not after the last person stopped it",
	{
		skip: BROWSER_SKIP,
	},
	async () => {
		const real = globalThis.fetch;
		const now = Date.now;
		let asked = 0;
		let refusing = false;
		// This device's requests are the server's own `fetch`, taken at its start: replaced before.
		globalThis.fetch = (input, init) => {
			if (!String(input instanceof Request ? input.url : input).startsWith("https://api.anthropic.com/"))
				return real(input, init);
			asked++;
			if (refusing) return Promise.resolve(new Response("{}", { status: 429, headers: { "retry-after": "0" } }));
			const resets = new Date(now() + 3 * HOUR).toISOString();
			return Promise.resolve(Response.json({ five_hour: { utilization: 7, resets_at: resets } }));
		};
		const w = await world({ viewport: DESKTOP });
		const started: TestServer[] = [];
		try {
			let server: TestServer = w.page.server;
			const folder = join(server.home, ".claude");
			await mkdir(folder, { recursive: true });
			const signIn = { accessToken: "made-up", expiresAt: now() + 8 * HOUR, accountUuid: "made-up-account" };
			await writeFile(join(folder, ".credentials.json"), JSON.stringify({ claudeAiOauth: signIn }));
			const at = { at: { machine: w.machine, folder: w.folder }, provider: "claude" as const };
			type Limits = { usage(args: typeof at, call: unknown): Promise<Usage> };
			const call = async (on?: boolean): Promise<Usage> => {
				const own = await server.client(await owner(server, ctx), ctx);
				return own.root(async (each) => {
					const overview = await each.get(Overview, { workspace: w.session });
					if (on !== undefined) await overview.allowUsage({ ...at, on }, each);
					return (overview as unknown as Limits).usage(at, each);
				}, ctx);
			};
			const restart = async () => {
				server = await server.restart(ctx);
				started.push(server);
			};

			const first = await call(true);
			assert.ok(first.kind === "ready" && first.failed === undefined);
			refusing = true;
			Date.now = () => now() + 6 * 60_000;
			await call();
			assert.equal(asked, 2);

			await restart();
			const kept = await call();
			assert.ok(kept.kind === "ready");
			assert.deepEqual([kept.at, kept.windows, kept.failed], [first.at, first.windows, "Anthropic answered 429"]);
			assert.equal(asked, 2);

			assert.equal((await call(false)).kind, "off");
			await restart();
			assert.deepEqual(await call(true).then(({ kind }) => kind), "unavailable");
			assert.equal(asked, 3);
		} finally {
			Date.now = now;
			globalThis.fetch = real;
			for (const each of started.reverse()) await each.close(ctx);
			await w.page.close(ctx);
		}
	},
);
