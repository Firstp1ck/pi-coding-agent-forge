import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createSessionHistory } from "../lib/server/session-history.mjs";
import { createSessionPathReservations } from "../lib/server/session-file-actions.mjs";
import { createSidebarLiveIdentityService } from "../lib/server/sidebar-live-identity.mjs";
import { createSidebarOrganizationHttpService } from "../lib/server/sidebar-organization-http.mjs";
import { createSidebarOrganizationStore } from "../lib/server/sidebar-organization-store.mjs";
import { createSidebarWorkspaceService } from "../lib/server/sidebar-workspace.mjs";
import { computeCatalogId, sidebarStoreFile } from "../lib/server/sidebar-identity.mjs";
import { sessionPathKey } from "../lib/session-actions.mjs";
import { WEBUI_WORKSPACE_LIMIT, WEBUI_WORKSPACE_TAB_LIMIT, saveWebuiWorkspace } from "../lib/webui-workspaces.mjs";
import { fakePiCli, isWindows } from "./fixtures/settled-session-server.mjs";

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

async function spawnWebui({
  root,
  port,
  extraArgs = [],
  includeCwd = false,
  workspacesFile,
  sessionsDir,
  extraEnv = {},
}) {
  const project = path.join(root, "project");
  const agent = path.join(root, "agent");
  const sessions = sessionsDir || path.join(root, "sessions");
  const home = path.join(root, "home");
  const coordDir = path.join(root, "coord");
  const wsFile = workspacesFile || path.join(root, "config", "workspaces.json");
  for (const dir of [project, agent, sessions, home, coordDir, path.join(root, "config"), path.join(root, "cache"), path.join(root, "state")]) {
    await mkdir(dir, { recursive: true });
  }
  const settingsFile = path.join(root, "settings.json");
  await writeFile(settingsFile, "{}\n", { flag: "wx" }).catch(() => {});

  const args = [
    serverScript,
    ...(includeCwd ? ["--cwd", project] : []),
    "--host", "127.0.0.1",
    "--port", String(port),
    "--pi", fakePiCli,
    ...extraArgs,
    ...(extraArgs.includes("--no-session") ? [] : ["--", "--session-dir", sessions]),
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
      PI_WEBUI_WORKSPACES_FILE: wsFile,
      PI_WEBUI_UPDATE_TEST_HOME: coordDir,
      PI_WEBUI_RPC_SUPERVISOR: "0",
      ...extraEnv,
    },
  });

  let logs = "";
  let spawnError = null;
  child.on("error", (err) => { spawnError = err; });
  child.stdout.on("data", (d) => { logs = (logs + d).slice(-16_000); });
  child.stderr.on("data", (d) => { logs = (logs + d).slice(-16_000); });

  const baseURL = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 25_000;
  let ready = false;
  while (Date.now() < deadline && child.exitCode === null && !spawnError) {
    try {
      const res = await fetch(`${baseURL}/api/health`, { signal: AbortSignal.timeout(1_500) });
      if (res.ok) {
        const body = await res.json();
        if (body?.ok && body?.data?.startupReady !== false) {
          ready = true;
          break;
        }
      }
    } catch {
      // Still booting.
    }
    await delay(50);
  }
  if (!ready) {
    try { child.kill("SIGKILL"); } catch { /* ignore */ }
    throw new Error(`webui did not become ready (${spawnError || child.exitCode}):\n${logs}`);
  }

  async function jsonFetch(pathname, { method = "GET", body, headers = {} } = {}) {
    const res = await fetch(`${baseURL}${pathname}`, {
      method,
      headers: {
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* non-json */ }
    return { status: res.status, headers: res.headers, json, text };
  }

  async function stop() {
    if (child.exitCode !== null) return;
    const exited = new Promise((resolve) => child.once("exit", resolve));
    if (isWindows) {
      child.kill("SIGINT");
    } else {
      try { process.kill(-child.pid, "SIGINT"); } catch { child.kill("SIGINT"); }
    }
    await Promise.race([exited, delay(5_000)]);
    if (child.exitCode === null) {
      if (isWindows) child.kill("SIGKILL");
      else {
        try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
      }
      await exited;
    }
  }

  return { baseURL, project, agent, sessions, workspacesFile: wsFile, jsonFetch, stop, getLogs: () => logs };
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function createCoordinatorHarness(t, {
  bootIdentity = "boot-1",
  customDir = true,
  failStopTabIds = new Set(),
  renameTabIdOnRestore = false,
  testHooks = {},
} = {}) {
  const dir = await makeScratchDir("pi-ws-coord-");
  t.after(() => rm(dir, { recursive: true, force: true }));
  const agentDir = path.join(dir, "agent");
  const sessionsDir = path.join(dir, "sessions");
  const projectDir = path.join(dir, "project");
  const workspacesFile = path.join(dir, "config", "workspaces.json");
  await mkdir(agentDir, { recursive: true });
  await mkdir(sessionsDir, { recursive: true });
  await mkdir(projectDir, { recursive: true });

  const reservations = createSessionPathReservations();
  const tabs = new Map();
  const events = [];
  const launchedHistory = [];
  let nextIndex = 1;
  let nextSeq = 1;
  let clock = 1_770_000_000_000;

  const store = createSidebarOrganizationStore({
    agentDir,
    profileDir: agentDir,
    sessionRoot: sessionsDir,
    customDir,
    agent: "pi",
    workspacesFile,
    bootIdentity,
    now: () => clock,
  });
  await store.open();

  const sessionHistory = createSessionHistory({
    root: sessionsDir,
    customDir,
    reservations,
    findOpen: (file) => {
      const key = sessionPathKey(file);
      return [...tabs.values()].find((tab) => tab.sessionFile && sessionPathKey(tab.sessionFile) === key) || null;
    },
    resume: () => { throw new Error("unused in unit harness"); },
  });

  let workspaceSvc = null;
  const identity = createSidebarLiveIdentityService({
    store,
    sessionHistory,
    bootIdentity,
    getTabs: () => tabs.values(),
    getTabById: (id) => tabs.get(id) || null,
    tabSessionFile: (tab) => tab.sessionFile,
    tabSessionId: (tab) => tab.sessionId || null,
    tabIsClosing: (tab) => Boolean(tab.closing),
    currentTabActivity: (tab) => ({
      working: tab.working === true,
      pendingInput: tab.pendingInput === true,
      completionSerial: tab.completionSerial || 0,
      activityAt: tab.activityAt || null,
    }),
    isWorkspaceSwitchInProgress: () => Boolean(workspaceSvc?.isSwitchInProgress()),
    onOrganizationChanged: (ev) => events.push(ev),
    now: () => clock,
  });

  const orgHttp = createSidebarOrganizationHttpService({
    store,
    sessionHistory,
    identityService: identity,
    isStartupReady: () => true,
    isWorkspaceSwitchInProgress: () => Boolean(workspaceSvc?.isSwitchInProgress()),
  });

  function issueToken(tab) {
    return `${tab.id}:${tab.sessionId || ""}:${tab.working ? "w" : "i"}:${tab.tokenEpoch || 0}`;
  }

  function verifyToken(tab, token, { activity = true } = {}) {
    if (typeof token !== "string") return false;
    const parts = token.split(":");
    if (parts.length !== 4) return false;
    if (parts[0] !== tab.id || parts[1] !== (tab.sessionId || "") || Number(parts[3]) !== (tab.tokenEpoch || 0)) {
      return false;
    }
    if (!activity) return true;
    return parts[2] === (tab.working ? "w" : "i");
  }

  function addLiveTab(props = {}) {
    const id = props.id || `tab-${nextSeq++}`;
    const tab = {
      id,
      index: props.index || nextIndex++,
      title: props.title || `Tab ${id}`,
      titleSource: props.titleSource || "explicit",
      cwd: props.cwd || projectDir,
      workspaceKind: props.workspaceKind,
      noProjectId: props.noProjectId,
      conversationStarted: props.conversationStarted ?? Boolean(props.sessionFile),
      sessionFile: props.sessionFile,
      sessionId: props.sessionId || null,
      createdAt: props.createdAt || new Date(clock += 10).toISOString(),
      closing: false,
      working: props.working === true,
      pendingInput: props.pendingInput === true,
      completionSerial: 0,
      activityAt: null,
      tokenEpoch: 0,
    };
    tabs.set(tab.id, tab);
    identity.initTabIdentity(tab, {
      restoredConversationKey: props.restoredConversationKey || null,
      verifiedSaved: props.verifiedSaved || (tab.sessionFile && tab.sessionId ? { path: tab.sessionFile, sessionId: tab.sessionId } : null),
    });
    return tab;
  }

  workspaceSvc = createSidebarWorkspaceService({
    sidebarOrganization: identity,
    sessionHistory,
    sessionPathReservations: reservations,
    isStartupReady: () => true,
    isShuttingDown: () => false,
    defaultCwd: () => projectDir,
    agentDir,
    getTabs: () => [...tabs.values()],
    getTabById: (id) => tabs.get(id) || null,
    listTabs: () => [...tabs.values()].map((tab) => ({
      id: tab.id,
      index: tab.index,
      title: tab.title,
      cwd: tab.cwd,
      sessionFile: tab.sessionFile,
      sessionId: tab.sessionId,
      organizationTarget: identity.targetForTab(tab),
      actionToken: issueToken(tab),
    })),
    firstTabId: () => tabs.values().next().value?.id || null,
    currentSessionState: async (tab) => ({ sessionFile: tab.sessionFile, sessionId: tab.sessionId }),
    tabSessionPathKey: (tab) => (tab.sessionFile ? sessionPathKey(tab.sessionFile) : ""),
    verifyTabActionToken: verifyToken,
    closeTabsReport: async (ids, { actionTokens, reason }) => {
      const closed = [];
      const closedSessions = [];
      const failed = [];
      for (const id of ids) {
        const tab = tabs.get(id);
        if (!tab) continue;
        if (actionTokens && Object.hasOwn(actionTokens, id) && !verifyToken(tab, actionTokens[id], { activity: true })) {
          failed.push({ id, message: `${tab.title} changed since you confirmed closing it. Review it and try again.` });
          continue;
        }
        if (failStopTabIds.has(id)) {
          failed.push({ id, message: `Simulated stop failure for ${tab.title}` });
          continue;
        }
        events.push({ type: "webui_tab_closing", tabId: tab.id, tabTitle: tab.title, reason });
        identity.clearTab(tab);
        tabs.delete(id);
        closed.push({ id: tab.id, closedSessionFile: tab.sessionFile });
        if (tab.sessionFile) closedSessions.push({ id: tab.id, sessionPath: tab.sessionFile });
      }
      return { closed, closedSessions, failed };
    },
    openSessionOnce: (file, launch, opts) => sessionHistory.openOnce(file, launch, opts),
    resolveNoProjectWorkspace: async () => ({}),
    resolveCwd: async (cwd) => cwd || projectDir,
    statPath: async () => ({ isFile: () => true }),
    createTab: async (opts) => {
      opts.beforeLaunch?.({ phase: "prepare", cwd: opts.cwd, sessionFile: opts.sessionFile });
      opts.beforeLaunch?.({ phase: "spawn", tabId: opts.id, cwd: opts.cwd, sessionFile: opts.sessionFile });
      const assignedId = renameTabIdOnRestore ? `reborn-${nextSeq++}` : (opts.id && !tabs.has(opts.id) ? opts.id : `live-${nextSeq++}`);
      const assignedIndex = renameTabIdOnRestore ? (nextIndex += 5) : (opts.index || nextIndex++);
      const tab = addLiveTab({
        id: assignedId,
        index: assignedIndex,
        title: opts.title,
        titleSource: opts.titleSource,
        cwd: opts.cwd,
        workspaceKind: opts.workspaceKind,
        noProjectId: opts.noProjectId,
        conversationStarted: opts.conversationStarted,
        sessionFile: opts.sessionFile,
        sessionId: opts.verifiedSaved?.sessionId || null,
        verifiedSaved: opts.verifiedSaved,
        restoredConversationKey: opts.restoredConversationKey,
      });
      launchedHistory.push({
        requestedId: opts.id,
        assignedId: tab.id,
        sessionFile: opts.sessionFile || null,
        sessionId: opts.verifiedSaved?.sessionId || null,
        organizationMode: opts.organizationMode,
        restoredConversationKey: opts.restoredConversationKey || null,
      });
      return tab;
    },
    broadcastServerEvent: (ev) => events.push(ev),
    onHistoryClosed: (paths) => sessionHistory.invalidate(paths),
    testHooks,
  });

  return {
    dir,
    agentDir,
    sessionsDir,
    projectDir,
    workspacesFile,
    reservations,
    tabs,
    events,
    launchedHistory,
    store,
    sessionHistory,
    identity,
    orgHttp,
    workspaceSvc,
    addLiveTab,
    issueToken,
  };
}

test("real HTTP server: named A -> dirty A -> B -> named A -> automatic draft across restart, zero-tab, No Project, excluded unpinned Settled, stale Undo refusal, and no draft data", async (t) => {
  const root = await makeScratchDir("pi-ws-http-e2e-");
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = path.join(root, "project");
  const sessions = path.join(root, "sessions");
  await mkdir(project, { recursive: true });
  await mkdir(sessions, { recursive: true });

  const sOpenA = path.join(sessions, "open-a.jsonl");
  const sMetaOnlyA = path.join(sessions, "meta-only-a.jsonl");
  const sSettledOpen = path.join(sessions, "settled-open.jsonl");
  const sExtraDirtyA = path.join(sessions, "extra-dirty-a.jsonl");
  const sOpenB = path.join(sessions, "open-b.jsonl");
  await writeFile(sOpenA, sessionLines({ id: "sid-open-a", cwd: project, name: "Open A" }));
  await writeFile(sMetaOnlyA, sessionLines({ id: "sid-meta-only-a", cwd: project, name: "Meta Only A" }));
  await writeFile(sSettledOpen, sessionLines({ id: "sid-settled-open", cwd: project, name: "Settled Open" }));
  await writeFile(sExtraDirtyA, sessionLines({ id: "sid-extra-dirty-a", cwd: project, name: "Extra Dirty A" }));
  await writeFile(sOpenB, sessionLines({ id: "sid-open-b", cwd: project, name: "Open B" }));
  await delay(40);

  const port = await freePort();
  let srv = await spawnWebui({ root, port, includeCwd: false });
  t.after(() => srv.stop());

  // 0. Reject forbidden draft fields on workspace save & load.
  const draftReject = await srv.jsonFetch("/api/workspaces", {
    method: "POST",
    body: { name: "Bad", draftText: "private secret", hasLocalDraftsHint: true },
  });
  assert.equal(draftReject.status, 400);
  assert.equal(draftReject.json.code, "DRAFT_DATA_FORBIDDEN");

  // 1. Initial GET /api/tabs exposes organization (with loadedRevisionId/loadedOriginActivationGeneration) & automaticDraft: null.
  const tabs0 = await srv.jsonFetch("/api/tabs");
  assert.equal(tabs0.status, 200);
  const org0 = tabs0.json.data.organization;
  assert.equal(org0.loadedRevisionId, null);
  assert.equal(org0.loadedOriginActivationGeneration, null);
  assert.equal(tabs0.json.data.automaticDraft, null);

  // 2. Draft-only zero-tab workspace save succeeds scoped-only and does not write fake v1 entry.
  const draftOnlySave = await srv.jsonFetch("/api/workspaces", {
    method: "POST",
    body: {
      boot: org0.boot,
      catalogId: org0.catalogId,
      workspaceId: org0.workspaceId,
      activationGeneration: org0.activationGeneration,
      name: "Draft Only WS",
      groups: [],
      activeTabId: null,
      hasLocalDraftsHint: true,
      localDraftsDirty: false,
    },
  });
  assert.equal(draftOnlySave.status, 201, JSON.stringify(draftOnlySave.json));
  assert.equal(draftOnlySave.json.data.workspace.v1Compatible, false);
  assert.equal(draftOnlySave.json.data.workspace.v1IncompatibleReason, "zero_tabs");
  assert.equal(draftOnlySave.json.data.workspace.olderClientsCanSee, false);
  assert.equal(draftOnlySave.json.data.workspace.hasLocalDraftsHint, true);

  // 3. Populate Workspace A:
  //    - sOpenA: resumed live tab (Unsettled + pinned)
  //    - sMetaOnlyA: saved-only Unsettled (NOT open!)
  //    - sSettledOpen: resumed live tab that is unpinned Settled (MUST be excluded from snapshot!)
  //    - blankA: unsaved live tab (must preserve transient token continuity!)
  //    - noProjTab: private No Project tab
  const hist = await srv.jsonFetch("/api/tabs/history");
  assert.equal(hist.status, 200);

  const openA = await srv.jsonFetch("/api/tabs/history", {
    method: "POST",
    body: { sessionPath: sOpenA, sessionId: "sid-open-a" },
  });
  assert.equal(openA.status, 200);
  const tabOpenA = openA.json.data.tab;

  const openSettled = await srv.jsonFetch("/api/tabs/history", {
    method: "POST",
    body: { sessionPath: sSettledOpen, sessionId: "sid-settled-open" },
  });
  assert.equal(openSettled.status, 200);
  const tabSettledOpen = openSettled.json.data.tab;

  const blankRes = await srv.jsonFetch("/api/tabs", {
    method: "POST",
    body: { cwd: project, title: "Blank Continuity Tab" },
  });
  assert.equal(blankRes.status, 201);
  const tabBlankA = blankRes.json.data.tab;
  assert.equal(tabBlankA.organizationTarget?.kind, "transient");
  const blankAToken = tabBlankA.organizationTarget.token;

  const noProjRes = await srv.jsonFetch("/api/tabs", {
    method: "POST",
    body: { workspaceKind: "no-project", title: "Private No Project" },
  });
  assert.equal(noProjRes.status, 201);
  const tabNoProj = noProjRes.json.data.tab;
  assert.equal(tabNoProj.workspaceKind, "no-project");

  // Also close one temporary tab so an Undo descriptor exists before workspace switch.
  const tempForUndo = await srv.jsonFetch("/api/tabs", { method: "POST", body: { cwd: project, title: "Undo Target" } });
  const closedUndoRes = await srv.jsonFetch("/api/tabs/close", {
    method: "POST",
    body: { ids: [tempForUndo.json.data.tab.id], allowEmpty: true },
  });
  assert.equal(closedUndoRes.status, 200);

  const orgNow1 = (await srv.jsonFetch("/api/tabs")).json.data.organization;
  const snapBeforeActions = (await srv.jsonFetch("/api/session-organization")).json.data;
  const revFor = (target) => {
    const match = (snapBeforeActions.records || []).find((r) => (
      target.kind === "saved"
        ? (r.kind === "saved" && r.sessionId === target.sessionId)
        : (r.kind === "transient" && r.token === target.token)
    ));
    return match?.revision ?? 0;
  };
  const openATarget = { kind: "saved", path: sOpenA, sessionId: "sid-open-a" };
  const metaOnlyTarget = { kind: "saved", path: sMetaOnlyA, sessionId: "sid-meta-only-a" };
  const settledOpenTarget = { kind: "saved", path: sSettledOpen, sessionId: "sid-settled-open" };

  const orgPutA = await srv.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: orgNow1.boot,
      catalogId: orgNow1.catalogId,
      workspaceId: orgNow1.workspaceId,
      activationGeneration: orgNow1.activationGeneration,
      actions: [
        { action: "unsettle", target: openATarget, expectedRevision: revFor(openATarget) },
        { action: "unsettle", target: metaOnlyTarget, expectedRevision: revFor(metaOnlyTarget) },
        { action: "settle", target: settledOpenTarget, expectedRevision: revFor(settledOpenTarget) },
        { action: "pin", target: tabBlankA.organizationTarget, expectedRevision: revFor(tabBlankA.organizationTarget) },
      ],
    },
  });
  assert.equal(orgPutA.status, 200, JSON.stringify(orgPutA.json));
  // Pin sOpenA as well.
  const openARev = orgPutA.json.data.results[0].record.revision;
  const orgPinA = await srv.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: orgNow1.boot,
      catalogId: orgNow1.catalogId,
      workspaceId: orgNow1.workspaceId,
      activationGeneration: orgNow1.activationGeneration,
      actions: [{ action: "pin", target: { kind: "saved", path: sOpenA, sessionId: "sid-open-a" }, expectedRevision: openARev }],
    },
  });
  assert.equal(orgPinA.status, 200);

  // Save Named A (sSettledOpen is open + unpinned Settled -> MUST be excluded from snapshot!).
  const saveA = await srv.jsonFetch("/api/workspaces", {
    method: "POST",
    body: {
      boot: orgNow1.boot,
      catalogId: orgNow1.catalogId,
      workspaceId: orgNow1.workspaceId,
      activationGeneration: orgNow1.activationGeneration,
      name: "Named A",
      groups: [{ title: "Core", tabIds: [tabOpenA.id, tabBlankA.id, tabSettledOpen.id] }],
      activeTabId: tabOpenA.id,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
    },
  });
  assert.equal(saveA.status, 201, JSON.stringify(saveA.json));
  const namedA = saveA.json.data.workspace;
  assert.equal(namedA.tabCount, 3, "open unpinned Settled tab must be excluded (leaving Open A, Blank, No Project)");
  assert.equal(namedA.savedUnsettledCount, 2, "must count both open and saved-only Unsettled rows");
  assert.equal(namedA.pinCount, 2);
  assert.equal(saveA.json.data.organization.sourceNamedWorkspaceId, namedA.id);
  assert.equal(saveA.json.data.organization.sourceNamedRevisionId, namedA.revisionId);
  assert.equal(saveA.json.data.organization.loadedRevisionId, namedA.revisionId);

  // 4. Edit working copy of A (making it Dirty A!) after Save Named A.
  const dirtyEdit = await srv.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: orgNow1.boot,
      catalogId: orgNow1.catalogId,
      workspaceId: orgNow1.workspaceId,
      activationGeneration: orgNow1.activationGeneration,
      actions: [{ action: "unsettle", target: { kind: "saved", path: sExtraDirtyA, sessionId: "sid-extra-dirty-a" }, expectedRevision: 0 }],
    },
  });
  assert.equal(dirtyEdit.status, 200);

  // Create Named B (zero-tab via draftOnlySave -> let's load Draft Only WS as workspace B!).
  const tabsBeforeSwitch = await srv.jsonFetch("/api/tabs");
  const orgBeforeSwitch = tabsBeforeSwitch.json.data.organization;
  const confirmedBeforeSwitch = tabsBeforeSwitch.json.data.tabs.map((tab) => ({
    id: tab.id,
    actionToken: tab.actionToken,
  }));

  // Switch Dirty A -> Draft Only WS (zero-tab B): Dirty A MUST be saved to automaticDraft!
  const switchToB = await srv.jsonFetch(`/api/workspaces/${encodeURIComponent(draftOnlySave.json.data.workspace.id)}/load`, {
    method: "POST",
    body: {
      boot: orgBeforeSwitch.boot,
      catalogId: orgBeforeSwitch.catalogId,
      workspaceId: orgBeforeSwitch.workspaceId,
      activationGeneration: orgBeforeSwitch.activationGeneration,
      groups: [{ title: "Core", tabIds: [tabOpenA.id, tabBlankA.id] }],
      activeTabId: tabOpenA.id,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: confirmedBeforeSwitch,
      targetRevisionId: draftOnlySave.json.data.workspace.revisionId,
    },
  });
  assert.equal(switchToB.status, 200, JSON.stringify(switchToB.json));
  assert.equal(switchToB.json.data.tabs.length, 0, "loading zero-tab workspace must launch zero Pi tabs");
  assert.equal(switchToB.json.data.closedIds.length, 4, "must report all 4 confirmed closed outgoing tabs");
  assert.equal(switchToB.json.data.savedAutomaticDraft, true, "dirty A must be saved to automatic draft");
  assert.equal(switchToB.json.data.automaticDraft.slotId, "automatic_draft");
  assert.equal(switchToB.json.data.automaticDraft.originWorkspaceId, orgBeforeSwitch.workspaceId);
  assert.equal(switchToB.json.data.automaticDraft.originActivationGeneration, orgBeforeSwitch.activationGeneration);
  assert.equal(switchToB.json.data.organization.loadedRevisionId, draftOnlySave.json.data.workspace.revisionId);
  assert.equal(switchToB.json.data.organization.loadedOriginActivationGeneration, null);
  const autoDraftRev = switchToB.json.data.automaticDraft.revisionId;

  // Stale Undo from before workspace switch MUST be refused with 409!
  const staleUndo = await srv.jsonFetch("/api/tabs/reopen", {
    method: "POST",
    body: { id: tempForUndo.json.data.tab.id },
  });
  assert.equal(staleUndo.status, 409, `stale Undo across workspace switch must be rejected: ${JSON.stringify(staleUndo.json)}`);

  // In B, sMetaOnlyA is held Unsettled ONLY by inactive A -> must be excluded from B's sidebar!
  const orgSnapB = await srv.jsonFetch("/api/session-organization");
  assert.equal(orgSnapB.status, 200);
  assert.ok(orgSnapB.json.data.excludedSavedIdentities.some((item) => item.sessionId === "sid-meta-only-a"));

  // 5. Restart the server!
  await srv.stop();
  srv = await spawnWebui({ root, port, includeCwd: false });

  const tabsAfterRestart = await srv.jsonFetch("/api/tabs");
  assert.equal(tabsAfterRestart.status, 200);
  assert.equal(tabsAfterRestart.json.data.automaticDraft?.revisionId, autoDraftRev);
  assert.equal(tabsAfterRestart.json.data.automaticDraft?.originActivationGeneration, orgBeforeSwitch.activationGeneration);
  const orgB2 = tabsAfterRestart.json.data.organization;

  // 6. Load Named A after restart:
  //    - Restores ONLY open members (Open A, Blank A, No Project — NEVER launches sMetaOnlyA!)
  //    - Preserves Blank A's liveToken continuity and pin without new-tab default overwriting choices!
  //    - Preserves No Project private workspace identity!
  //    - Remaps groups (with sSettledOpen already excluded)!
  const loadNamedA = await srv.jsonFetch(`/api/workspaces/${encodeURIComponent(namedA.id)}/load`, {
    method: "POST",
    body: {
      boot: orgB2.boot,
      catalogId: orgB2.catalogId,
      workspaceId: orgB2.workspaceId,
      activationGeneration: orgB2.activationGeneration,
      groups: [],
      activeTabId: null,
      hasLocalDraftsHint: true,
      localDraftsDirty: false,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [],
      targetRevisionId: namedA.revisionId,
    },
  });
  assert.equal(loadNamedA.status, 200, JSON.stringify(loadNamedA.json));
  assert.equal(loadNamedA.json.data.tabs.length, 3, "must restore only the 3 open members (never saved-only sMetaOnlyA)");
  assert.equal(loadNamedA.json.data.tabs.some((tab) => tab.sessionId === "sid-meta-only-a"), false);
  assert.equal(loadNamedA.json.data.tabs.some((tab) => tab.sessionId === "sid-settled-open"), false);
  const restoredOpenA = loadNamedA.json.data.tabs.find((tab) => tab.organizationTarget?.kind === "saved" && tab.organizationTarget.sessionId === "sid-open-a");
  const restoredBlankA = loadNamedA.json.data.tabs.find((tab) => tab.organizationTarget?.kind === "transient" && tab.organizationTarget.token === blankAToken);
  const restoredNoProj = loadNamedA.json.data.tabs.find((tab) => tab.workspaceKind === "no-project");
  assert.ok(restoredOpenA, `saved open member must restore with verified sessionId: ${JSON.stringify(loadNamedA.json.data.tabs.map((tab) => ({ id: tab.id, target: tab.organizationTarget })))}`);
  assert.ok(restoredBlankA, "unsaved live member must preserve its verified transient token continuity");
  assert.ok(restoredNoProj && restoredNoProj.noProjectId === tabNoProj.noProjectId, "No Project private identity must be preserved");
  assert.deepEqual(loadNamedA.json.data.groups, [{ title: "Core", tabIds: [restoredOpenA.id, restoredBlankA.id] }]);
  assert.equal(loadNamedA.json.data.activeTabId, restoredOpenA.id);
  assert.equal(loadNamedA.json.data.organization.loadedRevisionId, namedA.revisionId);
  assert.equal(loadNamedA.json.data.organization.loadedOriginActivationGeneration, null);
  assert.equal(loadNamedA.json.data.savedAutomaticDraft, false, "unchanged zero-tab draft-only workspace must not overwrite dirty A automatic draft");
  assert.equal(loadNamedA.json.data.automaticDraft.revisionId, autoDraftRev, "dirty A automatic draft must remain intact");

  // Verify Named A's sidebar records have sMetaOnlyA & pins, and do NOT contain sExtraDirtyA.
  const orgSnapNamedA = await srv.jsonFetch("/api/session-organization");
  assert.equal(orgSnapNamedA.status, 200);
  assert.ok(orgSnapNamedA.json.data.records.some((r) => r.kind === "saved" && r.sessionId === "sid-meta-only-a" && r.place === "top"));
  assert.ok(orgSnapNamedA.json.data.records.some((r) => r.kind === "transient" && r.token === blankAToken && r.pinOrder > 0));
  assert.equal(orgSnapNamedA.json.data.records.some((r) => r.sessionId === "sid-extra-dirty-a"), false);

  // 7. Leave UNCHANGED Named A to load automatic_draft:
  //    MUST NOT overwrite automatic_draft, and MUST restore dirty A with loadedOriginActivationGeneration!
  const tabsOnNamedA = await srv.jsonFetch("/api/tabs");
  const orgOnNamedA = tabsOnNamedA.json.data.organization;
  const loadAutoDraft = await srv.jsonFetch("/api/workspaces/automatic_draft/load", {
    method: "POST",
    body: {
      boot: orgOnNamedA.boot,
      catalogId: orgOnNamedA.catalogId,
      workspaceId: orgOnNamedA.workspaceId,
      activationGeneration: orgOnNamedA.activationGeneration,
      groups: loadNamedA.json.data.groups,
      activeTabId: loadNamedA.json.data.activeTabId,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: tabsOnNamedA.json.data.tabs.map((tab) => ({ id: tab.id, actionToken: tab.actionToken })),
      targetRevisionId: autoDraftRev,
    },
  });
  assert.equal(loadAutoDraft.status, 200, JSON.stringify(loadAutoDraft.json));
  assert.equal(loadAutoDraft.json.data.savedAutomaticDraft, false, "leaving unchanged Named A must not overwrite automatic draft");
  assert.equal(loadAutoDraft.json.data.loadedRevisionId, autoDraftRev);
  assert.equal(loadAutoDraft.json.data.loadedOriginActivationGeneration, orgBeforeSwitch.activationGeneration);
  assert.equal(loadAutoDraft.json.data.organization.loadedRevisionId, autoDraftRev);
  assert.equal(loadAutoDraft.json.data.organization.loadedOriginActivationGeneration, orgBeforeSwitch.activationGeneration);

  const orgSnapAuto = await srv.jsonFetch("/api/session-organization");
  assert.equal(orgSnapAuto.status, 200);
  assert.ok(orgSnapAuto.json.data.records.some((r) => r.sessionId === "sid-extra-dirty-a" && r.place === "top"), "dirty A edits restored from automatic draft");

  // GET /api/tabs after restart still carries loadedRevisionId & loadedOriginActivationGeneration!
  await srv.stop();
  srv = await spawnWebui({ root, port, includeCwd: false });
  const tabsFinal = await srv.jsonFetch("/api/tabs");
  assert.equal(tabsFinal.status, 200);
  assert.equal(tabsFinal.json.data.organization.loadedRevisionId, autoDraftRev);
  assert.equal(tabsFinal.json.data.organization.loadedOriginActivationGeneration, orgBeforeSwitch.activationGeneration);
});

test("real HTTP server: replaced identity at same path is skipped inside reservation with warning and zero launch; legacy path-only never infers private choices; degraded store blocks mutations", async (t) => {
  const root = await makeScratchDir("pi-ws-http-safety-");
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = path.join(root, "project");
  const sessions = path.join(root, "sessions");
  await mkdir(project, { recursive: true });
  await mkdir(sessions, { recursive: true });

  const sReplaced = path.join(sessions, "reused-path.jsonl");
  const sGood = path.join(sessions, "good.jsonl");
  const sLegacyPath = path.join(sessions, "legacy-path.jsonl");
  await writeFile(sReplaced, sessionLines({ id: "sid-original", cwd: project, name: "Original" }));
  await writeFile(sGood, sessionLines({ id: "sid-good", cwd: project, name: "Good" }));
  await writeFile(sLegacyPath, sessionLines({ id: "sid-legacy", cwd: project, name: "Legacy" }));
  await delay(40);

  // Seed a pre-existing v1 path-only workspace (no sessionId) in workspaces.json.
  const workspacesFile = path.join(root, "config", "workspaces.json");
  await mkdir(path.dirname(workspacesFile), { recursive: true });
  const legacySaved = await saveWebuiWorkspace({
    id: "ws-legacy-v1",
    name: "Old V1 Workspace",
    tabs: [{
      id: "legacy-tab-1",
      index: 1,
      title: "Legacy Tab",
      titleSource: "explicit",
      conversationStarted: true,
      cwd: project,
      sessionFile: sLegacyPath,
    }],
    groups: [{ title: "Legacy Group", tabIds: ["legacy-tab-1"] }],
    activeTabId: "legacy-tab-1",
  }, workspacesFile);

  const port = await freePort();
  let srv = await spawnWebui({ root, port, includeCwd: false, workspacesFile });
  t.after(() => srv.stop());

  // Open sReplaced + sGood, save workspace, then replace file at sReplaced with a DIFFERENT sessionId!
  await srv.jsonFetch("/api/tabs/history");
  const r1 = await srv.jsonFetch("/api/tabs/history", { method: "POST", body: { sessionPath: sReplaced, sessionId: "sid-original" } });
  const r2 = await srv.jsonFetch("/api/tabs/history", { method: "POST", body: { sessionPath: sGood, sessionId: "sid-good" } });
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);

  // Resumed unknown saved sessions default to Settled; Unsettle both so they belong to the workspace snapshot.
  const t0 = await srv.jsonFetch("/api/tabs");
  const org0 = t0.json.data.organization;
  const snap0 = (await srv.jsonFetch("/api/session-organization")).json.data;
  const revBySid = (sid) => (snap0.records || []).find((r) => r.kind === "saved" && r.sessionId === sid)?.revision ?? 0;
  const unsettleBoth = await srv.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: org0.boot,
      catalogId: org0.catalogId,
      workspaceId: org0.workspaceId,
      activationGeneration: org0.activationGeneration,
      actions: [
        { action: "unsettle", target: { kind: "saved", path: sReplaced, sessionId: "sid-original" }, expectedRevision: revBySid("sid-original") },
        { action: "unsettle", target: { kind: "saved", path: sGood, sessionId: "sid-good" }, expectedRevision: revBySid("sid-good") },
      ],
    },
  });
  assert.equal(unsettleBoth.status, 200, JSON.stringify(unsettleBoth.json));

  const savedRes = await srv.jsonFetch("/api/workspaces", {
    method: "POST",
    body: {
      boot: org0.boot,
      catalogId: org0.catalogId,
      workspaceId: org0.workspaceId,
      activationGeneration: org0.activationGeneration,
      name: "Identity Checked WS",
      groups: [{ title: "Pair", tabIds: [r1.json.data.tab.id, r2.json.data.tab.id] }],
      activeTabId: r1.json.data.tab.id,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
    },
  });
  assert.equal(savedRes.status, 201, JSON.stringify(savedRes.json));
  const checkedWsId = savedRes.json.data.workspace.id;

  // Load legacy v1 path-only workspace first: must load tabs with no inferred private choices.
  const loadLegacy = await srv.jsonFetch(`/api/workspaces/${encodeURIComponent(legacySaved.workspace.id)}/load`, {
    method: "POST",
    body: {
      boot: org0.boot,
      catalogId: org0.catalogId,
      workspaceId: org0.workspaceId,
      activationGeneration: org0.activationGeneration,
      groups: [],
      activeTabId: null,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: t0.json.data.tabs.map((tab) => ({ id: tab.id, actionToken: tab.actionToken })),
    },
  });
  assert.equal(loadLegacy.status, 200, JSON.stringify(loadLegacy.json));
  assert.equal(loadLegacy.json.data.tabs.length, 1);
  assert.equal(loadLegacy.json.data.organization.loadedRevisionId, null);
  assert.equal(loadLegacy.json.data.organization.sourceNamedRevisionId, null);
  const legacyOrgSnap = await srv.jsonFetch("/api/session-organization");
  assert.deepEqual(legacyOrgSnap.json.data.records, [], "legacy path-only load must not infer private choices");

  // Overwrite sReplaced on disk with a REPLACEMENT conversation (different sessionId at same path)!
  await writeFile(sReplaced, sessionLines({ id: "sid-replacement-hijack", cwd: project, name: "Hijack" }));
  await delay(40);

  // Now load Identity Checked WS: sReplaced MUST be skipped with session_identity_mismatch, only sGood launched!
  const tLegacy = await srv.jsonFetch("/api/tabs");
  const orgLegacy = tLegacy.json.data.organization;
  const loadChecked = await srv.jsonFetch(`/api/workspaces/${encodeURIComponent(checkedWsId)}/load`, {
    method: "POST",
    body: {
      boot: orgLegacy.boot,
      catalogId: orgLegacy.catalogId,
      workspaceId: orgLegacy.workspaceId,
      activationGeneration: orgLegacy.activationGeneration,
      groups: [],
      activeTabId: null,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: tLegacy.json.data.tabs.map((tab) => ({ id: tab.id, actionToken: tab.actionToken })),
    },
  });
  assert.equal(loadChecked.status, 200, JSON.stringify(loadChecked.json));
  assert.equal(loadChecked.json.data.partial, true);
  assert.equal(loadChecked.json.data.tabs.length, 1, "replacement file at same path must NOT be launched");
  assert.equal(loadChecked.json.data.tabs[0].organizationTarget?.kind, "saved");
  assert.equal(loadChecked.json.data.tabs[0].organizationTarget?.sessionId, "sid-good");
  assert.ok(
    loadChecked.json.data.warnings.some((w) => w.savedTabId === r1.json.data.tab.id && w.code === "session_identity_mismatch"),
    `must emit session_identity_mismatch warning: ${JSON.stringify(loadChecked.json.data.warnings)}`,
  );
  assert.deepEqual(loadChecked.json.data.groups, [{ title: "Pair", tabIds: [loadChecked.json.data.tabs[0].id] }]);

  // Corrupt store file before restart -> degraded read-only mode blocks workspace saves/deletes/loads BEFORE stopping tabs!
  const catalogId = computeCatalogId({
    sessionRoot: sessions,
    customDir: true,
    flat: true,
    agent: "pi",
    profileDir: srv.agent,
  });
  const storePath = sidebarStoreFile({ agentDir: srv.agent, catalogId });
  await srv.stop();
  await writeFile(storePath, "{ corrupt-store-json", "utf8");
  srv = await spawnWebui({ root, port, includeCwd: true, workspacesFile });

  const degradedTabs = await srv.jsonFetch("/api/tabs");
  assert.equal(degradedTabs.status, 200);
  assert.equal(degradedTabs.json.data.organization.readOnly, true);
  const openTabBefore = degradedTabs.json.data.tabs[0];
  assert.ok(openTabBefore, "degraded mode must still allow ordinary tabs");

  const degradedList = await srv.jsonFetch("/api/workspaces");
  assert.equal(degradedList.status, 200);
  assert.equal(degradedList.json.data.organization.readOnly, true);

  const degradedSave = await srv.jsonFetch("/api/workspaces", { method: "POST", body: { name: "Blocked" } });
  assert.equal(degradedSave.status, 503);
  assert.equal(degradedSave.json.code, "STORE_READ_ONLY");

  const degradedLoad = await srv.jsonFetch(`/api/workspaces/${encodeURIComponent(legacySaved.workspace.id)}/load`, {
    method: "POST",
    body: { replaceOpenTabs: true, autoSaveCurrent: true },
  });
  assert.equal(degradedLoad.status, 503);
  assert.equal(degradedLoad.json.code, "STORE_READ_ONLY");
  assert.equal((await srv.jsonFetch("/api/tabs")).json.data.tabs[0].id, openTabBefore.id, "degraded load must fail before stopping any tab");

  const degradedDelete = await srv.jsonFetch(`/api/workspaces/${encodeURIComponent(legacySaved.workspace.id)}`, { method: "DELETE" });
  assert.equal(degradedDelete.status, 503);
  assert.equal(degradedDelete.json.code, "STORE_READ_ONLY");
});

test("coordinator boundary: partial/failed/conflicting switches, actionToken activity check, competing guards, >30 tabs, 20-name limit, and no stale launch", async (t) => {
  const stopGate = createDeferred();
  const stopReached = createDeferred();
  let gateActive = false;

  const failStopTabIds = new Set();
  const h = await createCoordinatorHarness(t, {
    failStopTabIds,
    renameTabIdOnRestore: true,
    testHooks: {
      beforeStopTabs: async () => {
        if (!gateActive) return;
        stopReached.resolve();
        await stopGate.promise;
      },
    },
  });

  // Seed 32 saved session files for >30 open members test (no truncation!).
  const thirtyTwoPaths = [];
  for (let i = 0; i < WEBUI_WORKSPACE_TAB_LIMIT + 2; i += 1) {
    const file = path.join(h.sessionsDir, `s-${i}.jsonl`);
    await writeFile(file, sessionLines({ id: `sid-${i}`, cwd: h.projectDir, name: `Session ${i}` }));
    thirtyTwoPaths.push({ file, sessionId: `sid-${i}` });
  }
  await delay(30);

  for (let i = 0; i < thirtyTwoPaths.length; i += 1) {
    h.addLiveTab({
      id: `big-${i}`,
      sessionFile: thirtyTwoPaths[i].file,
      sessionId: thirtyTwoPaths[i].sessionId,
      title: `Big ${i}`,
    });
  }

  const org0 = h.identity.publicContext();
  const saved32 = await h.workspaceSvc.saveWorkspace({
    boot: org0.boot,
    catalogId: org0.catalogId,
    workspaceId: org0.workspaceId,
    activationGeneration: org0.activationGeneration,
    name: "Big 32 WS",
    groups: [{ title: "All 32", tabIds: [...h.tabs.keys()] }],
    activeTabId: "big-31",
    hasLocalDraftsHint: false,
    localDraftsDirty: false,
  });
  assert.equal(saved32.workspace.tabCount, 32, "must save all 32 tabs without 30-tab truncation");
  assert.equal(saved32.workspace.v1Compatible, false);
  assert.equal(saved32.workspace.v1IncompatibleReason, "over_tab_limit");

  // Save a small workspace with 2 tabs so we can test conflicts, guards, and partial failures cleanly.
  h.tabs.clear();
  const t1 = h.addLiveTab({ id: "t-1", sessionFile: thirtyTwoPaths[0].file, sessionId: "sid-0", title: "One" });
  const t2 = h.addLiveTab({ id: "t-2", sessionFile: thirtyTwoPaths[1].file, sessionId: "sid-1", title: "Two" });
  const org1 = h.identity.publicContext();
  const savedSmall = await h.workspaceSvc.saveWorkspace({
    boot: org1.boot,
    catalogId: org1.catalogId,
    workspaceId: org1.workspaceId,
    activationGeneration: org1.activationGeneration,
    name: "Small WS",
    groups: [{ title: "Pair", tabIds: ["t-1", "t-2"] }],
    activeTabId: "t-2",
  });
  assert.equal(savedSmall.workspace.tabCount, 2);

  // Fill remaining 18 slots to hit the 20-named limit without eviction.
  for (let i = 0; i < WEBUI_WORKSPACE_LIMIT - 2; i += 1) {
    const c = h.identity.publicContext();
    await h.workspaceSvc.saveWorkspace({
      boot: c.boot,
      catalogId: c.catalogId,
      workspaceId: c.workspaceId,
      activationGeneration: c.activationGeneration,
      name: `Filler-${i}`,
    });
  }
  await assert.rejects(
    h.workspaceSvc.saveWorkspace({ name: "Overflow-21" }),
    (error) => error?.statusCode === 409 && error?.code === "WORKSPACE_LIMIT_REACHED",
  );
  assert.equal((await h.workspaceSvc.listWorkspaces()).workspaces.length, WEBUI_WORKSPACE_LIMIT, "20-name limit must not evict");

  // Stale envelope rejected with 409.
  await assert.rejects(
    h.workspaceSvc.loadWorkspace(saved32.workspace.id, {
      boot: "wrong-boot",
      catalogId: org1.catalogId,
      workspaceId: org1.workspaceId,
      activationGeneration: org1.activationGeneration,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
    }),
    (error) => error?.statusCode === 409 && error?.code === "STALE_BOOT",
  );

  // Activity changed since confirmation -> rejected with 409 ACTIVITY_CHANGED, zero tabs closed!
  const token1Before = h.issueToken(t1);
  const token2Before = h.issueToken(t2);
  t1.working = true;
  await assert.rejects(
    h.workspaceSvc.loadWorkspace(saved32.workspace.id, {
      boot: org1.boot,
      catalogId: org1.catalogId,
      workspaceId: org1.workspaceId,
      activationGeneration: org1.activationGeneration,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [
        { id: "t-1", actionToken: token1Before },
        { id: "t-2", actionToken: token2Before },
      ],
    }),
    (error) => error?.statusCode === 409 && error?.code === "ACTIVITY_CHANGED",
  );
  assert.equal(h.tabs.size, 2, "rejected activity-conflict switch must leave every tab open");
  t1.working = false;

  // Partial stop failure (t-1 stops, t-2 fails to stop) while loading a NAMED workspace:
  // must preserve outgoing draft in automaticDraft and report confirmed closedIds: ["t-1"]!
  const t3 = h.addLiveTab({ id: "t-3", sessionFile: thirtyTwoPaths[2].file, sessionId: "sid-2", title: "Dirty Third" });
  failStopTabIds.add("t-2");
  let partialErr = null;
  try {
    await h.workspaceSvc.loadWorkspace(saved32.workspace.id, {
      boot: org1.boot,
      catalogId: org1.catalogId,
      workspaceId: org1.workspaceId,
      activationGeneration: org1.activationGeneration,
      groups: [{ title: "Dirty Group", tabIds: ["t-1", "t-2", "t-3"] }],
      activeTabId: "t-3",
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [
        { id: "t-1", actionToken: h.issueToken(t1) },
        { id: "t-2", actionToken: h.issueToken(t2) },
        { id: "t-3", actionToken: h.issueToken(t3) },
      ],
    });
  } catch (error) {
    partialErr = error;
  }
  assert.ok(partialErr, "partial stop failure must throw");
  assert.equal(partialErr.statusCode, 500);
  assert.equal(partialErr.code, "WORKSPACE_STOP_FAILED");
  assert.deepEqual(partialErr.data.closedIds.slice().sort(), ["t-1", "t-3"]);
  assert.equal(partialErr.data.savedAutomaticDraft, true, "outgoing workspace must be preserved in automaticDraft on partial failure");
  assert.ok(partialErr.data.automaticDraft?.revisionId);
  const preservedAutoRev = partialErr.data.automaticDraft.revisionId;

  // Now fail stop while loading AUTOMATIC DRAFT itself: MUST keep selected automatic draft intact!
  let autoFailErr = null;
  try {
    await h.workspaceSvc.loadWorkspace("automatic_draft", {
      boot: h.identity.publicContext().boot,
      catalogId: h.identity.publicContext().catalogId,
      workspaceId: h.identity.publicContext().workspaceId,
      activationGeneration: h.identity.publicContext().activationGeneration,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [{ id: "t-2", actionToken: h.issueToken(t2) }],
    });
  } catch (error) {
    autoFailErr = error;
  }
  assert.ok(autoFailErr);
  assert.equal(autoFailErr.data.savedAutomaticDraft, false);
  assert.equal(h.identity.automaticDraftSummary()?.revisionId, preservedAutoRev, "selected automatic draft must remain recoverable after failed stop");
  failStopTabIds.clear();

  // Pause an in-flight switch to verify ALL competing ops & reads are blocked with 409 / 503!
  gateActive = true;
  const switchPromise = h.workspaceSvc.loadWorkspace(saved32.workspace.id, {
    boot: h.identity.publicContext().boot,
    catalogId: h.identity.publicContext().catalogId,
    workspaceId: h.identity.publicContext().workspaceId,
    activationGeneration: h.identity.publicContext().activationGeneration,
    replaceOpenTabs: true,
    autoSaveCurrent: true,
    confirmedTabs: [{ id: "t-2", actionToken: h.issueToken(t2) }],
  });
  await stopReached.promise;
  assert.equal(h.workspaceSvc.isSwitchInProgress(), true);

  // Competing reads return 503 (zero partial state!).
  await assert.rejects(
    h.workspaceSvc.listWorkspaces(),
    (error) => error?.statusCode === 503 && error?.code === "WORKSPACE_SWITCH_IN_PROGRESS",
  );
  const orgGetDuringSwitch = await h.orgHttp.handleGet(new URL("http://127.0.0.1/api/session-organization"));
  assert.equal(orgGetDuringSwitch.statusCode, 503);
  assert.equal(orgGetDuringSwitch.payload.code, "WORKSPACE_SWITCH_IN_PROGRESS");

  // Competing mutations return 409!
  await assert.rejects(
    h.workspaceSvc.loadWorkspace(savedSmall.workspace.id, { replaceOpenTabs: true, autoSaveCurrent: true }),
    (error) => error?.statusCode === 409 && error?.code === "WORKSPACE_SWITCH_IN_PROGRESS",
  );
  await assert.rejects(
    h.workspaceSvc.saveWorkspace({ name: "During Switch" }),
    (error) => error?.statusCode === 409 && error?.code === "WORKSPACE_SWITCH_IN_PROGRESS",
  );
  await assert.rejects(
    h.workspaceSvc.deleteWorkspace(savedSmall.workspace.id),
    (error) => error?.statusCode === 409 && error?.code === "WORKSPACE_SWITCH_IN_PROGRESS",
  );
  const orgPutDuringSwitch = await h.orgHttp.handlePut(
    { headers: { "content-type": "application/json" } },
    JSON.stringify({
      boot: h.identity.publicContext().boot,
      catalogId: h.identity.publicContext().catalogId,
      workspaceId: h.identity.publicContext().workspaceId,
      activationGeneration: h.identity.publicContext().activationGeneration,
      actions: [{ action: "pin", target: { kind: "saved", path: thirtyTwoPaths[0].file, sessionId: "sid-0" }, expectedRevision: 0 }],
    }),
  );
  assert.equal(orgPutDuringSwitch.statusCode, 409);
  assert.equal(orgPutDuringSwitch.payload.code, "WORKSPACE_SWITCH_IN_PROGRESS");

  // Release the switch and verify all 32 tabs restored cleanly with remapped groups & activeTabId!
  gateActive = false;
  stopGate.resolve();
  const loaded32 = await switchPromise;
  assert.equal(loaded32.tabs.length, 32, "must restore all 32 open members");
  assert.equal(loaded32.groups.length, 1);
  assert.equal(loaded32.groups[0].tabIds.length, 32, "group must remap all 32 restored tab IDs");
  assert.equal(loaded32.activeTabId, loaded32.idMap["big-31"]);
  assert.equal(h.launchedHistory.slice(-32).every((entry) => entry.organizationMode === "workspace_restore"), true);

  // Verify leaving UNCHANGED 32-tab named workspace (whose IDs were all renamed to reborn-*)
  // does NOT overwrite the unrelated automaticDraft!
  const autoRevBeforeLeave32 = loaded32.automaticDraft.revisionId;
  assert.ok(autoRevBeforeLeave32);
  const c32 = h.identity.publicContext();
  const loadSmallFrom32 = await h.workspaceSvc.loadWorkspace(savedSmall.workspace.id, {
    boot: c32.boot,
    catalogId: c32.catalogId,
    workspaceId: c32.workspaceId,
    activationGeneration: c32.activationGeneration,
    groups: loaded32.groups,
    activeTabId: loaded32.activeTabId,
    hasLocalDraftsHint: false,
    localDraftsDirty: false,
    replaceOpenTabs: true,
    autoSaveCurrent: true,
    confirmedTabs: loaded32.tabs.map((tab) => ({ id: tab.id, actionToken: tab.actionToken })),
  });
  assert.equal(loadSmallFrom32.savedAutomaticDraft, false, "leaving unchanged 32-tab named workspace with renamed tab IDs must not overwrite automaticDraft");
  assert.equal(loadSmallFrom32.automaticDraft.revisionId, autoRevBeforeLeave32);
  assert.equal(loadSmallFrom32.tabs.length, 2);

  // Verify beforeLaunch guard prevents stale Pi launch if activation advances before spawn!
  const hStale = await createCoordinatorHarness(t, { customDir: true });
  const sStale = path.join(hStale.sessionsDir, "stale-launch.jsonl");
  await writeFile(sStale, sessionLines({ id: "sid-stale", cwd: hStale.projectDir, name: "Stale" }));
  await delay(30);
  const tabStale = hStale.addLiveTab({ id: "t-stale", sessionFile: sStale, sessionId: "sid-stale" });
  const savedStale = await hStale.workspaceSvc.saveWorkspace({ name: "Stale Check WS" });
  hStale.tabs.clear();
  // Simulate an external activation bump right before createTab spawns by wrapping validateTarget.
  const origValidate = hStale.sessionHistory.validateTarget;
  let bumped = false;
  hStale.sessionHistory.validateTarget = async (args) => {
    const res = await origValidate(args);
    if (!bumped) {
      bumped = true;
      const st = await hStale.store.stageWorkspaceSwitch({ targetKind: "new_workspace" });
      await hStale.store.commitWorkspaceSwitch(st.switchId);
    }
    return res;
  };
  const staleRes = await hStale.workspaceSvc.loadWorkspace(savedStale.workspace.id, {});
  assert.equal(staleRes.tabs.length, 0, "stale activation before spawn must NOT launch a Pi tab");
  assert.ok(staleRes.warnings.some((w) => w.savedTabId === tabStale.id && w.code === "tab_create_failed"));
  assert.equal(hStale.launchedHistory.length, 0, "zero Pi processes launched after activation drift");
});

test("real HTTP server: competing creation, Resume, Undo, edits, New (/api/new-session & /new), and reconnect reads rejected during active switch", async (t) => {
  const root = await makeScratchDir("pi-ws-http-guards-");
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = path.join(root, "project");
  const sessions = path.join(root, "sessions");
  await mkdir(project, { recursive: true });
  await mkdir(sessions, { recursive: true });

  const s1 = path.join(sessions, "s1.jsonl");
  await writeFile(s1, sessionLines({ id: "sid-1", cwd: project, name: "S1" }));
  await delay(40);

  // Create a slow-stop wrapper around fake-pi so the workspace switch stays open long enough
  // for real HTTP requests (POST /api/tabs, Resume, Undo, PUT org, POST /api/new-session,
  // POST /api/prompt /new, GET /api/tabs, GET /api/workspaces, GET /api/events) to hit the live server!
  const slowStopWrapper = path.join(root, "slow-stop-pi.mjs");
  const gateFile = path.join(root, "stop-reached");
  const releaseFile = path.join(root, "release-stop");
  await writeFile(slowStopWrapper, `#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
const child = spawn(process.execPath, [${JSON.stringify(fakePiCli)}, ...process.argv.slice(2)], { stdio: "inherit" });
let holding = false;
function holdAndForward(sig) {
  if (holding) return;
  holding = true;
  writeFileSync(${JSON.stringify(gateFile)}, "1");
  const poll = setInterval(() => {
    if (existsSync(${JSON.stringify(releaseFile)})) {
      clearInterval(poll);
      child.kill(sig);
    }
  }, 20);
  setTimeout(() => { clearInterval(poll); child.kill("SIGKILL"); }, 8_000).unref();
}
process.on("SIGTERM", () => holdAndForward("SIGTERM"));
process.on("SIGINT", () => holdAndForward("SIGINT"));
child.on("exit", (code) => process.exit(code ?? 0));
`, { mode: 0o755 });

  const port = await freePort();
  const srv = await spawnWebui({
    root,
    port,
    includeCwd: true,
    extraArgs: [],
    extraEnv: {},
  });
  t.after(() => srv.stop());

  // Use a second server using slowStopWrapper so we control exact stop timing deterministically.
  await srv.stop();
  const port2 = await freePort();
  const slowSrv = await (async () => {
    const args = [
      serverScript,
      "--cwd", project,
      "--host", "127.0.0.1",
      "--port", String(port2),
      "--pi", slowStopWrapper,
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
        HOME: path.join(root, "home"),
        USERPROFILE: path.join(root, "home"),
        XDG_CONFIG_HOME: path.join(root, "config"),
        XDG_CACHE_HOME: path.join(root, "cache"),
        XDG_STATE_HOME: path.join(root, "state"),
        PI_OFFLINE: "1",
        PI_CODING_AGENT_DIR: path.join(root, "agent"),
        PI_SESSION_SUMMARY_CONFIG_FILE: path.join(root, "session-summary.json"),
        PI_WEBUI_SETTINGS_FILE: path.join(root, "settings.json"),
        PI_WEBUI_WORKSPACES_FILE: path.join(root, "config", "workspaces.json"),
        PI_WEBUI_UPDATE_TEST_HOME: path.join(root, "coord"),
        PI_WEBUI_RPC_SUPERVISOR: "0",
      },
    });
    const baseURL = `http://127.0.0.1:${port2}`;
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline && child.exitCode === null) {
      try {
        const res = await fetch(`${baseURL}/api/health`, { signal: AbortSignal.timeout(1_500) });
        if (res.ok && (await res.json())?.data?.startupReady !== false) break;
      } catch { /* booting */ }
      await delay(50);
    }
    return {
      baseURL,
      async jsonFetch(pathname, { method = "GET", body } = {}) {
        const res = await fetch(`${baseURL}${pathname}`, {
          method,
          headers: body !== undefined ? { "content-type": "application/json" } : undefined,
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(8_000),
        });
        return { status: res.status, json: await res.json().catch(() => null) };
      },
      async stop() {
        await writeFile(releaseFile, "1").catch(() => {});
        if (child.exitCode !== null) return;
        const exited = new Promise((resolve) => child.once("exit", resolve));
        try { process.kill(-child.pid, "SIGINT"); } catch { child.kill("SIGINT"); }
        await Promise.race([exited, delay(5_000)]);
        if (child.exitCode === null) {
          try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
          await exited;
        }
      },
    };
  })();
  t.after(() => slowSrv.stop());

  // Save a zero-tab target workspace.
  const t0 = await slowSrv.jsonFetch("/api/tabs");
  const org0 = t0.json.data.organization;
  const openTab = t0.json.data.tabs[0];
  await slowSrv.jsonFetch("/api/tabs/history");
  const savedTarget = await slowSrv.jsonFetch("/api/workspaces", {
    method: "POST",
    body: {
      boot: org0.boot,
      catalogId: org0.catalogId,
      workspaceId: org0.workspaceId,
      activationGeneration: org0.activationGeneration,
      name: "Target WS",
      groups: [],
      activeTabId: openTab.id,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
    },
  });
  assert.equal(savedTarget.status, 201);

  // Start workspace switch (will pause inside stopping openTab).
  const switchReq = slowSrv.jsonFetch(`/api/workspaces/${encodeURIComponent(savedTarget.json.data.workspace.id)}/load`, {
    method: "POST",
    body: {
      boot: org0.boot,
      catalogId: org0.catalogId,
      workspaceId: org0.workspaceId,
      activationGeneration: org0.activationGeneration,
      groups: [],
      activeTabId: openTab.id,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [{ id: openTab.id, actionToken: openTab.actionToken }],
    },
  });

  // Wait until the wrapper signals the stop is actively running.
  const waitDeadline = Date.now() + 8_000;
  let reached = false;
  while (Date.now() < waitDeadline) {
    try {
      await readFile(gateFile, "utf8");
      reached = true;
      break;
    } catch {
      await delay(30);
    }
  }
  assert.equal(reached, true, "slow-stop wrapper must pause inside workspace switch stop phase");

  // Exercise EVERY competing guard while switch is actively in progress!
  const [
    tabsDuring,
    workspacesDuring,
    orgGetDuring,
    historyGetDuring,
    eventsDuring,
    createDuring,
    resumeHistoryDuring,
    resumeSwitchDuring,
    undoDuring,
    orgPutDuring,
    newSessionDuring,
    slashNewDuring,
    secondSwitchDuring,
  ] = await Promise.all([
    slowSrv.jsonFetch("/api/tabs"),
    slowSrv.jsonFetch("/api/workspaces"),
    slowSrv.jsonFetch("/api/session-organization"),
    slowSrv.jsonFetch("/api/tabs/history"),
    slowSrv.jsonFetch(`/api/events?tab=${encodeURIComponent(openTab.id)}`),
    slowSrv.jsonFetch("/api/tabs", { method: "POST", body: { cwd: project } }),
    slowSrv.jsonFetch("/api/tabs/history", { method: "POST", body: { sessionPath: s1, sessionId: "sid-1" } }),
    slowSrv.jsonFetch("/api/switch-session", { method: "POST", body: { tab: openTab.id, sessionPath: s1 } }),
    slowSrv.jsonFetch("/api/tabs/reopen", { method: "POST", body: { id: "any-closed-id" } }),
    slowSrv.jsonFetch("/api/session-organization", {
      method: "PUT",
      body: {
        boot: org0.boot,
        catalogId: org0.catalogId,
        workspaceId: org0.workspaceId,
        activationGeneration: org0.activationGeneration,
        actions: [{ action: "pin", target: { kind: "saved", path: s1, sessionId: "sid-1" }, expectedRevision: 0 }],
      },
    }),
    slowSrv.jsonFetch("/api/new-session", { method: "POST", body: { tab: openTab.id } }),
    slowSrv.jsonFetch("/api/prompt", { method: "POST", body: { tab: openTab.id, message: "/new" } }),
    slowSrv.jsonFetch(`/api/workspaces/${encodeURIComponent(savedTarget.json.data.workspace.id)}/load`, {
      method: "POST",
      body: { replaceOpenTabs: true, autoSaveCurrent: true },
    }),
  ]);

  // All reads return retryable 503 with zero partial state!
  for (const [label, res] of [
    ["GET /api/tabs", tabsDuring],
    ["GET /api/workspaces", workspacesDuring],
    ["GET /api/session-organization", orgGetDuring],
    ["GET /api/tabs/history", historyGetDuring],
    ["GET /api/events", eventsDuring],
  ]) {
    assert.equal(res.status, 503, `${label} must return 503 during switch, got ${res.status}`);
    assert.equal(res.json?.code, "WORKSPACE_SWITCH_IN_PROGRESS", `${label} must report WORKSPACE_SWITCH_IN_PROGRESS`);
  }

  // All competing mutations return 409 WORKSPACE_SWITCH_IN_PROGRESS!
  for (const [label, res] of [
    ["POST /api/tabs", createDuring],
    ["POST /api/tabs/history", resumeHistoryDuring],
    ["POST /api/switch-session", resumeSwitchDuring],
    ["POST /api/tabs/reopen", undoDuring],
    ["PUT /api/session-organization", orgPutDuring],
    ["POST /api/new-session", newSessionDuring],
    ["POST /api/prompt /new", slashNewDuring],
    ["POST /api/workspaces/:id/load", secondSwitchDuring],
  ]) {
    assert.equal(res.status, 409, `${label} must return 409 during switch, got ${res.status} (${JSON.stringify(res.json)})`);
    assert.equal(res.json?.code, "WORKSPACE_SWITCH_IN_PROGRESS", `${label} must report WORKSPACE_SWITCH_IN_PROGRESS`);
  }

  // Release the stop and verify the switch finishes cleanly and reconnect GET /api/tabs succeeds!
  await writeFile(releaseFile, "1");
  const switchDone = await switchReq;
  assert.equal(switchDone.status, 200, JSON.stringify(switchDone.json));
  assert.equal(switchDone.json.data.tabs.length, 1);
  const afterReconnect = await slowSrv.jsonFetch("/api/tabs");
  assert.equal(afterReconnect.status, 200);
  assert.equal(afterReconnect.json.data.organization.activationGeneration, org0.activationGeneration + 1);
});
