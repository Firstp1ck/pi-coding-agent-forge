// Snoozed: a session one person put off until a time, for them alone. The record is the server's. The person's own mark
// beside it only lets Pi's lists find the session: it hides nothing by itself.

import { arr, bool, EpochMs, method, obj, PersonId, SelectionRow, Server, SessionId, type Static, str, whileFollowed, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { threadSidebar } from "./plugin.ts";

/** That the person has a snooze on a session, or had one: true without a record says nothing. */
export const SNOOZED = threadSidebar.mark("snoozed", bool(), false);

/** The time of a snooze that ends by hand only: the last one a `Date` can say. */
export const FOREVER = 8_640_000_000_000_000 as EpochMs;

/** One person's snooze: `at` names it, `until` is never after it once a failure ended it, `failed` says that the session's last run had failed already. */
export const Snooze = obj({ session: SessionId, until: EpochMs, at: EpochMs, failed: bool() });
export type Snooze = Static<typeof Snooze>;

/** Snoozes a session for the person who asks, and wakes it: for whoever sees it, as nobody else's list changes. */
export const Snoozing = threadSidebar.remote("snoozing", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	methods: {
		/** Until `until`, instead of an earlier snooze. */
		snooze: method(obj({ until: EpochMs })),
		/** Ends the snooze made at `at`; a newer one stays. */
		wake: method(obj({ at: EpochMs })),
	},
});

const SnoozedRow = obj({ until: EpochMs, at: EpochMs, row: SelectionRow });

/**
 * The reader's snoozed sessions under `workspace`, the next to wake first, and the `woken` ones: due, failed or asking
 * them something since. A woken one stays here until they looked at it. A message ends a snooze at once.
 */
export const SnoozedShelf = threadSidebar.remote("snoozed-shelf", {
	version: 1,
	params: { screen: str({ max: 200 }), workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	state: { page: whileFollowed(obj({ rows: arr(SnoozedRow), woken: arr(SnoozedRow) })) },
});
