import { readFile, writeFile } from "node:fs/promises";

// Canonical template -> generated alias. Aliases let users reach a template when an installed
// extension registers the same short command name, because Pi runs extension commands first.
const ALIASES = {
  "pr.md": "git-pr-prompt.md",
  "git-branch-name.md": "git-branch-name-prompt.md",
  "git-staged-msg.md": "git-staged-msg-prompt.md",
};
const root = new URL("../", import.meta.url);
const args = process.argv.slice(2);
if (args.length > 1 || args.some((arg) => arg !== "--check")) {
  throw new Error("Usage: node scripts/sync-prompt-aliases.mjs [--check]");
}

const manifest = JSON.parse(await readFile(new URL("package.json", root), "utf8"));
const prompts = manifest.pi?.prompts ?? [];
const problems = [];
for (const [canonical, alias] of Object.entries(ALIASES)) {
  const source = await readFile(new URL(`commands/${canonical}`, root));
  if (args.includes("--check")) {
    const generated = await readFile(new URL(`commands/${alias}`, root)).catch(() => null);
    if (!generated?.equals(source)) problems.push(`commands/${alias} differs from commands/${canonical}`);
  } else {
    await writeFile(new URL(`commands/${alias}`, root), source);
    console.log(`Generated commands/${alias} from commands/${canonical}.`);
  }
  if (!prompts.includes("./commands") && !prompts.includes(`./commands/${alias}`)) {
    problems.push(`package.json pi.prompts does not expose ./commands/${alias}`);
  }
}
if (problems.length) {
  throw new Error(`${problems.join("\n")}\nRun npm run sync:aliases and list every alias in pi.prompts.`);
}
if (args.includes("--check")) console.log(`${Object.keys(ALIASES).length} prompt aliases match their canonical templates.`);
