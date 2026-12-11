import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createGitMutationService } from "../lib/server/git-mutations.mjs";

const gitConfigRoot = await mkdtemp(path.join(tmpdir(), "webui-git-ptree-config-"));
const previousGitEnvironment = {
  GIT_CONFIG_GLOBAL: process.env.GIT_CONFIG_GLOBAL,
  GIT_CONFIG_NOSYSTEM: process.env.GIT_CONFIG_NOSYSTEM,
};
process.env.GIT_CONFIG_GLOBAL = path.join(gitConfigRoot, "empty.gitconfig");
process.env.GIT_CONFIG_NOSYSTEM = "1";
after(async () => {
  for (const [name, value] of Object.entries(previousGitEnvironment)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await rm(gitConfigRoot, { recursive: true, force: true });
});

const realGit = process.platform === "win32" ? "git" : execFileSync("which", ["git"], { encoding: "utf8" }).trim();
const unixOnly = {
  skip: process.platform === "win32" ? "POSIX process-group escalation harness; Windows uses taskkill /T /F" : false,
  timeout: 15_000,
};

function git(cwd, ...args) {
  return execFileSync(realGit, args, { cwd, encoding: "utf8", timeout: 5_000, stdio: ["ignore", "pipe", "pipe"] });
}

function makeService(root) {
  const runGitReadCommand = async (cwd, args) => git(cwd, ...args);
  return createGitMutationService({
    runCommand: async (command, args, { cwd }) => {
      try {
        return { exitCode: 0, stdout: git(cwd, ...args), stderr: "" };
      } catch (error) {
        return { exitCode: error.status, stdout: String(error.stdout || ""), stderr: String(error.stderr || "") };
      }
    },
    makeHttpError: (statusCode, message) => Object.assign(new Error(message), { statusCode }),
    makeUserFacingError: (message) => new Error(message),
    formatBytes: (value) => `${value} bytes`,
    sanitizeError: (error) => error.message,
    formatCliError: (error) => error.message,
    formatCommandSpawnError: (command, error) => `${command}: ${error.code}`,
    getGitRoot: async () => root,
    runGitReadCommand,
    runGitReadCommandDetailed: async (cwd, args) => ({ output: await runGitReadCommand(cwd, args), truncated: false }),
    readGitChanges: async (cwd) => ({ root: cwd }),
    resolveGitRelativePath: (cwd, rel) => path.resolve(cwd, rel),
    normalizeGitRelativePath: (_cwd, rel) => rel,
    isLikelyBinaryBuffer: (buffer) => buffer.includes(0),
    parseGitPorcelainZEntries: () => [],
    gitBranchFromPorcelainStatus: () => "main",
    summarizeGitPorcelainStatus: () => ({ staged: 0, unstaged: 0, untracked: 0, conflicted: 0, ahead: 0, behind: 0 }),
    gitUpstreamRef: async () => "",
  });
}

async function createRepo(t, name = "repo") {
  const root = await mkdtemp(path.join(tmpdir(), `webui-git-ptree-${name}-`));
  t.after(() => rm(root, { recursive: true, force: true }));
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "user.name", "Process Tree Test");
  git(root, "config", "user.email", "ptree@example.invalid");
  git(root, "config", "commit.gpgsign", "false");
  await writeFile(path.join(root, "file.txt"), "initial\n");
  git(root, "add", "file.txt");
  return root;
}

async function waitForFile(file, timeoutMs = 4_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const content = await readFile(file, "utf8");
      if (content.trim()) return content.trim();
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    await delay(15);
  }
  throw new Error(`Timed out waiting for marker file ${file}`);
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

function killPidBestEffort(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return;
  try { process.kill(-pid, "SIGKILL"); } catch { /* already gone */ }
  try { process.kill(pid, "SIGKILL"); } catch { /* already gone */ }
}

test("SIGKILL escalates to stubborn hook descendants even after git exits on SIGTERM and releases the slot", unixOnly, async (t) => {
  const repo1 = await createRepo(t, "hook-escalation");
  const repo2 = await createRepo(t, "subsequent-ok");
  const workerScript = path.join(repo1, "hook-worker.mjs");
  const workerPidFile = path.join(repo1, "hook-worker.pid");
  const workerTermFile = path.join(repo1, "hook-worker.sigterm");

  await writeFile(workerScript, `
import { writeFileSync } from "node:fs";
process.on("SIGTERM", () => {
  writeFileSync(${JSON.stringify(workerTermFile)}, "ignored-sigterm");
  process.stderr.write("hook-worker ignored SIGTERM\\n");
});
writeFileSync(${JSON.stringify(workerPidFile)}, String(process.pid));
process.stdout.write("hook-worker-ready\\n");
setInterval(() => {}, 1_000);
`);

  // The pre-commit hook spawns the stubborn worker in the same process group
  // (inheriting stdout/stderr) and exits immediately on SIGTERM, mirroring git
  // exiting on SIGTERM while a hook child holds stdio pipes open.
  const hookPath = path.join(repo1, ".git", "hooks", "pre-commit");
  await writeFile(hookPath, `#!${process.execPath}
const { spawn } = require("node:child_process");
spawn(process.execPath, [${JSON.stringify(workerScript)}], { stdio: ["ignore", 1, 2] });
process.on("SIGTERM", () => process.exit(143));
setInterval(() => {}, 1_000);
`);
  await chmod(hookPath, 0o755);

  const api1 = makeService(repo1);
  const api2 = makeService(repo2);
  let workerPid = 0;
  t.after(() => {
    api1.cancelGitWorkflowProcess();
    killPidBestEffort(workerPid);
  });

  const startedAt = Date.now();
  const pending = api1.runGitWorkflowCommand(["commit", "-m", "trigger-hook"], {
    cwd: repo1,
    timeoutMs: 250,
    terminateGraceMs: 250,
    terminateKillTimeoutMs: 1_500,
  });

  workerPid = Number.parseInt(await waitForFile(workerPidFile), 10);
  assert.ok(workerPid > 1, "hook worker should record its PID");
  assert.equal(pidAlive(workerPid), true);

  const result = await pending;
  const elapsedMs = Date.now() - startedAt;

  assert.equal(result.timedOut, true);
  assert.equal(result.cancelled, false);
  assert.equal(result.cleanupIncomplete, undefined, "in-group hook must be reaped cleanly via SIGKILL escalation");
  assert.equal(await waitForFile(workerTermFile), "ignored-sigterm", "hook worker should have received and ignored SIGTERM before SIGKILL");
  assert.equal(pidAlive(workerPid), false, "SIGKILL escalation on -pid must reap the stubborn hook worker after git exits");
  assert.ok(elapsedMs < 3_500, `termination should settle within budget (took ${elapsedMs}ms)`);
  assert.equal(api1.cancelGitWorkflowProcess(), false, "activeGitWorkflowProcess must be released");

  // Subsequent Git workflow command in another repository must succeed immediately.
  const followUp = await api2.runGitWorkflowCommand(["commit", "-m", "subsequent-repo"], { cwd: repo2, timeoutMs: 5_000 });
  assert.equal(followUp.exitCode, 0);
  assert.equal(followUp.timedOut, false);
});

test("cancelGitWorkflowProcess escalates to SIGKILL for stubborn hook descendants after leader exit", unixOnly, async (t) => {
  const repo1 = await createRepo(t, "cancel-hook");
  const workerScript = path.join(repo1, "cancel-worker.mjs");
  const workerPidFile = path.join(repo1, "cancel-worker.pid");

  await writeFile(workerScript, `
import { writeFileSync } from "node:fs";
process.on("SIGTERM", () => {});
writeFileSync(${JSON.stringify(workerPidFile)}, String(process.pid));
process.stdout.write("cancel-worker-ready\\n");
setInterval(() => {}, 1_000);
`);

  const hookPath = path.join(repo1, ".git", "hooks", "pre-commit");
  await writeFile(hookPath, `#!${process.execPath}
const { spawn } = require("node:child_process");
spawn(process.execPath, [${JSON.stringify(workerScript)}], { stdio: ["ignore", 1, 2] });
process.on("SIGTERM", () => process.exit(143));
setInterval(() => {}, 1_000);
`);
  await chmod(hookPath, 0o755);

  const api = makeService(repo1);
  let workerPid = 0;
  t.after(() => {
    api.cancelGitWorkflowProcess();
    killPidBestEffort(workerPid);
  });

  const pending = api.runGitWorkflowCommand(["commit", "-m", "cancel-hook"], {
    cwd: repo1,
    timeoutMs: 10_000,
    terminateGraceMs: 250,
    terminateKillTimeoutMs: 1_500,
  });

  workerPid = Number.parseInt(await waitForFile(workerPidFile), 10);
  assert.equal(pidAlive(workerPid), true);
  assert.equal(api.cancelGitWorkflowProcess(), true);

  const result = await pending;
  assert.equal(result.cancelled, true);
  assert.equal(result.timedOut, false);
  assert.equal(result.cleanupIncomplete, undefined);
  assert.equal(pidAlive(workerPid), false, "cancelled stubborn hook worker must be killed via SIGKILL");
  assert.equal(api.cancelGitWorkflowProcess(), false);
});

test("escaped pipe-holding descendant bounds drain, reports incomplete cleanup explicitly, and frees the slot", unixOnly, async (t) => {
  const repo1 = await createRepo(t, "escaped-pipe");
  const repo2 = await createRepo(t, "after-escaped");
  const escapedScript = path.join(repo1, "escaped-pipe-holder.mjs");
  const escapedPidFile = path.join(repo1, "escaped-pipe-holder.pid");

  await writeFile(escapedScript, `
import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(escapedPidFile)}, String(process.pid));
process.stdout.write("escaped-holder-ready\\n");
setInterval(() => {}, 1_000);
`);

  // Spawning with detached:true calls setsid(), moving the child outside the
  // owned process group while still inheriting stdout/stderr pipes.
  const hookPath = path.join(repo1, ".git", "hooks", "pre-commit");
  await writeFile(hookPath, `#!${process.execPath}
const { spawn } = require("node:child_process");
const child = spawn(process.execPath, [${JSON.stringify(escapedScript)}], {
  detached: true,
  stdio: ["ignore", 1, 2],
});
child.unref();
process.on("SIGTERM", () => process.exit(143));
setInterval(() => {}, 1_000);
`);
  await chmod(hookPath, 0o755);

  const api1 = makeService(repo1);
  const api2 = makeService(repo2);
  let escapedPid = 0;
  t.after(() => {
    api1.cancelGitWorkflowProcess();
    killPidBestEffort(escapedPid);
  });

  const startedAt = Date.now();
  const pending = api1.runGitWorkflowCommand(["commit", "-m", "trigger-escaped"], {
    cwd: repo1,
    timeoutMs: 200,
    terminateGraceMs: 200,
    terminateKillTimeoutMs: 300,
  });

  escapedPid = Number.parseInt(await waitForFile(escapedPidFile), 10);
  assert.ok(escapedPid > 1, "escaped holder should record its PID");
  assert.equal(pidAlive(escapedPid), true);

  const result = await pending;
  const elapsedMs = Date.now() - startedAt;

  assert.equal(result.timedOut, true);
  assert.equal(result.cleanupIncomplete, true, "escaped pipe holder must trigger explicit incomplete-cleanup reporting");
  assert.equal(result.cleanupErrorCode, "PROCESS_TREE_STOP_INCOMPLETE");
  assert.match(result.cleanupError, /stdio pipes still open/);
  assert.match(result.error, /Command timed out.*stdio pipes still open/);
  assert.equal(result.processTreeStop.ok, false);
  assert.equal(result.processTreeStop.closed, false);
  assert.ok(elapsedMs < 3_000, `bounded pipe drain must settle promptly (took ${elapsedMs}ms)`);
  assert.equal(api1.cancelGitWorkflowProcess(), false, "activeGitWorkflowProcess must be released even on incomplete cleanup");

  // Clean up escaped fixture process now that we've asserted incomplete cleanup.
  killPidBestEffort(escapedPid);
  escapedPid = 0;

  // Verify the global slot is completely unblocked for subsequent repos.
  const followUp = await api2.runGitWorkflowCommand(["commit", "-m", "recovered-slot"], { cwd: repo2, timeoutMs: 5_000 });
  assert.equal(followUp.exitCode, 0);
  assert.equal(followUp.cleanupIncomplete, undefined);
});
