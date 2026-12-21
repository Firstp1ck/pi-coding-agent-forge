import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (name) => readFile(join(root, "skills", name, "SKILL.md"), "utf8");

const rootCommand = 'REPO_ROOT="$(git rev-parse --show-toplevel)"';
const diffCommand = 'git -C "$REPO_ROOT" diff --cached';

for (const [name, files] of Object.entries({
  "git-staged-msg": ["staged-commit-short.txt", "staged-commit-long.txt"],
  "git-branch-name": ["staged-branch-name.txt"],
})) {
  const skill = await read(name);
  assert.ok(skill.includes(rootCommand), `${name} should resolve the Git repository root explicitly`);
  assert.ok(skill.includes(diffCommand), `${name} should inspect staged changes from the resolved repository root`);
  assert.ok(skill.indexOf(rootCommand) < skill.indexOf(diffCommand), `${name} should resolve the root before reading the diff`);
  for (const file of files) {
    assert.ok(skill.includes(`$REPO_ROOT/dev/COMMIT/${file}`), `${name} should root ${file} under dev/COMMIT`);
  }
}

// Git joins the bullets into the subject when the blank line after the first line is missing.
assert.match(await read("git-staged-msg"), /<summary>\n\n- <type>: <change 1>/, "the long message needs a blank line after the subject");

// Guided Git Workflow and the Web UI look for one percent-encoded file name per branch.
for (const name of ["pr", "pr-update", "pr-review-branch", "pr-review-implement"]) {
  assert.match(await read(name), /%2F/, `${name} should encode slashes in the branch file name`);
}

console.log("git-staged-msg.test.mjs passed");
