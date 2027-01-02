// The person's favorites on the page, and how the picker changes them.

import type { Context } from "@earendil-works/pi-roam/v1";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useRef, useState } from "react";
import { type Favorite, Favorites, MOST_FAVORITES } from "../own.ts";

type Change = (favorites: readonly Favorite[]) => readonly Favorite[];

export type Mine = ReturnType<typeof useFavorites>;

/** A change shows at once, or isn't made where it would be too many (`full`, until the next one). The preference is stored whole, so each change starts from the one before, sent or not. */
export function useFavorites() {
	const [stored, set] = usePreference(Favorites);
	const [shown, setShown] = useState<readonly Favorite[]>();
	const latest = useRef<readonly Favorite[]>(undefined);
	const sent = useRef<Promise<unknown>>(Promise.resolve());
	const action = useAction();
	const [full, setFull] = useState(false);
	/** Whether the change is made. */
	const change = (make: Change): boolean => {
		const before = latest.current ?? stored;
		const next = make(before);
		if (next === before) return false;
		const tooMany = next.length > MOST_FAVORITES;
		setFull(tooMany);
		if (tooMany) return false;
		latest.current = next;
		setShown(next);
		void action
			.overlap((ctx: Context) => {
				const turn = sent.current.then(() => set([...next], ctx));
				sent.current = turn.catch(() => undefined);
				return turn;
			})
			.then(() => {
				if (latest.current !== next) return;
				latest.current = undefined;
				setShown(undefined);
			});
		return true;
	};
	return { favorites: shown ?? stored, change, full, error: action.error };
}
