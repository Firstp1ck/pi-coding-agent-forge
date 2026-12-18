import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createSessionHistory } from "../lib/server/session-history.mjs";
import { createSessionPathReservations } from "../lib/server/session-file-actions.mjs";
import { createSidebarLiveIdentityService } from "../lib/server/sidebar-live-identity.mjs";
import { createSidebarOrganizationStore } from "../lib/server/sidebar-organization-store.mjs";
import { createSidebarWorkspaceService } from "../lib/server/sidebar-workspace.mjs";
import { sessionPathKey } from "../lib/session-actions.mjs";

async function makeScratchDir(prefix = "pi-switch-recovery-") {
  return mkdtemp(path.join(tmpdir(), prefix));
}

function sessionLines({ id, cwd, name, prompt = "Work on task" }) {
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
      message: { role: "assistant", content: [{ type: "text", text: "Done." }], timestamp: base + 2_000 },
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

async function createRecoveryHarness(t, {
  bootIdentity = "boot-1",
  existingDir = null,
  fsOps = undefined,
  workspacesFile: customWorkspacesFile = undefined,
  renameTabIdOnRestore = true,
  failCreateTabIds = new Set(),
  failStopTabIds = new Set(),
  onStopTab = null,
  testHooks = {},
} = {}) {
  const dir = existingDir || await makeScratchDir();
  if (!existingDir) {
    t.after(() => rm(dir, { recursive: true, force: true }));
  }
  const agentDir = path.join(dir, "agent");
  const sessionsDir = path.join(dir, "sessions");
  const projectDir = path.join(dir, "project");
  const workspacesFile = customWorkspacesFile === undefined
    ? path.join(dir, "config", "workspaces.json")
    : customWorkspacesFile;
  await mkdir(agentDir, { recursive: true });
  await mkdir(sessionsDir, { recursive: true });
  await mkdir(projectDir, { recursive: true });

  const reservations = createSessionPathReservations();
  const tabs = new Map();
  const events = [];
  const stopCalls = [];
  const launchedHistory = [];
  let nextIndex = 1;
  let nextSeq = 1;
  let clock = 1_770_000_000_000;

  const store = createSidebarOrganizationStore({
    agentDir,
    profileDir: agentDir,
    sessionRoot: sessionsDir,
    customDir: true,
    agent: "pi",
    workspacesFile,
    bootIdentity,
    now: () => clock,
    ...(fsOps ? { fsOps } : {}),
  });
  await store.open();

  const sessionHistory = createSessionHistory({
    root: sessionsDir,
    customDir: true,
    reservations,
    findOpen: (file) => {
      const key = sessionPathKey(file);
      return [...tabs.values()].find((tab) => tab.sessionFile && sessionPathKey(tab.sessionFile) === key) || null;
    },
    resume: () => { throw new Error("unused"); },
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

  function issueToken(tab) {
    return `${tab.id}:${tab.sessionId || ""}:${tab.working ? "w" : "i"}`;
  }

  function verifyToken(tab, token, { activity = true } = {}) {
    if (typeof token !== "string") return false;
    const parts = token.split(":");
    if (parts.length !== 3) return false;
    if (parts[0] !== tab.id || parts[1] !== (tab.sessionId || "")) return false;
    return !activity || parts[2] === (tab.working ? "w" : "i");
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
    };
    tabs.set(id, tab);
    identity.initTabIdentity(tab, {
      restoredConversationKey: props.restoredConversationKey || null,
      verifiedSaved: props.verifiedSaved !== undefined
        ? props.verifiedSaved
        : (props.sessionFile && props.sessionId ? { path: props.sessionFile, sessionId: props.sessionId } : null),
    });
    return tab;
  }

  function serializeTab(tab) {
    return {
      id: tab.id,
      index: tab.index,
      title: tab.title,
      cwd: tab.cwd,
      sessionFile: tab.sessionFile,
      sessionId: tab.sessionId,
      actionToken: issueToken(tab),
      organizationTarget: identity.targetForTab(tab),
    };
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
    listTabs: () => [...tabs.values()].map(serializeTab),
    firstTabId: () => tabs.keys().next().value || null,
    currentSessionState: async (tab) => ({
      sessionFile: tab.sessionFile,
      sessionId: tab.sessionId,
      isStreaming: tab.working === true,
      pendingMessageCount: tab.pendingInput ? 1 : 0,
    }),
    tabSessionPathKey: (tab) => (tab?.sessionFile ? sessionPathKey(tab.sessionFile) : ""),
    verifyTabActionToken: verifyToken,
    closeTabsReport: async (ids, { actionTokens, reason } = {}) => {
      stopCalls.push({ ids: [...ids], reason });
      const closed = [];
      const closedSessions = [];
      const failed = [];
      for (const id of ids) {
        const tab = tabs.get(id);
        if (!tab) continue;
        if (failStopTabIds.has(id)) {
          failed.push({ id, message: `stop refused for ${id}` });
          continue;
        }
        if (actionTokens?.[id] && !verifyToken(tab, actionTokens[id], { activity: true })) {
          failed.push({ id, message: `${tab.title} changed since you confirmed` });
          continue;
        }
        const preStopIdentity = identity.captureTabIdentitySnapshot(tab);
        const preStopSessionFile = tab.sessionFile || null;
        const preStopSessionId = tab.sessionId || null;
        if (onStopTab) {
          await onStopTab(tab, { reason });
        }
        identity.clearTab(tab);
        tabs.delete(id);
        closed.push({
          id,
          closedSessionFile: tab.sessionFile || null,
          closedLifecycle: {
            preStopIdentity,
            preStopSessionFile,
            preStopSessionId,
          },
        });
        if (tab.sessionFile) closedSessions.push({ sessionPath: tab.sessionFile });
      }
      return { closed, closedSessions, failed };
    },
    openSessionOnce: async (_file, launch) => launch(),
    resolveNoProjectWorkspace: async () => ({}),
    resolveCwd: async (cwd, fallback) => cwd || fallback,
    statPath: async (file) => fs.stat(file).catch(() => null),
    createTab: async (props) => {
      props.beforeLaunch?.({ phase: "prepare", cwd: props.cwd, sessionFile: props.sessionFile });
      if (failCreateTabIds.has(props.id)) {
        throw Object.assign(new Error(`Simulated launch failure for ${props.id}`), { statusCode: 500 });
      }
      props.beforeLaunch?.({ phase: "spawn", cwd: props.cwd, sessionFile: props.sessionFile });
      const id = renameTabIdOnRestore ? `reborn-${nextSeq++}` : (props.id || `tab-${nextSeq++}`);
      launchedHistory.push({
        requestedId: props.id,
        assignedId: id,
        sessionFile: props.sessionFile || null,
        sessionId: props.verifiedSaved?.sessionId || null,
        restoredConversationKey: props.restoredConversationKey || null,
      });
      return addLiveTab({
        id,
        title: props.title,
        titleSource: props.titleSource,
        cwd: props.cwd,
        conversationStarted: props.conversationStarted,
        sessionFile: props.sessionFile,
        sessionId: props.verifiedSaved?.sessionId || null,
        verifiedSaved: props.verifiedSaved || null,
        restoredConversationKey: props.restoredConversationKey || null,
      });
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
    store,
    sessionHistory,
    identity,
    workspaceSvc,
    tabs,
    events,
    stopCalls,
    launchedHistory,
    addLiveTab,
    issueToken,
  };
}

test("before-rename commit EIO with zero tabs and dirty local drafts recovers cleanly so Save/Load work immediately and after restart", async (t) => {
  let failNext = false;
  let targetFile = null;
  let injected = false;
  const probeFs = {
    ...fs,
    rename: async (...args) => {
      if (failNext && args[1] === targetFile) {
        failNext = false;
        throw Object.assign(new Error("failed commit before rename"), { code: "EIO" });
      }
      return fs.rename(...args);
    },
  };

  const h = await createRecoveryHarness(t, {
    fsOps: probeFs,
    testHooks: {
      beforeCommitSwitch() {
        if (!injected) {
          failNext = true;
          injected = true;
        }
      },
    },
  });

  const savedA = await h.workspaceSvc.saveWorkspace({ name: "A", hasLocalDraftsHint: true });
  targetFile = h.store.getStatus().storageFile;
  const activationBefore = h.identity.publicContext().activationGeneration;

  let firstErr = null;
  try {
    await h.workspaceSvc.loadWorkspace(savedA.workspace.id, {
      hasLocalDraftsHint: true,
      localDraftsDirty: true,
      autoSaveCurrent: true,
      confirmedTabs: [],
    });
  } catch (err) {
    firstErr = err;
  }

  assert.ok(firstErr, "failed commit before rename must reject the switch");
  assert.equal(firstErr.code, "EIO");
  assert.equal(firstErr.data.recovered, true);
  assert.equal(firstErr.data.recoveryResolution, "rolled_back_to_source");
  assert.equal(firstErr.data.savedAutomaticDraft, true);
  assert.equal(firstErr.data.organization.status, "ready");
  assert.equal(firstErr.data.organization.readOnly, false);
  assert.equal(firstErr.data.organization.activationGeneration, activationBefore + 1);

  const status = h.store.getStatus();
  const disk = JSON.parse(await readFile(targetFile, "utf8"));
  assert.equal(status.status, "ready");
  assert.equal(status.readOnly, false);
  assert.equal(disk.pendingSwitch, null, "pendingSwitch must be cleared on disk after recovery");
  assert.equal(status.activationGeneration, disk.activationGeneration);
  assert.ok(disk.automaticDraft, "outgoing dirty draft must be preserved in automaticDraft");
  assert.ok(h.store.getAutomaticDraftSummary(), "in-memory automaticDraft must match disk");

  // Stale envelope from before recovery is rejected with 409 STALE_ACTIVATION.
  await assert.rejects(
    h.workspaceSvc.saveWorkspace({
      boot: status.boot,
      catalogId: status.catalogId,
      workspaceId: status.workspaceId,
      activationGeneration: activationBefore,
      name: "Stale B",
      hasLocalDraftsHint: true,
    }),
    (err) => err?.statusCode === 409 && err?.code === "STALE_ACTIVATION",
  );

  // Immediate Save and Load succeed WITHOUT restart.
  const savedB = await h.workspaceSvc.saveWorkspace({ name: "B", hasLocalDraftsHint: true });
  assert.equal(savedB.workspace.name, "B");
  const loadedA = await h.workspaceSvc.loadWorkspace(savedA.workspace.id, {
    hasLocalDraftsHint: true,
    localDraftsDirty: true,
    autoSaveCurrent: true,
    confirmedTabs: [],
  });
  assert.equal(loadedA.organization.status, "ready");
  assert.ok(loadedA.automaticDraft);

  // Restarted store sees coherent state and preserved automaticDraft.
  const restarted = createSidebarOrganizationStore({
    agentDir: h.agentDir,
    profileDir: h.agentDir,
    sessionRoot: h.sessionsDir,
    customDir: true,
    agent: "pi",
    workspacesFile: h.workspacesFile,
    bootIdentity: "boot-2",
  });
  const restartStatus = await restarted.open();
  assert.equal(restartStatus.status, "ready");
  assert.equal(restartStatus.activationGeneration, loadedA.organization.activationGeneration);
  assert.ok(restarted.getAutomaticDraftSummary());
  assert.equal((await restarted.listAllWorkspaces()).workspaces.length, 2);
});

test("lost commit acknowledgement (EIO after real rename) reconciles under lock so memory, disk, client events, and immediate Save/Load stay coherent", async (t) => {
  let failNext = false;
  let targetFile = null;
  let injected = false;
  const probeFs = {
    ...fs,
    rename: async (...args) => {
      if (failNext && args[1] === targetFile) {
        failNext = false;
        await fs.rename(...args);
        throw Object.assign(new Error("failed commit after rename"), { code: "EIO" });
      }
      return fs.rename(...args);
    },
  };

  const h = await createRecoveryHarness(t, {
    fsOps: probeFs,
    testHooks: {
      beforeCommitSwitch() {
        if (!injected) {
          failNext = true;
          injected = true;
        }
      },
    },
  });

  const savedA = await h.workspaceSvc.saveWorkspace({ name: "A", hasLocalDraftsHint: true });
  targetFile = h.store.getStatus().storageFile;

  // Record a pre-switch Undo ticket and verify lost-ack reconciliation still retires it.
  const sUndo = path.join(h.sessionsDir, "undo-retire.jsonl");
  await writeFile(sUndo, sessionLines({ id: "sid-undo-retire", cwd: h.projectDir, name: "Undo Retire" }));
  const closeRes = await h.store.recordCloseSettlement({
    targets: [{ target: { kind: "saved", path: sUndo, sessionId: "sid-undo-retire" } }],
    reason: "close",
  });
  const preSwitchTicket = closeRes.undoTickets[0];
  assert.ok(preSwitchTicket);

  const loaded = await h.workspaceSvc.loadWorkspace(savedA.workspace.id, {
    hasLocalDraftsHint: true,
    localDraftsDirty: true,
    autoSaveCurrent: true,
    confirmedTabs: [],
  });

  const status = h.store.getStatus();
  const disk = JSON.parse(await readFile(targetFile, "utf8"));
  assert.equal(status.status, "ready");
  assert.equal(disk.pendingSwitch, null);
  assert.equal(status.activationGeneration, 2);
  assert.equal(disk.activationGeneration, 2);
  assert.equal(loaded.organization.activationGeneration, 2);
  assert.ok(h.store.getAutomaticDraftSummary(), "memory must report automaticDraft matching disk");
  assert.ok(disk.automaticDraft, "disk must have automaticDraft");
  assert.equal(loaded.savedAutomaticDraft, true);
  assert.ok(disk.lastCommittedSwitch?.switchId, "durable commit switchId must be persisted");

  const loadedEvents = h.events.filter((ev) => ev.type === "webui_workspace_loaded");
  assert.equal(loadedEvents.length, 1);
  assert.equal(loadedEvents[0].organization.activationGeneration, 2);

  // Prior Undo ticket must be retired after reconciled commit.
  const undoCheck = h.store.validateUndoReopenSync({ undoTicket: preSwitchTicket.undoId });
  assert.equal(undoCheck.ok, false);

  // Immediate Save and Load succeed WITHOUT restart (no STALE_ACTIVATION).
  const savedB = await h.workspaceSvc.saveWorkspace({ name: "B", hasLocalDraftsHint: true });
  assert.equal(savedB.workspace.name, "B");
  const loadedAgain = await h.workspaceSvc.loadWorkspace(savedA.workspace.id, {
    hasLocalDraftsHint: true,
    localDraftsDirty: true,
    autoSaveCurrent: true,
    confirmedTabs: [],
  });
  assert.equal(loadedAgain.organization.activationGeneration, 3);

  // Restarted store stays coherent.
  const restarted = createSidebarOrganizationStore({
    agentDir: h.agentDir,
    profileDir: h.agentDir,
    sessionRoot: h.sessionsDir,
    customDir: true,
    agent: "pi",
    workspacesFile: h.workspacesFile,
    bootIdentity: "boot-2",
  });
  await restarted.open();
  assert.equal(restarted.getStatus().activationGeneration, 3);
  assert.ok(restarted.getAutomaticDraftSummary());
});

test("stopped members + before-rename commit EIO preserves outgoing changes and selected automatic draft without repeated stops or launches", async (t) => {
  let failNext = false;
  let targetFile = null;
  let armOnNextCommit = false;
  const probeFs = {
    ...fs,
    rename: async (...args) => {
      if (failNext && args[1] === targetFile) {
        failNext = false;
        throw Object.assign(new Error("commit rename EIO"), { code: "EIO" });
      }
      return fs.rename(...args);
    },
  };

  const h = await createRecoveryHarness(t, {
    fsOps: probeFs,
    testHooks: {
      beforeCommitSwitch() {
        if (armOnNextCommit) {
          armOnNextCommit = false;
          failNext = true;
        }
      },
    },
  });

  const sDest = path.join(h.sessionsDir, "dest-b.jsonl");
  const sOut = path.join(h.sessionsDir, "out-a.jsonl");
  const sAuto = path.join(h.sessionsDir, "selected-auto.jsonl");
  await writeFile(sDest, sessionLines({ id: "sid-dest-b", cwd: h.projectDir, name: "Dest B" }));
  await writeFile(sOut, sessionLines({ id: "sid-out-a", cwd: h.projectDir, name: "Out A" }));
  await writeFile(sAuto, sessionLines({ id: "sid-selected-auto", cwd: h.projectDir, name: "Selected Auto" }));
  await delay(30);

  // Save named workspace B with destination open member D1.
  const tabD1 = h.addLiveTab({ id: "d-1", sessionFile: sDest, sessionId: "sid-dest-b", title: "Dest B" });
  const savedB = await h.workspaceSvc.saveWorkspace({
    name: "Named B",
    groups: [{ title: "B Group", tabIds: [tabD1.id] }],
    activeTabId: tabD1.id,
  });
  h.tabs.clear();

  // Part A: Outgoing workspace has stopped saved tab T1 + stopped pinned unsaved tab T2.
  const t1 = h.addLiveTab({ id: "t-out-1", sessionFile: sOut, sessionId: "sid-out-a", title: "Out A" });
  const t2 = h.addLiveTab({ id: "t-out-2", title: "Unsaved Pinned", conversationStarted: false, verifiedSaved: null });
  await h.identity.recordNewLiveTab(t2);
  const t2Token = h.identity.targetForTab(t2).token;
  const ctxA = h.identity.publicContext();
  await h.store.applyActions({
    boot: ctxA.boot,
    catalogId: ctxA.catalogId,
    workspaceId: ctxA.workspaceId,
    activationGeneration: ctxA.activationGeneration,
    actions: [{ action: "pin", target: h.identity.targetForTab(t2), expectedRevision: 1 }],
  });

  targetFile = h.store.getStatus().storageFile;
  armOnNextCommit = true;
  h.stopCalls.length = 0;
  h.launchedHistory.length = 0;

  let errA = null;
  try {
    await h.workspaceSvc.loadWorkspace(savedB.workspace.id, {
      boot: ctxA.boot,
      catalogId: ctxA.catalogId,
      workspaceId: ctxA.workspaceId,
      activationGeneration: ctxA.activationGeneration,
      groups: [{ title: "Out Group", tabIds: [t1.id, t2.id] }],
      activeTabId: t2.id,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [
        { id: t1.id, actionToken: h.issueToken(t1) },
        { id: t2.id, actionToken: h.issueToken(t2) },
      ],
    });
  } catch (err) {
    errA = err;
  }
  assert.ok(errA);
  assert.equal(errA.code, "EIO");
  assert.equal(errA.data.recovered, true);
  assert.equal(errA.data.savedAutomaticDraft, true);
  assert.equal(h.stopCalls.length, 1, "outgoing tabs stopped once");
  assert.equal(h.tabs.size, 0, "stopped outgoing tabs stay closed");
  assert.equal(h.launchedHistory.length, 0, "destination must not launch when commit did not happen");

  // Immediate Save recovers the stopped members (including pinned unsaved T2 + group).
  const savedRecovered = await h.workspaceSvc.saveWorkspace({ name: "Recovered A" });
  assert.equal(savedRecovered.workspace.tabCount, 2);

  // Immediate retry of Load B does NOT stop anything again and launches D1 ONCE!
  h.stopCalls.length = 0;
  h.launchedHistory.length = 0;
  const loadedB = await h.workspaceSvc.loadWorkspace(savedB.workspace.id, {
    replaceOpenTabs: true,
    autoSaveCurrent: true,
  });
  assert.equal(h.stopCalls.length, 0, "no repeated stops on retry");
  assert.equal(h.launchedHistory.length, 1, "destination member launched once");
  assert.equal(h.launchedHistory[0].sessionId, "sid-dest-b");
  assert.equal(loadedB.tabs.length, 1);

  // Part B: Selected automatic_draft target fails BEFORE rename after stopping T3.
  // Seed SelectedAuto into automaticDraft slot.
  const tAutoSeed = h.addLiveTab({ id: "t-auto-seed", sessionFile: sAuto, sessionId: "sid-selected-auto", title: "Selected Auto" });
  const stageSeed = await h.store.stageWorkspaceSwitch({
    targetKind: "new_workspace",
    outgoingContext: {
      name: "Selected Auto Slot",
      openMembers: [{
        id: tAutoSeed.id,
        title: "Selected Auto",
        cwd: h.projectDir,
        conversationStarted: true,
        sessionFile: sAuto,
        sessionId: "sid-selected-auto",
      }],
    },
  });
  await h.store.commitWorkspaceSwitch(stageSeed.switchId);
  h.tabs.clear();
  const selectedAutoRev = h.store.getAutomaticDraftSummary().revisionId;
  assert.ok(selectedAutoRev);

  const t3 = h.addLiveTab({ id: "t-out-3", title: "Draft Swap Outgoing", conversationStarted: false, verifiedSaved: null });
  await h.identity.recordNewLiveTab(t3);
  const t3Token = h.identity.targetForTab(t3).token;
  const ctxB = h.identity.publicContext();
  await h.store.applyActions({
    boot: ctxB.boot,
    catalogId: ctxB.catalogId,
    workspaceId: ctxB.workspaceId,
    activationGeneration: ctxB.activationGeneration,
    actions: [{ action: "pin", target: h.identity.targetForTab(t3), expectedRevision: 1 }],
  });

  armOnNextCommit = true;
  h.stopCalls.length = 0;
  h.launchedHistory.length = 0;
  let errAuto = null;
  try {
    await h.workspaceSvc.loadWorkspace("automatic_draft", {
      boot: ctxB.boot,
      catalogId: ctxB.catalogId,
      workspaceId: ctxB.workspaceId,
      activationGeneration: ctxB.activationGeneration,
      groups: [{ title: "G3", tabIds: [t3.id] }],
      activeTabId: t3.id,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [{ id: t3.id, actionToken: h.issueToken(t3) }],
    });
  } catch (err) {
    errAuto = err;
  }
  assert.ok(errAuto);
  assert.equal(errAuto.code, "EIO");
  assert.equal(errAuto.data.recovered, true);
  assert.equal(errAuto.data.savedAutomaticDraft, false, "must NOT clobber selected automatic draft on rollback");
  assert.equal(h.store.getAutomaticDraftSummary()?.revisionId, selectedAutoRev, "selected automatic draft remains intact");
  assert.equal(h.launchedHistory.length, 0);

  // Retrying automatic_draft with 0 live tabs loads SelectedAuto ONCE and moves recovered T3 into automaticDraft!
  h.stopCalls.length = 0;
  const retryAuto = await h.workspaceSvc.loadWorkspace("automatic_draft", {
    targetRevisionId: selectedAutoRev,
    replaceOpenTabs: true,
    autoSaveCurrent: true,
  });
  assert.equal(h.stopCalls.length, 0);
  assert.equal(h.launchedHistory.length, 1);
  assert.equal(retryAuto.tabs[0].organizationTarget?.sessionId, "sid-selected-auto");
  assert.equal(retryAuto.savedAutomaticDraft, true);

  // Swap back to automatic_draft -> restores T3 with its liveToken, group, activeTabId, and pin!
  const swapBack = await h.workspaceSvc.loadWorkspace("automatic_draft", {
    replaceOpenTabs: true,
    autoSaveCurrent: true,
    confirmedTabs: retryAuto.tabs.map((tab) => ({ id: tab.id, actionToken: tab.actionToken })),
  });
  assert.equal(swapBack.tabs.length, 1);
  assert.equal(swapBack.tabs[0].organizationTarget?.token, t3Token);
  assert.deepEqual(swapBack.groups, [{ title: "G3", tabIds: [swapBack.tabs[0].id] }]);
  assert.equal(swapBack.activeTabId, swapBack.tabs[0].id);
  assert.ok(h.store.getSnapshot().records.some((r) => r.kind === "transient" && r.token === t3Token && r.pinOrder > 0));
  assert.ok(t2Token);
});

test("stopped members + lost commit acknowledgement continues partial destination restore once without repeated stops or launches", async (t) => {
  let failNext = false;
  let targetFile = null;
  let injected = false;
  const probeFs = {
    ...fs,
    rename: async (...args) => {
      if (failNext && args[1] === targetFile) {
        failNext = false;
        await fs.rename(...args);
        throw Object.assign(new Error("lost ack after real rename"), { code: "EIO" });
      }
      return fs.rename(...args);
    },
  };

  const failCreateTabIds = new Set(["d-fail"]);
  const h = await createRecoveryHarness(t, {
    fsOps: probeFs,
    failCreateTabIds,
    testHooks: {
      beforeCommitSwitch() {
        if (!injected) {
          failNext = true;
          injected = true;
        }
      },
    },
  });

  const sOk = path.join(h.sessionsDir, "dest-ok.jsonl");
  const sFail = path.join(h.sessionsDir, "dest-fail.jsonl");
  const sOut = path.join(h.sessionsDir, "outgoing.jsonl");
  await writeFile(sOk, sessionLines({ id: "sid-dest-ok", cwd: h.projectDir, name: "Dest OK" }));
  await writeFile(sFail, sessionLines({ id: "sid-dest-fail", cwd: h.projectDir, name: "Dest Fail" }));
  await writeFile(sOut, sessionLines({ id: "sid-outgoing", cwd: h.projectDir, name: "Outgoing" }));
  await delay(30);

  // Save named workspace with two destination members (one will succeed, one will fail to create -> partial recovery).
  const dOk = h.addLiveTab({ id: "d-ok", sessionFile: sOk, sessionId: "sid-dest-ok", title: "Dest OK" });
  const dFail = h.addLiveTab({ id: "d-fail", sessionFile: sFail, sessionId: "sid-dest-fail", title: "Dest Fail" });
  const savedTarget = await h.workspaceSvc.saveWorkspace({
    name: "Partial Target",
    groups: [{ title: "Target Group", tabIds: [dOk.id, dFail.id] }],
    activeTabId: dOk.id,
  });
  h.tabs.clear();

  // Set up dirty outgoing workspace with live member T-out.
  const tOut = h.addLiveTab({ id: "t-out", sessionFile: sOut, sessionId: "sid-outgoing", title: "Outgoing" });
  const ctx0 = h.identity.publicContext();
  await h.store.applyActions({
    boot: ctx0.boot,
    catalogId: ctx0.catalogId,
    workspaceId: ctx0.workspaceId,
    activationGeneration: ctx0.activationGeneration,
    actions: [{ action: "unsettle", target: { kind: "saved", path: sOut, sessionId: "sid-outgoing" }, expectedRevision: 0 }],
  });

  targetFile = h.store.getStatus().storageFile;
  h.stopCalls.length = 0;
  h.launchedHistory.length = 0;

  const loaded = await h.workspaceSvc.loadWorkspace(savedTarget.workspace.id, {
    boot: ctx0.boot,
    catalogId: ctx0.catalogId,
    workspaceId: ctx0.workspaceId,
    activationGeneration: ctx0.activationGeneration,
    replaceOpenTabs: true,
    autoSaveCurrent: true,
    confirmedTabs: [{ id: tOut.id, actionToken: h.issueToken(tOut) }],
  });

  assert.equal(h.stopCalls.length, 1, "outgoing tab stopped once");
  assert.equal(h.launchedHistory.length, 1, "only the healthy destination tab launched once");
  assert.equal(loaded.partial, true);
  assert.equal(loaded.tabs.length, 1);
  assert.equal(loaded.tabs[0].organizationTarget?.sessionId, "sid-dest-ok");
  assert.ok(loaded.warnings.some((w) => w.savedTabId === "d-fail" && w.code === "tab_create_failed"));
  assert.equal(loaded.savedAutomaticDraft, true);
  assert.equal(loaded.organization.activationGeneration, ctx0.activationGeneration + 1);

  // Subsequent recovery/list/read calls must NOT relaunch destination tabs.
  await h.workspaceSvc.recoverPendingSwitch();
  await h.workspaceSvc.listWorkspaces();
  const tabsSnap = await h.workspaceSvc.readConsistentTabsSnapshot(async () => loaded.tabs);
  assert.equal(h.launchedHistory.length, 1, "no repeated destination launches");
  assert.equal(tabsSnap.workspaceLayout.activeTabId, loaded.activeTabId);

  // Immediate Save and Load work cleanly.
  const savedAfter = await h.workspaceSvc.saveWorkspace({ name: "Post Partial" });
  assert.equal(savedAfter.workspace.tabCount, 1);
});

test("persistent I/O outage before rename exposes degraded status, blocks destructive retries without clobbering disk, and recovers in-process and on restart once healed", async (t) => {
  let persistentRenameFailure = false;
  let targetFile = null;
  const probeFs = {
    ...fs,
    rename: async (...args) => {
      if (persistentRenameFailure && args[1] === targetFile) {
        throw Object.assign(new Error("persistent disk EIO"), { code: "EIO" });
      }
      return fs.rename(...args);
    },
  };

  const h = await createRecoveryHarness(t, {
    fsOps: probeFs,
    testHooks: {
      beforeCommitSwitch() {
        persistentRenameFailure = true;
      },
    },
  });

  const sOut = path.join(h.sessionsDir, "persist-out.jsonl");
  await writeFile(sOut, sessionLines({ id: "sid-persist-out", cwd: h.projectDir, name: "Persist Out" }));
  await delay(30);

  const savedA = await h.workspaceSvc.saveWorkspace({ name: "Target A", hasLocalDraftsHint: true });
  const tOut = h.addLiveTab({ id: "t-persist-1", sessionFile: sOut, sessionId: "sid-persist-out", title: "Persist Out" });
  targetFile = h.store.getStatus().storageFile;
  h.stopCalls.length = 0;

  let err1 = null;
  try {
    await h.workspaceSvc.loadWorkspace(savedA.workspace.id, {
      hasLocalDraftsHint: true,
      localDraftsDirty: true,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [{ id: tOut.id, actionToken: h.issueToken(tOut) }],
    });
  } catch (err) {
    err1 = err;
  }

  assert.ok(err1);
  assert.equal(err1.statusCode, 503);
  assert.equal(err1.code, "STORE_READ_ONLY");
  assert.equal(err1.data.uncertain, true);
  assert.equal(err1.data.organization.status, "degraded");
  assert.equal(err1.data.organization.readOnly, true);
  assert.equal(err1.data.organization.errorCode, "SWITCH_RECOVERY_REQUIRED");
  assert.equal(h.store.getStatus().status, "degraded");
  assert.equal(h.store.getStatus().pendingSwitchRecovery, true);

  const diskBeforeRetry = await readFile(targetFile, "utf8");
  assert.ok(JSON.parse(diskBeforeRetry).pendingSwitch, "pendingSwitch must remain intact on disk while I/O fails");

  // Add a fresh tab while degraded (ordinary tab ops allowed) and verify Load/Save/Edit refuse without stopping it or clobbering disk!
  const tDuringDegraded = h.addLiveTab({ id: "t-keep-open", title: "Keep Open", conversationStarted: false, verifiedSaved: null });
  h.stopCalls.length = 0;
  await assert.rejects(
    h.workspaceSvc.saveWorkspace({ name: "Blocked Save", hasLocalDraftsHint: true }),
    (err) => err?.statusCode === 503 && err?.code === "STORE_READ_ONLY" && err?.data?.status === "degraded",
  );
  await assert.rejects(
    h.workspaceSvc.loadWorkspace(savedA.workspace.id, {
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [{ id: tDuringDegraded.id, actionToken: h.issueToken(tDuringDegraded) }],
    }),
    (err) => err?.statusCode === 503 && err?.code === "STORE_READ_ONLY" && err?.data?.status === "degraded",
  );
  assert.equal(h.stopCalls.length, 0, "destructive retry must be blocked before stopping any tabs");
  assert.ok(h.tabs.has(tDuringDegraded.id));
  assert.equal(await readFile(targetFile, "utf8"), diskBeforeRetry, "disk file must never be clobbered while degraded");

  // Storage heals -> in-process recovery resolves pendingSwitch cleanly without restart!
  persistentRenameFailure = false;
  const listedAfterHeal = await h.workspaceSvc.listWorkspaces();
  assert.equal(listedAfterHeal.organization.status, "ready");
  assert.equal(listedAfterHeal.organization.readOnly, false);
  assert.equal(listedAfterHeal.organization.errorCode, null);
  assert.ok(listedAfterHeal.automaticDraft, "recovered outgoing workspace preserved in automaticDraft");
  assert.equal(JSON.parse(await readFile(targetFile, "utf8")).pendingSwitch, null);

  // Immediate Save and Load succeed now.
  const savedPostHeal = await h.workspaceSvc.saveWorkspace({ name: "Post Heal" });
  assert.equal(savedPostHeal.workspace.name, "Post Heal");

  // Also verify crash/reopen recovery when persistent EIO blocked in-process recovery:
  const hCrash = await createRecoveryHarness(t, {
    fsOps: {
      ...fs,
      rename: async (...args) => {
        if (persistentRenameFailure && args[1] === targetFile) {
          throw Object.assign(new Error("persistent EIO before crash"), { code: "EIO" });
        }
        return fs.rename(...args);
      },
    },
    testHooks: {
      beforeCommitSwitch() {
        persistentRenameFailure = true;
      },
    },
  });
  const savedCrashTarget = await hCrash.workspaceSvc.saveWorkspace({ name: "Crash Target", hasLocalDraftsHint: true });
  targetFile = hCrash.store.getStatus().storageFile;
  await assert.rejects(
    hCrash.workspaceSvc.loadWorkspace(savedCrashTarget.workspace.id, {
      hasLocalDraftsHint: true,
      localDraftsDirty: true,
      autoSaveCurrent: true,
      confirmedTabs: [],
    }),
    (err) => err?.statusCode === 503 && err?.code === "STORE_READ_ONLY",
  );
  assert.ok(JSON.parse(await readFile(targetFile, "utf8")).pendingSwitch);

  persistentRenameFailure = false;
  const reopened = createSidebarOrganizationStore({
    agentDir: hCrash.agentDir,
    profileDir: hCrash.agentDir,
    sessionRoot: hCrash.sessionsDir,
    customDir: true,
    agent: "pi",
    workspacesFile: hCrash.workspacesFile,
    bootIdentity: "boot-reopened",
  });
  const reopenStatus = await reopened.open();
  assert.equal(reopenStatus.status, "ready");
  assert.equal(reopenStatus.recoveryReport?.recoveredSwitch?.resolution, "rolled_back_to_source");
  assert.ok(reopened.getAutomaticDraftSummary());
  assert.equal(JSON.parse(await readFile(targetFile, "utf8")).pendingSwitch, null);
});

test("persistent I/O outage AFTER real rename stays degraded while uncertain, then finishes destination restore strictly once when storage heals", async (t) => {
  let outageActive = false;
  let injectLostAckRename = false;
  let targetFile = null;
  const probeFs = {
    ...fs,
    rename: async (...args) => {
      if (injectLostAckRename && args[1] === targetFile) {
        injectLostAckRename = false;
        outageActive = true;
        await fs.rename(...args);
        throw Object.assign(new Error("disk went offline after rename"), { code: "EIO" });
      }
      if (outageActive && args[1] === targetFile) {
        throw Object.assign(new Error("disk still offline"), { code: "EIO" });
      }
      return fs.rename(...args);
    },
    readFile: async (...args) => {
      if (outageActive && args[0] === targetFile) {
        throw Object.assign(new Error("disk read offline"), { code: "EIO" });
      }
      return fs.readFile(...args);
    },
  };

  const h = await createRecoveryHarness(t, {
    fsOps: probeFs,
    testHooks: {
      beforeCommitSwitch() {
        injectLostAckRename = true;
      },
    },
  });

  const sDest = path.join(h.sessionsDir, "deferred-dest.jsonl");
  await writeFile(sDest, sessionLines({ id: "sid-deferred-dest", cwd: h.projectDir, name: "Deferred Dest" }));
  await delay(30);

  const tabDest = h.addLiveTab({ id: "d-def", sessionFile: sDest, sessionId: "sid-deferred-dest", title: "Deferred Dest" });
  const savedDest = await h.workspaceSvc.saveWorkspace({
    name: "Deferred Dest WS",
    groups: [{ title: "Deferred Group", tabIds: [tabDest.id] }],
    activeTabId: tabDest.id,
  });
  h.tabs.clear();

  const ctxBefore = h.identity.publicContext();
  targetFile = h.store.getStatus().storageFile;
  h.launchedHistory.length = 0;

  // Commit lands on disk, then storage goes completely offline (readFile fails too).
  await assert.rejects(
    h.workspaceSvc.loadWorkspace(savedDest.workspace.id, {
      boot: ctxBefore.boot,
      catalogId: ctxBefore.catalogId,
      workspaceId: ctxBefore.workspaceId,
      activationGeneration: ctxBefore.activationGeneration,
      hasLocalDraftsHint: true,
      localDraftsDirty: true,
      autoSaveCurrent: true,
      confirmedTabs: [],
    }),
    (err) => err?.statusCode === 503 && err?.code === "STORE_READ_ONLY" && err?.data?.organization?.status === "degraded",
  );
  assert.equal(h.launchedHistory.length, 0, "must not launch destination while commit outcome is unverified");

  // While offline, mutations remain refused.
  await assert.rejects(
    h.workspaceSvc.saveWorkspace({ name: "Blocked While Offline", hasLocalDraftsHint: true }),
    (err) => err?.statusCode === 503 && err?.code === "STORE_READ_ONLY",
  );

  // Storage comes back online -> coordinator reconciles committed switch and restores destination ONCE!
  outageActive = false;
  const rec = await h.workspaceSvc.recoverPendingSwitch();
  assert.equal(rec.ok, true);
  assert.equal(rec.resolution, "committed");
  assert.equal(h.store.getStatus().status, "ready");
  assert.equal(h.store.getStatus().activationGeneration, ctxBefore.activationGeneration + 1);
  assert.ok(h.store.getAutomaticDraftSummary(), "automatic draft from committed switch is present");
  assert.equal(h.launchedHistory.length, 1, "destination member restored once after storage healed");
  assert.equal(h.launchedHistory[0].sessionId, "sid-deferred-dest");
  assert.equal(h.events.filter((ev) => ev.type === "webui_workspace_loaded").length, 1);

  // Repeated recovery/list/read calls NEVER launch destination a second time.
  await h.workspaceSvc.recoverPendingSwitch();
  await h.workspaceSvc.listWorkspaces();
  assert.equal(h.launchedHistory.length, 1);

  // Stale envelope from before switch is rejected; fresh Save works immediately!
  await assert.rejects(
    h.workspaceSvc.saveWorkspace({
      boot: ctxBefore.boot,
      catalogId: ctxBefore.catalogId,
      workspaceId: ctxBefore.workspaceId,
      activationGeneration: ctxBefore.activationGeneration,
      name: "Stale After Deferred Commit",
    }),
    (err) => err?.statusCode === 409 && err?.code === "STALE_ACTIVATION",
  );
  const freshSave = await h.workspaceSvc.saveWorkspace({ name: "Fresh After Deferred Commit" });
  assert.equal(freshSave.workspace.tabCount, 1);
});

test("stage and promotion lost-ack writes reconcile cleanly, and externally superseded lost-ack commit never launches stale destination tabs", async (t) => {
  // 1. Lost-ack on stageWorkspaceSwitch + before-rename failure on stageWorkspaceSwitch.
  let stageMode = "none";
  let targetFile = null;
  const stageFs = {
    ...fs,
    rename: async (...args) => {
      if (args[1] === targetFile && stageMode === "before") {
        stageMode = "none";
        throw Object.assign(new Error("stage failed before rename"), { code: "EIO" });
      }
      if (args[1] === targetFile && stageMode === "after") {
        stageMode = "none";
        await fs.rename(...args);
        throw Object.assign(new Error("stage lost ack after rename"), { code: "EIO" });
      }
      return fs.rename(...args);
    },
  };
  const h1 = await createRecoveryHarness(t, { fsOps: stageFs });
  const wsA = await h1.workspaceSvc.saveWorkspace({ name: "Stage A", hasLocalDraftsHint: true });
  targetFile = h1.store.getStatus().storageFile;

  stageMode = "before";
  await assert.rejects(
    h1.workspaceSvc.loadWorkspace(wsA.workspace.id, { hasLocalDraftsHint: true, localDraftsDirty: true, autoSaveCurrent: true, confirmedTabs: [] }),
    (err) => err?.code === "EIO",
  );
  assert.equal(h1.store.getStatus().status, "ready");
  assert.equal(JSON.parse(await readFile(targetFile, "utf8")).pendingSwitch, null, "before-rename stage failure leaves no pendingSwitch");

  stageMode = "after";
  const afterStageLostAck = await h1.workspaceSvc.loadWorkspace(wsA.workspace.id, {
    hasLocalDraftsHint: true,
    localDraftsDirty: true,
    autoSaveCurrent: true,
    confirmedTabs: [],
  });
  assert.equal(afterStageLostAck.organization.status, "ready");
  assert.equal(JSON.parse(await readFile(targetFile, "utf8")).pendingSwitch, null);

  // 2. Lost-ack on promotePendingSwitchOutgoingMembers reconciles via lastPromotionId and preserves promoted saved tab.
  let promoLostAck = false;
  let promoTargetFile = null;
  const promoFs = {
    ...fs,
    rename: async (...args) => {
      if (promoLostAck && args[1] === promoTargetFile) {
        promoLostAck = false;
        await fs.rename(...args);
        throw Object.assign(new Error("promotion lost ack"), { code: "EIO" });
      }
      return fs.rename(...args);
    },
  };
  let flushFile = null;
  const h2 = await createRecoveryHarness(t, {
    fsOps: promoFs,
    onStopTab: async (tab) => {
      if (tab.id === "t-flush") {
        await writeFile(flushFile, sessionLines({ id: "sid-promo-lost-ack", cwd: h2.projectDir, name: "Flushed" }));
        promoLostAck = true;
      }
    },
  });
  flushFile = path.join(h2.sessionsDir, "promo-lost-ack.jsonl");
  const wsTarget2 = await h2.workspaceSvc.saveWorkspace({ name: "Target 2", hasLocalDraftsHint: true });
  const tFlush = h2.addLiveTab({
    id: "t-flush",
    title: "Blank To Flush",
    sessionFile: flushFile,
    sessionId: "sid-promo-lost-ack",
    conversationStarted: false,
    verifiedSaved: null,
  });
  await h2.identity.recordNewLiveTab(tFlush);
  const tFlushToken = h2.identity.targetForTab(tFlush).token;
  promoTargetFile = h2.store.getStatus().storageFile;

  const promoLoaded = await h2.workspaceSvc.loadWorkspace(wsTarget2.workspace.id, {
    replaceOpenTabs: true,
    autoSaveCurrent: true,
    confirmedTabs: [{ id: tFlush.id, actionToken: h2.issueToken(tFlush) }],
  });
  assert.equal(promoLoaded.savedAutomaticDraft, true);
  assert.equal(promoLoaded.outgoingPromotions?.[0]?.previousToken, tFlushToken);
  assert.equal(promoLoaded.outgoingPromotions?.[0]?.target?.sessionId, "sid-promo-lost-ack");

  // 3. Externally superseded lost-ack commit (another store bumps activation before deferred recovery)
  //    must reject stale launch and never restore stale destination members!
  let supOutage = false;
  let supInject = false;
  let supFile = null;
  const supFs = {
    ...fs,
    rename: async (...args) => {
      if (supInject && args[1] === supFile) {
        supInject = false;
        supOutage = true;
        await fs.rename(...args);
        throw Object.assign(new Error("commit lost ack before supersede"), { code: "EIO" });
      }
      if (supOutage && args[1] === supFile) {
        throw Object.assign(new Error("offline"), { code: "EIO" });
      }
      return fs.rename(...args);
    },
    readFile: async (...args) => {
      if (supOutage && args[0] === supFile) {
        throw Object.assign(new Error("offline"), { code: "EIO" });
      }
      return fs.readFile(...args);
    },
  };
  const h3 = await createRecoveryHarness(t, {
    fsOps: supFs,
    testHooks: {
      beforeCommitSwitch() {
        supInject = true;
      },
    },
  });
  const sSup = path.join(h3.sessionsDir, "sup-dest.jsonl");
  await writeFile(sSup, sessionLines({ id: "sid-sup-dest", cwd: h3.projectDir, name: "Sup Dest" }));
  await delay(30);
  const tSup = h3.addLiveTab({ id: "d-sup", sessionFile: sSup, sessionId: "sid-sup-dest", title: "Sup Dest" });
  const savedSup = await h3.workspaceSvc.saveWorkspace({ name: "Sup WS" });
  h3.tabs.clear();
  supFile = h3.store.getStatus().storageFile;
  h3.launchedHistory.length = 0;

  await assert.rejects(
    h3.workspaceSvc.loadWorkspace(savedSup.workspace.id, { hasLocalDraftsHint: true, localDraftsDirty: true, autoSaveCurrent: true, confirmedTabs: [] }),
    (err) => err?.statusCode === 503 && err?.code === "STORE_READ_ONLY",
  );

  // External store commits a newer switch while h3 is offline.
  const externalStore = createSidebarOrganizationStore({
    agentDir: h3.agentDir,
    profileDir: h3.agentDir,
    sessionRoot: h3.sessionsDir,
    customDir: true,
    agent: "pi",
    workspacesFile: h3.workspacesFile,
    bootIdentity: "boot-ext",
  });
  await externalStore.open();
  const extStage = await externalStore.stageWorkspaceSwitch({ targetKind: "new_workspace" });
  const extCommit = await externalStore.commitWorkspaceSwitch(extStage.switchId);
  assert.equal(extCommit.activationGeneration, 3);

  // h3 comes back online -> sees activation 3 superseded its activation 2 commit -> syncs memory, launches ZERO stale tabs!
  supOutage = false;
  const supRec = await h3.workspaceSvc.recoverPendingSwitch();
  assert.equal(supRec.ok, true);
  assert.equal(supRec.resolution, "superseded");
  assert.equal(h3.store.getStatus().status, "ready");
  assert.equal(h3.store.getStatus().activationGeneration, 3);
  assert.equal(h3.launchedHistory.length, 0, "superseded switch must NEVER launch stale destination tabs");
});

test("transient pre-write readFile EIO at beforeCommitSwitch reconciles under lock so immediate Save and Load succeed without restart", async (t) => {
  let failNextRead = false;
  let targetFile = null;
  let injected = false;
  const probeFs = {
    ...fs,
    readFile: async (...args) => {
      if (failNextRead && args[0] === targetFile) {
        failNextRead = false;
        throw Object.assign(new Error("read failed before commit"), { code: "EIO" });
      }
      return fs.readFile(...args);
    },
  };

  const h = await createRecoveryHarness(t, {
    fsOps: probeFs,
    testHooks: {
      beforeCommitSwitch() {
        if (!injected) {
          failNextRead = true;
          injected = true;
        }
      },
    },
  });

  const savedA = await h.workspaceSvc.saveWorkspace({ name: "A", hasLocalDraftsHint: true });
  targetFile = h.store.getStatus().storageFile;
  const activationBefore = h.store.getStatus().activationGeneration;

  let firstErr = null;
  try {
    await h.workspaceSvc.loadWorkspace(savedA.workspace.id, {
      hasLocalDraftsHint: true,
      localDraftsDirty: true,
      autoSaveCurrent: true,
      confirmedTabs: [],
    });
  } catch (err) {
    firstErr = err;
  }

  assert.ok(firstErr, "transient read failure before commit must report the failure");
  const statusAfter = h.store.getStatus();
  const diskAfter = JSON.parse(await readFile(targetFile, "utf8"));
  assert.equal(statusAfter.status, "ready");
  assert.equal(statusAfter.readOnly, false);
  assert.equal(statusAfter.pendingSwitchRecovery, false);
  assert.equal(diskAfter.pendingSwitch, null, "pendingSwitch must be reconciled and cleared on disk");
  assert.equal(statusAfter.activationGeneration, diskAfter.activationGeneration);
  assert.equal(statusAfter.activationGeneration, activationBefore + 1);
  assert.ok(h.store.getAutomaticDraftSummary(), "automatic draft must be preserved in memory");
  assert.ok(diskAfter.automaticDraft, "automatic draft must be preserved on disk");

  // Immediate Save and Load succeed without restart.
  const savedB = await h.workspaceSvc.saveWorkspace({ name: "B", hasLocalDraftsHint: true });
  assert.equal(savedB.workspace.name, "B");
  const reloadedA = await h.workspaceSvc.loadWorkspace(savedA.workspace.id, {
    hasLocalDraftsHint: true,
    localDraftsDirty: true,
    autoSaveCurrent: true,
    confirmedTabs: [],
  });
  assert.equal(reloadedA.organization.status, "ready");
  assert.ok(reloadedA.automaticDraft);

  // Restarted store sees coherent state and preserved automaticDraft.
  const restarted = createSidebarOrganizationStore({
    agentDir: h.agentDir,
    profileDir: h.agentDir,
    sessionRoot: h.sessionsDir,
    customDir: true,
    agent: "pi",
    workspacesFile: h.workspacesFile,
    bootIdentity: "boot-2",
  });
  const restartStatus = await restarted.open();
  assert.equal(restartStatus.status, "ready");
  assert.ok(restarted.getAutomaticDraftSummary());
  assert.equal((await restarted.listAllWorkspaces()).workspaces.length, 2);
});

test("sustained pre-write readFile outages during prepare/commit recover once healed while foreign/corrupt/future files stay strictly read-only", async (t) => {
  // 1. Sustained readFile EIO at beforeCommitSwitch -> degraded with pendingSwitchRecovery until healed -> immediate Save & Load work.
  let readOutage = false;
  let injectedOutage = false;
  let targetFile = null;
  const outageFs = {
    ...fs,
    readFile: async (...args) => {
      if (readOutage && args[0] === targetFile) {
        throw Object.assign(new Error("sustained read outage"), { code: "EIO" });
      }
      return fs.readFile(...args);
    },
  };
  const h = await createRecoveryHarness(t, {
    fsOps: outageFs,
    testHooks: {
      beforeCommitSwitch() {
        if (!injectedOutage) {
          injectedOutage = true;
          readOutage = true;
        }
      },
    },
  });

  const savedA = await h.workspaceSvc.saveWorkspace({ name: "Named A", hasLocalDraftsHint: true });
  targetFile = h.store.getStatus().storageFile;

  await assert.rejects(
    h.workspaceSvc.loadWorkspace(savedA.workspace.id, {
      hasLocalDraftsHint: true,
      localDraftsDirty: true,
      autoSaveCurrent: true,
      confirmedTabs: [],
    }),
    (err) => err?.statusCode === 503 && err?.code === "STORE_READ_ONLY",
  );
  assert.equal(h.store.getStatus().status, "degraded");
  assert.equal(h.store.getStatus().pendingSwitchRecovery, true, "verified switch recovery context must be retained");
  assert.equal(h.store.getStatus().errorCode, "SWITCH_RECOVERY_REQUIRED");

  // While sustained outage continues, Save and Load remain refused and disk is untouched.
  const diskDuringOutage = await readFile(targetFile, "utf8");
  assert.ok(JSON.parse(diskDuringOutage).pendingSwitch);
  await assert.rejects(
    h.workspaceSvc.saveWorkspace({ name: "Blocked", hasLocalDraftsHint: true }),
    (err) => err?.statusCode === 503 && err?.code === "STORE_READ_ONLY",
  );
  assert.equal(await readFile(targetFile, "utf8"), diskDuringOutage);

  // Storage heals -> FIRST Save reconciles and succeeds immediately!
  readOutage = false;
  const savedB = await h.workspaceSvc.saveWorkspace({ name: "Healed B", hasLocalDraftsHint: true });
  assert.equal(savedB.workspace.name, "Healed B");
  assert.equal(h.store.getStatus().status, "ready");
  assert.equal(h.store.getStatus().pendingSwitchRecovery, false);
  assert.equal(JSON.parse(await readFile(targetFile, "utf8")).pendingSwitch, null);
  assert.ok(h.store.getAutomaticDraftSummary(), "outgoing draft preserved across sustained read outage");

  const loadedA = await h.workspaceSvc.loadWorkspace(savedA.workspace.id, {
    hasLocalDraftsHint: true,
    localDraftsDirty: true,
    autoSaveCurrent: true,
    confirmedTabs: [],
  });
  assert.equal(loadedA.organization.status, "ready");

  // 2. Sustained readFile EIO while preparing (stageWorkspaceSwitch) does not stop tabs and recovers cleanly once healed.
  let prepOutage = false;
  let prepFile = null;
  const hPrep = await createRecoveryHarness(t, {
    fsOps: {
      ...fs,
      readFile: async (...args) => {
        if (prepOutage && args[0] === prepFile) {
          throw Object.assign(new Error("read outage while staging"), { code: "EIO" });
        }
        return fs.readFile(...args);
      },
    },
  });
  const prepTarget = await hPrep.workspaceSvc.saveWorkspace({ name: "Prep Target", hasLocalDraftsHint: true });
  const keepTab = hPrep.addLiveTab({ id: "t-prep-keep", title: "Keep Alive", conversationStarted: false, verifiedSaved: null });
  await hPrep.identity.recordNewLiveTab(keepTab);
  prepFile = hPrep.store.getStatus().storageFile;
  hPrep.stopCalls.length = 0;

  prepOutage = true;
  await assert.rejects(
    hPrep.workspaceSvc.loadWorkspace(prepTarget.workspace.id, {
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [{ id: keepTab.id, actionToken: hPrep.issueToken(keepTab) }],
    }),
    (err) => err?.statusCode === 503 && err?.code === "STORE_READ_ONLY",
  );
  assert.equal(hPrep.stopCalls.length, 0, "no tabs stopped when staging read failed");
  assert.ok(hPrep.tabs.has(keepTab.id));
  assert.equal(hPrep.store.getStatus().status, "degraded");
  assert.equal(hPrep.store.getStatus().pendingSwitchRecovery, true);

  prepOutage = false;
  const savedAfterPrepHeal = await hPrep.workspaceSvc.saveWorkspace({ name: "After Prep Heal" });
  assert.equal(savedAfterPrepHeal.workspace.tabCount, 1);
  assert.equal(hPrep.store.getStatus().status, "ready");

  // 3. Permanent read-only protection: corrupt, foreign-catalog, and future-version files at beforeCommitSwitch
  //    MUST stay read-only, decline recovery, and NEVER be overwritten!
  const permanentCases = [
    {
      label: "corrupt JSON",
      expectedCode: "CORRUPT_STORE",
      mutateDisk: () => "{not-valid-json",
    },
    {
      label: "foreign catalog",
      expectedCode: "FOREIGN_CATALOG",
      mutateDisk: (raw) => {
        const parsed = JSON.parse(raw);
        parsed.catalogId = "cat-foreign-other-catalog";
        return JSON.stringify(parsed, null, 2);
      },
    },
    {
      label: "future version",
      expectedCode: "UNSUPPORTED_VERSION",
      mutateDisk: (raw) => {
        const parsed = JSON.parse(raw);
        parsed.version = 999;
        return JSON.stringify(parsed, null, 2);
      },
    },
  ];

  for (const tc of permanentCases) {
    let storageFile = null;
    let mutatedContent = null;
    const hPerm = await createRecoveryHarness(t, {
      testHooks: {
        async beforeCommitSwitch() {
          const original = await readFile(storageFile, "utf8");
          mutatedContent = tc.mutateDisk(original);
          await writeFile(storageFile, mutatedContent, "utf8");
        },
      },
    });
    const dest = await hPerm.workspaceSvc.saveWorkspace({ name: `Dest ${tc.label}`, hasLocalDraftsHint: true });
    storageFile = hPerm.store.getStatus().storageFile;

    await assert.rejects(
      hPerm.workspaceSvc.loadWorkspace(dest.workspace.id, {
        hasLocalDraftsHint: true,
        localDraftsDirty: true,
        autoSaveCurrent: true,
        confirmedTabs: [],
      }),
      (err) => err?.statusCode === 503 && err?.code === "STORE_READ_ONLY",
      `${tc.label}: commit must refuse with STORE_READ_ONLY`,
    );
    const permStatus = hPerm.store.getStatus();
    assert.equal(permStatus.status, "degraded", `${tc.label}: store must be degraded`);
    assert.equal(permStatus.readOnly, true);
    assert.equal(permStatus.errorCode, tc.expectedCode, `${tc.label}: errorCode must preserve ${tc.expectedCode}`);
    assert.equal(permStatus.pendingSwitchRecovery, false, `${tc.label}: permanent error must NOT arm switch recovery`);

    const rec = await hPerm.workspaceSvc.recoverPendingSwitch();
    assert.equal(rec.ok, false, `${tc.label}: recoverPendingSwitch must decline recovery`);
    assert.equal(rec.recoverable, false);

    await assert.rejects(
      hPerm.workspaceSvc.saveWorkspace({ name: "Must Stay Blocked", hasLocalDraftsHint: true }),
      (err) => err?.statusCode === 503 && err?.code === "STORE_READ_ONLY",
    );
    assert.equal(await readFile(storageFile, "utf8"), mutatedContent, `${tc.label}: disk file must NEVER be overwritten`);
  }
});

test("exit-flush promotion lost-ack followed by read outage finishes rollback before reporting ready so FIRST Save succeeds with verified saved identity", async (t) => {
  let inject = false;
  let down = false;
  let storageFile = null;
  let flushFile = null;
  const eio = () => Object.assign(new Error("temporary outage"), { code: "EIO" });

  const h = await createRecoveryHarness(t, {
    fsOps: {
      ...fs,
      rename: async (...args) => {
        await fs.rename(...args);
        if (inject && args[1] === storageFile) {
          inject = false;
          down = true;
          throw eio();
        }
      },
      readFile: async (...args) => {
        if (down && args[0] === storageFile) {
          throw eio();
        }
        return fs.readFile(...args);
      },
    },
    onStopTab: async (tab) => {
      if (tab.id === "flushing") {
        await writeFile(flushFile, sessionLines({ id: "flushed", cwd: h.projectDir, name: "Flushed Session" }));
        inject = true;
      }
    },
  });

  storageFile = h.store.getStatus().storageFile;
  flushFile = path.join(h.sessionsDir, "flush-outage.jsonl");

  const dest = await h.workspaceSvc.saveWorkspace({ name: "selected", hasLocalDraftsHint: true });
  const tab = h.addLiveTab({
    id: "flushing",
    title: "flushing",
    sessionFile: flushFile,
    sessionId: "flushed",
    conversationStarted: false,
    verifiedSaved: null,
  });
  await h.identity.recordNewLiveTab(tab);
  const originalToken = h.identity.targetForTab(tab).token;
  const ctx0 = h.identity.publicContext();
  await h.store.applyActions({
    boot: ctx0.boot,
    catalogId: ctx0.catalogId,
    workspaceId: ctx0.workspaceId,
    activationGeneration: ctx0.activationGeneration,
    actions: [{ action: "pin", target: h.identity.targetForTab(tab), expectedRevision: 1 }],
  });

  await assert.rejects(
    h.workspaceSvc.loadWorkspace(dest.workspace.id, {
      groups: [{ title: "Flush Group", tabIds: [tab.id] }],
      activeTabId: tab.id,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [{ id: tab.id, actionToken: h.issueToken(tab) }],
    }),
    (err) => err?.statusCode === 503 && err?.code === "STORE_READ_ONLY",
  );
  assert.equal(h.store.getStatus().status, "degraded");
  assert.equal(h.store.getStatus().pendingSwitchRecovery, true);
  assert.ok(JSON.parse(await readFile(storageFile, "utf8")).pendingSwitch, "pendingSwitch remains staged while offline");

  // Storage heals -> the VERY FIRST Save must reconcile/roll back pendingSwitch and succeed!
  down = false;
  const firstSave = await h.workspaceSvc.saveWorkspace({ name: "Recovered", hasLocalDraftsHint: true });
  assert.equal(firstSave.workspace.tabCount, 1);
  assert.equal(h.store.getStatus().status, "ready");
  assert.equal(h.store.getStatus().pendingSwitchRecovery, false);
  const diskAfterSave = JSON.parse(await readFile(storageFile, "utf8"));
  assert.equal(diskAfterSave.pendingSwitch, null, "pendingSwitch must be cleared on disk before reporting ready");

  // Verify the exit-flushed saved identity (plus pin, group, and liveToken continuity) survived in BOTH Saved and automaticDraft!
  const recoveredNamed = diskAfterSave.namedWorkspaces[firstSave.workspace.id];
  assert.ok(recoveredNamed);
  assert.equal(recoveredNamed.snapshot.openMembers.length, 1);
  assert.equal(recoveredNamed.snapshot.openMembers[0].sessionId, "flushed");
  assert.equal(recoveredNamed.snapshot.openMembers[0].sessionFile, flushFile);
  assert.equal(recoveredNamed.snapshot.openMembers[0].liveToken, originalToken);
  assert.deepEqual(recoveredNamed.snapshot.groups, [{ title: "Flush Group", tabIds: ["flushing"] }]);
  assert.equal(recoveredNamed.snapshot.activeTabId, "flushing");
  assert.ok(
    Object.values(recoveredNamed.snapshot.records).some((r) => r.kind === "saved" && r.sessionId === "flushed" && r.pinOrder > 0),
    "verified exit-flushed saved pin must survive in Recovered workspace",
  );
  assert.ok(diskAfterSave.automaticDraft, "promoted outgoing draft must also survive in automaticDraft");
  assert.equal(diskAfterSave.automaticDraft.snapshot.openMembers[0]?.sessionId, "flushed");

  // Loading Recovered launches the verified saved session cleanly.
  h.launchedHistory.length = 0;
  const reloaded = await h.workspaceSvc.loadWorkspace(firstSave.workspace.id, {
    replaceOpenTabs: true,
    autoSaveCurrent: true,
  });
  assert.equal(reloaded.tabs.length, 1);
  assert.equal(reloaded.tabs[0].organizationTarget?.kind, "saved");
  assert.equal(reloaded.tabs[0].organizationTarget?.sessionId, "flushed");
  assert.equal(h.launchedHistory.length, 1);
});

test("partial stop failure on selected automatic_draft preserves stopped and live survivor members, layout, groups, and pins across Save, Retry, and Restart", async (t) => {
  // Part A: Immediate Save after partial stop (both with omitted groups and with live-only groups).
  const failStopA = new Set(["survivor"]);
  const h = await createRecoveryHarness(t, { failStopTabIds: failStopA });
  const sSelected = path.join(h.sessionsDir, "selected-auto-part.jsonl");
  await writeFile(sSelected, sessionLines({ id: "sid-selected-auto-part", cwd: h.projectDir, name: "Selected Auto" }));
  await delay(30);

  const seedTab = h.addLiveTab({ id: "auto-seed", sessionFile: sSelected, sessionId: "sid-selected-auto-part", title: "Selected Auto" });
  const stageSeed = await h.store.stageWorkspaceSwitch({
    targetKind: "new_workspace",
    outgoingContext: {
      name: "selected",
      hasLocalDraftsHint: true,
      localDraftsDirty: true,
      openMembers: [{
        id: seedTab.id,
        title: "Selected Auto",
        cwd: h.projectDir,
        conversationStarted: true,
        sessionFile: sSelected,
        sessionId: "sid-selected-auto-part",
      }],
    },
  });
  await h.store.commitWorkspaceSwitch(stageSeed.switchId);
  h.tabs.clear();
  const selectedAutoRev = h.store.getAutomaticDraftSummary().revisionId;

  const stoppedTab = h.addLiveTab({ id: "stopped", title: "stopped", conversationStarted: false, verifiedSaved: null });
  const survivorTab = h.addLiveTab({ id: "survivor", title: "survivor", conversationStarted: false, verifiedSaved: null });
  await h.identity.recordNewLiveTab(stoppedTab);
  await h.identity.recordNewLiveTab(survivorTab);
  const stoppedToken = h.identity.targetForTab(stoppedTab).token;
  const survivorToken = h.identity.targetForTab(survivorTab).token;

  const ctx = h.identity.publicContext();
  await h.store.applyActions({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [
      { action: "pin", target: h.identity.targetForTab(stoppedTab), expectedRevision: 1 },
      { action: "pin", target: h.identity.targetForTab(survivorTab), expectedRevision: 1 },
    ],
  });

  h.stopCalls.length = 0;
  h.launchedHistory.length = 0;
  await assert.rejects(
    h.workspaceSvc.loadWorkspace("automatic_draft", {
      targetRevisionId: selectedAutoRev,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [
        { id: stoppedTab.id, actionToken: h.issueToken(stoppedTab) },
        { id: survivorTab.id, actionToken: h.issueToken(survivorTab) },
      ],
      groups: [{ title: "Group", tabIds: ["stopped", "survivor"] }],
      activeTabId: "stopped",
    }),
    (err) => err?.code === "WORKSPACE_STOP_FAILED",
  );

  // Selected automatic draft MUST remain untouched; stopped is closed, survivor is still live.
  assert.equal(h.store.getAutomaticDraftSummary()?.revisionId, selectedAutoRev, "selected automatic draft must remain unchanged");
  assert.deepEqual([...h.tabs.keys()], ["survivor"]);
  assert.equal(h.launchedHistory.length, 0);

  // Immediate Save (without explicit groups) preserves BOTH stopped and survivor, group, activeTabId, and pins!
  const savedRecovered = await h.workspaceSvc.saveWorkspace({ name: "Recovered" });
  assert.equal(savedRecovered.workspace.tabCount, 2, "Save must preserve both stopped and live survivor members");
  assert.equal(savedRecovered.workspace.groupCount, 1);
  assert.equal(h.store.getAutomaticDraftSummary()?.revisionId, selectedAutoRev, "selected automatic draft stays unchanged after Save");

  const diskAfterSave = JSON.parse(await readFile(h.store.getStatus().storageFile, "utf8"));
  const savedSnap = diskAfterSave.namedWorkspaces[savedRecovered.workspace.id].snapshot;
  assert.deepEqual(savedSnap.openMembers.map((m) => m.liveToken), [stoppedToken, survivorToken]);
  assert.deepEqual(savedSnap.groups, [{ title: "Group", tabIds: ["stopped", "survivor"] }]);
  assert.equal(savedSnap.activeTabId, "stopped");
  assert.ok(savedSnap.records[`transient:${stoppedToken}`]?.pinOrder > 0);
  assert.ok(savedSnap.records[`transient:${survivorToken}`]?.pinOrder > 0);

  // Part B: Partial stop followed by Retry Load (with survivor now stoppable) — no duplicate stops/launches,
  //         selected automatic_draft loads ONCE, and both stopped + survivor + group + pins move into automaticDraft!
  const failStopB = new Set(["survivor"]);
  const h2 = await createRecoveryHarness(t, { failStopTabIds: failStopB });
  const sSelected2 = path.join(h2.sessionsDir, "selected-auto-retry.jsonl");
  await writeFile(sSelected2, sessionLines({ id: "sid-selected-auto-retry", cwd: h2.projectDir, name: "Selected Retry" }));
  await delay(30);

  const stage2 = await h2.store.stageWorkspaceSwitch({
    targetKind: "new_workspace",
    outgoingContext: {
      name: "selected-2",
      openMembers: [{
        id: "auto-2",
        title: "Selected Retry",
        cwd: h2.projectDir,
        conversationStarted: true,
        sessionFile: sSelected2,
        sessionId: "sid-selected-auto-retry",
      }],
    },
  });
  await h2.store.commitWorkspaceSwitch(stage2.switchId);
  const auto2Rev = h2.store.getAutomaticDraftSummary().revisionId;

  const s1 = h2.addLiveTab({ id: "stopped", title: "stopped", conversationStarted: false, verifiedSaved: null });
  const s2 = h2.addLiveTab({ id: "survivor", title: "survivor", conversationStarted: false, verifiedSaved: null });
  await h2.identity.recordNewLiveTab(s1);
  await h2.identity.recordNewLiveTab(s2);
  const s1Token = h2.identity.targetForTab(s1).token;
  const s2Token = h2.identity.targetForTab(s2).token;
  const ctx2 = h2.identity.publicContext();
  await h2.store.applyActions({
    boot: ctx2.boot,
    catalogId: ctx2.catalogId,
    workspaceId: ctx2.workspaceId,
    activationGeneration: ctx2.activationGeneration,
    actions: [{ action: "pin", target: h2.identity.targetForTab(s1), expectedRevision: 1 }],
  });

  await assert.rejects(
    h2.workspaceSvc.loadWorkspace("automatic_draft", {
      targetRevisionId: auto2Rev,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [
        { id: s1.id, actionToken: h2.issueToken(s1) },
        { id: s2.id, actionToken: h2.issueToken(s2) },
      ],
      groups: [{ title: "Retry Group", tabIds: ["stopped", "survivor"] }],
      activeTabId: "survivor",
    }),
    (err) => err?.code === "WORKSPACE_STOP_FAILED",
  );
  assert.equal(h2.store.getAutomaticDraftSummary()?.revisionId, auto2Rev);

  // Now survivor can stop; client passes live-only confirmedTabs + live-only groups for survivor.
  failStopB.clear();
  h2.stopCalls.length = 0;
  h2.launchedHistory.length = 0;
  const retryLoaded = await h2.workspaceSvc.loadWorkspace("automatic_draft", {
    targetRevisionId: auto2Rev,
    replaceOpenTabs: true,
    autoSaveCurrent: true,
    confirmedTabs: [{ id: s2.id, actionToken: h2.issueToken(s2) }],
    groups: [{ title: "Retry Group", tabIds: ["survivor"] }],
    activeTabId: "survivor",
  });

  assert.deepEqual(h2.stopCalls, [{ ids: ["survivor"], reason: "workspace_switch" }], "must stop only live survivor (no duplicate stop)");
  assert.equal(h2.launchedHistory.length, 1, "selected automatic_draft member launched once");
  assert.equal(h2.launchedHistory[0].sessionId, "sid-selected-auto-retry");
  assert.equal(retryLoaded.savedAutomaticDraft, true);
  assert.equal(retryLoaded.automaticDraft.tabCount, 2, "automaticDraft must preserve both stopped and survivor");

  // Swap back to automatic_draft -> restores BOTH stopped and survivor with group, activeTabId, and pin!
  h2.launchedHistory.length = 0;
  const swappedBack = await h2.workspaceSvc.loadWorkspace("automatic_draft", {
    replaceOpenTabs: true,
    autoSaveCurrent: true,
    confirmedTabs: retryLoaded.tabs.map((tab) => ({ id: tab.id, actionToken: tab.actionToken })),
  });
  assert.equal(swappedBack.tabs.length, 2);
  assert.equal(h2.launchedHistory.length, 2);
  assert.deepEqual(
    swappedBack.tabs.map((tab) => tab.organizationTarget?.token),
    [s1Token, s2Token],
  );
  assert.deepEqual(swappedBack.groups, [{ title: "Retry Group", tabIds: swappedBack.tabs.map((tab) => tab.id) }]);
  assert.equal(swappedBack.activeTabId, swappedBack.tabs[1].id);
  assert.ok(h2.store.getSnapshot().records.some((r) => r.kind === "transient" && r.token === s1Token && r.pinOrder > 0));

  // Part C: Restart after partial stop (with retained supervisor survivor rebound via dropUnmatchedTransients)
  //         preserves stopped member + its pin together with live survivor without duplication!
  const failStopC = new Set(["survivor"]);
  const h3 = await createRecoveryHarness(t, { failStopTabIds: failStopC });
  const stage3 = await h3.store.stageWorkspaceSwitch({
    targetKind: "new_workspace",
    outgoingContext: { name: "selected-3", hasLocalDraftsHint: true, localDraftsDirty: true, openMembers: [] },
  });
  await h3.store.commitWorkspaceSwitch(stage3.switchId);
  const auto3Rev = h3.store.getAutomaticDraftSummary().revisionId;

  const r1 = h3.addLiveTab({ id: "stopped", title: "stopped", conversationStarted: false, verifiedSaved: null });
  const r2 = h3.addLiveTab({ id: "survivor", title: "survivor", conversationStarted: false, verifiedSaved: null });
  await h3.identity.recordNewLiveTab(r1);
  await h3.identity.recordNewLiveTab(r2);
  const r1Token = h3.identity.targetForTab(r1).token;
  const r2Token = h3.identity.targetForTab(r2).token;
  const ctx3 = h3.identity.publicContext();
  await h3.store.applyActions({
    boot: ctx3.boot,
    catalogId: ctx3.catalogId,
    workspaceId: ctx3.workspaceId,
    activationGeneration: ctx3.activationGeneration,
    actions: [{ action: "pin", target: h3.identity.targetForTab(r1), expectedRevision: 1 }],
  });

  await assert.rejects(
    h3.workspaceSvc.loadWorkspace("automatic_draft", {
      targetRevisionId: auto3Rev,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [
        { id: r1.id, actionToken: h3.issueToken(r1) },
        { id: r2.id, actionToken: h3.issueToken(r2) },
      ],
      groups: [{ title: "Restart Group", tabIds: ["stopped", "survivor"] }],
      activeTabId: "stopped",
    }),
    (err) => err?.code === "WORKSPACE_STOP_FAILED",
  );

  // Restart with a fresh boot retaining ONLY live survivor (rebound under boot-2 with dropUnmatchedTransients: true).
  const h3Restarted = await createRecoveryHarness(t, {
    existingDir: h3.dir,
    bootIdentity: "boot-2",
  });
  const retainedSurvivor = h3Restarted.addLiveTab({
    id: "survivor-rebound",
    title: "survivor",
    conversationStarted: false,
    verifiedSaved: null,
    restoredConversationKey: r2Token,
  });
  await h3Restarted.store.rebindRetainedTabs({
    bindings: [{
      token: r2Token,
      tabId: retainedSurvivor.id,
      createdAt: retainedSurvivor.createdAt,
      generation: 1,
    }],
    dropUnmatchedTransients: true,
  });

  const savedAfterRestart = await h3Restarted.workspaceSvc.saveWorkspace({ name: "Recovered After Restart" });
  assert.equal(savedAfterRestart.workspace.tabCount, 2, "must retain stopped member alongside rebound live survivor without duplicating");
  const diskRestart = JSON.parse(await readFile(h3Restarted.store.getStatus().storageFile, "utf8"));
  const restartSnap = diskRestart.namedWorkspaces[savedAfterRestart.workspace.id].snapshot;
  assert.deepEqual(restartSnap.openMembers.map((m) => m.liveToken), [r1Token, r2Token]);
  assert.deepEqual(restartSnap.groups, [{ title: "Restart Group", tabIds: ["stopped", "survivor-rebound"] }]);
  assert.equal(restartSnap.activeTabId, "stopped");
  assert.ok(restartSnap.records[`transient:${r1Token}`]?.pinOrder > 0, "stopped member pin must survive restart rebind");
});

test("recovered partial-stop membership never resurrects explicitly closed, settled, deleted, superseded, or path-replaced identities and never binds by path alone", async (t) => {
  const failStop = new Set(["survivor-keep", "survivor-close", "survivor-clone"]);
  const h = await createRecoveryHarness(t, { failStopTabIds: failStop });

  const sSettle = path.join(h.sessionsDir, "rec-settle.jsonl");
  const sDelete = path.join(h.sessionsDir, "rec-delete.jsonl");
  const sReplace = path.join(h.sessionsDir, "rec-replace.jsonl");
  const sKeepSaved = path.join(h.sessionsDir, "rec-keep-saved.jsonl");
  await writeFile(sSettle, sessionLines({ id: "sid-rec-settle", cwd: h.projectDir, name: "To Settle" }));
  await writeFile(sDelete, sessionLines({ id: "sid-rec-delete", cwd: h.projectDir, name: "To Delete" }));
  await writeFile(sReplace, sessionLines({ id: "sid-rec-old", cwd: h.projectDir, name: "Old At Path" }));
  await writeFile(sKeepSaved, sessionLines({ id: "sid-rec-keep", cwd: h.projectDir, name: "Keep Saved" }));
  await delay(30);

  // Seed selected automatic draft.
  const stageAuto = await h.store.stageWorkspaceSwitch({
    targetKind: "new_workspace",
    outgoingContext: { name: "selected-guard", hasLocalDraftsHint: true, localDraftsDirty: true, openMembers: [] },
  });
  await h.store.commitWorkspaceSwitch(stageAuto.switchId);
  const autoRev = h.store.getAutomaticDraftSummary().revisionId;

  const tStoppedSettle = h.addLiveTab({ id: "st-settle", sessionFile: sSettle, sessionId: "sid-rec-settle", title: "To Settle" });
  const tStoppedDelete = h.addLiveTab({ id: "st-delete", sessionFile: sDelete, sessionId: "sid-rec-delete", title: "To Delete" });
  const tStoppedReplace = h.addLiveTab({ id: "st-replace", sessionFile: sReplace, sessionId: "sid-rec-old", title: "Old At Path" });
  const tStoppedKeep = h.addLiveTab({ id: "st-keep", sessionFile: sKeepSaved, sessionId: "sid-rec-keep", title: "Keep Saved" });
  const tSurvivorKeep = h.addLiveTab({ id: "survivor-keep", title: "Survivor Keep", conversationStarted: false, verifiedSaved: null });
  const tSurvivorClose = h.addLiveTab({ id: "survivor-close", title: "Survivor Close", conversationStarted: false, verifiedSaved: null });
  const tSurvivorClone = h.addLiveTab({ id: "survivor-clone", title: "Survivor Clone", conversationStarted: false, verifiedSaved: null });

  const allTabs = [tStoppedSettle, tStoppedDelete, tStoppedReplace, tStoppedKeep, tSurvivorKeep, tSurvivorClose, tSurvivorClone];
  for (const tab of [tSurvivorKeep, tSurvivorClose, tSurvivorClone]) {
    await h.identity.recordNewLiveTab(tab);
  }
  const keepSurvivorToken = h.identity.targetForTab(tSurvivorKeep).token;
  const closeSurvivorTarget = h.identity.targetForTab(tSurvivorClose);
  const cloneSurvivorTarget = h.identity.targetForTab(tSurvivorClone);

  const ctx0 = h.identity.publicContext();
  await h.store.applyActions({
    boot: ctx0.boot,
    catalogId: ctx0.catalogId,
    workspaceId: ctx0.workspaceId,
    activationGeneration: ctx0.activationGeneration,
    actions: [
      { action: "unsettle", target: { kind: "saved", path: sSettle, sessionId: "sid-rec-settle" }, expectedRevision: 0 },
      { action: "unsettle", target: { kind: "saved", path: sDelete, sessionId: "sid-rec-delete" }, expectedRevision: 0 },
      { action: "pin", target: { kind: "saved", path: sReplace, sessionId: "sid-rec-old" }, expectedRevision: 0 },
      { action: "pin", target: { kind: "saved", path: sKeepSaved, sessionId: "sid-rec-keep" }, expectedRevision: 0 },
    ],
  });

  await assert.rejects(
    h.workspaceSvc.loadWorkspace("automatic_draft", {
      targetRevisionId: autoRev,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: allTabs.map((tab) => ({ id: tab.id, actionToken: h.issueToken(tab) })),
      groups: [
        { title: "Keep Group", tabIds: ["st-keep", "survivor-keep"] },
        { title: "Replaced Path Group", tabIds: ["st-replace"] },
      ],
      activeTabId: "st-replace",
    }),
    (err) => err?.code === "WORKSPACE_STOP_FAILED",
  );
  assert.equal(h.store.getAutomaticDraftSummary()?.revisionId, autoRev);

  // 1. Explicitly Settle st-settle (unpinned) -> must NOT be resurrected!
  const ctx1 = h.identity.publicContext();
  await h.store.applyActions({
    boot: ctx1.boot,
    catalogId: ctx1.catalogId,
    workspaceId: ctx1.workspaceId,
    activationGeneration: ctx1.activationGeneration,
    actions: [{ action: "settle", target: { kind: "saved", path: sSettle, sessionId: "sid-rec-settle" }, expectedRevision: 1 }],
  });

  // 2. Confirm-delete st-delete -> must NOT be resurrected!
  await h.store.retireDeletedConversation({ path: sDelete, sessionId: "sid-rec-delete" });

  // 3. Explicitly Close survivor-close (reason: "close") -> must NOT be resurrected!
  await h.store.recordCloseSettlement({
    targets: [{ target: closeSurvivorTarget }],
    reason: "close",
  });
  h.identity.clearTab(tSurvivorClose);
  h.tabs.delete(tSurvivorClose.id);

  // 4. Supersede survivor-clone via in-place replacement (/clone) -> old transient must NOT be resurrected!
  await h.store.detachReplacedConversation({ previousTarget: cloneSurvivorTarget });
  h.identity.clearTab(tSurvivorClone);
  h.tabs.delete(tSurvivorClone.id);
  const tClonedSuccessor = h.addLiveTab({ id: "survivor-clone", title: "Cloned Successor", conversationStarted: false, verifiedSaved: null });
  await h.identity.recordNewLiveTab(tClonedSuccessor);
  const clonedSuccessorToken = h.identity.targetForTab(tClonedSuccessor).token;
  assert.notEqual(clonedSuccessorToken, cloneSurvivorTarget.token);

  // 5. Replace sReplace on disk with a DIFFERENT sessionId at the SAME path and open a live tab for the replacement!
  await writeFile(sReplace, sessionLines({ id: "sid-rec-new", cwd: h.projectDir, name: "New At Same Path" }));
  h.sessionHistory.invalidate([sReplace]);
  const tReplacementLive = h.addLiveTab({
    id: "live-replacement",
    sessionFile: sReplace,
    sessionId: "sid-rec-new",
    title: "New At Same Path",
  });

  // Now Save -> only eligible members survive:
  //   - st-keep (stopped saved, still valid & pinned)
  //   - survivor-keep (live survivor)
  //   - survivor-clone (cloned successor live tab, NOT old superseded token)
  //   - live-replacement (new sessionId at sReplace, NOT bound to old Replaced Path Group or old pin)
  const saved = await h.workspaceSvc.saveWorkspace({ name: "Filtered Recovery" });
  const disk = JSON.parse(await readFile(h.store.getStatus().storageFile, "utf8"));
  const snap = disk.namedWorkspaces[saved.workspace.id].snapshot;

  assert.equal(snap.openMembers.length, 4);
  const savedIds = snap.openMembers.filter((m) => m.sessionId).map((m) => m.sessionId).sort();
  const liveTokens = snap.openMembers.filter((m) => !m.sessionId && m.liveToken).map((m) => m.liveToken).sort();
  assert.deepEqual(savedIds, ["sid-rec-keep", "sid-rec-new"]);
  assert.deepEqual(liveTokens, [clonedSuccessorToken, keepSurvivorToken].sort());

  // Replaced path live tab MUST NOT inherit "Replaced Path Group" or activeTabId from old sid-rec-old!
  assert.deepEqual(snap.groups, [{ title: "Keep Group", tabIds: ["st-keep", "survivor-keep"] }]);
  assert.equal(snap.activeTabId, null, "activeTabId from replaced/ineligible member must not bind to replacement by path");
  assert.ok(tReplacementLive);
});

test("partial stop sequential Save -> overwrite -> restart -> Load preserves unresolved recovery across v1-staged and scoped-only saves", async (t) => {
  // Part A: v1-staged save + sequential overwrite + unchanged baseline + restart rebind + restart Load.
  const failStopV1 = new Set(["survivor"]);
  const h = await createRecoveryHarness(t, { failStopTabIds: failStopV1 });

  const stageAuto = await h.store.stageWorkspaceSwitch({
    targetKind: "new_workspace",
    outgoingContext: { name: "selected", hasLocalDraftsHint: true, localDraftsDirty: true, openMembers: [] },
  });
  await h.store.commitWorkspaceSwitch(stageAuto.switchId);
  const selectedAutoRev = h.store.getAutomaticDraftSummary().revisionId;

  const tStopped = h.addLiveTab({ id: "stopped", title: "stopped", conversationStarted: false, verifiedSaved: null });
  const tSurvivor = h.addLiveTab({ id: "survivor", title: "survivor", conversationStarted: false, verifiedSaved: null });
  await h.identity.recordNewLiveTab(tStopped);
  await h.identity.recordNewLiveTab(tSurvivor);
  const stoppedToken = h.identity.targetForTab(tStopped).token;
  const survivorToken = h.identity.targetForTab(tSurvivor).token;

  const ctx0 = h.identity.publicContext();
  await h.store.applyActions({
    boot: ctx0.boot,
    catalogId: ctx0.catalogId,
    workspaceId: ctx0.workspaceId,
    activationGeneration: ctx0.activationGeneration,
    actions: [
      { action: "pin", target: h.identity.targetForTab(tStopped), expectedRevision: 1 },
      { action: "pin", target: h.identity.targetForTab(tSurvivor), expectedRevision: 1 },
    ],
  });

  await assert.rejects(
    h.workspaceSvc.loadWorkspace("automatic_draft", {
      targetRevisionId: selectedAutoRev,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [
        { id: tStopped.id, actionToken: h.issueToken(tStopped) },
        { id: tSurvivor.id, actionToken: h.issueToken(tSurvivor) },
      ],
      groups: [{ title: "Group", tabIds: ["stopped", "survivor"] }],
      activeTabId: "stopped",
    }),
    (err) => err?.code === "WORKSPACE_STOP_FAILED",
  );
  assert.equal(h.store.getAutomaticDraftSummary()?.revisionId, selectedAutoRev);
  assert.equal(h.store.getActiveWorkspaceLayout().recoveredInterruptedOutgoing, true);

  // First named Save captures both stopped + survivor and keeps unresolved recovery active.
  const save1 = await h.workspaceSvc.saveWorkspace({ name: "Recovered" });
  assert.equal(save1.workspace.tabCount, 2);
  assert.equal(save1.workspace.groupCount, 1);
  assert.equal(h.store.getActiveWorkspaceLayout().recoveredInterruptedOutgoing, true);
  assert.equal(h.store.getSnapshot().dirty, false);
  assert.equal(h.store.getAutomaticDraftSummary()?.revisionId, selectedAutoRev);

  // Sequential overwrite MUST still preserve both members, exact identities, group order, active selection, and pins.
  const save2 = await h.workspaceSvc.saveWorkspace({ name: "Recovered", overwrite: true });
  assert.equal(save2.workspace.id, save1.workspace.id);
  assert.notEqual(save2.workspace.revisionId, save1.workspace.revisionId);
  assert.equal(save2.workspace.tabCount, 2);
  assert.equal(save2.workspace.groupCount, 1);
  assert.equal(h.store.getActiveWorkspaceLayout().recoveredInterruptedOutgoing, true);
  assert.equal(h.store.getSnapshot().dirty, false);
  assert.equal(h.store.getAutomaticDraftSummary()?.revisionId, selectedAutoRev);

  const diskAfterSave2 = JSON.parse(await readFile(h.store.getStatus().storageFile, "utf8"));
  const snap2 = diskAfterSave2.namedWorkspaces[save2.workspace.id].snapshot;
  assert.deepEqual(snap2.openMembers.map((m) => m.liveToken), [stoppedToken, survivorToken]);
  assert.deepEqual(snap2.groups, [{ title: "Group", tabIds: ["stopped", "survivor"] }]);
  assert.equal(snap2.activeTabId, "stopped");
  assert.ok(snap2.records[`transient:${stoppedToken}`]?.pinOrder > 0);
  assert.ok(snap2.records[`transient:${survivorToken}`]?.pinOrder > 0);

  // Unchanged named baseline check: leaving without edits must NOT overwrite selected automatic draft.
  const probeUnchanged = await h.store.stageWorkspaceSwitch({
    targetKind: "new_workspace",
    outgoingContext: {},
  });
  assert.equal(probeUnchanged.willSaveAutomaticDraft, false);
  assert.equal(probeUnchanged.preservedInNamedWorkspaceId, save2.workspace.id);
  await h.store.abortWorkspaceSwitch(probeUnchanged.switchId, {
    preserveStagedAutomaticDraft: false,
    recoverOutgoing: false,
    bumpActivationGeneration: false,
  });
  assert.equal(h.store.getAutomaticDraftSummary()?.revisionId, selectedAutoRev);

  // Dirty flag check: mutating a pin marks dirty, and overwriting clears dirty while retaining unresolved recovery.
  const ctxBeforeUnpin = h.identity.publicContext();
  const survivorRecRev = h.store.getSnapshot().records.find((r) => r.kind === "transient" && r.token === survivorToken)?.revision;
  await h.store.applyActions({
    boot: ctxBeforeUnpin.boot,
    catalogId: ctxBeforeUnpin.catalogId,
    workspaceId: ctxBeforeUnpin.workspaceId,
    activationGeneration: ctxBeforeUnpin.activationGeneration,
    actions: [{ action: "unpin", target: h.identity.targetForTab(tSurvivor), expectedRevision: survivorRecRev }],
  });
  assert.equal(h.store.getSnapshot().dirty, true);
  const save3 = await h.workspaceSvc.saveWorkspace({ name: "Recovered", overwrite: true });
  assert.equal(save3.workspace.tabCount, 2);
  assert.equal(h.store.getSnapshot().dirty, false);
  assert.equal(h.store.getActiveWorkspaceLayout().recoveredInterruptedOutgoing, true);

  // Restart with rebound survivor (dropUnmatchedTransients: true) -> stopped transient pin survives and overwrite stays intact!
  const hRebound = await createRecoveryHarness(t, { existingDir: h.dir, bootIdentity: "boot-2" });
  assert.equal(hRebound.store.getActiveWorkspaceLayout().recoveredInterruptedOutgoing, true);
  const reboundSurvivor = hRebound.addLiveTab({
    id: "survivor-rebound",
    title: "survivor",
    conversationStarted: false,
    verifiedSaved: null,
    restoredConversationKey: survivorToken,
  });
  await hRebound.store.rebindRetainedTabs({
    bindings: [{
      token: survivorToken,
      tabId: reboundSurvivor.id,
      createdAt: reboundSurvivor.createdAt,
      generation: 1,
    }],
    dropUnmatchedTransients: true,
  });
  const save4 = await hRebound.workspaceSvc.saveWorkspace({
    name: "Recovered",
    overwrite: true,
    groups: [{ title: "Group", tabIds: [reboundSurvivor.id] }],
  });
  assert.equal(save4.workspace.tabCount, 2);
  assert.equal(hRebound.store.getActiveWorkspaceLayout().recoveredInterruptedOutgoing, true);
  assert.equal(hRebound.store.getSnapshot().dirty, false);

  // Fresh restart (0 live tabs) and Load -> launches BOTH stopped and survivor with group order, active selection, and pin!
  const fresh = await createRecoveryHarness(t, { existingDir: h.dir, bootIdentity: "boot-3" });
  const loaded = await fresh.workspaceSvc.loadWorkspace(save4.workspace.id, {
    replaceOpenTabs: true,
    autoSaveCurrent: true,
    confirmedTabs: [],
  });
  assert.equal(loaded.tabs.length, 2);
  assert.deepEqual(loaded.tabs.map((tab) => tab.title), ["stopped", "survivor"]);
  assert.deepEqual(loaded.tabs.map((tab) => tab.organizationTarget?.token), [stoppedToken, survivorToken]);
  assert.deepEqual(loaded.groups, [{ title: "Group", tabIds: loaded.tabs.map((tab) => tab.id) }]);
  assert.equal(loaded.tabs.find((tab) => tab.id === loaded.activeTabId)?.title, "stopped");
  assert.ok(fresh.store.getSnapshot().records.some((r) => r.kind === "transient" && r.token === stoppedToken && r.pinOrder > 0));
  assert.equal(fresh.store.getActiveWorkspaceLayout().recoveredInterruptedOutgoing, false);

  // Part B: Scoped-only save path (workspacesFile: null) sequential Save -> overwrite -> restart -> Load.
  const failStopScoped = new Set(["survivor"]);
  const hs = await createRecoveryHarness(t, {
    failStopTabIds: failStopScoped,
    workspacesFile: null,
  });
  const stageScopedAuto = await hs.store.stageWorkspaceSwitch({
    targetKind: "new_workspace",
    outgoingContext: { name: "selected-scoped", hasLocalDraftsHint: true, localDraftsDirty: true, openMembers: [] },
  });
  await hs.store.commitWorkspaceSwitch(stageScopedAuto.switchId);
  const scopedAutoRev = hs.store.getAutomaticDraftSummary().revisionId;

  const tsStopped = hs.addLiveTab({ id: "stopped", title: "stopped", conversationStarted: false, verifiedSaved: null });
  const tsSurvivor = hs.addLiveTab({ id: "survivor", title: "survivor", conversationStarted: false, verifiedSaved: null });
  await hs.identity.recordNewLiveTab(tsStopped);
  await hs.identity.recordNewLiveTab(tsSurvivor);
  const tsStoppedToken = hs.identity.targetForTab(tsStopped).token;
  const tsSurvivorToken = hs.identity.targetForTab(tsSurvivor).token;

  const ctxS = hs.identity.publicContext();
  await hs.store.applyActions({
    boot: ctxS.boot,
    catalogId: ctxS.catalogId,
    workspaceId: ctxS.workspaceId,
    activationGeneration: ctxS.activationGeneration,
    actions: [{ action: "pin", target: hs.identity.targetForTab(tsStopped), expectedRevision: 1 }],
  });

  await assert.rejects(
    hs.workspaceSvc.loadWorkspace("automatic_draft", {
      targetRevisionId: scopedAutoRev,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: [
        { id: tsStopped.id, actionToken: hs.issueToken(tsStopped) },
        { id: tsSurvivor.id, actionToken: hs.issueToken(tsSurvivor) },
      ],
      groups: [{ title: "Scoped Group", tabIds: ["stopped", "survivor"] }],
      activeTabId: "stopped",
    }),
    (err) => err?.code === "WORKSPACE_STOP_FAILED",
  );
  assert.equal(hs.store.getAutomaticDraftSummary()?.revisionId, scopedAutoRev);

  const scopedSave1 = await hs.workspaceSvc.saveWorkspace({ name: "Scoped Recovered" });
  assert.equal(scopedSave1.workspace.tabCount, 2);
  assert.equal(hs.store.getActiveWorkspaceLayout().recoveredInterruptedOutgoing, true);
  assert.equal(hs.store.getSnapshot().dirty, false);

  const scopedSave2 = await hs.workspaceSvc.saveWorkspace({ name: "Scoped Recovered", overwrite: true });
  assert.equal(scopedSave2.workspace.id, scopedSave1.workspace.id);
  assert.equal(scopedSave2.workspace.tabCount, 2);
  assert.equal(hs.store.getActiveWorkspaceLayout().recoveredInterruptedOutgoing, true);
  assert.equal(hs.store.getSnapshot().dirty, false);
  assert.equal(hs.store.getAutomaticDraftSummary()?.revisionId, scopedAutoRev);

  const freshScoped = await createRecoveryHarness(t, {
    existingDir: hs.dir,
    bootIdentity: "boot-scoped-2",
    workspacesFile: null,
  });
  const loadedScoped = await freshScoped.workspaceSvc.loadWorkspace(scopedSave2.workspace.id, {
    replaceOpenTabs: true,
    autoSaveCurrent: true,
    confirmedTabs: [],
  });
  assert.equal(loadedScoped.tabs.length, 2);
  assert.deepEqual(loadedScoped.tabs.map((tab) => tab.title), ["stopped", "survivor"]);
  assert.deepEqual(loadedScoped.tabs.map((tab) => tab.organizationTarget?.token), [tsStoppedToken, tsSurvivorToken]);
  assert.deepEqual(loadedScoped.groups, [{ title: "Scoped Group", tabIds: loadedScoped.tabs.map((tab) => tab.id) }]);
  assert.equal(loadedScoped.tabs.find((tab) => tab.id === loadedScoped.activeTabId)?.title, "stopped");
  assert.ok(freshScoped.store.getSnapshot().records.some((r) => r.kind === "transient" && r.token === tsStoppedToken && r.pinOrder > 0));
});

test("unresolved recovery clears once members materialize or are removed and never resurrects closed, settled, retired, or replaced members across overwrites", async (t) => {
  const failStop = new Set(["survivor-keep", "survivor-close"]);
  const h = await createRecoveryHarness(t, { failStopTabIds: failStop });

  const sKeep = path.join(h.sessionsDir, "seq-keep.jsonl");
  const sSettle = path.join(h.sessionsDir, "seq-settle.jsonl");
  const sRetire = path.join(h.sessionsDir, "seq-retire.jsonl");
  const sReplace = path.join(h.sessionsDir, "seq-replace.jsonl");
  await writeFile(sKeep, sessionLines({ id: "sid-seq-keep", cwd: h.projectDir, name: "Seq Keep" }));
  await writeFile(sSettle, sessionLines({ id: "sid-seq-settle", cwd: h.projectDir, name: "Seq Settle" }));
  await writeFile(sRetire, sessionLines({ id: "sid-seq-retire", cwd: h.projectDir, name: "Seq Retire" }));
  await writeFile(sReplace, sessionLines({ id: "sid-seq-old", cwd: h.projectDir, name: "Seq Old" }));
  await delay(30);

  const stageAuto = await h.store.stageWorkspaceSwitch({
    targetKind: "new_workspace",
    outgoingContext: { name: "selected-filter", hasLocalDraftsHint: true, localDraftsDirty: true, openMembers: [] },
  });
  await h.store.commitWorkspaceSwitch(stageAuto.switchId);
  const autoRev = h.store.getAutomaticDraftSummary().revisionId;

  const tKeep = h.addLiveTab({ id: "st-keep", sessionFile: sKeep, sessionId: "sid-seq-keep", title: "Seq Keep" });
  const tSettle = h.addLiveTab({ id: "st-settle", sessionFile: sSettle, sessionId: "sid-seq-settle", title: "Seq Settle" });
  const tRetire = h.addLiveTab({ id: "st-retire", sessionFile: sRetire, sessionId: "sid-seq-retire", title: "Seq Retire" });
  const tReplace = h.addLiveTab({ id: "st-replace", sessionFile: sReplace, sessionId: "sid-seq-old", title: "Seq Old" });
  const tSurvKeep = h.addLiveTab({ id: "survivor-keep", title: "Survivor Keep", conversationStarted: false, verifiedSaved: null });
  const tSurvClose = h.addLiveTab({ id: "survivor-close", title: "Survivor Close", conversationStarted: false, verifiedSaved: null });
  await h.identity.recordNewLiveTab(tSurvKeep);
  await h.identity.recordNewLiveTab(tSurvClose);
  const survKeepToken = h.identity.targetForTab(tSurvKeep).token;
  const survCloseTarget = h.identity.targetForTab(tSurvClose);

  const ctx0 = h.identity.publicContext();
  await h.store.applyActions({
    boot: ctx0.boot,
    catalogId: ctx0.catalogId,
    workspaceId: ctx0.workspaceId,
    activationGeneration: ctx0.activationGeneration,
    actions: [
      { action: "pin", target: { kind: "saved", path: sKeep, sessionId: "sid-seq-keep" }, expectedRevision: 0 },
      { action: "unsettle", target: { kind: "saved", path: sSettle, sessionId: "sid-seq-settle" }, expectedRevision: 0 },
      { action: "unsettle", target: { kind: "saved", path: sRetire, sessionId: "sid-seq-retire" }, expectedRevision: 0 },
      { action: "pin", target: { kind: "saved", path: sReplace, sessionId: "sid-seq-old" }, expectedRevision: 0 },
    ],
  });

  const allTabs = [tKeep, tSettle, tRetire, tReplace, tSurvKeep, tSurvClose];
  await assert.rejects(
    h.workspaceSvc.loadWorkspace("automatic_draft", {
      targetRevisionId: autoRev,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: allTabs.map((tab) => ({ id: tab.id, actionToken: h.issueToken(tab) })),
      groups: [{ title: "Seq Group", tabIds: ["st-keep", "survivor-keep"] }],
      activeTabId: "st-keep",
    }),
    (err) => err?.code === "WORKSPACE_STOP_FAILED",
  );

  // First Save captures all 6 and retains unresolved recovery.
  const save1 = await h.workspaceSvc.saveWorkspace({ name: "Seq Filter" });
  assert.equal(save1.workspace.tabCount, 6);
  assert.equal(h.store.getActiveWorkspaceLayout().recoveredInterruptedOutgoing, true);

  // Between Save 1 and Overwrite Save 2: settle, retire, replace-on-disk, and explicitly close.
  const ctx1 = h.identity.publicContext();
  await h.store.applyActions({
    boot: ctx1.boot,
    catalogId: ctx1.catalogId,
    workspaceId: ctx1.workspaceId,
    activationGeneration: ctx1.activationGeneration,
    actions: [{ action: "settle", target: { kind: "saved", path: sSettle, sessionId: "sid-seq-settle" }, expectedRevision: 1 }],
  });
  await h.store.retireDeletedConversation({ path: sRetire, sessionId: "sid-seq-retire" });
  await writeFile(sReplace, sessionLines({ id: "sid-seq-hijack", cwd: h.projectDir, name: "Hijack" }));
  h.sessionHistory.invalidate([sReplace]);
  await h.store.recordCloseSettlement({ targets: [{ target: survCloseTarget }], reason: "close" });
  h.identity.clearTab(tSurvClose);
  h.tabs.delete(tSurvClose.id);
  assert.equal(h.store.getSnapshot().dirty, true);

  // Overwrite Save 2 drops all removed/ineligible members while keeping eligible unmaterialized st-keep + live survivor-keep.
  const save2 = await h.workspaceSvc.saveWorkspace({ name: "Seq Filter", overwrite: true });
  assert.equal(save2.workspace.tabCount, 2);
  assert.equal(h.store.getActiveWorkspaceLayout().recoveredInterruptedOutgoing, true);
  assert.equal(h.store.getSnapshot().dirty, false);

  const disk2 = JSON.parse(await readFile(h.store.getStatus().storageFile, "utf8"));
  const snap2 = disk2.namedWorkspaces[save2.workspace.id].snapshot;
  assert.deepEqual(snap2.openMembers.map((m) => m.sessionId || m.liveToken), ["sid-seq-keep", survKeepToken]);
  assert.deepEqual(snap2.groups, [{ title: "Seq Group", tabIds: ["st-keep", "survivor-keep"] }]);
  assert.equal(snap2.activeTabId, "st-keep");

  // Materialize st-keep as a live tab -> Overwrite Save 3 has zero unmaterialized recovered members, clearing the recovery flag!
  h.addLiveTab({ id: "live-keep", sessionFile: sKeep, sessionId: "sid-seq-keep", title: "Seq Keep" });
  const save3 = await h.workspaceSvc.saveWorkspace({ name: "Seq Filter", overwrite: true });
  assert.equal(save3.workspace.tabCount, 2);
  assert.equal(h.store.getActiveWorkspaceLayout().recoveredInterruptedOutgoing, false);
  assert.equal(h.store.getSnapshot().dirty, false);
  const disk3 = JSON.parse(await readFile(h.store.getStatus().storageFile, "utf8"));
  const snap3 = disk3.namedWorkspaces[save3.workspace.id].snapshot;
  assert.deepEqual(snap3.openMembers.map((m) => m.sessionId || m.liveToken), ["sid-seq-keep", survKeepToken]);
  assert.deepEqual(snap3.groups, [{ title: "Seq Group", tabIds: ["live-keep", "survivor-keep"] }]);
  assert.equal(snap3.activeTabId, "live-keep");
});
