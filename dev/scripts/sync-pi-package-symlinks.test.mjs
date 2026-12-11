import assert from "node:assert/strict";
import { chmod, mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "../..");
const script = path.join(scriptDir, "sync-pi-package-symlinks.sh");
const webuiLib = path.join(repoRoot, "pi-package-webui", "lib");
const work = await mkdtemp(path.join(tmpdir(), "pi-sync-symlinks-"));
const extensions = path.join(work, "extensions");
const fakeBin = path.join(work, "bin");
const fakePiPackage = path.join(work, "pi-package");
const fakePiCli = path.join(fakePiPackage, "dist", "bundle", "cli.js");
const skills = path.join(work, "skills");
const activeSkill = path.join(repoRoot, "pi-skill-architecture-review", "skills", "architecture-review");
const deprecatedSkill = path.join(repoRoot, "pi-skill-design-patterns", "skills", "design-patterns");

try {
  await mkdir(extensions, { recursive: true });
  await mkdir(skills, { recursive: true });
  await symlink(deprecatedSkill, path.join(skills, "design-patterns"));
  await mkdir(fakeBin, { recursive: true });
  await mkdir(path.dirname(fakePiCli), { recursive: true });
  await mkdir(path.join(fakePiPackage, "dist", "core"), { recursive: true });
  await symlink(webuiLib, path.join(extensions, "lib"));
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
      extensions: [{ enabled: true, path: ${JSON.stringify(path.join(repoRoot, "pi-package-webui", "session-summary.ts"))} }],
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
    cwd: repoRoot,
    env: {
      ...process.env,
      PATH: `${fakeBin}:${process.env.PATH ?? ""}`,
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
  assert.match(result.stdout, new RegExp(`OK\\s+${escapeRegex(path.join(extensions, "lib"))} -> ${escapeRegex(webuiLib)}`));
  assert.doesNotMatch(result.stdout, new RegExp(`RM\\s+${escapeRegex(path.join(extensions, "lib"))}`));
  assert.match(result.stdout, new RegExp(`LINK\\s+${escapeRegex(path.join(skills, "architecture-review"))} -> `));
  assert.match(result.stdout, /SKIP\s+deprecated skill design-patterns /);
  assert.doesNotMatch(result.stdout, new RegExp(`(LINK|OK)\\s+${escapeRegex(path.join(skills, "design-patterns"))}`));
  assert.match(result.stdout, new RegExp(`RM\\s+${escapeRegex(path.join(skills, "design-patterns"))} \\(stale skill`));
  assert.match(result.stdout, /Ext deps:\s+total=1 ok=1 linked=0 relinked=0 renamed=0 skipped=0/);
  console.log("sync Pi package symlink tests passed");
} finally {
  await rm(work, { recursive: true, force: true });
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
