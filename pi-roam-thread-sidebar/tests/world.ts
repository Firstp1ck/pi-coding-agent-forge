// A disposable Pi with made-up rows for the browser checks and the screenshots: `openPage` starts a real server in a
// temporary folder and headless Chromium. No model runs: a row's status and age are written as its facts.

import { rmSync } from "node:fs";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { type Context, type EpochMs, type KindName, type ThingId, type TypedPath, type WorkspaceId, BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { AgentKind, ReadAt, ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type Browser, type OpenedPage, openPage, owner, person, TEST_MODEL_PROVIDER, testModelProvider, thingsStore, type TestServer, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { testPluginFrom } from "../../dev/pi-roam/test-fixture.mts";

export const PLUGIN = testPluginFrom(new URL("..", import.meta.url));
const QUESTIONNAIRE = testPluginFrom(new URL("../../pi-roam-questionnaire/", import.meta.url));
export const LONG = "Investigate why the nightly import drops rows with unusually long customer names";

const BY = { kind: "manual" } as const;
const MINUTE = 60_000;
const run = promisify(execFile);

export type Language = "en" | "de";
type Status = "idle" | "unread" | "working" | "failed";

export type World = {
	readonly page: OpenedPage;
	readonly pi: WorkspaceId;
	/** Each made workspace by its name. */
	readonly at: ReadonlyMap<string, WorkspaceId>;
	/** Writes a session's age (in minutes) and status. */
	readonly state: (name: string, minutes: number, status?: Status) => Promise<unknown>;
	/** Moves a session to a folder on this device, by its path. */
	readonly move: (name: string, folder: string) => Promise<unknown>;
	/** Takes the signed-in person's access to this device away. */
	readonly withdrawMachine: () => Promise<unknown>;
	/** The folders made, by name. */
	readonly folders: ReadonlyMap<string, string>;
};

/** `tests/neighbour` as a plugin in a folder of its own (no plugin lies inside another), removed at the process's exit. */
async function neighbourPlugin(): Promise<string> {
	const folder = await mkdtemp(join(tmpdir(), "thread-sidebar-neighbour-"));
	process.once("exit", () => rmSync(folder, { recursive: true, force: true }));
	await cp(fileURLToPath(new URL("neighbour", import.meta.url)), folder, { recursive: true });
	const manifest = { name: "test.neighbour", version: "0.1.0", title: "Neighbour", description: "A test plugin." };
	await writeFile(join(folder, "plugin.json"), JSON.stringify(manifest));
	await writeFile(join(folder, "package.json"), JSON.stringify({ name: "test-neighbour", version: "0.1.0", type: "module" }));
	await writeFile(join(folder, "README.md"), "# Neighbour\n\nA test plugin.\n");
	return folder;
}

type Options = {
	readonly viewport: Viewport;
	readonly colorScheme?: "light" | "dark";
	/** The browser's language, English by default: never the machine's. */
	readonly language?: Language;
	/** Without it, the host's own rail (the comparison). */
	readonly plugin?: boolean;
	/** Beside another plugin with a header action and a group in the rail. */
	readonly neighbour?: boolean;
	/** Signed in as a person who is only a Viewer of the project `webshop`, not as the owner. */
	readonly viewer?: boolean;
	/** Signed in as a person who is a Viewer everywhere, not as the owner. */
	readonly reader?: boolean;
	/** Without a pinned session. */
	readonly pinned?: boolean;
	/** What the first provider's model answers in turn, for a session that really works; "ok" without it. */
	readonly script?: readonly string[];
	/** With the Questionnaire plugin, for a session that waits for an answer. */
	readonly questionnaire?: boolean;
	/** Extra sessions in the first project, for scrolling. */
	readonly many?: number;
};

export async function world(options: Options): Promise<World> {
	const neighbour = options.neighbour === true ? await neighbourPlugin() : undefined;
	const at = new Map<string, WorkspaceId>();
	let madeShop: WorkspaceId | undefined;
	const viewerOfShop = async (server: TestServer, context: Context) => {
		const store = await thingsStore(server.host, context);
		madeShop = await store.makeWorkspace(
			{ kind: Project.name, workspace: store.pi, name: "webshop", input: { folder: server.home }, by: BY },
			context,
		);
		return person(server, { name: "Ada", in: [madeShop], role: "viewer" }, context);
	};
	const readerOfAll = async (server: TestServer, context: Context) => {
		const { pi } = await thingsStore(server.host, context);
		return person(server, { name: "Ada", in: [pi], role: "viewer" }, context);
	};
	const page = await openPage(
		{
			plugins: [...(options.plugin === false ? [] : [PLUGIN]), ...(neighbour === undefined ? [] : [neighbour]), ...(options.questionnaire === true ? [QUESTIONNAIRE] : []), TEST_MODEL_PROVIDER],
			viewport: options.viewport,
			colorScheme: options.colorScheme ?? "dark",
			allowWarnings: "the host's own pages are not under test",
			as: options.viewer === true ? viewerOfShop : options.reader === true ? readerOfAll : owner,
		},
		ctx,
	);
	try {
		await speak(page.browser, options.language ?? "en");
		return await fill(page, options, at, madeShop);
	} catch (error) {
		await page.close(ctx);
		throw error;
	}
}

/** Sets the browser's language, which the page follows (`navigator.languages`), whatever the machine's is. */
async function speak(browser: Browser, language: Language): Promise<void> {
	const userAgent = await browser.evaluate<string>("navigator.userAgent");
	await browser.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: language });
}

/** Fills the throwaway Pi with the made-up rows. */
async function fill(
	page: OpenedPage,
	options: Options,
	at: Map<string, WorkspaceId>,
	madeShop: WorkspaceId | undefined,
): Promise<World> {
	const store = await thingsStore(page.server.host, ctx);
	const now = Date.now();
	const things = await store.placesIn(store.pi, ctx);
	const named = async (kind: string) => {
		for (const { thing } of things) if ((await store.thing(thing, ctx))?.kind === kind) return thing;
		throw new Error(`no ${kind} at Pi`);
	};
	const machine = (await named(ThisDevice.name)) as unknown as MachineId;
	// Pi's own test provider: a real provider kind would ask for a sign-in. Its mark is its name's first letter.
	const provider = async (name: string, script?: readonly string[]) =>
		testModelProvider(
			page.server,
			{ workspace: store.pi, by: await owner(page.server, ctx), name, ...(script === undefined ? {} : { script }) },
			ctx,
		);
	const providers = { a: await provider("Alpha Models", options.script), b: await provider("Bravo Models") };

	const folders = new Map<string, string>();
	const make = async (kind: KindName, name: string, workspace: WorkspaceId, input: object) => {
		const made = await store.makeWorkspace({ kind, workspace, name, input, by: BY }, ctx);
		at.set(name, made);
		return made;
	};
	/** A repository in the throwaway Pi's home with `branch` checked out. */
	const repository = async (name: string, branch: string) => {
		const folder = join(page.server.home, name);
		folders.set(name, folder);
		await mkdir(folder, { recursive: true });
		const git = (...args: string[]) =>
			run("git", ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", ...args], { cwd: folder });
		await git("init", "-q", "-b", branch);
		await git("commit", "-q", "--allow-empty", "-m", "Start");
		return folder;
	};
	const folder = async (name: string) => {
		const made = join(page.server.home, name);
		folders.set(name, made);
		await mkdir(made, { recursive: true });
		return made;
	};
	const project = (name: string) => make(Project.name, name, store.pi, { folder: page.server.home });
	/** Writes a session's age and status as its worker would. A session once opened has a worker, which reports its own. */
	const state = async (name: string, minutes: number, status: Status = "idle") => {
		const answeredAt = (now - minutes * MINUTE) as EpochMs;
		await store.setFacts(
			{
				row: at.get(name)!,
				kind: SessionWorkspace.name,
				touchedAt: answeredAt,
				attention: status === "working" || status === "failed" ? status : "none",
				summary: {
					run: status === "working" ? "busy" : status === "failed" ? "failed" : "idle",
					...(status === "failed" ? { reason: "Connection lost" } : {}),
					busy: 0,
					answeredAt,
					main: ROOT_MAIN,
				},
			},
			ctx,
		);
		return answeredAt;
	};
	type Made = {
		readonly status?: Status;
		readonly pin?: boolean;
		readonly in?: string;
		readonly by?: keyof typeof providers;
	};
	const session = async (name: string, where: WorkspaceId, minutes: number, made: Made = {}) => {
		const { status = "idle", pin = false, by = "a" } = made;
		const row = await make(SessionWorkspace.name, name, where, {
			model: { provider: providers[by], model: "faux-1", thinking: "off" },
			...(made.in === undefined
				? {}
				: { location: { kind: "folder", location: { machine, folder: made.in } } }),
		});
		const answeredAt = await state(name, minutes, status);
		// A person marks only what they are let in on.
		if (options.viewer === true && where !== shop) return row;
		const mark = (name: string, value: unknown) =>
			store.setMark({ person: page.as.person, workspace: row, row, mark: name, value }, ctx);
		if (status === "unread") await mark(ReadAt.name, answeredAt - MINUTE);
		if (pin) await mark("pi.coding.pinned", true);
		return row;
	};
	const shop = madeShop ?? (await project("webshop"));
	at.set("webshop", shop);
	const docs = await project("field-guide");
	const main = await repository("webshop", "main");
	const favorites = await repository("webshop-favorites", "feature/site-favorites");
	const uploads = await repository("webshop-uploads", "feature/disable-uploads-for-signed-out-users");
	const guide = await repository("field-guide", "docs/setup-steps");
	const plain = await folder("notes");
	await session("Site favorites and download page", shop, 7, { in: favorites });
	await session("Require login for uploads", shop, 29, { in: uploads, by: "b" });
	await session("Update setup steps", docs, 62, { in: guide, status: "failed" });
	await session(LONG, docs, 60 * 2 + 5, { in: plain });
	await session("Refactor product grid", shop, 60 * 4 + 5, { in: main });
	await session("Disk and memory check", store.pi, 60 * 5, { status: "unread" });
	await session("Add expiring share links", shop, 1, { status: "working", in: main });
	if (options.pinned !== false) await session("Release checklist", docs, 60 * 49, { pin: true, in: guide, by: "b" });
	for (let i = 1; i <= (options.many ?? 0); i++) await session(`Follow-up task ${i}`, shop, 60 * 50 + i, { in: main });
	const move = async (name: string, folder: string) => {
		const workspace = at.get(name)!;
		for (const { thing } of await store.placesIn(workspace, ctx)) {
			if ((await store.thing(thing, ctx))?.kind !== AgentKind.name) continue;
			return page.server.host.root(async (own) => {
				const agent = await own.get(AgentKind.contract, { workspace, thing });
				return agent.moveLocation!({ conversation: ROOT_MAIN, location: { machine, folder: folder as TypedPath } }, own);
			}, ctx);
		}
		throw new Error(`no agent in ${name}`);
	};
	const withdrawMachine = () =>
		store.setRole(
			{
				workspace: store.pi,
				thing: machine as unknown as ThingId,
				party: { kind: "person", person: page.as.person },
				role: "none",
				source: BY,
				by: BY,
			},
			ctx,
		);
	return { page, pi: store.pi, at, state, move, withdrawMachine, folders };
}
