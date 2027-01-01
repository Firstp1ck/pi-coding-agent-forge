// A session's details: beside its card on hover and focus, or in a sheet from its row menu. Only what the card's own
// holds say now (`Facts`); a line without a fact isn't there. Nothing in them can be pressed.

import { Tooltip } from "@earendil-works/elanor-react";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { messages as sessions } from "@earendil-works/pi-roam/v1/sessions";
import { CloudIcon, ComputerIcon, InfoIcon, RowSheet, useMessages } from "@earendil-works/pi-roam/v1/web";
import { ProviderMark } from "@earendil-works/pi-roam/v1/web/providers";
import { markOf, reasonOf, TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ReactNode, useId, useLayoutEffect } from "react";
import { HOVER_CARD, useDetails } from "./details.ts";
import type { Facts } from "./facts.ts";
import styles from "./hover-card.module.css";
import { Icon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { ProjectBadge } from "./project-badge.tsx";
import { FOREVER } from "./snooze.ts";
import type { Place, ThreadRow } from "./thread-card.tsx";

type Props = {
	readonly row: ThreadRow;
	readonly place: Place | undefined;
	readonly facts: Facts;
	/** It waits for an answer of the reader. */
	readonly needed: boolean;
	/** Until when the reader snoozed it, while it is asleep. */
	readonly snoozedUntil: EpochMs | undefined;
};

/** Beside the card, its top at the card's, the window's edges kept clear. */
export function HoverCard(props: Props) {
	const { row } = props;
	const details = useDetails();
	const card = details.card(row.row);
	const id = useId();
	// The words for the row's link while they show: its accessible description, the native one's place taken by the same
	// failure in the details.
	useLayoutEffect(() => {
		const link = card?.querySelector("[data-coding-row]");
		if (link === null || link === undefined) return;
		const words = () => (link.getAttribute("aria-describedby") ?? "").split(/\s+/).filter((word) => word !== "");
		link.setAttribute("aria-describedby", [...words(), id].join(" "));
		return () => {
			// Only this one's own word, out of the attribute as it is now: others may have changed theirs meanwhile.
			const now = words();
			const rest = now.filter((word) => word !== id);
			if (rest.length === now.length) return;
			if (rest.length === 0) link.removeAttribute("aria-describedby");
			else link.setAttribute("aria-describedby", rest.join(" "));
		};
	}, [card, id]);
	return (
		<Tooltip.Root onOpenChange={(open) => (open ? undefined : details.hover.dismiss())} open>
			<Tooltip.Portal>
				<Tooltip.Positioner
					align="start"
					anchor={card}
					collisionAvoidance={{ side: "flip", align: "shift", fallbackAxisSide: "none" }}
					collisionPadding={8}
					side="inline-end"
					sideOffset={4}
				>
					<Tooltip.Popup className={styles.popup} id={id} role="tooltip" {...{ [HOVER_CARD]: row.row }}>
						<p className={styles.title} dir="auto">
							{row.name}
						</p>
						<Lines {...props} />
					</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}

/** From the row menu: the same lines with their names, for a finger and for reading at leisure. */
export function DetailsSheet(props: Props) {
	const { t } = useMessages(messages);
	const details = useDetails();
	return (
		<RowSheet
			data={{ "data-thread-details": props.row.row }}
			Icon={InfoIcon}
			line={null}
			onClose={() => details.closeSheet()}
			title={t("details")}
		>
			{() => (
				<div className={styles.sheet}>
					<p className={styles.title} dir="auto">
						{props.row.name}
					</p>
					<Lines {...props} />
				</div>
			)}
		</RowSheet>
	);
}

function Lines({ row, place, facts, needed, snoozedUntil }: Props) {
	const { t } = useMessages(messages);
	const host = useMessages(sessions).t;
	const { machine, folder, branch, model, provider } = facts;
	const status = needed ? "needed" : markOf(row);
	const reason = reasonOf(row);
	return (
		<dl className={styles.lines}>
			{place === undefined ? null : (
				<Line
					icon={
						place.kind === "none" ? (
							<Icon name="noProject" />
						) : (
							<ProjectBadge name={place.name} project={row.parent} />
						)
					}
					fact="project"
					name={t("project")}
				>
					{place.kind === "none" ? t("noProject") : place.name}
				</Line>
			)}
			{machine === undefined ? null : (
				<Line fact="machine" icon={machine.local ? <ComputerIcon /> : <CloudIcon />} name={t("machine")}>
					{machine.name}
				</Line>
			)}
			{branch === undefined ? null : (
				<Line fact="branch" icon={<Icon name="branch" />} name={t("branch")}>
					{branch}
				</Line>
			)}
			{folder === undefined ? null : (
				<Line fact="folder" icon={<Icon name="folder" />} name={t("folder")} named>
					{folder}
				</Line>
			)}
			{model === undefined && provider === undefined ? null : (
				<Line
					fact="model"
					icon={provider === undefined ? null : <ProviderMark kind={provider.kind} name={provider.name} size="0.75rem" />}
					name={model === undefined ? t("provider") : t("model")}
				>
					{[model, provider?.name].filter((part) => part !== undefined).join(" · ")}
				</Line>
			)}
			<Line
				fact="status"
				icon={<Icon name={status === "idle" ? "clock" : status} />}
				name={t(status === "idle" ? "lastActivity" : "status")}
				named={status === "idle"}
				status={status}
			>
				{status === "failed"
					? reason === undefined
						? host("markFailed")
						: host("markFailedWhy", reason)
					: status === "working"
						? host("markWorking")
						: status === "unread"
							? host("markUnread")
							: status === "needed"
								? t("neededThreads")
								: null}
				{status === "idle" ? <TimeAgo at={row.touchedAt} /> : null}
			</Line>
			{snoozedUntil === undefined ? null : (
				<Line fact="snoozed" icon={<Icon name="wake" />} name={t("snoozed")}>
					{snoozedUntil === FOREVER ? t("wakesNever") : t("wakesAt", snoozedUntil)}
				</Line>
			)}
		</dl>
	);
}

/** One fact. Its name is read out beside the icon; `named`: shown too, where the icon alone could be misread. */
function Line({
	fact,
	icon,
	name,
	named = false,
	status,
	children,
}: {
	readonly fact: string;
	readonly icon: ReactNode;
	readonly name: string;
	readonly named?: boolean;
	readonly status?: string;
	readonly children: ReactNode;
}) {
	return (
		<div className={styles.line} data-status={status} data-thread-fact={fact}>
			<dt>
				<span aria-hidden="true" className={styles.icon}>
					{icon}
				</span>
				<span className={named ? styles.name : `${styles.name} ${styles.quiet}`}>{name}</span>
			</dt>
			<dd dir="auto">{children}</dd>
		</div>
	);
}
