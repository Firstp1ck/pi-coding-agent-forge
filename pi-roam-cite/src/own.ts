// What the page and the session's worker share: the citation, a mention type of this plugin's own, and the worker's
// object that opens a side chat. The citation's schema is a stored format (drafts and sent messages keep it): it may
// only grow by optional fields.

import { method, obj, opt, Session, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { defineMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { citePlugin } from "./plugin.ts";

/** The longest text one citation takes, in characters as `isLonger` counts them. */
export const TEXT_MAX = 8_000;

/** The longest comment on a citation, in characters as `isLonger` counts them. */
export const COMMENT_MAX = 4_000;

/** Whether `text` has more than `max` characters, counted as the citation's schema does: Unicode code points. */
export const isLonger = (text: string, max: number): boolean => text.length > max && Array.from(text).length > max;

/** How many mentions of one message Pi reads (its mentions plugin's bound): past them a citation would reach no agent. */
export const MENTIONS_READ = 20;

/** A citation: the text selected in an agent's answer, exactly, and what the person says about it. */
export const CitationSubject = obj({
	text: str({ min: 1, max: TEXT_MAX }),
	comment: opt(str({ min: 1, max: COMMENT_MAX })),
});

/** A citation (see `CitationSubject`). */
export type Citation = Static<typeof CitationSubject>;

/** The mention type a citation is drafted, sent and stored as. */
export const CitationMention = defineMentionType(citePlugin.id("citation"), CitationSubject);

const LABEL_CHARACTERS = 60;

/** Characters that show nothing and could hide or reorder what does. */
const UNSEEN = /[\p{Cc}\p{Bidi_Control}]/gu;

/**
 * A citation's words in the said text, after Pi's `@`: the start of the cited text in quotation marks. The said text
 * reaches the agent unescaped, outside the citation's block, so nothing in it may look like a tag.
 */
export function citationLabel({ text }: Citation): string {
	const words = text.replace(/\s+/g, " ").replace(UNSEEN, "").replaceAll("<", "‹").replaceAll(">", "›");
	return `“${shortened(words, LABEL_CHARACTERS)}”`;
}

/** `text` on one line, cut after `max` characters with "…". */
export function shortened(text: string, max: number): string {
	// Only the start is read: 8,000 characters need no pass over all of them for a chip's words.
	const whole = text.trim();
	const start = whole.slice(0, max * 8);
	const characters = Array.from(start.replace(/\s+/g, " "));
	if (characters.length <= max && start === whole) return characters.join("");
	return `${characters.slice(0, max).join("").trimEnd()}…`;
}

/** The longest name a side chat may have, before the number that makes it unique. */
const NAME_MAX = 60;

/**
 * Opens side chats in one session: `open` forks a conversation of it into a new one, which runs nothing until a person
 * writes there, and answers its key. The ticks are named as the agent thing's: a caller needs Send and Configure there.
 */
export const SideChats = citePlugin.remote("side-chats", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: {
		open: method(
			obj({ conversation: ConversationKey, name: str({ min: 1, max: NAME_MAX }) }),
			obj({ conversation: ConversationKey }),
		),
	},
	ticks: {
		send: { gives: [] },
		configure: { gives: ["open"] },
	},
});
