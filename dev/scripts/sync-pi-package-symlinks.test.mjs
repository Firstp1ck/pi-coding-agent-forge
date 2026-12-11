import assert from "node:assert/strict";
import { chmod, mkdtemp, mkdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(scriptDir, "sync-pi-package-symlinks.sh");
// The script's stale-link cleanup compares link targets against the package
// root as given, so the fixture root must already be a canonical path.
const work = await realpath(await mkdtemp(path.join(tmpdir(), "pi-sync-symlinks-")));
// A self-contained package root keeps this test independent of which real
// packages still import companion directories or still ship deprecated skills.
const fixtureRoot = path.join(work, "packages");
const extensionPackage = path.join(fixtureRoot, "pi-fixture-extension");
const extensionFile = path.join(extensionPackage, "session-summary.ts");
const extensionLib = path.join(extensionPackage, "lib");
const activeSkill = path.join(fixtureRoot, "pi-skill-fixture-active", "skills", "active-skill");
const deprecatedSkill = path.join(fixtureRoot, "pi-skill-fixture-retired", "skills", "retired-skill");
const extensions = path.join(work, "extensions");
const skills = path.join(work, "skills");
const fakeBin = path.join(work, "bin");
const fakePiPackage = path.join(work, "pi-package");
const fakePiCli = path.join(fakePiPackage, "dist", "bundle", "cli.js");

try {
  await writeFixturePackage(extensionPackage, "@fixture/pi-fixture-extension");
  await mkdir(extensionLib, { recursive: true });
  await writeFile(path.join(extensionLib, "summary.ts"), "export const summary = 1;\n");
  await writeFile(extensionFile, 'import { summary } from "./lib/summary.ts";\nexport default () => summary;\n');

  await writeFixturePackage(path.dirname(path.dirname(activeSkill)), "@fixture/pi-skill-fixture-active");
  await mkdir(activeSkill, { recursive: true });
  await writeFile(
    path.join(activeSkill, "SKILL.md"),
    '---\nname: active-skill\ndescription: "Use for fixture checks."\n---\n',
  );
  await writeFixturePackage(path.dirname(path.dirname(deprecatedSkill)), "@fixture/pi-skill-fixture-retired");
  await mkdir(deprecatedSkill, { recursive: true });
  await writeFile(
    path.join(deprecatedSkill, "SKILL.md"),
    '---\nname: retired-skill\ndescription: "Deprecated: use active-skill. Old fixture checks."\n---\n',
  );

  await mkdir(extensions, { recursive: true });
  await symlink(extensionLib, path.join(extensions, "lib"));
  await mkdir(skills, { recursive: true });
  await symlink(deprecatedSkill, path.join(skills, "retired-skill"));

  await mkdir(fakeBin, { recursive: true });
  await mkdir(path.dirname(fakePiCli), { recursive: true });
  await mkdir(path.join(fakePiPackage, "dist", "core"), { recursive: true });
  await writeFile(path.join(fakePiPackage, "package.json"), JSON.stringify({ type: "module" }));
  await writeFile(fakePiCli, "#!/usr/bin/env node\n");
  await chmod(fakePiCli, 0o755);
  await symlink(fakePiCli, path.join(fakeBin, "pi"));
  await writeFile(path.join(fakePiPackage, "dist", "index.js"), 'import "missing-entrypoint-dependency";\n');
  await writeFile(
    path.join(fakePiPackage, "dist", "core", "settings-manager.js"),
    `export class SettingsManager {
  static create() { return new SettingsManager(); }
}
`,
  );
  await writeFile(
    path.join(fakePiPackage, "dist", "core", "package-manager.js"),
    `export class DefaultPackageManager {
  async resolveExtensionSources() {
    return {
      extensions: [{ enabled: true, path: ${JSON.stringify(extensionFile)} }],
      skills: [
        { enabled: true, path: ${JSON.stringify(path.join(activeSkill, "SKILL.md"))} },
        { enabled: true, path: ${JSON.stringify(path.join(deprecatedSkill, "SKILL.md"))} },
      ],
      prompts: [],
      themes: [],
    };
  }
}
`,
  );

  const result = spawnSync(script, ["--dry-run", "--color=never"], {
    cwd: fixtureRoot,
    env: {
      ...process.env,
      PATH: `${fakeBin}:${process.env.PATH ?? ""}`,
      PI_NPM_PACKAGES_ROOT: fixtureRoot,
      PI_EXT_DIR: extensions,
      PI_SKILL_DIR: skills,
      PI_THEME_DIR: path.join(work, "themes"),
      PI_PROMPT_DIR: path.join(work, "prompts"),
    },
    encoding: "utf8",
    timeout: 120_000,
    maxBuffer: 10 * 1024 * 1024,
  });

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, new RegExp(`OK\\s+${escapeRegex(path.join(extensions, "lib"))} -> ${escapeRegex(extensionLib)}`));
  assert.doesNotMatch(result.stdout, new RegExp(`RM\\s+${escapeRegex(path.join(extensions, "lib"))}`));
  assert.match(result.stdout, /Ext deps:\s+total=1 ok=1 linked=0 relinked=0 renamed=0 skipped=0/);
  assert.match(result.stdout, new RegExp(`LINK\\s+${escapeRegex(path.join(skills, "active-skill"))} -> `));
  assert.match(result.stdout, /SKIP\s+deprecated skill retired-skill /);
  assert.doesNotMatch(result.stdout, new RegExp(`(LINK|OK)\\s+${escapeRegex(path.join(skills, "retired-skill"))}`));
  assert.match(result.stdout, new RegExp(`RM\\s+${escapeRegex(path.join(skills, "retired-skill"))} \\(stale skill`));
  console.log("sync Pi package symlink tests passed");
} finally {
  await rm(work, { recursive: true, force: true });
}

async function writeFixturePackage(dir, name) {
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "package.json"), JSON.stringify({ name, version: "0.0.0", type: "module" }));
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
