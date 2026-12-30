// What the plugin keeps: who allowed which sign-in on which machine to be used, and the last price list. It checks no
// caller: `Usage` does.

import {
	bool,
	epochNow,
	type FacetHost,
	int,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { usagePlugin } from "./plugin.ts";

const ALLOWED = { person: str(), machine: str(), account: str() };
const PriceList = obj({ at: int(), text: str() });

export const Store = usagePlugin.local("store", {
	version: 1,
	params: {},
	members: {
		allowed: method(obj(ALLOWED), bool()),
		allow: method(obj({ ...ALLOWED, on: bool() })),
		prices: method(obj({}), union([PriceList, nul()])),
		keepPrices: method(PriceList),
	},
});

const Allowed = usagePlugin.table("allowed", {
	version: 1,
	columns: { ...ALLOWED, at: int() },
	key: ["person", "machine", "account"],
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
		const prices = self.table(Prices);
		return {
			allowed: (key, ctx) => self.tx(async (tx) => (await tx.get(allowed, key)) !== undefined, ctx),
			allow: ({ on, ...key }, ctx) =>
				self.tx(async (tx) => {
					if (on) tx.put(allowed, { ...key, at: epochNow() });
					else tx.delete(allowed, key);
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
