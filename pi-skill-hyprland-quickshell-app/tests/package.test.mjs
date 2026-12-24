import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "..");
const read = (file) => readFileSync(path.join(root, file), "utf8");
const manifest = JSON.parse(read("package.json"));
const own = "hyprland-quickshell-app";
const companions = ["desktop-visual-design", "frontend-design", "performance-boost", "project-readme", "review-extended"];

test("Pi loads this skill and every bundled companion from its manifest paths", () => {
  const found = [];
  for (const entry of manifest.pi.skills) {
    const directory = path.join(root, entry);
    assert(existsSync(directory), `${entry} is missing. Run npm install in this package first.`);
    for (const name of readdirSync(directory)) {
      const header = readFileSync(path.join(directory, name, "SKILL.md"), "utf8").match(/^---\n([\s\S]*?)\n---\n/)?.[1];
      assert.equal(header?.match(/^name: (.+)$/m)?.[1], name);
      const description = header.match(/^description: (.+)$/m)?.[1];
      assert(description && description.length <= 1024, `${name}: description`);
      found.push(name);
    }
  }
  assert.deepEqual(found.sort(), [own, ...companions].sort());
});

test("every dependency is bundled, because Pi does not load skills from plain dependencies", () => {
  const packages = companions.map((name) => `@firstpick/pi-skill-${name}`);
  assert.deepEqual(Object.keys(manifest.dependencies).sort(), packages);
  assert.deepEqual([...manifest.bundledDependencies].sort(), packages);
});

test("the skill names every companion it depends on", () => {
  const skill = read(`skills/${own}/SKILL.md`);
  for (const name of [...companions, "council"]) assert(skill.includes(name), name);
});

test("published files exist and their relative links resolve inside the package", () => {
  const files = manifest.files.filter((entry) => !entry.startsWith("!"));
  const pages = [];
  for (const entry of files) {
    const target = path.join(root, entry);
    if (statSync(target).isFile()) {
      if (entry.endsWith(".md")) pages.push(entry);
      continue;
    }
    for (const file of readdirSync(target, { recursive: true })) {
      if (file.endsWith(".md")) pages.push(path.join(entry, file));
    }
  }
  assert(pages.includes("README.md") && pages.includes("TECHNICAL.md") && pages.includes("DEVELOPMENT.md"));
  for (const page of pages) {
    const text = read(page);
    assert.equal(text.split("\n").filter((line) => line.trimStart().startsWith("```")).length % 2, 0, `${page}: unbalanced fence`);
    for (const [, link] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = link.split("#")[0];
      if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
      const resolved = path.resolve(root, path.dirname(page), target);
      assert(resolved.startsWith(root + path.sep), `${page}: ${link} leaves the package`);
      assert(existsSync(resolved), `${page}: ${link} does not exist`);
    }
  }
});
