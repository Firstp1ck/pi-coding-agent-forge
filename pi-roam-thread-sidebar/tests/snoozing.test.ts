// Snoozing on a real server with real session workers and Pi's scripted test model, no page open: what ends a snooze,
// what doesn't, and whose it is.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer, person, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SettlementStore } from "../src/settlement-store.ts";
import { SnoozedShelf } from "../src/snooze.ts";
import { type Kit, kit } from "./sessions.ts";

const HOUR = 3_600_000;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

let k: Kit;

describe("snoozing", () => {
	before(async () => {
		k = await kit();
	});
	after(async () => k?.close());

	const is = (session: SessionId, what: "asleep" | "woken" | undefined, ms?: number) =>
		k.eventually(`${what}`, async () => (await k.snoozed(session)) === what, ms);

	async function asleep(script = ["Done."]): Promise<SessionId> {
		const session = await k.session(script);
		await k.control(session);
		await k.idle(session);
		await k.snooze(session, HOUR);
		await is(session, "asleep");
		return session;
	}

	it("ends with a message, also one sent right after it, and not with those before it", async () => {
		const session = await k.session(["Done.", "Again."]);
		await k.control(session);
		// Straight after a message: that one was there already.
		await k.snooze(session, HOUR);
		await k.idle(session);
		await pause(1_000);
		assert.equal(await k.snoozed(session), "asleep");
		await k.control(session);
		await is(session, undefined);
		const byPerson = await asleep();
		await k.submit(byPerson);
		await is(byPerson, undefined);
	});

	it("lasts while a running session goes on, through a message that waited already", async () => {
		const session = await k.session([callAnswer("bash", { command: "sleep 2" }), "First.", "Second."]);
		await k.control(session);
		await k.submit(session, "followUp");
		await k.snooze(session, HOUR);
		await k.idle(session);
		await pause(1_000);
		assert.ok((await k.entries(session)).length > 4, "both messages ran");
		assert.equal(await k.snoozed(session), "asleep");
	});

	it("is over at its time and stays marked until the person woke it", async () => {
		const session = await asleep();
		await k.snooze(session, 1_500);
		await is(session, "asleep");
		await is(session, "woken", 5_000);
		await k.wake(session);
		await is(session, undefined);
	});

	it("is over for a failure at once and for good: the shelf never takes the session away again", async () => {
		const store = await thingsStore(k.t.host, context);
		for (let round = 0; round < 5; round++) {
			const session = await asleep();
			const row = session as unknown as WorkspaceId;
			const seen = await k.as(k.owner, async (ctx) => {
				const shelf = await ctx.get(SnoozedShelf, { screen: `failing-${round}`, workspace: k.home });
				const states: string[] = [];
				const has = (list: readonly { readonly row: { readonly row: string } }[]) => list.some((each) => each.row.row === row);
				const watch = await shelf.page.watch(ctx);
				watch.start(async (call) => {
					if (call.kind === "value") states.push(has(call.value.rows) ? "asleep" : has(call.value.woken) ? "woken" : "nowhere");
				});
				const [facts] = await k.asServer(async (own) => (await own.get(Things, {})).factsOf({ rows: [row] }, own));
				await store.setFacts({ ...facts!, row, kind: SessionWorkspace.name, attention: "failed" }, context);
				await k.eventually("woken", async () => states.includes("woken"));
				await pause(200);
				await watch.stop();
				return states;
			});
			assert.deepEqual(seen.slice(seen.indexOf("woken")).filter((state) => state !== "woken"), [], `${seen}`);
		}
	});

	it("is over while a question asked since is open, not for one that was open already", async () => {
		const ask = 'await tools.bash({ command: "sleep 2" }); return await tools.pi__things__workspace__ask({ question: "Which one?" })';
		const session = await k.session([callAnswer("codemode", { code: ask }), "I asked."]);
		await k.control(session);
		await k.snooze(session, HOUR);
		await is(session, "asleep");
		await is(session, "woken");
		await k.idle(session);
		await k.snooze(session, HOUR);
		await is(session, "asleep");
		await pause(500);
		assert.equal(await k.snoozed(session), "asleep");
	});

	it("is over for what the session asks at a place above it", async () => {
		const ask =
			`await tools.bash({ command: "sleep 2" }); return await tools.pi__things__workspace__ask_elevation({ workspace: ${JSON.stringify(k.home)}, why: "To file it." })`;
		const session = await k.session([callAnswer("codemode", { code: ask }), "I asked."]);
		await k.control(session);
		await k.snooze(session, HOUR);
		await is(session, "asleep");
		await is(session, "woken");
	});

	it("ends for a message that came while the plugin was off, once it is back, and lasts without one", async () => {
		const [used, left] = [await asleep(), await asleep()];
		await k.restartWith(false);
		await k.control(used);
		await k.idle(used);
		await k.restartWith(true);
		await is(used, undefined);
		assert.equal(await k.snoozed(left), "asleep");
	});

	it("says so where the session was settled meanwhile", async () => {
		const session = await asleep();
		await k.settle(session);
		await assert.rejects(k.snooze(session, HOUR), /not snoozed: settled/);
	});

	it("ends with a reported message, not with another input", async () => {
		const session = await asleep();
		await k.asServer(async (ctx) => {
			const store = await ctx.get(SettlementStore, {});
			const known = await store.known({ session }, ctx);
			await store.report({ session, input: known + 1, read: known + 1, message: 0 }, ctx);
			assert.equal(await k.snoozed(session), "asleep", "an input of its own agents");
			await store.report({ session, input: known + 2, read: known + 2, message: known + 2 }, ctx);
		});
		await is(session, undefined);
	});

	it("refuses a time that has passed", async () => {
		const session = await k.session(["Done."]);
		await assert.rejects(k.snooze(session, -1), /past/);
	});

	it("goes when the session is settled, and doesn't come back with it", async () => {
		const session = await asleep();
		await k.settle(session);
		await is(session, undefined);
		await k.reopen(session, (await k.settlement(session))!.revision);
		await pause(300);
		assert.equal(await k.snoozed(session), undefined);
	});

	it("is one person's own, a Viewer's too, and nobody's without a role", async () => {
		const session = await k.session(["Done."]);
		await k.control(session);
		await k.idle(session);
		const ada = await person(k.t, { name: "Ada", in: [k.home], role: "viewer" }, context);
		await k.snooze(session, HOUR, ada);
		await k.eventually("asleep for Ada", async () => (await k.snoozed(session, ada)) === "asleep");
		assert.equal(await k.snoozed(session), undefined);
		const eve = await person(k.t, { name: "Eve", in: [], role: "viewer" }, context);
		await assert.rejects(k.snooze(session, HOUR, eve));
	});

	it("outlasts a restart", async () => {
		const session = await asleep();
		await k.restart();
		await is(session, "asleep");
		await k.control(session);
		await is(session, undefined);
	});
});
