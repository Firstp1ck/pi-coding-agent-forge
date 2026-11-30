import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { formatSize, truncateHead } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { registerBraveSearch } from "./core.ts";

export default function braveSearchExtension(pi: ExtensionAPI): void {
	registerBraveSearch(pi, { formatSize, truncateHead,
		text: (value) => new Text(value, 0, 0) });
}
