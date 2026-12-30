// The row under an answer with Fork between Copy and Reply: Pi's own row, one button added. It also puts Run into the
// answer's shell blocks (`run-buttons.tsx`).

import { IconButton } from "@earendil-works/elanor-react";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { AnswerFootProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo, useState } from "react";
import styles from "./message-actions.module.css";
import { ForkIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import { RunButtons } from "./run-buttons.tsx";
import { Tip } from "./tip.tsx";
import { entryOf, useOffer, viewOf } from "./views.ts";

export function ForkFoot(props: AnswerFootProps) {
	const { BuiltIn, answer, copy } = props;
	const { t } = useMessages(messages);
	const [marker, setMarker] = useState<HTMLElement | null>(null);
	const view = useMemo(() => viewOf(marker), [marker]);
	const fork = useOffer(view, "fork");
	const run = useOffer(view, "run");
	const [busy, setBusy] = useState(false);
	const [failed, setFailed] = useState<string>();
	const press = async (button: Element) => {
		const entry = entryOf(button);
		if (fork === undefined || entry === undefined || busy) return;
		setBusy(true);
		setFailed(undefined);
		try {
			const why = await fork(entry);
			setFailed(why === undefined ? undefined : t("forkFailed", why));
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
						data-message-actions-fork=""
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
			<span hidden ref={setMarker} />
			{marker === null || run === undefined ? null : (
				<RunButtons
					foot={marker}
					markdown={answer.markdown}
					onFailed={(why) => setFailed(why === undefined ? undefined : t("runFailed", why))}
					run={run}
				/>
			)}
			{failed === undefined ? null : (
				<div data-message-actions-error="" role="alert">
					<ErrorLine text={failed} />
				</div>
			)}
		</>
	);
}
