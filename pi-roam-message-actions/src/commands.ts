// The commands in an answer: its code blocks written for a shell. The page draws a block without its language, so the
// Markdown is read with the page's own parser, and a drawn block is found again by its text and its place among the
// blocks that show the same.

import { type BlockNode, githubTags, parse } from "@earendil-works/elanor-markdown/core";
import type { Syntax } from "./terminal.ts";

/** What Run runs: a block's text, and the kind of shell it is written for. */
export type Command = { readonly text: string; readonly syntax: Syntax };

/** A code block of an answer as it is drawn, and what Run runs of it, if anything. */
export type CodeBlock = { readonly code: string; readonly command: Command | undefined };

/** The languages of a shell's block. A session's record (`console`) shows its commands after a prompt. */
const SHELLS = new Set(["sh", "bash", "shell", "zsh", "fish", "console", "shellscript", "shellsession", "shell-session"]);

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

/** What to run of the block `code` in `language`; none for another language, or without a command. */
function commandOf(code: string, language: string | null): Command | undefined {
	// "bash{1,3}" highlights lines.
	const shell = language?.split("{")[0] ?? "";
	if (!SHELLS.has(shell)) return undefined;
	const run = linesToRun(code.split("\n"));
	if (!run.some((line) => /^\s*[^\s#]/.test(line))) return undefined;
	return { text: run.join("\n").trim(), syntax: shell === "fish" || shell === "zsh" ? shell : "posix" };
}

/** The commands after a `$ ` prompt where `lines` show one, else all of them. */
function linesToRun(lines: readonly string[]): readonly string[] {
	let continues = false;
	const prompted = lines.flatMap((line) => {
		const said = line.startsWith("$ ") ? line.slice(2) : continues ? line.replace(/^> /, "") : undefined;
		continues = said?.endsWith("\\") === true;
		return said === undefined ? [] : [said];
	});
	return prompted.length > 0 ? prompted : lines;
}
