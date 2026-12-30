// An expired Claude sign-in: `claude` on the machine renews it, then the usage is read. `claude`, Anthropic and the
// sign-ins are made up, and each machine is a throwaway home.

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { chmod, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, it, mock } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as ctx, withCancel } from "@earendil-works/pi-roam/v1";
import { Connection, type ExecutionEnv, NodeExecutionEnv, RemoteExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import { BROWSER_SKIP, DESKTOP, owner } from "@earendil-works/pi-roam/v1/testing";
import { Overview } from "../src/contract.ts";
import { claudeSignIns } from "../src/usage-sign-in.ts";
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

/** Puts a stand-in `claude` first on the `PATH`, which notes how it was started, then runs `then`. */
async function standIn(then: string, setsid = true) {
	const bin = folder("claude");
	await program(join(bin, "claude"), `echo "$* in $PWD" >> "$HOME/started"\nenv > "$HOME/env"\n${then}`);
	if (setsid) process.env.PATH = `${bin}:/usr/bin:/bin`;
	else {
		// As on macOS: only what the stand-in and the renewal need, and perl notes that it was used.
		for (const each of ["cp", "env", "sleep"]) await symlink(`/usr/bin/${each}`, join(bin, each));
		await program(join(bin, "perl"), `echo used >> "$HOME/perl"\nexec /usr/bin/perl "$@"`);
		process.env.PATH = bin;
	}
	return bin;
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
		/** The token, or why there is none. */
		read: async (context = ctx) => {
			const found = await signIns("machine", host, context);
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
	assert.deepEqual(
		(await m.lines("env")).filter((line) => others.includes(line.split("=")[0] ?? "")),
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
	const leaving = withCancel(ctx);
	const left = assert.rejects(m.read(leaving.context));
	const others = [m.read(), m.read()];
	setTimeout(() => leaving.cancel(), 200);
	await left;
	assert.deepEqual(await Promise.all(others), ["made-up-new", "made-up-new"]);
	assert.equal(await m.started(), 1);
});

it("starts nothing for readers that all left before, and at once for the next", async () => {
	await standIn(RENEWS);
	const leaving = withCancel(ctx);
	// The reader's own read of the file, then the attempt's: it leaves during the second.
	const m = await machine(EXPIRED, { beforeRead: (count) => count === 2 && leaving.cancel() });
	await assert.rejects(m.read(leaving.context));
	await assert.rejects(m.read(leaving.context));
	assert.equal(await m.started(), 0);
	assert.equal(await m.read(), "made-up-new");

	const first = withCancel(ctx);
	const shared = await machine(EXPIRED, { beforeRead: (count) => count === 3 && first.cancel() });
	const left = assert.rejects(shared.read(first.context));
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

it("keeps an answer of Anthropic for a minute, never one about the sign-in", { skip: BROWSER_SKIP }, async () => {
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
		await rm(file);
		assert.equal(await usage(), "ready");
		assert.deepEqual(asked, ["Bearer made-up-own"]);
	});
});
