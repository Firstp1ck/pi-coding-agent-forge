import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
for (const name of ["ret-LEARNINGS.md", "sum-LEARNINGS.md"]) {
  const canonical = new URL(`../prompts/${name}`, import.meta.url);
  const native = new URL(`../commands/${name}`, import.meta.url);
  assert.deepEqual(readFileSync(native), readFileSync(canonical), `OMP command differs from ${fileURLToPath(canonical)}`);
}
console.log("Both native OMP commands match the canonical Pi prompt bytes.");
