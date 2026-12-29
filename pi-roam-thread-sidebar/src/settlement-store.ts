// The settlements, a row per session. Every write is one transaction on that row and compares places in the session's
// order, so a report or a click that comes late, twice or after a restart changes nothing newer than itself.

import {
	and,
	bool,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	gt,
	int,
	method,
	NO_TIME,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
} from "@earendil-works/pi-roam/v1";
import { threadSidebar } from "./plugin.ts";
import { Place, Settlement } from "./settlement.ts";

export const SettlementStore = threadSidebar.local("settlement-store", {
	version: 1,
	params: {},
	members: {
		settlements: queries(Settlement, { settled: obj({}), one: obj({ session: SessionId }) }),
		known: method(obj({ session: SessionId }), Place),
		report: method(obj({ session: SessionId, input: Place, read: Place })),
		settle: method(obj({ session: SessionId, through: Place }), bool()),
		reopen: method(obj({ session: SessionId, revision: int({ min: 0 }) })),
		forget: method(obj({ session: SessionId })),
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

const fresh = (session: SessionId) => ({ session, settledAt: NO_TIME, revision: 0, through: 0, input: 0, read: 0 });

export function serveSettlementStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SettlementStore, (_params, self) => {
		const rows = self.table(Settlements);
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
			report: ({ session, input, read }, ctx) =>
				self.tx(async (tx) => {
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
					return null;
				}, ctx),
		};
	});
}
