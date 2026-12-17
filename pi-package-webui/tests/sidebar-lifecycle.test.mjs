import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmod, lstat, mkdir, mkdtemp, open, readdir, readFile, realpath, rename, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createSessionHistory } from "../lib/server/session-history.mjs";
import { createSessionPathReservations } from "../lib/server/session-file-actions.mjs";
import { computeCatalogId, sidebarStoreFile } from "../lib/server/sidebar-identity.mjs";
import { createSidebarLiveIdentityService } from "../lib/server/sidebar-live-identity.mjs";
import { createSidebarOrganizationStore } from "../lib/server/sidebar-organization-store.mjs";
import { createSidebarLifecycleService } from "../lib/server/sidebar-lifecycle.mjs";
import { withPrivateFileLock } from "../lib/server/private-json-store.mjs";
import { connectRpcSupervisor } from "../lib/rpc-supervisor-client.mjs";
import { readSupervisorState, supervisorPaths, supervisorPidIsAlive } from "../lib/rpc-supervisor-state.mjs";
import { isWindows } from "./fixtures/settled-session-server.mjs";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const serverScript = path.join(packageRoot, "bin", "pi-webui.mjs");
const SCRATCH_BASE = "/mnt/SSD_NVME_4TB/Development/Build/tmp";

async function makeScratchDir(prefix) {
  const base = await mkdir(SCRATCH_BASE, { recursive: true }).then(() => SCRATCH_BASE).catch(() => tmpdir());
  return mkdtemp(path.join(base, prefix));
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

function sessionLines({ id, cwd, name, prompt = "Lifecycle test prompt" }) {
  const base = Date.UTC(2026, 6, 1, 10, 0, 0);
  const lines = [
    { type: "session", version: 3, id, timestamp: new Date(base).toISOString(), cwd },
    {
      type: "message",
      id: `${id}-u`,
      parentId: null,
      timestamp: new Date(base + 1_000).toISOString(),
      message: { role: "user", content: prompt, timestamp: base + 1_000 },
    },
    {
      type: "message",
      id: `${id}-a`,
      parentId: `${id}-u`,
      timestamp: new Date(base + 2_000).toISOString(),
      message: {
        role: "assistant",
        content: [{ type: "text", text: "Done." }],
        timestamp: base + 2_000,
      },
    },
  ];
  if (name) {
    lines.push({
      type: "session_info",
      id: `${id}-n`,
      parentId: `${id}-a`,
      timestamp: new Date(base + 3_000).toISOString(),
      name,
    });
  }
  return `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`;
}

/**
 * Writes a lightweight deterministic fake-Pi RPC binary inside the test scratch
 * dir. Supports delayed exit-flushed session saves (`FAKE_LIFECYCLE_FLUSH_ON_EXIT=1`)
 * and reading existing session headers when launched with `--session <file>`.
 */
async function writeLifecycleFakePi(dir) {
  const scriptPath = path.join(dir, "lifecycle-fake-pi.mjs");
  await writeFile(scriptPath, `#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";

const args = process.argv.slice(2);
const argVal = (flag) => {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
};

const explicitSession = argVal("--session");
const sessionDir = argVal("--session-dir");
const noSession = args.includes("--no-session");
const flushOnExit = process.env.FAKE_LIFECYCLE_FLUSH_ON_EXIT === "1";
const stubbornCwd = process.env.FAKE_LIFECYCLE_STUBBORN_CWD || "";
const isStubborn = Boolean(stubbornCwd && path.resolve(process.cwd()) === path.resolve(stubbornCwd));
if (process.env.FAKE_LIFECYCLE_SPAWN_LOG) {
  try { appendFileSync(process.env.FAKE_LIFECYCLE_SPAWN_LOG, process.pid + "\\t" + process.cwd() + "\\n", "utf8"); } catch {}
}
if (isStubborn && process.env.FAKE_LIFECYCLE_STUBBORN_PID_FILE) {
  try { writeFileSync(process.env.FAKE_LIFECYCLE_STUBBORN_PID_FILE, String(process.pid), "utf8"); } catch {}
}
if (isStubborn) {
  // Safety self-exit so a failed test never leaves a stubborn process behind.
  setTimeout(() => process.exit(0), 15_000).unref();
}

let sessionFile = explicitSession || undefined;
let sessionId = "sess-" + randomUUID().slice(0, 8);
let sessionName = "";

if (sessionFile && existsSync(sessionFile)) {
  try {
    const firstLine = readFileSync(sessionFile, "utf8").split("\\n", 1)[0];
    const parsed = JSON.parse(firstLine);
    if (parsed?.type === "session" && typeof parsed.id === "string" && parsed.id) {
      sessionId = parsed.id;
    }
  } catch {}
} else if (!sessionFile && !noSession && sessionDir) {
  const prefix = process.env.FAKE_LIFECYCLE_SESSION_PREFIX || "delayed";
  sessionFile = path.join(sessionDir, prefix + "-" + sessionId + ".jsonl");
}

function flushSessionIfNeeded() {
  if (!flushOnExit || noSession || !sessionFile || existsSync(sessionFile)) return;
  try {
    mkdirSync(path.dirname(sessionFile), { recursive: true });
    const now = Date.now();
    const lines = [
      { type: "session", version: 3, id: sessionId, timestamp: new Date(now).toISOString(), cwd: process.cwd() },
      { type: "message", id: sessionId + "-u", parentId: null, timestamp: new Date(now + 1).toISOString(), message: { role: "user", content: "Delayed flush", timestamp: now + 1 } },
      { type: "message", id: sessionId + "-a", parentId: sessionId + "-u", timestamp: new Date(now + 2).toISOString(), message: { role: "assistant", content: [{ type: "text", text: "Saved on exit." }], timestamp: now + 2 } },
    ];
    writeFileSync(sessionFile, lines.map((l) => JSON.stringify(l)).join("\\n") + "\\n", "utf8");
  } catch {}
}

let exited = false;
function exitClean(code) {
  if (exited) return;
  exited = true;
  flushSessionIfNeeded();
  process.exit(code);
}

process.on("SIGTERM", () => { if (!isStubborn) exitClean(0); });
process.on("SIGINT", () => { if (!isStubborn) exitClean(0); });

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("close", () => { if (!isStubborn) exitClean(0); });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let cmd;
  try { cmd = JSON.parse(line); } catch { return; }
  const id = cmd.id;
  if (cmd.type === "get_state") {
    process.stdout.write(JSON.stringify({
      id,
      type: "response",
      command: "get_state",
      success: true,
      data: {
        sessionId: noSession ? undefined : sessionId,
        sessionFile: noSession ? undefined : sessionFile,
        sessionName: sessionName || undefined,
        isStreaming: false,
        isCompacting: false,
        pendingMessageCount: 0,
        messageCount: sessionFile && existsSync(sessionFile) ? 2 : 0,
        thinkingLevel: "off",
        model: { provider: "fake", id: "fake-model" },
      },
    }) + "\\n");
    return;
  }
  if (cmd.type === "get_commands") {
    process.stdout.write(JSON.stringify({ id, type: "response", command: "get_commands", success: true, data: { commands: [] } }) + "\\n");
    return;
  }
  if (cmd.type === "get_messages") {
    process.stdout.write(JSON.stringify({ id, type: "response", command: "get_messages", success: true, data: { messages: [] } }) + "\\n");
    return;
  }
  if (cmd.type === "set_session_name") {
    sessionName = String(cmd.name || "");
    process.stdout.write(JSON.stringify({ id, type: "response", command: "set_session_name", success: true, data: {} }) + "\\n");
    return;
  }
  process.stdout.write(JSON.stringify({ id, type: "response", command: cmd.type, success: true, data: {} }) + "\\n");
});
`, "utf8");
  await chmod(scriptPath, 0o755);
  return scriptPath;
}

async function spawnLoopbackWebui({
  root,
  port,
  piBin,
  supervised = false,
  extraArgs = [],
  extraEnv = {},
  includeCwd = false,
  noSession = false,
  setup = null,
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
  if (typeof setup === "function") {
    await setup({ project, agent, sessions });
  }

  const args = [
    serverScript,
    ...(includeCwd ? ["--cwd", project] : []),
    "--host", "127.0.0.1",
    "--port", String(port),
    "--pi", piBin,
    ...(noSession ? ["--no-session"] : []),
    ...extraArgs,
    ...(noSession ? [] : ["--", "--session-dir", sessions]),
  ];

  const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("PI_") && !k.startsWith("FAKE_")));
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
  child.on("error", (err) => { spawnError = err; });
  child.stdout.on("data", (d) => { logs = (logs + d).slice(-16_000); });
  child.stderr.on("data", (d) => { logs = (logs + d).slice(-16_000); });

  const baseURL = `http://127.0.0.1:${port}`;
  let ready = false;
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline && child.exitCode === null && !spawnError) {
    try {
      const res = await fetch(`${baseURL}/api/health`, { signal: AbortSignal.timeout(500) });
      if (res.ok) {
        ready = true;
        break;
      }
    } catch {}
    await delay(60);
  }
  assert.equal(ready, true, `Loopback server failed to start: ${spawnError?.message || ""}\n${logs}`);

  async function jsonFetch(pathname, opts = {}) {
    const res = await fetch(`${baseURL}${pathname}`, {
      ...opts,
      headers: opts.body !== undefined && typeof opts.body !== "string"
        ? { "content-type": "application/json", ...(opts.headers || {}) }
        : opts.headers,
      body: opts.body !== undefined && typeof opts.body !== "string" ? JSON.stringify(opts.body) : opts.body,
      signal: AbortSignal.timeout(opts.timeoutMs || 15_000),
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { status: res.status, json, text };
  }

  async function stop(signal = "SIGINT", waitMs = 6_000) {
    const exited = child.exitCode !== null || child.signalCode !== null
      ? Promise.resolve({ code: child.exitCode, signal: child.signalCode })
      : new Promise((resolve) => child.once("exit", (code, sig) => resolve({ code, signal: sig })));
    if (child.exitCode === null && child.signalCode === null) {
      try { child.kill(signal); } catch {}
      const outcome = await Promise.race([exited, delay(waitMs).then(() => null)]);
      if (outcome) return outcome;
      if (!isWindows) {
        try { process.kill(-child.pid, "SIGKILL"); } catch {}
      } else {
        try { child.kill("SIGKILL"); } catch {}
      }
      return await Promise.race([exited, delay(1_000).then(() => ({ code: null, signal: "SIGKILL" }))]);
    }
    return exited;
  }

  async function cleanupSupervisor() {
    if (!supervised) return;
    const paths = await supervisorPaths({ agentDir: agent, port });
    const remaining = await readSupervisorState(paths).catch(() => null);
    if (remaining && supervisorPidIsAlive(remaining.pid)) {
      const client = await connectRpcSupervisor({ agentDir: agent, port, controllerId: "lifecycle-test-cleanup", connectTimeoutMs: 1_500 }).catch(() => null);
      if (client) {
        try { await client.shutdown(); } catch {}
        client.close();
      }
      for (let i = 0; i < 30 && supervisorPidIsAlive(remaining.pid); i += 1) await delay(80);
    }
  }

  return {
    root,
    project,
    agent,
    sessions,
    port,
    baseURL,
    child,
    jsonFetch,
    stop,
    cleanupSupervisor,
    getLogs: () => logs,
  };
}

test("unit: sidebarLifecycle enforces Undo tickets, A->B->A, replacement rejection, reservation revalidation, and metadata retry", async (t) => {
  const root = await makeScratchDir("webui-lifecycle-unit-");
  t.after(() => rm(root, { recursive: true, force: true }).catch(() => {}));

  const project = path.join(root, "project");
  const agent = path.join(root, "agent");
  const sessions = path.join(root, "sessions");
  await mkdir(project, { recursive: true });
  await mkdir(agent, { recursive: true });
  await mkdir(sessions, { recursive: true });

  const fileA = path.join(sessions, "alpha.jsonl");
  await writeFile(fileA, sessionLines({ id: "sess-a", cwd: project, name: "Alpha" }), "utf8");
  const canonicalA = await realpath(fileA);

  const reservations = createSessionPathReservations();
  const liveTabs = new Map();
  const broadcasts = [];
  const sessionHistory = createSessionHistory({
    root: sessions,
    customDir: true,
    cacheFile: path.join(agent, "webui", "session-history-cache.v1.json"),
    reservations,
    findOpen: (file) => [...liveTabs.values()].find((tab) => tab.sessionFile === file) || null,
  });

  const bootIdentity = "boot-unit-1";
  const store = createSidebarOrganizationStore({
    agentDir: agent,
    profileDir: agent,
    sessionRoot: sessions,
    customDir: true,
    agent: "pi",
    bootIdentity,
  });
  await store.open();

  const identityService = createSidebarLiveIdentityService({
    store,
    sessionHistory,
    bootIdentity,
    getTabs: () => liveTabs.values(),
    getTabById: (id) => liveTabs.get(id) || null,
    tabSessionFile: (tab) => tab.sessionFile,
    tabSessionId: (tab) => tab.sessionId,
    onOrganizationChanged: (ev) => broadcasts.push(ev),
  });

  let createTabCount = 0;
  let discardedIds = [];
  let workspaceSwitchInProgress = false;
  let nextCreateHook = null;

  const lifecycle = createSidebarLifecycleService({
    sidebarOrganization: identityService,
    sessionHistory,
    bootIdentity,
    sessionPathReservations: reservations,
    isWorkspaceSwitchInProgress: () => workspaceSwitchInProgress,
    getTabs: () => liveTabs.values(),
    liveSessionOwners: (key) => [...liveTabs.values()].filter((tab) => tab.sessionFile && reservations.key(tab.sessionFile) === key),
    tabRestorableSessionFile: (tab) => tab.sessionFile,
    tabSessionId: (tab) => tab.sessionId,
    openSessionOnce: (file, launch, opts) => sessionHistory.openOnce(file, launch, opts),
    createTab: async (opts) => {
      createTabCount += 1;
      const tab = {
        id: `reopened-${createTabCount}`,
        createdAt: new Date(Date.now() + createTabCount).toISOString(),
        cwd: opts.cwd,
        sessionFile: opts.sessionFile,
        sessionId: opts.verifiedSaved?.sessionId || null,
        activity: { completionSerial: 0 },
        organizationModeSeen: opts.organizationMode,
      };
      identityService.initTabIdentity(tab, { verifiedSaved: opts.verifiedSaved || null, preserveUndecided: false });
      liveTabs.set(tab.id, tab);
      if (nextCreateHook) {
        const hook = nextCreateHook;
        nextCreateHook = null;
        await hook(tab);
      }
      return tab;
    },
    discardTab: async (tab) => {
      discardedIds.push(tab.id);
      liveTabs.delete(tab.id);
      identityService.clearTab(tab);
    },
  });

  // Client close reason sanitization: never allows workspace_switch or shutdown.
  assert.equal(lifecycle.normalizeClientCloseReason("workspace_switch", 1), "close");
  assert.equal(lifecycle.normalizeClientCloseReason("shutdown", 2), "group_close");
  assert.equal(lifecycle.normalizeClientCloseReason("classic_close", 1), "classic_close");

  // 1. Blank pinned tab that flushes its first save right before/at close:
  //    atomic promoteFromTransient + settle preserves preCloseSnapshot for Undo.
  const tab1 = {
    id: "t-delayed",
    createdAt: new Date().toISOString(),
    cwd: project,
    sessionFile: canonicalA,
    sessionId: "sess-a",
    activity: { completionSerial: 3 },
  };
  identityService.initTabIdentity(tab1);
  liveTabs.set(tab1.id, tab1);
  await identityService.recordNewLiveTab(tab1);
  const ctx = identityService.getCurrentActivation();
  const pinRes = await store.applyActions({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "pin", target: identityService.targetForTab(tab1), expectedRevision: 1 }],
  });
  assert.equal(pinRes.ok, true);
  assert.equal(pinRes.results[0].record.pinOrder, 1);

  const preStop = await lifecycle.capturePreStopTabContext(tab1);
  assert.equal(preStop.identity.saved, null, "tab1 was still transient before close");
  const savedCheck = await lifecycle.verifySavedAtClose({
    sessionFile: canonicalA,
    sessionId: "sess-a",
    preStopIdentity: preStop.identity,
  });
  assert.equal(savedCheck.savedAtClose, true);
  assert.equal(savedCheck.verifiedSaved.sessionId, "sess-a");

  const desc1 = { id: tab1.id, cwd: project, sessionFile: canonicalA, title: "Alpha", titleSource: "auto" };
  lifecycle.registerClosedDescriptor(desc1, {
    savedAtClose: true,
    verifiedSaved: savedCheck.verifiedSaved,
    preStopIdentity: preStop.identity,
    reason: "close",
  });
  tab1.closedLifecycle = {
    tabId: tab1.id,
    reason: "close",
    descriptor: desc1,
    savedAtClose: true,
    verifiedSaved: savedCheck.verifiedSaved,
    closedSessionPath: savedCheck.closedSessionPath,
    preStopIdentity: preStop.identity,
    mark: { boot: bootIdentity, serial: 3, at: Date.now() },
  };
  liveTabs.delete(tab1.id);
  identityService.clearTab(tab1);

  const settled = await lifecycle.settleClosedTabs([tab1], { reason: "close" });
  assert.equal(settled.ok, true);
  assert.equal(settled.committed, true);
  assert.ok(settled.undoTicketsByTabId[tab1.id]);

  // Verify transient record is gone and saved record is settled + unpinned.
  const snapAfterClose = store.getSnapshot({ hiddenPathKeys: new Set() });
  assert.equal(snapAfterClose.records.some((r) => r.kind === "transient"), false, "no orphaned transient record");
  const recA = snapAfterClose.records.find((r) => r.kind === "saved" && r.sessionId === "sess-a");
  assert.equal(recA.place, "settled");
  assert.equal(recA.pinOrder, null);

  // 2. Undo while workspace switch is in progress -> 409 before launch.
  workspaceSwitchInProgress = true;
  await assert.rejects(
    lifecycle.reopenClosedTab({ descriptor: desc1, body: { id: tab1.id } }),
    (err) => err.statusCode === 409 && err.code === "WORKSPACE_SWITCH_IN_PROGRESS",
  );
  assert.equal(createTabCount, 0);
  workspaceSwitchInProgress = false;

  // 3. Successful Undo restores pre-close pin & top placement, ignores tampered
  //    client path/identity, uses organizationMode: "undo" without clobbering,
  //    and revalidates inside reservation without self-conflict.
  let removedDesc1 = false;
  const reopened = await lifecycle.reopenClosedTab({
    descriptor: desc1,
    body: { id: tab1.id, sessionPath: "/tmp/evil.jsonl", sessionId: "evil-id" },
    removeDescriptor: () => { removedDesc1 = true; },
  });
  assert.equal(createTabCount, 1);
  assert.equal(removedDesc1, true);
  assert.equal(reopened.tab.organizationModeSeen, "undo");
  assert.equal(reopened.organizationRecord.kind, "saved");
  assert.equal(reopened.organizationRecord.sessionId, "sess-a");
  assert.equal(reopened.organizationRecord.place, "top");
  assert.equal(reopened.organizationRecord.pinOrder, 1);

  // 4. Mid-launch race: a concurrent org edit bumps revision while createTab runs ->
  //    commitUndoReopen rejects with UNDO_SUPERSEDED and discards the newly created tab!
  const tab2 = reopened.tab;
  const preStop2 = await lifecycle.capturePreStopTabContext(tab2);
  const desc2 = { id: tab2.id, cwd: project, sessionFile: canonicalA, title: "Alpha", titleSource: "auto" };
  lifecycle.registerClosedDescriptor(desc2, {
    savedAtClose: true,
    verifiedSaved: { kind: "saved", path: canonicalA, sessionId: "sess-a" },
    preStopIdentity: preStop2.identity,
    reason: "direct_delete",
  });
  tab2.closedLifecycle = {
    tabId: tab2.id,
    reason: "direct_delete",
    descriptor: desc2,
    savedAtClose: true,
    verifiedSaved: { kind: "saved", path: canonicalA, sessionId: "sess-a" },
    closedSessionPath: canonicalA,
    preStopIdentity: preStop2.identity,
    mark: { boot: bootIdentity, serial: 0, at: null },
  };
  liveTabs.delete(tab2.id);
  identityService.clearTab(tab2);
  const settled2 = await lifecycle.settleClosedTabs([tab2], { reason: "direct_delete" });
  assert.equal(settled2.ok, true);

  const postCloseRec = store.getSnapshot({ hiddenPathKeys: new Set() }).records.find((r) => r.sessionId === "sess-a");
  nextCreateHook = async () => {
    const cur = identityService.getCurrentActivation();
    await store.applyActions({
      boot: cur.boot,
      catalogId: cur.catalogId,
      workspaceId: cur.workspaceId,
      activationGeneration: cur.activationGeneration,
      actions: [{
        action: "pin",
        target: { kind: "saved", path: canonicalA, sessionId: "sess-a" },
        expectedRevision: postCloseRec.revision,
      }],
    });
  };
  await assert.rejects(
    lifecycle.reopenClosedTab({ descriptor: desc2, body: { id: tab2.id } }),
    (err) => err.statusCode === 409 && err.code === "UNDO_SUPERSEDED",
  );
  assert.equal(discardedIds.length, 1, "superseded mid-launch Undo must discard the launched tab");
  assert.equal(liveTabs.size, 0);

  // 5. A -> B -> A workspace switch rejects prior Undo BEFORE launching Pi!
  const tab3 = { id: "t-aba", createdAt: new Date().toISOString(), cwd: project, sessionFile: canonicalA, sessionId: "sess-a", activity: { completionSerial: 0 } };
  identityService.initTabIdentity(tab3, { verifiedSaved: { path: canonicalA, sessionId: "sess-a" } });
  liveTabs.set(tab3.id, tab3);
  const preStop3 = await lifecycle.capturePreStopTabContext(tab3);
  const desc3 = { id: tab3.id, cwd: project, sessionFile: canonicalA, title: "Alpha", titleSource: "auto" };
  lifecycle.registerClosedDescriptor(desc3, {
    savedAtClose: true,
    verifiedSaved: { kind: "saved", path: canonicalA, sessionId: "sess-a" },
    preStopIdentity: preStop3.identity,
    reason: "close",
  });
  tab3.closedLifecycle = {
    tabId: tab3.id,
    reason: "close",
    descriptor: desc3,
    savedAtClose: true,
    verifiedSaved: { kind: "saved", path: canonicalA, sessionId: "sess-a" },
    closedSessionPath: canonicalA,
    preStopIdentity: preStop3.identity,
    mark: { boot: bootIdentity, serial: 0, at: null },
  };
  liveTabs.delete(tab3.id);
  identityService.clearTab(tab3);
  await lifecycle.settleClosedTabs([tab3], { reason: "close" });

  // Switch A -> B -> A using store staged switch.
  const originWsId = store.getStatus().workspaceId;
  const savedA = await store.saveNamedWorkspace({ name: "WS-A", openMembers: [], hasLocalDraftsHint: true });
  const stageB = await store.stageWorkspaceSwitch({ targetKind: "new_workspace" });
  await store.commitWorkspaceSwitch(stageB.switchId);
  const stageBackA = await store.stageWorkspaceSwitch({ targetKind: "named", targetId: savedA.workspace.id });
  await store.commitWorkspaceSwitch(stageBackA.switchId);
  assert.equal(store.getStatus().workspaceId, originWsId, "returned to workspace A");
  assert.equal(store.getStatus().activationGeneration, 3, "activationGeneration incremented across A->B->A");

  const createsBeforeAba = createTabCount;
  await assert.rejects(
    lifecycle.reopenClosedTab({ descriptor: desc3, body: { id: tab3.id } }),
    (err) => err.statusCode === 409 && (err.code === "STALE_ACTIVATION" || err.code === "UNDO_UNAVAILABLE"),
  );
  assert.equal(createTabCount, createsBeforeAba, "A->B->A Undo must reject before launching Pi");

  // 6. Unsaved settled tab Undo rebases completion mark onto fresh transient identity.
  const tabUnsaved = { id: "t-unsaved", createdAt: new Date().toISOString(), cwd: project, sessionFile: undefined, sessionId: null, activity: { completionSerial: 5 } };
  identityService.initTabIdentity(tabUnsaved);
  liveTabs.set(tabUnsaved.id, tabUnsaved);
  const curA = identityService.getCurrentActivation();
  await store.applyActions({
    boot: curA.boot,
    catalogId: curA.catalogId,
    workspaceId: curA.workspaceId,
    activationGeneration: curA.activationGeneration,
    actions: [{
      action: "settle",
      target: identityService.targetForTab(tabUnsaved),
      expectedRevision: 0,
      mark: { boot: bootIdentity, serial: 5, at: Date.now() },
    }],
  });
  const preStopUnsaved = await lifecycle.capturePreStopTabContext(tabUnsaved);
  const descUnsaved = { id: tabUnsaved.id, cwd: project, sessionFile: undefined, title: "Blank", titleSource: "default" };
  lifecycle.registerClosedDescriptor(descUnsaved, {
    savedAtClose: false,
    verifiedSaved: null,
    preStopIdentity: preStopUnsaved.identity,
    reason: "close",
  });
  tabUnsaved.closedLifecycle = {
    tabId: tabUnsaved.id,
    reason: "close",
    descriptor: descUnsaved,
    savedAtClose: false,
    verifiedSaved: null,
    closedSessionPath: null,
    preStopIdentity: preStopUnsaved.identity,
    mark: { boot: bootIdentity, serial: 5, at: Date.now() },
  };
  liveTabs.delete(tabUnsaved.id);
  identityService.clearTab(tabUnsaved);
  const settledUnsaved = await lifecycle.settleClosedTabs([tabUnsaved], { reason: "close" });
  assert.equal(settledUnsaved.ok, true);

  const reopenedUnsaved = await lifecycle.reopenClosedTab({ descriptor: descUnsaved, body: { id: tabUnsaved.id } });
  assert.equal(reopenedUnsaved.organizationRecord.kind, "transient");
  assert.equal(reopenedUnsaved.organizationRecord.tabId, reopenedUnsaved.tab.id);
  assert.notEqual(reopenedUnsaved.organizationRecord.token, preStopUnsaved.identity.transient.token);
  assert.equal(reopenedUnsaved.organizationRecord.place, "settled");
  assert.deepEqual(reopenedUnsaved.organizationRecord.mark, { boot: bootIdentity, serial: 0, at: null });
  liveTabs.delete(reopenedUnsaved.tab.id);
  identityService.clearTab(reopenedUnsaved.tab);

  // 7. Shutdown sequence refuses new writes, verifies exit-flushed file, promotes, and flushes cache.
  const delayedFile = path.join(sessions, "exit-flush.jsonl");
  const tabShutdown = {
    id: "t-shut",
    createdAt: new Date().toISOString(),
    cwd: project,
    sessionFile: delayedFile,
    sessionId: "sess-exit",
    rpc: { isRunning: () => true },
    activity: { completionSerial: 0 },
  };
  identityService.initTabIdentity(tabShutdown);
  liveTabs.set(tabShutdown.id, tabShutdown);
  await identityService.recordNewLiveTab(tabShutdown);
  const curShut = identityService.getCurrentActivation();
  await store.applyActions({
    boot: curShut.boot,
    catalogId: curShut.catalogId,
    workspaceId: curShut.workspaceId,
    activationGeneration: curShut.activationGeneration,
    actions: [{ action: "pin", target: identityService.targetForTab(tabShutdown), expectedRevision: 1 }],
  });

  const shutCtrl = lifecycle.beginShutdownSequence({ hardDeadlineMs: 3_000 });
  // New writes must be rejected immediately!
  await assert.rejects(
    store.applyActions({
      boot: curShut.boot,
      catalogId: curShut.catalogId,
      workspaceId: curShut.workspaceId,
      activationGeneration: curShut.activationGeneration,
      actions: [{ action: "unpin", target: identityService.targetForTab(tabShutdown), expectedRevision: 2 }],
    }),
    (err) => err.code === "STORE_SHUTTING_DOWN",
  );
  await shutCtrl.beforeChildStop();
  // Simulate Pi flushing the file during child stop:
  await writeFile(delayedFile, sessionLines({ id: "sess-exit", cwd: project, name: "Exit flushed" }), "utf8");
  const shutOutcome = await shutCtrl.afterChildStop();
  assert.equal(shutOutcome.promotedCount, 1);
  assert.equal(shutOutcome.cacheFlushed, true);

  // Reopen store in a fresh instance to prove durability on disk.
  const reopenedStore = createSidebarOrganizationStore({
    agentDir: agent,
    profileDir: agent,
    sessionRoot: sessions,
    customDir: true,
    agent: "pi",
    bootIdentity: "boot-unit-2",
  });
  await reopenedStore.open();
  const persisted = reopenedStore.getSnapshot({ hiddenPathKeys: new Set() });
  const exitRecord = persisted.records.find((r) => r.kind === "saved" && r.sessionId === "sess-exit");
  assert.ok(exitRecord, "exit-flushed conversation must be promoted and persisted");
  assert.equal(exitRecord.place, "top");
  assert.ok(exitRecord.pinOrder > 0);
  assert.equal(persisted.records.some((r) => r.kind === "transient" && r.token === tabShutdown.id), false);
});

test("process: direct DELETE, Classic close, partial group close, Undo validation, and delayed-save close over loopback", { timeout: 60_000 }, async (t) => {
  const root = await makeScratchDir("webui-lifecycle-close-");
  const piBin = await writeLifecycleFakePi(root);
  const port = await freePort();
  let fileA;
  let fileB;
  let fileC;
  const srv = await spawnLoopbackWebui({
    root,
    port,
    piBin,
    supervised: false,
    setup: async ({ project, sessions }) => {
      fileA = path.join(sessions, "a.jsonl");
      fileB = path.join(sessions, "b.jsonl");
      fileC = path.join(sessions, "c.jsonl");
      await writeFile(fileA, sessionLines({ id: "sess-a", cwd: project, name: "Alpha" }), "utf8");
      await writeFile(fileB, sessionLines({ id: "sess-b", cwd: project, name: "Beta" }), "utf8");
      await writeFile(fileC, sessionLines({ id: "sess-c", cwd: project, name: "Gamma" }), "utf8");
    },
  });
  t.after(async () => {
    await srv.stop("SIGINT");
    await rm(root, { recursive: true, force: true }).catch(() => {});
  });

  const realA = await realpath(fileA);
  const realB = await realpath(fileB);
  const realC = await realpath(fileC);

  const hist = await srv.jsonFetch("/api/tabs/history");
  assert.equal(hist.status, 200);
  const initTabs = await srv.jsonFetch("/api/tabs");
  const org = initTabs.json.data.organization;
  assert.equal(org.status, "ready");

  // Pin A, B, C before opening them.
  const pinBatch = await srv.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: org.boot,
      catalogId: org.catalogId,
      workspaceId: org.workspaceId,
      activationGeneration: org.activationGeneration,
      actions: [
        { action: "pin", target: { kind: "saved", path: realA, sessionId: "sess-a" }, expectedRevision: 0 },
        { action: "pin", target: { kind: "saved", path: realB, sessionId: "sess-b" }, expectedRevision: 0 },
        { action: "pin", target: { kind: "saved", path: realC, sessionId: "sess-c" }, expectedRevision: 0 },
      ],
    },
  });
  assert.equal(pinBatch.status, 200, JSON.stringify(pinBatch.json));

  const openA = await srv.jsonFetch("/api/tabs/history", { method: "POST", body: { sessionPath: realA, sessionId: "sess-a" } });
  const openB = await srv.jsonFetch("/api/tabs/history", { method: "POST", body: { sessionPath: realB, sessionId: "sess-b" } });
  const openC = await srv.jsonFetch("/api/tabs/history", { method: "POST", body: { sessionPath: realC, sessionId: "sess-c" } });
  const tabA = openA.json.data.tab;
  const tabB = openB.json.data.tab;
  const tabC = openC.json.data.tab;

  // 1. Direct DELETE /api/tabs/:id settles + unpins A, leaves B & C pinned.
  const delA = await srv.jsonFetch(`/api/tabs/${encodeURIComponent(tabA.id)}`, { method: "DELETE" });
  assert.equal(delA.status, 200, JSON.stringify(delA.json));
  assert.ok(delA.json.data.organization.revision > org.revision);
  const afterDelA = (await srv.jsonFetch("/api/session-organization")).json.data;
  const recA1 = afterDelA.records.find((r) => r.sessionId === "sess-a");
  const recB1 = afterDelA.records.find((r) => r.sessionId === "sess-b");
  assert.equal(recA1.place, "settled");
  assert.equal(recA1.pinOrder, null);
  assert.ok(recB1.pinOrder > 0);

  // 2. Undo A restores pin BEFORE browser refresh and ignores tampered client path/id.
  const undoA = await srv.jsonFetch("/api/tabs/reopen", {
    method: "POST",
    body: { id: tabA.id, sessionPath: realB, sessionId: "sess-b" },
  });
  assert.equal(undoA.status, 201, JSON.stringify(undoA.json));
  assert.equal(undoA.json.data.tab.sessionId, "sess-a");
  assert.equal(undoA.json.data.organizationRecord.sessionId, "sess-a");
  assert.ok(undoA.json.data.organizationRecord.pinOrder > 0, "Undo must restore A's pin");
  const tabA2 = undoA.json.data.tab;

  // 3. Partial group close: valid token for B, stale token for C -> only B is settled & unpinned!
  const tabsNow = (await srv.jsonFetch("/api/tabs")).json.data.tabs;
  const liveB = tabsNow.find((item) => item.id === tabB.id);
  const partialClose = await srv.jsonFetch("/api/tabs/close", {
    method: "POST",
    body: {
      ids: [tabB.id, tabC.id],
      allowEmpty: true,
      actionTokens: {
        [tabB.id]: liveB.actionToken,
        [tabC.id]: "a1.stale.stale",
      },
    },
  });
  assert.equal(partialClose.status, 200, JSON.stringify(partialClose.json));
  assert.deepEqual(partialClose.json.data.closedIds, [tabB.id]);
  assert.deepEqual(partialClose.json.data.failed.map((f) => f.id), [tabC.id]);
  const afterPartial = (await srv.jsonFetch("/api/session-organization")).json.data;
  assert.equal(afterPartial.records.find((r) => r.sessionId === "sess-b").place, "settled");
  assert.equal(afterPartial.records.find((r) => r.sessionId === "sess-b").pinOrder, null);
  assert.ok(afterPartial.records.find((r) => r.sessionId === "sess-c").pinOrder > 0, "failed stop C stays pinned");

  // 4. Supersede B's choice after close -> Undo B rejects with 409 without launching Pi!
  const recBClosed = afterPartial.records.find((r) => r.sessionId === "sess-b");
  const pinBAgain = await srv.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: afterPartial.boot,
      catalogId: afterPartial.catalogId,
      workspaceId: afterPartial.workspaceId,
      activationGeneration: afterPartial.activationGeneration,
      actions: [{ action: "pin", target: { kind: "saved", path: realB, sessionId: "sess-b" }, expectedRevision: recBClosed.revision }],
    },
  });
  assert.equal(pinBAgain.status, 200);
  const tabsBeforeSuperseded = (await srv.jsonFetch("/api/tabs")).json.data.tabs.length;
  const undoBSuperseded = await srv.jsonFetch("/api/tabs/reopen", { method: "POST", body: { id: tabB.id } });
  assert.equal(undoBSuperseded.status, 409, JSON.stringify(undoBSuperseded.json));
  assert.equal(undoBSuperseded.json.code, "UNDO_SUPERSEDED");
  assert.equal((await srv.jsonFetch("/api/tabs")).json.data.tabs.length, tabsBeforeSuperseded, "rejected Undo must not launch a tab");

  // 5. Classic close A2, then replace A's file on disk with a different sessionId ->
  //    Undo rejects with 409 IDENTITY_MISMATCH without launching Pi!
  const classicCloseA = await srv.jsonFetch("/api/tabs/close", {
    method: "POST",
    body: { ids: [tabA2.id], allowEmpty: true, reason: "classic_close" },
  });
  assert.equal(classicCloseA.status, 200);
  await writeFile(realA, sessionLines({ id: "sess-a-replaced", cwd: srv.project, name: "Replaced" }), "utf8");
  const tabsBeforeReplaced = (await srv.jsonFetch("/api/tabs")).json.data.tabs.length;
  const undoAReplaced = await srv.jsonFetch("/api/tabs/reopen", { method: "POST", body: { id: tabA2.id } });
  assert.equal(undoAReplaced.status, 409, JSON.stringify(undoAReplaced.json));
  assert.equal(undoAReplaced.json.code, "IDENTITY_MISMATCH");
  assert.equal((await srv.jsonFetch("/api/tabs")).json.data.tabs.length, tabsBeforeReplaced);

  // 6. Unsaved blank tab pin -> close -> Undo restores pin on fresh transient target!
  const createdBlank = await srv.jsonFetch("/api/tabs", { method: "POST", body: { cwd: srv.project } });
  assert.equal(createdBlank.status, 201);
  const blankTab = createdBlank.json.data.tab;
  assert.equal(blankTab.organizationTarget?.kind, "transient");
  const orgBeforeBlankPin = (await srv.jsonFetch("/api/session-organization")).json.data;
  const blankRec = orgBeforeBlankPin.records.find((r) => r.kind === "transient" && r.token === blankTab.organizationTarget.token);
  const pinBlank = await srv.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: orgBeforeBlankPin.boot,
      catalogId: orgBeforeBlankPin.catalogId,
      workspaceId: orgBeforeBlankPin.workspaceId,
      activationGeneration: orgBeforeBlankPin.activationGeneration,
      actions: [{ action: "pin", target: blankTab.organizationTarget, expectedRevision: blankRec.revision }],
    },
  });
  assert.equal(pinBlank.status, 200);
  const closeBlank = await srv.jsonFetch("/api/tabs/close", { method: "POST", body: { ids: [blankTab.id], allowEmpty: true } });
  assert.equal(closeBlank.status, 200);
  const orgAfterBlankClose = (await srv.jsonFetch("/api/session-organization")).json.data;
  assert.equal(orgAfterBlankClose.records.some((r) => r.kind === "transient" && r.token === blankTab.organizationTarget.token), false);

  const undoBlank = await srv.jsonFetch("/api/tabs/reopen", { method: "POST", body: { id: blankTab.id } });
  assert.equal(undoBlank.status, 201, JSON.stringify(undoBlank.json));
  assert.equal(undoBlank.json.data.organizationRecord.kind, "transient");
  assert.equal(undoBlank.json.data.organizationRecord.tabId, undoBlank.json.data.tab.id);
  assert.notEqual(undoBlank.json.data.organizationRecord.token, blankTab.organizationTarget.token);
  assert.ok(undoBlank.json.data.organizationRecord.pinOrder > 0);

  // 7. Close settlement partial metadata failure (store lock held) -> safe metadata-only retry!
  const reopenTab = undoBlank.json.data.tab;
  const catalogId = computeCatalogId({ sessionRoot: srv.sessions, customDir: true, flat: true, agent: "pi", profileDir: srv.agent });
  const storePath = sidebarStoreFile({ agentDir: srv.agent, catalogId });
  let releaseCloseLock;
  const closeLockReady = new Promise((resolve) => {
    void withPrivateFileLock(storePath, async () => {
      resolve();
      await new Promise((done) => { releaseCloseLock = done; });
    }, { timeoutMs: 10_000 });
  });
  await closeLockReady;

  const partialCloseMeta = await srv.jsonFetch("/api/tabs/close", {
    method: "POST",
    body: { ids: [reopenTab.id], allowEmpty: true },
  });
  releaseCloseLock();
  assert.equal(partialCloseMeta.status, 200, JSON.stringify(partialCloseMeta.json));
  assert.deepEqual(partialCloseMeta.json.data.closedIds, [reopenTab.id]);
  assert.equal(partialCloseMeta.json.data.organizationMetadataPartial, true);
  assert.equal(partialCloseMeta.json.data.organizationMetadataError.code, "LOCK_TIMEOUT");
  const closeRetryId = partialCloseMeta.json.data.organizationMetadataError.retryId;
  assert.ok(closeRetryId);

  const retriedClose = await srv.jsonFetch("/api/tabs/close", {
    method: "POST",
    body: { metadataRetryId: closeRetryId },
  });
  assert.equal(retriedClose.status, 200, JSON.stringify(retriedClose.json));
  assert.equal(retriedClose.json.data.retried, true);
  assert.deepEqual(retriedClose.json.data.closedIds, [], "metadata-only retry must never stop tabs");
  const orgAfterCloseRetry = (await srv.jsonFetch("/api/session-organization")).json.data;
  assert.equal(
    orgAfterCloseRetry.records.some((r) => r.kind === "transient" && r.token === reopenTab.organizationTarget.token),
    false,
    "retried close settlement must remove closed transient record",
  );
  // Undo ticket was bound on retry and restores the pin!
  const undoAfterCloseRetry = await srv.jsonFetch("/api/tabs/reopen", { method: "POST", body: { id: reopenTab.id } });
  assert.equal(undoAfterCloseRetry.status, 201, JSON.stringify(undoAfterCloseRetry.json));
  assert.ok(undoAfterCloseRetry.json.data.organizationRecord.pinOrder > 0);
});

test("process: delayed exit-flushed first save at close settles exact saved identity and Undo restores pin", { timeout: 60_000 }, async (t) => {
  const root = await makeScratchDir("webui-lifecycle-close-flush-");
  const piBin = await writeLifecycleFakePi(root);
  const port = await freePort();
  const srv = await spawnLoopbackWebui({
    root,
    port,
    piBin,
    supervised: false,
    extraEnv: {
      FAKE_LIFECYCLE_FLUSH_ON_EXIT: "1",
      FAKE_LIFECYCLE_SESSION_PREFIX: "close-flush",
    },
  });
  t.after(async () => {
    await srv.stop("SIGINT");
    await rm(root, { recursive: true, force: true }).catch(() => {});
  });

  const created = await srv.jsonFetch("/api/tabs", { method: "POST", body: { cwd: srv.project } });
  assert.equal(created.status, 201);
  const tab = created.json.data.tab;
  assert.equal(tab.organizationTarget?.kind, "transient");
  await assert.rejects(stat(tab.sessionFile), { code: "ENOENT" });

  const org = (await srv.jsonFetch("/api/session-organization")).json.data;
  const tRec = org.records.find((r) => r.kind === "transient" && r.token === tab.organizationTarget.token);
  const pinRes = await srv.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: org.boot,
      catalogId: org.catalogId,
      workspaceId: org.workspaceId,
      activationGeneration: org.activationGeneration,
      actions: [{ action: "pin", target: tab.organizationTarget, expectedRevision: tRec.revision }],
    },
  });
  assert.equal(pinRes.status, 200);

  // Close with zero client polls: fake-Pi flushes .jsonl during stop; server awaits exact saved-at-close identity!
  const closed = await srv.jsonFetch("/api/tabs/close", {
    method: "POST",
    body: { ids: [tab.id], allowEmpty: true },
  });
  assert.equal(closed.status, 200, JSON.stringify(closed.json));
  assert.equal(closed.json.data.closedSessions[0].sessionPath, await realpath(tab.sessionFile));

  const orgAfterClose = (await srv.jsonFetch("/api/session-organization")).json.data;
  assert.equal(orgAfterClose.records.some((r) => r.kind === "transient"), false, "promoted & settled transient must not linger");
  const savedRec = orgAfterClose.records.find((r) => r.kind === "saved" && r.sessionId === tab.sessionId);
  assert.ok(savedRec);
  assert.equal(savedRec.place, "settled");
  assert.equal(savedRec.pinOrder, null);

  // Undo restores the pre-close pin onto the verified saved identity!
  const reopened = await srv.jsonFetch("/api/tabs/reopen", { method: "POST", body: { id: tab.id } });
  assert.equal(reopened.status, 201, JSON.stringify(reopened.json));
  assert.equal(reopened.json.data.organizationRecord.kind, "saved");
  assert.equal(reopened.json.data.organizationRecord.sessionId, tab.sessionId);
  assert.equal(reopened.json.data.organizationRecord.place, "top");
  assert.ok(reopened.json.data.organizationRecord.pinOrder > 0);
});

test("process: both saved delete routes retire exact ID, fallback settles failed live delete, and retry works after replacement", { timeout: 60_000 }, async (t) => {
  const root = await makeScratchDir("webui-lifecycle-delete-");
  const piBin = await writeLifecycleFakePi(root);
  const trashScript = path.join(root, "trash.mjs");
  const trashDir = path.join(root, "trash");
  const failFlag = path.join(root, "trash-fail.flag");
  await mkdir(trashDir, { recursive: true });
  await writeFile(trashScript, `import { existsSync } from "node:fs";
import { rename } from "node:fs/promises";
import path from "node:path";
if (existsSync(${JSON.stringify(failFlag)})) {
  process.stderr.write("trash refused\\n");
  process.exit(4);
}
const target = process.argv.at(-1);
await rename(target, path.join(${JSON.stringify(trashDir)}, path.basename(target)));
`, "utf8");

  const port = await freePort();
  let fileD;
  let fileE;
  let fileF;
  let fileG;
  const srv = await spawnLoopbackWebui({
    root,
    port,
    piBin,
    supervised: false,
    extraEnv: {
      PI_WEBUI_TRASH_COMMAND: JSON.stringify([process.execPath, trashScript]),
    },
    setup: async ({ project, sessions }) => {
      fileD = path.join(sessions, "d.jsonl");
      fileE = path.join(sessions, "e.jsonl");
      fileF = path.join(sessions, "f.jsonl");
      fileG = path.join(sessions, "g.jsonl");
      await writeFile(fileD, sessionLines({ id: "sess-d", cwd: project, name: "Delta" }), "utf8");
      await writeFile(fileE, sessionLines({ id: "sess-e", cwd: project, name: "Echo" }), "utf8");
      await writeFile(fileF, sessionLines({ id: "sess-f", cwd: project, name: "Foxtrot" }), "utf8");
      await writeFile(fileG, sessionLines({ id: "sess-g", cwd: project, name: "Golf" }), "utf8");
    },
  });
  t.after(async () => {
    await srv.stop("SIGINT");
    await rm(root, { recursive: true, force: true }).catch(() => {});
  });

  const [realD, realE, realF, realG] = await Promise.all([realpath(fileD), realpath(fileE), realpath(fileF), realpath(fileG)]);

  const hist = (await srv.jsonFetch("/api/tabs/history")).json.data;
  const org = (await srv.jsonFetch("/api/tabs")).json.data.organization;
  const pinAll = await srv.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: org.boot,
      catalogId: org.catalogId,
      workspaceId: org.workspaceId,
      activationGeneration: org.activationGeneration,
      actions: [
        { action: "pin", target: { kind: "saved", path: realD, sessionId: "sess-d" }, expectedRevision: 0 },
        { action: "pin", target: { kind: "saved", path: realE, sessionId: "sess-e" }, expectedRevision: 0 },
        { action: "pin", target: { kind: "saved", path: realF, sessionId: "sess-f" }, expectedRevision: 0 },
        { action: "pin", target: { kind: "saved", path: realG, sessionId: "sess-g" }, expectedRevision: 0 },
      ],
    },
  });
  assert.equal(pinAll.status, 200);

  // 1. POST /api/tabs/history/delete retires exact verified identity D.
  const entryD = hist.sessions.find((s) => s.id === "sess-d");
  const delD = await srv.jsonFetch("/api/tabs/history/delete", {
    method: "POST",
    body: { confirmed: true, sessionPath: entryD.path, sessionId: "sess-d", revision: entryD.revision },
  });
  assert.equal(delD.status, 200, JSON.stringify(delD.json));
  assert.ok(delD.json.data.organization.revision > pinAll.json.data.revision);
  const snapAfterD = (await srv.jsonFetch("/api/session-organization")).json.data;
  assert.equal(snapAfterD.records.some((r) => r.sessionId === "sess-d"), false);

  // 2. Legacy POST /api/session-delete captures verified ID before unlink and retires E.
  const openHelper = await srv.jsonFetch("/api/tabs", { method: "POST", body: { cwd: srv.project } });
  const helperTabId = openHelper.json.data.tab.id;
  const delE = await srv.jsonFetch("/api/session-delete", {
    method: "POST",
    body: { tabId: helperTabId, sessionPath: realE, confirmed: true },
  });
  assert.equal(delE.status, 200, JSON.stringify(delE.json));
  assert.ok(delE.json.data.organization.revision > snapAfterD.revision);
  const snapAfterE = (await srv.jsonFetch("/api/session-organization")).json.data;
  assert.equal(snapAfterE.records.some((r) => r.sessionId === "sess-e"), false);

  // 3. Live delete where terminal stops but trash fails -> delete_stop_fallback settles & unpins surviving F!
  const openF = await srv.jsonFetch("/api/tabs/history", { method: "POST", body: { sessionPath: realF, sessionId: "sess-f" } });
  const tabFId = openF.json.data.tab.id;
  const liveTabF = (await srv.jsonFetch("/api/tabs")).json.data.tabs.find((item) => item.id === tabFId);
  const entryF = (await srv.jsonFetch("/api/tabs/history")).json.data.sessions.find((s) => s.id === "sess-f");
  await writeFile(failFlag, "1", "utf8");
  const failedDelF = await srv.jsonFetch("/api/tabs/history/delete", {
    method: "POST",
    body: {
      confirmed: true,
      sessionPath: entryF.path,
      sessionId: "sess-f",
      revision: entryF.revision,
      tabId: tabFId,
      actionToken: liveTabF.actionToken,
    },
  });
  assert.equal(failedDelF.status, 500, JSON.stringify(failedDelF.json));
  assert.equal(failedDelF.json.code, "delete_failed_after_stop");
  await rm(failFlag, { force: true });
  const snapAfterF = (await srv.jsonFetch("/api/session-organization")).json.data;
  const recF = snapAfterF.records.find((r) => r.sessionId === "sess-f");
  assert.equal(recF.place, "settled", "failed removal after stop must settle surviving F");
  assert.equal(recF.pinOrder, null, "failed removal after stop must clear F's pin");

  // 4. Delete G while store lock is held -> file deleted, metadata fails partially with retryId ->
  //    write a REPLACEMENT file at the exact same path with a new sessionId and pin it ->
  //    retry metadata-only retirement -> retires ONLY sess-g, preserves replacement file & pin!
  const catalogId = computeCatalogId({ sessionRoot: srv.sessions, customDir: true, flat: true, agent: "pi", profileDir: srv.agent });
  const storePath = sidebarStoreFile({ agentDir: srv.agent, catalogId });
  const entryG = (await srv.jsonFetch("/api/tabs/history")).json.data.sessions.find((s) => s.id === "sess-g");

  let releaseLock;
  const lockReady = new Promise((resolve) => {
    void withPrivateFileLock(storePath, async () => {
      resolve();
      await new Promise((done) => { releaseLock = done; });
    }, { timeoutMs: 10_000 });
  });
  await lockReady;

  const partialDelG = await srv.jsonFetch("/api/tabs/history/delete", {
    method: "POST",
    body: { confirmed: true, sessionPath: entryG.path, sessionId: "sess-g", revision: entryG.revision },
  });
  releaseLock();
  assert.equal(partialDelG.status, 200, JSON.stringify(partialDelG.json));
  assert.equal(partialDelG.json.data.organizationMetadataPartial, true);
  assert.equal(partialDelG.json.data.organizationMetadataError.code, "LOCK_TIMEOUT");
  const retryId = partialDelG.json.data.organizationMetadataError.retryId;
  assert.ok(retryId);
  await assert.rejects(stat(realG), { code: "ENOENT" });

  // Create a replacement conversation at the EXACT same path with a new sessionId, and pin it!
  await writeFile(realG, sessionLines({ id: "sess-g-new", cwd: srv.project, name: "Golf Replacement" }), "utf8");
  const orgBeforePinNew = (await srv.jsonFetch("/api/session-organization")).json.data;
  const pinNewG = await srv.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: orgBeforePinNew.boot,
      catalogId: orgBeforePinNew.catalogId,
      workspaceId: orgBeforePinNew.workspaceId,
      activationGeneration: orgBeforePinNew.activationGeneration,
      actions: [{ action: "pin", target: { kind: "saved", path: realG, sessionId: "sess-g-new" }, expectedRevision: 0 }],
    },
  });
  assert.equal(pinNewG.status, 200, JSON.stringify(pinNewG.json));

  // Safe metadata-only retry must retire sess-g without deleting or unpinning sess-g-new!
  const retried = await srv.jsonFetch("/api/tabs/history/delete", {
    method: "POST",
    body: { metadataRetryId: retryId },
  });
  assert.equal(retried.status, 200, JSON.stringify(retried.json));
  assert.equal(retried.json.data.retried, true);
  assert.ok((await stat(realG)).isFile(), "metadata-only retry must never delete replacement file");

  // Confirm store file on disk no longer contains sess-g, while sess-g-new remains pinned.
  const rawStore = JSON.parse(await readFile(storePath, "utf8"));
  const storedIds = Object.values(rawStore.activeWorkingCopy.records).map((r) => r.sessionId);
  assert.equal(storedIds.includes("sess-g"), false, "retired identity must be removed from store");
  assert.equal(storedIds.includes("sess-g-new"), true, "replacement identity at same path must remain intact");
});

test("process: workspace_switch propagates close reason with NO settlement/Undo, and degraded/--no-session modes keep working", { timeout: 60_000 }, async (t) => {
  // Part A: workspace_switch in existing workspace flow emits reason="workspace_switch" and skips settlement + Undo.
  {
    const root = await makeScratchDir("webui-lifecycle-ws-");
    const piBin = await writeLifecycleFakePi(root);
    const port = await freePort();
    let fileW;
    const srv = await spawnLoopbackWebui({
      root,
      port,
      piBin,
      supervised: false,
      setup: async ({ project, sessions }) => {
        fileW = path.join(sessions, "ws-one.jsonl");
        await writeFile(fileW, sessionLines({ id: "sess-w", cwd: project, name: "Workspace Thread" }), "utf8");
      },
    });
    t.after(async () => {
      await srv.stop("SIGINT");
      await rm(root, { recursive: true, force: true }).catch(() => {});
    });

    const realW = await realpath(fileW);
    await srv.jsonFetch("/api/tabs/history");

    const openW = await srv.jsonFetch("/api/tabs/history", { method: "POST", body: { sessionPath: realW, sessionId: "sess-w" } });
    const tabW = openW.json.data.tab;
    const org = (await srv.jsonFetch("/api/session-organization")).json.data;
    const recW = org.records.find((r) => r.sessionId === "sess-w");
    await srv.jsonFetch("/api/session-organization", {
      method: "PUT",
      body: {
        boot: org.boot,
        catalogId: org.catalogId,
        workspaceId: org.workspaceId,
        activationGeneration: org.activationGeneration,
        actions: [{ action: "pin", target: { kind: "saved", path: realW, sessionId: "sess-w" }, expectedRevision: recW.revision }],
      },
    });

    // Save a named workspace (v1) and connect SSE to observe webui_tab_closing reason and scope.
    const savedWs = await srv.jsonFetch("/api/workspaces", { method: "POST", body: { name: "Saved WS" } });
    assert.equal(savedWs.status, 201, JSON.stringify(savedWs.json));
    const wsId = savedWs.json.data.workspace.id;
    const outgoingOrg = savedWs.json.data.organization;
    assert.ok(outgoingOrg?.boot && outgoingOrg?.catalogId && outgoingOrg?.workspaceId && outgoingOrg?.activationGeneration >= 1);

    const sseAbort = new AbortController();
    const sseEvents = [];
    const sseRes = await fetch(`${srv.baseURL}/api/events?tab=${encodeURIComponent(tabW.id)}`, { signal: sseAbort.signal });
    const sseReader = (async () => {
      const decoder = new TextDecoder();
      let buf = "";
      for await (const chunk of sseRes.body) {
        buf += decoder.decode(chunk, { stream: true });
        for (const part of buf.split("\n\n")) {
          const dataLine = part.split("\n").find((l) => l.startsWith("data: "));
          if (dataLine) {
            try { sseEvents.push(JSON.parse(dataLine.slice(6))); } catch {}
          }
        }
        buf = buf.slice(buf.lastIndexOf("\n\n") + 2);
      }
    })().catch(() => {});
    await delay(120);

    const loaded = await srv.jsonFetch(`/api/workspaces/${encodeURIComponent(wsId)}/load`, {
      method: "POST",
      body: { replaceOpenTabs: true, discardCurrent: true },
    });
    assert.equal(loaded.status, 200, JSON.stringify(loaded.json));
    await delay(120);
    sseAbort.abort();
    await sseReader;

    const closingEv = sseEvents.find((ev) => ev?.type === "webui_tab_closing" && ev.tabId === tabW.id);
    assert.equal(closingEv?.reason, "workspace_switch", `expected workspace_switch close reason, got ${JSON.stringify(sseEvents)}`);
    assert.equal(closingEv?.boot, outgoingOrg.boot, "workspace_switch webui_tab_closing must carry server boot");
    assert.deepEqual(
      {
        boot: closingEv?.organization?.boot,
        catalogId: closingEv?.organization?.catalogId,
        workspaceId: closingEv?.organization?.workspaceId,
        activationGeneration: closingEv?.organization?.activationGeneration,
        revision: closingEv?.organization?.revision,
        status: closingEv?.organization?.status,
        readOnly: closingEv?.organization?.readOnly,
      },
      {
        boot: outgoingOrg.boot,
        catalogId: outgoingOrg.catalogId,
        workspaceId: outgoingOrg.workspaceId,
        activationGeneration: outgoingOrg.activationGeneration,
        revision: outgoingOrg.revision,
        status: outgoingOrg.status,
        readOnly: outgoingOrg.readOnly,
      },
      "workspace_switch webui_tab_closing must bind to the verified outgoing organization scope",
    );
    const serializedClosing = JSON.stringify(closingEv);
    assert.equal(serializedClosing.includes(realW), false, "closing event must not leak session file paths");
    assert.equal(Object.hasOwn(closingEv.organization, "hiddenPaths"), false);
    assert.equal(Object.hasOwn(closingEv.organization, "storageFile"), false);

    // Outgoing thread must NOT be settled/unpinned and must NOT have Undo recorded.
    const orgAfterLoad = (await srv.jsonFetch("/api/session-organization")).json.data;
    assert.ok(orgAfterLoad.activationGeneration > closingEv.organization.activationGeneration, "closing event must reflect outgoing activation, not post-switch activation");
    assert.ok(orgAfterLoad.records.find((r) => r.sessionId === "sess-w")?.pinOrder > 0, "workspace_switch must NOT unpin or settle");
    const reopenOutgoing = await srv.jsonFetch("/api/tabs/reopen", { method: "POST", body: { id: tabW.id } });
    assert.equal(reopenOutgoing.status, 404, "workspace_switch must NOT record Undo");
  }

  // Part B: Degraded store allows ordinary close with partial metadata notice + legacy reopen.
  {
    const root = await makeScratchDir("webui-lifecycle-degraded-");
    const piBin = await writeLifecycleFakePi(root);
    const agent = path.join(root, "agent");
    const sessions = path.join(root, "sessions");
    await mkdir(agent, { recursive: true });
    await mkdir(sessions, { recursive: true });
    const catalogId = computeCatalogId({ sessionRoot: sessions, customDir: true, flat: true, agent: "pi", profileDir: agent });
    const storePath = sidebarStoreFile({ agentDir: agent, catalogId });
    await mkdir(path.dirname(storePath), { recursive: true });
    await writeFile(storePath, "{corrupt json", "utf8");

    const port = await freePort();
    const srv = await spawnLoopbackWebui({ root, port, piBin, supervised: false });
    t.after(async () => {
      await srv.stop("SIGINT");
      await rm(root, { recursive: true, force: true }).catch(() => {});
    });

    const init = (await srv.jsonFetch("/api/tabs")).json.data;
    assert.equal(init.organization.status, "degraded");
    assert.equal(init.organization.readOnly, true);

    const created = await srv.jsonFetch("/api/tabs", { method: "POST", body: { cwd: srv.project } });
    assert.equal(created.status, 201);
    const closed = await srv.jsonFetch("/api/tabs/close", {
      method: "POST",
      body: { ids: [created.json.data.tab.id], allowEmpty: true },
    });
    assert.equal(closed.status, 200);
    assert.equal(closed.json.data.organizationMetadataPartial, true);
    assert.equal(closed.json.data.organizationMetadataError.code, "STORE_READ_ONLY");

    const reopened = await srv.jsonFetch("/api/tabs/reopen", {
      method: "POST",
      body: { id: created.json.data.tab.id },
    });
    assert.equal(reopened.status, 201);
    assert.equal(reopened.json.data.organizationRecord, null);
  }

  // Part C: --no-session keeps legacy close and reopen working without organization capability.
  {
    const root = await makeScratchDir("webui-lifecycle-nosession-");
    const piBin = await writeLifecycleFakePi(root);
    const port = await freePort();
    const srv = await spawnLoopbackWebui({ root, port, piBin, supervised: false, noSession: true });
    t.after(async () => {
      await srv.stop("SIGINT");
      await rm(root, { recursive: true, force: true }).catch(() => {});
    });

    const init = (await srv.jsonFetch("/api/tabs")).json.data;
    assert.equal(init.organization, undefined);
    const created = await srv.jsonFetch("/api/tabs", { method: "POST", body: { cwd: srv.project } });
    assert.equal(created.status, 201);
    const closed = await srv.jsonFetch("/api/tabs/close", {
      method: "POST",
      body: { ids: [created.json.data.tab.id], allowEmpty: true },
    });
    assert.equal(closed.status, 200);
    assert.equal(closed.json.data.organization, undefined);
    const reopened = await srv.jsonFetch("/api/tabs/reopen", { method: "POST", body: { id: created.json.data.tab.id } });
    assert.equal(reopened.status, 201);
  }
});

test("process: shutdown promotion on SIGINT with delayed exit-flushed save (no browsers) AND SIGTERM retained blank tab in supervisor", { timeout: 60_000 }, async (t) => {
  // 1. Non-preserving SIGINT with delayed exit-flushed save and zero browsers / zero client polls:
  {
    const root = await makeScratchDir("webui-lifecycle-sigint-");
    const piBin = await writeLifecycleFakePi(root);
    const port1 = await freePort();
    const srv1 = await spawnLoopbackWebui({
      root,
      port: port1,
      piBin,
      supervised: false,
      extraEnv: {
        FAKE_LIFECYCLE_FLUSH_ON_EXIT: "1",
        FAKE_LIFECYCLE_SESSION_PREFIX: "sigint-flush",
      },
    });
    let srv2 = null;
    t.after(async () => {
      await srv1.stop("SIGINT").catch(() => {});
      if (srv2) await srv2.stop("SIGINT").catch(() => {});
      await rm(root, { recursive: true, force: true }).catch(() => {});
    });

    // Create blank tab (file does NOT exist on disk yet!) and pin its transient identity.
    const created = await srv1.jsonFetch("/api/tabs", { method: "POST", body: { cwd: srv1.project } });
    assert.equal(created.status, 201);
    const tab = created.json.data.tab;
    assert.equal(tab.organizationTarget?.kind, "transient");
    assert.ok(tab.sessionFile && tab.sessionId);
    await assert.rejects(stat(tab.sessionFile), { code: "ENOENT" }, "file must not exist before exit flush");

    const org = (await srv1.jsonFetch("/api/session-organization")).json.data;
    const tRec = org.records.find((r) => r.kind === "transient" && r.token === tab.organizationTarget.token);
    assert.ok(tRec);
    const pinned = await srv1.jsonFetch("/api/session-organization", {
      method: "PUT",
      body: {
        boot: org.boot,
        catalogId: org.catalogId,
        workspaceId: org.workspaceId,
        activationGeneration: org.activationGeneration,
        actions: [{ action: "pin", target: tab.organizationTarget, expectedRevision: tRec.revision }],
      },
    });
    assert.equal(pinned.status, 200);

    // Send real SIGINT with NO browser / SSE clients and NO polls!
    const exitInfo = await srv1.stop("SIGINT");
    assert.equal(exitInfo.code, 0, `expected clean exit 0 on SIGINT, got ${JSON.stringify(exitInfo)}\n${srv1.getLogs()}`);
    assert.ok((await stat(tab.sessionFile)).isFile(), "fake-Pi flushed session file during stop");

    // Restart fresh server on same profile/sessions and confirm promoted saved pin survived!
    const port2 = await freePort();
    srv2 = await spawnLoopbackWebui({ root, port: port2, piBin, supervised: false });
    const orgAfterRestart = (await srv2.jsonFetch("/api/session-organization")).json.data;
    const promoted = orgAfterRestart.records.find((r) => r.kind === "saved" && r.sessionId === tab.sessionId);
    assert.ok(promoted, `expected exit-flushed session ${tab.sessionId} promoted to saved; got ${JSON.stringify(orgAfterRestart.records)}`);
    assert.equal(promoted.place, "top", "SIGINT must NOT settle durable placement");
    assert.ok(promoted.pinOrder > 0, "SIGINT must preserve pin across exit-flushed promotion");
    assert.equal(orgAfterRestart.records.some((r) => r.kind === "transient"), false, "no orphaned transient records");
  }

  // 2. Preserving SIGTERM in supervised mode retains pinned blank tab and rebinds it on next boot!
  if (!isWindows) {
    const root = await makeScratchDir("webui-lifecycle-sigterm-sup-");
    const piBin = await writeLifecycleFakePi(root);
    const port = await freePort();
    const srv1 = await spawnLoopbackWebui({ root, port, piBin, supervised: true });
    let srv2 = null;
    t.after(async () => {
      if (srv2) {
        try { await srv2.jsonFetch("/api/shutdown", { method: "POST", body: {}, timeoutMs: 3_000 }); } catch {}
        await srv2.stop("SIGINT").catch(() => {});
        await srv2.cleanupSupervisor();
      } else {
        await srv1.stop("SIGINT").catch(() => {});
        await srv1.cleanupSupervisor();
      }
      await rm(root, { recursive: true, force: true }).catch(() => {});
    });

    const created = await srv1.jsonFetch("/api/tabs", { method: "POST", body: { cwd: srv1.project } });
    assert.equal(created.status, 201);
    const tab = created.json.data.tab;
    const origToken = tab.organizationTarget?.token;
    assert.equal(tab.organizationTarget?.kind, "transient");
    assert.ok(origToken);

    const org1 = (await srv1.jsonFetch("/api/session-organization")).json.data;
    const tRec = org1.records.find((r) => r.kind === "transient" && r.token === origToken);
    const pinned = await srv1.jsonFetch("/api/session-organization", {
      method: "PUT",
      body: {
        boot: org1.boot,
        catalogId: org1.catalogId,
        workspaceId: org1.workspaceId,
        activationGeneration: org1.activationGeneration,
        actions: [{ action: "pin", target: tab.organizationTarget, expectedRevision: tRec.revision }],
      },
    });
    assert.equal(pinned.status, 200);

    // Send SIGTERM (preserveSessions: true) -> supervisor keeps the blank tab alive!
    const exitInfo = await srv1.stop("SIGTERM");
    assert.equal(exitInfo.code, 0, `expected clean exit 0 on SIGTERM, got ${JSON.stringify(exitInfo)}\n${srv1.getLogs()}`);

    // Restart on the same port/profile -> reattaches and rebinds the blank tab to the new boot!
    srv2 = await spawnLoopbackWebui({ root, port, piBin, supervised: true });
    const tabs2 = (await srv2.jsonFetch("/api/tabs")).json.data;
    const retainedTab = tabs2.tabs.find((item) => item.id === tab.id);
    assert.ok(retainedTab, "retained blank tab must survive SIGTERM via supervisor");
    assert.equal(retainedTab.organizationTarget?.kind, "transient");
    assert.equal(retainedTab.organizationTarget?.token, origToken);
    assert.equal(retainedTab.organizationTarget?.boot, tabs2.organization.boot, "retained tab must be rebound to new boot");

    const org2 = (await srv2.jsonFetch("/api/session-organization")).json.data;
    const reboundRec = org2.records.find((r) => r.kind === "transient" && r.token === origToken);
    assert.ok(reboundRec, "rebound transient record must survive SIGTERM restart");
    assert.equal(reboundRec.boot, tabs2.organization.boot);
    assert.equal(reboundRec.place, "top");
    assert.ok(reboundRec.pinOrder > 0);
  }
});

async function createR1LifecycleHarness(t, { fsOps } = {}) {
  const root = await makeScratchDir("webui-lifecycle-r1-");
  t.after(() => rm(root, { recursive: true, force: true }).catch(() => {}));

  const project = path.join(root, "project");
  const agent = path.join(root, "agent");
  const sessions = path.join(root, "sessions");
  await mkdir(project, { recursive: true });
  await mkdir(agent, { recursive: true });
  await mkdir(sessions, { recursive: true });

  const reservations = createSessionPathReservations();
  const liveTabs = new Map();
  const baseSessionHistory = createSessionHistory({
    root: sessions,
    customDir: true,
    cacheFile: path.join(agent, "webui", "session-history-cache.v1.json"),
    reservations,
    findOpen: (file) => [...liveTabs.values()].find((tab) => tab.sessionFile === file) || null,
  });

  const hooks = {
    onValidateTarget: null,
    onCreatePrep: null,
    onPostSpawn: null,
    spawnCount: 0,
    discardedIds: [],
  };
  const sessionHistory = {
    ...baseSessionHistory,
    async validateTarget(arg) {
      if (hooks.onValidateTarget) {
        await hooks.onValidateTarget(arg);
      }
      return baseSessionHistory.validateTarget(arg);
    },
  };

  const bootIdentity = "boot-r1-unit";
  const store = createSidebarOrganizationStore({
    agentDir: agent,
    profileDir: agent,
    sessionRoot: sessions,
    customDir: true,
    agent: "pi",
    bootIdentity,
    lockTimeoutMs: 250,
    ...(fsOps ? { fsOps } : {}),
  });
  await store.open();

  const identityService = createSidebarLiveIdentityService({
    store,
    sessionHistory,
    bootIdentity,
    getTabs: () => liveTabs.values(),
    getTabById: (id) => liveTabs.get(id) || null,
    tabSessionFile: (tab) => tab.sessionFile,
    tabSessionId: (tab) => tab.sessionId,
  });

  const lifecycle = createSidebarLifecycleService({
    sidebarOrganization: identityService,
    sessionHistory,
    bootIdentity,
    sessionPathReservations: reservations,
    getTabs: () => liveTabs.values(),
    liveSessionOwners: (key) => [...liveTabs.values()].filter((tab) => tab.sessionFile && reservations.key(tab.sessionFile) === key),
    tabRestorableSessionFile: (tab) => tab.sessionFile,
    tabSessionId: (tab) => tab.sessionId,
    openSessionOnce: (file, launch, opts) => baseSessionHistory.openOnce(file, launch, opts),
    createTab: async (opts) => {
      if (hooks.onCreatePrep) {
        const hook = hooks.onCreatePrep;
        hooks.onCreatePrep = null;
        await hook(opts);
      }
      if (typeof opts.beforeLaunch === "function") {
        const res = opts.beforeLaunch({ phase: "spawn" });
        if (res && typeof res.then === "function") await res;
      }
      hooks.spawnCount += 1;
      const tab = {
        id: `reopened-r1-${hooks.spawnCount}`,
        createdAt: new Date(Date.now() + hooks.spawnCount).toISOString(),
        cwd: opts.cwd,
        sessionFile: opts.sessionFile,
        sessionId: opts.verifiedSaved?.sessionId || null,
        activity: { completionSerial: 0 },
        organizationModeSeen: opts.organizationMode,
      };
      identityService.initTabIdentity(tab, { verifiedSaved: opts.verifiedSaved || null, preserveUndecided: false });
      liveTabs.set(tab.id, tab);
      if (hooks.onPostSpawn) {
        const hook = hooks.onPostSpawn;
        hooks.onPostSpawn = null;
        await hook(tab);
      }
      return tab;
    },
    discardTab: async (tab) => {
      hooks.discardedIds.push(tab.id);
      liveTabs.delete(tab.id);
      identityService.clearTab(tab);
    },
  });

  async function holdStoreLock() {
    let release;
    const ready = new Promise((resolve) => {
      void withPrivateFileLock(store.storageFile, async () => {
        resolve();
        await new Promise((done) => { release = done; });
      }, { timeoutMs: 10_000 });
    });
    await ready;
    return release;
  }

  return {
    root,
    project,
    agent,
    sessions,
    bootIdentity,
    store,
    identityService,
    sessionHistory,
    lifecycle,
    liveTabs,
    hooks,
    holdStoreLock,
  };
}

test("unit: R1-1 validateUndoReopen during disk verification and createTab async prep rejects superseded Undo before Pi launch", async (t) => {
  const { project, sessions, bootIdentity, store, identityService, lifecycle, liveTabs, hooks } = await createR1LifecycleHarness(t);
  const fileA = path.join(sessions, "r1-a.jsonl");
  await writeFile(fileA, sessionLines({ id: "sess-r1-a", cwd: project, name: "R1-A" }), "utf8");
  const realA = await realpath(fileA);

  const cur = identityService.getCurrentActivation();
  const targetA = { kind: "saved", path: realA, sessionId: "sess-r1-a" };
  await store.applyActions({
    boot: cur.boot,
    catalogId: cur.catalogId,
    workspaceId: cur.workspaceId,
    activationGeneration: cur.activationGeneration,
    actions: [{ action: "unsettle", target: targetA, expectedRevision: 0 }],
  });
  await store.applyActions({
    boot: cur.boot,
    catalogId: cur.catalogId,
    workspaceId: cur.workspaceId,
    activationGeneration: cur.activationGeneration,
    actions: [{ action: "pin", target: targetA, expectedRevision: 1 }],
  });

  const makeClosedA = async (id) => {
    const tab = { id, createdAt: new Date().toISOString(), cwd: project, sessionFile: realA, sessionId: "sess-r1-a", activity: { completionSerial: 0 } };
    identityService.initTabIdentity(tab, { verifiedSaved: { path: realA, sessionId: "sess-r1-a" } });
    liveTabs.set(tab.id, tab);
    const preStop = await lifecycle.capturePreStopTabContext(tab);
    const desc = { id: tab.id, cwd: project, sessionFile: realA, title: "R1-A", titleSource: "auto" };
    lifecycle.registerClosedDescriptor(desc, {
      savedAtClose: true,
      verifiedSaved: { kind: "saved", path: realA, sessionId: "sess-r1-a" },
      preStopIdentity: preStop.identity,
      reason: "close",
    });
    tab.closedLifecycle = {
      tabId: tab.id,
      reason: "close",
      descriptor: desc,
      savedAtClose: true,
      verifiedSaved: { kind: "saved", path: realA, sessionId: "sess-r1-a" },
      closedSessionPath: realA,
      preStopIdentity: preStop.identity,
      mark: { boot: bootIdentity, serial: 0, at: null },
    };
    liveTabs.delete(tab.id);
    identityService.clearTab(tab);
    const settled = await lifecycle.settleClosedTabs([tab], { reason: "close" });
    assert.equal(settled.ok, true);
    const postCloseRev = store.getSnapshot({ hiddenPathKeys: new Set() }).records.find((r) => r.sessionId === "sess-r1-a").revision;
    return { tab, desc, postCloseRev };
  };

  // 1a: Concurrent edit arrives during the 2nd validateTarget call (inside openSessionOnce reservation).
  const first = await makeClosedA("t-r1-a1");
  let validateCalls = 0;
  hooks.onValidateTarget = async () => {
    validateCalls += 1;
    if (validateCalls === 2) {
      const nowCtx = identityService.getCurrentActivation();
      await store.applyActions({
        boot: nowCtx.boot,
        catalogId: nowCtx.catalogId,
        workspaceId: nowCtx.workspaceId,
        activationGeneration: nowCtx.activationGeneration,
        actions: [{ action: "pin", target: targetA, expectedRevision: first.postCloseRev }],
      });
    }
  };
  await assert.rejects(
    lifecycle.reopenClosedTab({ descriptor: first.desc, body: { id: first.tab.id } }),
    (err) => err?.statusCode === 409 && err?.code === "UNDO_SUPERSEDED",
  );
  hooks.onValidateTarget = null;
  assert.equal(hooks.spawnCount, 0, "R1-1a: edit during disk verification must reject BEFORE launching Pi");

  // 1b: Concurrent edit arrives during createTab async preparation -> beforeLaunch aborts BEFORE spawn!
  const second = await makeClosedA("t-r1-a2");
  hooks.onCreatePrep = async () => {
    const nowCtx = identityService.getCurrentActivation();
    await store.applyActions({
      boot: nowCtx.boot,
      catalogId: nowCtx.catalogId,
      workspaceId: nowCtx.workspaceId,
      activationGeneration: nowCtx.activationGeneration,
      actions: [{ action: "unsettle", target: targetA, expectedRevision: second.postCloseRev }],
    });
  };
  await assert.rejects(
    lifecycle.reopenClosedTab({ descriptor: second.desc, body: { id: second.tab.id } }),
    (err) => err?.statusCode === 409 && err?.code === "UNDO_SUPERSEDED",
  );
  assert.equal(hooks.spawnCount, 0, "R1-1b: edit during createTab async prep must abort via beforeLaunch BEFORE spawn");

  // 1c: Post-launch conflict handling still discards if edit arrives AFTER spawn.
  const third = await makeClosedA("t-r1-a3");
  hooks.onPostSpawn = async () => {
    const nowCtx = identityService.getCurrentActivation();
    await store.applyActions({
      boot: nowCtx.boot,
      catalogId: nowCtx.catalogId,
      workspaceId: nowCtx.workspaceId,
      activationGeneration: nowCtx.activationGeneration,
      actions: [{ action: "pin", target: targetA, expectedRevision: third.postCloseRev }],
    });
  };
  await assert.rejects(
    lifecycle.reopenClosedTab({ descriptor: third.desc, body: { id: third.tab.id } }),
    (err) => err?.statusCode === 409 && err?.code === "UNDO_SUPERSEDED",
  );
  assert.equal(hooks.spawnCount, 1);
  assert.equal(hooks.discardedIds.length, 1);
});

test("unit: R1-2 retryMetadata checks preserved saved/transient/promotion revisions and guards retries after successful Undo", async (t) => {
  const { project, sessions, bootIdentity, store, identityService, lifecycle, liveTabs, holdStoreLock } = await createR1LifecycleHarness(t);
  const fileB = path.join(sessions, "r1-b.jsonl");
  const fileC = path.join(sessions, "r1-c.jsonl");
  const fileP = path.join(sessions, "r1-promo.jsonl");
  await writeFile(fileB, sessionLines({ id: "sess-r1-b", cwd: project, name: "R1-B" }), "utf8");
  await writeFile(fileC, sessionLines({ id: "sess-r1-c", cwd: project, name: "R1-C" }), "utf8");
  await writeFile(fileP, sessionLines({ id: "sess-r1-p", cwd: project, name: "R1-P" }), "utf8");
  const [realB, realC, realP] = await Promise.all([realpath(fileB), realpath(fileC), realpath(fileP)]);

  const cur = identityService.getCurrentActivation();

  // 2a: Exact Sol scenario — Saved top+pin1 rev2 -> failed Close -> remote Unpin (rev3) + Pin (pin2 rev4) -> retry MUST conflict!
  const targetB = { kind: "saved", path: realB, sessionId: "sess-r1-b" };
  await store.applyActions({
    boot: cur.boot, catalogId: cur.catalogId, workspaceId: cur.workspaceId, activationGeneration: cur.activationGeneration,
    actions: [{ action: "unsettle", target: targetB, expectedRevision: 0 }],
  });
  await store.applyActions({
    boot: cur.boot, catalogId: cur.catalogId, workspaceId: cur.workspaceId, activationGeneration: cur.activationGeneration,
    actions: [{ action: "pin", target: targetB, expectedRevision: 1 }],
  });
  const tabB = { id: "t-r1-b", createdAt: new Date().toISOString(), cwd: project, sessionFile: realB, sessionId: "sess-r1-b", activity: { completionSerial: 0 } };
  identityService.initTabIdentity(tabB, { verifiedSaved: { path: realB, sessionId: "sess-r1-b" } });
  liveTabs.set(tabB.id, tabB);
  const preStopB = await lifecycle.capturePreStopTabContext(tabB);
  const descB = { id: tabB.id, cwd: project, sessionFile: realB, title: "R1-B", titleSource: "auto" };
  lifecycle.registerClosedDescriptor(descB, {
    savedAtClose: true,
    verifiedSaved: { kind: "saved", path: realB, sessionId: "sess-r1-b" },
    preStopIdentity: preStopB.identity,
    reason: "close",
  });
  tabB.closedLifecycle = {
    tabId: tabB.id, reason: "close", descriptor: descB, savedAtClose: true,
    verifiedSaved: { kind: "saved", path: realB, sessionId: "sess-r1-b" }, closedSessionPath: realB,
    preStopIdentity: preStopB.identity, mark: { boot: bootIdentity, serial: 0, at: null },
  };
  liveTabs.delete(tabB.id);
  identityService.clearTab(tabB);

  const releaseB = await holdStoreLock();
  const failedB = await lifecycle.settleClosedTabs([tabB], { reason: "close" });
  releaseB();
  assert.equal(failedB.ok, false);
  assert.equal(failedB.error.code, "LOCK_TIMEOUT");

  await store.applyActions({
    boot: cur.boot, catalogId: cur.catalogId, workspaceId: cur.workspaceId, activationGeneration: cur.activationGeneration,
    actions: [{ action: "unpin", target: targetB, expectedRevision: 2 }],
  });
  const repinB = await store.applyActions({
    boot: cur.boot, catalogId: cur.catalogId, workspaceId: cur.workspaceId, activationGeneration: cur.activationGeneration,
    actions: [{ action: "pin", target: targetB, expectedRevision: 3 }],
  });
  assert.equal(repinB.results[0].record.pinOrder, 2);
  assert.equal(repinB.results[0].record.revision, 4);

  await assert.rejects(
    lifecycle.retryMetadata(failedB.error.retryId, { allowedKinds: ["close_settlement"] }),
    (err) => err?.statusCode === 409 && err?.code === "REVISION_CONFLICT",
  );
  const recB = store.getSnapshot({ hiddenPathKeys: new Set() }).records.find((r) => r.sessionId === "sess-r1-b");
  assert.equal(recB.place, "top");
  assert.equal(recB.pinOrder, 2);
  assert.equal(recB.revision, 4);

  // 2b: Promotion close failure -> remote edit on newly saved target -> retry MUST conflict without overwriting or dropping transient!
  const tabP = { id: "t-r1-p", createdAt: new Date().toISOString(), cwd: project, sessionFile: realP, sessionId: "sess-r1-p", activity: { completionSerial: 0 } };
  identityService.initTabIdentity(tabP);
  liveTabs.set(tabP.id, tabP);
  await identityService.recordNewLiveTab(tabP);
  await store.applyActions({
    boot: cur.boot, catalogId: cur.catalogId, workspaceId: cur.workspaceId, activationGeneration: cur.activationGeneration,
    actions: [{ action: "pin", target: identityService.targetForTab(tabP), expectedRevision: 1 }],
  });
  const preStopP = await lifecycle.capturePreStopTabContext(tabP);
  const descP = { id: tabP.id, cwd: project, sessionFile: realP, title: "R1-P", titleSource: "auto" };
  lifecycle.registerClosedDescriptor(descP, {
    savedAtClose: true,
    verifiedSaved: { kind: "saved", path: realP, sessionId: "sess-r1-p" },
    preStopIdentity: preStopP.identity,
    reason: "close",
  });
  tabP.closedLifecycle = {
    tabId: tabP.id, reason: "close", descriptor: descP, savedAtClose: true,
    verifiedSaved: { kind: "saved", path: realP, sessionId: "sess-r1-p" }, closedSessionPath: realP,
    preStopIdentity: preStopP.identity, mark: { boot: bootIdentity, serial: 0, at: null },
  };
  liveTabs.delete(tabP.id);
  identityService.clearTab(tabP);

  const releaseP = await holdStoreLock();
  const failedP = await lifecycle.settleClosedTabs([tabP], { reason: "close" });
  releaseP();
  assert.equal(failedP.ok, false);

  await store.applyActions({
    boot: cur.boot, catalogId: cur.catalogId, workspaceId: cur.workspaceId, activationGeneration: cur.activationGeneration,
    actions: [{ action: "pin", target: { kind: "saved", path: realP, sessionId: "sess-r1-p" }, expectedRevision: 0 }],
  });
  await assert.rejects(
    lifecycle.retryMetadata(failedP.error.retryId, { allowedKinds: ["close_settlement"] }),
    (err) => err?.statusCode === 409 && err?.code === "REVISION_CONFLICT",
  );
  const recPSaved = store.getSnapshot({ hiddenPathKeys: new Set() }).records.find((r) => r.kind === "saved" && r.sessionId === "sess-r1-p");
  assert.equal(recPSaved.revision, 1);
  assert.ok(recPSaved.pinOrder > 0);
  assert.ok(
    store.getSnapshot({ hiddenPathKeys: new Set() }).records.find((r) => r.kind === "transient" && r.token === preStopP.identity.transient.token),
    "promotion conflict must not drop transient record",
  );

  // 2c: Guard retries after successful Undo (saved AND unsaved) even when store revision did not change!
  const targetC = { kind: "saved", path: realC, sessionId: "sess-r1-c" };
  await store.applyActions({
    boot: cur.boot, catalogId: cur.catalogId, workspaceId: cur.workspaceId, activationGeneration: cur.activationGeneration,
    actions: [{ action: "unsettle", target: targetC, expectedRevision: 0 }],
  });
  await store.applyActions({
    boot: cur.boot, catalogId: cur.catalogId, workspaceId: cur.workspaceId, activationGeneration: cur.activationGeneration,
    actions: [{ action: "pin", target: targetC, expectedRevision: 1 }],
  });
  const tabC = { id: "t-r1-c", createdAt: new Date().toISOString(), cwd: project, sessionFile: realC, sessionId: "sess-r1-c", activity: { completionSerial: 0 } };
  identityService.initTabIdentity(tabC, { verifiedSaved: { path: realC, sessionId: "sess-r1-c" } });
  liveTabs.set(tabC.id, tabC);
  const preStopC = await lifecycle.capturePreStopTabContext(tabC);
  const descC = { id: tabC.id, cwd: project, sessionFile: realC, title: "R1-C", titleSource: "auto" };
  lifecycle.registerClosedDescriptor(descC, {
    savedAtClose: true,
    verifiedSaved: { kind: "saved", path: realC, sessionId: "sess-r1-c" },
    preStopIdentity: preStopC.identity,
    reason: "close",
  });
  tabC.closedLifecycle = {
    tabId: tabC.id, reason: "close", descriptor: descC, savedAtClose: true,
    verifiedSaved: { kind: "saved", path: realC, sessionId: "sess-r1-c" }, closedSessionPath: realC,
    preStopIdentity: preStopC.identity, mark: { boot: bootIdentity, serial: 0, at: null },
  };
  liveTabs.delete(tabC.id);
  identityService.clearTab(tabC);

  const releaseC = await holdStoreLock();
  const failedC = await lifecycle.settleClosedTabs([tabC], { reason: "close" });
  releaseC();
  assert.equal(failedC.ok, false);

  const reopenedC = await lifecycle.reopenClosedTab({ descriptor: descC, body: { id: tabC.id } });
  assert.equal(reopenedC.tab.sessionId, "sess-r1-c");
  await assert.rejects(
    lifecycle.retryMetadata(failedC.error.retryId, { allowedKinds: ["close_settlement"] }),
    (err) => err?.statusCode === 409 && err?.code === "REVISION_CONFLICT",
  );
  const recC = store.getSnapshot({ hiddenPathKeys: new Set() }).records.find((r) => r.sessionId === "sess-r1-c");
  assert.equal(recC.place, "top");
  assert.ok(recC.pinOrder > 0);
  liveTabs.delete(reopenedC.tab.id);
  identityService.clearTab(reopenedC.tab);

  // Unsaved transient failed close -> Undo succeeds -> retryMetadata MUST reject without deleting transient!
  const tabU = { id: "t-r1-u-retry", createdAt: new Date().toISOString(), cwd: project, sessionFile: undefined, sessionId: null, activity: { completionSerial: 0 } };
  identityService.initTabIdentity(tabU);
  liveTabs.set(tabU.id, tabU);
  await identityService.recordNewLiveTab(tabU);
  const preStopU = await lifecycle.capturePreStopTabContext(tabU);
  const descU = { id: tabU.id, cwd: project, sessionFile: undefined, title: "Unsaved", titleSource: "default" };
  lifecycle.registerClosedDescriptor(descU, {
    savedAtClose: false,
    verifiedSaved: null,
    preStopIdentity: preStopU.identity,
    reason: "close",
  });
  tabU.closedLifecycle = {
    tabId: tabU.id, reason: "close", descriptor: descU, savedAtClose: false,
    verifiedSaved: null, closedSessionPath: null,
    preStopIdentity: preStopU.identity, mark: { boot: bootIdentity, serial: 0, at: null },
  };
  liveTabs.delete(tabU.id);
  identityService.clearTab(tabU);

  const releaseU = await holdStoreLock();
  const failedU = await lifecycle.settleClosedTabs([tabU], { reason: "close" });
  releaseU();
  assert.equal(failedU.ok, false);
  const reopenedU = await lifecycle.reopenClosedTab({ descriptor: descU, body: { id: tabU.id } });
  assert.ok(reopenedU.tab);
  await assert.rejects(
    lifecycle.retryMetadata(failedU.error.retryId, { allowedKinds: ["close_settlement"] }),
    (err) => err?.statusCode === 409 && err?.code === "REVISION_CONFLICT",
  );
});

test("unit: R1-3 fallback reopen after metadata failure normalizes canonical saved identity and still rejects replacement", async (t) => {
  const { project, sessions, identityService, lifecycle, liveTabs, hooks } = await createR1LifecycleHarness(t);
  const fileD = path.join(sessions, "r1-d.jsonl");
  const fileE = path.join(sessions, "r1-e.jsonl");
  await writeFile(fileD, sessionLines({ id: "sess-r1-d", cwd: project, name: "R1-D" }), "utf8");
  await writeFile(fileE, sessionLines({ id: "sess-r1-e", cwd: project, name: "R1-E" }), "utf8");
  const [realD, realE] = await Promise.all([realpath(fileD), realpath(fileE)]);

  // Unchanged valid file E with verifiedSaved containing only {kind, path, sessionId} (no pathKey) must reopen!
  const tabE = { id: "t-r1-e", createdAt: new Date().toISOString(), cwd: project, sessionFile: realE, sessionId: "sess-r1-e", activity: { completionSerial: 0 } };
  identityService.initTabIdentity(tabE, { verifiedSaved: { path: realE, sessionId: "sess-r1-e" } });
  liveTabs.set(tabE.id, tabE);
  const preStopE = await lifecycle.capturePreStopTabContext(tabE);
  const descE = { id: tabE.id, cwd: project, sessionFile: realE, title: "R1-E", titleSource: "auto" };
  lifecycle.registerClosedDescriptor(descE, {
    savedAtClose: true,
    verifiedSaved: { kind: "saved", path: realE, sessionId: "sess-r1-e" },
    preStopIdentity: preStopE.identity,
    reason: "close",
  });
  liveTabs.delete(tabE.id);
  identityService.clearTab(tabE);

  const reopenedE = await lifecycle.reopenClosedTab({ descriptor: descE, body: { id: tabE.id } });
  assert.equal(reopenedE.tab.sessionId, "sess-r1-e");
  assert.equal(hooks.spawnCount, 1);

  // Replaced file D must still be rejected with 409 IDENTITY_MISMATCH without launching Pi.
  const tabD = { id: "t-r1-d", createdAt: new Date().toISOString(), cwd: project, sessionFile: realD, sessionId: "sess-r1-d", activity: { completionSerial: 0 } };
  identityService.initTabIdentity(tabD, { verifiedSaved: { path: realD, sessionId: "sess-r1-d" } });
  liveTabs.set(tabD.id, tabD);
  const preStopD = await lifecycle.capturePreStopTabContext(tabD);
  const descD = { id: tabD.id, cwd: project, sessionFile: realD, title: "R1-D", titleSource: "auto" };
  lifecycle.registerClosedDescriptor(descD, {
    savedAtClose: true,
    verifiedSaved: { kind: "saved", path: realD, sessionId: "sess-r1-d" },
    preStopIdentity: preStopD.identity,
    reason: "close",
  });
  liveTabs.delete(tabD.id);
  identityService.clearTab(tabD);

  await writeFile(realD, sessionLines({ id: "sess-r1-d-replaced", cwd: project, name: "Replaced D" }), "utf8");
  await assert.rejects(
    lifecycle.reopenClosedTab({ descriptor: descD, body: { id: tabD.id } }),
    (err) => err?.statusCode === 409 && err?.code === "IDENTITY_MISMATCH",
  );
  assert.equal(hooks.spawnCount, 1, "R1-3: replaced file must NOT launch Pi");
});

test("unit: R1-4 fallback reopen without ticket or client context requires same server activation (A->B and A->B->A) and preserves legacy/OMP", async (t) => {
  const { project, store, identityService, lifecycle, liveTabs, hooks } = await createR1LifecycleHarness(t);

  const tabU = { id: "t-r1-unsaved", createdAt: new Date().toISOString(), cwd: project, sessionFile: undefined, sessionId: null, activity: { completionSerial: 0 } };
  identityService.initTabIdentity(tabU);
  liveTabs.set(tabU.id, tabU);
  const preStopU = await lifecycle.capturePreStopTabContext(tabU);
  const descU = { id: tabU.id, cwd: project, sessionFile: undefined, title: "Unsaved A", titleSource: "default" };
  lifecycle.registerClosedDescriptor(descU, {
    savedAtClose: false,
    verifiedSaved: null,
    preStopIdentity: preStopU.identity,
    reason: "close",
  });
  liveTabs.delete(tabU.id);
  identityService.clearTab(tabU);

  // Switch A -> B.
  const wsAId = store.getStatus().workspaceId;
  const savedA = await store.saveNamedWorkspace({ name: "R1-WS-A", openMembers: [], hasLocalDraftsHint: true });
  const stageB = await store.stageWorkspaceSwitch({ targetKind: "new_workspace" });
  await store.commitWorkspaceSwitch(stageB.switchId);
  assert.notEqual(store.getStatus().workspaceId, wsAId);

  // No optional client context fields sent -> MUST still reject in B before launch!
  await assert.rejects(
    lifecycle.reopenClosedTab({ descriptor: descU, body: { id: tabU.id } }),
    (err) => err?.statusCode === 409 && err?.code === "STALE_ACTIVATION",
  );
  assert.equal(hooks.spawnCount, 0, "R1-4: unsaved Close A -> switch B -> Undo must reject before launch");

  // Switch B -> A (same workspaceId, bumped activationGeneration!).
  const stageBackA = await store.stageWorkspaceSwitch({ targetKind: "named", targetId: savedA.workspace.id });
  await store.commitWorkspaceSwitch(stageBackA.switchId);
  assert.equal(store.getStatus().workspaceId, wsAId);

  await assert.rejects(
    lifecycle.reopenClosedTab({ descriptor: descU, body: { id: tabU.id } }),
    (err) => err?.statusCode === 409 && err?.code === "STALE_ACTIVATION",
  );
  assert.equal(hooks.spawnCount, 0, "R1-4: unsaved Close A -> B -> A -> Undo must reject before launch");

  // True legacy/OMP (sidebarOrganization: null) remains unaffected.
  let legacySpawns = 0;
  const legacyLifecycle = createSidebarLifecycleService({
    sidebarOrganization: null,
    sessionHistory: null,
    bootIdentity: "boot-legacy",
    createTab: async (opts) => {
      legacySpawns += 1;
      return { id: `legacy-${legacySpawns}`, cwd: opts.cwd };
    },
  });
  const descLegacy = { id: "legacy-closed", cwd: project, title: "Legacy", titleSource: "default" };
  legacyLifecycle.registerClosedDescriptor(descLegacy, { savedAtClose: false, reason: "close" });
  const legacyReopen = await legacyLifecycle.reopenClosedTab({ descriptor: descLegacy, body: { id: descLegacy.id } });
  assert.equal(legacySpawns, 1);
  assert.equal(legacyReopen.tab.id, "legacy-1");
});

test("unit: shutdown reserves promotion and cache budget when child stop delays and drains in-flight launches", async (t) => {
  const { project, agent, sessions, store, identityService, lifecycle, liveTabs } = await createR1LifecycleHarness(t);

  const delayedFile = path.join(sessions, "shutdown-budget.jsonl");
  const tab = {
    id: "t-shut-budget",
    createdAt: new Date().toISOString(),
    cwd: project,
    sessionFile: delayedFile,
    sessionId: "sess-shut-budget",
    rpc: { isRunning: () => true },
    activity: { completionSerial: 0 },
  };
  identityService.initTabIdentity(tab);
  liveTabs.set(tab.id, tab);
  await identityService.recordNewLiveTab(tab);
  const cur = identityService.getCurrentActivation();
  await store.applyActions({
    boot: cur.boot,
    catalogId: cur.catalogId,
    workspaceId: cur.workspaceId,
    activationGeneration: cur.activationGeneration,
    actions: [{ action: "pin", target: identityService.targetForTab(tab), expectedRevision: 1 }],
  });

  let launchDrained = false;
  const shutCtrl = lifecycle.beginShutdownSequence({
    hardDeadlineMs: 1_200,
    postStopReserveMs: 450,
  });
  await shutCtrl.beforeChildStop({
    drainInFlightLaunches: async () => {
      await delay(30);
      launchDrained = true;
    },
  });
  assert.equal(launchDrained, true, "beforeChildStop must drain in-flight launches within budget");

  // Simulate a delayed/hung child stop that stalls far past the whole shutdown deadline
  // while another child already flushed its session file during stop.
  const stopOutcome = await shutCtrl.runChildStop(async () => {
    await delay(40);
    await writeFile(delayedFile, sessionLines({ id: "sess-shut-budget", cwd: project, name: "Budget Flush" }), "utf8");
    await delay(5_000);
  });
  assert.equal(stopOutcome.timedOut, true, "delayed stop must be bounded by childStopBudgetMs");
  assert.ok(shutCtrl.remainingMs() >= 250, `expected reserved post-stop budget, got ${shutCtrl.remainingMs()}ms`);

  const after = await shutCtrl.afterChildStop();
  assert.equal(after.promotedCount, 1, "delayed stop must NOT starve exit-flushed promotion");
  assert.equal(after.cacheFlushed, true, "delayed stop must NOT starve history cache flush");

  const reopenedStore = createSidebarOrganizationStore({
    agentDir: agent,
    profileDir: agent,
    sessionRoot: sessions,
    customDir: true,
    agent: "pi",
    bootIdentity: "boot-r1-verify",
  });
  await reopenedStore.open();
  const promoted = reopenedStore.getSnapshot({ hiddenPathKeys: new Set() }).records.find(
    (r) => r.kind === "saved" && r.sessionId === "sess-shut-budget",
  );
  assert.ok(promoted, "promoted record must be durable on disk");
  assert.equal(promoted.place, "top");
  assert.ok(promoted.pinOrder > 0);
});

test("process: SIGINT bounded stop terminates stubborn child, promotes exit-flushed tab, and leaves zero orphaned concurrent launches", { timeout: 60_000 }, async (t) => {
  if (isWindows) return;
  const root = await makeScratchDir("webui-lifecycle-shut-budget-");
  const piBin = await writeLifecycleFakePi(root);
  const stubbornCwd = path.join(root, "stubborn-project");
  const stubbornPidFile = path.join(root, "stubborn.pid");
  const spawnLogFile = path.join(root, "spawns.log");
  await mkdir(stubbornCwd, { recursive: true });

  const port = await freePort();
  const srv = await spawnLoopbackWebui({
    root,
    port,
    piBin,
    supervised: false,
    extraEnv: {
      PI_WEBUI_SHUTDOWN_DEADLINE_MS: "2500",
      FAKE_LIFECYCLE_FLUSH_ON_EXIT: "1",
      FAKE_LIFECYCLE_SESSION_PREFIX: "budget-flush",
      FAKE_LIFECYCLE_STUBBORN_CWD: stubbornCwd,
      FAKE_LIFECYCLE_STUBBORN_PID_FILE: stubbornPidFile,
      FAKE_LIFECYCLE_SPAWN_LOG: spawnLogFile,
    },
  });
  t.after(async () => {
    await srv.stop("SIGINT").catch(() => {});
    // Ensure any lingering test PID is cleaned up if assertions failed.
    const rawLog = await readFile(spawnLogFile, "utf8").catch(() => "");
    for (const line of rawLog.split("\n")) {
      const pid = Number.parseInt(line.split("\t")[0], 10);
      if (Number.isInteger(pid) && pid > 1) {
        try { process.kill(pid, "SIGKILL"); } catch {}
      }
    }
    await rm(root, { recursive: true, force: true }).catch(() => {});
  });

  // Tab 1: normal pinned blank tab that flushes its first save on exit.
  const createdNormal = await srv.jsonFetch("/api/tabs", { method: "POST", body: { cwd: srv.project } });
  assert.equal(createdNormal.status, 201);
  const normalTab = createdNormal.json.data.tab;
  const org = (await srv.jsonFetch("/api/session-organization")).json.data;
  const normalRec = org.records.find((r) => r.kind === "transient" && r.token === normalTab.organizationTarget.token);
  const pinRes = await srv.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: org.boot,
      catalogId: org.catalogId,
      workspaceId: org.workspaceId,
      activationGeneration: org.activationGeneration,
      actions: [{ action: "pin", target: normalTab.organizationTarget, expectedRevision: normalRec.revision }],
    },
  });
  assert.equal(pinRes.status, 200);

  // Tab 2: stubborn child that ignores SIGTERM (requires bounded grace -> SIGKILL).
  const createdStubborn = await srv.jsonFetch("/api/tabs", { method: "POST", body: { cwd: stubbornCwd } });
  assert.equal(createdStubborn.status, 201);
  const stubbornPid = Number.parseInt((await readFile(stubbornPidFile, "utf8")).trim(), 10);
  assert.ok(Number.isInteger(stubbornPid) && stubbornPid > 1);
  assert.equal(supervisorPidIsAlive(stubbornPid), true, "stubborn child should be running before SIGINT");

  // Trigger a concurrent tab launch right alongside SIGINT to verify pre-spawn guard & drain.
  const racingCreate = srv.jsonFetch("/api/tabs", {
    method: "POST",
    body: { cwd: srv.project },
    timeoutMs: 5_000,
  }).catch((error) => ({ error }));

  const exitInfo = await srv.stop("SIGINT", 5_000);
  const raceResult = await racingCreate;
  assert.equal(exitInfo.code, 0, `expected clean exit 0 on SIGINT within budget, got ${JSON.stringify(exitInfo)}\n${srv.getLogs()}`);
  if (!raceResult.error) {
    assert.ok(
      raceResult.status === 503 || raceResult.status === 201,
      `racing POST /api/tabs must either fail cleanly with 503 or complete before stop; got ${raceResult.status}`,
    );
  }

  // Verify stubborn child AND every spawned Pi child is dead after SIGINT (zero orphans).
  for (let i = 0; i < 20 && supervisorPidIsAlive(stubbornPid); i += 1) await delay(50);
  assert.equal(supervisorPidIsAlive(stubbornPid), false, "SIGINT must terminate stubborn child via bounded SIGKILL");
  const rawLog = await readFile(spawnLogFile, "utf8");
  const spawnedPids = rawLog
    .split("\n")
    .map((line) => Number.parseInt(line.split("\t")[0], 10))
    .filter((pid) => Number.isInteger(pid) && pid > 1);
  for (const pid of spawnedPids) {
    for (let i = 0; i < 10 && supervisorPidIsAlive(pid); i += 1) await delay(50);
    assert.equal(supervisorPidIsAlive(pid), false, `spawned child PID ${pid} must not survive SIGINT`);
  }

  // Verify Tab 1's exit-flushed session WAS promoted & persisted despite stubborn Tab 2!
  const verifyStore = createSidebarOrganizationStore({
    agentDir: srv.agent,
    profileDir: srv.agent,
    sessionRoot: srv.sessions,
    customDir: true,
    agent: "pi",
    bootIdentity: "boot-post-budget-verify",
  });
  await verifyStore.open();
  const promoted = verifyStore.getSnapshot({ hiddenPathKeys: new Set() }).records.find(
    (r) => r.kind === "saved" && r.sessionId === normalTab.sessionId,
  );
  assert.ok(promoted, "exit-flushed tab must be promoted even when another child delays stop");
  assert.equal(promoted.place, "top");
  assert.ok(promoted.pinOrder > 0);
});

test("unit: R2 retryMetadata and fallback Undo enforce descriptor-specific mutual exclusion and preserve persisted state", async (t) => {
  let pendingRenamePause = null;
  let pendingRenameFailure = null;
  const fsOps = {
    lstat,
    mkdir,
    open,
    readFile,
    readdir,
    rm,
    rmdir,
    stat,
    async rename(src, dst) {
      const resolvedDst = path.resolve(dst);
      if (pendingRenameFailure && resolvedDst === pendingRenameFailure.target) {
        const err = pendingRenameFailure.error;
        pendingRenameFailure = null;
        throw err;
      }
      if (pendingRenamePause && resolvedDst === pendingRenamePause.target) {
        const pause = pendingRenamePause;
        pendingRenamePause = null;
        pause.markPaused();
        await pause.releasePromise;
      }
      return rename(src, dst);
    },
  };

  function armPauseStoreRename(targetPath) {
    let markPaused;
    let release;
    const paused = new Promise((resolve) => { markPaused = resolve; });
    const releasePromise = new Promise((resolve) => { release = resolve; });
    pendingRenamePause = { target: path.resolve(targetPath), markPaused, releasePromise };
    return { paused, release };
  }

  function armFailNextStoreRename(targetPath, error) {
    pendingRenameFailure = { target: path.resolve(targetPath), error };
  }

  const { project, agent, sessions, bootIdentity, store, identityService, lifecycle, liveTabs, hooks, holdStoreLock } = await createR1LifecycleHarness(t, { fsOps });

  async function readPersistedRecord(sessionId) {
    const fresh = createSidebarOrganizationStore({
      agentDir: agent,
      profileDir: agent,
      sessionRoot: sessions,
      customDir: true,
      agent: "pi",
      bootIdentity: `boot-r2-verify-${Date.now()}`,
    });
    await fresh.open();
    return fresh.getSnapshot({ hiddenPathKeys: new Set() }).records.find(
      (r) => r.kind === "saved" && r.sessionId === sessionId,
    ) || null;
  }

  async function makeFailedCloseSavedThread({ filename, sessionId, name, tabId }) {
    const file = path.join(sessions, filename);
    await writeFile(file, sessionLines({ id: sessionId, cwd: project, name }), "utf8");
    const real = await realpath(file);
    const cur = identityService.getCurrentActivation();
    const target = { kind: "saved", path: real, sessionId };
    await store.applyActions({
      boot: cur.boot,
      catalogId: cur.catalogId,
      workspaceId: cur.workspaceId,
      activationGeneration: cur.activationGeneration,
      actions: [{ action: "unsettle", target, expectedRevision: 0 }],
    });
    const pinRes = await store.applyActions({
      boot: cur.boot,
      catalogId: cur.catalogId,
      workspaceId: cur.workspaceId,
      activationGeneration: cur.activationGeneration,
      actions: [{ action: "pin", target, expectedRevision: 1 }],
    });
    assert.equal(pinRes.results[0].record.revision, 2);
    assert.equal(pinRes.results[0].record.place, "top");
    const pinOrder = pinRes.results[0].record.pinOrder;
    assert.ok(pinOrder > 0);

    const tab = {
      id: tabId,
      createdAt: new Date().toISOString(),
      cwd: project,
      sessionFile: real,
      sessionId,
      activity: { completionSerial: 0 },
    };
    identityService.initTabIdentity(tab, { verifiedSaved: { path: real, sessionId } });
    liveTabs.set(tab.id, tab);
    const preStop = await lifecycle.capturePreStopTabContext(tab);
    const desc = { id: tab.id, cwd: project, sessionFile: real, title: name, titleSource: "auto" };
    lifecycle.registerClosedDescriptor(desc, {
      savedAtClose: true,
      verifiedSaved: { kind: "saved", path: real, sessionId },
      preStopIdentity: preStop.identity,
      reason: "close",
    });
    tab.closedLifecycle = {
      tabId: tab.id,
      reason: "close",
      descriptor: desc,
      savedAtClose: true,
      verifiedSaved: { kind: "saved", path: real, sessionId },
      closedSessionPath: real,
      preStopIdentity: preStop.identity,
      mark: { boot: bootIdentity, serial: 0, at: null },
    };
    liveTabs.delete(tab.id);
    identityService.clearTab(tab);

    const releaseLock = await holdStoreLock();
    const failed = await lifecycle.settleClosedTabs([tab], { reason: "close" });
    releaseLock();
    assert.equal(failed.ok, false);
    assert.equal(failed.error.code, "LOCK_TIMEOUT");
    assert.ok(failed.error.retryId);
    assert.equal(lifecycle.getClosedDescriptorState(desc).undoTicket, null);
    return { real, tab, desc, pinOrder, retryId: failed.error.retryId };
  }

  // 1. Exact Sol R1-2 overlap repro:
  //    Saved pinned Top at rev2 -> failed Close metadata -> retryMetadata paused
  //    at final atomic rename (after locked verifyRetryTarget guard) -> overlapping
  //    fallback Undo MUST reject with 409 before choosing fallback, unrelated thread
  //    must NOT be blocked, and subsequent Undo after release MUST use installed
  //    ticket to restore pin and Top placement on disk.
  const threadA = await makeFailedCloseSavedThread({
    filename: "r2-a.jsonl",
    sessionId: "sess-r2-a",
    name: "R2-A",
    tabId: "t-r2-a",
  });
  const threadOther = await makeFailedCloseSavedThread({
    filename: "r2-other.jsonl",
    sessionId: "sess-r2-other",
    name: "R2-Other",
    tabId: "t-r2-other",
  });

  const pauseA = armPauseStoreRename(store.storageFile);
  const retryPromiseA = lifecycle.retryMetadata(threadA.retryId, { allowedKinds: ["close_settlement"] });
  t.after(async () => {
    pauseA.release();
    await retryPromiseA.catch(() => {});
  });
  await pauseA.paused;

  // Overlapping duplicate retryMetadata rejects with 409 without clearing the first retry's lock.
  await assert.rejects(
    lifecycle.retryMetadata(threadA.retryId, { allowedKinds: ["close_settlement"] }),
    (err) => err?.statusCode === 409
      && err?.code === "METADATA_RETRY_IN_PROGRESS"
      && err?.sessionActionData?.organizationMetadataError?.retryable === true,
  );

  let removedA = false;
  await assert.rejects(
    lifecycle.reopenClosedTab({
      descriptor: threadA.desc,
      body: { id: threadA.tab.id },
      removeDescriptor: () => { removedA = true; },
    }),
    (err) => err?.statusCode === 409 && err?.code === "METADATA_RETRY_IN_PROGRESS",
  );
  assert.equal(hooks.spawnCount, 0, "overlapping Undo during retryMetadata must not spawn Pi");
  assert.equal(removedA, false, "rejected Undo must keep descriptor intact");
  assert.equal(lifecycle.getClosedDescriptorState(threadA.desc).reopened, false);

  // Unrelated thread must NOT be blocked while threadA's retryMetadata is paused.
  let removedOther = false;
  const reopenedOther = await lifecycle.reopenClosedTab({
    descriptor: threadOther.desc,
    body: { id: threadOther.tab.id },
    removeDescriptor: () => { removedOther = true; },
  });
  assert.equal(reopenedOther.tab.sessionId, "sess-r2-other");
  assert.equal(removedOther, true);
  assert.equal(hooks.spawnCount, 1);
  liveTabs.delete(reopenedOther.tab.id);
  identityService.clearTab(reopenedOther.tab);

  // Release paused rename -> retryMetadata finishes and installs Undo ticket.
  pauseA.release();
  const retryResultA = await retryPromiseA;
  assert.equal(retryResultA.retried, true);
  assert.equal(retryResultA.committed, true);
  assert.ok(lifecycle.getClosedDescriptorState(threadA.desc).undoTicket, "retry must install Undo ticket");
  assert.equal(lifecycle.getClosedDescriptorState(threadA.desc).metadataFailed, false);
  assert.equal(lifecycle.getClosedDescriptorState(threadA.desc).metadataRetryId, null);

  const persistedSettledA = await readPersistedRecord("sess-r2-a");
  assert.equal(persistedSettledA.place, "settled");
  assert.equal(persistedSettledA.pinOrder, null);
  assert.equal(persistedSettledA.revision, 3);

  // Subsequent Undo uses the installed ticket and restores Top + pinOrder on disk!
  const reopenedA = await lifecycle.reopenClosedTab({
    descriptor: threadA.desc,
    body: { id: threadA.tab.id },
    removeDescriptor: () => { removedA = true; },
  });
  assert.equal(removedA, true);
  assert.equal(reopenedA.tab.organizationModeSeen, "undo");
  assert.equal(reopenedA.organizationRecord.place, "top");
  assert.equal(reopenedA.organizationRecord.pinOrder, threadA.pinOrder);
  const persistedRestoredA = await readPersistedRecord("sess-r2-a");
  assert.equal(persistedRestoredA.place, "top");
  assert.equal(persistedRestoredA.pinOrder, threadA.pinOrder);
  liveTabs.delete(reopenedA.tab.id);
  identityService.clearTab(reopenedA.tab);

  // 2. Opposite-order guard preserved: fallback Undo starts first and pauses mid-flight ->
  //    overlapping retryMetadata rejects with 409 REOPEN_IN_PROGRESS (retryable: true)
  //    without mutating store, then Undo succeeds and post-Undo retry rejects with 409 REVISION_CONFLICT.
  const threadOpp = await makeFailedCloseSavedThread({
    filename: "r2-opp.jsonl",
    sessionId: "sess-r2-opp",
    name: "R2-Opp",
    tabId: "t-r2-opp",
  });
  let markValidatePaused;
  let releaseValidate;
  const validatePaused = new Promise((resolve) => { markValidatePaused = resolve; });
  const validateRelease = new Promise((resolve) => { releaseValidate = resolve; });
  t.after(() => releaseValidate());
  hooks.onValidateTarget = async (arg) => {
    if (arg?.sessionId === "sess-r2-opp") {
      hooks.onValidateTarget = null;
      markValidatePaused();
      await validateRelease;
    }
  };
  let removedOpp = false;
  const undoOppPromise = lifecycle.reopenClosedTab({
    descriptor: threadOpp.desc,
    body: { id: threadOpp.tab.id },
    removeDescriptor: () => { removedOpp = true; },
  });
  await validatePaused;

  await assert.rejects(
    lifecycle.retryMetadata(threadOpp.retryId, { allowedKinds: ["close_settlement"] }),
    (err) => err?.statusCode === 409
      && err?.code === "REOPEN_IN_PROGRESS"
      && err?.sessionActionData?.organizationMetadataError?.retryable === true
      && err?.sessionActionData?.organizationMetadataError?.retryId === threadOpp.retryId,
  );
  releaseValidate();
  const reopenedOpp = await undoOppPromise;
  assert.equal(reopenedOpp.tab.sessionId, "sess-r2-opp");
  assert.equal(removedOpp, true);

  await assert.rejects(
    lifecycle.retryMetadata(threadOpp.retryId, { allowedKinds: ["close_settlement"] }),
    (err) => err?.statusCode === 409
      && err?.code === "REVISION_CONFLICT"
      && err?.sessionActionData?.organizationMetadataError?.retryable === false,
  );
  const persistedOpp = await readPersistedRecord("sess-r2-opp");
  assert.equal(persistedOpp.place, "top");
  assert.equal(persistedOpp.pinOrder, threadOpp.pinOrder);
  liveTabs.delete(reopenedOpp.tab.id);
  identityService.clearTab(reopenedOpp.tab);

  // 3. Cleanup on persistence failure: failed retryMetadata clears descriptor lock so
  //    subsequent retryMetadata OR fallback Undo succeeds cleanly.
  const threadFailRetry = await makeFailedCloseSavedThread({
    filename: "r2-fail-retry.jsonl",
    sessionId: "sess-r2-fail-retry",
    name: "R2-FailRetry",
    tabId: "t-r2-fail-retry",
  });
  armFailNextStoreRename(store.storageFile, Object.assign(new Error("simulated rename failure"), { code: "EIO" }));
  await assert.rejects(
    lifecycle.retryMetadata(threadFailRetry.retryId, { allowedKinds: ["close_settlement"] }),
    (err) => err?.statusCode === 503
      && err?.code === "METADATA_PERSIST_FAILED"
      && err?.sessionActionData?.organizationMetadataError?.retryable === true,
  );
  const recoveredRetry = await lifecycle.retryMetadata(threadFailRetry.retryId, { allowedKinds: ["close_settlement"] });
  assert.equal(recoveredRetry.retried, true);
  assert.equal(recoveredRetry.committed, true);
  const reopenedAfterRecovery = await lifecycle.reopenClosedTab({
    descriptor: threadFailRetry.desc,
    body: { id: threadFailRetry.tab.id },
  });
  assert.equal(reopenedAfterRecovery.organizationRecord.place, "top");
  assert.equal(reopenedAfterRecovery.organizationRecord.pinOrder, threadFailRetry.pinOrder);
  const persistedRecovered = await readPersistedRecord("sess-r2-fail-retry");
  assert.equal(persistedRecovered.place, "top");
  assert.equal(persistedRecovered.pinOrder, threadFailRetry.pinOrder);
  liveTabs.delete(reopenedAfterRecovery.tab.id);
  identityService.clearTab(reopenedAfterRecovery.tab);

  const threadFailUndo = await makeFailedCloseSavedThread({
    filename: "r2-fail-undo.jsonl",
    sessionId: "sess-r2-fail-undo",
    name: "R2-FailUndo",
    tabId: "t-r2-fail-undo",
  });
  armFailNextStoreRename(store.storageFile, Object.assign(new Error("simulated rename failure 2"), { code: "EIO" }));
  await assert.rejects(
    lifecycle.retryMetadata(threadFailUndo.retryId, { allowedKinds: ["close_settlement"] }),
    (err) => err?.statusCode === 503 && err?.code === "METADATA_PERSIST_FAILED",
  );
  const reopenedFallbackAfterFail = await lifecycle.reopenClosedTab({
    descriptor: threadFailUndo.desc,
    body: { id: threadFailUndo.tab.id },
  });
  assert.equal(reopenedFallbackAfterFail.tab.sessionId, "sess-r2-fail-undo");
  const persistedFailUndo = await readPersistedRecord("sess-r2-fail-undo");
  assert.equal(persistedFailUndo.place, "top");
  assert.equal(persistedFailUndo.pinOrder, threadFailUndo.pinOrder);
  liveTabs.delete(reopenedFallbackAfterFail.tab.id);
  identityService.clearTab(reopenedFallbackAfterFail.tab);
});

test("unit: concurrent [sidebar, picker, Undo] and [Undo, sidebar, picker] share one launch and preserve strict conflict/prior-open protections", async (t) => {
  const root = await makeScratchDir("webui-lifecycle-undo-resume-race-");
  t.after(() => rm(root, { recursive: true, force: true }).catch(() => {}));

  const project = path.join(root, "project");
  const agent = path.join(root, "agent");
  const sessions = path.join(root, "sessions");
  await mkdir(project, { recursive: true });
  await mkdir(agent, { recursive: true });
  await mkdir(sessions, { recursive: true });

  const reservations = createSessionPathReservations();
  const liveTabs = new Map();
  let spawnCount = 0;
  const discardedIds = [];
  let nextCreateBarrier = null;

  const bootIdentity = "boot-undo-race-1";
  const store = createSidebarOrganizationStore({
    agentDir: agent,
    profileDir: agent,
    sessionRoot: sessions,
    customDir: true,
    agent: "pi",
    bootIdentity,
  });
  await store.open();

  let identityService;
  const createManagedTab = async (opts) => {
    if (nextCreateBarrier) {
      const barrier = nextCreateBarrier;
      nextCreateBarrier = null;
      await barrier(opts);
    }
    if (typeof opts.beforeLaunch === "function") {
      const check = opts.beforeLaunch({ phase: "spawn" });
      if (check && typeof check.then === "function") await check;
    }
    spawnCount += 1;
    const tab = {
      id: `race-tab-${spawnCount}`,
      createdAt: new Date(Date.now() + spawnCount).toISOString(),
      cwd: opts.cwd,
      sessionFile: opts.sessionFile,
      sessionId: opts.verifiedSaved?.sessionId || null,
      activity: { completionSerial: 0 },
      organizationModeSeen: opts.organizationMode,
    };
    identityService.initTabIdentity(tab, { verifiedSaved: opts.verifiedSaved || null, preserveUndecided: false });
    liveTabs.set(tab.id, tab);
    if (opts.organizationMode === "resume") {
      const rec = await identityService.recordResumeTab(tab, { verifiedSaved: opts.verifiedSaved });
      if (rec && rec.ok === false) {
        throw Object.assign(new Error("Resume recording failed"), { statusCode: 409, code: rec.code });
      }
    }
    return tab;
  };

  const sessionHistory = createSessionHistory({
    root: sessions,
    customDir: sessions,
    cacheFile: path.join(agent, "webui", "session-history-cache.v1.json"),
    reservations,
    findOpen: (file) => [...liveTabs.values()].find((tab) => tab.sessionFile === file) || null,
    verifyOpenOwner: (verified) => identityService.inspectLiveOwnerForResume(verified),
    resume: (entry, { verifiedSaved, beforeLaunch }) => createManagedTab({
      cwd: entry.cwd,
      sessionFile: entry.path,
      verifiedSaved: verifiedSaved || { path: entry.path, sessionId: entry.id },
      organizationMode: "resume",
      beforeLaunch,
    }),
    onResumed: async ({ tab, verifiedSaved }) => identityService.recordResumeTab(tab, { verifiedSaved }),
  });

  identityService = createSidebarLiveIdentityService({
    store,
    sessionHistory,
    bootIdentity,
    getTabs: () => liveTabs.values(),
    getTabById: (id) => liveTabs.get(id) || null,
    tabSessionFile: (tab) => tab.sessionFile,
    tabSessionId: (tab) => tab.sessionId,
  });

  const lifecycle = createSidebarLifecycleService({
    sidebarOrganization: identityService,
    sessionHistory,
    bootIdentity,
    sessionPathReservations: reservations,
    getTabs: () => liveTabs.values(),
    liveSessionOwners: (key) => [...liveTabs.values()].filter((tab) => tab.sessionFile && reservations.key(tab.sessionFile) === key),
    tabRestorableSessionFile: (tab) => tab.sessionFile,
    tabSessionId: (tab) => tab.sessionId,
    openSessionOnce: (file, launch, opts) => sessionHistory.openOnce(file, launch, opts),
    createTab: createManagedTab,
    discardTab: async (tab) => {
      discardedIds.push(tab.id);
      liveTabs.delete(tab.id);
      identityService.clearTab(tab);
    },
  });

  async function setupClosedPinnedSession(name, sessionId) {
    const file = path.join(sessions, `${name}.jsonl`);
    await writeFile(file, sessionLines({ id: sessionId, cwd: project, name }), "utf8");
    const realFile = await realpath(file);
    await sessionHistory.list();
    const cur = identityService.getCurrentActivation();
    const target = { kind: "saved", path: realFile, sessionId };
    await store.applyActions({
      boot: cur.boot,
      catalogId: cur.catalogId,
      workspaceId: cur.workspaceId,
      activationGeneration: cur.activationGeneration,
      actions: [{ action: "unsettle", target, expectedRevision: 0 }],
    });
    await store.applyActions({
      boot: cur.boot,
      catalogId: cur.catalogId,
      workspaceId: cur.workspaceId,
      activationGeneration: cur.activationGeneration,
      actions: [{ action: "pin", target, expectedRevision: 1 }],
    });
    const tab = {
      id: `orig-${name}`,
      createdAt: new Date().toISOString(),
      cwd: project,
      sessionFile: realFile,
      sessionId,
      activity: { completionSerial: 0 },
    };
    identityService.initTabIdentity(tab, { verifiedSaved: { path: realFile, sessionId } });
    liveTabs.set(tab.id, tab);
    const preStop = await lifecycle.capturePreStopTabContext(tab);
    const desc = { id: tab.id, cwd: project, sessionFile: realFile, title: name, titleSource: "auto" };
    lifecycle.registerClosedDescriptor(desc, {
      savedAtClose: true,
      verifiedSaved: { kind: "saved", path: realFile, sessionId },
      preStopIdentity: preStop.identity,
      reason: "close",
    });
    tab.closedLifecycle = {
      tabId: tab.id,
      reason: "close",
      descriptor: desc,
      savedAtClose: true,
      verifiedSaved: { kind: "saved", path: realFile, sessionId },
      closedSessionPath: realFile,
      preStopIdentity: preStop.identity,
      mark: { boot: bootIdentity, serial: 0, at: null },
    };
    liveTabs.delete(tab.id);
    identityService.clearTab(tab);
    const settled = await lifecycle.settleClosedTabs([tab], { reason: "close" });
    assert.equal(settled.ok, true);
    return { file: realFile, sessionId, desc, tabId: tab.id };
  }

  // 1. Order A: Resume starts first (pauses in createTab), picker + Undo join ->
  //    all 3 succeed with same tab ID, 1 launch, Undo restores pre-close top+pin ONCE!
  const caseA = await setupClosedPinnedSession("order-resume-first", "sess-rf");
  const spawnsBeforeA = spawnCount;
  let markA;
  let releaseA;
  const pausedA = new Promise((resolve) => { markA = resolve; });
  const gateA = new Promise((resolve) => { releaseA = resolve; });
  nextCreateBarrier = async () => { markA(); await gateA; };

  let removedA = false;
  const sidebarA = sessionHistory.resumeSaved({ sessionPath: caseA.file, sessionId: caseA.sessionId, requireCatalog: true, source: "sidebar" });
  await pausedA;
  const pickerA = sessionHistory.resumeSaved({ sessionPath: caseA.file, requireCatalog: false, source: "picker" });
  const undoA = lifecycle.reopenClosedTab({ descriptor: caseA.desc, body: { id: caseA.tabId }, removeDescriptor: () => { removedA = true; } });
  // Duplicate concurrent Undo on same descriptor must reject 409 REOPEN_IN_PROGRESS.
  await assert.rejects(
    lifecycle.reopenClosedTab({ descriptor: caseA.desc, body: { id: caseA.tabId } }),
    (err) => err?.statusCode === 409 && err?.code === "REOPEN_IN_PROGRESS",
  );
  releaseA();

  const [resSideA, resPickA, resUndoA] = await Promise.all([sidebarA, pickerA, undoA]);
  assert.equal(spawnCount - spawnsBeforeA, 1, "concurrent [sidebar, picker, Undo] must spawn once");
  assert.equal(resSideA.tab.id, resPickA.tab.id);
  assert.equal(resSideA.tab.id, resUndoA.tab.id);
  assert.equal(removedA, true);
  assert.equal(resUndoA.organizationRecord.place, "top");
  assert.ok(resUndoA.organizationRecord.pinOrder >= 1);
  liveTabs.delete(resSideA.tab.id);
  identityService.clearTab(resSideA.tab);

  // 2. Order B: Undo starts first (pauses in createTab), sidebar + picker join ->
  //    all 3 succeed with same tab ID, 1 launch, Undo restores pre-close top+pin ONCE!
  const caseB = await setupClosedPinnedSession("order-undo-first", "sess-uf");
  const spawnsBeforeB = spawnCount;
  let markB;
  let releaseB;
  const pausedB = new Promise((resolve) => { markB = resolve; });
  const gateB = new Promise((resolve) => { releaseB = resolve; });
  nextCreateBarrier = async () => { markB(); await gateB; };

  let removedB = false;
  const undoB = lifecycle.reopenClosedTab({ descriptor: caseB.desc, body: { id: caseB.tabId }, removeDescriptor: () => { removedB = true; } });
  await pausedB;
  const sidebarB = sessionHistory.resumeSaved({ sessionPath: caseB.file, sessionId: caseB.sessionId, requireCatalog: true, source: "sidebar" });
  const pickerB = sessionHistory.resumeSaved({ sessionPath: caseB.file, requireCatalog: false, source: "picker" });
  releaseB();

  const [resUndoB, resSideB, resPickB] = await Promise.all([undoB, sidebarB, pickerB]);
  assert.equal(spawnCount - spawnsBeforeB, 1, "concurrent [Undo, sidebar, picker] must spawn once");
  assert.equal(resUndoB.tab.id, resSideB.tab.id);
  assert.equal(resUndoB.tab.id, resPickB.tab.id);
  assert.equal(removedB, true);
  assert.equal(resUndoB.organizationRecord.place, "top");
  assert.ok(resUndoB.organizationRecord.pinOrder >= 1);
  liveTabs.delete(resUndoB.tab.id);
  identityService.clearTab(resUndoB.tab);

  // 3. Superseded Undo joining concurrent Resume MUST reject UNDO_SUPERSEDED WITHOUT discarding Resume's live tab!
  const caseSup = await setupClosedPinnedSession("superseded-join", "sess-sup");
  const recClosedSup = store.getSnapshot({ hiddenPathKeys: new Set() }).records.find((r) => r.sessionId === caseSup.sessionId);
  let markSup;
  let releaseSup;
  const pausedSup = new Promise((resolve) => { markSup = resolve; });
  const gateSup = new Promise((resolve) => { releaseSup = resolve; });
  nextCreateBarrier = async () => { markSup(); await gateSup; };

  const sideSup = sessionHistory.resumeSaved({ sessionPath: caseSup.file, sessionId: caseSup.sessionId, requireCatalog: true, source: "sidebar" });
  await pausedSup;
  const undoSup = lifecycle.reopenClosedTab({ descriptor: caseSup.desc, body: { id: caseSup.tabId } });
  // Wait a microtask so Undo has validated and attached to Resume's pending reservation, then supersede the record!
  await delay(10);
  const curSup = identityService.getCurrentActivation();
  await store.applyActions({
    boot: curSup.boot,
    catalogId: curSup.catalogId,
    workspaceId: curSup.workspaceId,
    activationGeneration: curSup.activationGeneration,
    actions: [{ action: "unsettle", target: { kind: "saved", path: caseSup.file, sessionId: caseSup.sessionId }, expectedRevision: recClosedSup.revision }],
  });
  const discardsBeforeSup = discardedIds.length;
  releaseSup();

  const sideSupRes = await sideSup;
  await assert.rejects(undoSup, (err) => err?.statusCode === 409 && err?.code === "UNDO_SUPERSEDED");
  assert.equal(discardedIds.length, discardsBeforeSup, "rejected joined Undo must NEVER discard Resume's live tab");
  assert.equal(liveTabs.get(sideSupRes.tab.id), sideSupRes.tab, "Resume's live tab must stay open");
  const finalSupRec = store.getSnapshot({ hiddenPathKeys: new Set() }).records.find((r) => r.sessionId === caseSup.sessionId);
  assert.equal(finalSupRec.place, "top");
  assert.equal(finalSupRec.pinOrder, null, "newer choice (unpinned top) must not be overwritten by superseded Undo");

  // 4. Unrelated prior open retains ALREADY_OPEN protection (both solo AND while a concurrent Resume is reusing it!).
  const casePrior = await setupClosedPinnedSession("prior-open", "sess-prior");
  const priorOpened = await sessionHistory.resumeSaved({ sessionPath: casePrior.file, sessionId: casePrior.sessionId, requireCatalog: true, source: "sidebar" });
  await assert.rejects(
    lifecycle.reopenClosedTab({ descriptor: casePrior.desc, body: { id: casePrior.tabId } }),
    (err) => err?.statusCode === 409 && err?.code === "ALREADY_OPEN",
  );
  // Even if another Resume is currently in-flight reusing that already-open tab, Undo must still reject ALREADY_OPEN!
  let markReuseHold;
  let releaseReuseHold;
  const reuseHeld = new Promise((resolve) => { markReuseHold = resolve; });
  const reuseGate = new Promise((resolve) => { releaseReuseHold = resolve; });
  const origRecordResume = store.recordResumeSavedConversation;
  let pauseOnce = true;
  store.recordResumeSavedConversation = async (args) => {
    if (pauseOnce) {
      pauseOnce = false;
      markReuseHold();
      await reuseGate;
    }
    return origRecordResume(args);
  };
  const concurrentReuse = sessionHistory.resumeSaved({ sessionPath: casePrior.file, sessionId: casePrior.sessionId, requireCatalog: true, source: "sidebar" });
  await reuseHeld;
  const undoDuringReuse = lifecycle.reopenClosedTab({ descriptor: casePrior.desc, body: { id: casePrior.tabId } });
  await delay(10);
  releaseReuseHold();
  store.recordResumeSavedConversation = origRecordResume;
  const reusedRes = await concurrentReuse;
  assert.equal(reusedRes.tab.id, priorOpened.tab.id);
  await assert.rejects(undoDuringReuse, (err) => err?.statusCode === 409 && err?.code === "ALREADY_OPEN");
  assert.equal(liveTabs.get(priorOpened.tab.id), priorOpened.tab, "prior open tab stays untouched");
  liveTabs.delete(priorOpened.tab.id);
  identityService.clearTab(priorOpened.tab);

  // 5. Generic path-only openOnce (no verified identity meta) is NOT shared by Undo.
  const caseGeneric = await setupClosedPinnedSession("generic-open", "sess-gen");
  let releaseGeneric;
  const genericOpen = sessionHistory.openOnce(caseGeneric.file, () => new Promise((resolve) => { releaseGeneric = resolve; }));
  await assert.rejects(
    lifecycle.reopenClosedTab({ descriptor: caseGeneric.desc, body: { id: caseGeneric.tabId } }),
    (err) => err?.statusCode === 409 && err?.code === "TARGET_BUSY",
  );
  releaseGeneric({ id: "generic-tab", sessionFile: caseGeneric.file });
  await genericOpen;

  // 6. Replaced file on disk with concurrent Resume for B rejects Undo for A without sharing B's tab.
  const caseSwap = await setupClosedPinnedSession("swap-join", "sess-swap-a");
  await writeFile(caseSwap.file, sessionLines({ id: "sess-swap-b", cwd: project, name: "Swap B" }), "utf8");
  sessionHistory.invalidate([caseSwap.file]);
  await sessionHistory.list();
  let markSwap;
  let releaseSwap;
  const pausedSwap = new Promise((resolve) => { markSwap = resolve; });
  const gateSwap = new Promise((resolve) => { releaseSwap = resolve; });
  nextCreateBarrier = async () => { markSwap(); await gateSwap; };
  const resumeB = sessionHistory.resumeSaved({ sessionPath: caseSwap.file, sessionId: "sess-swap-b", requireCatalog: true, source: "sidebar" });
  await pausedSwap;
  await assert.rejects(
    lifecycle.reopenClosedTab({ descriptor: caseSwap.desc, body: { id: caseSwap.tabId } }),
    (err) => err?.statusCode === 409 && err?.code === "IDENTITY_MISMATCH",
  );
  releaseSwap();
  const resB = await resumeB;
  assert.equal(resB.tab.sessionId, "sess-swap-b");
  liveTabs.delete(resB.tab.id);
  identityService.clearTab(resB.tab);
});
