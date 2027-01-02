// What the page and a session's worker share: a conversation's prompts, live.

import { arr, int, nul, obj, Session, SessionId, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { EntryId } from "@earendil-works/pi-roam/v1/worker";
import { promptRailPlugin } from "./plugin.ts";

/** The most characters a prompt's line and its answer's start have. */
export const TITLE_MAX = 200;
export const ANSWER_MAX = 300;

/** A prompt a person sent: its entry, its first line, and the start of its finished answer (`null`: none yet). */
export const Prompt = obj({
	entry: int<EntryId>({ min: 1 }),
	title: str({ max: TITLE_MAX }),
	answer: union([str({ max: ANSWER_MAX }), nul()]),
});
export type Prompt = Static<typeof Prompt>;

/** The prompts of one conversation, oldest first. The tick is named as the agent thing's: whoever reads the chat. */
export const Prompts = promptRailPlugin.remote("prompts", {
	version: 1,
	params: { session: SessionId, conversation: ConversationKey },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: { prompts: arr(Prompt) },
	methods: {},
	ticks: { read: { gives: ["prompts"] } },
});
