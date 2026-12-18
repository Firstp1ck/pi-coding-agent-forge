import { execFile, spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect } from "@playwright/test";
import {
  LOOPBACK_REMOTE_LIMITATION,
  expectedSettledBadge,
  populateSavedSessionsFixture,
  roundMs,
} from "./sidebar-performance-fixture.mjs";

const packageRoot = fileURLToPath(new URL("../../", import.meta.url));
const serverScript = path.join(packageRoot, "bin", "pi-webui.mjs");
const fakePiCli = path.join(packageRoot, "tests", "fixtures", "fake-pi.mjs");

const isWindows = process.platform === "win32";
const STARTUP_BUDGET_MS = isWindows ? 90_000 : 45_000;
const READY_POLL_INTERVAL_MS = 25;

export const DESKTOP_VIEWPORT = { width: 1440, height: 900 };
export const PHONE_VIEWPORT = { width: 390, height: 844 };

export { LOOPBACK_REMOTE_LIMITATION, expectedSettledBadge, roundMs };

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

async function stopServerProcess(child, { signal = "SIGINT", graceMs = 6_000 } = {}) {
  if (!child?.pid) return { exitCode: null, signalCode: null, clean: true };
  const exited = child.exitCode !== null || child.signalCode !== null
    ? Promise.resolve({ exitCode: child.exitCode, signalCode: child.signalCode })
    : new Promise((resolve) => child.once("exit", (exitCode, signalCode) => resolve({ exitCode, signalCode })));

  const waitWithTimeout = async (ms) => {
    let timer;
    try {
      return await Promise.race([
        exited.then((result) => ({ ...result, timedOut: false })),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve({ exitCode: null, signalCode: null, timedOut: true }), ms);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  };

  if (isWindows) {
    await killWindowsTree(child.pid);
    const forced = await waitWithTimeout(3_000);
    return { exitCode: forced.exitCode, signalCode: forced.signalCode, clean: false };
  }

  const signalPid = (pid, sig) => {
    try {
      process.kill(pid, sig);
    } catch (error) {
      if (error?.code !== "ESRCH") throw error;
    }
  };

  // Signal the WebUI server process first so it flushes durable stores cleanly
  // before any fallback process-group cleanup.
  signalPid(child.pid, signal);
  const graceful = await waitWithTimeout(graceMs);
  signalPid(-child.pid, "SIGKILL");
  const finalResult = graceful.timedOut ? await waitWithTimeout(1_000) : graceful;
  return {
    exitCode: finalResult.exitCode,
    signalCode: finalResult.signalCode,
    clean: !graceful.timedOut && finalResult.exitCode === 0 && finalResult.signalCode === null,
  };
}

async function readJsonLines(filePath) {
  const raw = await readFile(filePath, "utf8").catch((error) => {
    if (error?.code === "ENOENT") return "";
    throw error;
  });
  return raw.split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

export async function apiJson(origin, pathname, { method, body, headers } = {}) {
  const actualMethod = method || (body === undefined ? "GET" : "POST");
  const response = await fetch(`${origin}${pathname}`, {
    method: actualMethod,
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(headers || {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const payload = await response.json();
  if (!response.ok || payload?.ok !== true) {
    throw new Error(`${actualMethod} ${pathname} failed (${response.status}): ${JSON.stringify(payload)}`);
  }
  return payload.data;
}

export async function apiRaw(origin, pathname, { method, body, headers } = {}) {
  const actualMethod = method || (body === undefined ? "GET" : "POST");
  const response = await fetch(`${origin}${pathname}`, {
    method: actualMethod,
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(headers || {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  return { status: response.status, payload };
}

/**
 * Disposable strictly-loopback WebUI server backed by a logged fake-Pi wrapper
 * and isolated profile/config/session directories. Tracks every Pi process
 * launch so workspace browser tests can prove zero excess launches.
 */
export async function createDisposableWorkspaceServer({ sessionCount = 12, primingDelayMs = 60 } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), "pi-webui-sidebar-ws-"));
  const project = path.join(root, "project");
  const agent = path.join(root, "agent");
  const sessions = path.join(root, "sessions");
  const home = path.join(root, "home");
  const binDir = path.join(root, "bin");
  const serverTmp = path.join(root, "tmp");
  const startsFile = path.join(root, "starts.jsonl");
  const loggedFakePi = path.join(binDir, "logged-fake-pi.mjs");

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

    await writeFile(
      loggedFakePi,
      `#!/usr/bin/env node
import { appendFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
const args = process.argv.slice(2);
const sessionIdx = args.indexOf("--session");
const sessionFile = sessionIdx !== -1 ? args[sessionIdx + 1] : null;
appendFileSync(${JSON.stringify(startsFile)}, JSON.stringify({ args, pid: process.pid, sessionFile }) + "\\n");
if (sessionIdx !== -1 && ${primingDelayMs} > 0) await delay(${primingDelayMs});
process.argv[1] = ${JSON.stringify(fakePiCli)};
await import(${JSON.stringify(pathToFileURL(fakePiCli).href)});
`,
      "utf8",
    );
    await chmod(loggedFakePi, 0o755);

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

    async function start({ includeCwd = true, previousBootIdentity = currentBootIdentity } = {}) {
      if (child && child.exitCode === null && child.signalCode === null) {
        throw new Error("Server is already running; call stop() before starting again");
      }
      logs = "";
      let spawnError = null;
      const t0 = performance.now();
      const cliArgs = [
        serverScript,
        ...(includeCwd ? ["--cwd", canonicalProject] : []),
        "--host", "127.0.0.1",
        "--port", String(port),
        "--remote-auth",
        "--pi", loggedFakePi,
        "--",
        "--session-dir", sessions,
      ];
      child = spawn(process.execPath, cliArgs, {
        cwd: root,
        detached: !isWindows,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
        env: serverEnv,
      });
      child.on("error", (error) => { spawnError = error; });
      child.stdout.on("data", (chunk) => { logs = (logs + String(chunk)).slice(-32_000); });
      child.stderr.on("data", (chunk) => { logs = (logs + String(chunk)).slice(-32_000); });

      const deadline = Date.now() + STARTUP_BUDGET_MS;
      let bootIdentity = null;
      let ready = false;

      while (Date.now() < deadline && child.exitCode === null && !spawnError) {
        try {
          if (!bootIdentity) {
            const healthRes = await fetch(`${desktopOrigin}/api/health`, { signal: AbortSignal.timeout(500) });
            if (healthRes.ok) {
              const health = await healthRes.json();
              if (
                health?.ok === true
                && typeof health.bootIdentity === "string"
                && health.bootIdentity.length > 0
                && (!previousBootIdentity || health.bootIdentity !== previousBootIdentity)
              ) {
                bootIdentity = health.bootIdentity;
              }
            }
          }
          if (bootIdentity) {
            const tabsRes = await fetch(`${desktopOrigin}/api/tabs`, { signal: AbortSignal.timeout(1_000) });
            if (tabsRes.ok) {
              const payload = await tabsRes.json();
              if (
                payload?.ok === true
                && payload?.data?.historyBoot === bootIdentity
                && Array.isArray(payload?.data?.tabs)
              ) {
                ready = true;
                break;
              }
            }
          }
        } catch (error) {
          if (!["TypeError", "TimeoutError", "AbortError"].includes(error?.name)) throw error;
        }
        await delay(READY_POLL_INTERVAL_MS);
      }

      if (!ready || !bootIdentity) {
        throw new Error(
          `Disposable WebUI server did not become ready within ${STARTUP_BUDGET_MS} ms: `
          + `${spawnError?.message || `exit=${child.exitCode}`}\n${logs}`,
        );
      }
      currentBootIdentity = bootIdentity;
      return { bootIdentity, readyMs: roundMs(performance.now() - t0) };
    }

    async function stop({ signal = "SIGINT" } = {}) {
      const result = await stopServerProcess(child, { signal });
      child = null;
      return result;
    }

    async function restart({ signal = "SIGINT", includeCwd = false } = {}) {
      const prevBoot = currentBootIdentity;
      const stopResult = await stop({ signal });
      expect(
        stopResult.clean,
        `Expected clean ${signal} shutdown before restart, got ${JSON.stringify(stopResult)}\n${logs}`,
      ).toBe(true);
      const started = await start({ includeCwd, previousBootIdentity: prevBoot });
      return { stopResult, ...started };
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
        throw new Error("Expected enabled 4-digit remote PIN from /api/remote-auth");
      }
      return String(pin);
    }

    /** Non-version Pi launches in chronological order. */
    async function starts() {
      return (await readJsonLines(startsFile)).filter((entry) => !entry.args.includes("--version"));
    }

    async function closeAllTabs() {
      const data = await apiJson(desktopOrigin, "/api/tabs");
      const ids = (data.tabs || []).map((tab) => tab.id);
      if (ids.length) {
        await apiJson(desktopOrigin, "/api/tabs/close", { body: { ids, allowEmpty: true } });
      }
      const after = await apiJson(desktopOrigin, "/api/tabs");
      expect(after.tabs).toEqual([]);
    }

    async function close() {
      try {
        if (child && child.exitCode === null && child.signalCode === null) {
          await apiRaw(desktopOrigin, "/api/tabs").then(({ payload }) => {
            const ids = (payload?.data?.tabs || []).map((tab) => tab.id);
            return ids.length ? apiRaw(desktopOrigin, "/api/tabs/close", { body: { ids, allowEmpty: true } }) : null;
          }).catch(() => {});
        }
        await stop({ signal: "SIGINT" });
      } finally {
        await rm(root, { recursive: true, force: true, maxRetries: isWindows ? 5 : 0, retryDelay: 200 });
      }
    }

    return {
      root,
      port,
      desktopOrigin,
      remoteOrigin,
      projectCwd: canonicalProject,
      fixture,
      getLogs: () => logs,
      getBootIdentity: () => currentBootIdentity,
      start,
      stop,
      restart,
      verifyLocalhostReachable,
      fetchRemotePin,
      starts,
      closeAllTabs,
      close,
    };
  } catch (error) {
    await stopServerProcess(child);
    await rm(root, { recursive: true, force: true, maxRetries: isWindows ? 5 : 0, retryDelay: 200 });
    throw error;
  }
}

export function installTrafficMonitor(page) {
  const requests = [];
  const responses = [];
  const responseWaiters = new Set();
  let seq = 0;

  const notify = () => {
    for (const check of [...responseWaiters]) check();
  };

  page.on("request", (request) => {
    let parsed;
    try {
      parsed = new URL(request.url());
    } catch {
      return;
    }
    if (!parsed.pathname.startsWith("/api/")) return;
    // Never capture credentials from /api/remote-auth.
    const postDataText = parsed.pathname === "/api/remote-auth"
      ? null
      : (request.postData() ?? null);
    requests.push({
      seq: ++seq,
      method: request.method().toUpperCase(),
      pathname: parsed.pathname,
      search: parsed.search,
      postDataText,
      at: performance.now(),
    });
  });

  page.on("response", (response) => {
    let parsed;
    try {
      parsed = new URL(response.url());
    } catch {
      return;
    }
    if (!parsed.pathname.startsWith("/api/")) return;
    responses.push({
      seq: ++seq,
      method: response.request().method().toUpperCase(),
      pathname: parsed.pathname,
      search: parsed.search,
      status: response.status(),
      at: performance.now(),
    });
    notify();
  });

  return {
    mark: () => seq,
    requestsSince(after = 0, predicate = () => true) {
      return requests.filter((entry) => entry.seq > after && predicate(entry));
    },
    responsesSince(after = 0, predicate = () => true) {
      return responses.filter((entry) => entry.seq > after && predicate(entry));
    },
    waitForResponse(predicate, { after = 0, timeoutMs = 15_000, description = "API response" } = {}) {
      const find = () => responses.find((entry) => entry.seq > after && predicate(entry));
      const existing = find();
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          responseWaiters.delete(check);
          const tail = responses
            .filter((entry) => entry.seq > after)
            .slice(-10)
            .map((entry) => `${entry.method} ${entry.pathname} -> ${entry.status}`);
          reject(new Error(`Timed out after ${timeoutMs} ms waiting for ${description}. Recent: ${JSON.stringify(tail)}`));
        }, timeoutMs);
        const check = () => {
          const match = find();
          if (!match) return;
          clearTimeout(timer);
          responseWaiters.delete(check);
          resolve(match);
        };
        responseWaiters.add(check);
      });
    },
  };
}

export function assertNoPrivateTextOnWire(monitor, afterMark, { label, privateMarkers = [] } = {}) {
  const checked = monitor.requestsSince(
    afterMark,
    (req) => req.pathname === "/api/session-organization" || req.pathname.startsWith("/api/workspaces"),
  );
  for (const req of checked) {
    const wire = `${req.search || ""}\n${req.postDataText || ""}`;
    for (const marker of privateMarkers) {
      expect(wire, `${label}: private draft marker leaked on ${req.method} ${req.pathname}`).not.toContain(marker);
    }
    expect(wire, `${label}: draft identifier leaked on ${req.method} ${req.pathname}`).not.toMatch(/"draftId"|"draftText"|"composerDrafts"|"standaloneDrafts"/);
  }
}

export async function seedFocusedDesktopLayout(page) {
  await page.addInitScript(() => {
    if (window.location.protocol !== "http:" && window.location.protocol !== "https:") return;
    localStorage.setItem("pi-webui-layout-choice-made-v1", "1");
    if (!localStorage.getItem("pi-webui-shell-preferences-v1")) {
      localStorage.setItem("pi-webui-shell-preferences-v1", JSON.stringify({
        v: 1,
        desktopLayout: "focused",
        navigation: "left",
      }));
    }
  });
}

export async function seedPhoneLayout(page) {
  await page.addInitScript(() => {
    if (window.location.protocol !== "http:" && window.location.protocol !== "https:") return;
    localStorage.setItem("pi-webui-layout-choice-made-v1", "1");
  });
}

/**
 * Opens an independent desktop focused context on `http://127.0.0.1:<port>` and
 * an independent authorized phone `/remote` context on `http://localhost:<port>`
 * (390x844 touch) using a real `/remote-auth` PIN unlock without logging secrets.
 */
export async function openDesktopAndPhoneClients(browser, server, { expectedSavedCount, expectLiveStream = true } = {}) {
  const desktopContext = await browser.newContext({
    viewport: DESKTOP_VIEWPORT,
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  const phoneContext = await browser.newContext({
    viewport: PHONE_VIEWPORT,
    hasTouch: true,
    isMobile: true,
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });

  try {
    expect((await desktopContext.storageState()).origins).toEqual([]);
    expect((await phoneContext.storageState()).origins).toEqual([]);

    const desktopPage = await desktopContext.newPage();
    const phonePage = await phoneContext.newPage();
    const desktopMonitor = installTrafficMonitor(desktopPage);
    const phoneMonitor = installTrafficMonitor(phonePage);

    await seedFocusedDesktopLayout(desktopPage);
    await seedPhoneLayout(phonePage);

    // Real PIN unlock on localhost in the phone page before remote use; never log PIN or cookie.
    const pin = await server.fetchRemotePin();
    await phonePage.goto(`${server.remoteOrigin}/remote-auth?return=%2F`, { waitUntil: "domcontentloaded" });
    await phonePage.locator("#pin").fill(pin);
    await Promise.all([
      phoneMonitor.waitForResponse(
        (res) => res.method === "POST" && res.pathname === "/api/remote-auth" && res.status === 200,
        { timeoutMs: 10_000, description: "phone POST /api/remote-auth" },
      ),
      phonePage.waitForURL(`${server.remoteOrigin}/`, { timeout: 15_000 }),
      phonePage.locator("#submit").click(),
    ]);
    const phoneCookies = await phoneContext.cookies(server.remoteOrigin);
    expect(
      phoneCookies.some((cookie) => cookie.name === "pi_remote_auth" && cookie.value.length > 0),
      "expected pi_remote_auth cookie on phone remoteOrigin",
    ).toBe(true);

    await desktopPage.goto(`${server.desktopOrigin}/`, { waitUntil: "domcontentloaded" });

    await Promise.all([
      desktopMonitor.waitForResponse(
        (res) => res.method === "GET" && res.pathname === "/api/session-organization" && res.status === 200,
        { timeoutMs: 15_000, description: "desktop initial GET /api/session-organization" },
      ),
      desktopMonitor.waitForResponse(
        (res) => res.method === "GET" && res.pathname === "/api/tabs/history" && res.status === 200,
        { timeoutMs: 15_000, description: "desktop initial GET /api/tabs/history" },
      ),
      phoneMonitor.waitForResponse(
        (res) => res.method === "GET" && res.pathname === "/api/tabs" && res.status === 200,
        { timeoutMs: 15_000, description: "phone initial GET /api/tabs" },
      ),
      phoneMonitor.waitForResponse(
        (res) => res.method === "GET" && res.pathname === "/api/session-organization" && res.status === 200,
        { timeoutMs: 15_000, description: "phone initial GET /api/session-organization" },
      ),
      ...(expectLiveStream
        ? [
            desktopMonitor.waitForResponse(
              (res) => res.method === "GET" && res.pathname === "/api/events" && res.status === 200,
              { timeoutMs: 15_000, description: "desktop initial SSE /api/events" },
            ),
            phoneMonitor.waitForResponse(
              (res) => res.method === "GET" && res.pathname === "/api/events" && res.status === 200,
              { timeoutMs: 15_000, description: "phone initial SSE /api/events" },
            ),
          ]
        : []),
    ]);

    await expect(desktopPage.locator("#tabBar .session-shelves")).toBeVisible({ timeout: 15_000 });
    await expect(desktopPage.locator('[data-session-shelf-body="top"]')).toBeVisible({ timeout: 15_000 });
    if (typeof expectedSavedCount === "number") {
      await expect(
        desktopPage.locator('[data-session-shelf-toggle="settled"] .session-shelf-count'),
      ).toHaveText(expectedSettledBadge(expectedSavedCount), { timeout: 15_000 });
    }
    await expect(phonePage.locator("#promptInput")).toBeVisible({ timeout: 15_000 });

    /** Authoritative authenticated server query from the authorized phone context. */
    async function phoneApiJson(pathname, { method = "GET", body } = {}) {
      const response = await phoneContext.request.fetch(`${server.remoteOrigin}${pathname}`, {
        method,
        ...(body === undefined ? {} : { data: body }),
        timeout: 10_000,
      });
      const payload = await response.json();
      if (!response.ok() || payload?.ok !== true) {
        throw new Error(`phone ${method} ${pathname} failed (${response.status()}): ${JSON.stringify(payload)}`);
      }
      return payload.data;
    }

    return {
      desktopContext,
      phoneContext,
      desktopPage,
      phonePage,
      desktopMonitor,
      phoneMonitor,
      phoneApiJson,
      async close() {
        await Promise.allSettled([desktopContext.close(), phoneContext.close()]);
      },
    };
  } catch (error) {
    await Promise.allSettled([desktopContext.close(), phoneContext.close()]);
    throw error;
  }
}
