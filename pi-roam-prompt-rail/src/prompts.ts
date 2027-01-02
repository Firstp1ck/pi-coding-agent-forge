// A conversation's entries folded into its prompts. Pure, so a page of the history and a live commit go the same way.

import { drawnInput, inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { AssistantEntry, type EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import { ANSWER_MAX, type Prompt, TITLE_MAX } from "./own.ts";

/** The prompts so far, and whether the next finished answer is the last one's. */
export type Folded = { readonly prompts: Prompt[]; readonly answers: boolean };

export const NOTHING: Folded = { prompts: [], answers: false };

/** `folded` with `entry` after it: the same object where the entry changes nothing. */
export function fold(folded: Folded, entry: EntryRecord): Folded {
	const { prompts } = folded;
	const author = inputAuthor(entry);
	if (author !== undefined) {
		// This session's own agents report into the turn that started them.
		if (author.kind === "subagent" || author.kind === "conversation") return folded;
		if (author.kind === "person" && drawnInput(entry) === undefined)
			return { prompts: [...prompts, { entry: entry.id, title: titleOf(entry), answer: null }], answers: true };
		return folded.answers ? { prompts, answers: false } : folded;
	}
	const last = prompts.at(-1);
	if (!folded.answers || last === undefined) return folded;
	const answer = answerOf(entry);
	if (answer === "" || answer === last.answer) return folded;
	return { prompts: [...prompts.slice(0, -1), { ...last, answer }], answers: true };
}

/** The first line with words of what the person said, without the sender block and the mentions' expansions. */
function titleOf(entry: EntryRecord): string {
	const content = entry.model?.[0]?.content ?? [];
	const said =
		typeof content === "string"
			? content
			: saidParts<(typeof content)[number]>(content, entry)
					.map((part) => (part.type === "text" ? part.text : ""))
					.join("\n");
	return start(said.split("\n").find((line) => line.trim() !== "") ?? "", TITLE_MAX);
}

/** The start of a run's finished answer; "" for a step, a stopped run, and any other entry. */
function answerOf(entry: EntryRecord): string {
	if (!AssistantEntry.is(entry)) return "";
	const message = entry.model?.[0];
	if (message?.role !== "assistant" || message.stopReason !== "stop") return "";
	return start(plain(message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("")), ANSWER_MAX);
}

/** `text` on one line, cut to `max` characters, never inside a surrogate pair. */
function start(text: string, max: number): string {
	return text.replace(/\s+/g, " ").trim().slice(0, max).replace(/[\ud800-\udbff]$/, "");
}

/** As much of an answer as its start needs: an answer can be megabytes long. */
const READ_MAX = 20 * ANSWER_MAX;

/** Stands around the index of code set aside while the marks around it are removed (a private-use character). */
const CODE = "\ue000";

/** `markdown` without its plain marks. Code keeps its characters: `a_b_c` in it is no emphasis. */
export function plain(markdown: string): string {
	const codes: string[] = [];
	const aside = (code: string) => `${CODE}${codes.push(code) - 1}${CODE}`;
	return withoutFences(markdown.slice(0, READ_MAX).replaceAll(CODE, ""), aside)
		// A whole run of backticks or none: tried at each of its lengths, a long run takes seconds.
		.replace(/(?<!`)(`+)(?!`)([^\n]*?[^`\n])\1(?!`)/g, (_all, _marks, code: string) => aside(code))
		.replace(/^[ \t]*(?:>[ \t]?)+/gm, "")
		.replace(/^[ \t]*(?:[-*_][ \t]*){3,}$/gm, "")
		.replace(/^[ \t]*(?:#{1,6}|[-*+]|\d{1,9}[.)])[ \t]+/gm, "")
		.replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, "$1")
		.replace(/(\*{1,3}|~~)(?=\S)([^\n]*?\S)\1/g, "$2")
		.replace(/(?<![\p{L}\p{N}_])(_{1,3})(?=\S)([^\n]*?\S)\1(?![\p{L}\p{N}_])/gu, "$2")
		.replace(new RegExp(`${CODE}(\\d+)${CODE}`, "g"), (_all, index: string) => codes[Number(index)]!);
}

/** `markdown` with the body of each fenced block set `aside`, also of one that never ends, and its fences gone. */
function withoutFences(markdown: string, aside: (code: string) => string): string {
	const text: string[] = [];
	let open: { readonly fence: string; readonly quotes: RegExp; readonly body: string[] } | undefined;
	for (const line of markdown.split("\n")) {
		if (open === undefined) {
			// A block can start on the line of a list item or a quote.
			const [, lead = "", fence = "", rest = ""] =
				/^[ \t]*((?:(?:[-*+]|\d{1,9}[.)])[ \t]+|>[ \t]*)*)(`{3,}|~{3,})(.*)$/.exec(line) ?? [];
			// Backticks after the first ones make it a code span in a line of text.
			if (fence === "" || (fence.startsWith("`") && rest.includes("`"))) text.push(line);
			else open = { fence, quotes: new RegExp(`^(?:[ \\t]*>[ \\t]?){0,${lead.split(">").length - 1}}`), body: [] };
			continue;
		}
		const code = line.replace(open.quotes, "");
		const end = /^[ \t]*(`{3,}|~{3,})[ \t]*$/.exec(code)?.[1];
		if (end?.startsWith(open.fence) === true) {
			text.push(aside(open.body.join("\n")));
			open = undefined;
		} else open.body.push(code);
	}
	if (open !== undefined) text.push(aside(open.body.join("\n")));
	return text.join("\n");
}
