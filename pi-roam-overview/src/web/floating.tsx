// The card over the chat: the title bar's toggle, and the card itself, an overlay inside the transcript at its top
// end, which moves nothing in the chat. Over a wide transcript it stays open; over a narrow one it opens on the
// toggle and closes on a press outside.

import { IconButton } from "@earendil-works/elanor-react";
import { type Command, createPortal, useCommand, useMessages, ViewAgendaIcon } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import type { SideCommandsProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef, useState } from "react";
import { messages } from "../messages.ts";
import { overviewPlugin } from "../plugin.ts";
import { OverviewCard } from "./card.tsx";
import styles from "./overview.module.css";
import { setPrefs, usePrefs } from "./prefs.ts";

export const ToggleOverview: Command = {
	id: overviewPlugin.id("toggle"),
	title: messages.message("toggle"),
	icon: ViewAgendaIcon,
};

/** A transcript this wide keeps the card open over it. */
const WIDE = 880;

export function Floating({ session, conversation }: SideCommandsProps<undefined>) {
	const { t } = useMessages(messages);
	const { inline } = usePrefs();
	const [popped, setPopped] = useState(false);
	const marker = useRef<HTMLTemplateElement>(null);
	const [transcript, setTranscript] = useState<HTMLElement>();
	const [wide, setWide] = useState(false);
	// The conversation's transcript, found again as it loads and as panes come and go.
	useEffect(() => {
		const frame = marker.current?.parentElement;
		if (!frame) return;
		const look = () => {
			const found = [...frame.querySelectorAll<HTMLElement>(`[data-transcript="${CSS.escape(conversation)}"]`)].find(
				(each) => each.getClientRects().length > 0,
			);
			setTranscript(found);
			setWide(found !== undefined && found.clientWidth >= WIDE);
		};
		look();
		const timer = setInterval(look, 300);
		window.addEventListener("resize", look);
		return () => {
			clearInterval(timer);
			window.removeEventListener("resize", look);
		};
	}, [conversation]);
	// The card is positioned within the transcript.
	useEffect(() => {
		if (transcript === undefined) return;
		const before = transcript.style.position;
		transcript.style.position = "relative";
		return () => {
			transcript.style.position = before;
		};
	}, [transcript]);
	const open = wide ? inline : popped;
	const toggle = () => (wide ? setPrefs({ inline: !inline }) : setPopped((now) => !now));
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
	return (
		<>
			<template ref={marker} />
			<TitleBarItem id={overviewPlugin.id("toggle")}>
				<IconButton
					aria-label={t("toggle")}
					aria-pressed={open}
					data-overview-toggle=""
					onClick={toggle}
					title={t("toggle")}
				>
					<ViewAgendaIcon />
				</IconButton>
			</TitleBarItem>
			{open && transcript !== undefined
				? createPortal(
						<aside
							aria-label={t("title")}
							className={styles.float}
							data-overview-float={wide ? "inline" : "popover"}
						>
							<OverviewCard conversation={conversation} session={session} />
						</aside>,
						transcript,
					)
				: null}
		</>
	);
}
