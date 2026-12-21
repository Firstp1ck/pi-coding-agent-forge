import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { createProject, createUnit } from "../src/store.ts";

const SCRIPT = join(dirname(dirname(fileURLToPath(import.meta.url))), "skills/writer-workflow/scripts/check-project.mjs");
const run = (...args: string[]) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", timeout: 20_000 });

test("project check separates reserved units from text and finds stale checkpoint paths", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-writer-check-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const project = await createProject(cwd, { title: "Harbor" });
  await createUnit(cwd, project, "chapter", "Reserved");
  await writeFile(join(project.root, "chapters/chapter-0002.md"), "# Two\n\nShe knocked twice – and waited.\n");
  let result = run(project.root);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  let report = JSON.parse(result.stdout);
  assert.deepEqual(report.units.map((unit: { state: string; words: number }) => [unit.state, unit.words]), [["reserved", 0], ["has text", 5]]);

  const progress = join(project.root, "progress.md");
  await writeFile(progress, "Saved: `chapters/chapter-0002.md`, `chapters/chapter-0003.md`, `chapters/../../other.md`\n");
  const before = await readFile(progress, "utf8");
  result = run(project.root);
  assert.equal(result.status, 1);
  report = JSON.parse(result.stdout);
  assert.deepEqual(report.findings.map((finding: { kind: string }) => finding.kind), ["missing-file", "path-outside-project"]);
  assert.equal(await readFile(progress, "utf8"), before);
});

test("single files are counted, including text without spaces, and bad input is a usage error", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-writer-check-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const file = join(cwd, "scene.md");
  await writeFile(file, "彼女は手紙を読んだ。\n");
  assert.ok(JSON.parse(run(file).stdout).words > 3);
  assert.equal(run(join(cwd, "missing")).status, 2);
  assert.equal(run().status, 2);
  assert.equal(run(cwd).status, 2);
  assert.equal(run("--help").status, 0);
});
