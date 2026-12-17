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
  renameTabIdOnRestore = true,
  failCreateTabIds = new Set(),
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
  const workspacesFile = path.join(dir, "config", "workspaces.json");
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
