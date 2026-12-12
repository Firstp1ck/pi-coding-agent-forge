import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));

async function filesUnder(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const groups = await Promise.all(entries.map(async (entry) => {
    const target = path.join(directory, entry.name);
    return entry.isDirectory() ? filesUnder(target) : [target];
  }));
  return groups.flat();
}

test("the Pi manifest resolves a discoverable skill with matching identity", async () => {
  assert.equal(manifest.name, "@firstpick/pi-skill-review-extended");
  const discovered = [];
  for (const entry of manifest.pi.skills) {
    const directory = path.resolve(root, entry);
    for (const folder of await readdir(directory, { withFileTypes: true })) {
      if (!folder.isDirectory()) continue;
      const source = await readFile(path.join(directory, folder.name, "SKILL.md"), "utf8");
      const header = source.match(/^---\n([\s\S]*?)\n---\n/);
      assert(header, `${folder.name}: missing frontmatter`);
      const name = header[1].match(/^name: (.+)$/m)?.[1];
      const description = header[1].match(/^description: (.+)$/m)?.[1];
      assert.equal(name, folder.name);
      assert(description && description.length <= 1024);
      discovered.push(name);
    }
  }
  assert.deepEqual(discovered, ["review-extended"]);
});

test("Markdown references resolve inside the portable package", async () => {
  for (const file of (await filesUnder(root)).filter((file) => file.endsWith(".md"))) {
    const source = await readFile(file, "utf8");
    const fences = source.split("\n").filter((line) => /^```/.test(line));
    assert.equal(fences.length % 2, 0, `${file}: unbalanced fence`);
    for (const match of source.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
      const target = match[1].split("#")[0];
      if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
      assert(!path.isAbsolute(target), `${file}: nonportable absolute link`);
      const resolved = path.resolve(path.dirname(file), target);
      assert(resolved.startsWith(`${root}${path.sep}`), `${file}: reference escapes package`);
      assert((await stat(resolved)).isFile(), `${file}: missing reference ${target}`);
    }
  }
});

test("published resource paths exist and runtime dependencies remain empty", async () => {
  for (const entry of manifest.files) {
    if (!entry.startsWith("!")) await stat(path.join(root, entry));
  }
  for (const key of ["dependencies", "optionalDependencies", "peerDependencies"]) {
    assert.equal(Object.keys(manifest[key] ?? {}).length, 0, key);
  }
});
