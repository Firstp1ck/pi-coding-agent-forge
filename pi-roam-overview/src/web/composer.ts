// The message boxes on the page, so the card can put a task into its own (Fix, Resolve, "Let the
// agent commit"): each composer reports its insert through an invisible composer part.

import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";

/** A conversation's message box, or a start screen's (no session yet) by the place it writes in. */
const keyOf = ({ workspace, session, conversation }: MentionWhere) =>
	session === undefined ? workspace : `${session}\n${conversation}`;

const composers = new Map<string, Pick<ComposerButtonProps, "insert" | "focus">>();

export function ComposerReporter({ where, insert, focus }: ComposerButtonProps) {
	const key = keyOf(where);
	useEffect(() => {
		const mine = { insert, focus };
		composers.set(key, mine);
		return () => {
			if (composers.get(key) === mine) composers.delete(key);
		};
	}, [key, insert, focus]);
	return null;
}

export function composeIn(where: MentionWhere, text: string): boolean {
	const composer = composers.get(keyOf(where));
	if (composer === undefined) return false;
	composer.insert(text);
	composer.focus();
	return true;
}
