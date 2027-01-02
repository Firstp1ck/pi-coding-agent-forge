// The comment on a citation, written at the selection (a new one) or at its chip (one in the draft): Enter saves,
// Ctrl+Enter or Cmd+Enter also sends the message, Shift+Enter starts a line, Escape cancels.
//
// Only Save and Send write. However else it closes (a press or the focus elsewhere on the page, another comment opened,
// the page going back, the composer going), the comment is dropped, as with Cancel. A scroll closes nothing, nor does
// the window or the tab losing the focus: the field has it again when the person comes back.

import { Button, type PopoverPositionerProps, TextArea } from "@earendil-works/elanor-react";
import { Popover, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { type FocusEvent, type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import styles from "./cite.module.css";
import { messages } from "./messages.ts";
import { COMMENT_MAX, isLonger } from "./own.ts";

export function CommentPopover(props: {
	readonly anchor: PopoverPositionerProps["anchor"];
	readonly side: "top" | "bottom";
	readonly align: "start" | "center";
	/** The comment it starts with. */
	readonly comment: string;
	/** Takes the comment (`""`: none), with `send` to send the message too; answers why it wasn't written. */
	readonly onSave: (comment: string, send: boolean) => string | undefined;
	/** Closed without a word written: by Cancel or Escape, else by the person going on elsewhere. */
	readonly onDrop: (how: "cancelled" | "left") => void;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const field = useRef<HTMLTextAreaElement>(null);
	const [text, setText] = useState(props.comment);
	const [refused, setRefused] = useState<string>();
	const tooLong = isLonger(text.trim(), COMMENT_MAX);
	const apple = useMemo(() => /Mac|iP(hone|ad|od)/.test(navigator.platform), []);
	const save = (send: boolean) => {
		if (!tooLong) setRefused(props.onSave(text.trim(), send));
	};
	const { onDrop } = props;
	const { open, onOpenChange } = popup;
	useLayoutEffect(() => onOpenChange(true), [onOpenChange]);
	const opened = useRef(false);
	const drop = useRef(onDrop);
	useLayoutEffect(() => {
		drop.current = onDrop;
	});
	useEffect(() => {
		if (open) opened.current = true;
		else if (opened.current) drop.current("left");
	}, [open]);
	const entered = useRef(false);
	const onFocus = ({ currentTarget }: FocusEvent<HTMLTextAreaElement>) => {
		// Writing goes on after the comment; coming back from another window, where it was.
		if (!entered.current) currentTarget.setSelectionRange(text.length, text.length);
		entered.current = true;
	};
	const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
		// An input method's keys are its own.
		if (event.nativeEvent.isComposing || event.keyCode === 229) return;
		if (event.key === "Escape") onDrop("cancelled");
		else if (event.key === "Enter" && event.target === field.current && !event.shiftKey && !event.altKey) {
			if (!event.repeat) save(event.ctrlKey || event.metaKey);
		} else return;
		event.preventDefault();
		event.stopPropagation();
	};
	const onBlur = ({ currentTarget, relatedTarget }: FocusEvent<HTMLElement>) => {
		// Nothing takes the focus when the window loses it, or a press lands on no control (the popover's own rule).
		if (relatedTarget !== null && !currentTarget.contains(relatedTarget)) onDrop("left");
	};
	const problem = tooLong ? t("commentTooLong", COMMENT_MAX) : refused;
	return (
		<Popover.Root popup={popup}>
			<Popover.Portal>
				<Popover.Positioner
					align={props.align}
					anchor={props.anchor}
					collisionPadding={8}
					side={props.side}
					sideOffset={6}
				>
					<Popover.Popup
						aria-label={t("comment")}
						className={styles.comment}
						data-cite-comment=""
						finalFocus={false}
						initialFocus={field}
						onBlur={onBlur}
						onKeyDown={onKeyDown}
					>
						<TextArea
							aria-invalid={tooLong || undefined}
							aria-label={t("comment")}
							className={styles.field}
							enterKeyHint="done"
							onFocus={onFocus}
							onValueChange={setText}
							placeholder={t("commentPlaceholder")}
							ref={field}
							rows={2}
							value={text}
						/>
						{problem === undefined ? null : (
							<p className={styles.failure} role="alert">
								{problem}
							</p>
						)}
						<div className={styles.buttons}>
							<Button data-cite-cancel="" density="compact" hierarchy="tertiary" onClick={() => onDrop("cancelled")}>
								{t("cancel")}
							</Button>
							<Button
								aria-keyshortcuts="Enter"
								data-cite-save=""
								density="compact"
								disabled={tooLong}
								hierarchy="primary"
								onClick={() => save(false)}
							>
								{t("save")}
								<Keys>↵</Keys>
							</Button>
							<Button
								aria-keyshortcuts={apple ? "Meta+Enter" : "Control+Enter"}
								data-cite-send=""
								density="compact"
								disabled={tooLong}
								hierarchy="secondary"
								onClick={() => save(true)}
							>
								{t("send")}
								<Keys>{apple ? "⌘↵" : "Ctrl+↵"}</Keys>
							</Button>
						</div>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** A button's keys, beside its word. */
function Keys({ children }: { readonly children: string }) {
	return (
		<span aria-hidden="true" className={styles.keys}>
			{children}
		</span>
	);
}
