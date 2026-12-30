// What a message says, read from its entry: the words as they were sent, without what Pi adds for the model.

import { inputAuthor, inputMentions, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { ChatEntry } from "@earendil-works/pi-roam/v1/sessions";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import type { Look } from "./own.ts";

/** The words of a person's message and its mentions (an attached file is one), each at its place in the words. */
export function said(entry: EntryRecord): Pick<Look, "said" | "mentions"> {
	if (ChatEntry.is(entry))
		return {
			said: entry.data.said,
			mentions: entry.data.mentions.map((mention) => ({ ...mention, blocks: 0, outcome: "expanded" as const })),
		};
	const content = entry.model?.[0]?.content;
	if (typeof content === "string") return { said: content, mentions: [] };
	const parts = (content ?? []) as readonly { readonly text?: string }[];
	// Only an input has a sender block before its words: another plugin's own message starts with them.
	const [first] = inputAuthor(entry) === undefined ? parts : saidParts(parts, entry);
	return { said: first?.text ?? "", mentions: [...inputMentions(entry)] };
}
