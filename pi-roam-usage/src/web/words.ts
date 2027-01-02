// Numbers, times and names in the reader's language.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { messages } from "../messages.ts";
import type { Source } from "../own.ts";

export const NAMES: Readonly<Record<Source, string>> = {
	codex: "Codex",
	claude: "Claude Code",
	antigravity: "Antigravity",
	pi: "Pi",
	"pi-roam": "Pi Roam",
};

export function useWords() {
	const { t, locale } = useMessages(messages);
	return useMemo(() => {
		const format = (options: Intl.NumberFormatOptions) => {
			const made = new Intl.NumberFormat(locale, options);
			return (value: number) => made.format(value);
		};
		const day = new Intl.DateTimeFormat(locale, { timeZone: "UTC", month: "short", day: "numeric" });
		const hour = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" });
		const dayAndHour = new Intl.DateTimeFormat(locale, { weekday: "short", hour: "2-digit", minute: "2-digit" });
		const period = (of: string) => (of.includes("-") ? day.format(Date.parse(of)) : hour.format(Number(of)));
		return {
			t,
			count: format({}),
			gigabytes: (
				(amount) => (bytes: number) =>
					amount(bytes / 1e9)
			)(format({ style: "unit", unit: "gigabyte", minimumFractionDigits: 1, maximumFractionDigits: 1 })),
			tokens: format({ notation: "compact", maximumSignificantDigits: 3 }),
			money: format({ style: "currency", currency: "USD" }),
			/** An axis's amount: without cents where all are whole. */
			amount: format({ style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: 2 }),
			share: format({ style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 }),
			percent: format({ style: "percent", maximumFractionDigits: 0 }),
			/** A report's period: a day, or an hour by its start. */
			period,
			/** The same among the report's `periods`, with its end where it is shorter than an hour. */
			span: (periods: readonly string[], of: string) => {
				const end = Number(periods[periods.indexOf(of) + 1]);
				return end - Number(of) < 3_600_000 ? `${period(of)}–${hour.format(end)}` : period(of);
			},
			/** A time, with its day unless that is today. */
			moment: (at: number) =>
				(new Date(at).toDateString() === new Date().toDateString() ? hour : dayAndHour).format(at),
			/** A time until something, in its two largest units. */
			until: (ms: number) => {
				const minutes = Math.max(0, Math.floor(ms / 60_000));
				const hours = Math.floor(minutes / 60);
				return hours >= 24 ? t("days", Math.floor(hours / 24), hours % 24) : t("hours", hours, minutes % 60);
			},
		};
	}, [t, locale]);
}
export type Words = ReturnType<typeof useWords>;
