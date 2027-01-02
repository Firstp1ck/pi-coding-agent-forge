// The messages, one row each, people's key pairs, each chat's keys, and to whom those were given. The store checks no
// caller: `PeopleChat` does. It deletes the rows of a session that was deleted, at the server's start and then hourly;
// an archived session keeps its own.

import { setTimeout } from "node:timers/promises";
import {
	and,
	arr,
	bool,
	contribute,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	gt,
	inArray,
	int,
	invalid,
	json,
	method,
	nul,
	obj,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	str,
	union,
	uuidv7,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { Box, type EntryKind, Epoch, Grant, Identity, KeyId, Message, MessageId, Sealed } from "./contract.ts";
import { messages } from "./messages.ts";
import { peopleChatPlugin } from "./plugin.ts";

const SWEEP_MS = 60 * 60_000;
/** The most people ever given one key that are looked at. */
export const HOLDERS_MAX = 5000;
/** How many of a person's newest rows are looked through for a message sent again. */
const AGAIN_MAX = 20;
const NO_BOX = { nonce: "", data: "" };

const Who = obj({ person: PersonId, name: str() });

export const Store = peopleChatPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		messages: queries(Message, { ofSession: obj({ session: SessionId }) }),
		identities: queries(obj({ person: PersonId, name: str(), id: KeyId, publicKey: str() }), { all: obj({}) }),
		mine: queries(Identity, { ofPerson: obj({ person: PersonId }) }),
		/** The newest first. */
		epochs: queries(Epoch, { ofSession: obj({ session: SessionId }) }),
		grants: queries(obj({ person: PersonId, epoch: KeyId, identity: KeyId, box: Sealed }), {
			ofEpoch: obj({ session: SessionId, epoch: str() }),
			ofPerson: obj({ session: SessionId, person: PersonId }),
			ofSession: obj({ session: SessionId }),
			one: obj({ session: SessionId, epoch: str(), person: PersonId }),
		}),
		/** A person's key pair in place of the one `replaces` names. */
		setUp: method(obj({ who: Who, identity: Identity, replaces: str() })),
		/** What is kept of people removed from the Pi, but for what they wrote. */
		forget: method(obj({ persons: arr(PersonId) })),
		start: method(obj({ session: SessionId, who: Who, epoch: Epoch, grant: Grant })),
		/** Only `by` someone who has the key. Leaves out whoever has it already, or has another key pair by now. */
		give: method(obj({ session: SessionId, by: PersonId, epoch: KeyId, grants: arr(Grant) })),
		discard: method(obj({ session: SessionId, person: PersonId, epoch: KeyId, from: str() })),
		/** Only `by` someone who has the key before, and gets this one. `gone`: the people without access. */
		renew: method(
			obj({
				session: SessionId,
				by: PersonId,
				from: KeyId,
				epoch: Epoch,
				grants: arr(Grant),
				gone: arr(PersonId),
			}),
		),
		/** Refused while anyone but `gone`, the people without access, has the key, or an older one unless `older`. */
		startOver: method(obj({ session: SessionId, epoch: KeyId, older: bool(), gone: arr(PersonId) })),
		/** Once for the same box, which a page sends again when it got no answer. */
		add: method(obj({ session: SessionId, who: Who, epoch: KeyId, box: Box })),
		/** The named messages of `session`, oldest first; refused when one is missing. */
		pick: method(obj({ session: SessionId, messages: arr(MessageId) }), arr(Message)),
		/** Adds `by` to the names of those who sent them to the agent. */
		markShared: method(obj({ session: SessionId, messages: arr(MessageId), by: str() })),
		/** Deletes the messages and keys of every session that no longer exists. */
		sweep: method(),
	},
});

const Entries = peopleChatPlugin.table("entries", {
	version: 1,
	columns: {
		session: SessionId,
		message: str<MessageId>(),
		kind: str<EntryKind>(),
		person: PersonId,
		name: str(),
		epoch: str<KeyId>(),
		box: json(obj({ nonce: str(), data: str() }), { version: 1 }),
		at: EpochMs,
		sharedBy: str(),
	},
	key: ["session", "message"],
	indexes: { by_person: ["session", "person", "message"] },
});

const Identities = peopleChatPlugin.table("identities", {
	version: 1,
	columns: { person: PersonId, name: str(), id: str<KeyId>(), publicKey: str(), salt: str(), sealed: str() },
	key: ["person"],
});

/** `turn`: 1 for a chat's first key, one more for each after it. */
const Epochs = peopleChatPlugin.table("epochs", {
	version: 1,
	columns: {
		session: SessionId,
		turn: int(),
		epoch: str<KeyId>(),
		check: json(Box, { version: 1 }),
		previous: json(union([Box, nul()]), { version: 1 }),
	},
	key: ["session", "turn"],
});

/**
 * Who was ever given which key: a row stays when its person takes another key pair or gives the key back (`identity`
 * `""` then), so the chat takes a new key once they lose access. They have the key while `identity` is theirs.
 */
const Grants = peopleChatPlugin.table("grants", {
	version: 1,
	columns: {
		session: SessionId,
		epoch: str<KeyId>(),
		person: PersonId,
		identity: str<KeyId>(),
		box: json(Sealed, { version: 1 }),
	},
	key: ["session", "epoch", "person"],
	indexes: { by_person: ["person", "session", "epoch"] },
});

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Store, (_params, self) => {
		const rows = self.table(Entries);
		const identities = self.table(Identities);
		const epochs = self.table(Epochs);
		const grants = self.table(Grants);
		const things = self.get(Things, {});
		type Tx = Parameters<Parameters<typeof self.tx>[0]>[0];

		const newestOf = (session: SessionId) =>
			query(Epochs)
				.where((c) => eq(c.session, session))
				.orderBy((c) => c.turn, "desc");
		const newest = async (tx: Tx, session: SessionId) =>
			(await tx.page(epochs, newestOf(session), 1)).items[0] as
				| { readonly epoch: KeyId; readonly turn: number }
				| undefined;
		const note = (tx: Tx, session: SessionId, kind: EntryKind, person: PersonId, name: string, epoch: KeyId) =>
			tx.put(rows, {
				session,
				message: uuidv7() as MessageId,
				kind,
				person,
				name,
				epoch,
				box: NO_BOX,
				at: epochNow(),
				sharedBy: "",
			});
		/** Keeps `given` for its person, unless they have this key or another key pair; answers their name. */
		const keep = async (tx: Tx, session: SessionId, epoch: KeyId, given: Grant): Promise<string | undefined> => {
			const { person, identity, box } = given;
			const owner = await tx.get(identities, { person });
			if (owner?.id !== identity) return undefined;
			if ((await tx.get(grants, { session, epoch, person }))?.identity === identity) return undefined;
			tx.put(grants, { session, epoch, person, identity, box });
			return owner.name;
		};
		/** Whether `person` has the key `epoch`, with the key pair they have now. */
		const holds = async (tx: Tx, session: SessionId, epoch: KeyId, person: PersonId): Promise<boolean> => {
			const given = await tx.get(grants, { session, epoch, person });
			return given !== undefined && given.identity === (await tx.get(identities, { person }))?.id;
		};
		const newestBy = (session: SessionId, person: PersonId) =>
			query(Entries)
				.where((c) => eq(c.session, session))
				.where((c) => eq(c.person, person))
				.orderBy((c) => c.message, "desc");
		const wasHere = async (tx: Tx, session: SessionId, person: PersonId) =>
			(await tx.page(rows, newestBy(session, person), 1)).items.length > 0;
		const clear = (tx: Tx, sessions: SessionId[]) => {
			tx.deleteWhere(rows, (c) => inArray(c.session, sessions));
			tx.deleteWhere(epochs, (c) => inArray(c.session, sessions));
			tx.deleteWhere(grants, (c) => inArray(c.session, sessions));
		};
		return {
			// The key: the session fixed, then the message's id, which sorts by when it was made.
			messages: self.queries(
				rows,
				{ map: ({ session: _, ...row }) => row },
				{
					ofSession: ({ session }) =>
						query(Entries)
							.where((c) => eq(c.session, session))
							.orderBy((c) => c.message, "desc"),
				},
			),
			identities: self.queries(
				identities,
				{ map: ({ person, name, id, publicKey }) => ({ person, name, id, publicKey }) },
				{ all: (_: object) => query(Identities).orderBy((c) => c.person, "asc") },
			),
			mine: self.queries(
				identities,
				{ map: ({ id, publicKey, salt, sealed }) => ({ id, publicKey, salt, sealed }) },
				{ ofPerson: ({ person }) => query(Identities).where((c) => eq(c.person, person)) },
			),
			epochs: self.queries(
				epochs,
				{ map: ({ epoch, check, previous }) => ({ epoch, check, previous }) },
				{ ofSession: ({ session }) => newestOf(session) },
			),
			grants: self.queries(
				grants,
				{ map: ({ session: _, ...row }) => row },
				{
					ofEpoch: ({ session, epoch }) =>
						query(Grants)
							.where((c) => eq(c.session, session))
							.where((c) => eq(c.epoch, epoch as KeyId)),
					ofPerson: ({ session, person }) =>
						query(Grants)
							.where((c) => eq(c.person, person))
							.where((c) => eq(c.session, session)),
					ofSession: ({ session }) => query(Grants).where((c) => eq(c.session, session)),
					one: ({ session, epoch, person }) =>
						query(Grants)
							.where((c) => eq(c.session, session))
							.where((c) => eq(c.epoch, epoch as KeyId))
							.where((c) => eq(c.person, person)),
				},
			),
			setUp: ({ who, identity, replaces }, ctx) =>
				self.tx(async (tx) => {
					if (((await tx.get(identities, { person: who.person }))?.id ?? "") !== replaces)
						throw invalid("args", "people-chat: another key pair", {
							message: messages.message("otherIdentity"),
						});
					tx.put(identities, { ...who, ...identity });
					return null;
				}, ctx),
			forget: ({ persons }, ctx) =>
				self.tx(async (tx) => {
					// Their grants stay: they say that a chat needs a new key, and go once it has one.
					tx.deleteWhere(identities, (c) => inArray(c.person, persons));
					return null;
				}, ctx),
			start: ({ session, who, epoch, grant }, ctx) =>
				self.tx(async (tx) => {
					if ((await newest(tx, session)) !== undefined)
						throw invalid("args", "people-chat: started already", { message: messages.message("taken") });
					if (epoch.previous !== null || (await keep(tx, session, epoch.epoch, grant)) === undefined)
						throw invalid("args", "people-chat: not for the caller", {
							message: messages.message("otherIdentity"),
						});
					tx.put(epochs, { session, turn: 1, ...epoch });
					note(tx, session, "started", who.person, who.name, epoch.epoch);
					return null;
				}, ctx),
			give: ({ session, by, epoch, grants: given }, ctx) =>
				self.tx(async (tx) => {
					if ((await newest(tx, session))?.epoch !== epoch || !(await holds(tx, session, epoch, by))) return null;
					for (const each of given) {
						const name = await keep(tx, session, epoch, each);
						if (name === undefined) continue;
						const kind = (await wasHere(tx, session, each.person)) ? "again" : "joined";
						note(tx, session, kind, each.person, name, epoch);
					}
					return null;
				}, ctx),
			discard: ({ session, person, epoch, from }, ctx) =>
				self.tx(async (tx) => {
					// Another page may have given it back before, and have a new one.
					if ((await tx.get(grants, { session, epoch, person }))?.box.from === from)
						tx.update(grants, { session, epoch, person }, { identity: "" as KeyId });
					return null;
				}, ctx),
			renew: ({ session, by, from, epoch, grants: given, gone }, ctx) =>
				self.tx(async (tx) => {
					const last = await newest(tx, session);
					// Another page was faster.
					if (last?.epoch !== from || !(await holds(tx, session, from, by))) return null;
					// Nobody could open a key that its maker doesn't get.
					const own = (await tx.get(identities, { person: by }))?.id;
					if (!given.some(({ person, identity }) => person === by && identity === own)) return null;
					const same = query(Epochs)
						.where((c) => eq(c.session, session))
						.where((c) => eq(c.epoch, epoch.epoch));
					if ((await tx.page(epochs, same, 1)).items.length > 0)
						throw invalid("args", "people-chat: a key with the name of another");
					const left: PersonId[] = [];
					for (const person of gone) if (await tx.get(grants, { session, epoch: from, person })) left.push(person);
					if (left.length === 0) return null;
					tx.put(epochs, { session, turn: last.turn + 1, ...epoch });
					for (const person of left) {
						const name = (await tx.page(rows, newestBy(session, person), 1)).items[0]?.name ?? "";
						note(tx, session, "left", person, name, epoch.epoch);
					}
					for (const each of given) {
						const had = await holds(tx, session, from, each.person);
						const known = had || (await wasHere(tx, session, each.person));
						const name = await keep(tx, session, epoch.epoch, each);
						if (name !== undefined && !had)
							note(tx, session, known ? "again" : "joined", each.person, name, epoch.epoch);
					}
					// Last: nothing is read of a table after a delete like this one.
					tx.deleteWhere(grants, (c) => and(eq(c.session, session), inArray(c.person, left)));
					return null;
				}, ctx),
			startOver: ({ session, epoch, older, gone }, ctx) =>
				self.tx(async (tx) => {
					// Someone else was faster: the chat now there is another one.
					if ((await newest(tx, session))?.epoch !== epoch) return null;
					const readable = () =>
						invalid("args", "people-chat: someone can read it", { message: messages.message("readable") });
					const given = query(Grants).where((c) => eq(c.session, session));
					const { items } = await tx.page(grants, given, HOLDERS_MAX);
					for (const { person, epoch: of } of items)
						if ((of === epoch || !older) && !gone.includes(person) && (await holds(tx, session, of, person)))
							throw readable();
					// More than were looked at: nobody knows whether one of them can read it.
					if (items.length === HOLDERS_MAX && !older) throw readable();
					clear(tx, [session]);
					return null;
				}, ctx),
			add: ({ session, who, epoch, box }, ctx) =>
				self.tx(async (tx) => {
					const { items } = await tx.page(rows, newestBy(session, who.person), AGAIN_MAX);
					if (items.some((row) => row.box.nonce === box.nonce && row.box.data === box.data)) return null;
					if ((await newest(tx, session))?.epoch !== epoch)
						throw invalid("args", "people-chat: another key", { message: messages.message("changed") });
					const message = uuidv7() as MessageId;
					tx.put(rows, { session, message, kind: "said", ...who, epoch, box, at: epochNow(), sharedBy: "" });
					return null;
				}, ctx),
			pick: ({ session, messages: ids }, ctx) =>
				self.tx(async (tx) => {
					const wanted = [...new Set(ids)].sort();
					const found: Message[] = [];
					for (const message of wanted) {
						const row = await tx.get(rows, { session, message });
						if (row?.kind !== "said")
							throw invalid("args", `people-chat: no message ${message}`, { message: messages.message("gone") });
						const { session: _, ...rest } = row;
						found.push(rest);
					}
					return found;
				}, ctx),
			markShared: ({ session, messages: ids, by }, ctx) =>
				self.tx(async (tx) => {
					for (const message of ids) {
						const names = (await tx.get(rows, { session, message }))?.sharedBy;
						if (names === undefined || `, ${names}, `.includes(`, ${by}, `)) continue;
						tx.update(rows, { session, message }, { sharedBy: names === "" ? by : `${names}, ${by}` });
					}
					return null;
				}, ctx),
			sweep: async (ctx) => {
				const sessions = await self.tx(async (tx) => {
					const found = new Set<SessionId>();
					for (let after = "" as SessionId; ; ) {
						// A chat has a key before it has a message.
						const next = query(Epochs)
							.where((c) => gt(c.session, after))
							.orderBy((c) => c.session, "asc")
							.orderBy((c) => c.turn, "asc");
						const { items } = await tx.page(epochs, next, 100);
						for (const { session } of items) found.add(session);
						if (items.length < 100) return [...found];
						after = items.at(-1)!.session;
					}
				}, ctx);
				if (sessions.length === 0) return null;
				const workspaces = sessions as readonly string[] as WorkspaceId[];
				const kept = new Set<string>((await things.archivedOf({ workspaces }, ctx)).map((line) => line.workspace));
				const gone = sessions.filter((session) => !kept.has(session));
				if (gone.length > 0)
					await self.tx(async (tx) => {
						clear(tx, gone);
						return null;
					}, ctx);
				return null;
			},
		};
	});
	contribute(host, peopleChatPlugin.id("sweep"), (self) => {
		const store = self.get(Store, {});
		self.onLive(async (ctx) => {
			for (;;) {
				await store.sweep(ctx);
				await setTimeout(SWEEP_MS, undefined, {
					ref: false,
					...(ctx.abortSignal ? { signal: ctx.abortSignal } : {}),
				});
			}
		});
	});
}
