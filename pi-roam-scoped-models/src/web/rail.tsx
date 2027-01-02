// The window's side: the favorites, the providers, and a way to add one.

import { Tooltip } from "@earendil-works/elanor-react";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { AddIcon, useMessages, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import { messages } from "../messages.ts";
import type { ProviderTab } from "../models.ts";
import { useArrows } from "./arrows.ts";
import { StarIcon } from "./icons.tsx";
import { Mark } from "./mark.tsx";
import styles from "./picker.module.css";

/** Undefined is the favorites: no provider's list. */
export const FAVORITES = undefined;
export type Tab = ProviderId | typeof FAVORITES;

export function Rail({
	tabs,
	open,
	searching,
	onOpen,
	onAdd,
	focusSearch,
}: {
	readonly tabs: readonly ProviderTab[];
	readonly open: Tab;
	/** The search goes over all of them, so none is open. */
	readonly searching: boolean;
	readonly onOpen: (tab: Tab) => void;
	readonly onAdd: (() => void) | undefined;
	readonly focusSearch: () => void;
}) {
	const { t } = useMessages(messages);
	const onArrows = useArrows({ key: "ArrowRight", leave: focusSearch });
	const first = searching ? FAVORITES : open;
	return (
		<div
			aria-label={t("providers")}
			aria-orientation="vertical"
			className={styles.rail}
			data-scoped-models-rail=""
			onKeyDown={onArrows}
			role="toolbar"
		>
			<div className={styles.railTabs}>
				<RailButton
					label={t("favorites")}
					name="favorites"
					onPress={() => onOpen(FAVORITES)}
					pressed={!searching && open === FAVORITES}
					reached={first === FAVORITES}
				>
					<StarIcon filled />
				</RailButton>
				<hr />
				{tabs.map((tab) => (
					<RailButton
						key={tab.provider}
						label={tab.label}
						name={tab.label}
						onPress={() => onOpen(tab.provider)}
						pressed={!searching && open === tab.provider}
						reached={first === tab.provider}
					>
						<Mark size="1.25rem" tab={tab} />
					</RailButton>
				))}
			</div>
			{onAdd === undefined ? null : (
				<RailButton label={t("addProvider")} name="add" onPress={onAdd} reached={false}>
					<AddIcon />
				</RailButton>
			)}
		</div>
	);
}

function RailButton({
	label,
	name,
	pressed,
	reached,
	onPress,
	children,
}: {
	readonly label: string;
	readonly name: string;
	readonly pressed?: boolean;
	/** Whether Tab stops at it; the arrows reach the others. */
	readonly reached: boolean;
	readonly onPress: () => void;
	readonly children: ReactNode;
}) {
	return (
		<Tooltip.Root disabled={useNarrowViewport()}>
			<Tooltip.Trigger
				render={
					<button
						aria-label={label}
						aria-pressed={pressed}
						className={styles.railButton}
						data-scoped-models-tab={name}
						onClick={onPress}
						tabIndex={reached ? 0 : -1}
						type="button"
					>
						{children}
					</button>
				}
			/>
			<Tooltip.Portal>
				<Tooltip.Positioner side="inline-start" sideOffset={8}>
					<Tooltip.Popup>{label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
