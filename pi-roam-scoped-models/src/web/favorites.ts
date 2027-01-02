// The person's favorites on the page, and how the picker changes them.

import type { Context } from "@earendil-works/pi-roam/v1";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useRef, useState } from "react";
import { type Favorite, Favorites, MOST_FAVORITES } from "../own.ts";

type Change = (favorites: readonly Favorite[]) => readonly Favorite[];

export type Mine = ReturnType<typeof useFavorites>;

/**
 * A change shows at once and goes back if it isn't saved. The preference is stored whole, so each change starts from the
 * one before, sent or not. One that would be too many isn't made.
 */
export function useFavorites() {
	const [stored, set] = usePreference(Favorites);
	const [shown, setShown] = useState<readonly Favorite[]>();
	const latest = useRef<readonly Favorite[]>(undefined);
	const sent = useRef<Promise<unknown>>(Promise.resolve());
	const action = useAction();
	/** How many the last change wanted to add, where that was too many. */
	const [wanted, setWanted] = useState(0);
	/** Answers whether the change is saved. */
	const change = async (make: Change): Promise<boolean> => {
		const before = latest.current ?? stored;
		const next = make(before);
		if (next === before) return false;
		const tooMany = next.length > MOST_FAVORITES;
		setWanted(tooMany ? next.length - before.length : 0);
		if (tooMany) return false;
		latest.current = next;
		setShown(next);
		const { kind } = await action.overlap((ctx: Context) => {
			const turn = sent.current.then(() => set([...next], ctx));
			sent.current = turn.catch(() => undefined);
			return turn;
		});
		if (latest.current === next) {
			latest.current = undefined;
			setShown(undefined);
		}
		return kind === "done";
	};
	const favorites = shown ?? stored;
	/** How many to remove before the last change fits; none once there is room. */
	const excess = wanted === 0 ? 0 : Math.max(0, favorites.length + wanted - MOST_FAVORITES);
	return { favorites, change, excess, error: action.error };
}
