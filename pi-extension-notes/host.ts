import type { ExtensionCommandContext, ExtensionContext } from "@earendil-works/pi-coding-agent";

export type EditedNote = { content: string; changed: boolean };

export interface NotesHost {
	openEditor(ctx: ExtensionCommandContext, prefill: string): Promise<EditedNote | undefined>;
	mutationOptions: { concurrency?: "exclusive" };
	checkCancellation(signal?: AbortSignal): void;
	confirmDelete(ctx: ExtensionContext, message: string, signal?: AbortSignal): Promise<boolean>;
	appendRules(original: string, rules: string): string;
}
