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
      get length() { return map.size; },
      key(index) { return [...map.keys()][index] ?? null; },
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

test("workspaceLayout: missing or non-array groups does not throw, distinguishes missing from authoritative [], and retains activeTabId", async () => {
  const orgA1 = makeOrg({ workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 1, revision: 1 });
  const orgB2 = makeOrg({ workspaceId: "ws-b", initialWorkspaceId: "ws-a", activationGeneration: 2, revision: 2 });
  const orgC3 = makeOrg({ workspaceId: "ws-c", initialWorkspaceId: "ws-a", activationGeneration: 3, revision: 3 });

  // 1. Initial adoption with omitted groups and non-array groups must not throw,
  // must retain workspaceLayout.activeTabId, and must NOT clear existing local groups.
  for (const [label, layoutGroupsProp] of [
    ["omitted groups", {}],
    ["null groups", { groups: null }],
    ["non-array groups", { groups: "invalid" }],
  ]) {
    const mem = memoryStorage({
      "pi-webui-terminal-custom-groups-v1": JSON.stringify({
        version: 1,
        groups: [{ id: "local-g1", title: "Local Group", tabIds: ["a1", "a2"] }],
      }),
    });
    const ui = createWorkspaceHarness({
      mem,
      apiHandler: async () => ({
        ok: true,
        data: {
          tabs: [liveTab("a1"), liveTab("a2")],
          organization: orgA1,
          workspaceLayout: {
            workspaceId: "ws-a",
            activationGeneration: 1,
            ...layoutGroupsProp,
            idMap: {},
            activeTabId: "a2",
          },
          complete: true,
          startupReady: true,
        },
      }),
    });
    ui.restoreTerminalCustomGroups();
    await ui.refreshTabs({ selectStored: true });
    assert.equal(ui.activeTabId, "a2", `${label}: initial adoption must retain workspaceLayout.activeTabId`);
    assert.deepEqual(
      groupSnapshot(ui),
      [{ title: "Local Group", tabIds: ["a1", "a2"] }],
      `${label}: missing/non-array groups must not erase existing local groups`,
    );
    assert.equal(
      ui.hasHandledWorkspaceGroupActivation(orgA1),
      false,
      `${label}: missing/non-array groups must not mark workspace group activation handled`,
    );
  }

  // 2. Missed-event switch with missing/non-array groups must not throw and must
  // still apply activeTabId, whereas authoritative groups: [] clears prior groups
  // and marks group activation handled while retaining activeTabId.
  let switchPayload = {
    tabs: [liveTab("a1"), liveTab("a2")],
    organization: orgA1,
    workspaceLayout: {
      workspaceId: "ws-a",
      activationGeneration: 1,
      groups: [{ title: "Alpha Group", tabIds: ["a1", "a2"] }],
      idMap: {},
      activeTabId: "a1",
    },
    complete: true,
    startupReady: true,
  };
  const uiSwitch = createWorkspaceHarness({
    apiHandler: async () => ({ ok: true, data: structuredClone(switchPayload) }),
  });
  await uiSwitch.refreshTabs({ selectStored: true });
  assert.deepEqual(groupSnapshot(uiSwitch), [{ title: "Alpha Group", tabIds: ["a1", "a2"] }]);

  switchPayload = {
    tabs: [liveTab("b1"), liveTab("b2")],
    organization: orgB2,
    workspaceLayout: {
      workspaceId: "ws-b",
      activationGeneration: 2,
      groups: null,
      idMap: {},
      activeTabId: "b2",
    },
    complete: true,
    startupReady: true,
  };
  await uiSwitch.refreshTabs();
  assert.equal(uiSwitch.activeTabId, "b2", "switch with missing/null groups must still apply activeTabId");
  assert.equal(uiSwitch.hasHandledWorkspaceGroupActivation(orgB2), false, "missing/null groups on switch must not mark group activation handled");

  // Authoritative groups: [] on switch to C3 clears groups and marks activation handled.
  uiSwitch.createTerminalCustomGroup(["b1", "b2"]);
  switchPayload = {
    tabs: [liveTab("c1"), liveTab("c2")],
    organization: orgC3,
    workspaceLayout: {
      workspaceId: "ws-c",
      activationGeneration: 3,
      groups: [],
      idMap: {},
      activeTabId: "c2",
    },
    complete: true,
    startupReady: true,
  };
  await uiSwitch.refreshTabs();
  assert.equal(uiSwitch.activeTabId, "c2", "authoritative [] switch must retain activeTabId");
  assert.deepEqual(groupSnapshot(uiSwitch), [], "authoritative [] switch must install empty groups");
  assert.equal(uiSwitch.hasHandledWorkspaceGroupActivation(orgC3), true, "authoritative [] switch must mark group activation handled");

  // 3. Initial adoption of authoritative [] (activationGeneration > 1) vs untouched initial default [].
  const memAuth = memoryStorage({
    "pi-webui-terminal-custom-groups-v1": JSON.stringify({
      version: 1,
      groups: [{ id: "stale-g", title: "Stale Generic", tabIds: ["b1", "b2"] }],
    }),
  });
  const uiAuthEmpty = createWorkspaceHarness({
    mem: memAuth,
    apiHandler: async () => ({
      ok: true,
      data: {
        tabs: [liveTab("b1"), liveTab("b2")],
        organization: orgB2,
        workspaceLayout: {
          workspaceId: "ws-b",
          activationGeneration: 2,
          groups: [],
          idMap: {},
          activeTabId: "b2",
        },
        complete: true,
        startupReady: true,
      },
    }),
  });
  uiAuthEmpty.restoreTerminalCustomGroups();
  await uiAuthEmpty.refreshTabs({ selectStored: true });
  assert.equal(uiAuthEmpty.activeTabId, "b2", "initial adoption of authoritative [] must retain activeTabId");
  assert.deepEqual(groupSnapshot(uiAuthEmpty), [], "initial adoption of authoritative [] must clear stale generic groups");
  assert.equal(uiAuthEmpty.hasHandledWorkspaceGroupActivation(orgB2), true);

  const memUntouched = memoryStorage({
    "pi-webui-terminal-custom-groups-v1": JSON.stringify({
      version: 1,
      groups: [{ id: "generic-g", title: "Generic Initial", tabIds: ["a1", "a2"] }],
    }),
  });
  const uiUntouched = createWorkspaceHarness({
    mem: memUntouched,
    apiHandler: async () => ({
      ok: true,
      data: {
        tabs: [liveTab("a1"), liveTab("a2")],
        organization: orgA1,
        workspaceLayout: {
          workspaceId: "ws-a",
          activationGeneration: 1,
          groups: [],
          idMap: {},
          activeTabId: "a2",
        },
        complete: true,
        startupReady: true,
      },
    }),
  });
  uiUntouched.restoreTerminalCustomGroups();
  await uiUntouched.refreshTabs({ selectStored: true });
  assert.equal(uiUntouched.activeTabId, "a2", "untouched initial default [] must still retain activeTabId");
  assert.deepEqual(groupSnapshot(uiUntouched), [{ title: "Generic Initial", tabIds: ["a1", "a2"] }], "untouched initial default [] must preserve generic local groups");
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

// ===========================================================================
// 3. Durable customGroups pending journal provenance & isolation
// ===========================================================================

function createDurableJournalHarness({
  mem = memoryStorage(),
  apiHandler,
  now = () => 1000,
} = {}) {
  const ui = createWorkspaceHarness({ mem, apiHandler, now });
  const durableSigs = [
    "function isWorkspaceLayoutCustomGroupsAuthoritative(",
    "function normalizeDurableCustomGroupsProvenance(",
    "function durableCustomGroupsProvenanceKey(",
    "function currentDurableCustomGroupsProvenance(",
    "function durableCustomGroupsProvenanceMatchesCurrent(",
    "function sanitizeDurableCustomGroupsPayload(",
    "function hasPendingDeferredCustomGroupsJournal(",
    "function shouldDeferOrSkipCustomGroupsAutoMigration(",
    "function pruneForeignPendingCustomGroupsState(",
    "function reconcileDeferredPendingCustomGroupsJournal(",
    "function readDurableLayoutCache(",
    "function writeDurableLayoutCache(",
    "function durableLayoutIdList(",
    "function durableLayoutStoredIdList(",
    "function collectDurableTerminalTabsLayout(",
    "function collectDurableUiLayoutField(",
    "function durableUiLayoutSubFields(",
    "function durableUiLayoutValuePresent(",
    "function durableUiLayoutSubfieldValuePresent(",
    "function durableUiLayoutEntryPatch(",
    "function durableUiLayoutPendingMutationRecords(",
    "function writeDurableUiLayoutPendingMutation(",
    "function removeDurableUiLayoutPendingMutation(",
    "function clearAcknowledgedDurableUiLayoutPendingMutations(",
    "function restoreDurableUiLayoutPendingJournal(",
    "function applyDurableTerminalTabsLayout(",
    "function applyDurableUiLayoutField(",
    "function durableUiLayoutInteractionActive(",
    "function durableUiLayoutGeneration(",
    "function warnDurableUiLayoutOnce(",
    "function scheduleDurableUiLayoutSave(",
    "function markDurableUiLayoutDirty(",
    "function applyDurableUiLayoutSnapshot(",
    "async function refreshDurableUiLayoutFromServer(",
    "async function flushDurableUiLayoutSave(",
  ];

  const extraState = `
    const UI_LAYOUT_SCHEMA_VERSION = 3;
    const UI_LAYOUT_ENDPOINT = "/api/interface-preferences";
    const UI_LAYOUT_SAVE_DEBOUNCE_MS = 0;
    const UI_LAYOUT_MAX_CONFLICT_RETRIES = 1;
    const UI_LAYOUT_FIELDS = ["sidePanel", "composerActions", "controlVisibility", "footerScopedModelOrder", "terminalTabs", "fileViewerWidth"];
    const UI_LAYOUT_SIDE_PANEL_FIELDS = ["placement", "sectionLayout", "collapsedSectionIds", "hiddenSectionIds", "collapsedPanels", "panelWidths"];
    const UI_LAYOUT_COMPOSER_FIELDS = ["order", "grid"];
    const UI_LAYOUT_TERMINAL_FIELDS = ["layout", "customGroups", "sidebarWidth"];
    const UI_LAYOUT_PENDING_STORAGE_PREFIX = "pi-webui-ui-layout-pending-v4:";
    const UI_LAYOUT_LEGACY_PENDING_STORAGE_PREFIX = "pi-webui-ui-layout-pending-v3:";
    const UI_LAYOUT_PENDING_WRITER_ID = "vm-writer";
    const UI_LAYOUT_ID_MAX_LENGTH = 256;
    const UI_LAYOUT_TITLE_MAX_LENGTH = 160;
    const UI_LAYOUT_LIST_MAX_ITEMS = 128;
    const UI_LAYOUT_GROUP_MAX_COUNT = 32;
    const UI_LAYOUT_CONTROL_CHARACTERS = /[\\u0000-\\u001f\\u007f]/;
    const TERMINAL_TABS_LAYOUT_STORAGE_KEY = "pi-webui-terminal-tabs-layout";
    const TERMINAL_TABS_SIDEBAR_WIDTH_STORAGE_KEY = "pi-webui-terminal-tabs-sidebar-width";
    const FOOTER_SCOPED_MODEL_ORDER_STORAGE_KEY = "pi-webui-footer-scoped-model-order-v1";
    const CONTROL_VISIBILITY_HIDDEN_IDS_STORAGE_KEY = "pi-webui-control-visibility-hidden-ids-v1";
    const TERMINAL_TABS_SIDEBAR_WIDTH_MIN_PX = 180;
    const TERMINAL_TABS_LAYOUTS = new Set(["top", "left"]);
    let durableLayoutPendingMutationSerial = 0;
    let durableLayoutRevision = null;
    const durableLayoutGenerations = new Map();
    const durableLayoutDirtyFields = new Map();
    let durableLayoutSaveTimer = null;
    let durableLayoutSaveInFlight = false;
    let durableLayoutConflictAttempts = 0;
    let durableLayoutWarned = false;
    let durableLayoutReadEpoch = 0;
    let durableLayoutAppliedReadEpoch = 0;
    let durableLayoutWriteFenceReadEpoch = 0;
    let restoringDurableLayoutPendingJournal = false;
    let restoringDurableCustomGroupsActivationKey = "";
    let deferredGenericTerminalCustomGroups = null;
    let deferredAutoMigrateTerminalCustomGroups = false;
    const deferredPendingCustomGroupsJournals = new Map();
    let deferredCustomGroupsReservedGeneration = 0;
    let appliedTerminalLayout = null;
    let appliedTerminalSidebarWidth = null;
    let appliedSidePanelPatches = [];
    let sidePanelSectionPointerDrag = null;
    let sidePanelResizeState = null;
    let composerActionPointerDrag = null;
    let footerScopedModelPointerDrag = null;
    let terminalTabDragId = null;
    let terminalTabsResizeState = null;
    let fileViewerResizeState = null;
    function setTerminalTabsLayout(value) { appliedTerminalLayout = value; }
    function readStoredTerminalTabsSidebarWidth() {
      const raw = Number(localStorage.getItem(TERMINAL_TABS_SIDEBAR_WIDTH_STORAGE_KEY) || "");
      return Number.isFinite(raw) && raw >= TERMINAL_TABS_SIDEBAR_WIDTH_MIN_PX ? raw : null;
    }
    function restoreTerminalTabsSidebarWidthPreference() {
      appliedTerminalSidebarWidth = readStoredTerminalTabsSidebarWidth();
    }
    function collectDurableSidePanelLayout() {
      return { placement: null, sectionLayout: null, collapsedSectionIds: null, hiddenSectionIds: null, collapsedPanels: null, panelWidths: null };
    }
    function collectDurableComposerActionsLayout() { return null; }
    function readStoredControlVisibilityHiddenIds() { return null; }
    function collectDurableFileViewerWidth() { return null; }
    function applyDurableSidePanelLayout(value) { appliedSidePanelPatches.push(value); }
    function applyDurableComposerActionsLayout() {}
    function applyDurableControlVisibility() {}
    function applyDurableFooterScopedModelOrder() {}
    function applyDurableFileViewerWidth() {}
  `;

  ui.startupViewReady = false;
  ui.scheduledSaves = 0;
  const extracted = durableSigs.map((sig) => extractAppFunction(APP_JS_SOURCE, sig));
  vm.runInContext(
    `${extraState}\n\n${extracted.join("\n\n")}\n\n`
      + `scheduleDurableUiLayoutSave = () => { scheduledSaves += 1; };\n`
      + `function finishInitializeCustomGroups() {\n`
      + `  const installedForCurrentActivation = Boolean(workspaceOrganizationContext && lastInstalledWorkspaceLayoutGroupKey && lastInstalledWorkspaceLayoutGroupKey === workspaceActivationKey(workspaceOrganizationContext));\n`
      + `  if (!installedForCurrentActivation) {\n`
      + `    if (deferredGenericTerminalCustomGroups) {\n`
      + `      const pendingGenericGroups = deferredGenericTerminalCustomGroups;\n`
      + `      deferredGenericTerminalCustomGroups = null;\n`
      + `      const customGroupsDirty = durableLayoutDirtyFields.get("terminalTabs")?.subfields?.has("customGroups") === true;\n`
      + `      if (!customGroupsDirty && !isWorkspaceLayoutCustomGroupsAuthoritative()) {\n`
      + `        applyDurableTerminalTabsLayout({ customGroups: pendingGenericGroups });\n`
      + `      } else {\n`
      + `        restoreTerminalCustomGroups();\n`
      + `      }\n`
      + `    } else {\n`
      + `      restoreTerminalCustomGroups();\n`
      + `    }\n`
      + `    if (deferredAutoMigrateTerminalCustomGroups) {\n`
      + `      deferredAutoMigrateTerminalCustomGroups = false;\n`
      + `      const customGroupsDirty = durableLayoutDirtyFields.get("terminalTabs")?.subfields?.has("customGroups") === true;\n`
      + `      if (!customGroupsDirty && !isWorkspaceLayoutCustomGroupsAuthoritative()) {\n`
      + `        const localCustomGroups = collectDurableTerminalTabsLayout()?.customGroups;\n`
      + `        if (durableUiLayoutValuePresent(localCustomGroups)) markDurableUiLayoutDirty("terminalTabs", "customGroups");\n`
      + `      }\n`
      + `    }\n`
      + `  } else {\n`
      + `    deferredGenericTerminalCustomGroups = null;\n`
      + `    deferredAutoMigrateTerminalCustomGroups = false;\n`
      + `  }\n`
      + `  syncTerminalCustomGroupsWithTabs(tabs, { persist: false });\n`
      + `  startupViewReady = true;\n`
      + `}\n`
      + `function journalEntries() {\n`
      + `  return structuredClone(durableUiLayoutPendingMutationRecords());\n`
      + `}\n`
      + `function dirtyTerminalSubfields() {\n`
      + `  return structuredClone([...(durableLayoutDirtyFields.get("terminalTabs")?.subfields || [])]);\n`
      + `}\n`
      + `function getAppliedTerminalLayout() { return appliedTerminalLayout; }\n`
      + `function getAppliedTerminalSidebarWidth() { return appliedTerminalSidebarWidth; }\n`
      + `function getAppliedSidePanelPatches() { return appliedSidePanelPatches; }\n`,
    ui,
  );
  return ui;
}

test("durable customGroups journal: provenance prevents A->B, A1->B2->A3, boot change, and unscoped stale journals from erasing or overwriting foreign layouts while preserving sibling mutations", async () => {
  const orgA1 = makeOrg({ boot: "boot-1", workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 1, revision: 1 });
  const orgB2 = makeOrg({ boot: "boot-1", workspaceId: "ws-b", initialWorkspaceId: "ws-a", activationGeneration: 2, revision: 2 });
  const orgA3 = makeOrg({ boot: "boot-1", workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 3, revision: 3 });
  const orgBoot2 = makeOrg({ boot: "boot-2", workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 1, revision: 1 });
  const actKey = (org) => `${org.boot}\u0000${org.catalogId}\u0000${org.workspaceId}\u0000${org.activationGeneration}`;

  // Scenario 1: Failed group write on A1 + sibling layout write -> switch to B2 (with saved group) -> keep PUT blocked -> reload on B2.
  const mem1 = memoryStorage();
  let allowPuts = false;
  let serverPrefs = { version: 3, controlVisibility: { hiddenIds: null }, terminalTabs: { layout: "top", customGroups: null, sidebarWidth: null } };
  let prefsRev = "rev-1";
  const sentPutBodies = [];
  let activeTabsResponse = {
    tabs: [liveTab("a1"), liveTab("a2")],
    organization: orgA1,
    workspaceLayout: { workspaceId: "ws-a", activationGeneration: 1, groups: [], idMap: {}, activeTabId: "a1" },
    complete: true,
    startupReady: true,
  };
  const makeApi = () => async (url, options = {}) => {
    if (url === "/api/tabs") return { ok: true, data: structuredClone(activeTabsResponse) };
    if (url === "/api/interface-preferences" && (options.method || "GET") === "GET") {
      return { ok: true, data: { layoutRevision: prefsRev, layout: structuredClone(serverPrefs) } };
    }
    if (url === "/api/interface-preferences" && options.method === "PUT") {
      if (!allowPuts) throw new Error("blocked");
      sentPutBodies.push(structuredClone(options.body));
      if (options.body.layout?.terminalTabs?.layout !== undefined) serverPrefs.terminalTabs.layout = options.body.layout.terminalTabs.layout;
      if (options.body.layout?.terminalTabs?.customGroups !== undefined) serverPrefs.terminalTabs.customGroups = options.body.layout.terminalTabs.customGroups;
      prefsRev = `rev-${sentPutBodies.length + 1}`;
      return { ok: true, data: { layoutRevision: prefsRev } };
    }
    throw new Error(`Unexpected api call: ${options.method || "GET"} ${url}`);
  };

  // Boot on A1, edit customGroups AND sibling terminalTabs.layout while PUTs are blocked.
  const uiA = createDurableJournalHarness({ mem: mem1, apiHandler: makeApi() });
  uiA.restoreDurableUiLayoutPendingJournal();
  await uiA.refreshDurableUiLayoutFromServer();
  await uiA.refreshTabs({ selectStored: true });
  uiA.finishInitializeCustomGroups();
  uiA.createTerminalCustomGroup(["a1", "a2"]);
  mem1.storage.setItem("pi-webui-terminal-tabs-layout", "left");
  uiA.markDurableUiLayoutDirty("terminalTabs", "layout");
  await uiA.flushDurableUiLayoutSave();

  const pendingOnA = uiA.journalEntries();
  const customJournalA = pendingOnA.find((r) => r.field === "terminalTabs" && r.subfield === "customGroups");
  assert.ok(customJournalA, "failed group edit on A1 must write pending journal");
  assert.deepEqual(customJournalA.provenance, { scope: "workspace", activationKey: actKey(orgA1) });

  // Simulate another tab / passive installation storing B2's activationKey and saved group while A1's journal remains in storage!
  mem1.storage.setItem("pi-webui-terminal-custom-groups-v1", JSON.stringify({
    version: 1,
    groups: [{ id: "b-saved", title: "Beta Saved", tabIds: ["b1", "b2"] }],
    activationKey: actKey(orgB2),
  }));
  activeTabsResponse = {
    tabs: [liveTab("b1"), liveTab("b2")],
    organization: orgB2,
    workspaceLayout: {
      workspaceId: "ws-b",
      activationGeneration: 2,
      groups: [{ title: "Beta Saved", tabIds: ["b1", "b2"] }],
      idMap: {},
      activeTabId: "b1",
    },
    complete: true,
    startupReady: true,
  };

  // Reload on B2 with PUTs still blocked: GET prefs resolves BEFORE GET tabs!
  const uiBReload = createDurableJournalHarness({ mem: mem1, apiHandler: makeApi() });
  uiBReload.restoreDurableUiLayoutPendingJournal();
  assert.deepEqual(uiBReload.dirtyTerminalSubfields(), ["layout"], "pre-tabs restore must defer customGroups while immediately restoring sibling layout");
  assert.equal(uiBReload.getAppliedTerminalLayout(), "left");
  await uiBReload.refreshDurableUiLayoutFromServer();
  await uiBReload.refreshTabs({ selectStored: true });
  uiBReload.finishInitializeCustomGroups();

  assert.deepEqual(groupSnapshot(uiBReload), [{ title: "Beta Saved", tabIds: ["b1", "b2"] }], "B2 saved group must survive reload");
  const storedB = JSON.parse(mem1.storage.getItem("pi-webui-terminal-custom-groups-v1"));
  assert.equal(storedB.activationKey, actKey(orgB2));
  assert.equal(storedB.groups[0].title, "Beta Saved");

  // Unblock PUTs and flush: sibling layout="left" syncs, A1 customGroups is NOT submitted, no keys on wire.
  allowPuts = true;
  await uiBReload.flushDurableUiLayoutSave();
  assert.equal(sentPutBodies.length, 1);
  assert.equal(sentPutBodies[0].layout.terminalTabs.layout, "left");
  assert.equal(Object.hasOwn(sentPutBodies[0].layout.terminalTabs, "customGroups"), false, "A1 customGroups must never be submitted as B2");
  assert.equal(serverPrefs.terminalTabs.customGroups, null);
  assert.equal(uiBReload.journalEntries().length, 0);

  // Scenario 2: Stale journals WITHOUT provenance (v4 and v3), A1->B2->A3, and boot-1->boot-2 must all be rejected.
  for (const [label, targetOrg, targetTabs, targetGroups, seededRecord] of [
    [
      "stale v4 without provenance on B2",
      orgB2,
      [liveTab("b1"), liveTab("b2")],
      [{ title: "Beta Saved", tabIds: ["b1", "b2"] }],
      { key: "pi-webui-ui-layout-pending-v4:old:1:1", value: { version: 4, field: "terminalTabs", subfield: "customGroups", value: { version: 1, groups: [{ id: "g-old", title: "Old A", tabIds: ["a1", "a2"] }] }, updatedAt: 5000 } },
    ],
    [
      "stale v3 without provenance on B2",
      orgB2,
      [liveTab("b1"), liveTab("b2")],
      [{ title: "Beta Saved", tabIds: ["b1", "b2"] }],
      { key: "pi-webui-ui-layout-pending-v3:old:1:1", value: { version: 3, field: "terminalTabs", subfield: "customGroups", value: { version: 1, groups: [{ id: "g-v3", title: "Old v3", tabIds: ["a1", "a2"] }] }, updatedAt: 5000 } },
    ],
    [
      "A1 -> B2 -> A3 same workspaceId older activationGeneration",
      orgA3,
      [liveTab("a3_1"), liveTab("a3_2")],
      [{ title: "Alpha Return", tabIds: ["a3_1", "a3_2"] }],
      { key: "pi-webui-ui-layout-pending-v4:a1:1:1", value: { version: 4, field: "terminalTabs", subfield: "customGroups", value: { version: 1, groups: [{ id: "g-a1", title: "Stale A1", tabIds: ["a1", "a2"] }] }, provenance: { scope: "workspace", activationKey: actKey(orgA1) }, updatedAt: 5000 } },
    ],
    [
      "boot-1 -> boot-2 restart",
      orgBoot2,
      [liveTab("r1"), liveTab("r2")],
      [{ title: "Boot2 Group", tabIds: ["r1", "r2"] }],
      { key: "pi-webui-ui-layout-pending-v4:b1:1:1", value: { version: 4, field: "terminalTabs", subfield: "customGroups", value: { version: 1, groups: [{ id: "g-b1", title: "Stale Boot1", tabIds: ["a1", "a2"] }] }, provenance: { scope: "workspace", activationKey: actKey(orgA1) }, updatedAt: 5000 } },
    ],
  ]) {
    const memCase = memoryStorage({
      "pi-webui-terminal-custom-groups-v1": JSON.stringify({
        version: 1,
        groups: targetGroups.map((g, i) => ({ id: `tgt-${i}`, ...g })),
        activationKey: actKey(targetOrg),
      }),
      [seededRecord.key]: JSON.stringify(seededRecord.value),
      "pi-webui-ui-layout-pending-v4:sib:1:2": JSON.stringify({
        version: 4,
        field: "terminalTabs",
        subfield: "sidebarWidth",
        value: 260,
        updatedAt: 5001,
      }),
    });
    const puts = [];
    const uiCase = createDurableJournalHarness({
      mem: memCase,
      apiHandler: async (url, options = {}) => {
        if (url === "/api/tabs") {
          return {
            ok: true,
            data: {
              tabs: targetTabs,
              organization: targetOrg,
              workspaceLayout: {
                workspaceId: targetOrg.workspaceId,
                activationGeneration: targetOrg.activationGeneration,
                groups: targetGroups,
                idMap: {},
                activeTabId: targetTabs[0].id,
              },
              complete: true,
              startupReady: true,
            },
          };
        }
        if (url === "/api/interface-preferences" && (options.method || "GET") === "GET") {
          return { ok: true, data: { layoutRevision: "rev-case", layout: { version: 3, controlVisibility: { hiddenIds: null }, terminalTabs: { layout: "top", customGroups: null, sidebarWidth: 220 } } } };
        }
        if (url === "/api/interface-preferences" && options.method === "PUT") {
          puts.push(structuredClone(options.body));
          return { ok: true, data: { layoutRevision: "rev-case-2" } };
        }
        throw new Error(`Unexpected api call: ${url}`);
      },
    });
    uiCase.restoreDurableUiLayoutPendingJournal();
    await uiCase.refreshDurableUiLayoutFromServer();
    await uiCase.refreshTabs({ selectStored: true });
    uiCase.finishInitializeCustomGroups();
    assert.deepEqual(groupSnapshot(uiCase), targetGroups, `${label}: target workspace group must stay intact`);
    await uiCase.flushDurableUiLayoutSave();
    assert.equal(puts.length, 1, `${label}: sibling sidebarWidth must still sync`);
    assert.equal(puts[0].layout.terminalTabs.sidebarWidth, 260);
    assert.equal(Object.hasOwn(puts[0].layout.terminalTabs, "customGroups"), false, `${label}: stale customGroups must not be submitted`);
    assert.equal(uiCase.journalEntries().length, 0, `${label}: stale customGroups journal must be cleaned up`);
  }
});

test("durable customGroups journal: protects same-context reload retry (both GET orders), sibling adoption, wire privacy, and legacy mode", async () => {
  const orgB2 = makeOrg({ boot: "boot-1", workspaceId: "ws-b", initialWorkspaceId: "ws-a", activationGeneration: 2, revision: 2 });
  const actB2 = `${orgB2.boot}\u0000${orgB2.catalogId}\u0000${orgB2.workspaceId}\u0000${orgB2.activationGeneration}`;

  // Test BOTH startup GET orderings for legitimate same-context retry on B2:
  // Order 1: GET /api/interface-preferences resolves BEFORE GET /api/tabs.
  // Order 2: GET /api/tabs resolves BEFORE GET /api/interface-preferences (also verifies non-dirty sibling layout is adopted!).
  for (const prefsFirst of [true, false]) {
    const mem = memoryStorage({
      "pi-webui-terminal-custom-groups-v1": JSON.stringify({
        version: 1,
        groups: [{ id: "g-b-edited", title: "Beta Pending Edit", tabIds: ["b1", "b2"] }],
        activationKey: actB2,
      }),
      "pi-webui-ui-layout-pending-v4:b2:1:1": JSON.stringify({
        version: 4,
        field: "terminalTabs",
        subfield: "customGroups",
        value: { version: 1, groups: [{ id: "g-b-edited", title: "Beta Pending Edit", tabIds: ["b1", "b2"] }] },
        provenance: { scope: "workspace", activationKey: actB2 },
        updatedAt: 2000,
      }),
    });
    const puts = [];
    const ui = createDurableJournalHarness({
      mem,
      apiHandler: async (url, options = {}) => {
        if (url === "/api/tabs") {
          return {
            ok: true,
            data: {
              tabs: [liveTab("b1"), liveTab("b2")],
              organization: orgB2,
              workspaceLayout: {
                workspaceId: "ws-b",
                activationGeneration: 2,
                groups: [{ title: "Older Workspace B", tabIds: ["b1", "b2"] }],
                idMap: {},
                activeTabId: "b1",
              },
              complete: true,
              startupReady: true,
            },
          };
        }
        if (url === "/api/interface-preferences" && (options.method || "GET") === "GET") {
          return {
            ok: true,
            data: {
              layoutRevision: "rev-1",
              layout: {
                version: 3,
                controlVisibility: { hiddenIds: null },
                terminalTabs: {
                  layout: "left",
                  customGroups: { version: 1, groups: [{ id: "stale-srv", title: "Stale Server", tabIds: ["b1", "b2"] }] },
                  sidebarWidth: 240,
                },
              },
            },
          };
        }
        if (url === "/api/interface-preferences" && options.method === "PUT") {
          puts.push(structuredClone(options.body));
          return { ok: true, data: { layoutRevision: "rev-2" } };
        }
        throw new Error(`Unexpected api call: ${url}`);
      },
    });

    ui.restoreDurableUiLayoutPendingJournal();
    if (prefsFirst) {
      await ui.refreshDurableUiLayoutFromServer();
      await ui.refreshTabs({ selectStored: true });
    } else {
      // Simulate startup GET /api/interface-preferences capturing generations BEFORE GET /api/tabs resolves.
      const startupPrefsPromise = ui.refreshDurableUiLayoutFromServer();
      await ui.refreshTabs({ selectStored: true });
      await startupPrefsPromise;
    }
    ui.finishInitializeCustomGroups();

    assert.deepEqual(groupSnapshot(ui), [{ title: "Beta Pending Edit", tabIds: ["b1", "b2"] }], `prefsFirst=${prefsFirst}: same-context pending edit must survive reload and stale server GET`);
    assert.equal(ui.getAppliedTerminalLayout(), "left", `prefsFirst=${prefsFirst}: non-dirty sibling layout must still be adopted from server`);
    assert.equal(ui.getAppliedTerminalSidebarWidth(), 240, `prefsFirst=${prefsFirst}: non-dirty sibling sidebarWidth must still be adopted from server`);
    await ui.flushDurableUiLayoutSave();
    assert.equal(puts.length, 1, `prefsFirst=${prefsFirst}: same-context pending edit must flush to server`);
    assert.deepEqual(puts[0].layout.terminalTabs.customGroups, {
      version: 1,
      groups: [{ id: "g-b-edited", title: "Beta Pending Edit", tabIds: ["b1", "b2"] }],
    });
    assert.equal(JSON.stringify(puts[0]).includes("activationKey"), false, "activationKey must stay off the wire");
    assert.equal(JSON.stringify(puts[0]).includes("provenance"), false, "provenance must stay off the wire");
    assert.equal(ui.journalEntries().length, 0, "acknowledged same-context journal must be cleared");
  }

  // Legacy mode (no organization): legacy and unscoped journals replay and sync,
  // while foreign workspace-scoped journals are discarded and never leak into legacy mode.
  const memLegacy = memoryStorage({
    "pi-webui-ui-layout-pending-v4:leg:1:1": JSON.stringify({
      version: 4,
      field: "terminalTabs",
      subfield: "customGroups",
      value: { version: 1, groups: [{ id: "g-leg", title: "Legacy Group", tabIds: ["l1", "l2"] }] },
      updatedAt: 1000,
    }),
    "pi-webui-ui-layout-pending-v4:scoped:1:2": JSON.stringify({
      version: 4,
      field: "terminalTabs",
      subfield: "customGroups",
      value: { version: 1, groups: [{ id: "g-ws", title: "Scoped Foreign", tabIds: ["l1", "l2"] }] },
      provenance: { scope: "workspace", activationKey: actB2 },
      updatedAt: 9999,
    }),
  });
  const legacyPuts = [];
  const uiLegacy = createDurableJournalHarness({
    mem: memLegacy,
    apiHandler: async (url, options = {}) => {
      if (url === "/api/tabs") {
        return { ok: true, data: { tabs: [liveTab("l1", { organizationTarget: undefined }), liveTab("l2", { organizationTarget: undefined })], complete: true, startupReady: true } };
      }
      if (url === "/api/interface-preferences" && (options.method || "GET") === "GET") {
        return { ok: true, data: { layoutRevision: "rev-leg-1", layout: { version: 3, controlVisibility: { hiddenIds: null }, terminalTabs: { layout: "top", customGroups: { version: 1, groups: [] }, sidebarWidth: null } } } };
      }
      if (url === "/api/interface-preferences" && options.method === "PUT") {
        legacyPuts.push(structuredClone(options.body));
        return { ok: true, data: { layoutRevision: "rev-leg-2" } };
      }
      throw new Error(`Unexpected legacy api call: ${url}`);
    },
  });
  uiLegacy.restoreDurableUiLayoutPendingJournal();
  await uiLegacy.refreshDurableUiLayoutFromServer();
  await uiLegacy.refreshTabs({ selectStored: true });
  uiLegacy.finishInitializeCustomGroups();
  assert.deepEqual(groupSnapshot(uiLegacy), [{ title: "Legacy Group", tabIds: ["l1", "l2"] }], "legacy mode must replay unscoped/legacy pending customGroups and ignore scoped workspace journals");
  await uiLegacy.flushDurableUiLayoutSave();
  assert.equal(legacyPuts.length, 1);
  assert.deepEqual(legacyPuts[0].layout.terminalTabs.customGroups, {
    version: 1,
    groups: [{ id: "g-leg", title: "Legacy Group", tabIds: ["l1", "l2"] }],
  });
  assert.equal(JSON.stringify(legacyPuts[0]).includes("activationKey"), false);
  assert.equal(JSON.stringify(legacyPuts[0]).includes("provenance"), false);
  assert.equal(uiLegacy.journalEntries().length, 0);
});
