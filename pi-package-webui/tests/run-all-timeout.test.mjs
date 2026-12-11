import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TESTS_DIR = path.dirname(fileURLToPath(import.meta.url));
const RUN_ALL_PATH = path.join(TESTS_DIR, "run-all.mjs");

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

async function pathExists(targetPath) {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

function runRunnerProcess(envOverrides) {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const child = spawn(process.execPath, [RUN_ALL_PATH], {
      env: { ...process.env, ...envOverrides },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      resolve({
        code,
        signal,
        stdout,
        stderr,
        elapsedMs: Date.now() - startedAt,
      });
    });
  });
}

const workRoot = await mkdtemp(path.join(tmpdir(), "pi-webui-run-all-timeout-test-"));
const cleanupPids = new Set();
const cleanupDirs = new Set([workRoot]);

try {
  // 1. Hanging fixture test: spawns a SIGTERM-ignoring descendant AND a detached
  //    simulated RPC supervisor recorded in <PI_WEBUI_TEST_TEMP_DIR>/agent/webui-rpc-supervisor/*.json.
  const hangingDir = path.join(workRoot, "hanging-suite");
  await mkdir(hangingDir, { recursive: true });
  const descendantPidFile = path.join(workRoot, "descendant.pid");
  const supervisorPidFile = path.join(workRoot, "supervisor.pid");
  const failureEnvPathsFile = path.join(workRoot, "failure-env-paths.json");

  const hangingFixtureSource = `
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const descendantScript = ${JSON.stringify('process.on("SIGTERM", () => {}); setInterval(() => {}, 60_000);')};
const descendant = spawn(process.execPath, ["-e", descendantScript], {
  stdio: "ignore",
  windowsHide: true,
});
await writeFile(${JSON.stringify(descendantPidFile)}, String(descendant.pid), "utf8");

// Simulate a detached RPC supervisor in its own process group whose PID is recorded
// in a webui-rpc-supervisor state file inside PI_WEBUI_TEST_TEMP_DIR.
const supervisor = spawn(process.execPath, ["-e", descendantScript], {
  detached: true,
  stdio: "ignore",
  windowsHide: true,
});
supervisor.unref();
await writeFile(${JSON.stringify(supervisorPidFile)}, String(supervisor.pid), "utf8");

const tempDir = process.env.PI_WEBUI_TEST_TEMP_DIR;
const supervisorDir = path.join(tempDir, "agent", "webui-rpc-supervisor");
await mkdir(supervisorDir, { recursive: true });
const scopeId = "a".repeat(64);
await writeFile(
  path.join(supervisorDir, \`\${scopeId}.json\`),
  JSON.stringify({
    scopeId,
    socketPath: path.join(supervisorDir, \`\${scopeId.slice(0, 24)}.sock\`),
    version: { major: 1, minor: 3 },
    pid: supervisor.pid,
    instanceId: "test-supervisor-instance",
    token: "test-token",
  }),
  "utf8",
);

await writeFile(
  ${JSON.stringify(failureEnvPathsFile)},
  JSON.stringify({
    coordinationHome: process.env.PI_WEBUI_UPDATE_TEST_HOME,
    testTempDir: tempDir,
    testTempRoot: path.dirname(tempDir),
  }),
  "utf8",
);

// Hang forever until the runner enforces its per-test timeout.
setInterval(() => {}, 60_000);
`;
  await writeFile(path.join(hangingDir, "hanging.test.mjs"), hangingFixtureSource, "utf8");

  const timeoutResult = await runRunnerProcess({
    PI_WEBUI_TEST_DIR: hangingDir,
    PI_WEBUI_TEST_TIMEOUT_MS: "1200",
    PI_WEBUI_TEST_KILL_GRACE_MS: "300",
  });

  const descendantPid = Number((await readFile(descendantPidFile, "utf8")).trim());
  const supervisorPid = Number((await readFile(supervisorPidFile, "utf8")).trim());
  cleanupPids.add(descendantPid);
  cleanupPids.add(supervisorPid);

  const failureEnvPaths = JSON.parse(await readFile(failureEnvPathsFile, "utf8"));
  cleanupDirs.add(failureEnvPaths.coordinationHome);
  cleanupDirs.add(failureEnvPaths.testTempRoot);

  assert.equal(timeoutResult.code, 1, `expected runner to exit 1 on timeout; got code=${timeoutResult.code}, stderr=${timeoutResult.stderr}`);
  assert.ok(
    timeoutResult.elapsedMs < 10_000,
    `expected runner to enforce short timeout budget (<10s), took ${timeoutResult.elapsedMs}ms`,
  );
  assert.match(
    timeoutResult.stderr,
    /hanging\.test\.mjs \(timed out after 1200ms\)/,
    `expected timeout diagnostic in stderr; got:\n${timeoutResult.stderr}`,
  );

  assert.equal(
    isPidAlive(descendantPid),
    false,
    `spawned SIGTERM-ignoring descendant PID ${descendantPid} must be terminated on timeout`,
  );
  assert.equal(
    isPidAlive(supervisorPid),
    false,
    `detached RPC supervisor PID ${supervisorPid} recorded in test temp domain must be terminated on timeout`,
  );
  assert.equal(
    await pathExists(failureEnvPaths.coordinationHome),
    true,
    "coordinationHome artifacts must be retained after a test failure",
  );
  assert.equal(
    await pathExists(failureEnvPaths.testTempRoot),
    true,
    "testTempRoot artifacts must be retained after a test failure",
  );

  // 2. Passing fixture test: verifies preserved env vars and clean temp dir removal on full pass.
  const passingDir = path.join(workRoot, "passing-suite");
  await mkdir(passingDir, { recursive: true });
  const passEnvPathsFile = path.join(workRoot, "pass-env-paths.json");

  const passingFixtureSource = `
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";

assert.equal(process.env.NODE_ENV, "test");
assert.equal(process.env.PI_WEBUI_RPC_SUPERVISOR, "0");
assert.ok(process.env.PI_WEBUI_UPDATE_TEST_HOME, "PI_WEBUI_UPDATE_TEST_HOME must be set");
assert.ok(process.env.PI_WEBUI_TEST_TEMP_DIR, "PI_WEBUI_TEST_TEMP_DIR must be set");

await writeFile(
  ${JSON.stringify(passEnvPathsFile)},
  JSON.stringify({
    coordinationHome: process.env.PI_WEBUI_UPDATE_TEST_HOME,
    testTempRoot: path.dirname(process.env.PI_WEBUI_TEST_TEMP_DIR),
  }),
  "utf8",
);
`;
  await writeFile(path.join(passingDir, "passing.test.mjs"), passingFixtureSource, "utf8");

  const passResult = await runRunnerProcess({
    PI_WEBUI_TEST_DIR: passingDir,
    PI_WEBUI_TEST_TIMEOUT_MS: "10000",
  });

  assert.equal(passResult.code, 0, `expected passing suite to exit 0; stderr=${passResult.stderr}`);
  assert.match(passResult.stdout, /all 1 test files passed/);

  const passEnvPaths = JSON.parse(await readFile(passEnvPathsFile, "utf8"));
  cleanupDirs.add(passEnvPaths.coordinationHome);
  cleanupDirs.add(passEnvPaths.testTempRoot);

  assert.equal(
    await pathExists(passEnvPaths.coordinationHome),
    false,
    "coordinationHome must be removed cleanly after a full pass",
  );
  assert.equal(
    await pathExists(passEnvPaths.testTempRoot),
    false,
    "testTempRoot must be removed cleanly after a full pass",
  );

  console.log(`run-all-timeout.test.mjs passed (timeout enforced in ${timeoutResult.elapsedMs}ms)`);
} finally {
  for (const pid of cleanupPids) {
    if (isPidAlive(pid)) {
      try { process.kill(pid, "SIGKILL"); } catch {}
    }
  }
  for (const dir of cleanupDirs) {
    if (dir) {
      await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  }
}
