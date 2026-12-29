// The message boxes on the page, so the card can put a task into the one of its conversation (Fix, Resolve, "Let the
// agent commit"): each composer reports its insert through an invisible composer part.

import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";

const composers = new Map<string, Pick<ComposerButtonProps, "insert" | "focus">>();

export function ComposerReporter({ where, insert, focus }: ComposerButtonProps) {
	const key = `${where.session}\n${where.conversation}`;
	useEffect(() => {
		const mine = { insert, focus };
		composers.set(key, mine);
		return () => {
			if (composers.get(key) === mine) composers.delete(key);
		};
	}, [key, insert, focus]);
	return null;
}

export function composeIn(session: string, conversation: string, text: string): boolean {
	const composer = composers.get(`${session}\n${conversation}`);
	if (composer === undefined) return false;
	composer.insert(text);
	composer.focus();
	return true;
}
