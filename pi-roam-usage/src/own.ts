// What the facets share: `Usage { machine }`, which the page reads a machine's usage through, and the shapes it
// answers. Data only: every facet imports it.

import {
	arr,
	bool,
	int,
	lit,
	method,
	num,
	obj,
	oneOf,
	opt,
	Server,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { usagePlugin } from "./plugin.ts";

/** The programs whose histories are read, in the order they are listed (`scan.ts` holds the same). */
export const SOURCES = ["codex", "claude", "antigravity", "pi", "pi-roam"] as const;
export const Source = oneOf(...SOURCES);
export type Source = Static<typeof Source>;

// How the reader writes a record. It is a program of its own, which a facet can't import: `scan.ts` holds the same, and
// a test compares them.
/** Times are quarters of an hour. */
export const QUARTER_MS = 15 * 60_000;
/** A record says how many of these its prompt was over: from some of them on, some models cost more. */
export const PROMPT_STEPS = [32_000, 100_000, 128_000, 200_000, 256_000, 272_000, 512_000] as const;
export const SPEEDS = ["standard", "fast", "ultrafast"] as const;

export const RANGES = ["24h", "7d", "30d", "90d"] as const;
export const Range = oneOf(...RANGES);
export type Range = Static<typeof Range>;

const tokens = int({ min: 0 });

/** What one model used in one period, and what its tokens cost at the prices its maker asks for the API, in dollars. */
export const Used = obj({
	source: Source,
	model: str(),
	/** One of the report's `periods`, by its place there. */
	period: int({ min: 0 }),
	/** Not from the cache. */
	input: tokens,
	cacheRead: tokens,
	cacheWrite: tokens,
	/** With the thinking. */
	output: tokens,
	thinking: tokens,
	inputCost: num(),
	cacheReadCost: num(),
	cacheWriteCost: num(),
	outputCost: num(),
	/** Recorded by the program for a model without a known price, so not told apart by type. */
	otherCost: num(),
	/** What the tokens from the cache would have cost more without it. */
	saved: num(),
	/** Tokens from the cache whose price isn't known, so `saved` leaves them out. */
	unsaved: tokens,
	/** Tokens nobody knows a price of: the costs leave them out. */
	unpriced: tokens,
});
export type Used = Static<typeof Used>;

export const Report = obj({
	/** Days as `2026-12-30`; within `24h` the starts of its hours, in milliseconds. */
	periods: arr(str()),
	used: arr(Used),
	/** The programs with a history on the machine, their sessions within the range, and files that can't be read. */
	sources: arr(obj({ source: Source, sessions: int({ min: 0 }), failed: int({ min: 0 }) })),
	/** When the price list was read; 0: never. */
	pricesAt: int({ min: 0 }),
});
export type Report = Static<typeof Report>;

/** `reading`: ask again; `done` and `total` are bytes. */
export const History = union([
	/** `newer`: what was used since is being read; ask again, with `shown`. */
	obj({ kind: lit("ready"), report: Report, newer: bool() }),
	obj({ kind: lit("reading"), done: int({ min: 0 }), total: int({ min: 0 }) }),
	obj({ kind: lit("failed"), why: oneOf("node", "failed") }),
]);
export type History = Static<typeof History>;

export const ACCOUNTS = ["codex", "claude", "antigravity"] as const;
/** The programs whose subscription's limits can be asked for. */
export const Account = oneOf(...ACCOUNTS);
export type Account = Static<typeof Account>;

/** One limit of a subscription: the share used (0 to 100), when it starts again (0: unknown) and how long it runs. */
export const Limit = obj({
	id: str(),
	kind: oneOf("session", "weekly", "monthly", "other"),
	/** What it is for, where a subscription has several of a kind: a model, or a group of them. */
	scope: opt(str()),
	used: num(),
	resetsAt: int({ min: 0 }),
	seconds: int({ min: 0 }),
});
export type Limit = Static<typeof Limit>;

/** Why an account's limits can't be told: words of the page's catalog, or the status its server answered. */
export const Trouble = oneOf("expired", "no-subscription", "refused", "unreadable", "failed", "old-version");
export type Trouble = Static<typeof Trouble>;

export const Limits = union([
	/** No sign-in of the program on the machine. */
	obj({ kind: lit("none") }),
	/** There is one, and the person has not allowed it to be used. */
	obj({ kind: lit("off") }),
	obj({ kind: lit("unavailable"), why: Trouble }),
	obj({ kind: lit("ready"), limits: arr(Limit), at: int() }),
]);
export type Limits = Static<typeof Limits>;

/** The usage of the account a machine's connection runs as, for a person who may use (Use) the machine at Pi. */
export const Usage = usagePlugin.remote("usage", {
	version: 1,
	params: { machine: MachineId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		history: method(
			obj({
				range: Range,
				/** The time the range ends, and the zone its days are in: the reader's. */
				until: int({ min: 0 }),
				timeZone: str({ min: 1, max: 100 }),
				/** Read what is new even if it was read a moment ago. */
				fresh: bool(),
				/** The reader has the last answer, and waits for the next. */
				shown: bool(),
			}),
			History,
		),
		limits: method(obj({ account: Account, fresh: bool() }), Limits),
		/** Allows, or stops, asking for `account`'s limits with its sign-in on the machine, for this person. */
		allow: method(obj({ account: Account, on: bool() })),
	},
});
