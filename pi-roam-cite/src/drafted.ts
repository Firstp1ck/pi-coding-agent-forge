// Citations in a composer's draft, through the composer's own actions: each change is one undo step, and everything
// else in the draft (words, other chips, files on their way) stays the object it was.

import { Composer, type ComposerActions, type ComposerChip, type ComposerValue } from "@earendil-works/elanor-react";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { mentionPart } from "@earendil-works/pi-roam/v1/mentions";
import type { MentionChip } from "@earendil-works/pi-roam/v1/web/mentions";
import { type Citation, CitationMention, CitationSubject, citationLabel, MENTIONS_READ } from "./own.ts";

export type Actions = ComposerActions<ComposerChip>;

/** A citation's chip in a draft. */
export type CitationChip = MentionChip & { readonly subject: Citation };

const kindOf = (chip: ComposerChip) => (chip as Partial<MentionChip>).kind as string | undefined;
const isMention = (chip: ComposerChip): chip is MentionChip => kindOf(chip) === "mention";

/** Whether a draft has as many mentions as Pi reads: a file still uploading is one too, once it landed. */
export function isFull(draft: ComposerValue<ComposerChip>): boolean {
	const counts = (part: ComposerValue<ComposerChip>[number]) =>
		Composer.isChip(part) && (isMention(part) || kindOf(part) === "upload");
	return draft.filter(counts).length >= MENTIONS_READ;
}

/** The draft's citations, in order. */
export function citationsIn(actions: Actions): readonly CitationChip[] {
	return actions.getValue().filter(
		(part): part is CitationChip =>
			Composer.isChip(part) &&
			isMention(part) &&
			part.type === CitationMention.name &&
			// A draft is stored data: Pi shows a mention its type refuses as plain words, not as this plugin's chip.
			checkValue(CitationSubject, part.subject) === undefined,
	);
}

/**
 * Puts `citation` at the draft's caret, a space after it to write on; answers whether the draft took it: a full one, by
 * its mentions right now, takes none.
 */
export function addCitation(actions: Actions, citation: Citation): boolean {
	if (isFull(actions.getValue())) return false;
	const part = mentionPart(CitationMention, citation, citationLabel(citation));
	const chip: MentionChip = { ...part, id: crypto.randomUUID() };
	return actions.insert([chip, " "], { space: true });
}

/**
 * Gives the draft's chip `opened` the comment `comment` (`""`: none) in its place; answers whether the draft has it
 * now. A chip that left the draft or changed since it was opened (another view of the same draft, an undo) is let be:
 * nothing is written.
 */
export function changeComment(actions: Actions, opened: CitationChip, comment: string): boolean {
	let at = 0;
	for (const part of actions.getValue()) {
		if (typeof part === "string") {
			at += part.length;
			continue;
		}
		if (part.id !== opened.id) {
			at += 1;
			continue;
		}
		const { text, comment: before = "" } = opened.subject;
		const now = (part as CitationChip).subject;
		if (now.text !== text || (now.comment ?? "") !== before) return false;
		// Unchanged: no undo step for nothing.
		if (comment === before) return true;
		const subject: Citation = comment === "" ? { text } : { text, comment };
		const chip: CitationChip = { ...(part as CitationChip), subject };
		return actions.insert(chip, { at: { start: at, end: at + 1 } });
	}
	return false;
}
