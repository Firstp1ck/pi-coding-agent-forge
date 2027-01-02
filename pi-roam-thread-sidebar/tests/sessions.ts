// Real sessions for the settling tests: a real server with its session workers and Pi's scripted test model, no page.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Ctx, type EpochMs, BACKGROUND_CONTEXT as context, idOf, type JsonValue, MyMarks, type PiRoamPrincipal, Request, RequestInbox, type SessionId, sessionOf, ThingsList, until, uuidv7, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { InputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, ReadAt, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, owner as machineOwner, type PagePerson, TEST_MODEL_PROVIDER, type TestServer, testModelProvider, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { NeededShelf, Shelf } from "../src/own.ts";
import { MAY_SETTLE, Reopening, Settling } from "../src/settlement.ts";
import { SettlementStore } from "../src/settlement-store.ts";
import { SnoozedShelf, Snoozing } from "../src/snooze.ts";
import { testPluginFrom } from "../../dev/pi-roam/test-fixture.mts";

export const PLUGIN = testPluginFrom(new URL("..", import.meta.url));
/** The Questionnaire plugin, whose tool keeps its session working while it waits for an answer. */
export const QUESTIONNAIRE = testPluginFrom(new URL("../../pi-roam-questionnaire/", import.meta.url));
export const QUESTIONS = { questions: [{ id: "db", prompt: "Which database?", type: "single", options: [{ id: "a", label: "SQLite" }, { id: "b", label: "PostgreSQL" }] }] };
export const WEBHOOK = { kind: "plugin", plugin: "firstpick.thread-sidebar", name: "Webhook" } as unknown as InputAuthor;

export async function kit(more: readonly string[] = []) {
	const folder = await mkdtemp(join(tmpdir(), "thread-sidebar-sessions-"));
	let t: TestServer = await testServer({ plugins: [PLUGIN, ...more, TEST_MODEL_PROVIDER] }, context);
	const owner: PagePerson = await machineOwner(t, context);
	const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => t.host.root(fn, context);
	const clients = new Map<string, Awaited<ReturnType<TestServer["client"]>>>();
	const as = async <T>(who: PagePerson, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => {
		let client = clients.get(who.person);
		if (client === undefined) clients.set(who.person, (client = await t.client(who, context)));
		return client.root(fn, context, { principal: who });
	};
	const by = { kind: "person", person: owner.person } as const;
	const home: WorkspaceId = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		return (await makeWorkspace(things, Project, { workspace: await things.pi({}, ctx), name: "Home", input: { folder: ids.folder(folder) }, by }, ctx)).workspace;
	});
	/** Session `session`'s settlement as the shelves read it; none while it isn't settled. */
	const settlement = (session: SessionId) =>
		asServer(async (ctx) => {
			const { settled } = (await ctx.get(SettlementStore, {})).settlements;
			let after: Parameters<typeof settled.page>[3];
			do {
				const page = await settled.page({}, 200, ctx, after);
				const found = page.items.find((item) => item.session === session);
				if (found !== undefined) return found;
				after = page.next === undefined ? undefined : { after: page.next };
			} while (after !== undefined);
			return undefined;
		});
	const eventually = async (what: string, test: () => Promise<boolean>, ms = 20_000) => {
		const end = Date.now() + ms;
		while (!(await test())) {
			if (Date.now() > end) throw new Error(`never: ${what}`);
			await new Promise((done) => setTimeout(done, 50));
		}
	};
	const mainOf = async (session: SessionId, ctx: Ctx<PiRoamPrincipal>) => {
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [line] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, line!)! });
		return ctx.get(AgentConversation, { session, conversation: (await until(agent.main, (key) => key !== null, within("main", ctx)))! });
	};
	return {
		get t() { return t; },
		owner, home, asServer, as, settlement, eventually, mainOf, folder,
		restart: async () => { clients.clear(); t = await t.restart(context); },
		/** Stops the server and starts it on the same data, without this plugin or with it. */
		restartWith: async (plugin: boolean) => {
			clients.clear();
			await t.stop(context);
			t = await testServer({ plugins: [...(plugin ? [PLUGIN] : []), ...more, TEST_MODEL_PROVIDER], dataDir: t.dataDir }, context);
		},
		close: async () => { await t.close(context); await rm(folder, { recursive: true, force: true }); },
		session: async (script: string[], where: WorkspaceId = home): Promise<SessionId> => {
			const provider = await testModelProvider(t, { workspace: where, by: owner, script, name: `Faux ${uuidv7()}` }, context);
			return asServer(async (ctx) => {
				const things = await ctx.get(Things, {});
				const made = await makeWorkspace(things, SessionWorkspace, { workspace: where, name: "Errands", input: { model: { provider, model: ids.model("faux-1"), thinking: "off" } }, by }, ctx);
				return sessionOf(made.workspace);
			});
		},
		/** The session's newest entries, for a check that a scripted call really ran. */
		entries: (session: SessionId) =>
			as(owner, async (ctx) => {
				const read = withTicks(await mainOf(session, ctx), "read")!;
				const view = (await until(read.view, (now) => now !== null, within("the view", ctx))) as { entries: readonly { kind: string }[] };
				return view.entries as readonly { readonly id: number; readonly kind: string; readonly data?: unknown; readonly model?: readonly { readonly timestamp?: number }[] }[];
			}),
		/** Server code's own input: no browser, no client. */
		control: (session: SessionId, text = "Go.", entry?: { kind: string; data: JsonValue }, requestId: string = uuidv7()) =>
			asServer(async (ctx) => (await ctx.get(SessionControl, { session })).send({ text, author: WEBHOOK, requestId, ...(entry === undefined ? {} : { entry }) }, ctx)),
		idle: (session: SessionId) =>
			eventually(`${session} idle`, async () => (await asServer(async (ctx) => (await ctx.get(SessionControl, { session })).answer({}, ctx))).state === "idle"),
		/** A chat message for the people here, not for the agent. */
		chat: (session: SessionId) =>
			as(owner, async (ctx) =>
				withTicks(await mainOf(session, ctx), "send")!.submit({ parts: ["Looks good."], whenBusy: "steer", to: "people", requestId: uuidv7() }, ctx),
			),
		submit: (session: SessionId, whenBusy: "steer" | "followUp" = "steer") =>
			as(owner, async (ctx) => withTicks(await mainOf(session, ctx), "send")!.submit({ parts: ["Go."], whenBusy, requestId: uuidv7() }, ctx)),
		settle: (session: SessionId, who: PagePerson = owner) =>
			as(who, async (ctx) => {
				const may = withTicks(await ctx.get(Settling, { session }), MAY_SETTLE);
				if (may === undefined) throw new Error("may not settle");
				return may.settle(ctx);
			}),
		snooze: (session: SessionId, ms: number, who: PagePerson = owner) =>
			as(who, async (ctx) => (await ctx.get(Snoozing, { session })).snooze({ until: (Date.now() + ms) as EpochMs }, ctx)),
		/** Where the person's snoozed shelf has the session: `asleep`, `woken`, or nowhere. */
		snoozed: (session: SessionId, who: PagePerson = owner) =>
			as(who, async (ctx) => {
				const shelf = await ctx.get(SnoozedShelf, { screen: "test", workspace: home });
				const { rows, woken } = await until(shelf.page, () => true, within("the shelf", ctx));
				const has = (list: typeof rows) => list.find(({ row }) => sessionOf(row.row as WorkspaceId) === session);
				return has(rows) ? "asleep" : has(woken) ? "woken" : undefined;
			}),
		/** The sessions that wait for an answer of `who`, as their shelf has them, and what Pi says they do. */
		needed: (who: PagePerson = owner, workspace = home) =>
			as(who, async (ctx) => {
				const shelf = await ctx.get(NeededShelf, { screen: "test", workspace });
				const { rows } = await until(shelf.page, () => true, within("the shelf", ctx));
				return rows.map(({ row, attention }) => ({ session: sessionOf(row as WorkspaceId), attention }));
			}),
		/** The newest answer of an active session and how far `who` has read it, as their shelf has them; `read` is missing without a mark. */
		reading: (session: SessionId, who: PagePerson = owner) =>
			as(who, async (ctx) => {
				const shelf = await ctx.get(Shelf, { screen: "test", workspace: home, shelf: "active" });
				const { rows } = await until(shelf.page, () => true, within("the shelf", ctx));
				const row = rows.find(({ row }) => sessionOf(row as WorkspaceId) === session);
				return { answeredAt: row?.summary?.answeredAt as number | undefined, read: row?.marks[ReadAt.name] as number | undefined };
			}),
		/** Reads `session` up to `value`, as Pi's transcript does when an answer shows. */
		read: (session: SessionId, value: number, who: PagePerson = owner) =>
			as(who, async (ctx) => (await ctx.get(MyMarks, {})).set({ workspace: session, row: session, mark: ReadAt.name, value }, ctx)),
		/** A message of `from`'s agent. */
		byAgent: (session: SessionId, from: SessionId) =>
			asServer(async (ctx) => (await ctx.get(SessionControl, { session })).send({ text: "Go.", author: { kind: "agent", session: from, name: "Errands" }, requestId: uuidv7() }, ctx)),
		/** Dismisses what `session` asks `who`. */
		decline: (session: SessionId, who: PagePerson = owner) =>
			as(who, async (ctx) => {
				const { rows } = await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 100 }, ctx);
				const { request } = rows.find(({ conversation }) => conversation?.session === session)!;
				await (await ctx.get(Request, { request })).decline!({}, ctx);
			}),
		wake: (session: SessionId, who: PagePerson = owner) =>
			as(who, async (ctx) => {
				const shelf = await ctx.get(SnoozedShelf, { screen: "test", workspace: home });
				const { rows, woken } = await until(shelf.page, ({ rows, woken }) => rows.length + woken.length > 0, within("the shelf", ctx));
				const { at } = [...rows, ...woken].find(({ row }) => sessionOf(row.row as WorkspaceId) === session)!;
				return (await ctx.get(Snoozing, { session })).wake({ at }, ctx);
			}),
		/** Settle and a server's send `after` ms later (before it, when negative), both through references held already. */
		race: async (session: SessionId, after: number) => {
			let settle = () => {};
			let send = () => {};
			const ready = [new Promise<void>((done) => (settle = done)), new Promise<void>((done) => (send = done))] as const;
			const go = Promise.withResolvers<void>();
			const wait = (ms: number) => (ms <= 0 ? Promise.resolve() : new Promise<void>((done) => setTimeout(done, ms)));
			const settling = as(owner, async (ctx) => {
				const may = withTicks(await ctx.get(Settling, { session }), MAY_SETTLE)!;
				settle();
				await go.promise;
				await wait(-after);
				return may.settle(ctx);
			});
			const sending = asServer(async (ctx) => {
				const control = await ctx.get(SessionControl, { session });
				send();
				await go.promise;
				await wait(after);
				return control.send({ text: "again", author: WEBHOOK, requestId: uuidv7() }, ctx);
			});
			await Promise.all(ready);
			go.resolve();
			return (await Promise.all([settling, sending]))[0];
		},
		reopen: (session: SessionId, revision: number, who: PagePerson = owner) =>
			as(who, async (ctx) => (await ctx.get(Reopening, { session })).reopen({ revision }, ctx)),
		pid: async (session: SessionId) => {
			const state = (await t.workers(context))[session];
			return state !== undefined && "pid" in state ? state.pid : undefined;
		},
	};
}
export type Kit = Awaited<ReturnType<typeof kit>>;
