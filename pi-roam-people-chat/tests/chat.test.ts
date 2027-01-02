// Who reads and writes the chat, that the server can't read it, and that the agent gets only what someone sent it.

import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx, isChordError, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type PagePerson, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import type { Epoch, KeyId, MessageId } from "../src/contract.ts";
import {
	chatKeys,
	grant,
	grantsFor,
	messageKey,
	newEpoch,
	newIdentity,
	open,
	openGrant,
	seal,
	unlock,
} from "../src/sealing.ts";
import { sharedText } from "../src/shared-text.ts";
import { Store } from "../src/store.ts";
import {
	asCaller,
	ask,
	conversation,
	entries,
	idle,
	keyOf,
	keysOf,
	letIn,
	newestKey,
	notes,
	PASSWORD,
	read,
	say,
	serverWorld,
	setUp,
	start,
	startOver,
	texts,
} from "./world.ts";

let w: Awaited<ReturnType<typeof serverWorld>>;
before(async () => {
	w = await serverWorld();
});
after(() => w?.server.close(ctx));

const refused = (error: unknown) => isChordError(error, "forbidden");
const invalid = (error: unknown) => isChordError(error, "invalid");

it("starts once, also when two people start it at the same time", async () => {
	const { server, people } = w;
	const { session, ada, ben } = people;
	await Promise.all([setUp(server, session, ada), setUp(server, session, ben)]);
	const tries = await Promise.allSettled([start(server, session, ada), start(server, session, ben)]);
	assert.deepEqual(tries.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
	assert.ok(tries.some((each) => each.status === "rejected" && invalid(each.reason)));
	const epochs = await asCaller(server, session, ada, (chat, own) => until(chat.epochs!, () => true, own));
	assert.equal(epochs.length, 1);
	const over = () =>
		asCaller(server, session, ada, (chat, own) => chat.startOver!({ epoch: epochs[0]!.epoch, older: true }, own));
	// Not while someone can read it.
	await assert.rejects(over(), invalid);
	assert.equal((await entries(server, session, ada)).length, 1);
	await startOver(server, session, ada, ben);
	assert.deepEqual(await entries(server, session, ada), []);
	await start(server, session, ada);
});

it("lets everyone in with their own key pair, and shows them every message", async () => {
	const { server, people } = w;
	const { session, ada, ben, vic } = people;
	await say(server, session, ada, "zebra plan, line one\nline two");
	assert.deepEqual(await texts(server, session, ben), ["?"]);
	await letIn(server, session, ada);
	await say(server, session, ben, "giraffe reply");
	// Someone who only reads chooses a password later, and is let in by any of the others.
	await setUp(server, session, vic, "a password of Vic's");
	await letIn(server, session, ben);
	for (const reader of [ada, ben, vic]) {
		assert.deepEqual(await texts(server, session, reader), ["zebra plan, line one\nline two", "giraffe reply"]);
	}
	assert.deepEqual(
		(await read(server, session, vic)).map(({ name }) => name),
		["Ada", "Ben"],
	);
	assert.deepEqual(await notes(server, session, vic), ["Ada started", "Ben joined", "Vic joined"]);
});

it("hands a key to nobody without access, to no other key pair, and once", async () => {
	const { server, people } = w;
	const { session, ada, vic, out } = people;
	const { epoch, key } = await newestKey(server, session, ada);
	const { identity } = await newIdentity(PASSWORD, out.person);
	const give = (person: typeof out.person, { id, publicKey }: typeof identity) =>
		asCaller(server, session, ada, async (chat, own) => {
			const reader = { person, name: "", identity: id, publicKey, has: false, older: false };
			await chat.give!({ epoch, grants: await grantsFor(key!, epoch, [reader], session) }, own);
		});
	const before = await entries(server, session, ada);
	await give(out.person, identity);
	await give(vic.person, identity);
	assert.deepEqual(await entries(server, session, ada), before);
	assert.equal((await keysOf(server, session, vic)).size, 1);
	// A public key put in another's place in the database doesn't belong to its id.
	const mixed = {
		person: vic.person,
		name: "",
		identity: identity.id,
		publicKey: identity.publicKey,
		has: false,
		older: false,
	};
	const other = (await newIdentity(PASSWORD, out.person)).identity;
	assert.deepEqual(await grantsFor(key!, epoch, [{ ...mixed, publicKey: other.publicKey }], session), []);
	await assert.rejects(
		asCaller(server, session, ada, (chat, own) =>
			chat.setUp!({ identity: { ...identity, publicKey: other.publicKey }, replaces: "" }, own),
		),
		invalid,
	);
});

it("shows a new message to someone who has the chat open", async () => {
	const { server, people } = w;
	await asCaller(server, people.session, people.vic, async (chat, own) => {
		await until(chat.list!, ({ rows }) => rows.length === 5, own);
		await say(server, people.session, people.ben, "ostrich live");
		await until(chat.list!, ({ rows }) => rows.length === 6, own);
	});
});

it("gives a viewer no writing, and nothing to anyone outside or to an agent", async () => {
	const { server, people } = w;
	await asCaller(server, people.session, people.vic, async (chat, own) => {
		await until(chat.list!, () => true, own);
		assert.deepEqual(
			[chat.start, chat.renew, chat.say, chat.share, chat.startOver],
			[undefined, undefined, undefined, undefined, undefined],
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

it("leaves no message, password or readable key in any file of the server", async () => {
	const { server, people } = w;
	const files = await readdir(server.dataDir, { recursive: true, withFileTypes: true });
	const contents = await Promise.all(
		files.filter((file) => file.isFile()).map((file) => readFile(join(file.parentPath, file.name))),
	);
	const holds = (text: string) => contents.some((content) => content.includes(text));
	// The files are the right ones: the session's name is in them, and so is a sealed message.
	assert.ok(holds("Nightly import"));
	assert.ok(holds((await read(server, people.session, people.ada))[0]!.box.data));
	const { key } = await newestKey(server, people.session, people.ada);
	for (const secret of ["zebra", "giraffe", "ostrich", PASSWORD, key!]) assert.ok(!holds(secret), secret);
});

it("sends the agent the picked messages alone, once, and marks them", async () => {
	const { server, people } = w;
	const [zebra, giraffe] = await read(server, people.session, people.ben);
	const share = async (key: string, requestId: string) =>
		asCaller(server, people.session, people.ben, (chat, own) =>
			chat.share!({ messages: [{ message: giraffe!.message, key }], note: "Check this.", requestId }, own),
		);
	// One message's key opens no other.
	await assert.rejects(share(await keyOf(server, people.session, people.ben, zebra!), "zero"), invalid);
	const key = await keyOf(server, people.session, people.ben, giraffe!);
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
	// Whoever sends it after Ben is named beside him, and once.
	for (const requestId of ["ada one", "ada two"])
		await asCaller(server, people.session, people.ada, (chat, own) =>
			chat.share!({ messages: [{ message: giraffe!.message, key }], note: "And this.", requestId }, own),
		);
	await idle(server, people.session);
	assert.deepEqual(
		(await read(server, people.session, people.vic)).map(({ sharedBy }) => sharedBy),
		["", "Ben, Ada", ""],
	);
	// Neither a message that isn't there nor a note of the server's.
	const [note] = await entries(server, people.session, people.ada);
	for (const message of ["missing" as MessageId, note!.message])
		await assert.rejects(
			asCaller(server, people.session, people.ben, (chat, own) =>
				chat.share!({ messages: [{ message, key }], note: "", requestId: "two" }, own),
			),
			invalid,
		);
});

it("gives the chat a new key when someone loses access, which opens what was written before", async () => {
	const { server, people } = w;
	const { session, ada, ben, vic } = people;
	const store = await thingsStore(server.host, ctx);
	const workspace = session as string as typeof people.project;
	const before = await newestKey(server, session, ada);
	const next = await newEpoch(session, before.key);
	const renew = (grants: Parameters<typeof grantsFor>[2]) =>
		asCaller(server, session, ada, async (chat, own) =>
			chat.renew!(
				{
					from: before.epoch,
					epoch: next.epoch,
					grants: await grantsFor(next.key, next.epoch.epoch, grants, session),
				},
				own,
			),
		);
	const readers = () =>
		asCaller(server, session, ada, (chat, own) => until(chat.readers!, (all) => all.length > 0, own));
	// Not while everyone who has the key may read.
	await renew(
		await asCaller(server, session, ada, (chat, own) => until(chat.readers!, (all) => all.length === 3, own)),
	);
	assert.equal((await newestKey(server, session, ada)).epoch, before.epoch);

	const sent = await seal(before.key!, "ibis before", { session, writer: ada.person });
	const put = () => asCaller(server, session, ada, (chat, own) => chat.say!({ epoch: before.epoch, box: sent }, own));
	await Promise.all([put(), put()]);
	const old = await keysOf(server, session, vic);
	await store.unsetRole({ workspace, party: { kind: "person", person: vic.person } }, ctx);
	await asCaller(server, session, ada, (chat, own) => until(chat.stale!, (stale) => stale, own));
	const left = await readers();
	assert.deepEqual(left.map(({ name }) => name).sort(), ["Ada", "Ben"]);
	await renew(left);
	await asCaller(server, session, ada, (chat, own) => until(chat.stale!, (stale) => !stale, own));
	const after = await newestKey(server, session, ada);
	assert.equal(after.epoch, next.epoch.epoch);
	assert.ok(!old.has(after.epoch));
	await say(server, session, ben, "heron after");
	assert.equal((await notes(server, session, ada)).at(-1), "Vic left");
	// Sent again for want of an answer, a message is there once, also under the key it was sealed with.
	await put();
	assert.equal((await texts(server, session, ada)).filter((text) => text === "ibis before").length, 1);
	// A page still on the old key is refused, not heard in the clear of the one who left.
	const box = await seal(before.key!, "late", { session, writer: ada.person });
	await assert.rejects(
		asCaller(server, session, ada, (chat, own) => chat.say!({ epoch: before.epoch, box }, own)),
		invalid,
	);

	const by = { kind: "manual" } as const;
	const party = { kind: "person", person: vic.person } as const;
	await store.setRole({ workspace, party, role: "viewer", source: by, by }, ctx);
	assert.equal((await keysOf(server, session, vic)).size, 0);
	await letIn(server, session, ben);
	assert.deepEqual(await texts(server, session, vic), await texts(server, session, ada));
	assert.ok(!(await texts(server, session, vic)).includes("?"));
	assert.equal((await notes(server, session, ada)).at(-1), "Vic again");
});

it("lets someone who forgot their password in again, with a new key pair", async () => {
	const { server, people } = w;
	const { session, ada, ben } = people;
	const old = await keysOf(server, session, ben);
	assert.ok(old.size > 1);
	await setUp(server, session, ben, "another password");
	assert.equal((await keysOf(server, session, ben)).size, 0);
	await letIn(server, session, ada);
	assert.deepEqual(await texts(server, session, ben), await texts(server, session, ada));
	assert.equal((await notes(server, session, ada)).at(-1), "Ben again");
	// A key that doesn't open the chat is given back, and handed over anew.
	const { epoch } = await newestKey(server, session, ben);
	const given = () =>
		asCaller(server, session, ben, async (chat, own) => (await until(chat.grants!, () => true, own))[0]!.box.from);
	const discard = (from: string) => asCaller(server, session, ben, (chat, own) => chat.discard!({ epoch, from }, own));
	const bad = await given();
	await discard(bad);
	assert.equal((await keysOf(server, session, ben)).size, 0);
	// Without the key they hand none to anybody, themselves included.
	const [self] = await asCaller(server, session, ben, async (chat, own) =>
		(await until(chat.readers!, () => true, own)).filter(({ person }) => person === ben.person),
	);
	const made = await grantsFor((await newEpoch(session)).key, epoch, [self!], session);
	assert.equal(made.length, 1);
	await asCaller(server, session, ben, (chat, own) => chat.give!({ epoch, grants: made }, own));
	const none = await asCaller(server, session, ben, (chat, own) => until(chat.grants!, () => true, own));
	assert.ok(none.every((each) => each.epoch !== epoch));
	await letIn(server, session, ada);
	// Another page that had the bad one still gives back that one alone.
	await discard(bad);
	assert.ok((await keysOf(server, session, ben)).size > 1);
	// From another page, which doesn't know of the new key pair.
	const late = await newIdentity(PASSWORD, ben.person);
	await assert.rejects(
		asCaller(server, session, ben, (chat, own) => chat.setUp!({ identity: late.identity, replaces: "" }, own)),
		invalid,
	);
});

it("takes a new key also when the one who lost access gave up their key pair before", async () => {
	const { server, people } = w;
	const { session, ada, vic } = people;
	const store = await thingsStore(server.host, ctx);
	const workspace = session as string as typeof people.project;
	const before = await newestKey(server, session, ada);
	await setUp(server, session, vic);
	await asCaller(server, session, vic, (chat, own) => until(chat.grants!, (grants) => grants.length === 0, own));
	await store.unsetRole({ workspace, party: { kind: "person", person: vic.person } }, ctx);
	await asCaller(server, session, ada, (chat, own) => until(chat.stale!, (stale) => stale, own));

	const next = await newEpoch(session, before.key);
	const renew = async () => {
		const readers = await asCaller(server, session, ada, (chat, own) => until(chat.readers!, () => true, own));
		return {
			from: before.epoch,
			epoch: next.epoch,
			grants: await grantsFor(next.key, next.epoch.epoch, readers, session),
		};
	};
	// Made before its maker took another key pair: nobody could open it.
	const prepared = await renew();
	await setUp(server, session, ada);
	await letIn(server, session, people.ben);
	await asCaller(server, session, ada, (chat, own) => chat.renew!(prepared, own));
	assert.equal((await newestKey(server, session, ada)).epoch, before.epoch);
	const both = await renew();
	await Promise.all([1, 2].map(() => asCaller(server, session, ada, (chat, own) => chat.renew!(both, own))));
	assert.equal((await newestKey(server, session, ada)).epoch, next.epoch.epoch);
	assert.equal((await notes(server, session, ada)).filter((note) => note === "Vic left").length, 2);
	assert.ok(!(await texts(server, session, ada)).includes("?"));
});

/** Another session of the same people, all of them let in. */
async function another() {
	const { server, people } = w;
	const store = await thingsStore(server.host, ctx);
	const by = { kind: "manual" } as const;
	const input = { model: null, location: null };
	const workspace = await store.makeWorkspace(
		{ kind: SessionWorkspace.name, workspace: people.project, name: "Another", input, by },
		ctx,
	);
	const session = workspace as string as SessionId;
	const party = (who: PagePerson) => ({ kind: "person", person: who.person }) as const;
	const role = (who: PagePerson, rung: "editor" | "participant") =>
		store.setRole({ workspace, party: party(who), role: rung, source: by, by }, ctx);
	const leave = (who: PagePerson) => store.unsetRole({ workspace, party: party(who) }, ctx);
	await role(people.ada, "editor");
	await role(people.ben, "participant");
	await role(people.vic, "participant");
	await start(server, session, people.ada);
	await letIn(server, session, people.ada, 2);
	return { ...people, server, session, role, leave };
}

it("deletes no chat that someone can read once their access is back, or older messages unasked", async () => {
	const { server, session, ada, ben, vic, role, leave } = await another();
	await say(server, session, ada, "older");
	const over = (older: boolean) =>
		asCaller(server, session, ada, async (chat, own) => {
			const [newest] = await until(chat.epochs!, () => true, own);
			await chat.startOver!({ epoch: newest!.epoch, older }, own);
		});
	// Ben alone can read it, and his access is gone for a moment.
	await setUp(server, session, ada);
	await setUp(server, session, vic);
	await leave(ben);
	const tried = assert.rejects(over(true), invalid);
	await new Promise((done) => setTimeout(done, 500));
	await role(ben, "participant");
	await tried;
	assert.deepEqual(await texts(server, session, ben), ["older"]);

	// A new key made without Ben, whose maker then forgets it: he still has the one before.
	await letIn(server, session, ben, 2);
	const before = await newestKey(server, session, ada);
	const next = await newEpoch(session, before.key);
	const readers = await asCaller(server, session, ada, (chat, own) => until(chat.readers!, () => true, own));
	const mine = readers.filter(({ person }) => person === ada.person);
	const grants = await grantsFor(next.key, next.epoch.epoch, mine, session);
	await leave(vic);
	const renew = (epoch: Epoch) =>
		asCaller(server, session, ada, (chat, own) => chat.renew!({ from: before.epoch, epoch, grants }, own));
	// Never under the name of a key there is.
	await assert.rejects(renew({ ...next.epoch, epoch: before.epoch }), invalid);
	await renew(next.epoch);
	await setUp(server, session, ada);
	assert.deepEqual(await texts(server, session, ben), ["older"]);
	const has = (each: { readonly older: boolean }) => each.older;
	const [left] = await asCaller(server, session, ada, (chat, own) =>
		until(chat.readers!, (all) => all.some(has), own),
	);
	assert.deepEqual([left!.has, readers.length], [false, 3]);
	await assert.rejects(over(false), invalid);
	assert.deepEqual(await texts(server, session, ben), ["older"]);
	await over(true);
	assert.deepEqual(await entries(server, session, ben), []);
});

it("still hands out the newest key after a thousand of them", async () => {
	const { server, session, ada, ben } = await another();
	await server.host.root(async (own) => {
		const inner = await own.get(Store, {});
		const one = async (person: typeof ada.person) =>
			(await inner.mine.ofPerson.page({ person }, 1, own)).items[0]!.id;
		const [mine, his] = [await one(ada.person), await one(ben.person)];
		const box = { from: "x", data: "x" };
		const sealed = { nonce: "x", data: "x" };
		let from = (await inner.epochs.ofSession.page({ session }, 1, own)).items[0]!.epoch;
		// Names that sort against their order.
		for (let count = 0; count < 1005; count++) {
			const epoch = String(9999 - count) as KeyId;
			const next = { epoch, check: sealed, previous: sealed };
			const grants = [{ person: ada.person, identity: mine, box }];
			await inner.renew({ session, by: ada.person, from, epoch: next, grants, gone: [ben.person] }, own);
			const again = [{ person: ben.person, identity: his, box }];
			await inner.give({ session, by: ada.person, epoch, grants: again }, own);
			from = epoch;
		}
	}, ctx);
	await asCaller(server, session, ada, async (chat, own) => {
		const [newest] = await until(chat.epochs!, () => true, own);
		const grants = await until(chat.grants!, () => true, own);
		assert.equal(newest!.epoch, "8995");
		assert.equal(grants[0]!.epoch, newest!.epoch);
	});
});

it("opens a key pair with its password alone, and a grant for its one reader and chat alone", async () => {
	const { identity, privateKey } = await newIdentity("pässword of mine", "ada");
	// The same letters typed on another system.
	assert.ok(await unlock("pässword of mine".normalize("NFD"), identity, "ada"));
	assert.equal(await unlock("password of mine", identity, "ada"), undefined);
	assert.equal(await unlock("pässword of mine", identity, "ben"), undefined);
	const other = await newIdentity("pässword of mine", "ben");
	const { key, epoch } = await newEpoch("s1");
	const binding = { session: "s1", epoch: epoch.epoch, person: "ada", identity: identity.id };
	const box = await grant(key, identity.publicKey, binding);
	assert.equal(await openGrant(privateKey, box, binding), key);
	await assert.rejects(openGrant(other.privateKey, box, binding));
	await assert.rejects(openGrant(privateKey, box, { ...binding, session: "s2" }));
	await assert.rejects(openGrant(privateKey, box, { ...binding, epoch: "e2" }));
	// A key that isn't the chat's is no key of it.
	const wrong = await grant((await newEpoch("s1")).key, identity.publicKey, binding);
	const mine = { session: "s1", person: "ada" };
	assert.equal(
		(await chatKeys(privateKey, [epoch], [{ ...binding, epoch: epoch.epoch, identity: identity.id, box }], mine))
			.size,
		1,
	);
	assert.equal(
		(await chatKeys(privateKey, [epoch], [{ epoch: epoch.epoch, identity: identity.id, box: wrong }], mine)).size,
		0,
	);
});

it("opens what it can when a stored key is broken", async () => {
	const { identity, privateKey } = await newIdentity(PASSWORD, "ada");
	const first = await newEpoch("s1");
	const second = await newEpoch("s1", first.key);
	const mine = { session: "s1", person: "ada" };
	const given = async ({ key, epoch: { epoch } }: typeof first) => ({
		epoch,
		identity: identity.id,
		box: await grant(key, identity.publicKey, { ...mine, epoch, identity: identity.id }),
	});
	const grants = [await given(second), await given(first)];
	const broken = { nonce: "not base64!", data: "?" };
	const keys = (epochs: readonly Epoch[], all = grants) => chatKeys(privateKey, epochs, all, mine);
	// The first key is held by the second, or was given by itself.
	assert.equal((await keys([second.epoch, first.epoch], grants.slice(0, 1))).size, 2);
	assert.equal((await keys([{ ...second.epoch, previous: broken }, first.epoch])).size, 2);
	assert.deepEqual([...(await keys([{ ...second.epoch, check: broken }, first.epoch])).keys()], [first.epoch.epoch]);
});

it("opens no message moved or put under another name", async () => {
	const { key } = await newEpoch("s1");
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
	// Her new key pair in the other sessions is her key pair here.
	await letIn(server, people.session, people.ben);
	for (let count = 0; count < 55; count++) await say(server, people.session, people.ada, `more ${count}`);
	await asCaller(server, people.session, people.ben, async (chat, own) => {
		// Followed from the start: a list nobody follows starts at its first page again.
		const more = until(chat.list!, ({ rows }) => rows.length > 50, own);
		const first = await until(chat.list!, () => true, own);
		assert.deepEqual([first.rows.length, first.moreAfter], [50, true]);
		await chat.more!(own);
		assert.equal((await more).moreAfter, false);
	});
});

it("loses the chat with access, keeps it while archived and deletes it with the session", async () => {
	const { server, people } = w;
	const store = await thingsStore(server.host, ctx);
	const workspace = people.session as string as typeof people.project;
	const kept = () =>
		w.server.host.root(async (own) => {
			const { messages, epochs, grants } = await own.get(Store, {});
			const args = { session: people.session };
			return [
				(await messages.ofSession.page(args, 1000, own)).items.length,
				(await epochs.ofSession.page(args, 1000, own)).items.length,
				(await grants.ofPerson.page({ ...args, person: people.ada.person }, 1000, own)).items.length,
			];
		}, ctx);
	const sweep = () => server.host.root(async (own) => (await own.get(Store, {})).sweep(own), ctx);
	const before = await kept();
	assert.ok(before.every((count) => count > 1));
	await store.unsetRole({ workspace, party: { kind: "person", person: people.ben.person } }, ctx);
	await assert.rejects(read(server, people.session, people.ben), refused);
	await store.setArchived({ parent: people.project, workspace, archived: true }, ctx);
	await assert.rejects(read(server, people.session, people.ada), refused);
	await sweep();
	assert.deepEqual(await kept(), before);
	await store.removeWorkspace({ workspace }, ctx);
	assert.deepEqual(server.errors, []);
	// Nobody asks for the sweep: it runs when the server starts.
	w = { ...w, server: await server.restart(ctx) };
	while ((await kept()).join() !== "0,0,0") await new Promise((done) => setTimeout(done, 50));
	assert.deepEqual(w.server.errors, []);
});
