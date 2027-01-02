// What the providers answer, as windows; Antigravity and a Google AI plan through the kept readings; numbers a person
// asks for anew; and readings as a text. Programs, providers and sign-ins are made up.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it, mock } from "node:test";
import { antigravityWindows, claudeWindows, codexWindows, googlePlanWindows } from "../src/usage-limits/ask.mts";
import {
	type Asked,
	askGooglePlan,
	hasSignIn,
	type KeptReading,
	type Output,
	readingsFrom,
	readingsText,
	type UsageMachine,
	usageMachine,
	usageReadings,
} from "../src/usage-limits/index.mts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const NOW = Date.parse("2026-01-05T10:00:00Z");

beforeEach(() => {
	mock.timers.enable({ apis: ["Date"], now: NOW });
	mock.method(Math, "random", () => 0);
});
afterEach(() => {
	mock.timers.reset();
	mock.restoreAll();
});

const shown = (windows: readonly { label: string; kind: string; used: number; resetsAt: number; seconds: number }[]) =>
	windows.map(({ label, kind, used, resetsAt, seconds }) => [label, kind, used, resetsAt, seconds]);

it("reads Claude's and Codex's windows", () => {
	assert.deepEqual(
		shown(
			claudeWindows({
				five_hour: { utilization: 7, resets_at: null },
				seven_day: null,
				limits: [{ kind: "weekly_scoped", percent: 3, scope: { model: { display_name: "Fable" } } }],
			}),
		),
		[
			["Session", "session", 7, 0, 18_000],
			["Fable", "model", 3, 0, 604_800],
		],
	);
	const window = (used: number, seconds: number, reset: number) => ({
		used_percent: used,
		limit_window_seconds: seconds,
		reset_at: reset,
	});
	assert.deepEqual(
		shown(
			codexWindows({
				rate_limit: { primary_window: window(20, 18_000, 5), secondary_window: window(40, 604_800, 9) },
			}),
		),
		[
			["Session", "session", 20, 5000, 18_000],
			["Weekly", "weekly", 40, 9000, 604_800],
		],
	);
	// A plan without a weekly limit.
	assert.deepEqual(shown(codexWindows({ rate_limit: { primary_window: window(1, 2_592_000, 5) } })), [
		["Monthly", "weekly", 1, 5000, 2_592_000],
	]);
});

const bucket = (id: string, window: string, left: number, reset?: string) => ({
	id,
	window,
	remaining_fraction: left,
	...(reset === undefined ? {} : { reset_time: reset }),
});
const agy = (...groups: object[]) =>
	JSON.stringify({ status: "SUCCESS", command: { name: "usage", data: { groups } } });
const GEMINI = {
	name: "Gemini Models",
	buckets: [bucket("w", "weekly", 0.75, "2026-01-08T00:00:00Z"), bucket("h", "5h", 0.5)],
};
const OTHERS = { name: "Claude and GPT models", buckets: [bucket("3p", "5h", 1)] };

it("reads Antigravity's windows, its own models' first and the shorter before the longer", () => {
	assert.deepEqual(shown(antigravityWindows(JSON.parse(agy(OTHERS, GEMINI))) ?? []), [
		["Session", "session", 50, 0, 18_000],
		["Weekly", "weekly", 25, Date.parse("2026-01-08T00:00:00Z"), 604_800],
		["Claude and GPT", "model", 0, 0, 18_000],
	]);
	for (const other of [null, {}, { command: { data: {} } }, "made-up"])
		assert.equal(antigravityWindows(other), undefined);
});

it("reads what is left of a Google AI plan, and takes nothing said for nothing known", () => {
	assert.deepEqual(shown(googlePlanWindows({ remainingPercentage: 94.9, resetTime: "2026-02-01T00:00:00Z" }) ?? []), [
		["Monthly", "model", 5.1, Date.parse("2026-02-01T00:00:00Z"), 2_592_000],
	]);
	assert.equal(googlePlanWindows({ remainingPercentage: 0 })?.[0]?.used, 100);
	assert.equal(googlePlanWindows({ remainingPercentage: 100.5 })?.[0]?.used, 0);
	for (const other of [{}, { remainingPercentage: "0" }, { resetTime: "made-up" }, null, []])
		assert.equal(googlePlanWindows(other), undefined);
});

it("asks Google where the plan's requests go, with their headers, and follows nobody elsewhere", async () => {
	const sent: [string, RequestInit][] = [];
	const answer = (response: Response) => async (url: string, init: RequestInit) => {
		sent.push([url, init]);
		return response;
	};
	const headers = { authorization: "Bearer made-up" };
	const good = await askGooglePlan(answer(Response.json({ remainingPercentage: 60 })), { headers });
	assert.equal(good.kind === "answered" && good.windows[0]?.used, 40);
	assert.equal(sent[0]?.[0], "https://generativelanguage.googleapis.com/v1alpha:getUsagePerUserQuota");
	assert.equal(new Headers(sent[0]?.[1].headers).get("authorization"), "Bearer made-up");
	assert.equal(sent[0]?.[1].redirect, "error");
	await askGooglePlan(answer(Response.json({})), { headers, baseUrl: "https://example.test:8443/v1beta" });
	assert.equal(sent[1]?.[0], "https://example.test:8443/v1alpha:getUsagePerUserQuota");
	const failures: [() => Promise<Asked>, string, string][] = [
		[
			() => askGooglePlan(answer(new Response("made-up", { status: 403 })), { headers }),
			"Google answered 403",
			"refused",
		],
		[() => askGooglePlan(answer(new Response("", { status: 503 })), { headers }), "Google answered 503", "failed"],
		[() => askGooglePlan(answer(Response.json({})), { headers }), "Google's answer can't be read", "unreadable"],
		[
			() => askGooglePlan(() => Promise.reject(new Error("made-up")), { headers }),
			"Google couldn't be asked",
			"failed",
		],
	];
	for (const [ask, why, code] of failures) {
		const asked = await ask();
		assert.deepEqual(asked.kind === "failed" && [asked.why, asked.code], [why, code]);
	}
});

/** A store in memory, which keeps text. */
function memory() {
	const texts = new Map<string, string>();
	const key = ({ machine, provider }: { machine: string; provider: string }) => `${machine}\n${provider}`;
	return {
		texts,
		readings: async (signIn: { machine: string; provider: string }) => readingsFrom(texts.get(key(signIn)) ?? ""),
		keepReadings: async (kept: { machine: string; provider: string; readings: KeptReading[] }) => {
			texts.set(key(kept), readingsText(kept.readings));
		},
	};
}

/** A machine with Antigravity's folder (or none), its command answering `outputs` by the program's name. */
function antigravity(outputs: Record<string, Output>, there = true) {
	const ran: string[] = [];
	const m = { outputs, there, ran };
	const host: UsageMachine = {
		home: "/home/user",
		windows: false,
		fetch: () => assert.fail("Antigravity's limits aren't asked for by a request"),
		read: () => assert.fail("nothing of Antigravity's sign-in is read"),
		info: async (file) => {
			assert.equal(file, ".gemini/antigravity-cli");
			return m.there ? { changed: 1, size: 0 } : undefined;
		},
		run: async (argv, { seconds }) => {
			assert.deepEqual(argv.slice(1), ["usage", "--json"]);
			assert.ok(seconds <= 30);
			ran.push(argv[0]!);
			return m.outputs[argv[0]!] ?? { code: 127, stdout: "", stderr: "" };
		},
	};
	const store = memory();
	let readings = usageReadings();
	return Object.assign(m, {
		host,
		restart: () => {
			readings = usageReadings();
		},
		read: (fresh = false) => readings({ machine: "machine", provider: "antigravity", host, store }, { fresh }),
	});
}
const said = (stdout: string): Output => ({ code: 0, stdout, stderr: "" });
const complains = (stderr: string): Output => ({ code: 1, stdout: "", stderr });
const OWN = "/home/user/.local/bin/agy";

it("asks Antigravity's own command, also where the server's PATH lacks it, and keeps its numbers as any other's", async () => {
	const m = antigravity({ [OWN]: said(agy(GEMINI)) });
	const first = await m.read();
	assert.ok(first.kind === "ready" && first.failed === undefined);
	assert.deepEqual(m.ran, ["agy", OWN]);
	mock.timers.tick(30_000);
	await m.read();
	assert.equal(m.ran.length, 2);
	mock.timers.tick(MINUTE);
	m.outputs = { agy: complains("made-up") };
	const later = await m.read();
	assert.ok(later.kind === "ready");
	assert.deepEqual([later.at, later.failed, later.code], [first.at, "Antigravity couldn't tell its limits", "failed"]);
	m.restart();
	const restarted = await m.read();
	assert.deepEqual([restarted.kind, restarted.code, m.ran.length], ["ready", "failed", 3]);
});

it("says why Antigravity tells no limits", async () => {
	for (const [outputs, why, code] of [
		[{}, /agy was not found/, "failed"],
		[{ agy: complains("Error: unexpected argument 'usage'") }, /update it to 1\.5\.22/, "old-version"],
		[{ agy: complains("Please sign in first") }, /run agy on the machine to sign in/, "expired"],
		[{ agy: { code: 124, stdout: "", stderr: "" } }, /took too long/, "failed"],
		[{ agy: said("made-up, no JSON") }, /can't be read/, "unreadable"],
		[{ agy: said("{}") }, /can't be read/, "unreadable"],
	] as const) {
		const answer = await antigravity(outputs).read();
		assert.ok(answer.kind === "unavailable");
		assert.match(answer.why, why);
		assert.equal(answer.code, code);
		assert.doesNotMatch(answer.why, /made-up/);
	}
	const none = antigravity({ agy: said(agy(GEMINI)) }, false);
	assert.deepEqual(await none.read(), {
		kind: "unavailable",
		why: "No Antigravity sign-in on this machine",
		code: "none",
	});
	assert.deepEqual([await hasSignIn(none.host, "antigravity"), none.ran.length], [false, 0]);
});

it("drops Antigravity's numbers once nobody is signed in: the next may be another", async () => {
	const m = antigravity({ agy: said(agy(GEMINI)) });
	await m.read();
	mock.timers.tick(MINUTE);
	m.outputs = { agy: complains("Please sign in") };
	assert.equal((await m.read()).kind, "unavailable");
	mock.timers.tick(MINUTE);
	m.outputs = { agy: complains("made-up") };
	assert.equal((await m.read()).kind, "unavailable");
});

/** A Google AI plan the host asks for itself. */
function plan(answer: () => Promise<Asked>) {
	const store = memory();
	const m = { answer, asked: 0, store };
	const readings = usageReadings();
	const ask = () => {
		m.asked++;
		return m.answer();
	};
	return Object.assign(m, {
		read: (fresh = false) => readings({ machine: "plan", provider: "google", ask, store }, { fresh }),
	});
}
const used = (share: number) => async (): Promise<Asked> => ({
	kind: "answered",
	windows: [
		{ id: "monthly", label: "Monthly", kind: "model", used: share, resetsAt: NOW + 20 * 24 * HOUR, seconds: 0 },
	],
});

it("keeps a plan's numbers beyond a week while Google can't be asked, and shares one request", async () => {
	const m = plan(used(40));
	const [first, second] = await Promise.all([m.read(), m.read()]);
	assert.deepEqual(first, second);
	assert.equal(m.asked, 1);
	m.answer = () => Promise.reject(new Error("made-up"));
	mock.timers.tick(10 * 24 * HOUR);
	const kept = await m.read();
	assert.ok(kept.kind === "ready");
	assert.deepEqual([kept.windows[0]?.used, kept.at, kept.code], [40, NOW, "failed"]);
	assert.doesNotMatch(JSON.stringify(kept), /made-up/);
	// The next month's share is another.
	mock.timers.tick(11 * 24 * HOUR);
	assert.equal((await m.read()).kind, "unavailable");
});

it("asks sooner for a person who wants new numbers, but not while the provider asked to wait", async () => {
	const m = plan(used(40));
	await m.read();
	mock.timers.tick(5_000);
	await m.read(true);
	assert.equal(m.asked, 1);
	mock.timers.tick(5_000);
	await m.read();
	assert.equal(m.asked, 1);
	await m.read(true);
	assert.equal(m.asked, 2);
	m.answer = async () => ({ kind: "failed", why: "made-up", code: "refused", status: 429, retryAfter: 5 * MINUTE });
	mock.timers.tick(MINUTE);
	await m.read(true);
	await m.read(true);
	assert.equal(m.asked, 3);
});

it("still says that the numbers are kept ones when they are read again after a refused look for new ones", async () => {
	const m = plan(used(40));
	await m.read();
	mock.timers.tick(11_000);
	m.answer = async () => ({ kind: "failed", why: "made-up", code: "refused", status: 429, retryAfter: 5 * MINUTE });
	const refused = await m.read(true);
	assert.ok(refused.kind === "ready" && refused.code === "refused" && refused.next !== undefined);
	assert.deepEqual(await m.read(), refused);
	assert.equal(m.asked, 2);
	m.answer = used(50);
	mock.timers.tick(5 * MINUTE);
	const newer = await m.read();
	assert.ok(newer.kind === "ready" && newer.failed === undefined);
});

it("takes back only what it wrote as text", () => {
	const readings: KeptReading[] = [
		{ account: "", from: 5, until: 9 },
		{
			account: "made-up",
			from: 0,
			until: 9,
			good: {
				since: 1,
				at: 2,
				windows: [{ id: "a", label: "A", kind: "model", used: 1.5, resetsAt: 3, seconds: 0 }],
			},
			failure: { why: "made-up", code: "refused", times: 1, until: 4, refused: "made-up" },
		},
	];
	assert.deepEqual(readingsFrom(readingsText(readings)), readings);
	const broken = readingsText([{ ...readings[1]!, until: "9" as never }]);
	for (const other of ["", "[]", "null", '{"version":2,"readings":[]}', broken])
		assert.deepEqual(readingsFrom(other), []);
});

it("gives a host's commands seconds, the home and a folder below it, and tells how they ended", async () => {
	const calls: { argv: readonly string[]; options: Record<string, unknown> }[] = [];
	let result: object = { ok: true, value: { exitCode: 3 } };
	const machine = usageMachine(
		{
			home: "/home/user",
			platform: "posix",
			env: {
				exec: async (
					argv: string[],
					options: Record<string, never> & { onOutput: (...args: unknown[]) => void },
				) => {
					calls.push({ argv, options });
					options.onOutput("out", {}, { stream: "stdout" });
					options.onOutput("err", {}, { stream: "stderr" });
					return result;
				},
			},
		} as never,
		{ background: {}, withSignal: (signal) => ({ signal }), below: (folder, relative) => `${folder}/${relative}` },
	);
	assert.deepEqual(await machine.run(["made-up"], { seconds: 7, folder: ".claude" }), {
		code: 3,
		stdout: "out",
		stderr: "err",
	});
	const { cwd, timeout, env } = calls[0]!.options as { cwd: string; timeout: number; env: Record<string, string> };
	assert.deepEqual([cwd, timeout, env.HOME], ["/home/user/.claude", 7, "/home/user"]);
	for (const [code, ends] of [
		["timeout", 124],
		["spawn_error", 127],
	]) {
		result = { ok: false, error: { code } };
		assert.equal((await machine.run(["made-up"], { seconds: 1 })).code, ends);
	}
});
