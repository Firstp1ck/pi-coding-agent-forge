// The picker's keys, as commands so a person can change them under Keyboard shortcuts.

import { type Command, useCommand, useCommandKeys } from "@earendil-works/pi-roam/v1/web";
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
	repeats: true,
};
const MOVE_DOWN: Command = {
	id: scopedModelsPlugin.id("favorite-down"),
	title: messages.message("downCommand"),
	keys: ["alt+down"],
	repeats: true,
};

export const PICKER_COMMANDS: readonly Command[] = [...PICK, TOGGLE_FAVORITE, MOVE_UP, MOVE_DOWN];

/** What the keys do: `pick` by the place in the list, the others to the marked model. */
export type PickerActs = {
	readonly pick: (at: number) => void;
	readonly star: () => void;
	readonly move: (by: 1 | -1) => void;
};

/** Handles the commands while `acts` are given. */
export function usePickerCommands(acts: PickerActs | undefined): void {
	const { pick, star, move } = acts ?? {};
	// biome-ignore lint/correctness/useHookAtTopLevel: PICK never changes, so these are the same hooks at each render.
	PICK.forEach((each, at) => void useCommand(each, pick && (() => pick(at))));
	useCommand(TOGGLE_FAVORITE, star);
	useCommand(MOVE_UP, move && (() => move(-1)));
	useCommand(MOVE_DOWN, move && (() => move(1)));
}

/** The key that chooses the model at `at`, as people read it; null from the tenth on, and where a person took it away. */
export function usePickKey(at: number): string | null {
	const keys = useCommandKeys((PICK[at] ?? PICK[0]) as Command<unknown>);
	return at < PICK.length ? keys : null;
}

export const useStarKey = (): string | null => useCommandKeys(TOGGLE_FAVORITE as Command<unknown>);
