// Prices, the sums of a range, the limits' answers and the page's own arithmetic.

import assert from "node:assert/strict";
import { it } from "node:test";
import { antigravityWindows, claudeWindows, codexWindows } from "@firstpick/pi-utils/usage-limits/ask";
import { limitOf } from "../src/limits.ts";
import { cutDown, pricesOf, ratesOf } from "../src/prices.ts";
import { reportOf } from "../src/report.ts";
import type { Row, ScanAnswer } from "../src/scan.ts";
import { usageRoute } from "../src/web/route.ts";
import { curveOf, summaryOf, ticksOf } from "../src/web/summary.ts";

const LIST = {
	"gpt-long": {
		input_cost_per_token: 2e-6,
		output_cost_per_token: 10e-6,
		cache_read_input_token_cost: 0.2e-6,
		input_cost_per_token_above_272k_tokens: 4e-6,
		output_cost_per_token_above_272k_tokens: 15e-6,
		input_cost_per_token_priority: 4e-6,
		output_cost_per_token_priority: 20e-6,
		input_cost_per_token_batches: 1e-6,
	},
	"claude-fast": {
		input_cost_per_token: 4e-6,
		output_cost_per_token: 20e-6,
		cache_creation_input_token_cost: 5e-6,
		cache_creation_input_token_cost_above_1hr: 8e-6,
		provider_specific_entry: { fast: 2 },
	},
	"reseller/gemini-9": { input_cost_per_token: 9e-6, output_cost_per_token: 9e-6 },
	"gemini/gemini-9": { input_cost_per_token: 3e-6, output_cost_per_token: 15e-6 },
	"one/odd": { input_cost_per_token: 1e-6, output_cost_per_token: 1e-6 },
	"two/odd": { input_cost_per_token: 2e-6, output_cost_per_token: 1e-6 },
	image: { output_cost_per_image: 1 },
};
const prices = pricesOf(cutDown(JSON.stringify(LIST)));

it("finds a model's rates by its name, its maker's price first", () => {
	assert.equal(ratesOf(prices, "gemini-9")?.input, 3e-6);
	assert.equal(ratesOf(prices, "openrouter/google/gemini-9")?.input, 3e-6);
	assert.equal(ratesOf(prices, "gemini-9-high")?.input, 3e-6);
	assert.equal(ratesOf(prices, "Claude-Fast[1m]")?.input, 4e-6);
	assert.equal(ratesOf(prices, "odd"), undefined);
	assert.equal(ratesOf(prices, "image"), undefined);
	assert.throws(() => cutDown("{}"));
});

it("takes the rates of long prompts and faster answers, filling what the list leaves out", () => {
	const long = ratesOf(prices, "gpt-long", 6);
	assert.deepEqual([long?.input, long?.output], [4e-6, 15e-6]);
	assert.ok(Math.abs(long!.cacheRead! - 0.4e-6) < 1e-15);
	assert.equal(ratesOf(prices, "gpt-long", 5)?.input, 2e-6);
	assert.equal(ratesOf(prices, "gpt-long", 0, 1)?.output, 20e-6);
	assert.equal(ratesOf(prices, "claude-fast", 0, 1)?.cacheWrite1h, 16e-6);
});

const at = (text: string) => Math.floor(Date.parse(text) / 900_000);
const row = (source: number, session: number, quarter: number, model: number, tokens: number[], cost = -1): Row => [
	source,
	session,
	quarter,
	model,
	0,
	0,
	...(tokens as [number, number, number, number, number, number]),
	cost,
	1,
];
const M = 1_000_000;
const answer: ScanAnswer = {
	version: 1,
	sources: { codex: { files: 3, failed: 1 }, claude: { files: 1, failed: 0 }, pi: { files: 1, failed: 0 } },
	models: ["gpt-long", "claude-fast", "own/unknown"],
	rows: [
		row(0, 0, at("2026-12-30T09:00Z"), 0, [M, 10 * M, 0, 0, M, 0]),
		row(0, 1, at("2026-12-29T23:30Z"), 0, [M, 0, 0, 0, 0, 0]),
		row(1, 2, at("2026-12-24T12:00Z"), 1, [0, M, 2 * M, M, 0, 0]),
		row(3, 3, at("2026-12-30T09:00Z"), 2, [M, M, 0, 0, 0, 0], 1.5),
		row(3, 3, at("2026-12-30T09:00Z"), 2, [M, 0, 0, 0, 0, 0]),
		row(3, 4, at("2026-12-30T09:00Z"), 0, [M, 0, 0, 0, 0, 0], 1),
		row(0, 5, at("2026-12-23T12:00Z"), 0, [M, 0, 0, 0, 0, 0]),
	],
};
const list = { prices, at: 1 };
const until = Date.parse("2026-12-30T12:00Z");

it("sums a range by the reader's days, with costs by type", () => {
	const report = reportOf(answer, { range: "7d", until, timeZone: "Europe/Berlin" }, list);
	assert.deepEqual([report.periods.length, report.periods[0], report.periods[6]], [7, "2026-12-24", "2026-12-30"]);
	const codex = report.used.filter(({ source }) => source === "codex");
	// Half past eleven in the evening is the next day in Berlin.
	assert.deepEqual(
		codex.map(({ period, input }) => [period, input]),
		[[6, 2 * M]],
	);
	const [used] = codex;
	assert.deepEqual(
		[used!.inputCost, used!.outputCost].map((cost) => cost.toFixed(2)),
		["4.00", "10.00"],
	);
	assert.equal(used!.cacheReadCost.toFixed(2), "2.00");
	assert.equal(used!.saved.toFixed(2), "18.00");
	const claude = report.used.find(({ source }) => source === "claude")!;
	assert.equal(claude.cacheWriteCost.toFixed(2), "13.00");
	// No price of its own for the cache: counted as input, and nothing said about savings.
	assert.deepEqual([claude.cacheReadCost.toFixed(2), claude.saved, claude.unsaved], ["4.00", 0, M]);
	assert.deepEqual(report.sources[0], { source: "codex", sessions: 2, failed: 1 });
	const utc = reportOf(answer, { range: "7d", until, timeZone: "UTC" }, list);
	assert.deepEqual(
		utc.used.filter(({ source }) => source === "codex").map(({ period }) => period),
		[6, 5],
	);
});

it("takes a program's own cost first, and says which tokens nobody has a price of", () => {
	const pi = reportOf(answer, { range: "24h", until, timeZone: "UTC" }, list).used.filter(
		({ source }) => source === "pi",
	);
	const known = pi.find(({ model }) => model === "gpt-long")!;
	assert.equal(known.inputCost, 1);
	const unknown = pi.find(({ model }) => model === "own/unknown")!;
	assert.deepEqual([unknown.otherCost, unknown.unpriced, unknown.unsaved], [1.5, M, M]);
});

it("puts the last 24 hours in 24 hours", () => {
	const report = reportOf(answer, { range: "24h", until, timeZone: "UTC" }, list);
	assert.equal(report.periods.length, 25);
	assert.equal(Number(report.periods[2]) - Number(report.periods[1]), 3_600_000);
	assert.deepEqual(
		[...new Set(report.used.map(({ period }) => period))].sort((a, b) => a - b),
		[12, 21],
	);
});

it("leaves out nothing of the last 24 hours, and counts at most the quarter hour they began in", () => {
	const now = Date.parse("2026-12-30T03:50:18Z");
	const DAY = 86_400_000;
	const times = [now - DAY - 900_000, now - DAY, now - DAY + 581_000, now - 60_000, now];
	const rows = times.map((time, session) => row(0, session, Math.floor(time / 900_000), 0, [M, 0, 0, 0, 0, 0]));
	const report = reportOf({ ...answer, rows }, { range: "24h", until: now, timeZone: "UTC" }, list);
	assert.deepEqual(
		report.used.map(({ period, input }) => [period, input]),
		[
			[0, 2 * M],
			[24, 2 * M],
		],
	);
	assert.equal(report.sources.find(({ source }) => source === "codex")?.sessions, 4);
	assert.equal(new Date(Number(report.periods[0])).toISOString(), "2026-12-29T03:45:00.000Z");
});

it("keeps each amount of the last 24 hours within the hour it stands under", () => {
	for (const time of ["04:15:00", "04:20:00", "04:29:59", "04:30:00"]) {
		const now = Date.parse(`2026-12-30T${time}Z`);
		const last = Math.floor(now / 900_000);
		const rows = Array.from({ length: 97 }, (_, back) => row(0, back, last - back, 0, [1, 0, 0, 0, 0, 0]));
		for (const each of rows) {
			const report = reportOf({ ...answer, rows: [each] }, { range: "24h", until: now, timeZone: "UTC" }, list);
			const [used] = report.used;
			const start = Number(report.periods[used!.period]);
			const next = Number(report.periods[used!.period + 1] ?? start + 3_600_000);
			const at = each[2] * 900_000;
			assert.ok(start <= at && at + 900_000 <= next && next - start <= 3_600_000, `${time}: ${at} in ${start}`);
		}
	}
});

it("adds machines up, and shows one program alone", () => {
	const report = reportOf(answer, { range: "7d", until, timeZone: "UTC" }, list);
	const both = summaryOf([report, report], undefined);
	const one = summaryOf([report], undefined);
	assert.equal(both.tokens, 2 * one.tokens);
	assert.equal(both.sessions, 2 * one.sessions);
	assert.ok(Math.abs(one.costTypes.reduce((sum, [, cost]) => sum + cost, 0) - one.cost) < 1e-9);
	assert.equal(
		one.tokenTypes.reduce((sum, [, tokens]) => sum + tokens, 0),
		one.tokens,
	);
	assert.deepEqual(
		one.days.map(({ period }) => period),
		["2026-12-30", "2026-12-29", "2026-12-24"],
	);
	assert.deepEqual(
		summaryOf([report], "claude").sources.map(({ source }) => source),
		["claude"],
	);
	assert.equal(summaryOf([], undefined).tokens, 0);
});

it("reads what each account's server says of its limits", () => {
	const claude = claudeWindows({
		five_hour: { utilization: 120, resets_at: null },
		seven_day: null,
		limits: [{}],
	}).map(limitOf);
	assert.deepEqual(claude, [{ id: "five_hour", kind: "session", used: 100, resetsAt: 0, seconds: 18_000 }]);
	const window = (used: number, seconds: number) => ({
		used_percent: used,
		limit_window_seconds: seconds,
		reset_at: 5,
	});
	const limits = { primary_window: window(3, 18_000), secondary_window: window(4, 2_592_000) };
	assert.deepEqual(
		codexWindows({ rate_limit: limits })
			.map(limitOf)
			.map(({ kind, resetsAt }) => [kind, resetsAt]),
		[
			["session", 5000],
			["monthly", 5000],
		],
	);
	assert.deepEqual(codexWindows({ rate_limit: null }), []);
	const buckets = [
		{ id: "3p-weekly", window: "weekly", remaining_fraction: 0.98 },
		{ id: "3p-5h", window: "5h", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" },
	];
	const groups = [
		{ name: "Claude and GPT models", buckets },
		{ name: "Gemini Models", buckets: [{ id: "g" }] },
	];
	const found = antigravityWindows({ command: { data: { groups } } })!.map(limitOf);
	assert.deepEqual(
		found.map(({ scope, kind, resetsAt }) => [scope, kind, resetsAt]),
		[
			["Claude and GPT", "session", 0],
			["Claude and GPT", "weekly", 0],
		],
	);
});

it("draws round ticks and a curve that stays between its points", () => {
	assert.deepEqual(ticksOf(1.8e9), [0, 0.5e9, 1e9, 1.5e9, 2e9]);
	assert.deepEqual(ticksOf(910), [0, 250, 500, 750, 1000]);
	assert.deepEqual(ticksOf(0), [0]);
	for (const most of [0.03, 7, 99, 1000, 123_456]) {
		const ticks = ticksOf(most);
		assert.ok(ticks.at(-1)! >= most && ticks.length >= 3 && ticks.length <= 6, `${most}: ${ticks}`);
	}
	const numbers = curveOf([
		[0, 100],
		[50, 0],
		[100, 100],
	]).match(/-?[\d.]+/g)!;
	assert.ok(numbers.every((each) => Number(each) >= 0 && Number(each) <= 100));
});

it("keeps its address short, and refuses one it doesn't know", () => {
	assert.deepEqual(usageRoute.format({ tab: "cost", range: "30d" }), []);
	assert.deepEqual(usageRoute.format({ tab: "limits", range: "30d" }), ["limits"]);
	for (const piece of [[], ["tokens"], ["cost", "7d"]])
		assert.deepEqual(usageRoute.format(usageRoute.parse(piece)!.value), piece);
	assert.equal(usageRoute.parse(["tokens", "1y"]), undefined);
	assert.equal(usageRoute.parse(["else"]), undefined);
});
