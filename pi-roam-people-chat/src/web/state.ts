// What the page keeps: whether the window is open, what was read and what is being written.

import type { PersonId, SessionId } from "@earendil-works/pi-roam/v1";
import { bool, str } from "@earendil-works/pi-roam/v1";
import { plugin, useHeld, useMe, usePageSlot, useScreenId } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useState } from "react";
import { type Lock, type Message, type MessageId, PeopleChat } from "../contract.ts";
import { messageKey, open } from "../sealing.ts";

const web = plugin("firstpick.people-chat");

/** Whether the window stays open over a wide transcript, per person and browser. */
export const OpenSlot = web.pageSlot<boolean>("open", { initial: false, stored: { version: 1, schema: bool() } });

/** The newest message seen in a session, per person and browser. */
const SeenSlot = web.pageSlot<string>("seen", { initial: "", stored: { version: 1, schema: str() } });

/** An unsent message, for the page's life. */
export const DraftSlot = web.pageSlot<string>("draft", { initial: "" });

/** What a person did for a request of the agent, until its reply is in: whether they sent messages. */
export const DoneSlot = web.pageSlot<boolean | undefined>("done", { initial: undefined });

/** A session's chat key and the salt of the lock it opens, in this page's memory alone. */
const KeySlot = web.pageSlot<{ readonly salt: string; readonly key: string } | undefined>("key", {
	initial: undefined,
});

/**
 * The key `lock` opens with, `""` while its password wasn't entered. A key of another lock is left alone, not dropped:
 * it may be the newer one, entered in another view of this page before this one heard of the new lock.
 */
export function useKey(session: SessionId, lock: Lock | null | undefined) {
	const [kept, setKey] = usePageSlot(KeySlot, session);
	return { key: kept !== undefined && kept.salt === lock?.salt ? kept.key : "", setKey };
}

const READ = ["list", "lock"] as const;

export function useChat(session: SessionId, place: "window" | "tab" | "request") {
	const screen = useScreenId();
	return useHeld(PeopleChat, { session, screen, place }, READ);
}
export type Chat = ReturnType<typeof useChat>;

/** The reader, once the page knows them. */
export function useReader(): PersonId | undefined {
	const me = useMe();
	return me?.kind === "person" ? me.person : undefined;
}

/** The ids of messages sort by when they were written. */
export function useSeen(session: SessionId) {
	const [seen, setSeen] = usePageSlot(SeenSlot, session);
	const mark = useCallback((id: string) => setSeen((before) => (id > before ? id : before)), [setSeen]);
	return { seen, mark };
}

export function unread(rows: readonly Message[], seen: string, me: PersonId): number {
	return rows.filter((row) => row.message > seen && row.person !== me).length;
}

export function usePageVisible(): boolean {
	const [visible, setVisible] = useState(() => document.visibilityState === "visible");
	useEffect(() => {
		const look = () => setVisible(document.visibilityState === "visible");
		document.addEventListener("visibilitychange", look);
		return () => document.removeEventListener("visibilitychange", look);
	}, []);
	return visible;
}

/** A message as opened on this page: its text, or `null` when it doesn't open. */
export type Texts = ReadonlyMap<MessageId, string | null>;
const NONE: Texts = new Map();

/** The texts of `rows` under chat key `key` (one for the component's life); a message is missing while it opens. */
export function useTexts(session: SessionId, rows: readonly Message[], key: string): Texts {
	const [texts, setTexts] = useState(NONE);
	useEffect(() => {
		const waiting = rows.filter(({ message }) => !texts.has(message));
		if (waiting.length === 0) return;
		let current = true;
		const all = waiting.map(async ({ message, person, box }) => {
			const own = messageKey(key, box.nonce, { session, writer: person });
			return [message, await own.then((made) => open(made, box)).catch(() => null)] as const;
		});
		void Promise.all(all).then((found) => {
			if (current) setTexts(new Map([...texts, ...found]));
		});
		return () => {
			current = false;
		};
	}, [session, rows, key, texts]);
	return texts;
}
