// "Ask in side chat" on the session's worker, on a real server with a scripted model: what it forks, what it leaves
// alone, who may open one, and what its agent is told.

import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as ctx,
	type EpochMs,
	sessionOf,
	until,
	withCancel,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId } from "@earendil-works/pi-roam/v1/harness";
import { mentionPart } from "@earendil-works/pi-roam/v1/mentions";
import { ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	builtInPlugin,
	owner,
	type PagePerson,
	person,
	refused,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	testHarness,
	type TestServer,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { AgentDoc, LiveDoc, type Context as ModelContext, fauxAssistantMessage, fauxToolCall, type TaskId } from "@earendil-works/pi-roam/v1/worker";
import { SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import type { ModelId } from "@earendil-works/pi-roam/v1/providers";
import { Expansion } from "@earendil-works/pi-roam/v1/worker/mentions";
import { CitationMention, citationLabel, SideChats } from "../src/own.ts";
import { lastCompleted } from "../src/side-chat.ts";
import { PLUGIN } from "./world.ts";

let server: TestServer;
let h: TestHarness;
let me: PagePerson;
before(async () => {
	server = await testServer({ plugins: [PLUGIN, TEST_MODEL_PROVIDER] }, ctx);
	me = await owner(server, ctx);
});
after(() => server?.close(ctx));
beforeEach(async () => {
	const plugins = [PLUGIN, builtInPlugin("mentions"), builtInPlugin("subagents"), builtInPlugin("tools"), builtInPlugin("context")];
	h = await testHarness(server, { plugins, settings: "agent thing" }, ctx);
});
afterEach(async () => {
	await h.close(ctx);
	assert.deepEqual(h.errors, []);
	assert.deepEqual(server.errors, []);
});

/** `who`'s page asks for a side chat of `conversation`. */
async function open(who: PagePerson, conversation: ConversationKey = ROOT_MAIN, name = "Side chat", context: Context = ctx): Promise<ConversationKey> {
	const asked = async (own: Parameters<Parameters<typeof h.host.root>[0]>[0]) => {
		const sideChats = await own.get(SideChats, { session: h.session });
		return (await sideChats.open!({ conversation, name }, own)).conversation;
	};
	return h.host.root(asked, context, { principal: who });
}

/** The words of a conversation's messages, oldest first, from its store. */
async function words(conversation: ConversationKey = ROOT_MAIN): Promise<string[]> {
	const { durable } = await h.harness(ctx);
	return durable.commit(async (tx) => {
		const { items } = await tx.scanEntries({ conversationId: conversationId(conversation), order: "ascending" }, 100);
		return items.flatMap(({ kind, model }) => (kind === "pi.system" ? [] : (model ?? []).map(textOf)));
	}, ctx);
}

function textOf({ content }: { readonly content: unknown }): string {
	const parts = typeof content === "string" ? [{ text: content }] : (content as { readonly text?: string }[]);
	return parts.map(({ text = "" }) => text).join("").replace(/<sender [^>]*\/>/g, "");
}

const settings = async () => {
	const known = await until(await h.host.registry(SessionSettings, ctx), (now) => now?.known === true, ctx);
	assert.ok(known?.known);
	return known;
};

/** Sends `parts` to `conversation` as `who`'s composer does, and waits until its agent answered. */
async function send(conversation: ConversationKey, parts: Parameters<typeof submit>[1]): Promise<void> {
	const before = (await words(conversation)).length;
	await submit(conversation, parts);
	while ((await words(conversation)).length < before + 2) await new Promise((done) => setTimeout(done, 20));
}

async function submit(conversation: ConversationKey, parts: readonly (string | ReturnType<typeof mentionPart>)[]) {
	const { text, mentions } = placed(parts);
	const author = { kind: "person", person: me.person, name: me.name } as const;
	const expand = (deadline: EpochMs, context: Context) =>
		h.host.root(async (own) => (await own.get(Expansion, {})).expand({ conversation, text, mentions, deadline }, own), context);
	await (await h.harness(ctx)).submit(conversation, { text, requestId: crypto.randomUUID(), author, mentions: expand }, ctx);
}

/** A message's parts as the sessions plugin's `submit` places them: the said text, and each mention where it stands. */
function placed(parts: readonly (string | ReturnType<typeof mentionPart>)[]) {
	let text = "";
	const mentions = [];
	for (const part of parts) {
		const at = text.length;
		text += typeof part === "string" ? part : `@${part.label}`;
		if (typeof part !== "string") mentions.push({ type: part.type, subject: part.subject, label: part.label, at, end: text.length });
	}
	return { text, mentions };
}

/** The agent a conversation really has now, resolved as each of its requests resolves it. */
async function agentOf(conversation: ConversationKey) {
	const { durable } = await h.harness(ctx);
	return (await durable.conversation(conversationId(conversation), ctx))!.agent(ctx);
}

/** Changes the session's settings by `act`, and waits until the conversations' agents have them. */
async function change(act: Parameters<typeof asAgents>[0]): Promise<void> {
	const before = await settings();
	await asAgents(act);
	await until(await h.host.registry(SessionSettings, ctx), (now) => now !== before, ctx);
	await (await h.harness(ctx)).ready(ctx);
}

const modelOf = async (conversation: ConversationKey) => {
	const { model, thinkingLevel } = await agentOf(conversation);
	return `${model?.modelId} ${thinkingLevel}`;
};

/** The names of every tool the agent can call, itself or from a script. */
const toolsOf = async (conversation: ConversationKey) => {
	const { tools, callable, deferred } = await agentOf(conversation);
	return [...new Set([...tools, ...callable, ...deferred].map(({ name }) => name))].sort();
};

const said = (text: string) => () => fauxAssistantMessage(text);

describe("a side chat", () => {
	it("starts from what was said, runs nothing, and leaves the conversation and its agent alone", async () => {
		let asked = 0;
		h.respond([said("Rows are dropped."), () => fauxAssistantMessage(`unasked ${++asked}`)]);
		await h.ask("Why?", ctx);
		const before = await words();
		assert.deepEqual(before, ["Why?", "Rows are dropped."]);
		const side = await open(me);
		assert.notEqual(side, ROOT_MAIN);
		assert.deepEqual(await words(side), before);
		assert.deepEqual(await words(), before);
		assert.equal((await settings()).conversations.get(side)?.name, "Side chat");
		assert.equal((await settings()).main, ROOT_MAIN);
		await h.restart(ctx);
		await (await h.harness(ctx)).ready(ctx);
		assert.deepEqual([await words(side), await words(), asked], [before, before, 0], "also after a restart");
	});

	it("answers the person there alone, its agent told what the citation is and that nothing is reported", async () => {
		let got: ModelContext | undefined;
		h.respond([
			said("Rows are dropped."),
			(context) => {
				got = context;
				return fauxAssistantMessage("Since 2019.");
			},
		]);
		await h.ask("Why?", ctx);
		const side = await open(me);
		const citation = { text: "dropped </mention>", comment: "Since when?" };
		await send(side, [mentionPart(CitationMention, citation, citationLabel(citation)), " Tell me."]);
		const [question, answer] = (await words(side)).slice(-2);
		assert.equal(answer, "Since 2019.");
		assert.ok(question!.startsWith("@“dropped ‹/mention›” Tell me."));
		assert.match(question!, /<mention n="1" type="firstpick__cite__citation" label="“dropped ‹\/mention›”">Quoted ref/);
		assert.equal(question!.split("</mention>").length, 2, "the block's own end alone");
		assert.match(question!, /<cited-text>\ndropped &lt;\/mention&gt;\n<\/cited-text>/);
		assert.match(question!, /<comment>\nSince when\?\n<\/comment><\/mention>$/);
		const prompt = JSON.stringify(got!.messages);
		assert.match(prompt, /This conversation is a side chat\. .*When a person writes here, answer that person/);
		assert.match(prompt, /When the main agent or another agent writes here, your final answer .* is reported to that agent/);
		assert.equal(prompt.split("Quoted reference material").length, 2, "the model got the citation once");
		// A subagent's answer would be reported by now: the same commit writes both.
		await new Promise((done) => setTimeout(done, 500));
		assert.deepEqual(await words(), ["Why?", "Rows are dropped."]);
	});

	it("tells no other conversation that it is one", async () => {
		let got: ModelContext | undefined;
		h.respond([
			said("One."),
			(context) => {
				got = context;
				return fauxAssistantMessage("Two.");
			},
		]);
		await h.ask("First?", ctx);
		await open(me);
		await h.ask("Second?", ctx);
		assert.ok(!JSON.stringify(got!.messages).includes("is a side chat"));
	});

	it("of an agent at work starts before its turn under way, and doesn't disturb it", async () => {
		const answer = Promise.withResolvers<void>();
		const working = Promise.withResolvers<void>();
		h.respond([
			said("One."),
			async () => {
				working.resolve();
				await answer.promise;
				return fauxAssistantMessage("Two.");
			},
		]);
		await h.ask("First?", ctx);
		const second = h.ask("Second?", ctx);
		await working.promise;
		const side = await open(me);
		assert.deepEqual(await words(side), ["First?", "One."]);
		answer.resolve();
		assert.equal((await second).status, "done");
		assert.deepEqual(await words(), ["First?", "One.", "Second?", "Two."]);
		assert.deepEqual(await words(side), ["First?", "One."]);
	});

	it("of an agent in its first turn starts empty", async () => {
		const answer = Promise.withResolvers<void>();
		const working = Promise.withResolvers<void>();
		h.respond([
			async () => {
				working.resolve();
				await answer.promise;
				return fauxAssistantMessage("One.");
			},
		]);
		const first = h.ask("First?", ctx);
		await working.promise;
		assert.deepEqual(await words(await open(me)), []);
		answer.resolve();
		await first;
	});

	it("takes a free name, also when several are asked for at once", async () => {
		h.respond([said("One.")]);
		await h.ask("First?", ctx);
		const made = await Promise.all([open(me), open(me), open(me, ROOT_MAIN, "main")]);
		const { conversations } = await settings();
		assert.deepEqual(made.map((key) => conversations.get(key)?.name).sort(), ["Side chat", "Side chat 2", "main 2"]);
	});

	it("of a subagent held to some tools is held to the same", async () => {
		h.respond([said("One.")]);
		await h.ask("First?", ctx);
		const first = await open(me);
		await asAgents((agent, own) => withTicks(agent, "spawn")!.setTools({ conversation: first, tools: ["read"] }, own));
		await until(await h.host.registry(SessionSettings, ctx), (now) => now?.known === true && now.conversations.get(first)?.tools != null, ctx);
		const second = await open(me, first);
		assert.deepEqual((await settings()).conversations.get(second)?.tools, ["read"]);
		assert.deepEqual(await words(second), ["First?", "One."]);
	});

	it("runs on its source's model and thinking as they are now, not as they were at its last answer", async () => {
		const asked: string[] = [];
		const heard = (text: string) => (_context: unknown, options: { readonly reasoning?: string } | undefined, _state: unknown, model: { readonly id: string }) => {
			asked.push(`${model.id} ${options?.reasoning ?? "off"}`);
			return fauxAssistantMessage(text);
		};
		h.respond([heard("One."), heard("Two."), heard("Three."), heard("Four.")]);
		await h.ask("First?", ctx);
		const { provider } = (await settings()).model!;
		const pick = (conversation: ConversationKey, model: string, thinking: "off" | "high") =>
			change((agent, own) => withTicks(agent, "configure")!.setModel({ conversation, model: { provider, model: model as ModelId, thinking } }, own));
		// A side chat has a model of its own from its opening, as a subagent may: it answers with it.
		const source = await open(me);
		await send(source, ["Second?"]);
		// The parent's model changes, and the subagent's own is cleared: it inherits.
		await pick(ROOT_MAIN, "faux-thinking", "high");
		await change((agent, own) => withTicks(agent, "configure")!.setModel({ conversation: source, model: null }, own));
		assert.equal(await modelOf(source), "faux-thinking high");
		const [ofMain, ofSource] = [await open(me), await open(me, source)];
		assert.deepEqual([await modelOf(ofMain), await modelOf(ofSource)], ["faux-thinking high", "faux-thinking high"]);
		await send(ofMain, ["Third?"]);
		await send(ofSource, ["Fourth?"]);
		assert.deepEqual(asked, ["faux-1 off", "faux-1 off", "faux-thinking high", "faux-thinking high"]);
	});

	it("has the tools its source has now and no other, whatever it had at its last answer", async () => {
		h.respond([said("One."), said("Two."), said("Three.")]);
		await h.ask("First?", ctx);
		const source = await open(me);
		await send(source, ["Second?"]);
		assert.ok((await toolsOf(source)).includes("bash"));
		await change((agent, own) => withTicks(agent, "spawn")!.setTools({ conversation: source, tools: ["read"] }, own));
		const narrowed = await toolsOf(source);
		assert.ok(narrowed.includes("read") && !narrowed.includes("bash"));
		const side = await open(me, source);
		assert.deepEqual(await toolsOf(side), narrowed);
		// What the main conversation keeps to itself stays there; the rest is the same.
		const [main, ofMain] = [await toolsOf(ROOT_MAIN), await toolsOf(await open(me))];
		assert.deepEqual(ofMain.filter((name) => !main.includes(name)), []);
		assert.ok(ofMain.includes("bash") && !ofMain.includes("pi__subagents__tools__spawn"));
	});

	/** Narrows the main agent to `tools` in Durable itself, as a plugin could: the session's settings know nothing of it. */
	async function narrow(tools: string[]): Promise<void> {
		const { durable } = await h.harness(ctx);
		await durable.commit(async (tx) => {
			(await tx.doc(AgentDoc, conversationId(ROOT_MAIN))).tools = tools;
		}, ctx);
		assert.deepEqual(await toolsOf(ROOT_MAIN), tools);
	}

	/** Older Pi versions retain these built-ins even with no tools; newer ones grant none. */
	const ALWAYS = ["codemode", "pi__subagents__tools__answer", "pi__subagents__tools__list", "pi__subagents__tools__send"];

	it("is refused where its tools can't be held to its source's, and has none of them if it is restored", async () => {
		h.respond([said("One.")]);
		await h.ask("First?", ctx);
		await narrow([]);
		await refused(open(me), "forbidden", "sideChatTools");
		const [left, ...more] = [...(await settings()).conversations].filter(([, { name }]) => name !== undefined);
		assert.ok(left !== undefined && more.length === 0);
		const [side, { archived }] = left;
		assert.equal(archived, true);
		await change((agent, own) => withTicks(agent, "archive")!.archiveAgent({ conversation: side, archived: false }, own));
		assert.equal((await settings()).conversations.get(side)?.archived, undefined);
		assert.deepEqual((await toolsOf(side)).filter((tool) => !ALWAYS.includes(tool)), []);
	});

	it("runs tools once it is open, and never where it was refused, even if it is given tools again", async () => {
		const call = () => fauxAssistantMessage([fauxToolCall("codemode", { code: "return 6 * 7" })], { stopReason: "toolUse" });
		h.respond([said("One."), call, said("Two."), call, said("Three.")]);
		await h.ask("First?", ctx);
		const results = async (conversation: ConversationKey) => {
			await submit(conversation, ["Work it out"]);
			while (!["Two.", "Three."].includes((await words(conversation)).at(-1) ?? "")) await new Promise((done) => setTimeout(done, 20));
			return (await words(conversation)).at(-2) ?? "";
		};
		assert.match(await results(await open(me)), /42/);

		await narrow([]);
		await refused(open(me), "forbidden", "sideChatTools");
		const [side] = [...(await settings()).conversations].find(([, { archived }]) => archived === true)!;
		await change((agent, own) => withTicks(agent, "archive")!.archiveAgent({ conversation: side, archived: false }, own));
		await change((agent, own) => withTicks(agent, "spawn")!.setTools({ conversation: side, tools: null }, own));
		assert.ok((await toolsOf(side)).includes("codemode"));
		const result = await results(side);
		assert.match(result, /tools are not checked yet/);
		assert.doesNotMatch(result, /42/);
	});

	it("whose opening is cut off once it is registered has no tools its source lacks either", async () => {
		h.respond([said("One.")]);
		await h.ask("First?", ctx);
		await narrow([]);
		const page = withCancel(ctx);
		const registry = await h.host.registry(SessionSettings, ctx);
		const named = () => (registry.value?.known === true ? [...registry.value.conversations] : []).find(([, { name }]) => name === "Side chat");
		const watch = await registry.watch(ctx);
		// The page goes in the very moment its side chat is registered.
		watch.start(async () => {
			if (named() !== undefined) page.cancel(new Error("the page went"));
		});
		await assert.rejects(open(me, ROOT_MAIN, "Side chat", page.context));
		await until(registry, () => named()?.[1].archived === true, ctx);
		await watch.stop();
		const [side] = named()!;
		await change((agent, own) => withTicks(agent, "archive")!.archiveAgent({ conversation: side, archived: false }, own));
		assert.deepEqual((await toolsOf(side)).filter((tool) => !ALWAYS.includes(tool)), []);
	});

	it("of an agent that answered, with only tasks after its answer still running, has that answer", async () => {
		h.respond([said("One.")]);
		await h.ask("First?", ctx);
		const { durable } = await h.harness(ctx);
		const undone = new Error("undone");
		let at: unknown;
		// Pi's plugins give no such task to a plain answer: the state is written, read and taken back in one commit.
		await assert.rejects(
			durable.commit(async (tx) => {
				const source = conversationId(ROOT_MAIN);
				const [answer, ...before] = (await tx.scanEntries({ conversationId: source }, 10)).items;
				const [first, last] = [before.at(-1)!.id, answer!.id];
				const live = await tx.doc(LiveDoc, source);
				const run = { taskId: 1 as TaskId, inputs: [], turns: 0, first };
				live.run = run;
				assert.equal(await lastCompleted(tx, source), undefined, "its first turn");
				live.run = { ...run, afterRun: { summary: { reason: "answer", first, answer: last, last } } };
				at = [await lastCompleted(tx, source), last];
				throw undone;
			}, ctx),
			undone,
		);
		const [given, last] = at as readonly unknown[];
		assert.ok(last !== undefined && given === last);
	});

	it("that can't be registered is said to be, and isn't listed", async () => {
		h.respond([said("One.")]);
		await h.ask("First?", ctx);
		const store = await thingsStore(server.host, ctx);
		const { provider } = (await settings()).model!;
		await store.remove({ workspace: h.workspace, thing: provider }, ctx);
		await refused(open(me));
		assert.ok(![...(await settings()).conversations.values()].some(({ name }) => name !== undefined));
		assert.deepEqual(await words(), ["First?", "One."]);
	});
});

describe("who may open one", () => {
	const joins = (role: "viewer" | "participant" | "editor") => person(server, { name: "Ada", in: [h.workspace], role }, ctx);

	it("is a person with Send and Configure: an Editor of the session", async () => {
		h.respond([said("One.")]);
		await h.ask("First?", ctx);
		assert.deepEqual(await words(await open(await joins("editor"))), ["First?", "One."]);
	});

	it("is nobody below that, and no one outside", async () => {
		h.respond([said("One.")]);
		await h.ask("First?", ctx);
		// The page of someone without the right isn't even given the call: no button.
		for (const role of ["participant", "viewer"] as const) await assert.rejects(open(await joins(role)), /open is not a function/);
		await refused(open(await person(server, { name: "Eve" }, ctx)));
		assert.equal([...(await settings()).conversations.values()].filter(({ name }) => name !== undefined).length, 0);
	});

	it("is asked anew at each call: a page still holding the call of a role taken away is refused", async () => {
		const store = await thingsStore(server.host, ctx);
		const by = { kind: "manual" } as const;
		// A session with a worker process of its own, reached over the wire, as a page's is.
		const made = { kind: SessionWorkspace.name, workspace: store.pi, name: "Shared", input: {}, by };
		const workspace = await store.makeWorkspace(made, ctx);
		const ada = await person(server, { name: "Ada", in: [workspace], role: "editor" }, ctx);
		const client = await server.client(ada, ctx);
		const args = { conversation: ROOT_MAIN, name: "Side chat" };
		await client.root(async (own) => {
			const { open } = await own.get(SideChats, { session: sessionOf(workspace) });
			assert.ok((await open!(args, own)).conversation);
			const party = { kind: "person", person: ada.person } as const;
			await store.setRole({ workspace, party, role: "participant", source: by, by }, ctx);
			await refused(open!(args, own));
		}, ctx);
	});

	it("is no agent and no server code", async () => {
		const args = { conversation: ROOT_MAIN, name: "Side chat" };
		for (const host of [h.host, server.host])
			await refused(
				host.root(async (own) => (await own.get(SideChats, { session: h.session })).open!(args, own), ctx),
			);
	});

	it("names a conversation of the session that is there, else it is refused", async () => {
		const gone = "999" as ConversationKey;
		await refused(open(me, gone), "invalid");
		// Listed, but not in the session's store (a make cut off, a restored backup).
		await change((agent, own) => withTicks(agent, "spawn")!.addAgent({ conversation: gone, name: "Ghost" }, own));
		await refused(open(me, gone), "invalid");
		assert.deepEqual([...(await settings()).conversations.values()].flatMap(({ name }) => name ?? []), ["Ghost"]);
	});
});

type Agent = NonNullable<Awaited<ReturnType<TestHarness["harness"]>>["objects"]>["agent"];

/** Does `act` as the session's agents. */
async function asAgents<T>(act: (agent: Agent, own: Parameters<Parameters<typeof h.host.root>[0]>[0]) => Promise<T>): Promise<T> {
	const { agent } = (await h.harness(ctx)).objects!;
	return h.host.root((own) => act(agent, own), ctx);
}
