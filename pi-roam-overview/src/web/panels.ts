// The terminal drawer and the right panel of a session's area: which of its panes each one is, whether the person has
// it hidden (kept per session on this device), and where the title bar's buttons and the pane grid meet. The buttons
// (`floating.tsx`) know the session, the grid (`pane-layout.tsx`) knows the panes; both know the area's key.

import { arr, bool, nul, obj, type SessionId, str, union } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";
import {
	groupOf,
	groupsOf,
	type PaneEdit,
	type PaneId,
	type PaneNode,
	zoomedGroup,
} from "@earendil-works/pi-roam/v1/web/layout";
import { TerminalsPane } from "@earendil-works/pi-roam/v1/web/terminals";
import { useSyncExternalStore } from "react";

const web = plugin("firstpick.overview");

/** "Open a surface", the side entry the right panel starts with. */
export const SurfacesPane = web.sidePart<undefined>("surfaces");

/** A side entry's pane in the area's tree, as Pi Roam names it. */
const paneOf = (entry: { readonly part: string }) => `side:${entry.part}` as PaneId;
export const TERMINALS = paneOf(TerminalsPane);
export const LAUNCHER = paneOf(SurfacesPane);

export type Part = "drawer" | "panel";
export type Hidden = { readonly drawer: boolean; readonly panel: boolean };

const NONE_HIDDEN: Hidden = { drawer: false, panel: false };

export const HiddenParts = web.pageSlot<Hidden>("hidden-parts", {
	initial: NONE_HIDDEN,
	stored: { version: 1, schema: obj({ drawer: bool(), panel: bool() }) },
});

/** The panes of a session's tree when it was last drawn here (`null`: never): one not among them is new. */
export const SeenPanes = web.pageSlot<readonly string[] | null>("seen-panes", {
	initial: null,
	stored: { version: 1, schema: union([arr(str()), nul()]) },
});

export type Parts = {
	/** The groups' tabs beside the chat; the terminals count while they share a group with another view. */
	readonly panel: ReadonlySet<PaneId>;
	/** The panes `hidden` keeps out of sight. The chat's own group always shows. */
	readonly out: ReadonlySet<PaneId>;
	/** Whether each part is in sight now. */
	readonly shown: Hidden;
};

/** `listed`: the panes the grid can draw. The tree also names those of a plugin that is off, which take no room. */
export function partsOf(tree: PaneNode, transcript: PaneId, hidden: Hidden, listed: ReadonlySet<PaneId>): Parts {
	const beside = groupsOf(tree)
		.filter((group) => !group.tabs.includes(transcript))
		.map((group) => group.tabs.filter((tab) => listed.has(tab)));
	const panel = new Set(beside.filter((tabs) => tabs.some((tab) => tab !== TERMINALS)).flat());
	const out = new Set<PaneId>(hidden.panel ? panel : []);
	if (hidden.drawer && beside.some((tabs) => tabs.includes(TERMINALS))) out.add(TERMINALS);
	const zoomed = zoomedGroup(tree);
	const inSight = (pane: PaneId) => !out.has(pane) && (zoomed === undefined || zoomed.tabs.includes(pane));
	return {
		panel,
		out,
		shown: {
			drawer: groupOf(tree, TERMINALS)?.active === TERMINALS && inSight(TERMINALS),
			panel: [...panel].some(inSight),
		},
	};
}

/** Moves `pane` out of the terminals' own group: to the launcher's, else another beside the chat, else right of the chat. */
export function intoPanel(tree: PaneNode, transcript: PaneId, pane: PaneId): PaneEdit | undefined {
	const tabs = groupOf(tree, pane)?.tabs;
	// A drawer the person gave other tabs takes more of them.
	if (tabs?.length !== 2 || !tabs.includes(TERMINALS)) return undefined;
	const panel = groupsOf(tree).filter((group) => !group.tabs.includes(transcript) && !group.tabs.includes(TERMINALS));
	const to = panel.find((group) => group.tabs.includes(LAUNCHER)) ?? panel[0];
	if (to !== undefined) return { kind: "move", pane, paneGroup: to.paneGroup, before: null };
	const chat = groupOf(tree, transcript);
	return chat === undefined ? undefined : { kind: "split", pane, paneGroup: chat.paneGroup, edge: "right" };
}

/** What the grid lets the buttons do. */
export type Controls = {
	readonly shown: Hidden;
	readonly toggle: (part: Part) => void;
	readonly openLauncher: () => void;
	/** Closes the launcher's tab once the view picked there shows. */
	readonly leaveLauncher: () => void;
};

type Area = { readonly session?: SessionId | undefined; readonly controls?: Controls | undefined };

const areas = new Map<string, Area>();
const listeners = new Set<() => void>();

/** Tells of area `key`: its session (the buttons) or its controls (the grid). `undefined` takes that back. */
export function tell(key: string, what: Area): void {
	const next = { ...areas.get(key), ...what };
	if (next.session === undefined && next.controls === undefined) areas.delete(key);
	else areas.set(key, next);
	for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};

/** What is known of area `key`; without a pane grid (a phone) there are no controls. */
export function useArea(key: string | undefined): Area | undefined {
	return useSyncExternalStore(subscribe, () => (key === undefined ? undefined : areas.get(key)));
}
