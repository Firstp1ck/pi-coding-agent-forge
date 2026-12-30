// The questions waiting for this person in one conversation: read from their Inbox, again at each change of it.

import type { RequestId, SessionId } from "@earendil-works/pi-roam/v1";
import { RequestInbox } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { QuestionsRequest } from "./contract.ts";

const READ = ["revision"] as const;

/** How many rows one read of the Inbox asks for. */
const PAGE = 50;

/** The oldest open set of questions this person may answer in `conversation`; none while there is none. */
export function useOpenQuestions(session: SessionId, conversation: ConversationKey): RequestId | undefined {
	const inbox = useHeld(RequestInbox, {}, READ);
	const held = inbox.kind === "ready" ? inbox.held : undefined;
	const revision = held?.data.revision;
	const { overlap } = useAction(held);
	const [open, setOpen] = useState<RequestId>();
	useEffect(() => {
		if (held === undefined) return;
		// Read again at each revision: named here, so a new one runs this again.
		void revision;
		let current = true;
		void overlap(async (ctx) => {
			let oldest: { readonly request: RequestId; readonly raisedAt: number } | undefined;
			let after: RequestId | undefined;
			do {
				const page = await held.plain.actionablePage({ limit: PAGE, ...(after === undefined ? {} : { after }) }, ctx);
				for (const row of page.rows) {
					if (row.type !== QuestionsRequest.name) continue;
					if (row.conversation?.session !== session || row.conversation.key !== conversation) continue;
					if (oldest === undefined || row.raisedAt < oldest.raisedAt) oldest = row;
				}
				after = page.next;
			} while (after !== undefined && current);
			return oldest?.request;
		}).then((reply) => {
			// A read that failed (the link down a moment) says nothing: the next revision reads again.
			if (current && reply.kind === "done") setOpen(reply.value);
		});
		return () => {
			current = false;
		};
	}, [held, revision, overlap, session, conversation]);
	return open;
}
