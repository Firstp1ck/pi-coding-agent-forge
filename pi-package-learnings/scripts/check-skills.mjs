import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The retrieval and summary workflows are user-started; the `learnings` skill stays model-invocable.
const USER_SKILLS = ["ret-learnings", "sum-learnings"];
const CODEX_POLICY = "# Codex: run only when the user names this skill, like the other hosts' disable-model-invocation.\npolicy:\n  allow_implicit_invocation: false\n";
// Prompt-template placeholders are not expanded by skill hosts, so a leftover one reaches the model verbatim.
const PLACEHOLDER = /\$(?:ARGUMENTS|@|\d)|\$\{(?:\d|@|ARGUMENTS)/;
const root = new URL("../", import.meta.url);
// Shipped files must not carry the maintainer's disk layout, name or dotfiles; the license keeps its copyright line.
const PERSONAL_SETUP = /SSD_NVME|\bFirstpick\b|~\/\.dotfiles|\/home\/firstpick\b/;
const SELF = "scripts/check-skills.mjs";
const problems = [];

const manifest = JSON.parse(await readFile(new URL("package.json", root), "utf8"));
for (const host of ["pi", "omp"]) {
  if (JSON.stringify(manifest[host]?.skills) !== '["./skills"]') problems.push(`package.json ${host}.skills must be ["./skills"]`);
  for (const key of ["prompts", "commands"]) if (manifest[host]?.[key]) problems.push(`package.json ${host}.${key} must be removed`);
}
for (const name of USER_SKILLS) {
  const text = await readFile(new URL(`skills/${name}/SKILL.md`, root), "utf8").catch(() => "");
  const frontmatter = text.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? "";
  if (!new RegExp(`^name: ${name}$`, "m").test(frontmatter)) problems.push(`skills/${name}/SKILL.md name must be ${name}`);
  if (!/^description: \S/m.test(frontmatter)) problems.push(`skills/${name}/SKILL.md needs a description`);
  if (!/^disable-model-invocation: true$/m.test(frontmatter)) problems.push(`skills/${name}/SKILL.md must set disable-model-invocation: true`);
  const leftover = text.match(PLACEHOLDER);
  if (leftover) problems.push(`skills/${name}/SKILL.md contains prompt placeholder ${leftover[0]}`);
  const policy = await readFile(new URL(`skills/${name}/agents/openai.yaml`, root), "utf8").catch(() => null);
  if (policy !== CODEX_POLICY) problems.push(`skills/${name}/agents/openai.yaml must disable implicit Codex invocation`);
}
async function shippedFiles() {
  const out = [];
  for (const entry of manifest.files ?? []) {
    if (entry === "LICENSE" || entry.startsWith("!")) continue;
    const entries = await readdir(new URL(entry, root), { recursive: true, withFileTypes: true }).catch(() => null);
    if (!entries) { out.push(entry); continue; }
    for (const item of entries) if (item.isFile()) out.push(path.relative(fileURLToPath(root), path.join(item.parentPath, item.name)));
  }
  return out.filter((file) => file !== SELF && !file.includes("__pycache__"));
}
for (const file of await shippedFiles()) {
  const found = (await readFile(new URL(file, root), "utf8")).match(PERSONAL_SETUP);
  if (found) problems.push(`${file} contains personal host setup ${found[0]}`);
}
if (problems.length) throw new Error(problems.join("\n"));
console.log(`${USER_SKILLS.length} user-started skills valid.`);
