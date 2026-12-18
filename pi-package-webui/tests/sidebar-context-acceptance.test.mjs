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
import {
  createSessionOrganizationSync,
  normalizeOrganizationTarget,
  stripWireTarget,
} from "../public/session-organization-sync.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_JS_SOURCE = fs.readFileSync(path.join(__dirname, "..", "public", "app.js"), "utf8");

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
    workspaceId: "ws-init",
    initialWorkspaceId: "ws-init",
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

function blankTab(id, token, extra = {}) {
  return {
    id,
    title: extra.title || `Blank ${id}`,
    cwd: extra.cwd || "/proj",
    createdAt: extra.createdAt || `2026-01-01T00:00:00.000Z-${id}`,
    hasSavedSession: false,
    actionToken: extra.actionToken || `tok-${id}`,
    activity: extra.activity || { isWorking: false },
    organizationTarget: {
      kind: "transient",
      token,
      boot: extra.boot || "boot-1",
      tabId: id,
      createdAt: 1,
      generation: 1,
    },
    ...extra,
  };
}

function savedTab(id, filePath, sessionId, extra = {}) {
  return {
    id,
    title: extra.title || `Saved ${id}`,
    cwd: extra.cwd || "/proj",
    createdAt: extra.createdAt || `2026-01-01T00:00:00.000Z-${id}`,
    sessionId,
    sessionFile: filePath,
    hasSavedSession: true,
    actionToken: extra.actionToken || `tok-${id}`,
    activity: extra.activity || { isWorking: false },
    organizationTarget: {
      kind: "saved",
      path: filePath,
      sessionId,
    },
    ...extra,
  };
}

async function flushMicrotasks(rounds = 12) {
  for (let i = 0; i < rounds; i += 1) await Promise.resolve();
}

function createFullIngressHarness({
  mem = memoryStorage(),
  apiHandler = async () => ({ ok: true, data: {} }),
  fetchHandler = null,
  nativeCommandApiHandler = null,
  appPromptTextHandler = async () => "Saved WS",
  appConfirmHandler = async () => true,
  chooseWorkspaceReplacementHandler = async () => ({ replaceOpenTabs: true }),
  now = () => 1000,
} = {}) {
  const promptInput = { value: "" };
  const backendBadge = { hidden: true, textContent: "" };
  const retryButton = { disabled: false, textContent: "Retry connection" };
  const nativeCommandActions = {
    children: [],
    replaceChildren(...items) { this.children = items; },
  };
  const nativeCommandSearch = { value: "" };
  const elements = {
    promptInput,
    workspaceSaveButton: { disabled: false },
    workspaceLoadDialog: { open: false },
    retryServerConnectionButton: retryButton,
    nativeCommandActions,
    nativeCommandSearch,
    composer: { append() {} },
  };

  const workspaceDraftStore = createWorkspaceDraftStore({ storage: () => mem.storage, now });
  const draftConversations = createDraftConversations({ storage: () => mem.storage, now });
  const composerStore = createSessionComposerStore();

  const fnSigs = [
    "function getWorkspaceOrganizationContext(",
    "function isWorkspaceOrganizationSupported(",
    "function isWorkspaceOrganizationDegraded(",
    "function browserRetiredBootSets(",
    "function isBrowserBootRetired(",
    "function retireBrowserBoot(",
    "function recordBrowserOnlineObservation(",
    "function recordAcceptedSidebarContext(",
    "function captureBrowserContextRequestToken(",
    "function evaluateIncomingBrowserOrganizationContext(",
    "function evaluateIncomingBrowserBoot(",
    "function isStaleBrowserHealthFailure(",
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
    "function markWorkspaceGroupActivationHandled(",
    "function hasHandledWorkspaceGroupActivation(",
    "function resolveApplicableWorkspaceLayout(",
    "function resolveWorkspaceLayoutActiveTabId(",
    "function applyWorkspaceLayoutFromTabsSnapshot(",
    "function rememberLegacyHydratedComposerDraft(",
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
    "async function refreshSavedWorkspaces(",
    "function installLoadedWorkspaceGroups(",
    "function workspaceRestoreSummary(",
    "async function hydrateLoadedWorkspaceActiveTab(",
    "function extractApiErrorCode(",
    "function isWorkspaceContextConflictCode(",
    "function captureWorkspaceScopeGuard(",
    "function workspaceScopeGuardConflict(",
    "function workspaceTabIdentitySignature(",
    "function captureWorkspaceLoadConfirmation(",
    "function workspaceLoadConfirmationConflict(",
    "function workspaceLoadConflictMessage(",
    "async function saveWebuiWorkspace(",
    "async function handleWorkspaceSwitchTabClosingEvent(",
    "async function handleWorkspaceLoadedEvent(",
    "function handleWorkspaceSavedEvent(",
    "function handleWorkspaceDeletedEvent(",
    "async function loadWebuiWorkspace(",
    "async function deleteWebuiWorkspace(",
    "async function retryServerConnection(",
    "async function refreshWebuiVersion(",
    "function syncResponseTabs(",
    "function sameOrganizationContextScope(",
    "function isSidebarOrganizationShared(",
    "function isSidebarOrganizationReadOnly(",
    "function handleSessionOrganizationChangedEvent(",
    "function handleSidebarOrganizationStreamGreeting(",
    "function adoptOrganizationContextUpdate(",
    "async function resumeSavedSession(",
    "async function refreshTabs(",
    "async function openNativeResumeSelector(",
    "function noteServerBootIdentity(",
    "async function waitForServerRestart(",
    "function handleSessionStreamError(",
  ];

  const fnSources = fnSigs.map((sig) => extractAppFunction(APP_JS_SOURCE, sig));

  let fakeNow = 1000;
  let activeTabGen = 1;
  const nativeButtons = [];
  let nativeSelectorOnSelect = null;
  let nativeDialogOpen = false;
  let nativeCommandError = "";

  const sandbox = {
    console,
    Map,
    Set,
    WeakSet,
    WeakMap,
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
    URLSearchParams,
    AbortController,
    setTimeout,
    clearTimeout,
    encodeURIComponent,
    structuredClone,
    performance: { now: () => fakeNow },
    document: {
      documentElement: { dataset: { agentBackend: "pi" } },
      querySelector: (sel) => (sel === "#agentBackendBadge" ? backendBadge : null),
    },
    localStorage: mem.storage,
    browserStorage: mem.storage,
    elements,
    backendBadge,
    workspaceDraftStore,
    draftConversations,
    composerStore,
    AUTOMATIC_WORKSPACE_SLOT_ID,
    WORKSPACE_DRAFT_STORAGE_KEY,
    HEALTH_PROBE_TIMEOUT_MS: 5000,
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
    normalizeOrganizationTarget,
    stripWireTarget,
    tabs: [],
    activeTabId: null,
    draftNavigationRevision: 0,
    openingSession: null,
    startupViewReady: true,
    terminalCustomGroups: new Map(),
    terminalCustomGroupSerial: 1,
    savedWorkspaces: [],
    automaticWorkspaceDraft: null,
    savedWorkspacesLoaded: false,
    savedWorkspacesLoading: false,
    savedWorkspacesError: "",
    savedWorkspacesRefreshPromise: null,
    savedWorkspacesRequestSerial: 0,
    savedWorkspacesRefreshContextSeq: 0,
    workspaceOrganizationContext: null,
    retiredWorkspaceOrganizationBoots: new Set(),
    highestSidebarActivationByCatalog: new Map(),
    workspaceOrganizationListeners: new Set(),
    sharedWorkspacePresenceProvider: null,
    reportedDegradedWorkspaceKey: "",
    workspaceSaveRequestSerial: 0,
    workspaceLoadRequestSerial: 0,
    workspaceDeleteRequestSerial: 0,
    nativeResumeRequestSerial: 0,
    retryServerConnectionSerial: 0,
    webuiVersionRefreshBootSeq: 0,
    webuiVersionRefreshInflight: null,
    webuiVersionLastFetchedAt: 0,
    webuiVersion: "",
    piVersion: "",
    agentBackend: "pi",
    webuiDevServer: false,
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
    retiredServerBootIdentities: new Set(),
    browserBootObservationSeq: 0,
    browserContextObservationSeq: 0,
    browserOnlineObservationSeq: 0,
    serverRestartInProgress: false,
    backendOffline: false,
    sessionStreamState: "open",
    activeStartupTabsRequest: null,
    initializeTabsInProgressCount: 0,
    observedExternalBootDuringStartup: false,
    pendingExternalBootReconcile: false,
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
    provisionalTranscripts: new WeakSet(),
    provisionalTranscriptDigests: new WeakMap(),
    cachedMessages: [],
    themeCustomizerState: null,
    driftCalls: [],
    eventsLog: [],
    toastsLog: [],
    switchTabCalls: [],
    syncTabMetadataCalls: 0,
    initializeTabsCalls: 0,
    undoInvalidations: 0,
    sessionEventsClosed: 0,
    recoveryScheduled: 0,
    groupsInstalledCount: 0,
    serverActionResets: [],
    reconcileBootCalls: 0,
    nativeButtons,
    getNativeDialogOpen: () => nativeDialogOpen,
    getNativeCommandError: () => nativeCommandError,
    selectNativeItem: (item) => nativeSelectorOnSelect?.(item),
    advanceNow: (ms) => { fakeNow += ms; },
    api: apiHandler,
    fetch: fetchHandler || (async () => ({ ok: true, json: async () => ({}) })),
    nativeCommandApi: nativeCommandApiHandler || apiHandler,
    delay: async () => {},
    createBoundedFetchSignal: () => ({
      signal: new AbortController().signal,
      didTimeout: () => false,
      timeoutMs: 5000,
      timeoutError: () => new Error("timeout"),
      cleanup: () => {},
    }),
    readJsonBodyWithDeadline: async (resp) => resp.json(),
    sessionOrganizationSync: createSessionOrganizationSync({
      api: async () => ({ ok: true, data: { ...makeOrg(), unchanged: true } }),
      storage: null,
      onContextDrift: (info) => sandbox.driftCalls.push(info),
    }),
    handleSessionOrganizationContextDrift: (info) => { sandbox.driftCalls.push(info); },
    setBackendOffline: (offline) => {
      sandbox.backendOffline = !!offline;
      if (!sandbox.backendOffline) sandbox.recordBrowserOnlineObservation();
    },
    setWebuiVersion: (v) => { sandbox.webuiVersion = String(v || "").trim(); },
    setPiVersion: (v) => { sandbox.piVersion = String(v || "").trim(); },
    setWebuiDevServer: (v) => { sandbox.webuiDevServer = !!v; },
    isWebuiDevMetadata: (d) => d?.webuiDev === true,
    scheduleFocusedShellRender: () => {},
    resetServerActionControls: () => { sandbox.serverActionResets.push(sandbox.serverBootIdentity); },
    setServerActionStatus: () => {},
    setServerRestartOverlay: () => {},
    reconcileAfterExternalBootChange: () => { sandbox.reconcileBootCalls += 1; },
    initializeTabs: async () => { sandbox.initializeTabsCalls += 1; return sandbox.tabs; },
    sessionEvents: { close: () => { sandbox.sessionEventsClosed += 1; } },
    streamOutputController: { flush: () => {}, cancel: () => {} },
    flushNormalStreamRenders: () => {},
    fallbackStreamDerivedOutput: () => {},
    compactOutputActive: () => false,
    compactLiveScheduler: { flushNow: () => {} },
    clearRunIndicatorActivity: () => {},
    scheduleWorkspaceSwitchSnapshotRecovery: () => { sandbox.recoveryScheduled += 1; },
    invalidatePendingCloseUndo: () => { sandbox.undoInvalidations += 1; },
    retireClosedWorkspaceTabContexts: (ids) => { sandbox.retiredClosedIds = [...(sandbox.retiredClosedIds || []), ...ids]; },
    reportDraftStorageError: () => {},
    reportWorkspaceOrganizationDegradedNotice: () => {},
    addEvent: (msg, level = "info") => { sandbox.eventsLog.push({ msg, level }); },
    settleUndoToast: (msg, opts = {}) => { sandbox.toastsLog.push({ msg, opts }); },
    renderWorkspaceDashboard: () => {},
    renderWorkspaceLoadDialog: () => {},
    renderTabs: () => {},
    scheduleTabsRender: () => {},
    syncTabPolling: () => {},
    syncTabMetadata: () => { sandbox.syncTabMetadataCalls += 1; },
    applyAuthoritativeTabSnapshot: (nextTabs) => { sandbox.tabs = nextTabs.map((t) => ({ ...t })); },
    applyTabMetadata: (tab) => {
      if (!tab?.id) return false;
      const idx = sandbox.tabs.findIndex((t) => t.id === tab.id);
      if (idx >= 0) sandbox.tabs[idx] = { ...sandbox.tabs[idx], ...tab };
      else sandbox.tabs.push({ ...tab });
      return true;
    },
    tabsSnapshotSignature: (list) => JSON.stringify(list),
    tabsRenderSnapshotSignature: (list) => JSON.stringify(list),
    normalizeTerminalCustomGroupTitle: (v, fallback = "Group") => String(v || fallback),
    normalizeTerminalCustomGroupTabIds: (list) => (Array.isArray(list) ? [...new Set(list)] : []),
    nextTerminalCustomGroupId: () => `group-${sandbox.terminalCustomGroupSerial++}`,
    persistTerminalCustomGroups: () => { sandbox.groupsInstalledCount += 1; },
    workspaceGroupsForSave: () => [],
    workspaceDefaultName: () => "Saved WS",
    appPromptText: (...args) => appPromptTextHandler(...args),
    appConfirm: (...args) => appConfirmHandler(...args),
    chooseWorkspaceReplacement: (...args) => chooseWorkspaceReplacementHandler(...args),
    closeTargetForTab: (tab) => ({ id: tab.id, title: tab.title, activity: tab.activity }),
    refreshTabsForClose: async () => sandbox.tabs,
    setActiveTabId: (id) => {
      sandbox.activeTabId = id;
      activeTabGen += 1;
      return { tabId: id, generation: activeTabGen };
    },
    activeTabContext: () => ({ tabId: sandbox.activeTabId, generation: activeTabGen }),
    isCurrentTabContext: (ctx) => ctx?.tabId === sandbox.activeTabId && ctx?.generation === activeTabGen,
    switchTab: async (id) => {
      sandbox.switchTabCalls.push(id);
      sandbox.setActiveTabId(id);
    },
    resetActiveTabUi: () => {},
    restoreActiveDraft: () => { sandbox.syncPromptInputOwner(); },
    restoreActiveTabTranscript: () => {},
    focusPromptInput: () => {},
    connectEvents: () => {},
    refreshAll: async () => {},
    refreshDraftContext: async () => {},
    refreshSavedSessions: async () => true,
    renderSessionSkillTags: () => {},
    rememberServerStartCwd: () => {},
    setWorkspaceDashboardCollapsed: () => {},
    syncTerminalCustomGroupsWithTabs: () => {},
    clearOpenTerminalTabGroup: () => {},
    clearAttachments: () => {},
    sessionContext: { invalidate: () => {} },
    projectFiles: { forgetTab: () => {} },
    removeSubagentTerminalViewsForParent: () => {},
    activityIntercom: { prune: () => {} },
    syncBlockedTabNotificationsFromTabs: () => {},
    syncAgentDoneNotificationsFromTabs: () => {},
    prefetchInactiveTabCommandCatalogs: () => {},
    reconcileSessionShelves: () => {},
    reconcileSidebarLiveTargets: () => {},
    maybeTriggerLegacyOrganizationImport: () => {},
    newerHistoryVersion: () => false,
    initialTabId: () => null,
    restoreStoredTabId: () => null,
    sidebarItem: () => null,
    cacheMessagesForTab: (tabId, messages, key) => { sandbox.cachedMessages.push({ tabId, messages, key }); },
    openNativeCommandDialog: () => { nativeDialogOpen = true; nativeButtons.length = 0; },
    closeNativeCommandDialog: () => { nativeDialogOpen = false; },
    renderNativeLoading: () => {},
    setNativeCommandError: (msg) => { nativeCommandError = msg; },
    addNativeCommandAction: (label, handler) => {
      const btn = { label, disabled: false, click: handler };
      nativeButtons.push(btn);
      return btn;
    },
    renderNativeSelectorItems: (_items, { onSelect }) => { nativeSelectorOnSelect = onSelect; },
    addTransientMessage: (msg) => { sandbox.eventsLog.push({ msg: msg.content, level: msg.level || "info" }); },
    formatRelativeDate: () => "now",
  };

  vm.createContext(sandbox);
  vm.runInContext(fnSources.join("\n\n"), sandbox);
  return sandbox;
}

// ---------------------------------------------------------------------------
// 1. Shared context policy unit contracts
// ---------------------------------------------------------------------------

test("shared context policy enforces unified boot, catalog, activation, ABA, revision, and request-freshness decisions", () => {
  const retired = new Set(["boot-0"]);
  const highestAct = new Map([["boot-1\u0000cat-1", 3]]);
  const current = normalizeSidebarOrganizationContext(makeOrg({ boot: "boot-1", activationGeneration: 3, revision: 8 }));

  // Retired boot always rejected as stale (never drift).
  const rBoot = evaluateSidebarContextTransition({
    current,
    incoming: makeOrg({ boot: "boot-0", activationGeneration: 99, revision: 99 }),
    retiredBoots: retired,
    highestActivationByCatalog: highestAct,
  });
  assert.equal(rBoot.accept, false);
  assert.equal(rBoot.stale, true);
  assert.equal(rBoot.drift, false);

  // ABA older activation on same boot rejected as stale.
  const rAba = evaluateSidebarContextTransition({
    current,
    incoming: makeOrg({ boot: "boot-1", activationGeneration: 1, revision: 99 }),
    retiredBoots: retired,
    highestActivationByCatalog: highestAct,
  });
  assert.equal(rAba.accept, false);
  assert.equal(rAba.stale, true);

  // Same activation lower revision rejected as stale.
  const rRev = evaluateSidebarContextTransition({
    current,
    incoming: makeOrg({ boot: "boot-1", activationGeneration: 3, revision: 7 }),
    retiredBoots: retired,
    highestActivationByCatalog: highestAct,
  });
  assert.equal(rRev.accept, false);
  assert.equal(rRev.stale, true);

  // Forward activation when caller disallows switch -> rejected with drift:true (not stale).
  const rAhead = evaluateSidebarContextTransition({
    current,
    incoming: makeOrg({ boot: "boot-1", workspaceId: "ws-b", activationGeneration: 4, revision: 1 }),
    retiredBoots: retired,
    highestActivationByCatalog: highestAct,
    allowActivationChange: false,
  });
  assert.equal(rAhead.accept, false);
  assert.equal(rAhead.stale, false);
  assert.equal(rAhead.drift, true);
  assert.equal(rAhead.reason, "activation_ahead");

  // Boot observation started before boot-1 was established must not displace boot-1.
  const staleHealthBoot = evaluateBootObservation({
    currentBoot: "boot-1",
    incomingBoot: "old-A",
    retiredBoots: retired,
    requestToken: { boot: "", bootSeq: 0 },
    currentBootSeq: 1,
  });
  assert.equal(staleHealthBoot.accept, false);
  assert.equal(staleHealthBoot.stale, true);
  assert.equal(staleHealthBoot.reason, "stale_request_boot");

  // Fresh boot observation started on boot-1 observing boot-2 is accepted as a genuine restart.
  const genuineRestart = evaluateBootObservation({
    currentBoot: "boot-1",
    incomingBoot: "boot-2",
    retiredBoots: retired,
    requestToken: { boot: "boot-1", bootSeq: 1 },
    currentBootSeq: 1,
  });
  assert.equal(genuineRestart.accept, true);
  assert.equal(genuineRestart.changed, true);
  assert.equal(genuineRestart.retiresPreviousBoot, true);
  assert.equal(genuineRestart.boot, "boot-2");

  // Health probe failure predating a newer online observation is stale.
  assert.equal(
    isStaleHealthProbeResult({ boot: "", bootSeq: 0, onlineSeq: 0, observationSeq: 0 }, {
      currentBoot: "boot-1",
      currentBootSeq: 1,
      currentOnlineSeq: 1,
      currentObservationSeq: 1,
    }),
    true,
  );
  assert.equal(
    isStaleHealthProbeResult({ boot: "boot-1", bootSeq: 1, onlineSeq: 2, observationSeq: 2 }, {
      currentBoot: "boot-1",
      currentBootSeq: 1,
      currentOnlineSeq: 2,
      currentObservationSeq: 2,
    }),
    false,
  );
});

// ---------------------------------------------------------------------------
// 2. R1 Stale health probes: Retry, refreshWebuiVersion, disconnect health, waitForServerRestart
// ---------------------------------------------------------------------------

test("R1 stale health: delayed Retry, refreshWebuiVersion, disconnect health, and restart probes never retire newer boot or corrupt offline/backend UI", async () => {
  let resolveHealth = null;
  let rejectHealth = null;
  let serverTabs = [savedTab("t1", "/proj/a.jsonl", "sid-a", { title: "Current Tab" })];
  let serverOrg = makeOrg({ boot: "boot-1", activationGeneration: 1, revision: 1 });
  let resolveDisconnectFetch = null;
  let rejectDisconnectFetch = null;

  const h = createFullIngressHarness({
    apiHandler: async (url) => {
      if (url === "/api/health") {
        return new Promise((resolve, reject) => {
          resolveHealth = resolve;
          rejectHealth = reject;
        });
      }
      if (url === "/api/tabs") {
        return {
          ok: true,
          data: {
            tabs: serverTabs.map((t) => ({ ...t })),
            historyBoot: serverOrg.boot,
            historyVersion: 1,
            organization: { ...serverOrg },
            complete: true,
          },
        };
      }
      throw new Error(`Unexpected url: ${url}`);
    },
    fetchHandler: async () => new Promise((resolve, reject) => {
      resolveDisconnectFetch = resolve;
      rejectDisconnectFetch = reject;
    }),
  });

  // 1) Start Retry BEFORE boot-1 is established.
  const staleRetry = h.retryServerConnection();
  const resolveRetryHealth = resolveHealth;

  // 2) Start refreshWebuiVersion BEFORE boot-1 is established.
  const staleVersion = h.refreshWebuiVersion({ force: true });
  const resolveVersionHealth = resolveHealth;

  // 3) Start disconnect health probe BEFORE boot-1 is established.
  h.handleSessionStreamError();
  const resolveDisconnect = resolveDisconnectFetch;

  // 4) Authoritative /api/tabs arrives and establishes boot-1.
  await h.refreshTabs({ selectStored: true });
  assert.equal(h.serverBootIdentity, "boot-1");
  assert.equal(h.workspaceOrganizationContext.boot, "boot-1");
  assert.equal(h.retiredServerBootIdentities.size, 0);
  h.setWebuiVersion("1.9.0");
  h.setPiVersion("0.9.0");
  h.agentBackend = "pi";
  h.document.documentElement.dataset.agentBackend = "pi";
  h.backendOffline = false;
  h.sessionStreamState = "open";

  // 5) Delayed old-A health replies resolve for Retry, refreshWebuiVersion, and disconnect health!
  resolveRetryHealth({ bootIdentity: "old-A" });
  resolveVersionHealth({ bootIdentity: "old-A", webuiVersion: "0.0.1", agent: "omp", piVersion: "0.0.1" });
  resolveDisconnect({ ok: true, json: async () => ({ bootIdentity: "old-A" }) });
  await Promise.all([staleRetry, staleVersion]);
  await flushMicrotasks();

  assert.equal(h.serverBootIdentity, "boot-1", "stale old-A health must not replace boot-1");
  assert.equal(h.retiredServerBootIdentities.has("boot-1"), false, "stale old-A health must not retire boot-1");
  assert.equal(h.retiredWorkspaceOrganizationBoots.has("boot-1"), false, "stale old-A health must not retire org boot-1");
  assert.equal(h.webuiVersion, "1.9.0", "stale refreshWebuiVersion must not overwrite version");
  assert.equal(h.agentBackend, "pi", "stale refreshWebuiVersion must not overwrite backend");
  assert.equal(h.backendBadge.hidden, true, "stale refreshWebuiVersion must not flip OMP badge");
  assert.equal(h.initializeTabsCalls, 0, "stale Retry must not trigger bogus initializeTabs");

  // 6) Stale health ERRORS (Retry + disconnect health) after newer online observation must NOT flip backendOffline!
  const retryErrPromise = h.retryServerConnection();
  const rejectRetryErr = rejectHealth;
  h.handleSessionStreamError();
  const rejectDisconnectErr = rejectDisconnectFetch;

  // Newer authoritative tabs read succeeds while those probes are in flight.
  serverOrg = makeOrg({ boot: "boot-1", activationGeneration: 1, revision: 2 });
  await h.refreshTabs();
  h.sessionStreamState = "open";
  h.backendOffline = false;

  rejectRetryErr(new Error("old probe timeout"));
  rejectDisconnectErr(new Error("old disconnect probe timeout"));
  await retryErrPromise;
  await flushMicrotasks();
  assert.equal(h.backendOffline, false, "stale health errors must not flip backendOffline to true");

  // 7) Genuine new boot-2 on fresh Retry & refreshWebuiVersion IS accepted and retires boot-1 in BOTH sets.
  const freshVersion = h.refreshWebuiVersion({ force: true });
  resolveHealth({ bootIdentity: "boot-2", webuiVersion: "2.0.0", agent: "pi", piVersion: "1.0.0" });
  await freshVersion;
  assert.equal(h.serverBootIdentity, "boot-2");
  assert.equal(h.retiredServerBootIdentities.has("boot-1"), true);
  assert.equal(h.retiredWorkspaceOrganizationBoots.has("boot-1"), true);
  assert.equal(h.webuiVersion, "2.0.0");

  // 8) waitForServerRestart ignores retired boot-1 and accepts genuine boot-3.
  h.serverRestartInProgress = true;
  let restartPolls = 0;
  h.api = async (url) => {
    if (url === "/api/health") {
      restartPolls += 1;
      if (restartPolls === 1) return { bootIdentity: "boot-1" }; // retired boot must be ignored!
      if (restartPolls === 2) return { bootIdentity: "boot-2" }; // previous boot must be ignored!
      return { bootIdentity: "boot-3" };
    }
    throw new Error(`Unexpected url: ${url}`);
  };
  const restarted = await h.waitForServerRestart("boot-2");
  assert.equal(restarted, true);
  assert.equal(restartPolls, 3);
  assert.equal(h.serverBootIdentity, "boot-3");
  assert.equal(h.retiredServerBootIdentities.has("boot-2"), true);
  assert.equal(h.retiredWorkspaceOrganizationBoots.has("boot-2"), true);
  assert.equal(h.initializeTabsCalls, 1);
});

// ---------------------------------------------------------------------------
// 3. Workspace SSE (saved / deleted / loaded / closing), ABA, and same-activation stale revision
// ---------------------------------------------------------------------------

test("workspace SSE events reject retired boot, ABA older activation, and same-activation stale revision BEFORE any side effects", async () => {
  let serverOrg = makeOrg({ boot: "boot-1", workspaceId: "ws-a", activationGeneration: 1, revision: 1 });
  const h = createFullIngressHarness({
    apiHandler: async (url) => {
      if (url === "/api/tabs") {
        return { ok: true, data: { tabs: [], historyBoot: serverOrg.boot, organization: { ...serverOrg }, complete: true } };
      }
      return { ok: true, data: {} };
    },
  });

  // Establish A1 -> B2 -> A3 (rev 8) on boot-1.
  const orgA1 = { ...serverOrg };
  await h.refreshTabs();
  serverOrg = makeOrg({ boot: "boot-1", workspaceId: "ws-b", activationGeneration: 2, revision: 5 });
  await h.refreshTabs();
  serverOrg = makeOrg({ boot: "boot-1", workspaceId: "ws-a", activationGeneration: 3, revision: 8 });
  await h.refreshTabs();

  h.setSavedWorkspaces([{ id: "current", name: "Current WS" }], { automaticDraft: { revisionId: "auto-current" } });
  const recoveryHandle = setTimeout(() => {}, 60_000);
  h.workspaceSwitchRecoveryTimer = recoveryHandle;

  // 1) Late webui_workspace_saved from A1 (ABA): must not overwrite list or clear automatic draft!
  h.handleWorkspaceSavedEvent({
    organization: orgA1,
    workspaces: [{ id: "old-a1", name: "Old A1" }],
    automaticDraft: null,
  });
  assert.equal(h.savedWorkspaces[0].id, "current");
  assert.equal(h.automaticWorkspaceDraft?.revisionId, "auto-current");

  // 2) Late webui_workspace_saved from SAME activation A3 at LOWER revision 5: must be rejected!
  h.handleWorkspaceSavedEvent({
    organization: makeOrg({ boot: "boot-1", workspaceId: "ws-a", activationGeneration: 3, revision: 5 }),
    workspaces: [{ id: "old-rev", name: "Old Rev" }],
    automaticDraft: null,
  });
  assert.equal(h.savedWorkspaces[0].id, "current");
  assert.equal(h.automaticWorkspaceDraft?.revisionId, "auto-current");

  // 3) Late webui_workspace_deleted from A1 and from same-activation stale rev 5: must be rejected!
  h.handleWorkspaceDeletedEvent({
    organization: orgA1,
    workspaces: [],
    automaticDraft: null,
  });
  h.handleWorkspaceDeletedEvent({
    organization: makeOrg({ boot: "boot-1", workspaceId: "ws-a", activationGeneration: 3, revision: 5 }),
    workspaces: [],
    automaticDraft: null,
  });
  assert.equal(h.savedWorkspaces[0].id, "current");
  assert.equal(h.automaticWorkspaceDraft?.revisionId, "auto-current");

  // 4) Late webui_workspace_loaded from A1 and from same-activation stale rev 5:
  // must NOT clear workspaceSwitchRecoveryTimer, must NOT overwrite list, must NOT install groups or invalidate Undo!
  const undoBefore = h.undoInvalidations;
  const groupsBefore = h.groupsInstalledCount;
  await h.handleWorkspaceLoadedEvent({
    organization: orgA1,
    workspaces: [{ id: "old-loaded", name: "Old Loaded" }],
    automaticDraft: null,
    groups: [{ title: "Stale Group", tabIds: ["t1", "t2"] }],
  });
  await h.handleWorkspaceLoadedEvent({
    organization: makeOrg({ boot: "boot-1", workspaceId: "ws-a", activationGeneration: 3, revision: 5 }),
    workspaces: [{ id: "old-loaded-rev", name: "Old Loaded Rev" }],
    automaticDraft: null,
    groups: [{ title: "Stale Rev Group", tabIds: ["t1", "t2"] }],
  });
  assert.equal(h.workspaceSwitchRecoveryTimer, recoveryHandle, "stale loaded event must not clear recovery timer");
  assert.equal(h.savedWorkspaces[0].id, "current");
  assert.equal(h.automaticWorkspaceDraft?.revisionId, "auto-current");
  assert.equal(h.undoInvalidations, undoBefore);
  assert.equal(h.groupsInstalledCount, groupsBefore);

  // 5) Late webui_tab_closing (workspace_switch) from A1: must not close stream or invalidate Undo!
  await h.handleWorkspaceSwitchTabClosingEvent({ organization: orgA1, tabId: "t1" });
  assert.equal(h.sessionEventsClosed, 0);
  assert.equal(h.undoInvalidations, undoBefore);

  // 6) Forward webui_workspace_saved for activation 4 -> triggers drift recovery WITHOUT overwriting current list!
  h.driftCalls.length = 0;
  h.handleWorkspaceSavedEvent({
    organization: makeOrg({ boot: "boot-1", workspaceId: "ws-b", activationGeneration: 4, revision: 1 }),
    workspaces: [{ id: "future-list", name: "Future" }],
    automaticDraft: null,
  });
  assert.equal(h.savedWorkspaces[0].id, "current", "forward drift must not mutate list before authoritative tabs refresh");
  assert.equal(h.driftCalls.length, 1);
  assert.equal(h.driftCalls[0].reason, "workspace_saved_ahead");

  // 7) Switch to boot-2 and verify retired boot-1 saved/deleted/loaded events are all rejected.
  serverOrg = makeOrg({ boot: "boot-2", workspaceId: "ws-a", activationGeneration: 1, revision: 2 });
  await h.refreshTabs();
  h.setSavedWorkspaces([{ id: "boot2-ws", name: "Boot 2 WS" }], { automaticDraft: { revisionId: "auto-b2" } });
  h.handleWorkspaceSavedEvent({
    organization: makeOrg({ boot: "boot-1", workspaceId: "ws-a", activationGeneration: 99, revision: 99 }),
    workspaces: [{ id: "retired", name: "Retired" }],
    automaticDraft: null,
  });
  h.handleWorkspaceDeletedEvent({
    organization: makeOrg({ boot: "boot-1", workspaceId: "ws-a", activationGeneration: 99, revision: 99 }),
    workspaces: [],
    automaticDraft: null,
  });
  assert.equal(h.savedWorkspaces[0].id, "boot2-ws");
  assert.equal(h.automaticWorkspaceDraft?.revisionId, "auto-b2");

  // 8) Valid current-activation delete updates list cleanly.
  h.handleWorkspaceDeletedEvent({
    organization: makeOrg({ boot: "boot-2", workspaceId: "ws-a", activationGeneration: 1, revision: 3 }),
    workspaces: [{ id: "remaining", name: "Remaining" }],
    automaticDraft: { revisionId: "auto-b2" },
  });
  assert.equal(h.savedWorkspaces[0].id, "remaining");
  clearTimeout(recoveryHandle);
});

// ---------------------------------------------------------------------------
// 4. Direct Save / Load / Delete / List stale replies & stale errors
// ---------------------------------------------------------------------------

test("direct Save, Load, Delete, and List ignore stale success AND error replies after workspace switches", async () => {
  let serverOrg = makeOrg({ boot: "boot-1", workspaceId: "ws-a", activationGeneration: 1, revision: 1 });
  let serverTabs = [savedTab("tA", "/proj/a.jsonl", "sid-a")];
  let resolveSave = null;
  let rejectLoad = null;
  let resolveDelete = null;

  const h = createFullIngressHarness({
    apiHandler: async (url, options = {}) => {
      if (url === "/api/tabs") {
        return { ok: true, data: { tabs: serverTabs.map((t) => ({ ...t })), historyBoot: serverOrg.boot, organization: { ...serverOrg }, complete: true } };
      }
      if (url === "/api/workspaces" && options.method === "POST") {
        return new Promise((resolve) => { resolveSave = resolve; });
      }
      if (url.endsWith("/load") && options.method === "POST") {
        return new Promise((_resolve, reject) => { rejectLoad = reject; });
      }
      if (url.startsWith("/api/workspaces/") && options.method === "DELETE") {
        return new Promise((resolve) => { resolveDelete = resolve; });
      }
      return { ok: true, data: { workspaces: [], organization: { ...serverOrg } } };
    },
  });

  await h.refreshTabs();
  h.setSavedWorkspaces([{ id: "ws-1", name: "WS 1" }], { automaticDraft: { revisionId: "auto-1" } });

  // Start direct Save on A1.
  const savePromise = h.saveWebuiWorkspace();
  await flushMicrotasks();
  assert.ok(resolveSave, "Save POST dispatched");

  // Peer switches A1 -> B2 while Save is in flight.
  serverOrg = makeOrg({ boot: "boot-1", workspaceId: "ws-b", activationGeneration: 2, revision: 5 });
  serverTabs = [savedTab("tB", "/proj/b.jsonl", "sid-b")];
  await h.refreshTabs();
  h.setSavedWorkspaces([{ id: "b2-current", name: "B2 Current" }], { automaticDraft: { revisionId: "auto-b2" } });

  // Delayed Save reply from A1 resolves -> must NOT overwrite B2's savedWorkspaces or automaticDraft!
  resolveSave({
    ok: true,
    data: {
      workspace: { id: "ws-old-save", name: "Old Save", revisionId: "rev-old", tabCount: 1 },
      workspaces: [{ id: "stale-list", name: "Stale List" }],
      automaticDraft: null,
      organization: makeOrg({ boot: "boot-1", workspaceId: "ws-a", activationGeneration: 1, revision: 2 }),
    },
  });
  await savePromise;
  assert.equal(h.savedWorkspaces[0].id, "b2-current");
  assert.equal(h.automaticWorkspaceDraft?.revisionId, "auto-b2");
  assert.equal(h.workspaceOrganizationContext.activationGeneration, 2);

  // Start direct Delete on B2, then switch B2 -> A3 before Delete replies.
  const delPromise = h.deleteWebuiWorkspace({ id: "b2-current", name: "B2 Current" });
  await flushMicrotasks();
  assert.ok(resolveDelete, "Delete dispatched");
  serverOrg = makeOrg({ boot: "boot-1", workspaceId: "ws-a", activationGeneration: 3, revision: 9 });
  serverTabs = [savedTab("tA3", "/proj/a.jsonl", "sid-a")];
  await h.refreshTabs();
  h.setSavedWorkspaces([{ id: "a3-list", name: "A3 List" }], { automaticDraft: { revisionId: "auto-a3" } });

  resolveDelete({
    ok: true,
    data: {
      deletedId: "b2-current",
      workspaces: [{ id: "stale-after-del", name: "Stale Del" }],
      automaticDraft: null,
      organization: makeOrg({ boot: "boot-1", workspaceId: "ws-b", activationGeneration: 2, revision: 6 }),
    },
  });
  await delPromise;
  assert.equal(h.savedWorkspaces[0].id, "a3-list");
  assert.equal(h.automaticWorkspaceDraft?.revisionId, "auto-a3");

  // Start direct Load on A3, then peer switches A3 -> B4 before Load ERRORS with partial payload from A3!
  const loadPromise = h.loadWebuiWorkspace("a3-list");
  await flushMicrotasks();
  assert.ok(rejectLoad, "Load dispatched");
  serverOrg = makeOrg({ boot: "boot-1", workspaceId: "ws-b", activationGeneration: 4, revision: 12 });
  serverTabs = [savedTab("tB4", "/proj/b4.jsonl", "sid-b4")];
  await h.refreshTabs();
  h.setSavedWorkspaces([{ id: "b4-list", name: "B4 List" }], { automaticDraft: { revisionId: "auto-b4" } });
  const undoBefore = h.undoInvalidations;

  const staleLoadErr = new Error("stop failed on old activation");
  staleLoadErr.statusCode = 500;
  staleLoadErr.data = {
    code: "WORKSPACE_STOP_FAILED",
    data: {
      closedIds: ["tA3"],
      savedAutomaticDraft: true,
      automaticDraft: { revisionId: "stale-err-auto", originWorkspaceId: "ws-a", originActivationGeneration: 3 },
      workspaces: [{ id: "stale-err-ws", name: "Stale Err" }],
      organization: makeOrg({ boot: "boot-1", workspaceId: "ws-a", activationGeneration: 3, revision: 10 }),
    },
  };
  rejectLoad(staleLoadErr);
  await loadPromise;
  assert.equal(h.savedWorkspaces[0].id, "b4-list", "stale load error must not overwrite current savedWorkspaces");
  assert.equal(h.automaticWorkspaceDraft?.revisionId, "auto-b4", "stale load error must not overwrite current automaticDraft");
  assert.equal(h.undoInvalidations, undoBefore, "stale load error must not invalidate current Undo");
  assert.equal(h.workspaceOrganizationContext.activationGeneration, 4);
});

// ---------------------------------------------------------------------------
// 5. Stale native /resume picker reply before syncResponseTabs and switch
// ---------------------------------------------------------------------------

test("native /resume picker guards late reply before syncResponseTabs and switchTab on workspace switch or navigation", async () => {
  let serverOrg = makeOrg({ boot: "boot-1", workspaceId: "ws-a", activationGeneration: 1, revision: 1 });
  let serverTabs = [savedTab("tA", "/proj/a.jsonl", "sid-a")];
  let resolveSwitchSession = null;

  const h = createFullIngressHarness({
    apiHandler: async (url) => {
      if (url === "/api/tabs") {
        return { ok: true, data: { tabs: serverTabs.map((t) => ({ ...t })), historyBoot: serverOrg.boot, organization: { ...serverOrg }, complete: true } };
      }
      return { ok: true, data: {} };
    },
    nativeCommandApiHandler: async (url) => {
      if (url.startsWith("/api/sessions")) {
        return {
          ok: true,
          data: {
            sessions: [{ id: "sid-target", path: "/proj/target.jsonl", name: "Target Session", cwd: "/proj", current: false }],
          },
        };
      }
      if (url === "/api/switch-session") {
        return new Promise((resolve) => { resolveSwitchSession = resolve; });
      }
      throw new Error(`Unexpected native url: ${url}`);
    },
  });

  await h.refreshTabs();
  h.setActiveTabId("tA");

  // Case A: Workspace switches A1 -> B2 while /resume picker POST is in flight.
  await h.openNativeResumeSelector("current");
  h.selectNativeItem({ id: "/proj/target.jsonl", label: "Target Session", disabled: false, session: { id: "sid-target", path: "/proj/target.jsonl" } });
  const resumeBtn = h.nativeButtons.find((b) => b.label === "Resume");
  const resumeRun = resumeBtn.click();
  await flushMicrotasks();
  assert.ok(resolveSwitchSession);

  // Switch A1 -> B2.
  serverOrg = makeOrg({ boot: "boot-1", workspaceId: "ws-b", activationGeneration: 2, revision: 5 });
  serverTabs = [savedTab("tB", "/proj/b.jsonl", "sid-b")];
  await h.refreshTabs();
  h.setActiveTabId("tB");

  // Late reply from A1 arrives with A1 tabs and target tab!
  resolveSwitchSession({
    ok: true,
    data: {
      tab: savedTab("tResumedOld", "/proj/target.jsonl", "sid-target"),
      tabs: [savedTab("tA", "/proj/a.jsonl", "sid-a"), savedTab("tResumedOld", "/proj/target.jsonl", "sid-target")],
      organization: makeOrg({ boot: "boot-1", workspaceId: "ws-a", activationGeneration: 1, revision: 2 }),
      initialSnapshot: { messages: [{ role: "user", content: "old" }], digest: "d1" },
    },
  });
  await resumeRun;
  assert.deepEqual(h.tabs.map((t) => t.id), ["tB"], "stale /resume reply must NOT overwrite B2 tabs via syncResponseTabs");
  assert.equal(h.switchTabCalls.length, 0, "stale /resume reply must NOT call switchTab");
  assert.equal(h.cachedMessages.length, 0, "stale /resume reply must NOT cache provisional snapshot");

  // Case B: Same workspace B2, user switches to another tab while Resume is in flight -> updates tabs without stealing focus.
  serverTabs = [savedTab("tB", "/proj/b.jsonl", "sid-b"), savedTab("tB2", "/proj/b2.jsonl", "sid-b2")];
  await h.refreshTabs();
  h.setActiveTabId("tB");
  resolveSwitchSession = null;
  await h.openNativeResumeSelector("current");
  h.selectNativeItem({ id: "/proj/target.jsonl", label: "Target Session", disabled: false, session: { id: "sid-target", path: "/proj/target.jsonl" } });
  const resumeBtn2 = h.nativeButtons.find((b) => b.label === "Resume");
  const resumeRun2 = resumeBtn2.click();
  await flushMicrotasks();

  // User navigates to tB2 before Resume replies.
  h.setActiveTabId("tB2");
  resolveSwitchSession({
    ok: true,
    data: {
      tab: savedTab("tResumedB", "/proj/target.jsonl", "sid-target"),
      tabs: [...serverTabs, savedTab("tResumedB", "/proj/target.jsonl", "sid-target")],
      organization: { ...serverOrg },
      initialSnapshot: { messages: [{ role: "user", content: "hello" }], digest: "d2" },
    },
  });
  await resumeRun2;
  assert.equal(h.tabs.some((t) => t.id === "tResumedB"), true, "same-context resume still updates tabs");
  assert.equal(h.switchTabCalls.length, 0, "must not steal focus after user navigated to tB2");
  assert.equal(h.activeTabId, "tB2");
});

// ---------------------------------------------------------------------------
// 6. Verified exit-flushed composer promotion (outgoingPromotions & organizationPromotedFromToken)
// ---------------------------------------------------------------------------

test("exit-flushed composer promotion remaps transient A to verified saved target via outgoingPromotions and missed-event organizationPromotedFromToken", () => {
  // Path A: Direct/SSE switch delivers outgoingPromotions, fresh reload restores under new tabId.
  {
    const mem = memoryStorage();
    let clock = 1000;
    const create = () => createWorkspaceDraftStore({ storage: () => mem.storage, now: () => ++clock });
    const a = blankTab("a1", "token-A");
    const s = create();
    s.adoptContext(makeOrg(), { tabs: [a] });
    s.setComposerTextForTab(a, "private before switch");

    const promoted = savedTab("a2", "/proj/session.jsonl", "saved-A", { organizationPromotedFromToken: "token-A" });
    const auto = { slotId: AUTOMATIC_WORKSPACE_SLOT_ID, revisionId: "auto-A", originWorkspaceId: "ws-init", originActivationGeneration: 1 };

    s.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: 2, revision: 2 }), {
      previousTabs: [a],
      tabs: [],
      previousComposerEntries: [["a1", "private before switch"]],
      automaticDraft: auto,
      savedAutomaticDraft: true,
      outgoingPromotions: [{ tabId: "a1", previousToken: "token-A", target: promoted.organizationTarget }],
    });

    const fresh = create();
    const incoming = fresh.adoptContext(
      makeOrg({ activationGeneration: 3, revision: 3, loadedRevisionId: "auto-A", loadedOriginActivationGeneration: 1 }),
      { tabs: [promoted] },
    );
    assert.equal(incoming.composerByTabId.get("a2"), "private before switch");
    assert.equal(fresh.getComposerTextForTab(promoted), "private before switch");
    assert.equal(fresh.getComposerTextForTab(a), "", "old transient token must no longer hold moved composer");

    // Replacement file at same path with DIFFERENT sessionId (no provenance) must NEVER receive the text.
    const replacement = savedTab("a3", "/proj/session.jsonl", "saved-REPLACEMENT");
    assert.equal(fresh.getComposerTextForTab(replacement), "");
  }

  // Path B: Missed-event / snapshot-only reload (NO outgoingPromotions seen during A1 -> B2),
  // restored saved member carries verified organizationPromotedFromToken.
  {
    const mem = memoryStorage();
    let clock = 2000;
    const create = () => createWorkspaceDraftStore({ storage: () => mem.storage, now: () => ++clock });
    const a = blankTab("a1", "token-missed");
    const s = create();
    s.adoptContext(makeOrg(), { tabs: [a] });
    s.setComposerTextForTab(a, "missed-event draft");

    const auto = { slotId: AUTOMATIC_WORKSPACE_SLOT_ID, revisionId: "auto-missed", originWorkspaceId: "ws-init", originActivationGeneration: 1 };
    // Switch WITHOUT outgoingPromotions (simulates missed SSE event).
    s.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: 2, revision: 2 }), {
      previousTabs: [a],
      tabs: [],
      previousComposerEntries: [["a1", "missed-event draft"]],
      automaticDraft: auto,
      savedAutomaticDraft: true,
    });

    // Cross-workspace guard: workspace B must NEVER pull workspace A's token-missed text!
    const spoofInB = savedTab("b1", "/proj/b.jsonl", "saved-B", { organizationPromotedFromToken: "token-missed" });
    assert.equal(s.getComposerTextForTab(spoofInB), "");

    // Fresh reload back to A3 restoring auto-missed with verified organizationPromotedFromToken.
    const promoted = savedTab("a9", "/proj/missed.jsonl", "saved-missed", { organizationPromotedFromToken: "token-missed" });
    const fresh = create();
    const incoming = fresh.adoptContext(
      makeOrg({ activationGeneration: 3, revision: 3, loadedRevisionId: "auto-missed", loadedOriginActivationGeneration: 1 }),
      { tabs: [promoted] },
    );
    assert.equal(incoming.composerByTabId.get("a9"), "missed-event draft");
    assert.equal(fresh.getComposerTextForTab(promoted), "missed-event draft");
    assert.equal(fresh.getComposerTextForTab(a), "");

    // Sending after promotion records lineage tombstone -> reloading auto-missed NEVER resurrects!
    assert.equal(fresh.markComposerSent(promoted, { reason: "sent" }), true);
    assert.equal(fresh.getComposerTextForTab(promoted), "");
    fresh.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: 4, revision: 4 }), { tabs: [] });
    const reloaded = fresh.adoptContext(
      makeOrg({ activationGeneration: 5, revision: 5, loadedRevisionId: "auto-missed", loadedOriginActivationGeneration: 1 }),
      { tabs: [promoted] },
    );
    assert.equal(reloaded.composerByTabId.get("a9"), undefined, "sent promoted composer must never resurrect");
    assert.equal(fresh.getComposerTextForTab(promoted), "");
  }

  // Path C: Ambiguous duplicate organizationPromotedFromToken across two distinct saved targets is refused,
  // and rejected/stale context never applies outgoingPromotions.
  {
    const mem = memoryStorage();
    let clock = 3000;
    const s = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => ++clock });
    const a = blankTab("a1", "token-ambig");
    s.adoptContext(makeOrg({ activationGeneration: 2, revision: 5 }), { tabs: [a] });
    s.setComposerTextForTab(a, "stay put");

    // Stale lower activation carrying outgoingPromotions must be rejected before promotion.
    const staleRes = s.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: 1, revision: 99 }), {
      previousTabs: [a],
      tabs: [],
      outgoingPromotions: [{ tabId: "a1", previousToken: "token-ambig", target: { kind: "saved", path: "/proj/x.jsonl", sessionId: "sid-x" } }],
    });
    assert.equal(staleRes.accepted, false);
    assert.equal(s.getComposerTextForTab(a), "stay put");

    // Ambiguous two distinct saved targets claiming same token -> refused.
    const t1 = savedTab("t1", "/proj/1.jsonl", "sid-1", { organizationPromotedFromToken: "token-ambig" });
    const t2 = savedTab("t2", "/proj/2.jsonl", "sid-2", { organizationPromotedFromToken: "token-ambig" });
    s.adoptContext(makeOrg({ activationGeneration: 2, revision: 6 }), { tabs: [t1, t2] });
    assert.equal(s.getComposerTextForTab(t1), "");
    assert.equal(s.getComposerTextForTab(t2), "");
    assert.equal(s.getComposerTextForTab(a), "stay put");
  }
});

test("app.js handleWorkspaceLoadedEvent forwards outgoingPromotions and reconcileLiveTabIdentityPromotions handles cross-tabId organizationPromotedFromToken", async () => {
  const mem = memoryStorage();
  let clock = 5000;
  let serverOrg = makeOrg({ boot: "boot-1", workspaceId: "ws-init", activationGeneration: 1, revision: 1 });
  const tabA1 = blankTab("a1", "token-ui-A");
  let serverTabs = [tabA1];

  const h = createFullIngressHarness({
    mem,
    now: () => ++clock,
    apiHandler: async (url) => {
      if (url === "/api/tabs") {
        return {
          ok: true,
          data: {
            tabs: serverTabs.map((t) => ({ ...t })),
            historyBoot: serverOrg.boot,
            organization: { ...serverOrg },
            complete: true,
          },
        };
      }
      return { ok: true, data: {} };
    },
  });

  await h.refreshTabs();
  h.setActiveTabId("a1");
  h.syncPromptInputOwner();
  h.elements.promptInput.value = "unsent ui text";
  h.composerStore.setDraft("a1", "unsent ui text");
  h.workspaceDraftStore.setComposerTextForTab(tabA1, "unsent ui text");

  // SSE webui_workspace_loaded switches A1 -> B2 with outgoingPromotions.
  const promotedTarget = { kind: "saved", path: "/proj/ui-a.jsonl", sessionId: "sid-ui-a" };
  serverOrg = makeOrg({ boot: "boot-1", workspaceId: "ws-b", activationGeneration: 2, revision: 2 });
  serverTabs = [];
  await h.handleWorkspaceLoadedEvent({
    organization: { ...serverOrg },
    tabs: [],
    closedIds: ["a1"],
    savedAutomaticDraft: true,
    automaticDraft: {
      slotId: AUTOMATIC_WORKSPACE_SLOT_ID,
      revisionId: "auto-ui-A",
      originWorkspaceId: "ws-init",
      originActivationGeneration: 1,
    },
    outgoingPromotions: [{ tabId: "a1", previousToken: "token-ui-A", target: promotedTarget }],
    workspaces: [],
  });

  // Return to A3 restoring auto-ui-A under new tabId a2 with verified saved identity.
  const tabA2 = savedTab("a2", "/proj/ui-a.jsonl", "sid-ui-a", { organizationPromotedFromToken: "token-ui-A" });
  serverOrg = makeOrg({
    boot: "boot-1",
    workspaceId: "ws-init",
    activationGeneration: 3,
    revision: 3,
    loadedRevisionId: "auto-ui-A",
    loadedOriginActivationGeneration: 1,
  });
  serverTabs = [tabA2];
  await h.refreshTabs();
  assert.equal(h.composerStore.getDraft("a2"), "unsent ui text");
  assert.equal(h.workspaceDraftStore.getComposerTextForTab(tabA2), "unsent ui text");
  assert.equal(h.workspaceDraftStore.getComposerTextForTab(tabA1), "");

  // Same-activation live reconcile across different tab IDs via organizationPromotedFromToken.
  const tabB1 = blankTab("b1", "token-live-B");
  h.workspaceDraftStore.setComposerTextForTab(tabB1, "live remap text");
  const tabB2 = savedTab("b2", "/proj/live-b.jsonl", "sid-live-b", { organizationPromotedFromToken: "token-live-B" });
  h.reconcileLiveTabIdentityPromotions([tabB1], [tabB2]);
  assert.equal(h.workspaceDraftStore.getComposerTextForTab(tabB2), "live remap text");
  assert.equal(h.workspaceDraftStore.getComposerTextForTab(tabB1), "");
});

// ---------------------------------------------------------------------------
// 7. Sol R1/R2 accepted regressions: named revision promotion lineage,
//    real api() health GET coalescing across boots, and scoped workspace_switch closing
// ---------------------------------------------------------------------------

test("Sol R1 #1: promotion during named revision adoption preserves single lineage without reviving sent text across reload, edits, empty previousTabs, or late panes", () => {
  // Case A: unchanged transient captured with previousTabs during named revision adoption + follow-up promoteTabIdentity.
  {
    const mem = memoryStorage();
    let clock = 1000;
    const create = (instanceId) => createWorkspaceDraftStore({ storage: () => mem.storage, now: () => ++clock, ...(instanceId ? { instanceId } : {}) });
    const s = create("p1");
    const a = blankTab("t1", "token1");
    const promoted = savedTab("t1", "/proj/verified.jsonl", "sid", { organizationPromotedFromToken: "token1" });
    const named = makeOrg({ revision: 2, sourceNamedWorkspaceId: "n1", sourceNamedRevisionId: "rev1" });

    s.adoptContext(makeOrg(), { tabs: [a] });
    s.setComposerTextForTab(a, "private");
    const r = s.adoptContext(named, {
      tabs: [promoted],
      previousTabs: [a],
      previousComposerEntries: [["t1", "private"]],
      savedRevisionId: "rev1",
    });
    assert.equal(r.transition, "revision");
    // App's follow-up reconcileLiveTabIdentityPromotions calls promoteTabIdentity(a, promoted).
    assert.equal(s.promoteTabIdentity(a, promoted), false, "transient must already be promoted without duplicate recreation");
    assert.equal(s.getComposerTextForTab(promoted), "private");
    assert.equal(s.getComposerTextForTab(a), "");

    s.markComposerSent(promoted);
    assert.equal(s.getComposerTextForTab(promoted), "");

    const fresh = create("p-reload");
    fresh.adoptContext({ ...named, activationGeneration: 3, revision: 3, loadedRevisionId: "rev1" }, { tabs: [promoted] });
    assert.equal(fresh.getComposerTextForTab(promoted), "", "sent promoted text must not resurrect when reloading named revision");
    assert.equal(fresh.getComposerTextForTab(a), "");
  }

  // Case B: independently edited text right before named save survives reload, and later send retires both versions while preserving brand-new text typed after send.
  {
    const mem = memoryStorage();
    let clock = 2000;
    const create = (instanceId) => createWorkspaceDraftStore({ storage: () => mem.storage, now: () => ++clock, ...(instanceId ? { instanceId } : {}) });
    const s = create("p1");
    const a = blankTab("t1", "token-edit");
    const promoted = savedTab("t1", "/proj/edited.jsonl", "sid-edit", { organizationPromotedFromToken: "token-edit" });
    const named = makeOrg({ revision: 2, sourceNamedWorkspaceId: "n1", sourceNamedRevisionId: "rev-edit" });

    s.adoptContext(makeOrg(), { tabs: [a] });
    s.setComposerTextForTab(a, "initial text");
    s.adoptContext(named, {
      tabs: [promoted],
      previousTabs: [a],
      previousComposerEntries: [["t1", "independently edited"]],
      savedRevisionId: "rev-edit",
    });
    s.promoteTabIdentity(a, promoted);
    assert.equal(s.getComposerTextForTab(promoted), "independently edited");

    const reloadBeforeSend = create("p-before-send");
    reloadBeforeSend.adoptContext({ ...named, activationGeneration: 2, revision: 3, loadedRevisionId: "rev-edit" }, { tabs: [promoted] });
    assert.equal(reloadBeforeSend.getComposerTextForTab(promoted), "independently edited", "independently edited text must survive reload");

    s.markComposerSent(promoted);
    const reloadAfterSend = create("p-after-send");
    reloadAfterSend.adoptContext({ ...named, activationGeneration: 3, revision: 4, loadedRevisionId: "rev-edit" }, { tabs: [promoted] });
    assert.equal(reloadAfterSend.getComposerTextForTab(promoted), "", "sending edited promoted text must prevent revival");

    reloadAfterSend.setComposerTextForTab(promoted, "fresh after send");
    const reloadFreshEdit = create("p-fresh-edit");
    reloadFreshEdit.adoptContext({ ...named, activationGeneration: 3, revision: 4 }, { tabs: [promoted] });
    assert.equal(reloadFreshEdit.getComposerTextForTab(promoted), "fresh after send", "new text typed after send must be preserved");
  }

  // Case C: empty previousTabs falling back to promoted tabs preserves exact lineage.
  {
    const mem = memoryStorage();
    let clock = 3000;
    const create = (instanceId) => createWorkspaceDraftStore({ storage: () => mem.storage, now: () => ++clock, ...(instanceId ? { instanceId } : {}) });
    const s = create("p1");
    const a = blankTab("t1", "token-empty-prev");
    const promoted = savedTab("t1", "/proj/empty-prev.jsonl", "sid-empty-prev", { organizationPromotedFromToken: "token-empty-prev" });
    const named = makeOrg({ revision: 2, sourceNamedWorkspaceId: "n1", sourceNamedRevisionId: "rev-empty-prev" });

    s.adoptContext(makeOrg(), { tabs: [a] });
    s.setComposerTextForTab(a, "keep lineage");
    s.adoptContext(named, {
      tabs: [promoted],
      previousTabs: [],
      previousComposerEntries: [["t1", "keep lineage"]],
      savedRevisionId: "rev-empty-prev",
    });
    s.markComposerSent(promoted);

    const fresh = create("p-reload");
    fresh.adoptContext({ ...named, activationGeneration: 3, revision: 3, loadedRevisionId: "rev-empty-prev" }, { tabs: [promoted] });
    assert.equal(fresh.getComposerTextForTab(promoted), "", "empty previousTabs fallback must not fork lineage or resurrect sent text");
  }

  // Case D: another pane sends the transient text BEFORE this pane adopts named revision with stale UI text -> no revival, new text still works.
  {
    const mem = memoryStorage();
    let clock = 4000;
    const create = (instanceId) => createWorkspaceDraftStore({ storage: () => mem.storage, now: () => ++clock, ...(instanceId ? { instanceId } : {}) });
    const pane1 = create("pane-1");
    const pane2 = create("pane-2");
    const a = blankTab("t1", "token-split");
    const promoted = savedTab("t1", "/proj/split.jsonl", "sid-split", { organizationPromotedFromToken: "token-split" });
    const named = makeOrg({ revision: 2, sourceNamedWorkspaceId: "n1", sourceNamedRevisionId: "rev-split" });

    pane1.adoptContext(makeOrg(), { tabs: [a] });
    pane1.setComposerTextForTab(a, "sent by pane2");
    pane2.adoptContext(makeOrg(), { tabs: [a] });
    assert.equal(pane2.getComposerTextForTab(a), "sent by pane2");
    pane2.markComposerSent(a);

    pane1.adoptContext(named, {
      tabs: [promoted],
      previousTabs: [a],
      previousComposerEntries: [["t1", "sent by pane2"]],
      savedRevisionId: "rev-split",
    });
    pane1.promoteTabIdentity(a, promoted);
    // Even a subsequent stale unchanged flush under promoted identity must not resurrect sent text.
    pane1.setComposerTextForTab(promoted, "sent by pane2");
    assert.equal(pane1.getComposerTextForTab(promoted), "");

    const fresh = create("pane-reload");
    fresh.adoptContext({ ...named, activationGeneration: 3, revision: 3, loadedRevisionId: "rev-split" }, { tabs: [promoted] });
    assert.equal(fresh.getComposerTextForTab(promoted), "", "disposed transient sent on peer pane must never revive");

    pane1.setComposerTextForTab(promoted, "genuinely new text");
    assert.equal(pane1.getComposerTextForTab(promoted), "genuinely new text");
  }

  // Case E: stale pane on prior activation promotes in outgoing recovery without clobbering newer activation's working copy.
  {
    const mem = memoryStorage();
    let clock = 5000;
    const create = (instanceId) => createWorkspaceDraftStore({ storage: () => mem.storage, now: () => ++clock, ...(instanceId ? { instanceId } : {}) });
    const pane1 = create("pane-stale");
    const pane2 = create("pane-fresh");
    const a = blankTab("t1", "token-stale-pane");
    const promoted = savedTab("t1", "/proj/stale-pane.jsonl", "sid-stale", { organizationPromotedFromToken: "token-stale-pane" });

    pane1.adoptContext(makeOrg({ activationGeneration: 1, revision: 1 }), { tabs: [a] });
    pane1.setComposerTextForTab(a, "act1 text");
    pane2.adoptContext(makeOrg({ activationGeneration: 1, revision: 1 }), { tabs: [a] });
    pane2.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: 2, revision: 2 }), { tabs: [], previousTabs: [a] });
    pane2.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 3, revision: 3 }), { tabs: [promoted] });
    pane2.setComposerTextForTab(promoted, "act3 newer edit");

    // Stale pane1 (still on activation 1) adopts a named revision for activation 1 with late edit.
    pane1.adoptContext(
      makeOrg({ activationGeneration: 1, revision: 2, sourceNamedWorkspaceId: "n1", sourceNamedRevisionId: "rev-act1" }),
      { tabs: [promoted], previousTabs: [a], previousComposerEntries: [["t1", "act1 late edit"]], savedRevisionId: "rev-act1" },
    );

    const checkAct3 = create("pane-check-act3");
    checkAct3.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 3, revision: 3 }), { tabs: [promoted] });
    assert.equal(checkAct3.getComposerTextForTab(promoted), "act3 newer edit", "stale pane promotion must not overwrite act3 working copy");

    const checkRev1 = create("pane-check-rev1");
    checkRev1.adoptContext(
      makeOrg({ workspaceId: "ws-a", activationGeneration: 4, revision: 4, loadedRevisionId: "rev-act1" }),
      { tabs: [promoted] },
    );
    assert.equal(checkRev1.getComposerTextForTab(promoted), "act1 late edit", "stale pane late edit must be promoted cleanly into rev-act1");
  }
});

test("Sol R2 #2: actual api() GET coalescing scopes /api/health by boot and online generation, preserving dedup, error guards, and legacy fallback", async () => {
  // Part A: shared underlying deferred fetch across boots (refreshWebuiVersion + Retry)
  {
    const h = createFullIngressHarness();
    const healthResolvers = [];
    let healthRequests = 0;
    let serverOrg = makeOrg({ boot: "boot-B", activationGeneration: 1, revision: 1 });

    Object.assign(h, {
      inFlightGetRequests: new Map(),
      scopedModelsGetKey: () => "",
      apiUncached: async (url) => {
        if (url === "/api/tabs") {
          return {
            ok: true,
            data: {
              tabs: [],
              historyBoot: serverOrg.boot,
              organization: { ...serverOrg },
              complete: true,
            },
          };
        }
        if (url === "/api/health") {
          healthRequests += 1;
          const idx = healthRequests;
          return new Promise((resolve, reject) => {
            healthResolvers.push({ idx, resolve, reject });
          });
        }
        throw new Error(`Unexpected url: ${url}`);
      },
    });
    vm.runInContext(extractAppFunction(APP_JS_SOURCE, "async function api("), h);

    // 1) Two overlapping callers BEFORE boot-B legitimately coalesce to ONE underlying fetch.
    const oldVersion = h.refreshWebuiVersion({ force: true });
    const oldRetry = h.retryServerConnection();
    await flushMicrotasks();
    assert.equal(healthRequests, 1, "same-generation health callers must still deduplicate");

    // 2) Authoritative /api/tabs adopts boot-B while request #1 is still pending.
    await h.refreshTabs({ selectStored: true });
    assert.equal(h.serverBootIdentity, "boot-B");

    // 3) Fresh refreshWebuiVersion AND Retry started AFTER boot-B MUST NOT join request #1,
    //    but DO coalesce with each other on request #2.
    const freshVersion = h.refreshWebuiVersion({ force: true });
    const freshRetry = h.retryServerConnection();
    await flushMicrotasks();
    assert.equal(healthRequests, 2, "post-boot-B health callers must start a fresh underlying request instead of joining pre-boot-B request");

    // Resolve fresh request #2 with boot-B, THEN resolve stale request #1 with old boot-A + omp!
    healthResolvers[1].resolve({ bootIdentity: "boot-B", agent: "pi", webuiVersion: "current", piVersion: "1.2.0" });
    await Promise.all([freshVersion, freshRetry]);
    healthResolvers[0].resolve({ bootIdentity: "boot-A", agent: "omp", webuiVersion: "oldVersion", piVersion: "0.0.1" });
    await Promise.all([oldVersion, oldRetry]);

    assert.equal(h.serverBootIdentity, "boot-B", "old coalesced health must not replace boot-B");
    assert.equal(h.retiredServerBootIdentities.size, 0, "old coalesced health must not retire boot-B");
    assert.equal(h.agentBackend, "pi", "old coalesced health must not overwrite backend");
    assert.equal(h.webuiVersion, "current", "old coalesced health must not overwrite webuiVersion");

    // 4) Stale pre-online error vs fresh failure guard through actual api():
    const staleRetryErr = h.retryServerConnection();
    await flushMicrotasks();
    assert.equal(healthRequests, 3);
    // Advance online observation via fresh tabs read before request #3 fails.
    serverOrg = makeOrg({ boot: "boot-B", activationGeneration: 1, revision: 2 });
    await h.refreshTabs();
    h.backendOffline = false;
    const freshRetryAfterOnline = h.retryServerConnection();
    await flushMicrotasks();
    assert.equal(healthRequests, 4, "post-online Retry must not join pre-online failing health request");
    healthResolvers[2].reject(new Error("old network error"));
    await staleRetryErr;
    assert.equal(h.backendOffline, false, "stale pre-online health error must not mark backend offline");

    // Genuine failure on fresh request #4 DOES mark backend offline.
    healthResolvers[3].reject(new Error("real offline"));
    await freshRetryAfterOnline;
    assert.equal(h.backendOffline, true, "fresh health error must mark backend offline");

    // 5) Genuine external restart after boot-B (boot-C) IS accepted and retires boot-B.
    const restartCheck = h.refreshWebuiVersion({ force: true });
    await flushMicrotasks();
    assert.equal(healthRequests, 5);
    healthResolvers[4].resolve({ bootIdentity: "boot-C", agent: "pi", webuiVersion: "3.0.0", piVersion: "2.0.0" });
    await restartCheck;
    assert.equal(h.serverBootIdentity, "boot-C");
    assert.equal(h.retiredServerBootIdentities.has("boot-B"), true);
    assert.equal(h.webuiVersion, "3.0.0");
  }

  // Part B: legacy bootless server fallback through actual api()
  {
    const h = createFullIngressHarness();
    const healthResolvers = [];
    let healthRequests = 0;
    Object.assign(h, {
      inFlightGetRequests: new Map(),
      scopedModelsGetKey: () => "",
      apiUncached: async (url) => {
        if (url === "/api/tabs") {
          return { ok: true, data: { tabs: [] } };
        }
        if (url === "/api/health") {
          healthRequests += 1;
          return new Promise((resolve, reject) => { healthResolvers.push({ resolve, reject }); });
        }
        throw new Error(`Unexpected url: ${url}`);
      },
    });
    vm.runInContext(extractAppFunction(APP_JS_SOURCE, "async function api("), h);

    // Same-generation legacy bootless calls dedup.
    const legacyA = h.refreshWebuiVersion({ force: true });
    const legacyA2 = h.refreshWebuiVersion({ force: true });
    await flushMicrotasks();
    assert.equal(healthRequests, 1);

    // Authoritative legacy tabs load advances onlineSeq.
    await h.refreshTabs({ selectStored: true });

    // Fresh legacy refresh starts request #2 instead of joining stale pre-online request #1.
    const legacyB = h.refreshWebuiVersion({ force: true });
    await flushMicrotasks();
    assert.equal(healthRequests, 2);

    healthResolvers[1].resolve({ agent: "pi", webuiVersion: "1.5.0" });
    await legacyB;
    healthResolvers[0].resolve({ agent: "omp", webuiVersion: "0.1.0" });
    await Promise.all([legacyA, legacyA2]);

    assert.equal(h.webuiVersion, "1.5.0", "stale bootless health must not overwrite newer legacy version");
    assert.equal(h.agentBackend, "pi", "stale bootless health must not overwrite legacy backend");
  }
});

test("Sol R1 #3: handleWorkspaceSwitchTabClosingEvent enforces outgoing scope on shared servers, rejects stale/forward/unscoped payloads before any effect, and preserves legacy/unsupported behavior", async () => {
  // Part A: shared server (organization supported)
  {
    let serverOrg = makeOrg({ boot: "boot-1", workspaceId: "ws-a", activationGeneration: 1, revision: 1 });
    let serverTabs = [savedTab("t1", "/proj/a.jsonl", "sid-a")];
    const h = createFullIngressHarness({
      apiHandler: async (url) => {
        if (url === "/api/tabs") {
          return {
            ok: true,
            data: {
              tabs: serverTabs.map((t) => ({ ...t })),
              historyBoot: serverOrg.boot,
              organization: { ...serverOrg },
              complete: true,
            },
          };
        }
        return { ok: true, data: {} };
      },
    });

    const orgA1 = { ...serverOrg };
    await h.refreshTabs();

    // Switch to ws-b activation 2 revision 2 with active tab t1 and unsent text.
    const orgB2 = makeOrg({ boot: "boot-1", workspaceId: "ws-b", activationGeneration: 2, revision: 2 });
    serverOrg = { ...orgB2 };
    serverTabs = [savedTab("t1", "/proj/b.jsonl", "sid-b")];
    await h.refreshTabs();
    h.setActiveTabId("t1");
    h.syncPromptInputOwner();
    h.elements.promptInput.value = "unsent B2 draft";
    h.composerStore.setDraft("t1", "unsent B2 draft");
    h.lastObservedTabById.set("t1", serverTabs[0]);

    const undoBefore = h.undoInvalidations;
    const closedBefore = h.sessionEventsClosed;

    // 1) Unscoped real-like event on shared server -> rejected BEFORE any effect.
    await h.handleWorkspaceSwitchTabClosingEvent({
      type: "webui_tab_closing",
      tabId: "t1",
      tabTitle: "Prev",
      reason: "workspace_switch",
    });
    // 2) Stale prior activation A1 wire payload -> rejected BEFORE any effect.
    await h.handleWorkspaceSwitchTabClosingEvent({
      type: "webui_tab_closing",
      tabId: "t1",
      tabTitle: "Prev",
      reason: "workspace_switch",
      boot: "boot-1",
      organization: orgA1,
    });
    // 3) Stale same-activation lower revision -> rejected BEFORE any effect.
    await h.handleWorkspaceSwitchTabClosingEvent({
      type: "webui_tab_closing",
      tabId: "t1",
      tabTitle: "Prev",
      reason: "workspace_switch",
      boot: "boot-1",
      organization: makeOrg({ boot: "boot-1", workspaceId: "ws-b", activationGeneration: 2, revision: 1 }),
    });
    // 4) Forward mismatched activation C3 (act 3 > act 2) -> rejected BEFORE any effect.
    await h.handleWorkspaceSwitchTabClosingEvent({
      type: "webui_tab_closing",
      tabId: "t1",
      tabTitle: "Future",
      reason: "workspace_switch",
      boot: "boot-1",
      organization: makeOrg({ boot: "boot-1", workspaceId: "ws-c", activationGeneration: 3, revision: 1 }),
    });
    // 5) Forward mismatched boot / catalog / workspace -> rejected BEFORE any effect.
    await h.handleWorkspaceSwitchTabClosingEvent({
      type: "webui_tab_closing",
      tabId: "t1",
      tabTitle: "Other Boot",
      reason: "workspace_switch",
      boot: "boot-2",
      organization: makeOrg({ boot: "boot-2", workspaceId: "ws-b", activationGeneration: 2, revision: 2 }),
    });
    await h.handleWorkspaceSwitchTabClosingEvent({
      type: "webui_tab_closing",
      tabId: "t1",
      tabTitle: "Other Cat",
      reason: "workspace_switch",
      boot: "boot-1",
      organization: makeOrg({ boot: "boot-1", catalogId: "cat-other", workspaceId: "ws-b", activationGeneration: 2, revision: 2 }),
    });
    await h.handleWorkspaceSwitchTabClosingEvent({
      type: "webui_tab_closing",
      tabId: "t1",
      tabTitle: "Wrong WS",
      reason: "workspace_switch",
      boot: "boot-1",
      organization: makeOrg({ boot: "boot-1", workspaceId: "ws-other", activationGeneration: 2, revision: 2 }),
    });
    // 6) Inconsistent boot vs organization.boot or malformed organization -> rejected BEFORE any effect.
    await h.handleWorkspaceSwitchTabClosingEvent({
      type: "webui_tab_closing",
      tabId: "t1",
      tabTitle: "Bad Boot",
      reason: "workspace_switch",
      boot: "boot-other",
      organization: orgB2,
    });
    await h.handleWorkspaceSwitchTabClosingEvent({
      type: "webui_tab_closing",
      tabId: "t1",
      tabTitle: "Malformed",
      reason: "workspace_switch",
      boot: "boot-1",
      organization: { boot: "boot-1" },
    });

    assert.equal(h.undoInvalidations, undoBefore, "mismatched/unscoped closing events must not invalidate Undo");
    assert.equal(h.sessionEventsClosed, closedBefore, "mismatched/unscoped closing events must not close active stream");
    assert.equal(h.workspaceSwitchRecoveryTimer, null, "mismatched/unscoped closing events must not schedule recovery timer");
    assert.equal(h.lastObservedTabById.has("t1"), true, "mismatched/unscoped closing events must not evict live tab tracking");
    assert.equal(h.workspaceDraftStore.getComposerTextForTab(serverTabs[0]), "", "mismatched/unscoped closing events must not capture current draft");

    // 7) Genuine current outgoing wire payload (matching boot + organization B2) -> ACCEPTED!
    await h.handleWorkspaceSwitchTabClosingEvent({
      type: "webui_tab_closing",
      tabId: "t1",
      tabTitle: "Current B2",
      reason: "workspace_switch",
      boot: "boot-1",
      organization: orgB2,
    });
    clearTimeout(h.workspaceSwitchRecoveryTimer);
    assert.equal(h.undoInvalidations, undoBefore + 1, "genuine outgoing workspace_switch closing must invalidate Undo");
    assert.equal(h.sessionEventsClosed, closedBefore + 1, "genuine outgoing workspace_switch closing must close active stream");
    assert.equal(h.lastObservedTabById.has("t1"), false, "genuine outgoing workspace_switch closing must clear closed tab observation");
    assert.equal(h.workspaceDraftStore.getComposerTextForTab(serverTabs[0]), "unsent B2 draft", "genuine outgoing workspace_switch closing must capture outgoing draft");
  }

  // Part B: older / unsupported server (--no-session / OMP / legacy without organization)
  {
    const h = createFullIngressHarness({
      apiHandler: async (url) => {
        if (url === "/api/tabs") {
          return { ok: true, data: { tabs: [{ id: "t-leg", title: "Legacy" }], historyBoot: "boot-leg" } };
        }
        return { ok: true, data: {} };
      },
    });
    await h.refreshTabs();
    h.setActiveTabId("t-leg");
    assert.equal(h.isWorkspaceOrganizationSupported(), false);

    // Mismatched boot on unsupported server is rejected safely.
    const undoStart = h.undoInvalidations;
    const closedStart = h.sessionEventsClosed;
    await h.handleWorkspaceSwitchTabClosingEvent({
      type: "webui_tab_closing",
      tabId: "t-leg",
      tabTitle: "Legacy",
      reason: "workspace_switch",
      boot: "boot-other",
    });
    assert.equal(h.undoInvalidations, undoStart);
    assert.equal(h.sessionEventsClosed, closedStart);

    // Matching boot on unsupported server (OMP / --no-session) is accepted.
    await h.handleWorkspaceSwitchTabClosingEvent({
      type: "webui_tab_closing",
      tabId: "t-leg",
      tabTitle: "Legacy",
      reason: "workspace_switch",
      boot: "boot-leg",
    });
    clearTimeout(h.workspaceSwitchRecoveryTimer);
    h.workspaceSwitchRecoveryTimer = null;
    assert.equal(h.undoInvalidations, undoStart + 1);
    assert.equal(h.sessionEventsClosed, closedStart + 1);

    // Older server with neither boot nor organization is still accepted.
    await h.handleWorkspaceSwitchTabClosingEvent({
      type: "webui_tab_closing",
      tabId: "t-leg",
      tabTitle: "Legacy",
      reason: "workspace_switch",
    });
    clearTimeout(h.workspaceSwitchRecoveryTimer);
    assert.equal(h.undoInvalidations, undoStart + 2);
    assert.equal(h.sessionEventsClosed, closedStart + 2);
  }
});

test("Sol R2 promotion: stale pane unchanged capture after delayed A1 named-save + promoteTabIdentity never resurrects sent text in either send order, while preserving genuine late edits and A3", () => {
  for (const order of ["before", "after"]) {
    const mem = memoryStorage();
    let clock = 1000;
    const create = (instanceId) => createWorkspaceDraftStore({ storage: () => mem.storage, now: () => ++clock, instanceId });
    const stale = create("stale");
    const peer = create("peer");
    const current = create("current");
    const a = blankTab("t1", "token1");
    const saved = savedTab("t1", "/proj/verified.jsonl", "sid", { organizationPromotedFromToken: "token1" });
    const named = makeOrg({ revision: 2, sourceNamedWorkspaceId: "n1", sourceNamedRevisionId: "rev1" });
    const newer = makeOrg({ activationGeneration: 3, revision: 3 });

    stale.adoptContext(makeOrg(), { tabs: [a] });
    stale.setComposerTextForTab(a, "private");
    peer.adoptContext(makeOrg(), { tabs: [a] });
    assert.equal(peer.getComposerTextForTab(a), "private");
    if (order === "before") {
      peer.markComposerSent(a);
    }

    current.adoptContext(makeOrg(), { tabs: [a] });
    current.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: 2, revision: 2 }), { tabs: [], previousTabs: [a] });
    current.adoptContext(newer, { tabs: [saved] });
    current.setComposerTextForTab(saved, "independent");

    stale.adoptContext(named, {
      tabs: [saved],
      previousTabs: [a],
      previousComposerEntries: [["t1", "private"]],
      savedRevisionId: "rev1",
    });
    stale.promoteTabIdentity(a, saved);

    if (order === "after") {
      peer.markComposerSent(a);
      stale.mergeExternalStorageChange();
    }

    assert.equal(stale.getComposerTextForTab(saved), "", `order=${order}: saved composer must be empty before capture`);
    stale.captureWorkingCopy({ tabs: [saved], composerEntries: [["t1", "private"]] });
    assert.equal(stale.getComposerTextForTab(saved), "", `order=${order}: unchanged captureWorkingCopy must not resurrect sent text`);
    assert.equal(stale.setComposerTextForTab(saved, "private"), false, `order=${order}: unchanged setComposerTextForTab must not resurrect sent text`);
    assert.equal(stale.getComposerTextForTab(saved), "", `order=${order}: composer must stay empty after unchanged write`);

    const check = create("fresh");
    check.adoptContext(newer, { tabs: [saved] });
    assert.equal(check.getComposerTextForTab(saved), "independent", `order=${order}: A3 independent text must remain intact`);
    assert.deepEqual(
      check.getRecoverableTextSnapshot().filter((x) => x.text === "private").map((x) => x.kind),
      [],
      `order=${order}: fresh storage must contain no revived sent text`,
    );

    const checkNamed = create("fresh-named");
    checkNamed.adoptContext(
      makeOrg({ activationGeneration: 4, revision: 4, loadedRevisionId: "rev1" }),
      { tabs: [saved] },
    );
    assert.equal(checkNamed.getComposerTextForTab(saved), "", `order=${order}: loading rev1 from fresh storage must not resurrect sent text`);

    // Genuine late edit control on stale pane after send must still be preserved in A1 recovery without disturbing A3.
    const lateText = `genuine late edit (${order})`;
    stale.captureWorkingCopy({ tabs: [saved], composerEntries: [["t1", lateText]] });
    assert.equal(stale.getComposerTextForTab(saved), lateText, `order=${order}: genuine late edit must be captured`);

    const checkAfterLate = create("fresh-after-late");
    checkAfterLate.adoptContext(newer, { tabs: [saved] });
    assert.equal(checkAfterLate.getComposerTextForTab(saved), "independent", `order=${order}: genuine A1 late edit must not overwrite A3`);
    const snapshot = checkAfterLate.getRecoverableTextSnapshot();
    assert.deepEqual(
      snapshot.filter((x) => x.text === "private").map((x) => x.kind),
      [],
      `order=${order}: sent text must remain absent after genuine late edit`,
    );
    assert.deepEqual(
      snapshot.filter((x) => x.text === lateText).map((x) => x.kind),
      ["outgoing-composer"],
      `order=${order}: genuine late edit must survive in fresh storage outgoing recovery`,
    );
  }
});

test("Sol R2 promotion controls: coalesced recoveries, partial non-empty recovery with previousTabs fallback, and cross-activation snapshotAutomaticDraft isolation", () => {
  // Control 1: coalesced A1 + A3 outgoing recovery promoted on stale A1 preserves A3 copy, removes duplicate transient on A1, and suppresses after send.
  {
    const mem = memoryStorage();
    let clock = 2000;
    const create = (instanceId) => createWorkspaceDraftStore({ storage: () => mem.storage, now: () => ++clock, instanceId });
    const stale = create("stale-coal");
    const peer = create("peer-coal");
    const current = create("current-coal");
    const a = blankTab("t1", "token-coal");
    const saved = savedTab("t1", "/proj/coal.jsonl", "sid-coal", { organizationPromotedFromToken: "token-coal" });

    stale.adoptContext(makeOrg({ activationGeneration: 1, revision: 1 }), { tabs: [a] });
    stale.setComposerTextForTab(a, "shared-transient");
    peer.adoptContext(makeOrg({ activationGeneration: 1, revision: 1 }), { tabs: [a] });
    assert.equal(peer.getComposerTextForTab(a), "shared-transient");

    // Current switches A1 -> B2 -> A3 (restoring same unchanged version via automatic draft so A1 & A3 coalesce) -> B4 -> A5 (independent).
    current.adoptContext(makeOrg({ activationGeneration: 1, revision: 1 }), { tabs: [a] });
    current.adoptContext(
      makeOrg({ workspaceId: "ws-b", activationGeneration: 2, revision: 2 }),
      {
        tabs: [],
        previousTabs: [a],
        savedAutomaticDraft: true,
        automaticDraft: { revisionId: "auto-a1", originWorkspaceId: "ws-init", originActivationGeneration: 1 },
      },
    );
    current.adoptContext(
      makeOrg({ workspaceId: "ws-init", activationGeneration: 3, revision: 3, loadedRevisionId: "auto-a1", loadedOriginActivationGeneration: 1 }),
      { tabs: [a] },
    );
    assert.equal(current.getComposerTextForTab(a), "shared-transient");
    current.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: 4, revision: 4 }), { tabs: [], previousTabs: [a] });
    const a5 = makeOrg({ workspaceId: "ws-init", activationGeneration: 5, revision: 5 });
    current.adoptContext(a5, { tabs: [saved] });
    current.setComposerTextForTab(saved, "a5-independent");

    // Confirm A1 and A3 actually coalesced into a single recovery record before promotion.
    const rawBefore = JSON.parse(mem.storage.getItem(WORKSPACE_DRAFT_STORAGE_KEY));
    const recListBefore = Object.values(rawBefore.catalogs["cat-1"].outgoingRecoveries);
    assert.equal(recListBefore.length, 1, "A1 and A3 unchanged copies must coalesce before stale promotion");
    assert.deepEqual(recListBefore[0].activations.map((x) => x.activationGeneration), [1, 3]);

    // Stale A1 promotes via delayed named save + promoteTabIdentity.
    stale.adoptContext(
      makeOrg({ activationGeneration: 1, revision: 2, sourceNamedWorkspaceId: "n1", sourceNamedRevisionId: "rev-coal" }),
      { tabs: [saved], previousTabs: [a], previousComposerEntries: [["t1", "shared-transient"]], savedRevisionId: "rev-coal" },
    );
    stale.promoteTabIdentity(a, saved);

    // Before send: A1 is forked with only saved identity (no duplicate transient), A3 still retains its transient copy, A5 stays independent.
    const rawMid = JSON.parse(mem.storage.getItem(WORKSPACE_DRAFT_STORAGE_KEY));
    const recsMid = rawMid.catalogs["cat-1"].outgoingRecoveries;
    const a1Rec = recsMid["ws-init\u00001"];
    const a3Rec = recsMid["ws-init\u00003"];
    assert.ok(a1Rec, "A1 must fork into its own recovery on promotion");
    assert.ok(a3Rec, "A3 coalesced sibling must remain preserved");
    assert.deepEqual(Object.keys(a1Rec.composerRefs), [resolveTabConversationIdentity(saved).key], "A1 recovery must not retain duplicate transient key");
    assert.deepEqual(Object.keys(a3Rec.composerRefs), [resolveTabConversationIdentity(a).key], "A3 recovery must keep its own transient copy");

    // Peer sends A1's lineage after coalesced promotion; stale unchanged capture must not resurrect it.
    peer.markComposerSent(a);
    stale.mergeExternalStorageChange();
    assert.equal(stale.getComposerTextForTab(saved), "");
    stale.captureWorkingCopy({ tabs: [saved], composerEntries: [["t1", "shared-transient"]] });
    assert.equal(stale.getComposerTextForTab(saved), "", "unchanged capture after coalesced promotion + send must not resurrect");

    const check = create("fresh-coal");
    check.adoptContext(a5, { tabs: [saved] });
    assert.equal(check.getComposerTextForTab(saved), "a5-independent");
    assert.deepEqual(
      check.getRecoverableTextSnapshot().filter((x) => x.text === "shared-transient").map((x) => x.kind),
      [],
      "sent coalesced lineage must not survive or revive in fresh storage",
    );

    // Genuine late edit on stale A1 after send still persists into A1 recovery without touching A5.
    stale.captureWorkingCopy({ tabs: [saved], composerEntries: [["t1", "a1-late-after-send"]] });
    const checkLate = create("fresh-coal-late");
    checkLate.adoptContext(a5, { tabs: [saved] });
    assert.equal(checkLate.getComposerTextForTab(saved), "a5-independent");
    assert.deepEqual(
      checkLate.getRecoverableTextSnapshot().filter((x) => x.text === "a1-late-after-send").map((x) => x.kind),
      ["outgoing-composer"],
    );
  }

  // Control 2: coalesced A1 + A3 where stale A1 promotes and edits WITHOUT peer send preserves A3 untouched.
  {
    const mem = memoryStorage();
    let clock = 2500;
    const create = (instanceId) => createWorkspaceDraftStore({ storage: () => mem.storage, now: () => ++clock, instanceId });
    const stale = create("stale-edit");
    const current = create("current-edit");
    const a = blankTab("t1", "token-edit");
    const saved = savedTab("t1", "/proj/edit.jsonl", "sid-edit", { organizationPromotedFromToken: "token-edit" });

    stale.adoptContext(makeOrg({ activationGeneration: 1, revision: 1 }), { tabs: [a] });
    stale.setComposerTextForTab(a, "v1-text");

    current.adoptContext(makeOrg({ activationGeneration: 1, revision: 1 }), { tabs: [a] });
    current.adoptContext(
      makeOrg({ workspaceId: "ws-b", activationGeneration: 2, revision: 2 }),
      {
        tabs: [],
        previousTabs: [a],
        savedAutomaticDraft: true,
        automaticDraft: { revisionId: "auto-edit-a1", originWorkspaceId: "ws-init", originActivationGeneration: 1 },
      },
    );
    current.adoptContext(
      makeOrg({ workspaceId: "ws-init", activationGeneration: 3, revision: 3, loadedRevisionId: "auto-edit-a1", loadedOriginActivationGeneration: 1 }),
      { tabs: [a] },
    );
    current.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: 4, revision: 4 }), { tabs: [], previousTabs: [a] });
    const a5 = makeOrg({ workspaceId: "ws-init", activationGeneration: 5, revision: 5 });
    current.adoptContext(a5, { tabs: [saved] });
    current.setComposerTextForTab(saved, "a5-edit-indep");

    stale.adoptContext(
      makeOrg({ activationGeneration: 1, revision: 2, sourceNamedWorkspaceId: "n1", sourceNamedRevisionId: "rev-edit" }),
      { tabs: [saved], previousTabs: [a], previousComposerEntries: [["t1", "v1-text"]], savedRevisionId: "rev-edit" },
    );
    stale.promoteTabIdentity(a, saved);
    stale.setComposerTextForTab(saved, "a1-v2-late");

    const check = create("fresh-edit");
    check.adoptContext(a5, { tabs: [saved] });
    assert.equal(check.getComposerTextForTab(saved), "a5-edit-indep");
    const recItems = check.getRecoverableTextSnapshot().filter((x) => x.kind === "outgoing-composer");
    assert.equal(recItems.some((x) => x.text === "a1-v2-late" && x.id.startsWith("ws-init\u00001:")), true, "A1 late edit must be stored under A1");
    assert.equal(recItems.some((x) => x.text === "v1-text" && x.id.startsWith("ws-init\u00001:")), false, "A1 must not retain stale duplicate transient v1");
    assert.equal(recItems.some((x) => x.text === "v1-text" && x.id.startsWith("ws-init\u00003:")), true, "A3 coalesced copy must remain intact");
  }

  // Control 3: non-empty A1 recovery (another unsent tab keeps recovery alive) + empty previousTabs fallback after peer send.
  {
    const mem = memoryStorage();
    let clock = 3000;
    const create = (instanceId) => createWorkspaceDraftStore({ storage: () => mem.storage, now: () => ++clock, instanceId });
    const stale = create("stale-partial");
    const peer = create("peer-partial");
    const current = create("current-partial");
    const a = blankTab("t1", "token-part");
    const t2 = blankTab("t2", "token-other");
    const saved = savedTab("t1", "/proj/part.jsonl", "sid-part", { organizationPromotedFromToken: "token-part" });
    const named = makeOrg({ revision: 2, sourceNamedWorkspaceId: "n1", sourceNamedRevisionId: "rev-part" });
    const newer = makeOrg({ activationGeneration: 3, revision: 3 });

    stale.adoptContext(makeOrg(), { tabs: [a, t2] });
    stale.setComposerTextForTab(a, "private-part");
    stale.setComposerTextForTab(t2, "keep-other-tab");
    peer.adoptContext(makeOrg(), { tabs: [a, t2] });
    peer.markComposerSent(a);

    current.adoptContext(makeOrg(), { tabs: [a, t2] });
    current.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: 2, revision: 2 }), { tabs: [], previousTabs: [a, t2] });
    current.adoptContext(newer, { tabs: [saved] });
    current.setComposerTextForTab(saved, "a3-part-indep");

    // Stale adopts named save with empty previousTabs fallback while A1 recovery exists for t2 only.
    stale.adoptContext(named, {
      tabs: [saved, t2],
      previousTabs: [],
      previousComposerEntries: [["t1", "private-part"], ["t2", "keep-other-tab"]],
      savedRevisionId: "rev-part",
    });
    stale.captureWorkingCopy({ tabs: [saved, t2], composerEntries: [["t1", "private-part"], ["t2", "keep-other-tab"]] });

    const check = create("fresh-partial");
    check.adoptContext(newer, { tabs: [saved] });
    assert.equal(check.getComposerTextForTab(saved), "a3-part-indep");
    const snap = check.getRecoverableTextSnapshot();
    assert.deepEqual(snap.filter((x) => x.text === "private-part").map((x) => x.kind), []);
    assert.equal(
      snap.some((x) => x.kind === "outgoing-composer" && x.text === "keep-other-tab" && x.id.startsWith("ws-init\u00001:")),
      true,
      "unrelated unsent tab in A1 recovery must remain intact",
    );
  }

  // Control 4: promoting an older activation (A1) via snapshotAutomaticDraft while pane is active on A3 must NOT suppress A3's own edits.
  {
    const mem = memoryStorage();
    let clock = 4000;
    const create = (instanceId) => createWorkspaceDraftStore({ storage: () => mem.storage, now: () => ++clock, instanceId });
    const pane = create("active-a3");
    const a = blankTab("t1", "token-cross-act");
    const saved = savedTab("t1", "/proj/cross-act.jsonl", "sid-cross-act");

    pane.adoptContext(makeOrg({ activationGeneration: 1, revision: 1 }), { tabs: [a] });
    pane.setComposerTextForTab(a, "retyped-in-a3");
    pane.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: 2, revision: 2 }), { tabs: [], previousTabs: [a] });
    const a3 = makeOrg({ workspaceId: "ws-init", activationGeneration: 3, revision: 3 });
    pane.adoptContext(a3, { tabs: [saved] });
    assert.equal(pane.getComposerTextForTab(saved), "");

    // Snapshot automatic draft for older activation 1 with verified outgoing promotion while active on activation 3.
    pane.snapshotAutomaticDraft("auto-a1-promo", {
      originWorkspaceId: "ws-init",
      originActivationGeneration: 1,
      outgoingPromotions: [{ tabId: "t1", previousToken: "token-cross-act", target: saved.organizationTarget }],
    });

    // User legitimately types the same string in A3; A1's promotion must not have polluted A3's displayed knowledge.
    pane.captureWorkingCopy({ tabs: [saved], composerEntries: [["t1", "retyped-in-a3"]] });
    assert.equal(pane.getComposerTextForTab(saved), "retyped-in-a3", "A1 outgoing promotion must not suppress genuine A3 typing");

    const check = create("fresh-cross-act");
    check.adoptContext(a3, { tabs: [saved] });
    assert.equal(check.getComposerTextForTab(saved), "retyped-in-a3");
  }
});
