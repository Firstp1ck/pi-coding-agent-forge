// An expired sign-in: `claude` or `codex` on the machine renews its own, then the usage is read. Both programs,
// Anthropic and the sign-ins are made up, and each machine is a throwaway home.

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { chmod, mkdir, readFile, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, it, mock } from "node:test";
import { fileURLToPath } from "node:url";
import { appendedPath, BACKGROUND_CONTEXT as ctx, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { Connection, type ExecutionEnv, NodeExecutionEnv, RemoteExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import { BROWSER_SKIP, DESKTOP, owner } from "@earendil-works/pi-roam/v1/testing";
import { usageMachine } from "@firstpick/pi-utils/usage-limits";
import { claudeSignIns, codexSignIns } from "@firstpick/pi-utils/usage-limits/sign-in";
import { Overview } from "../src/contract.ts";

import { world } from "./world.ts";

const HOUR = 3_600_000;
const PATH = process.env.PATH;
const folders: string[] = [];
after(() => {
	process.env.PATH = PATH;
	for (const each of folders) rmSync(each, { recursive: true, force: true });
});
const folder = (name: string) => {
	const made = mkdtempSync(join(tmpdir(), `overview-${name}-`));
	folders.push(made);
	return made;
};
const program = async (path: string, script: string) => {
	await writeFile(path, `#!/bin/sh\n${script}\n`);
	await chmod(path, 0o755);
};

const signIn = (accessToken: unknown, hours: number) =>
	JSON.stringify({
		claudeAiOauth: { accessToken, refreshToken: "made-up-refresh", expiresAt: Date.now() + hours * HOUR },
	});
const EXPIRED = signIn("made-up-old", -1);
const RENEWS = 'cp "$HOME/renewed.json" "$HOME/.claude/.credentials.json"';
const EMPTIES = `echo '{"claudeAiOauth":{"accessToken":"","expiresAt":0}}' > "$HOME/.claude/.credentials.json"`;

/** Notes which variables a program was started with, never their values: they may be the machine's own secrets. */
const NAMES = `awk 'BEGIN { for (name in ENVIRON) print name }' > "$HOME/env" 2>/dev/null`;

/** Puts a stand-in `claude` first on the `PATH`, which notes how it was started, then runs `then`. */
async function standIn(then: string, setsid = true) {
	const bin = folder("claude");
	await program(join(bin, "claude"), `echo "$* in $PWD" >> "$HOME/started"\n${NAMES}\n${then}`);
	if (setsid) process.env.PATH = `${bin}:/usr/bin:/bin`;
	else {
		// As on macOS: only what the stand-in and the renewal need, and perl notes that it was used.
		for (const each of ["cp", "sleep"]) await symlink(`/usr/bin/${each}`, join(bin, each));
		await program(join(bin, "perl"), `echo used >> "$HOME/perl"\nexec /usr/bin/perl "$@"`);
		process.env.PATH = bin;
	}
	return bin;
}

/** The sign-in, renewed when it expired, as a read of the limits takes it. */
async function settled(signIns: ReturnType<typeof claudeSignIns>, host: MachineHost, signal?: AbortSignal) {
	const on = usageMachine(host, { background: ctx, withSignal: withAbortSignal, below: appendedPath });
	const found = await signIns.read("machine", on, signal);
	if (found.kind !== "expired") return found;
	const none = await signIns.renewed("machine", on, found.account, signal);
	if (none !== undefined) return none;
	const now = await signIns.read("machine", on, signal);
	return now.kind === "expired" ? { kind: "none" as const, ...signIns.notRenewed } : now;
}

type Exec = ExecutionEnv["exec"];
/** A machine keeping `kept`, on `env`; `exec` and `beforeRead` stand between the plugin and it. */
async function machine(
	kept: string | undefined,
	options: {
		env?: (home: string) => ExecutionEnv;
		exec?: (real: Exec) => Exec;
		beforeRead?: (count: number) => void;
		platform?: "windows";
	} = {},
) {
	const home = folder("home");
	const file = join(home, ".claude", ".credentials.json");
	await mkdir(dirname(file));
	if (kept !== undefined) await writeFile(file, kept);
	await writeFile(join(home, "renewed.json"), signIn("made-up-new", 8));
	const env = options.env?.(home) ?? new NodeExecutionEnv({ cwd: home });
	const exec: Exec = (...args) => env.exec(...args);
	let reads = 0;
	const host = {
		env: {
			exec: options.exec?.(exec) ?? exec,
			readTextFile: (...args: Parameters<ExecutionEnv["readTextFile"]>) => {
				options.beforeRead?.(++reads);
				return env.readTextFile(...args);
			},
		},
		home,
		platform: options.platform ?? "posix",
	} as unknown as MachineHost;
	const signIns = claudeSignIns();
	const lines = async (name: string) =>
		(await readFile(join(home, name), "utf8").catch(() => "")).split("\n").filter(Boolean);
	return {
		home,
		file,
		env,
		lines,
		started: async () => (await lines("started")).length,
		settled: () => settled(signIns, host),
		/** The token, or why there is none. */
		read: async (signal?: AbortSignal) => {
			const found = await settled(signIns, host, signal);
			if (found.kind === "none") assert.doesNotMatch(found.why, /made-up/);
			return found.kind === "valid" ? found.token : found.why;
		},
	};
}
const until = async (what: () => Promise<boolean>) => {
	for (let tries = 0; !(await what()); tries++) {
		assert.ok(tries < 200, "waited too long");
		await new Promise((done) => setTimeout(done, 25));
	}
};

it("has claude renew an expired sign-in away from any project, whatever the environment signs in with", async () => {
	await standIn(RENEWS);
	const m = await machine(EXPIRED);
	const others = ["CONFIG_DIR", "SECURESTORAGE_CONFIG_DIR", "CODE_OAUTH_TOKEN", "CODE_SIMPLE", "CODE_USE_BEDROCK"]
		.concat(["CODE_USE_VERTEX", "CODE_USE_FOUNDRY", "CODE_USE_ANTHROPIC_AWS"])
		.map((each) => `CLAUDE_${each}`)
		.concat(["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"]);
	const before = { ...process.env };
	for (const each of others) process.env[each] = "made-up";
	try {
		assert.equal(await m.read(), "made-up-new");
	} finally {
		for (const each of others)
			if (before[each] === undefined) delete process.env[each];
			else process.env[each] = before[each];
	}
	assert.deepEqual(await m.lines("started"), [`auth status --json in ${join(m.home, ".claude")}`]);
	assert.ok((await m.lines("env")).includes("HOME"));
	assert.deepEqual(
		(await m.lines("env")).filter((name) => others.includes(name)),
		[],
	);
});

it("starts nothing for a sign-in that is valid, missing, signed out or unreadable", async () => {
	await standIn(RENEWS);
	const oauth = (value: unknown) => JSON.stringify({ claudeAiOauth: value });
	for (const [kept, answer] of [
		[signIn("made-up-valid", 1), /^made-up-valid$/],
		[undefined, /^No Claude Code sign-in/],
		["{}", /not signed in/],
		[oauth({ accessToken: "", expiresAt: 0 }), /not signed in/],
		["made-up, no JSON", /can't be read/],
		["null", /can't be read/],
		[oauth(null), /can't be read/],
		[oauth({ accessToken: { made: "up" }, expiresAt: 0 }), /can't be read/],
		[oauth({ expiresAt: 0 }), /can't be read/],
		[oauth({ accessToken: "made-up" }), /can't be read/],
		[oauth({ accessToken: "made-up", expiresAt: "0" }), /can't be read/],
		['{"claudeAiOauth":{"accessToken":"made-up","expiresAt":1e999}}', /can't be read/],
	] as const) {
		const m = await machine(kept);
		assert.match(await m.read(), answer);
		assert.equal(await m.started(), 0);
	}
	const folderInstead = await machine(undefined);
	await mkdir(folderInstead.file);
	assert.match(await folderInstead.read(), /can't be read/);
});

it("starts nothing on Windows, nor where claude can't get a session of its own", async () => {
	const bin = await standIn(RENEWS, false);
	const windows = await machine(EXPIRED, { platform: "windows" });
	assert.match(await windows.read(), /run claude on the machine to renew it/);
	assert.equal(await windows.started(), 0);
	await rm(join(bin, "perl"));
	const plain = await machine(EXPIRED);
	assert.match(await plain.read(), /run claude on the machine to renew it/);
	assert.equal(await plain.started(), 0);
});

const piEnv = () => {
	const root = dirname(dirname(fileURLToPath(import.meta.resolve("@earendil-works/pi-env"))));
	const name = `pi-env-${process.platform}-${process.arch}`;
	return new Connection({ command: [join(root, "bin", name, "pi-env")] });
};
for (const setsid of [true, false])
	for (const end of ["the command's timeout", "the environment's cleanup", "a closed connection"] as const)
		it(`claude outlives ${end}${setsid ? "" : ", without setsid"}, and the next read finds its work`, async () => {
			await standIn(`sleep 1; ${RENEWS}`, setsid);
			const connection = end === "a closed connection" ? piEnv() : undefined;
			const m = await machine(EXPIRED, {
				...(connection && {
					env: (home) => new RemoteExecutionEnv({ connection, id: "pi-env:test", cwd: home }),
				}),
				exec: (real) => (argv, options, context) => {
					// Seconds: more than the script's own wait, and no more than a reader would sit through.
					assert.ok(options?.timeout !== undefined && options.timeout > 20 && options.timeout <= 60);
					return real(argv, end === "the command's timeout" ? { ...options, timeout: 0.5 } : options, context);
				},
			});
			const reading = m.read();
			await until(async () => (await m.started()) === 1);
			if (end === "the environment's cleanup") await m.env.cleanup(ctx);
			await connection?.close();
			assert.match(await reading, /may still be renewing it/);
			assert.equal(await readFile(m.file, "utf8"), EXPIRED);
			// Not started again meanwhile.
			if (connection === undefined) assert.match(await m.read(), /may still be renewing it/);
			await until(async () => (await readFile(m.file, "utf8")).includes("made-up-new"));
			if (connection === undefined) assert.equal(await m.read(), "made-up-new");
			assert.equal(await m.started(), 1);
			assert.equal((await m.lines("perl")).length, setsid ? 0 : 1);
		});

it("stops waiting for a claude that takes too long, and leaves it running", async () => {
	await standIn(`sleep 1.5; ${RENEWS}`);
	const m = await machine(EXPIRED, {
		exec: (real) => (argv, options, context) =>
			real(
				(argv as string[]).map((each) => each.replace("-lt 100", "-lt 2")),
				options,
				context,
			),
	});
	assert.match(await m.read(), /may still be renewing it/);
	await until(async () => (await m.read()) === "made-up-new");
	assert.equal(await m.started(), 1);
});

it("shares one attempt among readers, and one that leaves does not end it", async () => {
	await standIn(`sleep 0.5; ${RENEWS}`);
	const m = await machine(EXPIRED);
	const leaving = new AbortController();
	const left = assert.rejects(m.read(leaving.signal));
	const others = [m.read(), m.read()];
	setTimeout(() => leaving.abort(), 200);
	await left;
	assert.deepEqual(await Promise.all(others), ["made-up-new", "made-up-new"]);
	assert.equal(await m.started(), 1);
});

it("starts nothing for readers that all left before, and at once for the next", async () => {
	await standIn(RENEWS);
	const leaving = new AbortController();
	// The reader's own read of the file, then the attempt's: it leaves during the second.
	const m = await machine(EXPIRED, { beforeRead: (count) => count === 2 && leaving.abort() });
	await assert.rejects(m.read(leaving.signal));
	await assert.rejects(m.read(leaving.signal));
	assert.equal(await m.started(), 0);
	assert.equal(await m.read(), "made-up-new");

	const first = new AbortController();
	const shared = await machine(EXPIRED, { beforeRead: (count) => count === 3 && first.abort() });
	const left = assert.rejects(shared.read(first.signal));
	assert.equal(await shared.read(), "made-up-new");
	await left;
	assert.equal(await shared.started(), 1);
});

it("says that claude couldn't renew it and waits longer after each failure, but not for a new sign-in", async () => {
	await standIn("exit 0");
	const m = await machine(EXPIRED);
	mock.timers.enable({ apis: ["Date"], now: Date.now() });
	try {
		const starts: number[] = [];
		for (const minutes of [0, 0.9, 0.2, 1.8, 0.3]) {
			mock.timers.tick(minutes * 60_000);
			assert.match(await m.read(), /couldn't renew it: run claude on the machine/);
			starts.push(await m.started());
		}
		assert.deepEqual(starts, [1, 1, 2, 2, 3]);
		await writeFile(m.file, signIn("made-up-own", 1));
		assert.equal(await m.read(), "made-up-own");
		// Expired again: the earlier failures no longer count.
		await writeFile(m.file, EXPIRED);
		assert.match(await m.read(), /couldn't renew it/);
		assert.equal(await m.started(), 4);
	} finally {
		mock.timers.reset();
	}
});

it("asks to sign in again when claude emptied a sign-in its issuer refused", async () => {
	await standIn(EMPTIES);
	const m = await machine(EXPIRED);
	for (let reads = 0; reads < 2; reads++) assert.match(await m.read(), /not signed in .*: run claude/);
	assert.equal(await m.started(), 1);
});

it("never answers a token the last read shows as expired", async () => {
	await standIn(RENEWS);
	const m = await machine(EXPIRED, {
		// The reader's, the attempt's before and after, and the reader's last.
		beforeRead: (count) => {
			if (count === 4) mock.timers.enable({ apis: ["Date"], now: Date.now() + 9 * HOUR });
		},
	});
	try {
		assert.match(await m.read(), /couldn't renew it/);
	} finally {
		mock.timers.reset();
	}
});

it("says that claude was not found", async (t) => {
	// Never the machine's own `claude`, which the renewal would find in these.
	if (["/usr/bin", "/bin", "/usr/local/bin", "/opt/homebrew/bin"].some((each) => existsSync(join(each, "claude"))))
		return t.skip("this machine has a claude of its own there");
	await rm(await standIn(""), { recursive: true });
	assert.match(await (await machine(EXPIRED)).read(), /claude was not found/);
});

/** Codex's sign-in, its token expiring in `hours`. */
const codexSignIn = (name: string, hours: number) => {
	const claims = { name, sub: "made-up-person", exp: Math.floor((Date.now() + hours * HOUR) / 1000) };
	const token = `made-up.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.made-up`;
	return { token, file: JSON.stringify({ tokens: { access_token: token, account_id: "made-up-workspace" } }) };
};

/** A machine with Codex's sign-in `kept`, and a stand-in `codex` first on the `PATH` that runs `then`. */
async function codexMachine(kept: string, then: string, exec?: (real: Exec) => Exec) {
	const bin = folder("codex");
	await program(join(bin, "codex"), `echo "$* in $PWD" >> "$HOME/started"\n${NAMES}\n${then}`);
	process.env.PATH = `${bin}:/usr/bin:/bin`;
	const home = folder("home");
	await mkdir(join(home, ".codex"));
	await writeFile(join(home, ".codex", "auth.json"), kept);
	const renewed = codexSignIn("made-up-new", 200);
	await writeFile(join(home, "renewed.json"), renewed.file);
	const env = new NodeExecutionEnv({ cwd: home });
	const real: Exec = (...args) => env.exec(...args);
	const host = {
		env: { exec: exec?.(real) ?? real, readTextFile: env.readTextFile.bind(env) },
		home,
		platform: "posix",
	} as unknown as MachineHost;
	const signIns = codexSignIns();
	return {
		lock: join(home, ".codex", ".pi-roam-renewing"),
		renewed: renewed.token,
		read: () => settled(signIns, host),
		/** As a server started anew, which knows nothing of the attempts before. */
		readAnew: () => settled(codexSignIns(), host),
		text: (name: string) => readFile(join(home, name), "utf8").catch(() => ""),
	};
}

/** Renews a while after it was started, and notes what it hears meanwhile and when its input ends. */
const APP_SERVER = `( sleep 0.8; echo renewed >> "$HOME/heard"; cp "$HOME/renewed.json" "$HOME/.codex/auth.json" ) &
while read -r line; do echo "$line" >> "$HOME/heard"; done
echo ended >> "$HOME/heard"
wait`;

it("has codex renew an expired sign-in, its input held until that is done", async () => {
	const m = await codexMachine(codexSignIn("made-up-old", -1).file, APP_SERVER);
	const before = { ...process.env };
	for (const each of ["CODEX_HOME", "CODEX_ACCESS_TOKEN", "OPENAI_API_KEY"]) process.env[each] = "made-up";
	try {
		const found = await m.read();
		assert.equal(found.kind === "valid" && found.token, m.renewed);
	} finally {
		for (const each of ["CODEX_HOME", "CODEX_ACCESS_TOKEN", "OPENAI_API_KEY"])
			if (before[each] === undefined) delete process.env[each];
			else process.env[each] = before[each];
	}
	assert.match(await m.text("started"), /^app-server in .*\/\.codex\n$/);
	assert.doesNotMatch(await m.text("env"), /^(CODEX_HOME|CODEX_ACCESS_TOKEN|OPENAI_API_KEY)$/m);
	const heard = (await m.text("heard")).trim().split("\n");
	assert.deepEqual(heard.splice(-2), ["renewed", "ended"]);
	assert.deepEqual(
		heard.map((line) => JSON.parse(line).method),
		["initialize", "initialized", "account/rateLimits/read"],
	);
});

it("codex outlives the command's timeout, and the next read finds its work", async () => {
	const m = await codexMachine(
		codexSignIn("made-up-old", -1).file,
		APP_SERVER,
		(real) => (argv, options, context) => real(argv, { ...options, timeout: 0.3 }, context),
	);
	const early = await m.read();
	assert.match(early.kind === "none" ? early.why : "", /codex may still be renewing it/);
	await until(async () => (await m.text("heard")).endsWith("renewed\nended\n"));
	const found = await m.read();
	assert.equal(found.kind === "valid" && found.token, m.renewed);
	assert.equal((await m.text("started")).trim().split("\n").length, 1);
});

it("waits for a codex that still renews instead of starting another", async () => {
	let calls = 0;
	const m = await codexMachine(
		codexSignIn("made-up-old", -1).file,
		APP_SERVER,
		(real) => (argv, options, context) => real(argv, calls++ === 0 ? { ...options, timeout: 0.3 } : options, context),
	);
	assert.equal((await m.read()).kind, "none");
	const found = await m.readAnew();
	assert.equal(found.kind === "valid" && found.token, m.renewed);
	assert.equal((await m.text("started")).trim().split("\n").length, 1);
});

it("starts one codex for servers that look at the same moment", async () => {
	const m = await codexMachine(codexSignIn("made-up-old", -1).file, APP_SERVER);
	for (const found of await Promise.all([m.readAnew(), m.readAnew(), m.readAnew()]))
		assert.equal(found.kind === "valid" && found.token, m.renewed);
	assert.equal((await m.text("started")).trim().split("\n").length, 1);
	assert.equal(existsSync(m.lock), false);
});

it("isn't kept from renewing by what a crash left behind", async () => {
	const m = await codexMachine(codexSignIn("made-up-old", -1).file, APP_SERVER);
	await mkdir(m.lock);
	const old = new Date(Date.now() - 12 * 60_000);
	await utimes(m.lock, old, old);
	assert.equal((await m.read()).kind, "valid");
	assert.equal(existsSync(m.lock), false);
});

it("starts nothing when the file holds another account's sign-in by then", async () => {
	await standIn(RENEWS);
	let file = "";
	const other = JSON.stringify({ claudeAiOauth: { accessToken: "made-up-b", expiresAt: 1 } });
	// The reader's own read, then the attempt's.
	const m = await machine(EXPIRED, { beforeRead: (count) => count === 2 && writeFileSync(file, other) });
	file = m.file;
	const found = await m.settled();
	assert.equal(await m.started(), 0);
	assert.equal(found.kind, "none");
});

it("tells whose sign-in the file holds after a renewal, and has another account's renewed at once", async () => {
	const other = JSON.stringify({
		claudeAiOauth: { accessToken: "made-up-b", expiresAt: 1, accountUuid: "made-up-b", organizationUuid: "made-up" },
	});
	await standIn('cp "$HOME/other.json" "$HOME/.claude/.credentials.json"; exit 1');
	const m = await machine(EXPIRED);
	await writeFile(join(m.home, "other.json"), other);
	const [first, second] = [await m.settled(), await m.settled()];
	assert.ok(first.kind === "none" && second.kind === "none");
	assert.equal(first.account, second.account);
	assert.equal(await m.started(), 2);
	await rm(join(m.home, "other.json"));
	await m.settled();
	assert.equal(await m.started(), 2);
});

it("starts no codex for a sign-in that is valid, of unknown age, or none of ChatGPT's", async () => {
	const valid = codexSignIn("made-up", 1);
	for (const [kept, answer] of [
		[valid.file, valid.token],
		['{"tokens":{"access_token":"made-up"}}', "made-up"],
		['{"OPENAI_API_KEY":"made-up","tokens":null}', "Codex is not signed in with ChatGPT"],
		["made-up, no JSON", "Codex's sign-in file can't be read"],
		["null", "Codex's sign-in file can't be read"],
	] as const) {
		const m = await codexMachine(kept, "exit 0");
		const found = await m.read();
		assert.equal(found.kind === "valid" ? found.token : found.why, answer);
		assert.equal(await m.text("started"), "");
	}
});

it("says that codex couldn't renew it", async () => {
	const m = await codexMachine(codexSignIn("made-up-old", -1).file, "cat > /dev/null");
	const found = await m.read();
	assert.match(found.kind === "none" ? found.why : "", /codex couldn't renew it: run codex on the machine/);
});

/** A Pi whose device keeps `kept`, its requests to Anthropic answered here and their tokens noted. */
async function pi(kept: string, use: (w: Awaited<ReturnType<typeof world>>, asked: unknown[]) => Promise<void>) {
	const real = globalThis.fetch;
	const asked: unknown[] = [];
	// This device's requests are the server's own `fetch`, taken at its start: replaced before.
	globalThis.fetch = (input, init) => {
		if (!String(input instanceof Request ? input.url : input).startsWith("https://api.anthropic.com/"))
			return real(input, init);
		asked.push(new Headers(init?.headers).get("authorization"));
		return Promise.resolve(Response.json({ five_hour: { utilization: 7, resets_at: null } }));
	};
	process.env.PATH = `${process.env.PATH}${delimiter}${PATH}`;
	const w = await world({ viewport: DESKTOP });
	try {
		const { home } = w.page.server;
		await mkdir(join(home, ".claude"), { recursive: true });
		await writeFile(join(home, ".claude", ".credentials.json"), kept);
		await writeFile(join(home, "renewed.json"), signIn("made-up-new", 8));
		await use(w, asked);
	} finally {
		globalThis.fetch = real;
		await w.page.close(ctx);
	}
}

it("shows the limits on the card after the sign-in expired, once allowed", { skip: BROWSER_SKIP }, async () => {
	await standIn(RENEWS);
	await pi(EXPIRED, async ({ page, claude }, asked) => {
		const started = join(page.server.home, "started");
		const card = `document.querySelector("[data-overview-float]")`;
		const allow = `[...(${card}?.querySelectorAll("button") ?? [])].find((each) => each.innerText.trim() === "Allow")`;
		await page.open(`/at/w/${claude}?from=pi.coding.app`);
		await page.browser.wait(`!!(${allow})`);
		assert.equal(existsSync(started), false);
		await page.browser.evaluate(`(${allow}).click()`);
		await page.browser.wait(`${card}?.innerText.includes("93%")`);
		assert.deepEqual(asked, ["Bearer made-up-new"]);
		assert.equal((await readFile(started, "utf8")).trim().split("\n").length, 1);
		assert.equal(await page.browser.evaluate(`document.documentElement.outerHTML.includes("made-up")`), false);
	});
});

it(
	"keeps an answer of Anthropic while it stands, only while its sign-in is there",
	{ skip: BROWSER_SKIP },
	async () => {
		await standIn("exit 0");
		await pi('{"claudeAiOauth":{"accessToken":"","expiresAt":0}}', async (w, asked) => {
			const { server } = w.page;
			const file = join(server.home, ".claude", ".credentials.json");
			const own = await server.client(await owner(server, ctx), ctx);
			const params = { workspace: w.session };
			const at = { at: { machine: w.machine, folder: w.folder }, provider: "claude" as const };
			const usage = () =>
				own.root(async (call) => {
					const answer = await (await call.get(Overview, params)).usage(at, call);
					assert.doesNotMatch(JSON.stringify(answer), /made-up/);
					return answer.kind === "unavailable" ? answer.why : answer.kind;
				}, ctx);
			assert.equal(await usage(), "off");
			await own.root(async (call) => (await call.get(Overview, params)).allowUsage({ ...at, on: true }, call), ctx);
			assert.match(await usage(), /not signed in/);
			await writeFile(file, EXPIRED);
			assert.match(await usage(), /couldn't renew it/);
			assert.deepEqual(asked, []);
			await writeFile(file, signIn("made-up-own", 8));
			assert.equal(await usage(), "ready");
			assert.equal(await usage(), "ready");
			await rm(file);
			assert.match(await usage(), /^No Claude Code sign-in/);
			assert.deepEqual(asked, ["Bearer made-up-own"]);
		});
	},
);
