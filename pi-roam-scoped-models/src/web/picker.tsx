// The model picker wherever Pi Roam draws one (`ModelPicker`): one button with the model and its thinking level, which
// opens the window (window.tsx). In a toolbar (`ghost`), a form (`field`) or a settings list (`rows`); plain text where
// the choice can't be changed.

import { Skeleton } from "@earendil-works/elanor-react";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { AddThing, Popover, useMessages, usePopup, ValueRow, WarningIcon } from "@earendil-works/pi-roam/v1/web";
import type { ModelPickerProps } from "@earendil-works/pi-roam/v1/web/providers";
import { type ReactNode, useImperativeHandle, useMemo, useRef, useState } from "react";
import { levelRunAt } from "../levels.ts";
import { messages } from "../messages.ts";
import { type Listed, type ProviderTab, tabsOf } from "../models.ts";
import { type CloseReason, useCloseFocus } from "./close-focus.ts";
import { useFavorites } from "./favorites.ts";
import { hasLogo, Mark } from "./mark.tsx";
import styles from "./picker.module.css";
import { ModelWindow } from "./window.tsx";

/** The chosen model where it is offered. */
export type Chosen = { readonly tab: ProviderTab; readonly model: Listed };

export function ScopedModelPicker({ models, variant = "field", ...props }: ModelPickerProps) {
	const { t } = useMessages(messages);
	const { value, onChange } = props;
	const tabs = useMemo(() => (models === undefined ? undefined : tabsOf(models)), [models]);
	const chosen = useMemo((): Chosen | undefined => {
		const tab = tabs?.find(({ provider }) => provider === value?.provider);
		const model = tab?.models.find(({ info }) => info.model === value?.model);
		return tab === undefined || model === undefined ? undefined : { tab, model };
	}, [tabs, value?.provider, value?.model]);
	const place = (state: string, content: ReactNode) =>
		variant === "rows" ? (
			<ValueRow control={content} data={{ "data-providers-picker": state }} label={t("model")} />
		) : (
			content
		);
	if (tabs === undefined)
		return place(
			"loading",
			<button
				className={styles.trigger}
				data-providers-picker="loading"
				data-variant={variant}
				disabled
				type="button"
			>
				<Skeleton>Claude Opus 5.5 Medium</Skeleton>
			</button>,
		);
	if (onChange === undefined) {
		// The composer says above its field that there is no model.
		if (tabs.length === 0 && value === null && variant === "ghost") return null;
		return place(
			"read",
			<span className={styles.trigger} data-providers-picker="read" data-variant={variant}>
				<Choice chosen={chosen} none={t("noModelChosen")} value={value} variant={variant} />
			</span>,
		);
	}
	return place("pick", <Pick {...props} chosen={chosen} onChange={onChange} tabs={tabs} variant={variant} />);
}

type PickProps = Omit<ModelPickerProps, "models" | "variant" | "onChange"> & {
	readonly variant: NonNullable<ModelPickerProps["variant"]>;
	readonly onChange: NonNullable<ModelPickerProps["onChange"]>;
	readonly tabs: readonly ProviderTab[];
	readonly chosen: Chosen | undefined;
};

/** Without a mouse, opening must not raise the keyboard: the window takes the focus, not its search. */
export const TOUCH = "(pointer: coarse)";

function Pick({ tabs, chosen, value, onChange, onNone, returnFocus, variant, addProvidersAt, ref }: PickProps) {
	const { t } = useMessages(messages);
	const own = usePopup();
	// Held with the button, so the window opens on the favorites without a wait.
	const mine = useFavorites();
	const search = useRef<HTMLInputElement>(null);
	const focus = useCloseFocus(returnFocus);
	const [adding, setAdding] = useState(false);
	const { onOpenChange } = own;
	const popup = useMemo(
		() => ({
			...own,
			onOpenChange: (open: boolean, details?: { readonly event: Event; readonly reason?: CloseReason }) => {
				onOpenChange(open, details);
				if (!open) focus.closed(details?.reason);
			},
		}),
		[own, onOpenChange, focus],
	);
	useImperativeHandle(ref, () => ({ open: () => onOpenChange(true) }), [onOpenChange]);
	const close = () => {
		onOpenChange(false);
		focus.closed("escape-key");
	};
	const named =
		value === null
			? t("chooseModel")
			: chosen === undefined
				? t("trigger", value.model, t("unavailable"))
				: t("trigger", chosen.model.info.name, chosen.tab.label);
	const level = levelOf(value, chosen);
	return (
		<>
			<Popover.Root popup={popup}>
				<Popover.Trigger
					aria-label={level === undefined ? named : t("withLevel", named, t(level))}
					className={styles.trigger}
					data-providers-model-trigger=""
					data-providers-picker="pick"
					data-variant={variant}
				>
					<Choice chosen={chosen} none={t("chooseModel")} value={value} variant={variant} />
				</Popover.Trigger>
				<Popover.Portal>
					<Popover.Positioner
						align={variant === "rows" ? "end" : "start"}
						// Above or below, lower if need be: at the side it would cover the composer.
						collisionAvoidance={{ fallbackAxisSide: "none" }}
						collisionPadding={8}
						side={variant === "ghost" ? "top" : "bottom"}
						sideOffset={4}
					>
						<Popover.Popup
							aria-label={t("chooseModel")}
							className={styles.popup}
							data-scoped-models=""
							finalFocus={focus.finalFocus}
							initialFocus={() => (matchMedia(TOUCH).matches ? focus.popup.current : search.current)}
							ref={focus.popup}
						>
							<ModelWindow
								chosen={chosen}
								mine={mine}
								onAdd={
									addProvidersAt === undefined
										? undefined
										: () => {
												onOpenChange(false);
												setAdding(true);
											}
								}
								onChange={onChange}
								onClose={close}
								onNone={onNone}
								search={search}
								tabs={tabs}
								value={value}
							/>
						</Popover.Popup>
					</Popover.Positioner>
				</Popover.Portal>
			</Popover.Root>
			{adding && addProvidersAt !== undefined ? (
				<AddThing
					kind={ModelProvider}
					onAdded={() => setAdding(false)}
					onClose={() => setAdding(false)}
					workspace={addProvidersAt}
				/>
			) : null}
		</>
	);
}

/** The level a choice runs at, its own where its model is gone; undefined where there is none to show. */
function levelOf(value: ModelPickerProps["value"], chosen: Chosen | undefined) {
	if (value === null || chosen?.model.info.reasoning === false) return undefined;
	return levelRunAt(value.thinking, chosen?.model.info);
}

function Choice({
	value,
	chosen,
	none,
	variant,
}: {
	readonly value: ModelPickerProps["value"];
	readonly chosen: Chosen | undefined;
	readonly none: string;
	readonly variant: PickProps["variant"];
}) {
	const { t } = useMessages(messages);
	const level = levelOf(value, chosen);
	return (
		<>
			{chosen === undefined ? null : <Mark size="1rem" tab={chosen.tab} />}
			{/* The composer says itself that the model is gone. */}
			{value !== null && chosen === undefined && variant !== "ghost" ? (
				<WarningIcon aria-label={t("unavailable")} />
			) : null}
			<span className={styles.name} data-providers-name="">
				{chosen?.model.info.name ?? value?.model ?? none}
			</span>
			{chosen === undefined || hasLogo(chosen.tab) ? null : (
				<span className={styles.provider}>{chosen.tab.label}</span>
			)}
			{level === undefined ? null : (
				<span className={styles.level} data-providers-thinking="">
					{t(level)}
				</span>
			)}
		</>
	);
}
