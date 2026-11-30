import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import type { EditedNote } from "./host.ts";

/** The host owns terminal handoff and rendering; the editor process and scratch file are shared. */
export function createNoteEditor<Terminal>(
	withTerminal: (tui: Terminal, run: () => Promise<EditedNote | undefined>) => Promise<EditedNote | undefined>,
	view: (message: string) => { render(width: number): readonly string[]; invalidate(): void },
) {
	return async (ctx: ExtensionCommandContext, prefill: string): Promise<EditedNote | undefined> => {
		if (!ctx.hasUI) {
			ctx.ui.notify("Use /note <title> :: <content> or /note-content-update <query> :: <content> without an interactive UI.", "warning");
			return undefined;
		}
		const editorCmd = process.env.VISUAL || process.env.EDITOR;
		if (!editorCmd) {
			ctx.ui.notify("No editor configured. Set $VISUAL or $EDITOR.", "warning");
			return undefined;
		}
		return ctx.ui.custom<EditedNote | undefined>((tui, _theme, _keybindings, done) => {
			queueMicrotask(async () => {
				let result: EditedNote | undefined;
				let scratch: string | undefined;
				try {
					scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pi-note-"));
					const file = path.join(scratch, "note.md");
					fs.writeFileSync(file, prefill, { encoding: "utf8", mode: 0o600 });
					result = await withTerminal(tui as unknown as Terminal, async () => {
						const [editor, ...args] = editorCmd.split(" ");
						const status = await new Promise<number | null>((resolve) => {
							const child = spawn(editor, [...args, file], { stdio: "inherit", shell: process.platform === "win32" });
							child.once("error", () => resolve(null));
							child.once("close", resolve);
						});
						if (status !== 0) return undefined;
						const content = fs.readFileSync(file, "utf8").replace(/\n$/, "");
						return { content, changed: content !== prefill.replace(/\n$/, "") };
					});
				} catch (error) {
					ctx.ui.notify(`Note editor failed: ${error instanceof Error ? error.message : String(error)}`, "error");
				} finally {
					try {
						if (scratch) fs.rmSync(scratch, { recursive: true, force: true });
					} catch (error) {
						ctx.ui.notify(`Note editor scratch cleanup failed: ${String(error)}`, "warning");
					}
					done(result);
				}
			});
			return view(`Launching external editor: ${editorCmd}`);
		}, { overlay: true });
	};
}
