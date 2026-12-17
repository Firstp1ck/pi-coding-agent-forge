import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { resolveNpmCommandInvocation } from "../lib/npm-command.mjs";
import {
  probeBunGlobalNodeModulesRoots,
  probeNpmGlobalNodeModulesRoot,
  resolveOptionalPackageNodeModulesRoots,
} from "../lib/server/optional-package-roots.mjs";

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function realRunCommand(command, args, { env = {}, timeoutMs = 5_000 } = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      env: { ...process.env, ...env, LC_ALL: "C" },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish({ exitCode: undefined, stdout, stderr, timedOut: true });
    }, timeoutMs);
    child.stdout.on("data", (chunk) => { stdout += String(chunk); });
    child.stderr.on("data", (chunk) => { stderr += String(chunk); });
    child.on("error", (error) => {
      finish({ exitCode: undefined, stdout, stderr: error.message, error: error.message, errorCode: error?.code });
    });
    child.on("close", (exitCode) => finish({ exitCode, stdout, stderr, timedOut: false }));
  });
}

test("npm and Bun root probes launch in parallel without bun --version and keep deterministic priority order", async () => {
  const npmGate = deferred();
  const bunGate = deferred();
  const calls = [];

  const runCommand = (command, args) => {
    calls.push({ command, args });
    if (command === "bun") return bunGate.promise;
    return npmGate.promise;
  };

  const pending = resolveOptionalPackageNodeModulesRoots({
    staticRoots: ["/opt/static-a/node_modules", "/opt/static-b/node_modules"],
    homeDir: "/home/alice",
    platform: "linux",
    resolveNpmInvocation: (args) => ({ command: "npm", args }),
    runCommand,
  });

  // Both probes must already be in flight before either settles.
  assert.deepEqual(calls, [
    { command: "npm", args: ["root", "-g"] },
    { command: "bun", args: ["pm", "bin", "-g"] },
  ]);
  assert.equal(
    calls.some((call) => call.args.includes("--version")),
    false,
    "must not run an extra bun --version existence subprocess",
  );

  // Settle Bun BEFORE npm to prove output ordering stays deterministic: static -> npm -> bun.
  bunGate.resolve({ exitCode: 0, timedOut: false, stdout: "/srv/bun/bin\n", stderr: "" });
  npmGate.resolve({ exitCode: 0, timedOut: false, stdout: "/usr/local/lib/node_modules\n", stderr: "" });

  const roots = await pending;
  assert.deepEqual(roots, [
    "/opt/static-a/node_modules",
    "/opt/static-b/node_modules",
    "/usr/local/lib/node_modules",
    "/home/alice/.bun/install/global/node_modules",
    "/srv/bun/install/global/node_modules",
  ]);
});

test("absent Bun contributes no roots while failing or timing-out Bun keeps default global root", async () => {
  const absent = await probeBunGlobalNodeModulesRoots({
    homeDir: "/home/alice",
    platform: "linux",
    runCommand: async () => ({
      exitCode: undefined,
      stdout: "",
      stderr: "spawn bun ENOENT",
      error: "spawn bun ENOENT",
      errorCode: "ENOENT",
    }),
  });
  assert.deepEqual(absent, []);

  const absentNoCode = await probeBunGlobalNodeModulesRoots({
    homeDir: "/home/alice",
    platform: "linux",
    runCommand: async () => ({
      exitCode: undefined,
      stdout: "",
      stderr: "spawn failed",
      error: "spawn failed",
    }),
  });
  assert.deepEqual(absentNoCode, []);

  const failedExit = await probeBunGlobalNodeModulesRoots({
    homeDir: "/home/alice",
    platform: "linux",
    runCommand: async () => ({
      exitCode: 1,
      timedOut: false,
      stdout: "",
      stderr: "bun pm failed",
    }),
  });
  assert.deepEqual(failedExit, ["/home/alice/.bun/install/global/node_modules"]);

  const timedOut = await probeBunGlobalNodeModulesRoots({
    homeDir: "/home/alice",
    platform: "linux",
    runCommand: async () => ({
      exitCode: undefined,
      timedOut: true,
      stdout: "",
      stderr: "",
    }),
  });
  assert.deepEqual(timedOut, ["/home/alice/.bun/install/global/node_modules"]);

  const npmAbsent = await probeNpmGlobalNodeModulesRoot({
    resolveNpmInvocation: (args) => ({ command: "npm", args }),
    runCommand: async () => ({ exitCode: undefined, error: "ENOENT", errorCode: "ENOENT", stdout: "", stderr: "" }),
  });
  assert.equal(npmAbsent, null);
});

test("Windows root probing normalizes paths, deduplicates case-insensitively, and keeps npm node-cli resolution", async () => {
  const npmCli = "C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js";
  const invocations = [];
  const roots = await resolveOptionalPackageNodeModulesRoots({
    staticRoots: ["C:\\Users\\Alice\\AppData\\Roaming\\npm\\node_modules"],
    homeDir: "C:\\Users\\Alice",
    platform: "win32",
    resolveNpmInvocation: (args) => resolveNpmCommandInvocation(args, {
      platform: "win32",
      execPath: "C:\\Program Files\\nodejs\\node.exe",
      env: { Path: "C:\\Program Files\\nodejs" },
      existsSync: (candidate) => candidate === npmCli,
    }),
    runCommand: async (command, args) => {
      invocations.push({ command, args });
      if (command === "bun") {
        // Forward-slash Windows output with different case matching default Bun root.
        return { exitCode: 0, timedOut: false, stdout: "c:/users/alice/.bun/bin\r\n", stderr: "" };
      }
      return { exitCode: 0, timedOut: false, stdout: "c:\\users\\alice\\appdata\\roaming\\npm\\node_modules\r\n", stderr: "" };
    },
  });

  assert.deepEqual(invocations, [
    { command: "C:\\Program Files\\nodejs\\node.exe", args: [npmCli, "root", "-g"] },
    { command: "bun", args: ["pm", "bin", "-g"] },
  ]);
  assert.deepEqual(roots, [
    "C:\\Users\\Alice\\AppData\\Roaming\\npm\\node_modules",
    "C:\\Users\\Alice\\.bun\\install\\global\\node_modules",
  ]);

  // Distinct Windows custom Bun bin dir is added alongside default root.
  const customWinBun = await probeBunGlobalNodeModulesRoots({
    homeDir: "C:\\Users\\Alice",
    platform: "win32",
    runCommand: async () => ({ exitCode: 0, timedOut: false, stdout: "D:\\Tools\\Bun\\bin\r\n", stderr: "" }),
  });
  assert.deepEqual(customWinBun, [
    "C:\\Users\\Alice\\.bun\\install\\global\\node_modules",
    "D:\\Tools\\Bun\\install\\global\\node_modules",
  ]);
});

test("real subprocess probe distinguishes absent bun from failing and succeeding bun executables", { skip: process.platform === "win32" }, async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-probe-bun-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const fakeHome = path.join(base, "home");
  await mkdir(fakeHome);

  // Absent executable -> no roots.
  const missingRoots = await probeBunGlobalNodeModulesRoots({
    homeDir: fakeHome,
    bunCommand: path.join(base, "does-not-exist-bun"),
    runCommand: realRunCommand,
  });
  assert.deepEqual(missingRoots, []);

  // Present executable that exits non-zero -> default global root preserved.
  const failingBun = path.join(base, "failing-bun");
  await writeFile(failingBun, "#!/bin/sh\nexit 1\n");
  await chmod(failingBun, 0o755);
  const failedRoots = await probeBunGlobalNodeModulesRoots({
    homeDir: fakeHome,
    bunCommand: failingBun,
    runCommand: realRunCommand,
  });
  assert.deepEqual(failedRoots, [path.join(fakeHome, ".bun", "install", "global", "node_modules")]);

  // Present executable returning a custom bin directory -> default + custom global root.
  const customBun = path.join(base, "custom-bun");
  const customBin = path.join(base, "custom-bun-root", "bin");
  await writeFile(customBun, `#!/bin/sh\nif [ "$1" = "pm" ] && [ "$2" = "bin" ] && [ "$3" = "-g" ]; then\n  printf '%s\\n' ${JSON.stringify(customBin)}\n  exit 0\nfi\nexit 2\n`);
  await chmod(customBun, 0o755);
  const okRoots = await probeBunGlobalNodeModulesRoots({
    homeDir: fakeHome,
    bunCommand: customBun,
    runCommand: realRunCommand,
  });
  assert.deepEqual(okRoots, [
    path.join(fakeHome, ".bun", "install", "global", "node_modules"),
    path.join(base, "custom-bun-root", "install", "global", "node_modules"),
  ]);
});
