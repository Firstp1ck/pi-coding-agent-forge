import assert from "node:assert/strict";
import { statSync, utimesSync, writeFileSync } from "node:fs";
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  SCOPED_MODELS_BACKUP_PREFIX,
  buildScopedModelsView,
  createScopedModelsSettings,
  effectiveScopedModelPatterns,
  normalizeScopedModelPatternsInput,
  replaceUnchangedSettings,
  scopedModelsScopeState,
  withPiSettingsFileLock,
} from "../lib/server/scoped-models-settings.mjs";

async function exists(file) {
  return lstat(file).then(() => true, () => false);
}

async function expectStatus(promise, statusCode, pattern) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.statusCode, statusCode, `unexpected status for ${error.message}`);
    if (pattern) assert.match(error.message, pattern);
    return true;
  });
}

async function trySymlink(target, link, type) {
  try {
    await symlink(target, link, type);
    return true;
  } catch (error) {
    // Windows without Developer Mode cannot create symbolic links.
    if (["EPERM", "EACCES", "ENOSYS"].includes(error?.code)) return false;
    throw error;
  }
}

const root = await mkdtemp(join(tmpdir(), "pi-webui-scoped-models-settings-"));
try {
  const agentDir = join(root, "agent");
  const project = join(root, "project");
  const backupRoot = join(root, "webui", "settings-backups");
  await mkdir(project, { recursive: true });
  let clock = Date.UTC(2026, 11, 15, 10, 0, 0);
  const settings = createScopedModelsSettings({ agentDir, backupRoot, now: () => new Date(clock) });
  const globalFile = join(agentDir, "settings.json");
  const projectFile = join(project, ".pi", "settings.json");

  // Input validation keeps manual and unknown patterns verbatim.
  assert.deepEqual(
    normalizeScopedModelPatternsInput([" anthropic/* ", "openrouter/x/y:batch", "gone/model:high", "anthropic/*"]),
    ["anthropic/*", "openrouter/x/y:batch", "gone/model:high"],
  );
  assert.equal(normalizeScopedModelPatternsInput(null), null);
  for (const bad of ["a", [1], [""], ["a\nb"], ["x".repeat(513)], {}]) {
    assert.throws(() => normalizeScopedModelPatternsInput(bad), (error) => error.statusCode === 400);
  }

  // Effective layer order and scope state.
  assert.deepEqual(effectiveScopedModelPatterns({ cliPatterns: ["c"], globalPatterns: ["g"], projectPatterns: ["p"] }), { patterns: ["c"], source: "cli" });
  assert.deepEqual(effectiveScopedModelPatterns({ globalPatterns: ["g"], projectPatterns: [] }), { patterns: [], source: "project" });
  assert.deepEqual(effectiveScopedModelPatterns({ globalPatterns: ["g"], projectPatterns: null }), { patterns: ["g"], source: "global" });
  assert.deepEqual(effectiveScopedModelPatterns({ globalPatterns: null, projectPatterns: null }), { patterns: [], source: "none" });
  assert.equal(scopedModelsScopeState([], []), "unconfigured");
  assert.equal(scopedModelsScopeState(["a/*"], [{}]), "matched");
  assert.equal(scopedModelsScopeState(["a/*"], []), "unmatched");

  // Missing files read as absent layers; the project is only read when available.
  let layers = await settings.readLayers(project);
  assert.equal(layers.globalPatterns, null);
  assert.equal(layers.projectPatterns, null);
  assert.equal(layers.projectAvailable, true);
  const noProject = await settings.readLayers("");
  assert.equal(noProject.projectAvailable, false);
  assert.notEqual(noProject.revision, layers.revision, "revisions are bound to the workspace");

  // Global save creates the file, without a backup, and keeps the order.
  await settings.writeLayer({ projectCwd: project, target: "global", patterns: ["b/two", "a/one"], revision: layers.revision });
  assert.deepEqual(JSON.parse(await readFile(globalFile, "utf8")), { enabledModels: ["b/two", "a/one"] });
  assert.equal(await exists(backupRoot), false, "creating a file has nothing to back up");

  // Unrelated settings and key order survive; a backup of the old text is kept privately.
  await writeFile(globalFile, `${JSON.stringify({ defaultModel: "x", enabledModels: ["old"], theme: { name: "dark" } }, null, 2)}\n`);
  layers = await settings.readLayers(project);
  assert.deepEqual(layers.globalPatterns, ["old"]);
  const saved = await settings.writeLayer({ projectCwd: project, target: "global", patterns: ["anthropic/*", "unknown/model"], revision: layers.revision });
  assert.equal(saved.changed, true);
  const globalText = await readFile(globalFile, "utf8");
  assert.deepEqual(Object.keys(JSON.parse(globalText)), ["defaultModel", "enabledModels", "theme"]);
  assert.deepEqual(JSON.parse(globalText).enabledModels, ["anthropic/*", "unknown/model"]);
  assert.ok(globalText.endsWith("}\n"));
  assert.ok(saved.backupFile.startsWith(backupRoot), "backups stay in the private Web UI directory");
  assert.match(await readFile(saved.backupFile, "utf8"), /"old"/);
  assert.equal(await exists(join(agentDir, `${SCOPED_MODELS_BACKUP_PREFIX}20261215-100000`)), false);

  // A stale revision is rejected and leaves the file untouched.
  await expectStatus(settings.writeLayer({ projectCwd: project, target: "global", patterns: ["z/z"], revision: layers.revision }), 409, /changed since/);
  assert.equal(await readFile(globalFile, "utf8"), globalText);

  // A change by another writer between load and save is a conflict, even for unrelated layers.
  layers = await settings.readLayers(project);
  await mkdir(join(project, ".pi"));
  await writeFile(projectFile, JSON.stringify({ enabledModels: ["someone/else"] }));
  await expectStatus(settings.writeLayer({ projectCwd: project, target: "global", patterns: ["z/z"], revision: layers.revision }), 409);

  // Unrelated settings changes, such as Pi saving the default model, do not conflict.
  layers = await settings.readLayers(project);
  const currentGlobal = JSON.parse(await readFile(globalFile, "utf8"));
  await writeFile(globalFile, JSON.stringify({ ...currentGlobal, defaultModel: "y" }, null, 2));
  const afterUnrelated = await settings.writeLayer({ projectCwd: project, target: "global", patterns: ["anthropic/*"], revision: layers.revision });
  assert.equal(afterUnrelated.changed, true);
  assert.equal(JSON.parse(await readFile(globalFile, "utf8")).defaultModel, "y");
  assert.ok(!(await readFile(globalFile, "utf8")).endsWith("\n"), "the original trailing-newline style is kept");

  // Project [] is explicit and masks global; null removes the project key.
  layers = await settings.readLayers(project);
  await settings.writeLayer({ projectCwd: project, target: "project", patterns: [], revision: layers.revision });
  assert.deepEqual(JSON.parse(await readFile(projectFile, "utf8")), { enabledModels: [] });
  layers = await settings.readLayers(project);
  assert.deepEqual(layers.projectPatterns, []);
  assert.deepEqual(effectiveScopedModelPatterns(layers), { patterns: [], source: "project" });
  await settings.writeLayer({ projectCwd: project, target: "project", patterns: null, revision: layers.revision });
  assert.deepEqual(JSON.parse(await readFile(projectFile, "utf8")), {});
  layers = await settings.readLayers(project);
  assert.equal(layers.projectPatterns, null);

  // Global [] normalizes to an absent key.
  await settings.writeLayer({ projectCwd: project, target: "global", patterns: [], revision: layers.revision });
  assert.equal(Object.hasOwn(JSON.parse(await readFile(globalFile, "utf8")), "enabledModels"), false);
  layers = await settings.readLayers(project);
  assert.equal(layers.globalPatterns, null);

  // Saving an unchanged value does not write or back up.
  const unchanged = await settings.writeLayer({ projectCwd: project, target: "global", patterns: null, revision: layers.revision });
  assert.deepEqual(unchanged, { changed: false, backupFile: null });

  // Only the three newest backups per file remain, and project backups never land in the project.
  for (let index = 0; index < 5; index += 1) {
    clock += 1_000;
    layers = await settings.readLayers(project);
    await settings.writeLayer({ projectCwd: project, target: "project", patterns: [`p/${index}`], revision: layers.revision });
  }
  const projectBackupDir = settings.backupDirectoryFor("project", projectFile);
  const projectBackups = (await readdir(projectBackupDir)).filter((name) => name.startsWith(SCOPED_MODELS_BACKUP_PREFIX)).sort();
  assert.equal(projectBackups.length, 3);
  assert.equal(projectBackups.at(-1), `${SCOPED_MODELS_BACKUP_PREFIX}20261215-100005`);
  assert.match(await readFile(join(projectBackupDir, projectBackups.at(-1)), "utf8"), /p\/3/);
  assert.equal(JSON.parse(await readFile(join(projectBackupDir, "source.json"), "utf8")).target, "project");
  assert.deepEqual((await readdir(join(project, ".pi"))).sort(), ["settings.json"], "no backups, temp files or locks remain in the project");

  // Backups in the same second get distinct names.
  clock += 1_000;
  layers = await settings.readLayers(project);
  await settings.writeLayer({ projectCwd: project, target: "project", patterns: ["same/1"], revision: layers.revision });
  layers = await settings.readLayers(project);
  const sameSecond = await settings.writeLayer({ projectCwd: project, target: "project", patterns: ["same/2"], revision: layers.revision });
  assert.match(sameSecond.backupFile, /-20261215-100006-001$/);

  // Project saves are refused without a project.
  await expectStatus(settings.writeLayer({ projectCwd: "", target: "project", patterns: ["a/b"], revision: noProject.revision }), 400, /no project/);
  await expectStatus(settings.writeLayer({ projectCwd: project, target: "runtime", patterns: ["a/b"], revision: "x" }), 400);
  await expectStatus(settings.writeLayer({ projectCwd: project, target: "global", patterns: ["a/b"], revision: "" }), 400);

  // Malformed JSON is reported as absent and never overwritten.
  await writeFile(projectFile, "{ not json");
  layers = await settings.readLayers(project);
  assert.equal(layers.projectState, "malformed");
  assert.equal(layers.projectPatterns, null);
  await expectStatus(settings.writeLayer({ projectCwd: project, target: "project", patterns: ["a/b"], revision: layers.revision }), 409, /not a valid JSON object/);
  assert.equal(await readFile(projectFile, "utf8"), "{ not json");
  // An enabledModels value that is not a list of strings is reported, not read as "no scope", and never overwritten.
  for (const invalid of ["anthropic/*", { a: 1 }, ["ok/model", 7]]) {
    const invalidText = JSON.stringify({ enabledModels: invalid });
    await writeFile(projectFile, invalidText);
    layers = await settings.readLayers(project);
    assert.equal(layers.projectState, "invalid", JSON.stringify(invalid));
    const projectPatterns = Array.isArray(invalid) ? ["ok/model"] : null;
    assert.deepEqual(layers.projectPatterns, projectPatterns, "string entries of a mixed list still count, as Pi reads them");
    await assert.rejects(
      settings.writeLayer({ projectCwd: project, target: "project", patterns: ["a/b"], revision: layers.revision }),
      (error) => error.statusCode === 409 && error.scopedModelsCode === "MALFORMED" && /not a list of model patterns/.test(error.message),
    );
    assert.equal(await readFile(projectFile, "utf8"), invalidText);
  }

  const retryTarget = join(root, "retry-settings.json");
  const external = JSON.stringify({ enabledModels: ["other/model"], unrelated: "preserve" });
  await writeFile(retryTarget, "{}");
  let attempts = 0;
  await expectStatus(replaceUnchangedSettings("temporary", retryTarget, "{}", {
    retryBusy: true,
    async renameFile() {
      attempts++;
      if (attempts > 1) return;
      await writeFile(retryTarget, external);
      throw Object.assign(new Error("busy"), { code: "EBUSY" });
    },
  }), 409, /changed while saving/);
  assert.equal(attempts, 1, "a changed target must never reach the retry rename");
  assert.equal(await readFile(retryTarget, "utf8"), external);

  // An edit made after the save read the file is a conflict, even when it keeps the size and modification time.
  const sneakyText = JSON.stringify({ enabledModels: ["aa/one"] });
  await writeFile(projectFile, sneakyText);
  let interfere = null;
  const racingSettings = createScopedModelsSettings({
    agentDir,
    backupRoot,
    // The clock is read while the backup is written, between the save's read and its replace.
    now: () => {
      interfere?.();
      interfere = null;
      return new Date(clock);
    },
  });
  layers = await racingSettings.readLayers(project);
  const editedText = JSON.stringify({ enabledModels: ["bb/one"] });
  interfere = () => {
    const { atime, mtime } = statSync(projectFile);
    writeFileSync(projectFile, editedText);
    utimesSync(projectFile, atime, mtime);
  };
  await assert.rejects(
    racingSettings.writeLayer({ projectCwd: project, target: "project", patterns: ["mine/one"], revision: layers.revision }),
    (error) => error.statusCode === 409 && error.scopedModelsCode === "CONFLICT" && /changed while saving/.test(error.message),
  );
  assert.equal(await readFile(projectFile, "utf8"), editedText, "the other writer's enabledModels survives");

  // A held Pi lock makes the save wait; a fresh lock that is never released times out with 503.
  await writeFile(projectFile, JSON.stringify({ enabledModels: ["before/lock"] }));
  layers = await settings.readLayers(project);
  await mkdir(`${projectFile}.lock`);
  const pending = settings.writeLayer({ projectCwd: project, target: "project", patterns: ["after/lock"], revision: layers.revision });
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.deepEqual(JSON.parse(await readFile(projectFile, "utf8")).enabledModels, ["before/lock"], "save must wait for Pi's lock");
  await rm(`${projectFile}.lock`, { recursive: true });
  await pending;
  assert.deepEqual(JSON.parse(await readFile(projectFile, "utf8")).enabledModels, ["after/lock"]);
  await mkdir(`${projectFile}.lock`);
  await expectStatus(withPiSettingsFileLock(projectFile, async () => {}, { timeoutMs: 100 }), 503, /busy/);
  // A lock left by a crashed process is reclaimed after Pi's staleness window.
  const old = new Date(Date.now() - 60_000);
  await utimes(`${projectFile}.lock`, old, old);
  assert.equal(await withPiSettingsFileLock(projectFile, async () => "ran", { timeoutMs: 100 }), "ran");
  assert.equal(await exists(`${projectFile}.lock`), false);

  // Concurrent saves from one process are serialized: exactly one wins the revision.
  layers = await settings.readLayers(project);
  const results = await Promise.allSettled([
    settings.writeLayer({ projectCwd: project, target: "project", patterns: ["race/a"], revision: layers.revision }),
    settings.writeLayer({ projectCwd: project, target: "project", patterns: ["race/b"], revision: layers.revision }),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.find((result) => result.status === "rejected").reason.statusCode, 409);

  // A project without .pi gets one created, and a refused save removes it again.
  const fresh = join(root, "fresh-project");
  await mkdir(fresh);
  const freshLayers = await settings.readLayers(fresh);
  await expectStatus(settings.writeLayer({ projectCwd: fresh, target: "project", patterns: ["a/b"], revision: "stale" }), 409);
  assert.equal(await exists(join(fresh, ".pi")), false);
  await settings.writeLayer({ projectCwd: fresh, target: "project", patterns: ["a/b"], revision: freshLayers.revision });
  assert.deepEqual(JSON.parse(await readFile(join(fresh, ".pi", "settings.json"), "utf8")), { enabledModels: ["a/b"] });

  // Links inside a project are refused; a linked global file is updated in place.
  const outside = join(root, "outside.json");
  await writeFile(outside, JSON.stringify({ secret: true }));
  const linkedProject = join(root, "linked-project");
  await mkdir(join(linkedProject, ".pi"), { recursive: true });
  if (await trySymlink(outside, join(linkedProject, ".pi", "settings.json"), "file")) {
    const linkedLayers = await settings.readLayers(linkedProject);
    await expectStatus(settings.writeLayer({ projectCwd: linkedProject, target: "project", patterns: ["a/b"], revision: linkedLayers.revision }), 409, /link/);
    assert.deepEqual(JSON.parse(await readFile(outside, "utf8")), { secret: true });

    const dotfiles = join(root, "dotfiles-settings.json");
    await writeFile(dotfiles, JSON.stringify({ keep: 1 }));
    await rm(globalFile);
    await symlink(dotfiles, globalFile, "file");
    layers = await settings.readLayers(project);
    await settings.writeLayer({ projectCwd: project, target: "global", patterns: ["g/linked"], revision: layers.revision });
    assert.equal((await lstat(globalFile)).isSymbolicLink(), true, "the dotfiles link survives");
    assert.deepEqual(JSON.parse(await readFile(dotfiles, "utf8")), { keep: 1, enabledModels: ["g/linked"] });
  } else {
    console.log("scoped-models-settings.test.mjs: symlink checks skipped (no symlink permission)");
  }
  const linkedDirProject = join(root, "linked-dir-project");
  await mkdir(linkedDirProject);
  if (await trySymlink(join(root, "fresh-project", ".pi"), join(linkedDirProject, ".pi"), "junction")) {
    const linkedLayers = await settings.readLayers(linkedDirProject);
    await expectStatus(settings.writeLayer({ projectCwd: linkedDirProject, target: "project", patterns: ["x/y"], revision: linkedLayers.revision }), 409, /link/);
  }

  // The scope view reports a catalog failure after a committed save instead of failing the save.
  const viewLayers = { globalPatterns: ["g/*"], projectPatterns: null, globalState: "ok", projectState: "missing", projectAvailable: true, revision: "sm1-x" };
  const failingCatalog = async () => { throw new Error("RPC timed out"); };
  const resolveAll = async (patterns, models) => models;
  await assert.rejects(buildScopedModelsView({ layers: viewLayers, loadCatalog: failingCatalog, resolveModels: resolveAll }), /RPC timed out/);
  const refreshed = await buildScopedModelsView({ layers: viewLayers, loadCatalog: failingCatalog, resolveModels: resolveAll, tolerateRefreshFailure: true });
  assert.equal(refreshed.revision, "sm1-x");
  assert.equal(refreshed.source, "global");
  assert.deepEqual(refreshed.globalPatterns, ["g/*"]);
  assert.deepEqual(refreshed.models, []);
  assert.equal(refreshed.scopeState, "unknown");
  assert.match(refreshed.refreshError, /^Saved, but the model list could not be refreshed: RPC timed out$/);
  const matchedView = await buildScopedModelsView({ layers: viewLayers, loadCatalog: async () => ({ models: [{ provider: "g", id: "m" }], rpcRunning: true }), resolveModels: resolveAll, tolerateRefreshFailure: true });
  assert.equal(matchedView.scopeState, "matched");
  assert.equal(matchedView.rpcRunning, true);
  assert.equal(Object.hasOwn(matchedView, "refreshError"), false);
  const unconfiguredView = await buildScopedModelsView({ layers: { ...viewLayers, globalPatterns: null }, loadCatalog: failingCatalog, resolveModels: resolveAll });
  assert.equal(unconfiguredView.scopeState, "unconfigured", "an empty scope never loads the catalog");

  // Many saves in one second keep the newest three backups; pruned names are not reused.
  const burstProject = join(root, "burst-project");
  await mkdir(join(burstProject, ".pi"), { recursive: true });
  const burstFile = join(burstProject, ".pi", "settings.json");
  await writeFile(burstFile, JSON.stringify({ enabledModels: ["fixture/initial"] }));
  const fixedNow = new Date(Date.UTC(2026, 11, 15, 12, 0, 0));
  const burstSettings = createScopedModelsSettings({ agentDir, backupRoot, now: () => fixedNow });
  for (let index = 0; index <= 6; index += 1) {
    const burstLayers = await burstSettings.readLayers(burstProject);
    await burstSettings.writeLayer({ projectCwd: burstProject, target: "project", patterns: [`fixture/model-${index}`], revision: burstLayers.revision });
  }
  const burstBackupDir = burstSettings.backupDirectoryFor("project", burstFile);
  const burstBackups = (await readdir(burstBackupDir)).filter((name) => name.startsWith(SCOPED_MODELS_BACKUP_PREFIX)).sort();
  const burstVersions = [];
  for (const name of burstBackups) burstVersions.push(JSON.parse(await readFile(join(burstBackupDir, name), "utf8")).enabledModels[0]);
  assert.deepEqual(burstVersions, ["fixture/model-3", "fixture/model-4", "fixture/model-5"]);

  // A stale lock that cannot be removed (it holds a file) fails within the deadline instead of spinning.
  const stuckLock = `${burstFile}.lock`;
  await mkdir(stuckLock);
  await writeFile(join(stuckLock, "unrelated.txt"), "keep");
  const stuckOld = new Date(Date.now() - 60_000);
  await utimes(stuckLock, stuckOld, stuckOld);
  let guardTimer;
  const guard = new Promise((_, reject) => {
    guardTimer = setTimeout(() => reject(new Error("lock wait did not stop at its deadline")), 2_000);
  });
  const stuckStarted = Date.now();
  try {
    await expectStatus(Promise.race([withPiSettingsFileLock(burstFile, async () => "ran", { timeoutMs: 100 }), guard]), 503, /busy/);
  } finally {
    clearTimeout(guardTimer);
  }
  assert.ok(Date.now() - stuckStarted >= 90, "the lock wait honours its timeout");
  assert.equal(await readFile(join(stuckLock, "unrelated.txt"), "utf8"), "keep", "files inside a lock are never deleted");

  console.log("scoped-models-settings.test.mjs passed");
} finally {
  await rm(root, { recursive: true, force: true });
}
