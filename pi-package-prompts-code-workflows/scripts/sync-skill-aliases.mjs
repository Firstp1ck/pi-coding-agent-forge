import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";

// Canonical skill -> generated alias. Aliases keep the names that older releases used to avoid
// same-named host or extension commands. They are deprecated: each alias is the canonical skill with
// its name changed and its description prefixed, so hosts that list it point users to the canonical name.
const ALIASES = { review: "code-review-prompt", recommended: "recomended" };
// Every skill here is a user-started workflow. Hosts must not load one merely because a task resembles it.
const CODEX_POLICY = "# Codex: run only when the user names this skill, like the other hosts' disable-model-invocation.\npolicy:\n  allow_implicit_invocation: false\n";
// Prompt-template placeholders are not expanded by skill hosts, so a leftover one reaches the model verbatim.
const PLACEHOLDER = /\$(?:ARGUMENTS|@|\d)|\$\{(?:\d|@|ARGUMENTS)/;
// Published skills are generic; a maintainer's model defaults and local paths belong in host guidance.
const PERSONAL_SETUP = /~\/\.dotfiles|\/(?:home|Users)\/\w+|Gemini 4 Neon|model-notes\//;
const root = new URL("../", import.meta.url);
const args = process.argv.slice(2);
if (args.length > 1 || args.some((arg) => arg !== "--check")) {
  throw new Error("Usage: node scripts/sync-skill-aliases.mjs [--check]");
}
const check = args.includes("--check");
const skillFile = (name, file = "SKILL.md") => new URL(`skills/${name}/${file}`, root);
const problems = [];

function deprecatedDescription(value, canonical) {
  const prefix = `Deprecated alias of ${canonical}; use ${canonical}. `;
  return value.startsWith('"') ? `"${prefix}${value.slice(1)}` : JSON.stringify(prefix + value);
}

for (const [canonical, alias] of Object.entries(ALIASES)) {
  const source = await readFile(skillFile(canonical), "utf8");
  const renamed = source.replace(new RegExp(`^name: ${canonical}$`, "m"), `name: ${alias}`);
  if (renamed === source) problems.push(`skills/${canonical}/SKILL.md has no "name: ${canonical}" line`);
  const expected = renamed.replace(/^description: (.+)$/m, (_line, value) => `description: ${deprecatedDescription(value, canonical)}`);
  if (expected === renamed) problems.push(`skills/${canonical}/SKILL.md has no "description:" line`);
  if (check) {
    const generated = await readFile(skillFile(alias), "utf8").catch(() => null);
    if (generated !== expected) problems.push(`skills/${alias}/SKILL.md differs from skills/${canonical}/SKILL.md`);
  } else {
    await mkdir(new URL(`skills/${alias}/agents/`, root), { recursive: true });
    await writeFile(skillFile(alias), expected);
    await writeFile(skillFile(alias, "agents/openai.yaml"), CODEX_POLICY);
    console.log(`Generated skills/${alias} from skills/${canonical}.`);
  }
}

const manifest = JSON.parse(await readFile(new URL("package.json", root), "utf8"));
if (JSON.stringify(manifest.pi) !== JSON.stringify({ skills: ["./skills"] })) problems.push('package.json pi must be {"skills":["./skills"]}');
if (!manifest.files?.includes("skills")) problems.push("package.json files must include skills");

const names = (await readdir(new URL("skills/", root), { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
for (const name of names) {
  const text = await readFile(skillFile(name), "utf8").catch(() => "");
  const frontmatter = text.match(/^---\n([\s\S]*?)\n---\n/)?.[1];
  if (!frontmatter) {
    problems.push(`skills/${name}/SKILL.md is missing or has no frontmatter`);
    continue;
  }
  if (!new RegExp(`^name: ${name}$`, "m").test(frontmatter)) problems.push(`skills/${name}/SKILL.md name must be ${name}`);
  if (!/^description: \S/m.test(frontmatter)) problems.push(`skills/${name}/SKILL.md needs a description`);
  if (!/^disable-model-invocation: true$/m.test(frontmatter)) problems.push(`skills/${name}/SKILL.md must set disable-model-invocation: true`);
  const leftover = text.match(PLACEHOLDER);
  if (leftover) problems.push(`skills/${name}/SKILL.md contains prompt placeholder ${leftover[0]}`);
  const personal = text.match(PERSONAL_SETUP);
  if (personal) problems.push(`skills/${name}/SKILL.md contains personal host setup ${personal[0]}`);
  const policy = await readFile(skillFile(name, "agents/openai.yaml"), "utf8").catch(() => null);
  if (policy !== CODEX_POLICY) problems.push(`skills/${name}/agents/openai.yaml must disable implicit Codex invocation`);
}
if (problems.length) {
  throw new Error(`${problems.join("\n")}\nRun npm run sync:aliases for alias drift; fix canonical skills by hand.`);
}
if (check) console.log(`${names.length} skills valid; ${Object.keys(ALIASES).length} aliases match their canonical skills.`);
