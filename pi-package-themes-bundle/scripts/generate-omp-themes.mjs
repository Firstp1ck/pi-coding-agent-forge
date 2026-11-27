import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const check = process.argv.includes("--check");

// OMP's additional roles reuse the matching Pi semantic colors. Keep the Pi
// documents unchanged because its strict validator rejects OMP-only tokens.
const roles = {
  pythonMode: "warning",
  btwMode: "accent",
  statusLineBg: "userMessageBg",
  statusLineSep: "borderMuted",
  statusLineModel: "syntaxKeyword",
  statusLinePath: "accent",
  statusLineGitClean: "success",
  statusLineGitDirty: "warning",
  statusLineContext: "muted",
  statusLineSpend: "dim",
  statusLineStaged: "toolDiffAdded",
  statusLineDirty: "warning",
  statusLineUntracked: "accent",
  statusLineOutput: "syntaxNumber",
  statusLineCost: "syntaxNumber",
  statusLineSubagents: "accent",
};

if (!check) await mkdir(new URL("omp-themes/", root), { recursive: true });
const files = (await readdir(new URL("themes/", root))).filter((file) => file.endsWith(".json")).sort();
for (const file of files) {
  const theme = JSON.parse(await readFile(new URL(`themes/${file}`, root), "utf8"));
  const omp = {
    ...theme,
    // OMP's built-ins win name collisions; the prefix keeps our palettes selectable.
    name: `firstpick-${theme.name}`,
    colors: { ...theme.colors },
    terminal: {
      background: theme.export.pageBg,
      foreground: theme.colors.userMessageText,
      chrome: theme.colors.userMessageBg,
      widget: theme.colors.selectedBg,
    },
  };
  // OMP 19.2.1 publishes its validator as TypeScript, not a JSON-schema URL.
  delete omp.$schema;
  for (const [key, source] of Object.entries(roles)) omp.colors[key] = theme.colors[source];
  const output = `${JSON.stringify(omp, null, 2)}\n`;
  const destination = new URL(`omp-themes/${omp.name}.json`, root);
  if (check) {
    if (await readFile(destination, "utf8") !== output) throw new Error(`Regenerate ${destination.pathname}`);
  } else {
    await writeFile(destination, output);
  }
}
const generated = (await readdir(new URL("omp-themes/", root))).filter((file) => file.endsWith(".json")).sort();
if (JSON.stringify(generated) !== JSON.stringify(files.map((file) => `firstpick-${file}`))) {
  throw new Error("OMP theme directory must contain exactly one generated palette per Pi theme");
}
console.log(`${check ? "Checked" : "Generated"} ${files.length} OMP palettes`);
