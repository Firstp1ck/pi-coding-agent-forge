import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const installer = fileURLToPath(new URL("../scripts/install-omp-themes.mjs", import.meta.url));

test("OMP installer requires a destination and accepts --help", () => {
  assert.equal(spawnSync(process.execPath, [installer]).status, 1);
  assert.equal(spawnSync(process.execPath, [installer, "--unknown"]).status, 1);
  assert.match(execFileSync(process.execPath, [installer, "--help"], { encoding: "utf8" }), /Usage:/);
});

test("OMP installer copies the complete catalog and is idempotent", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "themes-install-"));
  try {
    const first = JSON.parse(execFileSync(process.execPath, [installer, directory], { encoding: "utf8" }));
    assert.equal(first.installed, 16);
    assert.equal((await readdir(directory)).length, 16);
    for (const name of first.themes) {
      assert.equal(JSON.parse(await readFile(path.join(directory, `${name}.json`))).name, name);
    }
    const second = JSON.parse(execFileSync(process.execPath, [installer, directory], { encoding: "utf8" }));
    assert.equal(second.installed, 0);
    assert.deepEqual(second.themes, first.themes);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("OMP installer refuses conflicts before installing any theme", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "themes-conflict-"));
  const conflict = path.join(directory, "firstpick-tokyo-night.json");
  try {
    await writeFile(conflict, "user palette");
    const result = spawnSync(process.execPath, [installer, directory], { encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Refusing to replace/);
    assert.equal(await readFile(conflict, "utf8"), "user palette");
    assert.deepEqual(await readdir(directory), ["firstpick-tokyo-night.json"]);
    await rm(conflict);
    await symlink(path.join(directory, "missing.json"), conflict);
    assert.equal(spawnSync(process.execPath, [installer, directory]).status, 1);
    assert.deepEqual(await readdir(directory), ["firstpick-tokyo-night.json"]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
