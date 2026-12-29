// The shelves on a real server, over made-up sessions: parted before they are paged, and never more than their reader
// may see. No model and no page.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	type Ctx,
	type EpochMs,
	BACKGROUND_CONTEXT as context,
	SelectionList,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	until,
	type Watchable,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, type PagePerson, person, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { Every, SettledOne, SettledShelf, Shelf } from "../src/own.ts";
import { SettlementStore } from "../src/settlement-store.ts";
import { type Kit, kit } from "./sessions.ts";

const BY = { kind: "manual" } as const;

describe("the shelves", () => {
	let k: Kit;
	let store: Awaited<ReturnType<typeof thingsStore>>;
	let pi: WorkspaceId, shop: WorkspaceId, docs: WorkspaceId, hidden: WorkspaceId;
	const at = new Map<string, SessionId>();
	const settledNames = new Set<string>();

	async function make(name: string, where: WorkspaceId, minutes: number, more: { settled?: boolean; pin?: boolean; working?: boolean } = {}) {
		const row = await store.makeWorkspace({ kind: SessionWorkspace.name, workspace: where, name, input: { model: null }, by: BY }, context);
		at.set(name, sessionOf(row));
		const answeredAt = (Date.now() - minutes * 60_000) as EpochMs;
		const summary = { run: more.working ? "busy" : "idle", busy: 0, answeredAt, main: ROOT_MAIN };
		await store.setFacts({ row, kind: SessionWorkspace.name, touchedAt: answeredAt, attention: more.working ? "working" : "none", summary }, context);
		if (more.pin) await store.setMark({ person: k.owner.person, workspace: row, row, mark: "pi.coding.pinned", value: true }, context);
		if (more.settled) await settle(name);
	}
	async function settle(name: string) {
		settledNames.add(name);
		assert.ok(await k.asServer(async (ctx) => (await ctx.get(SettlementStore, {})).settle({ session: at.get(name)!, through: 1 }, ctx)));
	}
	const archive = (name: string, archived: boolean) =>
		k.as(k.owner, async (ctx) =>
			(await ctx.get(Workspace, { workspace: docs })).archiveWorkspace!({ workspace: at.get(name)!, archived }, ctx),
		);

	let screens = 0;
	type Read = { readonly names: string[]; readonly count: number; readonly counted: boolean; readonly moreAfter: boolean };
	const nameOf = (session: SessionId) => [...at].find(([, id]) => id === session)![0];
	/** Opens a shelf as `who` sees it, on a screen of its own, and hands `use` a reader of its settled-down page. */
	const open = <T>(
		who: PagePerson,
		shelf: "active" | "working" | "settled",
		workspace: WorkspaceId,
		use: (page: () => Promise<Read>, more: () => Promise<unknown>) => Promise<T>,
	) =>
		k.as(who, async (ctx) => {
			const at = { screen: `test-${screens++}`, workspace };
			const ref = shelf === "settled" ? await ctx.get(SettledShelf, at) : await ctx.get(Shelf, { ...at, shelf });
			// Settled says nothing until it knows everything.
			const settledDown = ({ counted }: { counted: boolean }) => shelf !== "settled" || counted;
			const read = async (): Promise<Read> => {
				let last = "";
				// It reads on by itself up to its budget: what it shows once it stands still.
				for (let same = 0; same < 6; ) {
					const now = JSON.stringify(await until(ref.page as Watchable<{ rows: unknown[]; counted: boolean }>, settledDown, ctx));
					same = now === last ? same + 1 : 0;
					last = now;
					await new Promise((done) => setTimeout(done, 15));
				}
				const { rows, ...page } = JSON.parse(last) as Omit<Read, "names"> & { rows: { name?: string; session?: SessionId }[] };
				return { ...page, names: rows.map(({ name, session }) => name ?? nameOf(session!)) };
			};
			return use(read, () => ref.more(ctx));
		});
	/** Every page of a shelf: its names at the end, and how many showed after each page. */
	const pagesOf = (who: PagePerson, shelf: "active" | "working" | "settled", workspace = pi) =>
		open(who, shelf, workspace, async (page, more) => {
			const sizes: number[] = [];
			for (;;) {
				const now = await page();
				sizes.push(now.names.length);
				if (!now.moreAfter) return { ...now, sizes };
				await more();
			}
		});
	/** The lists of Pi's that are open for the settled shelf. */
	const listsOpen = () => k.t.host.references(SelectionList).value.filter(({ params }) => params.selection === Every.name);

	before(async () => {
		k = await kit();
		store = await thingsStore(k.t.host, context);
		pi = store.pi;
		const project = (name: string) =>
			store.makeWorkspace({ kind: Project.name, workspace: pi, name, input: { folder: ids.folder(k.folder) }, by: BY }, context);
		[shop, docs, hidden] = [await project("shop"), await project("docs"), await project("hidden")];
		// The newest are settled, more than two pages of Pi's own list: parted after paging, those would show nothing.
		for (let n = 0; n < 130; n++) await make(`settled ${n}`, n % 3 === 0 ? docs : shop, n, { settled: true });
		for (let n = 0; n < 70; n++) await make(`active ${n}`, n % 3 === 0 ? docs : shop, 200 + n);
		for (let n = 0; n < 5; n++) await make(`working ${n}`, shop, 500 + n, { working: true });
		await make("pinned", docs, 9000, { pin: true });
		await make("pinned settled", docs, 1, { pin: true, settled: true });
		await make("hidden active", hidden, 1);
		await make("hidden settled", hidden, 1, { settled: true });
		await k.as(k.owner, async (ctx) => (await ctx.get(Workspace, { workspace: hidden })).setPrivate!({ private: true }, ctx));
	});
	after(() => k?.close());

	it("hold every session once, on full pages, settled ones newest first and pins elsewhere on top", async () => {
		const active = await pagesOf(k.owner, "active");
		const working = await pagesOf(k.owner, "working");
		const settled = await pagesOf(k.owner, "settled");
		assert.deepEqual(active.sizes, [50, 72]);
		assert.deepEqual(settled.sizes, [10, 35, 60, 85, 110, 132]);
		assert.deepEqual([settled.count, settled.counted], [132, true]);
		assert.equal(active.names[0], "pinned");
		assert.deepEqual(settled.names.slice(0, 3), ["hidden settled", "pinned settled", "settled 129"]);
		assert.deepEqual([...settled.names].sort(), [...settledNames].sort());
		assert.deepEqual([...active.names, ...working.names, ...settled.names].sort(), [...at.keys()].sort());
	});

	it("give a Viewer of one project that project's, and refuse anywhere else: no rows and no count", async () => {
		const viewer = await person(k.t, { name: "Vera", in: [docs], role: "viewer" }, context);
		const stranger = await person(k.t, { name: "Stan" }, context);
		const settled = await pagesOf(viewer, "settled", docs);
		assert.deepEqual([settled.names.length, settled.count], [45, 45]);
		const active = await pagesOf(viewer, "active", docs);
		assert.equal(active.names.length, 25);
		assert.equal(active.names.at(-1), "pinned", "another person's pin doesn't order this list");
		for (const [who, where] of [[viewer, shop], [viewer, pi], [stranger, docs]] as const)
			await assert.rejects(pagesOf(who, "settled", where), { code: "forbidden" });
	});

	it("say nothing of a private project, in rows or counts, and drop one made private while they show", async () => {
		const reader = await person(k.t, { name: "Rita", in: [pi], role: "viewer" }, context);
		const settled = await pagesOf(reader, "settled");
		assert.deepEqual([settled.names.length, settled.count], [131, 131]);
		const others = [...(await pagesOf(reader, "active")).names, ...(await pagesOf(reader, "working")).names];
		assert.equal([...settled.names, ...others].filter((name) => name.startsWith("hidden")).length, 0);
		assert.equal(settled.names.length + others.length, at.size - 2);
		await k.as(reader, async (ctx) => {
			const shelf = await ctx.get(SettledShelf, { screen: "private", workspace: pi });
			await until(shelf.page, ({ count, counted }) => counted && count === 131, ctx);
			const setPrivate = (value: boolean) =>
				k.as(k.owner, async (own) => (await own.get(Workspace, { workspace: docs })).setPrivate!({ private: value }, own));
			await setPrivate(true);
			await until(shelf.page, ({ rows, count, counted }) => counted && count === 86 && rows.every(({ session }) => !nameOf(session).startsWith("pinned")), ctx);
			await setPrivate(false);
		});
	});

	it("follow a settle, a reopen and an archive while they show, and end with their reader's role", async () => {
		const guest = await person(k.t, { name: "Gus", in: [docs], role: "viewer" }, context);
		await k.as(guest, async (ctx) => {
			const settled = await ctx.get(SettledShelf, { screen: "live", workspace: docs });
			const active = await ctx.get(Shelf, { screen: "live", workspace: docs, shelf: "active" });
			const one = await ctx.get(SettledOne, { workspace: docs, session: at.get("active 0")! });
			const has = ({ rows }: (typeof active.page)["value"]) => rows.some((row) => row.name === "active 0");
			const hasNot = (page: (typeof active.page)["value"]) => page.counted && !has(page);
			const isSettled = ({ rows }: (typeof settled.page)["value"]) => rows.some(({ session }) => session === at.get("active 0"));
			const isNot = (page: (typeof settled.page)["value"]) => page.rows.length > 0 && !isSettled(page);
			await until(active.page, has, ctx);
			assert.equal(one.settlement.value, null);
			await settle("active 0");
			await until(settled.page, isSettled, ctx);
			await until(one.settlement, (value) => value !== null, ctx);
			await until(active.page, hasNot, ctx);
			await archive("active 0", true);
			await until(settled.page, isNot, ctx);
			await archive("active 0", false);
			await until(settled.page, isSettled, ctx);
			assert.ok(!(await pagesOf(guest, "active", docs)).names.includes("active 0"), "restored to where it was");
			const session = at.get("active 0")!;
			await k.reopen(session, (await k.settlement(session))!.revision);
			settledNames.delete("active 0");
			await until(active.page, has, ctx);
			await until(settled.page, isNot, ctx);
			await store.setRole({ workspace: docs, party: { kind: "person", person: guest.person }, role: "none", source: BY, by: BY }, context);
			await until(settled.state, ({ kind }) => kind !== "live", ctx);
			await until(one.state, ({ kind }) => kind !== "live", ctx);
			await until(active.state, ({ kind }) => kind !== "live", ctx);
			await assert.rejects(settled.more(ctx));
		});
	});

	it("open Pi's whole list for the settled shelf alone, and let go of it with its last reader", async () => {
		await open(k.owner, "active", pi, async (active) => {
			await active();
			await k.as(k.owner, async (ctx) => void (await ctx.get(SettledOne, { workspace: pi, session: at.get("settled 0")! })));
			assert.equal(listsOpen().length, 0, "not for the active sessions, nor for one settled one");
			await open(k.owner, "settled", pi, async (settled) => {
				await settled();
				assert.equal(listsOpen().length, 1);
			});
			await k.eventually("Pi's list let go of", async () => listsOpen().length === 0, 2_000);
			assert.equal(k.t.host.references(SettledShelf).value.length, 0);
		});
	});

	it("read Pi's list for the active ones no further than their budget, and say that more may follow", async () => {
		const quiet = await store.makeWorkspace(
			{ kind: Project.name, workspace: pi, name: "quiet", input: { folder: ids.folder(k.folder) }, by: BY },
			context,
		);
		await make("quiet active", quiet, 9_999);
		for (let n = 0; n < 260; n++) await make(`quiet settled ${n}`, quiet, n, { settled: true });
		await open(k.owner, "active", quiet, async (page, more) => {
			const first = await page();
			assert.deepEqual([first.names, first.counted, first.moreAfter], [[], false, true], "200 settled ones came first");
			await more();
			const last = await page();
			assert.deepEqual([last.names, last.counted, last.moreAfter], [["quiet active"], true, false]);
		});
	});

	it("tell of the open session alone whether it is settled, to whoever is present in it and under the place", async () => {
		const reader = await person(k.t, { name: "Rolf", in: [docs], role: "viewer" }, context);
		const one = (who: PagePerson, name: string, workspace: WorkspaceId) =>
			k.as(who, async (ctx) => (await ctx.get(SettledOne, { workspace, session: at.get(name)! })).settlement.value);
		// The last on the shelf, far beyond what a folded one looks at.
		assert.equal((await one(reader, "settled 0", docs))?.session, at.get("settled 0"));
		assert.equal(await one(reader, "active 3", docs), null);
		await assert.rejects(one(reader, "settled 1", shop), { code: "forbidden" });
		await assert.rejects(one(reader, "settled 1", docs), { code: "forbidden" });
		await assert.rejects(one(k.owner, "settled 1", docs), { code: "forbidden" }, "another project's");
	});
});

describe("the settled shelf among many sessions", () => {
	const MANY = 2_000;
	let k: Kit;
	let store: Awaited<ReturnType<typeof thingsStore>>;
	before(async () => {
		k = await kit();
		store = await thingsStore(k.t.host, context);
		for (let n = 0; n < MANY; n++) {
			const row = await store.makeWorkspace(
				{ kind: SessionWorkspace.name, workspace: k.home, name: `session ${n}`, input: { model: null }, by: BY },
				context,
			);
			if (n % 100 !== 0) continue;
			await k.asServer(async (ctx) => (await ctx.get(SettlementStore, {})).settle({ session: sessionOf(row), through: 1 }, ctx));
		}
	});
	after(() => k?.close());

	/** Pi's own list as the shelf of `screen` reads it, held beside the shelf: the same object, so its window shows. */
	const windowOf = (screen: string, ctx: Ctx<PiRoamPrincipal>) =>
		ctx.get(SelectionList, { screen: `firstpick.thread-sidebar.shelf:settled:${screen}`, selection: Every.name, workspace: k.home });

	it("says one thing while it reads, then everything at once", async () => {
		const told = await k.as(k.owner, async (ctx) => {
			const shelf = await ctx.get(SettledShelf, { screen: "whole", workspace: k.home });
			const pages: string[] = [];
			const watch = await shelf.page.watch(ctx);
			const note = () => {
				const { rows, ...page } = shelf.page.value;
				pages.push(JSON.stringify({ rows: rows.length, ...page }));
			};
			watch.start(async () => note());
			await until(shelf.page, ({ counted }) => counted, ctx);
			note();
			await watch.stop();
			return [...new Set(pages)];
		});
		const whole = JSON.stringify({ rows: 10, moreAfter: true, count: 20, counted: true });
		assert.equal(told.at(-1), whole);
		assert.ok(told.length === 1 || told[0] === JSON.stringify({ rows: 0, moreAfter: false, count: 0, counted: false }), `${told}`);
		assert.ok(told.length <= 2, `${told}`);
	});

	it("stops reading when it is let go of on the way, and starts anew the next time", async () => {
		await k.as(k.owner, async (ctx) => {
			const window = await windowOf("cut", ctx);
			const watch = await window.list.watch(ctx);
			watch.start(async () => {});
			assert.equal((await until(window.list, ({ rows }) => rows.length > 0, ctx)).rows.length, 50);
			const client = await k.t.client(k.owner, context);
			const shelf = client.hold(SettledShelf, { screen: "cut", workspace: k.home }, ctx, { follow: ["page"] });
			await until(window.list, ({ rows }) => rows.length >= 150, ctx);
			shelf.release();
			await k.eventually("the shelf gone", async () => k.t.host.references(SettledShelf).value.length === 0, 2_000);
			const at = window.list.value.rows.length;
			await new Promise((done) => setTimeout(done, 400));
			assert.equal(window.list.value.rows.length, at, "nothing is read any more");
			assert.ok(at < MANY, `cut off on the way: ${at}`);
			await watch.stop();
			await client.close(context);
		});
		await k.eventually("Pi's list gone", async () => k.t.host.references(SelectionList).value.length === 0, 2_000);
		await k.as(k.owner, async (ctx) => {
			const window = await windowOf("cut", ctx);
			assert.equal((await until(window.list, ({ rows }) => rows.length > 0, ctx)).rows.length, 50, "nothing was kept");
		});
	});
});
