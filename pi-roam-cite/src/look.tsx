// A sent citation in full, shown at its chip when it is pressed: the cited text and the comment, to read and select.

import { Popover, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import type { LookProps } from "@earendil-works/pi-roam/v1/web/mentions";
import { useEffect, useLayoutEffect, useRef } from "react";
import styles from "./cite.module.css";
import { messages } from "./messages.ts";
import type { Citation } from "./own.ts";

export function CitationLook({ subject, origin, ended }: LookProps<Citation>) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const { open, onOpenChange } = popup;
	useLayoutEffect(() => onOpenChange(true), [onOpenChange]);
	const opened = useRef(false);
	useEffect(() => {
		if (open) opened.current = true;
		else if (opened.current) ended("closed");
	}, [open, ended]);
	return (
		<Popover.Root popup={popup}>
			<Popover.Portal>
				<Popover.Positioner align="start" anchor={origin} collisionPadding={8} side="bottom" sideOffset={6}>
					<Popover.Popup
						className={styles.look}
						data-cite-look=""
						finalFocus={() => (origin?.closest<HTMLElement>("button") ?? null)}
					>
						<Popover.Title className={styles.heading}>{t("cited")}</Popover.Title>
						{/* A region of its own that scrolls: reachable by keyboard. */}
						{/* biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls. */}
						<blockquote className={styles.quoted} tabIndex={0}>
							{subject.text}
						</blockquote>
						{subject.comment === undefined ? null : (
							<>
								<h3 className={styles.heading}>{t("commented")}</h3>
								<p className={styles.said}>{subject.comment}</p>
							</>
						)}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}
