// The allowance of a Google AI plan, for a session on one of its models: asked by the session's worker with the model
// provider's own sign-in, once the person allowed it. Google and the sign-in are made up.

import assert from "node:assert/strict";
import { createServer } from "node:http";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as ctx, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { BROWSER_SKIP, DESKTOP, owner, person } from "@earendil-works/pi-roam/v1/testing";
import { Overview } from "../src/contract.ts";
import { Key, MODEL, TOKEN, Ultra } from "./google-plan/contract.ts";
import { world } from "./world.ts";

const PLAN = fileURLToPath(new URL("./google-plan", import.meta.url));

it(
	"shows what is left of the plan a Gemini session runs on, and asks for no other Gemini",
	{ skip: BROWSER_SKIP },
	async () => {
		const asked: { url: string | undefined; authorization: string | undefined; agent: string | undefined }[] = [];

		const google = createServer((req, res) => {
			asked.push({ url: req.url, authorization: req.headers.authorization, agent: req.headers["user-agent"] });
			const resetTime = new Date(Date.now() + 12 * 24 * 3_600_000).toISOString();
			res.writeHead(200, { "content-type": "application/json" });
			res.end(JSON.stringify({ remainingPercentage: 62.4, resetTime }));
		});
		await new Promise<void>((done) => google.listen(0, "127.0.0.1", done));
		const address = google.address();
		assert.ok(address && typeof address !== "string");
		const w = await world({ viewport: DESKTOP, plugins: [PLAN] });
		try {
			const { server, browser } = w.page;
			const by = await owner(server, ctx);
			const provider = (kind: typeof Ultra | typeof Key, name: string, workspace = w.pi) =>
				server.host.root(async (own) => {
					const input = { origin: `http://127.0.0.1:${address.port}` };
					const made = await makeThing(
						await own.get(Things, {}),
						kind as typeof Ultra,
						{ workspace, name, input, by: { kind: "person", person: by.person } },
						own,
					);
					return made.thing as ProviderId;
				}, ctx);
			const [ultra, key] = [await provider(Ultra, "My plan"), await provider(Key, "My key")];
			const onPlan = await w.make("Ask Gemini", MODEL.id, ultra);
			const onKey = await w.make("Ask Gemini by key", MODEL.id, key);

			const card = `document.querySelector("[data-overview-float]")`;
			const shows = (text: string) => browser.wait(`${card}?.innerText.includes(${JSON.stringify(text)})`);
			const press = async (text: string) => {
				const button = `[...(${card}?.querySelectorAll("button") ?? [])].find((each) => each.innerText.trim() === ${JSON.stringify(text)})`;
				await browser.wait(`!!(${button})`);
				await browser.evaluate(`(${button}).click()`);
			};
			await w.page.open(`/at/w/${onPlan}?from=pi.coding.app`);
			await shows("Google AI");
			await shows("Antigravity's limits are separate");
			assert.equal(asked.length, 0);
			await press("Allow");
			for (const text of ["Monthly", "62%"]) await shows(text);
			assert.equal(asked.length, 1);
			assert.equal(asked[0]!.url, "/v1alpha:getUsagePerUserQuota");
			assert.equal(asked[0]!.authorization, `Bearer ${TOKEN}`);
			assert.match(asked[0]!.agent ?? "", /^pi\/.* pi-roam$/);
			assert.equal(
				await browser.evaluate(`document.documentElement.outerHTML.includes(${JSON.stringify(TOKEN)})`),
				false,
			);
			if (process.env.SHOTS) await browser.screenshot(`${process.env.SHOTS}/usage-plan.png`);

			const at = { at: { machine: w.machine, folder: w.folder }, provider: "google" as const };
			const usage = async (workspace: WorkspaceId, from: ProviderId, as = by) => {
				const client = await server.client(as, ctx);
				try {
					return await client.root(async (call) => {
						const overview = await call.get(Overview, { workspace });
						const model = { provider: from, model: MODEL.id as ModelId };
						await overview.allowUsage!({ ...at, model, on: true }, call);
						return overview.usage!({ ...at, model }, call);
					}, ctx);
				} finally {
					await client.close(ctx);
				}
			};
			// A key's requests count against no plan: its sign-in is sent nowhere for it, whoever asks.
			assert.equal((await usage(onKey, key)).kind, "unavailable");
			// Nor is a provider the session isn't offered.
			assert.equal((await usage(onPlan, "made-up" as ProviderId)).kind, "unavailable");
			assert.equal(asked.length, 1);
			// Nor are numbers shown that another session read: this plan is one session's alone.
			const ofOne = await provider(Ultra, "My other plan", onPlan);
			assert.equal((await usage(onPlan, ofOne)).kind, "ready");
			assert.equal((await usage(onKey, ofOne)).kind, "unavailable");
			assert.equal(asked.length, 2);
			const viewer = await person(server, { name: "Vic", in: [onPlan], role: "viewer" }, ctx);
			await assert.rejects(usage(onPlan, ultra, viewer));
			await assert.rejects(
				(async () => {
					const client = await server.client(by, ctx);
					await client.root(
						async (call) => (await call.get(Overview, { workspace: onPlan })).usage!(at, call),
						ctx,
					);
				})(),
				/session's model/,
			);

			await w.page.open(`/at/w/${onKey}?from=pi.coding.app`);
			await shows("perf/library-speedups");
			assert.equal(await browser.evaluate(`${card}.innerText.includes("Google AI")`), false);

			// Stopped: gone at once, and nothing is asked for any more.
			await w.page.open(`/at/w/${onPlan}?from=pi.coding.app`);
			await shows("62%");
			await press("Stop asking for the allowance");
			await shows("Antigravity's limits are separate");
			assert.equal(await browser.evaluate(`${card}.innerText.includes("62%")`), false);
			assert.equal(asked.length, 2);
		} finally {
			await w.page.close(ctx);
			google.close();
		}
	},
);
