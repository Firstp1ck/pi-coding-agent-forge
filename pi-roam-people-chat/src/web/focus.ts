import { type RefObject, useEffect, useRef } from "react";

/** Focuses what a person types in within `root`; with a touch screen `root` itself, so no keyboard comes up. */
export function focusField(root: HTMLElement | null): void {
	const touch = matchMedia("(pointer: coarse)").matches;
	((touch ? null : root?.querySelector<HTMLElement>("input, textarea")) ?? root)?.focus();
}

/**
 * Calls `focus` when `state` changed and the focused control went with the change: the page then has none. Someone who
 * moved on meanwhile, to Pi's message box for one, keeps their place. `undefined`: not known yet, no change.
 */
export function useFocusKept<S>(
	state: S | undefined,
	root: RefObject<HTMLElement | null>,
	focus: (root: HTMLElement, state: S) => void,
): void {
	const was = useRef(state);
	const how = useRef(focus);
	how.current = focus;
	useEffect(() => {
		const before = was.current;
		was.current = state;
		if (before === undefined || state === undefined || before === state) return;
		if (root.current !== null && document.activeElement === document.body) how.current(root.current, state);
	}, [state, root]);
}
