// The title bar's button and the window, an overlay inside the transcript at its bottom start: the Overview plugin's
// card is at the top end, so both can be open. Over a wide transcript it stays open; over a narrow one it opens on the
// button and closes on a press outside.

import { IconButton } from "@earendil-works/elanor-react";
import {
	type Command,
	createPortal,
	GroupIcon,
	useCommand,
	useMessages,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { type SideCommandsProps, useOpenConversation } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef, useState } from "react";
import { messages } from "../messages.ts";
import { peopleChatPlugin } from "../plugin.ts";
import styles from "./chat.module.css";
import { ChatView } from "./chat-view.tsx";
import { focusField } from "./focus.ts";
import { Keeper } from "./keeper.tsx";
import { OpenSlot, unread, useChat, useReader, useSeen } from "./state.ts";

export const ToggleChat: Command = {
	id: peopleChatPlugin.id("toggle"),
	title: messages.message("toggle"),
	icon: GroupIcon,
};

/** A transcript this wide keeps the window open over it. */
const WIDE = 880;

export function Floating({ session, conversation }: SideCommandsProps<undefined>) {
	const { t } = useMessages(messages);
	const chat = useChat(session, "window");
	const me = useReader();
	const { seen } = useSeen(session);
	const [kept, setKept] = usePageSlot(OpenSlot);
	const [popped, setPopped] = useState(false);
	const marker = useRef<HTMLTemplateElement>(null);
	const { transcript, wide } = useTranscript(marker, conversation);
	const openConversation = useOpenConversation();
	/** Asked for while no transcript shows, as behind another view on a phone: it opens once one does. */
	const [revealing, setRevealing] = useState(false);
	const shows = transcript !== undefined && (wide ? kept : popped);
	const toggle = () => {
		// Looked at again here: the transcript found last may have been covered a moment ago.
		if (transcript === undefined || transcript.getClientRects().length === 0) {
			setRevealing(true);
			openConversation?.(conversation);
		} else if (wide) setKept(!kept);
		else setPopped(!popped);
	};
	useEffect(() => {
		if (!revealing || transcript === undefined) return;
		setRevealing(false);
		if (wide) setKept(true);
		else setPopped(true);
	}, [revealing, transcript, wide, setKept]);
	useCommand(ToggleChat, toggle);
	const card = useRef<HTMLElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const pressed = useRef(false);
	const press = () => {
		pressed.current = true;
		toggle();
	};
	// Opened or closed by hand, the focus follows; a window open from the start takes none. With a touch screen the
	// window itself gets it: a field would raise the keyboard.
	useEffect(() => {
		if (!pressed.current) return;
		pressed.current = false;
		if (!shows) return button.current?.focus();
		focusField(card.current);
	}, [shows]);
	// The window is placed within the transcript, which ends above Pi's message box. An attribute, as the Overview
	// plugin sets and takes back the element's own `position`.
	useEffect(() => {
		transcript?.setAttribute("data-people-chat-over", "");
		return () => transcript?.removeAttribute("data-people-chat-over");
	}, [transcript]);
	useEffect(() => {
		if (wide || !popped) return;
		const outside = (event: PointerEvent) => {
			if (!(event.target as Element).closest("[data-people-chat], [data-people-chat-toggle]")) setPopped(false);
		};
		const key = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			pressed.current = card.current?.contains(document.activeElement) === true;
			setPopped(false);
		};
		document.addEventListener("pointerdown", outside);
		document.addEventListener("keydown", key);
		return () => {
			document.removeEventListener("pointerdown", outside);
			document.removeEventListener("keydown", key);
		};
	}, [wide, popped]);
	const list = chat.kind === "ready" ? chat.held.data.list : undefined;
	const count = list === undefined || me === undefined ? 0 : unread(list.rows, seen, me);
	const name =
		count === 0 ? t("toggle") : t("toggleNew", `${count}${list?.moreAfter && count === list.rows.length ? "+" : ""}`);
	return (
		<>
			<template ref={marker} />
			{chat.kind === "ready" ? <Keeper held={chat.held} session={session} /> : null}
			<TitleBarItem id={ToggleChat.id}>
				<span className={styles.toggle}>
					<IconButton
						aria-label={name}
						aria-pressed={shows}
						data-people-chat-toggle=""
						onClick={press}
						ref={button}
						title={name}
					>
						<GroupIcon />
					</IconButton>
					{count > 0 ? <span aria-hidden="true" className={styles.dot} data-people-chat-new={count} /> : null}
				</span>
			</TitleBarItem>
			{shows
				? createPortal(
						<aside aria-label={t("title")} className={styles.float} data-people-chat="" ref={card} tabIndex={-1}>
							<ChatView chat={chat} onClose={press} session={session} />
						</aside>,
						transcript,
					)
				: null}
		</>
	);
}

type Found = {
	readonly transcript: HTMLElement | undefined;
	readonly wide: boolean;
};

/** The conversation's transcript on the page, found again as it loads and as panes come and go. */
function useTranscript(marker: { readonly current: HTMLElement | null }, conversation: string) {
	const [found, setFound] = useState<Found>({ transcript: undefined, wide: false });
	useEffect(() => {
		const frame = marker.current?.parentElement;
		if (!frame) return;
		const look = () => {
			const transcript = [
				...frame.querySelectorAll<HTMLElement>(`[data-transcript="${CSS.escape(conversation)}"]`),
			].find((each) => each.getClientRects().length > 0);
			const wide = transcript !== undefined && transcript.clientWidth >= WIDE;
			setFound((now) => (now.transcript === transcript && now.wide === wide ? now : { transcript, wide }));
		};
		look();
		const timer = setInterval(look, 300);
		return () => clearInterval(timer);
	}, [marker, conversation]);
	return found;
}
