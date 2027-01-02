// The toolbar at a selection in an answer: Cite and, where the reader may open one, Ask in side chat.

import { Button } from "@earendil-works/elanor-react";
import { createPortal, ForumIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, type RefObject, useLayoutEffect } from "react";
import type { Cited } from "./answers.ts";
import styles from "./cite.module.css";
import { QuoteIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import { onTouch } from "./use-cited.ts";

/** Room kept to the window's edges, and between the selection and the toolbar (past a phone's selection handles). */
const EDGE = 8;
const GAP = { mouse: 6, touch: 30 } as const;

export function Toolbar(props: {
	readonly ref: RefObject<HTMLDivElement | null>;
	/** What was selected: a new object as it moved on the page. */
	readonly cited: Cited;
	/** Why the selection can't be cited here, said in place of Cite. */
	readonly refused: string | undefined;
	/** Why the last side chat didn't open. */
	readonly error: string | undefined;
	readonly onCite: () => void;
	readonly onAsk: (() => void) | undefined;
	readonly asking: boolean;
}) {
	const { ref, cited, refused, error, onCite, onAsk, asking } = props;
	const { t } = useMessages(messages);
	// biome-ignore lint/correctness/useExhaustiveDependencies: what the toolbar says changes its size.
	useLayoutEffect(() => {
		if (ref.current !== null) place(ref.current, cited.range);
	}, [ref, cited, refused, error, onAsk === undefined]);
	return createPortal(
		// biome-ignore lint/a11y/useSemanticElements: no element is a toolbar.
		<div
			aria-label={t("selected")}
			className={styles.toolbar}
			data-cite-toolbar=""
			onKeyDown={moveFocus}
			// A press here keeps the selection and the focus.
			onMouseDown={(event) => event.preventDefault()}
			ref={ref}
			role="toolbar"
			tabIndex={-1}
		>
			{refused === undefined ? (
				<Button data-cite="" density="compact" hierarchy="tertiary" iconStart={<QuoteIcon />} onClick={onCite}>
					{t("cite")}
				</Button>
			) : (
				<span className={styles.note} data-cite-refused="" role="status">
					{refused}
				</span>
			)}
			{onAsk === undefined ? null : (
				<Button
					data-cite-ask=""
					density="compact"
					hierarchy="tertiary"
					iconStart={<ForumIcon size={16} />}
					onClick={onAsk}
					pending={asking}
				>
					{t("ask")}
				</Button>
			)}
			{error === undefined ? null : (
				<span className={styles.failure} data-cite-error="" role="alert">
					{error}
				</span>
			)}
		</div>,
		document.body,
	);
}

/** The arrow keys go between the toolbar's buttons. */
function moveFocus(event: KeyboardEvent<HTMLElement>): void {
	if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
	const buttons = [...event.currentTarget.querySelectorAll("button")];
	const at = buttons.findIndex((button) => button === document.activeElement);
	const step = event.key === "ArrowRight" ? 1 : -1;
	buttons.at((at + step) % buttons.length)?.focus({ preventScroll: true });
	event.preventDefault();
}

/** Puts `toolbar` under the selection's last line, above its first where there is no room, always in the window. */
function place(toolbar: HTMLElement, range: Range): void {
	const lines = linesOf(range);
	const [first, last] = [lines[0]!, lines.at(-1)!];
	const { width, height } = toolbar.getBoundingClientRect();
	const touch = onTouch();
	const under = last.bottom + (touch ? GAP.touch : GAP.mouse);
	const over = first.top - height - GAP.mouse;
	// A phone's own selection menu stands above: never go there.
	const top = under + height + EDGE <= innerHeight || touch || over < EDGE ? under : over;
	toolbar.style.left = `${clamped(last.left + last.width / 2 - width / 2, innerWidth - width - EDGE)}px`;
	toolbar.style.top = `${clamped(top, innerHeight - height - EDGE)}px`;
}

const clamped = (at: number, end: number): number => Math.max(EDGE, Math.min(at, end));

/** The boxes `range`'s lines take on the page (at least one). */
export function linesOf(range: Range): readonly DOMRect[] {
	const boxes = [...range.getClientRects()].filter(({ width, height }) => width > 0 && height > 0);
	return boxes.length > 0 ? boxes : [range.getBoundingClientRect()];
}
