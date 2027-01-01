// What the plugin's server and page share about its lists. All come from Pi's own Selections as their reader may see
// them: the active and the working sessions without the settled ones (`Shelf`), and the settled ones (`SettledShelf`),
// for which the whole list is read, only while a person has that shelf open.

import {
	allOf,
	anyOf,
	arr,
	attention,
	bool,
	int,
	marked,
	method,
	nul,
	obj,
	oneOf,
	SelectionRow,
	Server,
	SessionId,
	type Static,
	str,
	union,
	whileFollowed,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { threadSidebar } from "./plugin.ts";
import { Settlement, SettlementFields } from "./settlement.ts";
import { SNOOZED } from "./snooze.ts";

/** The Coding app's own pin, by its documented name: its row menu sets it, these lists only read it. */
export const PINNED = { name: "pi.coding.pinned" } as const;

/** Every session but the working ones; pinned ones first, working or not. The newest activity first. */
export const Threads = threadSidebar.selection("threads", {
	kinds: [SessionWorkspace],
	depth: "below",
	where: anyOf(marked(PINNED, true), attention("none", "needs-you", "failed")),
	sort: [
		{ by: "mark", mark: PINNED.name, dir: "desc" },
		{ by: "touchedAt", dir: "desc" },
	],
});

/** The sessions working now that aren't pinned: the Working shelf. */
export const Working = threadSidebar.selection("working", {
	kinds: [SessionWorkspace],
	depth: "below",
	where: allOf(marked(PINNED, false), attention("working")),
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** The sessions the reader snoozed, whatever they do now. */
export const Snoozed = threadSidebar.selection("snoozed", {
	kinds: [SessionWorkspace],
	depth: "below",
	where: marked(SNOOZED, true),
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** Every session: what the open Settled shelf is found in. Pi can't select by what a plugin knows. */
export const Every = threadSidebar.selection("every", {
	kinds: [SessionWorkspace],
	depth: "below",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/**
 * The latest sessions, whatever they do: what the ones that wait for an answer are found in. Apart from `Every`, as it is
 * held for the page's life and read no further than a budget, and that one to its end, only while Settled is open.
 */
export const Latest = threadSidebar.selection("latest", {
	kinds: [SessionWorkspace],
	depth: "below",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

const PARAMS = { screen: str({ max: 200 }), workspace: WorkspaceId };

/**
 * The active sessions under `workspace`, or the working ones, as the person holding it sees them: Pi's own list without
 * the settled sessions and the reader's snoozed ones, woken ones among them (`SnoozedShelf`). `count` are those found so far; `counted`: the whole list was looked through. `moreAfter` is
 * true until then, also where a page stays short because many settled sessions came first. `settledPins`: the reader's
 * pinned sessions that are settled, which another shelf draws.
 */
export const Shelf = threadSidebar.remote("shelf", {
	version: 1,
	params: { ...PARAMS, shelf: oneOf("active", "working") },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		page: whileFollowed(
			obj({ rows: arr(SelectionRow), moreAfter: bool(), count: int(), counted: bool(), settledPins: arr(WorkspaceId) }),
		),
	},
	methods: { more: method() },
});

/**
 * The sessions under `workspace` that wait for an answer the person holding it can give, whatever Pi says they do, the
 * newest question first. Without the settled ones; a snoozed one is in it too, as the page parts those. They are looked
 * for among the latest sessions only: one further back stays where it is in the other lists.
 */
export const NeededShelf = threadSidebar.remote("needed-shelf", {
	version: 1,
	params: PARAMS,
	hostAddress: () => Server(),
	admission: obj({}),
	state: { page: whileFollowed(obj({ rows: arr(SelectionRow) })) },
});

/** A settled session as its reader's own list has it. */
export const SettledRow = obj({ ...SettlementFields, row: SelectionRow });
export type SettledRow = Static<typeof SettledRow>;

/**
 * The settled sessions under `workspace` that the person holding it may see, newest settled first. Pi's list is read to
 * its end for it, on the server and as that person, so nothing here depends on a session they may not see. Until then
 * `counted` is false and nothing else is said; from then on `count` is all of them and `rows` the pages asked for.
 *
 * Held only while the shelf is open, and let go of at once (`linger: false`): that ends the reading.
 */
export const SettledShelf = threadSidebar.remote(
	"settled-shelf",
	{
		version: 1,
		params: PARAMS,
		hostAddress: () => Server(),
		admission: obj({}),
		state: { page: whileFollowed(obj({ rows: arr(SettledRow), moreAfter: bool(), count: int(), counted: bool() })) },
		methods: { more: method() },
	},
	{ linger: false },
);

/** One session's settlement under `workspace`, for whoever is present in it: the open session's, wherever it stands. */
export const SettledOne = threadSidebar.remote("settled-one", {
	version: 1,
	params: { workspace: WorkspaceId, session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { settlement: union([Settlement, nul()]) },
});
