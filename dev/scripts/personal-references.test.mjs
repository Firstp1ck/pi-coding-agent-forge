import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

// Invented account names that fixtures and examples may use in home paths.
const PLACEHOLDER_USERS = new Set([
  "agent", "alice", "app", "current", "defaultuser", "dev", "drive", "example", "me", "private", "private-user",
  "someone", "state", "synthetic-fixture", "test", "user", "x", "you",
  "cache", "config", "data",
]);
const HOME_PATH = /(?:\/home\/|\/Users\/|[A-Za-z]:\\+Users\\+)([A-Za-z0-9_][A-Za-z0-9_.-]*)/g;
const PRIVATE_LOCATIONS = [
  { name: "personal mount", pattern: /\/run\/media\/\w+|\/mnt\/(?!data\b|c\b)\w+/g },
  { name: "private dotfiles path", pattern: /~\/\.dotfiles\b/g },
  { name: "agent thread link", pattern: /t3-thread:\/{0,2}\w+/g },
  { name: "tailnet host", pattern: /\b(?!device\.example\.|host\.example\.)[a-z0-9-]+\.[a-z0-9-]+\.ts\.net\b/g },
];
// These files hold the patterns that detect such references.
const GUARDS = new Set([
  "dev/scripts/personal-references.test.mjs",
  "pi-package-learnings/scripts/check-skills.mjs",
  "pi-package-prompts-code-workflows/scripts/sync-skill-aliases.mjs",
  "pi-skill-performance-boost/skills/performance-boost/tests/test_skill_contract.py",
]);

function findReferences(text, machine = {}) {
  const found = [];
  for (const match of text.matchAll(HOME_PATH)) {
    if (!PLACEHOLDER_USERS.has(match[1].toLowerCase().replace(/[.-]+$/, ""))) found.push(`home path ${match[0]}`);
  }
  for (const { name, pattern } of PRIVATE_LOCATIONS) {
    for (const match of text.matchAll(pattern)) found.push(`${name} ${match[0]}`);
  }
  for (const [name, value] of Object.entries(machine)) {
    if (value && text.includes(value)) found.push(`${name} of this machine`);
  }
  return found;
}

// Values read from the machine that runs the check, so that none of them has to be written down here.
function machineValues() {
  const host = os.hostname().split(".")[0];
  const email = spawnSync("git", ["config", "user.email"], { cwd: root, encoding: "utf8" }).stdout?.trim();
  return { "host name": host.length > 5 && host !== "localhost" ? host : null, "Git email address": email || null };
}

function trackedText() {
  const result = spawnSync("git", ["grep", "-I", "--no-color", "-z", "-n", "-E", "."], {
    cwd: root, encoding: "utf8", maxBuffer: 1024 ** 3, timeout: 60_000,
  });
  assert.equal(result.status, 0, result.stderr || String(result.error));
  return result.stdout.split("\n").flatMap(line => {
    const [file, number, ...text] = line.split("\0");
    return number ? [{ file, number, text: text.join("\0") }] : [];
  });
}

test("the check recognises personal references and accepts placeholders", () => {
  for (const text of [
    "/home/realname/project", "/Users/realname", "C:\\Users\\realname", "C:\\\\Users\\\\realname", "/run/media/realname",
    "/mnt/bigdisk/x", "~/.dotfiles/x", "[title](t3-thread://abc)", "laptop.tail1234.ts.net",
  ]) assert.equal(findReferences(text).length, 1, text);
  assert.equal(findReferences("ssh workstation-7", { "host name": "workstation-7" }).length, 1);
  for (const text of ["/home/user/x", "/Users/Me/x", "C:\\Users\\you", "/home/<name>", "/home/$USER", "~/.config/x", "/mnt/data/x", "host.example.ts.net"]) {
    assert.deepEqual(findReferences(text), [], text);
  }
});

test("tracked files contain no personal references", () => {
  const machine = machineValues();
  const lines = trackedText();
  assert.ok(lines.length > 10_000, "the search returned too few lines to be trusted");
  const problems = lines.filter(({ file }) => !GUARDS.has(file)).flatMap(({ file, number, text }) =>
    findReferences(text, file === "CODE_OF_CONDUCT.md" ? { ...machine, "Git email address": null } : machine)
      .map(problem => `${file}:${number}: ${problem}`));
  assert.deepEqual(problems, []);
});
