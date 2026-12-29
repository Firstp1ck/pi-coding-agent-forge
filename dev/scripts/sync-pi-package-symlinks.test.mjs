import assert from "node:assert/strict";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "../..");
const script = path.join(scriptDir, "sync-pi-package-symlinks.sh");

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function runSync(args, envExtra = {}, scriptPath = script, cwd = repoRoot) {
  return spawnSync(scriptPath, args, {
    cwd,
    env: { ...process.env, ...envExtra },
    encoding: "utf8",
    timeout: 60_000,
    maxBuffer: 10 * 1024 * 1024,
  });
}

async function createFakePi(work, resolveImplSource, extraDeps = []) {
  const fakeBin = path.join(work, "bin");
  const fakeNodeModules = path.join(work, "fake-global-nm");
  const fakePiPackage = path.join(fakeNodeModules, "@earendil-works", "pi-coding-agent");
  const fakePiCli = path.join(fakePiPackage, "dist", "bundle", "cli.js");

  await mkdir(fakeBin, { recursive: true });
  await mkdir(path.dirname(fakePiCli), { recursive: true });
  await mkdir(path.join(fakePiPackage, "dist", "core"), { recursive: true });
  await writeFile(path.join(fakePiPackage, "package.json"), JSON.stringify({ name: "@earendil-works/pi-coding-agent", type: "module" }));
  await writeFile(fakePiCli, "#!/usr/bin/env node\n");
  await chmod(fakePiCli, 0o755);
  await symlink(fakePiCli, path.join(fakeBin, "pi"));
  // Fail loudly if the script ever imports dist/index.js directly.
  await writeFile(path.join(fakePiPackage, "dist", "index.js"), 'import "missing-entrypoint-dependency";\n');
  await writeFile(
    path.join(fakePiPackage, "dist", "core", "settings-manager.js"),
    `export class SettingsManager {\n  static create() { return new SettingsManager(); }\n}\n`,
  );
  await writeFile(
    path.join(fakePiPackage, "dist", "core", "package-manager.js"),
    resolveImplSource,
  );

  for (const depName of extraDeps) {
    const depDir = path.join(fakePiPackage, "node_modules", ...depName.split("/"));
    await mkdir(depDir, { recursive: true });
    await writeFile(path.join(depDir, "package.json"), JSON.stringify({ name: depName, main: "index.js" }));
    await writeFile(path.join(depDir, "index.js"), "module.exports = {};\n");
  }

  return { fakeBin, fakePiPackage };
}

// Test 1: Self-contained dry-run parity (deprecated skill filtering, companion dir preservation, non-index import).
{
  // The script's stale-link cleanup compares link targets against the package
  // root as given, so the fixture root must already be a canonical path.
  const work = await realpath(await mkdtemp(path.join(tmpdir(), "pi-sync-repo-")));
  const fixtureRoot = path.join(work, "packages");
  const extensionPackage = path.join(fixtureRoot, "pi-fixture-extension");
  const extensionFile = path.join(extensionPackage, "session-summary.ts");
  const extensionLib = path.join(extensionPackage, "lib");
  const activeSkill = path.join(fixtureRoot, "pi-skill-fixture-active", "skills", "active-skill");
  const deprecatedSkill = path.join(fixtureRoot, "pi-skill-fixture-retired", "skills", "retired-skill");
  const extensions = path.join(work, "extensions");
  const skills = path.join(work, "skills");
  const roamSkills = path.join(work, ".config", "pi", "skills");

  try {
    await mkdir(extensionLib, { recursive: true });
    await writeFile(path.join(extensionPackage, "package.json"), JSON.stringify({ name: "@fixture/pi-fixture-extension", version: "0.0.0", type: "module" }));
    await writeFile(path.join(extensionLib, "summary.ts"), "export const summary = 1;\n");
    await writeFile(extensionFile, 'import { summary } from "./lib/summary.ts";\nexport default () => summary;\n');

    await mkdir(activeSkill, { recursive: true });
    await writeFile(path.join(fixtureRoot, "pi-skill-fixture-active", "package.json"), JSON.stringify({ name: "@fixture/pi-skill-fixture-active", version: "0.0.0", type: "module" }));
    await writeFile(path.join(activeSkill, "SKILL.md"), '---\nname: active-skill\ndescription: "Use for fixture checks."\n---\n');

    await mkdir(deprecatedSkill, { recursive: true });
    await writeFile(path.join(fixtureRoot, "pi-skill-fixture-retired", "package.json"), JSON.stringify({ name: "@fixture/pi-skill-fixture-retired", version: "0.0.0", type: "module" }));
    await writeFile(path.join(deprecatedSkill, "SKILL.md"), '---\nname: retired-skill\ndescription: "Deprecated: use active-skill. Old fixture checks."\n---\n');

    await mkdir(extensions, { recursive: true });
    await mkdir(skills, { recursive: true });
    await symlink(extensionLib, path.join(extensions, "lib"));
    await symlink(deprecatedSkill, path.join(skills, "retired-skill"));

    const { fakeBin } = await createFakePi(
      work,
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

    const result = runSync(["--dry-run", "--color=never"], {
      PATH: `${fakeBin}:${process.env.PATH ?? ""}`,
      HOME: work,
      PI_NPM_PACKAGES_ROOT: fixtureRoot,
      PI_EXT_DIR: extensions,
      PI_SKILL_DIR: skills,
      PI_ROAM_SKILL_DIR: "",
      PI_THEME_DIR: path.join(work, "themes"),
      PI_PROMPT_DIR: path.join(work, "prompts"),
    }, script, fixtureRoot);

    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, new RegExp(`OK\\s+${escapeRegex(path.join(extensions, "lib"))} -> ${escapeRegex(extensionLib)}`));
    assert.doesNotMatch(result.stdout, new RegExp(`RM\\s+${escapeRegex(path.join(extensions, "lib"))}`));
    assert.match(result.stdout, /Ext deps:\s+total=1 ok=1 linked=0 relinked=0 renamed=0 skipped=0/);
    assert.match(result.stdout, new RegExp(`LINK\\s+${escapeRegex(path.join(skills, "active-skill"))} -> `));
    assert.match(result.stdout, /SKIP\s+deprecated skill retired-skill /);
    assert.doesNotMatch(result.stdout, new RegExp(`(LINK|OK)\\s+${escapeRegex(path.join(skills, "retired-skill"))}`));
    assert.match(result.stdout, new RegExp(`RM\\s+${escapeRegex(path.join(skills, "retired-skill"))} \\(stale skill`));
    assert.match(result.stdout, new RegExp(`LINK\\s+${escapeRegex(path.join(roamSkills, "active-skill"))} -> `));
    assert.doesNotMatch(result.stdout, new RegExp(`LINK\\s+${escapeRegex(path.join(roamSkills, "retired-skill"))} -> `));
    await assert.rejects(lstat(roamSkills), { code: "ENOENT" });
    await assert.rejects(lstat(path.join(skills, "active-skill")), { code: "ENOENT" });
    assert.equal(await readlink(path.join(skills, "retired-skill")), deprecatedSkill);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

// Test 2: Full real-write lifecycle, idempotency, wrappers, backups, manifest/shared deps, conflicts, and cleanup.
{
  const work = await realpath(await mkdtemp(path.join(tmpdir(), "pi-sync-full-")));
  const root = path.join(work, "workspace");
  const extDir = path.join(work, "target-ext");
  const skillDir = path.join(work, "target-skills");
  const roamSkillDir = path.join(work, "target-roam-skills");
  const promptDir = path.join(work, "target-prompts");
  const themeDir = path.join(work, "target-themes");
  const foreignDir = path.join(work, "foreign");

  try {
    await mkdir(root, { recursive: true });
    await mkdir(extDir, { recursive: true });
    await mkdir(skillDir, { recursive: true });
    await mkdir(roamSkillDir, { recursive: true });
    await mkdir(promptDir, { recursive: true });
    await mkdir(themeDir, { recursive: true });
    await mkdir(foreignDir, { recursive: true });
    await writeFile(path.join(foreignDir, "keep-me.ts"), "export default {};\n");

    // 1) pi-utils: excluded from Pi resource discovery, linked in shared node_modules.
    const piUtilsDir = path.join(root, "pi-utils");
    await mkdir(piUtilsDir, { recursive: true });
    await writeFile(path.join(piUtilsDir, "package.json"), JSON.stringify({ name: "@firstpick/pi-utils" }));

    // 2) pi-extension-alpha: index.ts, standalone file with companion dir, dev wrapper, skills, prompt, theme.
    const alphaDir = path.join(root, "pi-extension-alpha");
    await mkdir(path.join(alphaDir, "shared-lib"), { recursive: true });
    await mkdir(path.join(alphaDir, "dev"), { recursive: true });
    await mkdir(path.join(alphaDir, "skills", "active-skill"), { recursive: true });
    await mkdir(path.join(alphaDir, "skills", "retired-quoted"), { recursive: true });
    await mkdir(path.join(alphaDir, "skills", "retired-crlf"), { recursive: true });
    await mkdir(path.join(alphaDir, "skills", "retired-long"), { recursive: true });
    await mkdir(path.join(alphaDir, "prompts"), { recursive: true });
    await mkdir(path.join(alphaDir, "themes"), { recursive: true });
    await writeFile(path.join(alphaDir, "package.json"), JSON.stringify({ name: "@firstpick/pi-extension-alpha" }));
    await writeFile(path.join(alphaDir, "index.ts"), "export default function () {}\n");
    await writeFile(
      path.join(alphaDir, "standalone.ts"),
      'import { a } from "./shared-lib/mod.ts";\nimport("./missing-dir/x.ts");\nexport default a;\n',
    );
    await writeFile(path.join(alphaDir, "standalone-two.ts"), 'import { b } from "./shared-lib/mod.ts";\nexport default b;\n');
    await writeFile(path.join(alphaDir, "shared-lib", "mod.ts"), "export const a = 1; export const b = 2;\n");
    await writeFile(path.join(alphaDir, "dev", "alpha-dev-extension.ts"), "export default function () {}\n");
    await writeFile(path.join(alphaDir, "dev", "beta-dev-extension.js"), "export default function () {}\n");
    await writeFile(
      path.join(alphaDir, "skills", "active-skill", "SKILL.md"),
      "---\nname: active-skill\ndescription: Active skill\n---\nBody\n",
    );
    await writeFile(
      path.join(alphaDir, "skills", "retired-quoted", "SKILL.md"),
      '---\nname: retired-quoted\ndescription: "Deprecated: use active-skill"\n---\n',
    );
    await writeFile(
      path.join(alphaDir, "skills", "retired-crlf", "SKILL.md"),
      "---\r\nname: retired-crlf\r\ndescription:   Deprecated\r\n---\r\n",
    );
    await writeFile(
      path.join(alphaDir, "skills", "retired-long", "SKILL.md"),
      `---\nname: retired-long\nnotes: ${"x".repeat(9000)}\ndescription: Deprecated beyond 8 KiB head\n---\n`,
    );
    await writeFile(path.join(alphaDir, "prompts", "review.md"), "# Review\n");
    await writeFile(path.join(alphaDir, "themes", "ocean.json"), "{}\n");

    // 3) pi-extension-beta: manifest node_modules refs (1 valid workspace pkg + 1 missing), duplicate extension, companion conflict.
    const betaDir = path.join(root, "pi-extension-beta");
    await mkdir(path.join(betaDir, "shared-lib"), { recursive: true });
    await writeFile(
      path.join(betaDir, "package.json"),
      JSON.stringify({
        name: "@firstpick/pi-extension-beta",
        pi: {
          extensions: [
            "node_modules/@firstpick/pi-extension-alpha/index.ts",
            "node_modules/@firstpick/nonexistent-pkg/index.ts",
          ],
        },
      }),
    );
    await writeFile(path.join(betaDir, "standalone.ts"), 'import "./shared-lib/other.ts";\n');
    await writeFile(path.join(betaDir, "conflict-comp.ts"), 'import "./shared-lib/other.ts";\n');
    await writeFile(path.join(betaDir, "shared-lib", "other.ts"), "export const x = 1;\n");

    // Pre-seed target directories with conflict, wrong symlink, stale/broken/foreign links, and wrappers.
    await writeFile(path.join(extDir, "alpha"), "hardcoded user content");
    await symlink(path.join(foreignDir, "keep-me.ts"), path.join(extDir, "standalone.ts")); // wrong target -> relink
    await symlink(path.join(foreignDir, "keep-me.ts"), path.join(extDir, "foreign-valid.ts")); // keep!
    await symlink(path.join(root, "pi-deleted-pkg"), path.join(extDir, "old-broken-repo")); // broken/stale -> remove
    await symlink(path.join(root, "pi-utils"), path.join(extDir, "old-stale-repo")); // stale -> remove
    await symlink(path.join(work, "nowhere-foreign"), path.join(extDir, "old-broken-foreign")); // broken -> remove
    await symlink(path.join(alphaDir, "dev", "alpha-dev-extension.ts"), path.join(extDir, "alpha-dev-extension.ts")); // replace symlink with wrapper
    await writeFile(
      path.join(extDir, "beta-dev-extension.js"),
      "// Generated by sync-pi-package-symlinks.sh: managed extension wrapper.\n// stale content\n",
    ); // refresh wrapper
    await writeFile(
      path.join(extDir, "obsolete-wrapper.ts"),
      "// Generated by sync-pi-package-symlinks.sh: managed extension wrapper.\nexport {};\n",
    ); // remove stale wrapper
    await writeFile(path.join(extDir, "user-custom.ts"), "export default function custom() {}\n"); // keep!
    for (const dir of [skillDir, roamSkillDir]) {
      await symlink(path.join(alphaDir, "skills", "retired-quoted"), path.join(dir, "retired-quoted"));
    }
    await symlink(path.join(root, "pi-deleted-skill"), path.join(roamSkillDir, "stale-skill"));
    await symlink(foreignDir, path.join(roamSkillDir, "other-skill"));
    await mkdir(path.join(roamSkillDir, "active-skill"));
    await writeFile(path.join(roamSkillDir, "active-skill", "SKILL.md"), "local skill\n");

    const assertionFile = path.join(work, "resolver-check.json");
    const { fakeBin, fakePiPackage } = await createFakePi(
      work,
      `import fs from "node:fs";
import path from "node:path";
export class DefaultPackageManager {
  async resolveExtensionSources(sources) {
    const betaManifestLink = path.join(${JSON.stringify(betaDir)}, "node_modules", "@firstpick", "pi-extension-alpha");
    fs.writeFileSync(${JSON.stringify(assertionFile)}, JSON.stringify({
      sources,
      manifestLinkExistedBeforeDiscovery: fs.existsSync(betaManifestLink),
    }));
    return {
      extensions: [
        { enabled: true, path: ${JSON.stringify(path.join(alphaDir, "index.ts"))} },
        { enabled: true, path: ${JSON.stringify(path.join(alphaDir, "standalone.ts"))} },
        { enabled: true, path: ${JSON.stringify(path.join(alphaDir, "standalone-two.ts"))} },
        { enabled: true, path: ${JSON.stringify(path.join(betaDir, "standalone.ts"))} },
        { enabled: true, path: ${JSON.stringify(path.join(betaDir, "conflict-comp.ts"))} },
        { enabled: false, path: ${JSON.stringify(path.join(betaDir, "disabled.ts"))} },
      ],
      skills: [
        { enabled: true, path: ${JSON.stringify(path.join(alphaDir, "skills", "active-skill", "SKILL.md"))} },
        { enabled: true, path: ${JSON.stringify(path.join(alphaDir, "skills", "active-skill", "SKILL.md"))} },
        { enabled: true, path: ${JSON.stringify(path.join(alphaDir, "skills", "retired-quoted", "SKILL.md"))} },
        { enabled: true, path: ${JSON.stringify(path.join(alphaDir, "skills", "retired-crlf", "SKILL.md"))} },
        { enabled: true, path: ${JSON.stringify(path.join(alphaDir, "skills", "retired-long", "SKILL.md"))} },
      ],
      prompts: [
        { enabled: true, path: ${JSON.stringify(path.join(alphaDir, "prompts", "review.md"))} },
        { enabled: true, path: ${JSON.stringify(path.join(alphaDir, "prompts", "review.md"))} },
      ],
      themes: [
        { enabled: true, path: ${JSON.stringify(path.join(alphaDir, "themes", "ocean.json"))} },
        { enabled: true, path: ${JSON.stringify(path.join(alphaDir, "themes", "ocean.json"))} },
      ],
    };
  }
}
`,
      ["typebox", "@earendil-works/pi-tui", "@earendil-works/pi-ai"],
    );

    const env = {
      PATH: `${fakeBin}:${process.env.PATH ?? ""}`,
      HOME: work,
      PI_NPM_PACKAGES_ROOT: root,
      PI_EXT_DIR: extDir,
      PI_SKILL_DIR: skillDir,
      PI_ROAM_SKILL_DIR: roamSkillDir,
      PI_PROMPT_DIR: promptDir,
      PI_THEME_DIR: themeDir,
    };

    // Run 1: real writes
    const run1 = runSync(["--color=never"], env);
    assert.equal(run1.status, 0, run1.stderr || run1.stdout);

    // Phase 1 ran before Pi resource discovery, and pi-utils was excluded from discovery sources.
    const resolverCheck = JSON.parse(await readFile(assertionFile, "utf8"));
    assert.equal(resolverCheck.manifestLinkExistedBeforeDiscovery, true);
    assert.ok(!resolverCheck.sources.includes(piUtilsDir));
    assert.deepEqual(resolverCheck.sources, [alphaDir, betaDir]);

    // Hardcoded alpha was backed up and replaced with symlink to alphaDir.
    assert.equal(await realpath(path.join(extDir, "alpha")), await realpath(alphaDir));
    const extEntries = await readdir(extDir);
    const alphaBackups = extEntries.filter((n) => n.startsWith("alpha.hardcoded.") && n.endsWith(".bak"));
    assert.equal(alphaBackups.length, 1);
    assert.equal(await readFile(path.join(extDir, alphaBackups[0]), "utf8"), "hardcoded user content");

    // Wrong symlink relinked; companion dir linked once and reused by standalone-two, conflicted by conflict-comp.
    assert.equal(await realpath(path.join(extDir, "standalone.ts")), await realpath(path.join(alphaDir, "standalone.ts")));
    assert.equal(await realpath(path.join(extDir, "shared-lib")), await realpath(path.join(alphaDir, "shared-lib")));
    assert.match(run1.stdout, /SKIP\s+duplicate extension link name standalone\.ts /);
    assert.match(run1.stdout, /SKIP\s+extension companion name conflict shared-lib /);
    assert.match(run1.stdout, /Ext deps:\s+total=3 ok=1 linked=1 relinked=0 renamed=0 skipped=1/);

    // Dev wrappers generated/refreshed; stale wrapper removed; user file preserved.
    const alphaWrapper = await readFile(path.join(extDir, "alpha-dev-extension.ts"), "utf8");
    assert.equal((await lstat(path.join(extDir, "alpha-dev-extension.ts"))).isSymbolicLink(), false);
    assert.ok(alphaWrapper.includes(`export { default } from ${JSON.stringify(pathToFileURL(path.join(alphaDir, "dev", "alpha-dev-extension.ts")).href)};`));
    const betaWrapper = await readFile(path.join(extDir, "beta-dev-extension.js"), "utf8");
    assert.ok(betaWrapper.includes(`export { default } from ${JSON.stringify(pathToFileURL(path.join(alphaDir, "dev", "beta-dev-extension.js")).href)};`));
    assert.ok(!extEntries.includes("obsolete-wrapper.ts"));
    assert.equal(await readFile(path.join(extDir, "user-custom.ts"), "utf8"), "export default function custom() {}\n");

    // Cleanup removed stale/broken/broken+stale links and preserved valid foreign symlink.
    assert.ok(extEntries.includes("foreign-valid.ts"));
    assert.ok(!extEntries.includes("old-broken-repo"));
    assert.ok(!extEntries.includes("old-stale-repo"));
    assert.ok(!extEntries.includes("old-broken-foreign"));
    assert.match(run1.stdout, /old-broken-repo \(broken\/stale extension symlink/);
    assert.match(run1.stdout, /old-stale-repo \(stale extension symlink/);
    assert.match(run1.stdout, /old-broken-foreign \(broken extension symlink/);

    // Skills, prompts, themes
    const skillSource = path.join(alphaDir, "skills", "active-skill");
    for (const dir of [skillDir, roamSkillDir]) {
      assert.equal(await readlink(path.join(dir, "active-skill")), skillSource);
      const entries = await readdir(dir);
      assert.ok(!entries.some((name) => name.startsWith("retired-")));
    }
    const roamEntries = await readdir(roamSkillDir);
    assert.ok(!roamEntries.includes("stale-skill"));
    assert.equal(await readlink(path.join(roamSkillDir, "other-skill")), foreignDir);
    const roamBackups = roamEntries.filter((n) => n.startsWith("active-skill.hardcoded.") && n.endsWith(".bak"));
    assert.equal(roamBackups.length, 1);
    assert.equal(await readFile(path.join(roamSkillDir, roamBackups[0], "SKILL.md"), "utf8"), "local skill\n");
    assert.equal(await realpath(path.join(promptDir, "review.md")), await realpath(path.join(alphaDir, "prompts", "review.md")));
    assert.equal(await realpath(path.join(themeDir, "ocean.json")), await realpath(path.join(alphaDir, "themes", "ocean.json")));

    // Shared deps in both extDir and root (including pi-utils and resolved Pi modules)
    for (const base of [extDir, root]) {
      assert.equal(await realpath(path.join(base, "node_modules", "@firstpick", "pi-utils")), await realpath(piUtilsDir));
      assert.equal(await realpath(path.join(base, "node_modules", "@firstpick", "pi-extension-alpha")), await realpath(alphaDir));
      assert.equal(await realpath(path.join(base, "node_modules", "typebox")), await realpath(path.join(fakePiPackage, "node_modules", "typebox")));
      assert.equal(await realpath(path.join(base, "node_modules", "@earendil-works", "pi-coding-agent")), await realpath(fakePiPackage));
    }
    assert.match(run1.stdout, /SKIP\s+.*manifest node_modules reference has no workspace package: @firstpick\/nonexistent-pkg/);

    // Run 2: idempotent run should perform zero mutations and report all linked items OK.
    const run2 = runSync(["--color=never"], env);
    assert.equal(run2.status, 0, run2.stderr || run2.stdout);
    assert.doesNotMatch(run2.stdout, /^(LINK|FIX|MOVE|RM)\s/m);
    assert.match(run2.stdout, /Extensions:\s+total=7 ok=6 linked=0 relinked=0 renamed=0 skipped=1/);
    assert.match(run2.stdout, /Ext deps:\s+total=3 ok=2 linked=0 relinked=0 renamed=0 skipped=1/);
    assert.match(run2.stdout, /Skills:\s+total=5 ok=1 linked=0 relinked=0 renamed=0 skipped=4/);
    assert.match(run2.stdout, /Roam skills:\s+total=5 ok=1 linked=0 relinked=0 renamed=0 skipped=4/);
    assert.match(run2.stdout, /Prompts:\s+total=2 ok=1 linked=0 relinked=0 renamed=0 skipped=1/);
    assert.match(run2.stdout, /Themes:\s+total=2 ok=1 linked=0 relinked=0 renamed=0 skipped=1/);
    assert.match(run2.stdout, /Cleanup:\s+checked=\d+ removed=0/);

    // Overriding both targets to the same directory only syncs it once.
    const sharedTarget = runSync(["--dry-run", "--color=never"], { ...env, PI_ROAM_SKILL_DIR: skillDir });
    assert.equal(sharedTarget.status, 0, sharedTarget.stderr || sharedTarget.stdout);
    assert.doesNotMatch(sharedTarget.stdout, /^Roam skills:/m);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

// Test 3: CLI flags, color modes, DOTFILES_* env aliases, symlinked entrypoint, and error paths.
{
  const work = await realpath(await mkdtemp(path.join(tmpdir(), "pi-sync-cli-")));
  const root = path.join(work, "workspace");
  const symlinkBin = path.join(work, "symlinked-bin");

  try {
    await mkdir(root, { recursive: true });
    await mkdir(symlinkBin, { recursive: true });
    const symlinkedScript = path.join(symlinkBin, "sync-pi");
    await symlink(script, symlinkedScript);

    const { fakeBin } = await createFakePi(
      work,
      `export class DefaultPackageManager {
  async resolveExtensionSources() {
    return { extensions: [], skills: [], prompts: [], themes: [] };
  }
}
`,
    );

    // Help
    const help = runSync(["--help"]);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /^Usage:\n  sync-pi-package-symlinks\.sh /);

    // Unknown option
    const badOpt = runSync(["--not-a-flag"]);
    assert.equal(badOpt.status, 1);
    assert.match(badOpt.stderr, /ERROR: unknown option '--not-a-flag'/);
    assert.match(badOpt.stdout, /^Usage:/);

    // Invalid color mode
    const badColor = runSync(["--dry-run"], { PI_SYNC_COLOR: "rainbow", PI_NPM_PACKAGES_ROOT: root });
    assert.equal(badColor.status, 1);
    assert.match(badColor.stderr, /ERROR: unknown color mode 'rainbow'/);

    // Missing root dir
    const badRoot = runSync(["--dry-run"], { PI_NPM_PACKAGES_ROOT: path.join(work, "does-not-exist") });
    assert.equal(badRoot.status, 1);
    assert.match(badRoot.stderr, /ERROR: root dir not found:/);

    // Missing pi binary in PATH
    const noPi = runSync(["--dry-run", "--color=never"], {
      PATH: path.dirname(process.execPath),
      PI_NPM_PACKAGES_ROOT: root,
      PI_EXT_DIR: path.join(work, "ext"),
      PI_SKILL_DIR: path.join(work, "skills"),
      PI_PROMPT_DIR: path.join(work, "prompts"),
      PI_THEME_DIR: path.join(work, "themes"),
    });
    assert.equal(noPi.status, 1);
    assert.match(noPi.stderr, /ERROR: could not resolve installed pi package directory\./);

    // Symlinked script + --color=always + DOTFILES_* fallback env vars
    const colorRun = runSync(
      ["--dry-run", "--color=always"],
      {
        PATH: `${fakeBin}:${process.env.PATH ?? ""}`,
        PI_NPM_PACKAGES_ROOT: root,
        PI_EXT_DIR: "",
        PI_SKILL_DIR: "",
        PI_PROMPT_DIR: "",
        PI_THEME_DIR: "",
        DOTFILES_EXT_DIR: path.join(work, "df-ext"),
        DOTFILES_SKILL_DIR: path.join(work, "df-skills"),
        DOTFILES_PROMPT_DIR: path.join(work, "df-prompts"),
        DOTFILES_THEME_DIR: path.join(work, "df-themes"),
      },
      symlinkedScript,
    );
    assert.equal(colorRun.status, 0, colorRun.stderr || colorRun.stdout);
    assert.ok(colorRun.stdout.includes("\x1b[1;4mSummary:\x1b[0m"));
    assert.equal(await readlink(symlinkedScript), script);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

console.log("sync Pi package symlink tests passed");

// Pi Roam's source links must not require a TUI installation or touch unrelated links.
{
  const work = await realpath(await mkdtemp(path.join(tmpdir(), "pi-sync-roam-")));
  const fixtureRoot = path.join(work, "packages");
  const roamDir = path.join(work, "config", "plugins");
  const fakeBin = path.join(work, "bin");
  const source = path.join(fixtureRoot, "pi-roam-example");
  const dest = path.join(roamDir, "pi-roam-example");
  const stale = path.join(roamDir, "pi-roam-old");
  const foreign = path.join(roamDir, "pi-roam-foreign");
  const env = { PI_NPM_PACKAGES_ROOT: fixtureRoot, PI_ROAM_PLUGIN_DIR: "", PI_ROAM_NAME: "test", PATH: `${fakeBin}:${process.env.PATH}` };
  const opts = ["--roam-only", "--color=never"];
  try {
    await mkdir(fakeBin);
    await mkdir(roamDir, { recursive: true });
    await mkdir(source, { recursive: true });
    await writeFile(path.join(source, "package.json"), '{"name":"@fixture/pi-roam-example"}\n');
    await writeFile(path.join(source, "plugin.json"), '{"name":"fixture.example"}\n');
    // The family root is not the appropriate destination for a per-Pi dev install.
    await writeFile(path.join(fakeBin, "pi-roam"), `#!/bin/sh\n[ "$*" = "paths --json --pi test" ] || exit 2\nprintf '%s\\n' '${JSON.stringify({ plugins: [roamDir, path.join(work, "family")] })}'\n`, { mode: 0o755 });
    await symlink(path.join(fixtureRoot, "pi-roam-old"), stale);
    await symlink(path.join(work, "outside"), foreign);

    const plan = runSync([...opts, "--dry-run"], env);
    assert.equal(plan.status, 0, plan.stderr);
    assert.match(plan.stdout, /ln -s .*pi-roam-example/);
    assert.match(plan.stdout, /stale Pi Roam plugin link/);
    await assert.rejects(lstat(dest), { code: "ENOENT" });
    assert.ok((await lstat(stale)).isSymbolicLink());

    const applied = runSync(opts, env);
    assert.equal(applied.status, 0, applied.stderr);
    assert.equal(await readlink(dest), source);
    await assert.rejects(lstat(stale), { code: "ENOENT" });
    assert.ok((await lstat(foreign)).isSymbolicLink());
    const second = runSync(opts, env);
    assert.equal(second.status, 0, second.stderr);
    assert.match(second.stdout, /total=1\s+ok=1\s+linked=0/);

    const duplicate = path.join(fixtureRoot, "pi-roam-example-duplicate");
    await mkdir(duplicate);
    await writeFile(path.join(duplicate, "plugin.json"), '{"name":"fixture.example"}\n');
    assert.match(runSync(opts, env).stderr, /Duplicate Pi Roam plugin ID fixture.example/);
    await rm(duplicate, { recursive: true });

    await rm(dest);
    await mkdir(dest);
    const conflict = runSync(opts, { ...env, PI_ROAM_PLUGIN_DIR: roamDir });
    assert.notEqual(conflict.status, 0);
    assert.match(conflict.stderr, /Refusing to replace an unmanaged Pi Roam plugin/);
    assert.ok((await lstat(dest)).isDirectory());
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
