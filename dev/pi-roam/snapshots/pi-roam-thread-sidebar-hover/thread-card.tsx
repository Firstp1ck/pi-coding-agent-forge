// One session as a card: its project and status above the host's own row, its branch or machine and its model provider
// below. The row in the middle is `RailRowView` as the host draws it, laid over the whole card, so its link, menu (Pin
// among it), rename, drag and focus are the host's. The words around it take no presses.

import { type SelectionRow, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { messages as sessions } from "@earendil-works/pi-roam/v1/sessions";
import { CloudIcon, ComputerIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { ProviderMark } from "@earendil-works/pi-roam/v1/web/providers";
import { markOf, reasonOf, TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { memo, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { useDetails, useHovered, useInSheet } from "./details.ts";
import { useFacts } from "./facts.ts";
import { DetailsSheet, HoverCard } from "./hover-card.tsx";
import { Icon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { PINNED } from "./own.ts";
import { ProjectBadge } from "./project-badge.tsx";
import styles from "./threads.module.css";

export type ThreadRow = SelectionRow<WorkspaceId>;

/** The place a session is in, as its reader may know it: a project (or another place) by name, or right below Pi. */
export type Place = { readonly kind: "project"; readonly name: string } | { readonly kind: "none" };

export type CardProps = {
	readonly row: ThreadRow;
	/** `undefined` while its name loads, or where the reader may not know it. */
	readonly place: Place["kind"] | undefined;
	readonly placeName: string | undefined;
	readonly model: RailModel;
};

/** The host's own words for its statuses. Unread is a read marker: the answer may as well ask something of the reader. */
const STATUS = { unread: "markUnread", working: "markWorking", failed: "markFailed" } as const;

export const ThreadCard = memo(function ThreadCard({ row, place, placeName, model }: CardProps) {
	const { t } = useMessages(messages);
	const status = markOf(row);
	const host = useMessages(sessions).t;
	const railRow = useMemo(() => railRowOf(row), [row]);
	const selected = model.state.useSelected(railRow);
	const card = useRef<HTMLLIElement>(null);
	const seen = useSeen(card);
	const details = useDetails();
	useEffect(() => details.add(row.row, card.current!), [details, row.row]);
	const known = useMemo<Place | undefined>(
		() =>
			place === "none"
				? { kind: "none" }
				: place === "project" && placeName !== undefined
					? { kind: "project", name: placeName }
					: undefined,
		[place, placeName],
	);
	return (
		<li
			className={styles.card}
			data-lines={place === "none" ? "2" : "3"}
			data-selected={selected ? "" : undefined}
			data-status={status}
			data-thread-card={row.row}
			ref={card}
		>
			<div className={styles.context}>
				{place === "project" && placeName !== undefined ? (
					<>
						<ProjectBadge name={placeName} project={row.parent} />
						<span className={styles.place} data-thread-project={row.parent}>
							{placeName}
						</span>
					</>
				) : place === "none" ? (
					<>
						<Icon name="noProject" />
						<span className={styles.place} data-thread-project="">
							{t("noProject")}
						</span>
					</>
				) : null}
				{row.marks[PINNED.name] === true ? (
					<span aria-label={t("pinned")} className={styles.pin} data-thread-pin="" role="img">
						<Icon name="pin" />
					</span>
				) : null}
				<span className={styles.slot} data-thread-status={status}>
					{status === "idle" ? (
						<TimeAgo at={row.touchedAt} />
					) : (
						<>
							<Icon name={status} />
							{host(STATUS[status])}
						</>
					)}
				</span>
			</div>
			<RailRowView model={model} row={railRow} />
			<div className={styles.meta} title={status === "failed" ? reasonOf(row) : undefined}>
				{seen ? <Below place={known} row={row} /> : null}
			</div>
		</li>
	);
});

/** A card of the folded Working shelf: only the one the main area shows. */
export const ShelvedCard = memo(function ShelvedCard(props: CardProps) {
	const railRow = useMemo(() => railRowOf(props.row), [props.row]);
	return props.model.state.useSelected(railRow) ? <ThreadCard {...props} /> : null;
});

/**
 * The host's row for a Selection's row: its path is its parent and itself, all such a row names (`RailRow`), as the
 * host's own Pinned section makes it.
 */
function railRowOf({ row, kind, name, parent, touchedAt, attention, summary, marks }: ThreadRow): RailRow {
	return {
		kind: "workspace",
		workspace: row,
		workspaceKind: kind,
		name,
		path: [parent, row],
		presence: { kind: "present", touchedAt, attention, summary, marks },
		access: undefined,
	};
}

/**
 * A card's third line, and the session's details while they show: all from the one set of holds of this session
 * (`useFacts`), so neither asks anything of its own and neither can show another session's.
 */
function Below({ row, place }: { readonly row: ThreadRow; readonly place: Place | undefined }) {
	const session = sessionOf(row.row);
	const facts = useFacts(session, row.touchedAt);
	const details = useDetails();
	const hovered = useHovered(details, row.row);
	const inSheet = useInSheet(details, row.row);
	const { branch, machine, provider } = facts;
	return (
		<>
			{branch !== undefined ? (
				<Branch name={branch} />
			) : machine !== undefined ? (
				<span className={styles.machine} data-thread-machine="">
					{machine.local ? <ComputerIcon /> : <CloudIcon />}
					<span>{machine.name}</span>
				</span>
			) : null}
			{provider === undefined ? null : (
				<span className={styles.provider} data-thread-provider={provider.kind}>
					<ProviderMark kind={provider.kind} labelled name={provider.name} size="0.875rem" />
				</span>
			)}
			{hovered === undefined ? null : <HoverCard facts={facts} place={place} row={row} />}
			{inSheet ? <DetailsSheet facts={facts} place={place} row={row} /> : null}
		</>
	);
}

/** How much of a long branch's end stays: the end tells branches of one prefix apart. */
const TAIL = 9;

/** A branch, a long one cut in its middle. */
function Branch({ name }: { readonly name: string }) {
	const cut = name.length > TAIL * 2 ? name.length - TAIL : name.length;
	return (
		<span className={styles.branch} data-thread-branch={name}>
			<span>{name.slice(0, cut)}</span>
			{cut === name.length ? null : <span>{name.slice(cut)}</span>}
		</span>
	);
}

/** Whether the element was ever near the visible part of the rail. */
function useSeen(element: RefObject<HTMLElement | null>): boolean {
	const [seen, setSeen] = useState(false);
	useEffect(() => {
		if (seen || element.current === null) return;
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
			},
			{ rootMargin: "160px" },
		);
		observer.observe(element.current);
		return () => observer.disconnect();
	}, [seen, element]);
	return seen;
}
