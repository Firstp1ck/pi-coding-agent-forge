// A disposable Pi with one session shared by made-up people, opened in headless Chromium as Ada. The answers come from
// Pi's own test provider, a script: no model runs.

import type { Ctx } from "@earendil-works/pi-roam/v1";
import {
	BACKGROUND_CONTEXT as ctx,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { AgentConversation, ROOT_MAIN, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type OpenedPage,
	openPage,
	owner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	thingsStore,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { testPluginFrom } from "../../dev/pi-roam/test-fixture.mts";
import { type Message, PeopleChat } from "../src/contract.ts";
import { messageKey, newLock, open, seal } from "../src/sealing.ts";

const PLUGINS = [testPluginFrom(new URL("..", import.meta.url)), TEST_MODEL_PROVIDER];
const BY = { kind: "manual" } as const;
export const ANSWER = "The importer reads the file twice, so the second pass finds nothing left to read.";

export type People = {
	readonly session: SessionId;
	readonly project: WorkspaceId;
	readonly ada: PagePerson;
	readonly ben: PagePerson;
	/** May only read. */
	readonly vic: PagePerson;
	/** On this Pi, not in the session. */
	readonly out: PagePerson;
};

async function populate(server: TestServer, script: readonly string[] = [ANSWER, ANSWER, ANSWER]): Promise<People> {
	const store = await thingsStore(server.host, ctx);
	const by = await owner(server, ctx);
	const provider = await testModelProvider(server, { workspace: store.pi, by, name: "Test Models", script }, ctx);
	const input = { model: { provider, model: "faux-1", thinking: "off" } };
	const made = await store.makeWorkspace(
		{ kind: SessionWorkspace.name, workspace: store.pi, name: "Nightly import", input, by: BY },
		ctx,
	);
	const as = (name: string, role: "editor" | "participant" | "viewer") =>
		person(server, { name, in: [made], role }, ctx);
	return {
		session: made as string as SessionId,
		project: store.pi,
		ada: await as("Ada", "editor"),
		ben: await as("Ben", "participant"),
		vic: await as("Vic", "viewer"),
		out: await person(server, { name: "Out" }, ctx),
	};
}

export async function serverWorld(): Promise<{ readonly server: TestServer; readonly people: People }> {
	const server = await testServer({ plugins: PLUGINS }, ctx);
	try {
		return { server, people: await populate(server) };
	} catch (error) {
		await server.close(ctx);
		throw error;
	}
}

export async function pageWorld(options: {
	readonly viewport: Viewport;
	readonly colorScheme?: "light" | "dark";
	readonly script?: readonly string[];
}): Promise<{ readonly page: OpenedPage; readonly people: People }> {
	let people: People | undefined;
	const page = await openPage(
		{
			plugins: PLUGINS,
			viewport: options.viewport,
			colorScheme: options.colorScheme ?? "dark",
			allowWarnings: "the host's own pages are not under test",
			as: async (server) => {
				people = await populate(server, options.script);
				return people.ada;
			},
		},
		ctx,
	);
	const userAgent = await page.browser.evaluate<string>("navigator.userAgent");
	await page.browser.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: "en" });
	return { page, people: people! };
}

/** Holds the chat as `principal`, as their page does. */
export async function asCaller<T>(
	server: TestServer,
	session: SessionId,
	principal: PiRoamPrincipal,
	act: (chat: Reference<typeof PeopleChat>, own: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	const client = await server.client(principal, ctx);
	try {
		return await client.root(
			async (own) => act(await own.get(PeopleChat, { session, screen: "test", place: "tab" }), own),
			ctx,
		);
	} finally {
		await client.close(ctx);
	}
}

export const PASSWORD = "correct horse battery";
const keys = new Map<SessionId, { readonly key: string; readonly salt: string }>();

/** Starts the session's chat with `PASSWORD`, as a page does. */
export async function start(server: TestServer, session: SessionId, by: PagePerson, password = PASSWORD) {
	const { key, lock } = await newLock(password, session);
	await asCaller(server, session, by, (chat, own) => chat.start!({ lock }, own));
	keys.set(session, { key, salt: lock.salt });
	return { key, lock };
}

/** Says `text` as `by`, sealed as their page seals it. */
export const say = (server: TestServer, session: SessionId, by: PagePerson, text: string) =>
	asCaller(server, session, by, async (chat, own) => {
		const { key, salt } = keys.get(session)!;
		await chat.say!({ salt, box: await seal(key, text, { session, writer: by.person }) }, own);
	});

/** The messages `by` sees, oldest first, as stored. */
export const read = (server: TestServer, session: SessionId, by: PagePerson): Promise<readonly Message[]> =>
	asCaller(server, session, by, async (chat, own) => {
		const list = await until(chat.list!, () => true, own);
		return list.rows.toReversed();
	});

/** The key of one message, which a page hands over to share it. */
export const keyOf = (session: SessionId, { box, person }: Message) =>
	messageKey(keys.get(session)!.key, box.nonce, { session, writer: person });

export const textOf = async (session: SessionId, message: Message) => open(await keyOf(session, message), message.box);

/** A person's own message to the agent, and its answer waited for. */
export async function ask(server: TestServer, session: SessionId, by: PagePerson, text: string): Promise<void> {
	await server.host.root(async (own) => {
		const control = await own.get(SessionControl, { session });
		const author = { kind: "person", person: by.person, name: by.name } as const;
		await control.send({ text, author, requestId: crypto.randomUUID() }, own);
	}, ctx);
	await idle(server, session);
}

export async function idle(server: TestServer, session: SessionId): Promise<void> {
	await server.host.root(async (own) => {
		const control = await own.get(SessionControl, { session });
		const answered = async () => {
			const { state, answers } = await control.answer({ entries: 1 }, own);
			return state === "idle" && answers.length > 0;
		};
		while (!(await answered())) await new Promise((done) => setTimeout(done, 50));
	}, ctx);
}

/** Every entry of the session's conversation, whole: whatever the agent could have read is in here. */
export const conversation = (server: TestServer, session: SessionId): Promise<string> =>
	server.host.root(async (own) => {
		const feed = await own.get(AgentConversation, { session, conversation: ROOT_MAIN });
		return JSON.stringify(await feed.entries!({ limit: 100 }, own));
	}, ctx);
