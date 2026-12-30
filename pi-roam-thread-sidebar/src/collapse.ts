// The sidebar's collapse control is one button to the person, in one place, but two elements: the header's while the
// sidebar is open and the compact rail's while it is collapsed. Whoever was pressed passes the focus to the other, so the
// keyboard stays on the same action.

import { type RefObject, useLayoutEffect, useRef } from "react";

type Side = "open" | "collapsed";

export type Collapse = {
	/** The next layout gives the focus to `side`'s control. */
	pass(side: Side): void;
	readonly controls: Map<Side, RefObject<HTMLButtonElement | null>>;
	/** Called once the sidebar was laid out anew; the focus waits for a control still to be drawn. */
	settle(): void;
};

export function makeCollapse(): Collapse {
	const controls = new Map<Side, RefObject<HTMLButtonElement | null>>();
	let next: Side | undefined;
	return {
		controls,
		pass: (side) => {
			next = side;
		},
		settle: () => {
			const control = next === undefined ? undefined : controls.get(next)?.current;
			if (control === undefined || control === null) return;
			next = undefined;
			control.focus();
		},
	};
}

/** The ref for `side`'s control. */
export function useCollapse(collapse: Collapse, side: Side): RefObject<HTMLButtonElement | null> {
	const ref = useRef<HTMLButtonElement>(null);
	useLayoutEffect(() => {
		collapse.controls.set(side, ref);
		return () => {
			if (collapse.controls.get(side) === ref) collapse.controls.delete(side);
		};
	}, [collapse, side]);
	return ref;
}
