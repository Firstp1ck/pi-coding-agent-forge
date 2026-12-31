// The person's look and themes on the page, and how the settings change them.

import { type Held, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef } from "react";
import type { LookPart, LookValue } from "../look.ts";
import { Mine } from "../own.ts";
import type { Theme } from "../theme.ts";
import { inTurn, settled, tryLook, useTried } from "./tried.ts";

const READ = ["look", "own"] as const;

export type Stored = {
	readonly look: LookValue;
	readonly own: readonly Theme[];
	readonly calls: Held<typeof Mine>["plain"];
};

/**
 * What the person has stored; undefined until it is known, so the page keeps the look its head started with. The last
 * known stays while the server is away.
 */
export function useStored(): Stored | undefined {
	const hold = useHeld(Mine, {}, READ);
	const last = useRef<Stored>(undefined);
	const { look, own } = hold.kind === "ready" ? hold.held.data : NOTHING;
	const calls = hold.kind === "ready" ? hold.held.plain : undefined;
	const before = last.current;
	if (
		look !== undefined &&
		own !== undefined &&
		calls !== undefined &&
		(before?.look !== look || before.own !== own || before.calls !== calls)
	)
		last.current = { look, own, calls };
	return last.current;
}

const NOTHING = { look: undefined, own: undefined } as const;

/** The look as the settings show it, and the ways to change it. A change shows at once. */
export function useLook({ look: stored, calls }: Stored) {
	const { look: tried } = useTried();
	const action = useAction();
	const moving = useRef<LookPart>(undefined);
	const change = (part: LookPart) => {
		moving.current = undefined;
		tryLook(part);
		void action.overlap((ctx) => inTurn(() => calls.change(part, ctx))).then(() => settled(part));
	};
	/** Shows `part` while a slider moves or a name is typed; `settle` stores it. */
	const move = (part: LookPart) => {
		moving.current = part;
		tryLook(part);
	};
	const settle = () => {
		if (moving.current !== undefined) change(moving.current);
	};
	// Settings closed with a field still focused.
	const leave = useRef(settle);
	leave.current = settle;
	useEffect(() => () => leave.current(), []);
	return { look: { ...stored, ...tried } as LookValue, change, move, settle, error: action.error };
}
