// The Google AI Ultra plan's monthly allowance on the Usage page's Limits tab: consent first, pace and reset display,
// kept numbers across refusal and restart, and Manage access check. Google and the sign-in are made up.

import assert from "node:assert/strict";
import { createServer } from "node:http";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as ctx, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { DESKTOP, owner, person, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { type Limits, PlanLimits } from "../src/own.ts";
import { Key, TOKEN, Ultra } from "./google-plan/contract.ts";
import { world } from "./world.ts";

const PLAN = fileURLToPath(new URL("./google-plan", import.meta.url));

it("shows the Google AI monthly allowance on the Limits tab, keeps it across refusal and restart, and checks Manage", async () => {
	const asked: { url: string | undefined; authorization: string | undefined; agent: string | undefined }[] = [];
	let status = 200;
	const google = createServer((req, res) => {
		asked.push({ url: req.url, authorization: req.headers.authorization, agent: req.headers["user-agent"] });
		const resetTime = new Date(Date.now() + 12 * 24 * 3_600_000 + 3_600_000).toISOString();
		res.writeHead(status, { "content-type": "application/json" });
		res.end(status === 200 ? JSON.stringify({ remainingPercentage: 62.4, resetTime }) : `{"error":"${TOKEN}"}`);
	});
	await new Promise<void>((done) => google.listen(0, "127.0.0.1", done));
	const address = google.address();
	assert.ok(address && typeof address !== "string");

	const w = await world({ viewport: DESKTOP, fill: async () => {}, plugins: [PLAN] });
	const now = Date.now;
	const started: TestServer[] = [];
	try {
		let server: TestServer = w.page.server;
		const { browser } = w.page;
		const by = await owner(server, ctx);
		const store = await thingsStore(server.host, ctx);
		const makeProvider = (kind: typeof Ultra | typeof Key, name: string) =>
			server.host.root(async (own) => {
				const made = await makeThing(
					await own.get(Things, {}),
					kind as typeof Ultra,
					{
						workspace: store.pi,
						name,
						input: { origin: `http://127.0.0.1:${address.port}` },
						by: { kind: "person", person: by.person },
					},
					own,
				);
				return made.thing as ProviderId;
			}, ctx);
		const ultra = await makeProvider(Ultra, "Google AI Ultra plan");
		const key = await makeProvider(Key, "Gemini API key");

		const view = `document.querySelector("[data-usage]")`;
		const googleSection = `document.querySelector('[data-usage-account="google"]')`;
		const shows = (text: string) => browser.wait(`${view}?.innerText.includes(${JSON.stringify(text)})`);

		await w.page.open("/?app=pi.coding.app&modal=firstpick.usage.page/limits");
		await browser.wait(`${googleSection}?.innerText.includes("Google AI")`);
		await browser.wait(`${googleSection}?.innerText.includes("Antigravity's limits are separate")`);
		assert.equal(asked.length, 0);

		const allowButton = `${googleSection}?.querySelector("[data-usage-limits=off] button")`;
		await browser.wait(`${allowButton} && !${allowButton}.disabled`);
		await browser.evaluate(`${allowButton}.click()`);
		await browser.wait(`${googleSection}?.querySelector('[data-usage-limit="monthly"]')`);
		for (const text of ["Monthly", "62%", "12d"])
			await browser.wait(`${googleSection}?.innerText.includes(${JSON.stringify(text)})`);
		assert.equal(asked.length, 1);
		assert.equal(asked[0]!.url, "/v1alpha:getUsagePerUserQuota");
		assert.equal(asked[0]!.authorization, `Bearer ${TOKEN}`);
		assert.match(asked[0]!.agent ?? "", /^pi\/.* pi-roam$/);
		assert.equal(
			await browser.evaluate(`document.documentElement.outerHTML.includes(${JSON.stringify(TOKEN)})`),
			false,
		);

		// Filtering by Pi Roam keeps Google AI; Antigravity hides it.
		await browser.evaluate(`document.querySelector('[data-usage] [aria-label^="Providers"]').click()`);
		await browser.evaluate(
			`[...document.querySelectorAll("[role=menuitem]")].find((each) => each.innerText.trim() === "Pi Roam").click()`,
		);
		await browser.wait(`${googleSection}?.innerText.includes("62%")`);
		await browser.evaluate(`document.querySelector('[data-usage] [aria-label^="Providers"]').click()`);
		await browser.evaluate(
			`[...document.querySelectorAll("[role=menuitem]")].find((each) => each.innerText.trim() === "Antigravity").click()`,
		);
		await browser.wait(`!${googleSection}`);
		await browser.evaluate(`document.querySelector('[data-usage] [aria-label^="Providers"]').click()`);
		await browser.evaluate(
			`[...document.querySelectorAll("[role=menuitem]")].find((each) => each.innerText.trim() === "All providers").click()`,
		);
		await browser.wait(`${googleSection}?.innerText.includes("62%")`);

		// Refusal keeps the numbers with their age and next-try notice, and respects backoff.
		Date.now = () => now() + 3 * 60_000;
		status = 429;
		await browser.evaluate(`document.querySelector('[data-usage] [aria-label="Refresh"]').click()`);
		await browser.wait(
			`/^As of .+ The limits were refused\\..* Next try .+\\.$/.test(${googleSection}?.querySelector("[data-usage-kept]")?.innerText)`,
		);
		await shows("62%");
		assert.equal(asked.length, 2);
		await browser.evaluate(`document.querySelector('[data-usage] [aria-label="Refresh"]').click()`);
		await new Promise((done) => setTimeout(done, 300));
		assert.equal(asked.length, 2);

		// Access check: non-plan returns none, viewer and outsider get forbidden even while cached.
		const callAs = async (as: PiRoamPrincipal, provider: ProviderId, on?: boolean): Promise<Limits | string> => {
			const client = await server.client(as, ctx);
			try {
				return await client.root(async (own) => {
					const plans = await own.get(PlanLimits, {});
					if (on !== undefined) await plans.allow!({ provider, on }, own);
					return plans.limits!({ provider, fresh: false }, own);
				}, ctx);
			} catch (error) {
				return (error as { code?: string }).code ?? "error";
			} finally {
				await client.close(ctx);
			}
		};
		assert.deepEqual(await callAs(by, key), { kind: "none" });
		const viewer = await person(server, { name: "Vic", in: [store.pi], role: "viewer" }, ctx);
		const outsider = await person(server, { name: "Out" }, ctx);
		assert.equal(await callAs(viewer, ultra), "forbidden");
		assert.equal(await callAs(viewer, ultra, true), "forbidden");
		assert.equal(await callAs(outsider, ultra), "forbidden");
		assert.equal(asked.length, 2);

		// Restart keeps both the numbers and the refusal backoff; Stop deletes them.
		server = await server.restart(ctx);
		started.push(server);
		const kept = await callAs(by, ultra);
		assert.ok(
			typeof kept === "object" && kept.kind === "ready" && kept.failed === "refused" && kept.next !== undefined,
		);
		assert.equal(asked.length, 2);

		assert.deepEqual(await callAs(by, ultra, false), { kind: "off" });
		server = await server.restart(ctx);
		started.push(server);
		const afterStop = await callAs(by, ultra, true);
		assert.ok(typeof afterStop === "object" && afterStop.kind === "unavailable");
		assert.equal(asked.length, 3);
	} finally {
		Date.now = now;
		for (const each of started.reverse()) await each.close(ctx);
		await w.close();
		google.close();
	}
});
