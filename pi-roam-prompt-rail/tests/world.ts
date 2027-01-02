// A disposable Pi for the browser checks and the screenshots: `openPage` starts a real server in a temporary folder and
// headless Chromium. The answers come from Pi's own test provider, a script, and a long history from `seed/`: no model
// runs.

import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Context, BACKGROUND_CONTEXT as ctx, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Browser,
	type OpenedPage,
	openPage,
	owner,
	person,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	type TestServer,
	thingsStore,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import type { EntryDraft, EntryId } from "@earendil-works/pi-roam/v1/worker";
import { testPluginFrom } from "../../dev/pi-roam/test-fixture.mts";
import { Seed } from "./seed/own.ts";

export const PLUGIN = testPluginFrom(new URL("..", import.meta.url));
const SEED = testPluginFrom(new URL("./seed/", import.meta.url));

/** Pi's test provider, its answers written a few words at a time instead of at once: about 200 characters a second. */
function slowProvider(): string {
	const folder = mkdtempSync(join(tmpdir(), "prompt-rail-provider-"));
	process.once("exit", () => rmSync(folder, { recursive: true, force: true }));
	cpSync(TEST_MODEL_PROVIDER, folder, { recursive: true });
	const worker = join(folder, "worker.ts");
	const source = readFileSync(worker, "utf8");
	const slow = source.replace("fauxProvider({ provider: FAUX_PROVIDER })", "fauxProvider({ provider: FAUX_PROVIDER, tokensPerSecond: 50 })");
	if (slow === source) throw new Error("the test provider changed: no place to slow it down");
	writeFileSync(worker, slow);
	return folder;
}

const BY = { kind: "manual" } as const;

export type World = {
	readonly page: OpenedPage;
	readonly browser: Browser;
	readonly session: SessionId;
	/** Appends entries to a session's conversation; their ids. */
	readonly seed: (entries: readonly EntryDraft[], session?: SessionId) => Promise<readonly EntryId[]>;
	/** The owner's message to the agent, sent without the page. */
	readonly send: (text: string) => Promise<void>;
	/** A second session beside the first. */
	readonly another: (name: string) => Promise<SessionId>;
};

export type Options = {
	readonly viewport: Viewport;
	readonly colorScheme?: "light" | "dark";
	/** The browser's language, English by default: never the machine's. */
	readonly language?: "en" | "de";
	/** Signed in as another person with this role in the session, not as the owner. */
	readonly role?: "viewer";
	readonly script?: readonly string[];
	/** Whether an answer takes its time to be written. */
	readonly slow?: boolean;
	/** `false`: without the rail, to measure what it costs. */
	readonly rail?: false;
};

export async function world(options: Options): Promise<World> {
	let make: ((name: string) => Promise<SessionId>) | undefined;
	let session: SessionId | undefined;
	const made = async (server: TestServer, context: Context) => {
		const store = await thingsStore(server.host, context);
		const me = await owner(server, context);
		const provider = await testModelProvider(
			server,
			{ workspace: store.pi, by: me, name: "Test Models", script: options.script ?? ["Done."] },
			context,
		);
		const input = { model: { provider, model: "faux-1", thinking: "off" } };
		make = async (name) =>
			(await store.makeWorkspace({ kind: SessionWorkspace.name, workspace: store.pi, name, input, by: BY }, ctx)) as WorkspaceId as SessionId;
		session = await make("Nightly import");
		return options.role === undefined
			? me
			: person(server, { name: "Ada", in: [session as WorkspaceId], role: options.role }, context);
	};
	const page = await openPage(
		{
			plugins: [...(options.rail === false ? [] : [PLUGIN]), SEED, ...(options.slow === true ? [] : [TEST_MODEL_PROVIDER])],
			...(options.slow === true ? { shipped: [slowProvider()] } : {}),
			viewport: options.viewport,
			colorScheme: options.colorScheme ?? "light",
			allowWarnings: "the host's own pages are not under test",
			as: made,
		},
		ctx,
	);
	try {
		const { browser, server } = page;
		const at = session!;
		const userAgent = await browser.evaluate<string>("navigator.userAgent");
		await browser.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: options.language ?? "en" });
		return {
			page,
			browser,
			session: at,
			another: make!,
			seed: (entries, into = at) =>
				server.host.root(async (own) => {
					const { ids } = await (await own.get(Seed, { session: into })).append!({ entries: [...entries] }, own);
					return ids as EntryId[];
				}, ctx),
			send: async (text) => {
				const { person, name } = await owner(server, ctx);
				await server.host.root(
					async (own) =>
						(await own.get(SessionControl, { session: at })).send!(
							{ text, author: { kind: "person", person, name }, requestId: crypto.randomUUID() },
							own,
						),
					ctx,
				);
			},
		};
	} catch (error) {
		await page.close(ctx);
		throw error;
	}
}
