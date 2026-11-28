import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { truncateHead } from "@oh-my-pi/pi-coding-agent";
import { jsx } from "@oh-my-pi/pi-tui";
import { formatBytes } from "@firstpick/pi-utils/text";
import { registerBraveSearch, type SearchHost } from "./core.ts";
import { formatResultPreview } from "./omp-render.ts";

export default function braveSearchExtension(omp: ExtensionAPI): void {
	// The shared registration uses only the compatible command/tool facade. OMP
	// keeps its native JSX renderer and truncation implementation at this boundary.
	registerBraveSearch(omp as unknown as Parameters<typeof registerBraveSearch>[0], {
		truncateHead,
		formatSize: (bytes: number) => formatBytes(bytes, { binary: true, trimTrailingZeros: false }),
		text: (value: string) => jsx("text", { children: value }),
		renderResult: (result: { content: Array<{ type: string; text?: string }> }, options: { expanded: boolean }) =>
			jsx("text", { children: formatResultPreview(result.content, options.expanded) }),
	} as unknown as SearchHost);
}
