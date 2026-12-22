import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

// Invented account names that fixtures and examples may use in home paths.
const PLACEHOLDER_USERS = new Set([
  "agent", "alice", "app", "bob", "current", "defaultuser", "dev", "drive", "example", "me", "private", "private-user",
  "someone", "state", "synthetic-fixture", "test", "user", "x", "you",
  "cache", "config", "data",
]);
// Slashes may be escaped, as they are inside regular expressions and JSON.
const HOME_PATH = /(?:\\?\/home\\?\/|\\?\/Users\\?\/|[A-Za-z]:\\+Users\\+)([A-Za-z0-9_][A-Za-z0-9_.-]*)/g;
const PRIVATE_LOCATIONS = [
  { name: "personal mount", pattern: /\\?\/run\\?\/media\\?\/\w+|\\?\/mnt\\?\/(?!(?:data|backup|usb|c)\b)\w+/g },
  { name: "private dotfiles path", pattern: /~\/\.dotfiles\b/g },
  { name: "agent thread link", pattern: /t3-thread:\/{0,2}\w+/g },
  { name: "agent task ID", pattern: /delegated-task:command(?:%3A|:)\w+/g },
  { name: "agent thread or session ID", pattern: /\b(?:thread|session)\s+\(?`?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi },
  { name: "tailnet host", pattern: /\b(?!device\.example\.|host\.example\.)[a-z0-9-]+\.[a-z0-9-]+\.ts\.net\b/g },
];
// These files hold patterns that detect such references, so only values of this machine are checked in them.
const GUARDS = new Set([
  "dev/scripts/personal-references.test.mjs",
  "pi-package-learnings/scripts/check-skills.mjs",
  "pi-package-prompts-code-workflows/scripts/sync-skill-aliases.mjs",
  "pi-skill-performance-boost/skills/performance-boost/tests/test_skill_contract.py",
]);

function findReferences(text, machine = {}, locations = PRIVATE_LOCATIONS) {
  const found = [];
  if (locations.length) {
    for (const match of text.matchAll(HOME_PATH)) {
      if (!PLACEHOLDER_USERS.has(match[1].toLowerCase().replace(/[.-]+$/, ""))) found.push(`home path ${match[0]}`);
    }
  }
  for (const { name, pattern } of locations) {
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

const BINARY = /\.(?:docx|gif|ico|jpe?g|mp3|mp4|ogg|pdf|png|ttf|wav|webm|webp|woff2?|xlsm|xlsx|zip)$/i;

// Reads the files itself, because "git grep" skips source files that contain a NUL byte.
function trackedText() {
  const result = spawnSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 1024 ** 3, timeout: 60_000 });
  assert.equal(result.status, 0, result.stderr || String(result.error));
  return result.stdout.split("\0").filter(file => file && !BINARY.test(file)).flatMap(file => {
    let content;
    try {
      content = readFileSync(path.join(root, file), "utf8");
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "EISDIR") return [];
      throw error;
    }
    return content.split("\n").map((text, index) => ({ file, number: index + 1, text }));
  });
}

test("the check recognises personal references and accepts placeholders", () => {
  for (const text of [
    "/home/realname/project", "/Users/realname", "C:\\Users\\realname", "C:\\\\Users\\\\realname", "/run/media/realname",
    "/mnt/bigdisk/x", "~/.dotfiles/x", "[title](t3-thread://abc)", "laptop.tail1234.ts.net",
    "\\/home\\/realname\\/", "\\/mnt\\/bigdisk", "C:/Users/realname", "delegated-task:command%3Amcp%3Aabc",
    "took over from thread `01234567-89ab-4cde-8f01-23456789abcd`",
  ]) assert.equal(findReferences(text).length, 1, text);
  assert.equal(findReferences("ssh workstation-7", { "host name": "workstation-7" }).length, 1);
  for (const text of ["/home/user/x", "/Users/Me/x", "C:\\Users\\you", "/home/<name>", "/home/$USER", "~/.config/x", "/mnt/data/x", "/mnt/backup", "/home/bob", "host.example.ts.net"]) {
    assert.deepEqual(findReferences(text), [], text);
  }
});

test("tracked files contain no personal references", () => {
  const machine = machineValues();
  const lines = trackedText();
  assert.ok(lines.length > 10_000, "the search returned too few lines to be trusted");
  const problems = lines.flatMap(({ file, number, text }) =>
    findReferences(text, file === "CODE_OF_CONDUCT.md" ? { ...machine, "Git email address": null } : machine, GUARDS.has(file) ? [] : undefined)
      .map(problem => `${file}:${number}: ${problem}`));
  assert.deepEqual(problems, []);
});
