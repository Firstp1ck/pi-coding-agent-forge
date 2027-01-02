// The composer's part of the plugin, in each conversation: it offers running commands to the answers of its view, puts
// Copy under people's messages and shows what a skill's chip names, which it does on a start screen too. In a session's main conversation it also offers forking, puts the pencil under the
// reader's own messages, and takes an edited message into the composer. It draws nothing in the composer itself: it
// stands in the row below the field, the one place a phone keeps every part mounted.

import { Composer, type ComposerChip, IconButton } from "@earendil-works/elanor-react";
import { mayMake, type PersonId, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	createPortal,
	type Access,
	EditIcon,
	useAction,
	useHeld,
	useLinks,
	useMe,
	useMessages,
	useSheet,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import type { EntryId } from "@earendil-works/pi-roam/v1/worker";
import { useCallback, useEffect, useState } from "react";
import { CopyMessage } from "./copy-message.tsx";
import { dropHanded, handedAt, handedKey, take } from "./draft.ts";
import { EditDialog } from "./edit-dialog.tsx";
import styles from "./message-actions.module.css";
import { messages } from "./messages.ts";
import { Forks, Rewind } from "./own.ts";
import { Tip } from "./tip.tsx";
import { OfferRun } from "./offer-run.tsx";
import { SkillChips } from "./skill-chips.tsx";
import { offer, type Said, saidIn, viewOf, watchView } from "./views.ts";

/** The part; outside a session its skills alone. */
export function ViewPart({ where }: ComposerButtonProps) {
	const { session, conversation } = where;
	return (
		<>
			<Skills where={where} />
			{session === undefined || conversation === undefined ? null : (
				<InView conversation={conversation} key={conversation} session={session} />
			)}
		</>
	);
}

function Skills({ where }: Pick<ComposerButtonProps, "where">) {
	const [view, setView] = useState<Element>();
	const find = useCallback((marker: HTMLElement | null) => setView(viewOf(marker)), []);
	return (
		<>
			<span data-message-actions-view="skills" hidden ref={find} />
			{view === undefined ? null : <SkillChips view={view} where={where} />}
		</>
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
			{view === undefined ? null : <MessageButtons {...here} isMain={isMain} view={view} />}
			{view === undefined || !isMain ? null : <OfferFork {...here} view={view} />}
		</>
	);
}

const NO_READ = [] as const;
const INFO = ["info"] as const;
const MAKES = ["makes"] as const;

/** Takes the draft of a rewind this browser asked for, once its conversation is the main one. Draws nothing. */
function TakeDraft(props: Here & {
	readonly person: PersonId;
	readonly rewind: Access<typeof Rewind, "configure">;
	/** The newest message of a person shown in the conversation. */
	readonly newest: number;
}) {
	const { session, conversation, person, rewind, newest } = props;
	const actions = Composer.useActions<ComposerChip>();
	const { overlap } = useAction(rewind);
	useEffect(() => {
		const at = handedKey(person, session);
		const left = handedAt(at).filter((handed) => handed.left !== conversation);
		if (left.length === 0) return;
		let still = true;
		void overlap(async (ctx) => {
			const { id } = await rewind.madeBy({ conversation }, ctx);
			if (!still) return;
			// The session went on without the others, which are refused from now on.
			for (const other of left) if (other.id !== id) dropHanded(at, other.id);
			const taken = id !== null && (await take(at, id, actions, () => still));
			if (taken && !matchMedia("(pointer: coarse)").matches) actions.focus({ at: "end" });
		});
		return () => {
			still = false;
		};
	}, [person, session, conversation, rewind, overlap, actions]);
	useEffect(() => {
		// Refused from now on too: something was said after it was asked for.
		const at = handedKey(person, session);
		for (const { id, left, last } of handedAt(at)) if (left === conversation && newest > last) dropHanded(at, id);
	}, [person, session, conversation, newest]);
	return null;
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

/** Copy under each message a person wrote in `view`, the pencil under the reader's own, and its dialog. */
function MessageButtons({ session, conversation, view, isMain }: InView & { readonly isMain: boolean }) {
	const { t } = useMessages(messages);
	const feed = useHeld(AgentConversation, { session, conversation }, NO_READ);
	const reader = feed.kind === "ready" ? feed.held.can.read : undefined;
	const hold = useHeld(Rewind, isMain ? { session } : undefined, NO_READ);
	const can = hold.kind === "ready" ? hold.held.can : undefined;
	const rewind = can?.send === undefined ? undefined : can.configure;
	const said = useSaid(view);
	const me = useMe();
	const person = me?.kind === "person" ? me.person : undefined;
	const sheet = useSheet();
	const [editing, setEditing] = useState<EntryId>();
	return (
		<>
			{[...said].map(([message, { entry, own }]) =>
				createPortal(
					<div className={styles.buttons} data-message-actions-slot="">
						{reader === undefined ? null : <CopyMessage entry={entry} reader={reader} />}
						{rewind === undefined || !own ? null : (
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
						)}
					</div>,
					message,
					String(entry),
				),
			)}
			{person === undefined || rewind === undefined ? null : (
				<TakeDraft
					conversation={conversation}
					newest={Math.max(0, ...[...said.values()].map(({ entry }) => entry))}
					person={person}
					rewind={rewind}
					session={session}
				/>
			)}
			{editing === undefined || person === undefined || rewind === undefined ? null : (
				<EditDialog
					key={editing}
					onClose={sheet.close}
					open={sheet.isOpen(DIALOG)}
					person={person}
					rewind={rewind}
					session={session}
					target={{ conversation, entry: editing }}
				/>
			)}
		</>
	);
}

const NONE: ReadonlyMap<Element, Said> = new Map();

/** The messages of people `view` draws now. */
function useSaid(view: Element): ReadonlyMap<Element, Said> {
	const [said, setSaid] = useState(NONE);
	useEffect(() => {
		const look = () =>
			setSaid((before) => {
				const now = saidIn(view);
				const same =
					now.size === before.size &&
					[...now].every(([message, { entry, own }]) => {
						const was = before.get(message);
						return was?.entry === entry && was.own === own;
					});
				return same ? before : now;
			});
		look();
		return watchView(view, look);
	}, [view]);
	return said;
}
