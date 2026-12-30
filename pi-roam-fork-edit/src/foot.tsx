// The row under an answer with Fork between Copy and Reply: Pi's own row, one button added.

import { IconButton } from "@earendil-works/elanor-react";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { AnswerFootProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useState } from "react";
import styles from "./fork-edit.module.css";
import { ForkIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import { Tip } from "./tip.tsx";
import { entryOf, useFork, viewOf } from "./views.ts";

export function ForkFoot(props: AnswerFootProps) {
	const { BuiltIn, copy } = props;
	const { t } = useMessages(messages);
	const [view, setView] = useState<Element>();
	const find = useCallback((marker: HTMLElement | null) => setView(viewOf(marker)), []);
	const fork = useFork(view);
	const [busy, setBusy] = useState(false);
	const [failed, setFailed] = useState<string>();
	const press = async (button: Element) => {
		const entry = entryOf(button);
		if (fork === undefined || entry === undefined || busy) return;
		setBusy(true);
		setFailed(undefined);
		try {
			setFailed(await fork(entry));
		} finally {
			setBusy(false);
		}
	};
	const pieces = (
		<>
			{copy}
			{fork === undefined ? null : (
				<Tip label={t("fork")}>
					<IconButton
						aria-busy={busy}
						aria-label={t("fork")}
						className={busy ? styles.busy : undefined}
						data-fork-edit-fork=""
						onClick={(event) => void press(event.currentTarget)}
					>
						<ForkIcon />
					</IconButton>
				</Tip>
			)}
		</>
	);
	return (
		<>
			<BuiltIn {...props} copy={pieces} />
			<span hidden ref={find} />
			{failed === undefined ? null : (
				<div data-fork-edit-error="" role="alert">
					<ErrorLine text={t("forkFailed", failed)} />
				</div>
			)}
		</>
	);
}
