// When a snooze ends: the menu's options and the times a person types, in their own clock's days. Plain dates and
// numbers, so they are tested without a page.

import { arr, type EpochMs, int, lit, obj, oneOf, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { FOREVER } from "./snooze.ts";

const MINUTE = 60_000;
export const UNIT_MINUTES = { minutes: 1, hours: 60, days: 24 * 60 } as const;
export type Unit = keyof typeof UNIT_MINUTES;

/** An option of the menu: some minutes from now, or a time of a day (`HH:MM`). */
export const Option = union([
	obj({ kind: lit("after"), minutes: int({ min: 1 }) }),
	obj({ kind: lit("at"), day: oneOf("today", "tomorrow", "monday"), time: str({ max: 5 }) }),
]);
export type Option = Static<typeof Option>;
export type Day = Extract<Option, { kind: "at" }>["day"];
export const Options = arr(Option);

export const DEFAULTS: readonly Option[] = [
	{ kind: "after", minutes: 60 },
	{ kind: "after", minutes: 180 },
	{ kind: "at", day: "today", time: "18:00" },
	{ kind: "at", day: "tomorrow", time: "09:00" },
	{ kind: "at", day: "monday", time: "09:00" },
];

export const idOfOption = (option: Option): string =>
	option.kind === "after" ? `after-${option.minutes}` : `${option.day}-${option.time}`;

/** The hour and minute of `HH:MM`; `undefined` for anything else. */
function clockOf(time: string): readonly [number, number] | undefined {
	const [, hour, minute] = /^(\d{2}):(\d{2})$/.exec(time) ?? [];
	if (hour === undefined || minute === undefined || Number(hour) > 23 || Number(minute) > 59) return undefined;
	return [Number(hour), Number(minute)];
}

const later = (at: number, now: Date): EpochMs | undefined =>
	at > now.getTime() && at < FOREVER ? (at as EpochMs) : undefined;

/**
 * A time of a day on the person's clock. One the clock skips that day (summer time begins) moves on by what it skips; of
 * one it shows twice (summer time ends) the first is meant, or the second once the first is over.
 */
function onClock(year: number, month: number, day: number, [hour, minute]: readonly [number, number], now: Date): Date {
	const at = new Date(year, month, day, hour, minute);
	if (at > now) return at;
	// By how much the clock goes back within the day: an hour nearly everywhere, but half of one and two exist.
	const back = new Date(at.getTime() + 24 * 60 * MINUTE).getTimezoneOffset() - at.getTimezoneOffset();
	const again = new Date(at.getTime() + back * MINUTE);
	return back > 0 && dateOf(again) === dateOf(at) && timeOf(again) === timeOf(at) ? again : at;
}

/** When a snooze by `option` made `now` ends; `undefined` where that is over for today. */
export function endOf(option: Option, now: Date): EpochMs | undefined {
	if (option.kind === "after") return later(now.getTime() + option.minutes * MINUTE, now);
	const clock = clockOf(option.time);
	if (clock === undefined) return undefined;
	// The coming Monday, never this one.
	const ahead = option.day === "today" ? 0 : option.day === "tomorrow" ? 1 : (8 - now.getDay()) % 7 || 7;
	return later(onClock(now.getFullYear(), now.getMonth(), now.getDate() + ahead, clock, now).getTime(), now);
}

export type Choice = { readonly option: Option; readonly until: EpochMs };

/** What the menu offers `now`: the soonest first, and one option for each minute. */
export function choicesOf(options: readonly Option[], now: Date): readonly Choice[] {
	const byMinute = new Map<number, Choice>();
	for (const option of options) {
		const until = endOf(option, now);
		if (until === undefined) continue;
		const minute = Math.floor(until / MINUTE);
		if (!byMinute.has(minute)) byMinute.set(minute, { option, until });
	}
	return [...byMinute.values()].sort((a, b) => a.until - b.until);
}

/** The end typed as a day (`YYYY-MM-DD`) and a time; `undefined` where it isn't ahead or the clock skips it that day. */
export function endAt(date: string, time: string, now: Date): EpochMs | undefined {
	const clock = clockOf(time);
	const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
	if (clock === undefined || day === null) return undefined;
	const at = onClock(Number(day[1]), Number(day[2]) - 1, Number(day[3]), clock, now);
	return dateOf(at) === date && timeOf(at) === time ? later(at.getTime(), now) : undefined;
}

/** The whole minutes of a typed duration, with a decimal point or comma; `undefined` for none. */
export function minutesOf(amount: string, unit: Unit): number | undefined {
	const typed = amount.trim().replace(",", ".");
	const minutes = typed === "" ? Number.NaN : Math.round(Number(typed) * UNIT_MINUTES[unit]);
	return minutes >= 1 && minutes * MINUTE < FOREVER ? minutes : undefined;
}

const two = (value: number) => String(value).padStart(2, "0");
/** A date as a date field takes it, on the person's calendar. */
export const dateOf = (at: Date): string => `${String(at.getFullYear()).padStart(4, "0")}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
export const timeOf = (at: Date): string => `${two(at.getHours())}:${two(at.getMinutes())}`;

/** How precisely a time is said: its clock alone up to tomorrow, its weekday within the week, else its date. */
export function precisionOf(until: number, now: Date): "clock" | "dayClock" | "dateClock" {
	const daysOn = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days).getTime();
	return until < daysOn(2) ? "clock" : until <= daysOn(8) ? "dayClock" : "dateClock";
}

/** The time left as its largest unit, rounded up, so it never says less than there is. */
export function leftOf(until: number, now: number): { readonly count: number; readonly unit: "minute" | "hour" | "day" } {
	const minutes = Math.max(1, Math.ceil((until - now) / MINUTE));
	if (minutes < 60) return { count: minutes, unit: "minute" };
	if (minutes < 24 * 60) return { count: Math.ceil(minutes / 60), unit: "hour" };
	return { count: Math.ceil(minutes / (24 * 60)), unit: "day" };
}
