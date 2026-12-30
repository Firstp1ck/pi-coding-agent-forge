// What the page, the server and the sessions' workers share: `Rewind` on a session's worker (go back to before a
// message), `Forks` on the server (a new session from an answer), and `History` on a session's worker, through which the
// server alone reads one session's entries and writes them into another.

import {
	arr,
	int,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	Session,
	SessionId,
	type Static,
	str,
	union,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey, SentMention } from "@earendil-works/pi-roam/v1/harness";
import type { EntryId } from "@earendil-works/pi-roam/v1/worker";
import { forkEditPlugin } from "./plugin.ts";

const Entry = int<EntryId>({ min: 1 });

/** An entry of a conversation: the message to edit, or the answer to fork at. */
const TARGET = { conversation: ConversationKey, entry: Entry };
export const Target = obj(TARGET);
export type Target = Static<typeof Target>;

/** What the dialog starts from: the message's words and mentions, and the conversation's newest entry then. */
export const Look = obj({ said: str(), mentions: arr(SentMention), last: Entry });
export type Look = Static<typeof Look>;

/** Why files can't be reverted. The names are message keys (`messages.ts`). */
export const NoFiles = oneOf(
	"files-failed",
	"no-location",
	"not-git",
	"main-folder",
	"no-commit",
	"in-progress",
	"unsupported",
	"no-snapshot",
	"head-moved",
	"shared",
	"working",
	"changed",
);
export type NoFiles = Static<typeof NoFiles>;

/** Whether the files can go back too: how many change, and the state they were in when that was found out. */
export const Files = union([
	obj({ kind: lit("ready"), count: int({ min: 0 }), state: str({ min: 1, max: 200 }) }),
	obj({ kind: lit("none"), why: NoFiles }),
]);
export type Files = Static<typeof Files>;

/**
 * Goes back in a session's main conversation. The ticks are named as the agent thing's: a caller needs Send (they write
 * there next) and Configure (which conversation is the main one is the session's configuration).
 */
export const Rewind = forkEditPlugin.remote("rewind", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: {
		look: method(Target, Look),
		files: method(Target, Files),
		/** `last` and `files` as `look` and `files` answered them: anything that happened since refuses the call. */
		rewind: method(
			obj({ ...TARGET, last: Entry, files: opt(str({ min: 1, max: 200 })) }),
			obj({ conversation: ConversationKey }),
		),
	},
	ticks: {
		send: { gives: [] },
		configure: { gives: ["look", "files", "rewind"] },
	},
});

/** Makes a new session beside this one that holds its conversation up to an answer, as the person who asks. */
export const Forks = forkEditPlugin.remote("forks", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: { fork: method(Target, obj({ session: SessionId })) },
});

/** An entry on its way from one session into another; `head` and `edits` name entries of the session it is written to. */
export const CopiedEntry = obj({
	kind: str({ min: 1 }),
	model: opt(arr(unknown())),
	data: opt(unknown()),
	head: opt(union([Entry, lit("self")])),
	edits: opt(arr(unknown())),
});
export type CopiedEntry = Static<typeof CopiedEntry>;

/** Reads and writes a session's entries, for the server alone (`server.ts` decides whom it acts for). */
export const History = forkEditPlugin.remote("history", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: {
		/** The entries after `after` up to the answer `to`, oldest first; the last page ends with `to`. */
		read: method(obj({ ...TARGET, after: opt(Entry) }), obj({ entries: arr(unknown()) })),
		/** Writes `entries` after `after`, the newest entry there (`null`: none yet); answers their ids. */
		append: method(obj({ after: union([Entry, nul()]), entries: arr(CopiedEntry, { min: 1 }) }), arr(Entry)),
	},
});
