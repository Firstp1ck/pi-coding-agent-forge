// What other plugins add to the sidebar: an icon in its foot, between Pi's own and Home. A plugin without this one's
// package declares the registry anew under the same name and version; the entries reach the foot all the same.

import type { MessageData } from "@earendil-works/pi-roam/v1";
import type { ComponentType } from "react";
import { threadSidebar } from "./plugin.ts";

export type FootAction = {
	/** `<plugin>.<name>`; a second entry of one name is left out. */
	readonly part: string;
	readonly title: MessageData;
	/** Drawn 16 px wide in the foot's colour. */
	readonly icon: ComponentType;
	/** The lowest first. */
	readonly order: number;
	readonly run: () => void;
};

export const FootActions = threadSidebar.registry<readonly FootAction[], readonly FootAction[]>("foot-actions", {
	version: 1,
});
