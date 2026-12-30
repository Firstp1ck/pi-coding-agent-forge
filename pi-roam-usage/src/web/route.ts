// The page's piece of the address: what it shows and, for a history, of which time.

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import { RANGES, type Range } from "../own.ts";
import { usagePlugin } from "../plugin.ts";

export const UsagePage = usagePlugin.modalRoute("page");

export const TABS = ["cost", "tokens", "limits"] as const;
export type Tab = (typeof TABS)[number];
export type UsageRoute = { readonly tab: Tab; readonly range: Range };

const START: UsageRoute = { tab: "cost", range: "30d" };

export const usageRoute: RouteShape<UsageRoute> = {
	parse: ([tab, range, ...rest]) => {
		if (tab === undefined) return { value: START, inner: [] };
		const shown = TABS.find((each) => each === tab);
		const of = range === undefined ? START.range : RANGES.find((each) => each === range);
		return shown === undefined || of === undefined || rest.length > 0
			? undefined
			: { value: { tab: shown, range: of }, inner: [] };
	},
	format: ({ tab, range }) => (range === START.range ? (tab === START.tab ? [] : [tab]) : [tab, range]),
};
