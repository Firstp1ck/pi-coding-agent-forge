// A machine's history as one range shows it: its records summed per program, model and day (or hour), with their cost.
// Pure.

import { QUARTER_MS, type Range, type Report, SOURCES, type Used } from "./own.ts";
import { type Prices, ratesOf } from "./prices.ts";
import type { Row, ScanAnswer } from "./scan.ts";

const DAYS: Record<Exclude<Range, "24h">, number> = { "7d": 7, "30d": 30, "90d": 90 };
const HOURS = 24;
const QUARTERS = 4;

export type Asked = { readonly range: Range; readonly until: number; readonly timeZone: string };

/** The range's periods, and the one a quarter hour is in (`undefined`: outside the range). */
function periodsOf({ range, until, timeZone }: Asked): {
	readonly names: string[];
	readonly at: (quarter: number) => number | undefined;
} {
	const end = Math.floor(until / QUARTER_MS) + 1;
	if (range === "24h") {
		// The hours are cut from the end. Before them comes the quarter the 24 hours began in, a period of its own: without
		// it, some of them would be missing.
		const start = end - HOURS * QUARTERS - 1;
		return {
			names: Array.from({ length: HOURS + 1 }, (_, place) =>
				String(Math.max(start, start + 1 + (place - 1) * QUARTERS) * QUARTER_MS),
			),
			at: (quarter) => (quarter < start || quarter >= end ? undefined : Math.ceil((quarter - start) / QUARTERS)),
		};
	}
	const format = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
	const today = Date.parse(`${format.format(until)}T00:00:00Z`);
	const names = Array.from({ length: DAYS[range] }, (_, day) =>
		new Date(today - (DAYS[range] - 1 - day) * 86_400_000).toISOString().slice(0, 10),
	);
	const places = new Map(names.map((name, place) => [name, place]));
	const known = new Map<number, number | undefined>();
	return {
		names,
		at: (quarter) => {
			if (quarter >= end) return undefined;
			if (!known.has(quarter)) known.set(quarter, places.get(format.format(quarter * QUARTER_MS)));
			return known.get(quarter);
		},
	};
}

type Sum = { -readonly [Key in keyof Used]: Used[Key] };

function add(sum: Sum, row: Row, model: string, prices: Prices): void {
	const [, , , , step, speed, input, cacheRead, cacheWrite, cacheWrite1h, output, thinking, recorded] = row;
	sum.input += input;
	sum.cacheRead += cacheRead;
	sum.cacheWrite += cacheWrite;
	sum.output += output;
	sum.thinking += thinking;
	const rates = ratesOf(prices, model, step, speed);
	if (rates === undefined) {
		sum.unsaved += cacheRead;
		if (recorded >= 0) sum.otherCost += recorded;
		else sum.unpriced += input + cacheRead + cacheWrite + output;
		return;
	}
	const costs = [
		input * rates.input,
		cacheRead * (rates.cacheRead ?? rates.input),
		(cacheWrite - cacheWrite1h) * rates.cacheWrite + cacheWrite1h * rates.cacheWrite1h,
		output * rates.output,
	] as const;
	const listed = costs[0] + costs[1] + costs[2] + costs[3];
	if (rates.cacheRead === undefined) sum.unsaved += cacheRead;
	else sum.saved += cacheRead * (rates.input - rates.cacheRead);
	// What the program recorded when it asked goes before the list's price of today, which then only says of what.
	if (recorded >= 0 && listed === 0) {
		sum.otherCost += recorded;
		return;
	}
	const by = recorded >= 0 ? recorded / listed : 1;
	sum.inputCost += costs[0] * by;
	sum.cacheReadCost += costs[1] * by;
	sum.cacheWriteCost += costs[2] * by;
	sum.outputCost += costs[3] * by;
}

export function reportOf(
	answer: ScanAnswer,
	asked: Asked,
	{ prices, at: pricesAt }: { readonly prices: Prices; readonly at: number },
): Report {
	const periods = periodsOf(asked);
	const sums = new Map<string, Sum>();
	const sessions = new Map(SOURCES.map((source) => [source, new Set<number>()]));
	for (const row of answer.rows) {
		const [of, session, quarter, modelAt] = row;
		const period = periods.at(quarter);
		const source = SOURCES[of];
		const model = answer.models[modelAt];
		if (period === undefined || source === undefined || model === undefined) continue;
		sessions.get(source)!.add(session);
		const key = `${of}:${modelAt}:${period}`;
		let sum = sums.get(key);
		if (sum === undefined) {
			sum = {
				...{ source, model, period, input: 0, cacheRead: 0, cacheWrite: 0, output: 0, thinking: 0 },
				...{ inputCost: 0, cacheReadCost: 0, cacheWriteCost: 0, outputCost: 0, otherCost: 0 },
				...{ saved: 0, unsaved: 0, unpriced: 0 },
			};
			sums.set(key, sum);
		}
		add(sum, row, model, prices);
	}
	return {
		periods: periods.names,
		used: [...sums.values()],
		sources: SOURCES.flatMap((source) => {
			const found = answer.sources[source];
			const count = sessions.get(source)!.size;
			return found === undefined && count === 0 ? [] : [{ source, sessions: count, failed: found?.failed ?? 0 }];
		}),
		pricesAt,
	};
}
