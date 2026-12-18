import { execFile, spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const packageRoot = fileURLToPath(new URL("../../", import.meta.url));
const serverScript = path.join(packageRoot, "bin", "pi-webui.mjs");
const fakePiCli = path.join(packageRoot, "tests", "fixtures", "fake-pi.mjs");

export const SIDEBAR_PERF_OPT_IN_ENV = "PI_WEBUI_SIDEBAR_PERF";
export const DEFAULT_SESSION_COUNT = 2000;
export const DEFAULT_REPETITIONS = 3;
export const DEFAULT_PRIMING_DELAY_MS = 1500;
export const HISTORY_PAGE_SIZE = 50;
// Matches bin/pi-webui.mjs SESSION_SELECTOR_LIMIT (baseline 2dba8ca0 and candidate).
export const SESSION_SELECTOR_LIMIT = 200;
export const AUTHORITATIVE_FAKE_PI_MARKER = "fake answer";

const WRITE_CONCURRENCY = 32;
// Exceeds scanner RACY_STAT_WINDOW_NS (25 ms) so fixture files are cache-eligible.
const RACY_STAT_SETTLE_MS = 60;
const READY_POLL_INTERVAL_MS = 25;
const isWindows = process.platform === "win32";
const STARTUP_BUDGET_MS = isWindows ? 90_000 : 45_000;

export const LOOPBACK_REMOTE_LIMITATION = [
  "Loopback safety boundary: the disposable server stays bound to 127.0.0.1,",
  "so bin/pi-webui.mjs evaluates isLocalHost(currentHost)===true and isLocalRequest(req)===true.",
  "The phone /remote context exercises an independent BrowserContext, distinct loopback origin",
  "(http://localhost:<port> vs desktop http://127.0.0.1:<port>), mobile viewport (390x844, touch),",
  "and real /remote-auth PIN cookie issuance (pi_remote_auth), but non-loopback challenge gating,",
  "remote canDelete=false, localhost-only route rejection, and LAN/Wi-Fi latency cannot be exercised",
  "without exposing a server beyond loopback.",
].join(" ");

function parsePositiveIntEnv(name, fallback, { min = 1, max = 100_000 } = {}) {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number.parseInt(String(raw), 10);
  if (!Number.isSafeInteger(parsed) || String(parsed) !== String(raw).trim() || parsed < min || parsed > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}; got ${JSON.stringify(raw)}`);
  }
  return parsed;
}

export function parsePerfConfig() {
  return {
    optIn: process.env[SIDEBAR_PERF_OPT_IN_ENV] === "1",
    sessionCount: parsePositiveIntEnv("PI_WEBUI_SIDEBAR_PERF_COUNT", DEFAULT_SESSION_COUNT, { min: 10, max: 20_000 }),
    repetitions: parsePositiveIntEnv("PI_WEBUI_SIDEBAR_PERF_REPS", DEFAULT_REPETITIONS, { min: 1, max: 20 }),
    primingDelayMs: parsePositiveIntEnv("PI_WEBUI_SIDEBAR_PERF_PRIMING_DELAY_MS", DEFAULT_PRIMING_DELAY_MS, { min: 250, max: 15_000 }),
  };
}

export function roundMs(value) {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`Expected finite non-negative duration in ms; got ${value}`);
  }
  return Number(value.toFixed(1));
}

export function summarizeTiming(samples) {
  if (!Array.isArray(samples) || samples.length === 0) {
    throw new Error("Cannot summarize empty timing series");
  }
  const rounded = samples.map(roundMs);
  const sorted = [...rounded].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const medianRaw = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return {
    count: rounded.length,
    medianMs: roundMs(medianRaw),
    minMs: sorted[0],
    maxMs: sorted.at(-1),
    samplesMs: rounded,
  };
}

export function expectedSettledBadge(count) {
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error(`Expected non-negative integer settled count; got ${count}`);
  }
  return count > 999 ? "999+" : String(count);
}

export function expectedResumePickerExpectation(expectedCount, { limit = SESSION_SELECTOR_LIMIT } = {}) {
  if (!Number.isSafeInteger(expectedCount) || expectedCount < 1) {
    throw new Error(`Expected positive integer session count; got ${expectedCount}`);
  }
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new Error(`Expected positive integer picker limit; got ${limit}`);
  }
  return {
    expectedPickerCount: Math.min(expectedCount, limit),
    expectedLimited: expectedCount > limit,
    limit,
  };
}

export function isResumedTabAuthoritativeResponse(entry, resumedTabId) {
  if (!entry || typeof entry !== "object") return false;
  if (typeof resumedTabId !== "string" || resumedTabId.length === 0) return false;
  const method = String(entry.method || "").toUpperCase();
  const pathname = String(entry.pathname || "");
  const status = Number(entry.status);
  const tabParam = String(entry.tabParam || "");
  return (
    method === "GET"
    && (pathname === "/api/state" || pathname === "/api/messages")
    && tabParam === resumedTabId
    && Number.isFinite(status)
    && status >= 200
    && status < 300
  );
}

/**
 * Finds successful resumed-tab `GET /api/state` or `GET /api/messages` responses
 * without requiring `payloadDone`, preventing asynchronous JSON body parsing from
 * masking a response that had already arrived by the paint boundary.
 */
export function findCompletedResumedTabResponses(entries, { resumedTabId, afterSeq = 0 } = {}) {
  if (!Array.isArray(entries) || typeof resumedTabId !== "string" || resumedTabId.length === 0) {
    return [];
  }
  return entries.filter((entry) => {
    const seqOk = entry?.seq === undefined || entry.seq > afterSeq;
    return seqOk && isResumedTabAuthoritativeResponse(entry, resumedTabId);
  });
}

/**
 * Pure response recorder core shared by Playwright's `page.on("response")` hook
 * and unit tests. `completedResponses()` reads entries synchronously as soon as
 * response metadata arrives (independent of async body parsing), while `waitFor()`
 * waits until `payloadDone` so callers can inspect parsed JSON bodies.
 */
export function createApiRecorderCore() {
  const entries = [];
  const waiters = new Set();
  let seq = 0;

  const notifyWaiters = () => {
    for (const waiter of [...waiters]) {
      waiter();
    }
  };

  return {
    mark: () => seq,
    recordResponse({ pathname, method, status, tabParam = "", receivedAt = performance.now(), payloadPromise = Promise.resolve(null) }) {
      const record = {
        seq: ++seq,
        pathname: String(pathname || ""),
        method: String(method || "").toUpperCase(),
        status: Number(status),
        tabParam: String(tabParam || ""),
        receivedAt,
        payload: null,
        payloadDone: false,
      };
      entries.push(record);
      Promise.resolve(payloadPromise)
        .then((json) => { record.payload = json; })
        .catch(() => { record.payload = null; })
        .finally(() => {
          record.payloadDone = true;
          notifyWaiters();
        });
      return record;
    },
    completedResponses(predicate = () => true, { after = 0 } = {}) {
      return entries.filter((entry) => entry.seq > after && predicate(entry));
    },
    waitFor(predicate, { after = 0, timeoutMs = 30_000, description = "API response" } = {}) {
      const findMatch = () => entries.find((entry) => entry.seq > after && entry.payloadDone && predicate(entry));
      const existing = findMatch();
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiters.delete(check);
          const recent = entries
            .filter((entry) => entry.seq > after)
            .slice(-8)
            .map((entry) => `${entry.method} ${entry.pathname} -> ${entry.status}${entry.tabParam ? ` [tab=${entry.tabParam}]` : ""}${entry.payloadDone ? "" : " (body pending)"}`);
          reject(new Error(`Timed out after ${timeoutMs} ms waiting for ${description}. Recent traffic: ${JSON.stringify(recent)}`));
        }, timeoutMs);
        const check = () => {
          const match = findMatch();
          if (!match) return;
          clearTimeout(timer);
          waiters.delete(check);
          resolve(match);
        };
        waiters.add(check);
      });
    },
  };
}

function formatResponseSummary(responses) {
  return responses.map((entry) => `${entry.method} ${entry.pathname}?tab=${entry.tabParam} -> ${entry.status}`).join(", ");
}

/**
 * Validates the atomic paint-boundary snapshot captured inside the second
 * animation frame after provisional Resume rendering, plus independent
 * browser-fetch and Playwright-network proof that no successful resumed-tab
 * `GET /api/state` or `GET /api/messages` response had completed yet.
 */
export function assertProvisionalPaintBoundary(
  snapshot,
  {
    resumedTabId,
    primingDelayMs,
    expectDialogClosed = false,
    networkResponses = [],
    stage = "Resume provisional paint boundary",
  } = {},
) {
  if (!snapshot || typeof snapshot !== "object") {
    throw new Error(`${stage}: expected paint-boundary snapshot object; got ${JSON.stringify(snapshot)}`);
  }
  if (typeof resumedTabId !== "string" || resumedTabId.length === 0) {
    throw new Error(`${stage}: expected non-empty resumedTabId; got ${JSON.stringify(resumedTabId)}`);
  }

  const failures = [];
  if (snapshot.chatVisible !== true) failures.push("#chat was not visible at paint boundary");
  if (snapshot.userMarkerVisible !== true) failures.push("provisional user marker was not visibly rendered at paint boundary");
  if (snapshot.replyMarkerVisible !== true) failures.push("provisional reply marker was not visibly rendered at paint boundary");
  if (snapshot.promptVisible !== true) failures.push("#promptInput was not visible at paint boundary");
  if (snapshot.promptEnabled !== true) failures.push("#promptInput was not enabled at paint boundary");
  if (expectDialogClosed && snapshot.dialogClosed !== true) {
    failures.push("#nativeCommandDialog was not closed at paint boundary");
  }
  if (snapshot.ariaBusy !== "true") {
    failures.push(`#chat[aria-busy] was ${JSON.stringify(snapshot.ariaBusy)} at paint boundary (expected "true" while delayed priming of ${primingDelayMs} ms is pending)`);
  }
  if (snapshot.hasAuthoritativeText !== false) {
    failures.push(`authoritative marker ${JSON.stringify(AUTHORITATIVE_FAKE_PI_MARKER)} was already present in #chat at paint boundary`);
  }

  const completedBrowserFetches = findCompletedResumedTabResponses(snapshot.completedResumedFetches, { resumedTabId });
  if (completedBrowserFetches.length > 0) {
    failures.push(`browser fetch already completed resumed-tab authoritative response(s) by paint boundary: ${formatResponseSummary(completedBrowserFetches)}`);
  }

  const completedNetwork = findCompletedResumedTabResponses(networkResponses, { resumedTabId });
  if (completedNetwork.length > 0) {
    failures.push(`network recorder observed completed resumed-tab authoritative response(s) by paint boundary: ${formatResponseSummary(completedNetwork)}`);
  }

  if (failures.length > 0) {
    throw new Error(`${stage} failed for tab ${resumedTabId}:\n- ${failures.join("\n- ")}`);
  }
}

/**
 * Validates a `GET /api/sessions` payload from the mobile `/resume` picker
 * against the single-project fixture's exact expected count and baseline
 * `SESSION_SELECTOR_LIMIT` cap + `limited` flag.
 */
export function assertResumePickerPayload(
  payload,
  {
    expectedCount,
    expectedProjectCwd,
    expectedTop,
    limit = SESSION_SELECTOR_LIMIT,
    stage = "GET /api/sessions",
  } = {},
) {
  const { expectedPickerCount, expectedLimited } = expectedResumePickerExpectation(expectedCount, { limit });
  if (payload?.ok !== true) {
    throw new Error(`${stage}: expected ok===true; got ${JSON.stringify(payload?.ok)}`);
  }
  const data = payload?.data;
  const sessions = data?.sessions;
  if (!Array.isArray(sessions)) {
    throw new Error(`${stage}: expected data.sessions array; got ${typeof sessions}`);
  }
  if (sessions.length !== expectedPickerCount) {
    throw new Error(
      `${stage}: expected exact min(${expectedCount}, ${limit}) = ${expectedPickerCount} picker sessions; got ${sessions.length}`,
    );
  }
  if (typeof data.limited !== "boolean" || data.limited !== expectedLimited) {
    throw new Error(
      `${stage}: expected data.limited===${expectedLimited} for ${expectedCount} total sessions (limit ${limit}); got ${JSON.stringify(data.limited)}`,
    );
  }

  const uniqueIds = new Set(sessions.map((session) => session?.id).filter((id) => typeof id === "string" && id.length > 0));
  if (uniqueIds.size !== expectedPickerCount) {
    throw new Error(`${stage}: expected ${expectedPickerCount} unique session IDs; got ${uniqueIds.size}`);
  }

  if (expectedProjectCwd) {
    const resolvedExpectedCwd = path.resolve(expectedProjectCwd);
    const foreign = sessions.find((session) => !session?.cwd || path.resolve(session.cwd) !== resolvedExpectedCwd);
    if (foreign) {
      throw new Error(`${stage}: expected single-project cwd ${resolvedExpectedCwd}; found session ${foreign.id || foreign.path} with cwd ${JSON.stringify(foreign.cwd)}`);
    }
  }

  if (expectedTop) {
    const top = sessions[0];
    if (!top || top.id !== expectedTop.id) {
      throw new Error(`${stage}: expected newest session id ${JSON.stringify(expectedTop.id)} at index 0; got ${JSON.stringify(top?.id)}`);
    }
    const topLabel = top.name || top.firstMessage || "";
    if (topLabel !== expectedTop.title) {
      throw new Error(`${stage}: expected newest session title ${JSON.stringify(expectedTop.title)} at index 0; got ${JSON.stringify(topLabel)}`);
    }
  }

  return {
    returnedSessionCount: sessions.length,
    limited: data.limited,
    expectedPickerCount,
    expectedLimited,
  };
}

/**
 * Validates a full `GET /api/tabs/history` catalog payload for desktop sidebar,
 * future mobile sidebar, and out-of-band fallback verification on phone `/remote`.
 */
export function assertHistoryCatalogPayload(
  payload,
  {
    expectedBootIdentity,
    expectedCount,
    expectedProjectCwd,
    expectedTop,
    requiredIds = [],
    stage = "GET /api/tabs/history",
  } = {},
) {
  if (!Number.isSafeInteger(expectedCount) || expectedCount < 1) {
    throw new Error(`${stage}: expected positive integer expectedCount; got ${expectedCount}`);
  }
  if (payload?.ok !== true) {
    throw new Error(`${stage}: expected ok===true; got ${JSON.stringify(payload?.ok)}`);
  }
  const data = payload?.data;
  if (expectedBootIdentity && data?.historyBoot !== expectedBootIdentity) {
    throw new Error(`${stage}: expected historyBoot ${JSON.stringify(expectedBootIdentity)}; got ${JSON.stringify(data?.historyBoot)}`);
  }
  const sessions = data?.sessions;
  if (!Array.isArray(sessions)) {
    throw new Error(`${stage}: expected data.sessions array; got ${typeof sessions}`);
  }
  if (sessions.length !== expectedCount) {
    throw new Error(`${stage}: expected exact ${expectedCount} history sessions; got ${sessions.length}`);
  }

  const uniquePaths = new Set(sessions.map((session) => session?.path).filter((value) => typeof value === "string" && value.length > 0));
  if (uniquePaths.size !== expectedCount) {
    throw new Error(`${stage}: expected ${expectedCount} unique canonical session paths; got ${uniquePaths.size}`);
  }

  const uniqueIds = new Set(sessions.map((session) => session?.id).filter((value) => typeof value === "string" && value.length > 0));
  if (uniqueIds.size !== expectedCount) {
    throw new Error(`${stage}: expected ${expectedCount} unique session IDs; got ${uniqueIds.size}`);
  }

  if (expectedProjectCwd) {
    const resolvedExpectedCwd = path.resolve(expectedProjectCwd);
    const foreign = sessions.find((session) => !session?.cwd || path.resolve(session.cwd) !== resolvedExpectedCwd);
    if (foreign) {
      throw new Error(`${stage}: expected single-project cwd ${resolvedExpectedCwd}; found session ${foreign.id || foreign.path} with cwd ${JSON.stringify(foreign.cwd)}`);
    }
  }

  if (expectedTop) {
    const top = sessions[0];
    if (!top || top.id !== expectedTop.id || top.path !== expectedTop.path || top.title !== expectedTop.title) {
      throw new Error(
        `${stage}: expected newest session ${JSON.stringify({ id: expectedTop.id, path: expectedTop.path, title: expectedTop.title })} at index 0; `
        + `got ${JSON.stringify(top ? { id: top.id, path: top.path, title: top.title } : null)}`,
      );
    }
  }

  for (const requiredId of requiredIds) {
    if (!uniqueIds.has(requiredId)) {
      throw new Error(`${stage}: expected session id ${JSON.stringify(requiredId)} to be present in full history catalog`);
    }
  }

  return { count: sessions.length, historyBoot: data.historyBoot };
}

async function freeLoopbackPort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  return port;
}

function killWindowsTree(pid) {
  return new Promise((resolve) => {
    execFile("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true, timeout: 10_000 }, () => resolve());
  });
}

async function stopServerProcess(child) {
  if (!child?.pid) return;
  const exited = child.exitCode !== null || child.signalCode !== null
    ? Promise.resolve()
    : new Promise((resolve) => child.once("exit", resolve));
  if (isWindows) {
    await killWindowsTree(child.pid);
    await Promise.race([exited, delay(3_000, undefined, { ref: false })]);
    return;
  }
  const signalGroup = (signal) => {
    try {
      process.kill(-child.pid, signal);
    } catch (error) {
      if (error?.code !== "ESRCH") throw error;
    }
  };
  signalGroup("SIGTERM");
  await Promise.race([exited, delay(3_000, undefined, { ref: false })]);
  signalGroup("SIGKILL");
  await Promise.race([exited, delay(1_000, undefined, { ref: false })]);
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

/**
 * Generates one small, valid Pi v3 saved session file that both `scanSessionHistory`
 * and `readSavedSessionSnapshot` accept, with unique markers distinct from fake-pi output.
 */
export function makeSmallSavedSession({ id, cwd, title, userMarker, replyMarker, timestampMs }) {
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
      message: { role: "user", content: userMarker, timestamp: timestampMs + 1_000 },
    },
    {
      type: "message",
      id: `${id}-a`,
      parentId: `${id}-u`,
      timestamp: t2,
      message: {
        role: "assistant",
        content: [{ type: "text", text: replyMarker }],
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

export async function populateSavedSessionsFixture({ sessionsDir, projectDir, count }) {
  if (count < 4) throw new Error(`Fixture requires at least 4 saved sessions; got ${count}`);
  const canonicalProject = await realpath(projectDir);
  const padWidth = Math.max(4, String(count - 1).length);
  const baseMs = Date.UTC(2026, 4, 1, 0, 0, 0);

  const specs = Array.from({ length: count }, (_, index) => {
    const padded = String(index).padStart(padWidth, "0");
    const id = `bench-${padded}`;
    const title = `Bench ${padded}`;
    return {
      index,
      id,
      title,
      userMarker: `PROVISIONAL_USER_${id}`,
      replyMarker: `PROVISIONAL_REPLY_${id}`,
      file: path.join(sessionsDir, `${id}.jsonl`),
      cwd: canonicalProject,
      timestampMs: baseMs + index * 10_000,
    };
  });

  await writeConcurrent(specs, WRITE_CONCURRENCY, (spec) =>
    writeFile(spec.file, makeSmallSavedSession(spec), "utf8"),
  );
  await delay(RACY_STAT_SETTLE_MS);

  const canonicalizeSpec = async (spec) => ({
    ...spec,
    path: await realpath(spec.file),
  });

  return {
    count,
    projectCwd: canonicalProject,
    newestTimestampMs: specs.at(-1).timestampMs,
    newest: await canonicalizeSpec(specs.at(-1)),
    desktopResumeTarget: await canonicalizeSpec(specs.at(-2)),
    phoneResumeTarget: await canonicalizeSpec(specs.at(-3)),
  };
}

/**
 * Manages a disposable, strictly loopback-bound WebUI server backed by a delayed
 * fake-Pi wrapper and completely isolated home/config/agent/session directories.
 */
export async function createDisposablePerfServer({ sessionCount = DEFAULT_SESSION_COUNT, primingDelayMs = DEFAULT_PRIMING_DELAY_MS } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), "pi-webui-sidebar-perf-"));
  const project = path.join(root, "project");
  const agent = path.join(root, "agent");
  const sessions = path.join(root, "sessions");
  const home = path.join(root, "home");
  const binDir = path.join(root, "bin");
  const serverTmp = path.join(root, "tmp");
  const cacheFile = path.join(agent, "webui", "session-history-cache.v1.json");
  const slowFakePi = path.join(binDir, "slow-fake-pi.mjs");

  const dirs = [
    project,
    agent,
    sessions,
    home,
    binDir,
    serverTmp,
    path.join(root, "config"),
    path.join(root, "cache"),
    path.join(root, "state"),
    path.join(root, "data"),
    path.join(root, "npm-cache"),
    path.join(root, "summaries"),
    path.join(root, "update-coordination"),
    ...(isWindows ? [path.join(root, "appdata"), path.join(root, "localappdata")] : []),
  ];

  let child = null;
  let logs = "";
  let currentBootIdentity = null;

  try {
    for (const dir of dirs) {
      await mkdir(dir, { recursive: true });
    }
    const canonicalProject = await realpath(project);
    await writeFile(path.join(root, "settings.json"), "{}\n", "utf8");

    // Delay only resumed saved sessions (`--session`) so server startup and initial
    // tabs stay fast while Resume clicks genuinely exercise deferred priming.
    await writeFile(
      slowFakePi,
      `#!/usr/bin/env node
import { setTimeout as delay } from "node:timers/promises";
if (process.argv.includes("--session")) await delay(${primingDelayMs});
process.argv[1] = ${JSON.stringify(fakePiCli)};
await import(${JSON.stringify(pathToFileURL(fakePiCli).href)});
`,
      "utf8",
    );
    await chmod(slowFakePi, 0o755);

    const fixture = await populateSavedSessionsFixture({
      sessionsDir: sessions,
      projectDir: project,
      count: sessionCount,
    });

    const port = await freeLoopbackPort();
    const desktopOrigin = `http://127.0.0.1:${port}`;
    const remoteOrigin = `http://localhost:${port}`;
    const cleanEnv = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !key.startsWith("PI_") && !key.startsWith("FAKE_PI_")),
    );
    const serverEnv = {
      ...cleanEnv,
      NODE_ENV: "test",
      HOME: home,
      XDG_CONFIG_HOME: path.join(root, "config"),
      XDG_CACHE_HOME: path.join(root, "cache"),
      XDG_STATE_HOME: path.join(root, "state"),
      XDG_DATA_HOME: path.join(root, "data"),
      npm_config_cache: path.join(root, "npm-cache"),
      TMPDIR: serverTmp,
      TEMP: serverTmp,
      TMP: serverTmp,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      PI_OFFLINE: "1",
      PI_CODING_AGENT_DIR: agent,
      PI_SESSION_SUMMARY_CONFIG_FILE: path.join(root, "session-summary.json"),
      PI_WEBUI_SETTINGS_FILE: path.join(root, "settings.json"),
      PI_WEBUI_WORKSPACES_FILE: path.join(root, "workspaces.json"),
      PI_WEBUI_SESSION_SUMMARY_DIR: path.join(root, "summaries"),
      PI_WEBUI_UPDATE_TEST_HOME: path.join(root, "update-coordination"),
      PI_WEBUI_RPC_SUPERVISOR: "0",
      FAKE_PI_SESSION_OWNERSHIP: "1",
      FAKE_PI_CONTINUITY_MODE: "1",
      ...(isWindows ? {
        USERPROFILE: home,
        APPDATA: path.join(root, "appdata"),
        LOCALAPPDATA: path.join(root, "localappdata"),
      } : {}),
    };

    async function spawnAndMeasureReady({ previousBootIdentity = null } = {}) {
      if (child && child.exitCode === null && child.signalCode === null) {
        throw new Error("Server is already running; call stop() before restarting");
      }
      logs = "";
      let spawnError = null;
      const t0 = performance.now();
      child = spawn(
        process.execPath,
        [
          serverScript,
          "--cwd", canonicalProject,
          "--host", "127.0.0.1",
          "--port", String(port),
          "--remote-auth",
          "--pi", slowFakePi,
          "--",
          "--session-dir", sessions,
        ],
        {
          cwd: root,
          detached: !isWindows,
          windowsHide: true,
          stdio: ["ignore", "pipe", "pipe"],
          env: serverEnv,
        },
      );
      child.on("error", (error) => { spawnError = error; });
      child.stdout.on("data", (chunk) => { logs = (logs + String(chunk)).slice(-32_000); });
      child.stderr.on("data", (chunk) => { logs = (logs + String(chunk)).slice(-32_000); });

      const deadline = Date.now() + STARTUP_BUDGET_MS;
      let healthReadyMs = null;
      let tabsReadyMs = null;
      let bootIdentity = null;

      while (Date.now() < deadline && child.exitCode === null && !spawnError) {
        try {
          if (healthReadyMs === null) {
            const healthRes = await fetch(`${desktopOrigin}/api/health`, { signal: AbortSignal.timeout(500) });
            if (healthRes.ok) {
              const health = await healthRes.json();
              if (
                health?.ok === true
                && typeof health.bootIdentity === "string"
                && health.bootIdentity.length > 0
                && (!previousBootIdentity || health.bootIdentity !== previousBootIdentity)
              ) {
                healthReadyMs = performance.now() - t0;
                bootIdentity = health.bootIdentity;
              }
            }
          }
          if (healthReadyMs !== null) {
            const tabsRes = await fetch(`${desktopOrigin}/api/tabs`, { signal: AbortSignal.timeout(1_000) });
            if (tabsRes.ok) {
              const payload = await tabsRes.json();
              if (
                payload?.ok === true
                && payload?.data?.historyBoot === bootIdentity
                && Array.isArray(payload?.data?.tabs)
              ) {
                tabsReadyMs = performance.now() - t0;
                break;
              }
            }
          }
        } catch (error) {
          if (!["TypeError", "TimeoutError", "AbortError"].includes(error?.name)) throw error;
        }
        await delay(READY_POLL_INTERVAL_MS);
      }

      if (healthReadyMs === null || tabsReadyMs === null || !bootIdentity) {
        throw new Error(
          `Disposable WebUI server did not reach full readiness within ${STARTUP_BUDGET_MS} ms: `
          + `${spawnError?.message || `exit=${child.exitCode}`}\n${logs}`,
        );
      }
      currentBootIdentity = bootIdentity;
      return {
        healthReadyMs: roundMs(healthReadyMs),
        tabsReadyMs: roundMs(tabsReadyMs),
        bootIdentity,
      };
    }

    async function startCold() {
      await rm(cacheFile, { force: true });
      return spawnAndMeasureReady({ previousBootIdentity: currentBootIdentity });
    }

    async function startWarm() {
      const info = await stat(cacheFile).catch(() => null);
      if (!info?.isFile() || info.size <= 0) {
        throw new Error(`Warm boot requires populated disk scan cache at ${cacheFile}`);
      }
      const ready = await spawnAndMeasureReady({ previousBootIdentity: currentBootIdentity });
      return { ...ready, cacheBytes: info.size };
    }

    async function waitForDiskCachePopulated(timeoutMs = 10_000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const info = await stat(cacheFile).catch(() => null);
        if (info?.isFile() && info.size > 0) return info.size;
        await delay(40);
      }
      throw new Error(`Disk scan cache was not populated within ${timeoutMs} ms at ${cacheFile}`);
    }

    async function stop() {
      await stopServerProcess(child);
      child = null;
    }

    async function verifyLocalhostReachable() {
      const response = await fetch(`${remoteOrigin}/api/health`, { signal: AbortSignal.timeout(2_000) });
      if (!response.ok) {
        throw new Error(`Loopback remote origin ${remoteOrigin} returned HTTP ${response.status}`);
      }
      const payload = await response.json();
      if (payload?.bootIdentity !== currentBootIdentity) {
        throw new Error(`Loopback remote origin ${remoteOrigin} reached a different server boot identity`);
      }
      return true;
    }

    async function fetchRemotePin() {
      const response = await fetch(`${desktopOrigin}/api/remote-auth`, { signal: AbortSignal.timeout(2_000) });
      if (!response.ok) {
        throw new Error(`GET /api/remote-auth failed with HTTP ${response.status}`);
      }
      const payload = await response.json();
      const pin = payload?.data?.auth?.pin;
      if (payload?.data?.auth?.enabled !== true || !/^\d{4}$/.test(String(pin || ""))) {
        throw new Error(`Expected enabled 4-digit remote PIN from /api/remote-auth; got ${JSON.stringify(payload)}`);
      }
      return String(pin);
    }

    /**
     * Completes the real `/remote-auth` PIN form on the distinct loopback origin
     * (`http://localhost:<port>`) without pre-loading `/` or warming `app.js` assets,
     * then verifies the `pi_remote_auth` cookie was issued to `context`.
     */
    async function authenticateRemoteContext(context) {
      const pin = await fetchRemotePin();
      const authPage = await context.newPage();
      try {
        await authPage.goto(`${remoteOrigin}/remote-auth?return=%2Fremote-auth`, { waitUntil: "domcontentloaded" });
        await authPage.locator("#pin").fill(pin);
        const [authResponse] = await Promise.all([
          authPage.waitForResponse(
            (res) => new URL(res.url()).pathname === "/api/remote-auth" && res.request().method() === "POST",
            { timeout: 10_000 },
          ),
          authPage.locator("#submit").click(),
        ]);
        if (authResponse.status() !== 200) {
          throw new Error(`POST /api/remote-auth failed with HTTP ${authResponse.status()}`);
        }
        // Wait for the post-unlock redirect to settle before closing the page;
        // closing mid-redirect can hang Playwright's authPage.close().
        await authPage.waitForURL(`${remoteOrigin}/remote-auth`, { waitUntil: "load", timeout: 5_000 });
        const cookies = await context.cookies(remoteOrigin);
        const authCookie = cookies.find((cookie) => cookie.name === "pi_remote_auth" && cookie.value.length > 0);
        if (!authCookie) {
          throw new Error(`Expected pi_remote_auth cookie on ${remoteOrigin} after /remote-auth unlock`);
        }
      } finally {
        await authPage.close();
      }
    }

    async function writeReconnectMarker(repNumber) {
      const id = `bench-reconnect-${String(repNumber).padStart(2, "0")}`;
      const title = `Reconnect ${String(repNumber).padStart(2, "0")}`;
      const file = path.join(sessions, `${id}.jsonl`);
      const canonicalProject = await realpath(project);
      const timestampMs = fixture.newestTimestampMs + repNumber * 60_000;
      const spec = {
        id,
        title,
        userMarker: `PROVISIONAL_USER_${id}`,
        replyMarker: `PROVISIONAL_REPLY_${id}`,
        cwd: canonicalProject,
        timestampMs,
      };
      await writeFile(file, makeSmallSavedSession(spec), "utf8");
      await delay(RACY_STAT_SETTLE_MS);
      return { ...spec, path: await realpath(file) };
    }

    async function close() {
      try {
        await stop();
      } finally {
        await rm(root, { recursive: true, force: true, maxRetries: isWindows ? 5 : 0, retryDelay: 200 });
      }
    }

    return {
      root,
      port,
      desktopOrigin,
      remoteOrigin,
      fixture,
      cacheFile,
      getLogs: () => logs,
      getBootIdentity: () => currentBootIdentity,
      startCold,
      startWarm,
      waitForDiskCachePopulated,
      stop,
      verifyLocalhostReachable,
      fetchRemotePin,
      authenticateRemoteContext,
      writeReconnectMarker,
      close,
    };
  } catch (error) {
    await stopServerProcess(child);
    await rm(root, { recursive: true, force: true, maxRetries: isWindows ? 5 : 0, retryDelay: 200 });
    throw error;
  }
}
