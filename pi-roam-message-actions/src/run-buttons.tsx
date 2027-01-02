// Run beside Copy in each shell block of a finished answer. The foot draws it: it alone knows the answer's Markdown.

import { IconButton } from "@earendil-works/elanor-react";
import { createPortal, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect, useMemo, useState } from "react";
import { codeBlocksIn, type Command, commandsShown } from "./commands.ts";
import styles from "./message-actions.module.css";
import { RunIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import { Tip } from "./tip.tsx";
import { codeBlocks, type Offers } from "./views.ts";

type Block = { readonly actions: Element; readonly command: Command };

export function RunButtons(props: {
	/** An element of the answer's foot. */
	readonly foot: Element;
	readonly markdown: string;
	readonly run: Offers["run"];
	readonly onFailed: (why: string | undefined) => void;
}) {
	const { foot, markdown, run, onFailed } = props;
	const { t } = useMessages(messages);
	const written = useMemo(() => codeBlocksIn(markdown), [markdown]);
	const [blocks, setBlocks] = useState<readonly Block[]>([]);
	const [running, setRunning] = useState<Element>();
	useLayoutEffect(() => {
		if (written.every(({ command }) => command === undefined)) return;
		const drawn = codeBlocks(foot);
		const commands = commandsShown(written, drawn.map(({ code }) => code));
		setBlocks(
			drawn.flatMap(({ actions }, at) => {
				const command = commands[at];
				return command === undefined ? [] : [{ actions, command }];
			}),
		);
	}, [foot, written]);
	const press = async ({ actions, command }: Block) => {
		if (running !== undefined) return;
		setRunning(actions);
		onFailed(undefined);
		try {
			onFailed(await run(command));
		} finally {
			setRunning(undefined);
		}
	};
	return blocks.map((block, at) =>
		createPortal(
			<span className={styles.run}>
				<Tip label={t("run")}>
					<IconButton
						aria-busy={running === block.actions}
						aria-label={t("run")}
						className={running === block.actions ? styles.busy : undefined}
						data-message-actions-run=""
						onClick={() => void press(block)}
					>
						<RunIcon />
					</IconButton>
				</Tip>
			</span>,
			block.actions,
			String(at),
		),
	);
}
