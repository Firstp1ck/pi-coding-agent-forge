// A disposable Pi for the browser checks and the screenshots: a real server in a temporary folder and headless Chromium.
// The agent is Pi's own test provider, a script that calls the tool: no model runs.

import { type Context, BACKGROUND_CONTEXT as ctx, type JsonObject, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { AgentConversation, ROOT_MAIN, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Browser,
	callAnswer,
	type OpenedPage,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	thingsStore,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { testPluginFrom } from "../../dev/pi-roam/test-fixture.mts";
import { TOOL } from "../src/contract.ts";

const PLUGIN = testPluginFrom(new URL("..", import.meta.url));

export const QUESTIONS: JsonObject[] = [
	{
		id: "db",
		label: "Database",
		prompt: "Which database should the example project use?",
		type: "single",
		options: [
			{ id: "sqlite", label: "SQLite", description: "One local file, no server to run.", recommended: true },
			{ id: "pg", label: "PostgreSQL", description: "Handles concurrent writers, but needs a running service." },
			{ id: "duckdb", label: "DuckDB", description: "Fast for analytics, weaker for transactional writes." },
		],
	},
	{
		id: "checks",
		label: "Checks",
		prompt: "Which checks should run before each commit?",
		type: "multi",
		minSelections: 1,
		maxSelections: 2,
		options: [
			{ id: "types", label: "Type check", recommended: true },
			{ id: "unit", label: "Unit tests" },
			{ id: "e2e", label: "Browser tests", description: "Takes about four minutes." },
		],
	},
	{
		id: "name",
		label: "Name",
		prompt: "What should the package be called?",
		type: "single",
		options: [
			{ id: "store", label: "example-store" },
			{ id: "data", label: "example-data" },
		],
	},
];

export type World = {
	readonly page: OpenedPage;
	readonly browser: Browser;
	readonly session: SessionId;
	/** The text of the last tool result in the transcript. */
	readonly result: () => Promise<string | undefined>;
};

export async function world(options: {
	readonly viewport: Viewport;
	readonly colorScheme?: "light" | "dark";
	readonly language?: "en" | "de";
	readonly questions?: readonly JsonObject[];
	/** The person's changes to the keys, by command id. */
	readonly keys?: JsonObject;
}): Promise<World> {
	let session: SessionId | undefined;
	const as = async (server: TestServer, context: Context) => {
		const store = await thingsStore(server.host, context);
		const me = await owner(server, context);
		const { keys } = options;
		if (keys !== undefined)
			await (await server.client(me, context)).root(async (own) => {
				const mine = await own.get(MyPreferences, { key: "pi.commands.keys" });
				await mine.set({ version: mine.current.value.version, value: keys }, own);
			}, context);
		const script = [callAnswer(TOOL, { questions: [...(options.questions ?? QUESTIONS)] }), "All set. I'll start with the schema."];
		const provider = await testModelProvider(server, { workspace: store.pi, by: me, name: "Test Models", script }, context);
		const input = { model: { provider, model: "faux-1", thinking: "off" } };
		session = (await store.makeWorkspace(
			{ kind: SessionWorkspace.name, workspace: store.pi, name: "Example project", input, by: { kind: "manual" } },
			context,
		)) as WorkspaceId as SessionId;
		return me;
	};
	const page = await openPage(
		{
			plugins: [PLUGIN, TEST_MODEL_PROVIDER],
			viewport: options.viewport,
			colorScheme: options.colorScheme ?? "light",
			allowWarnings: "the host's own pages are not under test",
			as,
		},
		ctx,
	);
	try {
		const { browser, server } = page;
		const at = session!;
		const userAgent = await browser.evaluate<string>("navigator.userAgent");
		await browser.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: options.language ?? "en" });
		const { person, name } = await owner(server, ctx);
		await server.host.root(async (own) => {
			const control = await own.get(SessionControl, { session: at });
			const text = "Set up the example project.";
			await control.send({ text, author: { kind: "person", person, name }, requestId: crypto.randomUUID() }, own);
		}, ctx);
		return {
			page,
			browser,
			session: at,
			result: () =>
				server.host.root(async (own) => {
					const feed = await own.get(AgentConversation, { session: at, conversation: ROOT_MAIN });
					const { items } = await feed.entries!({ limit: 100 }, own);
					// Durable's records, read for what a test asks.
					const entries = items as readonly { kind: string; model?: readonly { content: readonly { text?: string }[] }[] }[];
					const results = entries.filter(({ kind }) => kind === "pi.tool-result");
					return results.at(-1)?.model?.[0]?.content.map(({ text }) => text ?? "").join("");
				}, ctx),
		};
	} catch (error) {
		await page.close(ctx);
		throw error;
	}
}

export const PANEL = "[data-questionnaire=docked]";
export const PROMPT = "[data-message]";
export const option = (id: string) => `[data-questionnaire-option=${id}]`;
export const NEXT = `${PANEL} [data-questionnaire-next]`;

export const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

const CODES: Readonly<Record<string, number>> = { ArrowDown: 40, ArrowUp: 38, Backspace: 8, Enter: 13, Escape: 27, Tab: 9 };

/** Presses `key`, or a digit with Alt held. */
export async function press(browser: Browser, key: string, alt = false): Promise<void> {
	const digit = /^\d$/.test(key);
	const event = {
		key,
		code: digit ? `Digit${key}` : key,
		windowsVirtualKeyCode: digit ? 48 + Number(key) : CODES[key],
		modifiers: alt ? 1 : 0,
	};
	const text = key === "Enter" ? { text: "\r" } : {};
	await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event, ...text });
	await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
}

export const write = (browser: Browser, text: string) => browser.call("Input.insertText", { text });
