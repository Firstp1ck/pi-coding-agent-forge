// What the plugin keeps: project scripts (per machine and project folder), the runs started from them, which people
// allowed their subscription's usage to be read on which machine, and its last numbers. It checks no caller: `Overview`
// does.

import {
	and,
	arr,
	bool,
	epochNow,
	eq,
	type FacetHost,
	int,
	json,
	lte,
	method,
	num,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	query,
	type Static,
	str,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { overviewPlugin } from "./plugin.ts";

/** A project is a machine and a folder: the main checkout of a repository, else the session's folder. */
const PROJECT = { machine: str(), project: str() };

export const SavedScript = obj({ id: str(), name: str(), command: str() });
export const KeptRun = obj({ run: str(), name: str(), command: str(), pid: int(), at: int() });
export type KeptRun = Static<typeof KeptRun>;

/** A machine's sign-in with one provider. */
const SIGN_IN = { machine: str(), provider: str() };

/**
 * What a stored cell holds. Apart from the contract's `UsageWindow` on purpose: a change here needs a new version of the
 * cell, or the store no longer opens.
 */
const KeptNumbers = obj({
	since: int(),
	at: int(),
	windows: arr(
		obj({
			id: str(),
			label: str(),
			kind: oneOf("session", "weekly", "model"),
			used: num(),
			resetsAt: int(),
			seconds: int(),
		}),
	),
});
const KeptFailure = obj({ why: str(), times: int(), until: int(), refused: opt(str()) });

/**
 * One account's limits: the last good numbers and the wait after a failure. `account` and `refused` are hashes. `from`:
 * when the account took another's place, 0 if that wasn't seen; kept under no account when nothing else is. `until`: when none of it says anything any more.
 */
export const KeptReading = obj({
	account: str(),
	from: int(),
	until: int(),
	good: opt(KeptNumbers),
	failure: opt(KeptFailure),
});
export type KeptReading = Static<typeof KeptReading>;

export const Store = overviewPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		scripts: method(obj(PROJECT), arr(SavedScript)),
		saveScript: method(obj({ ...PROJECT, id: str(), name: str(), command: str() })),
		removeScript: method(obj({ ...PROJECT, id: str() })),
		runs: method(obj(PROJECT), arr(KeptRun)),
		addRun: method(obj({ ...PROJECT, run: str(), name: str(), command: str(), pid: int(), at: int() })),
		removeRun: method(obj({ ...PROJECT, run: str() })),
		allowed: method(obj({ person: str(), machine: str(), provider: str() }), obj({ on: bool() })),
		allow: method(obj({ person: str(), machine: str(), provider: str(), on: bool() })),
		readings: method(obj(SIGN_IN), arr(KeptReading)),
		/** Replaces a sign-in's readings, and keeps none once nobody allows them any more. */
		keepReadings: method(obj({ ...SIGN_IN, readings: arr(KeptReading) })),
	},
});

const Scripts = overviewPlugin.table("scripts", {
	version: 1,
	columns: { ...PROJECT, id: str(), name: str(), command: str(), at: int() },
	key: ["machine", "project", "id"],
});

const Runs = overviewPlugin.table("runs", {
	version: 1,
	columns: { ...PROJECT, run: str(), name: str(), command: str(), pid: int(), at: int() },
	key: ["machine", "project", "run"],
});

const Allowed = overviewPlugin.table("allowed", {
	version: 1,
	columns: { person: str(), machine: str(), provider: str(), at: int() },
	key: ["person", "machine", "provider"],
});

const Readings = overviewPlugin.table("usage-readings", {
	version: 1,
	columns: {
		...SIGN_IN,
		account: str(),
		from: int(),
		until: int(),
		good: opt(json(KeptNumbers, { version: 1 })),
		failure: opt(json(KeptFailure, { version: 1 })),
	},
	key: ["machine", "provider", "account"],
});

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Store, (_params, self) => {
		const scripts = self.table(Scripts);
		const runs = self.table(Runs);
		const allowed = self.table(Allowed);
		const readings = self.table(Readings);
		type Tx = Parameters<Parameters<typeof self.tx>[0]>[0];
		type SignIn = { readonly machine: string; readonly provider: string };
		// A transaction's queries don't see its own writes: everything is read before the first of them.
		const peopleOf = async (tx: Tx, { machine, provider }: SignIn) => {
			const people: string[] = [];
			const all = query(Allowed).where((c) => and(eq(c.machine, machine), eq(c.provider, provider)));
			for await (const { person } of tx.rows(allowed, all)) people.push(person);
			return people;
		};
		const accountsOf = async (tx: Tx, { machine, provider }: SignIn) => {
			const accounts: string[] = [];
			const all = query(Readings).where((c) => and(eq(c.machine, machine), eq(c.provider, provider)));
			for await (const { account } of tx.rows(readings, all)) accounts.push(account);
			return accounts;
		};
		return {
			scripts: ({ machine, project }, ctx) =>
				self.tx(async (tx) => {
					const found: { id: string; name: string; command: string; at: number }[] = [];
					const mine = query(Scripts).where((c) => and(eq(c.machine, machine), eq(c.project, project)));
					for await (const row of tx.rows(scripts, mine)) found.push(row);
					return found.sort((a, b) => a.at - b.at).map(({ id, name, command }) => ({ id, name, command }));
				}, ctx),
			saveScript: ({ machine, project, id, name, command }, ctx) =>
				self.tx(async (tx) => {
					const key = { machine, project, id: id === "" ? uuidv7() : id };
					const before = await tx.get(scripts, key);
					tx.put(scripts, { ...key, name, command, at: before?.at ?? epochNow() });
					return null;
				}, ctx),
			removeScript: ({ machine, project, id }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(scripts, { machine, project, id });
					return null;
				}, ctx),
			runs: ({ machine, project }, ctx) =>
				self.tx(async (tx) => {
					const found: KeptRun[] = [];
					const mine = query(Runs).where((c) => and(eq(c.machine, machine), eq(c.project, project)));
					for await (const { machine: _, project: __, ...row } of tx.rows(runs, mine)) found.push(row);
					return found.sort((a, b) => b.at - a.at);
				}, ctx),
			addRun: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(runs, row);
					return null;
				}, ctx),
			removeRun: ({ machine, project, run }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(runs, { machine, project, run });
					return null;
				}, ctx),
			allowed: (key, ctx) => self.tx(async (tx) => ({ on: (await tx.get(allowed, key)) !== undefined }), ctx),
			allow: ({ on, ...key }, ctx) =>
				self.tx(async (tx) => {
					const { person, machine, provider } = key;
					const left = on || (await peopleOf(tx, key)).some((each) => each !== person);
					const ended = left ? [] : await accountsOf(tx, key);
					if (on) tx.put(allowed, { ...key, at: epochNow() });
					else tx.delete(allowed, key);
					for (const account of ended) tx.delete(readings, { machine, provider, account });
					return null;
				}, ctx),
			readings: ({ machine, provider }, ctx) =>
				self.tx(async (tx) => {
					const found: KeptReading[] = [];
					const mine = query(Readings).where((c) => and(eq(c.machine, machine), eq(c.provider, provider)));
					for await (const { machine: _, provider: __, ...row } of tx.rows(readings, mine)) found.push(row);
					return found;
				}, ctx),
			keepReadings: ({ readings: rows, ...signIn }, ctx) =>
				self.tx(async (tx) => {
					// An answer may come after the last person stopped it.
					const kept = (await peopleOf(tx, signIn)).length > 0 ? rows : [];
					const gone = (await accountsOf(tx, signIn))
						.filter((account) => !kept.some((row) => row.account === account))
						.map((account) => ({ ...signIn, account }));
					// And those of a machine that is never read again.
					const old = query(Readings).where((c) => lte(c.until, epochNow()));
					for await (const { machine, provider, account } of tx.rows(readings, old))
						if (machine !== signIn.machine || provider !== signIn.provider)
							gone.push({ machine, provider, account });
					for (const key of gone) tx.delete(readings, key);
					for (const row of kept) tx.put(readings, { ...signIn, ...row });
					return null;
				}, ctx),
		};
	});
}
