import { readFile } from "node:fs/promises";

// The retrieval and summary workflows are user-started; the `learnings` skill stays model-invocable.
const USER_SKILLS = ["ret-learnings", "sum-learnings"];
const CODEX_POLICY = "# Codex: run only when the user names this skill, like the other hosts' disable-model-invocation.\npolicy:\n  allow_implicit_invocation: false\n";
// Prompt-template placeholders are not expanded by skill hosts, so a leftover one reaches the model verbatim.
const PLACEHOLDER = /\$(?:ARGUMENTS|@|\d)|\$\{(?:\d|@|ARGUMENTS)/;
const root = new URL("../", import.meta.url);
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
if (problems.length) throw new Error(problems.join("\n"));
console.log(`${USER_SKILLS.length} user-started skills valid.`);
