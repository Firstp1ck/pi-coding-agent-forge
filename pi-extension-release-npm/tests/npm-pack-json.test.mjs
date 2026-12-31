import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const bumpScript = path.join(packageRoot, "bump-package-versions.sh");
const cwd = await mkdtemp(path.join(os.tmpdir(), "pi-release-npm-pack-json-"));

try {
  const packageName = "@test/npm12-shape";
  const packageDir = path.join(cwd, "npm12-shape");
  const remotePackageDir = path.join(cwd, "remote", "package");
  const fakeBin = path.join(cwd, "bin");
  const packageJson = `${JSON.stringify({ name: packageName, version: "1.0.0", files: ["index.js"] }, null, 2)}\n`;

  await mkdir(packageDir, { recursive: true });
  await mkdir(remotePackageDir, { recursive: true });
  await mkdir(fakeBin, { recursive: true });
  await writeFile(path.join(packageDir, "package.json"), packageJson);
  await writeFile(path.join(packageDir, "index.js"), "export const value = 1;\n");
  await writeFile(path.join(remotePackageDir, "package.json"), packageJson);
  await writeFile(path.join(remotePackageDir, "index.js"), "export const value = 1;\n");

  const tarball = path.join(cwd, "test-npm12-shape-1.0.0.tgz");
  const packed = spawnSync("tar", ["-czf", tarball, "-C", path.join(cwd, "remote"), "package"], {
    encoding: "utf8",
  });
  assert.equal(packed.status, 0, packed.stderr);

  const fakeNpm = path.join(fakeBin, "npm");
  await writeFile(fakeNpm, `#!/bin/sh
set -eu
case "$1" in
  view)
    printf '"1.0.0"\\n'
    ;;
  pack)
    case " $* " in
      *" --dry-run "*)
        cat <<'JSON'
{"${packageName}":{"name":"${packageName}","version":"1.0.0","files":[{"path":"index.js"},{"path":"package.json"}]}}
JSON
        ;;
      *)
        cp "$FAKE_REMOTE_TARBALL" "$PWD/test-npm12-shape-1.0.0.tgz"
        printf 'test-npm12-shape-1.0.0.tgz\\n'
        ;;
    esac
    ;;
  *)
    printf 'unexpected fake npm command: %s\\n' "$*" >&2
    exit 2
    ;;
esac
`);
  await chmod(fakeNpm, 0o755);

  const result = spawnSync("bash", [bumpScript, "--target", path.basename(packageDir)], {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${fakeBin}${path.delimiter}${process.env.PATH ?? ""}`,
      PI_NPM_PACKAGES_ROOT: cwd,
      FAKE_REMOTE_TARBALL: tarball,
    },
  });

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /publishable changes vs npm: no/u);
  assert.match(result.stdout, /action: unchanged \(no publishable changes\)/u);
  assert.match(result.stdout, /errors: 0/u);

  // A Pi Roam plugin gets the version in both files, also through a linked extension, and a second run changes nothing.
  const schema = "https://pi.dev/schemas/pi-roam-plugin.schema.json";
  const plugin = (version) => `{\n\t"$schema": "${schema}",\n\t"name": "test.plugin",\n\t"version": "${version}"\n}\n`;
  const manifest = (version) =>
    `{\n\t"name": "${packageName}",\n\t"version": "${version}",\n\t"files": ["index.js"]\n}\n`;
  await writeFile(path.join(packageDir, "index.js"), "export const value = 2;\n");
  await symlink(packageRoot, path.join(cwd, "linked"));
  const read = (file) => readFile(path.join(packageDir, file), "utf8");
  for (const [local, script] of [["1.0.0", path.join(cwd, "linked", "bump-package-versions.sh")], ["1.0.1", bumpScript]]) {
    await writeFile(path.join(packageDir, "package.json"), manifest(local));
    await writeFile(path.join(packageDir, "plugin.json"), plugin("0.9.0"));
    for (const apply of [false, true, true]) {
      const bumped = spawnSync("bash", [script, "--target", path.basename(packageDir), ...(apply ? ["--apply"] : [])], {
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${fakeBin}${path.delimiter}${process.env.PATH ?? ""}`,
          PI_NPM_PACKAGES_ROOT: cwd,
          FAKE_REMOTE_TARBALL: tarball,
        },
      });
      assert.equal(bumped.status, 0, bumped.stderr || bumped.stdout);
      assert.equal(await read("package.json"), manifest(apply ? "1.0.1" : local));
      assert.equal(await read("plugin.json"), plugin(apply ? "1.0.1" : "0.9.0"));
    }
  }
  console.log("npm-pack-json.test.mjs passed");
} finally {
  await rm(cwd, { recursive: true, force: true });
}
