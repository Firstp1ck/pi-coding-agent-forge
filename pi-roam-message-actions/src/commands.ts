// The commands in an answer: its code blocks written for a shell. The page draws a block without its language, so the
// Markdown is read with the page's own parser, and a drawn block is found again by its text and its place among the
// blocks that show the same.

import { type BlockNode, githubTags, parse } from "@earendil-works/elanor-markdown/core";
import type { Syntax } from "./terminal.ts";

/** What Run runs: a block's text, and the kind of shell it is written for. */
export type Command = { readonly text: string; readonly syntax: Syntax };

/** A code block of an answer as it is drawn, and what Run runs of it, if anything. */
export type CodeBlock = { readonly code: string; readonly command: Command | undefined };

/** The languages of a shell's script, and those of a session's record, which shows its commands after a prompt. */
const SCRIPTS = new Set(["sh", "bash", "shell", "zsh", "fish", "shellscript"]);
const SESSIONS = new Set(["console", "shellsession", "shell-session"]);

/** A block's text as it is compared: the page may end it with or without a line break. */
const keyOf = (code: string): string => code.replace(/\s+$/, "");

/** The code blocks of `markdown`, in the order the page draws them. */
export function codeBlocksIn(markdown: string): readonly CodeBlock[] {
	const blocksOf = (nodes: readonly { readonly type: string }[]): readonly CodeBlock[] =>
		nodes.flatMap((node) => {
			const block = node as BlockNode;
			if (block.type === "codeBlock") return [{ code: block.code, command: commandOf(block.code, block.language) }];
			return "children" in block ? blocksOf(block.children) : [];
		});
	// The tags an answer's HTML may have on the page: a block can stand inside `<details>`.
	return blocksOf(parse(markdown, { allowedTags: githubTags }));
}

/**
 * The command of each drawn block, by the text it shows. None where the page draws a text more or less often than
 * `blocks` has it: which of them is which can't be told.
 */
export function commandsShown(blocks: readonly CodeBlock[], shown: readonly string[]): readonly (Command | undefined)[] {
	const keys = shown.map(keyOf);
	return keys.map((key, at) => {
		const same = blocks.filter(({ code }) => keyOf(code) === key);
		const drawn = keys.filter((other) => other === key);
		return same.length === drawn.length ? same[keys.slice(0, at).filter((other) => other === key).length]!.command : undefined;
	});
}

/** What to run of the block `code` in `language`; none for another language, without a command, or where it is unclear. */
function commandOf(code: string, language: string | null): Command | undefined {
	// "bash{1,3}" highlights lines.
	const shell = language?.split("{")[0] ?? "";
	const session = SESSIONS.has(shell);
	if (!session && !SCRIPTS.has(shell)) return undefined;
	const lines = code.split("\n");
	const run = linesToRun(lines, session ? new Set() : literalLines(lines), session);
	if (run?.some((line) => /^\s*[^\s#]/.test(line)) !== true) return undefined;
	return { text: run.join("\n").trim(), syntax: shell === "fish" || shell === "zsh" ? shell : "posix" };
}

/** The start of a here-document, and the word that ends it. */
const HERE_DOCUMENT = /(?<!<)<<(?!<)-?[ \t]*(['"]?)([\w.-]+)\1/;

/** The lines of a script's here-documents, by their place: text for a command, whatever it looks like. */
function literalLines(lines: readonly string[]): ReadonlySet<number> {
	const literal = new Set<number>();
	for (let at = 0; at < lines.length; at += 1) {
		const word = lines[at]!.match(HERE_DOCUMENT)?.[2];
		const end = word === undefined ? -1 : lines.findIndex((line, place) => place > at && line.replace(/^\t+/, "") === word);
		while (at < end) literal.add((at += 1));
	}
	return literal;
}

/**
 * The commands after a `$ ` prompt where `lines` show one, else all of them. None where it is unclear which lines are
 * commands: a script with a prompt further down, a prompt's here-document, whose text and output look alike, or a `>`
 * right after a command that didn't say it goes on, which starts output as well.
 */
function linesToRun(lines: readonly string[], literal: ReadonlySet<number>, session: boolean): readonly string[] | undefined {
	const isPrompt = (line: string, at: number) => line.startsWith("$ ") && !literal.has(at);
	if (!lines.some(isPrompt)) return lines;
	const first = lines.findIndex((line) => /^\s*[^\s#]/.test(line));
	if (literal.size > 0 || (!session && !isPrompt(lines[first]!, first))) return undefined;
	const prompted: string[] = [];
	let before: string | undefined;
	for (const line of lines) {
		const goesOn = before?.endsWith("\\") === true;
		if (before !== undefined && !goesOn && line.startsWith(">")) return undefined;
		before = line.startsWith("$ ") ? line.slice(2) : goesOn ? line.replace(/^> /, "") : undefined;
		if (before !== undefined) prompted.push(before);
	}
	return prompted.some((line) => /(?<!<)<<(?!<)/.test(line)) ? undefined : prompted;
}
