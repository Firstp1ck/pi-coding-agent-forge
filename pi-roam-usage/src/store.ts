// What the plugin keeps: who allowed which sign-in on which machine to be used, its last limits, and the last price
// list. It checks no caller: `Usage` does.

import {
	and,
	bool,
	epochNow,
	eq,
	type FacetHost,
	int,
	lte,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	query,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { usagePlugin } from "./plugin.ts";

const ALLOWED = { person: str(), machine: str(), account: str() };
const SIGN_IN = { machine: str(), account: str() };
const PriceList = obj({ at: int(), text: str() });

export const Store = usagePlugin.local("store", {
	version: 1,
	params: {},
	members: {
		allowed: method(obj(ALLOWED), bool()),
		allow: method(obj({ ...ALLOWED, on: bool() })),
		/** A sign-in's last limits as the readings' own text; `""`: none. */
		readings: method(obj(SIGN_IN), str()),
		/** Replaces them, and keeps none once nobody allows them any more. `until`: when they say nothing any more. */
		keepReadings: method(obj({ ...SIGN_IN, text: str(), until: int() })),
		prices: method(obj({}), union([PriceList, nul()])),
		keepPrices: method(PriceList),
	},
});

const Allowed = usagePlugin.table("allowed", {
	version: 1,
	columns: { ...ALLOWED, at: int() },
	key: ["person", "machine", "account"],
});

const Readings = usagePlugin.table("limits", {
	version: 1,
	columns: { ...SIGN_IN, text: str(), until: int() },
	key: ["machine", "account"],
});

const Prices = usagePlugin.table("prices", {
	version: 1,
	columns: { list: str(), at: int(), text: str() },
	key: ["list"],
});
const LIST = { list: "litellm" };

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Store, (_params, self) => {
		const allowed = self.table(Allowed);
		const readings = self.table(Readings);
		const prices = self.table(Prices);
		type Tx = Parameters<Parameters<typeof self.tx>[0]>[0];
		// A transaction's queries don't see its own writes: everything is read before the first of them.
		const peopleOf = async (tx: Tx, { machine, account }: { machine: string; account: string }) => {
			const people: string[] = [];
			const all = query(Allowed).where((c) => and(eq(c.machine, machine), eq(c.account, account)));
			for await (const { person } of tx.rows(allowed, all)) people.push(person);
			return people;
		};
		return {
			allowed: (key, ctx) => self.tx(async (tx) => (await tx.get(allowed, key)) !== undefined, ctx),
			allow: ({ on, ...key }, ctx) =>
				self.tx(async (tx) => {
					const { person, machine, account } = key;
					const left = on || (await peopleOf(tx, key)).some((each) => each !== person);
					if (on) tx.put(allowed, { ...key, at: epochNow() });
					else tx.delete(allowed, key);
					if (!left) tx.delete(readings, { machine, account });
					return null;
				}, ctx),
			readings: (key, ctx) => self.tx(async (tx) => (await tx.get(readings, key))?.text ?? "", ctx),
			keepReadings: ({ text, until, ...key }, ctx) =>
				self.tx(async (tx) => {
					// An answer may come after the last person stopped it.
					const wanted = (await peopleOf(tx, key)).length > 0;
					// And those of a machine that is never read again.
					const old: { machine: string; account: string }[] = [];
					for await (const { machine, account } of tx.rows(
						readings,
						query(Readings).where((c) => lte(c.until, epochNow())),
					))
						if (machine !== key.machine || account !== key.account) old.push({ machine, account });
					for (const each of old) tx.delete(readings, each);
					if (wanted) tx.put(readings, { ...key, text, until });
					else tx.delete(readings, key);
					return null;
				}, ctx),
			prices: (_args, ctx) =>
				self.tx(async (tx) => {
					const kept = await tx.get(prices, LIST);
					return kept === undefined ? null : { at: kept.at, text: kept.text };
				}, ctx),
			keepPrices: ({ at, text }, ctx) =>
				self.tx(async (tx) => {
					tx.put(prices, { ...LIST, at, text });
					return null;
				}, ctx),
		};
	});
}
