// Unread from the first answer on. Pi calls a session unread only for a reader with a read mark on it, and stores the
// first one as an answer shows on their screen: whoever asks and leaves before the first answer would never be told of
// it. So a session its reader wrote to gets a mark that says they have seen nothing yet.

import {
	type Context,
	type EpochMs,
	isChordError,
	type MyMarks,
	type Reference,
	reportError,
	type SelectionRow,
	type SessionId,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ReadAt } from "@earendil-works/pi-roam/v1/sessions";

/** Before every answer, and not the mark's fallback, which Pi doesn't store. */
const NOTHING_SEEN = 1 as EpochMs;

/** Marks those of `rows` as not read yet that the reader wrote to and has no mark on. */
export async function awaitAnswers(
	marks: Pick<Reference<typeof MyMarks>, "set">,
	rows: readonly SelectionRow[],
	written: ReadonlySet<SessionId>,
	ctx: Context,
): Promise<void> {
	for (const { row, marks: had } of rows) {
		// The lists select sessions only, whose rows are workspaces.
		const workspace = row as WorkspaceId;
		if (had[ReadAt.name] !== undefined || !written.has(sessionOf(workspace))) continue;
		try {
			await marks.set({ workspace, row, mark: ReadAt.name, value: NOTHING_SEEN }, ctx);
		} catch (error) {
			if (ctx.abortSignal?.aborted === true) return;
			// The mark only rises: refused where the reader saw an answer meanwhile, or where they lost the session.
			if (!isChordError(error, "invalid") && !isChordError(error, "forbidden"))
				reportError("thread-sidebar: a session couldn't be marked as not read yet", error, ctx);
		}
	}
}
