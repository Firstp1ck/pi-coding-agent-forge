// What the page, the server and the sessions' workers share: `Rewind` on a session's worker (go back to before a
// message), `Skills` there (where a skill's file is), `Forks` on the server (a new session from an answer), and `History` on a session's worker, through which the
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
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { ConversationKey, Location, SentMention } from "@earendil-works/pi-roam/v1/harness";
import { TerminalId } from "@earendil-works/pi-roam/v1/terminals";
import type { EntryId } from "@earendil-works/pi-roam/v1/worker";
import { messageActionsPlugin } from "./plugin.ts";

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
export const Rewind = messageActionsPlugin.remote("rewind", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: {
		look: method(Target, Look),
		files: method(Target, Files),
		/**
		 * `last` and `files` as `look` and `files` answered them: anything that happened since refuses the call. `id`
		 * names this rewind, for `madeBy`.
		 */
		rewind: method(
			obj({ ...TARGET, id: str({ min: 1, max: 64 }), last: Entry, files: opt(str({ min: 1, max: 200 })) }),
			obj({ conversation: ConversationKey }),
		),
		/** The rewind that made the main conversation `conversation`; `null`: none did. */
		madeBy: method(obj({ conversation: ConversationKey }), obj({ id: union([str(), nul()]) })),
	},
	ticks: {
		send: { gives: [] },
		configure: { gives: ["look", "files", "rewind", "madeBy"] },
	},
});

/** Makes a new session beside this one that holds its conversation up to an answer, as the person who asks. */
export const Forks = messageActionsPlugin.remote("forks", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: { fork: method(Target, obj({ session: SessionId })) },
});

/** The mention type of a skill, Pi's own: its subject is `{ name }`, its label the name. */
export const SKILL = "pi.prompt.skill";

/** Finds the file of a skill as the agents of a conversation get it. The tick is named as the agent thing's. */
export const Skills = messageActionsPlugin.remote("skills", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: {
		/** Where skill `name`'s instructions are; `null`: no such skill where the conversation works. */
		file: method(
			obj({ conversation: ConversationKey, name: str({ min: 1, max: 200 }) }),
			union([obj({ machine: MachineId, path: str() }), nul()]),
		),
	},
	ticks: { send: { gives: ["file"] } },
});

/** The shell a command's block is written for: bash or sh (`posix`), zsh or fish. */
const Syntax = oneOf("posix", "zsh", "fish");
const RUN = { conversation: ConversationKey, text: str({ min: 1, max: 60_000 }), syntax: Syntax };

/** Runs a command of an answer in a new terminal, as the person who asks: they need Use of the machine. */
export const Runs = messageActionsPlugin.remote("runs", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: { run: method(obj(RUN), obj({ terminal: TerminalId })) },
});

/** Opens terminals in a session as its agents do, for the server alone (`run-server.ts` decides whom it acts for). */
export const Shell = messageActionsPlugin.remote("shell", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: {
		place: method(obj({ conversation: ConversationKey }), union([Location, nul()])),
		run: method(obj(RUN), obj({ terminal: TerminalId })),
	},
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
export const History = messageActionsPlugin.remote("history", {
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
