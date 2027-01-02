// Which blocks of an answer can be run, and what of them.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { codeBlocksIn, commandsShown } from "../src/commands.ts";
import { hidesSomething } from "../src/terminal.ts";

/** Each block that can be run: what it shows, and what runs. */
const run = (markdown: string) => codeBlocksIn(markdown).flatMap(({ code, command }) => (command === undefined ? [] : [[code, command.text]]));
const fenced = (language: string, code: string) => `\`\`\`${language}\n${code}\n\`\`\``;

describe("an answer's commands", () => {
	it("are its shell blocks alone, whole", () => {
		const markdown = "Do:\n\n```sh\ncd ~/x\n\npi-roam apply\n```\n\n```ts\nrun();\n```\n\n```\nplain\n```\n\n~~~Bash title=x\nls\n~~~";
		assert.deepEqual(run(markdown), [
			["cd ~/x\n\npi-roam apply", "cd ~/x\n\npi-roam apply"],
			["ls", "ls"],
		]);
	});

	it("are found in a list, in a longer fence, and in a block never closed", () => {
		assert.deepEqual(run("1. Do\n\n   ```sh\n   for x in a; do\n     echo $x\n   done\n   ```"), [
			["for x in a; do\n  echo $x\ndone", "for x in a; do\n  echo $x\ndone"],
		]);
		assert.deepEqual(run("````sh\necho '```'\n````\n```sh\nls"), [["echo '```'", "echo '```'"], ["ls", "ls"]]);
	});

	it("are what stands after a prompt, where a block shows one", () => {
		const shown = "$ npm test\n12 passed\n$ echo a \\\n> b";
		assert.deepEqual(run(`\`\`\`console\n${shown}\n\`\`\``), [[shown, "npm test\necho a \\\nb"]]);
	});

	it("are none in a block of comments or nothing", () => {
		assert.deepEqual(run("```sh\n# later\n```\n```sh\n```"), []);
	});

	it("say which shell they are for", () => {
		assert.deepEqual(codeBlocksIn("```fish\nset x 1\n```\n```zsh\nprint x\n```\n```bash\nx=1\n```").map(({ command }) => command?.syntax), ["fish", "zsh", "posix"]);
	});

	it("are the whole script where a here-document's text looks like a prompt", () => {
		for (const [start, end] of [["<<'EOF'", "EOF"], ["<<-\"END\"", "\tEND"], ["<< EOF > a.txt", "EOF"]]) {
			const script = `cat ${start}\n$ npm test\n${end}\necho done`;
			assert.deepEqual(run(fenced("bash", script)), [[script, script]]);
		}
	});

	it("are none where it is unclear which lines are commands", () => {
		for (const code of ["npm install\n$ npm test", "echo '\n$ x\n'", "$ cat <<EOF\n$ x\nEOF", "echo '<<EOF'\n$ x", "$ cat a.sh\ncat <<EOF\n$ x\nEOF"])
			assert.deepEqual(run(fenced("bash", code)), [], code);
		const loop = "$ for item in a b; do\n>   echo $item\n> done\na\nb";
		for (const code of ["$ cat <<EOF\n> x\n> EOF\nx", loop, "$ ls \\\n> | while read x; do\n> echo $x\n> done", "$ x\n>"]) {
			assert.deepEqual(run(fenced("console", code)), [], code);
			assert.deepEqual(run(`> ${fenced("bash", code).replaceAll("\n", "\n> ")}`), [], code);
		}
		assert.deepEqual(run(fenced("console", "$ npm test\n\n> pkg@1 test")), [["$ npm test\n\n> pkg@1 test", "npm test"]]);
	});

	it("are found after a comment's or an output's lines too, where a prompt shows them", () => {
		assert.deepEqual(run(fenced("bash", "# Test\n$ npm test\nok")), [["# Test\n$ npm test\nok", "npm test"]]);
		assert.deepEqual(run(fenced("console", "ok\n$ ls")), [["ok\n$ ls", "ls"]]);
	});
});

describe("blocks that show the same", () => {
	const shown = (markdown: string, texts: readonly string[]) => commandsShown(codeBlocksIn(markdown), texts).map((command) => command?.syntax);

	it("go by their own language each", () => {
		const markdown = [fenced("text", "ls"), `> ${fenced("bash", "ls").replaceAll("\n", "\n> ")}`, fenced("fish", "ls"), "    ls", fenced("zsh", "x")].join("\n\n");
		assert.deepEqual(shown(markdown, ["ls\n", "ls", "ls", "ls", "x"]), [undefined, "posix", "fish", undefined, "zsh"]);
	});

	it("run nothing where the page draws more or fewer of them", () => {
		const markdown = [fenced("text", "ls"), fenced("bash", "ls"), fenced("bash", "x")].join("\n\n");
		assert.deepEqual(shown(markdown, ["ls", "x"]), [undefined, "posix"]);
		assert.deepEqual(shown(markdown, ["ls", "ls", "ls", "x"]), [undefined, undefined, undefined, "posix"]);
	});
});

describe("hidden characters", () => {
	it("are found: an escape, a carriage return, a reordering or a zero-width one; not a tab or an umlaut", () => {
		for (const text of ["a\u001b[201~b", "a\rb", "a\u202eb", "a\u200bb", "a\u0000"]) assert.ok(hidesSomething(text), JSON.stringify(text));
		assert.ok(!hidesSomething("für\tx\n| 語 ✓"));
	});
});
