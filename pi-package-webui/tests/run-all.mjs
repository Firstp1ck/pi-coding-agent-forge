import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_TEST_TIMEOUT_MS = 120_000;
export const DEFAULT_KILL_GRACE_MS = 2_000;
const KILL_SETTLE_TIMEOUT_MS = 3_000;
const WINDOWS_TASKKILL_TIMEOUT_MS = 5_000;
const POLL_INTERVAL_MS = 40;

const DEFAULT_TESTS_DIR = path.dirname(fileURLToPath(import.meta.url));

function parsePositiveIntEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function windowsTaskkillCommand() {
  const windowsRoot = process.env.SystemRoot || process.env.WINDIR;
  return windowsRoot ? path.join(windowsRoot, "System32", "taskkill.exe") : "taskkill.exe";
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

function isProcessGroupAlive(pgid) {
  if (process.platform === "win32") return isPidAlive(pgid);
  if (!Number.isInteger(pgid) || pgid <= 1) return false;
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

function signalProcessGroupOrPid(pid, signal) {
  if (!Number.isInteger(pid) || pid <= 1) return false;
  if (process.platform === "win32") {
    try {
      const result = spawnSync(windowsTaskkillCommand(), ["/PID", String(pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
        timeout: WINDOWS_TASKKILL_TIMEOUT_MS,
      });
      if (!result.error && result.status === 0) return true;
    } catch {
      // Fall back to direct process kill below.
    }
    try {
      process.kill(pid, signal);
      return true;
    } catch {
      return false;
    }
  }

  let signaled = false;
  try {
    process.kill(-pid, signal);
    signaled = true;
  } catch (error) {
    if (error?.code !== "ESRCH") {
      try {
        process.kill(pid, signal);
        signaled = true;
      } catch {
        // Process already gone or inaccessible.
      }
    }
  }
  if (!signaled) {
    try {
      process.kill(pid, signal);
      signaled = true;
    } catch {
      // Process already gone.
    }
  }
  return signaled;
}

async function waitUntilGone(checkAlive, timeoutMs) {
  const deadline = Date.now() + Math.max(0, timeoutMs);
  while (checkAlive()) {
    if (Date.now() >= deadline) return false;
    await sleep(Math.min(POLL_INTERVAL_MS, Math.max(10, deadline - Date.now())));
  }
  return true;
}

/**
 * Terminates a child process and its entire POSIX process group (or Windows process tree)
 * with SIGTERM -> bounded grace -> SIGKILL escalation, continuing even if the direct leader
 * exits while descendants remain alive.
 */
export async function terminateChildProcessGroup(
  child,
  { graceMs = DEFAULT_KILL_GRACE_MS, killTimeoutMs = KILL_SETTLE_TIMEOUT_MS } = {},
) {
  const pid = Number(child?.pid);
  if (!Number.isInteger(pid) || pid <= 1) return { cleaned: true };

  const leaderDone = () =>
    (child.exitCode !== undefined && child.exitCode !== null)
    || (child.signalCode !== undefined && child.signalCode !== null);

  if (process.platform === "win32") {
    signalProcessGroupOrPid(pid, "SIGKILL");
    try {
      if (!leaderDone()) child.kill("SIGKILL");
    } catch {
      // Already exited.
    }
    const gone = await waitUntilGone(() => !leaderDone() || isPidAlive(pid), killTimeoutMs);
    return { cleaned: gone };
  }

  signalProcessGroupOrPid(pid, "SIGTERM");
  const exitedGracefully = await waitUntilGone(
    () => !leaderDone() || isProcessGroupAlive(pid) || isPidAlive(pid),
    graceMs,
  );
  if (exitedGracefully) return { cleaned: true };

  signalProcessGroupOrPid(pid, "SIGKILL");
  try {
    if (!leaderDone()) child.kill("SIGKILL");
  } catch {
    // Already exited.
  }
  const exitedAfterKill = await waitUntilGone(
    () => !leaderDone() || isProcessGroupAlive(pid) || isPidAlive(pid),
    killTimeoutMs,
  );
  return { cleaned: exitedAfterKill };
}

/**
 * Recursively discovers `webui-rpc-supervisor/*.json` state files inside the given
 * test-scoped temp directories.
 */
export async function findSupervisorStateFiles(searchDirs) {
  const stateFiles = [];
  const visited = new Set();

  async function walk(currentDir, insideSupervisorDir) {
    const resolved = path.resolve(currentDir);
    if (visited.has(resolved)) return;
    visited.add(resolved);

    let entries;
    try {
      entries = await readdir(resolved, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const fullPath = path.join(resolved, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath, insideSupervisorDir || entry.name === "webui-rpc-supervisor");
      } else if (insideSupervisorDir && entry.isFile() && entry.name.endsWith(".json")) {
        stateFiles.push(fullPath);
      }
    }
  }

  for (const dir of searchDirs) {
    if (!dir) continue;
    await walk(dir, path.basename(path.resolve(dir)) === "webui-rpc-supervisor");
  }
  return stateFiles.sort();
}

async function readDirectChildPids(pid) {
  if (process.platform !== "linux") return [];
  const childPids = new Set();
  try {
    const taskDir = `/proc/${pid}/task`;
    const tids = await readdir(taskDir);
    for (const tid of tids) {
      const content = await readFile(`${taskDir}/${tid}/children`, "utf8").catch(() => "");
      for (const token of content.trim().split(/\s+/)) {
        const childPid = Number(token);
        if (Number.isInteger(childPid) && childPid > 1 && childPid !== process.pid && childPid !== process.ppid) {
          childPids.add(childPid);
        }
      }
    }
  } catch {
    // Best-effort process discovery when /proc is unavailable or process exited.
  }
  return [...childPids];
}

/**
 * Terminates any detached RPC supervisor processes and their owned detached
 * child process groups recorded in state files under the test's disposable
 * directories (`TMPDIR`, `PI_WEBUI_TEST_TEMP_DIR`, `coordinationHome`, etc.).
 */
export async function cleanupDetachedSupervisors(
  searchDirs,
  { graceMs = Math.min(DEFAULT_KILL_GRACE_MS, 1_000), killTimeoutMs = KILL_SETTLE_TIMEOUT_MS } = {},
) {
  const stateFiles = await findSupervisorStateFiles(searchDirs);
  const candidatePids = new Set();
  const addCandidate = (rawPid) => {
    const pid = Number(rawPid);
    if (!Number.isInteger(pid) || pid <= 1 || pid === process.pid || pid === process.ppid) return;
    if (isPidAlive(pid) || isProcessGroupAlive(pid)) {
      candidatePids.add(pid);
    }
  };

  for (const stateFile of stateFiles) {
    let parsed;
    try {
      parsed = JSON.parse(await readFile(stateFile, "utf8"));
    } catch {
      continue;
    }
    const pid = Number(parsed?.pid);
    const hasScope = typeof parsed?.scopeId === "string" && parsed.scopeId.length > 0;
    const hasSocket = typeof parsed?.socketPath === "string" && parsed.socketPath.length > 0;
    if (!hasScope || !hasSocket) continue;
    addCandidate(pid);
    if (Array.isArray(parsed?.tabs)) {
      for (const tab of parsed.tabs) addCandidate(tab?.pid);
    }
    if (Number.isInteger(pid) && pid > 1) {
      for (const childPid of await readDirectChildPids(pid)) addCandidate(childPid);
    }
  }

  const terminatedPids = [];
  const survivingPids = [];
  for (const pid of candidatePids) {
    signalProcessGroupOrPid(pid, "SIGTERM");
    const goneGracefully = await waitUntilGone(() => isProcessGroupAlive(pid) || isPidAlive(pid), graceMs);
    if (!goneGracefully) {
      signalProcessGroupOrPid(pid, "SIGKILL");
      await waitUntilGone(() => isProcessGroupAlive(pid) || isPidAlive(pid), killTimeoutMs);
    }
    if (isPidAlive(pid) || isProcessGroupAlive(pid)) {
      survivingPids.push(pid);
    } else {
      terminatedPids.push(pid);
    }
  }

  return { stateFiles, terminatedPids, survivingPids };
}

/**
 * Runs a single test file in an isolated child process with a bounded per-test timeout,
 * process-group cleanup, and detached RPC supervisor cleanup on timeout.
 */
export async function runTestFile(
  filePath,
  {
    timeoutMs = DEFAULT_TEST_TIMEOUT_MS,
    graceMs = DEFAULT_KILL_GRACE_MS,
    coordinationHome,
    testTempDir,
    env = process.env,
    stdio = "inherit",
    onChildStart,
    onChildEnd,
  } = {},
) {
  const childEnv = {
    ...env,
    NODE_ENV: "test",
    PI_WEBUI_UPDATE_TEST_HOME: coordinationHome,
    PI_WEBUI_RPC_SUPERVISOR: "0",
    ...(testTempDir
      ? {
          PI_WEBUI_TEST_TEMP_DIR: testTempDir,
          TMPDIR: testTempDir,
          TEMP: testTempDir,
          TMP: testTempDir,
        }
      : {}),
  };

  const spawnOptions = {
    stdio,
    env: childEnv,
    detached: process.platform !== "win32",
    windowsHide: true,
  };

  return new Promise((resolve) => {
    const child = spawn(process.execPath, [filePath], spawnOptions);
    onChildStart?.(child);

    let timedOut = false;
    let settled = false;
    let exitInfo = null;
    let timeoutCleanupPromise = null;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutHandle);
      onChildEnd?.(child);
      resolve(result);
    };

    const timeoutHandle = setTimeout(() => {
      timedOut = true;
      timeoutCleanupPromise = (async () => {
        const groupResult = await terminateChildProcessGroup(child, { graceMs });
        const supervisorResult = await cleanupDetachedSupervisors([testTempDir, coordinationHome], {
          graceMs: Math.min(graceMs, 1_000),
        });
        return { groupResult, supervisorResult };
      })();

      timeoutCleanupPromise.then(
        ({ groupResult, supervisorResult }) => {
          finish({
            ok: false,
            timedOut: true,
            status: exitInfo?.code ?? null,
            signal: exitInfo?.signal ?? "SIGTERM",
            cleanupIncomplete: !groupResult.cleaned || supervisorResult.survivingPids.length > 0,
            terminatedSupervisors: supervisorResult.terminatedPids,
          });
        },
        (cleanupError) => {
          finish({
            ok: false,
            timedOut: true,
            status: exitInfo?.code ?? null,
            signal: exitInfo?.signal ?? "SIGTERM",
            cleanupIncomplete: true,
            error: cleanupError?.message ?? String(cleanupError),
          });
        },
      );
    }, timeoutMs);

    child.once("error", (error) => {
      if (timedOut) return;
      finish({
        ok: false,
        timedOut: false,
        status: null,
        signal: null,
        error: error.message,
      });
    });

    child.once("exit", (code, signal) => {
      exitInfo = { code, signal };
      if (timedOut) return;
      finish({
        ok: code === 0 && !signal,
        timedOut: false,
        status: code,
        signal,
      });
    });
  });
}

export async function runAllTests({
  testsDir = process.env.PI_WEBUI_TEST_DIR ? path.resolve(process.env.PI_WEBUI_TEST_DIR) : DEFAULT_TESTS_DIR,
  timeoutMs = parsePositiveIntEnv("PI_WEBUI_TEST_TIMEOUT_MS", DEFAULT_TEST_TIMEOUT_MS),
  graceMs = parsePositiveIntEnv("PI_WEBUI_TEST_KILL_GRACE_MS", DEFAULT_KILL_GRACE_MS),
  stdio = "inherit",
} = {}) {
  const files = (await readdir(testsDir)).filter((name) => name.endsWith(".test.mjs")).sort();
  // Every test child (and any WebUI it launches) inherits disposable update
  // coordination and temp domains. Retain failure artifacts when any test fails,
  // and remove them cleanly on a full pass.
  const coordinationHome = await mkdtemp(path.join(tmpdir(), "pi-webui-test-coordination-"));
  const testTempRoot = await mkdtemp(path.join(tmpdir(), "pi-webui-test-tmp-"));

  let activeChild = null;
  let abortedBySignal = null;
  const onSignal = (signal) => {
    abortedBySignal = signal;
    if (activeChild) {
      terminateChildProcessGroup(activeChild, { graceMs: Math.min(graceMs, 500) }).catch(() => {});
    }
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  const failures = [];
  try {
    for (const file of files) {
      if (abortedBySignal) {
        failures.push(`${file} (aborted by ${abortedBySignal})`);
        break;
      }
      const perTestTempDir = await mkdtemp(path.join(testTempRoot, "run-"));
      const result = await runTestFile(path.join(testsDir, file), {
        timeoutMs,
        graceMs,
        coordinationHome,
        testTempDir: perTestTempDir,
        stdio,
        onChildStart: (child) => { activeChild = child; },
        onChildEnd: () => { activeChild = null; },
      });

      if (!result.ok) {
        if (result.timedOut) {
          const cleanupNote = result.cleanupIncomplete ? ", cleanup incomplete" : "";
          failures.push(`${file} (timed out after ${timeoutMs}ms${cleanupNote})`);
        } else if (result.error) {
          failures.push(`${file} (spawn error: ${result.error})`);
        } else {
          failures.push(`${file} (exit ${result.status ?? result.signal ?? "signal"})`);
        }
      }
    }
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  }

  if (failures.length === 0) {
    await Promise.all([
      rm(coordinationHome, { recursive: true, force: true }),
      rm(testTempRoot, { recursive: true, force: true }),
    ]);
  }

  return {
    ok: failures.length === 0,
    totalCount: files.length,
    failures,
    coordinationHome,
    testTempRoot,
  };
}

const isMainModule = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const result = await runAllTests();
  if (!result.ok) {
    console.error(`\n${result.failures.length}/${result.totalCount} test file(s) failed:\n  ${result.failures.join("\n  ")}`);
    console.error(`Retained test artifacts:\n  coordinationHome: ${result.coordinationHome}\n  testTempRoot: ${result.testTempRoot}`);
    process.exit(1);
  }
  console.log(`\nall ${result.totalCount} test files passed`);
}
