// The reports of the machines shown, as one. Pure.

import { type Report, SOURCES, type Source, type Used } from "../own.ts";

/** What a group of records adds up to. */
export type Sum = {
	/** All tokens the models processed, and their cost. */
	readonly tokens: number;
	readonly cost: number;
	/** The part of the tokens the cost leaves out. */
	readonly unpriced: number;
};

export type Type = "input" | "cacheRead" | "cacheWrite" | "thinking" | "output" | "other";

export type Summary = Sum & {
	readonly periods: readonly string[];
	readonly sessions: number;
	/** The programs with usage in the range, the most used first; `each`: per period. */
	readonly sources: readonly (Sum & {
		readonly source: Source;
		readonly sessions: number;
		readonly each: readonly Sum[];
	})[];
	readonly models: readonly (Sum & { readonly source: Source; readonly model: string })[];
	/** The periods with usage, the newest first. */
	readonly days: readonly (Sum & { readonly period: string })[];
	readonly cached: number;
	readonly uncached: number;
	readonly output: number;
	readonly saved: number;
	readonly unsaved: number;
	readonly costTypes: readonly (readonly [Type, number])[];
	readonly tokenTypes: readonly (readonly [Type, number])[];
	readonly failed: readonly { readonly source: Source; readonly files: number }[];
	readonly priced: boolean;
};

type Growing = { -readonly [Key in keyof Sum]: number };
const none = (): Growing => ({ tokens: 0, cost: 0, unpriced: 0 });

const tokensOf = (used: Used) => used.input + used.cacheRead + used.cacheWrite + used.output;
const costOf = (used: Used) =>
	used.inputCost + used.cacheReadCost + used.cacheWriteCost + used.outputCost + used.otherCost;

function add(sum: Growing, used: Used): void {
	sum.tokens += tokensOf(used);
	sum.cost += costOf(used);
	sum.unpriced += used.unpriced;
}

const byUse = (a: Sum, b: Sum) => b.cost - a.cost || b.tokens - a.tokens;

export function summaryOf(reports: readonly Report[], only: Source | undefined): Summary {
	const periods = reports[0]?.periods ?? [];
	const used = reports.flatMap((report) => report.used).filter(({ source }) => only === undefined || source === only);
	const counted = reports
		.flatMap((report) => report.sources)
		.filter(({ source }) => only === undefined || source === only);
	const total = none();
	const days = periods.map(none);
	const each = new Map<Source, { sum: Growing; periods: Growing[] }>();
	const models = new Map<string, Growing & { source: Source; model: string }>();
	const of = (key: keyof Used & string) => used.reduce((sum, record) => sum + (record[key] as number), 0);
	for (const record of used) {
		add(total, record);
		const day = days[record.period];
		if (day !== undefined) add(day, record);
		const source = each.get(record.source) ?? { sum: none(), periods: periods.map(none) };
		each.set(record.source, source);
		add(source.sum, record);
		const period = source.periods[record.period];
		if (period !== undefined) add(period, record);
		const key = `${record.source}\n${record.model}`;
		const model = models.get(key) ?? { ...none(), source: record.source, model: record.model };
		models.set(key, model);
		add(model, record);
	}
	const sessionsOf = (source: Source) =>
		counted.reduce((sum, found) => sum + (found.source === source ? found.sessions : 0), 0);
	return {
		...total,
		periods,
		sessions: counted.reduce((sum, { sessions }) => sum + sessions, 0),
		sources: SOURCES.flatMap((source) => {
			const found = each.get(source);
			return found === undefined
				? []
				: [{ source, sessions: sessionsOf(source), ...found.sum, each: found.periods }];
		}).sort(byUse),
		models: [...models.values()].sort(byUse),
		days: days
			.map((sum, place) => ({ ...sum, period: periods[place]! }))
			.filter(({ tokens, cost }) => tokens > 0 || cost > 0)
			.reverse(),
		cached: of("cacheRead"),
		uncached: of("input"),
		output: of("output"),
		saved: of("saved"),
		unsaved: of("unsaved"),
		costTypes: [
			["input", of("inputCost")],
			["cacheRead", of("cacheReadCost")],
			["cacheWrite", of("cacheWriteCost")],
			["output", of("outputCost")],
			["other", of("otherCost")],
		],
		tokenTypes: [
			["input", of("input")],
			["cacheRead", of("cacheRead")],
			["cacheWrite", of("cacheWrite")],
			["thinking", of("thinking")],
			["output", of("output") - of("thinking")],
		],
		failed: SOURCES.flatMap((source) => {
			const files = counted.reduce((sum, found) => sum + (found.source === source ? found.failed : 0), 0);
			return files === 0 ? [] : [{ source, files }];
		}),
		priced: reports.every(({ pricesAt }) => pricesAt > 0),
	};
}

/** Round numbers from 0 to at least `most`, three to five of them. */
export function ticksOf(most: number): readonly number[] {
	if (!(most > 0)) return [0];
	const size = 10 ** Math.floor(Math.log10(most));
	const step = [0.2, 0.25, 0.5, 1, 2, 2.5].map((by) => by * size).find((each) => most / each <= 4) ?? 5 * size;
	return Array.from({ length: Math.ceil(most / step - 1e-9) + 1 }, (_, place) => place * step);
}

/** A curve through `points` that never leaves the range of its neighbours (monotone cubic, Fritsch and Carlson). */
export function curveOf(points: readonly (readonly [x: number, y: number])[]): string {
	const round = (value: number) => Math.round(value * 100) / 100;
	const [first] = points;
	if (first === undefined) return "";
	const slopes = points.slice(1).map(([x, y], place) => (y - points[place]![1]) / (x - points[place]![0]));
	const tangents = points.map((_, place) => {
		const before = slopes[place - 1];
		const after = slopes[place];
		if (before === undefined || after === undefined) return before ?? after ?? 0;
		return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
	});
	const parts = points.slice(1).map(([x, y], place) => {
		const [fromX, fromY] = points[place]!;
		const third = (x - fromX) / 3;
		const bends = [
			fromX + third,
			fromY + third * tangents[place]!,
			x - third,
			y - third * tangents[place + 1]!,
			x,
			y,
		];
		return `C${bends.map(round).join(" ")}`;
	});
	return `M${round(first[0])} ${round(first[1])}${parts.join("")}`;
}
