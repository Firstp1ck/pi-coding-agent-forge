// Change model… and Thinking level… in the command menu, where Pi Roam lets the choice change. Its own Change model…
// draws its list itself rather than as `ModelChoices`, so the favorites get there only with the handlers replaced.

import { type Command, useCommand } from "@earendil-works/pi-roam/v1/web";
import { type ModelCommandsProps, ThinkingChoices } from "@earendil-works/pi-roam/v1/web/providers";
import { type ComponentType, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
import { levelsOf } from "../levels.ts";
import { messages } from "../messages.ts";
import { FavoriteFirstChoices } from "./choices.tsx";

// Pi Roam's commands, named by their ids: its contract doesn't export them. It declares them, with their own titles.
const ChangeModel: Command = { id: "pi.providers.change-model", title: messages.message("chooseModel") };
const ThinkingLevel: Command = { id: "pi.providers.thinking-level", title: messages.message("thinkingLevel") };

export function FavoriteFirstCommands({ models, value, onChange }: ModelCommandsProps) {
	const live = useLive(useMemo(() => ({ models, value, onChange }), [models, value, onChange]));
	const model = models
		?.find(({ provider }) => provider === value?.provider)
		?.models.find((each) => each.model === value?.model);
	useCommand(ChangeModel, () => ({ page: <Page live={live} view={ModelsPage} /> }));
	useCommand(
		ThinkingLevel,
		value === null || levelsOf(model).length === 0
			? undefined
			: () => ({ page: <Page live={live} view={LevelsPage} /> }),
	);
	return null;
}

const ModelsPage = ({ models, value, onChange }: ModelCommandsProps) =>
	models === undefined ? null : <FavoriteFirstChoices models={models} onPick={onChange} value={value} />;

const LevelsPage = ({ models, value, onChange }: ModelCommandsProps) => (
	<ThinkingChoices models={models} onPick={onChange} value={value} />
);

/** What a page in the menu reads, as the menu draws it outside the composer that holds the choice. */
type Live = {
	now: ModelCommandsProps;
	readonly listeners: Set<() => void>;
	readonly follow: (listener: () => void) => () => void;
};

function useLive(now: ModelCommandsProps): Live {
	const [live] = useState((): Live => {
		const listeners = new Set<() => void>();
		const follow = (listener: () => void) => {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		};
		return { now, listeners, follow };
	});
	useLayoutEffect(() => {
		live.now = now;
		for (const tell of live.listeners) tell();
	}, [live, now]);
	return live;
}

function Page({ live, view: View }: { readonly live: Live; readonly view: ComponentType<ModelCommandsProps> }) {
	return <View {...useSyncExternalStore(live.follow, () => live.now)} />;
}
