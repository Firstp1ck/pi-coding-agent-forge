// The usage answers the server keeps, in memory only: one request at a time per account, the last good numbers while
// the next ones fail, and a wait after each failure. Who may see them is `Overview`'s to check.

import { createHash } from "node:crypto";
import { awaitWithContext, type Context } from "@earendil-works/pi-roam/v1";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import type { Usage, UsageProvider, UsageWindow } from "./contract.ts";
import { type Asked, askUsage } from "./usage.ts";
import { claudeSignIns, codexSignIns } from "./usage-sign-in.ts";
import { runningWindows } from "./usage-windows.ts";

/** How long an answer is kept: less than the minute between a card's reads, so that each of them brings new numbers. */
const KEPT_MS = 55_000;
const MINUTE = 60_000;
/** No limit is longer, so no wait has to be. */
const WEEK = 7 * 24 * 60 * MINUTE;
/** How often a read starts over because the sign-in changed meanwhile. */
const TURNS = 4;

type Failure = {
	readonly why: string;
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
type Kept = { left: number; good?: Good; failure?: Failure; asking?: Promise<void> };

/** A machine's sign-in with one provider: what is kept by account, and the newest look at whose it is. */
type Place = { readonly accounts: Map<string, Kept>; current?: string; looks: number; newest: number };

const digest = (token: string) => createHash("sha256").update(token).digest("base64");

/** How long to wait after `times` failed requests in a row. */
export function waitAfter(asked: Extract<Asked, { kind: "failed" }>, times: number): number {
	const doubled = (first: number, most: number) => Math.min(most, first * 2 ** Math.min(times - 1, 20));
	if (asked.retryAfter !== undefined) return Math.min(WEEK, Math.max(MINUTE / 2, asked.retryAfter));
	// Too many requests, or a sign-in that is refused: asking soon again doesn't help.
	if (asked.status === 429 || asked.status === 401 || asked.status === 403) return doubled(MINUTE, 30 * MINUTE);
	return doubled(10_000, 5 * MINUTE);
}

function isFresh({ good, failure }: Kept): boolean {
	const now = Date.now();
	if (good === undefined || failure !== undefined || now - good.since >= KEPT_MS) return false;
	// A limit that was reset since has another share left.
	return !good.windows.some(({ resetsAt }) => resetsAt > good.at && resetsAt <= now);
}

/** Whether the next request has to wait; `token` is hashed, and none is known of an expired sign-in. */
function mustWait({ failure }: Kept, token: string | undefined): boolean {
	if (failure === undefined || Date.now() >= failure.until) return false;
	return failure.refused === undefined || failure.refused === token;
}

function answerOf(kept: Kept | undefined, failed?: string): Usage {
	const good = kept?.good;
	const windows = good === undefined ? [] : runningWindows(good.windows, good.at, Date.now());
	if (failed === undefined && good !== undefined) return { kind: "ready", at: good.at, windows };
	const why = failed ?? "The limits couldn't be read";
	return good === undefined || windows.length === 0
		? { kind: "unavailable", why }
		: { kind: "ready", at: good.at, windows, failed: why };
}

/** Reads `provider`'s limits with the sign-in on `machine`, for a read that began at `since` and is allowed to. */
export function usageReadings() {
	const signIns = { claude: claudeSignIns(), codex: codexSignIns() };
	const places = new Map<string, Place>();

	return async (
		machine: string,
		provider: UsageProvider,
		host: MachineHost,
		context: Context,
		since = Date.now(),
	): Promise<Usage> => {
		const key = `${machine}\n${provider}`;
		const place = places.get(key) ?? { accounts: new Map<string, Kept>(), looks: 0, newest: 0 };
		places.set(key, place);
		const { read, renewed, notRenewed } = signIns[provider];
		/** The sign-in now; `undefined` when a later look has already told of another one. */
		const look = async () => {
			const order = ++place.looks;
			const found = await read(machine, host, context);
			if (found.account === undefined) return found;
			if (order < place.newest) return (found.account ?? undefined) === place.current ? found : undefined;
			place.newest = order;
			switchTo(place, found.account);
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
			if (found.kind === "none") return answerOf(keptOf(place.current), found.why);
			const kept = keptOf(found.account);
			if (kept === undefined) continue;
			if (isFresh(kept)) return answerOf(kept);
			const token = found.kind === "valid" ? digest(found.token) : undefined;
			// Before a renewal too: Codex asks for the limits itself as it renews.
			if (mustWait(kept, token)) return answerOf(kept, kept.failure?.why);
			if (found.kind === "expired") {
				if (tried === found.account) return answerOf(kept, notRenewed);
				const none = await renewed(machine, host, found.account, context);
				const after = await look();
				if (none === undefined) tried = found.account;
				if (none === undefined || after === undefined || after.kind === "valid") continue;
				// The attempt was about another account's sign-in than the one there now.
				if (after.account !== undefined && after.account !== (none.account ?? found.account)) continue;
				return answerOf(keptOf(place.current), none.why);
			}
			// Not ended by a reader who leaves: the others wait for the same request.
			kept.asking ??= ask(kept, host, provider, found, since);
			await awaitWithContext(kept.asking, context);
			// The answer may be the one to another token's request, or come after the account changed.
			const after = await look();
			if (after === undefined) continue;
			if (after.kind === "none") return answerOf(keptOf(place.current), after.why);
			const refused = kept.failure?.refused;
			const answered = kept.good !== undefined || kept.failure !== undefined;
			if (after.account !== found.account || !answered) continue;
			if (refused !== undefined && after.kind === "valid" && refused !== digest(after.token)) continue;
			return answerOf(kept, kept.failure?.why);
		}
		return { kind: "unavailable", why: "The sign-in keeps changing" };
	};
}

/** Makes `account` the one signed in (`null`: nobody): of others only a wait stays, for when they come back. */
function switchTo(place: Place, account: string | null): void {
	for (const [other, kept] of place.accounts) {
		if (other === account) continue;
		if (other === place.current) kept.left++;
		delete kept.good;
		if (kept.asking === undefined && !mustWait(kept, kept.failure?.refused)) place.accounts.delete(other);
	}
	if (account === null) {
		delete place.current;
		return;
	}
	place.current = account;
	if (!place.accounts.has(account)) place.accounts.set(account, { left: 0 });
}

async function ask(
	kept: Kept,
	host: MachineHost,
	provider: UsageProvider,
	signIn: { readonly token: string; readonly workspace?: string },
	since: number,
): Promise<void> {
	const at = Date.now();
	const { left } = kept;
	const asked = await askUsage(host, provider, signIn);
	delete kept.asking;
	if (asked.kind === "answered") {
		if (kept.left === left) kept.good = { since, at, windows: asked.windows };
		delete kept.failure;
		return;
	}
	const times = (kept.failure?.times ?? 0) + 1;
	const refused = asked.status === 401 || asked.status === 403;
	kept.failure = {
		why: asked.why,
		times,
		until: Date.now() + waitAfter(asked, times),
		...(refused ? { refused: digest(signIn.token) } : {}),
	};
}
