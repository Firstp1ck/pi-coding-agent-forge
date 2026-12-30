// Snoozes on the server: made and ended for the person who asks, and the shelf that parts them into asleep and woken.
//
// Whether one is over is worked out while someone looks, from its time, the session's status and the reader's open
// requests, so nothing has to run at the time itself. A new failure is noted too, so it stays noticed once it is gone, and
// a new message ends a snooze for good (`SettlementStore.report`).

import {
	type AdmitSelf,
	allow,
	constant,
	deny,
	epochNow,
	type EpochMs,
	type FacetHost,
	invalid,
	MyMarks,
	type PiRoamPrincipal,
	reportError,
	RequestInbox,
	SelectionList,
	sessionOf,
	type SessionId,
	untilAborted,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerKey, Gives, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { messages } from "./messages.ts";
import { Snoozed } from "./own.ts";
import { threadSidebar } from "./plugin.ts";
import { InputCheck } from "./settlement.ts";
import { SettlementStore } from "./settlement-store.ts";
import { type Snooze, SNOOZED, SnoozedShelf, Snoozing } from "./snooze.ts";

/** The longest a shelf waits before it looks at the clock again: a timer runs late over a computer's sleep. */
const LOOK_MS = 60_000;

function admitReader(workspace: WorkspaceId, principal: PiRoamPrincipal, self: AdmitSelf) {
	if (principal.kind !== "person") return constant(deny("thread-sidebar: a snooze is a person's"));
	const allowed = allow({ person: principal.person });
	const { answers } = self.get(Gives, { workspace, callerKey: callerKey(principal) });
	return self.derive([answers], ([given]) =>
		given[workspace] === undefined ? deny("thread-sidebar: nothing given here") : allowed,
	);
}

export function serveSnoozes(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Snoozing,
		({ session }, _principal, { person }, self) => {
			const store = self.get(SettlementStore, {});
			const things = self.get(Things, {});
			// The person's own, as this object is held for them.
			const marks = self.get(MyMarks, {});
			const runtime = self.registry(ServerRuntime);
			return {
				snooze: async ({ until }, ctx) => {
					if (until <= epochNow())
						throw invalid("args", "thread-sidebar: not snoozed: past", { message: messages.message("snoozePast") });
					// Its messages up to now are known from here on: none of them can end the snooze.
					await runtime.value.host.root(async (root) => (await root.get(InputCheck, { session })).check(root), ctx);
					const [facts] = await things.factsOf({ rows: [session] }, ctx);
					if (!(await store.snooze({ person, session, until, failed: facts?.attention === "failed" }, ctx)))
						throw invalid("args", "thread-sidebar: not snoozed: settled", { message: messages.message("snoozeSettled") });
					await marks.set({ workspace: session, row: session, mark: SNOOZED.name, value: true }, ctx);
					return null;
				},
				wake: ({ at }, ctx) => store.wake({ person, session, at }, ctx),
			};
		},
		{ admit: ({ session }, principal, self) => admitReader(session, principal, self) },
	);
	serveShelf(host);
}

function serveShelf(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		SnoozedShelf,
		({ screen, workspace }, _principal, { person }, self) => {
			const marks = self.get(MyMarks, {});
			const list = self.get(SelectionList, {
				screen: `${threadSidebar.id("shelf")}:snoozed:${screen}`,
				selection: Snoozed.name,
				workspace,
			});
			const store = self.get(SettlementStore, {});
			const snoozes = self.list("snoozes", [[store.snoozes.of, { person }]]);
			const inbox = self.get(RequestInbox, {});
			/** When the newest request the reader can still answer was raised, by session. */
			const asked = self.writable<ReadonlyMap<SessionId, EpochMs>>(new Map());
			const clock = self.writable(epochNow());

			// Only the reader's snoozed sessions are in it, so it is read to its end.
			self.on(list.list, async ({ value }, ctx) => {
				if (value.moreAfter) await list.more(ctx);
			});
			self.on(self.derive([inbox.revision, snoozes.value], ([, { rows }]) => ({ any: rows.length > 0 })), async ({ value }, ctx) => {
				if (!value.any) return;
				const newest = new Map<SessionId, EpochMs>();
				let after: Awaited<ReturnType<typeof inbox.actionablePage>>["next"];
				do {
					const page = await inbox.actionablePage({ limit: 100, ...(after === undefined ? {} : { after }) }, ctx);
					for (const { workspace: at, conversation, raisedAt } of page.rows) {
						// The session that asks: what it asks for may be another place's, such as its project's.
						const session = conversation?.session ?? sessionOf(at);
						if (raisedAt > (newest.get(session) ?? 0)) newest.set(session, raisedAt);
					}
					after = page.next;
				} while (after !== undefined);
				asked.set(newest);
			});

			let timer: ReturnType<typeof setTimeout> | undefined;
			self.on(self.derive([snoozes.value, clock], ([{ rows }, now]) => ({ now, due: nextDue(rows, now) })), async ({ value }) => {
				clearTimeout(timer);
				if (value.due !== null)
					timer = setTimeout(() => clock.set(epochNow()), Math.min(Math.max(value.due - epochNow(), 0) + 1, LOOK_MS));
			});
			self.onLive(async (ctx) => {
				try {
					await untilAborted(ctx);
				} finally {
					clearTimeout(timer);
				}
			});

			self.on(self.derive([list.list, snoozes.value], ([held, { rows }]) => ({ held, rows })), async ({ value }, ctx) => {
				const failing = new Map(value.held.rows.map((row) => [sessionOf(row.row as WorkspaceId), row.attention === "failed"]));
				for (const { session, at, failed } of value.rows) {
					const now = failing.get(session);
					if (now !== undefined && now !== failed) await store.failing({ person, session, at, failed: now }, ctx);
				}
			});

			// A mark left behind by a snooze that ended. The record is always there before its mark.
			self.on(self.derive([list.list, snoozes.value], ([held, { rows }]) => ({ held, rows })), async ({ value }, ctx) => {
				const known = new Set<SessionId>(value.rows.map(({ session }) => session));
				for (const { row } of value.held.rows) {
					const at = row as WorkspaceId;
					if (known.has(sessionOf(at)) || snoozes.value.value.rows.some(({ session }) => session === sessionOf(at))) continue;
					try {
						await marks.set({ workspace: at, row: at, mark: SNOOZED.name, value: false }, ctx);
					} catch (error) {
						if (ctx.abortSignal?.aborted === true) return;
						reportError("thread-sidebar: a snooze's mark stayed", error, ctx);
					}
				}
			});

			return {
				page: self.derive([list.list, snoozes.value, asked, clock], ([held, { rows: records }, questions, now]) => {
					// The Selection's kinds are sessions, whose rows are workspaces.
					const mine = new Map(held.rows.map((row) => [sessionOf(row.row as WorkspaceId), row]));
					const all = records.flatMap((snooze) => {
						const row = mine.get(snooze.session);
						if (row === undefined) return [];
						const { until, at, failed } = snooze;
						const over = until <= now || (row.attention === "failed" && !failed) || (questions.get(snooze.session) ?? 0) > at;
						return [{ over, item: { until, at, row } }];
					});
					const rows = all.filter(({ over }) => !over).map(({ item }) => item);
					const woken = all.filter(({ over }) => over).map(({ item }) => item);
					return { rows, woken: woken.reverse() };
				}),
			};
		},
		{ admit: ({ workspace }, principal, self) => admitReader(workspace, principal, self) },
	);
}

/** The next time a snooze ends, of those that haven't. */
function nextDue(snoozes: readonly Snooze[], now: EpochMs): EpochMs | null {
	return snoozes.map(({ until }) => until).filter((until) => until > now).sort((a, b) => a - b)[0] ?? null;
}
