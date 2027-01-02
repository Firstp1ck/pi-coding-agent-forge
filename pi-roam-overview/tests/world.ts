// A disposable Pi with one session in a made-up repository (a remote, a branch with a commit, uncommitted changes,
// package scripts) and a stand-in `gh`, opened in headless Chromium. No model runs.

import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as ctx, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ConversationKey, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type OpenedPage,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { testPluginFrom } from "../../dev/pi-roam/test-fixture.mts";

export const PLUGIN = testPluginFrom(new URL("..", import.meta.url));
const BY = { kind: "manual" } as const;
const run = promisify(execFile);

/** A `gh` answering one pull request with a failing check. */
const GH = `#!/bin/sh
case "$1 $2" in
"pr view") cat <<'JSON'
{"number":11,"title":"test: replace ineffective tests with offline checks","url":"https://github.com/acme/shop/pull/11","state":"OPEN","isDraft":false,"mergeable":"MERGEABLE","headRefName":"perf/library-speedups","baseRefName":"main","additions":4598,"deletions":3375,"changedFiles":40,"statusCheckRollup":[{"name":"unit","status":"COMPLETED","conclusion":"FAILURE"},{"name":"lint","status":"COMPLETED","conclusion":"SUCCESS"}]}
JSON
;;
*) echo "unsupported" >&2; exit 1 ;;
esac
`;

export type World = {
	readonly page: OpenedPage;
	readonly session: WorkspaceId;
	readonly folder: string;
	readonly machine: MachineId;
	readonly standIn: ProviderId;
	/** A second session in the same repository on a Claude model, with a subagent that finished. */
	readonly claude: WorkspaceId;
	readonly pi: WorkspaceId;
	/** One more session in the repository, on `model` of a model provider. */
	make(name: string, model: string, from: ProviderId): Promise<WorkspaceId>;
};

export async function world(options: {
	viewport: Viewport;
	colorScheme?: "light" | "dark";
	/** The stand-in model's answers. */
	script?: readonly string[];
	/**
	 * Whether the machine has a shell scripts can run in a terminal with. Only in the sandbox (`npm run test:terminal`):
	 * a test's terminal is a real one, and what it starts is real too.
	 */
	shells?: boolean;
	/** More plugins' folders. */
	plugins?: readonly string[];
	/** Local test endpoint serving configurable commit message models. */
	commitEndpoint?: string;
}): Promise<World> {
	const bin = mkdtempSync(join(tmpdir(), "overview-bin-"));
	process.once("exit", () => rmSync(bin, { recursive: true, force: true }));
	await writeFile(join(bin, "gh"), GH);
	await chmod(join(bin, "gh"), 0o755);
	if (options.shells === true && process.env.PI_ROAM_SANDBOX !== "1")
		throw new Error("terminals in tests need the sandbox: npm run test:terminal");
	if (options.shells !== true)
		for (const shell of ["bash", "zsh"]) await writeFile(join(bin, shell), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
	process.env.PATH = `${bin}${delimiter}${process.env.PATH}`;
	const page = await openPage(
		{
			plugins: [PLUGIN, TEST_MODEL_PROVIDER, ...(options.plugins ?? [])],
			viewport: options.viewport,
			colorScheme: options.colorScheme ?? "dark",
			allowWarnings: "the host's own pages are not under test",
			as: owner,
		},
		ctx,
	);
	try {
		// English whatever the machine's language is.
		const userAgent = await page.browser.evaluate<string>("navigator.userAgent");
		await page.browser.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: "en" });
		const store = await thingsStore(page.server.host, ctx);
		const things = await store.placesIn(store.pi, ctx);
		let machine: MachineId | undefined;
		for (const { thing } of things)
			if ((await store.thing(thing, ctx))?.kind === ThisDevice.name) machine = thing as unknown as MachineId;
		if (machine === undefined) throw new Error("fixture has no machine");
		const provider = await testModelProvider(
			page.server,
			{
				workspace: store.pi,
				by: await owner(page.server, ctx),
				name: "Alpha Models",
				...(options.script === undefined ? {} : { script: options.script }),
			},
			ctx,
		);

		const home = page.server.home;
		const folder = join(home, "shop");
		const origin = join(home, "shop.git");
		await mkdir(folder, { recursive: true });
		const git = (...args: string[]) =>
			run("git", ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", ...args], { cwd: folder });
		await run("git", ["init", "-q", "--bare", "-b", "main", origin]);
		await git("init", "-q", "-b", "main");
		await git("config", "user.name", "Test");
		await git("config", "user.email", "test@example.invalid");
		await writeFile(
			join(folder, "package.json"),
			JSON.stringify({ name: "shop", scripts: { test: "echo tests passed", dev: "node server.js" } }),
		);
		await writeFile(join(folder, "cart.js"), "export const cart = [];\n");
		await git("add", "-A");
		await git("commit", "-qm", "Start");
		await git("remote", "add", "origin", origin);
		await git("push", "-qu", "origin", "main");
		await git("switch", "-qc", "perf/library-speedups");
		await writeFile(join(folder, "speed.js"), "export const fast = true;\n".repeat(20));
		await git("add", "-A");
		await git("commit", "-qm", "perf: speed up");
		await git("push", "-qu", "origin", "perf/library-speedups");
		await git("worktree", "add", "-q", "-b", "perf-combined", join(home, "shop-worktrees", "perf-combined"));
		await writeFile(join(folder, "cart.js"), "export const cart = new Map();\nexport const size = 0;\n");
		await writeFile(join(folder, "notes.txt"), "todo\n");

		const project = await store.makeWorkspace(
			{ kind: Project.name, workspace: store.pi, name: "shop", input: { folder: home }, by: BY },
			ctx,
		);
		// A stand-in model named as Claude's are, from the Pi's own `models.json`: nothing ever asks it.
		const standIn = {
			api: "openai-completions",
			baseUrl: options.commitEndpoint ?? "http://127.0.0.1:9/v1",
			apiKey: "fixture-credential",
			models: [
				{ id: "claude-test", contextWindow: 1_000_000, reasoning: true },
				...(options.commitEndpoint
					? ["gpt-5.9-luna", "gpt-6-luna", "gpt-7-luna-specialist"].map((id) => ({ id }))
					: []),
			],
		};
		await writeFile(join(page.server.dataDir, "models.json"), JSON.stringify({ providers: { standin: standIn } }));
		const declared = async () => {
			for (let tries = 0; tries < 100; tries++) {
				for (const { thing } of await store.placesIn(store.pi, ctx))
					if ((await store.thing(thing, ctx))?.kind === "pi.providers.compatible")
						return thing as unknown as ProviderId;
				await new Promise((done) => setTimeout(done, 100));
			}
			throw new Error("the stand-in model provider was not made");
		};
		const standing = await declared();
		const make = (name: string, model: string, from = provider, thinking: ModelChoice["thinking"] = "off") =>
			store.makeWorkspace(
				{
					kind: SessionWorkspace.name,
					workspace: project,
					name,
					input: {
						model: { provider: from, model, thinking },
						location: { kind: "folder", location: { machine, folder } },
					},
					by: BY,
				},
				ctx,
			);
		const session = await make("Speed up the library", "faux-1");
		const claude = await make("Ask Claude", "claude-test", standing, "high");
		for (const { thing } of await store.placesIn(claude, ctx)) {
			if ((await store.thing(thing, ctx))?.kind !== AgentKind.name) continue;
			await page.server.host.root(async (own) => {
				const agent = await own.get(AgentKind.contract, { workspace: claude, thing });
				await agent.addAgent!({ conversation: "2" as ConversationKey, name: "reviewer" }, own);
			}, ctx);
		}
		return { page, session, claude, folder, machine, standIn: standing, pi: store.pi, make };
	} catch (error) {
		await page.close(ctx);
		throw error;
	}
}
