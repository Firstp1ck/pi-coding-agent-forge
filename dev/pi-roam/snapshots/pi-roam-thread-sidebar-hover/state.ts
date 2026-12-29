// What the sidebar keeps per person on this device: which view shows, the project filter and the Working shelf's fold.

import { bool, nullable, oneOf, str, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";
import { threadSidebar } from "./plugin.ts";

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

/** The lists are the page's, one hold for the rail's life. */
export const SCREEN = { screen: threadSidebar.id("rail") } as const;
