// Settling on a real server with real session workers and Pi's scripted test model, no page open: which inputs reopen a
// session, what refuses to be settled, who may, and that no order, crash or restart leaves new work under Settled.

import assert from "node:assert/strict";
import { cp, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { type KindName, BACKGROUND_CONTEXT as context, type SessionId, Workspace } from "@earendil-works/pi-roam/v1";
import { inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { callAnswer, person } from "@earendil-works/pi-roam/v1/testing";
import { SettlementStore } from "../src/settlement-store.ts";
import { type Kit, kit } from "./sessions.ts";

const MODULES = join(import.meta.dirname, "../node_modules");
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Why Settle was refused, by its message's key; `settled` when it wasn't. */
const outcome = (settling: Promise<unknown>) =>
	settling.then(
		() => "settled",
		(error: Error) => /not settled: (\w+)/.exec(error.message)?.[1] ?? `another failure: ${error.message}`,
	);

let k: Kit;

describe("settling", () => {
	let approvals: string;
	before(async () => {
		// Pi's own example of a gate that parks a call until someone approves it, as a plugin in a folder of its own.
		approvals = await mkdtemp(join(tmpdir(), "thread-sidebar-approvals-"));
		await cp(join(MODULES, "@earendil-works/pi-roam/docs/recipes/rc-approvals"), approvals, { recursive: true });
		await rm(join(approvals, "test"), { recursive: true, force: true });
		await symlink(MODULES, join(approvals, "node_modules"));
		k = await kit([approvals]);
	});
	after(async () => {
		await k?.close();
		await rm(approvals, { recursive: true, force: true });
	});

	/** A session with one answered input, settled. */
	async function settled(): Promise<SessionId> {
		const session = await k.session(["Done."]);
		await k.control(session);
		await k.idle(session);
		await k.settle(session);
		assert.notEqual(await k.settlement(session), undefined);
		return session;
	}
	const reopened = (session: SessionId) =>
		k.eventually("reopened by the input", async () => (await k.settlement(session)) === undefined);

	it("ends with server code's input, a custom kind's and a person's", async () => {
		const byServer = await settled();
		await k.control(byServer);
		await reopened(byServer);
		const custom = await settled();
		await k.control(custom, "news", { kind: "firstpick.thread-sidebar.news", data: { n: 1 } });
		await reopened(custom);
		const byPerson = await settled();
		await k.submit(byPerson);
		await reopened(byPerson);
	});

	it("stays through a retried send, a refused one and a chat message to people", async () => {
		const session = await k.session(["Done."]);
		await k.control(session, "Go.", undefined, "same");
		await k.idle(session);
		await k.settle(session);
		const was = await k.settlement(session);
		await k.control(session, "Go.", undefined, "same");
		await assert.rejects(k.control(session, ""));
		await k.chat(session);
		await pause(1_500);
		assert.deepEqual(await k.settlement(session), was);
	});

	it("is once: a second Settle keeps the first one's time, a Reopen names the settlement it means", async () => {
		const session = await settled();
		const first = (await k.settlement(session))!;
		await k.settle(session);
		assert.deepEqual(await k.settlement(session), first);
		await k.reopen(session, first.revision);
		assert.equal(await k.settlement(session), undefined);
		await k.settle(session);
		const second = (await k.settlement(session))!;
		assert.ok(second.revision > first.revision);
		await k.reopen(session, first.revision);
		assert.deepEqual(await k.settlement(session), second, "a late click on the first leaves the second");
	});

	it("outlasts a server restart, whose replay of old inputs is no new one", async () => {
		const session = await settled();
		const was = await k.settlement(session);
		await k.restart();
		await k.idle(session);
		await pause(1_000);
		assert.deepEqual(await k.settlement(session), was);
		await k.control(session);
		await reopened(session);
	});

	it("ends for an input whose worker was killed before telling, with whatever starts the worker next", async () => {
		const lost: SessionId[] = [];
		for (let n = 0; n < 4; n++) {
			const session = await settled();
			await k.control(session);
			process.kill((await k.pid(session))!, "SIGKILL");
			await pause(1_000);
			if ((await k.settlement(session)) !== undefined) lost.push(session);
		}
		assert.ok(lost.length > 1, "the kill came first");
		await k.idle(lost[0]!);
		await reopened(lost[0]!);
		// Pi starts what has work left after a restart: nobody asks for these.
		await k.restart();
		for (const session of lost.slice(1)) await reopened(session);
	});

	it("ends for an input that came while the plugin was off, once it is back, and stays without one", async () => {
		const [used, left] = [await settled(), await settled()];
		await k.restartWith(false);
		await k.control(used);
		await k.idle(used);
		await k.restartWith(true);
		await reopened(used);
		assert.notEqual(await k.settlement(left), undefined);
	});

	it("goes by the session's order, not by when the reports arrive", async () => {
		const session = await k.session(["Done."]);
		await k.asServer(async (ctx) => {
			const store = await ctx.get(SettlementStore, {});
			const isSettled = async () => (await k.settlement(session)) !== undefined;
			await store.report({ session, input: 20, read: 22, message: 0 }, ctx);
			assert.equal(await store.settle({ session, through: 19 }, ctx), false, "an input came since the look");
			assert.equal(await isSettled(), false);
			assert.equal(await store.settle({ session, through: 24 }, ctx), true);
			for (const late of [{ input: 20, read: 22 }, { input: 23, read: 23 }, { input: 0, read: 40 }]) {
				await store.report({ session, ...late, message: 0 }, ctx);
				assert.equal(await isSettled(), true, `${JSON.stringify(late)} says nothing new`);
			}
			await store.report({ session, input: 41, read: 41, message: 0 }, ctx);
			assert.equal(await isSettled(), false);
		});
	});

	it("never stands over a later input, however the two race", async () => {
		const seen = new Set<string>();
		for (let n = 0; n < 40; n++) {
			const session = await k.session(["Done."]);
			await k.control(session);
			await k.idle(session);
			const answer = await outcome(k.race(session, (n % 10) - 3));
			await k.idle(session);
			await pause(150);
			const now = await k.settlement(session);
			seen.add(answer);
			if (now === undefined) continue;
			// Settled still: only right when it was settled after the last input came, by the clock both were written with.
			const inputs = (await k.entries(session)).filter((entry) => inputAuthor(entry) !== undefined);
			const last = inputs.at(-1)!.model!.at(-1)!.timestamp!;
			assert.ok(last <= now.settledAt, `settled ${last - now.settledAt} ms before its last input`);
			assert.equal(answer, "settled");
		}
		assert.ok(seen.size > 1, `they did race: ${[...seen]}`);
	});

	it("is refused while a run, a queued input, a subagent or a parked call is under way, and while a question is open", async () => {
		const running = await k.session([callAnswer("bash", { command: "sleep 4" }), "Done."]);
		await k.submit(running);
		await pause(800);
		assert.equal(await outcome(k.settle(running)), "stillWorking");
		await k.submit(running, "followUp");
		assert.equal(await outcome(k.settle(running)), "stillWorking");
		await k.idle(running);
		assert.equal(await outcome(k.settle(running)), "settled");

		// Every conversation reads the script from its start: the main one spawns, the subagent (which may not) sleeps.
		const code =
			'try { return await tools.pi__subagents__tools__spawn({ name: "helper", task: "wait" }) } catch { return await tools.bash({ command: "sleep 5" }) }';
		const helped = await k.session([callAnswer("codemode", { code }), "Done."]);
		await k.submit(helped);
		await pause(2_000);
		assert.equal((await k.entries(helped)).at(-1)?.kind, "pi.assistant", "the main conversation answered");
		assert.equal(await outcome(k.settle(helped)), "stillWorking");

		const ask = 'return await tools.pi__things__workspace__ask({ question: "Which one?" })';
		const asking = await k.session([callAnswer("codemode", { code: ask }), "I asked."]);
		await k.submit(asking);
		await k.idle(asking);
		assert.equal(await outcome(k.settle(asking)), "waitsForAnswer");

		await k.asServer(async (ctx) => {
			const by = { kind: "person", person: k.owner.person } as const;
			const rules = { kind: "acme.approvals.rules" as KindName, name: "Rules", input: { rules: "otherwise ask\n" } };
			await (await ctx.get(Things, {})).make({ workspace: k.home, ...rules, by }, ctx);
		});
		const parked = await k.session([callAnswer("bash", { command: "echo hi" }), "Done."]);
		await k.submit(parked);
		await pause(2_000);
		assert.equal(await outcome(k.settle(parked)), "stillWorking");
	});

	it("is an Editor's, not a Participant's, a Viewer's or a stranger's; so is reopening", async () => {
		const session = await k.session(["Done."]);
		const made = (name: string, role?: "viewer" | "participant" | "editor") =>
			person(k.t, { name, ...(role === undefined ? {} : { in: [k.home], role }) }, context);
		const others = [await made("Vera", "viewer"), await made("Paul", "participant"), await made("Stan")];
		for (const other of others) await assert.rejects(k.settle(session, other));
		await k.settle(session, await made("Edi", "editor"));
		const { revision } = (await k.settlement(session))!;
		for (const other of others) await assert.rejects(k.reopen(session, revision, other));
		assert.notEqual(await k.settlement(session), undefined);
	});

	it("is forgotten with a deleted session", async () => {
		const session = await settled();
		await k.as(k.owner, async (ctx) =>
			(await ctx.get(Workspace, { workspace: k.home })).removeWorkspace!({ workspace: session }, ctx),
		);
		await k.eventually("its settlement gone", async () => (await k.settlement(session)) === undefined);
	});
});
