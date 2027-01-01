// Where the focus goes when the window closes: back to the button, or where the picker's place wants it
// (`returnFocus`: the composer's text), unless the person went on to another control.

import { useMemo, useRef } from "react";

export type CloseReason = string;

/** The closes that mean "back to what I was doing". */
const BACK: ReadonlySet<CloseReason | undefined> = new Set(["escape-key", "trigger-press"]);

export function useCloseFocus(returnFocus: (() => void) | undefined) {
	const popup = useRef<HTMLDivElement>(null);
	return useMemo(
		() => ({
			popup,
			/** At once: `finalFocus` waits for the closing animation, and a key typed until then would be lost. */
			closed: (reason: CloseReason | undefined) => {
				if (returnFocus !== undefined && BACK.has(reason)) queueMicrotask(returnFocus);
			},
			finalFocus:
				returnFocus === undefined
					? undefined
					: (): false => {
							const at = document.activeElement;
							const nowhere = at === null || at === document.body;
							// A press outside may have selected text to copy.
							if ((nowhere && getSelection()?.isCollapsed !== false) || popup.current?.contains(at))
								returnFocus();
							return false;
						},
		}),
		[returnFocus],
	);
}
