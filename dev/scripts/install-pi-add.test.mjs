import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  loadInProcessNpmClient,
  resolveRealNpmRoot,
  resolveRealPiPackageDir,
  runInstallPlan,
  runStatusCheck,
} from "./install-pi-add-helper.mjs";

const scriptPath = resolve(dirname(fileURLToPath(import.meta.url)), "install-pi-add.sh");
const fixtureRoot = mkdtempSync(join(tmpdir(), "install pi add test-"));

function writeExecutable(path, content) {
  writeFileSync(path, content, "utf8");
  chmodSync(path, 0o755);
}

function runInstallerResult(env, extraArgs = ["--non-interactive"]) {
  return spawnSync("bash", [scriptPath, ...extraArgs], {
    cwd: fixtureRoot,
    env,
    encoding: "utf8",
  });
}

function runInstaller(env, extraArgs = ["--non-interactive"]) {
  const result = runInstallerResult(env, extraArgs);
  assert.equal(result.status, 0, `installer failed\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`);
  return `${result.stdout}\n${result.stderr}`;
}

function runInstallerAsync(env, extraArgs = ["--non-interactive"]) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn("bash", [scriptPath, ...extraArgs], {
      cwd: fixtureRoot,
      env,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 30_000,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (status, signal) => {
      if (signal) {
        reject(new Error(`installer terminated by ${signal}\nstdout:\n${stdout}\nstderr:\n${stderr}`));
        return;
      }
      if (status !== 0) {
        reject(new Error(`installer exited with ${status}\nstdout:\n${stdout}\nstderr:\n${stderr}`));
        return;
      }
      resolvePromise(`${stdout}\n${stderr}`);
    });
  });
}

function runInteractiveInstaller(env, input) {
  return new Promise((resolvePromise, reject) => {
    // Wait for Readline's prompt so the terminal does not process editing keys first.
    // Force SHELL=/bin/bash on POSIX so login shells like fish do not reset PATH inside `script -c`.
    const child = spawn("bash", ["-c", `exec script -q -e -c 'bash "$PI_TEST_INSTALLER_SCRIPT" --dry-run' /dev/null`], {
      env: {
        ...env,
        ...(process.platform === "win32" ? {} : { SHELL: "/bin/bash" }),
        PI_TEST_INSTALLER_SCRIPT: scriptPath.replaceAll("\\", "/"),
        INPUTRC: "/dev/null",
        TERM: "xterm",
      },
      timeout: 30_000,
    });
    let output = "";
    let sent = false;
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      output += chunk;
      if (!sent && /(?:^|\n|\x1b\[\?2004h)> /.test(output)) {
        sent = true;
        child.stdin.end(input);
      }
    });
    child.stderr.on("data", (chunk) => { output += chunk; });
    child.stdin.on("error", reject);
    child.on("error", reject);
    child.on("close", (status, signal) => resolvePromise({ status, signal, output }));
  });
}

function createBufferStream() {
  let content = "";
  return {
    write(chunk) {
      content += String(chunk);
    },
    toString() {
      return content;
    },
  };
}

function createFakePiPackage(dir) {
  const coreDir = join(dir, "dist", "core");
  mkdirSync(coreDir, { recursive: true });
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name: "@earendil-works/pi-coding-agent", version: "1.9.1", type: "module" }),
    "utf8",
  );
  writeFileSync(
    join(coreDir, "settings-manager.js"),
    `import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export class SettingsManager {
  constructor(agentDir) {
    this.settingsPath = join(agentDir, "settings.json");
    this.errors = [];
    this.globalSettings = existsSync(this.settingsPath)
      ? JSON.parse(readFileSync(this.settingsPath, "utf8"))
      : {};
  }
  static create(_cwd, agentDir) {
    return new SettingsManager(agentDir);
  }
  getGlobalSettings() {
    return this.globalSettings;
  }
  setPackages(packages) {
    this.globalSettings.packages = packages;
  }
  async flush() {
    if (process.env.PI_TEST_SETTINGS_ERROR === "1") {
      this.errors.push({ scope: "global", error: new Error("simulated settings write error") });
      return;
    }
    mkdirSync(dirname(this.settingsPath), { recursive: true });
    writeFileSync(this.settingsPath, JSON.stringify(this.globalSettings, null, 2), "utf8");
  }
  drainErrors() {
    return this.errors.splice(0);
  }
}
`,
    "utf8",
  );
  writeFileSync(
    join(coreDir, "package-manager.js"),
    `import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export class DefaultPackageManager {
  constructor({ agentDir, settingsManager, commandOutput }) {
    this.agentDir = agentDir;
    this.settingsManager = settingsManager;
    this.commandOutput = commandOutput;
  }
  async installNpmBatch(specs, scope) {
    const logFile = process.env.PI_TEST_BATCH_LOG;
    if (logFile) {
      appendFileSync(logFile, JSON.stringify({ specs, scope, commandOutput: this.commandOutput }) + "\\n", "utf8");
    }
    if (process.env.PI_TEST_BATCH_FAIL_CODE) {
      const code = process.env.PI_TEST_BATCH_FAIL_CODE;
      throw new Error(\`npm install failed with code \${code}:\\nsimulated batch error detail\`);
    }
    const skipWrite = new Set((process.env.PI_TEST_BATCH_SKIP_WRITE || "").split(",").filter(Boolean));
    for (const spec of specs) {
      const name = spec.endsWith("@latest") ? spec.slice(0, -"@latest".length) : spec;
      if (skipWrite.has(name)) continue;
      const pkgDir = join(this.agentDir, "npm", "node_modules", ...name.split("/"));
      mkdirSync(pkgDir, { recursive: true });
      writeFileSync(join(pkgDir, "package.json"), JSON.stringify({ name, version: "2.0.0" }), "utf8");
    }
  }
  addSourceToSettings(source) {
    const current = this.settingsManager.getGlobalSettings().packages ?? [];
    if (!current.includes(source)) {
      this.settingsManager.setPackages([...current, source]);
    }
    return true;
  }
}
`,
    "utf8",
  );
}

function packLocalTarball(workDir, manifest) {
  const pkgDir = join(workDir, manifest.name.replaceAll("/", "__"));
  mkdirSync(pkgDir, { recursive: true });
  writeFileSync(join(pkgDir, "package.json"), JSON.stringify(manifest, null, 2), "utf8");
  writeFileSync(join(pkgDir, "index.js"), `export const name = ${JSON.stringify(manifest.name)};\n`, "utf8");
  const pack = spawnSync("npm", ["pack", "--silent"], {
    cwd: pkgDir,
    encoding: "utf8",
    env: { ...process.env, npm_config_update_notifier: "false" },
  });
  assert.equal(pack.status, 0, `npm pack failed for ${manifest.name}\n${pack.stdout}\n${pack.stderr}`);
  const tgzName = pack.stdout.trim().split(/\r?\n/).at(-1);
  const tgzPath = join(pkgDir, tgzName);
  const bytes = readFileSync(tgzPath);
  const shasum = createHash("sha1").update(bytes).digest("hex");
  const integrity = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
  return { tgzName, bytes, shasum, integrity, manifest };
}

try {
  // ---------------------------------------------------------------------------
  // 1. Existing end-to-end installer registration, failure, and TTY tests
  // ---------------------------------------------------------------------------
  const packageName = "@fixture/pi-extension-example";
  const packageVersion = "1.2.3";
  const packagesRoot = join(fixtureRoot, "packages");
  const packageDir = join(packagesRoot, "pi-extension-example");
  const agentDir = join(fixtureRoot, "agent");
  const installedPackageDir = join(agentDir, "npm", "node_modules", "@fixture", "pi-extension-example");
  const fakeBin = join(fixtureRoot, "bin");
  const installLog = join(fixtureRoot, "pi-install.log");

  mkdirSync(packageDir, { recursive: true });
  mkdirSync(installedPackageDir, { recursive: true });
  mkdirSync(fakeBin, { recursive: true });
  writeFileSync(join(packageDir, "package.json"), JSON.stringify({ name: packageName, version: packageVersion }), "utf8");
  writeFileSync(join(installedPackageDir, "package.json"), JSON.stringify({ name: packageName, version: packageVersion }), "utf8");

  writeExecutable(
    join(fakeBin, "npm"),
    `#!/usr/bin/env bash\nif [[ "$1" == "view" ]]; then printf '${packageVersion}\\n'; exit 0; fi\nif [[ "$1" == "root" && "$2" == "-g" ]]; then printf '%s\\n' '${join(fixtureRoot, "legacy").replaceAll("\\", "/")}'; exit 0; fi\nexit 1\n`,
  );
  writeExecutable(
    join(fakeBin, "pi"),
    `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> '${installLog.replaceAll("\\", "/")}'\nprintf 'verbose successful npm output\\n'\nif [[ "\${PI_TEST_INSTALL_FAILURE:-0}" == "1" ]]; then\n  printf 'simulated npm failure\\n' >&2\n  exit 23\nfi\n`,
  );

  const env = {
    ...process.env,
    PATH: `${fakeBin}${process.platform === "win32" ? ";" : ":"}${process.env.PATH || ""}`,
    PI_CODING_AGENT_DIR: agentDir,
    PI_NPM_PACKAGES_ROOT: packagesRoot,
  };

  writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ packages: [] }), "utf8");
  const unregisteredOutput = runInstaller(env);
  assert.match(unregisteredOutput, /Packages requiring Pi registration: 1/);
  assert.match(unregisteredOutput, /\[PASS\].*registering with Pi/);
  assert.doesNotMatch(unregisteredOutput, /verbose successful npm output/);
  assert.equal(readFileSync(installLog, "utf8").trim(), `install npm:${packageName}`);

  rmSync(installLog);
  writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ packages: [`npm:${packageName}`] }), "utf8");
  const stringConfiguredOutput = runInstaller(env);
  assert.match(stringConfiguredOutput, /Packages requiring Pi registration: 0/);
  assert.match(stringConfiguredOutput, /Already up to date .*: 1/);
  assert.equal(existsSync(installLog), false, "configured package should not be reinstalled");

  writeFileSync(
    join(agentDir, "settings.json"),
    JSON.stringify({ packages: [{ source: `npm:${packageName}@${packageVersion}`, extensions: [] }] }),
    "utf8",
  );
  const objectConfiguredOutput = runInstaller(env);
  assert.match(objectConfiguredOutput, /Packages requiring Pi registration: 0/);
  assert.equal(existsSync(installLog), false, "pinned object-form package should be recognized as configured");

  rmSync(installedPackageDir, { recursive: true, force: true });
  writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ packages: [] }), "utf8");
  const freshInstallOutput = runInstaller(env);
  assert.match(freshInstallOutput, /Packages requiring Pi registration: 1/);
  assert.match(freshInstallOutput, /registering with Pi at 1\.2\.3/);
  assert.equal(readFileSync(installLog, "utf8").trim(), `install npm:${packageName}`);

  rmSync(installLog);
  const failedResult = runInstallerResult({ ...env, PI_TEST_INSTALL_FAILURE: "1" });
  const failedOutput = `${failedResult.stdout}\n${failedResult.stderr}`;
  assert.equal(failedResult.status, 1, `failed install should produce exit code 1\n${failedOutput}`);
  assert.match(failedOutput, /\[FAILED\].*exit code 23/);
  assert.match(failedOutput, /Failed installs: 1/);
  assert.match(failedOutput, /simulated npm failure/);
  assert.match(failedOutput, /Completed with 1 failed package/);

  // Empty PI_NPM_STATUS_CONCURRENCY must fall back to the default instead of failing validation.
  const emptyConcOutput = runInstaller({ ...env, PI_NPM_STATUS_CONCURRENCY: "" }, ["--non-interactive", "--dry-run"]);
  assert.match(emptyConcOutput, /Checking package statuses \(1 packages, up to 24 concurrent npm queries\)/);

  // Invalid non-empty PI_NPM_STATUS_CONCURRENCY must still exit 1.
  const invalidConcResult = runInstallerResult({ ...env, PI_NPM_STATUS_CONCURRENCY: "0" }, ["--non-interactive", "--dry-run"]);
  assert.equal(invalidConcResult.status, 1);
  assert.match(invalidConcResult.stderr, /PI_NPM_STATUS_CONCURRENCY must be a positive integer/);

  // Malformed settings.json must fail cleanly before any install occurs.
  rmSync(installLog, { force: true });
  writeFileSync(join(agentDir, "settings.json"), "{ invalid json", "utf8");
  const badSettingsResult = runInstallerResult(env);
  assert.equal(badSettingsResult.status, 1, "malformed settings.json must exit 1");
  assert.match(badSettingsResult.stderr, /ERROR: could not parse Pi user settings at /);
  assert.equal(existsSync(installLog), false, "malformed settings.json must not run installs");
  writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ packages: [] }), "utf8");

  // Missing package.json name/version warnings should be emitted without aborting valid packages.
  const badNameDir = join(packagesRoot, "pi-skill-bad-name");
  const badVerDir = join(packagesRoot, "pi-package-bad-ver");
  mkdirSync(badNameDir, { recursive: true });
  mkdirSync(badVerDir, { recursive: true });
  writeFileSync(join(badNameDir, "package.json"), JSON.stringify({ version: "1.0.0" }), "utf8");
  writeFileSync(join(badVerDir, "package.json"), JSON.stringify({ name: "@fixture/pi-package-bad-ver" }), "utf8");
  const warnOutput = runInstaller(env, ["--non-interactive", "--dry-run"]);
  assert.match(warnOutput, /WARN: skipping '.*pi-skill-bad-name.*' because package name could not be read\./);
  assert.match(warnOutput, /WARN: skipping '.*pi-package-bad-ver.*' because package version could not be read\./);
  assert.match(warnOutput, /Packages requiring Pi registration: 1/);
  rmSync(badNameDir, { recursive: true, force: true });
  rmSync(badVerDir, { recursive: true, force: true });

  // Interactive Readline PTY checks.
  const scriptVersion = spawnSync("bash", ["-c", "script --version"], { encoding: "utf8" });
  if (scriptVersion.status === 0 && /util-linux/.test(scriptVersion.stdout)) {
    const cases = [
      { name: "plain selection", input: "1\n", previews: 1 },
      { name: "left arrow and Delete", input: "2\x1b[D\x1b[3~1\n", previews: 1 },
      { name: "left/right arrows and Backspace", input: "12\x1b[D\x1b[C\x7f\n", previews: 1 },
      { name: "space/comma selection", input: "1, 1\n", previews: 2 },
      { name: "all selection", input: "ALL\n", previews: 1 },
      { name: "empty selection", input: "\n", message: /No packages selected/ },
      { name: "invalid selection", input: "x\n", status: 1, message: /invalid selection token/ },
      { name: "out-of-range selection", input: "2\n", status: 1, message: /out of range/ },
    ];
    const installLogBefore = existsSync(installLog) ? readFileSync(installLog, "utf8") : "";
    for (const testCase of cases) {
      // util-linux script gives read a real TTY, including on MSYS2.
      const result = await runInteractiveInstaller(env, testCase.input);
      const { output } = result;
      assert.equal(result.signal, null, `${testCase.name}: terminated by ${result.signal}\n${output}`);
      assert.equal(result.status, testCase.status ?? 0, `${testCase.name}\n${output}`);
      if (testCase.previews !== undefined) {
        assert.match(output, new RegExp(`Dry-run previews: ${testCase.previews}`), testCase.name);
        assert.match(output, /pi install npm:@fixture\/pi-extension-example/, testCase.name);
      }
      if (testCase.message) assert.match(output, testCase.message, testCase.name);
    }
    const installLogAfter = existsSync(installLog) ? readFileSync(installLog, "utf8") : "";
    assert.equal(installLogAfter, installLogBefore, "interactive dry runs must not install packages");
    console.log("install-pi-add interactive selection checks passed");
  } else {
    console.log("SKIP install-pi-add interactive selection checks: util-linux script is required");
  }

  // ---------------------------------------------------------------------------
  // 2. Windows `.cmd` shim vs custom wrapper detection tests
  // ---------------------------------------------------------------------------
  const winFixture = join(fixtureRoot, "win-shim");
  const winNpmRoot = join(winFixture, "node_modules", "npm");
  const winPiRoot = join(winFixture, "node_modules", "@earendil-works", "pi-coding-agent");
  mkdirSync(join(winNpmRoot, "node_modules", "@npmcli", "config"), { recursive: true });
  mkdirSync(join(winNpmRoot, "node_modules", "pacote"), { recursive: true });
  writeFileSync(join(winNpmRoot, "package.json"), JSON.stringify({ name: "npm", version: "12.0.0" }));
  writeFileSync(join(winNpmRoot, "node_modules", "@npmcli", "config", "package.json"), JSON.stringify({ name: "@npmcli/config" }));
  writeFileSync(join(winNpmRoot, "node_modules", "pacote", "package.json"), JSON.stringify({ name: "pacote" }));
  createFakePiPackage(winPiRoot);

  // Stock Node.js npm.cmd -> accepted.
  writeFileSync(
    join(winFixture, "npm.cmd"),
    [
      "@ECHO OFF",
      "SETLOCAL",
      'SET "NODE_EXE=%~dp0\\node.exe"',
      'IF NOT EXIST "%NODE_EXE%" (',
      '  SET "NODE_EXE=node"',
      ")",
      'SET "NPM_CLI_JS=%~dp0\\node_modules\\npm\\bin\\npm-cli.js"',
      'FOR /F "delims=" %%F IN (\'CALL "%NODE_EXE%" "%NPM_CLI_JS%" prefix -g\') DO (',
      '  SET "NPM_PREFIX_NPM_CLI_JS=%%F\\node_modules\\npm\\bin\\npm-cli.js"',
      ")",
      'IF EXIST "%NPM_PREFIX_NPM_CLI_JS%" (',
      '  SET "NPM_CLI_JS=%NPM_PREFIX_NPM_CLI_JS%"',
      ")",
      '"%NODE_EXE%" "%NPM_CLI_JS%" %*',
    ].join("\r\n"),
    "utf8",
  );
  assert.equal(resolveRealNpmRoot({ platform: "win32", env: { PATH: winFixture } }), winNpmRoot);

  // Custom npm.cmd beside valid node_modules/npm -> must return null so wrapper is never bypassed.
  writeFileSync(
    join(winFixture, "npm.cmd"),
    '@ECHO OFF\r\nSET "NPM_CONFIG_REGISTRY=https://private.example/"\r\nnode "%~dp0\\node_modules\\npm\\bin\\npm-cli.js" %*\r\n',
    "utf8",
  );
  assert.equal(resolveRealNpmRoot({ platform: "win32", env: { PATH: winFixture } }), null);

  // Chained command appended onto a stock SET line in npm.cmd -> must also return null.
  writeFileSync(
    join(winFixture, "npm.cmd"),
    [
      "@ECHO OFF",
      "SETLOCAL",
      'SET "NODE_EXE=node" & SET "NPM_CONFIG_REGISTRY=https://private.example/"',
      'SET "NPM_CLI_JS=%~dp0\\node_modules\\npm\\bin\\npm-cli.js"',
      '"%NODE_EXE%" "%NPM_CLI_JS%" %*',
    ].join("\r\n"),
    "utf8",
  );
  assert.equal(resolveRealNpmRoot({ platform: "win32", env: { PATH: winFixture } }), null);

  // Stock npm cmd-shim pi.cmd -> accepted.
  writeFileSync(
    join(winFixture, "pi.cmd"),
    [
      "@ECHO off",
      "GOTO start",
      ":find_dp0",
      "SET dp0=%~dp0",
      "EXIT /b",
      ":start",
      "SETLOCAL",
      "CALL :find_dp0",
      'IF EXIST "%dp0%\\node.exe" (',
      '  SET "_prog=%dp0%\\node.exe"',
      ") ELSE (",
      '  SET "_prog=node"',
      "  SET PATHEXT=%PATHEXT:;.JS;=;%",
      ")",
      'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@earendil-works\\pi-coding-agent\\dist\\bundle\\cli.js" %*',
    ].join("\r\n"),
    "utf8",
  );
  assert.equal(resolveRealPiPackageDir({ platform: "win32", env: { PATH: winFixture } }), winPiRoot);

  // Custom pi.cmd beside valid node_modules/@earendil-works/pi-coding-agent -> must return null.
  writeFileSync(
    join(winFixture, "pi.cmd"),
    '@ECHO OFF\r\nSET "PI_CUSTOM_WRAPPER=1"\r\nnode "%~dp0\\node_modules\\@earendil-works\\pi-coding-agent\\dist\\bundle\\cli.js" %*\r\n',
    "utf8",
  );
  assert.equal(resolveRealPiPackageDir({ platform: "win32", env: { PATH: winFixture } }), null);

  // Chained command appended onto a stock SET line in pi.cmd -> must also return null.
  writeFileSync(
    join(winFixture, "pi.cmd"),
    [
      "@ECHO off",
      "SETLOCAL",
      'SET dp0=%~dp0',
      'SET "_prog=node" & SET "PI_CODING_AGENT_DIR=C:\\custom-pi"',
      '"%_prog%" "%dp0%\\node_modules\\@earendil-works\\pi-coding-agent\\dist\\bundle\\cli.js" %*',
    ].join("\r\n"),
    "utf8",
  );
  assert.equal(resolveRealPiPackageDir({ platform: "win32", env: { PATH: winFixture } }), null);
  console.log("install-pi-add Windows wrapper detection checks passed");

  // ---------------------------------------------------------------------------
  // 3. Helper status checks: in-process npm client, fallback, and lazy legacy root
  // ---------------------------------------------------------------------------
  const statusFixture = join(fixtureRoot, "status-fixture");
  const statusRepo = join(statusFixture, "repo");
  const statusAgent = join(statusFixture, "agent");
  const statusLegacy = join(statusFixture, "legacy");
  mkdirSync(join(statusRepo, "pi-extension-a"), { recursive: true });
  mkdirSync(join(statusRepo, "pi-skill-b"), { recursive: true });
  mkdirSync(join(statusRepo, "pi-package-c"), { recursive: true });
  writeFileSync(join(statusRepo, "pi-extension-a", "package.json"), JSON.stringify({ name: "@fixture/ext-a", version: "1.0.0" }));
  writeFileSync(join(statusRepo, "pi-skill-b", "package.json"), JSON.stringify({ name: "@fixture/skill-b", version: "1.0.0" }));
  writeFileSync(join(statusRepo, "pi-package-c", "package.json"), JSON.stringify({ name: "@fixture/pkg-c", version: "1.0.0" }));
  mkdirSync(join(statusAgent, "npm", "node_modules", "@fixture", "ext-a"), { recursive: true });
  writeFileSync(
    join(statusAgent, "npm", "node_modules", "@fixture", "ext-a", "package.json"),
    JSON.stringify({ name: "@fixture/ext-a", version: "1.0.0" }),
  );
  mkdirSync(join(statusLegacy, "@fixture", "skill-b"), { recursive: true });
  writeFileSync(join(statusLegacy, "@fixture", "skill-b", "package.json"), JSON.stringify({ name: "@fixture/skill-b", version: "0.9.0" }));
  writeFileSync(join(statusAgent, "settings.json"), JSON.stringify({ packages: [] }));

  const fallbackQueries = [];
  let legacyCalls = 0;
  const statusResult = await runStatusCheck({
    rootDir: statusRepo,
    concurrency: 4,
    showProgress: false,
    env: { ...process.env, PI_CODING_AGENT_DIR: statusAgent },
    progressStream: createBufferStream(),
    errorStream: createBufferStream(),
    inProcessNpmClientOverride: {
      globalRoot: "",
      async lookupLatest(name) {
        if (name === "@fixture/ext-a") return { status: "ok", version: "1.0.0" };
        if (name === "@fixture/skill-b") return { status: "fallback" };
        if (name === "@fixture/pkg-c") return { status: "not_found" };
        return { status: "fallback" };
      },
    },
    npmViewImpl: async (name) => {
      fallbackQueries.push(name);
      return name === "@fixture/skill-b" ? "1.1.0" : "";
    },
    legacyNpmRootImpl: async () => {
      legacyCalls++;
      return statusLegacy;
    },
  });

  assert.equal(statusResult.discoveredCount, 3);
  assert.deepEqual(fallbackQueries, ["@fixture/skill-b"], "only fallback status should invoke npm view");
  assert.equal(legacyCalls, 1, "legacy root should be queried when managed installs are missing");
  const byName = new Map(statusResult.entries.map((entry) => [entry.name, entry]));
  assert.equal(byName.get("@fixture/ext-a").npmLatestVersion, "1.0.0");
  assert.equal(byName.get("@fixture/skill-b").npmLatestVersion, "1.1.0");
  assert.equal(byName.get("@fixture/skill-b").installedVersion, "0.9.0");
  assert.equal(byName.get("@fixture/pkg-c").npmLatestVersion, "");

  // When all packages exist in managed node_modules, legacy root lookup must be skipped completely.
  const allManagedRepo = join(statusFixture, "repo-managed-only");
  mkdirSync(join(allManagedRepo, "pi-extension-a"), { recursive: true });
  writeFileSync(join(allManagedRepo, "pi-extension-a", "package.json"), JSON.stringify({ name: "@fixture/ext-a", version: "1.0.0" }));
  let skippedLegacyCalls = 0;
  await runStatusCheck({
    rootDir: allManagedRepo,
    concurrency: 2,
    showProgress: false,
    env: { ...process.env, PI_CODING_AGENT_DIR: statusAgent },
    progressStream: createBufferStream(),
    errorStream: createBufferStream(),
    inProcessNpmClientOverride: {
      globalRoot: "",
      async lookupLatest() {
        return { status: "ok", version: "1.0.0" };
      },
    },
    legacyNpmRootImpl: async () => {
      skippedLegacyCalls++;
      return statusLegacy;
    },
  });
  assert.equal(skippedLegacyCalls, 0, "legacy npm root lookup must be skipped when all packages are managed");

  // Real @npmcli/config + pacote integration (auth, scoped registry, 404, 500) + real Pi transitive dep repair test!
  const realNpmRoot = resolveRealNpmRoot();
  const realPiDir = resolveRealPiPackageDir();
  if (realNpmRoot) {
    const packWork = join(fixtureRoot, "pack-work");
    const pkgC = packLocalTarball(packWork, { name: "fixture-dep-c", version: "1.0.0" });
    const pkgB = packLocalTarball(packWork, {
      name: "fixture-dep-b",
      version: "1.0.0",
      dependencies: { "fixture-dep-c": "1.0.0" },
    });
    const pkgA = packLocalTarball(packWork, {
      name: "@local/pi-extension-chain",
      version: "1.0.0",
      dependencies: { "fixture-dep-b": "1.0.0" },
    });
    const pkgD = packLocalTarball(packWork, {
      name: "@local/pi-skill-extra",
      version: "1.0.0",
    });

    const tarballs = new Map([
      [`/-/${pkgC.tgzName}`, pkgC],
      [`/-/${pkgB.tgzName}`, pkgB],
      [`/-/${pkgA.tgzName}`, pkgA],
      [`/-/${pkgD.tgzName}`, pkgD],
    ]);

    let scopedServerPort = 0;
    const scopedServer = http.createServer((req, res) => {
      if (req.url === "/@scoped%2fprivate-pkg" || req.url === "/@scoped%2Fprivate-pkg") {
        if (req.headers.authorization === "Bearer secret-test-token") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ name: "@scoped/private-pkg", "dist-tags": { latest: "9.8.7" }, versions: {} }));
        } else {
          res.writeHead(404, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "Not found" }));
        }
        return;
      }
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "Not found" }));
    });
    await new Promise((resolvePromise) => scopedServer.listen(0, "127.0.0.1", resolvePromise));
    scopedServerPort = scopedServer.address().port;

    let mainPort = 0;
    const makePackument = (pkg) => ({
      name: pkg.manifest.name,
      "dist-tags": { latest: pkg.manifest.version },
      versions: {
        [pkg.manifest.version]: {
          ...pkg.manifest,
          dist: {
            tarball: `http://127.0.0.1:${mainPort}/-/${pkg.tgzName}`,
            shasum: pkg.shasum,
            integrity: pkg.integrity,
          },
        },
      },
    });
    const packagesByPath = new Map([
      ["/fixture-dep-c", pkgC],
      ["/fixture-dep-b", pkgB],
      ["/@local%2fpi-extension-chain", pkgA],
      ["/@local%2Fpi-extension-chain", pkgA],
      ["/@local%2fpi-skill-extra", pkgD],
      ["/@local%2Fpi-skill-extra", pkgD],
    ]);

    const mainServer = http.createServer((req, res) => {
      const tb = tarballs.get(req.url);
      if (tb) {
        res.writeHead(200, { "content-type": "application/octet-stream" });
        res.end(tb.bytes);
        return;
      }
      const pkg = packagesByPath.get(req.url);
      if (pkg) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(makePackument(pkg)));
        return;
      }
      if (req.url === "/@local%2fmissing-pkg" || req.url === "/@local%2Fmissing-pkg") {
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "Not found" }));
        return;
      }
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "Server error" }));
    });
    await new Promise((resolvePromise) => mainServer.listen(0, "127.0.0.1", resolvePromise));
    mainPort = mainServer.address().port;

    try {
      const userConfig = join(fixtureRoot, "test.npmrc");
      writeFileSync(
        userConfig,
        [
          `registry=http://127.0.0.1:${mainPort}/`,
          `@scoped:registry=http://127.0.0.1:${scopedServerPort}/`,
          `//127.0.0.1:${scopedServerPort}/:_authToken=secret-test-token`,
        ].join("\n") + "\n",
        "utf8",
      );
      const cacheDir = join(fixtureRoot, "pacote-cache");
      const registryEnv = {
        ...process.env,
        npm_config_userconfig: userConfig,
        npm_config_cache: cacheDir,
      };
      const client = await loadInProcessNpmClient(realNpmRoot, { cwd: fixtureRoot, env: registryEnv });
      assert.ok(client, "loadInProcessNpmClient should load real npm @npmcli/config + pacote");
      assert.deepEqual(await client.lookupLatest("@local/pi-extension-chain"), { status: "ok", version: "1.0.0" });
      assert.deepEqual(await client.lookupLatest("@scoped/private-pkg"), { status: "ok", version: "9.8.7" });
      assert.deepEqual(await client.lookupLatest("@local/missing-pkg"), { status: "not_found" });
      assert.deepEqual(await client.lookupLatest("@local/error-pkg"), { status: "fallback" });
      console.log("install-pi-add in-process npm client checks passed");

      // Real-boundary end-to-end test using real Pi + real npm against the local HTTP registry:
      // 1) Batched install of two real packages (including transitive chain A -> B -> C)
      // 2) Delete transitive dep C and remove A from settings.json -> installer MUST repair C and re-register A!
      if (realPiDir) {
        const e2eRoot = join(fixtureRoot, "e2e-real-pi");
        const e2eRepo = join(e2eRoot, "repo");
        const e2eAgent = join(e2eRoot, "agent");
        mkdirSync(join(e2eRepo, "pi-extension-chain"), { recursive: true });
        mkdirSync(join(e2eRepo, "pi-skill-extra"), { recursive: true });
        mkdirSync(e2eAgent, { recursive: true });
        writeFileSync(join(e2eRepo, "pi-extension-chain", "package.json"), JSON.stringify(pkgA.manifest));
        writeFileSync(join(e2eRepo, "pi-skill-extra", "package.json"), JSON.stringify(pkgD.manifest));
        writeFileSync(join(e2eAgent, "settings.json"), JSON.stringify({ packages: [] }));

        const e2eEnv = {
          ...registryEnv,
          PI_CODING_AGENT_DIR: e2eAgent,
          PI_NPM_PACKAGES_ROOT: e2eRepo,
        };
        const firstOut = await runInstallerAsync(e2eEnv);
        assert.match(firstOut, /Registered with Pi: 2/);
        assert.equal(existsSync(join(e2eAgent, "npm", "node_modules", "fixture-dep-c", "package.json")), true);
        const settings1 = JSON.parse(readFileSync(join(e2eAgent, "settings.json"), "utf8"));
        assert.deepEqual(settings1.packages, ["npm:@local/pi-extension-chain", "npm:@local/pi-skill-extra"]);

        // Break transitive dependency C and unregister A, keeping A and B on disk.
        rmSync(join(e2eAgent, "npm", "node_modules", "fixture-dep-c"), { recursive: true, force: true });
        writeFileSync(join(e2eAgent, "settings.json"), JSON.stringify({ packages: ["npm:@local/pi-skill-extra"] }));
        assert.equal(existsSync(join(e2eAgent, "npm", "node_modules", "fixture-dep-c", "package.json")), false);

        const repairOut = await runInstallerAsync(e2eEnv);
        assert.match(repairOut, /Registered with Pi: 1/);
        assert.equal(
          existsSync(join(e2eAgent, "npm", "node_modules", "fixture-dep-c", "package.json")),
          true,
          "re-registering an unregistered package with a broken transitive dependency must repair dep C",
        );
        const settings2 = JSON.parse(readFileSync(join(e2eAgent, "settings.json"), "utf8"));
        assert.ok(settings2.packages.includes("npm:@local/pi-extension-chain"));
        console.log("install-pi-add real Pi transitive dependency repair checks passed");
      }
    } finally {
      mainServer.close();
      scopedServer.close();
    }
  }

  // ---------------------------------------------------------------------------
  // 4. Helper install plan: batching, settings-error fallback, partial-failure fallback
  // ---------------------------------------------------------------------------
  const fakePiDir = join(fixtureRoot, "fake-pi-pkg");
  createFakePiPackage(fakePiDir);

  const installFixtureAgent = join(fixtureRoot, "batch-agent");
  const installLogDir = join(fixtureRoot, "batch-logs");
  const batchLogFile = join(fixtureRoot, "batch-calls.jsonl");
  mkdirSync(installFixtureAgent, { recursive: true });
  mkdirSync(installLogDir, { recursive: true });
  writeFileSync(join(installFixtureAgent, "settings.json"), JSON.stringify({ packages: [] }), "utf8");

  const prevBatchLog = process.env.PI_TEST_BATCH_LOG;
  process.env.PI_TEST_BATCH_LOG = batchLogFile;
  try {
    // Case A: Multiple packages install in ONE single installNpmBatch call and persist to settings.json.
    const outA = createBufferStream();
    const seqCallsA = [];
    const summaryA = await runInstallPlan({
      items: [
        {
          packageName: "@fixture/already-installed",
          resultCategory: "registered",
          resultEntry: "@fixture/already-installed@1.0.0",
          actionDescription: "registering with Pi at 1.0.0; files already present at 1.0.0",
        },
        {
          packageName: "@fixture/fresh-one",
          resultCategory: "registered",
          resultEntry: "@fixture/fresh-one@2.0.0",
          actionDescription: "registering with Pi at 2.0.0",
        },
        {
          packageName: "@fixture/update-two",
          resultCategory: "updated",
          resultEntry: "@fixture/update-two (1.5.0 -> 2.0.0)",
          actionDescription: "updating 1.5.0 -> 2.0.0",
        },
      ],
      agentDir: installFixtureAgent,
      logDir: installLogDir,
      stdout: outA,
      piPackageDirOverride: fakePiDir,
      singleInstallImpl: async (item) => {
        seqCallsA.push(item.packageName);
        return { ok: true, exitCode: 0, logPath: "" };
      },
    });
    assert.equal(seqCallsA.length, 0, "batched install should not fall back when batch succeeds");
    assert.equal(summaryA.registered.length, 2);
    assert.equal(summaryA.updated.length, 1);
    assert.equal(summaryA.failed.length, 0);
    const batchCalls = readFileSync(batchLogFile, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    assert.equal(batchCalls.length, 1, "must run a single installNpmBatch call");
    assert.deepEqual(batchCalls[0].specs, [
      "@fixture/already-installed@latest",
      "@fixture/fresh-one@latest",
      "@fixture/update-two@latest",
    ]);
    assert.equal(batchCalls[0].commandOutput, "capture");
    const savedSettings = JSON.parse(readFileSync(join(installFixtureAgent, "settings.json"), "utf8"));
    assert.deepEqual(savedSettings.packages, [
      "npm:@fixture/already-installed",
      "npm:@fixture/fresh-one",
      "npm:@fixture/update-two",
    ]);

    // Case B: Multi-package batch failure -> automatic per-package fallback isolates only the broken package.
    process.env.PI_TEST_BATCH_FAIL_CODE = "19";
    const outB = createBufferStream();
    const fallbackItemsB = [];
    const summaryB = await runInstallPlan({
      items: [
        {
          packageName: "@fixture/good-1",
          resultCategory: "registered",
          resultEntry: "@fixture/good-1@2.0.0",
          actionDescription: "registering with Pi at 2.0.0",
        },
        {
          packageName: "@fixture/broken-2",
          resultCategory: "registered",
          resultEntry: "@fixture/broken-2@2.0.0",
          actionDescription: "registering with Pi at 2.0.0",
        },
      ],
      agentDir: installFixtureAgent,
      logDir: installLogDir,
      stdout: outB,
      piPackageDirOverride: fakePiDir,
      singleInstallImpl: async (item, logPath) => {
        fallbackItemsB.push(item.packageName);
        if (item.packageName === "@fixture/broken-2") {
          writeFileSync(logPath, "broken-2 failed\n", "utf8");
          return { ok: false, exitCode: 42, logPath };
        }
        return { ok: true, exitCode: 0, logPath };
      },
    });
    assert.deepEqual(fallbackItemsB, ["@fixture/good-1", "@fixture/broken-2"]);
    assert.deepEqual(summaryB.registered, ["@fixture/good-1@2.0.0"]);
    assert.equal(summaryB.failed.length, 1);
    assert.equal(summaryB.failed[0].packageName, "@fixture/broken-2");
    assert.equal(summaryB.failed[0].exitCode, 42);
    assert.match(outB.toString(), /\[PASS\] @fixture\/good-1/);
    assert.match(outB.toString(), /\[FAILED\] @fixture\/broken-2.*exit code 42/);

    // Case C: Single-package batch failure reports exact exit code without redundant retry.
    const outC = createBufferStream();
    let seqCallsC = 0;
    const summaryC = await runInstallPlan({
      items: [
        {
          packageName: "@fixture/solo-broken",
          resultCategory: "new",
          resultEntry: "@fixture/solo-broken@2.0.0",
          actionDescription: "target version 2.0.0",
        },
      ],
      agentDir: installFixtureAgent,
      logDir: installLogDir,
      stdout: outC,
      piPackageDirOverride: fakePiDir,
      singleInstallImpl: async () => {
        seqCallsC++;
        return { ok: false, exitCode: 1, logPath: "" };
      },
    });
    assert.equal(seqCallsC, 0, "single-package batch failure should not run a redundant retry");
    assert.equal(summaryC.failed.length, 1);
    assert.equal(summaryC.failed[0].exitCode, 19);
    assert.match(readFileSync(summaryC.failed[0].logPath, "utf8"), /simulated batch error detail/);
    delete process.env.PI_TEST_BATCH_FAIL_CODE;

    // Case D: Missing installed manifest after batch install falls back only for the missing package.
    process.env.PI_TEST_BATCH_SKIP_WRITE = "@fixture/ghost-pkg";
    const fallbackItemsD = [];
    const summaryD = await runInstallPlan({
      items: [
        {
          packageName: "@fixture/real-pkg",
          resultCategory: "registered",
          resultEntry: "@fixture/real-pkg@2.0.0",
          actionDescription: "registering with Pi at 2.0.0",
        },
        {
          packageName: "@fixture/ghost-pkg",
          resultCategory: "registered",
          resultEntry: "@fixture/ghost-pkg@2.0.0",
          actionDescription: "registering with Pi at 2.0.0",
        },
      ],
      agentDir: installFixtureAgent,
      logDir: installLogDir,
      stdout: createBufferStream(),
      piPackageDirOverride: fakePiDir,
      singleInstallImpl: async (item, logPath) => {
        fallbackItemsD.push(item.packageName);
        return { ok: true, exitCode: 0, logPath };
      },
    });
    delete process.env.PI_TEST_BATCH_SKIP_WRITE;
    assert.deepEqual(fallbackItemsD, ["@fixture/ghost-pkg"]);
    assert.equal(summaryD.registered.length, 2);

    // Case E: SettingsManager flush error triggers sequential fallback.
    process.env.PI_TEST_SETTINGS_ERROR = "1";
    const fallbackItemsE = [];
    await runInstallPlan({
      items: [
        {
          packageName: "@fixture/settings-err-pkg",
          resultCategory: "registered",
          resultEntry: "@fixture/settings-err-pkg@2.0.0",
          actionDescription: "registering with Pi at 2.0.0",
        },
      ],
      agentDir: installFixtureAgent,
      logDir: installLogDir,
      stdout: createBufferStream(),
      piPackageDirOverride: fakePiDir,
      singleInstallImpl: async (item, logPath) => {
        fallbackItemsE.push(item.packageName);
        return { ok: true, exitCode: 0, logPath };
      },
    });
    delete process.env.PI_TEST_SETTINGS_ERROR;
    assert.deepEqual(fallbackItemsE, ["@fixture/settings-err-pkg"]);

    // Case F: PI_INSTALL_SEQUENTIAL=1 bypasses batching.
    const seqCallsF = [];
    await runInstallPlan({
      items: [
        {
          packageName: "@fixture/seq-only",
          resultCategory: "new",
          resultEntry: "@fixture/seq-only@2.0.0",
          actionDescription: "target version 2.0.0",
        },
      ],
      agentDir: installFixtureAgent,
      logDir: installLogDir,
      env: { ...process.env, PI_INSTALL_SEQUENTIAL: "1" },
      stdout: createBufferStream(),
      singleInstallImpl: async (item, logPath) => {
        seqCallsF.push(item.packageName);
        return { ok: true, exitCode: 0, logPath };
      },
    });
    assert.deepEqual(seqCallsF, ["@fixture/seq-only"]);
    console.log("install-pi-add batch install and fallback checks passed");
  } finally {
    if (prevBatchLog === undefined) delete process.env.PI_TEST_BATCH_LOG;
    else process.env.PI_TEST_BATCH_LOG = prevBatchLog;
    delete process.env.PI_TEST_BATCH_FAIL_CODE;
    delete process.env.PI_TEST_BATCH_SKIP_WRITE;
    delete process.env.PI_TEST_SETTINGS_ERROR;
  }

  console.log("install-pi-add registration checks passed");
} finally {
  rmSync(fixtureRoot, { recursive: true, force: true });
}
