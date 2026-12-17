import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fakePiCli, startSessionServer } from "./fixtures/settled-session-server.mjs";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const serverScript = path.join(packageRoot, "bin", "pi-webui.mjs");

async function freePort() {
  const srv = createServer();
  await new Promise((resolve, reject) => {
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", resolve);
  });
  const { port } = srv.address();
  await new Promise((resolve, reject) => srv.close((err) => (err ? reject(err) : resolve())));
  return port;
}

const canEnforceChmod = process.platform !== "win32" && (typeof process.getuid !== "function" || process.getuid() !== 0);

function sessionLines({ id, cwd, name, prompt = "Plan the task" }) {
  const base = Date.UTC(2026, 5, 1, 10, 0, 0);
  const lines = [
    { type: "session", version: 3, id, timestamp: new Date(base).toISOString(), cwd },
    { type: "message", id: `${id}-u`, parentId: null, timestamp: new Date(base + 1_000).toISOString(), message: { role: "user", content: prompt, timestamp: base + 1_000 } },
    { type: "message", id: `${id}-a`, parentId: `${id}-u`, timestamp: new Date(base + 2_000).toISOString(), message: { role: "assistant", content: [{ type: "text", text: "Done." }], timestamp: base + 2_000 } },
  ];
  if (name) lines.push({ type: "session_info", id: `${id}-n`, parentId: `${id}-a`, timestamp: new Date(base + 3_000).toISOString(), name });
  return `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`;
}

async function waitForFile(filePath, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await stat(filePath).catch(() => null))?.isFile()) return true;
    await delay(50);
  }
  return false;
}

test("boot warms history after rollout, GET /api/tabs/history exposes complete without hiddenPaths, and no org endpoint is added", { timeout: 120_000 }, async (t) => {
  let missingFolder;
  let hiddenFilePath;
  const srv = await startSessionServer({
    piBin: fakePiCli,
    setup: async ({ project, sessions }) => {
      missingFolder = path.join(path.dirname(project), "gone-project");
      hiddenFilePath = path.join(sessions, "hidden.jsonl");
      await writeFile(path.join(sessions, "visible.jsonl"), sessionLines({ id: "vis-1", cwd: project, name: "Visible Thread" }));
      await writeFile(hiddenFilePath, sessionLines({ id: "hid-1", cwd: missingFolder, name: "Hidden Thread" }));
      // Leave the 25 ms racy-stat window so boot warmup persists the disk cache.
      await delay(40);
    },
  });
  t.after(() => srv.close());

  // Startup health & optional feature audit remain ready.
  const health = await srv.jsonFetch("/api/health");
  assert.equal(health.status, 200, JSON.stringify(health.json));
  assert.equal(health.json.ok, true);
  assert.equal(health.json.startupPhase, "ready");

  // No new organization endpoint is exposed in this task.
  const orgGet = await srv.jsonFetch("/api/session-organization");
  assert.equal(orgGet.status, 404);

  // Boot warmup runs automatically in parallel after rollout and writes the cache before any history GET.
  const cacheFile = path.join(srv.agent, "webui", "session-history-cache.v1.json");
  assert.equal(await waitForFile(cacheFile, 10_000), true, "boot warm() must scan and persist history cache before first GET /api/tabs/history");
  const diskCache = JSON.parse(await readFile(cacheFile, "utf8"));
  assert.equal(diskCache.version, 1);
  assert.equal(diskCache.entries.length, 2);

  // GET /api/tabs/history uses listCatalog, returns complete: true, and never exposes hiddenPaths.
  const historyRes = await srv.jsonFetch("/api/tabs/history");
  assert.equal(historyRes.status, 200, JSON.stringify(historyRes.json));
  assert.equal(historyRes.json.data.complete, true);
  assert.deepEqual(historyRes.json.data.sessions.map((s) => s.id), ["vis-1"]);
  assert.equal(Object.hasOwn(historyRes.json.data, "hiddenPaths"), false);
  assert.equal(Object.hasOwn(historyRes.json.data, "hiddenPathKeys"), false);
  const rawPayload = JSON.stringify(historyRes.json);
  assert.equal(rawPayload.includes("hidden.jsonl"), false, "hidden session path must never leak to HTTP responses");
  assert.equal(rawPayload.includes("gone-project"), false, "hidden working folder must never leak to HTTP responses");

  // Restoring the missing folder makes the hidden session visible again on the next catalog read.
  await mkdir(missingFolder, { recursive: true });
  const afterRestore = await srv.jsonFetch("/api/tabs/history");
  assert.equal(afterRestore.status, 200);
  assert.equal(afterRestore.json.data.complete, true);
  assert.deepEqual(afterRestore.json.data.sessions.map((s) => s.id).sort(), ["hid-1", "vis-1"]);
});

test("GET /api/tabs/history reports complete: false on unavailable root without blocking startup readiness and recovers cleanly", { timeout: 120_000 }, async (t) => {
  const srv = await startSessionServer({
    piBin: fakePiCli,
    setup: async ({ project, sessions }) => {
      await writeFile(path.join(sessions, "alpha.jsonl"), sessionLines({ id: "alpha-1", cwd: project, name: "Alpha" }));
      await delay(40);
      // Remove sessions root before boot so boot warm() hits a missing root.
      await rename(sessions, `${sessions}-moved`);
    },
  });
  t.after(() => srv.close());

  // Server must still reach readiness cleanly with no unhandled rejection.
  const health = await srv.jsonFetch("/api/health");
  assert.equal(health.status, 200);
  assert.equal(health.json.ok, true);

  const partial = await srv.jsonFetch("/api/tabs/history");
  assert.equal(partial.status, 200, JSON.stringify(partial.json));
  assert.equal(partial.json.data.complete, false);
  assert.deepEqual(partial.json.data.sessions, []);
  assert.equal(Object.hasOwn(partial.json.data, "hiddenPaths"), false);

  // Restore root -> complete: true and session appears.
  await rename(`${srv.sessions}-moved`, srv.sessions);
  const recovered = await srv.jsonFetch("/api/tabs/history");
  assert.equal(recovered.status, 200);
  assert.equal(recovered.json.data.complete, true);
  assert.deepEqual(recovered.json.data.sessions.map((s) => s.id), ["alpha-1"]);
});

test("history mutations (DELETE /api/tabs/:id, /name, offline rename) invalidate warm/active scans before version notification", { timeout: 120_000 }, async (t) => {
  const srv = await startSessionServer({
    piBin: fakePiCli,
    setup: async ({ project, sessions }) => {
      await writeFile(path.join(sessions, "one.jsonl"), sessionLines({ id: "one", cwd: project, name: "Original One" }));
      await writeFile(path.join(sessions, "two.jsonl"), sessionLines({ id: "two", cwd: project, name: "Original Two" }));
      await delay(40);
    },
  });
  t.after(() => srv.close());

  const initialHistory = await srv.jsonFetch("/api/tabs/history");
  assert.equal(initialHistory.status, 200);
  assert.equal(initialHistory.json.data.complete, true);
  const initialVersion = initialHistory.json.data.historyVersion;
  const one = initialHistory.json.data.sessions.find((s) => s.id === "one");
  assert.ok(one);

  // 1. Offline rename invalidates and advances historyVersion.
  const offlineRename = await srv.jsonFetch("/api/tabs/history/rename", {
    method: "POST",
    body: { sessionPath: one.path, sessionId: one.id, revision: one.revision, name: "Renamed Offline" },
  });
  assert.equal(offlineRename.status, 200, JSON.stringify(offlineRename.json));
  assert.ok(offlineRename.json.data.historyVersion > initialVersion);
  const afterOffline = await srv.jsonFetch("/api/tabs/history");
  assert.equal(afterOffline.json.data.sessions.find((s) => s.id === "one")?.title, "Renamed Offline");

  // 2. Direct DELETE /api/tabs/:id invalidates and bumps historyVersion.
  const tabsBefore = await srv.jsonFetch("/api/tabs");
  const versionBeforeDelete = tabsBefore.json.data.historyVersion;
  // Create a second tab so DELETE /api/tabs/:id is allowed (cannot close the last tab via DELETE).
  const created = await srv.jsonFetch("/api/tabs", { method: "POST", body: { cwd: srv.project } });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const secondTabId = created.json.data.tab.id;

  const delRes = await srv.jsonFetch(`/api/tabs/${encodeURIComponent(secondTabId)}`, { method: "DELETE" });
  assert.equal(delRes.status, 200, JSON.stringify(delRes.json));
  const tabsAfterDelete = await srv.jsonFetch("/api/tabs");
  assert.ok(
    tabsAfterDelete.json.data.historyVersion > versionBeforeDelete,
    "DELETE /api/tabs/:id must invalidate history and advance historyVersion",
  );

  // 3. Native /name command invalidates and bumps historyVersion.
  const remainingTabId = tabsAfterDelete.json.data.tabs[0]?.id;
  assert.ok(remainingTabId);
  const versionBeforeName = tabsAfterDelete.json.data.historyVersion;
  const nameRes = await srv.jsonFetch("/api/prompt", {
    method: "POST",
    body: { tabId: remainingTabId, message: "/name Renamed Via Slash" },
  });
  assert.equal(nameRes.status, 200, JSON.stringify(nameRes.json));
  const tabsAfterName = await srv.jsonFetch("/api/tabs");
  assert.ok(
    tabsAfterName.json.data.historyVersion > versionBeforeName,
    "/name command must invalidate history and advance historyVersion",
  );
});

test("startup optional-feature audit and health succeed when bun exits non-zero or is absent on PATH", { skip: !canEnforceChmod, timeout: 120_000 }, async (t) => {
  const binDir = await mkdtemp(path.join(tmpdir(), "webui-fake-bun-bin-"));
  t.after(() => rm(binDir, { recursive: true, force: true }));
  const failingBun = path.join(binDir, "bun");
  await writeFile(failingBun, "#!/bin/sh\nexit 1\n");
  await chmod(failingBun, 0o755);

  // Prepend failing bun stub ahead of PATH so bun pm bin -g fails non-zero.
  const srv = await startSessionServer({
    piBin: fakePiCli,
    extraEnv: { PATH: `${binDir}:${process.env.PATH || ""}` },
  });
  t.after(() => srv.close());

  const health = await srv.jsonFetch("/api/health");
  assert.equal(health.status, 200, JSON.stringify(health.json));
  assert.equal(health.json.ok, true);
  assert.equal(health.json.startupPhase, "ready");
});

test("startup gates return 503 while startup runs and boot warm() runs in parallel before readiness", { timeout: 120_000 }, async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "webui-boot-gate-"));
  const coordDir = await mkdtemp(path.join(tmpdir(), "webui-boot-coord-"));
  const project = path.join(root, "project");
  const agent = path.join(root, "agent");
  const sessions = path.join(root, "sessions");
  const home = path.join(root, "home");
  for (const dir of [project, agent, sessions, home, path.join(root, "config"), path.join(root, "cache"), path.join(root, "state")]) {
    await mkdir(dir, { recursive: true });
  }
  await writeFile(path.join(root, "settings.json"), "{}\n");
  await writeFile(path.join(sessions, "boot-warm.jsonl"), sessionLines({ id: "boot-warm-1", cwd: project, name: "Warmed At Boot" }));
  await delay(40);

  const probeStartedFile = path.join(root, "pi-startup-started");
  const probeReleaseFile = path.join(root, "pi-startup-release");
  const gatedPi = path.join(root, "gated-pi.mjs");
  await writeFile(gatedPi, `#!/usr/bin/env node
import { existsSync, writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
writeFileSync(${JSON.stringify(probeStartedFile)}, "started\\n");
const deadline = Date.now() + 30_000;
while (!existsSync(${JSON.stringify(probeReleaseFile)}) && Date.now() < deadline) {
  await delay(30);
}
process.argv[1] = ${JSON.stringify(fakePiCli)};
await import(${JSON.stringify(pathToFileURL(fakePiCli).href)});
`);
  await chmod(gatedPi, 0o755);

  const port = await freePort();
  const baseURL = `http://127.0.0.1:${port}`;
  const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("PI_") && !k.startsWith("FAKE_PI_")));
  const child = spawn(process.execPath, [
    serverScript,
    "--cwd", project,
    "--host", "127.0.0.1",
    "--port", String(port),
    "--pi", gatedPi,
    "--", "--session-dir", sessions,
  ], {
    detached: process.platform !== "win32",
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...cleanEnv,
      NODE_ENV: "test",
      HOME: home,
      USERPROFILE: home,
      XDG_CONFIG_HOME: path.join(root, "config"),
      XDG_CACHE_HOME: path.join(root, "cache"),
      XDG_STATE_HOME: path.join(root, "state"),
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      PI_OFFLINE: "1",
      PI_CODING_AGENT_DIR: agent,
      PI_SESSION_SUMMARY_CONFIG_FILE: path.join(root, "session-summary.json"),
      PI_WEBUI_SETTINGS_FILE: path.join(root, "settings.json"),
      PI_WEBUI_UPDATE_TEST_HOME: coordDir,
      PI_WEBUI_RPC_SUPERVISOR: "0",
    },
  });

  t.after(async () => {
    await writeFile(probeReleaseFile, "release\n").catch(() => {});
    if (child.exitCode === null && child.signalCode === null) {
      try { child.kill("SIGINT"); } catch {}
      await Promise.race([new Promise((resolve) => child.once("exit", resolve)), delay(5_000)]);
      if (child.exitCode === null && child.signalCode === null && process.platform !== "win32") {
        try { process.kill(-child.pid, "SIGKILL"); } catch {}
      }
    }
    await rm(root, { recursive: true, force: true });
    await rm(coordDir, { recursive: true, force: true });
  });

  // Wait until initial tab startup is paused (server is listening, startupProbeReady is still false).
  assert.equal(await waitForFile(probeStartedFile, 20_000), true, "expected gated initial tab startup to begin");

  // While startup is held, startup gates must return 503 on both /api/health and /api/tabs/history.
  const pendingHealth = await fetch(`${baseURL}/api/health`);
  const pendingHealthJson = await pendingHealth.json();
  assert.equal(pendingHealth.status, 503, JSON.stringify(pendingHealthJson));
  assert.equal(pendingHealthJson.ok, false);

  const pendingHistory = await fetch(`${baseURL}/api/tabs/history`);
  assert.equal(pendingHistory.status, 503, "GET /api/tabs/history must stay gated by startupProbeReady");

  // Meanwhile boot warm() already ran in parallel after listenWithRetry and persisted the scan cache.
  const cacheFile = path.join(agent, "webui", "session-history-cache.v1.json");
  assert.equal(await waitForFile(cacheFile, 10_000), true, "boot warm() must run in parallel before startup readiness");

  // Release initial tab startup -> server completes startup and gates open to 200.
  await writeFile(probeReleaseFile, "go\n");
  let readyHealth = null;
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const res = await fetch(`${baseURL}/api/health`).catch(() => null);
    if (res?.status === 200) {
      readyHealth = await res.json();
      break;
    }
    await delay(50);
  }
  assert.ok(readyHealth?.ok === true, "server must reach /api/health 200 after startup completes");

  const readyHistory = await fetch(`${baseURL}/api/tabs/history`);
  const readyHistoryJson = await readyHistory.json();
  assert.equal(readyHistory.status, 200, JSON.stringify(readyHistoryJson));
  assert.equal(readyHistoryJson.data.complete, true);
  assert.deepEqual(readyHistoryJson.data.sessions.map((s) => s.id), ["boot-warm-1"]);
  assert.equal(Object.hasOwn(readyHistoryJson.data, "hiddenPaths"), false);
});
