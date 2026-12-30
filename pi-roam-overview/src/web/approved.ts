// The addresses the person opened in the Browser surface themselves, in this browser. The page's address names what the
// surface shows, so a link can too: following it alone sends nothing to a program on the reader's device.

import { arr, type Host, str } from "@earendil-works/pi-roam/v1";
import { plugin, slotOf, usePageSlot } from "@earendil-works/pi-roam/v1/web";

const KEPT = 50;

const Approved = plugin("firstpick.overview").pageSlot<readonly string[]>("browser-approved", {
	initial: [],
	stored: { version: 1, schema: arr(str()) },
});

/** Remembers that the person opened `url`, and answers it. */
export function approve(host: Host, url: string): string {
	slotOf(host, Approved, "").set((before) => [url, ...before.filter((each) => each !== url)].slice(0, KEPT));
	return url;
}

export function useIsApproved(url: string | undefined): boolean {
	const [approved] = usePageSlot(Approved);
	return url !== undefined && approved.includes(url);
}
