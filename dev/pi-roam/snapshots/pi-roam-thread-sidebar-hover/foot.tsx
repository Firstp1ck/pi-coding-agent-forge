// The rail's foot over the host's model (`RailFootView`, a supported replacement): Settings, Inbox and things at the
// start, Home at the end. Collapsed, it has Inbox, Settings, Expand and Home in a column, as the host's.

import { IconButton, Sidebar, Tooltip } from "@earendil-works/elanor-react";
import { messages as coding } from "@earendil-works/pi-roam/v1/coding";
import { homePath, PiMark, useLinkHref, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import type { RailFootModel } from "@earendil-works/pi-roam/v1/web/coding";
import { type ReactElement, type ReactNode, useLayoutEffect } from "react";
import { type Collapse, useCollapse } from "./collapse.ts";
import styles from "./foot.module.css";
import { Icon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { View } from "./state.ts";

/** The host's turn of its things switch: what a press in each state shows next. */
const TURN = {
	none: { next: "content", label: "showContent" },
	content: { next: "all", label: "showAllThings" },
	all: { next: "none", label: "hideThings" },
} as const;

export function Foot({ model, collapse }: { readonly model: RailFootModel; readonly collapse: Collapse }) {
	const { t } = useMessages(coding);
	const own = useMessages(messages).t;
	const href = useLinkHref();
	const [view, setView] = usePageSlot(View);
	const { frame, settings, inbox, things } = model;
	const compact = frame.kind === "sidebar" && frame.collapsed;
	useLayoutEffect(() => {
		void compact;
		collapse.settle();
	}, [collapse, compact]);
	const side = compact ? "inline-end" : "top";
	const gear =
		settings === undefined ? null : (
			<Tip label={t("settings")} side={side}>
				<IconButton
					aria-label={t("settings")}
					aria-pressed={settings.pressed}
					data-coding-pi-settings={settings.pressed ? "on" : "off"}
					density="compact"
					hierarchy="tertiary"
					onClick={settings.toggle}
				>
					<Icon name="settings" />
				</IconButton>
			</Tip>
		);
	const box =
		inbox === undefined ? null : (
			<Tip label={inbox.tip} side={side}>
				<IconButton
					aria-current={inbox.pressed ? "page" : undefined}
					aria-label={inbox.label}
					aria-pressed={inbox.pressed}
					data-coding-inbox-entry=""
					density="compact"
					hierarchy="tertiary"
					onClick={inbox.toggle}
				>
					<Icon name="inbox" />
					{inbox.waiting ? <span aria-hidden="true" className={styles.dot} data-coding-inbox-badge="" /> : null}
				</IconButton>
			</Tip>
		);
	const home = (
		<Tip label={t("home")} side={side}>
			<a aria-label={t("home")} className={styles.home} data-coding-pi-mark="" href={href(homePath([]))}>
				<PiMark size={14} />
			</a>
		</Tip>
	);
	if (compact)
		return (
			<div className={`${styles.foot} ${styles.compact}`} data-coding-rail-foot="">
				{box}
				{gear}
				<Expand collapse={collapse} label={t("expandRail")} />
				{home}
			</div>
		);
	// Things show in the project folders: from the thread list, the same button leads there with all of them shown.
	const flat = view === "threads";
	const label = flat ? own("showFolders") : t(TURN[things.shown].label);
	return (
		<div className={styles.foot} data-coding-rail-foot="">
			{gear}
			{box}
			<Tip label={label} side={side}>
				<IconButton
					aria-label={label}
					data-coding-things-switch={things.shown}
					density="compact"
					hierarchy="tertiary"
					onClick={() => {
						if (flat) setView("folders");
						things.show(flat ? "all" : TURN[things.shown].next);
					}}
				>
					<Icon name="layers" />
				</IconButton>
			</Tip>
			{home}
		</div>
	);
}

function Expand({ collapse, label }: { readonly collapse: Collapse; readonly label: string }) {
	const ref = useCollapse(collapse, "foot");
	return (
		<Sidebar.Trigger
			aria-expanded={false}
			aria-label={label}
			aria-pressed={undefined}
			className={styles.expand}
			data-coding-rail-collapse=""
			onClick={() => collapse.pass("top")}
			ref={ref}
		>
			<Icon name="panel" />
		</Sidebar.Trigger>
	);
}

function Tip({
	label,
	side,
	children,
}: {
	readonly label: string;
	readonly side: "top" | "inline-end";
	readonly children: ReactElement;
}): ReactNode {
	return (
		<Tooltip.Root>
			<Tooltip.Trigger render={children} />
			<Tooltip.Portal>
				<Tooltip.Positioner side={side}>
					<Tooltip.Popup>{label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
