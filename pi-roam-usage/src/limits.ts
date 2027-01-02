// The shared readings (`@firstpick/pi-utils/usage-limits`) as the page's limits, which name what each is for and why one
// is missing by themselves: the page has its own words for that.

import type { Context, Reference } from "@earendil-works/pi-roam/v1";
import type { KeptReading, UsageAnswer, UsageWindow } from "@firstpick/pi-utils/usage-limits";
import { readingsFrom, readingsText } from "@firstpick/pi-utils/usage-limits";
import type { Limit, Limits } from "./own.ts";
import type { Store } from "./store.ts";

const HOUR = 3600;
const DAY = 24 * HOUR;

export function limitOf({ id, label, kind, used, resetsAt, seconds }: UsageWindow): Limit {
	const known = { id, used: Math.min(100, Math.max(0, used)), resetsAt: Math.max(0, resetsAt), seconds };
	return {
		...known,
		kind: seconds <= 0 ? "other" : seconds <= 12 * HOUR ? "session" : seconds <= 8 * DAY ? "weekly" : "monthly",
		...(kind === "model" && id !== "monthly" ? { scope: label } : {}),
	};
}

export function limitsOf(answer: UsageAnswer): Limits {
	const next = answer.next === undefined ? {} : { next: answer.next };
	if (answer.kind === "unavailable")
		return answer.code === "none" ? { kind: "none" } : { kind: "unavailable", why: answer.code, ...next };
	const failed = answer.failed === undefined ? {} : { failed: answer.code ?? "failed" };
	// A sign-in without a subscription answers too, and names no limit.
	if (answer.windows.length === 0 && answer.failed === undefined)
		return { kind: "unavailable", why: "no-subscription" };
	return { kind: "ready", limits: answer.windows.map(limitOf), at: answer.at, ...failed, ...next };
}

/** Keeps the readings in the plugin's store, under no caller's context: one answer is for all who ask. */
export const readingsIn = (store: Reference<typeof Store>, context: Context) => ({
	readings: async ({ machine, provider }: { machine: string; provider: string }) =>
		readingsFrom(await store.readings({ machine, account: provider }, context)),
	keepReadings: ({ machine, provider, readings }: { machine: string; provider: string; readings: KeptReading[] }) =>
		store.keepReadings(
			{
				machine,
				account: provider,
				text: readingsText(readings),
				until: Math.max(0, ...readings.map(({ until }) => until)),
			},
			context,
		),
});
