import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../skills/wiki-tools/scripts/check_cited_paths.py", import.meta.url));
const root = fs.mkdtempSync(path.join(os.tmpdir(), "cited-paths-"));
after(() => fs.rmSync(root, { recursive: true, force: true }));
fs.mkdirSync(path.join(root, "core/rules"), { recursive: true });
fs.writeFileSync(path.join(root, "core/rules/window-rules.md"), "# Window Rules\n");
const run = (text, ...flags) => {
  const file = path.join(root, "SKILL.md");
  fs.writeFileSync(file, text);
  const result = spawnSync("python3", ["-B", script, file, ...flags], { encoding: "utf8" });
  return { status: result.status, out: result.stdout ? JSON.parse(result.stdout) : undefined };
};

test("existing absolute and relative citations pass", () => {
  const text = `See \`core/rules/\` and \`core/rules/window-rules.md\`.\nSource: ${root}/core/rules/window-rules.md - Window Rules\n`;
  assert.deepEqual(run(text, "--base", root), { status: 0, out: { checked: 3, missing: [] } });
});

test("a page that moved is reported", () => {
  const { status, out } = run(`- ${root}/Basics/Window-Rules.md - Window Rules\n| Rules | \`Basics/Rules.md\` |\n`, "--base", root);
  assert.equal(status, 1);
  assert.deepEqual(out.missing.map(entry => entry.path), [`${root}/Basics/Window-Rules.md`, "Basics/Rules.md"]);
});

test("URLs, placeholders and system directories are ignored, and an empty check is not a pass", () => {
  const { status, out } = run("https://example.com/docs/a.md {{docsPath}}/Path/To/Page.md /docs/<name>.md `/boot/none/`\n");
  assert.equal(out.checked, 0);
  assert.equal(status, 1);
});

test("a missing file or base is a usage error", () => {
  assert.equal(spawnSync("python3", ["-B", script, path.join(root, "none.md")]).status, 2);
  assert.equal(run("x", "--base", path.join(root, "none")).status, 2);
});
