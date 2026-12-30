// The commands in an answer: its code blocks written for a shell, as its Markdown says it. The page draws a block
// without its language, so a drawn block is found again by its text.

/** What Run runs: a block's text, and the kind of shell it is written for. */
export type Command = { readonly text: string; readonly syntax: "posix" | "zsh" | "fish" };

/** The languages of a shell's block. A session's record (`console`) shows its commands after a prompt. */
const SHELLS = new Set(["sh", "bash", "shell", "zsh", "fish", "console", "shellscript", "shellsession", "shell-session"]);

const OPENING = /^([ \t]*)(`{3,}|~{3,})[ \t]*([^\s`{]*)/;

/** A block's text as it is compared: the page may end it with or without a line break. */
export const blockKey = (code: string): string => code.replace(/\s+$/, "");

/** The shell blocks of `markdown`, each by the text it shows. */
export function commandsIn(markdown: string): ReadonlyMap<string, Command> {
	const found = new Map<string, Command>();
	const lines = markdown.split("\n");
	for (let at = 0; at < lines.length; at += 1) {
		const [opening, indent, fence, language] = lines[at]!.match(OPENING) ?? [];
		if (opening === undefined) continue;
		const code: string[] = [];
		// Closed by as many of the same marks; one never closed goes to the answer's end.
		const closing = new RegExp(`^[ \\t]*${fence![0]}{${fence!.length},}[ \\t]*$`);
		for (at += 1; at < lines.length && !closing.test(lines[at]!); at += 1)
			code.push(lines[at]!.replace(new RegExp(`^[ \\t]{0,${indent!.length}}`), ""));
		const shell = language!.toLowerCase();
		const text = SHELLS.has(shell) ? commandOf(code) : undefined;
		if (text !== undefined) found.set(blockKey(code.join("\n")), { text, syntax: shell === "fish" || shell === "zsh" ? shell : "posix" });
	}
	return found;
}

/** What to run of a block's `lines`: those after a `$ ` prompt where it shows one, else all; none with no command. */
function commandOf(lines: readonly string[]): string | undefined {
	let continues = false;
	const prompted = lines.flatMap((line) => {
		const said = line.startsWith("$ ") ? line.slice(2) : continues ? line.replace(/^> /, "") : undefined;
		continues = said?.endsWith("\\") === true;
		return said === undefined ? [] : [said];
	});
	const run = prompted.length > 0 ? prompted : lines;
	return run.some((line) => /^\s*[^\s#]/.test(line)) ? run.join("\n").trim() : undefined;
}

/** Whether `text` holds characters that don't show, or reorder what does: they could type what nobody saw. */
export const hidesSomething = (text: string): boolean => /[^\P{Cc}\n\t]|[\p{Bidi_Control}\u200b-\u200d\u2060\ufeff]/u.test(text);
