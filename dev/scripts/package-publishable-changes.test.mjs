import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { artifact, equalArtifacts } from "../../pi-extension-release-npm/release/artifact.mjs";

const artifactExclusions = [
  "!**/.mypy_cache", "!**/.ruff_cache", "!**/.cache", "!**/.eslintcache",
  "!**/*.tsbuildinfo", "!**/.nyc_output", "!**/.coverage", "!**/.coverage.*",
  "!**/coverage", "!**/coverage.xml", "!**/test-results", "!**/playwright-report",
  "!**/*.bak", "!**/*.tmp", "!**/*~", "!**/.*.swo", "!**/*.rej", "!**/*.log",
  "!**/Thumbs.db", "!**/desktop.ini", "!**/.idea", "!**/.vscode",
  "!**/.venv", "!**/.tox", "!**/.env", "!**/.env.local", "!**/.env.*.local",
  "!**/handoffs", "!**/plans/archive",
];
const generatedSamples = [
  ".mypy_cache/cache.json", ".ruff_cache/cache.bin", ".cache/tool-cache", ".eslintcache",
  "tsconfig.tsbuildinfo", ".nyc_output/results.json", ".coverage", ".coverage.machine",
  "coverage/lcov.info", "coverage.xml", "test-results/result.txt", "playwright-report/index.html",
  "source.js.bak", "source.js.tmp", "source.js~", ".source.js.swo", "source.js.rej", "debug.log",
  "Thumbs.db", "desktop.ini", ".idea/workspace.xml", ".vscode/settings.json",
  ".venv/pyvenv.cfg", ".tox/state", ".env", ".env.local", ".env.production.local",
  "handoffs/summary.md", "plans/archive/done.md",
];
const pythonExclusions = ["!**/__pycache__", "!**/*.py[cod]", "!**/*$py.class", "!**/.pytest_cache"];
const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const helperPath = path.join(scriptDirectory, "package-publishable-changes.sh");

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    timeout: 120_000,
    maxBuffer: 8 * 1024 * 1024,
    ...options,
  });
  assert.equal(result.status, 0, [result.error?.message, result.stderr, result.stdout].filter(Boolean).join("\n"));
  return result.stdout.trim();
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function packFixture(realNpm, packageDirectory, destination) {
  fs.mkdirSync(destination, { recursive: true });
  const filename = run("bash", ["-c", 'exec "$REAL_NPM" "$@"', "pack-fixture", "pack", "--silent", "--pack-destination", destination], {
    cwd: packageDirectory,
    env: { ...process.env, REAL_NPM: realNpm },
  }).split(/\r?\n/u).at(-1);
  assert.ok(filename);
  return path.join(destination, filename);
}

function comparePackage(packageDirectory, packageName, version, env, helper = helperPath) {
  return run("bash", ["-c", 'source "$1"; package_has_publishable_changes "$2" "$3" "$4"', "compare-package", helper, packageDirectory, packageName, version], { env });
}

test("pack lifecycle packages compare generated publish artifacts", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "publishable-lifecycle-test-"));
  try {
    const realNpm = run("bash", ["-lc", "command -v npm"]);
    const packageDirectory = path.join(root, "lifecycle-package");
    const remoteDirectory = path.join(root, "remote");
    const binDirectory = path.join(root, "bin");
    fs.mkdirSync(packageDirectory, { recursive: true });
    fs.mkdirSync(binDirectory, { recursive: true });

    writeJson(path.join(packageDirectory, "package.json"), {
      name: "@test/lifecycle-package",
      version: "1.0.0",
      type: "module",
      files: ["index.js", "resources"],
      scripts: {
        prepack: "node stage.mjs",
        postpack: "node stage.mjs --clean",
      },
    });
    fs.writeFileSync(path.join(packageDirectory, "index.js"), "export const value = true;\n", "utf8");
    fs.writeFileSync(path.join(packageDirectory, "canonical.txt"), "published resource\n", "utf8");
    fs.writeFileSync(path.join(packageDirectory, "stage.mjs"), `
import fs from "node:fs";
import path from "node:path";
const resources = path.resolve("resources");
if (process.argv.includes("--clean")) {
  fs.rmSync(resources, { recursive: true, force: true });
} else {
  fs.mkdirSync(resources, { recursive: true });
  fs.copyFileSync("canonical.txt", path.join(resources, "generated.txt"));
}
`, "utf8");

    const remoteTarball = packFixture(realNpm, packageDirectory, remoteDirectory);
    assert.equal(fs.existsSync(path.join(packageDirectory, "resources")), false);

    const npmWrapper = path.join(binDirectory, "npm");
    fs.writeFileSync(npmWrapper, `#!/usr/bin/env bash
set -euo pipefail
if [[ "\${1:-}" == "pack" && "\${2:-}" == "@test/lifecycle-package@1.0.0" ]]; then
  cp "$REMOTE_TARBALL" .
  basename "$REMOTE_TARBALL"
  exit 0
fi
exec "$REAL_NPM" "$@"
`, "utf8");
    fs.chmodSync(npmWrapper, 0o755);

    const env = {
      ...process.env,
      PATH: `${binDirectory}${path.delimiter}${process.env.PATH || ""}`,
      REAL_NPM: realNpm,
      REMOTE_TARBALL: remoteTarball,
      npm_config_cache: path.join(root, "npm-cache"),
    };

    assert.equal(comparePackage(packageDirectory, "@test/lifecycle-package", "1.0.0", env), "no");
    assert.equal(fs.existsSync(path.join(packageDirectory, "resources")), false);

    fs.writeFileSync(path.join(packageDirectory, "canonical.txt"), "changed resource\n", "utf8");
    assert.equal(comparePackage(packageDirectory, "@test/lifecycle-package", "1.0.0", env), "yes");
    assert.equal(fs.existsSync(path.join(packageDirectory, "resources")), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

for (const helper of [helperPath, path.resolve(scriptDirectory, "../../pi-extension-release-npm/package-publishable-changes.sh")]) {
test(`packages without pack hooks retain the source-file fast path with ${path.relative(scriptDirectory, helper)}`, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "publishable-fast-path-test-"));
  try {
    const realNpm = run("bash", ["-lc", "command -v npm"]);
    const packageDirectory = path.join(root, "plain-package");
    const remoteDirectory = path.join(root, "remote");
    const binDirectory = path.join(root, "bin");
    fs.mkdirSync(packageDirectory, { recursive: true });
    fs.mkdirSync(binDirectory, { recursive: true });

    writeJson(path.join(packageDirectory, "package.json"), {
      name: "@test/plain-package",
      version: "1.0.0",
      type: "module",
      files: ["index.js", "fallback.js", "plugin.json", "binary data.bin", "skills", ...pythonExclusions, ...artifactExclusions],
      dependencies: { alpha: "^1.0.0", beta: "^2.0.0" },
      exports: { ".": { import: "./index.js", default: "./fallback.js" } },
      imports: { "#entry": { node: "./index.js", default: "./fallback.js" } },
    });
    fs.writeFileSync(path.join(packageDirectory, "index.js"), "export const value = true;\n", "utf8");
    fs.writeFileSync(path.join(packageDirectory, "binary data.bin"), Buffer.from([0, 255, 10]));
    fs.writeFileSync(path.join(packageDirectory, "fallback.js"), "export const value = false;\n");
    fs.writeFileSync(path.join(packageDirectory, "README.md"), "# Example\n");
    const pluginPath = path.join(packageDirectory, "plugin.json");
    const plugin = { $schema: "https://pi.dev/schemas/pi-roam-plugin.schema.json", name: "test.plugin", version: "0.9.0" };
    writeJson(pluginPath, plugin);
    const remoteTarball = packFixture(realNpm, packageDirectory, remoteDirectory);

    const npmLog = path.join(root, "npm.log");
    const npmWrapper = path.join(binDirectory, "npm");
    fs.writeFileSync(npmWrapper, `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "$NPM_LOG"
if [[ "\${FAKE_UNREADABLE_LIST:-}" == 1 && " $* " == *" --dry-run "* ]]; then
  printf '%s\\n' '{"files":[{"path":"index.js"},{"path":"fallback.js"},{"path":"plugin.json"},{"path":"README.md"},{"path":"package.json"},{"path":"binary data.bin"}]}'
  exit 0
fi
if [[ "\${1:-}" == "pack" && "\${2:-}" == "@test/plain-package@1.0.0" ]]; then
  cp "$REMOTE_TARBALL" .
  basename "$REMOTE_TARBALL"
  exit 0
fi
exec "$REAL_NPM" "$@"
`, "utf8");
    fs.chmodSync(npmWrapper, 0o755);

    const env = {
      ...process.env,
      PATH: `${binDirectory}${path.delimiter}${process.env.PATH || ""}`,
      REAL_NPM: realNpm,
      REMOTE_TARBALL: remoteTarball,
      NPM_LOG: npmLog,
      npm_config_cache: path.join(root, "npm-cache"),
    };

    writeJson(path.join(packageDirectory, "package.json"), {
      name: "@test/plain-package",
      version: "1.0.1",
      type: "module",
      files: ["index.js", "fallback.js", "plugin.json", "binary data.bin", "skills", ...pythonExclusions, ...artifactExclusions],
      dependencies: { alpha: "^1.0.0", beta: "^2.0.0" },
      exports: { ".": { import: "./index.js", default: "./fallback.js" } },
      imports: { "#entry": { node: "./index.js", default: "./fallback.js" } },
    });
    const scripts = path.join(packageDirectory, "skills", "example", "scripts");
    for (const file of [...generatedSamples, "__pycache__/helper.cpython-314.pyc", ".pytest_cache/v/cache/nodeids", "helper.pyc", "helper.pyo", "helper.pyd", "helper$py.class"]) {
      const cache = path.join(scripts, file);
      fs.mkdirSync(path.dirname(cache), { recursive: true });
      fs.writeFileSync(cache, "generated");
    }
    assert.equal(comparePackage(packageDirectory, "@test/plain-package", "1.0.0", env, helper), "no");
    fs.writeFileSync(path.join(scripts, "helper.py"), "print(42)\n");
    assert.equal(comparePackage(packageDirectory, "@test/plain-package", "1.0.0", env, helper), "yes");
    fs.unlinkSync(path.join(scripts, "helper.py"));
    writeJson(pluginPath, { ...plugin, version: "1.0.1" });
    assert.equal(comparePackage(packageDirectory, "@test/plain-package", "1.0.0", env, helper), "no", "Pi Roam plugin version");
    writeJson(pluginPath, { ...plugin, title: "Changed" });
    assert.equal(comparePackage(packageDirectory, "@test/plain-package", "1.0.0", env, helper), "yes", "Pi Roam plugin title");
    writeJson(pluginPath, { name: "test.plugin", version: "0.9.0" });
    assert.equal(comparePackage(packageDirectory, "@test/plain-package", "1.0.0", env, helper), "yes", "another tool's plugin.json");
    writeJson(pluginPath, plugin);
    const manifestPath = path.join(packageDirectory, "package.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    writeJson(manifestPath, Object.fromEntries(Object.entries(manifest).reverse()));
    assert.equal(comparePackage(packageDirectory, "@test/plain-package", "1.0.0", env, helper), "no", "top-level object order");
    writeJson(manifestPath, { ...manifest, dependencies: { beta: "^2.0.0", alpha: "^1.0.0" } });
    assert.equal(comparePackage(packageDirectory, "@test/plain-package", "1.0.0", env, helper), "no", "dependency object order");
    writeJson(manifestPath, { ...manifest, exports: { ".": { default: "./fallback.js", import: "./index.js" } } });
    assert.equal(comparePackage(packageDirectory, "@test/plain-package", "1.0.0", env, helper), "yes", "conditional export order");
    writeJson(manifestPath, { ...manifest, imports: { "#entry": { default: "./fallback.js", node: "./index.js" } } });
    assert.equal(comparePackage(packageDirectory, "@test/plain-package", "1.0.0", env, helper), "yes", "conditional import order");
    writeJson(manifestPath, { ...manifest, dependencies: { ...manifest.dependencies, alpha: "^1.1.0" } });
    assert.equal(comparePackage(packageDirectory, "@test/plain-package", "1.0.0", env, helper), "yes", "dependency value");
    writeJson(manifestPath, { ...manifest, scripts: { postinstall: "node index.js" } });
    assert.equal(comparePackage(packageDirectory, "@test/plain-package", "1.0.0", env, helper), "yes", "installation hook");
    writeJson(manifestPath, { ...manifest, files: [...manifest.files].reverse() });
    assert.equal(comparePackage(packageDirectory, "@test/plain-package", "1.0.0", env, helper), "yes", "array order");
    writeJson(manifestPath, manifest);
    fs.writeFileSync(path.join(packageDirectory, "README.md"), "# Changed example\n");
    assert.equal(comparePackage(packageDirectory, "@test/plain-package", "1.0.0", env, helper), "yes", "Markdown content");
    fs.writeFileSync(path.join(packageDirectory, "README.md"), "# Example\n");
    fs.writeFileSync(path.join(packageDirectory, "index.js"), "export const value = true;\r\n");
    assert.equal(comparePackage(packageDirectory, "@test/plain-package", "1.0.0", env, helper), "yes", "text bytes");
    fs.writeFileSync(path.join(packageDirectory, "index.js"), "export const value = true;\n");
    assert.match(fs.readFileSync(npmLog, "utf8"), /--dry-run --json --ignore-scripts/u);
    assert.doesNotMatch(fs.readFileSync(npmLog, "utf8"), /--pack-destination/u);

    fs.writeFileSync(path.join(packageDirectory, "binary data.bin"), Buffer.from([0, 254, 10]));
    assert.equal(comparePackage(packageDirectory, "@test/plain-package", "1.0.0", env, helper), "yes");
    fs.writeFileSync(path.join(packageDirectory, "binary data.bin"), Buffer.from([0, 255, 10]));

    fs.writeFileSync(path.join(packageDirectory, "index.js"), "export const value = false;\n", "utf8");
    assert.equal(comparePackage(packageDirectory, "@test/plain-package", "1.0.0", env, helper), "yes");

    fs.writeFileSync(path.join(packageDirectory, "index.js"), "export const value = true;\n", "utf8");
    writeJson(manifestPath, { ...manifest, description: "Changed metadata" });
    assert.equal(comparePackage(packageDirectory, "@test/plain-package", "1.0.0", env, helper), "yes");
    writeJson(manifestPath, { ...manifest, files: ["index.js", "extra file.bin"] });
    fs.writeFileSync(path.join(packageDirectory, "extra file.bin"), Buffer.from([0, 255, 10]));
    assert.equal(comparePackage(packageDirectory, "@test/plain-package", "1.0.0", env, helper), "yes");
    writeJson(manifestPath, manifest);
    fs.unlinkSync(path.join(packageDirectory, "index.js"));
    assert.equal(comparePackage(packageDirectory, "@test/plain-package", "1.0.0", env, helper), "yes");
    assert.equal(comparePackage(packageDirectory, "@test/plain-package", "1.0.0", { ...env, FAKE_UNREADABLE_LIST: "1" }, helper), "unknown");
    fs.writeFileSync(path.join(packageDirectory, "index.js"), "export const value = true;\n");
    fs.writeFileSync(manifestPath, "{invalid json");
    assert.equal(comparePackage(packageDirectory, "@test/plain-package", "1.0.0", { ...env, FAKE_UNREADABLE_LIST: "1" }, helper), "unknown");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

}

test("publishable packages exclude generated artifacts from npm archives", () => {
  const root = path.resolve(scriptDirectory, "../..");
  const missing = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const file = path.join(root, entry.name, "package.json");
    if (!fs.existsSync(file)) continue;
    const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
    if (manifest.private) continue;
    if (![...pythonExclusions, ...artifactExclusions].every(pattern => manifest.files?.includes(pattern))) missing.push(entry.name);
  }
  assert.deepEqual(missing, [], "Missing generated artifact exclusions in package.json files");
});

test("all package tarballs stay identical after generating local artifacts", { timeout: 120_000 }, async () => {
  const repository = path.resolve(scriptDirectory, "../..");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "package-artifact-exclusions-"));
  try {
    const source = path.join(root, "source");
    fs.mkdirSync(source);
    const packages = fs.readdirSync(repository, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && !entry.name.startsWith(".") && fs.existsSync(path.join(repository, entry.name, "package.json")))
      .map(entry => entry.name);
    const tracked = run("git", ["ls-files", "-z", "--", ...packages], { cwd: repository }).split("\0").filter(Boolean);
    for (const file of tracked) {
      const destination = path.join(source, file);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.copyFileSync(path.join(repository, file), destination);
    }
    const packAll = async (label) => {
      const destination = path.join(root, label);
      fs.mkdirSync(destination);
      const output = JSON.parse(run("npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", destination, ...packages.map(name => path.join(source, name))], { cwd: root }));
      const reports = Array.isArray(output) ? output : Object.values(output);
      const result = new Map();
      for (const report of reports) result.set(report.name, await artifact(path.join(destination, report.filename)));
      assert.equal(result.size, packages.length);
      return result;
    };
    const clean = await packAll("clean");
    for (const directory of packages) {
      const packageRoot = path.join(source, directory);
      const manifest = JSON.parse(fs.readFileSync(path.join(packageRoot, "package.json"), "utf8"));
      const folders = new Set([packageRoot]);
      for (const file of clean.get(manifest.name).files.keys()) {
        let folder = path.dirname(path.join(packageRoot, file));
        while (folder !== packageRoot) {
          folders.add(folder);
          folder = path.dirname(folder);
        }
      }
      for (const folder of folders) {
        for (const sample of generatedSamples) {
          const file = path.join(folder, sample);
          if (fs.existsSync(file)) continue;
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(file, "generated artifact");
        }
      }
    }
    const dirty = await packAll("dirty");
    for (const [name, expected] of clean) {
      assert(equalArtifacts(expected, dirty.get(name)), `${name}: local artifacts changed the npm tarball`);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
