// What the sidebar keeps per person on this device: which view shows, the project filter, the shelves' folds and whether
// the list shows Pi's Archive.

import { bool, nullable, oneOf, str, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";
import { threadSidebar } from "./plugin.ts";
import { DEFAULTS, type Option, Options } from "./snooze-times.ts";

const web = plugin("firstpick.thread-sidebar");

/** The flat thread list, or the host's own tree of project folders and things. */
export const View = web.pageSlot<"threads" | "folders">("view", {
	initial: "threads",
	stored: { version: 1, schema: oneOf("threads", "folders") },
});

/** The project the list is filtered to, per rail root (`null`: all). */
export const Scope = web.pageSlot<WorkspaceId | null>("scope", {
	initial: null,
	stored: { version: 1, schema: nullable(str<WorkspaceId>({ max: 200 })) },
});

export const WorkingOpen = web.pageSlot<boolean>("working-open", {
	initial: false,
	stored: { version: 1, schema: bool() },
});

export const SnoozedOpen = web.pageSlot<boolean>("snoozed-open", {
	initial: false,
	stored: { version: 1, schema: bool() },
});

/** The times the snooze menu offers. */
export const SnoozeOptions = web.pageSlot<readonly Option[]>("snooze-options", {
	initial: DEFAULTS,
	stored: { version: 1, schema: Options },
});

/**
 * Whether Settled is open. Not kept past the page: opening it reads every session of the place, which a person asks for
 * by opening it, never by loading a page.
 */
export const SettledOpen = web.pageSlot<boolean>("settled-open", { initial: false });

/** Whether the thread list shows Pi's Archive below it. The project folders always show it. */
export const ShowArchive = web.pageSlot<boolean>("show-archive", {
	initial: false,
	stored: { version: 1, schema: bool() },
});

/** The lists are the page's, one hold for the rail's life. */
export const SCREEN = { screen: threadSidebar.id("rail") } as const;
