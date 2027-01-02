// The rewind and the copied history on a session's worker, on a real server with a scripted model: what they keep, what
// they leave alone, and when they are refused.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { type Context, BACKGROUND_CONTEXT as ctx, until } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { type ConversationKey, conversationId } from "@earendil-works/pi-roam/v1/harness";
import { ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import {
	builtInPlugin,
	owner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	testHarness,
	type TestServer,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { type EntryId, type EntryRecord, fauxAssistantMessage } from "@earendil-works/pi-roam/v1/worker";
import { SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { nextBatch } from "../src/copy.ts";
import { draftOf } from "../src/draft.ts";
import { History, Rewind } from "../src/own.ts";
import { PLUGIN, thisDevice } from "./world.ts";

let server: TestServer;
let h: TestHarness;
let me: PagePerson;
let folder: string;
const base = realpathSync(mkdtempSync(join(tmpdir(), "message-actions-worker-")));
const git = (cwd: string, ...args: string[]) =>
	execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" }).trim();
before(async () => {
	server = await testServer({ plugins: [PLUGIN, TEST_MODEL_PROVIDER] }, ctx);
	me = await owner(server, ctx);
	git(base, "init", "-q", "-b", "main", "main");
	git(join(base, "main"), "commit", "-qm", "first", "--allow-empty");
});
after(async () => {
	await server?.close(ctx);
	rmSync(base, { recursive: true, force: true });
});
let made = 0;
beforeEach(async () => {
	folder = join(base, `tree-${++made}`);
	git(join(base, "main"), "worktree", "add", "-q", "--detach", folder);
	const machine = (await thisDevice(server, ctx)) as string as MachineId;
	const plugins = [PLUGIN, builtInPlugin("mentions"), builtInPlugin("subagents"), builtInPlugin("tools"), builtInPlugin("environments")];
	h = await testHarness(server, { plugins, settings: "agent thing", location: { machine, folder: folder as never } }, ctx);
});
afterEach(async () => {
	await h.close(ctx);
	assert.deepEqual(h.errors, []);
	assert.deepEqual(server.errors, []);
});

const answers = (...texts: string[]) => h.respond(texts.map((text) => () => fauxAssistantMessage(text)));
const main = async () => {
	const known = await until(await h.host.registry(SessionSettings, ctx), (now) => now?.known === true, ctx);
	return known?.known === true ? known.main : ROOT_MAIN;
};
async function entries(conversation: ConversationKey = ROOT_MAIN): Promise<readonly EntryRecord[]> {
	const { durable } = await h.harness(ctx);
	return durable.commit(
		async (tx) => (await tx.scanEntries({ conversationId: conversationId(conversation), order: "ascending" }, 1_000)).items,
		ctx,
	);
}
const words = async (conversation?: ConversationKey) =>
	(await entries(conversation))
		.filter(({ kind }) => kind !== "pi.system")
		.map(({ model }) => (model?.[0]?.content as readonly { readonly text?: string }[]).map(({ text }) => text ?? "").join("").replace(/<sender [^>]*\/>/g, ""));
const messages = async (conversation?: ConversationKey) => (await entries(conversation)).filter(({ kind }) => kind === "pi.harness.input").map(({ id }) => id);

const as = <T>(who: PagePerson, act: (rewind: any, own: Context) => Promise<T>): Promise<T> =>
	h.host.root(async (own) => act(await own.get(Rewind, { session: h.session }), own), ctx, { principal: who });
const look = (entry: EntryId, who = me, conversation?: ConversationKey) =>
	as(who, async (rewind, own) => rewind.look({ conversation: conversation ?? (await main()), entry }, own));
const files = (entry: EntryId) => as(me, async (rewind, own) => rewind.files({ conversation: await main(), entry }, own));
const back = async (entry: EntryId, more: { readonly id?: string; readonly last?: EntryId; readonly files?: string } = {}) => {
	const last = more.last ?? (await look(entry)).last;
	return as(me, async (rewind, own) => (await rewind.rewind({ conversation: await main(), entry, id: "test", ...more, last }, own)).conversation as ConversationKey);
};

describe("a rewind", () => {
	it("goes on in a fork that ends before the message, also after a restart, and deletes nothing", async () => {
		answers("One.", "Two.", "Three.");
		await h.ask("First?", ctx);
		await h.ask("Second?", ctx);
		const second = (await messages())[1]!;
		assert.deepEqual({ ...(await look(second)), last: 0 }, { said: "Second?", mentions: [], last: 0 });
		const fork = await back(second);
		assert.equal(await main(), fork);
		assert.deepEqual(await words(fork), ["First?", "One."]);
		await h.restart(ctx);
		assert.equal(await main(), fork);
		await h.ask("Second, better?", ctx);
		assert.deepEqual(await words(fork), ["First?", "One.", "Second, better?", "Three."]);
		assert.deepEqual(await words(ROOT_MAIN), ["First?", "One.", "Second?", "Two."]);
	});

	it("names the rewind that made the main conversation, and no other", async () => {
		answers("One.", "Two.", "Three.");
		await h.ask("First?", ctx);
		await h.ask("Second?", ctx);
		await h.ask("Third?", ctx);
		const [first, second, third] = await messages();
		const madeBy = (conversation: ConversationKey) =>
			as(me, async (rewind, own) => (await rewind.madeBy({ conversation }, own)).id as string | null);
		assert.equal(await madeBy(ROOT_MAIN), null);
		const one = await back(third!, { id: "one" });
		assert.equal(await madeBy(one), "one");
		await assert.rejects(madeBy(ROOT_MAIN), /notYours/);
		await h.restart(ctx);
		assert.equal(await madeBy(one), "one");
		assert.equal(await madeBy(await back(second!, { id: "two" })), "two");
		assert.equal(await madeBy(await back(first!, { id: "three" })), "three", "also an empty one");
	});

	it("starts empty before the first message, with the agent as it was", async () => {
		answers("One.");
		await h.ask("First?", ctx);
		const { durable } = await h.harness(ctx);
		const agent = async (key: ConversationKey) => {
			const { model, thinkingLevel, tools } = await (await durable.conversation(conversationId(key), ctx))!.agent(ctx);
			return { model, thinkingLevel, tools: tools.map(({ name }) => name) };
		};
		const before = await agent(ROOT_MAIN);
		const fork = await back((await messages())[0]!);
		assert.deepEqual(await words(fork), []);
		assert.deepEqual(await agent(fork), before);
		assert.equal((await durable.commit((tx) => tx.conversation(conversationId(fork)), ctx))?.owner, undefined, "a top-level conversation");
	});

	it("is refused while the agent works, for a message that isn't the person's, and once something else was said", async () => {
		const [answer, working] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		h.respond([
			() => fauxAssistantMessage("One."),
			async () => {
				working.resolve();
				await answer.promise;
				return fauxAssistantMessage("Two.");
			},
		]);
		await h.ask("First?", ctx);
		const [first] = await messages();
		const { last } = await look(first!);
		const second = h.ask("Second?", ctx);
		await working.promise;
		await assert.rejects(look(first!), /busy/);
		await assert.rejects(back(first!, { last }), /busy/);
		answer.resolve();
		await second;
		await assert.rejects(back(first!, { last }), /moved/);
		const answered = (await entries()).find(({ kind }) => kind === "pi.assistant")!.id;
		await assert.rejects(look(answered), /notYours/);
		await assert.rejects(look(9_999 as EntryId), /notYours/);
		const ada = await person(server, { name: "Ada", in: [h.workspace], role: "editor" }, ctx);
		await assert.rejects(look(first!, ada), /notYours/);
		const fork = await back(first!);
		await assert.rejects(look(first!, me, ROOT_MAIN), /notYours/);
		assert.equal(await main(), fork);
	});

	it("needs Send and Configure: a participant has no such call", async () => {
		answers("One.");
		await h.ask("First?", ctx);
		const [first] = await messages();
		const ben = await person(server, { name: "Ben", in: [h.workspace], role: "participant" }, ctx);
		await assert.rejects(look(first!, ben));
		assert.equal(await main(), ROOT_MAIN);
	});
});

describe("the files", () => {
	it("are saved before each message is read, and go back with the conversation", async () => {
		const path = join(folder, "a.txt");
		writeFileSync(path, "mine\n");
		h.respond([
			() => {
				writeFileSync(path, "agent 1\n");
				return fauxAssistantMessage("One.");
			},
			() => {
				writeFileSync(path, "agent 2\n");
				return fauxAssistantMessage("Two.");
			},
		]);
		await h.ask("First?", ctx);
		await h.ask("Second?", ctx);
		const [first, second] = await messages();
		assert.deepEqual({ ...(await files(first!)), state: "" }, { kind: "ready", count: 1, state: "" });
		const checked = await files(second!);
		assert.equal(checked.count, 1);
		await back(second!, { files: checked.state });
		assert.equal(readFileSync(path, "utf8"), "agent 1\n");
		// The same entry in the fork: its own snapshot still counts.
		await back(first!, { files: (await files(first!)).state });
		assert.equal(readFileSync(path, "utf8"), "mine\n");
	});

	it("changed since they were checked: neither they nor the conversation go back", async () => {
		answers("One.");
		await h.ask("First?", ctx);
		const [first] = await messages();
		const { state } = await files(first!);
		writeFileSync(join(folder, "a.txt"), "mine since\n");
		await assert.rejects(back(first!, { files: state }), /changed/);
		assert.equal(readFileSync(join(folder, "a.txt"), "utf8"), "mine since\n");
		assert.equal(await main(), ROOT_MAIN);
	});
});

describe("a copied history", () => {
	const history = <T = any>(act: (history: any, own: Context) => Promise<T>, principal: unknown = { kind: "server" }) =>
		h.host.root(async (own) => act(await own.get(History, { session: h.session }), own), ctx, { principal: principal as never });

	it("is read in pages, up to a finished answer alone, and by the server alone", async () => {
		answers("One.", "Two.");
		await h.ask("First?", ctx);
		await h.ask("Second?", ctx);
		const all = await entries();
		const answer = all.find(({ kind }) => kind === "pi.assistant")!.id;
		const page = await history((source, own) => source.read({ conversation: ROOT_MAIN, entry: answer }, own));
		assert.deepEqual(page.entries.map(({ id }: EntryRecord) => id), all.filter(({ id }) => id <= answer).map(({ id }) => id));
		const rest = await history((source, own) => source.read({ conversation: ROOT_MAIN, entry: answer, after: page.entries[0].id }, own));
		assert.equal(rest.entries.length, page.entries.length - 1);
		await assert.rejects(history(async (source, own) => source.read({ conversation: ROOT_MAIN, entry: (await messages())[0]! }, own)), /finished answer/);
		await assert.rejects(history((source, own) => source.read({ conversation: ROOT_MAIN, entry: answer }, own), me));
	});

	it("is written only where the last page ended", async () => {
		const entry = { kind: "pi.assistant", model: [fauxAssistantMessage("Copied.")] };
		const [id] = await history((fork, own) => fork.append({ after: null, entries: [entry] }, own));
		await assert.rejects(history((fork, own) => fork.append({ after: null, entries: [entry] }, own)), /written to/);
		await history((fork, own) => fork.append({ after: id, entries: [entry] }, own));
		assert.deepEqual(await words(), ["Copied.", "Copied."]);
	});

	it("names its own entries: a summary's first kept one, an edit's target", () => {
		const entry = (id: number, more: Partial<EntryRecord> = {}) =>
			({ id, conversationId: 1, kind: "pi.assistant", ...more }) as unknown as EntryRecord;
		const all = [
			entry(3),
			entry(4, { kind: "pi.system" }),
			entry(6),
			entry(9, { kind: "pi.compaction", head: 4 as EntryId }),
			entry(10, { edits: [{ target: 3, action: "omit" }, { target: 4, action: "omit" }] as never }),
			entry(12, { kind: "pi.reset", head: 12 as EntryId }),
		];
		const names: [EntryId, EntryId][] = [];
		const written: unknown[] = [];
		for (let left = all; left.length > 0; ) {
			const { batch, covers } = nextBatch(left, names);
			assert.ok(covers > 0);
			for (const { from, entry } of batch) {
				written.push(entry);
				names.push([from, written.length as EntryId]);
			}
			left = left.slice(covers);
		}
		assert.deepEqual(written, [
			{ kind: "pi.assistant" },
			{ kind: "pi.assistant" },
			{ kind: "pi.compaction", head: 2 },
			{ kind: "pi.assistant", edits: [{ target: 1, action: "omit" }] },
			{ kind: "pi.reset", head: "self" },
		]);
	});
});

describe("a message back in the draft", () => {
	it("has its attachments as chips at their places, and words where a mention's words are gone", () => {
		const mention = (label: string, at: number) => ({ type: "pi.files.file", subject: { path: label }, label, at, end: at + label.length + 1, blocks: 1, outcome: "expanded" }) as never;
		const draft = draftOf({ said: "See @a.png and @b", mentions: [mention("a.png", 4), mention("c", 15)] });
		assert.deepEqual(draft.map((part) => (typeof part === "string" ? part : part.label)), ["See ", "a.png", " and @b"]);
	});
});
