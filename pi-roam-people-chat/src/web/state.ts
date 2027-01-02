// What the page keeps: whether the window is open, what was read, what is being written, and the reader's private key.

import type { PersonId, SessionId } from "@earendil-works/pi-roam/v1";
import { bool, str } from "@earendil-works/pi-roam/v1";
import { plugin, useHeld, useMe, usePageSlot, useScreenId } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { type Box, type KeyId, type Message, type MessageId, PeopleChat } from "../contract.ts";
import { chatKeys, messageKey, open } from "../sealing.ts";

const web = plugin("firstpick.people-chat");

/** Whether the window stays open over a wide transcript, per person and browser. */
export const OpenSlot = web.pageSlot<boolean>("open", { initial: false, stored: { version: 1, schema: bool() } });

/** The newest message seen in a session, per person and browser. */
const SeenSlot = web.pageSlot<string>("seen", { initial: "", stored: { version: 1, schema: str() } });

/** An unsent message, for the page's life. */
export const DraftSlot = web.pageSlot<string>("draft", { initial: "" });

/** The draft as it was last sealed and sent, until the server answered it or the draft was edited. */
type Attempt = { readonly text: string; readonly epoch: KeyId; readonly box: Box };
export const AttemptSlot = web.pageSlot<Attempt | undefined>("attempt", { initial: undefined });

/** What a person did for a request of the agent, until its reply is in: whether they sent messages. */
export const DoneSlot = web.pageSlot<boolean | undefined>("done", { initial: undefined });

/**
 * The reader's private key and the id of its pair, for every chat of this page and in its memory alone: a stored one
 * would lie on the disk of the very machine an agent may work on. A module's variable, as page slots hold plain data and
 * this key can't be read out.
 */
type Private = { readonly id: KeyId; readonly key: CryptoKey };
let kept: Private | undefined;
const listeners = new Set<() => void>();
const follow = (listener: () => void) => {
	listeners.add(listener);
	return () => listeners.delete(listener);
};
const setPrivate = (next: Private | undefined): void => {
	kept = next;
	for (const listener of listeners) listener();
};
export const usePrivate = () => [useSyncExternalStore(follow, () => kept), setPrivate] as const;

const READ = ["list", "me", "epochs", "grants", "readers", "stale"] as const;

export function useChat(session: SessionId, place: "window" | "tab" | "request") {
	const screen = useScreenId();
	return useHeld(PeopleChat, { session, screen, place }, READ);
}
export type Chat = ReturnType<typeof useChat>;
export type HeldChat = Extract<Chat, { readonly kind: "ready" }>["held"];

/** The chat's keys this page has. `of`: what they were worked out from; `keys` is missing one that isn't given. */
export type ChatKeys = { readonly of: string; readonly keys: ReadonlyMap<KeyId, string> };

/**
 * The chat's keys, opened with the reader's private one; `undefined` while that is locked, or they were never worked
 * out. While they change, the ones before stay: `isCurrent` tells.
 */
export function useChatKeys(session: SessionId, held: HeldChat | undefined): ChatKeys | undefined {
	const person = useReader();
	const [mine] = usePrivate();
	const [found, setFound] = useState<ChatKeys>();
	const data = held?.data;
	const of = data === undefined ? undefined : versionOf(data);
	const unlocked = mine !== undefined && mine.id === data?.me?.id ? mine.key : undefined;
	// biome-ignore lint/correctness/useExhaustiveDependencies: `of` says when the epochs or the grants changed.
	useEffect(() => {
		if (unlocked === undefined) return setFound(undefined);
		if (data === undefined || of === undefined || person === undefined) return;
		let current = true;
		void chatKeys(unlocked, data.epochs, data.grants, { session, person })
			.catch(() => new Map<KeyId, string>())
			.then((keys) => {
				if (current) setFound({ of, keys });
			});
		return () => {
			current = false;
		};
	}, [unlocked, of, person, session]);
	return unlocked === undefined ? undefined : found;
}

const versionOf = ({ me, epochs, grants }: Pick<HeldChat["data"], "me" | "epochs" | "grants">) =>
	JSON.stringify([me?.id, epochs.map(({ epoch }) => epoch), grants.map(({ epoch, box }) => [epoch, box.data])]);

export const isCurrent = (found: ChatKeys | undefined, { data }: HeldChat): boolean => found?.of === versionOf(data);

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
	return rows.filter((row) => row.kind === "said" && row.message > seen && row.person !== me).length;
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

/** The texts of `rows`; a message is missing while it opens, or while the page doesn't have its key. */
export function useTexts(session: SessionId, rows: readonly Message[], keys: ChatKeys["keys"]): Texts {
	const [texts, setTexts] = useState(NONE);
	useEffect(() => {
		const waiting = rows.flatMap((row) => {
			const key = keys.get(row.epoch);
			return row.kind === "said" && key !== undefined && !texts.has(row.message) ? [{ ...row, key }] : [];
		});
		if (waiting.length === 0) return;
		let current = true;
		const all = waiting.map(async ({ message, person, box, key }) => {
			const own = messageKey(key, box.nonce, { session, writer: person });
			return [message, await own.then((made) => open(made, box)).catch(() => null)] as const;
		});
		void Promise.all(all).then((found) => {
			if (current) setTexts(new Map([...texts, ...found]));
		});
		return () => {
			current = false;
		};
	}, [session, rows, keys, texts]);
	return texts;
}
