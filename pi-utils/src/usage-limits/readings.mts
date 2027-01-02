// The usage answers a server keeps: one request at a time per account, the last good numbers while the next ones fail,
// and a wait after each failure. All of it is stored too, so that a restart neither empties the page nor asks a
// provider that wants to be left alone. Who may see them is the caller's to check.

import { createHash } from "node:crypto";
import { askUsage } from "./ask.mts";
import { type UsageMachine, unlessAborted } from "./machine.mts";
import { antigravitySignIns, claudeSignIns, codexSignIns, type SignIn, sealedSignIn } from "./sign-in.mts";
import { claudeSnapshot } from "./snapshot.mts";
import type {
	Asked,
	KeptReading,
	MachineProvider,
	UsageAnswer,
	UsageProvider,
	UsageTrouble,
	UsageWindow,
} from "./types.mts";
import { endOf, runningWindows } from "./windows.mts";

const MINUTE = 60_000;
/**
 * How long an answer stands, a little less than a whole number of the card's reads, a minute apart. Anthropic refuses
 * one request a minute: two in eight were answered, with Claude Code asking for the same account beside.
 */
const KEPT_MS: Record<UsageProvider, number> = {
	claude: 5 * MINUTE - 5_000,
	codex: MINUTE - 5_000,
	antigravity: MINUTE - 5_000,
	google: 2 * MINUTE - 5_000,
};
/** And how long for a person who asks for new ones. Sooner than this, Anthropic refuses and nothing newer shows. */
const FRESH_MS: Record<UsageProvider, number> = {
	claude: MINUTE - 5_000,
	codex: 10_000,
	antigravity: 10_000,
	google: 10_000,
};
/** How often Claude Code's own numbers are looked for while there are no fresh ones. */
const LOOK_MS = MINUTE - 5_000;
/** How long a look at them may take. */
const READ_MS = 10_000;
/** No limit is longer, so no wait has to be. */
const WEEK = 7 * 24 * 60 * MINUTE;
/** How often a read starts over because the sign-in may have changed meanwhile. */
const TURNS = 5;

type Failure = {
	readonly why: string;
	readonly code: UsageTrouble;
	/** When it was told; unknown of one from before a restart, for a store that leaves it out. */
	readonly at?: number;
	/** Failed requests in a row. */
	readonly times: number;
	readonly until: number;
	/** The refused sign-in's token, hashed: another one is tried at once. */
	readonly refused?: string;
};

/** `since`: when the read that asked for them began. */
type Good = { readonly since: number; readonly at: number; readonly windows: readonly UsageWindow[] };

/**
 * What is known of one account's limits on one machine: never shown for another's. `left` counts how often another
 * account took its place: an answer asked for before that isn't kept.
 */
type Kept = {
	left: number;
	good?: Good;
	failure?: Failure;
	asking?: Promise<void>;
	/** When Claude Code's numbers were last looked for, and the time of the file then. */
	looked?: { readonly at: number; readonly changed?: number };
	/** A look under way, and whether the file was looked at for it. */
	looking?: Promise<boolean>;
};

/** Where the readings are stored: by the machine's and the provider's name. */
export type ReadingsStore = {
	readings(signIn: { machine: string; provider: string }): Promise<readonly KeptReading[]>;
	/** Replaces those of the sign-in. It keeps none that nobody may see any more: an answer may come after that. */
	keepReadings(kept: { machine: string; provider: string; readings: KeptReading[] }): Promise<unknown>;
};

/** A machine's sign-in with one provider: what is kept by account, and the newest look at whose it is. */
type Place = {
	readonly machine: string;
	readonly provider: UsageProvider;
	readonly accounts: Map<string, Kept>;
	current?: string;
	looks: number;
	newest: number;
	/** When `current` took another account's place, 0 if that wasn't seen: numbers of before may be the other's. */
	from: number;
	/** Something isn't stored yet. */
	changed: boolean;
	stored: Promise<void>;
};

/** The row that keeps `from`, apart from the accounts', which end on their own: no hash is empty. */
const NOBODY = "";

const digest = (token: string) => createHash("sha256").update(token).digest("base64");

/** How long to wait after `times` failed requests in a row. */
function waitAfter(provider: UsageProvider, asked: Extract<Asked, { kind: "failed" }>, times: number): number {
	// Up to a tenth longer, out of step with the other programs that ask for the same account.
	const doubled = (first: number, most: number) =>
		Math.round(Math.min(most, first * 2 ** Math.min(times - 1, 20)) * (1 + Math.random() / 10));
	if (asked.retryAfter !== undefined) return Math.min(WEEK, Math.max(MINUTE / 2, asked.retryAfter));
	// Anthropic names no time and answers again within some minutes.
	if (asked.status === 429 && provider === "claude") return doubled(2 * MINUTE, 10 * MINUTE);
	// Too many requests, or a sign-in that is refused: asking soon again doesn't help.
	if (asked.status === 429 || asked.status === 401 || asked.status === 403) return doubled(MINUTE, 30 * MINUTE);
	return doubled(10_000, 5 * MINUTE);
}

function isFresh({ good }: Kept, standing: number): boolean {
	const now = Date.now();
	// One from later than now: the clock was set back.
	if (good === undefined || good.since > now || now - good.since >= standing) return false;
	// A limit that was reset since has another share left.
	return !good.windows.some(({ resetsAt }) => resetsAt > good.at && resetsAt <= now);
}

/** Whether the next request has to wait; `token` is hashed, and none is known of an expired sign-in. */
function mustWait({ failure }: Kept, token: string | undefined): boolean {
	if (failure === undefined || Date.now() >= failure.until) return false;
	return failure.refused === undefined || failure.refused === token;
}

type Said = { readonly why: string; readonly code: UsageTrouble };

/** `failed`: why there are no newer numbers, and `next` when they are asked for again. */
function answerOf(kept: Kept | undefined, failed?: Said, next?: number): UsageAnswer {
	const good = kept?.good;
	const windows = good === undefined ? [] : runningWindows(good.windows, good.at, Date.now());
	if (failed === undefined && good !== undefined) return { kind: "ready", at: good.at, windows };
	const { why, code } = failed ?? { why: "The limits couldn't be read", code: "failed" };
	const again = next === undefined ? {} : { next };
	return good === undefined || windows.length === 0
		? { kind: "unavailable", why, code, ...again }
		: { kind: "ready", at: good.at, windows, failed: why, code, ...again };
}

/** The answer after a request, or while the next one has to wait. */
function askedAnswer(kept: Kept): UsageAnswer {
	const { failure } = kept;
	// A refused sign-in doesn't pass by itself: a time would promise that.
	return answerOf(kept, failure, failure?.refused === undefined ? failure?.until : undefined);
}

/** The numbers that still stand: a person may have asked for newer ones since, and been refused. */
function keptAnswer(kept: Kept): UsageAnswer {
	const { good, failure } = kept;
	return good !== undefined && (failure?.at ?? 0) > good.at ? askedAnswer(kept) : answerOf(kept);
}

/** Whose limits to read: `machine` names the place from others, and the store's rows after it. */
export type ReadingOf = { readonly machine: string; readonly store: ReadingsStore } & (
	| { readonly provider: MachineProvider; readonly host: UsageMachine }
	/** A sign-in of the host's own, which asks by itself: `machine` names that sign-in. */
	| { readonly provider: "google"; readonly ask: () => Promise<Asked> }
);

export type ReadOptions = {
	/** Ends this reader's wait alone. */
	readonly signal?: AbortSignal | undefined;
	/** When the read began. */
	readonly since?: number;
	/** A person asks for numbers newer than those that still stand. */
	readonly fresh?: boolean;
};

/** Reads a provider's limits for a caller who is allowed to. One of these for all readers of a server. */
export function usageReadings() {
	const signIns = { claude: claudeSignIns(), codex: codexSignIns(), antigravity: antigravitySignIns() };
	const places = new Map<string, Promise<Place>>();
	const placeOf = (machine: string, provider: UsageProvider, store: ReadingsStore): Promise<Place> => {
		const key = `${machine}\n${provider}`;
		let place = places.get(key);
		if (place === undefined) {
			place = restored(machine, provider, store);
			places.set(key, place);
			place.catch(() => places.delete(key));
		}
		return place;
	};

	return async (
		at: ReadingOf,
		{ signal, since = Date.now(), fresh = false }: ReadOptions = {},
	): Promise<UsageAnswer> => {
		const { machine, provider, store } = at;
		const place = await unlessAborted(placeOf(machine, provider, store), signal);
		const standing = (fresh ? FRESH_MS : KEPT_MS)[provider];
		const readSignIn = async (): Promise<SignIn> =>
			at.provider === "google" ? sealedSignIn("google") : signIns[at.provider].read(machine, at.host, signal);
		const request = (signIn: { readonly token: string; readonly workspace?: string }) =>
			at.provider === "google" ? at.ask() : askUsage(at.host, at.provider, signIn);
		/** The sign-in now; `undefined` when a later look has already told of another one. */
		const look = async () => {
			const order = ++place.looks;
			const found = await readSignIn();
			if (found.account === undefined) return found;
			if (order < place.newest) return (found.account ?? undefined) === place.current ? found : undefined;
			place.newest = order;
			switchTo(place, found.account);
			void save(place, store);
			return found;
		};
		const keptOf = (account: string | undefined) => (account === undefined ? undefined : place.accounts.get(account));

		/** The account whose sign-in was renewed for this read: once is enough. */
		let tried: string | undefined;
		for (let turn = 0; turn < TURNS; turn++) {
			// Also for a kept answer: the sign-in may be another account's by now.
			const found = await look();
			if (found === undefined) continue;
			// One that can't be read may still be the last one seen.
			if (found.kind === "none") return answerOf(keptOf(place.current), found);
			const kept = keptOf(found.account);
			if (kept === undefined) continue;
			// Numbers a look just brought may not be stored yet.
			if (kept.looking === undefined && isFresh(kept, standing)) return keptAnswer(kept);
			if (at.provider === "claude") {
				// Shared, or a second card would ask Anthropic while the first still reads.
				kept.looking ??= lookForSnapshot(place, found.account, kept, at.host, store).finally(() => {
					delete kept.looking;
				});
				// The sign-in may be another's by now, whether or not there were numbers: from the start.
				if (await unlessAborted(kept.looking, signal)) continue;
			}
			const token = found.kind === "valid" ? digest(found.token) : undefined;
			// Before a renewal too: Codex asks for the limits itself as it renews.
			if (mustWait(kept, token)) return askedAnswer(kept);
			if (found.kind === "expired") {
				if (at.provider === "google") return answerOf(kept);
				const { renewed, notRenewed } = signIns[at.provider];
				if (tried === found.account) return answerOf(kept, notRenewed);
				const none = await renewed(machine, at.host, found.account, signal);
				const after = await look();
				if (none === undefined) tried = found.account;
				if (none === undefined || after === undefined || after.kind === "valid") continue;
				// The attempt was about another account's sign-in than the one there now.
				if (after.account !== undefined && after.account !== (none.account ?? found.account)) continue;
				return answerOf(keptOf(place.current), none);
			}
			// Not ended by a reader who leaves: the others wait for the same request.
			kept.asking ??= ask(place, kept, () => request(found), digest(found.token), since, store);
			await unlessAborted(kept.asking, signal);
			// The answer may be the one to another token's request, or come after the account changed.
			const after = await look();
			if (after === undefined) continue;
			if (after.kind === "none") return answerOf(keptOf(place.current), after);
			const refused = kept.failure?.refused;
			const answered = kept.good !== undefined || kept.failure !== undefined;
			if (after.account !== found.account || !answered) continue;
			if (refused !== undefined && after.kind === "valid" && refused !== digest(after.token)) continue;
			return askedAnswer(kept);
		}
		return { kind: "unavailable", why: "The sign-in keeps changing", code: "failed" };
	};
}

/** A place as it was stored; whose sign-in is there now, only the machine tells. */
async function restored(machine: string, provider: UsageProvider, store: ReadingsStore): Promise<Place> {
	const rows = await store.readings({ machine, provider });
	const accounts = new Map<string, Kept>();
	const now = Date.now();
	for (const { account, until, good, failure } of rows) {
		// One that ended may be of an account long gone, and would pass for a change of it.
		if (account === NOBODY || until <= now) continue;
		accounts.set(account, {
			left: 0,
			...(good === undefined ? {} : { good }),
			...(failure === undefined ? {} : { failure: { ...failure, code: failure.code ?? "failed" } }),
		});
	}
	const from = Math.max(0, ...rows.map((row) => row.from));
	return { machine, provider, accounts, looks: 0, newest: 0, from, changed: false, stored: Promise.resolve() };
}

/** Stores what changed, one write after the other. Never rejects: the numbers are right without it. */
function save(place: Place, store: ReadingsStore): Promise<void> {
	if (!place.changed) return place.stored;
	place.changed = false;
	const { machine, provider, from } = place;
	const readings = [...place.accounts].flatMap(([account, { good, failure }]): KeptReading[] => {
		if (good === undefined && failure === undefined) return [];
		const ends = (good?.windows ?? []).map(({ resetsAt, seconds }) => endOf({ resetsAt, seconds }, good?.at ?? 0));
		return [
			{
				account,
				from: 0,
				until: Math.max(failure?.until ?? 0, ...ends),
				...(good === undefined ? {} : { good: { ...good, windows: [...good.windows] } }),
				...(failure === undefined ? {} : { failure }),
			},
		];
	});
	// Numbers from before `from` have all ended a week later, and then it says nothing any more.
	if (from > 0) readings.push({ account: NOBODY, from, until: from + WEEK });
	place.stored = place.stored
		.then(() => store.keepReadings({ machine, provider, readings }))
		.then(
			() => {},
			(error) => {
				// With the next read.
				place.changed = true;
				console.error(`usage limits: the ${provider} limits couldn't be stored:`, error);
			},
		);
	return place.stored;
}

/** Takes and stores Claude Code's own numbers if they are newer than what is kept; whether it looked. Never rejects. */
async function lookForSnapshot(
	place: Place,
	account: string,
	kept: Kept,
	machine: UsageMachine,
	store: ReadingsStore,
): Promise<boolean> {
	const now = Date.now();
	if (kept.looked !== undefined && now - kept.looked.at < LOOK_MS) return false;
	const known = kept.looked?.changed;
	kept.looked = { at: now, ...(known === undefined ? {} : { changed: known }) };
	const { left } = kept;
	// No reader's signal: one that leaves must not end it for the others.
	const signal = AbortSignal.timeout(READ_MS);
	// The wait ends with the signal, also where a stalled disk keeps the read itself from noticing.
	const { changed, snapshot } = await unlessAborted(claudeSnapshot(machine, account, known, signal), signal).catch(
		() => ({ changed: undefined, snapshot: undefined }),
	);
	if (changed !== undefined) kept.looked = { at: now, changed };
	if (snapshot === undefined || kept.left !== left || place.current !== account) return true;
	if (snapshot.at <= Math.max(place.from, kept.good?.at ?? 0)) return true;
	kept.good = { since: snapshot.at, ...snapshot };
	place.changed = true;
	await save(place, store);
	return true;
}

/** Makes `account` the one signed in (`null`: nobody): of others only a wait stays, for when they come back. */
function switchTo(place: Place, account: string | null): void {
	const others = [...place.accounts.keys()].some((each) => each !== account);
	if (place.current === undefined ? others : place.current !== account) {
		place.from = Date.now();
		place.changed = true;
	}
	for (const [other, kept] of place.accounts) {
		if (other === account) continue;
		if (other === place.current) kept.left++;
		if (kept.good !== undefined) place.changed = true;
		delete kept.good;
		if (kept.asking === undefined && !mustWait(kept, kept.failure?.refused)) {
			if (kept.failure !== undefined) place.changed = true;
			place.accounts.delete(other);
		}
	}
	if (account === null) {
		delete place.current;
		return;
	}
	place.current = account;
	if (!place.accounts.has(account)) place.accounts.set(account, { left: 0 });
}

async function ask(
	place: Place,
	kept: Kept,
	request: () => Promise<Asked>,
	/** The token it is sent with, hashed. */
	token: string,
	since: number,
	store: ReadingsStore,
): Promise<void> {
	const { provider } = place;
	const at = Date.now();
	const { left } = kept;
	const asked = await request().catch(
		(): Asked => ({ kind: "failed", why: "The limits couldn't be read", code: "failed" }),
	);
	delete kept.asking;
	place.changed = true;
	if (asked.kind === "answered") {
		if (kept.left === left) kept.good = { since, at, windows: asked.windows };
		delete kept.failure;
		await save(place, store);
		return;
	}
	if (asked.signedOut) delete kept.good;
	const times = (kept.failure?.times ?? 0) + 1;
	const refused = asked.status === 401 || asked.status === 403;
	kept.failure = {
		why: asked.why,
		code: asked.code,
		at: Date.now(),
		times,
		until: Date.now() + waitAfter(provider, asked, times),
		...(refused ? { refused: token } : {}),
	};
	await save(place, store);
}
