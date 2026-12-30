// A disposable Pi for the browser checks and the screenshots: `openPage` starts a real server in a temporary folder and
// headless Chromium. The answers come from Pi's own test provider, a script: no model runs.

import {
	type Context,
	BACKGROUND_CONTEXT as ctx,
	type Reference,
	type SessionId,
	type ThingId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, AgentKind, ROOT_MAIN, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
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
import { testPluginFrom } from "../../dev/pi-roam/test-fixture.mts";

export const PLUGIN = testPluginFrom(new URL("..", import.meta.url));

export const FIRST =
	"The importer reads the file twice. It checks the header first, then it streams the rows.\n\n" +
	"Rows with more than 200 characters in the name are dropped without a warning.";
export const LATER = "Understood. The limit is in one place, so the change is small.";
export const QUESTIONS = ["Why does the nightly import lose rows?", "And how large is the change?"] as const;

const BY = { kind: "manual" } as const;

export type World = {
	readonly page: OpenedPage;
	readonly browser: Browser;
	readonly session: SessionId;
	/** What a conversation's transcript holds: each input's said text with its mentions, and each answer's text. */
	readonly transcript: (conversation?: ConversationKey, session?: SessionId) => Promise<readonly Said[]>;
	/** The session's main conversation, as its agent thing names it. */
	readonly main: () => Promise<ConversationKey>;
	readonly say: (text: string) => Promise<void>;
};

export type Said = {
	readonly kind: string;
	readonly text: string;
	readonly mentions: readonly { readonly type: string; readonly label: string; readonly subject: unknown; readonly outcome?: string }[];
};

type Options = {
	readonly viewport: Viewport;
	readonly colorScheme?: "light" | "dark";
	/** The browser's language, English by default: never the machine's. */
	readonly language?: "en" | "de";
	/** Signed in as another person with this role in the session, not as the owner. */
	readonly role?: "viewer" | "participant" | "editor";
	readonly script?: readonly string[];
	/** How many answers there are at the start (1). */
	readonly turns?: number;
	/** The folder the session works in; its scratch folder by default. */
	readonly folder?: string;
};

export async function world(options: Options): Promise<World> {
	let session: SessionId | undefined;
	const made = async (server: TestServer, context: Context) => {
		const store = await thingsStore(server.host, context);
		const me = await owner(server, context);
		const provider = await testModelProvider(
			server,
			{ workspace: store.pi, by: me, name: "Test Models", script: options.script ?? [FIRST, LATER] },
			context,
		);
		const input = {
			model: { provider, model: "faux-1", thinking: "off" },
			...(options.folder === undefined
				? {}
				: { location: { kind: "folder", location: { machine: await thisDevice(server, context), folder: options.folder } } }),
		};
		session = (await store.makeWorkspace(
			{ kind: SessionWorkspace.name, workspace: store.pi, name: "Nightly import", input, by: BY },
			context,
		)) as WorkspaceId as SessionId;
		return options.role === undefined
			? me
			: person(server, { name: "Ada", in: [session as WorkspaceId], role: options.role }, context);
	};
	const page = await openPage(
		{
			plugins: [PLUGIN, TEST_MODEL_PROVIDER],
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
		const transcript: World["transcript"] = (conversation = ROOT_MAIN, session = at) =>
			server.host.root(async (own) => {
				const feed = await own.get(AgentConversation, { session, conversation });
				const { items } = await feed.entries!({ limit: 100 }, own);
				return items.flatMap(saidOf);
			}, ctx);
		const w: World = {
			page,
			browser,
			session: at,
			transcript,
			main: () => agentOf(server, at, async (agent, own) => (await until(agent.main!, (now) => now !== null, own))!),
			say: (text) => say(server, at, text),
		};
		for (const question of QUESTIONS.slice(0, options.turns ?? 1)) await say(server, at, question);
		return w;
	} catch (error) {
		await page.close(ctx);
		throw error;
	}
}

/** The machine the test runs on, as a session's location names it. */
export async function thisDevice(server: TestServer, context: Context): Promise<ThingId> {
	const store = await thingsStore(server.host, context);
	for (const { thing } of await store.placesIn(store.pi, context))
		if ((await store.thing(thing, context))?.kind === ThisDevice.name) return thing;
	throw new Error("no machine in Pi");
}

/** The owner's message to the session's main agent, sent without the page, and its answer waited for. */
async function say(server: TestServer, session: SessionId, text: string): Promise<void> {
	const { person, name } = await owner(server, ctx);
	const requestId = crypto.randomUUID();
	const control = <T>(act: (control: Reference<typeof SessionControl>, own: Context) => Promise<T>) =>
		server.host.root(async (own) => act(await own.get(SessionControl, { session }), own), ctx);
	const count = async () => (await control((session, own) => session.answer({ entries: 100 }, own))).answers.length;
	const before = await count();
	await control((session, own) => session.send({ text, author: { kind: "person", person, name }, requestId }, own));
	await eventually(async () => (await count()) > before);
}

/** Asks `probe` until it says yes (what no watchable tells). */
export async function eventually(probe: () => Promise<boolean>): Promise<void> {
	while (!(await probe())) await new Promise((done) => setTimeout(done, 50));
}

/** Reads the session's agent thing. */
async function agentOf<T>(
	server: TestServer,
	session: SessionId,
	read: (agent: Reference<typeof AgentKind.contract>, own: Context) => Promise<T>,
): Promise<T> {
	const store = await thingsStore(server.host, ctx);
	for (const { thing } of await store.placesIn(session as WorkspaceId, ctx)) {
		if ((await store.thing(thing, ctx))?.kind !== AgentKind.name) continue;
		return server.host.root(
			async (own) => read(await own.get(AgentKind.contract, { workspace: session as WorkspaceId, thing: thing as never }), own),
			ctx,
		);
	}
	throw new Error("no agent in the session");
}

/** A transcript entry as text (a trust boundary: Durable's record, read for what a test asks). */
function saidOf(entry: unknown): Said[] {
	const { kind, model, data } = entry as {
		readonly kind: string;
		readonly model?: readonly { readonly content: string | readonly { readonly type: string; readonly text?: string }[] }[];
		readonly data?: { readonly mentions?: Said["mentions"] };
	};
	const content = model?.[0]?.content;
	if (content === undefined) return [];
	const text = typeof content === "string" ? content : content.map((part) => part.text ?? "").join("");
	return [{ kind, text, mentions: data?.mentions ?? [] }];
}
