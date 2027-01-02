// The form of a new worktree once it was sent: kept beside the card, which can close, open again or show in a second
// place while Git works. Until the answer no card offers another form, which the move into this worktree would take away.

import { useSyncExternalStore } from "react";
import type { Card } from "./context.ts";

/** `making`: Git still works on it; else it was refused, and `branch` is there to correct. */
type Sent = { readonly branch: string; readonly making: boolean };

const sent = new Map<string, Sent>();
const listeners = new Set<() => void>();

/** Whose form it is: a conversation's, or a start screen's by the place it makes a session in. */
export const formKey = ({ of, workspace }: Pick<Card, "of" | "workspace">) =>
	of.kind === "session" ? `${of.session}\n${of.conversation}` : workspace;

export function tellWorktree(key: string, form: Sent | undefined): void {
	if (form === undefined) sent.delete(key);
	else sent.set(key, form);
	for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};

export const useSentWorktree = (key: string) => useSyncExternalStore(subscribe, () => sent.get(key));
