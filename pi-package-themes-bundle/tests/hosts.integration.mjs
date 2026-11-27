import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

// Use the hosts' real, versioned validators rather than copying their schemas.
const pi = process.env.PI_AGENT_ROOT;
const omp = process.env.OMP_SOURCE_ROOT;
assert.ok(pi && omp, "Set PI_AGENT_ROOT to Pi 1.6.0 and OMP_SOURCE_ROOT to the OMP v19.2.1 checkout");
assert.equal(JSON.parse(await readFile(path.join(pi, "package.json"))).version, "1.6.0");
assert.equal(JSON.parse(await readFile(path.join(omp, "packages/coding-agent/package.json"))).version, "19.2.1");
const { validateThemeJson: validatePi } = await import(pathToFileURL(path.join(pi, "dist/modes/interactive/theme/theme-schema.js")));
const { validateThemeJson: validateOmp } = await import(pathToFileURL(path.join(omp, "packages/tui/src/theme/schema.ts")));
const root = new URL("../", import.meta.url);

test("all sixteen palettes pass both native host validators", async () => {
  const results = [];
  for (const file of (await readdir(new URL("themes/", root))).filter((file) => file.endsWith(".json")).sort()) {
    const original = JSON.parse(await readFile(new URL(`themes/${file}`, root)));
    const adapted = JSON.parse(await readFile(new URL(`omp-themes/firstpick-${file}`, root)));
    validatePi(file, original);
    validateOmp(file, adapted);
    // This is the original compatibility failure, verified against OMP itself.
    assert.throws(() => validateOmp(file, original), /Missing required color tokens/);
    for (const [key, value] of Object.entries(original.colors)) assert.equal(adapted.colors[key], value, `${file}:${key}`);
    assert.deepEqual(adapted.vars, original.vars, file);
    assert.deepEqual(adapted.export, original.export, file);
    assert.equal(adapted.name, `firstpick-${original.name}`);
    // Resolve every token at the file boundary, so a valid string cannot hide a broken variable.
    for (const value of [...Object.values(adapted.colors), ...Object.values(adapted.terminal)]) {
      assert.ok(value === "" || /^#[\da-f]{6}$/i.test(value) || /^#[\da-f]{6}$/i.test(adapted.vars[value]), `${file}:${value}`);
    }
    results.push({ theme: original.name, ompTheme: adapted.name, pi: "valid", omp: "valid", originalOmp: "rejected", piColorsPreserved: true });
  }
  assert.equal(results.length, 16);
  console.log(JSON.stringify({ piVersion: "1.6.0", ompVersion: "19.2.1", results }));
});
