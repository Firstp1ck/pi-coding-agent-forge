// The title bar's three buttons (the overview, the terminal drawer, the right panel) and the card itself, an overlay
// inside the transcript at its top end, which moves nothing in the chat. Over a wide transcript it stays open; over a
// narrow one it opens on the toggle and closes on a press outside. A start screen has the overlay too (`start.tsx`).

import { IconButton } from "@earendil-works/elanor-react";
import {
	type Command,
	createPortal,
	useCommand,
	useCommandKeys,
	useMessages,
	ViewAgendaIcon,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { type SideCommandsProps, useOpenConversation, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { messages } from "../messages.ts";
import { overviewPlugin } from "../plugin.ts";
import { OverviewCard } from "./card.tsx";
import { DrawerIcon, PanelIcon } from "./icons.tsx";
import styles from "./overview.module.css";
import { type Part, SurfacesPane, tell, useArea } from "./panels.ts";
import { setPrefs, usePrefs } from "./prefs.ts";

export const ToggleOverview: Command = {
	id: overviewPlugin.id("toggle"),
	title: messages.message("toggle"),
	icon: ViewAgendaIcon,
};

export const ToggleDrawer: Command = {
	id: overviewPlugin.id("toggle-drawer"),
	title: messages.message("toggleDrawer"),
	icon: DrawerIcon,
	keys: ["mod+j"],
};

export const TogglePanel: Command = {
	id: overviewPlugin.id("toggle-panel"),
	title: messages.message("togglePanel"),
	icon: PanelIcon,
	keys: ["mod+alt+b"],
};

export const OpenSurface: Command = {
	id: overviewPlugin.id("open-surface"),
	title: messages.message("openSurface"),
	icon: PanelIcon,
};

/** A transcript this wide keeps the card open over it. */
const WIDE = 880;

/** The conversation's transcript in view, found again as it loads and as panes come and go. */
const transcriptOf = (marker: Element, conversation: string) =>
	[
		...(marker.parentElement?.querySelectorAll<HTMLElement>(`[data-transcript="${CSS.escape(conversation)}"]`) ?? []),
	].find((each) => each.getClientRects().length > 0);

export function Floating({ session, conversation }: SideCommandsProps<undefined>) {
	const place = useCallback(
		(marker: Element) => {
			const over = transcriptOf(marker, conversation);
			return over && { over, wide: over.clientWidth >= WIDE };
		},
		[conversation],
	);
	const openConversation = useOpenConversation();
	return (
		<>
			<Overlay place={place} reveal={openConversation && (() => openConversation(conversation))}>
				<OverviewCard conversation={conversation} session={session} />
			</Overlay>
			<PartButtons session={session} />
		</>
	);
}

/** What the card lies over, and whether it is wide enough to keep it open there. */
type Placed = { readonly over: HTMLElement; readonly wide: boolean };

/** The card's button, its command and the card itself, over what `place` finds from where this renders. */
export function Overlay({
	place,
	reveal,
	corner = false,
	children,
}: {
	readonly place: (marker: Element) => Placed | undefined;
	/** Brings what the card lies over into view, where another view covers it (a phone shows one at a time). */
	readonly reveal?: (() => void) | undefined;
	/** The view has no part in the title bar: the button stands in its corner, the card below it. */
	readonly corner?: boolean;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const { inline } = usePrefs();
	const [popped, setPopped] = useState(false);
	const marker = useRef<HTMLTemplateElement>(null);
	const [over, setOver] = useState<HTMLElement>();
	const [wide, setWide] = useState(false);
	/** The card was asked for over another view: it opens once what it lies over shows. */
	const revealing = useRef(false);
	useEffect(() => {
		const look = () => {
			const placed = marker.current === null ? undefined : place(marker.current);
			setOver(placed?.over);
			setWide(placed?.wide === true);
			if (placed === undefined || !revealing.current) return;
			revealing.current = false;
			if (placed.wide) setPrefs({ inline: true });
			else setPopped(true);
		};
		look();
		const timer = setInterval(look, 300);
		window.addEventListener("resize", look);
		return () => {
			clearInterval(timer);
			window.removeEventListener("resize", look);
		};
	}, [place]);
	// The card is positioned within it.
	useEffect(() => {
		if (over === undefined) return;
		const before = over.style.position;
		over.style.position = "relative";
		return () => {
			over.style.position = before;
		};
	}, [over]);
	const open = over !== undefined && (wide ? inline : popped);
	const toggle = () => {
		if (over === undefined && reveal !== undefined) {
			revealing.current = true;
			reveal();
		} else if (wide) setPrefs({ inline: !inline });
		else setPopped((now) => !now);
	};
	useCommand(ToggleOverview, toggle);
	useEffect(() => {
		if (wide || !popped) return;
		const close = (event: Event) => {
			const target = event.target as Element;
			if (
				event instanceof KeyboardEvent
					? event.key !== "Escape"
					: target.closest("[data-overview-float], [data-overview-toggle], [data-overview-menu]")
			)
				return;
			setPopped(false);
		};
		document.addEventListener("pointerdown", close);
		document.addEventListener("keydown", close);
		return () => {
			document.removeEventListener("pointerdown", close);
			document.removeEventListener("keydown", close);
		};
	}, [wide, popped]);
	const button = (
		<IconButton
			aria-label={t("toggle")}
			aria-pressed={open}
			className={styles.toggle}
			data-overview-toggle=""
			onClick={toggle}
			title={t("toggle")}
		>
			<ViewAgendaIcon />
		</IconButton>
	);
	return (
		<>
			<template ref={marker} />
			{corner ? (
				over && createPortal(<div className={styles.corner}>{button}</div>, over)
			) : (
				<TitleBarItem id={overviewPlugin.id("toggle")}>{button}</TitleBarItem>
			)}
			{open
				? createPortal(
						<aside
							aria-label={t("title")}
							className={styles.float}
							data-below={corner ? "" : undefined}
							data-overview-float={wide ? "inline" : "popover"}
						>
							{children}
						</aside>,
						over,
					)
				: null}
		</>
	);
}

/** The drawer's and the panel's buttons and commands, where the session's area is a pane grid (not on a phone, which has
 * the launcher's command alone). */
function PartButtons({ session }: Pick<SideCommandsProps<undefined>, "session">) {
	const side = useSessionSide();
	const key = side?.area;
	const controls = useArea(key)?.controls;
	useLayoutEffect(() => {
		if (key === undefined) return;
		tell(key, { session });
		return () => tell(key, { session: undefined });
	}, [key, session]);
	useCommand(ToggleDrawer, controls && (() => controls.toggle("drawer")));
	useCommand(TogglePanel, controls && (() => controls.toggle("panel")));
	useCommand(OpenSurface, controls ? () => controls.openLauncher() : side && (() => side.open(SurfacesPane)));
	if (controls === undefined) return null;
	const button = (part: Part, command: Command, icon: ReactNode) => (
		<TitleBarItem id={command.id}>
			<PartButton command={command} on={controls.shown[part]} onPress={() => controls.toggle(part)}>
				{icon}
			</PartButton>
		</TitleBarItem>
	);
	return (
		<>
			{button("drawer", ToggleDrawer, <DrawerIcon />)}
			{button("panel", TogglePanel, <PanelIcon />)}
		</>
	);
}

function PartButton({
	command,
	on,
	onPress,
	children,
}: {
	readonly command: Command;
	readonly on: boolean;
	readonly onPress: () => void;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const keys = useCommandKeys(command);
	const name = t(command === ToggleDrawer ? "toggleDrawer" : "togglePanel");
	return (
		<IconButton
			aria-label={name}
			aria-pressed={on}
			className={styles.toggle}
			data-overview-part={command === ToggleDrawer ? "drawer" : "panel"}
			onClick={onPress}
			title={keys === null ? name : `${name} (${keys})`}
		>
			{children}
		</IconButton>
	);
}
