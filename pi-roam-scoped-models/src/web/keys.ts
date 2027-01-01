// The picker's keys, as commands so a person can change them under Keyboard shortcuts. The picker listens itself: its
// search field would take Alt and an arrow before Pi Roam's own dispatch sees them.

import { type Command, useCommandKeys, useKeyMatch } from "@earendil-works/pi-roam/v1/web";
import { messages } from "../messages.ts";
import { scopedModelsPlugin } from "../plugin.ts";

/** Chooses the first model shown, the second, up to the ninth. */
const PICK: readonly Command[] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((place) => ({
	id: scopedModelsPlugin.id(`pick-${place}`),
	title: messages.message("pickCommand", place),
	keys: [`mod+${place}`],
}));

const TOGGLE_FAVORITE: Command = {
	id: scopedModelsPlugin.id("toggle-favorite"),
	title: messages.message("starCommand"),
	keys: ["mod+d"],
};
const MOVE_UP: Command = {
	id: scopedModelsPlugin.id("favorite-up"),
	title: messages.message("upCommand"),
	keys: ["alt+up"],
};
const MOVE_DOWN: Command = {
	id: scopedModelsPlugin.id("favorite-down"),
	title: messages.message("downCommand"),
	keys: ["alt+down"],
};

export const PICKER_COMMANDS: readonly Command[] = [...PICK, TOGGLE_FAVORITE, MOVE_UP, MOVE_DOWN];

/** What a key press asks of the picker. */
export type Asked = { readonly kind: "pick"; readonly at: number } | { readonly kind: "star" | "up" | "down" };

export function useAsked(): (event: KeyboardEvent) => Asked | undefined {
	// biome-ignore lint/correctness/useHookAtTopLevel: PICK never changes, so these are the same hooks at each render.
	const picks = PICK.map((each) => useKeyMatch(each as Command<unknown>));
	const star = useKeyMatch(TOGGLE_FAVORITE as Command<unknown>);
	const up = useKeyMatch(MOVE_UP as Command<unknown>);
	const down = useKeyMatch(MOVE_DOWN as Command<unknown>);
	return (event) => {
		const at = picks.findIndex((match) => match(event));
		if (at !== -1) return { kind: "pick", at };
		return star(event) ? { kind: "star" } : up(event) ? { kind: "up" } : down(event) ? { kind: "down" } : undefined;
	};
}

/** The key that chooses the model at `at`, as people read it; null from the tenth on, and where a person took it away. */
export function usePickKey(at: number): string | null {
	const keys = useCommandKeys((PICK[at] ?? PICK[0]) as Command<unknown>);
	return at < PICK.length ? keys : null;
}

export const useStarKey = (): string | null => useCommandKeys(TOGGLE_FAVORITE as Command<unknown>);
