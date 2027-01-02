// What the rail costs in a very long session: the first read of its history, and scrolling beside 500 lines.
// DEVELOPMENT.md has the command and the last numbers. Nothing here fails on a number: they vary with the machine.

import { BACKGROUND_CONTEXT as ctx, until } from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, owner, TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { Prompts } from "../src/own.ts";
import { pause, RAIL, SCROLLER, wheel } from "./hands.ts";
import { answered, said, step } from "./history.ts";
import { PLUGIN, world } from "./world.ts";

setTimeout(() => {
	console.error("measure: not done after 5 minutes");
	process.exit(1);
}, 5 * 60_000).unref();

/** 500 prompts in 5,000 entries, each tool result 10 KB. */
const HISTORY = Array.from({ length: 500 }, (_, at) => [
	said(`Prompt ${at + 1}: why does the nightly import lose rows?`),
	...Array.from({ length: 4 }, () => step("I'll look.", 10 * 1024)).flat(),
	answered(`Answer ${at + 1}. ${"It reads the file twice. ".repeat(20)}`),
]).flat();

const server = await testServer({ plugins: [PLUGIN, TEST_MODEL_PROVIDER] }, ctx);
const me = await owner(server, ctx);
const h = await testHarness(server, { plugins: [PLUGIN] }, ctx);
const { durable } = await h.harness(ctx);
await durable.commit(async (tx) => {
	for (const entry of HISTORY) await tx.appendEntry(conversationId(ROOT_MAIN), entry);
}, ctx);
for (let round = 1; round <= 5; round++) {
	// A worker that has read nothing yet, as after its idle stop.
	await h.restart(ctx);
	await h.harness(ctx);
	const started = performance.now();
	const count = await h.host.root(
		async (own) => (await until((await own.get(Prompts, { session: h.session, conversation: ROOT_MAIN })).prompts!, (now) => now !== undefined, own))!.length,
		ctx,
		{ principal: me },
	);
	console.log(`first read ${round}: ${count} prompts of ${HISTORY.length} entries in ${Math.round(performance.now() - started)} ms`);
}
await h.close(ctx);
await server.close(ctx);

for (const rail of [false, undefined] as const) {
	const w = await world({ viewport: DESKTOP, ...(rail === false ? { rail } : {}) });
	const { browser } = w;
	try {
		await w.seed(HISTORY);
		await w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
		await browser.wait(`document.querySelector("${SCROLLER} [data-row-key]") !== null`);
		if (rail === undefined) await browser.wait(`document.querySelectorAll("${RAIL} a").length === 500`);
		await pause(1500);
		// The reader leaves the end first: until then the list goes back to it.
		await wheel(browser, -400);
		const spent = async () => {
			const { metrics } = (await browser.call("Performance.getMetrics")) as { metrics: { name: string; value: number }[] };
			return Object.fromEntries(metrics.map(({ name, value }) => [name, value]));
		};
		await browser.call("Performance.enable");
		const before = await spent();
		const frames = await browser.evaluate<number[]>(`new Promise((done) => {
			const list = document.querySelector("${SCROLLER}");
			const times = [];
			let last = performance.now();
			const next = (now) => {
				times.push(now - last);
				last = now;
				// Up 40 pixels a frame for 300 frames.
				list.scrollTop -= 40;
				if (times.length < 300) requestAnimationFrame(next);
				else done(times.slice(1));
			};
			requestAnimationFrame(next);
		})`);
		const after = await spent();
		const moved = await browser.evaluate<string>(`document.querySelectorAll("${SCROLLER} [data-row-key]").length + " rows drawn, current line " + document.querySelector("${RAIL} [aria-current]")?.getAttribute("aria-label").split(":")[0]`);
		const ms = (name: string) => (((after[name]! - before[name]!) * 1000) / 300).toFixed(2);
		const sorted = frames.toSorted((a, b) => a - b);
		console.log(
			`scrolling ${rail === false ? "without" : "with"} the rail: per frame ${ms("ScriptDuration")} ms script, ${ms("LayoutDuration")} ms layout, ` +
				`${ms("RecalcStyleDuration")} ms style, ${ms("TaskDuration")} ms in all; frames: median ${sorted[150]!.toFixed(1)} ms, 99% ${sorted[295]!.toFixed(1)} ms; ${moved}`,
		);
	} finally {
		await w.page.close(ctx);
	}
}
process.exit(0);
