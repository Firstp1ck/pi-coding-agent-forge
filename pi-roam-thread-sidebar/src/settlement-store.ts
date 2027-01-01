// The settlements, a row per session, and the snoozes and writers, a row per person and session. Every write is one transaction and
// compares places in the session's order, so a report or a click that comes late, twice or after a restart changes nothing
// newer than itself.

import {
	and,
	arr,
	bool,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	gt,
	inArray,
	int,
	method,
	lt,
	NO_TIME,
	obj,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
} from "@earendil-works/pi-roam/v1";
import { threadSidebar } from "./plugin.ts";
import { Place, Settlement } from "./settlement.ts";
import { Snooze } from "./snooze.ts";

export const SettlementStore = threadSidebar.local("settlement-store", {
	version: 3,
	params: {},
	members: {
		settlements: queries(Settlement, { settled: obj({}), one: obj({ session: SessionId }) }),
		known: method(obj({ session: SessionId }), Place),
		/** A `message` ends every snooze made before it. */
		report: method(obj({ session: SessionId, input: Place, read: Place, message: Place })),
		settle: method(obj({ session: SessionId, through: Place }), bool()),
		reopen: method(obj({ session: SessionId, revision: int({ min: 0 }) })),
		forget: method(obj({ session: SessionId })),
		snoozes: queries(Snooze, { of: obj({ person: PersonId }), all: obj({}) }),
		/** As of now, instead of the person's earlier one; `false`, and none, for a session that is settled. */
		snooze: method(obj({ person: PersonId, session: SessionId, until: EpochMs, failed: bool() }), bool()),
		/** Ends the person's snooze made at `at`. */
		wake: method(obj({ person: PersonId, session: SessionId, at: EpochMs })),
		/** Whether the session's last run failed, as seen during the person's snooze made at `at`: a new failure ends it. */
		failing: method(obj({ person: PersonId, session: SessionId, at: EpochMs, failed: bool() })),
		/** The sessions a person wrote to. */
		written: queries(obj({ session: SessionId }), { by: obj({ person: PersonId }) }),
		/** `persons` and the agents of the sessions `agents` wrote to `session`. An agent stands for whoever wrote to its own. */
		wrote: method(obj({ session: SessionId, persons: arr(PersonId), agents: arr(SessionId) })),
		/** These persons are gone, and their snoozes with them. */
		forgetPersons: method(obj({ persons: arr(PersonId) })),
	},
});

/**
 * `settledAt`: `NO_TIME` while it isn't settled. `through`: the place it was settled as of. `input`: its newest known
 * input. `read`: how far its order was read for inputs.
 */
const Settlements = threadSidebar.table("settlements", {
	version: 1,
	columns: { session: SessionId, settledAt: EpochMs, revision: int(), through: int(), input: int(), read: int() },
	key: ["session"],
	indexes: { by_settled: ["settledAt", "session"] },
});

/** `at`: when it was made. `through`: the newest place of the session's order known then. */
const Snoozes = threadSidebar.table("snoozes", {
	version: 1,
	columns: { person: PersonId, session: SessionId, until: EpochMs, at: EpochMs, failed: bool(), through: int() },
	key: ["person", "session"],
	indexes: { by_until: ["person", "until", "session"], by_session: ["session", "person"] },
});

/** Who wrote to a session, themselves or through an agent. */
const Writers = threadSidebar.table("writers", {
	version: 1,
	columns: { session: SessionId, person: PersonId },
	key: ["session", "person"],
	indexes: { by_person: ["person", "session"] },
});

const fresh = (session: SessionId) => ({ session, settledAt: NO_TIME, revision: 0, through: 0, input: 0, read: 0 });

export function serveSettlementStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SettlementStore, (_params, self) => {
		const rows = self.table(Settlements);
		const snoozed = self.table(Snoozes);
		const writers = self.table(Writers);
		return {
			settlements: self.queries(
				rows,
				{ map: ({ session, settledAt, revision }) => ({ session, settledAt, revision }), reads: ["session", "settledAt", "revision"] },
				{
					// Index `by_settled`.
					settled: (_of: object) =>
						query(Settlements)
							.where((row) => gt(row.settledAt, NO_TIME))
							.orderBy((row) => row.settledAt, "desc"),
					// The key.
					one: ({ session }: { session: SessionId }) =>
						query(Settlements).where((row) => and(eq(row.session, session), gt(row.settledAt, NO_TIME))),
				},
			),
			known: ({ session }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { session });
					return row === undefined ? 0 : Math.max(row.input, row.read);
				}, ctx),
			report: ({ session, input, read, message }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(snoozed, (snooze) => and(eq(snooze.session, session), lt(snooze.through, message)));
					const row = (await tx.get(rows, { session })) ?? fresh(session);
					if (input <= row.input && read <= row.read) return null;
					const reopened = row.settledAt !== NO_TIME && input > row.input && input > row.through;
					tx.put(rows, {
						...row,
						input: Math.max(row.input, input),
						read: Math.max(row.read, read),
						...(reopened ? { settledAt: NO_TIME, revision: row.revision + 1 } : {}),
					});
					return null;
				}, ctx),
			settle: ({ session, through }, ctx) =>
				self.tx(async (tx) => {
					const row = (await tx.get(rows, { session })) ?? fresh(session);
					if (row.input > through) return false;
					// Settled already, by a second click or another person: the first time stands.
					if (row.settledAt === NO_TIME) tx.put(rows, { ...row, through, settledAt: epochNow(), revision: row.revision + 1 });
					else if (through > row.through) tx.put(rows, { ...row, through });
					// Done for everyone: when it comes back, it is there for everyone.
					tx.deleteWhere(snoozed, (snooze) => eq(snooze.session, session));
					return true;
				}, ctx),
			reopen: ({ session, revision }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { session });
					if (row === undefined || row.settledAt === NO_TIME || row.revision !== revision) return null;
					tx.put(rows, { ...row, settledAt: NO_TIME, revision: row.revision + 1 });
					return null;
				}, ctx),
			forget: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { session });
					tx.deleteWhere(snoozed, (snooze) => eq(snooze.session, session));
					tx.deleteWhere(writers, (writer) => eq(writer.session, session));
					return null;
				}, ctx),
			snoozes: self.queries(
				snoozed,
				{
					map: ({ session, until, at, failed }) => ({ session, until, at, failed }),
					reads: ["session", "until", "at", "failed"],
				},
				{
					// Index `by_until`.
					of: ({ person }: { person: PersonId }) =>
						query(Snoozes)
							.where((row) => eq(row.person, person))
							.orderBy((row) => row.until, "asc"),
					// Index `by_session`.
					all: (_of: object) => query(Snoozes).orderBy((row) => row.session, "asc"),
				},
			),
			snooze: ({ person, session, until, failed }, ctx) =>
				self.tx(async (tx) => {
					const row = (await tx.get(rows, { session })) ?? fresh(session);
					if (row.settledAt !== NO_TIME) return false;
					tx.put(snoozed, { person, session, until, at: epochNow(), failed, through: Math.max(row.input, row.read) });
					return true;
				}, ctx),
			wake: ({ person, session, at }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(snoozed, { person, session }))?.at === at) tx.delete(snoozed, { person, session });
					return null;
				}, ctx),
			failing: ({ person, session, at, failed }, ctx) =>
				self.tx(async (tx) => {
					const snooze = await tx.get(snoozed, { person, session });
					if (snooze === undefined || snooze.at !== at || snooze.failed === failed) return null;
					// Ended by a failure, its end is its start, not the time now: a shelf's clock may still be behind that.
					tx.put(snoozed, { ...snooze, failed, until: failed && snooze.until > epochNow() ? at : snooze.until });
					return null;
				}, ctx),
			written: self.queries(
				writers,
				{ map: ({ session }) => ({ session }), reads: ["session"] },
				{
					// Index `by_person`.
					by: ({ person }: { person: PersonId }) =>
						query(Writers)
							.where((row) => eq(row.person, person))
							.orderBy((row) => row.session, "asc"),
				},
			),
			wrote: ({ session, persons, agents }, ctx) =>
				self.tx(async (tx) => {
					const found = new Set(persons);
					if (agents.length > 0) {
						for await (const { person } of tx.rows(writers, query(Writers).where((row) => inArray(row.session, agents)))) found.add(person);
					}
					for (const person of found) tx.put(writers, { session, person });
					return null;
				}, ctx),
			forgetPersons: ({ persons }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(snoozed, (snooze) => inArray(snooze.person, persons));
					tx.deleteWhere(writers, (writer) => inArray(writer.person, persons));
					return null;
				}, ctx),
		};
	});
}
