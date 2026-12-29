// The flat thread list: every session the reader is present in below the rail's root, as cards, pinned ones first, then
// the Working shelf. The host's Pinned section and tree stay mounted under it, hidden (sidebar.module.css): the row menu
// offers Pin only while Pinned is there. Where the lists can't be read (a guest at a place they only pass through), this
// draws nothing and the host's tree shows.

import { Button } from "@earendil-works/elanor-react";
import { type Context, Pi, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	useAction,
	useMessages,
	usePageSlot,
	useSelection,
	useTargetNames,
} from "@earendil-works/pi-roam/v1/web";
import type { RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { type ComponentType, type ReactNode, type RefObject, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useDetails, useHoverEvents } from "./details.ts";
import { Icon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { Threads, Working } from "./own.ts";
import { SCREEN, Scope, View, WorkingOpen } from "./state.ts";
import { type CardProps, type Place, ShelvedCard, ThreadCard, type ThreadRow } from "./thread-card.tsx";
import styles from "./threads.module.css";

export function ThreadsSection({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const [view] = usePageSlot(View);
	return view === "threads" ? <ThreadList model={model} root={root} /> : null;
}

const NO_ROWS: readonly ThreadRow[] = [];

function ThreadList({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const [scope, setScope] = usePageSlot(Scope, root);
	const workspace = scope ?? root;
	const threads = useSelection(Threads, { workspace, ...SCREEN });
	const working = useSelection(Working, { workspace, ...SCREEN });
	const rows = threads.kind === "ready" ? threads.rows : NO_ROWS;
	const busy = working.kind === "ready" ? working.rows : NO_ROWS;
	const placeOf = usePlaces(rows, busy);
	const list = useRef<HTMLDivElement>(null);
	useFocusKept(list, rows, busy);
	const refused = scope === null && (threads.kind === "unavailable" || threads.kind === "failed");
	useHoverEvents(useDetails(), list, !refused);
	if (scope === null && (threads.kind === "unavailable" || threads.kind === "failed")) return null;
	const card = (Card: ComponentType<CardProps>) => (row: ThreadRow) => {
		const place = placeOf(row.parent);
		return (
			<Card
				key={row.row}
				model={model}
				place={place?.kind}
				placeName={place?.kind === "project" ? place.name : undefined}
				row={row}
			/>
		);
	};
	return (
		<div className={styles.threads} data-thread-list="" ref={list}>
			{scope === null ? null : <ScopeChip onClear={() => setScope(null)} scope={scope} />}
			{threads.kind === "unavailable" ? <p className={styles.note}>{t("unavailable")}</p> : null}
			{threads.kind === "failed" ? <ErrorLine text={threads.error} /> : null}
			{threads.kind === "ready" && rows.length + busy.length === 0 && working.kind === "ready" ? (
				<p className={styles.note}>{t("empty")}</p>
			) : null}
			<ul aria-label={t("threads")} className={styles.cards}>
				{rows.map(card(ThreadCard))}
			</ul>
			{threads.kind === "ready" && threads.moreAfter ? <More more={threads.more} /> : null}
			{busy.length === 0 ? null : (
				<WorkingShelf count={`${busy.length}${working.kind === "ready" && working.moreAfter ? "+" : ""}`}>
					{(open) => (
						<>
							<ul aria-label={t("working")} className={styles.cards}>
								{busy.map(card(open ? ThreadCard : ShelvedCard))}
							</ul>
							{open && working.kind === "ready" && working.moreAfter ? <More more={working.more} /> : null}
						</>
					)}
				</WorkingShelf>
			)}
		</div>
	);
}

/** The places of the rows' sessions by id, as the reader may name them. */
function usePlaces(...lists: readonly (readonly ThreadRow[])[]): (id: WorkspaceId) => Place | undefined {
	const { workspaces } = useTargetNames({ workspaces: [...new Set(lists.flat().map((row) => row.parent))] });
	return (id) => {
		const place = workspaces.get(id);
		if (place === undefined) return undefined;
		return place.kind === Pi.name ? { kind: "none" } : { kind: "project", name: place.name };
	};
}

/** The shelf of working threads: folded, it keeps the one being read in view. */
function WorkingShelf({
	count,
	children,
}: {
	readonly count: string;
	readonly children: (open: boolean) => ReactNode;
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = usePageSlot(WorkingOpen);
	return (
		<section className={styles.shelf} data-thread-working={open ? "open" : "folded"}>
			<button aria-expanded={open} className={styles.shelfHead} onClick={() => setOpen(!open)} type="button">
				<span>{t("working")}</span>
				<span className={styles.count}>{count}</span>
				<Icon name="chevron" />
			</button>
			{children(open)}
		</section>
	);
}

function ScopeChip({ scope, onClear }: { readonly scope: WorkspaceId; readonly onClear: () => void }) {
	const { t } = useMessages(messages);
	const { workspaces } = useTargetNames({ workspaces: [scope] });
	return (
		<button aria-label={t("showAll")} className={styles.chip} data-thread-scope={scope} onClick={onClear} type="button">
			<Icon name="filter" />
			<span className={styles.place}>{workspaces.get(scope)?.name}</span>
			<Icon name="close" />
		</button>
	);
}

function More({ more }: { readonly more: (ctx: Context) => Promise<null> }) {
	const { t } = useMessages(messages);
	const action = useAction();
	return (
		<>
			<Button className={styles.more} data-thread-more="" hierarchy="tertiary" onClick={() => action.run(more)}>
				{t("more")}
			</Button>
			<ErrorLine text={action.error} />
		</>
	);
}

/**
 * Keeps the keyboard's place when a row leaves or moves: an archived session's neighbour takes the focus. The host hands
 * focus on within its own sections only, which are hidden here.
 */
function useFocusKept(list: RefObject<HTMLElement | null>, ...lists: readonly (readonly ThreadRow[])[]): void {
	const ids = useMemo(() => lists.flat().map(({ row }) => row), lists);
	const shown = useRef(ids);
	// The card the person is on: focused, or behind the menu or dialog it opened. Any other focus or press ends it, so a
	// list changing by itself never takes the focus.
	const on = useRef<WorkspaceId | undefined>(undefined);
	useEffect(() => {
		const follow = ({ target }: Event) => {
			if (!(target instanceof Element)) return;
			if (list.current?.contains(target) === true)
				on.current = target.closest<HTMLElement>("[data-thread-card]")?.dataset.threadCard as WorkspaceId | undefined;
			else if (target.closest('[role="menu"], [role="dialog"], [role="alertdialog"]') === null) on.current = undefined;
		};
		document.addEventListener("focusin", follow, true);
		document.addEventListener("pointerdown", follow, true);
		return () => {
			document.removeEventListener("focusin", follow, true);
			document.removeEventListener("pointerdown", follow, true);
		};
	}, [list]);
	useLayoutEffect(() => {
		const before = shown.current;
		shown.current = ids;
		if (before === ids || on.current === undefined || document.activeElement !== document.body) return;
		const at = before.indexOf(on.current);
		const next = [on.current, ...before.slice(at + 1), ...before.slice(0, Math.max(at, 0)).reverse()].find((id) =>
			ids.includes(id),
		);
		if (next === undefined) return;
		list.current?.querySelector<HTMLElement>(`[data-thread-card="${CSS.escape(next)}"] a`)?.focus();
	}, [ids, list]);
}
