import { mkdir, mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createSessionHistory } from "../lib/server/session-history.mjs";

const SELF_PATH = fileURLToPath(import.meta.url);
const DEFAULT_COUNT = 2000;
const DEFAULT_PROJECTS = 20;
const DEFAULT_REPS = 3;
const WRITE_CONCURRENCY = 32;
// Exceeds scanner RACY_STAT_WINDOW_NS (25 ms) so freshly written fixture files
// are eligible for disk caching on the first cold scan.
const RACY_STAT_SETTLE_MS = 60;
const FRESH_PROCESS_TIMEOUT_MS = 60_000;
const FRESH_WARM_TARGET_MS = 30;

function parsePositiveInt(raw, flagName) {
  const value = Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isSafeInteger(value) || value < 1 || String(value) !== String(raw).trim()) {
    throw new Error(`${flagName} must be a positive integer`);
  }
  return value;
}

function parseArgs(argv) {
  const config = {
    count: DEFAULT_COUNT,
    projects: DEFAULT_PROJECTS,
    reps: DEFAULT_REPS,
    flat: false,
    profileRoot: null,
    assertTargets: false,
    workerWarmOnce: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--worker-warm-once") {
      config.workerWarmOnce = true;
    } else if (arg === "--flat") {
      config.flat = true;
    } else if (arg === "--assert-targets") {
      config.assertTargets = true;
    } else if (arg === "--count") {
      config.count = parsePositiveInt(argv[++i], "--count");
    } else if (arg === "--projects") {
      config.projects = parsePositiveInt(argv[++i], "--projects");
    } else if (arg === "--reps") {
      config.reps = parsePositiveInt(argv[++i], "--reps");
    } else if (arg === "--profile-root") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) {
        throw new Error("--profile-root requires a directory path");
      }
      config.profileRoot = value;
    } else if (arg === "--help" || arg === "-h") {
      printUsage();
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return config;
}

function printUsage() {
  console.log([
    "Opt-in §11 sidebar session-history scan benchmark.",
    "",
    "Usage:",
    "  node tests/benchmark-sidebar-scan.mjs [options]",
    "",
    "Options:",
    `  --count <N>           Synthetic saved conversation count (default: ${DEFAULT_COUNT})`,
    `  --projects <N>        Synthetic project directories when per-project (default: ${DEFAULT_PROJECTS})`,
    `  --reps <N>            Measured repetitions (default: ${DEFAULT_REPS})`,
    "  --flat                Scan flat customDir layout instead of per-project subdirectories",
    "  --profile-root <dir>  Read-only profile or sessions root with isolated cache (no paths/text printed)",
    "  --assert-targets      Exit non-zero if fresh-process warm median >= 30 ms or rescans > 0",
  ].join("\n"));
}

function roundMs(value) {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`Measured duration is not a valid non-negative number: ${value}`);
  }
  return Number(value.toFixed(2));
}

function summarizeNumbers(values, { round = false } = {}) {
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error("Cannot summarize empty measurement series");
  }
  for (const value of values) {
    if (!Number.isFinite(value)) throw new Error(`Non-finite measurement encountered: ${value}`);
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const medianRaw = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const format = (n) => (round ? roundMs(n) : n);
  return {
    median: format(medianRaw),
    min: format(sorted[0]),
    max: format(sorted.at(-1)),
    samples: values.map(format),
  };
}

function summarizeTiming(values) {
  const stats = summarizeNumbers(values, { round: true });
  return {
    medianMs: stats.median,
    minMs: stats.min,
    maxMs: stats.max,
    samplesMs: stats.samples,
  };
}

function makeSmallSessionContent({ id, cwd, title, timestampMs }) {
  const t0 = new Date(timestampMs).toISOString();
  const t1 = new Date(timestampMs + 1_000).toISOString();
  const t2 = new Date(timestampMs + 2_000).toISOString();
  const t3 = new Date(timestampMs + 3_000).toISOString();
  const lines = [
    { type: "session", version: 3, id, timestamp: t0, cwd },
    {
      type: "message",
      id: `${id}-u`,
      parentId: null,
      timestamp: t1,
      message: { role: "user", content: `Prompt for ${title}`, timestamp: timestampMs + 1_000 },
    },
    {
      type: "message",
      id: `${id}-a`,
      parentId: `${id}-u`,
      timestamp: t2,
      message: {
        role: "assistant",
        content: [{ type: "text", text: `Answer for ${title}` }],
        api: "openai-responses",
        provider: "openai",
        model: "gpt-5",
        usage: {
          input: 12,
          output: 8,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 20,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: "stop",
        timestamp: timestampMs + 2_000,
      },
    },
    { type: "session_info", id: `${id}-n`, parentId: `${id}-a`, timestamp: t3, name: title },
  ];
  return `${lines.map((entry) => JSON.stringify(entry)).join("\n")}\n`;
}

async function writeConcurrent(items, limit, worker) {
  let nextIndex = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      await worker(items[index]);
    }
  }));
}

async function generateSyntheticFixture(workDir, { count, projects, flat }) {
  const sessionsRoot = path.join(workDir, "sessions");
  const projectsRoot = path.join(workDir, "projects");
  await mkdir(sessionsRoot, { recursive: true });
  await mkdir(projectsRoot, { recursive: true });

  const projectCount = flat ? 1 : Math.min(projects, count);
  const projectDirs = [];
  const sessionDirs = [];
  for (let p = 0; p < projectCount; p += 1) {
    const slug = `proj-${String(p).padStart(2, "0")}`;
    const projectDir = path.join(projectsRoot, slug);
    await mkdir(projectDir, { recursive: true });
    projectDirs.push(projectDir);
    if (flat) {
      sessionDirs.push(sessionsRoot);
    } else {
      const subDir = path.join(sessionsRoot, `--${slug}--`);
      await mkdir(subDir, { recursive: true });
      sessionDirs.push(subDir);
    }
  }

  const baseMs = Date.UTC(2026, 4, 1, 0, 0, 0);
  const specs = Array.from({ length: count }, (_, index) => {
    const projectIndex = index % projectCount;
    const padded = String(index).padStart(4, "0");
    return {
      file: path.join(sessionDirs[projectIndex], `bench-${padded}.jsonl`),
      id: `bench-${padded}`,
      cwd: projectDirs[projectIndex],
      title: `Bench ${padded}`,
      timestampMs: baseMs + index * 10_000,
    };
  });

  await writeConcurrent(specs, WRITE_CONCURRENCY, (spec) =>
    writeFile(spec.file, makeSmallSessionContent(spec), "utf8"),
  );
  await delay(RACY_STAT_SETTLE_MS);
  return realpath(sessionsRoot);
}

async function resolveProfileRootReadOnly(rawProfileRoot, flat) {
  let rootInfo;
  try {
    rootInfo = await stat(rawProfileRoot);
  } catch (error) {
    throw new Error(`Read-only profile root is not accessible (code: ${error?.code || "ERR"})`);
  }
  if (!rootInfo.isDirectory()) {
    throw new Error("Read-only profile root must be a directory");
  }
  const canonicalInput = await realpath(rawProfileRoot);
  if (flat) return canonicalInput;

  const nestedSessions = path.join(canonicalInput, "sessions");
  const nestedInfo = await stat(nestedSessions).catch(() => null);
  if (nestedInfo?.isDirectory()) {
    return realpath(nestedSessions);
  }
  return canonicalInput;
}

async function createTrackedHistory({ root, flat, cacheFile }) {
  let fileScans = 0;
  const history = createSessionHistory({
    root,
    customDir: flat ? root : undefined,
    cacheFile,
    findOpen: () => null,
    resume: () => null,
    onFileScan: () => { fileScans += 1; },
  });

  async function scan() {
    fileScans = 0;
    const t0 = performance.now();
    let sessions;
    let complete = null;
    if (typeof history.listCatalog === "function") {
      const catalog = await history.listCatalog();
      sessions = catalog?.sessions;
      complete = typeof catalog?.complete === "boolean" ? catalog.complete : null;
    } else {
      sessions = await history.list();
    }
    const scanMs = performance.now() - t0;
    if (!Array.isArray(sessions)) {
      throw new Error("Session history scan did not return an array of sessions");
    }
    return { sessionCount: sessions.length, fileScans, scanMs, complete };
  }

  return { history, scan };
}

async function runFreshProcessWarm({ root, flat, cacheFile }) {
  const tWall0 = performance.now();
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SELF_PATH, "--worker-warm-once"], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      env: {
        ...process.env,
        PI_WEBUI_SCAN_BENCH_ROOT: root,
        PI_WEBUI_SCAN_BENCH_CACHE: cacheFile,
        PI_WEBUI_SCAN_BENCH_FLAT: flat ? "1" : "0",
      },
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, FRESH_PROCESS_TIMEOUT_MS);

    child.stdout.on("data", (chunk) => { stdout += String(chunk); });
    child.stderr.on("data", (chunk) => { stderr += String(chunk); });
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(new Error(`Fresh-process warm worker failed to spawn (${error?.code || "ERR"})`));
    });
    child.once("exit", (code, signal) => {
      clearTimeout(timer);
      const processWallMs = performance.now() - tWall0;
      if (timedOut) {
        reject(new Error(`Fresh-process warm worker timed out after ${FRESH_PROCESS_TIMEOUT_MS} ms`));
        return;
      }
      if (code !== 0) {
        reject(new Error(`Fresh-process warm worker exited abnormally (code=${code ?? "null"}, signal=${signal ?? "none"})`));
        return;
      }
      let parsed;
      try {
        parsed = JSON.parse(stdout.trim());
      } catch {
        reject(new Error("Fresh-process warm worker returned non-JSON output"));
        return;
      }
      if (
        !Number.isSafeInteger(parsed?.sessionCount)
        || !Number.isSafeInteger(parsed?.fileScans)
        || !Number.isFinite(parsed?.scanMs)
      ) {
        reject(new Error("Fresh-process warm worker returned incomplete metrics"));
        return;
      }
      resolve({ ...parsed, processWallMs });
    });
  });
}

async function runWarmWorker() {
  const root = process.env.PI_WEBUI_SCAN_BENCH_ROOT;
  const cacheFile = process.env.PI_WEBUI_SCAN_BENCH_CACHE;
  const flat = process.env.PI_WEBUI_SCAN_BENCH_FLAT === "1";
  if (!root || !cacheFile) {
    throw new Error("Missing worker benchmark environment variables");
  }
  const tracker = await createTrackedHistory({ root, flat, cacheFile });
  const result = await tracker.scan();
  await tracker.history.flushCache();
  // Emit only aggregate counts and timings so profile-root runs never leak paths or text.
  console.log(JSON.stringify({
    sessionCount: result.sessionCount,
    fileScans: result.fileScans,
    scanMs: result.scanMs,
    complete: result.complete,
  }));
}

async function main() {
  const config = parseArgs(process.argv.slice(2));
  if (config.workerWarmOnce) {
    await runWarmWorker();
    return;
  }

  const isProfileMode = Boolean(config.profileRoot);
  const workDir = await mkdtemp(path.join(tmpdir(), "pi-webui-sidebar-scan-bench-"));

  try {
    const sessionsRoot = isProfileMode
      ? await resolveProfileRootReadOnly(config.profileRoot, config.flat)
      : await generateSyntheticFixture(workDir, config);

    const coldTimes = [];
    const coldScans = [];
    const inProcessWarmTimes = [];
    const inProcessWarmScans = [];
    const freshWarmTimes = [];
    const freshWarmWallTimes = [];
    const freshWarmScans = [];
    const cacheBytesSamples = [];
    let referenceCount = null;
    let completeStatus = null;

    for (let rep = 0; rep < config.reps; rep += 1) {
      const cacheFile = path.join(workDir, "cache", `rep-${rep}`, "session-history-cache.v1.json");
      const tracker = await createTrackedHistory({ root: sessionsRoot, flat: config.flat, cacheFile });
      const cold = await tracker.scan();
      await tracker.history.flushCache();

      if (!isProfileMode && cold.sessionCount !== config.count) {
        throw new Error(`Cold scan returned ${cold.sessionCount} sessions; expected ${config.count}`);
      }
      if (!isProfileMode && cold.fileScans !== config.count) {
        throw new Error(`Cold scan performed ${cold.fileScans} file scans; expected ${config.count}`);
      }
      if (cold.sessionCount === 0) {
        throw new Error("Scan discovered 0 saved sessions; refusing to report empty benchmark");
      }
      if (referenceCount === null) {
        referenceCount = cold.sessionCount;
      } else if (cold.sessionCount !== referenceCount) {
        throw new Error(`Cold scan count drifted across repetitions (${cold.sessionCount} vs ${referenceCount})`);
      }
      if (cold.complete === false) {
        throw new Error("Cold scan reported incomplete catalog");
      }
      completeStatus = cold.complete;

      const cacheInfo = await stat(cacheFile).catch(() => null);
      if (!cacheInfo?.isFile() || cacheInfo.size <= 0) {
        throw new Error("Isolated disk cache file was not written after cold scan");
      }
      cacheBytesSamples.push(cacheInfo.size);

      coldTimes.push(cold.scanMs);
      coldScans.push(cold.fileScans);

      // Measure in-process warm hit on the already-populated scanCache.
      const warmInProc = await tracker.scan();
      if (warmInProc.sessionCount !== referenceCount) {
        throw new Error(`In-process warm scan returned ${warmInProc.sessionCount} sessions; expected ${referenceCount}`);
      }
      if (warmInProc.complete === false) {
        throw new Error("In-process warm scan reported incomplete catalog");
      }
      inProcessWarmTimes.push(warmInProc.scanMs);
      inProcessWarmScans.push(warmInProc.fileScans);

      // Measure fresh-process warm cache hit from the isolated disk cache file.
      const freshWarm = await runFreshProcessWarm({ root: sessionsRoot, flat: config.flat, cacheFile });
      if (freshWarm.sessionCount !== referenceCount) {
        throw new Error(`Fresh-process warm scan returned ${freshWarm.sessionCount} sessions; expected ${referenceCount}`);
      }
      if (freshWarm.complete === false) {
        throw new Error("Fresh-process warm scan reported incomplete catalog");
      }
      freshWarmTimes.push(freshWarm.scanMs);
      freshWarmWallTimes.push(freshWarm.processWallMs);
      freshWarmScans.push(freshWarm.fileScans);
    }

    const coldSummary = {
      ...summarizeTiming(coldTimes),
      fileScans: summarizeNumbers(coldScans),
    };
    const inProcessWarmSummary = {
      ...summarizeTiming(inProcessWarmTimes),
      fileScans: summarizeNumbers(inProcessWarmScans),
    };
    const freshProcessWarmTiming = summarizeTiming(freshWarmTimes);
    const freshProcessWarmWall = summarizeTiming(freshWarmWallTimes);
    const freshProcessWarmScans = summarizeNumbers(freshWarmScans);

    const targets = {
      freshProcessWarmMedianUnder30ms: freshProcessWarmTiming.medianMs < FRESH_WARM_TARGET_MS,
      freshProcessWarmZeroRescans: freshProcessWarmScans.max === 0,
    };

    const report = {
      benchmark: "sidebar-scan",
      mode: isProfileMode ? "profile-root" : "synthetic",
      layout: config.flat ? "flat" : "per-project",
      repetitions: config.reps,
      sessionCount: referenceCount,
      ...(isProfileMode ? {} : { expectedCount: config.count }),
      complete: completeStatus,
      cacheBytes: summarizeNumbers(cacheBytesSamples),
      cold: coldSummary,
      inProcessWarm: inProcessWarmSummary,
      freshProcessWarm: {
        ...freshProcessWarmTiming,
        processWallMedianMs: freshProcessWarmWall.medianMs,
        processWallSamplesMs: freshProcessWarmWall.samplesMs,
        fileScans: freshProcessWarmScans,
      },
      targets,
    };

    console.log(JSON.stringify(report, null, 2));

    if (config.assertTargets && (!targets.freshProcessWarmMedianUnder30ms || !targets.freshProcessWarmZeroRescans)) {
      process.exitCode = 1;
    }
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

try {
  await main();
} catch (error) {
  // Never echo user paths or conversation text in error output.
  const message = error instanceof Error ? error.message : String(error);
  console.error(`benchmark-sidebar-scan error: ${message}`);
  process.exit(1);
}
