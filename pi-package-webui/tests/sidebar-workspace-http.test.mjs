import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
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
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = new Promise((resolve) => child.once("exit", resolve));
    if (isWindows) {
      child.kill("SIGINT");
    } else {
      try { process.kill(-child.pid, "SIGINT"); } catch { child.kill("SIGINT"); }
    }
    await Promise.race([exited, delay(5_000, undefined, { ref: false })]);
    if (child.exitCode === null && child.signalCode === null) {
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
  existingDir = null,
  onStopTab = null,
  onBeforeSpawn = null,
  createTabOverride = null,
  onDiscardTab = null,
  testHooks = {},
} = {}) {
  const dir = existingDir || await makeScratchDir("pi-ws-coord-");
  if (!existingDir) {
    t.after(() => rm(dir, { recursive: true, force: true }));
  }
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
  const discardedTabIds = [];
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
      verifiedSaved: Object.hasOwn(props, "verifiedSaved")
        ? props.verifiedSaved
        : (tab.sessionFile && tab.sessionId ? { path: tab.sessionFile, sessionId: tab.sessionId } : null),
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
    listTabs: () => [...tabs.values()].map((tab) => {
      const promotedFromToken = identity.promotedFromTokenForTab(tab);
      return {
        id: tab.id,
        index: tab.index,
        title: tab.title,
        cwd: tab.cwd,
        sessionFile: tab.sessionFile,
        sessionId: tab.sessionId,
        organizationTarget: identity.targetForTab(tab),
        ...(promotedFromToken ? { organizationPromotedFromToken: promotedFromToken } : {}),
        actionToken: issueToken(tab),
      };
    }),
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
        const preStopIdentity = identity.captureTabIdentitySnapshot(tab);
        const preStopSessionFile = tab.sessionFile || null;
        const preStopSessionId = tab.sessionId || null;
        await onStopTab?.(tab, { reason, preStopIdentity });
        events.push({ type: "webui_tab_closing", tabId: tab.id, tabTitle: tab.title, reason });
        identity.clearTab(tab);
        tabs.delete(id);
        closed.push({
          id: tab.id,
          closedSessionFile: tab.sessionFile,
          closedLifecycle: {
            tabId: tab.id,
            reason,
            preStopIdentity,
            preStopSessionFile,
            preStopSessionId,
          },
        });
        if (tab.sessionFile) closedSessions.push({ id: tab.id, sessionPath: tab.sessionFile });
      }
      return { closed, closedSessions, failed };
    },
    openSessionOnce: (file, launch, opts) => sessionHistory.openOnce(file, launch, opts),
    resolveNoProjectWorkspace: async () => ({}),
    resolveCwd: async (cwd) => cwd || projectDir,
    statPath: async () => ({ isFile: () => true }),
    createTab: async (opts) => {
      if (typeof createTabOverride === "function") {
        return createTabOverride(opts, { addLiveTab, tabs, identity, launchedHistory });
      }
      opts.beforeLaunch?.({ phase: "prepare", cwd: opts.cwd, sessionFile: opts.sessionFile });
      await onBeforeSpawn?.(opts);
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
    discardTab: async (tab) => {
      if (!tab || tabs.get(tab.id) !== tab) return;
      discardedTabIds.push(tab.id);
      await onDiscardTab?.(tab);
      tab.closing = true;
      identity.clearTab(tab);
      if (tabs.get(tab.id) === tab) tabs.delete(tab.id);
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
    discardedTabIds,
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

  // Capture authoritative tabs after save (post-prime) so confirmation tokens match current verified state.
  const tBeforeLegacy = await srv.jsonFetch("/api/tabs");
  assert.equal(tBeforeLegacy.status, 200);
  const orgBeforeLegacy = tBeforeLegacy.json.data.organization;
  assert.equal(orgBeforeLegacy.boot, org0.boot);
  assert.equal(orgBeforeLegacy.catalogId, org0.catalogId);
  assert.equal(orgBeforeLegacy.workspaceId, org0.workspaceId);
  assert.equal(orgBeforeLegacy.activationGeneration, org0.activationGeneration);
  assert.deepEqual(
    tBeforeLegacy.json.data.tabs.map((tab) => ({
      id: tab.id,
      kind: tab.organizationTarget?.kind,
      sessionId: tab.organizationTarget?.sessionId,
    })),
    [
      { id: r1.json.data.tab.id, kind: "saved", sessionId: "sid-original" },
      { id: r2.json.data.tab.id, kind: "saved", sessionId: "sid-good" },
    ],
    "authoritative tabs after save must still match the intended verified identities before confirming load",
  );

  // Load legacy v1 path-only workspace first: must load tabs with no inferred private choices.
  const loadLegacy = await srv.jsonFetch(`/api/workspaces/${encodeURIComponent(legacySaved.workspace.id)}/load`, {
    method: "POST",
    body: {
      boot: orgBeforeLegacy.boot,
      catalogId: orgBeforeLegacy.catalogId,
      workspaceId: orgBeforeLegacy.workspaceId,
      activationGeneration: orgBeforeLegacy.activationGeneration,
      groups: [],
      activeTabId: null,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: tBeforeLegacy.json.data.tabs.map((tab) => ({ id: tab.id, actionToken: tab.actionToken })),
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

  // Ensure the restored legacy tab finishes startup priming before capturing its authoritative confirmation token.
  const legacyState = await srv.jsonFetch(`/api/state?tab=${encodeURIComponent(loadLegacy.json.data.tabs[0].id)}`);
  assert.equal(legacyState.status, 200);

  // Now load Identity Checked WS: sReplaced MUST be skipped with session_identity_mismatch, only sGood launched!
  const tLegacy = await srv.jsonFetch("/api/tabs");
  assert.equal(tLegacy.status, 200);
  assert.equal(tLegacy.json.data.tabs.length, 1);
  assert.equal(tLegacy.json.data.tabs[0].id, loadLegacy.json.data.tabs[0].id);
  assert.equal(tLegacy.json.data.tabs[0].sessionFile, sLegacyPath);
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
        if (child.exitCode !== null || child.signalCode !== null) return;
        const exited = new Promise((resolve) => child.once("exit", resolve));
        try { process.kill(-child.pid, "SIGINT"); } catch { child.kill("SIGINT"); }
        await Promise.race([exited, delay(5_000, undefined, { ref: false })]);
        if (child.exitCode === null && child.signalCode === null) {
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

  // Capture authoritative tabs after save (post-prime) so confirmation token matches current verified state.
  const tBeforeSwitch = await slowSrv.jsonFetch("/api/tabs");
  assert.equal(tBeforeSwitch.status, 200);
  const orgBeforeSwitch = tBeforeSwitch.json.data.organization;
  assert.equal(orgBeforeSwitch.boot, org0.boot);
  assert.equal(orgBeforeSwitch.catalogId, org0.catalogId);
  assert.equal(orgBeforeSwitch.workspaceId, org0.workspaceId);
  assert.equal(orgBeforeSwitch.activationGeneration, org0.activationGeneration);
  assert.equal(tBeforeSwitch.json.data.tabs.length, 1);
  const openTabBeforeSwitch = tBeforeSwitch.json.data.tabs[0];
  assert.equal(openTabBeforeSwitch.id, openTab.id);
  assert.deepEqual(openTabBeforeSwitch.organizationTarget, openTab.organizationTarget);

  // Start workspace switch (will pause inside stopping openTab).
  const switchReq = slowSrv.jsonFetch(`/api/workspaces/${encodeURIComponent(savedTarget.json.data.workspace.id)}/load`, {
    method: "POST",
    body: {
      boot: orgBeforeSwitch.boot,
      catalogId: orgBeforeSwitch.catalogId,
      workspaceId: orgBeforeSwitch.workspaceId,
      activationGeneration: orgBeforeSwitch.activationGeneration,
      groups: [],
      activeTabId: openTabBeforeSwitch.id,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [{ id: openTabBeforeSwitch.id, actionToken: openTabBeforeSwitch.actionToken }],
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
  assert.equal(tabsDuring.json?.data?.retryable, true, "GET /api/tabs 503 during switch must be marked retryable");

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

test("coordinator: exit-flushed saved conversation promotes staged outgoing member + pin/placement/composer continuity before commit, rejects path-only and replacement, and handles partial stop + promotion failures", async (t) => {
  let preCommitDiskDoc = null;
  const failStopTabIds = new Set();
  const flushActions = new Map();

  const h = await createCoordinatorHarness(t, {
    renameTabIdOnRestore: true,
    failStopTabIds,
    onStopTab: async (tab) => {
      const fn = flushActions.get(tab.id);
      if (fn) await fn(tab);
    },
    testHooks: {
      beforeCommitSwitch: async () => {
        preCommitDiskDoc = JSON.parse(await readFile(h.store.storageFile, "utf8"));
      },
    },
  });

  // Save an empty target workspace to switch to.
  const targetWs = await h.workspaceSvc.saveWorkspace({
    name: "Empty Target",
    hasLocalDraftsHint: true,
  });

  // 1. Exit-flushed unsaved tab (pre-stop file + sessionId known, file does NOT exist yet on disk!).
  const flushFile = path.join(h.sessionsDir, "exit-flush.jsonl");
  const tFlush = h.addLiveTab({
    id: "t-flush",
    title: "Exit Flushed",
    sessionFile: flushFile,
    sessionId: "sid-flush-1",
    conversationStarted: false,
    verifiedSaved: null,
  });
  await h.identity.recordNewLiveTab(tFlush);
  const flushTarget = h.identity.targetForTab(tFlush);
  assert.equal(flushTarget.kind, "transient");
  const flushToken = flushTarget.token;

  // Pin tFlush while it is still transient.
  const ctx0 = h.identity.publicContext();
  const pinRes = await h.store.applyActions({
    boot: ctx0.boot,
    catalogId: ctx0.catalogId,
    workspaceId: ctx0.workspaceId,
    activationGeneration: ctx0.activationGeneration,
    actions: [{ action: "pin", target: flushTarget, expectedRevision: 1 }],
  });
  assert.equal(pinRes.ok, true);
  assert.equal(pinRes.results[0].record.pinOrder, 1);

  // 2. Path-only unsaved tab (has sessionFile, NO sessionId) -> MUST NEVER bind by path alone!
  const pathOnlyFile = path.join(h.sessionsDir, "path-only.jsonl");
  const tPathOnly = h.addLiveTab({
    id: "t-path-only",
    title: "Path Only",
    sessionFile: pathOnlyFile,
    sessionId: null,
    conversationStarted: false,
    verifiedSaved: null,
  });
  await h.identity.recordNewLiveTab(tPathOnly);
  const pathOnlyToken = h.identity.targetForTab(tPathOnly).token;

  // 3. Replacement-at-path unsaved tab (pre-stop sessionId "sid-orig", replacement file has "sid-evil") -> MUST NEVER bind!
  const replacedFile = path.join(h.sessionsDir, "replaced-on-exit.jsonl");
  const tReplaced = h.addLiveTab({
    id: "t-replaced",
    title: "Replaced On Exit",
    sessionFile: replacedFile,
    sessionId: "sid-orig",
    conversationStarted: false,
    verifiedSaved: null,
  });
  await h.identity.recordNewLiveTab(tReplaced);
  const replacedToken = h.identity.targetForTab(tReplaced).token;

  flushActions.set("t-flush", async () => {
    await writeFile(flushFile, sessionLines({ id: "sid-flush-1", cwd: h.projectDir, name: "Exit Flushed" }));
  });
  flushActions.set("t-path-only", async () => {
    await writeFile(pathOnlyFile, sessionLines({ id: "sid-path-only", cwd: h.projectDir, name: "Path Only" }));
  });
  flushActions.set("t-replaced", async () => {
    await writeFile(replacedFile, sessionLines({ id: "sid-evil", cwd: h.projectDir, name: "Evil Replacement" }));
  });

  const ctx1 = h.identity.publicContext();
  const switchRes = await h.workspaceSvc.loadWorkspace(targetWs.workspace.id, {
    boot: ctx1.boot,
    catalogId: ctx1.catalogId,
    workspaceId: ctx1.workspaceId,
    activationGeneration: ctx1.activationGeneration,
    groups: [{ title: "Exit Group", tabIds: ["t-flush", "t-path-only", "t-replaced"] }],
    activeTabId: "t-flush",
    replaceOpenTabs: true,
    autoSaveCurrent: true,
    confirmedTabs: [
      { id: "t-flush", actionToken: h.issueToken(tFlush) },
      { id: "t-path-only", actionToken: h.issueToken(tPathOnly) },
      { id: "t-replaced", actionToken: h.issueToken(tReplaced) },
    ],
  });

  // Persisted BEFORE commitWorkspaceSwitch!
  assert.ok(preCommitDiskDoc?.pendingSwitch?.stagedAutomaticDraft, "pendingSwitch must persist promoted stagedAutomaticDraft before commit");
  const preCommitFlushMember = preCommitDiskDoc.pendingSwitch.stagedAutomaticDraft.snapshot.openMembers.find((m) => m.id === "t-flush");
  assert.equal(preCommitFlushMember.sessionId, "sid-flush-1", "t-flush must be promoted on disk before commit");
  assert.equal(preCommitFlushMember.liveToken, flushToken, "promoted member retains liveToken for private composer continuity");
  const preCommitPathOnly = preCommitDiskDoc.pendingSwitch.stagedAutomaticDraft.snapshot.openMembers.find((m) => m.id === "t-path-only");
  assert.equal(preCommitPathOnly.sessionId, undefined, "path-only tab must never bind by path alone");
  const preCommitReplaced = preCommitDiskDoc.pendingSwitch.stagedAutomaticDraft.snapshot.openMembers.find((m) => m.id === "t-replaced");
  assert.equal(preCommitReplaced.sessionId, undefined, "replacement file with different sessionId must never bind");

  assert.equal(switchRes.savedAutomaticDraft, true);
  assert.equal(switchRes.outgoingPromotions?.length, 1);
  assert.equal(switchRes.outgoingPromotions[0].tabId, "t-flush");
  assert.equal(switchRes.outgoingPromotions[0].previousToken, flushToken);
  assert.equal(switchRes.outgoingPromotions[0].target.sessionId, "sid-flush-1");

  // Load Automatic draft and verify:
  // - t-flush restores as the VERIFIED SAVED session (NOT a fresh blank session!)
  // - retains pin + top placement on the saved record (no dead transient record!)
  // - preserves restoredConversationKey + organizationPromotedFromToken for private composer continuity!
  // - t-path-only and t-replaced stay unsaved (transient tokens preserved, no false binding!)
  const ctx2 = h.identity.publicContext();
  const restoredAuto = await h.workspaceSvc.loadWorkspace("automatic_draft", {
    boot: ctx2.boot,
    catalogId: ctx2.catalogId,
    workspaceId: ctx2.workspaceId,
    activationGeneration: ctx2.activationGeneration,
    replaceOpenTabs: true,
    autoSaveCurrent: true,
  });
  const restoredFlushTab = restoredAuto.tabs.find((tab) => tab.organizationTarget?.kind === "saved" && tab.organizationTarget.sessionId === "sid-flush-1");
  assert.ok(restoredFlushTab, "exit-flushed conversation must restore as verified saved session, not fresh blank");
  assert.equal(restoredFlushTab.organizationPromotedFromToken, flushToken, "restored exit-flushed tab must preserve prior transient token for private composer continuity");
  const flushLaunch = h.launchedHistory.find((entry) => entry.assignedId === restoredFlushTab.id);
  assert.equal(flushLaunch?.sessionId, "sid-flush-1");
  assert.equal(flushLaunch?.restoredConversationKey, flushToken);

  const orgSnapAfterRestore = h.store.getSnapshot({ hiddenPathKeys: new Set() });
  const savedFlushRec = orgSnapAfterRestore.records.find((r) => r.kind === "saved" && r.sessionId === "sid-flush-1");
  assert.ok(savedFlushRec && savedFlushRec.place === "top" && savedFlushRec.pinOrder === 1, "pin and top placement must survive exit-flush promotion");
  assert.equal(orgSnapAfterRestore.records.some((r) => r.kind === "transient" && r.token === flushToken), false, "promoted transient record must not linger");

  const restoredPathOnlyTab = restoredAuto.tabs.find((tab) => tab.organizationTarget?.kind === "transient" && tab.organizationTarget.token === pathOnlyToken);
  const restoredReplacedTab = restoredAuto.tabs.find((tab) => tab.organizationTarget?.kind === "transient" && tab.organizationTarget.token === replacedToken);
  assert.ok(restoredPathOnlyTab, "path-only tab must stay unsaved");
  assert.ok(restoredReplacedTab, "replacement-at-path tab must stay unsaved");

  // 4. Partial stop failure: one tab stops and flushes on exit, second tab fails to stop.
  //    Must promote stopped tab into BOTH activeWorkingCopy AND preserved automaticDraft!
  h.tabs.clear();
  flushActions.clear();
  const partialFlushFile = path.join(h.sessionsDir, "partial-flush.jsonl");
  const tPartialFlush = h.addLiveTab({
    id: "t-partial-flush",
    title: "Partial Flush",
    sessionFile: partialFlushFile,
    sessionId: "sid-partial-flush",
    conversationStarted: false,
    verifiedSaved: null,
  });
  await h.identity.recordNewLiveTab(tPartialFlush);
  const partialFlushTarget = h.identity.targetForTab(tPartialFlush);
  const ctxP0 = h.identity.publicContext();
  await h.store.applyActions({
    boot: ctxP0.boot,
    catalogId: ctxP0.catalogId,
    workspaceId: ctxP0.workspaceId,
    activationGeneration: ctxP0.activationGeneration,
    actions: [{ action: "pin", target: partialFlushTarget, expectedRevision: 1 }],
  });
  const tStuck = h.addLiveTab({
    id: "t-stuck",
    title: "Stuck Tab",
    conversationStarted: false,
    verifiedSaved: null,
  });
  failStopTabIds.add("t-stuck");
  flushActions.set("t-partial-flush", async () => {
    await writeFile(partialFlushFile, sessionLines({ id: "sid-partial-flush", cwd: h.projectDir, name: "Partial Flush" }));
  });

  const ctxP1 = h.identity.publicContext();
  let partialErr = null;
  try {
    await h.workspaceSvc.loadWorkspace(targetWs.workspace.id, {
      boot: ctxP1.boot,
      catalogId: ctxP1.catalogId,
      workspaceId: ctxP1.workspaceId,
      activationGeneration: ctxP1.activationGeneration,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [
        { id: "t-partial-flush", actionToken: h.issueToken(tPartialFlush) },
        { id: "t-stuck", actionToken: h.issueToken(tStuck) },
      ],
    });
  } catch (error) {
    partialErr = error;
  }
  assert.ok(partialErr);
  assert.equal(partialErr.statusCode, 500);
  assert.equal(partialErr.code, "WORKSPACE_STOP_FAILED");
  assert.deepEqual(partialErr.data.closedIds, ["t-partial-flush"]);
  assert.equal(partialErr.data.savedAutomaticDraft, true);
  assert.equal(partialErr.data.outgoingPromotions?.[0]?.target?.sessionId, "sid-partial-flush");
  assert.ok(
    h.store.getSnapshot({ hiddenPathKeys: new Set() }).records.some((r) => r.kind === "saved" && r.sessionId === "sid-partial-flush" && r.pinOrder > 0),
    "activeWorkingCopy must retain promoted saved pin after partial stop failure",
  );
  failStopTabIds.clear();

  // 5. Promotion persistence failure after all tabs stop must abort pendingSwitch cleanly instead of committing unpromoted draft or wedging!
  h.tabs.clear();
  flushActions.clear();
  const promoFailFile = path.join(h.sessionsDir, "promo-fail.jsonl");
  const tPromoFail = h.addLiveTab({
    id: "t-promo-fail",
    title: "Promo Fail",
    sessionFile: promoFailFile,
    sessionId: "sid-promo-fail",
    conversationStarted: false,
    verifiedSaved: null,
  });
  await h.identity.recordNewLiveTab(tPromoFail);
  flushActions.set("t-promo-fail", async () => {
    await writeFile(promoFailFile, sessionLines({ id: "sid-promo-fail", cwd: h.projectDir, name: "Promo Fail" }));
  });
  const origPromote = h.store.promotePendingSwitchOutgoingMembers;
  h.store.promotePendingSwitchOutgoingMembers = async () => {
    throw Object.assign(new Error("Simulated lock timeout during promotion"), { code: "LOCK_TIMEOUT", statusCode: 503 });
  };
  const ctxPF = h.identity.publicContext();
  let promoFailErr = null;
  try {
    await h.workspaceSvc.loadWorkspace(targetWs.workspace.id, {
      boot: ctxPF.boot,
      catalogId: ctxPF.catalogId,
      workspaceId: ctxPF.workspaceId,
      activationGeneration: ctxPF.activationGeneration,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [{ id: "t-promo-fail", actionToken: h.issueToken(tPromoFail) }],
    });
  } catch (error) {
    promoFailErr = error;
  } finally {
    h.store.promotePendingSwitchOutgoingMembers = origPromote;
  }
  assert.ok(promoFailErr);
  assert.equal(promoFailErr.statusCode, 503);
  assert.equal(promoFailErr.code, "LOCK_TIMEOUT");
  assert.deepEqual(promoFailErr.data.closedIds, ["t-promo-fail"]);
  assert.equal(h.identity.publicContext().activationGeneration, ctxPF.activationGeneration, "failed promotion must not commit unpromoted switch");
  // Verify pendingSwitch was aborted cleanly (subsequent save/switch is not wedged by SWITCH_IN_PROGRESS).
  const notWedged = await h.workspaceSvc.loadWorkspace(targetWs.workspace.id, {
    boot: ctxPF.boot,
    catalogId: ctxPF.catalogId,
    workspaceId: ctxPF.workspaceId,
    activationGeneration: ctxPF.activationGeneration,
    replaceOpenTabs: true,
    autoSaveCurrent: true,
  });
  assert.equal(notWedged.organization.activationGeneration, ctxPF.activationGeneration + 1);
});

test("coordinator: GET /api/tabs readConsistentTabsSnapshot rejects in-flight, completed A->B, and completed A->B->A switches with retryable 503, and builds authoritative workspaceLayout", async (t) => {
  const h = await createCoordinatorHarness(t, { renameTabIdOnRestore: true });

  const s1 = path.join(h.sessionsDir, "layout-1.jsonl");
  const s2 = path.join(h.sessionsDir, "layout-2.jsonl");
  const sHidden = path.join(h.sessionsDir, "layout-hidden.jsonl");
  const missingCwd = path.join(h.dir, "vanished-folder");
  await mkdir(missingCwd, { recursive: true });
  await writeFile(s1, sessionLines({ id: "sid-layout-1", cwd: h.projectDir, name: "Layout 1" }));
  await writeFile(s2, sessionLines({ id: "sid-layout-2", cwd: h.projectDir, name: "Layout 2" }));
  await writeFile(sHidden, sessionLines({ id: "sid-layout-hidden", cwd: missingCwd, name: "Hidden Layout" }));
  await delay(30);

  const tab1 = h.addLiveTab({ id: "orig-1", sessionFile: s1, sessionId: "sid-layout-1", title: "L1" });
  const tab2 = h.addLiveTab({ id: "orig-2", sessionFile: s2, sessionId: "sid-layout-2", title: "L2" });
  const tabHidden = h.addLiveTab({ id: "orig-hidden", sessionFile: sHidden, sessionId: "sid-layout-hidden", title: "Hidden" });

  const org0 = h.identity.publicContext();
  const savedA = await h.workspaceSvc.saveWorkspace({
    boot: org0.boot,
    catalogId: org0.catalogId,
    workspaceId: org0.workspaceId,
    activationGeneration: org0.activationGeneration,
    name: "WS-A",
    groups: [{ title: "Alpha", tabIds: ["orig-1", "orig-2", "orig-hidden"] }],
    activeTabId: "orig-2",
  });
  const savedB = await h.workspaceSvc.saveWorkspace({
    boot: org0.boot,
    catalogId: org0.catalogId,
    workspaceId: org0.workspaceId,
    activationGeneration: org0.activationGeneration,
    name: "WS-B",
    groups: [{ title: "Beta", tabIds: ["orig-1"] }],
    activeTabId: "orig-1",
  });

  // Delete missingCwd so sHidden becomes hidden on restore!
  await rm(missingCwd, { recursive: true, force: true });

  // 0. Race: switch STARTS and is STILL in progress when readConsistentTabsSnapshot finishes awaiting!
  const inFlightSwitchGate = createDeferred();
  const inFlightSwitchEntered = createDeferred();
  const hInFlight = await createCoordinatorHarness(t, {
    testHooks: {
      beforeStopTabs: async () => {
        inFlightSwitchEntered.resolve();
        await inFlightSwitchGate.promise;
      },
    },
  });
  const tIf = hInFlight.addLiveTab({ id: "t-if", sessionFile: s1, sessionId: "sid-layout-1", title: "IF" });
  const wsIf = await hInFlight.workspaceSvc.saveWorkspace({ name: "IF Target", hasLocalDraftsHint: true });
  const pauseIf = createDeferred();
  const enteredIf = createDeferred();
  const readWhileSwitchInFlight = hInFlight.workspaceSvc.readConsistentTabsSnapshot(async () => {
    enteredIf.resolve();
    await pauseIf.promise;
    return [{ id: tIf.id }];
  });
  await enteredIf.promise;
  const ctxIf = hInFlight.identity.publicContext();
  const swIfPromise = hInFlight.workspaceSvc.loadWorkspace(wsIf.workspace.id, {
    boot: ctxIf.boot,
    catalogId: ctxIf.catalogId,
    workspaceId: ctxIf.workspaceId,
    activationGeneration: ctxIf.activationGeneration,
    replaceOpenTabs: true,
    autoSaveCurrent: true,
    confirmedTabs: [{ id: tIf.id, actionToken: hInFlight.issueToken(tIf) }],
  });
  await inFlightSwitchEntered.promise;
  pauseIf.resolve();
  await assert.rejects(
    readWhileSwitchInFlight,
    (err) => err?.statusCode === 503 && err?.code === "WORKSPACE_SWITCH_IN_PROGRESS" && err?.data?.retryable === true,
    "in-flight switch started during reconciliation await must reject with retryable 503",
  );
  inFlightSwitchGate.resolve();
  await swIfPromise;

  // 1. Race: switch A -> B finishes COMPLETELY while readConsistentTabsSnapshot awaits reconciliation!
  const pauseAB = createDeferred();
  const enteredAB = createDeferred();
  const readDuringAB = h.workspaceSvc.readConsistentTabsSnapshot(async () => {
    enteredAB.resolve();
    await pauseAB.promise;
    return [...h.tabs.values()].map((tab) => ({ id: tab.id }));
  });
  await enteredAB.promise;
  const ctxBeforeB = h.identity.publicContext();
  const loadB = await h.workspaceSvc.loadWorkspace(savedB.workspace.id, {
    boot: ctxBeforeB.boot,
    catalogId: ctxBeforeB.catalogId,
    workspaceId: ctxBeforeB.workspaceId,
    activationGeneration: ctxBeforeB.activationGeneration,
    replaceOpenTabs: true,
    autoSaveCurrent: true,
    confirmedTabs: [
      { id: tab1.id, actionToken: h.issueToken(tab1) },
      { id: tab2.id, actionToken: h.issueToken(tab2) },
      { id: tabHidden.id, actionToken: h.issueToken(tabHidden) },
    ],
  });
  pauseAB.resolve();
  await assert.rejects(
    readDuringAB,
    (err) => err?.statusCode === 503 && err?.code === "WORKSPACE_SWITCH_IN_PROGRESS" && err?.data?.retryable === true,
    "completed A->B switch during reconciliation await must reject with retryable 503",
  );

  // 2. Race: A -> B -> A (same workspaceId!) finishes while readConsistentTabsSnapshot awaits reconciliation!
  //    First load WS-A, then run B -> A cycle during reconciliation.
  const ctxInB = h.identity.publicContext();
  const loadA1 = await h.workspaceSvc.loadWorkspace(savedA.workspace.id, {
    boot: ctxInB.boot,
    catalogId: ctxInB.catalogId,
    workspaceId: ctxInB.workspaceId,
    activationGeneration: ctxInB.activationGeneration,
    replaceOpenTabs: true,
    autoSaveCurrent: true,
    confirmedTabs: loadB.tabs.map((tab) => ({ id: tab.id, actionToken: tab.actionToken })),
  });
  const wsAId = loadA1.organization.workspaceId;

  // Verify authoritative workspaceLayout on WS-A matches webui_workspace_loaded EXACTLY
  // and excludes hidden/skipped orig-hidden without leaking paths or private data!
  const snapA1 = await h.workspaceSvc.readConsistentTabsSnapshot(async () => loadA1.tabs);
  assert.deepEqual(Object.keys(snapA1.workspaceLayout).sort(), [
    "activationGeneration",
    "activeTabId",
    "groups",
    "idMap",
    "workspaceId",
  ]);
  assert.equal(snapA1.workspaceLayout.workspaceId, wsAId);
  assert.equal(snapA1.workspaceLayout.activationGeneration, loadA1.organization.activationGeneration);
  assert.deepEqual(snapA1.workspaceLayout.idMap, loadA1.idMap);
  assert.deepEqual(snapA1.workspaceLayout.groups, loadA1.groups);
  assert.equal(snapA1.workspaceLayout.activeTabId, loadA1.activeTabId);
  assert.equal(Object.hasOwn(snapA1.workspaceLayout.idMap, "orig-hidden"), false, "hidden/skipped member must not appear in idMap");
  assert.equal(JSON.stringify(snapA1.workspaceLayout).includes("layout-hidden"), false, "no hidden path may appear in workspaceLayout");
  assert.equal(JSON.stringify(snapA1.workspaceLayout).includes(h.sessionsDir), false, "no session path may appear in workspaceLayout");

  // Now run A -> B -> A while readConsistentTabsSnapshot is paused!
  const pauseABA = createDeferred();
  const enteredABA = createDeferred();
  const readDuringABA = h.workspaceSvc.readConsistentTabsSnapshot(async () => {
    enteredABA.resolve();
    await pauseABA.promise;
    return [...h.tabs.values()].map((tab) => ({ id: tab.id }));
  });
  await enteredABA.promise;
  const ctxA1 = h.identity.publicContext();
  const loadB2 = await h.workspaceSvc.loadWorkspace(savedB.workspace.id, {
    boot: ctxA1.boot,
    catalogId: ctxA1.catalogId,
    workspaceId: ctxA1.workspaceId,
    activationGeneration: ctxA1.activationGeneration,
    replaceOpenTabs: true,
    autoSaveCurrent: true,
    confirmedTabs: loadA1.tabs.map((tab) => ({ id: tab.id, actionToken: tab.actionToken })),
  });
  const ctxB2 = h.identity.publicContext();
  const loadA2 = await h.workspaceSvc.loadWorkspace(savedA.workspace.id, {
    boot: ctxB2.boot,
    catalogId: ctxB2.catalogId,
    workspaceId: ctxB2.workspaceId,
    activationGeneration: ctxB2.activationGeneration,
    replaceOpenTabs: true,
    autoSaveCurrent: true,
    confirmedTabs: loadB2.tabs.map((tab) => ({ id: tab.id, actionToken: tab.actionToken })),
  });
  assert.equal(loadA2.organization.workspaceId, wsAId, "returned to same workspaceId A");
  assert.ok(loadA2.organization.activationGeneration > ctxA1.activationGeneration);
  pauseABA.resolve();
  await assert.rejects(
    readDuringABA,
    (err) => err?.statusCode === 503 && err?.code === "WORKSPACE_SWITCH_IN_PROGRESS" && err?.data?.retryable === true,
    "completed A->B->A switch during reconciliation await must reject with retryable 503",
  );

  // 3. Closing or in-place replacing (/clone) a restored tab removes it from workspaceLayout!
  const restoredTab2Id = loadA2.idMap["orig-2"];
  const restoredTab1Id = loadA2.idMap["orig-1"];
  const liveTab1 = h.tabs.get(restoredTab1Id);
  const capturedClone = h.identity.beginInPlaceReplacement(liveTab1);
  liveTab1.sessionFile = undefined;
  liveTab1.sessionId = null;
  await h.identity.completeInPlaceReplacement(liveTab1, capturedClone, { followUpStateOk: true });
  h.tabs.delete(restoredTab2Id);

  const snapAfterMutate = await h.workspaceSvc.readConsistentTabsSnapshot(async () => [...h.tabs.values()].map((tab) => ({ id: tab.id })));
  assert.deepEqual(snapAfterMutate.workspaceLayout.idMap, {}, "closed and in-place replaced tabs must not map to old baseline members");
  assert.deepEqual(snapAfterMutate.workspaceLayout.groups, []);
  assert.equal(snapAfterMutate.workspaceLayout.activeTabId, null);
});

test("coordinator: restart after interrupted switch to selected automatic draft with 0 live tabs retains selected draft and preserves recovered new unsaved member", async (t) => {
  const h1 = await createCoordinatorHarness(t, {
    bootIdentity: "boot-crash-1",
    testHooks: {
      beforeCommitSwitch: async () => {
        throw Object.assign(new Error("Simulated crash before commit"), { code: "SIMULATED_CRASH" });
      },
    },
  });

  const sAuto = path.join(h1.sessionsDir, "auto-selected.jsonl");
  await writeFile(sAuto, sessionLines({ id: "sid-auto-selected", cwd: h1.projectDir, name: "Selected Auto" }));
  await delay(30);

  // Seed selected existing automatic draft via store switch.
  const tSeed = h1.addLiveTab({ id: "t-seed", sessionFile: sAuto, sessionId: "sid-auto-selected", title: "Selected Auto" });
  const seedStage = await h1.store.stageWorkspaceSwitch({
    targetKind: "new_workspace",
    outgoingContext: {
      name: "Selected Auto",
      openMembers: [{ id: tSeed.id, title: tSeed.title, cwd: h1.projectDir, conversationStarted: true, sessionFile: sAuto, sessionId: "sid-auto-selected" }],
    },
  });
  await h1.store.commitWorkspaceSwitch(seedStage.switchId);
  h1.tabs.clear();
  const selectedAutoRev = h1.identity.automaticDraftSummary().revisionId;

  // Create a brand-new unsaved tab in source workspace, pin it, and attempt switch to automatic_draft (crashes after stop, before commit!).
  const tNew = h1.addLiveTab({ id: "t-new-crash", title: "New Unsaved", conversationStarted: false, verifiedSaved: null });
  await h1.identity.recordNewLiveTab(tNew);
  const newTok = h1.identity.targetForTab(tNew).token;
  const ctxBeforeCrash = h1.identity.publicContext();
  await h1.store.applyActions({
    boot: ctxBeforeCrash.boot,
    catalogId: ctxBeforeCrash.catalogId,
    workspaceId: ctxBeforeCrash.workspaceId,
    activationGeneration: ctxBeforeCrash.activationGeneration,
    actions: [{ action: "pin", target: h1.identity.targetForTab(tNew), expectedRevision: 1 }],
  });

  await assert.rejects(
    h1.workspaceSvc.loadWorkspace("automatic_draft", {
      boot: ctxBeforeCrash.boot,
      catalogId: ctxBeforeCrash.catalogId,
      workspaceId: ctxBeforeCrash.workspaceId,
      activationGeneration: ctxBeforeCrash.activationGeneration,
      groups: [{ title: "Crash Group", tabIds: ["t-new-crash"] }],
      activeTabId: "t-new-crash",
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [{ id: "t-new-crash", actionToken: h1.issueToken(tNew) }],
    }),
    (err) => err?.code === "SIMULATED_CRASH",
  );
  assert.equal(h1.tabs.size, 0, "outgoing tab stopped before crash");

  // Restart into boot-crash-2 with 0 live tabs!
  const h2 = await createCoordinatorHarness(t, {
    existingDir: h1.dir,
    bootIdentity: "boot-crash-2",
    renameTabIdOnRestore: true,
  });
  assert.equal(h2.identity.publicContext().workspaceId, ctxBeforeCrash.workspaceId, "no phantom destination committed");
  assert.equal(h2.identity.automaticDraftSummary()?.revisionId, selectedAutoRev, "selected automatic draft retained");

  // Retry loading automatic_draft with 0 open tabs -> loads Selected Auto AND swaps recovered t-new-crash into automaticDraft!
  const ctxAfterRestart = h2.identity.publicContext();
  const retryAuto = await h2.workspaceSvc.loadWorkspace("automatic_draft", {
    boot: ctxAfterRestart.boot,
    catalogId: ctxAfterRestart.catalogId,
    workspaceId: ctxAfterRestart.workspaceId,
    activationGeneration: ctxAfterRestart.activationGeneration,
    groups: [],
    activeTabId: null,
    replaceOpenTabs: true,
    autoSaveCurrent: true,
  });
  assert.equal(retryAuto.tabs.length, 1);
  assert.equal(retryAuto.tabs[0].organizationTarget?.sessionId, "sid-auto-selected");
  assert.equal(retryAuto.savedAutomaticDraft, true, "recovered outgoing workspace must be saved into automaticDraft");
  assert.equal(retryAuto.automaticDraft.tabCount, 1);

  // Switch back to automatic_draft -> restores t-new-crash with liveToken, group, activeTabId, and pin!
  const ctxInSelected = h2.identity.publicContext();
  const swapBack = await h2.workspaceSvc.loadWorkspace("automatic_draft", {
    boot: ctxInSelected.boot,
    catalogId: ctxInSelected.catalogId,
    workspaceId: ctxInSelected.workspaceId,
    activationGeneration: ctxInSelected.activationGeneration,
    replaceOpenTabs: true,
    autoSaveCurrent: true,
    confirmedTabs: retryAuto.tabs.map((tab) => ({ id: tab.id, actionToken: tab.actionToken })),
  });
  assert.equal(swapBack.tabs.length, 1);
  assert.equal(swapBack.tabs[0].organizationTarget?.kind, "transient");
  assert.equal(swapBack.tabs[0].organizationTarget?.token, newTok);
  assert.deepEqual(swapBack.groups, [{ title: "Crash Group", tabIds: [swapBack.tabs[0].id] }]);
  assert.equal(swapBack.activeTabId, swapBack.tabs[0].id);
  assert.ok(h2.store.getSnapshot({ hiddenPathKeys: new Set() }).records.some((r) => r.kind === "transient" && r.token === newTok && r.pinOrder > 0));
});

test("real HTTP server: exit-flushed save on workspace switch restores verified saved tab with pin/composer continuity, and GET /api/tabs serves authoritative data.workspaceLayout", async (t) => {
  const root = await makeScratchDir("pi-ws-http-sol-r1-");
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = path.join(root, "project");
  const sessions = path.join(root, "sessions");
  await mkdir(project, { recursive: true });
  await mkdir(sessions, { recursive: true });

  const sSaved = path.join(sessions, "saved-layout.jsonl");
  await writeFile(sSaved, sessionLines({ id: "sid-saved-layout", cwd: project, name: "Saved Layout" }));
  await delay(40);

  // Deterministic fake-Pi that exit-flushes a real JSONL session file on SIGTERM/SIGINT when FAKE_FLUSH_ON_EXIT=1.
  const customPi = path.join(root, "sol-r1-fake-pi.mjs");
  await writeFile(customPi, `#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
const flushOnExit = process.env.FAKE_FLUSH_ON_EXIT === "1";

let sessionFile = explicitSession || undefined;
let sessionId = "sess-" + randomUUID().slice(0, 8);
if (sessionFile && existsSync(sessionFile)) {
  try {
    const first = JSON.parse(readFileSync(sessionFile, "utf8").split("\\n", 1)[0]);
    if (first?.type === "session" && typeof first.id === "string" && first.id) sessionId = first.id;
  } catch {}
} else if (!sessionFile && !noSession && sessionDir) {
  sessionFile = path.join(sessionDir, "exit-flushed-" + sessionId + ".jsonl");
}

function flushSession() {
  if (!flushOnExit || noSession || !sessionFile || existsSync(sessionFile)) return;
  try {
    mkdirSync(path.dirname(sessionFile), { recursive: true });
    const now = Date.now();
    const lines = [
      { type: "session", version: 3, id: sessionId, timestamp: new Date(now).toISOString(), cwd: process.cwd() },
      { type: "message", id: sessionId + "-u", parentId: null, timestamp: new Date(now + 1).toISOString(), message: { role: "user", content: "Exit flush prompt", timestamp: now + 1 } },
      { type: "message", id: sessionId + "-a", parentId: sessionId + "-u", timestamp: new Date(now + 2).toISOString(), message: { role: "assistant", content: [{ type: "text", text: "Flushed on exit." }], timestamp: now + 2 } },
    ];
    writeFileSync(sessionFile, lines.map((l) => JSON.stringify(l)).join("\\n") + "\\n", "utf8");
  } catch {}
}

let exited = false;
function finish(code) {
  if (exited) return;
  exited = true;
  flushSession();
  process.exit(code);
}
process.on("SIGTERM", () => finish(0));
process.on("SIGINT", () => finish(0));

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("close", () => finish(0));
rl.on("line", (line) => {
  if (!line.trim()) return;
  let cmd;
  try { cmd = JSON.parse(line); } catch { return; }
  const respond = (data) => {
    process.stdout.write(JSON.stringify({ id: cmd.id, type: "response", command: cmd.type, success: true, data }) + "\\n");
  };
  if (cmd.type === "get_state") {
    respond({
      sessionId: noSession ? undefined : sessionId,
      sessionFile: noSession ? undefined : sessionFile,
      isStreaming: false,
      isCompacting: false,
      pendingMessageCount: 0,
      messageCount: sessionFile && existsSync(sessionFile) ? 2 : 0,
      thinkingLevel: "off",
      model: { provider: "fake", id: "fake-model" },
    });
    return;
  }
  if (cmd.type === "get_commands") { respond({ commands: [] }); return; }
  if (cmd.type === "get_messages") { respond({ messages: [] }); return; }
  respond({});
});
`, { mode: 0o755 });

  async function startCustomServer({ noSession = false } = {}) {
    const port = await freePort();
    const args = [
      serverScript,
      "--cwd", project,
      "--host", "127.0.0.1",
      "--port", String(port),
      "--pi", customPi,
      ...(noSession ? ["--no-session"] : ["--", "--session-dir", sessions]),
    ];
    const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("PI_") && !k.startsWith("FAKE_")));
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
        FAKE_FLUSH_ON_EXIT: "1",
      },
    });
    for (const dir of [path.join(root, "home"), path.join(root, "agent"), path.join(root, "config"), path.join(root, "cache"), path.join(root, "state"), path.join(root, "coord")]) {
      await mkdir(dir, { recursive: true });
    }
    await writeFile(path.join(root, "settings.json"), "{}\n", { flag: "wx" }).catch(() => {});
    let logs = "";
    child.stdout.on("data", (d) => { logs = (logs + d).slice(-12_000); });
    child.stderr.on("data", (d) => { logs = (logs + d).slice(-12_000); });
    const baseURL = `http://127.0.0.1:${port}`;
    const deadline = Date.now() + 20_000;
    let ready = false;
    while (Date.now() < deadline && child.exitCode === null) {
      try {
        const res = await fetch(`${baseURL}/api/health`, { signal: AbortSignal.timeout(1_500) });
        if (res.ok && (await res.json())?.data?.startupReady !== false) { ready = true; break; }
      } catch {}
      await delay(50);
    }
    assert.equal(ready, true, `server did not start:\n${logs}`);
    return {
      async jsonFetch(pathname, { method = "GET", body } = {}) {
        const res = await fetch(`${baseURL}${pathname}`, {
          method,
          headers: body !== undefined ? { "content-type": "application/json" } : undefined,
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(10_000),
        });
        return { status: res.status, json: await res.json().catch(() => null) };
      },
      async stop() {
        if (child.exitCode !== null || child.signalCode !== null) return;
        const exited = new Promise((resolve) => child.once("exit", resolve));
        try { process.kill(-child.pid, "SIGINT"); } catch { child.kill("SIGINT"); }
        await Promise.race([exited, delay(5_000, undefined, { ref: false })]);
        if (child.exitCode === null && child.signalCode === null) {
          try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
          await exited;
        }
      },
    };
  }

  const srv = await startCustomServer();
  t.after(() => srv.stop());

  // 1. Open saved session, save Named Target WS with group + activeTabId, then open a fresh blank unsaved tab and pin it.
  await srv.jsonFetch("/api/tabs/history");
  const initTabs = await srv.jsonFetch("/api/tabs");
  assert.equal(initTabs.status, 200);
  assert.deepEqual(Object.keys(initTabs.json.data.workspaceLayout).sort(), [
    "activationGeneration",
    "activeTabId",
    "groups",
    "idMap",
    "workspaceId",
  ]);
  const createdBlank = await srv.jsonFetch("/api/tabs", { method: "POST", body: { cwd: project } });
  assert.equal(createdBlank.status, 201);
  const initialBlankTab = createdBlank.json.data.tab;
  assert.equal(initialBlankTab.organizationTarget?.kind, "transient");
  const initialBlankToken = initialBlankTab.organizationTarget.token;

  const resumedSaved = await srv.jsonFetch("/api/tabs/history", {
    method: "POST",
    body: { sessionPath: sSaved, sessionId: "sid-saved-layout" },
  });
  assert.equal(resumedSaved.status, 200);
  const savedTabId = resumedSaved.json.data.tab.id;

  const org0 = (await srv.jsonFetch("/api/tabs")).json.data.organization;
  const savedTargetWs = await srv.jsonFetch("/api/workspaces", {
    method: "POST",
    body: {
      boot: org0.boot,
      catalogId: org0.catalogId,
      workspaceId: org0.workspaceId,
      activationGeneration: org0.activationGeneration,
      name: "Saved Layout WS",
      groups: [{ title: "Saved Group", tabIds: [savedTabId] }],
      activeTabId: savedTabId,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
    },
  });
  assert.equal(savedTargetWs.status, 201);

  // Pin the fresh blank unsaved tab BEFORE switching away (it has place: "top" and will flush its JSONL file on SIGTERM!).
  const orgBeforePin = (await srv.jsonFetch("/api/session-organization")).json.data;
  const blankRec = orgBeforePin.records.find((r) => r.kind === "transient" && r.token === initialBlankToken);
  assert.equal(blankRec?.place, "top", "newly created blank tab starts at top");
  const pinBlank = await srv.jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: orgBeforePin.boot,
      catalogId: orgBeforePin.catalogId,
      workspaceId: orgBeforePin.workspaceId,
      activationGeneration: orgBeforePin.activationGeneration,
      actions: [{ action: "pin", target: initialBlankTab.organizationTarget, expectedRevision: blankRec.revision }],
    },
  });
  assert.equal(pinBlank.status, 200);
  assert.equal(pinBlank.json.data.results[0].record.place, "top");
  assert.ok(pinBlank.json.data.results[0].record.pinOrder > 0);

  // Switch to Saved Layout WS -> initialBlankTab flushes on exit!
  const tabsPreSwitch = (await srv.jsonFetch("/api/tabs")).json.data;
  const loadSaved = await srv.jsonFetch(`/api/workspaces/${encodeURIComponent(savedTargetWs.json.data.workspace.id)}/load`, {
    method: "POST",
    body: {
      boot: tabsPreSwitch.organization.boot,
      catalogId: tabsPreSwitch.organization.catalogId,
      workspaceId: tabsPreSwitch.organization.workspaceId,
      activationGeneration: tabsPreSwitch.organization.activationGeneration,
      groups: [{ title: "Outgoing Group", tabIds: [initialBlankTab.id] }],
      activeTabId: initialBlankTab.id,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: tabsPreSwitch.tabs.map((tab) => ({ id: tab.id, actionToken: tab.actionToken })),
    },
  });
  assert.equal(loadSaved.status, 200, JSON.stringify(loadSaved.json));
  assert.equal(loadSaved.json.data.savedAutomaticDraft, true);
  const blankPromo = loadSaved.json.data.outgoingPromotions?.find((p) => p.previousToken === initialBlankToken);
  assert.ok(blankPromo, `expected exit-flush promotion for ${initialBlankToken}: ${JSON.stringify(loadSaved.json.data.outgoingPromotions)}`);
  const promotedSessionId = blankPromo.target.sessionId;

  // Ensure restored tabs finish startup priming before capturing authoritative confirmation tokens for loadAuto.
  for (const tab of loadSaved.json.data.tabs) {
    const restoredState = await srv.jsonFetch(`/api/state?tab=${encodeURIComponent(tab.id)}`);
    assert.equal(restoredState.status, 200);
  }

  // Check GET /api/tabs returns authoritative data.workspaceLayout matching webui_workspace_loaded!
  const tabsAfterLoadSaved = await srv.jsonFetch("/api/tabs");
  assert.equal(tabsAfterLoadSaved.status, 200);
  assert.deepEqual(tabsAfterLoadSaved.json.data.workspaceLayout, {
    groups: loadSaved.json.data.groups,
    idMap: loadSaved.json.data.idMap,
    activeTabId: loadSaved.json.data.activeTabId,
    activationGeneration: loadSaved.json.data.organization.activationGeneration,
    workspaceId: loadSaved.json.data.organization.workspaceId,
  });

  // 2. Load Automatic draft and verify the exit-flushed saved conversation restores with pin + top + composer continuity!
  const loadAuto = await srv.jsonFetch("/api/workspaces/automatic_draft/load", {
    method: "POST",
    body: {
      boot: tabsAfterLoadSaved.json.data.organization.boot,
      catalogId: tabsAfterLoadSaved.json.data.organization.catalogId,
      workspaceId: tabsAfterLoadSaved.json.data.organization.workspaceId,
      activationGeneration: tabsAfterLoadSaved.json.data.organization.activationGeneration,
      groups: loadSaved.json.data.groups,
      activeTabId: loadSaved.json.data.activeTabId,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: tabsAfterLoadSaved.json.data.tabs.map((tab) => ({ id: tab.id, actionToken: tab.actionToken })),
    },
  });
  assert.equal(loadAuto.status, 200, JSON.stringify(loadAuto.json));

  const restoredFlushedTab = loadAuto.json.data.tabs.find((tab) => tab.organizationTarget?.kind === "saved" && tab.organizationTarget.sessionId === promotedSessionId);
  assert.ok(restoredFlushedTab, "exit-flushed conversation must restore as verified saved tab from Automatic draft");
  assert.equal(restoredFlushedTab.organizationPromotedFromToken, initialBlankToken, "private composer continuity token must survive");

  const orgAfterAuto = (await srv.jsonFetch("/api/session-organization")).json.data;
  const restoredRec = orgAfterAuto.records.find((r) => r.kind === "saved" && r.sessionId === promotedSessionId);
  assert.ok(restoredRec && restoredRec.place === "top" && restoredRec.pinOrder > 0, "pin and placement must survive on promoted saved record");
  assert.equal(orgAfterAuto.records.some((r) => r.kind === "transient" && r.token === initialBlankToken), false, "no dead transient record left");

  // GET /api/tabs matches authoritative workspaceLayout after restoring Automatic draft too!
  const cleanTabsAfterAuto = await srv.jsonFetch("/api/tabs");
  assert.equal(cleanTabsAfterAuto.status, 200);
  assert.deepEqual(cleanTabsAfterAuto.json.data.workspaceLayout, {
    groups: loadAuto.json.data.groups,
    idMap: loadAuto.json.data.idMap,
    activeTabId: loadAuto.json.data.activeTabId,
    activationGeneration: loadAuto.json.data.organization.activationGeneration,
    workspaceId: loadAuto.json.data.organization.workspaceId,
  });

  await srv.stop();

  // 3. --no-session mode omits workspaceLayout from GET /api/tabs.
  const noSessionSrv = await startCustomServer({ noSession: true });
  t.after(() => noSessionSrv.stop());
  const noSessTabs = await noSessionSrv.jsonFetch("/api/tabs");
  assert.equal(noSessTabs.status, 200);
  assert.equal(noSessTabs.json.data.organization, undefined);
  assert.equal(noSessTabs.json.data.workspaceLayout, undefined);
});

test("coordinator: workspace restore revalidates file revision and canonical identity at spawn boundary, discards mismatched or unverified fresh owners, preserves unrelated successors, and restores matching sessions", async (t) => {
  async function atomicReplace(filePath, content) {
    const tmp = `${filePath}.swap-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    await writeFile(tmp, content, "utf8");
    await rename(tmp, filePath);
  }

  let swapFileADuringPrep = false;
  let postSpawnMode = "match"; // "match" | "contradictory" | "unverified" | "unrelated_successor"
  let unrelatedSuccessorTab = null;

  const h = await createCoordinatorHarness(t, {
    onBeforeSpawn: async (opts) => {
      if (swapFileADuringPrep && opts.sessionFile === fileA) {
        swapFileADuringPrep = false;
        await atomicReplace(fileA, sessionLines({ id: "sid-prep-b", cwd: h.projectDir, name: "Replaced B" }));
      }
    },
    createTabOverride: async (opts, ctx) => {
      opts.beforeLaunch?.({ phase: "prepare", cwd: opts.cwd, sessionFile: opts.sessionFile });
      if (swapFileADuringPrep && opts.sessionFile === fileA) {
        swapFileADuringPrep = false;
        await atomicReplace(fileA, sessionLines({ id: "sid-prep-b", cwd: h.projectDir, name: "Replaced B" }));
      }
      opts.beforeLaunch?.({ phase: "spawn", tabId: opts.id, cwd: opts.cwd, sessionFile: opts.sessionFile });

      const isTargetA = opts.sessionFile === fileA;
      let actualSessionId = opts.verifiedSaved?.sessionId || null;
      if (isTargetA && postSpawnMode === "contradictory") {
        actualSessionId = "sid-prep-b";
      } else if (isTargetA && postSpawnMode === "unverified") {
        actualSessionId = null;
      }

      const assignedId = opts.id && !ctx.tabs.has(opts.id) ? opts.id : `live-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
      const tab = ctx.addLiveTab({
        id: assignedId,
        index: opts.index,
        title: opts.title,
        titleSource: opts.titleSource,
        cwd: opts.cwd,
        workspaceKind: opts.workspaceKind,
        noProjectId: opts.noProjectId,
        conversationStarted: opts.conversationStarted,
        sessionFile: opts.sessionFile,
        sessionId: actualSessionId,
        verifiedSaved: opts.verifiedSaved,
        restoredConversationKey: opts.restoredConversationKey,
      });
      ctx.launchedHistory.push({
        requestedId: opts.id,
        assignedId: tab.id,
        sessionFile: opts.sessionFile || null,
        sessionId: actualSessionId,
        organizationMode: opts.organizationMode,
      });

      if (isTargetA && postSpawnMode === "unrelated_successor") {
        // Simulate an unrelated successor taking over tab.id while returning the stale tab object.
        tab.sessionId = "sid-prep-b";
        unrelatedSuccessorTab = ctx.addLiveTab({
          id: tab.id,
          title: "Unrelated Successor",
          cwd: h.projectDir,
          sessionFile: fileOther,
          sessionId: "sid-other-successor",
          verifiedSaved: { path: fileOther, sessionId: "sid-other-successor" },
        });
      }
      return tab;
    },
  });

  const fileA = path.join(h.sessionsDir, "race-a.jsonl");
  const fileG = path.join(h.sessionsDir, "race-g.jsonl");
  const fileOther = path.join(h.sessionsDir, "race-other.jsonl");
  await writeFile(fileA, sessionLines({ id: "sid-prep-a", cwd: h.projectDir, name: "Saved A" }));
  await writeFile(fileG, sessionLines({ id: "sid-prep-g", cwd: h.projectDir, name: "Saved G" }));
  await writeFile(fileOther, sessionLines({ id: "sid-other-successor", cwd: h.projectDir, name: "Other Successor" }));

  const tabA = h.addLiveTab({ id: "tab-race-a", sessionFile: fileA, sessionId: "sid-prep-a" });
  const tabG = h.addLiveTab({ id: "tab-race-g", sessionFile: fileG, sessionId: "sid-prep-g" });

  // Pin A in workspace A so we prove A's choices stay untouched across rejected restores.
  const ctx0 = h.identity.publicContext();
  const unsettleRes = await h.orgHttp.handlePut(
    { headers: { "content-type": "application/json" } },
    JSON.stringify({
      boot: ctx0.boot,
      catalogId: ctx0.catalogId,
      workspaceId: ctx0.workspaceId,
      activationGeneration: ctx0.activationGeneration,
      actions: [
        { action: "unsettle", target: { kind: "saved", path: fileA, sessionId: "sid-prep-a" }, expectedRevision: 0 },
        { action: "unsettle", target: { kind: "saved", path: fileG, sessionId: "sid-prep-g" }, expectedRevision: 0 },
      ],
    }),
  );
  assert.equal(unsettleRes.statusCode, 200);
  const pinRes = await h.orgHttp.handlePut(
    { headers: { "content-type": "application/json" } },
    JSON.stringify({
      boot: ctx0.boot,
      catalogId: ctx0.catalogId,
      workspaceId: ctx0.workspaceId,
      activationGeneration: ctx0.activationGeneration,
      actions: [
        { action: "pin", target: { kind: "saved", path: fileA, sessionId: "sid-prep-a" }, expectedRevision: 1 },
      ],
    }),
  );
  assert.equal(pinRes.statusCode, 200);

  const savedWsA = await h.workspaceSvc.saveWorkspace({
    ...ctx0,
    name: "Race Target A",
    groups: [{ title: "Race Group", tabIds: [tabA.id, tabG.id] }],
    activeTabId: tabA.id,
    hasLocalDraftsHint: false,
    localDraftsDirty: false,
  });

  // Create empty workspace B and switch to it so loading Race Target A restores A and G fresh.
  const saveEmpty = await h.workspaceSvc.saveWorkspace({
    ...h.identity.publicContext(),
    name: "Temp Save",
    groups: [],
    activeTabId: null,
    hasLocalDraftsHint: true,
    localDraftsDirty: false,
  });
  assert.ok(saveEmpty.workspace.id);

  const switchToEmpty = async () => {
    const c = h.identity.publicContext();
    const liveTabs = [...h.tabs.values()];
    // Close all live tabs directly via switch to a fresh draft-only workspace.
    for (const tab of liveTabs) {
      h.identity.clearTab(tab);
      h.tabs.delete(tab.id);
    }
    const emptyWs = await h.workspaceSvc.saveWorkspace({
      ...c,
      name: `Zero-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      groups: [],
      activeTabId: null,
      hasLocalDraftsHint: true,
      localDraftsDirty: false,
    });
    const c2 = h.identity.publicContext();
    await h.workspaceSvc.loadWorkspace(emptyWs.workspace.id, {
      ...c2,
      groups: [],
      activeTabId: null,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [],
    });
  };

  // 1. External replacement by B at same path DURING preparation (after validateTarget, before spawn).
  await switchToEmpty();
  h.launchedHistory.length = 0;
  h.discardedTabIds.length = 0;
  swapFileADuringPrep = true;
  postSpawnMode = "match";
  const cPrep = h.identity.publicContext();
  const prepRes = await h.workspaceSvc.loadWorkspace(savedWsA.workspace.id, {
    ...cPrep,
    groups: [],
    activeTabId: null,
    hasLocalDraftsHint: false,
    localDraftsDirty: false,
    replaceOpenTabs: true,
    autoSaveCurrent: true,
    confirmedTabs: [],
  });
  assert.equal(h.launchedHistory.some((item) => item.sessionFile === fileA), false, "replaced fileA must NOT spawn after preparation swap");
  assert.equal(h.launchedHistory.some((item) => item.sessionFile === fileG), true, "good sibling G must still restore");
  assert.equal(prepRes.partial, true, "load with skipped replaced member must be partial");
  assert.equal(prepRes.idMap[tabA.id], undefined, "replaced member must NOT publish idMap entry");
  assert.ok(prepRes.idMap[tabG.id], "good sibling G must publish idMap entry");
  assert.ok(
    prepRes.warnings.some((w) => w.savedTabId === tabA.id && w.code === "session_identity_mismatch"),
    `expected session_identity_mismatch warning for preparation swap: ${JSON.stringify(prepRes.warnings)}`,
  );
  assert.equal([...h.tabs.values()].some((tab) => tab.sessionFile === fileA), false, "no live tab may remain for replaced fileA");
  const snapAfterPrep = h.store.getSnapshot({ hiddenPathKeys: new Set() });
  assert.ok(snapAfterPrep.records.some((r) => r.kind === "saved" && r.sessionId === "sid-prep-a" && r.pinOrder > 0), "A's pin stays intact");
  assert.equal(snapAfterPrep.records.some((r) => r.sessionId === "sid-prep-b"), false, "B must never receive choices");

  // 2. Contradictory RPC owner after spawn (Pi opens sid-prep-b despite pre-spawn check on A).
  await atomicReplace(fileA, sessionLines({ id: "sid-prep-a", cwd: h.projectDir, name: "Saved A" }));
  await switchToEmpty();
  h.launchedHistory.length = 0;
  h.discardedTabIds.length = 0;
  postSpawnMode = "contradictory";
  const cContra = h.identity.publicContext();
  const contraRes = await h.workspaceSvc.loadWorkspace(savedWsA.workspace.id, {
    ...cContra,
    groups: [],
    activeTabId: null,
    hasLocalDraftsHint: false,
    localDraftsDirty: false,
    replaceOpenTabs: true,
    autoSaveCurrent: true,
    confirmedTabs: [],
  });
  assert.equal(contraRes.partial, true);
  assert.equal(contraRes.idMap[tabA.id], undefined, "contradictory owner must NOT publish idMap entry");
  assert.ok(contraRes.idMap[tabG.id], "good sibling G must still restore");
  assert.ok(
    contraRes.warnings.some((w) => w.savedTabId === tabA.id && w.code === "session_identity_mismatch"),
    `expected session_identity_mismatch warning for contradictory owner: ${JSON.stringify(contraRes.warnings)}`,
  );
  assert.ok(h.discardedTabIds.includes(tabA.id), "mismatched fresh owner must be discarded");
  assert.equal([...h.tabs.values()].some((tab) => tab.sessionFile === fileA), false, "contradictory owner must not remain live");

  // 3. Unverified RPC owner after spawn (missing sessionId).
  await switchToEmpty();
  h.launchedHistory.length = 0;
  h.discardedTabIds.length = 0;
  postSpawnMode = "unverified";
  const cUnver = h.identity.publicContext();
  const unverRes = await h.workspaceSvc.loadWorkspace(savedWsA.workspace.id, {
    ...cUnver,
    groups: [],
    activeTabId: null,
    hasLocalDraftsHint: false,
    localDraftsDirty: false,
    replaceOpenTabs: true,
    autoSaveCurrent: true,
    confirmedTabs: [],
  });
  assert.equal(unverRes.partial, true);
  assert.equal(unverRes.idMap[tabA.id], undefined, "unverified owner must NOT publish idMap entry");
  assert.ok(unverRes.idMap[tabG.id], "good sibling G must still restore");
  assert.ok(
    unverRes.warnings.some((w) => w.savedTabId === tabA.id && w.code === "session_identity_mismatch"),
    `expected session_identity_mismatch warning for unverified owner: ${JSON.stringify(unverRes.warnings)}`,
  );
  assert.ok(h.discardedTabIds.includes(tabA.id), "unverified fresh owner must be discarded");
  assert.equal([...h.tabs.values()].some((tab) => tab.sessionFile === fileA), false, "unverified owner must not remain live");

  // 4. Unrelated successor taking over tab.id must NEVER be discarded.
  await switchToEmpty();
  h.launchedHistory.length = 0;
  h.discardedTabIds.length = 0;
  unrelatedSuccessorTab = null;
  postSpawnMode = "unrelated_successor";
  const cSucc = h.identity.publicContext();
  const succRes = await h.workspaceSvc.loadWorkspace(savedWsA.workspace.id, {
    ...cSucc,
    groups: [],
    activeTabId: null,
    hasLocalDraftsHint: false,
    localDraftsDirty: false,
    replaceOpenTabs: true,
    autoSaveCurrent: true,
    confirmedTabs: [],
  });
  assert.equal(succRes.idMap[tabA.id], undefined, "stale/replaced member must NOT publish idMap entry");
  assert.ok(succRes.warnings.some((w) => w.savedTabId === tabA.id && w.code === "session_identity_mismatch"));
  assert.equal(h.discardedTabIds.length, 0, "must NEVER discard unrelated successor at tab.id");
  assert.equal(h.tabs.get(tabA.id), unrelatedSuccessorTab, "unrelated successor must remain intact in tabs");

  // 5. Positive matching restore succeeds with full idMap, groups, activeTabId, and zero warnings.
  await switchToEmpty();
  h.launchedHistory.length = 0;
  h.discardedTabIds.length = 0;
  postSpawnMode = "match";
  const cOk = h.identity.publicContext();
  const okRes = await h.workspaceSvc.loadWorkspace(savedWsA.workspace.id, {
    ...cOk,
    groups: [],
    activeTabId: null,
    hasLocalDraftsHint: false,
    localDraftsDirty: false,
    replaceOpenTabs: true,
    autoSaveCurrent: true,
    confirmedTabs: [],
  });
  assert.equal(okRes.partial, false, `positive restore must not be partial: ${JSON.stringify(okRes.warnings)}`);
  assert.equal(okRes.warnings.length, 0);
  assert.ok(okRes.idMap[tabA.id] && okRes.idMap[tabG.id]);
  assert.equal(okRes.activeTabId, okRes.idMap[tabA.id]);
  assert.equal(okRes.tabs.find((tab) => tab.id === okRes.idMap[tabA.id])?.organizationTarget?.sessionId, "sid-prep-a");
});

test("real HTTP server: workspace restore blocks preparation-window replacement before Pi spawn, discards contradictory or unverified RPC owners during priming without orphans, and preserves matching named and automatic restores", async (t) => {
  const root = await makeScratchDir("pi-ws-restore-race-");
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = path.join(root, "project");
  const sessions = path.join(root, "sessions");
  const home = path.join(root, "home");
  const agent = path.join(root, "agent");
  const configDir = path.join(root, "config");
  const cacheDir = path.join(root, "cache");
  const stateDir = path.join(root, "state");
  const coordDir = path.join(root, "coord");
  for (const dir of [project, sessions, home, agent, configDir, cacheDir, stateDir, coordDir]) {
    await mkdir(dir, { recursive: true });
  }
  await writeFile(path.join(root, "settings.json"), "{}\n");

  const fileA = path.join(sessions, "http-race-a.jsonl");
  const fileG = path.join(sessions, "http-race-g.jsonl");
  const contentA = sessionLines({ id: "sid-http-a", cwd: project, name: "HTTP Thread A" });
  const contentB = sessionLines({ id: "sid-http-b", cwd: project, name: "HTTP Thread B" });
  const contentG = sessionLines({ id: "sid-http-g", cwd: project, name: "HTTP Thread G" });
  await writeFile(fileA, contentA, "utf8");
  await writeFile(fileG, contentG, "utf8");
  await delay(40);

  const controlFile = path.join(root, "race-control.json");
  const spawnLogFile = path.join(root, "pi-spawn-log.jsonl");
  const prepTriggerFile = path.join(root, "prep-swap-trigger.json");
  await writeFile(controlFile, JSON.stringify({ mode: "normal" }), "utf8");

  // Test-only preload hook that deterministically replaces fileA -> contentB inside
  // createTab's preparation window (after validateTarget and before phase:"spawn").
  const preloadHook = path.join(root, "prep-swap-preload.mjs");
  await writeFile(preloadHook, `
import fs from "node:fs";
import fsp from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";

const triggerFile = ${JSON.stringify(prepTriggerFile)};
const targetSessionFile = ${JSON.stringify(fileA)};
const targetProjectDir = ${JSON.stringify(project)};
const replacementContent = ${JSON.stringify(contentB)};

let armedForSwap = false;
let projectStatCount = 0;

const origOpen = fsp.open;
fsp.open = async function wrappedOpen(filePath, ...rest) {
  const handle = await origOpen.call(this, filePath, ...rest);
  if (typeof filePath === "string" && path.resolve(filePath) === path.resolve(targetSessionFile) && fs.existsSync(triggerFile)) {
    armedForSwap = true;
    projectStatCount = 0;
  }
  return handle;
};

const origStat = fsp.stat;
fsp.stat = async function wrappedStat(filePath, ...rest) {
  const result = await origStat.call(this, filePath, ...rest);
  if (armedForSwap && typeof filePath === "string" && path.resolve(filePath) === path.resolve(targetProjectDir)) {
    projectStatCount += 1;
    // 1 = sessionFolderMissing inside validateTarget; 2 = resolveCwd in restoreVerifiedSavedMember;
    // 3 = resolveCwd inside createTab AFTER phase:"prepare" and BEFORE phase:"spawn".
    if (projectStatCount === 3) {
      armedForSwap = false;
      try { fs.unlinkSync(triggerFile); } catch {}
      const tmp = targetSessionFile + ".prep-swap-" + process.pid;
      fs.writeFileSync(tmp, replacementContent, "utf8");
      fs.renameSync(tmp, targetSessionFile);
    }
  }
  return result;
};
syncBuiltinESMExports();
`, "utf8");

  // Test-only Pi RPC stub logging every spawned PID + exit and supporting controlled post-spawn race modes.
  const racePi = path.join(root, "race-pi.mjs");
  await writeFile(racePi, `#!/usr/bin/env node
import { createInterface } from "node:readline";
import { appendFileSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

const controlFile = ${JSON.stringify(controlFile)};
const spawnLogFile = ${JSON.stringify(spawnLogFile)};
const targetFile = ${JSON.stringify(fileA)};
const contentB = ${JSON.stringify(contentB)};

const idx = process.argv.indexOf("--session");
const sessionFile = idx !== -1 ? process.argv[idx + 1] : undefined;

let control = { mode: "normal" };
try { control = JSON.parse(readFileSync(controlFile, "utf8")); } catch {}

const isTarget = Boolean(sessionFile && path.resolve(sessionFile) === path.resolve(targetFile));
appendFileSync(spawnLogFile, JSON.stringify({ event: "spawn", pid: process.pid, sessionFile: sessionFile || null, mode: control.mode }) + "\\n");

if (isTarget && control.mode === "swap-before-open") {
  // Simulate external replacement right after spawn boundary, before Pi opens the file.
  const tmp = targetFile + ".post-spawn-" + process.pid;
  writeFileSync(tmp, contentB, "utf8");
  renameSync(tmp, targetFile);
  writeFileSync(controlFile, JSON.stringify({ mode: "normal" }), "utf8");
}

function readHeaderId(file) {
  if (!file) return null;
  try {
    const first = readFileSync(file, "utf8").split("\\n", 1)[0];
    const header = JSON.parse(first);
    return header?.type === "session" && typeof header.id === "string" ? header.id : null;
  } catch {
    return null;
  }
}

let sessionId = readHeaderId(sessionFile) || ("fresh-" + process.pid);
if (isTarget && control.mode === "unverified-state") {
  sessionId = undefined;
  writeFileSync(controlFile, JSON.stringify({ mode: "normal" }), "utf8");
}

let exited = false;
function finish(code = 0) {
  if (exited) return;
  exited = true;
  try {
    appendFileSync(spawnLogFile, JSON.stringify({ event: "exit", pid: process.pid, sessionFile: sessionFile || null }) + "\\n");
  } catch {}
  process.exit(code);
}
process.on("SIGTERM", () => finish(0));
process.on("SIGINT", () => finish(0));

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("close", () => finish(0));
rl.on("line", (line) => {
  if (!line.trim()) return;
  let cmd;
  try { cmd = JSON.parse(line); } catch { return; }
  const respond = (data) => {
    process.stdout.write(JSON.stringify({ id: cmd.id, type: "response", command: cmd.type, success: true, data }) + "\\n");
  };
  if (cmd.type === "get_state") {
    respond({
      sessionId,
      sessionFile,
      isStreaming: false,
      isCompacting: false,
      pendingMessageCount: 0,
      messageCount: 2,
      thinkingLevel: "off",
      model: { provider: "fake", id: "fake-model" },
    });
    return;
  }
  if (cmd.type === "get_commands") { respond({ commands: [] }); return; }
  if (cmd.type === "get_messages") { respond({ messages: [] }); return; }
  respond({});
});
`, { mode: 0o755 });

  const port = await freePort();
  const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("PI_") && !k.startsWith("FAKE_")));
  const child = spawn(
    process.execPath,
    [
      "--import", preloadHook,
      serverScript,
      "--host", "127.0.0.1",
      "--port", String(port),
      "--pi", racePi,
      "--", "--session-dir", sessions,
    ],
    {
      detached: !isWindows,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...cleanEnv,
        NODE_ENV: "test",
        HOME: home,
        USERPROFILE: home,
        XDG_CONFIG_HOME: configDir,
        XDG_CACHE_HOME: cacheDir,
        XDG_STATE_HOME: stateDir,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
        PI_OFFLINE: "1",
        PI_CODING_AGENT_DIR: agent,
        PI_SESSION_SUMMARY_CONFIG_FILE: path.join(root, "session-summary.json"),
        PI_WEBUI_SETTINGS_FILE: path.join(root, "settings.json"),
        PI_WEBUI_WORKSPACES_FILE: path.join(configDir, "workspaces.json"),
        PI_WEBUI_UPDATE_TEST_HOME: coordDir,
        PI_WEBUI_RPC_SUPERVISOR: "0",
      },
    },
  );
  let logs = "";
  child.stdout.on("data", (d) => { logs = (logs + d).slice(-16_000); });
  child.stderr.on("data", (d) => { logs = (logs + d).slice(-16_000); });

  const stop = async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = new Promise((resolve) => child.once("exit", resolve));
    if (isWindows) child.kill("SIGINT");
    else {
      try { process.kill(-child.pid, "SIGINT"); } catch { child.kill("SIGINT"); }
    }
    await Promise.race([exited, delay(5_000, undefined, { ref: false })]);
    if (child.exitCode === null && child.signalCode === null) {
      if (isWindows) child.kill("SIGKILL");
      else {
        try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
      }
      await exited;
    }
  };
  t.after(stop);

  const baseURL = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 25_000;
  let ready = false;
  while (Date.now() < deadline && child.exitCode === null) {
    try {
      const res = await fetch(`${baseURL}/api/health`, { signal: AbortSignal.timeout(1_500) });
      if (res.ok && (await res.json())?.data?.startupReady !== false) { ready = true; break; }
    } catch {}
    await delay(50);
  }
  assert.equal(ready, true, `server did not start:\n${logs}`);

  const jsonFetch = async (pathname, { method = "GET", body } = {}) => {
    const res = await fetch(`${baseURL}${pathname}`, {
      method,
      headers: body !== undefined ? { "content-type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
    return { status: res.status, json: await res.json().catch(() => null) };
  };

  const readSpawnLog = async () => {
    const text = await readFile(spawnLogFile, "utf8").catch(() => "");
    return text.split("\n").filter(Boolean).map((line) => JSON.parse(line));
  };

  const waitForPidExit = async (pid) => {
    const exitDeadline = Date.now() + 5_000;
    while (Date.now() < exitDeadline) {
      try {
        process.kill(pid, 0);
      } catch {
        return true;
      }
      await delay(25);
    }
    return false;
  };

  const atomicRestoreA = async () => {
    const tmp = `${fileA}.restore-${Date.now()}`;
    await writeFile(tmp, contentA, "utf8");
    await rename(tmp, fileA);
  };

  // Seed Named A (open A pinned + open G) and zero-tab Empty WS.
  const hist = await jsonFetch("/api/tabs/history");
  assert.equal(hist.status, 200);
  const orgInit = (await jsonFetch("/api/tabs")).json.data.organization;
  const emptyWs = await jsonFetch("/api/workspaces", {
    method: "POST",
    body: {
      boot: orgInit.boot,
      catalogId: orgInit.catalogId,
      workspaceId: orgInit.workspaceId,
      activationGeneration: orgInit.activationGeneration,
      name: "HTTP Empty WS",
      groups: [],
      activeTabId: null,
      hasLocalDraftsHint: true,
      localDraftsDirty: false,
    },
  });
  assert.equal(emptyWs.status, 201);

  const openA = await jsonFetch("/api/tabs/history", {
    method: "POST",
    body: { sessionPath: fileA, sessionId: "sid-http-a" },
  });
  assert.equal(openA.status, 200);
  const tabAId = openA.json.data.tab.id;

  const openG = await jsonFetch("/api/tabs/history", {
    method: "POST",
    body: { sessionPath: fileG, sessionId: "sid-http-g" },
  });
  assert.equal(openG.status, 200);
  const tabGId = openG.json.data.tab.id;

  // Wait for priming of A and G, then Unsettle & Pin A and Unsettle G.
  assert.equal((await jsonFetch(`/api/state?tab=${encodeURIComponent(tabAId)}`)).status, 200);
  assert.equal((await jsonFetch(`/api/state?tab=${encodeURIComponent(tabGId)}`)).status, 200);
  const org1 = (await jsonFetch("/api/tabs")).json.data.organization;
  const putUnsettle = await jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: org1.boot,
      catalogId: org1.catalogId,
      workspaceId: org1.workspaceId,
      activationGeneration: org1.activationGeneration,
      actions: [
        { action: "unsettle", target: { kind: "saved", path: fileA, sessionId: "sid-http-a" }, expectedRevision: 1 },
        { action: "unsettle", target: { kind: "saved", path: fileG, sessionId: "sid-http-g" }, expectedRevision: 1 },
      ],
    },
  });
  assert.equal(putUnsettle.status, 200, JSON.stringify(putUnsettle.json));
  const putPin = await jsonFetch("/api/session-organization", {
    method: "PUT",
    body: {
      boot: org1.boot,
      catalogId: org1.catalogId,
      workspaceId: org1.workspaceId,
      activationGeneration: org1.activationGeneration,
      actions: [
        { action: "pin", target: { kind: "saved", path: fileA, sessionId: "sid-http-a" }, expectedRevision: putUnsettle.json.data.results[0].record.revision },
      ],
    },
  });
  assert.equal(putPin.status, 200);

  const savedWsA = await jsonFetch("/api/workspaces", {
    method: "POST",
    body: {
      boot: org1.boot,
      catalogId: org1.catalogId,
      workspaceId: org1.workspaceId,
      activationGeneration: org1.activationGeneration,
      name: "HTTP Named A",
      groups: [{ title: "HTTP Group", tabIds: [tabAId, tabGId] }],
      activeTabId: tabAId,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
    },
  });
  assert.equal(savedWsA.status, 201);
  const wsAId = savedWsA.json.data.workspace.id;

  // Also make A dirty (hasLocalDraftsHint via load to Empty WS) so automatic_draft holds A + G as well!
  const loadEmpty = async ({ localDraftsDirty = false, discardCurrent = false } = {}) => {
    const snap = (await jsonFetch("/api/tabs")).json.data;
    const res = await jsonFetch(`/api/workspaces/${encodeURIComponent(emptyWs.json.data.workspace.id)}/load`, {
      method: "POST",
      body: {
        boot: snap.organization.boot,
        catalogId: snap.organization.catalogId,
        workspaceId: snap.organization.workspaceId,
        activationGeneration: snap.organization.activationGeneration,
        groups: [],
        activeTabId: null,
        hasLocalDraftsHint: localDraftsDirty,
        localDraftsDirty,
        replaceOpenTabs: true,
        ...(discardCurrent ? { discardCurrent: true } : { autoSaveCurrent: true }),
        confirmedTabs: snap.tabs.map((tab) => ({ id: tab.id, actionToken: tab.actionToken })),
      },
    });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    return res.json.data;
  };

  const switchedToEmpty = await loadEmpty({ localDraftsDirty: true });
  assert.equal(switchedToEmpty.savedAutomaticDraft, true, "dirty A must be saved to automatic_draft");

  // --- CASE 1: Replacement during createTab preparation window (after validateTarget, before phase:"spawn") ---
  const logBeforePrep = (await readSpawnLog()).length;
  await writeFile(prepTriggerFile, JSON.stringify({ armed: true }), "utf8");
  const orgBeforePrep = (await jsonFetch("/api/tabs")).json.data.organization;
  const loadPrep = await jsonFetch(`/api/workspaces/${encodeURIComponent(wsAId)}/load`, {
    method: "POST",
    body: {
      boot: orgBeforePrep.boot,
      catalogId: orgBeforePrep.catalogId,
      workspaceId: orgBeforePrep.workspaceId,
      activationGeneration: orgBeforePrep.activationGeneration,
      groups: [],
      activeTabId: null,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [],
    },
  });
  assert.equal(loadPrep.status, 200, JSON.stringify(loadPrep.json));
  assert.equal(await readFile(prepTriggerFile, "utf8").then(() => true, () => false), false, "preparation swap hook must have fired before spawn");
  assert.equal(loadPrep.json.data.partial, true, "preparation replacement must produce partial restore");
  assert.equal(loadPrep.json.data.idMap[tabAId], undefined, "replaced A must NOT publish idMap entry");
  assert.ok(loadPrep.json.data.idMap[tabGId], "sibling G must restore");
  assert.equal(loadPrep.json.data.tabs.length, 1, `only sibling G should be live: ${JSON.stringify(loadPrep.json.data.tabs)}`);
  assert.equal(loadPrep.json.data.tabs[0].organizationTarget?.sessionId, "sid-http-g");
  assert.ok(
    loadPrep.json.data.warnings.some((w) => w.savedTabId === tabAId && w.code === "session_identity_mismatch"),
    `expected session_identity_mismatch warning: ${JSON.stringify(loadPrep.json.data.warnings)}`,
  );
  const newSpawnsPrep = (await readSpawnLog()).slice(logBeforePrep).filter((e) => e.event === "spawn");
  assert.equal(
    newSpawnsPrep.some((e) => e.sessionFile && path.resolve(e.sessionFile) === path.resolve(fileA)),
    false,
    `ZERO Pi process may spawn for fileA after preparation swap: ${JSON.stringify(newSpawnsPrep)}`,
  );

  // --- CASE 2: Contradictory RPC owner after spawn (file swapped right after spawn, Pi opens sid-http-b) ---
  await atomicRestoreA();
  await loadEmpty({ discardCurrent: true });
  const logBeforeContra = (await readSpawnLog()).length;
  await writeFile(controlFile, JSON.stringify({ mode: "swap-before-open" }), "utf8");
  const orgBeforeContra = (await jsonFetch("/api/tabs")).json.data.organization;
  const loadContra = await jsonFetch(`/api/workspaces/${encodeURIComponent(wsAId)}/load`, {
    method: "POST",
    body: {
      boot: orgBeforeContra.boot,
      catalogId: orgBeforeContra.catalogId,
      workspaceId: orgBeforeContra.workspaceId,
      activationGeneration: orgBeforeContra.activationGeneration,
      groups: [],
      activeTabId: null,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [],
    },
  });
  assert.equal(loadContra.status, 200, JSON.stringify(loadContra.json));
  assert.equal(loadContra.json.data.partial, true, "contradictory RPC owner must produce partial restore");
  assert.equal(loadContra.json.data.idMap[tabAId], undefined, "contradictory RPC owner must NOT publish idMap entry");
  assert.ok(loadContra.json.data.idMap[tabGId], "sibling G must still restore");
  assert.equal(loadContra.json.data.tabs.length, 1, `contradictory B tab must be discarded: ${JSON.stringify(loadContra.json.data.tabs)}`);
  assert.equal(loadContra.json.data.tabs[0].organizationTarget?.sessionId, "sid-http-g");
  assert.ok(
    loadContra.json.data.warnings.some((w) => w.savedTabId === tabAId && w.code === "session_identity_mismatch"),
    `expected session_identity_mismatch warning: ${JSON.stringify(loadContra.json.data.warnings)}`,
  );
  const contraEvents = (await readSpawnLog()).slice(logBeforeContra);
  const spawnedContra = contraEvents.find((e) => e.event === "spawn" && e.sessionFile && path.resolve(e.sessionFile) === path.resolve(fileA));
  assert.ok(spawnedContra, "test must have exercised actual post-spawn Pi child for fileA");
  assert.equal(await waitForPidExit(spawnedContra.pid), true, `discarded contradictory child PID ${spawnedContra.pid} must exit (no orphan)`);
  const tabsAfterContra = (await jsonFetch("/api/tabs")).json.data;
  assert.equal(tabsAfterContra.tabs.length, 1);
  assert.equal(tabsAfterContra.workspaceLayout.idMap[tabAId], undefined, "GET /api/tabs workspaceLayout must not map rejected A");
  const orgSnapWhileReplaced = (await jsonFetch("/api/session-organization")).json.data;
  assert.equal(orgSnapWhileReplaced.records.some((r) => r.sessionId === "sid-http-b"), false, "B must have zero organization choices");
  await atomicRestoreA();
  const orgSnapAfterRestoreA = (await jsonFetch("/api/session-organization")).json.data;
  assert.ok(orgSnapAfterRestoreA.records.some((r) => r.kind === "saved" && r.sessionId === "sid-http-a" && r.pinOrder > 0), "A's pin preserved once A is back on disk");
  assert.equal(orgSnapAfterRestoreA.records.some((r) => r.sessionId === "sid-http-b"), false, "B must still have zero organization choices");

  // --- CASE 3: Unverified RPC owner after spawn (missing sessionId in get_state) ---
  await loadEmpty({ discardCurrent: true });
  const logBeforeUnver = (await readSpawnLog()).length;
  await writeFile(controlFile, JSON.stringify({ mode: "unverified-state" }), "utf8");
  const orgBeforeUnver = (await jsonFetch("/api/tabs")).json.data.organization;
  const loadUnver = await jsonFetch(`/api/workspaces/${encodeURIComponent(wsAId)}/load`, {
    method: "POST",
    body: {
      boot: orgBeforeUnver.boot,
      catalogId: orgBeforeUnver.catalogId,
      workspaceId: orgBeforeUnver.workspaceId,
      activationGeneration: orgBeforeUnver.activationGeneration,
      groups: [],
      activeTabId: null,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [],
    },
  });
  assert.equal(loadUnver.status, 200, JSON.stringify(loadUnver.json));
  assert.equal(loadUnver.json.data.partial, true);
  assert.equal(loadUnver.json.data.idMap[tabAId], undefined, "unverified owner must NOT publish idMap entry");
  assert.equal(loadUnver.json.data.tabs.length, 1, "unverified owner must be discarded");
  assert.ok(loadUnver.json.data.warnings.some((w) => w.savedTabId === tabAId && w.code === "session_identity_mismatch"));
  const unverEvents = (await readSpawnLog()).slice(logBeforeUnver);
  const spawnedUnver = unverEvents.find((e) => e.event === "spawn" && e.sessionFile && path.resolve(e.sessionFile) === path.resolve(fileA));
  assert.ok(spawnedUnver, "test must have exercised actual post-spawn Pi child for unverified case");
  assert.equal(await waitForPidExit(spawnedUnver.pid), true, `discarded unverified child PID ${spawnedUnver.pid} must exit (no orphan)`);

  // --- CASE 4: Positive matching restore of Named A AND Automatic draft ---
  await atomicRestoreA();
  await loadEmpty({ discardCurrent: true });
  const orgBeforePosNamed = (await jsonFetch("/api/tabs")).json.data.organization;
  const loadPosNamed = await jsonFetch(`/api/workspaces/${encodeURIComponent(wsAId)}/load`, {
    method: "POST",
    body: {
      boot: orgBeforePosNamed.boot,
      catalogId: orgBeforePosNamed.catalogId,
      workspaceId: orgBeforePosNamed.workspaceId,
      activationGeneration: orgBeforePosNamed.activationGeneration,
      groups: [],
      activeTabId: null,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [],
    },
  });
  assert.equal(loadPosNamed.status, 200, JSON.stringify(loadPosNamed.json));
  assert.equal(loadPosNamed.json.data.partial, false, `positive named restore must succeed cleanly: ${JSON.stringify(loadPosNamed.json.data.warnings)}`);
  assert.equal(loadPosNamed.json.data.warnings.length, 0);
  assert.equal(loadPosNamed.json.data.tabs.length, 2);
  const restoredNamedA = loadPosNamed.json.data.tabs.find((tab) => tab.id === loadPosNamed.json.data.idMap[tabAId]);
  assert.equal(restoredNamedA?.sessionId, "sid-http-a");
  assert.equal(restoredNamedA?.organizationTarget?.sessionId, "sid-http-a");

  // Positive matching restore of Automatic draft as well.
  const tabsForAuto = (await jsonFetch("/api/tabs")).json.data;
  const loadPosAuto = await jsonFetch("/api/workspaces/automatic_draft/load", {
    method: "POST",
    body: {
      boot: tabsForAuto.organization.boot,
      catalogId: tabsForAuto.organization.catalogId,
      workspaceId: tabsForAuto.organization.workspaceId,
      activationGeneration: tabsForAuto.organization.activationGeneration,
      groups: loadPosNamed.json.data.groups,
      activeTabId: loadPosNamed.json.data.activeTabId,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: tabsForAuto.tabs.map((tab) => ({ id: tab.id, actionToken: tab.actionToken })),
    },
  });
  assert.equal(loadPosAuto.status, 200, JSON.stringify(loadPosAuto.json));
  assert.equal(loadPosAuto.json.data.partial, false, `positive automatic draft restore must succeed cleanly: ${JSON.stringify(loadPosAuto.json.data.warnings)}`);
  assert.equal(loadPosAuto.json.data.warnings.length, 0);
  assert.equal(loadPosAuto.json.data.tabs.length, 2);
  const restoredAutoA = loadPosAuto.json.data.tabs.find((tab) => tab.organizationTarget?.sessionId === "sid-http-a");
  assert.equal(restoredAutoA?.sessionId, "sid-http-a");
});
