// The agent's ask, answered on the person's own page: the chat behind their password, opened ready to pick messages. What
// is picked goes to the agent as any other "Send to Pi"; the answer says only whether something did.

import { Button } from "@earendil-works/elanor-react";
import { type Static, sessionOf } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type RequestFormProps, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useEffect } from "react";
import { messages } from "../messages.ts";
import type { AskForChat } from "../request.ts";
import styles from "./chat.module.css";
import { ChatView } from "./chat-view.tsx";
import { Keeper } from "./keeper.tsx";
import { DoneSlot, useChat } from "./state.ts";

type Props = RequestFormProps<Static<typeof AskForChat.input>, Static<typeof AskForChat.answer>>;

export function AskForm(form: Props) {
	const { t } = useMessages(messages);
	const [done, setDone] = usePageSlot(DoneSlot, form.request);
	const { compact, canAnswer, refreshing, pending, failed } = form;
	const ready = canAnswer && !refreshing && !pending;
	// The reply follows what was done, once the request takes one: a form read again meanwhile drops a reply given to
	// it before. From the sheet alone, as the card shows the same request behind it.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `answer` changes with each reading, `ready` says when.
	useEffect(() => {
		if (done !== undefined && ready && !failed && !compact) void form.answer({ shared: done });
	}, [done, ready, failed, compact]);
	if (!canAnswer && !refreshing) return null;
	// Only the reply is left to do, so nothing is sent twice.
	if (done !== undefined)
		return (
			<div data-people-chat-ask="done">
				<ErrorLine text={failed ? t(done ? "sentNotAnswered" : "notAnswered") : undefined} />
				<div className={styles.actions}>
					<Button disabled={!ready} onClick={() => void form.answer({ shared: done })}>
						{t("finish")}
					</Button>
				</div>
			</div>
		);
	return (
		// While the request is read again the form stays mounted, hidden, with what was picked and written.
		<div data-people-chat-ask={compact ? "card" : "sheet"} hidden={refreshing} inert={refreshing || pending}>
			{compact ? null : <Opened answer={setDone} workspace={form.workspace} />}
			<ErrorLine text={failed ? t("notAnswered") : undefined} />
			<div className={styles.actions}>
				<Button disabled={!ready} hierarchy="tertiary" onClick={() => void form.decline()}>
					{t("decline")}
				</Button>
				{compact ? <Button onClick={form.openSheet}>{t("askOpen")}</Button> : null}
			</div>
		</div>
	);
}

type OpenedProps = Pick<Props, "workspace"> & { readonly answer: (shared: boolean) => void };

/** Holds the chat only while the sheet shows it. */
function Opened({ workspace, answer }: OpenedProps) {
	const session = sessionOf(workspace);
	const chat = useChat(session, "request");
	return (
		<div className={styles.asked}>
			{/* From the Inbox no session is open, whose title bar button would do this. */}
			{chat.kind === "ready" ? <Keeper held={chat.held} session={session} /> : null}
			<ChatView chat={chat} onAnswered={answer} session={session} />
		</div>
	);
}
