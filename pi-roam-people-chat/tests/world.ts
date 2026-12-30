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
import { type Identity, type KeyId, type Message, PeopleChat } from "../src/contract.ts";
import { chatKeys, grantsFor, messageKey, newEpoch, newIdentity, open, seal } from "../src/sealing.ts";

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

/** The key pairs of the people who have no page of their own in the tests. */
const pairs = new Map<string, { readonly identity: Identity; readonly privateKey: CryptoKey }>();

/** Gives `who` a key pair, a new one when they have one already, as their page does. */
export async function setUp(server: TestServer, session: SessionId, who: PagePerson, password = PASSWORD) {
	const made = await newIdentity(password, who.person);
	await asCaller(server, session, who, async (chat, own) => {
		const me = await until(chat.me!, () => true, own);
		await chat.setUp!({ identity: made.identity, replaces: me?.id ?? "" }, own);
	});
	pairs.set(who.person, made);
	return made;
}

/** Starts the session's chat, as a page does. */
export async function start(server: TestServer, session: SessionId, by: PagePerson): Promise<void> {
	const { identity } = pairs.get(by.person) ?? (await setUp(server, session, by));
	const { key, epoch } = await newEpoch(session);
	const self = {
		person: by.person,
		name: by.name,
		identity: identity.id,
		publicKey: identity.publicKey,
		has: false,
		older: false,
	};
	const [grant] = await grantsFor(key, epoch.epoch, [self], session);
	await asCaller(server, session, by, (chat, own) => chat.start!({ epoch, grant: grant! }, own));
}

/** The chat's keys that `by` can open, by epoch. */
export const keysOf = (server: TestServer, session: SessionId, by: PagePerson): Promise<ReadonlyMap<KeyId, string>> =>
	asCaller(server, session, by, async (chat, own) => {
		const epochs = await until(chat.epochs!, () => true, own);
		const grants = await until(chat.grants!, () => true, own);
		return chatKeys(pairs.get(by.person)!.privateKey, epochs, grants, { session, person: by.person });
	});

/** The newest key, as `by` has it. */
export async function newestKey(server: TestServer, session: SessionId, by: PagePerson) {
	const epoch = await asCaller(
		server,
		session,
		by,
		async (chat, own) => (await until(chat.epochs!, () => true, own))[0],
	);
	return { epoch: epoch!.epoch, key: (await keysOf(server, session, by)).get(epoch!.epoch) };
}

/** Hands `by`'s key to `count` people who wait for one, as `by`'s page does. */
export async function letIn(server: TestServer, session: SessionId, by: PagePerson, count = 1): Promise<void> {
	const { epoch, key } = await newestKey(server, session, by);
	await asCaller(server, session, by, async (chat, own) => {
		const waits = (each: { readonly has: boolean }) => !each.has;
		const readers = await until(chat.readers!, (all) => all.filter(waits).length === count, own);
		await chat.give!({ epoch, grants: await grantsFor(key!, epoch, readers.filter(waits), session) }, own);
	});
}

/** Deletes the chat, which `editors` can't read any more once they forgot their passwords, and nobody else can. */
export async function startOver(server: TestServer, session: SessionId, ...editors: PagePerson[]): Promise<void> {
	for (const each of editors) await setUp(server, session, each);
	await asCaller(server, session, editors[0]!, async (chat, own) => {
		const [newest] = await until(chat.epochs!, () => true, own);
		await chat.startOver!({ epoch: newest!.epoch, older: false }, own);
	});
}

/** Says `text` as `by`, sealed as their page seals it. */
export async function say(server: TestServer, session: SessionId, by: PagePerson, text: string): Promise<void> {
	const { epoch, key } = await newestKey(server, session, by);
	const box = await seal(key!, text, { session, writer: by.person });
	await asCaller(server, session, by, (chat, own) => chat.say!({ epoch, box }, own));
}

/** Everything `by` sees, oldest first, as stored. */
export const entries = (server: TestServer, session: SessionId, by: PagePerson): Promise<readonly Message[]> =>
	asCaller(server, session, by, async (chat, own) => {
		const list = await until(chat.list!, () => true, own);
		return list.rows.toReversed();
	});

/** The messages among them. */
export const read = async (server: TestServer, session: SessionId, by: PagePerson) =>
	(await entries(server, session, by)).filter(({ kind }) => kind === "said");

/** The notes among them, each with its person's name. */
export const notes = async (server: TestServer, session: SessionId, by: PagePerson) =>
	(await entries(server, session, by)).flatMap(({ kind, name }) => (kind === "said" ? [] : [`${name} ${kind}`]));

/** The key of one message, which a page hands over to share it. */
export const keyOf = async (server: TestServer, session: SessionId, by: PagePerson, { box, person, epoch }: Message) =>
	messageKey((await keysOf(server, session, by)).get(epoch) ?? "", box.nonce, { session, writer: person });

/** What `by` can read of the messages. */
export async function texts(server: TestServer, session: SessionId, by: PagePerson): Promise<readonly string[]> {
	const keys = await keysOf(server, session, by);
	const rows = await read(server, session, by);
	return Promise.all(
		rows.map(async ({ box, person, epoch }) =>
			open(await messageKey(keys.get(epoch) ?? "", box.nonce, { session, writer: person }), box).catch(() => "?"),
		),
	);
}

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
