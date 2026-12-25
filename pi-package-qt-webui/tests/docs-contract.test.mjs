import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const names = ["README.md", "TECHNICAL.md", "DEVELOPMENT.md"];
const documents = Object.fromEntries(await Promise.all(names.map(async (name) => [name, await readFile(path.join(root, name), "utf8")])));

test("relative Markdown links resolve", async () => {
  const linkPattern = /\[[^\]]+\]\(([^)]+)\)/g;
  for (const [name, source] of Object.entries(documents)) {
    for (const match of source.matchAll(linkPattern)) {
      const target = match[1].split("#", 1)[0];
      if (!target || /^(?:https?:|mailto:)/.test(target)) continue;
      await assert.doesNotReject(access(path.resolve(root, path.dirname(name), target)), `${name} link should resolve: ${target}`);
    }
  }
});
