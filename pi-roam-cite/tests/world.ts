// A disposable Pi for the browser checks and the screenshots: `openPage` starts a real server in a temporary folder and
// headless Chromium. The answers come from Pi's own test provider, a script: no model runs.

import {
	type Context,
	BACKGROUND_CONTEXT as ctx,
	type Reference,
	type SessionId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, AgentKind, ROOT_MAIN, SessionControl, SessionWorkspace, type SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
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
	"Rows with more than 200 characters in the name are dropped without a warning.\n\n" +
	"```ts\nif (name.length > 200) return;\n\tkeep(row);\n```\n\n" +
	"- Raise the limit\n- Or log each dropped row";
export const LATER = "Understood. The limit is in one place, so the change is small.";

/** An answer with formulas, a path and a mention Pi draws as chips, and a fold. */
export const RICH =
	"Energy is $E = mc^2$ here, see `src/app.ts` and @pi now.\n\n$$a^2 + b^2$$\n\nAfter it.\n\n" +
	"<details open><summary>More</summary>\n\nHidden words here.\n\n</details>";

const BY = { kind: "manual" } as const;

export type World = {
	readonly page: OpenedPage;
	readonly browser: Browser;
	readonly session: SessionId;
	/** What a conversation's transcript holds: each input's said text with its mentions, and each answer's text. */
	readonly transcript: (conversation?: ConversationKey) => Promise<readonly Said[]>;
	/** The folder the session's agent works in. */
	readonly folder: () => Promise<string | undefined>;
	/** Takes the session's model provider away. */
	readonly withdrawModel: () => Promise<unknown>;
	/** The session's subagents, as its agent thing lists them. */
	readonly subagents: () => Promise<readonly SubagentRow[]>;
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
};

export async function world(options: Options): Promise<World> {
	let session: SessionId | undefined;
	let withdrawModel: World["withdrawModel"] | undefined;
	const made = async (server: TestServer, context: Context) => {
		const store = await thingsStore(server.host, context);
		const me = await owner(server, context);
		const provider = await testModelProvider(
			server,
			{ workspace: store.pi, by: me, name: "Test Models", script: options.script ?? [FIRST, LATER] },
			context,
		);
		withdrawModel = () => store.remove({ workspace: store.pi, thing: provider }, ctx);
		const input = { model: { provider, model: "faux-1", thinking: "off" } };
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
		const transcript: World["transcript"] = (conversation = ROOT_MAIN) =>
			server.host.root(async (own) => {
				const feed = await own.get(AgentConversation, { session: at, conversation });
				const { items } = await feed.entries!({ limit: 100 }, own);
				return items.flatMap(saidOf);
			}, ctx);
		const w: World = {
			page,
			browser,
			session: at,
			transcript,
			withdrawModel: withdrawModel!,
			subagents: () => agentOf(server, at, async (agent, own) => (await until(agent.subagents!, () => true, own)).rows),
			folder: () => agentOf(server, at, async (agent, own) => (await until(agent.location!, () => true, own))?.folder),
		};
		const questions = ["Why does the nightly import lose rows?", "And how large is the change?"];
		for (const question of questions.slice(0, options.turns ?? 1)) await say(server, at, question);
		return w;
	} catch (error) {
		await page.close(ctx);
		throw error;
	}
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
			async (own) => read(await own.get(AgentKind.contract, { workspace: session as WorkspaceId, thing }), own),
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
