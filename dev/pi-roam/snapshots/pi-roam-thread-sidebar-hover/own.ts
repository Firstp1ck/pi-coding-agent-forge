// What the plugin's server and page share: the two lists of the thread view. Each is a Selection, so the server gives a
// reader only sessions they are present in, a page at a time.

import { allOf, anyOf, attention, marked } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { threadSidebar } from "./plugin.ts";

/** The Coding app's own pin, by its documented name: its row menu sets it, these lists only read it. */
export const PINNED = { name: "pi.coding.pinned" } as const;

/** Every session but the working ones; pinned ones first, working or not. The newest activity first. */
export const Threads = threadSidebar.selection("threads", {
	kinds: [SessionWorkspace],
	depth: "below",
	where: anyOf(marked(PINNED, true), attention("none", "needs-you", "failed")),
	sort: [
		{ by: "mark", mark: PINNED.name, dir: "desc" },
		{ by: "touchedAt", dir: "desc" },
	],
});

/** The sessions working now that aren't pinned: the Working shelf. */
export const Working = threadSidebar.selection("working", {
	kinds: [SessionWorkspace],
	depth: "below",
	where: allOf(marked(PINNED, false), attention("working")),
	sort: [{ by: "touchedAt", dir: "desc" }],
});
