// Which blocks of an answer can be run, and what of them.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { blockKey, commandsIn } from "../src/commands.ts";
import { hidesSomething } from "../src/terminal.ts";

const run = (markdown: string) => [...commandsIn(markdown)].map(([shown, { text }]) => [shown, text]);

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
		assert.deepEqual([...commandsIn("```fish\nset x 1\n```\n```zsh\nprint x\n```\n```bash\nx=1\n```").values()].map(({ syntax }) => syntax), ["fish", "zsh", "posix"]);
	});
});

describe("hidden characters", () => {
	it("are found: an escape, a carriage return, a reordering or a zero-width one; not a tab or an umlaut", () => {
		for (const text of ["a\u001b[201~b", "a\rb", "a\u202eb", "a\u200bb", "a\u0000"]) assert.ok(hidesSomething(text), JSON.stringify(text));
		assert.ok(!hidesSomething("für\tx\n| 語 ✓"));
	});

	it("make no difference to finding a block at its end", () => assert.equal(blockKey("ls\n\n"), "ls"));
});
