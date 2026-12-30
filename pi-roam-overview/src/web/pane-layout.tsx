// Hides the terminal drawer and the right panel without closing them. Pi Roam's pane grid takes no room for a pane its
// tree names but its host doesn't list, so this replaces the grid's token with the grid itself, minus the hidden panes.
// The tree stays as it is: a part comes back with its tabs and sizes.

import { contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, useMe, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import {
	groupOf,
	type PaneGroupId,
	type PaneId,
	PaneLayout,
	type PaneLayoutProps,
	panesOf,
	zoomedGroup,
} from "@earendil-works/pi-roam/v1/web/layout";
import { TerminalsPane } from "@earendil-works/pi-roam/v1/web/terminals";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { overviewPlugin } from "../plugin.ts";
import {
	type Controls,
	HiddenParts,
	intoPanel,
	LAUNCHER,
	type Part,
	partsOf,
	SeenPanes,
	SurfacesPane,
	TERMINALS,
	tell,
	useArea,
} from "./panels.ts";

type Grid = ComponentType<PaneLayoutProps>;

/** Puts `Hiding` around whatever implements the pane grid. */
export function contributePaneLayout(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, overviewPlugin.id("pane-layout"), (self) => {
		const components = self.registry(Components);
		const ours = self.writable<readonly ReturnType<typeof componentOf>[]>([]);
		self.contribute(Components, ours);
		let around: Grid | undefined;
		let mine: Grid | undefined;
		const wrap = (value: typeof components.value) => {
			const found = value?.get(PaneLayout.name)?.value.component as Grid | undefined;
			if (found === undefined || found === mine || found === around) return;
			around = found;
			mine = hiding(found);
			ours.set([componentOf(PaneLayout, mine, { replaces: true })]);
		};
		wrap(components.value);
		self.on(components, ({ value }) => wrap(value));
	});
}

/** The grid `BuiltIn`, hiding parts in a session's area alone: any other grid, one nested in it too, is as it was. */
function hiding(BuiltIn: Grid): Grid {
	return function PaneLayoutWithParts(props) {
		const area = useSessionSide()?.area;
		const transcript = useSessionTabs()?.views.find((view) => view.kind === "transcript")?.pane;
		return area === undefined || transcript === undefined || groupOf(props.tree, transcript) === undefined ? (
			<BuiltIn {...props} />
		) : (
			<SessionGrid BuiltIn={BuiltIn} area={area} props={props} transcript={transcript} />
		);
	};
}

function SessionGrid({
	BuiltIn,
	props,
	area,
	transcript,
}: {
	readonly BuiltIn: Grid;
	readonly props: PaneLayoutProps;
	readonly area: string;
	readonly transcript: PaneId;
}) {
	const side = useSessionSide();
	const session = useArea(area)?.session;
	const [hidden, setHidden] = usePageSlot(HiddenParts, session ?? "");
	const [seen, setSeen] = usePageSlot(SeenPanes, session ?? "");
	const person = useMe() !== undefined;
	const { tree, focused } = props;
	const listed = useMemo(() => new Set(props.panes.map((pane) => pane.pane)), [props.panes]);
	const parts = useMemo(() => partsOf(tree, transcript, hidden, listed), [tree, transcript, hidden, listed]);
	const { out, shown } = parts;

	/** The hidden part still has the focus, which is on its way to the chat. */
	const leaving = useRef(false);
	/** A view was picked in the launcher, whose tab goes once that view shows. */
	const picked = useRef(false);
	/** What the person picked from a group's "+" menu, to stay in that group (no pane: the thing New… makes). */
	const chosen = useRef<{ readonly group: PaneGroupId; readonly pane: PaneId | undefined }>(undefined);
	/** Shows what `next` leaves in sight, also where a zoomed group covers it. */
	const show = (next: typeof hidden) => {
		setHidden(next);
		if (zoomedGroup(tree) !== undefined) props.onChange({ kind: "zoom", pane: null });
	};
	const toggle = (part: Part) => {
		if (part === "drawer" && shown.drawer) {
			// A terminal the person moved among the chat's tabs: the chat shows instead.
			if (groupOf(tree, transcript)?.tabs.includes(TERMINALS)) return props.onFocus(transcript, { by: "tab" });
			hide({ ...hidden, drawer: true });
		} else if (part === "drawer") {
			show({ drawer: false, panel: hidden.panel && !parts.panel.has(TERMINALS) });
			side?.open(TerminalsPane);
		} else if (shown.panel) hide({ ...hidden, panel: true });
		else if (parts.panel.size === 0) openLauncher();
		else show({ ...hidden, panel: false });
	};
	const openLauncher = () => {
		show({ ...hidden, panel: false });
		// From the chat it takes no history step: Back from what is picked there returns to the chat. Another view of the
		// panel that has the focus would stay in front of it.
		side?.open(SurfacesPane, undefined, { focus: focused !== undefined && parts.panel.has(focused) });
		props.onChange({ kind: "activate", pane: LAUNCHER });
	};
	const hide = (next: typeof hidden) => {
		const gone = focused !== undefined && partsOf(tree, transcript, next, listed).out.has(focused);
		leaving.current = gone;
		setHidden(next);
		if (gone) props.onFocus(transcript, { by: "press" });
	};

	useLayoutEffect(() => {
		const panes = panesOf(tree);
		const away = focused !== undefined && out.has(focused) ? focused : undefined;
		if (away === undefined) leaving.current = false;
		// Also new on the first drawing: a view the address names, which Pi Roam has placed by then.
		const added = seen === null ? [] : panes.filter((pane) => !seen.includes(pane));
		// What the person or an agent opens in a hidden part brings the part back.
		const back = (leaving.current ? undefined : away) ?? added.find((pane) => out.has(pane));
		if (back !== undefined)
			setHidden({
				drawer: hidden.drawer && back !== TERMINALS,
				panel: hidden.panel && !parts.panel.has(back),
			});
		// Pi Roam opens a view in the first group beside the chat, which may be the drawer: it goes to the panel instead,
		// but where the person picked it from the drawer's own "+". (One dragged there is not new.)
		for (const pane of added) {
			const pick = chosen.current;
			const wanted =
				pick !== undefined &&
				groupOf(tree, pane)?.paneGroup === pick.group &&
				(pick.pane === undefined ? pane.startsWith("thing:") : pane === pick.pane);
			if (wanted) chosen.current = undefined;
			if (pane === TERMINALS || wanted) continue;
			const edit = intoPanel(tree, transcript, pane);
			if (edit !== undefined) props.onChange(edit);
		}
		// Before the page knows its person, a write would replace the record it has yet to read.
		const same = seen !== null && seen.length === panes.length && added.length === 0;
		if (person && session !== undefined && !same) setSeen(panes);
	});

	// What New… was to make is not coming: the person went on elsewhere.
	useEffect(() => {
		const press = (event: PointerEvent) => {
			const at = event.target instanceof Element ? event.target : null;
			if (at?.closest('[role="dialog"], [role="menu"], [role="listbox"]') === null) chosen.current = undefined;
		};
		document.addEventListener("pointerdown", press, true);
		return () => document.removeEventListener("pointerdown", press, true);
	}, []);

	useEffect(() => {
		if (!picked.current || focused === LAUNCHER || focused === transcript) return;
		picked.current = false;
		if (groupOf(tree, LAUNCHER) !== undefined) props.onClose([LAUNCHER]);
	});

	const latest = useRef({ toggle, openLauncher });
	latest.current = { toggle, openLauncher };
	const { drawer, panel } = shown;
	useLayoutEffect(() => {
		const controls: Controls = {
			shown: { drawer, panel },
			toggle: (part) => latest.current.toggle(part),
			openLauncher: () => latest.current.openLauncher(),
			leaveLauncher: () => {
				picked.current = true;
			},
		};
		tell(area, { controls });
	}, [area, drawer, panel]);
	useLayoutEffect(() => () => tell(area, { controls: undefined }), [area]);

	const panes = useMemo(
		() => (out.size === 0 ? props.panes : props.panes.filter((pane) => !out.has(pane.pane))),
		[props.panes, out],
	);
	const { groupEnd } = props;
	const markedEnd = useCallback(
		(group: PaneGroupId) => (
			<span
				onClickCapture={(event) => {
					// The menu's items come here as well: a portal's events follow the React tree.
					const item = (event.target as Element).closest<HTMLElement>('[role="menuitem"]');
					if (item === null) return;
					const { codingAddItem: part, codingAddThing: thing } = item.dataset;
					const pane = part !== undefined ? `side:${part}` : thing !== undefined ? `thing:${thing}` : undefined;
					chosen.current = { group, pane: pane as PaneId | undefined };
				}}
				style={{ display: "contents" }}
			>
				{groupEnd?.(group)}
			</span>
		),
		[groupEnd],
	);
	return <BuiltIn {...props} groupEnd={groupEnd === undefined ? undefined : markedEnd} panes={panes} />;
}
