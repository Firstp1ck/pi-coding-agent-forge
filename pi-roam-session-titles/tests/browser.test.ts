import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import {
	BACKGROUND_CONTEXT as ctx,
	idOf,
	sessionOf,
	ThingsList,
	until,
	Workspace,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { type ModelId, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { AgentKind, SessionControl, type SessionSummary, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { testPluginFrom } from "../../dev/pi-roam/test-fixture.mts";

const ICON = 'button[aria-label="Generate session title"]';
const DIALOG = '[role="dialog"][aria-label="Generate session title"]';
const SELECT = `${DIALOG} select`;
const BUTTON = (label: string) =>
	`[...document.querySelectorAll(${JSON.stringify(`${DIALOG} button`)})].find((el) => el.textContent.trim() === ${JSON.stringify(label)} && !el.disabled)`;

/** The browser's language, never the machine's. */
async function speak(browser: OpenedPage["browser"], language: "en" | "de"): Promise<void> {
	const userAgent = await browser.evaluate<string>("navigator.userAgent");
	await browser.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: language });
}

async function pressEscape(browser: OpenedPage["browser"]): Promise<void> {
	const key = { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 };
	await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...key });
	await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
}

test(
	"a separate model suggests a title; only Apply renames the session",
	{ skip: BROWSER_SKIP, timeout: 25_000 },
	async () => {
		const folder = testPluginFrom(new URL("..", import.meta.url));
		const page = await openPage({ plugins: [folder, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, ctx);
		try {
			const { server, browser } = page;
			await speak(browser, "en");
			const store = await thingsStore(server.host, ctx);
			const by = { kind: "person", person: page.as.person } as const;
			const chat = await testModelProvider(
				server,
				{ workspace: store.pi, by: page.as, name: "Chat model", script: ["Here is a basil comparison."] },
				ctx,
			);
			const titles = await testModelProvider(
				server,
				{ workspace: store.pi, by: page.as, name: "Title model", script: ['"Comparing Basil Varieties"'] },
				ctx,
			);
			const session = sessionOf(
				await store.makeWorkspace(
					{
						workspace: store.pi,
						kind: SessionWorkspace.name,
						name: "Untouched name",
						by,
						input: { model: { provider: chat, model: "faux-1", thinking: "off" }, location: null },
					},
					ctx,
				),
			);
			const name = () =>
				server.host.root(async (root) => (await root.get(Workspace, { workspace: session })).info.value.name, ctx);
			const sessionPath = `/w/${store.pi}/${session}?app=pi.coding.app`;
			await page.open(sessionPath);
			await browser.wait(`document.querySelector(${JSON.stringify(ICON)})`);
			await browser.click(ICON);
			await browser.wait(`document.querySelector(${JSON.stringify(SELECT)})?.options.length >= 5`);
			const pick = JSON.stringify([titles, "faux-1"]);
			await browser.evaluate(`(() => {
			const select = document.querySelector(${JSON.stringify(SELECT)});
			select.value = ${JSON.stringify(pick)};
			select.dispatchEvent(new Event("change", { bubbles: true }));
		})()`);
			await browser.wait(BUTTON("Generate"));
			await browser.evaluate(`${BUTTON("Generate")}.click()`);
			await browser.wait('document.body.textContent.includes("Send a text message in the main conversation")');
			assert.equal(await name(), "Untouched name");

			await server.host.root(
				async (root) =>
					(await root.get(SessionControl, { session })).send(
						{
							text: "Compare two basil varieties",
							author: page.as,
							requestId: "test-title-input",
						},
						root,
					),
				ctx,
			);
			await browser.wait('document.body.textContent.includes("Here is a basil comparison.")');
			await page.open(sessionPath);
			await browser.wait(`document.querySelector(${JSON.stringify(ICON)})`);
			await browser.click(ICON);
			await browser.wait(`document.querySelector(${JSON.stringify(SELECT)})?.value === ${JSON.stringify(pick)}`);
			await browser.wait(BUTTON("Generate"));
			await browser.evaluate(`${BUTTON("Generate")}.click()`);
			await browser.wait(
				'[...document.querySelectorAll("output")].some((node) => node.textContent.includes("Comparing Basil Varieties"))',
			);
			assert.equal(await name(), "Untouched name");
			await browser.evaluate(`${BUTTON("Apply title")}.click()`);
			await browser.wait(`!document.querySelector(${JSON.stringify(DIALOG)})`);
			assert.equal(await name(), "Comparing Basil Varieties");
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(server.errors, []);
		} finally {
			await page.close(ctx);
		}
	},
);

test(
	"the default uses latest Luna and authorizes a configured provider at its model revision",
	{ skip: BROWSER_SKIP, timeout: 25_000 },
	async () => {
		const requests: {
			key: string | undefined;
			policy: string | string[] | undefined;
			path: string | undefined;
			body: string;
		}[] = [];
		const endpoint = createServer((req, res) => {
			let body = "";
			req.setEncoding("utf8").on("data", (chunk) => {
				body += chunk;
			});
			req.on("end", () => {
				requests.push({
					key: req.headers.authorization,
					policy: req.headers["x-fixture-scope"],
					path: req.url,
					body,
				});
				const event = (delta: object, finish_reason: string | null) =>
					JSON.stringify({
						id: "title-fixture",
						object: "chat.completion.chunk",
						created: 1,
						model: "gpt-6-luna",
						choices: [{ index: 0, delta, finish_reason }],
					});
				res.writeHead(200, { "Content-Type": "text/event-stream" });
				res.end(
					`data: ${event({ role: "assistant", content: "Basil Seed Trials" }, null)}\n\ndata: ${event({}, "stop")}\n\ndata: [DONE]\n\n`,
				);
			});
		});
		await new Promise<void>((resolve) => endpoint.listen(0, "127.0.0.1", resolve));
		try {
			const at = endpoint.address();
			assert.ok(at && typeof at !== "string");
			const folder = testPluginFrom(new URL("..", import.meta.url));
			const page = await openPage({ plugins: [folder, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, ctx);
			try {
				const { server, browser } = page;
				await speak(browser, "en");
				await writeFile(
					join(server.dataDir, "models.json"),
					JSON.stringify({
						providers: {
							"title-test": {
								name: "Local test endpoint",
								baseUrl: `http://127.0.0.1:${at.port}/v1`,
								api: "openai-completions",
								apiKey: "fixture-key",
								headers: { "X-Fixture-Scope": "title-only" },
								models: ["gpt-5.6-luna", "gpt-6-luna", "gpt-6-luna-healthcare"].map((id) => ({ id, name: id })),
							},
						},
					}),
				);
				const store = await thingsStore(server.host, ctx);
				const chat = await testModelProvider(
					server,
					{ workspace: store.pi, by: page.as, script: ["Trial design ready.", "I'll add a comparison group."] },
					ctx,
				);
				const session = sessionOf(
					await store.makeWorkspace(
						{
							workspace: store.pi,
							kind: SessionWorkspace.name,
							name: "Trial",
							by: { kind: "person", person: page.as.person },
							input: { model: { provider: chat, model: "faux-1", thinking: "off" }, location: null },
						},
						ctx,
					),
				);
				await page.open(`/w/${store.pi}/${session}?app=pi.coding.app`);
				await browser.wait(`document.querySelector(${JSON.stringify(ICON)})`);
				await server.host.root(
					async (root) =>
						(await root.get(SessionControl, { session })).send(
							{
								text: "Design a basil seed trial",
								author: page.as,
								requestId: "test-default-luna",
							},
							root,
						),
					ctx,
				);
				await browser.wait('document.body.textContent.includes("Trial design ready.")');
				await server.host.root(
					async (root) =>
						(await root.get(SessionControl, { session })).send(
							{ text: "Yes, go ahead", author: page.as, requestId: "test-title-followup" },
							root,
						),
					ctx,
				);
				await browser.wait(`document.body.textContent.includes("I'll add a comparison group.")`);
				await browser.click(ICON);
				await browser.wait(
					`document.querySelector(${JSON.stringify(SELECT)})?.options[0]?.textContent.includes("· gpt-6-luna")`,
				);
				await browser.wait(BUTTON("Generate"));
				await browser.evaluate(`${BUTTON("Generate")}.click()`);
				await browser.wait(
					'[...document.querySelectorAll("output")].some((node) => node.textContent.includes("Basil Seed Trials"))',
				);
				assert.equal(requests.length, 1);
				assert.equal(requests[0]?.path, "/v1/chat/completions");
				assert.equal(requests[0]?.key, "Bearer fixture-key");
				assert.equal(requests[0]?.policy, "title-only");
				const request = JSON.parse(requests[0]!.body);
				assert.equal(request.model, "gpt-6-luna");
				assert.equal(request.tools, undefined);
				assert.match(
					requests[0]!.body,
					/User: Design a basil seed trial.*Assistant: Trial design ready\..*User: Yes, go ahead.*Assistant: I'll add a comparison group\./s,
				);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(server.errors, []);
			} finally {
				await page.close(ctx);
			}
		} finally {
			endpoint.closeAllConnections();
			await new Promise<void>((resolve) => endpoint.close(() => resolve()));
		}
	},
);

/**
 * A session that chats with one (`chat`) of two providers of the same newest Luna (`other`): the first listed, as the
 * last one is the default without a chat. Titles wait for `release`, which may fail them.
 */
async function twoProviders(language: "en" | "de" = "en") {
	const { promise, resolve: release } = Promise.withResolvers<number | undefined>();
	const titles: (string | undefined)[] = [];
	const endpoint = createServer((req, res) => {
		let body = "";
		req.setEncoding("utf8").on("data", (chunk) => {
			body += chunk;
		});
		req.on("end", async () => {
			const title = body.includes("Write one short, specific title");
			if (title) {
				titles.push(req.url);
				const status = await promise;
				if (status) {
					res.writeHead(status).end("{}");
					return;
				}
			}
			const event = (delta: object, finish_reason: string | null) =>
				`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 1, model: "x", choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
			res.writeHead(200, { "Content-Type": "text/event-stream" });
			res.end(
				`${event({ role: "assistant", content: title ? "Basil Seed Trials" : "Noted." }, null)}${event({}, "stop")}data: [DONE]\n\n`,
			);
		});
	});
	await new Promise<void>((resolve) => endpoint.listen(0, "127.0.0.1", resolve));
	const at = endpoint.address();
	assert.ok(at && typeof at !== "string");
	const closeEndpoint = async () => {
		release(undefined);
		endpoint.closeAllConnections();
		await new Promise<void>((resolve) => endpoint.close(() => resolve()));
	};
	const page = await openPage(
		{ plugins: [testPluginFrom(new URL("..", import.meta.url))], as: owner, viewport: DESKTOP },
		ctx,
	).catch(async (error) => {
		await closeEndpoint();
		throw error;
	});
	const close = async () => {
		await page.close(ctx);
		await closeEndpoint();
	};
	try {
		const { server, browser } = page;
		await speak(browser, language);
		const provider = (name: string) => ({
			name,
			baseUrl: `http://127.0.0.1:${at.port}/${name}/v1`,
			api: "openai-completions",
			apiKey: "fixture-key",
			models: [{ id: "gpt-6-luna", name: "Team Luna" }],
		});
		await writeFile(
			join(server.dataDir, "models.json"),
			JSON.stringify({ providers: { "one-test": provider("one-test"), "two-test": provider("two-test") } }),
		);
		const store = await thingsStore(server.host, ctx);
		const [first, second] = await server.host.root(async (root) => {
			const offered = await root.get(SessionModels, { workspace: store.pi, agents: "new" });
			const deadline = withAbortSignal(AbortSignal.timeout(20_000), root);
			return until(offered.providers, (ids) => ids.length === 2, deadline);
		}, ctx);
		const session = sessionOf(
			await store.makeWorkspace(
				{
					workspace: store.pi,
					kind: SessionWorkspace.name,
					name: "Trial",
					by: { kind: "person", person: page.as.person },
					input: {
						model: { provider: first!, model: "gpt-6-luna" as ModelId, thinking: "off" },
						location: null,
					},
				},
				ctx,
			),
		);
		await page.open(`/w/${store.pi}/${session}?app=pi.coding.app`);
		const shown = `/\\((.+)\\)/.exec(document.querySelector("[data-providers-model-trigger]")?.textContent)?.[1]`;
		await browser.wait(shown);
		const chat = await browser.evaluate<string>(shown);
		const other = chat === "one-test" ? "two-test" : "one-test";
		let answeredAt = 0;
		// Until the session's row has the answer too: the panel compares a suggestion with the time there.
		const say = async (text: string) =>
			server.host.root(async (root) => {
				await (await root.get(SessionControl, { session })).send({ text, author: page.as, requestId: text }, root);
				const { activity } = await root.get(Workspace, { workspace: session });
				const answered = (now: { readonly summary: unknown }) =>
					(now.summary as SessionSummary | null)?.answeredAt ?? 0;
				const deadline = withAbortSignal(AbortSignal.timeout(20_000), root);
				answeredAt = answered(await until(activity!, (now) => answered(now) > answeredAt, deadline));
			}, ctx);
		/** The chat changes to the other provider, as from a second page. */
		const switchChat = () =>
			server.host.root(async (root) => {
				const deadline = withAbortSignal(AbortSignal.timeout(20_000), root);
				const things = await root.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
				const { rows } = await until(things.list, (list) => list.rows.length > 0, deadline);
				const agent = await root.get(AgentKind.contract, {
					workspace: session,
					thing: idOf(AgentKind, rows[0]!)!,
				});
				const main = await until(agent.main, (key) => key !== null, deadline);
				const model = { provider: second!, model: "gpt-6-luna" as ModelId, thinking: "off" } as const;
				await agent.setModel!({ conversation: main!, model }, root);
			}, ctx);
		return { browser, switchChat, chat, other, titles, release, say, close };
	} catch (error) {
		await close();
		throw error;
	}
}

test(
	"the panel names where the text goes, and equal Lunas stay with the chat's provider",
	{ skip: BROWSER_SKIP, timeout: 60_000 },
	async () => {
		const w = await twoProviders();
		try {
			const { browser } = w;
			const says = (text: string) =>
				`document.querySelector(${JSON.stringify(`${DIALOG}`)})?.textContent.includes(${JSON.stringify(text)})`;
			await w.say("Design a basil seed trial");
			await browser.wait(`document.querySelector(${JSON.stringify(ICON)})`);
			await browser.click(ICON);
			await browser.wait(BUTTON("Generate"));
			assert.equal(await browser.evaluate(says(`main conversation to Team Luna (${w.chat}).`)), true);
			await browser.evaluate(`(() => {
				const select = document.querySelector(${JSON.stringify(SELECT)});
				select.value = select.querySelector('optgroup[label="${w.other}"] option').value;
				select.dispatchEvent(new Event("change", { bubbles: true }));
			})()`);
			await browser.wait(says(`main conversation to Team Luna (${w.other}).`));
			await browser.evaluate(`(() => {
				const select = document.querySelector(${JSON.stringify(SELECT)});
				select.value = "auto";
				select.dispatchEvent(new Event("change", { bubbles: true }));
			})()`);
			await browser.wait(says(`main conversation to Team Luna (${w.chat}).`));
			w.release(undefined);
			await browser.evaluate(`${BUTTON("Generate")}.click()`);
			await browser.wait(BUTTON("Apply title"));
			assert.deepEqual(w.titles, [`/${w.chat}/v1/chat/completions`]);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	},
);

test(
	"closing the panel keeps a request under way and its title, without a second request",
	{ skip: BROWSER_SKIP, timeout: 60_000 },
	async () => {
		const w = await twoProviders();
		try {
			const { browser } = w;
			const reopen = async () => {
				await pressEscape(browser);
				await browser.wait(`!document.querySelector(${JSON.stringify(DIALOG)})`);
				await browser.click(ICON);
				await browser.wait(`document.querySelector(${JSON.stringify(SELECT)})?.options.length >= 3`);
			};
			await w.say("Design a basil seed trial");
			await browser.wait(`document.querySelector(${JSON.stringify(ICON)})`);
			await browser.click(ICON);
			await browser.wait(BUTTON("Generate"));
			await browser.evaluate(`${BUTTON("Generate")}.click()`);
			await browser.wait(`document.querySelector(${JSON.stringify(DIALOG)})?.textContent.includes("Generating…")`);
			await reopen();
			assert.equal(await browser.evaluate(`Boolean(${BUTTON("Generate")})`), false);
			assert.equal(
				await browser.evaluate(
					`document.querySelector(${JSON.stringify(DIALOG)}).textContent.includes("Generating…")`,
				),
				true,
			);
			w.release(undefined);
			await browser.wait(BUTTON("Apply title"));
			await reopen();
			await browser.wait(BUTTON("Apply title"));
			assert.equal(w.titles.length, 1);
			const newer = `document.querySelector(${JSON.stringify(DIALOG)})?.textContent.includes("There are newer messages")`;
			assert.equal(await browser.evaluate(newer), false);
			await pressEscape(browser);
			await w.say("Plan the greenhouse valves instead");
			await browser.wait('document.body.textContent.split("Noted.").length === 3');
			await browser.click(ICON);
			await browser.wait(BUTTON("Apply title"));
			assert.equal(await browser.evaluate(newer), true);
			await browser.evaluate(`${BUTTON("Regenerate")}.click()`);
			await browser.wait(`${BUTTON("Apply title")} && !${newer}`);
			assert.equal(w.titles.length, 2);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	},
);

test(
	"a request and its title keep naming the provider they went to after the chat changed",
	{ skip: BROWSER_SKIP, timeout: 60_000 },
	async () => {
		const w = await twoProviders();
		try {
			const { browser } = w;
			const says = (text: string) =>
				`document.querySelector(${JSON.stringify(DIALOG)})?.textContent.includes(${JSON.stringify(text)})`;
			await w.say("Design a basil seed trial");
			await browser.wait(`document.querySelector(${JSON.stringify(ICON)})`);
			await browser.click(ICON);
			await browser.wait(BUTTON("Generate"));
			await browser.evaluate(`${BUTTON("Generate")}.click()`);
			await browser.wait(says("Generating…"));
			await w.switchChat();
			await browser.wait(
				`document.querySelector("[data-providers-model-trigger]").textContent.includes(${JSON.stringify(w.other)})`,
			);
			assert.equal(await browser.evaluate(says(w.other)), false);
			assert.equal(await browser.evaluate(says(`Generating with Team Luna (${w.chat}) `)), true);
			assert.equal(await browser.evaluate(says("was sent")), false);
			w.release(undefined);
			await browser.wait(BUTTON("Apply title"));
			assert.equal(await browser.evaluate(says(`was sent to Team Luna (${w.chat}).`)), true);
			assert.equal(await browser.evaluate(says(`Regenerate sends the text to Team Luna (${w.other}).`)), true);
			assert.deepEqual(w.titles, [`/${w.chat}/v1/chat/completions`]);
		} finally {
			await w.close();
		}
	},
);

test(
	"a failed request names its provider and the one the next would use",
	{ skip: BROWSER_SKIP, timeout: 60_000 },
	async () => {
		const w = await twoProviders();
		try {
			const { browser } = w;
			const says = (text: string) =>
				`document.querySelector(${JSON.stringify(DIALOG)})?.textContent.includes(${JSON.stringify(text)})`;
			await w.say("Design a basil seed trial");
			await browser.wait(`document.querySelector(${JSON.stringify(ICON)})`);
			await browser.click(ICON);
			await browser.wait(BUTTON("Generate"));
			await browser.evaluate(`${BUTTON("Generate")}.click()`);
			await browser.wait(says("Generating…"));
			await w.switchChat();
			await browser.wait(
				`document.querySelector("[data-providers-model-trigger]").textContent.includes(${JSON.stringify(w.other)})`,
			);
			await pressEscape(browser);
			w.release(400);
			await browser.wait(`!document.querySelector(${JSON.stringify(DIALOG)})`);
			await browser.click(ICON);
			await browser.wait(BUTTON("Generate"));
			assert.equal(await browser.evaluate(says(`Last attempt: Team Luna (${w.chat})`)), true);
			assert.equal(await browser.evaluate(says(`main conversation to Team Luna (${w.other}).`)), true);
			assert.deepEqual(w.titles, [`/${w.chat}/v1/chat/completions`]);
		} finally {
			await w.close();
		}
	},
);

test("the panel and the worker's refusals are German too", { skip: BROWSER_SKIP, timeout: 60_000 }, async () => {
	const w = await twoProviders("de");
	try {
		const { browser } = w;
		const icon = 'button[aria-label="Sitzungstitel generieren"]';
		const button =
			'[...document.querySelectorAll(\'[role="dialog"] button\')].find((el) => el.textContent === "Generieren" && !el.disabled)';
		await browser.wait(`document.querySelector(${JSON.stringify(icon)})`);
		await browser.click(icon);
		await browser.wait(button);
		// Refused before anything is sent, so not even the passing state may say it was.
		await browser.evaluate(`(() => {
			window.seen = "";
			new MutationObserver(() => {
				window.seen += document.body.textContent;
			}).observe(document.body, { subtree: true, childList: true, characterData: true });
		})()`);
		await browser.evaluate(`${button}.click()`);
		await browser.wait('document.body.textContent.includes("Sende eine Textnachricht in der Hauptunterhaltung")');
		assert.equal(await browser.evaluate('window.seen.includes("Der Titel wird mit Team Luna (")'), true);
		assert.equal(await browser.evaluate('window.seen.includes("wurde an")'), false);
		await speak(browser, "en");
		await browser.evaluate('dispatchEvent(new Event("languagechange"))');
		await browser.wait(BUTTON("Generate"));
		assert.equal(
			await browser.evaluate('document.body.textContent.includes("Send a text message in the main")'),
			true,
		);
		await speak(browser, "de");
		await browser.evaluate('dispatchEvent(new Event("languagechange"))');
		await browser.wait(button);
		await pressEscape(browser);
		await browser.wait("!document.querySelector('[role=\"dialog\"] select')");
		await browser.click(icon);
		await browser.wait(button);
		assert.equal(await browser.evaluate('document.body.textContent.includes("Sende eine Textnachricht")'), false);
		assert.deepEqual(w.titles, []);
	} finally {
		await w.close();
	}
});
