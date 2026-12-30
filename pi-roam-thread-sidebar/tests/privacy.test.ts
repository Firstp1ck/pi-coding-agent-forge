// What a reader is told of the settled sessions depends only on those they may see: every page, in order, over an opening
// and three presses of More, with and without many hidden ones. It reads the shelves' contracts alone.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, until, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, type PagePerson, person, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SettledShelf, Shelf } from "../src/own.ts";
import { SettlementStore } from "../src/settlement-store.ts";
import { type Kit, kit } from "./sessions.ts";

const BY = { kind: "manual" } as const;
const HIDDEN = 130;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

describe("what a shelf tells of sessions its reader may not see", () => {
	let k: Kit;
	let store: Awaited<ReturnType<typeof thingsStore>>;
	let n = 0;
	// A server of its own per case: hidden records left by another would be in the comparison's first half too.
	beforeEach(async () => {
		k = await kit();
		store = await thingsStore(k.t.host, context);
	});
	afterEach(() => k?.close());
	const project = (where: WorkspaceId) =>
		store.makeWorkspace({ kind: Project.name, workspace: where, name: `project ${n++}`, input: { folder: ids.folder(k.folder) }, by: BY }, context);
	const setPrivate = (workspace: WorkspaceId, value: boolean) =>
		k.as(k.owner, async (ctx) => (await ctx.get(Workspace, { workspace })).setPrivate!({ private: value }, ctx));
	const settled = async (where: WorkspaceId, own = false) => {
		const session = sessionOf(await store.makeWorkspace({ kind: SessionWorkspace.name, workspace: where, name: `session ${n++}`, input: { model: null }, by: BY }, context));
		if (own) await setPrivate(session, true);
		await k.asServer(async (ctx) => (await ctx.get(SettlementStore, {})).settle({ session, through: 1 }, ctx));
		await pause(2);
		return session;
	};
	/** An unsettled one: enough of them, and the shelf reads several pages of Pi's list. */
	const plain = (where: WorkspaceId) =>
		store.makeWorkspace({ kind: SessionWorkspace.name, workspace: where, name: `plain ${n++}`, input: { model: null }, by: BY }, context);
	/** Every page the shelf tells its reader, in order, over the opening and `presses` of More. */
	const told = (who: PagePerson, workspace: WorkspaceId, presses: number) =>
		k.as(who, async (ctx) => {
			const shelf = await ctx.get(SettledShelf, { workspace, screen: `s${n++}` });
			const pages: string[] = [];
			const note = () => {
				const { rows, ...page } = shelf.page.value;
				const now = JSON.stringify({ rows: rows.map(({ session, settledAt, revision, row }) => [session, settledAt, revision, row]), ...page });
				if (now !== pages.at(-1)) pages.push(now);
			};
			const watch = await shelf.page.watch(ctx);
			watch.start(async () => note());
			try {
				for (let press = 0; press <= presses; press++) {
					if (press > 0) await shelf.more(ctx);
					await until(shelf.page, ({ counted }) => counted, ctx);
					await pause(150);
					note();
				}
			} finally {
				await watch.stop();
			}
			// Whether it was seen reading is a matter of timing on a machine this fast; what it said meanwhile is not.
			return pages.filter((page) => page !== READING);
		});
	const READING = JSON.stringify({ rows: [], moreAfter: false, count: 0, counted: false });

	const places = {
		"another project": async (_scope: WorkspaceId) => {
			const place = await project(store.pi);
			await setPrivate(place, true);
			return () => settled(place);
		},
		"a private project inside the same one": async (scope: WorkspaceId) => {
			const place = await project(scope);
			await setPrivate(place, true);
			return () => settled(place);
		},
		"private sessions right in the same project": async (scope: WorkspaceId) => () => settled(scope, true),
	} as const;
	for (const [where, prepare] of Object.entries(places))
		for (const [window, visible, ordinary] of [["an empty", 0, 0], ["a sparse", 3, 120], ["a dense", 40, 0]] as const)
			it(`${window} shelf is told the same with and without ${HIDDEN} newer ones in ${where}`, async () => {
				const scope = await project(store.pi);
				const viewer = await person(k.t, { name: `Viewer ${n++}`, in: [scope], role: "viewer" }, context);
				const hide = await prepare(scope);
				for (let i = 0; i < visible; i++) await settled(scope);
				for (let i = 0; i < ordinary; i++) await plain(scope);
				const without = await told(viewer, scope, 3);
				assert.equal(JSON.parse(without.at(-1)!).count, visible);
				for (let i = 0; i < HIDDEN; i++) await hide();
				assert.deepEqual(await told(viewer, scope, 3), without);
			});

	for (const shelf of ["settled", "active", "working"] as const)
		it(`an open ${shelf} shelf is told nothing at all while hidden sessions are settled and reopened`, async () => {
			const scope = await project(store.pi);
			const viewer = await person(k.t, { name: "Watcher", in: [scope], role: "viewer" }, context);
			for (let i = 0; i < 3; i++) await settled(scope);
			await store.makeWorkspace({ kind: SessionWorkspace.name, workspace: scope, name: "active", input: { model: null }, by: BY }, context);
			const hidden: Awaited<ReturnType<typeof settled>>[] = [];
			for (let i = 0; i < 10; i++) hidden.push(await settled(scope, true));
			await k.as(viewer, async (ctx) => {
				const at = { workspace: scope, screen: "watch" };
				const ref = shelf === "settled" ? await ctx.get(SettledShelf, at) : await ctx.get(Shelf, { ...at, shelf });
				let told = 0;
				const watch = await ref.page.watch(ctx);
				watch.start(async () => void told++);
				await pause(600);
				told = 0;
				await k.asServer(async (own) => {
					const records = await own.get(SettlementStore, {});
					for (const session of hidden) await records.report({ session, input: 5, read: 5, message: 0 }, own);
					await pause(100);
					for (const session of hidden) await records.settle({ session, through: 9 }, own);
				});
				await pause(600);
				assert.equal(told, 0, `${told} updates for 20 changes its reader may not know of`);
				await watch.stop();
			});
		});

	it("follows a grant and a revoke while it is open, and tells afterwards what it told before", async () => {
		const scope = await project(store.pi);
		const viewer = await person(k.t, { name: "Live", in: [scope], role: "viewer" }, context);
		const inner = await project(scope);
		await setPrivate(inner, true);
		const own = await settled(scope);
		const others: string[] = [];
		for (let i = 0; i < 5; i++) others.unshift(await settled(inner));
		await k.as(viewer, async (ctx) => {
			const shelf = await ctx.get(SettledShelf, { workspace: scope, screen: "live" });
			const watch = await shelf.page.watch(ctx);
			watch.start(async () => {});
			const now = async () => {
				await pause(300);
				return { ...shelf.page.value, rows: shelf.page.value.rows.map(({ session }) => session) };
			};
			const before = await now();
			assert.deepEqual(before, { rows: [own], count: 1, counted: true, moreAfter: false });
			await setPrivate(inner, false);
			assert.deepEqual((await now()).rows, [...others, own]);
			await setPrivate(inner, true);
			assert.deepEqual(await now(), before);
			await watch.stop();
		});
	});
});
