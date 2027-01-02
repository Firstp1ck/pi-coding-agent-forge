// The thread list's session details: which card shows them on hover or focus (`hover-intent.ts` over the page's events)
// and which one in a sheet, asked for in its row menu, what that menu offers for settling
// and snoozing, and the open snooze dialog. The cards draw their details themselves, from their own session's holds.

import type { Context, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { createContext, type RefObject, useContext, useEffect, useSyncExternalStore } from "react";
import { HoverIntent, onTheWay, type Point, type Shown } from "./hover-intent.ts";

/** Settling a card's session or reopening it, as the person. */
export type Offered = { readonly act: "settle" | "reopen"; readonly run: (context: Context) => Promise<null> };

/** What the row menu may do on a card's session now. */
export type Acts = {
	readonly settling?: Offered | undefined;
	readonly snooze: boolean;
	/** For one that is snoozed or just woken. */
	readonly wake?: ((context: Context) => Promise<null>) | undefined;
};

/** What opens over the page: an opening dialog gives way to one that came after it was asked for. */
const OVERLAYS = '[role="menu"], [role="dialog"], [role="alertdialog"]';

/** Where the snooze dialog starts: at the times offered, or at one of the person's own. */
export type SnoozeStep = "choices" | "custom";
type SnoozeOpen = { readonly id: WorkspaceId; readonly step: SnoozeStep };

export class SessionDetails {
	readonly hover = new HoverIntent(
		{
			now: () => performance.now(),
			after: (ms, call) => {
				const timer = setTimeout(call, ms);
				return () => clearTimeout(timer);
			},
		},
		(id) => this.#free(id),
	);
	readonly #cards = new Map<WorkspaceId, HTMLElement>();
	readonly #acts = new Map<WorkspaceId, Acts>();
	#sheet: WorkspaceId | undefined;
	#snoozing: SnoozeOpen | undefined;
	/** Takes back the one dialog that waits for its menu to go. */
	#drop: (() => void) | undefined;
	#root: WorkspaceId | undefined;
	readonly #listeners = new Set<() => void>();

	/** A card is in the list while its element is; what this returns takes it out. */
	add(id: WorkspaceId, card: HTMLElement): () => void {
		this.#cards.set(id, card);
		return () => {
			if (this.#cards.get(id) !== card) return;
			this.#cards.delete(id);
			this.hover.forget(id);
			if (this.#sheet === id) this.closeSheet();
		};
	}

	/** What can be done on `id` now, as its card says while it shows; what this returns takes it back. */
	offer(id: WorkspaceId, acts: Acts): () => void {
		this.#acts.set(id, acts);
		return () => {
			if (this.#acts.get(id) === acts) this.#acts.delete(id);
		};
	}

	acts(id: WorkspaceId): Acts | undefined {
		return this.#acts.get(id);
	}

	/** The place the sidebar starts from, once it was drawn: kept while a phone's drawer is closed. */
	readonly root = (): WorkspaceId | undefined => this.#root;

	noteRoot(root: WorkspaceId): void {
		if (this.#root === root) return;
		this.#root = root;
		for (const changed of this.#listeners) changed();
	}

	readonly snoozing = (): SnoozeOpen | undefined => this.#snoozing;

	/** Opens the snooze dialog for `id`, once the menu that asked has closed, as `openSheet` does. */
	openSnooze(id: WorkspaceId, step: SnoozeStep): void {
		this.hover.dismiss();
		this.#afterMenu(id, () => this.#setSnoozing({ id, step }));
	}

	/**
	 * Opens a dialog for `id` once the menu that asks, still open now, is off the page: one that fades out gives the focus
	 * back only as it goes, and would take it from the dialog. The host tells nobody when that is. What the person does
	 * meanwhile comes first: another dialog asked for, a menu (this one again too) or dialog opened, or another address.
	 */
	#afterMenu(id: WorkspaceId, open: () => void): void {
		this.#drop?.();
		const from = location.href;
		const before = new Set(document.querySelectorAll(OVERLAYS));
		const menu = [...before].find((each) => each.matches('[role="menu"][data-open]'));
		let closing = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const watch = new MutationObserver(() => {
			const isOpen = menu?.hasAttribute("data-open") === true;
			if ((closing && isOpen) || [...document.querySelectorAll(OVERLAYS)].some((each) => !before.has(each))) return drop();
			closing = !isOpen;
			if (menu?.isConnected !== true) gone();
		});
		const drop = () => {
			watch.disconnect();
			clearTimeout(timer);
			this.#drop = undefined;
		};
		// A task later: the menu gives the focus back in a microtask.
		const gone = () => {
			watch.disconnect();
			timer = setTimeout(() => {
				this.#drop = undefined;
				if (location.href === from && this.has(id)) open();
			});
		};
		this.#drop = drop;
		if (menu === undefined) gone();
		else watch.observe(document.body, { attributeFilter: ["data-open"], childList: true, subtree: true });
	}

	closeSnooze(): void {
		this.#setSnoozing(undefined);
	}

	#setSnoozing(open: SnoozeOpen | undefined): void {
		if (this.#snoozing === open) return;
		this.#snoozing = open;
		for (const changed of this.#listeners) changed();
	}

	/** Whether the list shows `id` as a card: only then its menu offers the details. */
	has(id: WorkspaceId): boolean {
		return this.#cards.has(id);
	}

	card(id: string | undefined): HTMLElement | undefined {
		return id === undefined ? undefined : this.#cards.get(id as WorkspaceId);
	}

	readonly subscribe = (changed: () => void): (() => void) => {
		this.#listeners.add(changed);
		return () => void this.#listeners.delete(changed);
	};

	readonly sheet = (): WorkspaceId | undefined => this.#sheet;

	/** Shows `id`'s details in a sheet, once the menu that asked has closed: a sheet over it would close with it. */
	openSheet(id: WorkspaceId): void {
		this.hover.dismiss();
		this.#afterMenu(id, () => this.#setSheet(id));
	}

	closeSheet(): void {
		this.#setSheet(undefined);
	}

	#setSheet(id: WorkspaceId | undefined): void {
		if (this.#sheet === id) return;
		this.#sheet = id;
		for (const changed of this.#listeners) changed();
	}

	/** No menu of the card or of the page, no dialog over it, its name not being edited. */
	#free(id: string): boolean {
		const card = this.card(id);
		if (card === undefined || card.querySelector("[data-popup-open], input") !== null) return false;
		return [...document.querySelectorAll('[role="menu"], [role="dialog"], [role="alertdialog"]')].every(
			(open) => open.contains(card) || !open.checkVisibility(),
		);
	}
}

/** Each card's part of the details; the plugin's facet makes the one there is. */
export const Details = createContext<SessionDetails | undefined>(undefined);

export function useDetails(): SessionDetails {
	const details = useContext(Details);
	if (details === undefined) throw new Error("thread-sidebar: a card outside the thread list");
	return details;
}

/** How card `id` shows its details now, if it does. */
export function useHovered(details: SessionDetails, id: WorkspaceId): Shown["by"] | undefined {
	return useSyncExternalStore(details.hover.subscribe, () => {
		const shown = details.hover.shown();
		return shown?.id === id ? shown.by : undefined;
	});
}

export function useInSheet(details: SessionDetails, id: WorkspaceId): boolean {
	return useSyncExternalStore(details.subscribe, () => details.sheet() === id);
}

export function useSnoozing(details: SessionDetails): SnoozeOpen | undefined {
	return useSyncExternalStore(details.subscribe, details.snoozing);
}

/** Marks the details' own popup, which the pointer may move into. */
export const HOVER_CARD = "data-thread-hover-card";

/** Whether `link` has the focus and shows in the rail's scroller, clear of the toolbar standing over its top. */
function inView(link: Element | null | undefined): boolean {
	const scroller = link?.closest("[data-coding-rail-scroll]");
	if (link === null || link === undefined || scroller === null || scroller === undefined) return false;
	if (link !== document.activeElement) return false;
	const [row, frame] = [link.getBoundingClientRect(), scroller.getBoundingClientRect()];
	// The toolbar's room is the scroller's own scroll padding (sidebar.module.css).
	const top = frame.top + (Number.parseFloat(getComputedStyle(scroller).scrollPaddingBlockStart) || 0);
	return row.bottom > top && row.top < frame.bottom;
}

/** Follows the pointer and the focus over `list`, as long as it is there. Touch shows nothing. */
export function useHoverEvents(details: SessionDetails, list: RefObject<HTMLElement | null>, shown: boolean): void {
	useEffect(() => {
		if (!shown) return;
		const { hover } = details;
		const events = new AbortController();
		const on = <K extends keyof DocumentEventMap>(type: K, call: (event: DocumentEventMap[K]) => void) =>
			document.addEventListener(type, call, { capture: true, passive: true, signal: events.signal });
		const cardAt = (target: EventTarget | null) =>
			target instanceof Element && list.current?.contains(target) === true
				? target.closest<HTMLElement>("[data-thread-card]")?.dataset.threadCard
				: undefined;
		const inDetails = (target: EventTarget | null) =>
			target instanceof Element && target.closest(`[${HOVER_CARD}]`) !== null;
		let last: Point | undefined;
		/** Where the pointer last was on the card whose details show; none once it was on them. */
		let from: Point | undefined;
		on("pointermove", (event) => {
			if (event.pointerType === "touch") return;
			const at = { x: event.clientX, y: event.clientY };
			// A list moving under a resting pointer sends a move too: only the person's own counts.
			if (last?.x === at.x && last.y === at.y) return;
			last = at;
			const id = cardAt(event.target);
			if (id === undefined && !hover.busy) return hover.off();
			// A drag or a selection is no look at a card.
			if (event.buttons !== 0) return inDetails(event.target) ? undefined : hover.dismiss();
			if (inDetails(event.target)) {
				from = undefined;
				return hover.inside();
			}
			const open = hover.shown();
			if (open?.by === "pointer") {
				if (id === open.id) from = at;
				else if (from !== undefined) {
					const box = document.querySelector(`[${HOVER_CARD}]`)?.getBoundingClientRect();
					if (box !== undefined && onTheWay(from, at, box)) return hover.travel(id);
				}
			} else from = undefined;
			if (id === undefined) hover.off();
			else hover.over(id);
		});
		on("pointerout", (event) => {
			// Out of the window.
			if (event.relatedTarget === null && event.pointerType !== "touch") hover.off();
		});
		on("pointerdown", (event) => {
			if (!inDetails(event.target)) hover.dismiss();
		});
		for (const type of ["click", "contextmenu", "dragstart"] as const)
			on(type, (event) => {
				if (cardAt(event.target) !== undefined) hover.dismiss();
			});
		// The list's own scroller, or one around it: a transcript running on moves no card.
		// The keyboard's row keeps its details while it is in view: the browser itself scrolls to what it focuses.
		on("scroll", (event) => {
			if (!(event.target instanceof Node) || list.current === null || !event.target.contains(list.current)) return;
			const open = hover.shown();
			if (open?.by === "focus" && inView(details.card(open.id)?.querySelector("[data-coding-row]"))) return;
			hover.moved();
		});
		let returning = false;
		on("focusin", (event) => {
			const { target } = event;
			const link = target instanceof Element && target.matches("[data-coding-row]:focus-visible");
			const id = cardAt(target);
			// The window coming back gives the focus back too: nobody moved it.
			if (returning) returning = false;
			else if (link && id !== undefined) hover.focus(id);
			else hover.blur();
		});
		on("focusout", (event) => {
			if (event.relatedTarget === null) hover.blur();
		});
		const away = { signal: events.signal };
		window.addEventListener(
			"blur",
			() => {
				returning = document.activeElement !== null && cardAt(document.activeElement) !== undefined;
				hover.dismiss();
			},
			away,
		);
		window.addEventListener("focus", () => setTimeout(() => (returning = false)), away);
		window.addEventListener("resize", () => hover.moved(), away);
		window.addEventListener("popstate", () => hover.dismiss(), away);
		window.navigation?.addEventListener("currententrychange", () => hover.dismiss(), away);
		// Out of view without a scroll of its own: the sidebar collapsed by its key.
		let watched: IntersectionObserver | undefined;
		const unwatch = hover.subscribe(() => {
			watched?.disconnect();
			watched = undefined;
			const card = details.card(hover.shown()?.id);
			if (card === undefined) return;
			watched = new IntersectionObserver((entries) => {
				if (entries.at(-1)?.isIntersecting === false) hover.moved();
			});
			watched.observe(card);
		});
		return () => {
			events.abort();
			unwatch();
			watched?.disconnect();
			hover.dismiss();
		};
	}, [details, list, shown]);
}
