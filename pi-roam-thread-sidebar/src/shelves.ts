// The shelves on the server. Each holds Pi's own Selection in its reader's name, so Pi decides which sessions they see,
// with their own pins and read marks; the shelf parts those rows by settlement, then pages them.
//
// Active and Working read on by themselves only while a page is short, and no further than a fixed number of rows per
// opening and per `more`: what is left is said (`moreAfter`), never cut off in silence. Settled reads the list to its
// end, for as long as someone has it open: stopping earlier would tell a reader of settled sessions they may not see.

import {
	type AdmitSelf,
	allow,
	constant,
	deny,
	type FacetHost,
	MyMarks,
	type PiRoamPrincipal,
	RequestInbox,
	SelectionList,
	sessionOf,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerKey, Gives } from "@earendil-works/pi-roam/v1/server";
import { type Asked, readAsked } from "./asked.ts";
import { Every, Latest, NeededShelf, PINNED, SettledOne, SettledShelf, Shelf, Threads, Working } from "./own.ts";
import { threadSidebar } from "./plugin.ts";
import { SettlementStore } from "./settlement-store.ts";
import { SNOOZED } from "./snooze.ts";
import { awaitAnswers } from "./unread.ts";

const LISTS = { active: Threads, working: Working };

/** Rows a page of the active or working sessions has, and rows of Pi's list read for one at most. */
const PAGE = 50;
export const LIST_BUDGET = 200;

/** Settled sessions shown at first, and added by More. */
const SETTLED_FIRST = 10;
const SETTLED_MORE = 25;

const PRESENT = allow({});
const NOT_PRESENT = deny("thread-sidebar: nothing given here");
const NOT_A_PERSON = deny("thread-sidebar: a shelf is a person's");

/** Live, by the rule of Pi's own list: a shelf already open ends with its reader's role. */
function admitPresent({ workspace }: { readonly workspace: WorkspaceId }, principal: PiRoamPrincipal, self: AdmitSelf) {
	if (principal.kind !== "person") return constant(NOT_A_PERSON);
	const { answers } = self.get(Gives, { workspace, callerKey: callerKey(principal) });
	return self.derive([answers], ([given]) => (given[workspace] === undefined ? NOT_PRESENT : PRESENT));
}

export function serveShelves(host: FacetHost<PiRoamPrincipal>): void {
	serveShelf(host);
	serveSettled(host);
	serveNeeded(host);
	host.serve(
		SettledOne,
		({ session }, _principal, _admitted, self) => {
			const found = self.liveQuery(self.get(SettlementStore, {}).settlements.one, { session }, { first: 1 });
			return { settlement: self.derive([found], ([{ rows }]) => rows[0] ?? null) };
		},
		{
			admit: ({ workspace, session }, principal, self) => {
				if (principal.kind !== "person") return constant(NOT_A_PERSON);
				const { answers } = self.get(Gives, { workspace: session, callerKey: callerKey(principal) });
				return self.derive([answers], ([given]) =>
					given[session]?.above?.includes(workspace) === true ? PRESENT : NOT_PRESENT,
				);
			},
		},
	);
}

function serveShelf(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Shelf,
		({ screen, workspace, shelf }, principal, _admitted, self) => {
			// Admitted as one.
			if (principal.kind !== "person") throw new Error("thread-sidebar: a shelf is a person's");
			const list = self.get(SelectionList, {
				screen: `${threadSidebar.id("shelf")}:${shelf}:${screen}`,
				selection: LISTS[shelf].name,
				workspace,
			});
			const settlements = self.list("settlements", [[self.get(SettlementStore, {}).settlements.settled, {}]]);
			const snoozes = self.list("snoozes", [[self.get(SettlementStore, {}).snoozes.of, { person: principal.person }]]);
			const asked = self.writable({ rows: PAGE, read: LIST_BUDGET });
			const found = self.derive([list.list, settlements.value, snoozes.value, asked], ([held, settled, snoozed, ask]) => {
				const isSnoozed = new Set<SessionId>(snoozed.rows.map(({ session }) => session));
				const isSettled = new Set<SessionId>(settled.rows.map(({ session }) => session));
				// The Selections' kinds are sessions, whose rows are workspaces.
				const ids = (row: (typeof held.rows)[number]) => row.row as WorkspaceId;
				const rows = held.rows.filter((row) => {
					const session = sessionOf(ids(row));
					// Both the record and the mark, as the shelf that draws it needs both.
					return !isSettled.has(session) && !(row.marks[SNOOZED.name] === true && isSnoozed.has(session));
				});
				const settledPins = held.rows
					.filter((row) => row.marks[PINNED.name] === true && isSettled.has(sessionOf(ids(row))))
					.map(ids);
				const moreAfter = rows.length > ask.rows || held.moreAfter;
				return {
					page: { rows: rows.slice(0, ask.rows), moreAfter, count: rows.length, counted: !held.moreAfter, settledPins },
					short: held.moreAfter && rows.length < ask.rows && held.rows.length < ask.read,
					// Pages of settled sessions alone change nothing else here, and the next one is still to be asked for.
					read: held.rows.length,
				};
			});
			self.on(found, async ({ value }, ctx) => {
				if (value.short) await list.more(ctx);
			});
			// The person's own, as this object is held for them.
			const marks = self.get(MyMarks, {});
			const written = self.list("written", [[self.get(SettlementStore, {}).written.by, { person: principal.person }]]);
			const unmarked = self.derive([list.list, written.value], ([held, { rows }]) => ({ rows: held.rows, written: rows }));
			self.on(unmarked, async ({ value }, ctx) =>
				awaitAnswers(marks, value.rows, new Set(value.written.map(({ session }) => session)), ctx),
			);
			return {
				page: self.derive([found], ([{ page }]) => page),
				more: async () => {
					const { rows, read } = asked.value;
					// Counted from what was read: a budget not used up doesn't add up over the presses.
					asked.set({ rows: rows + PAGE, read: Math.max(read, list.list.value.rows.length + LIST_BUDGET) });
					return null;
				},
			};
		},
		{ admit: admitPresent },
	);
}

function serveNeeded(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		NeededShelf,
		({ screen, workspace }, _principal, _admitted, self) => {
			const list = self.get(SelectionList, {
				screen: `${threadSidebar.id("shelf")}:needed:${screen}`,
				selection: Latest.name,
				workspace,
			});
			const settlements = self.list("settlements", [[self.get(SettlementStore, {}).settlements.settled, {}]]);
			// The person's own, as this object is held for them.
			const inbox = self.get(RequestInbox, {});
			const asked = self.writable<Asked>(new Map());
			self.on(inbox.revision, async (_revision, ctx) => asked.set(await readAsked(inbox, ctx)));
			const found = self.derive([list.list, settlements.value, asked], ([held, settled, questions]) => {
				const isSettled = new Set<SessionId>(settled.rows.map(({ session }) => session));
				// The Selection's kinds are sessions, whose rows are workspaces.
				const waiting = held.rows.flatMap((row) => {
					const session = sessionOf(row.row as WorkspaceId);
					const at = questions.get(session);
					return at === undefined ? [] : [{ at, row, settled: isSettled.has(session) }];
				});
				return {
					rows: waiting
						.filter((each) => !each.settled)
						.sort((a, b) => b.at - a.at)
						.map(({ row }) => row),
					// One that isn't found may be below another place, so this stops at the budget.
					short: waiting.length < questions.size && held.moreAfter && held.rows.length < LIST_BUDGET,
					read: held.rows.length,
				};
			});
			self.on(found, async ({ value }, ctx) => {
				if (value.short) await list.more(ctx);
			});
			return { page: self.derive([found], ([{ rows }]) => ({ rows })) };
		},
		{ admit: admitPresent },
	);
}

/** What an open Settled shelf says until it knows everything: one value, whatever was read so far. */
const READING = { rows: [], moreAfter: false, count: 0, counted: false };

function serveSettled(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		SettledShelf,
		({ screen, workspace }, _principal, _admitted, self) => {
			const list = self.get(SelectionList, {
				screen: `${threadSidebar.id("shelf")}:settled:${screen}`,
				selection: Every.name,
				workspace,
			});
			const settlements = self.list("settlements", [[self.get(SettlementStore, {}).settlements.settled, {}]]);
			const wanted = self.writable(SETTLED_FIRST);
			// Reads Pi's list to its end, a page at a time. Its context ends with this object, once nobody has the shelf open.
			self.on(list.list, async ({ value }, ctx) => {
				if (value.moreAfter) await list.more(ctx);
			});
			return {
				page: self.derive([list.list, settlements.value, wanted], ([held, settled, want]) => {
					if (held.moreAfter) return READING;
					// The Selection's kinds are sessions, whose rows are workspaces.
					const mine = new Map(held.rows.map((row) => [sessionOf(row.row as WorkspaceId), row]));
					// The records are newest settled first already.
					const all = settled.rows.flatMap((settlement) => {
						const row = mine.get(settlement.session);
						return row === undefined ? [] : [{ ...settlement, row }];
					});
					return { rows: all.slice(0, want), moreAfter: all.length > want, count: all.length, counted: true };
				}),
				more: async () => {
					wanted.set(wanted.value + SETTLED_MORE);
					return null;
				},
			};
		},
		{ admit: admitPresent },
	);
}
