// The chat itself, in the window and in the side tab: the messages, the field, and picking messages for the agent.
// Picking and sending are two steps, so no single press hands anything to the agent.

import { Button, IconButton } from "@earendil-works/elanor-react";
import { type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import { SessionPresence } from "@earendil-works/pi-roam/v1/sessions";
import {
	ArrowUpwardIcon,
	CloseIcon,
	ErrorLine,
	LockIcon,
	SmartToyIcon,
	useAction,
	useHeld,
	useMessages,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type Lock, type Message, type MessageId, SHARE_MAX, TEXT_MAX } from "../contract.ts";
import { messages } from "../messages.ts";
import { messageKey, seal } from "../sealing.ts";
import styles from "./chat.module.css";
import { focusField, useFocusKept } from "./focus.ts";
import { Gate } from "./gate.tsx";
import { type Chat, DraftSlot, type Texts, useKey, usePageVisible, useReader, useSeen, useTexts } from "./state.ts";

type Props = {
	readonly session: SessionId;
	readonly chat: Chat;
	readonly onClose?: () => void;
	/** The agent asked: the chat opens ready to pick. Called once messages were sent, or a new chat was started. */
	readonly onAnswered?: (shared: boolean) => void;
};

export function ChatView({ session, chat, onClose, onAnswered }: Props) {
	const { t } = useMessages(messages);
	const held = chat.kind === "ready" ? chat.held : undefined;
	const lock = held?.data.lock;
	const { key, setKey } = useKey(session, lock);
	const root = useRef<HTMLElement>(null);
	useFocusKept(lock === undefined ? undefined : key === "" ? "locked" : "open", root, focusField);
	return (
		<section className={styles.chat} ref={root} tabIndex={-1}>
			<header className={styles.head}>
				<div className={styles.titles}>
					<strong>{t("title")}</strong>
					<span className={styles.quiet}>{t(onAnswered === undefined ? "private" : "askHint")}</span>
					<Here session={session} />
				</div>
				{key === "" ? null : (
					<IconButton
						aria-label={t("lock")}
						data-people-chat-lock=""
						onClick={() => setKey(undefined)}
						title={t("lock")}
					>
						<LockIcon />
					</IconButton>
				)}
				{onClose === undefined ? null : (
					<IconButton aria-label={t("close")} onClick={onClose} title={t("close")}>
						<CloseIcon />
					</IconButton>
				)}
			</header>
			{chat.kind === "failed" ? <ErrorLine text={chat.error} /> : null}
			{chat.kind === "unavailable" ? <ErrorLine text={chat.why} /> : null}
			{chat.kind === "loading" ? <p className={styles.empty}>{t("loading")}</p> : null}
			{held === undefined || lock === undefined ? null : lock === null || key === "" ? (
				<Entry held={held} lock={lock} onAnswered={onAnswered} onKey={setKey} session={session} />
			) : (
				<Room chatKey={key} held={held} key={key} lock={lock} onAnswered={onAnswered} session={session} />
			)}
		</section>
	);
}

type HeldChat = Extract<Chat, { readonly kind: "ready" }>["held"];
type EntryProps = Pick<Props, "session" | "onAnswered"> & {
	readonly held: HeldChat;
	readonly lock: Lock | null;
	readonly onKey: (kept: { readonly salt: string; readonly key: string }) => void;
};

/** The chat behind its password, or without one yet. */
function Entry({ session, held, lock, onKey, onAnswered }: EntryProps) {
	const action = useAction(held);
	const { send, configure } = held.can;
	return (
		<div className={styles.rows}>
			<Gate
				lock={lock}
				onKey={(salt, key, started) => {
					onKey({ salt, key });
					if (started) onAnswered?.(false);
				}}
				session={session}
				start={send && ((made) => action.run((ctx) => send.start({ lock: made }, ctx)))}
				startOver={
					configure && lock !== null
						? () => void action.run((ctx) => configure.startOver({ salt: lock.salt }, ctx))
						: undefined
				}
			/>
			<ErrorLine text={action.error} />
		</div>
	);
}

type RoomProps = Pick<Props, "session" | "onAnswered"> & {
	readonly held: HeldChat;
	readonly lock: Lock;
	readonly chatKey: string;
};

/** The open chat. Mounted anew for each lock: what was opened and picked goes with the key. */
function Room({ session, held, lock, chatKey: key, onAnswered }: RoomProps) {
	const { t } = useMessages(messages);
	const me = useReader();
	const action = useAction(held);
	const asked = onAnswered !== undefined;
	const [picked, setPicked] = useState<ReadonlySet<MessageId> | undefined>(asked ? NONE_PICKED : undefined);
	const { list } = held.data;
	const { read, send } = held.can;
	const texts = useTexts(session, list.rows, key);
	const room = useRef<HTMLDivElement>(null);
	// On to the message picked, or back to the messages.
	useFocusKept(picked !== undefined, room, (root, picking) =>
		root.querySelector<HTMLElement>(picking ? "input:checked" : "[data-people-chat-rows]")?.focus(),
	);
	const share = async (note: string, requestId: string) => {
		const { kind } = await action.run(async (ctx) => {
			const chosen = list.rows.filter(({ message }) => picked?.has(message));
			// Each message's own key: the server can open these and no other.
			const keys = chosen.map(async ({ message, person, box }) => ({
				message,
				key: await messageKey(key, box.nonce, { session, writer: person }),
			}));
			await send?.share({ messages: await Promise.all(keys), note, requestId }, ctx);
		});
		if (kind !== "done") return;
		setPicked(asked ? NONE_PICKED : undefined);
		onAnswered?.(true);
	};
	const pick = (message: MessageId) =>
		setPicked((now) => {
			const next = new Set(now);
			if (!next.delete(message) && next.size < SHARE_MAX) next.add(message);
			return next;
		});
	return (
		<div className={styles.room} ref={room}>
			<Rows
				more={list.moreAfter && read ? () => action.run((ctx) => read.more(ctx)) : undefined}
				onPick={send && pick}
				picked={picked}
				rows={list.rows}
				session={session}
				texts={texts}
			/>
			<ErrorLine text={action.error} />
			{send === undefined || me === undefined ? (
				<p className={styles.empty}>{t("readOnly")}</p>
			) : picked === undefined ? (
				<Writer
					pending={action.pending}
					send={(text) =>
						action.run(async (ctx) => {
							const box = await seal(key, text.trim(), { session, writer: me });
							return send.say({ salt: lock.salt, box }, ctx);
						})
					}
					session={session}
				/>
			) : (
				<Sharer
					cancel={asked ? undefined : () => setPicked(undefined)}
					pending={action.pending}
					picked={picked}
					send={share}
				/>
			)}
		</div>
	);
}

const NONE_PICKED: ReadonlySet<MessageId> = new Set();

const PRESENCE = ["count", "first"] as const;

/** Who else has the session open, so nobody writes to an empty room without knowing. */
function Here({ session }: Pick<Props, "session">) {
	const { t } = useMessages(messages);
	const me = useReader();
	const hold = useHeld(SessionPresence, { session }, PRESENCE);
	if (hold.kind !== "ready" || me === undefined) return null;
	const { count, first } = hold.held.data;
	const names = first.filter((row) => row.person !== me).map((row) => row.name);
	const rest = count - 1 - names.length;
	return (
		<span className={styles.quiet}>
			{names.length === 0 ? t("alone") : t("here", `${names.join(", ")}${rest > 0 ? ` +${rest}` : ""}`)}
		</span>
	);
}

type RowsProps = {
	readonly session: SessionId;
	/** The newest first. */
	readonly rows: readonly Message[];
	readonly texts: Texts;
	readonly more: (() => void) | undefined;
	readonly picked: ReadonlySet<MessageId> | undefined;
	readonly onPick: ((message: MessageId) => void) | undefined;
};

/** This close to the end, in pixels, a new message is scrolled to and counts as seen. */
const NEAR_END = 40;

function Rows({ session, rows, texts, more, picked, onPick }: RowsProps) {
	const { t, locale } = useMessages(messages);
	const me = useReader();
	const visible = usePageVisible();
	const { mark } = useSeen(session);
	const scroller = useRef<HTMLDivElement>(null);
	/** How far the end is below the view, kept over a change: 0 stays at the newest, else the read place stays. */
	const below = useRef(0);
	const [atEnd, setAtEnd] = useState(true);
	const newest = rows[0]?.message;
	useEffect(() => {
		if (visible && atEnd && newest !== undefined) mark(newest);
	}, [visible, atEnd, newest, mark]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the rows' change is what moves the end.
	useLayoutEffect(() => {
		const box = scroller.current;
		if (box !== null && below.current < NEAR_END) box.scrollTop = box.scrollHeight;
	}, [rows, texts]);
	const written = useMemo(() => {
		const time = new Intl.DateTimeFormat(locale, { timeStyle: "short" });
		const both = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" });
		return (at: number) => (new Date(at).toDateString() === new Date().toDateString() ? time : both).format(at);
	}, [locale]);
	return (
		<div
			className={styles.rows}
			data-people-chat-rows=""
			onScroll={({ currentTarget: box }) => {
				below.current = box.scrollHeight - box.clientHeight - box.scrollTop;
				setAtEnd(below.current < NEAR_END);
			}}
			ref={scroller}
			// biome-ignore lint/a11y/noNoninteractiveTabindex: a scroller is reached by the keyboard.
			tabIndex={0}
		>
			{more === undefined ? null : (
				<Button hierarchy="tertiary" onClick={more}>
					{t("older")}
				</Button>
			)}
			{rows.length === 0 ? <p className={styles.empty}>{t("empty")}</p> : null}
			<ol aria-live="polite" className={styles.list}>
				{rows.toReversed().map((row) => (
					<li
						className={styles.row}
						data-mine={row.person === me ? "" : undefined}
						data-people-chat-message={row.message}
						key={row.message}
					>
						{picked === undefined || onPick === undefined ? null : (
							<input
								aria-label={t("pick", row.name, texts.get(row.message)?.slice(0, 80) ?? "")}
								checked={picked.has(row.message)}
								disabled={typeof texts.get(row.message) !== "string"}
								onChange={() => onPick(row.message)}
								type="checkbox"
							/>
						)}
						<div className={styles.body}>
							<div className={styles.meta}>
								<b>{row.name}</b>
								<time dateTime={new Date(row.at).toISOString()}>{written(row.at)}</time>
								{picked === undefined && onPick !== undefined ? (
									<button
										aria-label={t("sendToPi")}
										className={styles.pick}
										onClick={() => onPick(row.message)}
										title={t("sendToPi")}
										type="button"
									>
										<SmartToyIcon />
									</button>
								) : null}
							</div>
							<p className={styles.text}>
								{texts.get(row.message) ?? t(texts.has(row.message) ? "unreadable" : "opening")}
							</p>
							{row.sharedBy === "" ? null : (
								<span className={styles.shared}>
									<SmartToyIcon /> {t("shared", row.sharedBy)}
								</span>
							)}
						</div>
					</li>
				))}
			</ol>
		</div>
	);
}

/** Enter submits, Shift+Enter starts a line, and an input method's Enter does neither. */
function onEnter(submit: () => void) {
	return (event: KeyboardEvent<HTMLTextAreaElement>) => {
		if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
		event.preventDefault();
		submit();
	};
}

type WriterProps = {
	readonly session: SessionId;
	readonly pending: boolean;
	readonly send: (text: string) => Promise<{ readonly kind: string }>;
};

function Writer({ session, pending, send }: WriterProps) {
	const { t } = useMessages(messages);
	const [draft, setDraft] = usePageSlot(DraftSlot, session);
	const submit = async () => {
		if (draft.trim() === "" || pending) return;
		// What is typed while it is on its way stays.
		if ((await send(draft)).kind === "done") setDraft((now) => (now === draft ? "" : now));
	};
	return (
		<form
			className={styles.writer}
			onSubmit={(event) => {
				event.preventDefault();
				void submit();
			}}
		>
			<textarea
				aria-label={t("write")}
				maxLength={TEXT_MAX}
				onChange={(event) => setDraft(event.target.value)}
				onKeyDown={onEnter(submit)}
				placeholder={t("write")}
				rows={2}
				value={draft}
			/>
			<IconButton aria-label={t("send")} disabled={draft.trim() === "" || pending} title={t("send")} type="submit">
				<ArrowUpwardIcon />
			</IconButton>
		</form>
	);
}

type SharerProps = {
	readonly picked: ReadonlySet<MessageId>;
	readonly pending: boolean;
	readonly cancel: (() => void) | undefined;
	readonly send: (note: string, requestId: string) => void;
};

function Sharer({ picked, pending, cancel, send }: SharerProps) {
	const { t } = useMessages(messages);
	const [note, setNote] = useState("");
	// One id per message to the agent: trying the same one again sends it once.
	// biome-ignore lint/correctness/useExhaustiveDependencies: another choice or note is another message.
	const requestId = useMemo(() => uuidv7(), [picked, note]);
	const ready = picked.size > 0 && !pending;
	return (
		<form
			className={styles.sharer}
			data-people-chat-sharer=""
			onSubmit={(event) => {
				event.preventDefault();
				if (ready) send(note, requestId);
			}}
		>
			<span className={styles.quiet}>{t("picked", picked.size)}</span>
			<textarea
				aria-label={t("note")}
				maxLength={TEXT_MAX}
				onChange={(event) => setNote(event.target.value)}
				placeholder={t("note")}
				rows={2}
				value={note}
			/>
			<div className={styles.actions}>
				{cancel === undefined ? null : (
					<Button hierarchy="tertiary" onClick={cancel} type="button">
						{t("cancel")}
					</Button>
				)}
				<Button disabled={!ready} type="submit">
					{t("sendNow")}
				</Button>
			</div>
		</form>
	);
}
