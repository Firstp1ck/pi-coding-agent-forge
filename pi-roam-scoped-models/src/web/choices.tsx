// The models on a page of the command menu (Change model…, Set default model…): the favorites first, then each provider's models; what matches best while the
// query has words.

import { CheckIcon } from "@earendil-works/pi-roam/v1/web";
import { CommandGroup, CommandItem, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import type { ModelChoicesProps } from "@earendil-works/pi-roam/v1/web/providers";
import { useMemo } from "react";
import { DEFAULT_LEVEL } from "../levels.ts";
import { messages } from "../messages.ts";
import { favoritesIn, keyOf, type Listed, search, tabsOf } from "../models.ts";
import { Favorites } from "../own.ts";

export function FavoriteFirstChoices({ models, value, onPick }: ModelChoicesProps) {
	const query = useCommandMenuQuery();
	const [favorites] = usePreference(Favorites);
	const tabs = useMemo(() => tabsOf(models), [models]);
	const keys = useMemo(() => new Set(favorites.map(keyOf)), [favorites]);
	const found = useMemo(() => search(tabs, query, keys), [tabs, query, keys]);
	const starred = favoritesIn(tabs, favorites);
	const current = value === null ? undefined : keyOf(value);
	const item = (each: Listed, hint?: string) => (
		<CommandItem
			hint={hint}
			icon={each.key === current ? CheckIcon : undefined}
			key={each.key}
			onPick={() => {
				if (each.key !== current)
					return onPick({
						provider: each.provider,
						model: each.info.model,
						thinking: value?.thinking ?? DEFAULT_LEVEL,
					});
			}}
			title={each.info.name}
		/>
	);
	if (tabs.length === 0) return <CommandGroup title={messages.message("noneHere")}>{null}</CommandGroup>;
	if (found !== undefined)
		return (
			<CommandGroup title={messages.message(found.length === 0 ? "noneFound" : "models")}>
				{found.map((each) => item(each, each.providerLabel))}
			</CommandGroup>
		);
	return (
		<>
			{starred.length === 0 ? null : (
				<CommandGroup title={messages.message("favorites")}>
					{starred.map((each) => item(each, each.providerLabel))}
				</CommandGroup>
			)}
			{tabs.map(({ provider, label, models: offered }) => (
				<CommandGroup key={provider} title={messages.message("providerText", label)}>
					{offered.map((each) => item(each))}
				</CommandGroup>
			))}
		</>
	);
}
