import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import {
  evaluateBootObservation,
  evaluateSidebarContextTransition,
  isStaleHealthProbeResult,
  normalizeSidebarOrganizationContext,
  sameSidebarContextScope,
  sidebarCatalogKey,
  sidebarContextScopeKey,
} from "../public/sidebar-context-policy.mjs";
import {
  AUTOMATIC_WORKSPACE_SLOT_ID,
  WORKSPACE_DRAFT_STORAGE_KEY,
  buildWorkspaceLoadBody,
  buildWorkspaceSaveBody,
  createWorkspaceDraftStore,
  normalizeWorkspaceOrganizationContext,
  readLegacyBrowserDraftSources,
  resolveTabConversationIdentity,
} from "../public/workspace-draft-store.mjs";
import { createDraftConversations } from "../public/draft-conversations.mjs";
import { createSessionComposerStore } from "../public/session-composer-store.mjs";
import {
  closeConfirmationSnapshot,
  closeSnapshotConflict,
  closeWarningLines,
} from "../public/session-sidebar-actions.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_JS_SOURCE = fs.readFileSync(path.join(__dirname, "..", "public", "app.js"), "utf8");

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    storage: {
      getItem(key) { return map.has(key) ? map.get(key) : null; },
      setItem(key, value) { map.set(String(key), String(value)); },
      removeItem(key) { map.delete(String(key)); },
    },
  };
}

function makeOrg(overrides = {}) {
  return {
    boot: "boot-1",
    catalogId: "cat-1",
    workspaceId: "ws-a",
    initialWorkspaceId: "ws-a",
    activationGeneration: 1,
    revision: 1,
    status: "ready",
    readOnly: false,
    errorCode: null,
    sourceNamedWorkspaceId: null,
    sourceNamedRevisionId: null,
    loadedRevisionId: null,
    loadedOriginActivationGeneration: null,
    ...overrides,
  };
}

function liveTab(id, overrides = {}) {
  const pathStr = overrides.sessionFile ?? `/proj/${id}.jsonl`;
  const sessionId = overrides.sessionId ?? `sess-${id}`;
  return {
    id,
    title: overrides.title || `Thread ${id}`,
    cwd: overrides.cwd || "/proj",
    createdAt: overrides.createdAt ?? `2026-01-01T00:00:00.000Z-${id}`,
    sessionId,
    sessionFile: pathStr,
    hasSavedSession: overrides.hasSavedSession ?? Boolean(pathStr && sessionId),
    actionToken: overrides.actionToken ?? `tok-${id}`,
    activity: overrides.activity || { isWorking: false },
    organizationTarget: overrides.organizationTarget ?? {
      kind: "saved",
      path: pathStr,
      sessionId,
    },
    ...overrides,
  };
}

function extractAppFunction(source, signature) {
  const start = source.indexOf(signature);
  assert.ok(start >= 0, `Could not find ${signature} in public/app.js`);
  const parenStart = source.indexOf("(", start);
  assert.ok(parenStart >= 0, `Could not find parameter list for ${signature}`);
  let parenDepth = 0;
  let paramEnd = -1;
  for (let i = parenStart; i < source.length; i += 1) {
    if (source[i] === "(") parenDepth += 1;
    else if (source[i] === ")") {
      parenDepth -= 1;
      if (parenDepth === 0) { paramEnd = i; break; }
    }
  }
  assert.ok(paramEnd >= 0, `Could not find parameter end for ${signature}`);
  const braceStart = source.indexOf("{", paramEnd);
  assert.ok(braceStart >= 0, `Could not find body start for ${signature}`);
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;
  let escaped = false;
  for (let i = braceStart; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (inLineComment) {
      if (ch === "\n") inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === "*" && next === "/") { inBlockComment = false; i += 1; }
      continue;
    }
    if (escaped) { escaped = false; continue; }
    if (inSingle) {
      if (ch === "\\") escaped = true;
      else if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === "\\") escaped = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inTemplate) {
      if (ch === "\\") escaped = true;
      else if (ch === "`") inTemplate = false;
      continue;
    }
    if (ch === "/" && next === "/") { inLineComment = true; i += 1; continue; }
    if (ch === "/" && next === "*") { inBlockComment = true; i += 1; continue; }
    if (ch === "'") { inSingle = true; continue; }
    if (ch === '"') { inDouble = true; continue; }
    if (ch === "`") { inTemplate = true; continue; }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`Unterminated function ${signature}`);
}

function createWorkspaceHarness({
  mem = memoryStorage(),
  apiHandler,
  chooseWorkspaceReplacementHandler = null,
  appPromptTextHandler = null,
  appConfirmHandler = null,
  initialTabIdHandler = () => null,
  restoreStoredTabIdHandler = null,
  now = () => 1000,
} = {}) {
  const promptInput = { value: "" };
  const workspaceSaveButton = { disabled: false };
  const elements = {
    promptInput,
    workspaceSaveButton,
    composer: { append() {} },
    workspaceLoadDialog: { open: false },
  };
  const workspaceDraftStore = createWorkspaceDraftStore({ storage: () => mem.storage, now });
  const draftConversations = createDraftConversations({ storage: () => mem.storage, now });
  const composerStore = createSessionComposerStore();

  const requiredSigs = [
    "function normalizeTerminalCustomGroupTitle(",
    "function normalizeTerminalCustomGroupTabIds(",
    "function nextTerminalCustomGroupId(",
    "function restoreTerminalCustomGroups(",
    "function persistTerminalCustomGroups(",
    "function workspaceGroupsForSave(",
    "function getWorkspaceOrganizationContext(",
    "function isWorkspaceOrganizationSupported(",
    "function isWorkspaceOrganizationDegraded(",
    "function currentExcludedSettledTabIds(",
    "function currentPinnedTabIds(",
    "function workspaceContextOwnershipKey(",
    "function workspaceActivationKey(",
    "function currentPromptInputOwner(",
    "function syncPromptInputOwner(",
    "function promptInputMatchesCurrentOwner(",
    "function clearPendingDraftPersistTimers(",
    "function markWorkspaceLoadActivationHandled(",
    "function hasHandledWorkspaceLoadActivation(",
    "function clearLegacyHydratedComposerDraft(",
    "function clearLegacyHydratedComposerCache(",
    "function flushActiveInputIntoLocalStores(",
    "function restoreScopedComposerDraftsForTabs(",
    "function reconcileLiveTabIdentityPromotions(",
    "function bindDraftConversationsToWorkspaceStore(",
    "function getWorkspaceDraftSignals(",
    "function captureOutgoingWorkspaceDrafts(",
    "function adoptWorkspaceOrganizationContext(",
    "function hasLocalWorkspaceDrafts(",
    "function hasSharedWorkspaceChoices(",
    "function canSaveCurrentWorkspace(",
    "function setSavedWorkspaces(",
    "function installLoadedWorkspaceGroups(",
    "function workspaceRestoreSummary(",
    "async function hydrateLoadedWorkspaceActiveTab(",
    "function extractApiErrorCode(",
    "function isWorkspaceContextConflictCode(",
    "async function saveWebuiWorkspace(",
    "function retireClosedWorkspaceTabContexts(",
    "async function handleWorkspaceLoadedEvent(",
    "async function loadWebuiWorkspace(",
    "function syncTerminalCustomGroupsWithTabs(",
    "function removeTabsFromOtherTerminalCustomGroups(",
    "function createTerminalCustomGroup(",
    "function addTabsToTerminalCustomGroup(",
    "function restoreActiveDraft(",
    "async function refreshTabs(",
  ];

  const optionalSigs = [
    "function browserRetiredBootSets(",
    "function isBrowserBootRetired(",
    "function retireBrowserBoot(",
    "function recordBrowserOnlineObservation(",
    "function recordAcceptedSidebarContext(",
    "function captureBrowserContextRequestToken(",
    "function evaluateIncomingBrowserOrganizationContext(",
    "function evaluateIncomingBrowserBoot(",
    "function isStaleBrowserHealthFailure(",
    "function markWorkspaceGroupActivationHandled(",
    "function hasHandledWorkspaceGroupActivation(",
    "function storedTerminalCustomGroupActivationKey(",
    "function resolveApplicableWorkspaceLayout(",
    "function resolveWorkspaceLayoutActiveTabId(",
    "function applyWorkspaceLayoutFromTabsSnapshot(",
    "function captureWorkspaceScopeGuard(",
    "function workspaceScopeGuardConflict(",
    "function workspaceTabIdentitySignature(",
    "function captureWorkspaceLoadConfirmation(",
    "function workspaceLoadConfirmationConflict(",
    "function workspaceLoadConflictMessage(",
  ];

  const fnSources = requiredSigs.map((sig) => extractAppFunction(APP_JS_SOURCE, sig));
  for (const sig of optionalSigs) {
    if (APP_JS_SOURCE.indexOf(sig) >= 0) {
      fnSources.unshift(extractAppFunction(APP_JS_SOURCE, sig));
    }
  }

  const sandbox = {
    console,
    Map,
    Set,
    Promise,
    Date,
    Object,
    Array,
    Number,
    String,
    Boolean,
    JSON,
    Math,
    Error,
    RegExp,
    setTimeout,
    clearTimeout,
    encodeURIComponent,
    structuredClone,
    localStorage: mem.storage,
    browserStorage: mem.storage,
    elements,
    workspaceDraftStore,
    draftConversations,
    composerStore,
    AUTOMATIC_WORKSPACE_SLOT_ID,
    WORKSPACE_DRAFT_STORAGE_KEY,
    TERMINAL_CUSTOM_GROUPS_STORAGE_KEY: "pi-webui-terminal-custom-groups-v1",
    TAB_STORAGE_KEY: "pi-webui-active-tab",
    HISTORY_PAGE_SIZE: 50,
    buildWorkspaceLoadBody,
    buildWorkspaceSaveBody,
    normalizeWorkspaceOrganizationContext,
    evaluateBootObservation,
    evaluateSidebarContextTransition,
    isStaleHealthProbeResult,
    normalizeSidebarOrganizationContext,
    sameSidebarContextScope,
    sidebarCatalogKey,
    sidebarContextScopeKey,
    readLegacyBrowserDraftSources,
    resolveTabConversationIdentity,
    closeConfirmationSnapshot,
    closeSnapshotConflict,
    closeWarningLines,
    tabs: [],
    activeTabId: null,
    startupViewReady: true,
    terminalCustomGroups: new Map(),
    terminalCustomGroupSerial: 1,
    savedWorkspaces: [],
    automaticWorkspaceDraft: null,
    savedWorkspacesLoaded: false,
    savedWorkspacesError: "",
    workspaceOrganizationContext: null,
    retiredWorkspaceOrganizationBoots: new Set(),
    highestSidebarActivationByCatalog: new Map(),
    browserBootObservationSeq: 0,
    browserContextObservationSeq: 0,
    browserOnlineObservationSeq: 0,
    savedWorkspacesRequestSerial: 0,
    savedWorkspacesRefreshContextSeq: 0,
    workspaceDeleteRequestSerial: 0,
    workspaceOrganizationListeners: new Set(),
    sharedWorkspacePresenceProvider: null,
    reportedDegradedWorkspaceKey: "",
    workspaceSaveRequestSerial: 0,
    workspaceLoadRequestSerial: 0,
    activeWorkspaceSwitchState: null,
    workspaceSwitchRecoveryTimer: null,
    lastObservedTabById: new Map(),
    draftSubmissions: new Set(),
    settledSessionIds: new Set(),
    sidebarProjection: { pinned: [], top: [], working: [], settled: [], byKey: new Map() },
    desktopDraftPersistTimer: null,
    mobileContinuityPersistTimer: null,
    promptInputOwner: null,
    legacyHydratedComposerDrafts: new Map(),
    handledWorkspaceLoadActivations: new Set(),
    handledWorkspaceGroupActivations: new Set(),
    lastInstalledWorkspaceLayoutGroupKey: "",
    tabsRefreshSerial: 0,
    tabsAuthoritativeApplyCount: 0,
    serverBootIdentity: "",
    serverRestartInProgress: false,
    retiredServerBootIdentities: new Set(),
    historyBoot: null,
    historyVersion: null,
    savedHistoryVersion: null,
    historyRequest: 0,
    historyStatus: "initial",
    savedSessions: [],
    savedCanDelete: null,
    remoteTitleSupport: { rename: null, suggest: null },
    historyLimit: 50,
    btwWidgetDismissedIdsByTab: new Set(),
    subagentTerminalViews: new Map(),
    eventsLog: [],
    toastsLog: [],
    apiCalls: [],
    renderCount: 0,
    refreshSavedWorkspacesCalls: 0,
    api: async (url, options = {}) => {
      sandbox.apiCalls.push({
        url,
        method: options.method || "GET",
        body: options.body ? structuredClone(options.body) : undefined,
      });
      return apiHandler(url, options);
    },
    markDurableUiLayoutDirty: () => {},
    noteServerBootIdentity: () => false,
    sidebarItem: () => null,
    reportDraftStorageError: () => {},
    reportWorkspaceOrganizationDegradedNotice: () => {},
    invalidatePendingCloseUndo: () => {},
    clearAttachments: () => {},
    sessionContext: { invalidate() {}, activate(id) { return { tabId: id, generation: 1 }; } },
    projectFiles: { forgetTab() {} },
    removeSubagentTerminalViewsForParent: () => {},
    clearOpenTerminalTabGroup: () => {},
    applyAuthoritativeTabSnapshot: (next) => { sandbox.tabs = [...next]; },
    syncTabMetadata: () => {},
    tabsSnapshotSignature: (list) => JSON.stringify((list || []).map((t) => [t.id, t.actionToken || "", t.organizationTarget || null])),
    tabsRenderSnapshotSignature: (list) => JSON.stringify((list || []).map((t) => [t.id, t.title || ""])),
    activityIntercom: { prune() {} },
    syncBlockedTabNotificationsFromTabs: () => {},
    syncAgentDoneNotificationsFromTabs: () => {},
    newerHistoryVersion: () => false,
    reconcileSessionShelves: () => {},
    initialTabId: () => initialTabIdHandler(),
    restoreStoredTabId: () => (restoreStoredTabIdHandler ? restoreStoredTabIdHandler() : mem.storage.getItem("pi-webui-active-tab")),
    rememberServerStartCwd: () => {},
    setWorkspaceDashboardCollapsed: () => {},
    refreshSavedWorkspaces: async () => { sandbox.refreshSavedWorkspacesCalls += 1; return sandbox.savedWorkspaces; },
    renderWorkspaceDashboard: () => {},
    renderSessionSkillTags: () => {},
    renderTabs: () => { sandbox.renderCount += 1; },
    syncTabPolling: () => {},
    refreshSavedSessions: async () => {},
    prefetchInactiveTabCommandCatalogs: () => {},
    resetPromptHistoryNavigation: () => {},
    resizePromptInput: () => {},
    renderCommandSuggestions: () => {},
    renderAttachmentTray: () => {},
    resetActiveTabUi: () => {},
    restoreActiveTabTranscript: () => {},
    refreshDraftContext: async () => {},
    focusPromptInput: () => {},
    connectEvents: () => {},
    refreshAll: async () => {},
    markTabOutputSeen: () => {},
    isCurrentTabContext: () => true,
    activeTabContext: () => ({ tabId: sandbox.activeTabId, generation: 1 }),
    setActiveTabId: (id, { remember = false } = {}) => {
      const nextTabId = id || null;
      if (nextTabId && draftConversations.activeId) draftConversations.select(null);
      sandbox.activeTabId = nextTabId;
      if (remember && nextTabId) mem.storage.setItem("pi-webui-active-tab", nextTabId);
      return { tabId: nextTabId, generation: 1 };
    },
    switchTab: async (id) => {
      sandbox.setActiveTabId(id, { remember: true });
      sandbox.restoreActiveDraft();
    },
    addEvent: (msg, level) => { sandbox.eventsLog.push({ msg, level }); },
    settleUndoToast: (msg, opts = {}) => { sandbox.toastsLog.push({ msg, ...opts }); },
    chooseWorkspaceReplacement: async (ws, opts) => (
      chooseWorkspaceReplacementHandler
        ? chooseWorkspaceReplacementHandler(ws, opts, sandbox)
        : (sandbox.isWorkspaceOrganizationSupported()
          ? { replaceOpenTabs: true, autoSaveCurrent: true }
          : (sandbox.tabs.length ? { replaceOpenTabs: true, discardCurrent: true } : {}))
    ),
    appPromptText: async (opts) => (
      appPromptTextHandler ? appPromptTextHandler(opts, sandbox) : "Saved WS"
    ),
    appConfirm: async (opts) => (
      appConfirmHandler ? appConfirmHandler(opts, sandbox) : true
    ),
    refreshTabsForClose: async () => {},
    closeTargetForTab: (tab) => ({
      title: tab.title || tab.id,
      pendingInput: Boolean(tab.pendingInput),
      agentWorking: Boolean(tab.activity?.isWorking),
      runners: Boolean(tab.runners),
      workflows: Boolean(tab.workflows),
    }),
    workspaceDefaultName: () => "default-ws",
  };

  vm.createContext(sandbox);
  vm.runInContext(fnSources.join("\n\n"), sandbox);
  return sandbox;
}

function groupSnapshot(ui) {
  return [...ui.terminalCustomGroups.values()].map((g) => ({ title: g.title, tabIds: [...g.tabIds] }));
}

// ===========================================================================
// 1. GET /api/tabs data.workspaceLayout recovery (Sol workspace server R1 #3)
// ===========================================================================

test("workspaceLayout: missed-event recovery applies groups and active tab after tabs install, dedupes late SSE/polls, preserves local edits, and handles A->B->A", async () => {
  const mem = memoryStorage();
  const orgA1 = makeOrg({ workspaceId: "ws-a", activationGeneration: 1, revision: 1 });
  const orgB2 = makeOrg({ workspaceId: "ws-b", activationGeneration: 2, revision: 2 });
  const orgA3 = makeOrg({ workspaceId: "ws-a", activationGeneration: 3, revision: 3 });

  let serverPayload = {
    tabs: [liveTab("a1"), liveTab("a2")],
    organization: orgA1,
    workspaceLayout: {
      workspaceId: "ws-a",
      activationGeneration: 1,
      groups: [{ title: "Alpha Group", tabIds: ["a1", "a2"] }],
      idMap: {},
      activeTabId: "a2",
    },
    complete: true,
    startupReady: true,
  };

  const ui = createWorkspaceHarness({
    mem,
    apiHandler: async (url) => {
      if (url === "/api/tabs") return { ok: true, data: structuredClone(serverPayload) };
      throw new Error(`Unexpected api call: ${url}`);
    },
  });

  // Initial adoption applies A1 groups and active member a2.
  await ui.refreshTabs({ selectStored: true });
  assert.equal(ui.activeTabId, "a2", "initial adoption should select workspaceLayout.activeTabId");
  assert.deepEqual(groupSnapshot(ui), [{ title: "Alpha Group", tabIds: ["a1", "a2"] }]);

  // Missed SSE switch A1 -> B2 discovered via GET /api/tabs with idMap + stale ghost member.
  serverPayload = {
    tabs: [liveTab("b1"), liveTab("b2"), liveTab("b3")],
    organization: orgB2,
    workspaceLayout: {
      workspaceId: "ws-b",
      activationGeneration: 2,
      groups: [
        { title: "Beta Core", tabIds: ["old-b1", "old-b3", "missing-tab"] },
        { title: "Too Small", tabIds: ["old-b2", "gone-tab"] },
      ],
      idMap: { "old-b1": "b1", "old-b2": "b2", "old-b3": "b3" },
      activeTabId: "old-b2",
    },
    complete: true,
    startupReady: true,
  };
  await ui.refreshTabs();
  assert.equal(ui.activeTabId, "b2", "missed-event switch should select mapped workspaceLayout.activeTabId");
  assert.deepEqual(groupSnapshot(ui), [{ title: "Beta Core", tabIds: ["b1", "b3"] }], "groups must be mapped via idMap and filtered against live tabs");

  // User makes a local selection change and a local custom group edit on B2.
  ui.setActiveTabId("b1", { remember: true });
  ui.createTerminalCustomGroup(["b1", "b2"]);
  const localGroupsAfterEdit = groupSnapshot(ui);
  assert.equal(localGroupsAfterEdit.length, 1);
  assert.deepEqual(localGroupsAfterEdit[0].tabIds, ["b1", "b2"]);

  // Repeated GET /api/tabs poll on B2 must NOT overwrite newer local group or selection.
  await ui.refreshTabs();
  assert.equal(ui.activeTabId, "b1", "repeated poll must not overwrite newer user selection");
  assert.deepEqual(groupSnapshot(ui), localGroupsAfterEdit, "repeated poll must not overwrite newer local group changes");

  // Late duplicate SSE webui_workspace_loaded for B2 must NOT overwrite newer local group or selection.
  await ui.handleWorkspaceLoadedEvent({
    type: "webui_workspace_loaded",
    organization: orgB2,
    closedIds: ["a1", "a2"],
    tabs: serverPayload.tabs,
    groups: serverPayload.workspaceLayout.groups,
    idMap: serverPayload.workspaceLayout.idMap,
    activeTabId: "b2",
  });
  assert.equal(ui.activeTabId, "b1", "late SSE for already-recovered activation must not overwrite selection");
  assert.deepEqual(groupSnapshot(ui), localGroupsAfterEdit, "late SSE must not overwrite local group changes");

  // A -> B -> A: missed-event switch back to ws-a at activationGeneration 3 MUST apply A3's layout!
  serverPayload = {
    tabs: [liveTab("a3_1"), liveTab("a3_2")],
    organization: orgA3,
    workspaceLayout: {
      workspaceId: "ws-a",
      activationGeneration: 3,
      groups: [{ title: "Alpha Return", tabIds: ["a3_1", "a3_2"] }],
      idMap: {},
      activeTabId: "a3_2",
    },
    complete: true,
    startupReady: true,
  };
  await ui.refreshTabs();
  assert.equal(ui.activeTabId, "a3_2", "A->B->A recovery must select A3's indicated active tab");
  assert.deepEqual(groupSnapshot(ui), [{ title: "Alpha Return", tabIds: ["a3_1", "a3_2"] }], "A->B->A recovery must install A3's restored groups");
});

test("workspaceLayout: rejects mismatched workspaceId or activationGeneration and non-live activeTabId", async () => {
  const orgA1 = makeOrg({ workspaceId: "ws-a", activationGeneration: 1, revision: 1 });
  const orgA3 = makeOrg({ workspaceId: "ws-a", activationGeneration: 3, revision: 3 });

  let serverPayload = {
    tabs: [liveTab("a1"), liveTab("a2")],
    organization: orgA1,
    workspaceLayout: null,
    complete: true,
    startupReady: true,
  };
  const ui = createWorkspaceHarness({
    apiHandler: async (url) => {
      if (url === "/api/tabs") return { ok: true, data: structuredClone(serverPayload) };
      throw new Error(`Unexpected api call: ${url}`);
    },
  });
  await ui.refreshTabs({ selectStored: true });
  assert.equal(ui.activeTabId, "a1");

  // Stale generation (gen 1 layout on gen 3 org) must be ignored.
  serverPayload = {
    tabs: [liveTab("a3_1"), liveTab("a3_2")],
    organization: orgA3,
    workspaceLayout: {
      workspaceId: "ws-a",
      activationGeneration: 1,
      groups: [{ title: "Stale Gen", tabIds: ["a3_1", "a3_2"] }],
      idMap: {},
      activeTabId: "a3_2",
    },
    complete: true,
    startupReady: true,
  };
  await ui.refreshTabs();
  assert.equal(ui.activeTabId, "a3_1", "stale activationGeneration layout must not override fallback active tab");
  assert.deepEqual(groupSnapshot(ui), [], "stale activationGeneration layout must not install groups");

  // Mismatched workspaceId on B4 must be ignored; non-live activeTabId on valid C5 falls back to live tab.
  serverPayload = {
    tabs: [liveTab("b4_1"), liveTab("b4_2")],
    organization: makeOrg({ workspaceId: "ws-b", activationGeneration: 4, revision: 4 }),
    workspaceLayout: {
      workspaceId: "ws-wrong",
      activationGeneration: 4,
      groups: [{ title: "Wrong Workspace", tabIds: ["b4_1", "b4_2"] }],
      idMap: {},
      activeTabId: "b4_2",
    },
    complete: true,
    startupReady: true,
  };
  await ui.refreshTabs();
  assert.equal(ui.activeTabId, "b4_1");
  assert.deepEqual(groupSnapshot(ui), []);

  serverPayload = {
    tabs: [liveTab("c5_1"), liveTab("c5_2")],
    organization: makeOrg({ workspaceId: "ws-c", activationGeneration: 5, revision: 5 }),
    workspaceLayout: {
      workspaceId: "ws-c",
      activationGeneration: 5,
      groups: [{ title: "Valid C5", tabIds: ["c5_1", "c5_2"] }],
      idMap: {},
      activeTabId: "non-existent-tab",
    },
    complete: true,
    startupReady: true,
  };
  await ui.refreshTabs();
  assert.equal(ui.activeTabId, "c5_1", "non-live workspaceLayout.activeTabId must fall back to first live tab");
  assert.deepEqual(groupSnapshot(ui), [{ title: "Valid C5", tabIds: ["c5_1", "c5_2"] }]);
});

test("workspaceLayout: initial adoption preserves explicit ?tab= and same-activation local groups across reload", async () => {
  const orgB2 = makeOrg({ workspaceId: "ws-b", activationGeneration: 2, revision: 2 });
  const tabsPayload = {
    tabs: [liveTab("b1"), liveTab("b2"), liveTab("b3")],
    organization: orgB2,
    workspaceLayout: {
      workspaceId: "ws-b",
      activationGeneration: 2,
      groups: [{ title: "Server Restored", tabIds: ["b2", "b3"] }],
      idMap: {},
      activeTabId: "b2",
    },
    complete: true,
    startupReady: true,
  };

  // Explicit ?tab=b1 wins over workspaceLayout.activeTabId on initial load, while still installing groups.
  const uiUrl = createWorkspaceHarness({
    initialTabIdHandler: () => "b1",
    apiHandler: async () => ({ ok: true, data: structuredClone(tabsPayload) }),
  });
  await uiUrl.refreshTabs({ selectStored: true });
  assert.equal(uiUrl.activeTabId, "b1", "explicit ?tab= must win over workspaceLayout.activeTabId");
  assert.deepEqual(groupSnapshot(uiUrl), [{ title: "Server Restored", tabIds: ["b2", "b3"] }]);

  // User edits groups locally and selects b3, then reloads on the SAME activation B2.
  const sharedMem = memoryStorage();
  const uiBeforeReload = createWorkspaceHarness({
    mem: sharedMem,
    apiHandler: async () => ({ ok: true, data: structuredClone(tabsPayload) }),
  });
  await uiBeforeReload.refreshTabs({ selectStored: true });
  assert.equal(uiBeforeReload.activeTabId, "b2");
  uiBeforeReload.setActiveTabId("b3", { remember: true });
  uiBeforeReload.createTerminalCustomGroup(["b1", "b3"]);
  const editedBeforeReload = groupSnapshot(uiBeforeReload);

  // Simulate reload on same activation B2: localStorage has the persisted groups & active tab for B2.
  const uiAfterReload = createWorkspaceHarness({
    mem: sharedMem,
    apiHandler: async () => ({ ok: true, data: structuredClone(tabsPayload) }),
  });
  uiAfterReload.restoreTerminalCustomGroups();
  await uiAfterReload.refreshTabs({ selectStored: true });
  assert.equal(uiAfterReload.activeTabId, "b3", "same-activation reload must preserve user selection");
  assert.deepEqual(groupSnapshot(uiAfterReload), editedBeforeReload, "same-activation reload must not overwrite newer local group changes with older workspaceLayout");

  // Direct loadWebuiWorkspace installs groups once; subsequent poll with workspaceLayout & late SSE must not overwrite newer local edits.
  const orgA1 = makeOrg({ workspaceId: "ws-a", activationGeneration: 1, revision: 1 });
  let directTabs = [liveTab("a1")];
  let directOrg = orgA1;
  let directLayout = null;
  const uiDirect = createWorkspaceHarness({
    apiHandler: async (url) => {
      if (url === "/api/tabs") {
        return {
          ok: true,
          data: {
            tabs: structuredClone(directTabs),
            organization: structuredClone(directOrg),
            workspaceLayout: directLayout ? structuredClone(directLayout) : null,
            complete: true,
            startupReady: true,
          },
        };
      }
      if (url === "/api/workspaces/ws-b/load") {
        directTabs = [liveTab("b1"), liveTab("b2"), liveTab("b3")];
        directOrg = orgB2;
        directLayout = {
          workspaceId: "ws-b",
          activationGeneration: 2,
          groups: [{ title: "Direct Restored", tabIds: ["b1", "b2"] }],
          idMap: {},
          activeTabId: "b2",
        };
        return {
          ok: true,
          data: {
            organization: orgB2,
            closedIds: ["a1"],
            tabs: structuredClone(directTabs),
            groups: [{ title: "Direct Restored", tabIds: ["b1", "b2"] }],
            idMap: {},
            activeTabId: "b2",
            warnings: [],
          },
        };
      }
      throw new Error(`Unexpected api call: ${url}`);
    },
  });
  await uiDirect.refreshTabs({ selectStored: true });
  const directRes = await uiDirect.loadWebuiWorkspace("ws-b");
  assert.equal(directRes, "loaded");
  assert.deepEqual(groupSnapshot(uiDirect), [{ title: "Direct Restored", tabIds: ["b1", "b2"] }]);
  assert.equal(uiDirect.activeTabId, "b2");
  uiDirect.setActiveTabId("b3", { remember: true });
  uiDirect.createTerminalCustomGroup(["b2", "b3"]);
  const localDirectGroups = groupSnapshot(uiDirect);
  await uiDirect.refreshTabs();
  await uiDirect.handleWorkspaceLoadedEvent({
    type: "webui_workspace_loaded",
    organization: orgB2,
    closedIds: ["a1"],
    tabs: directTabs,
    groups: [{ title: "Direct Restored", tabIds: ["b1", "b2"] }],
    idMap: {},
    activeTabId: "b2",
  });
  assert.equal(uiDirect.activeTabId, "b3", "poll and late SSE after direct load must preserve newer selection");
  assert.deepEqual(groupSnapshot(uiDirect), localDirectGroups, "poll and late SSE after direct load must preserve newer local groups");
});

test("workspaceLayout: handles old servers without organization, missing layout, and empty tabs cleanly", async () => {
  // Old server (no organization): ignores any workspaceLayout and preserves legacy selection.
  const memOld = memoryStorage({ "pi-webui-active-tab": "t2" });
  const uiOld = createWorkspaceHarness({
    mem: memOld,
    apiHandler: async () => ({
      ok: true,
      data: {
        tabs: [liveTab("t1"), liveTab("t2")],
        workspaceLayout: {
          workspaceId: "ws-x",
          activationGeneration: 1,
          groups: [{ title: "Should Ignore", tabIds: ["t1", "t2"] }],
          idMap: {},
          activeTabId: "t1",
        },
        complete: true,
        startupReady: true,
      },
    }),
  });
  await uiOld.refreshTabs({ selectStored: true });
  assert.equal(uiOld.activeTabId, "t2");
  assert.deepEqual(groupSnapshot(uiOld), []);

  // Supported server switching from grouped workspace to empty tabs with layout clears stale groups cleanly.
  let payload = {
    tabs: [liveTab("a1"), liveTab("a2")],
    organization: makeOrg({ workspaceId: "ws-a", activationGeneration: 1, revision: 1 }),
    workspaceLayout: {
      workspaceId: "ws-a",
      activationGeneration: 1,
      groups: [{ title: "Group A", tabIds: ["a1", "a2"] }],
      idMap: {},
      activeTabId: "a2",
    },
    complete: true,
    startupReady: true,
  };
  const uiEmpty = createWorkspaceHarness({
    apiHandler: async () => ({ ok: true, data: structuredClone(payload) }),
  });
  await uiEmpty.refreshTabs({ selectStored: true });
  assert.deepEqual(groupSnapshot(uiEmpty), [{ title: "Group A", tabIds: ["a1", "a2"] }]);

  payload = {
    tabs: [],
    organization: makeOrg({ workspaceId: "ws-empty", activationGeneration: 2, revision: 2 }),
    workspaceLayout: {
      workspaceId: "ws-empty",
      activationGeneration: 2,
      groups: [{ title: "Ghost", tabIds: ["x1", "x2"] }],
      idMap: {},
      activeTabId: "x1",
    },
    complete: true,
    startupReady: true,
  };
  await uiEmpty.refreshTabs();
  assert.equal(uiEmpty.activeTabId, null);
  assert.deepEqual(groupSnapshot(uiEmpty), []);
  assert.ok(uiEmpty.draftConversations.activeId, "empty workspace switch should ensure a blank draft");
});

// ===========================================================================
// 2a. loadWebuiWorkspace confirmation & scope drift guards
// ===========================================================================

test("loadWebuiWorkspace: refuses POST without mutation when peer launches unseen tab while confirming from 1 tab or 0 tabs", async () => {
  // Case A: confirming from 1 tab [tA], peer opens unseen tab tB during confirmation.
  const tabA = liveTab("tA", { actionToken: "tok-A" });
  const tabB = liveTab("tB", { actionToken: "tok-B" });
  const orgA1 = makeOrg({ workspaceId: "ws-a", activationGeneration: 1, revision: 1 });

  const uiOne = createWorkspaceHarness({
    apiHandler: async (url) => {
      if (url === "/api/tabs") return { ok: true, data: { tabs: [tabA], organization: orgA1, complete: true, startupReady: true } };
      throw new Error(`POST must not be called on drift: ${url}`);
    },
    chooseWorkspaceReplacementHandler: async (_ws, _opts, sb) => {
      sb.tabs = [tabA, tabB];
      return { replaceOpenTabs: true, autoSaveCurrent: true };
    },
  });
  await uiOne.refreshTabs();
  uiOne.elements.promptInput.value = "Draft A unsent";
  const resultOne = await uiOne.loadWebuiWorkspace("ws-b");
  assert.equal(resultOne, "error");
  assert.equal(uiOne.apiCalls.filter((c) => c.method === "POST").length, 0, "must refuse POST when unseen tab B was added");
  assert.ok(uiOne.toastsLog.some((t) => t.error && /thread/i.test(t.msg)), "must warn user on added thread");
  assert.equal(uiOne.elements.promptInput.value, "Draft A unsent", "must not clobber user draft on refused switch");

  // Case B: confirming from 0 tabs [] (with local draft), peer opens unseen tab tB during confirmation.
  const uiZero = createWorkspaceHarness({
    apiHandler: async (url) => {
      if (url === "/api/tabs") return { ok: true, data: { tabs: [], organization: orgA1, complete: true, startupReady: true } };
      throw new Error(`POST must not be called on drift: ${url}`);
    },
    chooseWorkspaceReplacementHandler: async (_ws, _opts, sb) => {
      sb.tabs = [tabB];
      return { replaceOpenTabs: true, autoSaveCurrent: true };
    },
  });
  await uiZero.refreshTabs();
  const draftId = uiZero.draftConversations.ensureBlank();
  uiZero.draftConversations.edit(draftId, "Zero-tab local draft");
  uiZero.draftConversations.save(draftId);
  const resultZero = await uiZero.loadWebuiWorkspace("ws-b");
  assert.equal(resultZero, "error");
  assert.equal(uiZero.apiCalls.filter((c) => c.method === "POST").length, 0, "must refuse POST when peer opened tab from zero-tab confirmation");
  assert.equal(uiZero.draftConversations.get(draftId)?.text, "Zero-tab local draft", "local draft must stay intact on refused switch");
});

test("loadWebuiWorkspace: refuses POST on removed member, identity change, activity/token change, scope switch (A->B and A->B->A), and degraded storage", async () => {
  const orgA1 = makeOrg({ workspaceId: "ws-a", activationGeneration: 1, revision: 1 });
  const orgB2 = makeOrg({ workspaceId: "ws-b", activationGeneration: 2, revision: 2 });
  const orgA3 = makeOrg({ workspaceId: "ws-a", activationGeneration: 3, revision: 3 });

  const cases = [
    {
      name: "removed member",
      initialTabs: [liveTab("tA"), liveTab("tB")],
      mutate: (sb) => { sb.tabs = [sb.tabs[0]]; },
    },
    {
      name: "replaced tab identity (different createdAt)",
      initialTabs: [liveTab("tA", { createdAt: "c1", sessionId: "s1", actionToken: "tok-A" })],
      mutate: (sb) => { sb.tabs = [liveTab("tA", { createdAt: "c2", sessionId: "s1", actionToken: "tok-A" })]; },
    },
    {
      name: "activity / actionToken change",
      initialTabs: [liveTab("tA", { actionToken: "tok-A", activity: { isWorking: false } })],
      mutate: (sb) => { sb.tabs = [liveTab("tA", { actionToken: "tok-A-busy", activity: { isWorking: true } })]; },
    },
    {
      name: "peer switch A1 -> B2 (zero tabs)",
      initialTabs: [],
      mutate: (sb) => { sb.workspaceOrganizationContext = { ...orgB2 }; },
    },
    {
      name: "peer switch A1 -> B2 -> A3 (same workspaceId, higher activationGeneration)",
      initialTabs: [liveTab("tA")],
      mutate: (sb) => { sb.workspaceOrganizationContext = { ...orgA3 }; },
    },
    {
      name: "storage becomes read-only while confirming",
      initialTabs: [liveTab("tA")],
      mutate: (sb) => { sb.workspaceOrganizationContext = { ...orgA1, readOnly: true, status: "degraded", errorCode: "LOCK_TIMEOUT" }; },
    },
  ];

  for (const scenario of cases) {
    const ui = createWorkspaceHarness({
      apiHandler: async (url) => {
        if (url === "/api/tabs") return { ok: true, data: { tabs: structuredClone(scenario.initialTabs), organization: orgA1, complete: true, startupReady: true } };
        throw new Error(`POST must not be called for ${scenario.name}`);
      },
      chooseWorkspaceReplacementHandler: async (_ws, _opts, sb) => {
        scenario.mutate(sb);
        return { replaceOpenTabs: true, autoSaveCurrent: true };
      },
    });
    await ui.refreshTabs();
    const res = await ui.loadWebuiWorkspace("ws-target");
    assert.equal(res, "error", `${scenario.name}: must return error`);
    assert.equal(ui.apiCalls.filter((c) => c.method === "POST").length, 0, `${scenario.name}: must refuse POST`);
    assert.ok(ui.toastsLog.some((t) => t.error), `${scenario.name}: must warn user`);
  }
});

test("loadWebuiWorkspace: valid unchanged confirmation succeeds, serializes only originally confirmed tokens, and preserves legacy mode", async () => {
  const orgA1 = makeOrg({ workspaceId: "ws-a", activationGeneration: 1, revision: 1 });
  const orgB2 = makeOrg({ workspaceId: "ws-b", activationGeneration: 2, revision: 2 });
  const tabA = liveTab("tA", { actionToken: "tok-original-A" });
  const tabB = liveTab("tB", { actionToken: "tok-B" });
  let serverTabs = [tabA];
  let serverOrg = orgA1;

  const ui = createWorkspaceHarness({
    apiHandler: async (url, options) => {
      if (url === "/api/tabs") return { ok: true, data: { tabs: serverTabs, organization: serverOrg, complete: true, startupReady: true } };
      if (url === "/api/workspaces/ws-b/load") {
        assert.equal(options.method, "POST");
        assert.deepEqual(options.body.confirmedTabs, [{ id: "tA", actionToken: "tok-original-A" }]);
        assert.equal(options.body.workspaceId, "ws-a");
        assert.equal(options.body.activationGeneration, 1);
        serverTabs = [tabB];
        serverOrg = orgB2;
        return {
          ok: true,
          data: {
            organization: orgB2,
            closedIds: ["tA"],
            tabs: [tabB],
            activeTabId: "tB",
            groups: [],
            warnings: [],
            savedAutomaticDraft: true,
          },
        };
      }
      throw new Error(`Unexpected api call: ${url}`);
    },
  });

  await ui.refreshTabs();
  const res = await ui.loadWebuiWorkspace("ws-b");
  assert.equal(res, "loaded");
  assert.equal(ui.workspaceOrganizationContext.workspaceId, "ws-b");
  assert.equal(ui.activeTabId, "tB");

  // Unchanged zero-tab confirmation succeeds and serializes empty confirmedTabs [].
  let zeroConfirmedBody = null;
  let zeroTabs = [];
  let zeroOrg = orgA1;
  const uiZeroOk = createWorkspaceHarness({
    apiHandler: async (url, options) => {
      if (url === "/api/tabs") return { ok: true, data: { tabs: zeroTabs, organization: zeroOrg, complete: true, startupReady: true } };
      if (url === "/api/workspaces/ws-b/load") {
        zeroConfirmedBody = structuredClone(options.body);
        zeroTabs = [tabB];
        zeroOrg = orgB2;
        return { ok: true, data: { organization: orgB2, closedIds: [], tabs: [tabB], activeTabId: "tB", groups: [], warnings: [] } };
      }
      throw new Error(`Unexpected api call: ${url}`);
    },
  });
  await uiZeroOk.refreshTabs();
  const zeroRes = await uiZeroOk.loadWebuiWorkspace("ws-b");
  assert.equal(zeroRes, "loaded");
  assert.deepEqual(zeroConfirmedBody.confirmedTabs, []);
  assert.equal(zeroConfirmedBody.workspaceId, "ws-a");
  assert.equal(zeroConfirmedBody.activationGeneration, 1);

  // Legacy mode (no organization): zero-tab load sends no body, non-empty sends legacy decision.
  let legacyServerTabs = [liveTab("leg-1", { organizationTarget: undefined })];
  const uiLegacy = createWorkspaceHarness({
    apiHandler: async (url, options) => {
      if (url === "/api/tabs") return { ok: true, data: { tabs: legacyServerTabs, complete: true, startupReady: true } };
      if (url === "/api/workspaces/legacy-ws/load") {
        assert.deepEqual(options.body, { replaceOpenTabs: true, discardCurrent: true });
        legacyServerTabs = [liveTab("leg-2", { organizationTarget: undefined })];
        return { ok: true, data: { closedIds: ["leg-1"], tabs: legacyServerTabs, activeTabId: "leg-2", groups: [], warnings: [] } };
      }
      throw new Error(`Unexpected legacy api call: ${url}`);
    },
  });
  await uiLegacy.refreshTabs();
  assert.equal(uiLegacy.isWorkspaceOrganizationSupported(), false);
  const legacyRes = await uiLegacy.loadWebuiWorkspace("legacy-ws");
  assert.equal(legacyRes, "loaded");
  assert.equal(uiLegacy.activeTabId, "leg-2");
});

// ===========================================================================
// 2b. saveWebuiWorkspace scope guards across BOTH prompts
// ===========================================================================

test("saveWebuiWorkspace: refuses POST on scope drift during name prompt (A1->B2 and A1->B2->A3) without mutating drafts", async () => {
  const orgA1 = makeOrg({ workspaceId: "ws-a", activationGeneration: 1, revision: 1 });
  const orgB2 = makeOrg({ workspaceId: "ws-b", activationGeneration: 2, revision: 2 });
  const orgA3 = makeOrg({ workspaceId: "ws-a", activationGeneration: 3, revision: 3 });

  for (const [label, nextOrg, nextTabs] of [
    ["A1 -> B2", orgB2, [liveTab("tB")]],
    ["A1 -> B2 -> A3", orgA3, [liveTab("tA3")]],
    ["degraded storage", { ...orgA1, readOnly: true, status: "degraded", errorCode: "EACCES" }, [liveTab("tA")]],
  ]) {
    const ui = createWorkspaceHarness({
      apiHandler: async (url) => {
        if (url === "/api/tabs") return { ok: true, data: { tabs: [liveTab("tA")], organization: orgA1, complete: true, startupReady: true } };
        throw new Error(`POST must not be called when scope drifted (${label})`);
      },
      appPromptTextHandler: async (_opts, sb) => {
        sb.workspaceOrganizationContext = { ...nextOrg };
        sb.tabs = nextTabs;
        sb.activeTabId = nextTabs[0]?.id || null;
        return "Alpha Name";
      },
    });
    await ui.refreshTabs();
    await ui.saveWebuiWorkspace();
    assert.equal(ui.apiCalls.filter((c) => c.method === "POST").length, 0, `${label}: name prompt drift must refuse POST`);
    assert.ok(ui.toastsLog.some((t) => t.error), `${label}: must warn user on name prompt drift`);
    assert.equal(ui.elements.workspaceSaveButton.disabled, false);
  }
});

test("saveWebuiWorkspace: refuses overwrite POST on scope drift during overwrite confirmation (A1->B2 and A1->B2->A3)", async () => {
  const orgA1 = makeOrg({ workspaceId: "ws-a", activationGeneration: 1, revision: 1 });
  const orgB2 = makeOrg({ workspaceId: "ws-b", activationGeneration: 2, revision: 2 });
  const orgA3 = makeOrg({ workspaceId: "ws-a", activationGeneration: 3, revision: 3 });

  for (const [label, nextOrg, nextTabs] of [
    ["A1 -> B2", orgB2, [liveTab("tB")]],
    ["A1 -> B2 -> A3", orgA3, [liveTab("tA3")]],
    ["degraded storage", { ...orgA1, readOnly: true, status: "degraded", errorCode: "LOCK_TIMEOUT" }, [liveTab("tA")]],
  ]) {
    let postCount = 0;
    const ui = createWorkspaceHarness({
      apiHandler: async (url, options) => {
        if (url === "/api/tabs") return { ok: true, data: { tabs: [liveTab("tA")], organization: orgA1, complete: true, startupReady: true } };
        if (url === "/api/workspaces" && options.method === "POST") {
          postCount += 1;
          if (postCount === 1) {
            const err = new Error("Workspace already exists");
            err.statusCode = 409;
            err.data = { ok: false, code: "WORKSPACE_NAME_EXISTS", error: err.message };
            throw err;
          }
          throw new Error(`Second overwrite POST must not fire on drift (${label})`);
        }
        throw new Error(`Unexpected api call: ${url}`);
      },
      appPromptTextHandler: async () => "Alpha Name",
      appConfirmHandler: async (_opts, sb) => {
        sb.workspaceOrganizationContext = { ...nextOrg };
        sb.tabs = nextTabs;
        sb.activeTabId = nextTabs[0]?.id || null;
        return true;
      },
    });

    await ui.refreshTabs();
    await ui.saveWebuiWorkspace();
    assert.equal(postCount, 1, `${label}: must not send overwrite POST after workspace scope changed`);
    assert.ok(ui.toastsLog.some((t) => t.error && /overwritten|read-only/i.test(t.msg)), `${label}: must warn user that nothing was overwritten`);
  }
});

test("saveWebuiWorkspace: unchanged normal save, duplicate overwrite, and legacy mode succeed cleanly", async () => {
  const orgA1 = makeOrg({ workspaceId: "ws-a", activationGeneration: 1, revision: 1 });
  const tabA = liveTab("tA");
  let postBodies = [];
  const ui = createWorkspaceHarness({
    apiHandler: async (url, options) => {
      if (url === "/api/tabs") return { ok: true, data: { tabs: [tabA], organization: orgA1, complete: true, startupReady: true } };
      if (url === "/api/workspaces" && options.method === "POST") {
        postBodies.push(structuredClone(options.body));
        if (!options.body.overwrite) {
          const err = new Error("Workspace already exists");
          err.statusCode = 409;
          err.data = { ok: false, code: "WORKSPACE_NAME_EXISTS", error: err.message };
          throw err;
        }
        return {
          ok: true,
          data: {
            workspace: { id: "ws-named-alpha", name: "Alpha", revisionId: "rev-2", tabCount: 1 },
            workspaces: [{ id: "ws-named-alpha", name: "Alpha", revisionId: "rev-2", tabCount: 1 }],
            organization: { ...orgA1, sourceNamedWorkspaceId: "ws-named-alpha", sourceNamedRevisionId: "rev-2" },
          },
        };
      }
      throw new Error(`Unexpected api call: ${url}`);
    },
    appPromptTextHandler: async () => "Alpha",
    appConfirmHandler: async () => true,
  });

  await ui.refreshTabs();
  await ui.saveWebuiWorkspace();
  assert.equal(postBodies.length, 2);
  assert.equal(postBodies[0].name, "Alpha");
  assert.equal(postBodies[0].workspaceId, "ws-a");
  assert.equal(postBodies[0].activationGeneration, 1);
  assert.equal(postBodies[0].activeTabId, "tA");
  assert.equal(postBodies[1].overwrite, true);
  assert.equal(postBodies[1].workspaceId, "ws-a");
  assert.equal(postBodies[1].activationGeneration, 1);
  assert.equal(postBodies[1].activeTabId, "tA");
  assert.equal(ui.workspaceOrganizationContext.sourceNamedRevisionId, "rev-2");

  // Legacy mode save + overwrite without organization.
  const legacyPosts = [];
  const uiLegacy = createWorkspaceHarness({
    apiHandler: async (url, options) => {
      if (url === "/api/tabs") return { ok: true, data: { tabs: [liveTab("leg-1", { organizationTarget: undefined })], complete: true, startupReady: true } };
      if (url === "/api/workspaces" && options.method === "POST") {
        legacyPosts.push(structuredClone(options.body));
        return { ok: true, data: { workspace: { id: "leg-ws", name: "Legacy WS", tabCount: 1 }, workspaces: [{ id: "leg-ws", name: "Legacy WS", tabCount: 1 }] } };
      }
      throw new Error(`Unexpected legacy api call: ${url}`);
    },
    appPromptTextHandler: async () => "Legacy WS",
  });
  await uiLegacy.refreshTabs();
  await uiLegacy.saveWebuiWorkspace();
  assert.equal(legacyPosts.length, 1);
  assert.deepEqual(legacyPosts[0], { name: "Legacy WS", groups: [], activeTabId: "leg-1" });
});
