// The list on a session's worker, on a real server and store: what counts as a prompt, which answer belongs to it, and
// that reading the history and following it miss and repeat nothing.

import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as ctx,
	epochNow,
	type PiRoamPrincipal,
	until,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId, conversationKey, type InputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { ChatEntry, ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import {
	owner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	testHarness,
	type TestServer,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { type EntryDraft, type EntryId, fauxAssistantMessage } from "@earendil-works/pi-roam/v1/worker";
import { followPrompts } from "../src/follow.ts";
import { type Prompt, Prompts } from "../src/own.ts";
import { plain } from "../src/prompts.ts";
import { ADA, answered, said, step } from "./history.ts";
import { PLUGIN } from "./world.ts";

const AGENT = { kind: "agent", session: "01a00000-0000-7000-8000-000000000000", name: "Other" } as unknown as InputAuthor;
const REPORT = { kind: "subagent", conversation: "c2", name: "Scout", outcome: "answered" } as unknown as InputAuthor;
const WEBHOOK = { kind: "plugin", plugin: "test.hook", name: "CI" } as unknown as InputAuthor;

let server: TestServer;
let h: TestHarness;
let me: PagePerson;
before(async () => {
	server = await testServer({ plugins: [PLUGIN, TEST_MODEL_PROVIDER] }, ctx);
	me = await owner(server, ctx);
});
after(() => server?.close(ctx));
beforeEach(async () => {
	h = await testHarness(server, { plugins: [PLUGIN] }, ctx);
});
afterEach(async () => {
	await h.close(ctx);
	assert.deepEqual(h.errors, []);
	assert.deepEqual(server.errors, []);
});

const durable = async () => (await h.harness(ctx)).durable;

/** Stores `entries` in one commit; their ids. */
async function store(entries: readonly EntryDraft[], conversation: ConversationKey = ROOT_MAIN): Promise<EntryId[]> {
	return (await durable()).commit(async (tx) => {
		const ids: EntryId[] = [];
		for (const entry of entries) ids.push((await tx.appendEntry(conversationId(conversation), entry)).id);
		return ids;
	}, ctx);
}

/** Holds the list as `who` while `act` runs, given a way to wait for what it shows. */
function held<T>(
	act: (shows: (done: (prompts: readonly Prompt[]) => boolean) => Promise<readonly Prompt[]>, own: Context) => Promise<T>,
	who: PiRoamPrincipal = me,
	conversation: ConversationKey = ROOT_MAIN,
): Promise<T> {
	return h.host.root(
		async (own) => {
			const list = await own.get(Prompts, { session: h.session, conversation });
			return act(async (done) => (await until(list.prompts!, (now) => now !== undefined && done(now), own))!, own);
		},
		ctx,
		{ principal: who },
	);
}
const listed = (conversation?: ConversationKey) => held((shows) => shows(() => true), me, conversation);
const words = (prompts: readonly Prompt[]) => prompts.map(({ title, answer }) => [title, answer]);

describe("the prompts", () => {
	it("A1: are what people typed, in order, without the sender and a mention's file", async () => {
		const chat = { kind: ChatEntry.kind, data: { author: ADA, said: "Only for Ben", mentions: [], sentAt: epochNow() } };
		await store([
			said("\n  First   one \nsecond line"),
			said("From another session", AGENT),
			said("A report", REPORT),
			said("Build failed", WEBHOOK),
			said("Pressed a button", ADA, { drawn: { pressed: true } }),
			chat as unknown as EntryDraft,
			said("Look at @a.ts please", ADA, { file: "SECRET FILE TEXT" }),
		]);
		const prompts = await listed();
		assert.deepEqual(words(prompts), [["First one", null], ["Look at @a.ts please", null]]);
		assert.ok(prompts[0]!.entry < prompts[1]!.entry);
	});

	it("A1: are at most 200 characters long, and end with a whole character", async () => {
		await store([said(`${"a".repeat(199)}😀 more`)]);
		assert.equal((await listed())[0]!.title, "a".repeat(199));
	});
});

describe("the answer", () => {
	it("A2: is the run's final text, not a note before a tool call", async () => {
		await store([said("Why?"), ...step("I'll look at the file."), answered("## Because\n\n**It** reads `a_b` [twice](http://x).")]);
		assert.deepEqual(words(await listed()), [["Why?", "Because It reads a_b twice."]]);
	});

	it("A2: isn't there for a stopped run or one with no words", async () => {
		await store([said("Why?"), ...step("I'll look."), answered("It is beca", "aborted"), said("And?"), answered(" \n```\n```")]);
		assert.deepEqual(words(await listed()), [["Why?", null], ["And?", null]]);
	});

	it("A2: is the later one after a subagent's report", async () => {
		await store([said("Why?"), answered("I asked a scout."), said("It is the cache.", REPORT), answered("The cache is stale.")]);
		assert.deepEqual(words(await listed()), [["Why?", "The cache is stale."]]);
	});

	for (const [what, entry] of [
		["another session's agent's message", said("Hi", AGENT)],
		["a webhook's news", said("Build failed", WEBHOOK)],
		["a widget's send", said("Pressed", ADA, { drawn: { pressed: true } })],
	] as const)
		it(`A2: stays as it is when ${what} is answered`, async () => {
			await store([said("Why?"), answered("Because."), entry, answered("Something else.")]);
			assert.deepEqual(words(await listed()), [["Why?", "Because."]]);
		});
});

/** `count` prompts with a step and an answer each: four entries a prompt. */
const turns = (count: number) =>
	Array.from({ length: count }, (_, at) => [said(`Prompt ${at + 1}`), ...step("Looking."), answered(`Answer ${at + 1}`)]).flat();

describe("the history", () => {
	it("A3: is read over several pages, each prompt once, in order, with its answer", async () => {
		await store(turns(63));
		const prompts = await listed();
		assert.deepEqual(words(prompts), Array.from({ length: 63 }, (_, at) => [`Prompt ${at + 1}`, `Answer ${at + 1}`]));
	});

	// Between the pages, so the second page has them too; and after the last page, so only the commit has them.
	for (const page of [1, 2])
		it(`A4: has what is stored while page ${page} of 2 is on its way once, and goes on live`, async () => {
			await store(turns(15));
			const real = await durable();
			let reads = 0;
			const seen: (readonly Prompt[])[] = [];
			const slow = {
				observeCommits: (observer: Parameters<typeof real.observeCommits>[0]) =>
					real.observeCommits({
						...observer,
						// Durable leaves the order of one commit's entries open.
						advance: (commit, at) => observer.advance({ ...commit, changes: commit.changes.toReversed() }, at),
					}),
				conversation: async (...asked: Parameters<typeof real.conversation>) => {
					const found = (await real.conversation(...asked))!;
					const entries: typeof found.entries = async (...query) => {
						const read = await found.entries(...query);
						if (++reads === page) await store([said("Meanwhile"), answered("Yes.")]);
						return read;
					};
					return { entries } as unknown as typeof found;
				},
			};
			const observer = {
				advance: (call: { readonly kind: string; readonly value?: unknown }) => void seen.push(call.value as Prompt[]),
				end: () => {},
			};
			const { value, detach } = await followPrompts(slow, conversationId(ROOT_MAIN), observer, ctx);
			assert.equal(reads, 2);
			assert.deepEqual(words(value.slice(14)), [["Prompt 15", "Answer 15"], ["Meanwhile", "Yes."]]);
			assert.equal(seen.length, 0);
			await store([said("Later"), answered("Sure.")]);
			await store(step("A note changes nothing."));
			assert.equal(seen.length, 1);
			assert.deepEqual(words(seen[0]!.slice(15)), [["Meanwhile", "Yes."], ["Later", "Sure."]]);
			detach();
			await store([said("Too late")]);
			assert.equal(seen.length, 1);
		});

	it("A4: reaches a reader live: the prompt first, its answer when the run ends, and after a restart", async () => {
		const answer = Promise.withResolvers<void>();
		h.respond([
			async () => {
				await answer.promise;
				return fauxAssistantMessage("Done.");
			},
		]);
		await held(async (shows) => {
			assert.deepEqual(await shows(() => true), []);
			const run = h.ask("Do it", ctx);
			assert.deepEqual(words(await shows((now) => now.length === 1)), [["Do it", null]]);
			answer.resolve();
			assert.deepEqual(words(await shows((now) => now[0]!.answer !== null)), [["Do it", "Done."]]);
			await run;
		});
		await h.restart(ctx);
		assert.deepEqual(words(await listed()), [["Do it", "Done."]]);
	});

	it("A4: lets go of the commits when its read fails or is cancelled", async () => {
		await store(turns(15));
		const real = await durable();
		let following = 0;
		const [cancelled, cancel] = [withCancel(ctx), new Error("gone")];
		for (const fails of [true, false]) {
			const watched = {
				observeCommits: (observer: Parameters<typeof real.observeCommits>[0]) => {
					following++;
					const { detach } = real.observeCommits(observer);
					return { detach: () => void (following--, detach()) };
				},
				conversation: async (...asked: Parameters<typeof real.conversation>) => {
					const found = (await real.conversation(...asked))!;
					const entries: typeof found.entries = async (...query) => {
						if (fails) throw cancel;
						const page = await found.entries(...query);
						cancelled.cancel(cancel);
						return page;
					};
					return { entries } as unknown as typeof found;
				},
			};
			const observer = { advance: () => {}, end: () => {} };
			await assert.rejects(followPrompts(watched, conversationId(ROOT_MAIN), observer, cancelled.context));
			assert.equal(following, 0);
		}
	});

	it("A5: of a fork has what it inherits and its own, and nothing of the other branch", async () => {
		const ids = await store(turns(3));
		const fork = await (await durable()).commit(
			async (tx) => tx.forkConversation(conversationId(ROOT_MAIN), ids[7]!, { ownership: { kind: "ownerless" } as never }),
			ctx,
		);
		const key = conversationKey(fork.id);
		await held(
			async (shows) => {
				assert.deepEqual(words(await shows(() => true)), [["Prompt 1", "Answer 1"], ["Prompt 2", "Answer 2"]]);
				await store([said("In the other branch")]);
				await store([said("In the fork"), answered("Here.")], key);
				assert.deepEqual(words(await shows((now) => now.length > 2)).slice(2), [["In the fork", "Here."]]);
			},
			me,
			key,
		);
		assert.deepEqual((await listed()).map(({ title }) => title), ["Prompt 1", "Prompt 2", "Prompt 3", "In the other branch"]);
	});

	it("is empty for a conversation the session doesn't have", async () => {
		assert.deepEqual(await listed(conversationKey(999 as never)), []);
	});
});

describe("access", () => {
	it("A6: a person without access to the session gets nothing, a viewer the list", async () => {
		await store([said("Private")]);
		const ben = await person(server, { name: "Ben", in: [], role: "viewer" }, ctx);
		await assert.rejects(held((shows) => shows(() => true), ben), /access|denied/i);
		const eve = await person(server, { name: "Eve", in: [h.workspace], role: "viewer" }, ctx);
		assert.deepEqual(words(await held((shows) => shows(() => true), eve)), [["Private", null]]);
	});
});

describe("plain", () => {
	for (const [markdown, text] of [
		["# Title\n> quoted **bold** and *soft*", "Title\nquoted bold and soft"],
		["- one\n2. two", "one\ntwo"],
		["snake_case_name, 2 * 3 * 4, __init__ in `__init__`", "snake_case_name, 2 * 3 * 4, init in __init__"],
		["![a cat](cat.png) [docs](https://x.y/z)", "a cat docs"],
		["```py\nx = a**2 + b**2\n```", "x = a**2 + b**2"],
		["Run:\n```sh\nrm -rf dist/**/*.js tests/**/*.js\n```\n**Done.**", "Run:\nrm -rf dist/**/*.js tests/**/*.js\nDone."],
		["```\nhandlers[name](event)\n```", "handlers[name](event)"],
		["1. ```bash\n   npm i\n   ```\n2. **Next** step", "   npm i\nNext step"],
		["> - ```\n>   a**2 > b**2\n>   ```\n> **Done**", "  a**2 > b**2\nDone"],
		["~~~\n# never *closed*", "# never *closed*"],
		["See [the docs](`https://x`) then run `npm test`", "See the docs then run npm test"],
	] as const)
		it(JSON.stringify(markdown), () => assert.equal(plain(markdown), text));

	for (const part of ["`", "`a", "*a ", "_a ", "**", "~~a ", "[", "[a](", "> ", "- ", "- - - x", "`a*b_[c]("])
		it(`takes no time for an answer of ${JSON.stringify(part)} over and over`, () => {
			const answer = `x${part.repeat(6_000)}`.slice(0, 6_000);
			// The fastest of three: another program's work is no slowness of ours.
			const took = [1, 2, 3].map(() => {
				const started = performance.now();
				plain(answer);
				return performance.now() - started;
			});
			assert.ok(Math.min(...took) < 100, `${took.map(Math.round)} ms`);
		});
});
