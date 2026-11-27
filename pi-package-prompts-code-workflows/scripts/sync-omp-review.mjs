import { readFile, writeFile } from "node:fs/promises";

const canonical = new URL("../commands/review.md", import.meta.url);
const alias = new URL("../commands/firstpick-review.md", import.meta.url);
const args = process.argv.slice(2);
if (args.length > 1 || args.some((arg) => arg !== "--check")) {
  throw new Error("Usage: node scripts/sync-omp-review.mjs [--check]");
}

const source = await readFile(canonical);
if (args.includes("--check")) {
  const generated = await readFile(alias);
  if (!source.equals(generated)) {
    throw new Error("OMP review alias differs from commands/review.md. Run npm run sync:omp.");
  }
  console.log("OMP review alias matches the canonical Pi template.");
} else {
  await writeFile(alias, source);
  console.log("Generated commands/firstpick-review.md from commands/review.md.");
}
