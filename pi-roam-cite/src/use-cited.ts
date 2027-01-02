// When the toolbar shows: once a selection's gesture is over (the pointer is up, or the selection stood still for a
// moment, as with the keyboard and a phone's handles), until a press elsewhere, a scroll, Escape or another selection.
// A transcript that scrolls by itself, following an answer being written, takes the toolbar along.

import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Cited, citedIn, isSeen } from "./answers.ts";

/** How long a selection must stand still to count as made, in milliseconds. */
const STILL = 300;

/** How long after the reader's last input a scroll still counts as theirs, in milliseconds: a wheel's runs on. */
const THEIRS = 600;

/** Whether the page is worked by touch alone: a phone or a tablet without a mouse. */
export const onTouch = (): boolean => matchMedia("(pointer: coarse) and (not (any-pointer: fine))").matches;

/** Where the page's selection starts and ends. */
const standing = () => {
	const selection = document.getSelection();
	return [selection?.anchorNode, selection?.anchorOffset, selection?.focusNode, selection?.focusOffset] as const;
};

/**
 * What the reader selected in an answer of the view `within` stands in, while the `toolbar` for it should show; how to
 * put it away; and how to read what is selected right now, for a button of the toolbar to act on. The keys that reach
 * the toolbar and leave it (Tab) and dismiss it (Escape) are handled here; `toText` gives the focus to the composer.
 */
export function useCited(
	within: RefObject<Element | null>,
	toolbar: RefObject<HTMLElement | null>,
	toText: () => void,
): readonly [Cited | undefined, () => void, () => Cited | undefined] {
	const [cited, setCited] = useState<Cited>();
	const shown = useRef<Cited>(undefined);
	const latest = useRef(toText);
	useLayoutEffect(() => {
		shown.current = cited;
		latest.current = toText;
	});
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	/** Whether Tab went into the toolbar of this selection: it takes that key from the page once. */
	const entered = useRef(false);
	/** What was selected as the pointer came down on the toolbar: some browsers take the selection away with that press. */
	const held = useRef<Cited>(undefined);
	/** Whether the focus was in the toolbar as it was last read for. */
	const focused = useRef(false);
	const hide = useCallback(() => {
		clearTimeout(timer.current);
		held.current = undefined;
		focused.current = false;
		setCited(undefined);
	}, []);
	/** Puts the toolbar away where the focus doesn't go elsewhere by itself: out of the toolbar it goes to the composer. */
	const dismiss = useCallback(() => {
		const had = toolbar.current?.contains(document.activeElement) === true;
		hide();
		if (had) latest.current();
	}, [toolbar, hide]);
	const read = useCallback(() => {
		const now = citedIn(within.current);
		if (now === undefined) dismiss();
		else {
			focused.current = entered.current = toolbar.current?.contains(document.activeElement) === true;
			setCited(now);
		}
		return now;
	}, [within, toolbar, dismiss]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: another selection changes the toolbar's buttons.
	useLayoutEffect(() => {
		// A selection grown too long took the focused button away: what the toolbar says instead has the focus.
		if (focused.current && document.activeElement === document.body) toolbar.current?.focus({ preventScroll: true });
		focused.current = false;
	}, [toolbar, cited]);
	useEffect(() => {
		let pressed = false;
		let before = standing();
		/** Whether the selection moved since `then`. */
		const moved = (then: ReturnType<typeof standing>) => standing().some((end, at) => end !== then[at]);
		/** The selection last looked at: reading it can move it and put it back, which is no new one. */
		let looked = before;
		const look = (after: number, made = () => true) => {
			clearTimeout(timer.current);
			timer.current = setTimeout(() => {
				if (!made()) return;
				looked = standing();
				read();
			}, after);
		};
		/** The same selection again where it stands now; put away once it doesn't show any more. */
		const follow = () => {
			if (shown.current === undefined) return;
			if (isSeen(shown.current.range, within.current)) setCited({ ...shown.current });
			else dismiss();
		};
		const inside = (target: EventTarget | null) => target instanceof Node && toolbar.current?.contains(target) === true;
		const on = new AbortController();
		const listen = <K extends keyof DocumentEventMap>(type: K, listener: (event: DocumentEventMap[K]) => void) =>
			document.addEventListener(type, listener, { capture: true, passive: type !== "keydown", signal: on.signal });
		listen("pointerdown", ({ target }) => {
			pressed = true;
			before = standing();
			if (inside(target)) held.current = citedIn(within.current);
			else hide();
		});
		for (const type of ["pointerup", "pointercancel"] as const)
			listen(type, ({ target }) => {
				pressed = false;
				// After the click that follows: a press on selected text takes the selection away only then. One that left the
				// selection as it was (on the title bar, a button) made none.
				if (!inside(target)) look(0, () => moved(before));
			});
		listen("selectionchange", () => {
			if (pressed) return;
			if (document.getSelection()?.isCollapsed !== false) {
				looked = standing();
				dismiss();
			} else if (moved(looked)) look(STILL);
		});
		let input = Number.NEGATIVE_INFINITY;
		for (const type of ["wheel", "touchmove", "keydown"] as const)
			listen(type, () => {
				input = performance.now();
			});
		listen("scroll", () => {
			if (!shown.current) return;
			if (performance.now() - input > THEIRS) return follow();
			dismiss();
			// A phone keeps its selection and handles over a scroll, and its own menu comes back after it: so does this.
			if (onTouch()) look(STILL);
		});
		listen("keydown", (event) => {
			held.current = undefined;
			if (!shown.current || event.isComposing || event.defaultPrevented) return;
			if (event.key === "Escape") dismiss();
			else if (event.key === "Tab" && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
				const buttons = [...(toolbar.current?.querySelectorAll("button") ?? [])];
				if (!inside(document.activeElement)) {
					if (entered.current || buttons.length === 0) return;
					entered.current = true;
					buttons[0]!.focus({ preventScroll: true });
				} else if (document.activeElement === (buttons.at(-1) ?? toolbar.current)) {
					// The toolbar is the page's last element: the browser's own next step would be out of the page.
					dismiss();
				} else return;
			} else return;
			// Escape would stop the agent's run, Tab leave the page's order: here they are the toolbar's.
			event.preventDefault();
			event.stopPropagation();
		});
		// A fold closed over the selection takes it out of sight, and no scroll or press need say so.
		listen("toggle", follow);
		window.addEventListener("resize", follow, { signal: on.signal });
		return () => {
			on.abort();
			clearTimeout(timer.current);
		};
	}, [within, toolbar, hide, dismiss, read]);
	// The toolbar waits for a selection to stand still, a press or a key on it need not.
	const current = () => (document.getSelection()?.isCollapsed === false ? undefined : held.current) ?? read();
	return [cited, hide, current];
}
