// The chat itself, in the window and in the side tab: the messages, the field, and picking messages for the agent.
// Picking and sending are two steps, so no single press hands anything to the agent.

import { Button, IconButton } from "@earendil-works/elanor-react";
import { isChordError, type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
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
import { type Message, type MessageId, SHARE_MAX, TEXT_MAX } from "../contract.ts";
import { messages } from "../messages.ts";
import { messageKey, seal } from "../sealing.ts";
import styles from "./chat.module.css";
import { focusField, useFocusKept } from "./focus.ts";
import { Gate, type Stage, Waiting } from "./gate.tsx";
import {
	AttemptSlot,
	type Chat,
	type ChatKeys,
	DraftSlot,
	type HeldChat,
	isCurrent,
	type Texts,
	useChatKeys,
	usePageVisible,
	usePrivate,
	useReader,
	useSeen,
	useTexts,
} from "./state.ts";

type Props = {
	readonly session: SessionId;
	readonly chat: Chat;
	readonly onClose?: () => void;
	/** The agent asked: the chat opens ready to pick. Called once messages were sent, or a new chat was started. */
	readonly onAnswered?: (shared: boolean) => void;
};

export function ChatView({ session, chat, onClose, onAnswered }: Props) {
	const { t } = useMessages(messages);
	const person = useReader();
	const held = chat.kind === "ready" ? chat.held : undefined;
	const found = useChatKeys(session, held);
	const [mine, setMine] = usePrivate();
	const stage = held === undefined ? undefined : stageOf(held, found, mine?.id);
	const root = useRef<HTMLElement>(null);
	useFocusKept(stage, root, focusField);
	return (
		<section className={styles.chat} ref={root} tabIndex={-1}>
			<header className={styles.head}>
				<div className={styles.titles}>
					<strong>{t("title")}</strong>
					<span className={styles.quiet}>{t(onAnswered === undefined ? "private" : "askHint")}</span>
					<Here session={session} />
				</div>
				{mine === undefined ? null : (
					<IconButton
						aria-label={t("lock")}
						data-people-chat-lock=""
						onClick={() => setMine(undefined)}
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
			{chat.kind === "loading" || (held !== undefined && stage === undefined) ? (
				<p className={styles.empty}>{t("loading")}</p>
			) : null}
			{held === undefined || stage === undefined || person === undefined ? null : stage === "open" ? (
				// Mounted anew for another chat, started over; not for a new key of the same one.
				<Room
					found={found!}
					held={held}
					key={held.data.epochs.at(-1)!.epoch}
					onAnswered={onAnswered}
					session={session}
				/>
			) : (
				<div className={styles.rows}>
					<Gate
						held={held}
						onStarted={onAnswered && (() => onAnswered(false))}
						person={person}
						session={session}
						stage={stage}
					/>
				</div>
			)}
		</section>
	);
}

/** How far the reader is; `undefined` while their keys are being opened. */
function stageOf(held: HeldChat, found: ChatKeys | undefined, mine: string | undefined): Stage | "open" | undefined {
	const { me, epochs } = held.data;
	if (me === null || mine !== me.id) return "locked";
	const newest = epochs[0]?.epoch;
	if (newest === undefined) return "start";
	// With the key of a moment ago, what was picked and written stays while the new one is opened.
	if (found !== undefined && !isCurrent(found, held) && found.keys.has(epochs.at(-1)!.epoch)) return "open";
	if (!isCurrent(found, held)) return undefined;
	// With an older key alone, what was written until then can be read.
	return found !== undefined && found.keys.size > 0 ? "open" : "waiting";
}

type RoomProps = Pick<Props, "session" | "onAnswered"> & {
	readonly held: HeldChat;
	readonly found: ChatKeys;
};

/** The open chat. */
function Room({ session, held, found, onAnswered }: RoomProps) {
	const { t } = useMessages(messages);
	const me = useReader();
	const action = useAction(held);
	const asked = onAnswered !== undefined;
	const [attempt, setAttempt] = usePageSlot(AttemptSlot, session);
	const [picked, setPicked] = useState<ReadonlySet<MessageId> | undefined>(asked ? NONE_PICKED : undefined);
	const { list } = held.data;
	const { read, send } = held.can;
	const texts = useTexts(session, list.rows, found.keys);
	const settled = isCurrent(found, held);
	const newest = held.data.epochs[0]?.epoch;
	const behind = settled && newest !== undefined && !found.keys.has(newest);
	const room = useRef<HTMLDivElement>(null);
	// On to the message picked, or back to the messages.
	useFocusKept(picked !== undefined, room, (root, picking) =>
		root.querySelector<HTMLElement>(picking ? "input:checked" : "[data-people-chat-rows]")?.focus(),
	);
	const share = async (note: string, requestId: string) => {
		const { kind } = await action.run(async (ctx) => {
			const chosen = list.rows.filter(({ message }) => picked?.has(message));
			// Each message's own key: the server can open these and no other.
			const keys = chosen.map(async ({ message, person, epoch, box }) => ({
				message,
				key: await messageKey(found.keys.get(epoch) ?? "", box.nonce, { session, writer: person }),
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
				keys={found.keys}
				settled={settled}
				texts={texts}
			/>
			<ErrorLine text={action.error} />
			{behind && picked === undefined && me !== undefined ? (
				<Waiting held={held} person={me} />
			) : send === undefined || me === undefined ? (
				<p className={styles.empty}>{t("readOnly")}</p>
			) : picked === undefined ? (
				<Writer
					pending={action.pending}
					send={(text) =>
						action.run(async (ctx) => {
							// Tried before, it may have got in though its answer didn't: the server knows the same box again.
							let next = attempt?.text === text ? attempt : undefined;
							if (next === undefined) {
								// The newest key this page has: the server refuses it once the chat has another.
								const [epoch, key] = [...found.keys][0]!;
								next = { text, epoch, box: await seal(key, text, { session, writer: me }) };
								setAttempt(next);
							}
							const { epoch, box } = next;
							const over = () => setAttempt((now) => (now?.box.nonce === box.nonce ? undefined : now));
							try {
								await send.say({ epoch, box }, ctx);
							} catch (error) {
								if (isChordError(error, "invalid")) over();
								throw error;
							}
							over();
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
	/** Whether the page has every key it was given: what isn't open then, never will be. */
	readonly settled: boolean;
	readonly keys: ChatKeys["keys"];
	readonly more: (() => void) | undefined;
	readonly picked: ReadonlySet<MessageId> | undefined;
	readonly onPick: ((message: MessageId) => void) | undefined;
};

const NOTES = { started: "noteStarted", joined: "noteJoined", again: "noteAgain", left: "noteLeft" } as const;

/** This close to the end, in pixels, a new message is scrolled to. */
const NEAR_END = 40;

/** Whether the text of `message` shows in `box` down to its end, with nothing over the part that fits. */
function shows(box: HTMLElement | null, message: MessageId): boolean {
	const row = box?.querySelector(`[data-people-chat-message="${CSS.escape(message)}"]`);
	const text = row?.querySelector("[data-people-chat-text]");
	if (!box || !row || !text) return false;
	const range = document.createRange();
	range.selectNodeContents(text);
	const words = range.getBoundingClientRect();
	const list = box.getBoundingClientRect();
	// What a phone's keyboard or zooming leaves of the page.
	const screen = window.visualViewport;
	const [x, y] = [screen?.offsetLeft ?? 0, screen?.offsetTop ?? 0];
	// A text of one thin or invisible character is hardly as wide as the inset.
	const inset = Math.min(1, words.width / 2);
	const left = Math.max(words.left, list.left, x) + inset;
	const right = Math.min(words.right, list.right, x + (screen?.width ?? innerWidth)) - inset;
	const top = Math.max(words.top, list.top, y) + 1;
	const bottom = words.bottom - 1;
	if (left > right || top > bottom || bottom > Math.min(list.bottom, y + (screen?.height ?? innerHeight)))
		return false;
	return [left, (left + right) / 2, right].every((across) =>
		[top, (top + bottom) / 2, bottom].every((down) => row.contains(document.elementFromPoint(across, down))),
	);
}

function Rows({ session, rows, texts, settled, keys, more, picked, onPick }: RowsProps) {
	const { t, locale } = useMessages(messages);
	const me = useReader();
	const visible = usePageVisible();
	const { mark } = useSeen(session);
	const scroller = useRef<HTMLDivElement>(null);
	/** How far the end is below the view, kept over a change: 0 stays at the newest, else the read place stays. */
	const below = useRef(0);
	/** A text that is still to be opened stands as a shorter one, and nobody has read it. */
	const isOpening = ({ message, epoch }: Message) => !texts.has(message) && (!settled || keys.has(epoch));
	const last = rows.find(({ kind }) => kind === "said");
	const newest = last === undefined || isOpening(last) ? undefined : last.message;
	useEffect(() => {
		if (!visible || newest === undefined) return;
		// Nothing tells when what is over the message is gone again.
		const look = () => {
			if (!shows(scroller.current, newest)) return;
			clearInterval(timer);
			mark(newest);
		};
		const timer = setInterval(look, 300);
		look();
		return () => clearInterval(timer);
	}, [visible, newest, mark]);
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
				{rows.toReversed().map((row) =>
					row.kind !== "said" ? (
						<li className={styles.note} data-people-chat-note={row.kind} key={row.message}>
							{t(NOTES[row.kind], row.name)}
						</li>
					) : (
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
									disabled={!picked.has(row.message) && typeof texts.get(row.message) !== "string"}
									onChange={() => onPick(row.message)}
									type="checkbox"
								/>
							)}
							<div className={styles.body}>
								<div className={styles.meta}>
									<b>{row.name}</b>
									<time dateTime={new Date(row.at).toISOString()}>{written(row.at)}</time>
									{picked === undefined &&
									onPick !== undefined &&
									typeof texts.get(row.message) === "string" ? (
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
								<p className={styles.text} data-people-chat-text="">
									{texts.get(row.message) ?? t(isOpening(row) ? "opening" : "unreadable")}
								</p>
								{row.sharedBy === "" ? null : (
									<span className={styles.shared}>
										<SmartToyIcon /> {t("shared", row.sharedBy)}
									</span>
								)}
							</div>
						</li>
					),
				)}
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
	const [, setAttempt] = usePageSlot(AttemptSlot, session);
	const submit = async () => {
		if (draft.trim() === "" || pending) return;
		// What is typed while it is on its way stays.
		if ((await send(draft.trim())).kind === "done") setDraft((now) => (now === draft ? "" : now));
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
				onChange={({ target: { value } }) => {
					setDraft(value);
					// Given up: the same words typed again are another message.
					if (value.trim() === "") setAttempt(undefined);
				}}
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
