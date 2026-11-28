import type { ExtensionAPI, ExtensionContext, ExtensionUiHost } from "@oh-my-pi/pi-coding-agent";
import { registerNotes } from "./core.ts";
import { createNoteEditor } from "./editor.ts";
import type { NotesHost } from "./host.ts";

export default function notesExtension(pi: ExtensionAPI) {
	const host = {
		openEditor: createNoteEditor((ui: ExtensionUiHost, run) => ui.suspend(run),
			(message) => ({ render: () => [message], invalidate() {} })),
		mutationOptions: { concurrency: "exclusive" },
		checkCancellation(signal?: AbortSignal) { signal?.throwIfAborted(); },
		confirmDelete: (ctx: ExtensionContext, message: string, signal?: AbortSignal) =>
			ctx.ui.confirm("Delete note?", message, { signal }),
		appendRules: (original: readonly string[], rules: string) => [...original, rules],
	};
	// OMP forks the Pi prompt and UI types; keep native values across this boundary.
	registerNotes(pi as unknown as Parameters<typeof registerNotes>[0], host as unknown as NotesHost);
}
