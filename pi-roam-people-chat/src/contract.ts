// `PeopleChat { session }`: the messages people in a session write to each other. They live in the plugin's own table on
// the server, never in the session's conversation, so nothing the agent runs with carries them, and only sealed
// (`sealing.ts`): the server can't read them. `share` is the one way from here to the agent. Data only: every facet
// imports it.

import {
	arr,
	type Brand,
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

export type MessageId = Brand<string, "firstpick.people-chat.message">;
export const MessageId = str<MessageId>({ min: 1, max: 64 });

/** A sealed text: what its key is made with, and the text itself, both base64. */
export const Box = obj({ nonce: str({ min: 1, max: 64 }), data: str({ min: 1, max: 45_000 }) });
export type Box = Static<typeof Box>;

/** What a page needs to check a password. */
export const Lock = obj({ salt: str({ min: 1, max: 64 }), check: Box });
export type Lock = Static<typeof Lock>;

/** `sharedBy`: the name of whoever sent it to the agent, `""` while nobody did. */
export const Message = obj({
	message: MessageId,
	person: PersonId,
	name: str(),
	box: Box,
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
	/** `lock`: `null` until someone chose a password. `list`: the newest first. */
	state: { list: listOf(Message), lock: union([Lock, nul()]) },
	methods: {
		more: method(),
		/** Starts the chat with a password's lock; refused when it has one. */
		start: method(obj({ lock: Lock })),
		/** `salt`: the lock it was sealed under, refused once that is another. */
		say: method(obj({ salt: str({ max: 64 }), box: Box })),
		/** Deletes every message and the lock `salt` names, so a new password can be chosen. */
		startOver: method(obj({ salt: str({ max: 64 }) })),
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
		read: { label: messages.message("tickRead"), gives: ["list", "lock", "more"] },
		send: { label: messages.message("tickSend"), gives: ["read", "start", "say", "share"] },
		configure: { label: messages.message("tickConfigure"), gives: ["send", "startOver"] },
	},
});
