import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { test } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as ctx,
	idOf,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	Workspace,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { type ModelId, type ProviderId, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { AgentKind, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestServer,
	type TestThings,
	testModelProvider,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { testPluginFrom } from "../../dev/pi-roam/test-fixture.mts";
import { SuggestTitle } from "../src/own.ts";

const PROMPT = "Compare two basil varieties for a windowsill";
const TITLE = "Basil Seed Trials";

type Answer = { status?: number; wait?: Promise<void> };
/** Longer than any wait that succeeds, shorter than a test's own timeout: a broken feature fails here and cleans up. */
const DEADLINE_MS = 20_000;
const deadline = (context: Context) => withAbortSignal(AbortSignal.timeout(DEADLINE_MS), context);

/** A Pi whose only configured provider answers a chat request with "Noted." and a title request with `TITLE`. */
async function world(models: readonly string[], titleAnswer: Answer = {}, idleMs = 10_000) {
	const requests: { model: string; path: string | undefined; title: boolean; body: string }[] = [];
	const endpoint = createServer((req, res) => {
		let body = "";
		req.setEncoding("utf8").on("data", (chunk) => {
			body += chunk;
		});
		req.on("end", async () => {
			const { model } = JSON.parse(body);
			const title = body.includes("Write one short, specific title");
			requests.push({ model, path: req.url, title, body });
			if (title) await titleAnswer.wait;
			if (title && titleAnswer.status) {
				res.writeHead(titleAnswer.status).end("{}");
				return;
			}
			const event = (delta: object, finish_reason: string | null) =>
				`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
			res.writeHead(200, { "Content-Type": "text/event-stream" });
			res.end(
				`${event({ role: "assistant", content: title ? TITLE : "Noted." }, null)}${event({}, "stop")}data: [DONE]\n\n`,
			);
		});
	});
	await new Promise<void>((resolve) => endpoint.listen(0, "127.0.0.1", resolve));
	const { port } = endpoint.address() as AddressInfo;
	let server: TestServer | undefined;
	const close = async () => {
		await server?.close(ctx);
		endpoint.closeAllConnections();
		await new Promise<void>((resolve) => endpoint.close(() => resolve()));
	};
	try {
		server = await testServer(
			{ plugins: [testPluginFrom(new URL("..", import.meta.url)), TEST_MODEL_PROVIDER], idleMs },
			ctx,
		);
		await writeFile(
			join(server.dataDir, "models.json"),
			JSON.stringify({
				providers: {
					"title-test": {
						name: "Local test endpoint",
						baseUrl: `http://127.0.0.1:${port}/v1`,
						api: "openai-completions",
						apiKey: "fixture-key",
						// `elsewhere:` gives a model an address of its own, as a Pi's models.json may.
						models: models.map((id) => {
							const name = id.replace("elsewhere:", "");
							return {
								id: name,
								name,
								...(name === id ? {} : { baseUrl: `http://127.0.0.1:${port}/elsewhere/v1` }),
							};
						}),
					},
				},
			}),
		);
		const store = await thingsStore(server.host, ctx);
		const by = await owner(server, ctx);
		const provider = await server.host.root(async (root) => {
			const offered = await root.get(SessionModels, { workspace: store.pi, agents: "new" });
			return (await until(offered.providers, (ids) => ids.length > 0, deadline(root)))[0]!;
		}, ctx);
		return fixture(server, store, by, provider, requests, models[0]!, close);
	} catch (error) {
		await close();
		throw error;
	}
}

/** What the tests do with a started world. */
function fixture(
	server: TestServer,
	store: TestThings,
	by: Awaited<ReturnType<typeof owner>>,
	provider: ProviderId,
	requests: readonly { model: string; path: string | undefined; title: boolean; body: string }[],
	firstModel: string,
	close: () => Promise<void>,
) {
	return {
		server,
		store,
		by,
		provider,
		requests,
		titles: () => requests.filter(({ title }) => title),
		make: async (name: string, nameFromFirstMessage: boolean, chat: ProviderId = provider, model = firstModel) =>
			sessionOf(
				await store.makeWorkspace(
					{
						workspace: store.pi,
						kind: SessionWorkspace.name,
						name,
						by: { kind: "person", person: by.person },
						input: {
							model: { provider: chat, model: model as ModelId, thinking: "off" },
							location: null,
							nameFromFirstMessage,
						},
					},
					ctx,
				),
			),
		send: (session: SessionId, text: string) =>
			server.host.root(
				async (root) =>
					(await root.get(SessionControl, { session })).send({ text, author: by, requestId: text }, root),
				ctx,
			),
		/** Resolves once the session is named `name`. */
		named: (session: SessionId, name: string) =>
			server.host.root(async (root) => {
				const { info } = await root.get(Workspace, { workspace: session });
				await until(info, (now) => now.name === name, deadline(root));
			}, ctx),
		rename: (session: SessionId, name: string) => store.renameWorkspace({ workspace: session, name }, ctx),
		name: (session: SessionId) =>
			server.host.root(async (root) => (await root.get(Workspace, { workspace: session })).info.value.name, ctx),
		close,
	};
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 1_500));
async function eventually(check: () => boolean): Promise<void> {
	const end = Date.now() + DEADLINE_MS;
	while (!check()) {
		assert.ok(Date.now() < end, `still waiting for ${check}`);
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
}

test(
	"the first prompt names a new session once, with the newest Luna of its own provider",
	{ timeout: 60_000 },
	async () => {
		const w = await world(["gpt-6", "gpt-5.6-luna", "gpt-6-luna"]);
		try {
			const session = await w.make("Session", true);
			await w.send(session, PROMPT);
			await w.named(session, TITLE);
			assert.deepEqual(
				w.titles().map(({ model }) => model),
				["gpt-6-luna"],
			);
			const { messages } = JSON.parse(w.titles()[0]!.body);
			assert.equal(JSON.stringify(messages.at(-1).content).includes(`User: ${PROMPT}`), true);
			assert.doesNotMatch(w.titles()[0]!.body, /Assistant: /);
			await w.send(session, "And a third one?");
			await settled();
			assert.equal(w.titles().length, 1);
			assert.equal(await w.name(session), TITLE);

			// A session somebody named keeps its name, and nothing is sent for a title.
			const chosen = await w.make("Windowsill herbs", false);
			await w.send(chosen, PROMPT);
			await eventually(() => w.requests.filter(({ title }) => !title).length >= 3);
			await settled();
			assert.equal(await w.name(chosen), "Windowsill herbs");
			assert.equal(w.titles().length, 1);
			assert.deepEqual(w.server.errors, []);
		} finally {
			await w.close();
		}
	},
);

test(
	"without a Luna at the chat's provider the chat model titles it, never another provider",
	{ timeout: 60_000 },
	async () => {
		const w = await world(["gpt-6-luna"]);
		try {
			const chat = await testModelProvider(
				w.server,
				{ workspace: w.store.pi, by: w.by, script: ["Windowsill Basil"] },
				ctx,
			);
			const session = await w.make("Session", true, chat, "faux-1");
			await w.send(session, PROMPT);
			await w.named(session, "Windowsill Basil");
			assert.deepEqual(w.requests, []);
			assert.deepEqual(w.server.errors, []);
		} finally {
			await w.close();
		}
	},
);

test("a rename made while the title is generated wins", { timeout: 60_000 }, async () => {
	const { promise, resolve } = Promise.withResolvers<void>();
	const w = await world(["gpt-6-luna"], { wait: promise });
	try {
		const session = await w.make("Session", true);
		await w.send(session, PROMPT);
		await eventually(() => w.titles().length === 1);
		await w.rename(session, "Mine");
		resolve();
		await settled();
		assert.equal(await w.name(session), "Mine");
		assert.deepEqual(w.server.errors, []);
	} finally {
		resolve();
		await w.close();
	}
});

test("a failed title request keeps the first-message name", { timeout: 60_000 }, async () => {
	const w = await world(["gpt-6-luna"], { status: 400 });
	try {
		const session = await w.make("Session", true);
		await w.send(session, PROMPT);
		await eventually(() => w.titles().length === 1);
		await settled();
		assert.equal(await w.name(session), PROMPT);
		assert.equal(w.titles().length, 1);
	} finally {
		await w.close();
	}
});

test("a Luna at another address of the same provider does not get the prompt", { timeout: 60_000 }, async () => {
	const w = await world(["gpt-6", "elsewhere:gpt-6-luna"]);
	try {
		const session = await w.make("Session", true);
		await w.send(session, PROMPT);
		await w.named(session, TITLE);
		assert.deepEqual(
			w.titles().map(({ model, path }) => [model, path]),
			[["gpt-6", "/v1/chat/completions"]],
		);
		assert.ok(w.requests.every(({ path }) => !path?.includes("elsewhere")));
	} finally {
		await w.close();
	}
});

test("the worker outlives a chat that ends before the title", { timeout: 60_000 }, async () => {
	const { promise, resolve } = Promise.withResolvers<void>();
	const w = await world(["gpt-6-luna"], { wait: promise }, 300);
	try {
		const session = await w.make("Session", true);
		await w.send(session, PROMPT);
		await eventually(() => w.titles().length === 1);
		await settled();
		resolve();
		await w.named(session, TITLE);
	} finally {
		resolve();
		await w.close();
	}
});

test("a title a person asks for replaces the automatic one under way", { timeout: 60_000 }, async () => {
	const { promise, resolve } = Promise.withResolvers<void>();
	const w = await world(["gpt-6", "gpt-6-luna"], { wait: promise });
	try {
		const session = await w.make("Session", true);
		await w.send(session, PROMPT);
		await eventually(() => w.titles().length === 1);
		const asked = w.server.host.root(
			async (root) =>
				(await root.get(SuggestTitle, { session })).generate!(
					{ provider: w.provider, model: "gpt-6" as ModelId },
					root,
				),
			ctx,
		);
		await eventually(() => w.titles().length === 2);
		resolve();
		assert.equal(await asked, TITLE);
		await settled();
		assert.equal(await w.name(session), PROMPT);
		assert.deepEqual(w.server.errors, []);
	} finally {
		resolve();
		await w.close();
	}
});

test(
	"the prompt goes where the chat goes after the default for new conversations changed",
	{ timeout: 60_000 },
	async () => {
		const w = await world(["gpt-6", "elsewhere:gpt-7"]);
		try {
			const session = await w.make("Session", true);
			await w.server.host.root(async (root) => {
				// The main conversation exists, with the model of the make, once its worker answers.
				const started = await root.get(SuggestTitle, { session });
				await started.generate!({ provider: w.provider, model: "gpt-6" as ModelId }, root).catch(() => {});
				const things = await root.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
				const { rows } = await until(things.list, (list) => list.rows.length > 0, deadline(root));
				const agent = await root.get(AgentKind.contract, {
					workspace: session,
					thing: idOf(AgentKind, rows[0]!)!,
				});
				await agent.setModel!(
					{ model: { provider: w.provider, model: "gpt-7" as ModelId, thinking: "off" } },
					root,
				);
				await until(agent.model, (model) => model?.model === "gpt-7", deadline(root));
			}, ctx);
			await w.send(session, PROMPT);
			await w.named(session, TITLE);
			assert.deepEqual(new Set(w.requests.map(({ model }) => model)), new Set(["gpt-6"]));
			assert.deepEqual(w.server.errors, []);
		} finally {
			await w.close();
		}
	},
);
