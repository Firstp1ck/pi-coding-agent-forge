import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { computeCatalogId, sidebarStoreFile } from "../lib/server/sidebar-identity.mjs";
import { connectRpcSupervisor } from "../lib/rpc-supervisor-client.mjs";
import { inspectSupervisorState, readSupervisorState, supervisorPaths, supervisorPidIsAlive } from "../lib/rpc-supervisor-state.mjs";
import { fakePiCli, isWindows, startSessionServer } from "./fixtures/settled-session-server.mjs";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const serverScript = path.join(packageRoot, "bin", "pi-webui.mjs");

async function makeScratchDir(prefix) {
  return mkdtemp(path.join(tmpdir(), prefix));
}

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

function lanAddress() {
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family === "IPv4" && !entry.internal && !entry.address.startsWith("127.")) {
        return entry.address;
      }
    }
  }
  return null;
}

function sessionLines({ id, cwd, name, prompt = "Plan the task" }) {
  const base = Date.UTC(2026, 6, 1, 10, 0, 0);
  const lines = [
    { type: "session", version: 3, id, timestamp: new Date(base).toISOString(), cwd },
    { type: "message", id: `${id}-u`, parentId: null, timestamp: new Date(base + 1_000).toISOString(), message: { role: "user", content: prompt, timestamp: base + 1_000 } },
    { type: "message", id: `${id}-a`, parentId: `${id}-u`, timestamp: new Date(base + 2_000).toISOString(), message: { role: "assistant", content: [{ type: "text", text: "Done." }], timestamp: base + 2_000 } },
  ];
  if (name) lines.push({ type: "session_info", id: `${id}-n`, parentId: `${id}-a`, timestamp: new Date(base + 3_000).toISOString(), name });
  return `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`;
}

function waitForChildExit(child, timeoutMs) {
  if (!child || child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const finish = (exited) => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      child.off("exit", onExit);
      child.off("error", onError);
      resolve(exited);
    };
    const onExit = () => finish(true);
    const onError = () => {
      if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) {
        finish(true);
      }
    };
    child.once("exit", onExit);
    child.once("error", onError);
    if (child.exitCode !== null || child.signalCode !== null) {
      finish(true);
      return;
    }
    timer = setTimeout(() => finish(child.exitCode !== null || child.signalCode !== null), timeoutMs);
  });
}

async function waitUntil(predicate, timeoutMs, intervalMs = 50) {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    if (await predicate()) return true;
    const remaining = deadline - Date.now();
    if (remaining <= 0) return false;
    await delay(Math.min(intervalMs, remaining));
  }
}

async function spawnCustomWebui({
  root,
  port,
  host = "127.0.0.1",
  piBin = fakePiCli,
  extraArgs = [],
  includeCwd = true,
  supervised = false,
  extraEnv = {},
  onSpawn = null,
}) {
  const project = path.join(root, "project");
  const agent = path.join(root, "agent");
  const sessions = path.join(root, "sessions");
  const home = path.join(root, "home");
  const coordDir = path.join(root, "coord");
  for (const dir of [project, agent, sessions, home, coordDir, path.join(root, "config"), path.join(root, "cache"), path.join(root, "state")]) {
    await mkdir(dir, { recursive: true });
  }
  const settingsFile = path.join(root, "settings.json");
  await writeFile(settingsFile, "{}\n", { flag: "wx" }).catch(() => {});

  const args = [
    serverScript,
    ...(includeCwd ? ["--cwd", project] : []),
    "--host", host,
    "--port", String(port),
    "--pi", piBin,
    ...extraArgs,
    "--", "--session-dir", sessions,
  ];
  const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("PI_") && !k.startsWith("FAKE_PI_")));
  const child = spawn(process.execPath, args, {
    detached: !isWindows,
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
      PI_WEBUI_SETTINGS_FILE: settingsFile,
      PI_WEBUI_UPDATE_TEST_HOME: coordDir,
      PI_WEBUI_RPC_SUPERVISOR: supervised ? "1" : "0",
      ...extraEnv,
    },
  });

  let logs = "";
  let spawnError = null;
  let spawnFailed = false;
  child.on("error", (err) => {
    spawnError = err;
    if (child.pid === undefined) spawnFailed = true;
  });
  child.stdout.on("data", (d) => { logs = (logs + d).slice(-16_000); });
  child.stderr.on("data", (d) => { logs = (logs + d).slice(-16_000); });

  const isAlive = () => !spawnFailed && child.exitCode === null && child.signalCode === null;

  async function stop(signal = "SIGINT") {
    if (!isAlive()) return true;
    try { child.kill(signal); } catch {}
    if (await waitForChildExit(child, 6_000)) return true;
    if (!isAlive()) return true;
    try { child.kill("SIGKILL"); } catch {}
    return (await waitForChildExit(child, 2_000)) || !isAlive();
  }

  const baseURL = `http://127.0.0.1:${port}`;
  async function jsonFetch(pathname, opts = {}, targetHost = "127.0.0.1") {
    const res = await fetch(`http://${targetHost}:${port}${pathname}`, {
      ...opts,
      headers: opts.body !== undefined && typeof opts.body !== "string"
        ? { "content-type": "application/json", ...(opts.headers || {}) }
        : opts.headers,
      body: opts.body !== undefined && typeof opts.body !== "string"
        ? JSON.stringify(opts.body)
        : opts.body,
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { status: res.status, headers: res.headers, json, text };
  }

  const handle = { child, port, baseURL, project, agent, sessions, isAlive, stop, jsonFetch, getLogs: () => logs };
  onSpawn?.(handle);

  let ready = false;
  const deadline = Date.now() + 30_000;
  try {
    while (Date.now() < deadline && isAlive() && !spawnError) {
      try {
        const res = await fetch(`${baseURL}/api/health`, { signal: AbortSignal.timeout(500) });
        if (res.ok) {
          ready = true;
          break;
        }
      } catch {}
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      await delay(Math.min(80, remaining));
    }
    if (!ready) {
      const stopped = onSpawn ? null : await stop("SIGINT");
      const stopDetail = stopped === null ? "" : ` (stopped=${stopped})`;
      assert.fail(`custom webui failed to start${stopDetail}: ${spawnError?.message || ""}\n${logs}`);
    }
  } catch (err) {
    if (!ready && !onSpawn && isAlive()) {
      await stop("SIGINT");
    }
    throw err;
  }

  return handle;
}

function openSseReader(url) {
  const controller = new AbortController();
  const events = [];
  const waiters = [];
  const notify = () => {
    for (let i = waiters.length - 1; i >= 0; i -= 1) {
      const w = waiters[i];
      const match = events.find(w.predicate);
      if (match) {
        waiters.splice(i, 1);
        clearTimeout(w.timer);
        w.resolve(match);
      }
    }
  };

  const loop = (async () => {
    const res = await fetch(url, { signal: controller.signal });
    assert.equal(res.status, 200, `SSE connect failed with ${res.status}`);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf("\n\n")) !== -1) {
        const frame = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        for (const line of frame.split("\n")) {
          if (!line.startsWith("data: ")) continue;
          try {
            events.push(JSON.parse(line.slice(6)));
            notify();
          } catch {}
        }
      }
    }
  })().catch(() => {});

  return {
    events,
    waitFor(predicate, timeoutMs = 10_000) {
      const existing = events.find(predicate);
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const idx = waiters.findIndex((w) => w.resolve === resolve);
          if (idx >= 0) waiters.splice(idx, 1);
          reject(new Error(`Timed out waiting for SSE event; saw: ${events.map((e) => e.type).join(", ")}`));
        }, timeoutMs);
        waiters.push({ predicate, resolve, reject, timer });
      });
    },
    close() {
      controller.abort();
      return loop;
    },
  };
}

test("tabless GET/PUT /api/session-organization with zero tabs, actions, partial/all conflicts, migration import, validation, limits, and old-client Resume", { timeout: 120_000 }, async (t) => {
  const root = await makeScratchDir("webui-org-zero-tabs-");
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = path.join(root, "project");
  const sessions = path.join(root, "sessions");
  await mkdir(project, { recursive: true });
  await mkdir(sessions, { recursive: true });

  const s1Path = path.join(sessions, "s1.jsonl");
  const s2Path = path.join(sessions, "s2.jsonl");
  const s3Path = path.join(sessions, "s3.jsonl");
  await writeFile(s1Path, sessionLines({ id: "s1", cwd: project, name: "Session One" }));
  await writeFile(s2Path, sessionLines({ id: "s2", cwd: project, name: "Session Two" }));
  await writeFile(s3Path, sessionLines({ id: "s3", cwd: project, name: "Session Three" }));
  await delay(40);

  const port = await freePort();
  const srv = await spawnCustomWebui({ root, port, includeCwd: false });
  t.after(() => srv.stop());

  // Zero tabs open!
  const tabsRes = await srv.jsonFetch("/api/tabs");
  assert.equal(tabsRes.status, 200);
  assert.deepEqual(tabsRes.json.data.tabs, []);
  const ctx = tabsRes.json.data.organization;
  assert.ok(ctx);
  assert.equal(ctx.status, "ready");
  assert.equal(ctx.readOnly, false);
  assert.equal(ctx.workspaceId, ctx.initialWorkspaceId);
  assert.equal(ctx.activationGeneration, 1);
  assert.equal(typeof tabsRes.json.data.historyBoot, "string");
  assert.equal(typeof tabsRes.json.data.historyVersion, "number");

  // Full GET /api/session-organization works with zero tabs.
  const get1 = await srv.jsonFetch("/api/session-organization");
  assert.equal(get1.status, 200);
  assert.equal(get1.headers.get("cache-control"), "private, no-store");
  assert.equal(get1.json.data.unchanged, false);
  assert.deepEqual(get1.json.data.records, []);

  // Conditional GET returns unchanged: true.
  const getCond = await srv.jsonFetch(
    `/api/session-organization?sinceRevision=${ctx.revision}&boot=${encodeURIComponent(ctx.boot)}&catalogId=${encodeURIComponent(ctx.catalogId)}&workspaceId=${encodeURIComponent(ctx.workspaceId)}&activationGeneration=${ctx.activationGeneration}`,
  );
  assert.equal(getCond.status, 200);
  assert.equal(getCond.json.data.unchanged, true);

  // Stale boot -> 409 STALE_BOOT with server context.
  const staleBoot = await srv.jsonFetch("/api/session-organization?boot=wrong-boot");
  assert.equal(staleBoot.status, 409);
  assert.equal(staleBoot.json.code, "STALE_BOOT");
  assert.equal(staleBoot.json.data.boot, ctx.boot);

  // Legacy migration import (items, requireInitialWorkspace: true enforced server-side).
  const historyBefore = (await srv.jsonFetch("/api/tabs")).json.data.historyVersion;
  const migRes = await srv.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: ctx.boot,
      catalogId: ctx.catalogId,
      workspaceId: ctx.workspaceId,
      activationGeneration: ctx.activationGeneration,
      items: [
        { target: { kind: "saved", path: s1Path, sessionId: "s1" }, place: "top", pinned: true },
        { target: { kind: "saved", path: path.join(sessions, "missing.jsonl"), sessionId: "missing" }, pinned: true },
      ],
    },
  });
  assert.equal(migRes.status, 200, JSON.stringify(migRes.json));
  assert.equal(migRes.headers.get("cache-control"), "private, no-store");
  assert.equal(migRes.json.data.committed, true);
  assert.equal(migRes.json.data.partial, true);
  assert.equal(migRes.json.data.results[0].acknowledged, true);
  assert.equal(migRes.json.data.results[0].status, "applied");
  assert.equal(migRes.json.data.results[0].record.place, "top");
  assert.equal(migRes.json.data.results[0].record.pinOrder, 1);
  assert.equal(migRes.json.data.results[1].acknowledged, false);
  assert.equal(migRes.json.data.results[1].status, "deferred");
  assert.equal(migRes.json.data.results[1].code, "TARGET_UNAVAILABLE");

  // Organization edits must NOT bump historyVersion.
  assert.equal((await srv.jsonFetch("/api/tabs")).json.data.historyVersion, historyBefore);

  // Partial action batch: s2 succeeds (rev 0), s1 conflicts (expectedRevision 0 vs current 1) -> 200 partial!
  const partialPut = await srv.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: ctx.boot,
      catalogId: ctx.catalogId,
      workspaceId: ctx.workspaceId,
      activationGeneration: ctx.activationGeneration,
      actions: [
        { action: "pin", target: { kind: "saved", path: s2Path, sessionId: "s2" }, expectedRevision: 0 },
        { action: "unpin", target: { kind: "saved", path: s1Path, sessionId: "s1" }, expectedRevision: 0 },
      ],
    },
  });
  assert.equal(partialPut.status, 200, JSON.stringify(partialPut.json));
  assert.equal(partialPut.json.data.committed, true);
  assert.equal(partialPut.json.data.partial, true);
  assert.equal(partialPut.json.data.results[0].ok, true);
  assert.equal(partialPut.json.data.results[1].ok, false);
  assert.equal(partialPut.json.data.results[1].code, "REVISION_CONFLICT");
  assert.equal(partialPut.json.data.results[1].currentState.pinOrder, 1);

  // All-conflict batch -> 409 WITH data.results!
  const allConflict = await srv.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: ctx.boot,
      catalogId: ctx.catalogId,
      workspaceId: ctx.workspaceId,
      activationGeneration: ctx.activationGeneration,
      actions: [
        { action: "settle", target: { kind: "saved", path: s1Path, sessionId: "s1" }, expectedRevision: 0 },
      ],
    },
  });
  assert.equal(allConflict.status, 409, JSON.stringify(allConflict.json));
  assert.equal(allConflict.json.ok, false);
  assert.equal(Array.isArray(allConflict.json.data.results), true);
  assert.equal(allConflict.json.data.results[0].code, "REVISION_CONFLICT");

  // Validation & security checks: Origin, Sec-Fetch-Site, Content-Type, >100 items, >256 KiB, draft data.
  assert.equal((await srv.jsonFetch("/api/session-organization", { headers: { origin: "https://evil.example" } })).status, 403);
  assert.equal((await srv.jsonFetch("/api/session-organization", { method: "PUT", headers: { "sec-fetch-site": "cross-site" }, body: {} })).status, 403);
  assert.equal((await srv.jsonFetch("/api/session-organization", { method: "PUT", headers: { "content-type": "text/plain" }, body: "{}" })).status, 415);

  const tooManyActions = Array.from({ length: 101 }, (_, i) => ({
    action: "pin",
    target: { kind: "saved", path: path.join(sessions, `a${i}.jsonl`), sessionId: `a${i}` },
    expectedRevision: 0,
  }));
  const over100 = await srv.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: { boot: ctx.boot, catalogId: ctx.catalogId, workspaceId: ctx.workspaceId, activationGeneration: ctx.activationGeneration, actions: tooManyActions },
  });
  assert.equal(over100.status, 413);
  assert.equal(over100.json.code, "BATCH_LIMIT_EXCEEDED");

  const hugeBody = JSON.stringify({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "pin", target: { kind: "saved", path: s1Path, sessionId: "x".repeat(270_000) }, expectedRevision: 0 }],
  });
  const over256k = await srv.jsonFetch("/api/session-organization", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: hugeBody,
  });
  assert.equal(over256k.status, 413);
  assert.equal(over256k.json.code, "BATCH_LIMIT_EXCEEDED");

  const draftAttempt = await srv.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: ctx.boot,
      catalogId: ctx.catalogId,
      workspaceId: ctx.workspaceId,
      activationGeneration: ctx.activationGeneration,
      actions: [{ action: "pin", target: { kind: "saved", path: s1Path, sessionId: "s1", draftText: "secret" }, expectedRevision: 0 }],
    },
  });
  assert.equal(draftAttempt.status, 400);
  assert.equal(draftAttempt.json.code, "DRAFT_DATA_FORBIDDEN");

  // Old-client Resume (`includeSnapshot: false`): s3 (unknown) defaults to Settled; s1 (pinned top) preserves choices!
  const histList = await srv.jsonFetch("/api/tabs/history");
  assert.equal(histList.status, 200);
  const s3Entry = histList.json.data.sessions.find((s) => s.id === "s3");
  const s1Entry = histList.json.data.sessions.find((s) => s.id === "s1");

  const resumeS3 = await srv.jsonFetch("/api/tabs/history", {
    method: "POST",
    body: { sessionPath: s3Entry.path, sessionId: s3Entry.id, includeSnapshot: false },
  });
  assert.equal(resumeS3.status, 200, JSON.stringify(resumeS3.json));
  assert.equal(resumeS3.json.data.tab.organizationTarget.kind, "saved");
  assert.equal(resumeS3.json.data.tab.organizationTarget.sessionId, "s3");

  const resumeS1 = await srv.jsonFetch("/api/tabs/history", {
    method: "POST",
    body: { sessionPath: s1Entry.path, sessionId: s1Entry.id, includeSnapshot: false },
  });
  assert.equal(resumeS1.status, 200, JSON.stringify(resumeS1.json));

  const orgAfterResume = await srv.jsonFetch("/api/session-organization");
  const recS3 = orgAfterResume.json.data.records.find((r) => r.sessionId === "s3");
  const recS1 = orgAfterResume.json.data.records.find((r) => r.sessionId === "s1");
  assert.equal(recS3.place, "settled", "resuming an unknown saved thread defaults to Settled");
  assert.equal(recS1.place, "top", "resuming a saved thread preserves existing placement");
  assert.equal(recS1.pinOrder, 1, "resuming a saved thread preserves existing pin");
});

test("SSE greeting carries organization + historyVersion, PUT broadcasts webui_session_organization_changed without bumping historyVersion, and remote PIN auth applies", { timeout: 120_000 }, async (t) => {
  const root = await makeScratchDir("webui-org-sse-auth-");
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = path.join(root, "project");
  const sessions = path.join(root, "sessions");
  await mkdir(project, { recursive: true });
  await mkdir(sessions, { recursive: true });
  const s1Path = path.join(sessions, "s1.jsonl");
  await writeFile(s1Path, sessionLines({ id: "s1", cwd: project, name: "SSE Thread" }));
  await delay(40);

  const lan = lanAddress();
  const port = await freePort();
  const srv = await spawnCustomWebui({ root, port, host: lan ? "0.0.0.0" : "127.0.0.1" });
  t.after(() => srv.stop());

  const tabsRes = await srv.jsonFetch("/api/tabs");
  const tab = tabsRes.json.data.tabs[0];
  const ctx = tabsRes.json.data.organization;
  const histVersionBefore = tabsRes.json.data.historyVersion;

  const sse = openSseReader(`${srv.baseURL}/api/events?tab=${encodeURIComponent(tab.id)}`);
  t.after(() => sse.close());

  const connected = await sse.waitFor((e) => e.type === "webui_connected");
  assert.equal(connected.organization.boot, ctx.boot);
  assert.equal(connected.organization.catalogId, ctx.catalogId);
  assert.equal(connected.organization.workspaceId, ctx.workspaceId);
  assert.equal(connected.organization.initialWorkspaceId, ctx.initialWorkspaceId);
  assert.equal(connected.organization.activationGeneration, ctx.activationGeneration);
  assert.equal(connected.historyBoot, ctx.boot);
  assert.equal(connected.historyVersion, histVersionBefore);

  // Pin saved session -> SSE receives webui_session_organization_changed, NOT webui_session_history_changed.
  const putRes = await srv.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: ctx.boot,
      catalogId: ctx.catalogId,
      workspaceId: ctx.workspaceId,
      activationGeneration: ctx.activationGeneration,
      actions: [{ action: "pin", target: { kind: "saved", path: s1Path, sessionId: "s1" }, expectedRevision: 0 }],
    },
  });
  assert.equal(putRes.status, 200);
  const changedEvent = await sse.waitFor((e) => e.type === "webui_session_organization_changed");
  assert.equal(changedEvent.boot, ctx.boot);
  assert.equal(changedEvent.catalogId, ctx.catalogId);
  assert.equal(changedEvent.workspaceId, ctx.workspaceId);
  assert.equal(changedEvent.activationGeneration, ctx.activationGeneration);
  assert.equal(changedEvent.revision, putRes.json.data.revision);
  assert.equal(sse.events.some((e) => e.type === "webui_session_history_changed"), false);

  // Remote PIN auth enforcement when LAN interface is available.
  if (lan) {
    const enableAuth = await srv.jsonFetch("/api/remote-auth/settings", { method: "POST", body: { enabled: true } });
    assert.equal(enableAuth.status, 200);
    const pin = enableAuth.json.data.auth.pin;
    assert.ok(pin);

    const unauthGet = await srv.jsonFetch("/api/session-organization", {}, lan);
    assert.equal(unauthGet.status, 401);
    const unauthPut = await srv.jsonFetch("/api/session-organization", { method: "PUT", body: {} }, lan);
    assert.equal(unauthPut.status, 401);

    const authLogin = await srv.jsonFetch("/api/remote-auth", { method: "POST", body: { pin } }, lan);
    assert.equal(authLogin.status, 200, JSON.stringify(authLogin.json));
    const cookie = (authLogin.headers.get("set-cookie") || "").split(";", 1)[0];
    assert.ok(cookie);

    const authGet = await srv.jsonFetch("/api/session-organization", { headers: { cookie } }, lan);
    assert.equal(authGet.status, 200);
    assert.equal(authGet.json.data.records.length, 1);

    const authPut = await srv.jsonFetch("/api/session-organization", {
      method: "PUT",
      headers: { cookie },
      body: {
        boot: ctx.boot,
        catalogId: ctx.catalogId,
        workspaceId: ctx.workspaceId,
        activationGeneration: ctx.activationGeneration,
        actions: [{ action: "unpin", target: { kind: "saved", path: s1Path, sessionId: "s1" }, expectedRevision: 1 }],
      },
    }, lan);
    assert.equal(authPut.status, 200);
    assert.equal(authPut.json.data.committed, true);
  }
});

test("degraded store permits normal tabs and prompts while refusing org mutations, and --no-session omits org capability and returns 501", { timeout: 120_000 }, async (t) => {
  // 1. Corrupt store -> degraded mode while normal tabs still work.
  const degradedSrv = await startSessionServer({
    piBin: fakePiCli,
    setup: async ({ agent, sessions }) => {
      const catalogId = computeCatalogId({ sessionRoot: sessions, customDir: true, agent: "pi", profileDir: agent });
      const file = sidebarStoreFile({ agentDir: agent, catalogId });
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, "{corrupt json\n", "utf8");
    },
  });
  t.after(() => degradedSrv.close());

  const tabsRes = await degradedSrv.jsonFetch("/api/tabs");
  assert.equal(tabsRes.status, 200);
  assert.equal(tabsRes.json.data.organization.status, "degraded");
  assert.equal(tabsRes.json.data.organization.readOnly, true);
  assert.equal(tabsRes.json.data.organization.errorCode, "CORRUPT_STORE");
  assert.ok(tabsRes.json.data.tabs.length >= 1);

  // Normal tab creation & prompt still succeed in degraded mode.
  const newTabRes = await degradedSrv.jsonFetch("/api/tabs", { method: "POST", body: { cwd: degradedSrv.project } });
  assert.equal(newTabRes.status, 201, JSON.stringify(newTabRes.json));
  const promptRes = await degradedSrv.jsonFetch("/api/prompt", {
    method: "POST",
    body: { tabId: newTabRes.json.data.tab.id, message: "hello in degraded mode" },
  });
  assert.equal(promptRes.status, 200);

  // GET /api/session-organization returns 200 degraded view; PUT returns 503 STORE_READ_ONLY.
  const degGet = await degradedSrv.jsonFetch("/api/session-organization");
  assert.equal(degGet.status, 200);
  assert.equal(degGet.json.data.status, "degraded");
  assert.equal(degGet.json.data.readOnly, true);

  const degCtx = tabsRes.json.data.organization;
  const degPut = await degradedSrv.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: degCtx.boot,
      catalogId: degCtx.catalogId,
      workspaceId: degCtx.workspaceId,
      activationGeneration: degCtx.activationGeneration,
      actions: [{ action: "pin", target: newTabRes.json.data.tab.organizationTarget, expectedRevision: 0 }],
    },
  });
  assert.equal(degPut.status, 503);
  assert.equal(degPut.json.code, "STORE_READ_ONLY");
  assert.equal(degPut.json.data.degradedErrorCode, "CORRUPT_STORE");

  // 2. --no-session mode omits data.organization and tab.organizationTarget, and returns 501.
  const noSessionRoot = await makeScratchDir("webui-org-nosession-");
  t.after(() => rm(noSessionRoot, { recursive: true, force: true }));
  const nsPort = await freePort();
  const nsSrv = await spawnCustomWebui({ root: noSessionRoot, port: nsPort, extraArgs: ["--no-session"] });
  t.after(() => nsSrv.stop());

  const nsTabs = await nsSrv.jsonFetch("/api/tabs");
  assert.equal(nsTabs.status, 200);
  assert.equal(Object.hasOwn(nsTabs.json.data, "organization"), false);
  assert.equal(Object.hasOwn(nsTabs.json.data.tabs[0], "organizationTarget"), false);

  const nsGet = await nsSrv.jsonFetch("/api/session-organization");
  assert.equal(nsGet.status, 501);
  assert.equal(nsGet.headers.get("cache-control"), "private, no-store");
  const nsPut = await nsSrv.jsonFetch("/api/session-organization", { method: "PUT", body: {} });
  assert.equal(nsPut.status, 501);
  assert.equal(nsPut.headers.get("cache-control"), "private, no-store");
});

test("live first-save promotion, /clone & explicit-parent replacement (including failed follow-up), Settle active-work rejection, and supervised conversationKey rebind", { skip: isWindows, timeout: 120_000 }, async (t) => {
  const root = await makeScratchDir("webui-org-lifecycle-");
  const project = path.join(root, "project");
  const agent = path.join(root, "agent");
  const sessions = path.join(root, "sessions");
  let port = null;
  let supPaths = null;
  let srv1 = null;
  let srv2 = null;
  const knownSupervisorPids = new Set();
  const knownTabPids = new Set();

  const recordSupervisorPids = (state, tabs = state?.tabs) => {
    if (Number.isInteger(state?.pid) && state.pid > 0) knownSupervisorPids.add(state.pid);
    for (const tab of tabs || []) {
      if (Number.isInteger(tab?.pid) && tab.pid > 0) knownTabPids.add(tab.pid);
    }
  };

  t.after(async () => {
    const failures = [];
    let resolvedSupPaths = supPaths;
    if (!resolvedSupPaths && port !== null) {
      try {
        resolvedSupPaths = await supervisorPaths({ agentDir: agent, port });
      } catch (err) {
        failures.push(`could not resolve supervisor paths: ${err?.message || err}`);
      }
    }

    // Snapshot supervisor and tab PIDs before signaling SIGINT so exit can
    // still be verified after the supervisor deletes its state file.
    if (resolvedSupPaths) {
      const before = await inspectSupervisorState(resolvedSupPaths);
      recordSupervisorPids(before.state);
    }

    const hadLiveServer = Boolean(srv2?.isAlive() || srv1?.isAlive());
    if (srv2) {
      const stopped = await srv2.stop("SIGINT");
      if (!stopped) failures.push(`srv2 (pid ${srv2.child.pid ?? "unknown"}) did not exit`);
    }
    if (srv1) {
      const stopped = await srv1.stop("SIGINT");
      if (!stopped) failures.push(`srv1 (pid ${srv1.child.pid ?? "unknown"}) did not exit`);
    }

    if (resolvedSupPaths) {
      let lastInspect = await inspectSupervisorState(resolvedSupPaths);
      recordSupervisorPids(lastInspect.state);

      const allTrackedExited = async () => {
        lastInspect = await inspectSupervisorState(resolvedSupPaths);
        recordSupervisorPids(lastInspect.state);
        if (lastInspect.status === "corrupt" || lastInspect.status === "unreadable") return false;
        if (lastInspect.status === "valid" && supervisorPidIsAlive(lastInspect.state.pid)) return false;
        for (const pid of knownSupervisorPids) {
          if (supervisorPidIsAlive(pid)) return false;
        }
        for (const pid of knownTabPids) {
          if (supervisorPidIsAlive(pid)) return false;
        }
        return true;
      };

      // Give a SIGINT-triggered shutdown a short window to finish before
      // falling back to an authenticated shutdown for a retained supervisor.
      let exited = hadLiveServer ? await waitUntil(allTrackedExited, 2_000) : await allTrackedExited();

      let supervisorShutdownError = null;
      if (!exited && lastInspect.status === "valid" && supervisorPidIsAlive(lastInspect.state.pid)) {
        const client = await connectRpcSupervisor({
          agentDir: agent,
          port,
          controllerId: "sidebar-org-harness-cleanup",
          connectTimeoutMs: 1_500,
        }).catch((err) => {
          supervisorShutdownError = err;
          return null;
        });
        if (client) {
          recordSupervisorPids(client.state, client.snapshot?.tabs);
          try {
            await client.shutdown({ deadlineMs: 5_000 });
          } catch (err) {
            supervisorShutdownError = err;
          } finally {
            client.close();
          }
        }
      }

      if (!exited) {
        exited = await waitUntil(allTrackedExited, 6_000);
      }

      if (!exited) {
        const aliveSupervisors = [...knownSupervisorPids].filter((pid) => supervisorPidIsAlive(pid));
        const aliveTabs = [...knownTabPids].filter((pid) => supervisorPidIsAlive(pid));
        const errDetail = supervisorShutdownError ? `, shutdownError=${supervisorShutdownError.message}` : "";
        failures.push(
          `supervisor teardown incomplete (state=${lastInspect.status}, aliveSupervisors=[${aliveSupervisors.join(",")}], aliveTabs=[${aliveTabs.join(",")}]${errDetail})`,
        );
      }
    }

    if (failures.length > 0) {
      assert.fail(`Preserving scratch ${root} because teardown could not verify exit: ${failures.join("; ")}`);
    }

    await rm(root, { recursive: true, force: true });
  });

  await mkdir(project, { recursive: true });
  await mkdir(sessions, { recursive: true });

  // Disposable Pi RPC stub supporting reserved paths, first save on prompt,
  // clone (normal & failed follow-up get_state), explicit-parent new_session,
  // and working/input/completion events.
  const customPi = path.join(root, "lifecycle-pi.mjs");
  await writeFile(customPi, `#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";

const sessDirIdx = process.argv.indexOf("--session-dir");
const sessDir = sessDirIdx !== -1 ? process.argv[sessDirIdx + 1] : process.cwd();
let seq = 1;
let currentId = "live-sess-" + process.pid + "-" + seq;
let currentFile = path.join(sessDir, currentId + ".jsonl");
let isStreaming = false;
let armCloneFailFollowup = false;
let failNextGetState = false;
const cwd = process.cwd();

function writeSessionFile(file, id) {
  const now = new Date().toISOString();
  const lines = [
    JSON.stringify({ type: "session", version: 3, id, timestamp: now, cwd }),
    JSON.stringify({ type: "message", id: id + "-u", parentId: null, timestamp: now, message: { role: "user", content: "hi", timestamp: Date.now() } }),
    JSON.stringify({ type: "message", id: id + "-a", parentId: id + "-u", timestamp: now, message: { role: "assistant", content: [{ type: "text", text: "ok" }], timestamp: Date.now() } }),
  ];
  writeFileSync(file, lines.join("\\n") + "\\n");
}

function send(obj) { process.stdout.write(JSON.stringify(obj) + "\\n"); }

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let cmd;
  try { cmd = JSON.parse(line); } catch { return; }
  const base = { type: "response", id: cmd.id, command: cmd.type, success: true };
  if (cmd.type === "get_state") {
    if (failNextGetState) {
      failNextGetState = false;
      send({ ...base, success: false, error: "simulated follow-up state failure" });
      return;
    }
    send({
      ...base,
      data: {
        isStreaming,
        isCompacting: false,
        pendingMessageCount: 0,
        sessionFile: currentFile,
        sessionId: currentId,
        sessionName: "Lifecycle",
        messageCount: 0,
      },
    });
    return;
  }
  if (cmd.type === "prompt") {
    const msg = String(cmd.message || "").trim();
    if (msg === "save-now") {
      writeSessionFile(currentFile, currentId);
      send({ ...base, data: { output: "saved" } });
      send({ type: "agent_start" });
      send({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "saved" }] } });
      send({ type: "agent_end", messages: [{ role: "assistant", stopReason: "end_turn" }] });
      send({ type: "agent_settled" });
      return;
    }
    if (msg === "start-work") {
      isStreaming = true;
      send({ ...base, data: { output: "working" } });
      send({ type: "agent_start" });
      return;
    }
    if (msg === "finish-work") {
      isStreaming = false;
      send({ ...base, data: { output: "done" } });
      send({ type: "agent_end", messages: [{ role: "assistant", stopReason: "end_turn" }] });
      send({ type: "agent_settled" });
      return;
    }
    if (msg === "arm-clone-fail-followup") {
      armCloneFailFollowup = true;
      send({ ...base, data: { output: "armed" } });
      send({ type: "agent_settled" });
      return;
    }
    send({ ...base, data: { output: "ok" } });
    return;
  }
  if (cmd.type === "clone") {
    seq += 1;
    currentId = "cloned-sess-" + process.pid + "-" + seq;
    currentFile = path.join(sessDir, currentId + ".jsonl");
    writeSessionFile(currentFile, currentId);
    if (armCloneFailFollowup) {
      armCloneFailFollowup = false;
      failNextGetState = true;
    }
    send({ ...base, data: { cancelled: false, sessionFile: currentFile } });
    return;
  }
  if (cmd.type === "new_session") {
    seq += 1;
    currentId = "new-sess-" + process.pid + "-" + seq;
    currentFile = path.join(sessDir, currentId + ".jsonl");
    send({ ...base, data: { cancelled: false } });
    return;
  }
  send({ ...base, data: {} });
});
`);
  await chmod(customPi, 0o755);

  port = await freePort();
  supPaths = await supervisorPaths({ agentDir: agent, port });
  srv1 = await spawnCustomWebui({
    root,
    port,
    piBin: customPi,
    supervised: true,
    onSpawn: (handle) => { srv1 = handle; },
  });

  // 1. Initial tab has reserved sessionFile path, NOT saved on disk yet -> target MUST be transient!
  let tabsRes = await srv1.jsonFetch("/api/tabs");
  const tab1 = tabsRes.json.data.tabs[0];
  const ctx1 = tabsRes.json.data.organization;
  assert.equal(tab1.organizationTarget.kind, "transient");
  const transientTarget1 = tab1.organizationTarget;

  // Pin blank tab1.
  const pinBlank = await srv1.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: ctx1.boot,
      catalogId: ctx1.catalogId,
      workspaceId: ctx1.workspaceId,
      activationGeneration: ctx1.activationGeneration,
      actions: [{ action: "pin", target: transientTarget1, expectedRevision: 0 }],
    },
  });
  assert.equal(pinBlank.status, 200);
  assert.equal(pinBlank.json.data.results[0].record.pinOrder, 1);

  // Create a second blank tab via POST /api/tabs -> genuinely new live tab persists place: "top",
  // and pin it so we can verify supervised restart rebinds its conversationKey to boot-2!
  const createdTab2 = await srv1.jsonFetch("/api/tabs", { method: "POST", body: { cwd: project } });
  assert.equal(createdTab2.status, 201);
  const tab2 = createdTab2.json.data.tab;
  assert.equal(tab2.organizationTarget.kind, "transient");
  const tab2OrgBefore = (await srv1.jsonFetch("/api/session-organization")).json.data.records.find(
    (r) => r.kind === "transient" && r.token === tab2.organizationTarget.token,
  );
  assert.equal(tab2OrgBefore?.place, "top", "POST /api/tabs must persist top for genuinely new live tab");

  // Pin tab2 as well.
  const pinTab2 = await srv1.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: ctx1.boot,
      catalogId: ctx1.catalogId,
      workspaceId: ctx1.workspaceId,
      activationGeneration: ctx1.activationGeneration,
      actions: [{ action: "pin", target: tab2.organizationTarget, expectedRevision: tab2OrgBefore.revision }],
    },
  });
  assert.equal(pinTab2.status, 200);

  // Trigger first save on tab1 -> promotes transient pin atomically to saved identity!
  await srv1.jsonFetch("/api/prompt", { method: "POST", body: { tabId: tab1.id, message: "save-now" } });
  tabsRes = await srv1.jsonFetch("/api/tabs");
  const tab1AfterSave = tabsRes.json.data.tabs.find((item) => item.id === tab1.id);
  assert.equal(tab1AfterSave.organizationTarget.kind, "saved");
  const savedTarget1 = tab1AfterSave.organizationTarget;

  // Stale edit against tab1's old transient token returns 409 IDENTITY_PROMOTED.
  const staleAfterPromo = await srv1.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: ctx1.boot,
      catalogId: ctx1.catalogId,
      workspaceId: ctx1.workspaceId,
      activationGeneration: ctx1.activationGeneration,
      actions: [{ action: "unpin", target: transientTarget1, expectedRevision: 1 }],
    },
  });
  assert.equal(staleAfterPromo.status, 409);
  assert.equal(staleAfterPromo.json.data.results[0].code, "IDENTITY_PROMOTED");
  assert.equal(staleAfterPromo.json.data.results[0].promotedTo.sessionId, savedTarget1.sessionId);

  // 2. Active work blocks Settle (CONVERSATION_ACTIVE) and wakes a settled thread!
  const currentRec1 = (await srv1.jsonFetch("/api/session-organization")).json.data.records.find(
    (r) => r.kind === "saved" && r.sessionId === savedTarget1.sessionId,
  );
  // Settle tab1 while idle.
  const settled1 = await srv1.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: ctx1.boot,
      catalogId: ctx1.catalogId,
      workspaceId: ctx1.workspaceId,
      activationGeneration: ctx1.activationGeneration,
      actions: [{ action: "settle", target: savedTarget1, expectedRevision: currentRec1.revision }],
    },
  });
  assert.equal(settled1.status, 200);
  assert.equal(settled1.json.data.results[0].record.place, "settled");

  // Start work -> wakes settled tab1 to top, and Settle while working returns 409 CONVERSATION_ACTIVE.
  await srv1.jsonFetch("/api/prompt", { method: "POST", body: { tabId: tab1.id, message: "start-work" } });
  await delay(150);
  const wokenRec1 = (await srv1.jsonFetch("/api/session-organization")).json.data.records.find(
    (r) => r.kind === "saved" && r.sessionId === savedTarget1.sessionId,
  );
  assert.equal(wokenRec1.place, "top", "agent_start must wake stale settlement to top");

  const settleActive = await srv1.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: ctx1.boot,
      catalogId: ctx1.catalogId,
      workspaceId: ctx1.workspaceId,
      activationGeneration: ctx1.activationGeneration,
      actions: [{ action: "settle", target: savedTarget1, expectedRevision: wokenRec1.revision }],
    },
  });
  assert.equal(settleActive.status, 409);
  assert.equal(settleActive.json.data.results[0].code, "CONVERSATION_ACTIVE");

  // Finish work -> Settle succeeds cleanly now.
  await srv1.jsonFetch("/api/prompt", { method: "POST", body: { tabId: tab1.id, message: "finish-work" } });
  await delay(150);
  const afterDoneRec1 = (await srv1.jsonFetch("/api/session-organization")).json.data.records.find(
    (r) => r.kind === "saved" && r.sessionId === savedTarget1.sessionId,
  );
  const settledAfterWork = await srv1.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: ctx1.boot,
      catalogId: ctx1.catalogId,
      workspaceId: ctx1.workspaceId,
      activationGeneration: ctx1.activationGeneration,
      actions: [{ action: "settle", target: savedTarget1, expectedRevision: afterDoneRec1.revision }],
    },
  });
  assert.equal(settledAfterWork.status, 200);

  // 3. /clone with FAILED follow-up get_state still detaches predecessor and leaves target unresolved until next state!
  // Arm the follow-up failure first, then re-settle so the predecessor is definitively settled before /clone runs.
  await srv1.jsonFetch("/api/prompt", { method: "POST", body: { tabId: tab1.id, message: "arm-clone-fail-followup" } });
  await delay(150);
  const preCloneRec = (await srv1.jsonFetch("/api/session-organization")).json.data.records.find(
    (r) => r.kind === "saved" && r.sessionId === savedTarget1.sessionId,
  );
  const settleBeforeClone = await srv1.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: ctx1.boot,
      catalogId: ctx1.catalogId,
      workspaceId: ctx1.workspaceId,
      activationGeneration: ctx1.activationGeneration,
      actions: [{ action: "settle", target: savedTarget1, expectedRevision: preCloneRec.revision }],
    },
  });
  assert.equal(settleBeforeClone.status, 200);

  const cloneRes = await srv1.jsonFetch("/api/prompt", { method: "POST", body: { tabId: tab1.id, message: "/clone" } });
  assert.equal(cloneRes.status, 200, JSON.stringify(cloneRes.json));
  // Predecessor saved record remains intact, while tab1's live organizationTarget is unresolved (null).
  const tabsWhileUnresolved = await srv1.jsonFetch("/api/tabs");
  const tab1Unresolved = tabsWhileUnresolved.json.data.tabs.find((item) => item.id === tab1.id);
  assert.equal(tab1Unresolved.organizationTarget, null, "failed clone follow-up must keep organizationTarget null until state resolves");

  const stateResp = await srv1.jsonFetch(`/api/state?tab=${encodeURIComponent(tab1.id)}`);
  assert.equal(stateResp.status, 200);
  const tabsAfterClone = await srv1.jsonFetch("/api/tabs");
  const tab1AfterClone = tabsAfterClone.json.data.tabs.find((item) => item.id === tab1.id);
  assert.equal(tab1AfterClone.organizationTarget.kind, "saved");
  assert.notEqual(tab1AfterClone.organizationTarget.sessionId, savedTarget1.sessionId);
  // Predecessor saved record must still be settled untouched.
  const predAfterClone = (await srv1.jsonFetch("/api/session-organization")).json.data.records.find(
    (r) => r.kind === "saved" && r.sessionId === savedTarget1.sessionId,
  );
  assert.equal(predAfterClone.place, "settled", "predecessor saved choices must stay intact after /clone");

  // 4. Explicit-parent POST /api/new-session detaches predecessor and advances generation cleanly.
  const parentReplace = await srv1.jsonFetch("/api/new-session", {
    method: "POST",
    body: { tabId: tab1.id, parentSession: savedTarget1.path },
  });
  assert.equal(parentReplace.status, 200, JSON.stringify(parentReplace.json));
  const tab1AfterParent = (await srv1.jsonFetch("/api/tabs")).json.data.tabs.find((item) => item.id === tab1.id);
  assert.equal(tab1AfterParent.organizationTarget.kind, "transient");
  assert.equal(tab1AfterParent.organizationTarget.generation, 3);

  // 5. Supervised restart (SIGTERM preserves tabs) rebinds retained blank tab2 via conversationKey!
  // Confirm supervisor state file carries conversationKey and no token-named key in tab metadata.
  await delay(150);
  const supStateBefore = await readSupervisorState(supPaths);
  recordSupervisorPids(supStateBefore);
  const supTab2 = supStateBefore?.tabs?.find((item) => item.id === tab2.id);
  assert.ok(supTab2?.metadata?.conversationKey, "supervisor metadata must persist conversationKey");
  assert.equal(supTab2.metadata.conversationKey, tab2.organizationTarget.token);
  assert.equal(Object.keys(supTab2.metadata).some((k) => /token/i.test(k)), false);

  await srv1.stop("SIGTERM");
  srv2 = await spawnCustomWebui({
    root,
    port,
    piBin: customPi,
    supervised: true,
    onSpawn: (handle) => { srv2 = handle; },
  });

  const tabsBoot2 = await srv2.jsonFetch("/api/tabs");
  assert.equal(tabsBoot2.status, 200);
  const ctx2 = tabsBoot2.json.data.organization;
  assert.notEqual(ctx2.boot, ctx1.boot);
  const reboundTab2 = tabsBoot2.json.data.tabs.find((item) => item.id === tab2.id);
  assert.ok(reboundTab2, "tab2 must survive SIGTERM supervised restart");
  assert.equal(reboundTab2.organizationTarget.kind, "transient");
  assert.equal(reboundTab2.organizationTarget.token, tab2.organizationTarget.token);
  assert.equal(reboundTab2.organizationTarget.boot, ctx2.boot);

  const orgBoot2 = await srv2.jsonFetch("/api/session-organization");
  const reboundRec2 = orgBoot2.json.data.records.find(
    (r) => r.kind === "transient" && r.token === tab2.organizationTarget.token,
  );
  assert.ok(reboundRec2, "retained blank tab2's pinned organization record must survive restart");
  assert.equal(reboundRec2.boot, ctx2.boot);
  assert.ok(reboundRec2.pinOrder > 0);
});
