// Entries as Pi writes them, to put a long history into a session without running it.

import type { JsonValue, PersonId } from "@earendil-works/pi-roam/v1";
import { type InputAuthor, inputDraft } from "@earendil-works/pi-roam/v1/harness";
import { type EntryDraft, fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";

export const ADA: InputAuthor = { kind: "person", person: "ada" as PersonId, name: "Ada" };

/** What `author` said, as the harness places it. */
export function said(text: string, author: InputAuthor = ADA, more: { readonly drawn?: JsonValue; readonly file?: string } = {}): EntryDraft {
	const at = text.indexOf("@");
	const expansions =
		more.file === undefined
			? []
			: [
					{
						mention: { type: "pi.files.file" as never, subject: {}, label: "a.ts", at, end: at + 5, outcome: "expanded" as const },
						content: [{ type: "text" as const, text: more.file }],
					},
				];
	const drawn = more.drawn === undefined ? undefined : { kind: "test.widget", data: more.drawn };
	const { content, entry } = inputDraft(author, text, expansions, drawn);
	return { ...entry, model: [{ role: "user", content, timestamp: Date.now() }] } as unknown as EntryDraft;
}

/** An assistant message; `stop` is how it ended. */
export const answered = (text: string, stop: "stop" | "aborted" = "stop"): EntryDraft =>
	({ kind: "pi.assistant", model: [fauxAssistantMessage(text, { stopReason: stop })] }) as unknown as EntryDraft;

/** A step of a run: a note, a tool call, and its result of `size` characters. */
export function step(note: string, size = 20): EntryDraft[] {
	const call = fauxToolCall("read", { path: "a.ts" });
	const message = fauxAssistantMessage([{ type: "text", text: note }, call], { stopReason: "toolUse" });
	const content = [{ type: "text", text: "x".repeat(size) }];
	const result = { role: "toolResult", toolCallId: call.id, toolName: "read", content, isError: false, timestamp: Date.now() };
	return [
		{ kind: "pi.assistant", model: [message] },
		{ kind: "pi.tool-result", model: [result] },
	] as unknown as EntryDraft[];
}
