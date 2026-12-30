// Which questions are asked above a message field on this page now: their card in the transcript then points there
// instead of offering a second form. And whether a form is the one above the field.

import type { RequestId } from "@earendil-works/pi-roam/v1";
import { createContext, useCallback, useSyncExternalStore } from "react";

/** Set around the form above the message field. */
export const Docked = createContext(false);

const docked = new Map<RequestId, number>();
const listeners = new Set<() => void>();

/** Says that `request` is asked above a message field, until the function it answers is called. */
export function dock(request: RequestId): () => void {
	change(request, 1);
	return () => change(request, -1);
}

function change(request: RequestId, by: number): void {
	const count = (docked.get(request) ?? 0) + by;
	if (count > 0) docked.set(request, count);
	else docked.delete(request);
	for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};

export function useIsDocked(request: RequestId): boolean {
	return useSyncExternalStore(
		subscribe,
		useCallback(() => docked.has(request), [request]),
	);
}
