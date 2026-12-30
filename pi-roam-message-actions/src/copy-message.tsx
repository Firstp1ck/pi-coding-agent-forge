// Copy under a person's message: the words as they were sent, read from the message's entry. The page's own text is no
// source for them: a quote shows there without its Markdown, and cut.

import { announce, IconButton } from "@earendil-works/elanor-react";
import type { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { type Access, CheckIcon, ErrorIcon, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { EntryId, EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import { useEffect, useState } from "react";
import { CopyIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import { said } from "./said.ts";
import { Tip } from "./tip.tsx";

export type Reader = Access<typeof AgentConversation, "read">;

/** How long the button says that it copied, in milliseconds. */
const SAYS = 2_000;

const LABELS = { idle: "copy", copied: "copied", failed: "copyFailed" } as const;
const ICONS = { idle: CopyIcon, copied: CheckIcon, failed: ErrorIcon };

export function CopyMessage({ reader, entry }: { readonly reader: Reader; readonly entry: EntryId }) {
	const { t } = useMessages(messages);
	const { overlap } = useAction(reader);
	// A new object per press, so that a second one starts the time again. A failure stays until the next press.
	const [last, setLast] = useState<{ readonly state: keyof typeof LABELS }>({ state: "idle" });
	useEffect(() => {
		if (last.state !== "copied") return;
		const timer = setTimeout(() => setLast({ state: "idle" }), SAYS);
		return () => clearTimeout(timer);
	}, [last]);
	const press = async (button: Element) => {
		const { kind } = await overlap((ctx) =>
			write(async () => {
				const { items } = await reader.entries({ minEntry: entry, maxEntry: entry, limit: 1 }, ctx);
				// Durable's record, as the session's worker read it.
				const found = items[0] as EntryRecord | undefined;
				if (found === undefined) throw new Error("message-actions: the message is gone");
				return said(found).said;
			}),
		);
		const state = kind === "done" ? "copied" : "failed";
		setLast({ state });
		announce(t(LABELS[state]), button);
	};
	const label = t(LABELS[last.state]);
	const Icon = ICONS[last.state];
	return (
		<Tip label={label}>
			<IconButton
				aria-label={label}
				data-message-actions-copy={last.state}
				onClick={(event) => void press(event.currentTarget)}
			>
				<Icon />
			</IconButton>
		</Tip>
	);
}

/** Writes what `read` answers to the clipboard. Asked for within the press: Safari refuses a write that comes later. */
function write(read: () => Promise<string>): Promise<void> {
	// Missing where the page is not served over HTTPS or from this device.
	const clipboard = navigator.clipboard as Clipboard | undefined;
	if (clipboard === undefined) throw new Error("message-actions: this page has no clipboard");
	const text = read().then((words) => new Blob([words], { type: "text/plain" }));
	return clipboard.write([new ClipboardItem({ "text/plain": text })]);
}
