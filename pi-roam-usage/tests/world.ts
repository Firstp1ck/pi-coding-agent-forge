// A disposable Pi whose machine has made-up histories and sign-ins, opened in headless Chromium. The price list, the
// limits' servers and Antigravity's command are stood in for: nothing leaves the machine, and nothing real is read.

import { rmSync } from "node:fs";
import { chmod, mkdir, mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { type OpenedPage, openPage, owner, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { testPluginFrom } from "../../dev/pi-roam/test-fixture.mts";
import * as made from "./histories.ts";

export const PLUGIN = testPluginFrom(new URL("..", import.meta.url));
const THREAD_SIDEBAR = testPluginFrom(new URL("../../pi-roam-thread-sidebar/", import.meta.url));

/**
 * Where the programs keep their histories, below a folder of the test's own: the plugin reads as the server starts,
 * before a test has the server's home. Never the real ones.
 */
const FOLDERS = {
	CODEX_HOME: ".codex",
	CLAUDE_CONFIG_DIR: ".claude",
	PI_CODING_AGENT_DIR: ".pi/agent",
	PI_CODING_AGENT_SESSION_DIR: ".pi/agent/sessions",
	T3CODE_HOME: ".t3",
	XDG_DATA_HOME: ".local/share",
} as const;

const rates = (input: number, output: number, cached: number) => ({
	input_cost_per_token: input / 1e6,
	output_cost_per_token: output / 1e6,
	cache_read_input_token_cost: cached / 1e6,
});
export const PRICES = {
	sample_spec: { input_cost_per_token: "a number" },
	"gpt-6.3-astra": rates(8, 40, 0.4),
	"gpt-6.1-sol": rates(2, 10, 0.1),
	"claude-opus-5-5": { ...rates(4, 20, 0.2), cache_creation_input_token_cost: 5e-6 },
	"claude-opus-5-6": { ...rates(4, 20, 0.2), cache_creation_input_token_cost: 5e-6 },
	"gemini/gemini-4-neon": rates(3, 15, 0.15),
};

const later = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
const AGY = () =>
	JSON.stringify({
		status: "SUCCESS",
		command: {
			name: "usage",
			data: {
				groups: [
					{
						name: "Gemini Models",
						buckets: [
							{ id: "gemini-weekly", window: "weekly", remaining_fraction: 1, reset_time: later(22.5) },
							{ id: "gemini-5h", window: "5h", remaining_fraction: 1, reset_time: later(4.99) },
						],
					},
					{ name: "Claude and GPT models", buckets: [{ id: "3p-5h", window: "5h", remaining_fraction: 1 }] },
				],
			},
		},
	});

export type Asked = { readonly url: string; readonly authorization: string | null };

export type World = {
	readonly page: OpenedPage;
	/** The folder the histories are below. */
	readonly home: string;
	/** The requests to the limits' servers. */
	readonly asked: Asked[];
	/** The price list's answers from now on; `undefined`: no network. */
	readonly prices: { list: unknown };
	/** What the limits' servers answer with from now on. */
	readonly limits: { status: number; held?: Promise<void> };
	close(): Promise<void>;
};

export async function world(options: {
	readonly viewport: Viewport;
	readonly colorScheme?: "light" | "dark";
	readonly prices?: unknown;
	readonly threadSidebar?: boolean;
	readonly plugins?: readonly string[];
	readonly fill?: (home: string) => Promise<void>;
}): Promise<World> {
	const bin = await mkdtemp(join(tmpdir(), "usage-bin-"));
	process.once("exit", () => rmSync(bin, { recursive: true, force: true }));
	await writeFile(join(bin, "agy"), `#!/bin/sh\ncat <<'JSON'\n${AGY()}\nJSON\n`);
	await chmod(join(bin, "agy"), 0o755);
	const before = { ...process.env };
	process.env.PATH = `${bin}${delimiter}${before.PATH}`;
	const home = await mkdtemp(join(tmpdir(), "usage-home-"));
	process.once("exit", () => rmSync(home, { recursive: true, force: true }));
	for (const [name, folder] of Object.entries(FOLDERS)) process.env[name] = join(home, folder);
	await (options.fill ?? month)(home);
	// Antigravity's folder has no variable of its own: its histories stand where T3 Code keeps them.
	await mkdir(join(home, ".t3/userdata/providers"), { recursive: true });
	await symlink(join(home, ".gemini"), join(home, ".t3/userdata/providers/antigravity"));
	const asked: Asked[] = [];
	const prices = { list: "prices" in options ? options.prices : PRICES };
	const answers: World["limits"] = { status: 200 };
	const real = globalThis.fetch;
	// This device's requests are the server's own `fetch`, taken at its start: replaced before.
	globalThis.fetch = async (input, init) => {
		const url = String(input instanceof Request ? input.url : input);
		if (url.startsWith("https://raw.githubusercontent.com/")) {
			if (prices.list === undefined) throw new TypeError("no network");
			return Response.json(prices.list);
		}
		const limits = url.startsWith("https://api.anthropic.com/")
			? {
					five_hour: { utilization: 6, resets_at: later(2.19) },
					seven_day: { utilization: 18, resets_at: later(95.2) },
					limits: [
						{
							kind: "weekly_scoped",
							percent: 3,
							resets_at: later(95.2),
							scope: { model: { display_name: "Fable" } },
						},
					],
				}
			: url.startsWith("https://chatgpt.com/")
				? {
						rate_limit: {
							primary_window: {
								used_percent: 4,
								limit_window_seconds: 604_800,
								reset_at: Date.parse(later(150.2)) / 1000,
							},
						},
					}
				: undefined;
		if (limits === undefined) return real(input, init);
		asked.push({ url, authorization: new Headers(init?.headers).get("authorization") });
		await answers.held;
		if (answers.status !== 200) return new Response("{}", { status: answers.status });
		return Response.json(limits);
	};
	const restore = () => {
		globalThis.fetch = real;
		process.env = before;
	};
	try {
		const page = await openPage(
			{
				plugins: [PLUGIN, ...(options.threadSidebar === true ? [THREAD_SIDEBAR] : []), ...(options.plugins ?? [])],
				viewport: options.viewport,
				colorScheme: options.colorScheme ?? "dark",
				allowWarnings: "the host's own pages are not under test",
				as: async (server) => {
					await signIns(server.home);
					return owner(server, ctx);
				},
			},
			ctx,
		);
		// English whatever the machine's language is.
		const userAgent = await page.browser.evaluate<string>("navigator.userAgent");
		await page.browser.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: "en" });
		return {
			page,
			home,
			asked,
			prices,
			limits: answers,
			close: async () => {
				await page.close(ctx);
				restore();
			},
		};
	} catch (error) {
		restore();
		throw error;
	}
}

/** Whether the page shows a total, and not only has one. */
export const SEEN = `document.querySelector("[data-usage-total]").checkVisibility({ visibilityProperty: true })`;

/** What the page asks from here on waits in the browser until the answer is called. */
export async function holdCalls(browser: OpenedPage["browser"]): Promise<() => Promise<unknown>> {
	await browser.evaluate(`(() => {
		const send = WebSocket.prototype.send;
		const held = [];
		WebSocket.prototype.send = function (data) { held.push([this, data]); };
		window.letGo = () => {
			WebSocket.prototype.send = send;
			for (const [socket, data] of held) send.call(socket, data);
		};
	})()`);
	return () => browser.evaluate("window.letGo()");
}

async function signIns(home: string): Promise<void> {
	await mkdir(join(home, ".claude"), { recursive: true });
	await mkdir(join(home, ".codex"), { recursive: true });
	await mkdir(join(home, ".gemini/antigravity-cli"), { recursive: true });
	const claude = { claudeAiOauth: { accessToken: "made-up-claude", expiresAt: Date.now() + 3_600_000 } };
	await writeFile(join(home, ".claude/.credentials.json"), JSON.stringify(claude));
	const codex = { tokens: { access_token: "made-up-codex", account_id: "made-up" } };
	await writeFile(join(home, ".codex/auth.json"), JSON.stringify(codex));
}

/** A month of work with every program, the same at each run but for the dates. */
export async function month(home: string): Promise<void> {
	const now = Date.now() - 60_000;
	const wave = (day: number, shift: number, sharp: number) =>
		Math.max(0, Math.sin((day + shift) / 2.6) * Math.sin((day + shift) / 7.1)) ** sharp;
	for (let day = 0; day < 30; day++) {
		const at = now - (29 - day) * made.DAY;
		const codex = Math.round(900_000 * wave(day, 3, 1.4));
		for (const [model, by] of [
			["gpt-6.3-astra", 1],
			["gpt-6.1-sol", 0.4],
		] as const) {
			const uses = Array.from({ length: 6 }, () => ({
				in: Math.round(codex * by * 40),
				cached: Math.round(codex * by * 38),
				out: Math.round(codex * by * 0.2),
				thinking: Math.round(codex * by * 0.05),
			}));
			await made.codex(home, `${model}-${day}`, made.codexEntries(`${model}-${day}`, model, at, uses));
		}
		const claude = Math.round(60_000_000 * wave(day, 12, 2));
		if (claude > 0)
			await made.claude(home, `claude-${day}`, [
				made.claudeEntry(`claude-${day}`, `${day}`, day < 20 ? "claude-opus-5-5" : "claude-opus-5-6", at, {
					input_tokens: Math.round(claude * 0.01),
					cache_read_input_tokens: claude,
					cache_creation_input_tokens: Math.round(claude * 0.04),
					output_tokens: Math.round(claude * 0.008),
				}),
			]);
		const neon = Math.round(30_000_000 * wave(day, 7, 1.2));
		if (neon > 0)
			await made.antigravity(home, `neon-${day}`, at, [
				{
					id: `neon-${day}`,
					model: "gemini-4-neon",
					in: Math.round(neon * 0.05),
					cached: neon,
					out: (neon / 200) | 0,
				},
			]);
	}
	const usage = { input: 40_000, output: 9_000, cacheRead: 2_400_000, cacheWrite: 0, cost: { total: 1.25 } };
	await made.pi(home, "pi", [made.piEntry("e1", "openai", "gpt-6.1-sol", now - 5 * made.DAY, usage)]);
	await made.piRoam(home, "roam", [
		{ provider: "anthropic", model: "claude-opus-5-6", responseId: "r1", timestamp: now, usage },
		{
			provider: "compatible",
			model: "qwen4-35b-a3b",
			responseId: "r2",
			timestamp: now,
			usage: { input: 900_000, output: 9000 },
		},
	]);
}
