// The rail's foot over the host's model (`RailFootView`, a supported replacement): Settings, Inbox and things at the
// start, then what other plugins add (`FootActions`), Home at the end. Collapsed, they stand in a column, and Expand stands at the rail's top,
// where the open sidebar has its collapse control.

import { IconButton, Sidebar, Tooltip } from "@earendil-works/elanor-react";
import { messages as coding } from "@earendil-works/pi-roam/v1/coding";
import { homePath, PiMark, useLinkHref, useMessages, useMessageText, useRegistry } from "@earendil-works/pi-roam/v1/web";
import type { RailFootModel } from "@earendil-works/pi-roam/v1/web/coding";
import { type ReactElement, type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { type Collapse, useCollapse } from "./collapse.ts";
import { FootActions } from "./contract.web.ts";
import styles from "./foot.module.css";
import { Icon } from "./icon.tsx";

/** The host's turn of its things switch: what a press in each state shows next. */
const TURN = {
	none: { next: "content", label: "showContent" },
	content: { next: "all", label: "showAllThings" },
	all: { next: "none", label: "hideThings" },
} as const;

export function Foot({ model, collapse }: { readonly model: RailFootModel; readonly collapse: Collapse }) {
	const { t } = useMessages(coding);
	const text = useMessageText();
	const href = useLinkHref();
	const { frame, settings, inbox, things } = model;
	const compact = frame.kind === "sidebar" && frame.collapsed;
	const foot = useRef<HTMLDivElement>(null);
	const slot = useExpandSlot(foot, compact);
	useLayoutEffect(() => {
		void compact;
		void slot;
		collapse.settle();
	}, [collapse, compact, slot]);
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
	const added = (useRegistry(FootActions) ?? []).map(({ part, title, icon: Added, run }) => (
		<Tip key={part} label={text(title)} side={side}>
			<IconButton aria-label={text(title)} data-thread-foot-action={part} density="compact" hierarchy="tertiary" onClick={run}>
				<span aria-hidden="true" className={styles.added}>
					<Added />
				</span>
			</IconButton>
		</Tip>
	));
	const home = (
		<Tip label={t("home")} side={side}>
			<a aria-label={t("home")} className={styles.home} data-coding-pi-mark="" href={href(homePath([]))}>
				<PiMark size={14} />
			</a>
		</Tip>
	);
	if (compact) {
		const expand = <Expand collapse={collapse} label={t("expandRail")} />;
		return (
			<div className={`${styles.foot} ${styles.compact}`} data-coding-rail-foot="" ref={foot}>
				{box}
				{gear}
				{added}
				{slot === undefined ? null : slot === null ? expand : createPortal(expand, slot)}
				{home}
			</div>
		);
	}
	const turn = TURN[things.shown];
	const label = t(turn.label);
	return (
		<div className={styles.foot} data-coding-rail-foot="" ref={foot}>
			{gear}
			{box}
			<Tip label={label} side={side}>
				<IconButton
					aria-label={label}
					data-coding-things-switch={things.shown}
					density="compact"
					hierarchy="tertiary"
					onClick={() => things.show(turn.next)}
				>
					<Icon name="layers" />
				</IconButton>
			</Tip>
			{added}
			{home}
		</div>
	);
}

/**
 * A place for Expand above the compact rail's New and Search, which have no extension point: an element of our own before
 * the host's, first for the eye and for Tab. `undefined` until looked for; `null` where the host's markup has no such
 * place, and Expand stays in the foot.
 */
function useExpandSlot(foot: RefObject<HTMLElement | null>, compact: boolean): HTMLElement | null | undefined {
	const [slot, setSlot] = useState<HTMLElement | null>();
	useLayoutEffect(() => {
		if (!compact) return;
		const top = foot.current?.closest("[data-coding-sidebar]")?.querySelector("[data-coding-compact-top]");
		const made = top ? document.createElement("div") : null;
		if (made !== null) {
			made.dataset.threadSidebarExpand = "";
			top?.before(made);
		}
		setSlot(made);
		return () => {
			made?.remove();
			setSlot(undefined);
		};
	}, [foot, compact]);
	return slot;
}

function Expand({ collapse, label }: { readonly collapse: Collapse; readonly label: string }) {
	const ref = useCollapse(collapse, "collapsed");
	return (
		<Sidebar.Trigger
			aria-expanded={false}
			aria-label={label}
			aria-pressed={undefined}
			className={styles.expand}
			data-coding-rail-collapse=""
			onClick={() => collapse.pass("open")}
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
