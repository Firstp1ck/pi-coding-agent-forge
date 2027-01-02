// The flat thread list: every session the reader is present in below the rail's root, as cards: the ones that wait for
// an answer of theirs on top, whatever else they are, then pinned ones, the ones just woken from a snooze and the rest,
// then the shelves of the working, the snoozed and the settled ones, each session in one
// place. The settled ones are read only while
// their shelf is open: folded, it has no number and draws the open session alone.
//
// The host's Pinned section and tree stay mounted under it, hidden (sidebar.module.css): the row menu offers Pin only
// while Pinned is there. Where the lists can't be read (a guest at a place they only pass through), this draws nothing
// and the host's tree shows.

import { Button } from "@earendil-works/elanor-react";
import { type Context, type EpochMs, Pi, sessionOf, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	useAction,
	useMessages,
	useHeld,
	usePageSlot,
	useTargetNames,
} from "@earendil-works/pi-roam/v1/web";
import type { RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { type ComponentType, type ReactNode, type RefObject, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useDetails, useHoverEvents, useSnoozing } from "./details.ts";
import { DraftCards } from "./draft-cards.tsx";
import { Icon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { NeededShelf, PINNED, SettledOne, SettledShelf, Shelf } from "./own.ts";
import type { Settlement } from "./settlement.ts";
import { SnoozedShelf } from "./snooze.ts";
import { SnoozeDialog, useReading } from "./snooze.tsx";
import { SCREEN, Scope, SettledOpen, ShowArchive, SnoozedOpen, View, WorkingOpen } from "./state.ts";
import { type CardProps, type Place, ShelvedCard, ThreadCard, type ThreadRow } from "./thread-card.tsx";
import styles from "./threads.module.css";

export function ThreadsSection({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const [view] = usePageSlot(View);
	return view === "threads" ? <ThreadList model={model} root={root} /> : null;
}

type Paged = {
	readonly moreAfter: boolean;
	/** How many were found, with `+` while there may be more; nothing while none was found or it isn't known. */
	readonly count: string;
	readonly more: (ctx: Context) => Promise<null>;
};
type Read<T> =
	| { readonly kind: "loading" }
	| { readonly kind: "refused"; readonly error: string | undefined }
	| ({ readonly kind: "ready"; readonly rows: readonly T[] } & Paged);

const PAGE = ["page"] as const;
const FACTS = ["info", "activity"] as const;
const SETTLEMENT = ["settlement"] as const;
const NONE: readonly never[] = [];

const countOf = (count: number, counted: boolean) => (count === 0 ? "" : `${count}${counted ? "" : "+"}`);

function useShelf(
	shelf: "active" | "working",
	workspace: WorkspaceId,
): Read<ThreadRow> & { readonly settledPins: readonly WorkspaceId[]; readonly countWithout: (left: number) => string } {
	const hold = useHeld(Shelf, { ...SCREEN, workspace, shelf }, PAGE);
	return useMemo(() => {
		if (hold.kind === "loading") return { ...hold, settledPins: NONE, countWithout: () => "" };
		if (hold.kind !== "ready")
			return { kind: "refused", error: hold.kind === "failed" ? hold.error : undefined, settledPins: NONE, countWithout: () => "" };
		const { rows, moreAfter, count, counted, settledPins } = hold.held.data.page;
		return {
			kind: "ready",
			// The lists select sessions only, whose rows are workspaces.
			rows: rows as readonly ThreadRow[],
			settledPins,
			moreAfter,
			count: countOf(count, counted),
			// Without the rows another part of the list draws.
			countWithout: (left) => countOf(count - left, counted),
			more: (ctx) => hold.held.plain.more(ctx),
		};
	}, [hold]);
}

type SnoozedThread = { readonly until: EpochMs; readonly at: EpochMs; readonly row: ThreadRow };
type SnoozedThreads = { readonly rows: readonly SnoozedThread[]; readonly woken: readonly SnoozedThread[]; readonly error?: string };
const NONE_SNOOZED: SnoozedThreads = { rows: NONE, woken: NONE };

/** The reader's snoozed sessions, all of them: there are few, and the ones that wake must show wherever they are. */
function useSnoozed(workspace: WorkspaceId, done: readonly SettledThread[]): SnoozedThreads {
	const hold = useHeld(SnoozedShelf, { ...SCREEN, workspace }, PAGE);
	const read = useMemo<SnoozedThreads>(() => {
		if (hold.kind === "failed") return { ...NONE_SNOOZED, error: hold.error };
		// The list selects sessions only, whose rows are workspaces.
		return hold.kind === "ready" ? (hold.held.data.page as SnoozedThreads) : NONE_SNOOZED;
	}, [hold]);
	// Settled just now: the two shelves are told apart.
	return useMemo(() => {
		const taken = new Set(done.map(({ row }) => row.row));
		const left = ({ row }: SnoozedThread) => !taken.has(row.row);
		return [...read.rows, ...read.woken].every(left) ? read : { ...read, rows: read.rows.filter(left), woken: read.woken.filter(left) };
	}, [read, done]);
}

/**
 * The sessions that wait for an answer of the reader, as their cards are drawn. One they put off after it asked stays
 * away; one that woke keeps its snooze's mark.
 */
function useNeeded(workspace: WorkspaceId, done: readonly SettledThread[], snoozed: SnoozedThreads) {
	const hold = useHeld(NeededShelf, { ...SCREEN, workspace }, PAGE);
	const [rows, error] = useMemo(() => {
		if (hold.kind === "failed") return [NONE, hold.error] as const;
		// The list selects sessions only, whose rows are workspaces.
		return [hold.kind === "ready" ? (hold.held.data.page.rows as readonly ThreadRow[]) : NONE, undefined] as const;
	}, [hold]);
	return useMemo(() => {
		const away = new Set([...done, ...snoozed.rows].map(({ row }) => row.row));
		const woken = new Map(snoozed.woken.map((item) => [item.row.row, item]));
		const items = rows.filter(({ row }) => !away.has(row)).map((row) => ({ row, woken: woken.get(row.row) }));
		return { items, rows: items.map(({ row }) => row), error };
	}, [rows, done, snoozed, error]);
}

type SettledThread = Settlement & { readonly row: ThreadRow };

/** The Settled shelf, held only while it is `open`. */
function useSettled(open: boolean, workspace: WorkspaceId): Read<SettledThread> {
	const hold = useHeld(SettledShelf, open ? { ...SCREEN, workspace } : undefined, PAGE);
	return useMemo(() => {
		if (hold.kind === "loading") return hold;
		if (hold.kind !== "ready") return { kind: "refused", error: hold.kind === "failed" ? hold.error : undefined };
		const { rows, moreAfter, count, counted } = hold.held.data.page;
		if (!counted) return { kind: "loading" };
		return {
			kind: "ready",
			// The list selects sessions only, whose rows are workspaces.
			rows: rows as readonly SettledThread[],
			moreAfter,
			count: countOf(count, counted),
			more: (ctx) => hold.held.plain.more(ctx),
		};
	}, [hold]);
}

/**
 * The session the page shows, if it is settled and under `workspace`: asked about alone, so it shows on the folded shelf
 * too. The address only names it; the host's own `useSelected` decides whether it is what is shown. Its read mark isn't
 * known here: only Pi's lists say it.
 */
function useSettledReading(workspace: WorkspaceId, pins: readonly WorkspaceId[]): SettledThread | undefined {
	const session = useReading();
	const asked = useHeld(SettledOne, session === undefined ? undefined : { workspace, session }, SETTLEMENT);
	const settlement = asked.kind === "ready" ? (asked.held.data.settlement ?? undefined) : undefined;
	const place = useHeld(Workspace, settlement === undefined ? undefined : { workspace: settlement.session }, FACTS);
	return useMemo(() => {
		if (settlement === undefined || place.kind !== "ready") return undefined;
		const { info, activity } = place.held.data;
		if (!info.present || info.parent === null) return undefined;
		const { workspace, kind, name, parent } = info;
		const marks: ThreadRow["marks"] = pins.includes(workspace) ? { [PINNED.name]: true } : {};
		return { ...settlement, row: { row: workspace, kind, name, parent, marks, ...activity } };
	}, [settlement, place, pins]);
}

/** What the Settled shelf draws: its rows, and the session being read where they don't reach it, which is after them. */
function useDrawn(settled: Read<SettledThread>, reading: SettledThread | undefined): readonly SettledThread[] {
	return useMemo(() => {
		const rows = rowsOf(settled);
		const apart = settled.kind !== "ready" || settled.moreAfter;
		if (reading === undefined || !apart || rows.some(({ session }) => session === reading.session)) return rows;
		return [...rows, reading];
	}, [settled, reading]);
}

function ThreadList({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const [scope, setScope] = usePageSlot(Scope, root);
	const [archiveShown] = usePageSlot(ShowArchive);
	const [settledOpen] = usePageSlot(SettledOpen);
	const workspace = scope ?? root;
	const threads = useShelf("active", workspace);
	const working = useShelf("working", workspace);
	const settled = useSettled(settledOpen, workspace);
	const done = useDrawn(settled, useSettledReading(workspace, threads.settledPins));
	const snoozed = useSnoozed(workspace, done);
	const needed = useNeeded(workspace, done, snoozed);
	const isNeeded = useMemo(() => new Set(needed.rows.map(({ row }) => row)), [needed]);
	const woken = useMemo(() => snoozed.woken.filter(({ row }) => !isNeeded.has(row.row)), [snoozed, isNeeded]);
	const rows = useOthers(rowsOf(threads), snoozed, isNeeded);
	const busy = useOthers(rowsOf(working), snoozed, isNeeded);
	const [pinned, others] = useMemo(() => {
		const isPinned = (row: ThreadRow) => row.marks[PINNED.name] === true;
		return [rows.filter(isPinned), rows.filter((row) => !isPinned(row))];
	}, [rows]);
	const placeOf = usePlaces(needed.rows, rows, busy, woken, snoozed.rows, done);
	const list = useRef<HTMLDivElement>(null);
	const details = useDetails();
	useFocusKept(
		list,
		useShelved(useIds(needed.rows, pinned, woken, others, busy), useIds(snoozed.rows), useIds(done)),
		useSnoozing(details) !== undefined,
	);
	const refused = scope === null && threads.kind === "refused";
	useHoverEvents(details, list, !refused);
	if (refused) return null;
	const card = (Card: ComponentType<CardProps>, row: ThreadRow, put: Put = {}) => {
		const place = placeOf(row.parent);
		return (
			<Card
				key={row.row}
				model={model}
				place={place?.kind}
				placeName={place?.kind === "project" ? place.name : undefined}
				row={row}
				{...put}
			/>
		);
	};
	const asleep = (Card: ComponentType<CardProps>, { row, until, at }: SnoozedThread, over: boolean) =>
		card(Card, row, { snoozedAt: at, snoozedUntil: until, woken: over });
	const none = needed.rows.length === 0 && woken.length === 0 && [threads, working].every((read) => read.kind === "ready" && read.rows.length === 0 && !read.moreAfter);
	return (
		<div className={styles.threads} data-archive={archiveShown ? "shown" : "hidden"} data-thread-list="" ref={list}>
			{scope === null ? null : <ScopeChip onClear={() => setScope(null)} scope={scope} />}
			{threads.kind === "refused" ? (
				threads.error === undefined ? <p className={styles.note}>{t("unavailable")}</p> : <ErrorLine text={threads.error} />
			) : null}
			{none ? <p className={styles.note}>{t("empty")}</p> : null}
			{needed.error === undefined ? null : <ErrorLine text={needed.error} />}
			{needed.items.length === 0 ? null : (
				<ul aria-label={t("neededThreads")} className={`${styles.cards} ${styles.needed}`} data-thread-needed="">
					{needed.items.map(({ row, woken }) =>
						card(ThreadCard, row, {
							needed: true,
							...(woken === undefined ? {} : { snoozedAt: woken.at, snoozedUntil: woken.until, woken: true }),
						}),
					)}
				</ul>
			)}
			<DraftCards workspace={workspace} />
			<ul aria-label={t("threads")} className={styles.cards}>
				{pinned.map((row) => card(ThreadCard, row))}
				{woken.map((item) => asleep(ThreadCard, item, true))}
				{others.map((row) => card(ThreadCard, row))}
			</ul>
			{threads.kind === "ready" ? <More read={threads} /> : null}
			<div className={styles.shelves}>
				{/* Also with none found yet: snoozed ones may stand before them in Pi's list. */}
				{working.kind !== "ready" || (busy.length === 0 && !working.moreAfter) ? null : (
					<ShelfFold count={working.countWithout(working.rows.length - busy.length)} name="working" slot={WorkingOpen}>
						{(open) => (
							<>
								<ul aria-label={t("working")} className={styles.cards}>
									{busy.map((row) => card(open ? ThreadCard : ShelvedCard, row))}
								</ul>
								{open ? <More read={working} /> : null}
							</>
						)}
					</ShelfFold>
				)}
				{snoozed.rows.length === 0 ? null : (
					<ShelfFold count={String(snoozed.rows.length)} name="snoozed" slot={SnoozedOpen}>
						{(open) => (
							<ul aria-label={t("snoozed")} className={styles.cards}>
								{snoozed.rows.map((item) => asleep(open ? ThreadCard : ShelvedCard, item, false))}
							</ul>
						)}
					</ShelfFold>
				)}
				{snoozed.error === undefined ? null : <ErrorLine text={snoozed.error} />}
				{/* Always there, empty too: it is where a settled session goes. Its count is known only while it is open. */}
				<ShelfFold count={settled.kind === "ready" ? settled.count : ""} name="settled" slot={SettledOpen}>
					{(open) => (
						<>
							<ul
								aria-busy={open && settled.kind === "loading"}
								aria-label={t("settled")}
								className={styles.cards}
							>
								{done.map(({ row, settledAt, revision }) => card(open ? ThreadCard : ShelvedCard, row, { settledAt, revision }))}
							</ul>
							{open ? <SettledState read={settled} /> : null}
						</>
					)}
				</ShelfFold>
			</div>
			<SnoozeDialog details={details} />
		</div>
	);
}

/** What the open Settled shelf says below its cards. It says that there are none only once it knows. */
function SettledState({ read }: { readonly read: Read<SettledThread> }) {
	const { t } = useMessages(messages);
	switch (read.kind) {
		case "loading":
			return (
				<p className={`${styles.note} ${styles.reading}`} data-thread-reading="" role="status">
					{t("settledLoading")}
				</p>
			);
		case "refused":
			return <ErrorLine text={read.error ?? t("unavailable")} />;
		case "ready":
			return read.rows.length === 0 ? <p className={styles.note}>{t("settledNone")}</p> : <More read={read} />;
	}
}

function rowsOf<T>(read: Read<T>): readonly T[] {
	return read.kind === "ready" ? read.rows : NONE;
}

/** What a card says of its session's question, settlement or snooze. */
type Put = Pick<CardProps, "needed" | "settledAt" | "revision" | "snoozedAt" | "snoozedUntil" | "woken">;

type WithRow = ThreadRow | SettledThread | SnoozedThread;
const rowOf = (item: WithRow): ThreadRow => ("until" in item || "session" in item ? item.row : item);

/**
 * The rows that are drawn nowhere else. The lists come from the server apart: a session may be in a snoozed one too for a
 * moment, and one that waits for an answer is in one of these for as long as it does.
 */
function useOthers(
	rows: readonly ThreadRow[],
	{ rows: asleep, woken }: SnoozedThreads,
	needed: ReadonlySet<WorkspaceId>,
): readonly ThreadRow[] {
	return useMemo(() => {
		if (asleep.length === 0 && woken.length === 0 && needed.size === 0) return rows;
		const taken = new Set([...asleep, ...woken].map(({ row }) => row.row));
		return rows.filter(({ row }) => !taken.has(row) && !needed.has(row));
	}, [rows, asleep, woken, needed]);
}

/** The rows' ids, the same array while they are the same. */
function useIds(...lists: readonly (readonly WithRow[])[]): readonly WorkspaceId[] {
	// biome-ignore lint/correctness/useExhaustiveDependencies: the lists are the dependencies.
	return useMemo(() => lists.flat().map((item) => rowOf(item).row), lists);
}

/** The places of the rows' sessions by id, as the reader may name them. */
function usePlaces(...lists: readonly (readonly WithRow[])[]): (id: WorkspaceId) => Place | undefined {
	const { workspaces } = useTargetNames({ workspaces: [...new Set(lists.flat().map((item) => rowOf(item).parent))] });
	return (id) => {
		const place = workspaces.get(id);
		if (place === undefined) return undefined;
		return place.kind === Pi.name ? { kind: "none" } : { kind: "project", name: place.name };
	};
}

/** A shelf at the list's end: folded, it keeps the session being read in view. */
function ShelfFold({
	name,
	slot,
	count,
	children,
}: {
	readonly name: "working" | "snoozed" | "settled";
	readonly slot: typeof WorkingOpen;
	readonly count: string;
	readonly children: (open: boolean) => ReactNode;
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = usePageSlot(slot);
	return (
		<section className={styles.shelf} data-open={open ? "" : undefined} data-thread-shelf={name}>
			<button aria-expanded={open} className={styles.shelfHead} onClick={() => setOpen(!open)} type="button">
				<span>{t(name)}</span>
				<span className={styles.count}>{count}</span>
				<Icon name="chevron" />
			</button>
			{children(open)}
		</section>
	);
}

function ScopeChip({ scope, onClear }: { readonly scope: WorkspaceId; readonly onClear: () => void }) {
	const { t } = useMessages(messages);
	const name = useTargetNames({ workspaces: [scope] }).workspaces.get(scope)?.name;
	return (
		<button
			aria-label={name === undefined ? t("showAll") : t("showAllFrom", name)}
			className={styles.chip}
			data-thread-scope={scope}
			onClick={onClear}
			type="button"
		>
			<Icon name="filter" />
			<span className={styles.place}>{name}</span>
			<Icon name="close" />
		</button>
	);
}

/** Looks further, on request, while there may be more; says so where nothing was found yet. */
function More({ read }: { readonly read: Paged & { readonly rows: readonly unknown[] } }) {
	const { t } = useMessages(messages);
	const action = useAction();
	if (!read.moreAfter) return null;
	return (
		<>
			{read.rows.length > 0 ? null : <p className={styles.note}>{t("noneYet")}</p>}
			<Button className={styles.more} data-thread-more="" hierarchy="tertiary" onClick={() => action.run(read.more)}>
				{t("more")}
			</Button>
			<ErrorLine text={action.error} />
		</>
	);
}

/** The ids of the cards by the part of the list they are in. */
type Shelved = { readonly [part in "active" | "snoozed" | "settled"]: readonly WorkspaceId[] };

function useShelved(active: readonly WorkspaceId[], snoozed: readonly WorkspaceId[], settled: readonly WorkspaceId[]): Shelved {
	return useMemo(() => ({ active, snoozed, settled }), [active, snoozed, settled]);
}

/**
 * Keeps the keyboard's place when a row leaves or moves: an archived, snoozed or settled session's neighbour takes the
 * focus, in the part of the list it was in, else that shelf's head, else Settled's. The host hands focus on within its
 * own sections only, which are hidden here. `waiting`: the list's own dialog has the focus and gives it back as it goes.
 */
function useFocusKept(list: RefObject<HTMLElement | null>, now: Shelved, waiting: boolean): void {
	const shown = useRef(now);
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
		if (waiting) return;
		const before = shown.current;
		shown.current = now;
		const id = on.current;
		if (id === undefined || document.activeElement !== document.body) return;
		const part = before.settled.includes(id) ? "settled" : before.snoozed.includes(id) ? "snoozed" : "active";
		const [old, left] = [before[part], now[part]];
		if (old === left) return;
		const at = old.indexOf(id);
		const next = [id, ...old.slice(at + 1), ...old.slice(0, Math.max(at, 0)).reverse()].find((other) => left.includes(other));
		const find = (selector: string) => list.current?.querySelector<HTMLElement>(selector);
		const link = next === undefined ? undefined : find(`[data-thread-card="${CSS.escape(next)}"] a`);
		const target = link ?? find(`[data-thread-shelf="${part}"] > button`) ?? find('[data-thread-shelf="settled"] > button');
		// At once, or a phone's drawer finds nothing focused and takes the focus itself.
		target?.focus();
		// And once more: a dialog that goes in this commit gives the focus back in a microtask of its own. With the row gone
		// that is to whatever had it before, such as the button behind the drawer.
		queueMicrotask(() => target?.focus());
	}, [now, list, waiting]);
}
