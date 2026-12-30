// The keys of the first nine options above a message field: a command each, Alt and its number unless a person changes
// it. They work in the scope of the conversation the panel stands in: a menu or a sheet over it leaves them nothing.

import { KeyboardKey } from "@earendil-works/elanor-react";
import { type Command, useCommand, useCommandKeys } from "@earendil-works/pi-roam/v1/web";
import { createElement } from "react";
import { messages } from "./messages.ts";
import { questionnairePlugin } from "./plugin.ts";

/** Picks the first option, the second, up to the ninth. */
export const PICK_OPTION: readonly Command[] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({
	id: questionnairePlugin.id(`pick-option-${n}`),
	title: messages.message("pickCommand", n),
	priority: -1,
	keys: [`alt+${n}`],
}));

/** Runs `onPress` for `command` while it is mounted, and shows the command's key now; nothing for one without. */
export function PickKey({
	command,
	onPress,
	className,
}: {
	readonly command: Command;
	readonly onPress: () => void;
	readonly className: string | undefined;
}) {
	useCommand(command, onPress);
	const keys = useCommandKeys(command as Command<unknown>);
	return keys === null ? null : createElement(KeyboardKey, { "aria-hidden": true, className }, keys);
}
