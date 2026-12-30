// Thread Sidebar's place for icons in the sidebar's foot (its `src/contract.web.ts`), declared here once more under its
// name, so neither plugin needs the other. Its value is `undefined` while Thread Sidebar isn't there. A test compares.

import { type MessageData, plugin } from "@earendil-works/pi-roam/v1";
import type { ComponentType } from "react";

export type FootAction = {
	readonly part: string;
	readonly title: MessageData;
	readonly icon: ComponentType;
	readonly order: number;
	readonly run: () => void;
};

export const FootActions = plugin("firstpick.thread-sidebar").registry<readonly FootAction[], readonly FootAction[]>(
	"foot-actions",
	{ version: 1 },
);
