// The history reader over made-up histories: what counts once, what a second run reads, and what it leaves alone.

import assert from "node:assert/strict";
import { appendFile, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
import * as own from "../src/own.ts";
import * as reader from "../src/scan.ts";
import { type ScanAnswer, SOURCES, type Source, scan } from "../src/scan.ts";
import * as made from "./histories.ts";

const NOW = Date.parse("2026-12-30T12:00:00Z");
const homes: string[] = [];
after(() => Promise.all(homes.map((home) => rm(home, { recursive: true, force: true }))));

async function world() {
	const home = await mkdtemp(join(tmpdir(), "usage-scan-"));
	homes.push(home);
	let read = 0;
	const run = async () => {
		const options = { folder: join(home, "cache"), home, piRoam: [], env: {}, threads: 1 };
		return scan({ ...options, now: Math.max(NOW, Date.now()) }, (_done, total) => {
			read = total;
		});
	};
	return { home, run, read: () => read };
}

/** `model: input/cached/written/output` per program, session and model. */
function told(answer: ScanAnswer, source: Source): string[] {
	const sums = new Map<string, number[]>();
	for (const row of answer.rows) {
		if (SOURCES[row[0]] !== source) continue;
		const key = answer.models[row[3]]!;
		const sum = sums.get(key) ?? [0, 0, 0, 0];
		sums.set(key, sum);
		for (const [place, at] of [6, 7, 8, 10].entries()) sum[place]! += row[at];
	}
	return [...sums].map(([key, sum]) => `${key}: ${sum.join("/")}`).sort();
}
const sessions = (answer: ScanAnswer, source: Source) =>
	new Set(answer.rows.filter((row) => SOURCES[row[0]] === source).map((row) => row[1])).size;

const recent = () => Date.now() - 3_600_000;

it("writes its records as the facets read them", () => {
	const shared = ({ SOURCES, QUARTER_MS, PROMPT_STEPS, SPEEDS }: Record<string, unknown>) => ({
		SOURCES,
		QUARTER_MS,
		PROMPT_STEPS,
		SPEEDS,
	});
	assert.deepEqual(shared(reader), shared(own));
});

it("counts a Codex request once, from its record or, in older versions, from the totals", async () => {
	const { home, run } = await world();
	const uses = [
		{ in: 1000, cached: 400, out: 50, thinking: 20 },
		{ in: 3000, cached: 1000, out: 70 },
	];
	await made.codex(home, "new", made.codexEntries("new", "gpt-6.3-astra", recent(), uses, "priority"));
	const old = made
		.codexEntries("old", "gpt-6-luna", recent(), uses)
		.filter(({ type }) => type !== "token_usage_record");
	// The totals again, as after a change of the limits.
	await made.codex(home, "old", [...old, old.at(-1)]);
	const answer = await run();
	assert.deepEqual(told(answer, "codex"), ["gpt-6-luna: 2600/1400/0/120", "gpt-6.3-astra: 2600/1400/0/120"]);
	assert.equal(sessions(answer, "codex"), 2);
	assert.deepEqual([...new Set(answer.rows.map((row) => `${answer.models[row[3]]} ${row[5]}`))].sort(), [
		"gpt-6-luna 0",
		"gpt-6.3-astra 1",
	]);
});

it("leaves out what a forked Codex session copied from its parent", async () => {
	const { home, run } = await world();
	const at = recent();
	const strip = (entries: ReturnType<typeof made.codexEntries>) =>
		entries.filter(({ type }) => type !== "token_usage_record");
	const parent = strip(made.codexEntries("parent", "gpt-6-luna", at, [{ in: 1000, cached: 0, out: 10 }]));
	await made.codex(home, "parent", parent);
	const copied = parent.slice(1).map((entry) => ({ ...entry, timestamp: made.iso(at + 60_010) }));
	const own = strip(
		made.codexEntries("child", "gpt-6-luna", at + 70_000, [
			{ in: 1000, cached: 0, out: 10 },
			{ in: 500, cached: 0, out: 5 },
		]),
	).at(-1);
	await made.codex(home, "child", [
		{ timestamp: made.iso(at + 60_000), type: "session_meta", payload: { id: "child", forked_from_id: "parent" } },
		...copied,
		own,
	]);
	assert.deepEqual(told(await run(), "codex"), ["gpt-6-luna: 1500/0/0/15"]);
});

it("counts a Claude answer once, at its end, however many files hold it, and an advisor by its own model", async () => {
	const { home, run } = await world();
	const at = recent();
	const usage = (output: number) => ({
		input_tokens: 5,
		cache_read_input_tokens: 900,
		cache_creation_input_tokens: 100,
		cache_creation: { ephemeral_1h_input_tokens: 60 },
		output_tokens: output,
	});
	const start = made.claudeEntry("a", "1", "claude-opus-5-6", at, usage(1));
	const end = made.claudeEntry("a", "1", "claude-opus-5-6", at, {
		...usage(40),
		iterations: [{ type: "advisor_message", model: "claude-fable-5-2", input_tokens: 7, output_tokens: 3 }],
	});
	await made.claude(home, "a", [start, end]);
	await made.claude(home, "b", [end, made.claudeEntry("b", "2", "<synthetic>", at, usage(9))]);
	const answer = await run();
	assert.deepEqual(told(answer, "claude"), ["claude-fable-5-2: 7/0/0/3", "claude-opus-5-6: 5/900/100/40"]);
	assert.equal(answer.rows.find((row) => answer.models[row[3]] === "claude-opus-5-6")?.[9], 60);
});

it("reads Pi, Pi Roam and Antigravity, with the costs the Pis recorded", async () => {
	const { home, run } = await world();
	const at = recent();
	const usage = { input: 10, output: 5, cacheRead: 100, cacheWrite: 0, cost: { total: 0.25 } };
	const entry = made.piEntry("e1", "openai", "gpt-6.2-sol", at, usage);
	await made.pi(home, "one", [entry, made.piEntry("e2", "faux", "test", at, usage)]);
	await made.pi(home, "fork", [entry]);
	const message = { provider: "anthropic", model: "claude-opus-5-6", responseId: "r1", timestamp: at, usage };
	await made.piRoam(home, "s1", [message]);
	await made.piRoam(home, "s2", [message, { ...message, responseId: "r2" }]);
	await made.antigravity(home, "c1", at, [{ id: "g1", model: "Gemini 4 Neon", in: 200, cached: 50, out: 30 }]);
	const answer = await run();
	assert.deepEqual(told(answer, "pi"), ["openai/gpt-6.2-sol: 10/100/0/5"]);
	assert.deepEqual(told(answer, "pi-roam"), ["anthropic/claude-opus-5-6: 20/200/0/10"]);
	assert.deepEqual(told(answer, "antigravity"), ["gemini-4-neon: 200/50/0/30"]);
	assert.deepEqual(answer.rows.map((row) => row[12]).sort(), [-1, 0.25, 0.25, 0.25]);
	const quarter = answer.rows.find((row) => SOURCES[row[0]] === "antigravity")![2];
	assert.equal(quarter, Math.floor(at / 900_000));
});

it("reads only what is new the next time, a rewritten file whole, and an unfinished line once it ends", async () => {
	const { home, run, read } = await world();
	const at = recent();
	const use = { in: 1000, cached: 0, out: 10 };
	const [first, second] = [
		made.codexEntries("s", "gpt-6-luna", at, [use]),
		made.codexEntries("s", "gpt-6-luna", at, [use, use]),
	];
	const path = await made.codex(home, "s", first);
	assert.deepEqual(told(await run(), "codex"), ["gpt-6-luna: 1000/0/0/10"]);
	await run();
	assert.equal(read(), 0);
	const next = `${second
		.slice(first.length)
		.map((entry) => JSON.stringify(entry))
		.join("\n")}\n`;
	await appendFile(path, next.slice(0, 60));
	assert.deepEqual(told(await run(), "codex"), ["gpt-6-luna: 1000/0/0/10"]);
	await appendFile(path, next.slice(60));
	assert.deepEqual(told(await run(), "codex"), ["gpt-6-luna: 2000/0/0/20"]);
	assert.equal(read(), next.length);
	const other = made.codexEntries("t", "gpt-6-luna", at, [{ in: 7, cached: 0, out: 1 }]);
	await writeFile(path, `${other.map((entry) => JSON.stringify(entry)).join("\n")}\n${" ".repeat(9000)}\n`);
	assert.deepEqual(told(await run(), "codex"), ["gpt-6-luna: 7/0/0/1"]);
});

it("reads a long history in threads as it does in one", async () => {
	const { home, run } = await world();
	const at = recent();
	const use = { in: 1000, cached: 0, out: 10 };
	const tool = { timestamp: made.iso(at), type: "response_item", payload: { output: "x".repeat(3_000_000) } };
	for (const session of ["a", "b", "c", "d"]) {
		const entries = made.codexEntries(session, "gpt-6-luna", at, [use, use]);
		await made.codex(home, session, [
			...entries.slice(0, 5),
			...Array.from({ length: 6 }, () => tool),
			...entries.slice(5),
		]);
	}
	const options = { home, piRoam: [], env: {} };
	let most = 0;
	const threaded = await scan({ ...options, folder: join(home, "threads"), threads: 3 }, (done, total) => {
		assert.ok(done <= total);
		most = Math.max(most, done / total);
	});
	assert.equal(most, 1);
	assert.deepEqual(told(threaded, "codex"), ["gpt-6-luna: 8000/0/0/80"]);
	assert.deepEqual(told(await run(), "codex"), told(threaded, "codex"));
});

it("keeps what a program deleted, forgets what is too old, and keeps no words", async () => {
	const { home, run } = await world();
	const at = recent();
	const words = {
		...made.claudeEntry("a", "1", "claude-opus-5-6", at, { input_tokens: 5, output_tokens: 1 }),
		cwd: "/secret",
	};
	const path = await made.claude(home, "a", [
		words,
		made.claudeEntry("a", "0", "claude-opus-5-6", at - 100 * made.DAY, { input_tokens: 90, output_tokens: 1 }),
	]);
	await run();
	await rm(path);
	assert.deepEqual(told(await run(), "claude"), ["claude-opus-5-6: 5/0/0/1"]);
	const cache = join(home, "cache/history.json");
	assert.doesNotMatch(await readFile(cache, "utf8"), /secret|msg_/);
	assert.equal((await stat(cache)).mode & 0o777, 0o600);
});

it("follows a linked folder once, a loop too", async () => {
	const { home, run } = await world();
	await made.pi(home, "one", [made.piEntry("e1", "openai", "gpt-6.2-sol", recent(), { input: 10, output: 5 })]);
	const folder = join(home, ".pi/agent/sessions");
	await symlink(folder, join(folder, "shop/again"));
	const answer = await run();
	assert.deepEqual(told(answer, "pi"), ["openai/gpt-6.2-sol: 10/0/0/5"]);
	assert.deepEqual(answer.sources, { pi: { files: 1, failed: 0 } });
});
