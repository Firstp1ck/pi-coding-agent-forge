// How entries read from one session become entries of another, whose ids differ.

import type { EntryId, EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import type { CopiedEntry } from "./own.ts";

/** The names a session's entries have in the one they are copied to, in order. */
export type Names = readonly (readonly [from: EntryId, to: EntryId])[];

/**
 * What of `entries` to write next, and how many of them that covers: up to the first entry that names another one of
 * the same page, whose new id is known only once it is written. System entries (the prompt and the tools) stay behind:
 * the new session's agent writes its own before its first request.
 */
export function nextBatch(
	entries: readonly EntryRecord[],
	names: Names,
): { readonly batch: readonly { readonly from: EntryId; readonly entry: CopiedEntry }[]; readonly covers: number } {
	const batch: { readonly from: EntryId; readonly entry: CopiedEntry }[] = [];
	let covers = 0;
	for (const entry of entries) {
		if (entry.kind !== "pi.system") {
			const refers = entry.head !== undefined || entry.edits !== undefined;
			if (refers && batch.length > 0) break;
			batch.push({ from: entry.id, entry: copied(entry, names) });
		}
		covers += 1;
	}
	return { batch, covers };
}

function copied({ id, kind, model, data, head, edits }: EntryRecord, names: Names): CopiedEntry {
	const named = edits === undefined ? undefined : new Map(names);
	const kept = edits?.flatMap((edit) => {
		const target = named?.get(edit.target);
		return target === undefined ? [] : [{ ...edit, target }];
	});
	return {
		kind,
		...(model === undefined ? {} : { model: [...model] }),
		...(data === undefined ? {} : { data }),
		// The first entry kept: a system entry left behind gives way to the next one, or to this entry itself.
		...(head === undefined ? {} : { head: (head === id ? undefined : names.find(([from]) => from >= head)?.[1]) ?? "self" }),
		...(kept === undefined || kept.length === 0 ? {} : { edits: kept }),
	};
}
