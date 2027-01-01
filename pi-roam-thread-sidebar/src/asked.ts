// Which sessions wait for the reader: those with a request in their Inbox that they can answer. Pi's own status of such a
// session stays "working" (or nothing), as no session ever reports `needs-you`, so the Inbox is what says it.

import {
	type Ctx,
	type EpochMs,
	type PiRoamPrincipal,
	type RequestInboxPage,
	type SessionId,
	sessionOf,
	type Static,
} from "@earendil-works/pi-roam/v1";

type Page = Static<typeof RequestInboxPage>;
type Inbox = {
	readonly actionablePage: (
		args: { readonly limit: number; readonly after?: NonNullable<Page["next"]> },
		ctx: Ctx<PiRoamPrincipal>,
	) => Promise<Page>;
};

/** When the newest request the reader can still answer was raised, by session. */
export type Asked = ReadonlyMap<SessionId, EpochMs>;

export async function readAsked(inbox: Inbox, ctx: Ctx<PiRoamPrincipal>): Promise<Asked> {
	const newest = new Map<SessionId, EpochMs>();
	let after: Page["next"];
	do {
		const page = await inbox.actionablePage({ limit: 100, ...(after === undefined ? {} : { after }) }, ctx);
		for (const { workspace, conversation, raisedAt } of page.rows) {
			// The session that asks: what it asks for may be another place's, such as its project's.
			const session = conversation?.session ?? sessionOf(workspace);
			if (raisedAt > (newest.get(session) ?? 0)) newest.set(session, raisedAt);
		}
		after = page.next;
	} while (after !== undefined);
	return newest;
}
