// What is kept of the usage answers: the last good numbers while requests fail, and when the next one is sent. The
// providers and the sign-ins are made up, and the clock is the test's.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it, mock } from "node:test";
import { retryAfterOf } from "../src/usage-limits/ask.mts";
import { type KeptReading, type MachineProvider, usageMachine, usageReadings } from "../src/usage-limits/index.mts";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
/** How long an answer of Anthropic's stands. */
const STANDS = 5 * MINUTE;

beforeEach(() => {
	mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-01-05T10:00:00Z") });
	// Waits without the random part.
	mock.method(Math, "random", () => 0);
});
afterEach(() => {
	mock.timers.reset();
	mock.restoreAll();
});

const claude = (token: string, account = "made-up-a", hours = 8) =>
	JSON.stringify({
		claudeAiOauth: {
			accessToken: token,
			expiresAt: Date.now() + hours * HOUR,
			accountUuid: account,
			organizationUuid: "made-up-org",
		},
	});
const jwt = (claims: object) => `made-up.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.made-up`;
const codex = (person: string, workspace = "made-up-workspace") =>
	JSON.stringify({ tokens: { access_token: jwt({ sub: person }), account_id: workspace } });

const answer = (used: number, resetsIn = 3 * HOUR) => ({
	five_hour: { utilization: used, resets_at: new Date(Date.now() + resetsIn).toISOString() },
	seven_day: { utilization: used + 1, resets_at: new Date(Date.now() + 90 * HOUR).toISOString() },
});
const limits = (used: number, resetsIn?: number) => Response.json(answer(used, resetsIn));
/** `~/.claude.json` with an answer Claude Code got `ago`, of `account`, and who is signed in there. */
const ownNumbers = (
	used: number,
	ago: number,
	account = "made-up-a",
	signedIn = account,
	organization = "made-up-org",
) =>
	JSON.stringify({
		cachedUsageUtilization: { fetchedAtMs: Date.now() - ago, accountUuid: account, utilization: answer(used) },
		oauthAccount: { accountUuid: signedIn, organizationUuid: organization, emailAddress: "made-up" },
	});
const status = (code: number, headers: Record<string, string> = {}) => new Response("{}", { status: code, headers });

/** A machine with `file` as its sign-in (`undefined`: none, `null`: unreadable), its provider answering `answer`. */
function machine(file: string | undefined | null, answer: () => Response | Promise<Response>) {
	/** `reading`: what a read of the file waits for once the file was read. */
	const m = {
		file,
		answer,
		asked: [] as Headers[],
		reading: undefined as Promise<void> | undefined,
		/** `~/.claude.json`, and how often it was read. */
		own: undefined as string | undefined,
		/** What a read of it waits for once the file was read. */
		ownReading: undefined as Promise<void> | undefined,
		ownRead: 0,
		/** What the store holds, as text: what can't be stored doesn't come back. */
		stored: "[]",
		broken: false,
	};
	const host = {
		home: "/home/user",
		platform: "windows",
		env: {
			fileInfo: async () =>
				m.own === undefined
					? { ok: false, error: { code: "not_found" } }
					: { ok: true, value: { mtimeMs: m.own.length + Number(/\d{13}/.exec(m.own)?.[0]), size: m.own.length } },
			readTextFile: async (path: string) => {
				if (path.endsWith("/.claude.json")) {
					m.ownRead++;
					const { own, ownReading } = m;
					await ownReading;
					return { ok: true, value: own };
				}
				const { file, reading } = m;
				await reading;
				if (typeof file === "string") return { ok: true, value: file };
				return { ok: false, error: { code: file === null ? "permission_denied" : "not_found" } };
			},
		},
		fetch: async (_url: string, init: RequestInit) => {
			m.asked.push(new Headers(init.headers));
			return m.answer();
		},
	};
	// The machine as a host has it, through the same step as in a plugin.
	const TOOLS = {
		background: {},
		withSignal: (abortSignal: AbortSignal) => ({ abortSignal }),
		below: (folder: string, relative: string) => `${folder}/${relative}`,
	};
	const store = {
		readings: async () => JSON.parse(m.stored) as KeptReading[],
		keepReadings: async (kept: { readings: KeptReading[] }) => {
			if (m.broken) throw new Error("the store is broken");
			m.stored = JSON.stringify(kept.readings);
		},
	};
	let readings = usageReadings();
	const read = (provider: MachineProvider = "claude", signal?: AbortSignal, since?: number) =>
		readings(
			{ machine: "machine", provider, host: usageMachine(host as never, TOOLS), store },
			{ signal, ...(since === undefined ? {} : { since }) },
		);
	return Object.assign(m, {
		read,
		/** The server starts again: only what is stored is left. */
		restart: () => {
			readings = usageReadings();
		},
		/** In short: the shares used and why the last request failed, or why there is nothing. */
		shows: async (provider?: MachineProvider) => {
			const usage = await read(provider);
			assert.doesNotMatch(JSON.stringify(usage), /made-up/);
			if (usage.kind === "unavailable") return usage.why;
			const used = usage.windows.map((window) => window.used).join(" ");
			return usage.failed === undefined ? used : `${used}, ${usage.failed}`;
		},
	});
}

it("asks Anthropic at every fifth of a card's reads a minute apart and ChatGPT at each, also after a slow answer", async () => {
	for (const [provider, file, every] of [
		["claude", claude("made-up"), 5],
		["codex", codex("made-up"), 1],
	] as const) {
		const m = machine(file, () => {
			mock.timers.tick(9 * SECOND);
			return provider === "claude" ? limits(7) : Response.json({ rate_limit: null });
		});
		await m.read(provider);
		mock.timers.tick(every * MINUTE - 20 * SECOND);
		await m.read(provider);
		assert.equal(m.asked.length, 1);
		mock.timers.tick(11 * SECOND);
		await m.read(provider);
		assert.equal(m.asked.length, 2);
	}
});

it("counts the minutes from the read's begin, whatever came before its request", async () => {
	const m = machine(claude("made-up"), () => limits(7));
	const began = Date.now();
	mock.timers.tick(20 * SECOND);
	await m.read("claude", undefined, began);
	mock.timers.tick(STANDS - 20 * SECOND);
	await m.shows();
	assert.equal(m.asked.length, 2);
});

it("keeps the last good numbers and their time while requests fail, then shows new ones", async () => {
	const m = machine(claude("made-up"), () => limits(7));
	const start = Date.now();
	assert.equal(await m.shows(), "7 8");
	mock.timers.tick(STANDS);
	for (const [answer, why] of [
		[() => status(500), "Anthropic answered 500"],
		[() => Promise.reject(new Error("made-up")), "Anthropic couldn't be asked"],
		[() => new Response("made-up, no JSON"), "Anthropic couldn't be asked"],
		[() => Response.json(null), "Anthropic's answer can't be read"],
		[() => Response.json({ error: "made-up" }), "Anthropic's answer can't be read"],
		[() => Response.json({ five_hour: { utilization: "made-up" } }), "Anthropic's answer can't be read"],
		[() => Response.json({ five_hour: [], seven_day: null }), "Anthropic's answer can't be read"],
	] as const) {
		m.answer = answer;
		assert.equal(await m.shows(), `7 8, ${why}`);
		const usage = await m.read();
		assert.equal(usage.kind === "ready" && usage.at, start);
		mock.timers.tick(5 * MINUTE);
	}
	assert.equal(m.asked.length, 8);
	m.answer = () => limits(20);
	assert.equal(await m.shows(), "20 21");
});

it("says why when there were no numbers yet", async () => {
	const m = machine(claude("made-up"), () => status(429));
	assert.equal(await m.shows(), "Anthropic answered 429");
});

it("takes an answer that names no limits for one", async () => {
	const m = machine(claude("made-up"), () => limits(7));
	await m.shows();
	mock.timers.tick(STANDS);
	m.answer = () => Response.json({ five_hour: null, seven_day: null });
	assert.equal(await m.shows(), "");
});

it("asks anew at once for a limit that was reset meanwhile", async () => {
	const m = machine(claude("made-up"), () => limits(7, 5 * SECOND));
	await m.shows();
	m.answer = () => limits(0);
	mock.timers.tick(4 * SECOND);
	assert.equal(await m.shows(), "7 8");
	mock.timers.tick(SECOND);
	assert.equal(await m.shows(), "0 1");
	// A provider that is late to name the next end isn't asked again and again.
	m.answer = () => limits(7, -SECOND);
	mock.timers.tick(STANDS);
	for (let reads = 0; reads < 2; reads++) assert.equal(await m.shows(), "8");
	assert.equal(m.asked.length, 3);
});

it("drops a kept limit once it was reset", async () => {
	const m = machine(claude("made-up", "made-up-a", 200), () => limits(7, STANDS + MINUTE));
	await m.shows();
	m.answer = () => status(500);
	mock.timers.tick(STANDS);
	assert.equal(await m.shows(), "7 8, Anthropic answered 500");
	mock.timers.tick(MINUTE);
	assert.equal(await m.shows(), "8, Anthropic answered 500");
	mock.timers.tick(90 * HOUR);
	assert.equal(await m.shows(), "Anthropic answered 500");
});

/** How long after a failure the next request is sent, for each of `count` failures in a row. */
async function waits(answer: () => Response, count: number, provider: MachineProvider = "claude"): Promise<number[]> {
	const m = machine(provider === "claude" ? claude("made-up", "made-up-a", 1000) : codex("made-up"), answer);
	const found: number[] = [];
	await m.read(provider);
	for (let each = 1; each <= count; each++) {
		let waited = 0;
		while (m.asked.length === each) {
			assert.ok(waited < 200_000, "never asked again");
			mock.timers.tick(5 * SECOND);
			waited += 5;
			await m.read(provider);
		}
		found.push(waited);
	}
	return found;
}

it("waits as long as the provider asks, else longer after each failure, and soon after a passing one", async () => {
	assert.deepEqual(await waits(() => status(429, { "retry-after": "600" }), 2), [600, 600]);
	assert.deepEqual(await waits(() => status(429, { "retry-after": "172800" }), 1), [172_800]);
	assert.deepEqual(await waits(() => status(429, { "retry-after": "2" }), 1), [30]);
	const nothingSaid = () => status(429, { "retry-after": "0" });
	assert.deepEqual(await waits(nothingSaid, 5), [120, 240, 480, 600, 600]);
	assert.deepEqual(await waits(nothingSaid, 7, "codex"), [60, 120, 240, 480, 960, 1800, 1800]);
	assert.deepEqual(await waits(() => status(401), 3), [60, 120, 240]);
	assert.deepEqual(await waits(() => status(503), 7), [10, 20, 40, 80, 160, 300, 300]);
	const now = Date.now();
	assert.equal(retryAfterOf(new Date(now + 90 * SECOND).toUTCString(), now), 90 * SECOND);
	for (const nothing of [null, "", "soon", "0", new Date(now - SECOND).toUTCString()])
		assert.equal(retryAfterOf(nothing, now), undefined);
});

it("tries another token at once after a refusal, but not when the provider asked to wait", async () => {
	const m = machine(claude("made-up-1"), () => status(401));
	await m.shows();
	await m.shows();
	assert.equal(m.asked.length, 1);
	m.file = claude("made-up-2");
	m.answer = () => status(429);
	assert.equal(await m.shows(), "Anthropic answered 429");
	assert.equal(m.asked.length, 2);
	m.file = claude("made-up-3");
	await m.shows();
	assert.equal(m.asked.length, 2);
});

it("never shows one account's numbers for another's, and asks for the other's at once", async () => {
	const m = machine(claude("made-up-1"), () => limits(7));
	await m.shows();
	mock.timers.tick(STANDS);
	m.answer = () => status(429);
	// The same account with a new token.
	m.file = claude("made-up-2");
	assert.equal(await m.shows(), "7 8, Anthropic answered 429");
	m.file = claude("made-up-3", "made-up-b");
	assert.equal(await m.shows(), "Anthropic answered 429");
	assert.equal(m.asked.length, 3);
	// Back: its numbers are gone, its wait isn't.
	m.file = claude("made-up-2");
	assert.equal(await m.shows(), "Anthropic answered 429");
	assert.equal(m.asked.length, 3);
});

it("shows the new account's numbers while the last ones still stand", async () => {
	const m = machine(claude("made-up-1"), () => limits(7));
	await m.shows();
	m.file = claude("made-up-2", "made-up-b");
	m.answer = () => limits(50);
	assert.equal(await m.shows(), "50 51");
	m.file = undefined;
	assert.equal(await m.shows(), "No Claude Code sign-in on this machine");
});

it("isn't misled by a read of the account before that ends late", async () => {
	const m = machine(claude("made-up-1"), () => limits(7));
	const { promise, resolve } = Promise.withResolvers<void>();
	m.reading = promise;
	const slow = m.shows();
	m.reading = undefined;
	m.file = claude("made-up-2", "made-up-b");
	m.answer = () => limits(50);
	assert.equal(await m.shows(), "50 51");
	resolve();
	assert.equal(await slow, "50 51");
	// Nor was anything asked again: the new account's numbers never went.
	assert.equal(m.asked.length, 1);
});

it("doesn't bring back numbers asked for before the account changed", async () => {
	const { promise, resolve: late } = Promise.withResolvers<Response>();
	const m = machine(claude("made-up-1"), () => promise);
	const leaving = new AbortController();
	const left = assert.rejects(m.read("claude", leaving.signal));
	await new Promise((done) => setTimeout(done, 20));
	leaving.abort();
	await left;
	const first = m.file;
	m.file = claude("made-up-2", "made-up-b");
	m.answer = () => limits(50);
	await m.shows();
	late(limits(7));
	await new Promise((done) => setTimeout(done, 20));
	m.file = first;
	m.answer = () => limits(20);
	assert.equal(await m.shows(), "20 21");
});

it("tries a new token when the request it waited for was refused with the old one", async () => {
	const { promise, resolve } = Promise.withResolvers<Response>();
	const m = machine(claude("made-up-1"), () => promise);
	const first = m.shows();
	await new Promise((done) => setTimeout(done, 20));
	m.file = claude("made-up-2");
	m.answer = () => limits(7);
	const second = m.shows();
	await new Promise((done) => setTimeout(done, 20));
	resolve(status(401));
	assert.deepEqual(await Promise.all([first, second]), ["7 8", "7 8"]);
	assert.equal(m.asked.length, 2);
});

it("renews nothing while the provider asked to wait", async () => {
	const m = machine(claude("made-up"), () => status(429));
	await m.shows();
	m.file = claude("made-up", "made-up-a", -1);
	assert.equal(await m.shows(), "Anthropic answered 429");
	mock.timers.tick(2 * MINUTE);
	assert.match(await m.shows(), /^The sign-in expired/);
});

it("tells people of one ChatGPT workspace apart", async () => {
	const m = machine(codex("made-up-a"), () =>
		Response.json({ rate_limit: { primary_window: { used_percent: 20, limit_window_seconds: 18_000 } } }),
	);
	assert.equal(await m.shows("codex"), "20");
	assert.equal(m.asked[0]?.get("chatgpt-account-id"), "made-up-workspace");
	mock.timers.tick(MINUTE);
	m.answer = () => status(500);
	assert.equal(await m.shows("codex"), "20, ChatGPT answered 500");
	m.file = codex("made-up-b");
	assert.equal(await m.shows("codex"), "ChatGPT answered 500");
});

it("keeps the numbers of a sign-in that expired or can't be read, not of one that is gone", async () => {
	for (const [file, shown] of [
		[() => claude("made-up", "made-up-a", -1), /^7 8, The sign-in expired/],
		[() => null, /^7 8, .*can't be read/],
		[() => "made-up, no JSON", /^7 8, .*can't be read/],
		[() => claude("made-up", "made-up-b", -1), /^The sign-in expired/],
		[() => undefined, /^No Claude Code sign-in/],
		[() => '{"claudeAiOauth":{"accessToken":"","expiresAt":0}}', /^Claude Code is not signed in/],
	] as const) {
		const m = machine(claude("made-up"), () => limits(7));
		await m.shows();
		mock.timers.tick(STANDS);
		m.file = file();
		assert.match(await m.shows(), shown);
		assert.equal(m.asked.length, 1);
		// What was dropped doesn't come back with the sign-in.
		m.file = claude("made-up");
		m.answer = () => status(500);
		assert.equal((await m.shows()).startsWith("7 8, "), shown.source.startsWith("^7 8"));
	}
});

it("says so at once when the sign-in can't be read, beside the numbers", async () => {
	const m = machine(claude("made-up"), () => limits(7));
	await m.shows();
	m.file = null;
	assert.match(await m.shows(), /^7 8, .*can't be read/);
	m.file = claude("made-up");
	assert.equal(await m.shows(), "7 8");
});

it("keeps ChatGPT's numbers too when an answer is malformed", async () => {
	const used = (share: unknown) => () => Response.json({ rate_limit: { primary_window: { used_percent: share } } });
	const m = machine(codex("made-up"), used(20));
	await m.shows("codex");
	for (const answer of [used("made-up"), used(undefined), () => Response.json({ rate_limit: "made-up" })]) {
		mock.timers.tick(10 * MINUTE);
		m.answer = answer;
		assert.equal(await m.shows("codex"), "20, ChatGPT's answer can't be read");
	}
	mock.timers.tick(10 * MINUTE);
	m.answer = () => Response.json({ rate_limit: null });
	assert.equal(await m.shows("codex"), "");
});

it("shares one request among readers, also when the one who began it leaves", async () => {
	const { promise, resolve: answer } = Promise.withResolvers<Response>();
	const m = machine(claude("made-up"), () => promise);
	const leaving = new AbortController();
	const left = assert.rejects(m.read("claude", leaving.signal));
	const others = [m.shows(), m.shows()];
	await new Promise((done) => setTimeout(done, 20));
	leaving.abort();
	await left;
	answer(limits(7));
	assert.deepEqual(await Promise.all(others), ["7 8", "7 8"]);
	assert.equal(m.asked.length, 1);
});

it("keeps a late answer of the account before away from the next one", async () => {
	const { promise, resolve: late } = Promise.withResolvers<Response>();
	const m = machine(claude("made-up-1"), () => promise);
	const first = m.shows();
	await new Promise((done) => setTimeout(done, 20));
	m.file = claude("made-up-2", "made-up-b");
	m.answer = () => limits(50);
	assert.equal(await m.shows(), "50 51");
	late(limits(7));
	assert.equal(await first, "50 51");
	assert.equal(await m.shows(), "50 51");
});

it("shows the last numbers after a restart, and keeps to the wait", async () => {
	const m = machine(claude("made-up"), () => limits(7));
	await m.shows();
	const at = Date.now();
	mock.timers.tick(STANDS);
	m.answer = () => status(429, { "retry-after": "0" });
	await m.shows();
	m.restart();
	assert.deepEqual(await m.read().then((usage) => usage.kind === "ready" && [usage.at, usage.failed, usage.next]), [
		at,
		"Anthropic answered 429",
		at + STANDS + 2 * MINUTE,
	]);
	assert.equal(m.asked.length, 2);
	// Nor does a restart make the waits short again.
	mock.timers.tick(2 * MINUTE);
	await m.shows();
	m.restart();
	mock.timers.tick(3 * MINUTE);
	await m.shows();
	assert.equal(m.asked.length, 3);
	mock.timers.tick(MINUTE);
	m.answer = () => limits(20);
	assert.equal(await m.shows(), "20 21");
	m.restart();
	assert.equal(await m.shows(), "20 21");
	assert.equal(m.asked.length, 4);
});

it("keeps to the wait after a restart without numbers too, and says until when", async () => {
	const m = machine(claude("made-up"), () => status(429));
	await m.shows();
	m.restart();
	assert.deepEqual(await m.read(), {
		kind: "unavailable",
		why: "Anthropic answered 429",
		code: "refused",
		next: Date.now() + 2 * MINUTE,
	});
	assert.equal(m.asked.length, 1);
	// A refused sign-in names no time: it doesn't pass by itself.
	const refused = machine(claude("made-up"), () => status(401));
	assert.deepEqual(await refused.read(), {
		kind: "unavailable",
		why: "Anthropic answered 401",
		code: "expired",
	});
});

it("shows no numbers after a restart that are another account's, have ended, or can't be told whose they are", async () => {
	const m = machine(claude("made-up"), () => limits(7));
	await m.shows();
	m.answer = () => status(429);
	m.restart();
	m.file = null;
	assert.equal(await m.shows(), "Claude Code's sign-in file can't be read");
	m.file = claude("made-up", "made-up-a", 200);
	assert.equal(await m.shows(), "7 8");
	m.restart();
	mock.timers.tick(4 * HOUR);
	assert.equal(await m.shows(), "8, Anthropic answered 429");
	m.restart();
	m.file = claude("made-up-2", "made-up-b");
	assert.equal(await m.shows(), "Anthropic answered 429");
	m.restart();
	m.file = claude("made-up", "made-up-a", 200);
	assert.equal(await m.shows(), "Anthropic answered 429");
});

it("stores no token and no account by its name", async () => {
	const m = machine(claude("made-up"), () => limits(7));
	await m.shows();
	assert.match(m.stored, /"used":7/);
	assert.doesNotMatch(m.stored, /made-up/);
	m.answer = () => status(401);
	mock.timers.tick(STANDS);
	await m.shows();
	assert.match(m.stored, /"refused"/);
	assert.doesNotMatch(m.stored, /made-up/);
});

it("shows the numbers without the store, and stores them once it works again", async () => {
	const log = mock.method(console, "error", () => {});
	const m = machine(claude("made-up"), () => limits(7));
	m.broken = true;
	assert.equal(await m.shows(), "7 8");
	assert.equal(log.mock.callCount(), 1);
	m.broken = false;
	await m.shows();
	await new Promise((done) => setTimeout(done, 5));
	m.restart();
	assert.equal(await m.shows(), "7 8");
	assert.equal(m.asked.length, 1);
});

it("takes Claude Code's own numbers instead of asking while they are fresh, and beside a failure when newer", async () => {
	const m = machine(claude("made-up"), () => status(429));
	m.own = ownNumbers(30, MINUTE);
	assert.equal(await m.shows(), "30 31");
	assert.equal(m.asked.length, 0);
	mock.timers.tick(4 * MINUTE);
	assert.equal(await m.shows(), "30 31, Anthropic answered 429");
	assert.equal(m.asked.length, 1);
	assert.equal(m.ownRead, 1);
	// Claude Code got an answer meanwhile.
	mock.timers.tick(MINUTE);
	m.own = ownNumbers(40, 0);
	assert.equal(await m.shows(), "40 41");
	assert.equal(m.asked.length, 1);
	m.restart();
	m.own = undefined;
	assert.equal(await m.shows(), "40 41");
	// Older ones than what is kept are left.
	m.restart();
	m.own = ownNumbers(1, HOUR);
	mock.timers.tick(STANDS);
	assert.equal(await m.shows(), "40 41, Anthropic answered 429");
});

it("takes no numbers of Claude Code's that may be another account's, or that it can't read", async () => {
	for (const own of [
		ownNumbers(30, 0, "made-up-b"),
		ownNumbers(30, 0, "made-up-b", "made-up-a"),
		ownNumbers(30, 0, "made-up-a", "made-up-b"),
		ownNumbers(30, 0, "made-up-a", "made-up-a", "made-up-other-org"),
		ownNumbers(30, -HOUR),
		"{}",
		"made-up, no JSON",
		JSON.stringify({ ...JSON.parse(ownNumbers(30, 0)), cachedUsageUtilization: { accountUuid: "made-up-a" } }),
	]) {
		const m = machine(claude("made-up"), () => status(429));
		m.own = own;
		assert.equal(await m.shows(), "Anthropic answered 429");
	}
});

it("takes no numbers of Claude Code's from before the account changed, also after a restart", async () => {
	// One account in two organizations: the numbers name the account alone.
	const other = JSON.parse(claude("made-up-2"));
	other.claudeAiOauth.organizationUuid = "made-up-other-org";
	const m = machine(claude("made-up-1"), () => limits(7));
	await m.shows();
	m.answer = () => status(429);
	m.file = JSON.stringify(other);
	m.own = ownNumbers(30, SECOND, "made-up-a", "made-up-a", "made-up-other-org");
	assert.equal(await m.shows(), "Anthropic answered 429");
	m.restart();
	assert.equal(await m.shows(), "Anthropic answered 429");
	mock.timers.tick(MINUTE);
	m.own = ownNumbers(50, 0, "made-up-a", "made-up-a", "made-up-other-org");
	assert.equal(await m.shows(), "50 51");
});

it("has a second card wait for Claude Code's numbers instead of asking, also when the first leaves", async () => {
	const { promise, resolve } = Promise.withResolvers<void>();
	const m = machine(claude("made-up"), () => limits(7));
	m.own = ownNumbers(30, 0);
	m.ownReading = promise;
	const leaving = new AbortController();
	const left = assert.rejects(m.read("claude", leaving.signal));
	const second = m.shows();
	await new Promise((done) => setTimeout(done, 5));
	leaving.abort();
	await left;
	resolve();
	assert.equal(await second, "30 31");
	assert.deepEqual([m.ownRead, m.asked.length], [1, 0]);
	m.restart();
	m.own = undefined;
	assert.equal(await m.shows(), "30 31");
});

it("shows none of Claude Code's numbers when the account changed while they were read", async () => {
	const { promise, resolve } = Promise.withResolvers<void>();
	const m = machine(claude("made-up-1"), () => limits(50));
	m.own = ownNumbers(30, 0);
	m.ownReading = promise;
	const shown = m.shows();
	await new Promise((done) => setTimeout(done, 5));
	m.file = claude("made-up-2", "made-up-b");
	resolve();
	assert.equal(await shown, "50 51");
});

it("remembers after a restart that the account changed, also when nothing else is stored", async () => {
	for (const between of [() => claude("made-up-2", "made-up-b"), () => undefined]) {
		const m = machine(claude("made-up-1"), () => limits(7));
		await m.shows();
		m.file = between();
		m.answer = () => Response.json({ five_hour: null, seven_day: null });
		await m.shows();
		await new Promise((done) => setTimeout(done, 5));
		const rows = JSON.parse(m.stored) as KeptReading[];
		// What the cleanup leaves.
		m.stored = JSON.stringify(rows.filter(({ until }) => until > Date.now()));
		assert.equal(JSON.parse(m.stored).length, 1);
		m.restart();
		m.file = claude("made-up-1");
		m.own = ownNumbers(30, SECOND);
		m.answer = () => status(429);
		assert.equal(await m.shows(), "Anthropic answered 429");
	}
});

it("asks again when the clock was set back below the last numbers", async () => {
	const m = machine(claude("made-up", "made-up-a", 200), () => limits(7));
	await m.shows();
	m.restart();
	mock.timers.setTime(Date.now() - 24 * HOUR);
	m.answer = () => limits(20);
	assert.equal(await m.shows(), "20 21");
});

it("shows nothing of an account that signed out while Claude Code had no numbers of it", async () => {
	const m = machine(claude("made-up-1"), () => limits(7));
	await m.shows();
	mock.timers.tick(STANDS);
	m.answer = () => status(429);
	assert.equal(await m.shows(), "7 8, Anthropic answered 429");
	mock.timers.tick(MINUTE);
	const { promise, resolve } = Promise.withResolvers<void>();
	m.own = "{}1767607200000";
	m.ownReading = promise;
	const shown = m.shows();
	await new Promise((done) => setTimeout(done, 5));
	m.file = claude("made-up-2", "made-up-b");
	resolve();
	assert.equal(await shown, "Anthropic answered 429");
	assert.equal(m.asked.length, 3);
});

it("doesn't take the ended wait of an earlier account for a change of it", async () => {
	const m = machine(claude("made-up-1"), () => status(429));
	await m.shows();
	m.file = claude("made-up-2", "made-up-b");
	await m.shows();
	mock.timers.tick(HOUR);
	m.own = ownNumbers(30, MINUTE, "made-up-b");
	m.restart();
	assert.equal(await m.shows(), "30 31");
});
