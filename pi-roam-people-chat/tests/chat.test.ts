// Who reads and writes the chat, that the server can't read it, and that the agent gets only what someone sent it.

import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx, isChordError, until } from "@earendil-works/pi-roam/v1";
import { thingsStore } from "@earendil-works/pi-roam/v1/testing";
import type { MessageId } from "../src/contract.ts";
import { messageKey, newLock, open, seal, unlock } from "../src/sealing.ts";
import { sharedText } from "../src/shared-text.ts";
import { Store } from "../src/store.ts";
import { asCaller, ask, conversation, idle, keyOf, PASSWORD, read, say, serverWorld, start, textOf } from "./world.ts";

let w: Awaited<ReturnType<typeof serverWorld>>;
before(async () => {
	w = await serverWorld();
});
after(() => w?.server.close(ctx));

const refused = (error: unknown) => isChordError(error, "forbidden");
const invalid = (error: unknown) => isChordError(error, "invalid");

it("starts once, also when two people choose a password at the same time", async () => {
	const { server, people } = w;
	const tries = await Promise.allSettled([
		start(server, people.session, people.ada, "the first password"),
		start(server, people.session, people.ben, "another password"),
	]);
	assert.deepEqual(tries.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
	assert.ok(tries.some((each) => each.status === "rejected" && invalid(each.reason)));
	const salt = await asCaller(server, people.session, people.ada, async (chat, own) => {
		return (await until(chat.lock!, (lock) => lock !== null, own))!.salt;
	});
	const won = tries.find((each) => each.status === "fulfilled")!;
	assert.equal(won.value.lock.salt, salt);
	await asCaller(server, people.session, people.ada, (chat, own) => chat.startOver!({ salt }, own));
	await start(server, people.session, people.ada);
});

it("shows a message to everyone in the session, under its writer's name", async () => {
	const { server, people } = w;
	await say(server, people.session, people.ada, "zebra plan, line one\nline two");
	await say(server, people.session, people.ben, "giraffe reply");
	for (const reader of [people.ada, people.ben, people.vic]) {
		const rows = await read(server, people.session, reader);
		assert.deepEqual(await Promise.all(rows.map(async (row) => [row.name, await textOf(people.session, row)])), [
			["Ada", "zebra plan, line one\nline two"],
			["Ben", "giraffe reply"],
		]);
	}
});

it("shows a new message to someone who has the chat open", async () => {
	const { server, people } = w;
	await asCaller(server, people.session, people.vic, async (chat, own) => {
		await until(chat.list!, ({ rows }) => rows.length === 2, own);
		await say(server, people.session, people.ben, "ostrich live");
		await until(chat.list!, ({ rows }) => rows.length === 3, own);
	});
});

it("gives a viewer no writing, and nothing to anyone outside or to an agent", async () => {
	const { server, people } = w;
	await asCaller(server, people.session, people.vic, async (chat, own) => {
		await until(chat.list!, () => true, own);
		assert.deepEqual(
			[chat.start, chat.say, chat.share, chat.startOver],
			[undefined, undefined, undefined, undefined],
		);
	});
	await asCaller(server, people.session, people.ben, async (chat, own) => {
		await until(chat.list!, () => true, own);
		assert.equal(chat.startOver, undefined);
	});
	await assert.rejects(read(server, people.session, people.out), refused);
	// The session's own worker is what its agent's tools call with.
	const worker = { kind: "worker", session: people.session } as const;
	await assert.rejects(
		asCaller(server, people.session, worker, async (chat, own) => until(chat.list!, () => true, own)),
		refused,
	);
});

it("keeps the chat from the agent, also when someone writes to it", async () => {
	const { server, people } = w;
	await ask(server, people.session, people.ada, "Why does the import lose rows?");
	const said = await conversation(server, people.session);
	assert.match(said, /Why does the import lose rows/);
	assert.doesNotMatch(said, /zebra|giraffe|ostrich/);
});

it("leaves neither a message nor the password in any file of the server", async () => {
	const { server, people } = w;
	const files = await readdir(server.dataDir, { recursive: true, withFileTypes: true });
	const contents = await Promise.all(
		files.filter((file) => file.isFile()).map((file) => readFile(join(file.parentPath, file.name))),
	);
	const holds = (text: string) => contents.some((content) => content.includes(text));
	// The files are the right ones: the session's name is in them, and so is a sealed message.
	assert.ok(holds("Nightly import"));
	assert.ok(holds((await read(server, people.session, people.ada))[0]!.box.data));
	for (const secret of ["zebra", "giraffe", "ostrich", PASSWORD]) assert.ok(!holds(secret), secret);
});

it("sends the agent the picked messages alone, once, and marks them", async () => {
	const { server, people } = w;
	const [zebra, giraffe] = await read(server, people.session, people.ben);
	const share = async (key: string, requestId: string) =>
		asCaller(server, people.session, people.ben, (chat, own) =>
			chat.share!({ messages: [{ message: giraffe!.message, key }], note: "Check this.", requestId }, own),
		);
	// One message's key opens no other.
	await assert.rejects(share(await keyOf(people.session, zebra!), "zero"), invalid);
	const key = await keyOf(people.session, giraffe!);
	await share(key, "one");
	await idle(server, people.session);
	const said = await conversation(server, people.session);
	assert.match(said, /Check this\..*giraffe reply/);
	await share(key, "one");
	await idle(server, people.session);
	assert.equal(await conversation(server, people.session), said);
	assert.doesNotMatch(said, /zebra|ostrich/);
	assert.deepEqual(
		(await read(server, people.session, people.ada)).map(({ sharedBy }) => sharedBy),
		["", "Ben", ""],
	);
	await assert.rejects(
		asCaller(server, people.session, people.ben, (chat, own) =>
			chat.share!({ messages: [{ message: "missing" as MessageId, key }], note: "", requestId: "two" }, own),
		),
		invalid,
	);
});

it("opens with the right password alone, and no message moved or put under another name", async () => {
	const { key, lock } = await newLock("pässword of ours", "s1");
	// The same letters typed on another system.
	assert.equal(await unlock("pässword of ours".normalize("NFD"), lock, "s1"), key);
	assert.equal(await unlock("password of ours", lock, "s1"), undefined);
	assert.equal(await unlock("pässword of ours", lock, "s2"), undefined);
	const box = await seal(key, "hello", { session: "s1", writer: "ada" });
	const from = async (session: string, writer: string) =>
		open(await messageKey(key, box.nonce, { session, writer }), box);
	assert.equal(await from("s1", "ada"), "hello");
	await assert.rejects(from("s1", "ben"));
	await assert.rejects(from("s2", "ada"));
	const again = await seal(key, "hello", { session: "s1", writer: "ada" });
	assert.notEqual(again.data, box.data);
});

it("quotes every line, so a message can't pass for the sender's words", () => {
	assert.equal(
		sharedText([{ name: "Ben\nx", text: "one\n\ntwo\rthree" }], " Do it. "),
		"Do it.\n\nFrom the chat between the people in this session:\n\n> **Ben x:**\n> one\n>\n> two\n> three",
	);
});

it("shows the older messages a page at a time", async () => {
	const { server, people } = w;
	for (let count = 0; count < 55; count++) await say(server, people.session, people.ada, `more ${count}`);
	await asCaller(server, people.session, people.ben, async (chat, own) => {
		// Followed from the start: a list nobody follows starts at its first page again.
		const more = until(chat.list!, ({ rows }) => rows.length > 50, own);
		const first = await until(chat.list!, () => true, own);
		assert.deepEqual([first.rows.length, first.moreAfter], [50, true]);
		await chat.more!(own);
		const all = await more;
		assert.deepEqual([all.rows.length, all.moreAfter], [58, false]);
	});
});

it("loses the chat with access, keeps it while archived and deletes it with the session", async () => {
	const { server, people } = w;
	const store = await thingsStore(server.host, ctx);
	const workspace = people.session as string as typeof people.project;
	const kept = () =>
		w.server.host.root(async (own) => {
			const { messages, locks } = await own.get(Store, {});
			const args = { session: people.session };
			return [
				(await messages.ofSession.page(args, 1000, own)).items.length,
				(await locks.ofSession.page(args, 1000, own)).items.length,
			];
		}, ctx);
	const sweep = () => server.host.root(async (own) => (await own.get(Store, {})).sweep(own), ctx);
	await store.unsetRole({ workspace, party: { kind: "person", person: people.ben.person } }, ctx);
	await assert.rejects(read(server, people.session, people.ben), refused);
	await store.setArchived({ parent: people.project, workspace, archived: true }, ctx);
	await assert.rejects(read(server, people.session, people.ada), refused);
	await sweep();
	assert.deepEqual(await kept(), [58, 1]);
	await store.removeWorkspace({ workspace }, ctx);
	assert.deepEqual(server.errors, []);
	// Nobody asks for the sweep: it runs when the server starts.
	w = { ...w, server: await server.restart(ctx) };
	while ((await kept()).join() !== "0,0") await new Promise((done) => setTimeout(done, 50));
	assert.deepEqual(w.server.errors, []);
});
