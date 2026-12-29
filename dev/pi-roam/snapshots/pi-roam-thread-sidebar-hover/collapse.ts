// The sidebar's collapse control stands at the top while it is open and in the foot while it is collapsed. Whoever was
// pressed passes the focus to the other, so the keyboard stays on the same action.

import { type RefObject, useLayoutEffect, useRef } from "react";

type Side = "top" | "foot";

export type Collapse = {
	/** The next layout gives the focus to `side`'s control. */
	pass(side: Side): void;
	readonly controls: Map<Side, RefObject<HTMLButtonElement | null>>;
	/** Called once the sidebar was laid out anew. */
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
			const side = next;
			next = undefined;
			if (side !== undefined) controls.get(side)?.current?.focus();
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
