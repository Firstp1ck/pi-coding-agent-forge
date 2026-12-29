// How a chip in a composer reaches the comment popover of that composer: both have the composer's one actions object.

import type { Actions, CitationChip } from "./drafted.ts";

/** A chip whose comment is to be edited: where it shows, and the text caret to come back to. */
export type EditChip = {
	readonly kind: "chip";
	readonly chip: CitationChip;
	readonly at: HTMLElement;
	readonly caret: { readonly node: Node; readonly offset: number } | undefined;
};

const editors = new WeakMap<Actions, (edit: EditChip) => void>();

/** Opens the comment of a chip in the composer of `actions`; none where the composer has no such popover. */
export const editorOf = (actions: Actions): ((edit: EditChip) => void) | undefined => editors.get(actions);

/** Makes `open` that composer's way to edit a chip; answers how to take it back. */
export function serveEditor(actions: Actions, open: (edit: EditChip) => void): () => void {
	editors.set(actions, open);
	return () => {
		if (editors.get(actions) === open) editors.delete(actions);
	};
}
