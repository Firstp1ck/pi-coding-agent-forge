import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Text, type TUI } from "@earendil-works/pi-tui";
import { registerNotes } from "./core.ts";
import { createNoteEditor } from "./editor.ts";

export default function notesExtension(pi: ExtensionAPI) {
	registerNotes(pi, {
		openEditor: createNoteEditor(async (tui: TUI, run) => {
			tui.stop();
			try { return await run(); }
			finally { tui.start(); tui.requestRender(true); }
		}, (message) => new Text(message, 1, 1)),
		mutationOptions: {},
		checkCancellation() {},
		confirmDelete: (ctx, message) => ctx.ui.confirm("Delete note?", message),
		appendRules: (original, rules) => original + rules,
	});
}
