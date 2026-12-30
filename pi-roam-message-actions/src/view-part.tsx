// The composer's part of the plugin, in each conversation: it offers running commands and, in a session's main
// conversation, forking to the answers of its view, puts the pencil under the reader's own messages, and takes an edited message into the composer. It draws nothing in
// the composer itself: it stands in the row below the field, the one place a phone keeps every part mounted.

import { Composer, type ComposerChip, IconButton } from "@earendil-works/elanor-react";
import { mayMake, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	createPortal,
	EditIcon,
	useAction,
	useHeld,
	useLinks,
	useMessages,
	useSheet,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import type { EntryId } from "@earendil-works/pi-roam/v1/worker";
import { useCallback, useEffect, useState } from "react";
import { take } from "./draft.ts";
import { EditDialog } from "./edit-dialog.tsx";
import styles from "./message-actions.module.css";
import { messages } from "./messages.ts";
import { Forks, Rewind } from "./own.ts";
import { Tip } from "./tip.tsx";
import { OfferRun } from "./offer-run.tsx";
import { offer, ownMessages, viewOf } from "./views.ts";

/** The part; nothing outside a session, and Run alone beside a subagent's conversation. */
export function ViewPart({ where }: ComposerButtonProps) {
	const { session, conversation } = where;
	return session === undefined || conversation === undefined ? null : (
		<InView conversation={conversation} key={conversation} session={session} />
	);
}

type Here = { readonly session: SessionId; readonly conversation: ConversationKey };

function InView(here: Here) {
	const [view, setView] = useState<Element>();
	const find = useCallback((marker: HTMLElement | null) => setView(viewOf(marker)), []);
	const main = useMainConversation(here.session);
	const isMain = main.kind === "ready" && main.main === here.conversation;
	return (
		<>
			<span data-message-actions-view={isMain ? "main" : "other"} hidden ref={find} />
			{view === undefined ? null : <OfferRun {...here} view={view} />}
			{view === undefined || !isMain ? null : <Main {...here} view={view} />}
		</>
	);
}

const NO_READ = [] as const;
const INFO = ["info"] as const;
const MAKES = ["makes"] as const;

function Main({ session, conversation, view }: InView) {
	const actions = Composer.useActions<ComposerChip>();
	useEffect(() => {
		if (take(session, conversation, actions) && !matchMedia("(pointer: coarse)").matches) actions.focus({ at: "end" });
	}, [session, conversation, actions]);
	return (
		<>
			<OfferFork conversation={conversation} session={session} view={view} />
			<Edits conversation={conversation} session={session} view={view} />
		</>
	);
}

export type InView = Here & { readonly view: Element };

/** Offers forking to the answers of `view` while the reader may make a session where this one is. Draws nothing. */
function OfferFork({ session, conversation, view }: InView) {
	const own = useWorkspace(session, INFO);
	const info = own.kind === "ready" ? own.held.data.info : undefined;
	const above = useWorkspace(info?.parent ?? undefined, MAKES);
	const makes = above.kind === "ready" && mayMake(above.held.data.makes, SessionWorkspace);
	const forks = useHeld(Forks, makes ? { session } : undefined, NO_READ);
	const held = forks.kind === "ready" ? forks.held : undefined;
	const { overlap } = useAction(held);
	const links = useLinks();
	useEffect(() => {
		if (held === undefined) return;
		return offer(view, "fork", async (entry) => {
			const made = await overlap((ctx) => held.plain.fork({ conversation, entry }, ctx));
			if (made.kind === "failed") return made.error;
			if (made.kind === "done") links.open({ kind: "workspace", workspace: made.value.session });
			return undefined;
		});
	}, [view, held, overlap, links, conversation]);
	return null;
}

const DIALOG = "edit";

/** The pencil under each of the reader's own messages in `view`, and its dialog. */
function Edits({ session, conversation, view }: InView) {
	const { t } = useMessages(messages);
	const hold = useHeld(Rewind, { session }, NO_READ);
	const can = hold.kind === "ready" ? hold.held.can : undefined;
	const rewind = can?.send === undefined ? undefined : can.configure;
	const own = useOwnMessages(rewind === undefined ? undefined : view);
	const sheet = useSheet();
	const [editing, setEditing] = useState<EntryId>();
	if (rewind === undefined) return null;
	return (
		<>
			{[...own].map(([message, entry]) =>
				createPortal(
					<div className={styles.edit} data-message-actions-slot="">
						<Tip label={t("edit")}>
							<IconButton
								aria-label={t("edit")}
								data-message-actions-edit={entry}
								onClick={() => {
									setEditing(entry);
									sheet.open(DIALOG);
								}}
							>
								<EditIcon />
							</IconButton>
						</Tip>
					</div>,
					message,
					String(entry),
				),
			)}
			{editing === undefined ? null : (
				<EditDialog
					key={editing}
					onClose={sheet.close}
					open={sheet.isOpen(DIALOG)}
					rewind={rewind}
					session={session}
					target={{ conversation, entry: editing }}
				/>
			)}
		</>
	);
}

const NONE: ReadonlyMap<Element, EntryId> = new Map();

/** The reader's own messages `view` draws now, each with its entry. */
function useOwnMessages(view: Element | undefined): ReadonlyMap<Element, EntryId> {
	const [own, setOwn] = useState(NONE);
	useEffect(() => {
		if (view === undefined) return setOwn(NONE);
		const look = () =>
			setOwn((before) => {
				const now = ownMessages(view);
				const same = now.size === before.size && [...now].every(([message, entry]) => before.get(message) === entry);
				return same ? before : now;
			});
		look();
		// An answer being written changes the page many times a second: looked at once per frame at most.
		let frame = 0;
		const observer = new MutationObserver(() => {
			if (frame !== 0) return;
			frame = requestAnimationFrame(() => {
				frame = 0;
				look();
			});
		});
		observer.observe(view, { childList: true, subtree: true });
		return () => {
			observer.disconnect();
			cancelAnimationFrame(frame);
		};
	}, [view]);
	return own;
}
