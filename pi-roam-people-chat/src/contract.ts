// `PeopleChat { session }`: the messages people in a session write to each other. They live in the plugin's own table on
// the server, never in the session's conversation, so nothing the agent runs with carries them, and only sealed
// (`sealing.ts`): the server can't read them. `share` is the one way from here to the agent. Data only: every facet
// imports it.

import {
	arr,
	type Brand,
	bool,
	EpochMs,
	listOf,
	method,
	nul,
	obj,
	oneOf,
	PersonId,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { peopleChatPlugin } from "./plugin.ts";

export const TEXT_MAX = 10_000;
export const SHARE_MAX = 50;
/** The most people a chat key is handed to in one call, and that can read one chat. */
export const READERS_MAX = 500;

export type MessageId = Brand<string, "firstpick.people-chat.message">;
export const MessageId = str<MessageId>({ min: 1, max: 64 });

/** The id of a person's key pair, or of one of a chat's keys. */
export type KeyId = Brand<string, "firstpick.people-chat.key">;
export const KeyId = str<KeyId>({ min: 1, max: 64 });

/** A sealed text: what its key is made with, and the text itself, both base64. */
export const Box = obj({ nonce: str({ min: 1, max: 64 }), data: str({ min: 1, max: 45_000 }) });
export type Box = Static<typeof Box>;

/** A chat key sealed for one person: the public half of the key pair made for it, and the key, both base64. */
export const Sealed = obj({ from: str({ min: 1, max: 200 }), data: str({ min: 1, max: 200 }) });
export type Sealed = Static<typeof Sealed>;

/** A person's own key pair, the same in every chat: its private half sealed with their password. */
export const Identity = obj({
	id: KeyId,
	publicKey: str({ min: 1, max: 200 }),
	salt: str({ min: 1, max: 64 }),
	sealed: str({ min: 1, max: 1000 }),
});
export type Identity = Static<typeof Identity>;

/**
 * Someone who may read the session and has a key pair. `has`: whether they were given the chat's newest key. `older`:
 * they weren't, but have one from before, and can read what was written until then.
 */
export const Reader = obj({
	person: PersonId,
	name: str(),
	identity: KeyId,
	publicKey: str(),
	has: bool(),
	older: bool(),
});
export type Reader = Static<typeof Reader>;

/** One of a chat's keys, as the server keeps it: a check word, and the key before it, sealed with this one. */
export const Epoch = obj({ epoch: KeyId, check: Box, previous: union([Box, nul()]) });
export type Epoch = Static<typeof Epoch>;

export const Grant = obj({ person: PersonId, identity: KeyId, box: Sealed });
export type Grant = Static<typeof Grant>;

/**
 * What was written (`said`), or the server's own note of who can read: who started the chat, was let in, was let in
 * `again` (with a new key pair, or access given back), or no longer has access. A note's box is empty.
 */
export const EntryKind = oneOf("said", "started", "joined", "again", "left");
export type EntryKind = Static<typeof EntryKind>;

/**
 * `epoch`: the chat key it is sealed with. `sharedBy`: the names of those who sent it to the agent, the first one first,
 * with a comma between them; `""` while nobody did.
 */
export const Message = obj({
	message: MessageId,
	kind: EntryKind,
	person: PersonId,
	name: str(),
	epoch: KeyId,
	box: obj({ nonce: str(), data: str() }),
	at: EpochMs,
	sharedBy: str(),
});
export type Message = Static<typeof Message>;

/** Admits people alone, by what they may do with the session's agent: Read, Send or
 * Configure. */
export const PeopleChat = peopleChatPlugin.remote("chat", {
	version: 1,
	// A list is one per screen: the page's own id, and where on it the chat shows.
	params: { session: SessionId, screen: str({ max: 100 }), place: oneOf("window", "tab", "request") },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		/** The newest first. */
		list: listOf(Message),
		/** The caller's own key pair: `null` until they chose a password. */
		me: union([Identity, nul()]),
		/** The chat's keys, the newest first: none until someone started it. */
		epochs: arr(Epoch),
		/** The chat keys given to the caller's key pair. */
		grants: arr(obj({ epoch: KeyId, identity: KeyId, box: Sealed })),
		readers: arr(Reader),
		/** Someone who was given the newest key no longer has access: the chat needs a new one. */
		stale: bool(),
	},
	methods: {
		more: method(),
		/** Keeps the caller's key pair in place of the one `replaces` names (`""`: none), and drops what that one opened. */
		setUp: method(obj({ identity: Identity, replaces: str({ max: 64 }) })),
		/** Hands the newest key, which the caller was given, to people who may read and don't have it; others are passed over. */
		give: method(obj({ epoch: KeyId, grants: arr(Grant, { min: 1, max: READERS_MAX }) })),
		/** Gives back the key in the grant `from` names, which didn't open the chat, so that someone hands over another. */
		discard: method(obj({ epoch: KeyId, from: str({ max: 200 }) })),
		/** Starts the chat with its first key, given to the caller; refused when it has one. */
		start: method(obj({ epoch: Epoch, grant: Grant })),
		/** The chat's next key in place of `from`, which the caller was given; nothing happens unless that is stale and the newest. */
		renew: method(obj({ from: KeyId, epoch: Epoch, grants: arr(Grant, { min: 1, max: READERS_MAX }) })),
		/** `epoch`: the key it was sealed with, refused once that isn't the newest. */
		say: method(obj({ epoch: KeyId, box: Box })),
		/**
		 * Deletes every message and key of a chat whose newest key `epoch` nobody has any more, so it can be started again.
		 * `older`: also when someone can still read older messages.
		 */
		startOver: method(obj({ epoch: KeyId, older: bool() })),
		/**
		 * Sends the named messages, under `note`, to the session's agent as the caller's own message. The server opens each
		 * with its own key, so what is quoted is what was written.
		 */
		share: method(
			obj({
				messages: arr(obj({ message: MessageId, key: str({ max: 64 }) }), { min: 1, max: SHARE_MAX }),
				note: str({ max: TEXT_MAX }),
				requestId: str({ min: 1, max: 100 }),
			}),
		),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			// `give` writes no word: it only passes on a key, to people the server knows may read.
			gives: ["list", "me", "epochs", "grants", "readers", "stale", "more", "setUp", "give", "discard"],
		},
		send: { label: messages.message("tickSend"), gives: ["read", "start", "renew", "say", "share"] },
		configure: { label: messages.message("tickConfigure"), gives: ["send", "startOver"] },
	},
});
