// The arrows in a column of buttons, of which Tab reaches one.

import { useCommandTakes } from "@earendil-works/pi-roam/v1/web";
import type { KeyboardEvent } from "react";

/** Moves the focus over the column's buttons; `side` leaves it with its own arrow. A command's key is left to Pi Roam. */
export function useArrows(side: { readonly key: string; readonly leave: () => void }) {
	const isCommand = useCommandTakes();
	return (event: KeyboardEvent<HTMLElement>) => {
		if (isCommand(event.nativeEvent)) return;
		if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
		const buttons = [...event.currentTarget.querySelectorAll("button")];
		const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
		const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: buttons.length - 1 }[event.key];
		if (event.key === side.key) side.leave();
		else if (to !== undefined) buttons.at(to % buttons.length)?.focus();
		else return;
		event.preventDefault();
	};
}
