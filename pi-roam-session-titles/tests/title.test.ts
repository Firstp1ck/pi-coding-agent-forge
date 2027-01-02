import assert from "node:assert/strict";
import { test } from "node:test";
import { AssistantEntry, BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";
import { INPUT_ENTRY } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderId, ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import {
	type Conversation,
	type EntryRecord,
	fauxAssistantMessage,
	fauxProvider,
} from "@earendil-works/pi-roam/v1/worker";
import { requestRoute, requestTitle } from "../src/provider.ts";
import { cleanTitle, defaultTitleModel, firstMessage, firstMessageName, titleContext } from "../src/title.ts";

function rows(provider: string, ...models: string[]) {
	return { provider, models: models.map((model) => ({ model })) } as ProviderRows;
}

test("default picks the newest numeric, general-purpose GPT Luna offered", () => {
	assert.deepEqual(
		defaultTitleModel([rows("a", "gpt-5.9-luna", "gpt-6-luna"), rows("b", "gpt-6-luna-healthcare", "gpt-5.10-luna")]),
		{
			provider: "a" as ProviderId,
			model: "gpt-6-luna",
		},
	);
	assert.equal(defaultTitleModel([rows("a", "gpt-5.10-luna", "gpt-5.9-luna")])?.model, "gpt-5.10-luna");
	assert.equal(defaultTitleModel([rows("a", "gpt-6-luna-healthcare", "gpt-6")]), undefined);
	const equal = ["a", "b", "c"].map((provider) => rows(provider, "gpt-6-luna"));
	for (const chat of ["a", "b", "c"] as ProviderId[]) assert.equal(defaultTitleModel(equal, chat)?.provider, chat);
	assert.equal(defaultTitleModel(equal)?.provider, "c");
	assert.equal(
		defaultTitleModel([rows("a", "gpt-5.9-luna"), rows("b", "gpt-6-luna")], "a" as ProviderId)?.provider,
		"b",
	);
});

const text = (text: string) => ({ type: "text", text });
function user(...parts: ReturnType<typeof text>[]): EntryRecord {
	return {
		kind: INPUT_ENTRY,
		data: { author: { kind: "person" }, chat: { messages: 1 }, mentions: [{ blocks: 1 }] },
		model: [{ role: "user", content: [text("sender"), text("chat digest"), ...parts, text("mention expansion")] }],
	} as unknown as EntryRecord;
}

function history(records: EntryRecord[]) {
	const queries: (number | undefined)[] = [];
	const entries: Conversation["entries"] = async (query, limit, cursor) => {
		assert.equal(query.order, "descending");
		const offset = cursor === undefined ? 0 : Number(cursor.offset);
		queries.push(cursor === undefined ? undefined : offset);
		const next = offset + limit;
		return {
			items: records.slice(offset, next),
			next: next < records.length ? { offset: next } : undefined,
		};
	};
	return { queries, entries };
}

test("first message is the oldest input's own text, and names a session as Pi Roam does", async () => {
	const input = (kind: string, said: string) =>
		({
			kind: INPUT_ENTRY,
			data: { author: { kind }, mentions: [{ blocks: 1 }] },
			model: [{ role: "user", timestamp: 7, content: [text("sender"), text(said), text("mention expansion")] }],
		}) as unknown as EntryRecord;
	const read = (...records: EntryRecord[]) =>
		firstMessage({ entries: async () => ({ items: records, next: undefined }) }, BACKGROUND_CONTEXT);
	assert.equal(await read(), undefined);
	assert.deepEqual(await read(input("person", "Fix the login"), input("person", "Again")), {
		person: true,
		at: 7,
		said: "Fix the login",
	});
	assert.equal((await read(input("agent", "Hello")))?.person, false);
	assert.equal(firstMessageName("  Fix\n\tthe login "), "Fix the login");
	assert.equal(firstMessageName(`${"X".repeat(99)}🪴 rest`), "X".repeat(99));
});

const context = (records: EntryRecord[], window = 128_000) =>
	titleContext(history(records), BACKGROUND_CONTEXT, window);

test("transcript excludes metadata, mention expansions, thinking, attachments and tool results", async () => {
	const answer = {
		kind: AssistantEntry.kind,
		model: [
			{
				role: "assistant",
				stopReason: "stop",
				content: [{ type: "thinking", thinking: "private thoughts" }, text("I will check the nightly job.")],
			},
		],
	} as unknown as EntryRecord;
	const tool = {
		kind: "pi.tool-result",
		model: [{ role: "toolResult", content: [text("tool result")] }],
	} as unknown as EntryRecord;
	const input = user(text("Why did the nightly job fail?"), {
		type: "image",
		data: "fixture-image",
		mimeType: "image/png",
	} as unknown as ReturnType<typeof text>);
	assert.equal(
		await context([tool, answer, input]),
		"User: Why did the nightly job fail?\nAssistant: I will check the nightly job.",
	);
	assert.equal(await context([answer, tool]), "");
});

test("title context includes the original goal and every turn across multiple pages when they fit", async () => {
	const turns = Array.from({ length: 225 }, (_, i) => `Follow-up ${i + 1}`);
	const goal = `Investigate intermittent failures in the nightly import. ${"More detail. ".repeat(100).trim()}`;
	const records = history([goal, ...turns].reverse().map((line) => user(text(line))));
	const transcript = await titleContext(records, BACKGROUND_CONTEXT, 128_000);
	assert.deepEqual(records.queries, [undefined, 100, 200]);
	assert.equal(transcript, [goal, ...turns].map((line) => `User: ${line}`).join("\n"));
});

test("oversized context is shortened across the timeline within the selected model's budget", async () => {
	const turns = Array.from({ length: 120 }, (_, i) => `Turn ${i}: ${"🪴".repeat(2200)}`);
	const transcript = await context(
		turns.reverse().map((line) => user(text(line))),
		4096,
	);
	assert.ok(transcript.length <= 1024);
	assert.match(transcript, /^User: Turn 0: /);
	assert.match(transcript, /\nUser: Turn 56: /);
	assert.match(transcript, /\nUser: Turn 119: [^\n]+$/);
	assert.doesNotMatch(transcript, /[\uD800-\uDFFF]/u); // No unpaired surrogates after clipping.
});

test("title is a single safe name with no dangling surrogate at the limit", () => {
	assert.equal(cleanTitle("  # Title: “Nightly Import Failures”\nDetails"), "Nightly Import Failures");
	assert.equal(cleanTitle("Problem\u0000solving"), "Problem solving");
	assert.equal(cleanTitle('""'), "");
	assert.equal(cleanTitle(`${"X".repeat(99)}🪴 rest`), "X".repeat(99));
});

test("one-shot request sends no tools and rejects provider failure or echoed credentials", async () => {
	const faux = fauxProvider();
	const model = faux.provider.getModels()[0]!;
	const auth = { auth: { apiKey: "private-test-key" } };
	const signal = new AbortController().signal;
	faux.setResponses([
		(context, options) => {
			assert.deepEqual(
				context.messages.map(({ role }) => role),
				["system", "user"],
			);
			assert.equal(context.messages[1]?.content, "User: Compare two basil varieties");
			assert.equal(options?.cacheRetention, "none");
			assert.equal(options?.signal, signal);
			return fauxAssistantMessage('"Comparing Basil Varieties"');
		},
		fauxAssistantMessage("private-test-key"),
		fauxAssistantMessage("partial result", { stopReason: "length" }),
	]);
	const run = () =>
		requestTitle(faux.provider, model, faux.provider.id, auth, "User: Compare two basil varieties", signal);
	assert.equal(await run(), "Comparing Basil Varieties");
	assert.equal(await run(), "");
	assert.equal(await run(), "");
});

test("two requests share a route only with the same address, key, headers and environment", () => {
	const model = { ...fauxProvider().provider.getModels()[0]!, baseUrl: "http://127.0.0.1/v1" };
	const route = (auth: object, headers?: Record<string, string>) =>
		requestRoute({ ...model, headers } as typeof model, { auth } as Parameters<typeof requestRoute>[1]);
	assert.equal(route({ headers: { "X-A": "1", b: "2" } }), route({ headers: { b: "2", "x-a": "1" } }));
	assert.notEqual(route({}), route({ baseUrl: "http://127.0.0.2/v1" }));
	assert.notEqual(route({}), route({ headers: { "x-route": "other" } }));
	assert.notEqual(route({}), route({}, { "x-route": "other" }));
	assert.notEqual(route({ apiKey: "a" }), route({ apiKey: "b" }));
});
