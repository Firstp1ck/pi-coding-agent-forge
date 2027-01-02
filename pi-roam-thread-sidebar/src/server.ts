import {
	allow,
	constant,
	type Context,
	contribute,
	defineFacet,
	deny,
	type EpochMs,
	type FacetHost,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { callerKey, PersonsRemoved, serveMarks, serveSelections, ServerRuntime, SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { Every, Latest, Snoozed, Threads, Working } from "./own.ts";
import { threadSidebar } from "./plugin.ts";
import { InputCheck, InputFeed, MAY_SETTLE, Reopening } from "./settlement.ts";
import { serveSettlementStore, SettlementStore } from "./settlement-store.ts";
import { serveShelves } from "./shelves.ts";
import { SNOOZED } from "./snooze.ts";
import { serveSnoozes } from "./snoozed.ts";

export default defineFacet((host, self) => {
	serveMarks(host, [SNOOZED]);
	serveSelections(host, [Threads, Working, Snoozed, Latest, Every]);
	serveSettlementStore(host);
	serveShelves(host);
	serveSnoozes(host);
	serveChanges(host);
	serveCatchUp(host);
	self.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(SettlementStore, {})).forget({ session }, ctx);
	});
	contribute(host, threadSidebar.id("removed-persons"), (own) => {
		const store = own.get(SettlementStore, {});
		own.contribute(PersonsRemoved, async (persons, ctx) => void (await store.forgetPersons({ persons: [...persons] }, ctx)));
	});
});

function serveChanges(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		InputFeed,
		(_params, _principal, { session }, self) => {
			const store = self.get(SettlementStore, {});
			return {
				known: (_args, ctx) => store.known({ session }, ctx),
				report: async ({ persons, agents, ...places }, ctx) => {
					// Before the places are known: a report that fails in between is made again, writers and all.
					if (persons.length > 0 || agents.length > 0) await store.wrote({ session, persons, agents }, ctx);
					return store.report({ session, ...places }, ctx);
				},
				settle: (args, ctx) => store.settle({ session, ...args }, ctx),
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "worker" ? allow({ session: principal.session }) : deny("thread-sidebar: a session's worker's"),
				),
			// A worker still running older code names no writers. The oldest can't tell messages apart either: any input
			// counts, as too early beats never.
			accepts: {
				1: { methods: { report: { args: (old) => ({ ...old, message: old.input, persons: [], agents: [] }) } } },
				2: { methods: { report: { args: (old) => ({ ...old, persons: [], agents: [] }) } } },
			},
		},
	);
	host.serve(
		Reopening,
		({ session }, _principal, _admitted, self) => {
			const store = self.get(SettlementStore, {});
			return { reopen: ({ revision }, ctx) => store.reopen({ session, revision }, ctx) };
		},
		{
			admit: ({ session }, principal, self) =>
				principal.kind !== "person"
					? constant(deny("thread-sidebar: a person's"))
					: self.derive([self.get(SessionAccess, { session, callerKey: callerKey(principal) }).answer], ([answer]) =>
							answer?.ticks.includes(MAY_SETTLE) === true ? allow({}) : deny("thread-sidebar: may not settle here"),
						),
		},
	);
}

/** How many workers the catch-up starts at once. */
const AT_ONCE = 4;

/**
 * As the plugin starts: a settled or snoozed session active since may have got its input while the plugin was off, when nothing
 * reported it. Its activity only says to look; whether there was an input, its worker reads in its own store.
 */
function serveCatchUp(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, threadSidebar.id("catch-up"), (self) => {
		const runtime = self.registry(ServerRuntime);
		const store = self.get(SettlementStore, {});
		const things = self.get(Things, {});
		self.onLive(async (ctx) => {
			const found = new Set<SessionId>();
			/** Notes the sessions active since they were put away; several people may have snoozed one. */
			const suspect = async (away: readonly { readonly session: SessionId; readonly since: EpochMs }[]) => {
				const facts = await things.factsOf({ rows: [...new Set(away.map(({ session }) => session))] }, ctx);
				const touched = new Map<string, EpochMs>(facts.map(({ row, touchedAt }) => [row, touchedAt]));
				for (const { session, since } of away) if ((touched.get(session) ?? 0) > since) found.add(session);
			};
			let settled: Parameters<typeof store.settlements.settled.page>[3];
			do {
				const page = await store.settlements.settled.page({}, 200, ctx, settled);
				await suspect(page.items.map(({ session, settledAt }) => ({ session, since: settledAt })));
				settled = page.next === undefined ? undefined : { after: page.next };
			} while (settled !== undefined);
			let snoozed: Parameters<typeof store.snoozes.all.page>[3];
			do {
				const page = await store.snoozes.all.page({}, 200, ctx, snoozed);
				await suspect(page.items.map(({ session, at }) => ({ session, since: at })));
				snoozed = page.next === undefined ? undefined : { after: page.next };
			} while (snoozed !== undefined);
			const suspects = [...found];
			const check = async (context: Context): Promise<void> => {
				for (let session = suspects.pop(); session !== undefined; session = suspects.pop()) {
					const asked = session;
					try {
						await runtime.value.host.root(async (root) => (await root.get(InputCheck, { session: asked })).check(root), context);
					} catch (error) {
						if (context.abortSignal?.aborted === true) return;
						reportError(`thread-sidebar: ${asked}: could not check it for new inputs`, error, context);
					}
				}
			};
			await Promise.all(Array.from({ length: Math.min(AT_ONCE, suspects.length) }, () => check(ctx)));
		});
	});
}
