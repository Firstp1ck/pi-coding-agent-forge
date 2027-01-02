// The rail: one line per prompt at the chat's left edge, and a card beside the line pointed at. It is drawn into the
// list's own box, so it goes where the chat goes and its room is a matter of CSS (`rail.module.css`).

import { Tooltip } from "@earendil-works/elanor-react";
import type { EntryId } from "@earendil-works/pi-roam/v1/worker";
import { createPortal, useComponent, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type SideCommandsProps, TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	type ComponentProps,
	type FocusEvent,
	type KeyboardEvent,
	memo,
	type MouseEvent,
	type PointerEvent,
	useCallback,
	useEffect,
	useId,
	useLayoutEffect,
	useRef,
	useState,
	type WheelEvent,
} from "react";
import { messages } from "./messages.ts";
import { type Prompt, Prompts } from "./own.ts";
import styles from "./rail.module.css";
import {
	followReading,
	followTranscript,
	type Reading,
	readingIn,
	stopsRun,
	type Transcript,
	turnWheel,
} from "./transcript.ts";

type Here = Pick<SideCommandsProps<undefined>, "session" | "conversation">;

const PROMPTS = ["prompts"] as const;

/** Draws the rail of a session's main conversation once its list is on the page and somebody sent a prompt. */
export function Rail({ session, conversation }: Here) {
	const marker = useRef<HTMLTemplateElement>(null);
	const [transcript, setTranscript] = useState<Transcript>();
	useEffect(() => {
		const frame = marker.current?.parentElement;
		if (!frame) return;
		const stop = followTranscript(frame, conversation, setTranscript);
		return () => {
			stop();
			setTranscript(undefined);
		};
	}, [conversation]);
	const hold = useHeld(Prompts, { session, conversation }, PROMPTS);
	const prompts = hold.kind === "ready" ? hold.held.data.prompts : undefined;
	// Without an app that links to messages the lines would lead nowhere.
	const links = useComponent(TranscriptEntryLink) !== undefined;
	return (
		<>
			<template data-prompt-rail-marker="" ref={marker} />
			{transcript === undefined || !links || prompts === undefined || prompts.length === 0
				? null
				: createPortal(
						<Lines conversation={conversation} prompts={prompts} session={session} transcript={transcript} />,
						transcript.box,
					)}
		</>
	);
}

/** The prompt `reading` belongs to: the newest one up to the entry read. */
function currentOf(prompts: readonly Prompt[], reading: Reading): EntryId {
	const last = prompts.at(-1)!.entry;
	if (reading === undefined || reading.kind === "end") return last;
	const { kind, entry } = reading;
	return (prompts.findLast((prompt) => (kind === "at" ? prompt.entry <= entry : prompt.entry < entry)) ?? prompts[0]!).entry;
}

function useCurrent(transcript: Transcript, prompts: readonly Prompt[]): EntryId {
	const [current, setCurrent] = useState(() => currentOf(prompts, readingIn(transcript)));
	useEffect(() => {
		const look = () => setCurrent(currentOf(prompts, readingIn(transcript)));
		look();
		return followReading(transcript, look);
	}, [transcript, prompts]);
	return current;
}

const lineOf = (target: EventTarget | null) =>
	target instanceof Element ? target.closest<HTMLElement>("[data-prompt-rail-line]") : null;
const entryOf = (line: HTMLElement) => Number(line.dataset.promptRailLine) as EntryId;

/** Escape alone, and not an input method's. */
const isPlainEscape = (event: globalThis.KeyboardEvent) =>
	event.key === "Escape" &&
	!(event.isComposing || event.keyCode === 229) &&
	!(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey);

/** Scrolls `rail` alone so that `line` is in its view: `scrollIntoView` would move the chat and the page too. */
function reveal(rail: HTMLElement, line: HTMLElement): void {
	const [outer, inner] = [rail.getBoundingClientRect(), line.getBoundingClientRect()];
	if (inner.top < outer.top || inner.bottom > outer.bottom)
		rail.scrollTop += inner.top + inner.height / 2 - (outer.top + outer.height / 2);
}

/** What opened the card. */
type By = "pointer" | "focus";

type LinesProps = Here & { readonly prompts: readonly Prompt[]; readonly transcript: Transcript };

function Lines({ session, conversation, prompts, transcript }: LinesProps) {
	const { t } = useMessages(messages);
	const rail = useRef<HTMLElement>(null);
	const current = useCurrent(transcript, prompts);
	const [focused, setFocused] = useState<EntryId>();
	// What the card shows, kept as it closes: it fades out with its words in it.
	const [shown, setShown] = useState<{ readonly entry: EntryId; readonly line: HTMLElement; readonly by: By }>();
	const [open, setOpen] = useState(false);
	const positioner = useRef<HTMLDivElement>(null);
	const answer = useId();
	const close = useCallback(() => setOpen(false), []);
	/** Where the pointer was last seen; a finger isn't anywhere once it is lifted. */
	const pointer = useRef<{ readonly x: number; readonly y: number }>(undefined);
	/** The line whose card was put away last and stays closed, and whether the pointer is off the rail since. */
	const quiet = useRef<{ readonly entry: EntryId; left: boolean }>(undefined);
	/** Closes the card of `entry`'s line for an act of the person: it doesn't open again of itself. */
	const putAway = useCallback(
		(entry: EntryId) => {
			quiet.current = { entry, left: rail.current?.matches(":hover") !== true };
			close();
		},
		[close],
	);
	/** Whether the last Escape closed the card: what a key held down repeats is no second one. */
	const closing = useRef(false);
	/** Whether the pointer is on the rail or its card. */
	const isPointed = useCallback(
		// What was tapped last keeps matching `:hover`.
		() => pointer.current !== undefined && [rail, positioner].some(({ current }) => current?.matches(":hover") === true),
		[],
	);
	/** Whether the rail keeps the current line in view: not once a person moved or used it, until they read on. */
	const follows = useRef(true);

	const showCurrent = useCallback(() => {
		const element = rail.current;
		// Not under the pointer: another line would be there before the press, and the card would go from under it.
		if (element === null || !follows.current || isPointed()) return;
		const line = element.querySelector<HTMLElement>("[aria-current]");
		if (line !== null) reveal(element, line);
	}, [isPointed]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: what changes which line is the current one.
	useLayoutEffect(() => {
		follows.current = true;
		showCurrent();
	}, [showCurrent, current]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: what changes where the current line is.
	useLayoutEffect(showCurrent, [showCurrent, prompts.length]);
	useEffect(() => {
		const element = rail.current!;
		// The stylesheet hides the rail where there is no room, and shows it again.
		const observer = new ResizeObserver(() => {
			if (element.clientHeight === 0) close();
			else showCurrent();
		});
		observer.observe(element);
		return () => observer.disconnect();
	}, [close, showCurrent]);

	const placed = useCallback(
		(element: HTMLDivElement | null) => {
			positioner.current = element;
			if (element === null) return;
			// The element's own listener: React hands a wheel's turn over a portal inside a portal on twice.
			const turned = (event: globalThis.WheelEvent) => {
				if (!event.ctrlKey) turnWheel(transcript, event);
			};
			element.addEventListener("wheel", turned, { passive: true });
			return () => {
				positioner.current = null;
				element.removeEventListener("wheel", turned);
			};
		},
		[transcript],
	);
	const keepPlace = () => {
		follows.current = false;
	};
	const show = (line: HTMLElement, by: By) => {
		const entry = entryOf(line);
		setShown((now) => (now?.entry === entry && now.line === line && now.by === by ? now : { entry, line, by }));
		setOpen(true);
	};
	/** Whether the pointer stands still since it was last seen: the rail moved under it. */
	const isStill = ({ clientX: x, clientY: y, pointerType }: PointerEvent) => {
		const was = pointer.current;
		pointer.current = pointerType === "touch" ? undefined : { x, y };
		return was?.x === x && was.y === y;
	};
	const onPointerOver = (event: PointerEvent) => {
		const still = isStill(event);
		const line = lineOf(event.target);
		if (line === null || event.pointerType === "touch") return;
		const last = quiet.current;
		if (last !== undefined) {
			if (still || (!last.left && last.entry === entryOf(line))) {
				last.left = false;
				return;
			}
			quiet.current = undefined;
		}
		show(line, "pointer");
	};
	const onPointerMove = (event: PointerEvent) => {
		// The line under it may have changed while the card stayed closed; otherwise `onPointerOver` has told.
		if (quiet.current !== undefined) onPointerOver(event);
		else isStill(event);
	};
	const onPointerLeave = (event: PointerEvent) => {
		const still = isStill(event);
		const line = lineOf(document.activeElement);
		if (quiet.current !== undefined) {
			if (still) quiet.current.left = true;
			else quiet.current = undefined;
			close();
		} else if (line?.matches(":focus-visible") && rail.current?.contains(line)) show(line, "focus");
		else close();
		showCurrent();
	};
	const onWheel = (event: WheelEvent) => {
		if (!(event.target instanceof Node) || !positioner.current?.contains(event.target)) keepPlace();
		// With Ctrl it zooms the page.
		else if (!event.ctrlKey && card !== undefined) putAway(card);
	};
	const onOpenChange: ComponentProps<typeof Tooltip.Root>["onOpenChange"] = (opens, details) => {
		if (opens) return;
		if (details.reason !== "escape-key") return close();
		// Its listener can't tell whether something in front of the card takes the key.
		details.cancel();
		details.allowPropagation();
	};
	const onClick = (event: MouseEvent) => {
		const line = lineOf(event.target);
		if (line === null) return;
		if (event.detail > 1) {
			// The second click of a double-click: the chat may have moved the rail, and another line is under it.
			event.preventDefault();
			return;
		}
		keepPlace();
		// The card would cover the prompt gone to.
		putAway(entryOf(line));
	};
	const onFocus = ({ target }: FocusEvent) => {
		const line = lineOf(target);
		if (line === null) return;
		setFocused(entryOf(line));
		if (!line.matches(":focus-visible")) return;
		quiet.current = undefined;
		show(line, "focus");
	};
	const onBlur = ({ relatedTarget }: FocusEvent) => {
		if (relatedTarget instanceof Node && rail.current?.contains(relatedTarget)) return;
		setFocused(undefined);
		if (!isPointed()) close();
	};
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
		const at = prompts.findIndex(({ entry }) => entry === focused);
		const to = { ArrowUp: Math.max(0, at - 1), ArrowDown: at + 1, Home: 0, End: prompts.length - 1 }[event.key];
		if (at < 0 || to === undefined) return;
		event.preventDefault();
		const line = rail.current!.querySelectorAll<HTMLElement>("[data-prompt-rail-line]")[Math.min(to, prompts.length - 1)];
		if (line === undefined) return;
		keepPlace();
		line.focus({ preventScroll: true });
		reveal(rail.current!, line);
	};

	const stop = prompts.some(({ entry }) => entry === focused) ? focused : current;
	const prompt = shown === undefined ? undefined : prompts.find(({ entry }) => entry === shown.entry);
	/** The prompt whose card shows. */
	const card = open ? prompt?.entry : undefined;
	useEffect(() => {
		/** The press kept from the message field, which would take it to stop the run. */
		let kept: globalThis.KeyboardEvent | undefined;
		const take = (event: globalThis.KeyboardEvent, entry: EntryId) => {
			event.preventDefault();
			closing.current = true;
			putAway(entry);
		};
		const first = (event: globalThis.KeyboardEvent) => {
			if (event.key !== "Escape") return;
			if (!event.repeat) closing.current = false;
			if (closing.current) {
				// Still the press that closed the card.
				event.stopPropagation();
				event.preventDefault();
			} else if (card === undefined || !isPlainEscape(event)) {
				return;
			} else if (lineOf(event.target) !== null) {
				// The focus is in the rail, so nothing is in front of the card. A tooltip of the button the focus came from
				// can still be there, and would take the key.
				event.stopPropagation();
				take(event, card);
			} else if (stopsRun(event.target)) {
				// Not stopped here: something in front of the card may close with it, and `last` doesn't hear it then.
				kept = event;
				event.preventDefault();
			}
		};
		// Last of all: whatever is open in front of the card or has the focus takes its Escape first.
		const last = (event: globalThis.KeyboardEvent) => {
			if (card === undefined || event.repeat || !isPlainEscape(event)) return;
			if (event.defaultPrevented && event !== kept) return;
			take(event, card);
		};
		window.addEventListener("keydown", first, true);
		window.addEventListener("keydown", last);
		return () => {
			window.removeEventListener("keydown", first, true);
			window.removeEventListener("keydown", last);
		};
	}, [card, putAway]);
	return (
		<nav
			aria-label={t("prompts")}
			className={styles.rail}
			data-prompt-rail=""
			onBlur={onBlur}
			onClick={onClick}
			onFocus={onFocus}
			onKeyDown={onKeyDown}
			onPointerLeave={onPointerLeave}
			onPointerMove={onPointerMove}
			onPointerOver={onPointerOver}
			onTouchMove={keepPlace}
			onWheel={onWheel}
			ref={rail}
		>
			<ol className={styles.lines}>
				{prompts.map(({ entry, title }) => (
					<Line
						answer={card === entry && prompt?.answer !== null ? answer : undefined}
						conversation={conversation}
						current={entry === current}
						entry={entry}
						key={entry}
						session={session}
						stop={entry === stop}
						title={title}
					/>
				))}
			</ol>
			<Tooltip.Root onOpenChange={onOpenChange} open={card !== undefined}>
				<Tooltip.Portal>
					<Tooltip.Positioner
						align="center"
						anchor={shown?.line ?? null}
						className={styles.positioner}
						data-by={shown?.by}
						collisionAvoidance={{ side: "none", align: "shift", fallbackAxisSide: "none" }}
						collisionPadding={8}
						ref={placed}
						side="inline-end"
						sideOffset={0}
					>
						<Tooltip.Popup className={styles.card} data-prompt-rail-card={prompt?.entry} role="tooltip">
							<p className={styles.title} dir="auto">
								{prompt?.title}
							</p>
							{prompt?.answer == null ? null : (
								<p className={styles.answer} dir="auto" id={answer}>
									{prompt.answer}
								</p>
							)}
						</Tooltip.Popup>
					</Tooltip.Positioner>
				</Tooltip.Portal>
			</Tooltip.Root>
		</nav>
	);
}

type LineProps = Here & {
	readonly entry: EntryId;
	readonly title: string;
	readonly current: boolean;
	/** Whether Tab stops here: at one line of the rail. */
	readonly stop: boolean;
	/** The id of its answer's start while the card shows it. */
	readonly answer: string | undefined;
};

/** Memoized: pointing along hundreds of lines draws only the two that change. */
const Line = memo(function Line({ session, conversation, entry, title, current, stop, answer }: LineProps) {
	return (
		<li>
			<TranscriptEntryLink conversation={conversation} entry={entry} session={session}>
				{(href) => (
					// Reactivate: pressed again after scrolling away, the same address still goes there.
					<a
						aria-current={current ? "true" : undefined}
						aria-describedby={answer}
						aria-label={title}
						className={styles.line}
						data-pi-roam-reactivate=""
						data-prompt-rail-line={entry}
						draggable={false}
						href={href}
						tabIndex={stop ? 0 : -1}
					/>
				)}
			</TranscriptEntryLink>
		</li>
	);
});
