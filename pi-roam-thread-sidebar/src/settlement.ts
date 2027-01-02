// Settled: a session put away as done, for everyone who sees it, until it gets new work. The record is the server's; what
// counts as new work, and whether a session may be settled now, only its worker knows, in the order of its own store.

import { arr, bool, EpochMs, evolve, int, method, obj, PersonId, Server, Session, SessionId, type Static } from "@earendil-works/pi-roam/v1";
import { threadSidebar } from "./plugin.ts";

/** A place in a session's order: its store numbers every input and entry from one rising counter. */
export const Place = int({ min: 0 });

/** The tick of the session's agent that settling and reopening ask: whoever may set its agent up (an Editor). */
export const MAY_SETTLE = "configure";

/** Settles a session, asked of its worker. Refused while it works, waits for an answer or just got an input. */
export const Settling = threadSidebar.remote("settling", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: { settle: method() },
	ticks: { [MAY_SETTLE]: { gives: ["settle"] } },
});

/** Reopens a session, on the server: no worker starts. `revision` is the settlement meant; a newer one stays. */
export const Reopening = threadSidebar.remote("reopening", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { reopen: method(obj({ revision: int({ min: 0 }) })) },
});

/** What a session's worker reads and reports. The session is the caller's own, never an argument. */
const InputFeedV1 = threadSidebar.remote("input-feed", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	methods: {
		/** The place up to which inputs are known. */
		known: method(obj({}), Place),
		/** The newest input is at `input` (0: none since), everything up to `read` was read. */
		report: method(obj({ input: Place, read: Place })),
		/** Settles as of `through`; `false` when an input after it is known. */
		settle: method(obj({ through: Place }), bool()),
	},
});

/**
 * Version 2: a report tells of messages apart, which end a snooze: the newest one from a person, another session's agent
 * or a plugin was accepted at `message` (0: none since). A session's own agents writing to each other are inputs only.
 */
const InputFeedV2 = evolve(InputFeedV1, (e) => e.args("report", obj({ input: Place, read: Place, message: Place })));

/** Version 3: a report names who wrote the new messages, `persons` and the sessions of other `agents`: they wait for an answer. */
export const InputFeed = evolve(InputFeedV2, (e) =>
	e.args("report", obj({ input: Place, read: Place, message: Place, persons: arr(PersonId), agents: arr(SessionId) })),
);

/** Has a session's worker report what it accepted, for the server: a session used while the plugin was off. */
export const InputCheck = threadSidebar.remote("input-check", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: { check: method() },
});

export const SettlementFields = { session: SessionId, settledAt: EpochMs, revision: int({ min: 0 }) };

/** That a session is settled, since when, and which settlement it is. */
export const Settlement = obj(SettlementFields);
export type Settlement = Static<typeof Settlement>;
