// The tool in a real Pi: a server with real session workers and Pi's own test provider, whose script calls the tool. The
// owner answers through the same request object their page uses.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type JsonObject,
	type PiRoamPrincipal,
	Request,
	RequestInbox,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { testPluginFrom } from "../../dev/pi-roam/test-fixture.mts";
import { QuestionnaireTools, QuestionsRequest, TOOL } from "../src/contract.ts";

const PLUGIN = testPluginFrom(new URL("..", import.meta.url));

const QUESTIONS: JsonObject[] = [
	{
		id: "db",
		label: "Database",
		prompt: "Which database should the project use?",
		type: "single",
		options: [
			{ id: "sqlite", label: "SQLite", recommended: true },
			{ id: "pg", label: "PostgreSQL" },
		],
	},
	{ id: "checks", prompt: "Which checks?", type: "multi", options: [{ id: "unit", label: "Unit" }, { id: "e2e", label: "E2E" }] },
];
const ANSWER: JsonObject = { answers: [{ question: "db", selected: ["pg"] }, { question: "checks", selected: [], other: "Smoke" }] };
const ANSWERED = {
	status: "answered",
	answers: [
		{ question: "db", selected: [{ id: "pg", label: "PostgreSQL" }] },
		{ question: "checks", selected: [], other: "Smoke" },
	],
};

let t: TestServer;
let owner: PagePerson;
let pi: WorkspaceId;

beforeEach(async () => {
	t = await testServer({ plugins: [PLUGIN, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
});

afterEach(async () => {
	await t?.close(context);
});

it("waits for the answers and gives them to the agent in the same turn", async () => {
	const session = await sessionCalling();
	const over = send(session);
	const request = await asked();
	assert.equal(await cardIn(session), request, "its card is in the conversation");
	await answer(request, ANSWER);
	const view = await over;
	assert.deepEqual(JSON.parse(lastToolResult(view)), ANSWERED);
	assert.ok(!view.entries.some((entry) => entry.kind === "pi.things.request-status"), "no second turn is started");
	assert.equal(await inboxCount(), 0);
});

it("refuses answers that don't fit, and goes on waiting", async () => {
	const session = await sessionCalling();
	const over = send(session);
	const request = await asked();
	await assert.rejects(answer(request, { answers: [{ question: "db", selected: ["mysql"] }] }), /don't fit/);
	assert.equal(await inboxCount(), 1);
	await answer(request, ANSWER);
	assert.deepEqual(JSON.parse(lastToolResult(await over)), ANSWERED);
});

it("tells the agent when the questions are dismissed", async () => {
	const session = await sessionCalling();
	const over = send(session);
	const request = await asked();
	await as(owner, async (ctx) => (await ctx.get(Request, { request })).decline!({}, ctx));
	const result = JSON.parse(lastToolResult(await over));
	assert.equal(result.status, "declined");
	assert.match(result.note, /Don't guess/);
});

it("goes on with the answers after the server restarted", async () => {
	const session = await sessionCalling();
	send(session).catch(() => {});
	const request = await asked();
	t = await t.restart(context);
	await answer(request, ANSWER);
	assert.deepEqual(JSON.parse(lastToolResult(await answerIn(session))), ANSWERED);
});

it("asks nobody any more once the agent is stopped", async () => {
	const session = await sessionCalling();
	send(session).catch(() => {});
	await asked();
	await as(owner, async (ctx) => withTicks(await mainOf(session, ctx), "stop")!.abort(ctx));
	await noneAsked();
});

it("leaves no question asked however early the agent is stopped", async () => {
	for (let wait = 0; wait <= 60; wait += 5) {
		const session = await sessionCalling();
		send(session).catch(() => {});
		await as(owner, async (ctx) => {
			const feed = await mainOf(session, ctx);
			const called = (view: unknown) =>
				(view as ConversationView | null)?.entries.some((entry) => JSON.stringify(entry.model ?? "").includes(TOOL)) ?? false;
			await until(withTicks(feed, "read")!.view, called, within("the call", ctx));
			await new Promise((done) => setTimeout(done, wait));
			await withTicks(feed, "stop")!.abort(ctx);
		});
	}
	await new Promise((done) => setTimeout(done, 1_000));
	await noneAsked();
});

it("says what is wrong with the questions instead of asking", async () => {
	const session = await sessionCalling({ questions: [QUESTIONS[0]!, QUESTIONS[0]!] });
	assert.match(lastToolResult(await send(session)), /two questions have the id "db"/);
	assert.equal(await inboxCount(), 0);
});

it("answers a script's call too", async () => {
	const code = `const got = await tools.${TOOL}(${JSON.stringify({ questions: QUESTIONS })}); return got.answers[1].other;`;
	const session = await sessionWith([callAnswer("codemode", { code }), "Done."]);
	const over = send(session);
	await answer(await asked(), ANSWER);
	assert.match(lastToolResult(await over), /Smoke/);
});

it("isn't given where its switch is off, and is again once it is on", async () => {
	await switchTool(false);
	const session = await sessionWith([callAnswer(TOOL, { questions: QUESTIONS }), "Done.", callAnswer(TOOL, { questions: QUESTIONS }), "Done."]);
	assert.match(lastToolResult(await send(session)), /not available|switched off/);
	assert.equal(await inboxCount(), 0);
	await switchTool(true);
	send(session).catch(() => {});
	await answer(await asked(), ANSWER);
	await resultIn(session, /"answered"/);
});

for (const restart of [false, true])
	it(`gives the answers to a call waiting as its switch goes off${restart ? ", also after a restart" : ""}`, async () => {
		const again = callAnswer(TOOL, { questions: QUESTIONS });
		const session = await sessionWith([callAnswer(TOOL, { questions: QUESTIONS }), "Done.", again, "Done."]);
		send(session).catch(() => {});
		const request = await asked();
		await switchTool(false);
		await new Promise((done) => setTimeout(done, 500));
		if (restart) t = await t.restart(context);
		await answer(request, ANSWER);
		assert.deepEqual(JSON.parse(lastToolResult(await answerIn(session))), ANSWERED);
		// Its last call over, the tool is gone.
		await new Promise((done) => setTimeout(done, 500));
		send(session).catch(() => {});
		await resultIn(session, /not available/);
		assert.equal(await inboxCount(), 0);
	});

it("takes the questions back when a call waiting as its switch went off is stopped", async () => {
	const session = await sessionCalling();
	send(session).catch(() => {});
	await asked();
	await switchTool(false);
	await new Promise((done) => setTimeout(done, 500));
	await as(owner, async (ctx) => withTicks(await mainOf(session, ctx), "stop")!.abort(ctx));
	await noneAsked();
});

it("gives the agent the longest answers whole", async () => {
	const other = "\"é\n".repeat(1_332);
	const questions = Array.from({ length: 20 }, (_, index) => ({ ...QUESTIONS[0]!, id: `q${index}` }));
	const session = await sessionCalling({ questions });
	const over = send(session);
	await answer(await asked(), { answers: questions.map(({ id }) => ({ question: id, selected: [], other: `x${other}x` })) });
	const { answers } = JSON.parse(lastToolResult(await over)) as { answers: { other: string }[] };
	assert.equal(answers.length, 20);
	assert.ok(answers.every((each) => each.other === `x${other}x`));
});

it("lets a message sent meanwhile wait with it", async () => {
	const session = await sessionCalling();
	const over = send(session);
	const request = await asked();
	await as(owner, async (ctx) => {
		const feed = await mainOf(session, ctx);
		await withTicks(feed, "send")!.submit({ parts: ["And hurry."], whenBusy: "steer", requestId: uuidv7() }, ctx);
	});
	await new Promise((done) => setTimeout(done, 1_000));
	assert.equal(await inboxCount(), 1, "still asked");
	await answer(request, ANSWER);
	await over;
});

/** Switches the tool on or off for all of Pi. */
function switchTool(on: boolean) {
	return as(owner, async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: pi, kind: QuestionnaireTools.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the seeded tools", ctx))).rows;
		const tools = await ctx.get(QuestionnaireTools.contract, { workspace: pi, thing: idOf(QuestionnaireTools, row!)! });
		await withTicks(tools, "edit")!.switchTool({ tool: "ask", on }, ctx);
	});
}

/** Waits until the owner is asked nothing. */
function noneAsked() {
	return as(owner, async (ctx) => {
		const inbox = await ctx.get(RequestInbox, {});
		while ((await inbox.count({}, ctx)) > 0) {
			const now = inbox.revision.value;
			await until(inbox.revision, (next) => next !== now, within("the question withdrawn", ctx));
		}
	});
}

/** Waits until the last tool result in `session` matches. */
function resultIn(session: SessionId, wanted: RegExp) {
	return as(owner, async (ctx) => {
		const read = withTicks(await mainOf(session, ctx), "read")!;
		const has = (view: unknown) => view !== null && wanted.test(lastToolResult(view as ConversationView));
		await until(read.view, has, within(`a result like ${wanted}`, ctx));
	});
}

const sessionCalling = (args: JsonObject = { questions: QUESTIONS }) => sessionWith([callAnswer(TOOL, args), "Done.", "Done."]);

/** A session whose model gives the answers of `script`, in turn. */
async function sessionWith(script: string[]): Promise<SessionId> {
	const provider = await testModelProvider(t, { workspace: pi, by: owner, script }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	return asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		const made = await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "Errands", input: { model }, by }, ctx);
		return sessionOf(made.workspace);
	});
}

function answer(request: Awaited<ReturnType<typeof asked>>, given: JsonObject) {
	return as(owner, async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: given }, ctx));
}

/** Sends the owner's input to `session` and waits for the agent's answer; the conversation's window then. */
async function send(session: SessionId): Promise<ConversationView> {
	await as(owner, async (ctx) => {
		const feed = await mainOf(session, ctx);
		await withTicks(feed, "send")!.submit({ parts: ["Go."], whenBusy: "steer", requestId: uuidv7() }, ctx);
	});
	return answerIn(session);
}

/** Waits for the agent's answer in `session`'s main conversation; the conversation's window then. */
function answerIn(session: SessionId): Promise<ConversationView> {
	return as(owner, async (ctx) => {
		const read = withTicks(await mainOf(session, ctx), "read")!;
		return (await until(read.view, (view) => answered(view as ConversationView | null), within("the answer", ctx)))!;
	}) as Promise<ConversationView>;
}

/** `session`'s main conversation, as the caller of `ctx` holds it. */
async function mainOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent's row", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
	const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}

/** The request of the card placed in `session`'s main conversation: waits for it. */
function cardIn(session: SessionId) {
	return as(owner, async (ctx) => {
		const read = withTicks(await mainOf(session, ctx), "read")!;
		const card = (view: unknown) =>
			(view as ConversationView | null)?.entries.find((entry) => entry.kind === "pi.things.request");
		const view = await until(read.view, (now) => card(now) !== undefined, within("the request's card", ctx));
		return (card(view)?.data as { request: string }).request;
	});
}

/** The questions the owner is asked: waits for them in their Inbox. */
function asked() {
	return as(owner, async (ctx) => {
		const inbox = await ctx.get(RequestInbox, {});
		const watching = await inbox.revision.watch(ctx);
		try {
			for (;;) {
				const revision = inbox.revision.value;
				const [row] = (await inbox.actionablePage({ limit: 10 }, ctx)).rows;
				if (row !== undefined) {
					assert.equal(row.type, QuestionsRequest.name);
					return row.request;
				}
				await until(inbox.revision, (now) => now !== revision, within("the questions", ctx));
			}
		} finally {
			await watching.stop();
		}
	});
}

/** How many requests the owner may answer now. */
function inboxCount() {
	return as(owner, async (ctx) => (await ctx.get(RequestInbox, {})).count({}, ctx));
}

/** Whether a conversation's window holds the agent's final answer. */
function answered(view: ConversationView | null): boolean {
	return view?.entries.some((entry) => entry.kind === "pi.assistant" && textOf(entry) === "Done.") ?? false;
}

/** The text of the window's last tool result. */
function lastToolResult(view: ConversationView): string {
	const results = view.entries.filter((entry) => entry.kind === "pi.tool-result");
	const message = (results.at(-1) as EntryRecord | undefined)?.model?.[0];
	if (message?.role !== "toolResult") return "";
	return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

/** An answer's text: its message's text parts, joined. */
function textOf(entry: EntryRecord): string | undefined {
	const message = entry.model?.[0];
	if (message?.role !== "assistant") return undefined;
	return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

function asServer<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return t.host.root(fn, context);
}

async function as<T>(who: PagePerson, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(who, context)).root(fn, context);
}
