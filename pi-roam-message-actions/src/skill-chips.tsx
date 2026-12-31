// A press on a skill's chip, in the composer or in a sent message, shows what the skill does, and opens its
// instructions in the File pane. Pi's own chip of a skill opens nothing and says only that it is a skill.
//
// The description is read from the source that suggests skills at `@`, so it shows before a session exists too. Where
// the file is only the session's worker knows (`skills.ts`), so the button is offered inside a session alone.

import { Button } from "@earendil-works/elanor-react";
import type { JsonValue, SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import {
	createPortal,
	ErrorLine,
	Popover,
	useAction,
	useHeld,
	useMessages,
	usePopup,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import { type Found, MentionTypes } from "@earendil-works/pi-roam/v1/web/mentions";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import styles from "./message-actions.module.css";
import { messages } from "./messages.ts";
import { SKILL, Skills } from "./own.ts";
import { followSkillChips, type SkillChip } from "./views.ts";

export function SkillChips({ view, where }: { readonly view: Element; readonly where: MentionWhere }) {
	// Numbered: a press on another chip while one shows starts afresh there.
	const [shown, setShown] = useState<{ readonly chip: SkillChip; readonly seq: number }>();
	const at = useRef<Element>(undefined);
	useLayoutEffect(() => {
		at.current = shown?.chip.element;
	}, [shown]);
	useEffect(() => {
		let seq = 0;
		return followSkillChips(
			view,
			() => at.current,
			(chip) => {
				seq += 1;
				setShown({ chip, seq });
			},
		);
	}, [view]);
	const closed = useCallback((seq: number) => setShown((now) => (now?.seq === seq ? undefined : now)), []);
	if (shown === undefined) return null;
	// Outside the composer's row below the field, which would take room for what a popover leaves in its place.
	return createPortal(
		<SkillCard chip={shown.chip} key={shown.seq} onClosed={() => closed(shown.seq)} where={where} />,
		document.body,
	);
}

type CardProps = { readonly chip: SkillChip; readonly where: MentionWhere; readonly onClosed: () => void };

function SkillCard({ chip, where, onClosed }: CardProps) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const { open, onOpenChange } = popup;
	useLayoutEffect(() => onOpenChange(true), [onOpenChange]);
	const card = useRef<HTMLDivElement>(null);
	const opened = useRef(false);
	useEffect(() => {
		if (open) opened.current = true;
		else if (opened.current) onClosed();
	}, [open, onClosed]);
	const { session, conversation } = where;
	return (
		<Popover.Root popup={popup}>
			<Popover.Portal>
				<Popover.Positioner align="start" anchor={chip.element} collisionPadding={8} side="top" sideOffset={6}>
					<Popover.Popup
						className={styles.skill}
						data-message-actions-skill={chip.name}
						finalFocus={() => chip.focus}
						initialFocus={card}
						ref={card}
					>
						<Popover.Title className={styles.skillName}>{chip.name}</Popover.Title>
						<Description name={chip.name} where={where} />
						{session === undefined || conversation === undefined ? null : (
							<Instructions
								conversation={conversation}
								label={t("skillOpen")}
								name={chip.name}
								onOpened={() => onOpenChange(false)}
								session={session}
							/>
						)}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** What the skill says it does, as the list at `@` has it. */
function Description({ name, where }: { readonly name: string; readonly where: MentionWhere }) {
	const { t } = useMessages(messages);
	const types = useRegistry(MentionTypes);
	const Source = [...(types ?? [])].find(([type]) => type === SKILL)?.[1].value.page.source;
	const [found, setFound] = useState<Found<JsonValue>>();
	const scope = useMemo(() => ({ workspace: where.workspace }), [where.workspace]);
	const description = found?.items.find(({ label }) => label === name)?.hint;
	return (
		<>
			{Source === undefined ? null : (
				<Source base purpose="insert" query={name} report={setFound} scope={scope} where={where} />
			)}
			{found?.error !== undefined ? (
				<ErrorLine text={found.error} />
			) : (
				// A region of its own that scrolls: reachable by keyboard.
				<p className={styles.skillText} data-message-actions-skill-text={found?.done ? "read" : "reading"} tabIndex={0}>
					{description ?? (found?.done ? t("skillUnknown") : "…")}
				</p>
			)}
		</>
	);
}

const NO_READ = [] as const;

/** Opens the skill's file beside the conversation; nothing where the session shows without a side pane. */
function Instructions(props: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly name: string;
	readonly label: string;
	readonly onOpened: () => void;
}) {
	const { session, conversation, name, label, onOpened } = props;
	const { t } = useMessages(messages);
	const side = useSessionSide();
	const hold = useHeld(Skills, side === undefined ? undefined : { session }, NO_READ);
	const skills = hold.kind === "ready" ? hold.held.can.send : undefined;
	const { overlap } = useAction(skills);
	const [problem, setProblem] = useState<string>();
	if (side === undefined || hold.kind === "unavailable") return null;
	const press = async () => {
		if (skills === undefined) return;
		const asked = await overlap((ctx) => skills.file({ conversation, name }, ctx));
		if (asked.kind === "failed") return setProblem(asked.error);
		if (asked.kind !== "done") return;
		if (asked.value === null) return setProblem(t("skillNoFile"));
		// The pending tab, as a file's chip opens it: the next file takes its place.
		side.open(FilePane, asked.value, { pending: true });
		onOpened();
	};
	return (
		<>
			<ErrorLine text={hold.kind === "failed" ? hold.error : problem} />
			<div>
				<Button
					data-message-actions-skill-open=""
					density="compact"
					disabled={skills === undefined}
					hierarchy="secondary"
					onClick={() => void press()}
				>
					{label}
				</Button>
			</div>
		</>
	);
}
