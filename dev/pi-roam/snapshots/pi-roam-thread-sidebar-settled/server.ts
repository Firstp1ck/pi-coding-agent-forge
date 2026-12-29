import {
	allow,
	constant,
	type Context,
	contribute,
	defineFacet,
	deny,
	type FacetHost,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { callerKey, serveSelections, ServerRuntime, SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { Every, Threads, Working } from "./own.ts";
import { threadSidebar } from "./plugin.ts";
import { InputCheck, InputFeed, MAY_SETTLE, Reopening } from "./settlement.ts";
import { serveSettlementStore, SettlementStore } from "./settlement-store.ts";
import { serveShelves } from "./shelves.ts";

export default defineFacet((host, self) => {
	serveSelections(host, [Threads, Working, Every]);
	serveSettlementStore(host);
	serveShelves(host);
	serveChanges(host);
	serveCatchUp(host);
	self.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(SettlementStore, {})).forget({ session }, ctx);
	});
});

function serveChanges(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		InputFeed,
		(_params, _principal, { session }, self) => {
			const store = self.get(SettlementStore, {});
			return {
				known: (_args, ctx) => store.known({ session }, ctx),
				report: (args, ctx) => store.report({ session, ...args }, ctx),
				settle: (args, ctx) => store.settle({ session, ...args }, ctx),
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "worker" ? allow({ session: principal.session }) : deny("thread-sidebar: a session's worker's"),
				),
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
 * As the plugin starts: a settled session active since may have got its input while the plugin was off, when nothing
 * reported it. Its activity only says to look; whether there was an input, its worker reads in its own store.
 */
function serveCatchUp(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, threadSidebar.id("catch-up"), (self) => {
		const runtime = self.registry(ServerRuntime);
		const store = self.get(SettlementStore, {});
		const things = self.get(Things, {});
		self.onLive(async (ctx) => {
			const suspects: SessionId[] = [];
			let after: Parameters<typeof store.settlements.settled.page>[3];
			do {
				const page = await store.settlements.settled.page({}, 200, ctx, after);
				const at = new Map(page.items.map(({ session, settledAt }) => [session as string, settledAt]));
				for (const { row, touchedAt } of await things.factsOf({ rows: page.items.map(({ session }) => session) }, ctx))
					if (touchedAt > at.get(row)!) suspects.push(row as SessionId);
				after = page.next === undefined ? undefined : { after: page.next };
			} while (after !== undefined);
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
