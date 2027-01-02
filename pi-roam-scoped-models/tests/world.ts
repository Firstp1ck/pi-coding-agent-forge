// A disposable Pi with made-up providers and models, a session, and headless Chromium. No model runs: the endpoints
// don't exist, and nothing is sent to them.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as ctx, type SessionId, sessionOf, until } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { type ProviderId, type ProviderRows, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type OpenedPage, openPage, owner, thingsStore, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { testPluginFrom } from "../../dev/pi-roam/test-fixture.mts";
import { type Favorite, Favorites } from "../src/own.ts";

export const PLUGIN = testPluginFrom(new URL("..", import.meta.url));

// Pi in the terminal, as the server would find it: never the settings of whoever runs the tests.
const terminal = mkdtempSync(join(tmpdir(), "scoped-models-pi-"));
process.env.PI_CODING_AGENT_DIR = terminal;
process.once("exit", () => rmSync(terminal, { recursive: true, force: true }));
export const scopeTerminal = (...enabledModels: readonly string[]) =>
	writeFileSync(join(terminal, "settings.json"), JSON.stringify({ enabledModels }));

const ALL = { low: "low", medium: "medium", high: "high", xhigh: "xhigh", max: "max" };
const made = (name: string, api: string, models: readonly (readonly [string, string, boolean?])[]) => ({
	name,
	baseUrl: "http://127.0.0.1:9/v1",
	api,
	apiKey: "fixture-key",
	models: models.map(([id, shown, reasoning = true]) => ({
		id,
		name: shown,
		reasoning,
		...(reasoning ? { thinkingLevelMap: { off: null, minimal: null, ...ALL } } : {}),
	})),
});
const PROVIDERS = {
	openrouter: made("OpenRouter", "openai-completions", [
		["z-ai/glm-flash", "Z.ai: GLM Flash"],
		["deepseek/deepseek-flash", "DeepSeek: DeepSeek Flash"],
		["moonshotai/kimi", "MoonshotAI: Kimi"],
	]),
	lmstudio: made("LM Studio", "openai-completions", [
		["qwen4-35b-a3b", "Qwen4 35B"],
		["gemma-5-9b", "Gemma 5 9B", false],
	]),
	anthropic: made("Anthropic", "anthropic-messages", [
		["claude-test-opus", "Claude Opus 7"],
		["claude-test-sonnet", "Claude Sonnet 7"],
	]),
	openai: made("OpenAI", "openai-responses", [
		["gpt-test-sol", "GPT-7 Sol"],
		["gpt-test-luna", "GPT-7 Luna"],
	]),
};

export type World = {
	readonly page: OpenedPage;
	readonly session: SessionId;
	/** A model of the providers above, by the provider's and the model's names. */
	readonly model: (provider: string, name: string) => Favorite;
	/** The stored favorites' model ids. */
	readonly stored: () => Promise<readonly string[]>;
	readonly store: (favorites: readonly Favorite[]) => Promise<void>;
	/** Keys the person adds under Keyboard shortcuts, by command id. */
	readonly addKeys: (keys: Readonly<Record<string, readonly string[]>>) => Promise<void>;
	/** Offers every model again but those of the ids `gone`. */
	readonly withdraw: (...gone: readonly string[]) => Promise<void>;
};

export async function world(options: {
	readonly viewport: Viewport;
	readonly colorScheme?: "light" | "dark";
	readonly language?: "en" | "de";
	readonly plugins?: readonly string[];
}): Promise<World> {
	const page = await openPage(
		{
			plugins: [PLUGIN, ...(options.plugins ?? [])],
			viewport: options.viewport,
			colorScheme: options.colorScheme ?? "dark",
			allowWarnings: "the host's own pages are not under test",
			as: (server) => owner(server, ctx),
		},
		ctx,
	);
	const { server, browser } = page;
	const userAgent = await browser.evaluate<string>("navigator.userAgent");
	await browser.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: options.language ?? "en" });
	const withdraw = (...gone: readonly string[]) => {
		const providers = Object.entries(PROVIDERS).map(([id, provider]) => [
			id,
			{ ...provider, models: provider.models.filter((each) => !gone.includes(each.id)) },
		]);
		return writeFile(
			join(server.dataDir, "models.json"),
			JSON.stringify({ providers: Object.fromEntries(providers) }),
		);
	};
	await withdraw();
	const things = await thingsStore(server.host, ctx);
	const rows = await server.host.root(async (own): Promise<readonly ProviderRows[]> => {
		const offered = await own.get(SessionModels, { workspace: things.pi, agents: "new" });
		await until(offered.providers, (providers) => providers.length >= Object.keys(PROVIDERS).length, own);
		return offered.list!({}, own);
	}, ctx);
	const model = (provider: string, name: string): Favorite => {
		const row = rows.find((each) => each.name === provider);
		const info = row?.models.find((each) => each.name === name);
		if (row === undefined || info === undefined) throw new Error(`no ${name} of ${provider}`);
		return { provider: row.provider as ProviderId, model: info.model };
	};
	const session = sessionOf(
		await things.makeWorkspace(
			{
				workspace: things.pi,
				kind: SessionWorkspace.name,
				name: "Example project",
				by: { kind: "person", person: page.as.person },
				input: { model: { ...model("OpenAI", "GPT-7 Sol"), thinking: "high" }, location: null },
			},
			ctx,
		),
	);
	const mine = async <T>(call: (own: Parameters<Parameters<typeof server.host.root>[0]>[0]) => Promise<T>) => {
		const client = await server.client(page.as, ctx);
		try {
			return await client.root(call as never, ctx);
		} finally {
			await client.close(ctx);
		}
	};
	const key = { key: Favorites.name };
	const prefer = (name: string, version: number, value: unknown) =>
		mine(async (own) => {
			const preference = await own.get(MyPreferences, { key: name });
			await preference.set({ version, value: value as never }, own);
		});
	return {
		page,
		session,
		model,
		stored: () =>
			mine(async (own) => {
				const { current } = await own.get(MyPreferences, key);
				await until(current, (now) => now !== undefined, own);
				return (current.value.value as readonly Favorite[]).map((each) => each.model);
			}) as Promise<readonly string[]>,
		store: async (favorites) => {
			await prefer(Favorites.name, Favorites.version, [...favorites]);
		},
		addKeys: async (keys) => {
			const changes = Object.entries(keys).map(([command, add]) => [command, { add }]);
			await prefer("pi.commands.keys", 1, Object.fromEntries(changes));
		},
		withdraw,
	};
}
