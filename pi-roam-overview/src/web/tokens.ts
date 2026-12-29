// The context's size in tokens, followed from the conversation's feed: the newest answer's measured usage.

import { type Context, type SessionId, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	ConversationTranscript,
	type ConversationView,
	type TranscriptItem,
	useAction,
	useHeld,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useState } from "react";

const NO_READ = [] as const;

/** The newest measured answer's tokens; `undefined` without one, also right after a compaction. */
export function contextOf(items: readonly TranscriptItem[]): number | undefined {
	for (let index = items.length - 1; index >= 0; index--) {
		const item = items[index]!;
		if (item.kind !== "entry") return undefined;
		for (const message of [...(item.entry.model ?? [])].reverse()) {
			if (message.role !== "assistant" || ["aborted", "error"].includes(message.stopReason)) continue;
			const { usage } = message;
			const total = usage.totalTokens || usage.input + usage.output + usage.cacheRead + usage.cacheWrite;
			if (total > 0) return total;
		}
		// A measure from before a head marker no longer says what the context holds.
		if (item.entry.head !== undefined) return undefined;
	}
	return undefined;
}

export function useContextTokens(session: SessionId, conversation: ConversationKey): number | undefined {
	const hold = useHeld(AgentConversation, { session, conversation }, NO_READ);
	const feed = hold.kind === "ready" ? hold.held.can.read : undefined;
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	const run = useEffectEvent(action.overlap);
	const [found, setFound] = useState<{ conversation: ConversationKey; tokens: number | undefined }>();
	const view = feed?.view;
	useEffect(() => {
		if (view === undefined) return;
		const transcript = new ConversationTranscript(async () => ({ items: [] }));
		const abort = new AbortController();
		let stop: (() => unknown) | undefined;
		const take = (value: unknown) => {
			if (value === null || abort.signal.aborted) return;
			setFound({ conversation, tokens: contextOf(transcript.merge(value as ConversationView).items) });
		};
		void run(async (ctx: Context) => view.watch(withAbortSignal(abort.signal, ctx))).then((watched) => {
			if (watched.kind === "failed") return;
			const handle = watched.value;
			if (abort.signal.aborted) return void handle.stop();
			stop = () => handle.stop();
			take(handle.value);
			handle.start(async (call) => {
				if (call.kind === "value") take(call.value);
			});
		});
		return () => {
			abort.abort();
			void stop?.();
		};
	}, [view, conversation]);
	return found?.conversation === conversation ? found.tokens : undefined;
}
