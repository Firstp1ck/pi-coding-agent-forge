import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { test } from "node:test";
import { createAttentionScheduler, createHistoryVersionWatcher } from "../public/session-attention-scheduler.mjs";
import { createSessionEventStream } from "../public/platform-event-stream.mjs";
import { createSessionOrganizationSync, normalizeOrganizationTarget, stripWireTarget } from "../public/session-organization-sync.mjs";
import {
  evaluateBootObservation,
  evaluateSidebarContextTransition,
  isStaleHealthProbeResult,
  normalizeSidebarOrganizationContext,
  sameSidebarContextScope,
  sidebarCatalogKey,
  sidebarContextScopeKey,
} from "../public/sidebar-context-policy.mjs";
import { normalizeWorkspaceOrganizationContext } from "../public/workspace-draft-store.mjs";

const appSource = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");

function extractFunction(name) {
  const start = appSource.search(new RegExp(`^(?:async )?function ${name}\\(`, "m"));
  assert.ok(start >= 0, `expected function ${name} in public/app.js`);
  const end = appSource.indexOf("\n}", start);
  assert.ok(end > start, `expected closing brace for ${name}`);
  return appSource.slice(start, end + 2);
}

const extracted = [
  "isSessionEventStreamOpen",
  "isHistoryVersionWatcherWanted",
  "syncTabPolling",
  "isComposerInputOwned",
  "syncComposerInputOwnership",
  "sanitizeInitialStartupFailureMessage",
  "renderServerOfflinePanel",
  "syncServerOfflinePanelVisibility",
  "setInitialStartupFailure",
  "setBackendOffline",
  "retryServerConnection",
  "initialTabId",
  "isSidebarOrganizationShared",
  "isSidebarOrganizationReadOnly",
  "browserRetiredBootSets",
  "isBrowserBootRetired",
  "retireBrowserBoot",
  "recordBrowserOnlineObservation",
  "recordAcceptedSidebarContext",
  "captureBrowserContextRequestToken",
  "evaluateIncomingBrowserOrganizationContext",
  "evaluateIncomingBrowserBoot",
  "isStaleBrowserHealthFailure",
  "currentSidebarOrganizationScopeKey",
  "isSidebarOrganizationScopeStale",
  "sameOrganizationContextScope",
  "handleWorkspaceOrganizationChanged",
  "handleSessionOrganizationContextDrift",
  "handleSessionOrganizationChangedEvent",
  "handleSidebarOrganizationStreamGreeting",
  "handleSessionHistoryStreamGreeting",
  "reconcileSidebarOrganizationOnForeground",
  "refreshSavedSessions",
  "latestHistoryRead",
  "loadSavedSessions",
  "handleSessionHistoryChanged",
  "newerHistoryVersion",
  "completeCriticalStartupRefresh",
  "prefetchInactiveTabCommandCatalogs",
  "refreshTabs",
  "refreshTabsDuringStartup",
  "startStartupTabsCatalog",
  "waitForActiveStartupTabs",
  "loadTabsForInitialize",
  "hasDistinctInteractiveFocus",
  "initializeTabs",
  "recoverFailedInitialStartupFromForeground",
  "reconcileForegroundState",
  "noteRecentFullRefresh",
  "scheduleForegroundReconcile",
  "reconcileAfterExternalBootChange",
  "noteServerBootIdentity",
  "handleSessionStreamOpen",
  "connectEvents",
].map(extractFunction).join("\n\n");

class FakeClock {
  now = 0;
  nextId = 1;
  timers = new Map();

  setTimeout = (fn, delay = 0) => {
    const id = this.nextId++;
    this.timers.set(id, { fn, at: this.now + Math.max(0, Number(delay) || 0) });
    return id;
  };

  clearTimeout = (id) => {
    this.timers.delete(id);
  };

  async tick(ms) {
    const end = this.now + ms;
    await flushMicrotasks();
    for (let steps = 0; ; steps += 1) {
      assert.ok(steps < 2000, "timer progression must remain bounded");
      const due = [...this.timers.entries()]
        .filter(([, entry]) => entry.at <= end)
        .sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!due) break;
      const [id, entry] = due;
      this.now = entry.at;
      this.timers.delete(id);
      entry.fn();
      await flushMicrotasks();
    }
    this.now = end;
    await flushMicrotasks();
  }
}

async function flushMicrotasks(rounds = 8) {
  for (let i = 0; i < rounds; i += 1) await Promise.resolve();
}

class FakeHTMLElement {
  constructor({ tagName = "DIV", isConnected = true, hidden = false, inert = false, parentElement = null } = {}) {
    this.tagName = tagName;
    this.isConnected = isConnected;
    this.hidden = hidden;
    this.inert = inert;
    this.parentElement = parentElement;
    this.dataset = {};
  }

  closest(selector) {
    const checksHidden = selector.includes("[hidden]");
    const checksInert = selector.includes("[inert]");
    let node = this;
    while (node) {
      if ((checksHidden && node.hidden) || (checksInert && node.inert)) return node;
      node = node.parentElement || null;
    }
    return null;
  }
}

function createHarness(t, {
  urlTabId = null,
  storedTabId = null,
  reloadView = null,
  usesSessionShelves = true,
  withSync = true,
  initialVisible = true,
} = {}) {
  const clock = new FakeClock();
  t.mock.method(Date, "now", () => clock.now);

  const apiLog = [];
  const commandLog = [];
  const eventsLog = [];
  const serverActionResets = [];
  const connectEventsLog = [];
  const refreshAllLog = [];
  const savedWorkspacesRefreshes = [];
  const focusPromptInputCalls = [];
  const documentElement = new FakeHTMLElement({ tagName: "HTML" });
  const documentBody = new FakeHTMLElement({ tagName: "BODY", parentElement: documentElement });
  documentBody.classList = (() => {
    const set = new Set();
    return {
      add: (name) => set.add(name),
      remove: (name) => set.delete(name),
      contains: (name) => set.has(name),
      toggle: (name, force) => {
        if (force === undefined) {
          if (set.has(name)) { set.delete(name); return false; }
          set.add(name); return true;
        }
        if (force) { set.add(name); return true; }
        set.delete(name); return false;
      },
    };
  })();
  const server = {
    health: { bootIdentity: "boot-1" },
    tabs: [
      { id: "t1", title: "One", running: true, cwd: "/w/1", activity: { isWorking: false } },
      { id: "t2", title: "Two", running: true, cwd: "/w/2", activity: { isWorking: false } },
    ],
    historyBoot: "boot-1",
    historyVersion: 0,
    savedSessions: [{ id: "s1", path: "/sessions/s1.jsonl", title: "Saved 1", cwd: "/w/1" }],
    organization: withSync
      ? {
          boot: "boot-1",
          catalogId: "cat-1",
          workspaceId: "ws-1",
          initialWorkspaceId: "ws-1",
          activationGeneration: 1,
          revision: 1,
          status: "ready",
          readOnly: false,
          errorCode: null,
        }
      : null,
    orgRecords: [],
    tabsHandler: null,
    healthHandler: null,
    orgHandler: null,
    historyHandler: null,
    commandsHandler: null,
    refreshAllHandler: null,
    onRenderTabs: null,
  };

  const context = vm.createContext({
    assert,
    AbortController,
    URL,
    URLSearchParams,
    EventSource: { CONNECTING: 0, OPEN: 1, CLOSED: 2 },
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    performance: { now: () => clock.now },
    navigator: { onLine: true },
    HTMLElement: FakeHTMLElement,
    document: {
      visibilityState: initialVisible ? "visible" : "hidden",
      documentElement,
      body: documentBody,
      activeElement: documentBody,
    },
    createAttentionScheduler,
    createHistoryVersionWatcher,
    createSessionEventStream,
    createSessionOrganizationSync,
    normalizeOrganizationTarget,
    stripWireTarget,
    normalizeWorkspaceOrganizationContext,
    evaluateBootObservation,
    evaluateSidebarContextTransition,
    isStaleHealthProbeResult,
    normalizeSidebarOrganizationContext,
    sameSidebarContextScope,
    sidebarCatalogKey,
    sidebarContextScopeKey,
    server,
    apiLog,
    commandLog,
    eventsLog,
    serverActionResets,
    connectEventsLog,
    refreshAllLog,
    savedWorkspacesRefreshes,
    __recordFocusPromptInput: (defer) => { focusPromptInputCalls.push({ defer: Boolean(defer) }); },
    __urlTabId: urlTabId,
    __storedTabId: storedTabId,
    __reloadView: reloadView,
    __usesSessionShelves: usesSessionShelves,
    __withSync: withSync,
    __clock: clock,
  });

  vm.runInContext(`
const STARTUP_TABS_RETRY_ATTEMPTS = 40;
const STARTUP_TABS_RETRY_DELAY_MS = 250;
const MAX_STARTUP_BOOT_HOPS = 4;
const MAX_INACTIVE_COMMAND_CATALOG_CONCURRENCY = 2;
let criticalStartupRefreshComplete = false;
let inactiveCommandPrefetchInFlight = 0;
let inactiveCommandPrefetchPass = 0;
const inactiveCommandPrefetchAttemptedPass = new Map();
const HISTORY_PAGE_SIZE = 50;
const FOREGROUND_RECONCILE_DELAY_MS = 120;
let tabs = [];
let activeTabId = null;
let splitTabId = null;
let tabsRefreshSerial = 0;
let tabsAuthoritativeApplyCount = 0;
let sessionStreamState = "closed";
let serverBootIdentity = "";
const retiredServerBootIdentities = new Set();
const retiredWorkspaceOrganizationBoots = new Set();
const highestSidebarActivationByCatalog = new Map();
let browserBootObservationSeq = 0;
let browserContextObservationSeq = 0;
let browserOnlineObservationSeq = 0;
let retryServerConnectionSerial = 0;
let webuiVersionRefreshBootSeq = 0;
let serverRestartInProgress = false;
let backendOffline = false;
let backendOfflineNoticeShown = false;
let initialTabsSelectionConsumed = false;
let initialTabsLoadSucceeded = false;
let initialStartupFailure = null;
let initialStartupCatalogPromise = null;
let activeStartupTabsRequest = null;
let initializeTabsInProgressCount = 0;
let observedExternalBootDuringStartup = false;
let pendingExternalBootReconcile = false;
let externalBootReconcileInFlight = false;
let foregroundReconcileInFlight = null;
let pendingForegroundReconcileReason = null;
let foregroundReconcileTimer = null;
let foregroundTranscriptCatchUpRequired = false;
let foregroundTranscriptSuppressedEvents = 0;
let eventStreamPausedForBackground = false;
let backgroundReconnectSnapshotFresh = false;
let foregroundReconnectSnapshotFreshUntil = 0;
let recentFullRefreshFreshUntil = 0;
let mobileConnectionState = "online";
let mobileConnectionLabel = "Online";
let mobileConnectionLabelResetTimer = null;
let startupViewReady = false;
let renderedSessionShelves = false;
let sidebarProjection = null;
let openTerminalTabGroupKey = null;
let workspaceOrganizationContext = null;
let automaticWorkspaceDraft = null;
let activeWorkspaceSwitchState = null;
let savedWorkspacesLoaded = true;
let savedWorkspacesError = "";
let historyBoot = null;
let historyRequest = 0;
let historyStatus = "initial";
let savedSessions = [];
let savedCanDelete = null;
let historyVersion = null;
let savedHistoryVersion = null;
let historyLimit = HISTORY_PAGE_SIZE;
let previousLiveFiles = new Set();
let pendingHistoryRead = null;
const remoteTitleSupport = { rename: null, suggest: null };
const deletedSessionPaths = new Set();
const commandCatalogsByTab = new Map();
const commandCatalogRefreshesByTab = new Map();
const lastObservedTabById = new Map();
const btwWidgetDismissedIdsByTab = new Map();
const subagentTerminalViews = new Map();
const pendingSidebarMetadataRetries = new Map();
let lastSidebarSavedCatalogSignature = null;
let lastSidebarCatalogContextKey = "";
let lastSidebarCatalogComplete = null;
let lastLegacyImportAttemptKey = "";
let lastReportedSidebarOrgErrorKey = "";
const sidebarOrgDriftState = { inFlight: false, pending: null, noProgressKey: "", noProgressCount: 0, waitingForStartup: false };
let lastSidebarOrgDriftRefreshAt = 0;
const reloadView = __reloadView;
function makeClassList() {
  const set = new Set();
  return {
    add: (name) => set.add(name),
    remove: (name) => set.delete(name),
    contains: (name) => set.has(name),
    toggle: (name, force) => {
      if (force === undefined) {
        if (set.has(name)) { set.delete(name); return false; }
        set.add(name); return true;
      }
      if (force) { set.add(name); return true; }
      set.delete(name); return false;
    },
  };
}
const elements = {
  composer: { dataset: {} },
  promptInput: Object.assign(new HTMLElement({ tagName: "TEXTAREA", parentElement: document.body }), { disabled: true, value: "" }),
  citationEditor: {
    contentEditable: "false",
    attrs: { "aria-disabled": "true" },
    setAttribute(name, val) { this.attrs[name] = String(val); },
    removeAttribute(name) { delete this.attrs[name]; },
  },
  attachButton: { disabled: true },
  attachmentInput: { disabled: true },
  sendButton: { disabled: true },
  btwButton: { disabled: true },
  serverOfflinePanel: { hidden: true, dataset: {} },
  serverOfflineKicker: { textContent: "Backend unavailable" },
  serverOfflineTitle: { textContent: "Pi Web UI server is offline" },
  serverOfflineMessage: { textContent: "" },
  serverOfflineCommand: { hidden: false, textContent: "pi-webui" },
  copyServerCommandButton: { hidden: false },
  serverOfflineNote: { hidden: false },
  serverOfflineSlashCommand: { textContent: "/webui-start" },
  retryServerConnectionButton: { disabled: false, textContent: "Retry connection", classList: makeClassList() },
};
const noop = () => {};
function serverStartCommandText() { return "pi-webui"; }
function serverStartSlashCommandText() { return "/webui-start"; }
function hideUpdateNotification() {}
function refreshWebuiVersion() { return Promise.resolve(); }

function registerTabScoped(value) { return value; }
function delay(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
function requestedTabIdFromUrl() { return __urlTabId; }
function restoreStoredTabId() { return __storedTabId; }
function usesSessionShelves() { return __usesSessionShelves; }
function hasWorkingTab() { return tabs.some((tab) => tab?.running === true && tab?.activity?.isWorking === true); }
function tabSessionPath(tab) { return tab?.sessionFile || tab?.path || null; }
function sameSessionPath(a, b) { return a === b; }
function tabsSnapshotSignature(list) { return JSON.stringify(list); }
function tabsRenderSnapshotSignature(list) { return JSON.stringify(list); }
function addEvent(message, level = "info") { eventsLog.push({ level, message }); }
function resetServerActionControls() { serverActionResets.push(serverBootIdentity); }
function setServerActionStatus() {}
function setMobileTabsExpanded() {}
function recordMobileDiagnostic() {}
function renderMobilePhoneExperience() {}
function applyPendingMobileNavigationTarget() { return Promise.resolve(); }
function restoreTerminalCustomGroups() {}
function syncTerminalCustomGroupsWithTabs() {}
function clearOpenTerminalTabGroup() {}
function restoreMobileContinuityState() {}
function restoreDesktopDrafts() {}
function resetActiveTabUi() {}
function restoreActiveDraft() {
  const nextValue = activeTabId
    ? composerStore.getDraft(activeTabId)
    : draftConversations.get(draftConversations.activeId)?.text;
  if (typeof nextValue === "string") elements.promptInput.value = nextValue;
  syncComposerInputOwnership();
}
function restoreActiveTabTranscript() {}
function reportDraftStorageError() {}
function focusPromptInput(options = {}) { __recordFocusPromptInput(options?.defer); }
function refreshDraftContext() { return Promise.resolve(); }
function refreshThemeCatalog() { return Promise.resolve(); }
function markTabOutputSeen() {}
function subagentLaunchSlotDraftIsDirty() { return false; }
let subagentLaunchSlotConfigTabId = null;
function loadSubagentLaunchSlotConfigWhenVisible() { return Promise.resolve(); }
function refreshSamplingParametersForTabContext() {}
function refreshOptionalFeaturePackageStatuses() { return Promise.resolve(); }
function projectTargetFromContext() { return "/w"; }
function isCurrentProjectTarget() { return true; }
function activeTabContext(tabId = activeTabId) { return { tabId, generation: 1 }; }
function isCurrentTabContext(ctx) { return ctx?.tabId === activeTabId; }
function setActiveTabId(id) { activeTabId = id; return activeTabContext(id); }
function rememberServerStartCwd() {}
function setWorkspaceDashboardCollapsed() {}
function renderSessionSkillTags() {}
function syncTabMetadata() {}
function syncBlockedTabNotificationsFromTabs() {}
function syncAgentDoneNotificationsFromTabs() {}
function reconcileSessionShelves() {}
function pruneSessionOrganization() {}
function handleSavedSessionsCatalogLoaded() {}
function reconcileLiveTabIdentityPromotions() {}
function restoreScopedComposerDraftsForTabs() {}
function reconcileSidebarLiveTargets() {}
function maybeTriggerLegacyOrganizationImport() {}
function markWorkspaceLoadActivationHandled() {}
function invalidatePendingCloseUndo() {}
function clearAttachments() {}
const composerDrafts = new Map();
const composerStore = {
  getDraft(tabId) { return composerDrafts.get(tabId); },
  setDraft(tabId, text) { composerDrafts.set(tabId, text); },
  clearTab(tabId) { composerDrafts.delete(tabId); },
};
const sessionContext = { invalidate: noop };
const projectFiles = { forgetTab: noop };
const activityIntercom = { prune: noop, scheduleRefresh: noop };
const streamOutputController = { cancel: noop, flush: noop };
function removeSubagentTerminalViewsForParent() {}
function flushNormalStreamRenders() {}
function cancelNormalStreamRenders() {}
function fallbackStreamDerivedOutput() {}
function resetCompactLiveOutput() {}
let activeOutputMode = "normal";
let outputModeAcknowledged = false;
let eventSourceOutputModeRequest = "auto";
let eventSourceOutputModeFallbackAttempted = false;
function scheduleForegroundSupplementalRefresh() {}
function refreshState() { return Promise.resolve(); }
function refreshMessages() { return Promise.resolve(); }
function refreshSavedWorkspaces() { savedWorkspacesRefreshes.push(Date.now()); return Promise.resolve(); }

let blankDraftCount = 0;
const draftConversations = {
  activeId: null,
  items: new Map(),
  create() {
    blankDraftCount += 1;
    const id = "blank-" + blankDraftCount;
    this.items.set(id, { id });
    return id;
  },
  get(id) { return this.items.get(id) || null; },
  edit(id, text) {
    const entry = this.items.get(id) || { id };
    entry.text = text;
    this.items.set(id, entry);
  },
  setCwd() {},
  select(id) { this.activeId = id; },
  ensureBlank() { if (!this.activeId) this.activeId = this.create(); return this.activeId; },
  getBlankCount() { return blankDraftCount; },
};

function getWorkspaceOrganizationContext() { return workspaceOrganizationContext ? { ...workspaceOrganizationContext } : null; }
function isWorkspaceOrganizationSupported() { return Boolean(workspaceOrganizationContext); }
function isWorkspaceOrganizationDegraded() { return Boolean(workspaceOrganizationContext && (workspaceOrganizationContext.readOnly || workspaceOrganizationContext.status === "degraded")); }
function workspaceContextOwnershipKey(ctx = workspaceOrganizationContext) {
  if (!ctx) return "";
  return [ctx.boot, ctx.catalogId, ctx.workspaceId, ctx.activationGeneration].join("\\0");
}

function adoptWorkspaceOrganizationContext(rawOrg, { tabsSnapshot = tabs, allowBootChange = true } = {}) {
  const prev = workspaceOrganizationContext ? { ...workspaceOrganizationContext } : null;
  const next = normalizeWorkspaceOrganizationContext(rawOrg);
  if (!next) {
    workspaceOrganizationContext = null;
    handleWorkspaceOrganizationChanged({ previous: prev, current: null, tabs: tabsSnapshot });
    return { accepted: true, transition: prev ? "cleared" : "none", previousContext: prev, currentContext: null };
  }
  const verdict = evaluateIncomingBrowserOrganizationContext(next, {
    allowBootChange,
    allowCatalogChange: true,
    allowActivationChange: true,
    allowDegradedRevisionLag: true,
  });
  if (!verdict.accept) {
    return { accepted: false, transition: "rejected", reason: verdict.reason, previousContext: prev, currentContext: prev };
  }
  workspaceOrganizationContext = verdict.next;
  recordAcceptedSidebarContext(workspaceOrganizationContext, {
    retiresPreviousBoot: verdict.retiresPreviousBoot,
    previousBoot: prev?.boot || "",
  });
  handleWorkspaceOrganizationChanged({ previous: prev, current: { ...workspaceOrganizationContext }, tabs: tabsSnapshot });
  return { accepted: true, transition: verdict.transition, previousContext: prev, currentContext: { ...workspaceOrganizationContext } };
}

let renders = 0;
function renderTabs() { renders += 1; syncTabPolling(); server.onRenderTabs?.(); }
function scheduleTabsRender() { renders += 1; }

async function refreshCommands(tabContext) {
  commandLog.push({ tabId: tabContext.tabId, at: Date.now() });
  if (server.commandsHandler) {
    const result = await server.commandsHandler(tabContext.tabId);
    if (tabs.some((tab) => tab.id === tabContext.tabId)) {
      commandCatalogsByTab.set(tabContext.tabId, result || { raw: [{ name: "summary" }], available: [{ name: "summary" }] });
    }
    return;
  }
  if (tabs.some((tab) => tab.id === tabContext.tabId)) {
    commandCatalogsByTab.set(tabContext.tabId, { raw: [{ name: "summary" }], available: [{ name: "summary" }] });
  }
}

async function refreshAll(tabContext = activeTabContext()) {
  refreshAllLog.push({ tabId: tabContext.tabId, at: Date.now() });
  if (server.refreshAllHandler) {
    await server.refreshAllHandler(tabContext);
  }
  completeCriticalStartupRefresh();
}

async function api(path, options = {}) {
  apiLog.push({ path, method: options.method || "GET", at: Date.now(), aborted: Boolean(options.signal?.aborted) });
  if (path === "/api/health") {
    if (server.healthHandler) return server.healthHandler(options);
    return { ...server.health };
  }
  if (path === "/api/tabs") {
    if (server.tabsHandler) return server.tabsHandler(options);
    return {
      data: {
        tabs: server.tabs.map((tab) => ({ ...tab })),
        historyBoot: server.historyBoot,
        historyVersion: server.historyVersion,
        ...(server.organization ? { organization: { ...server.organization } } : {}),
      },
    };
  }
  if (path === "/api/tabs/history") {
    if (server.historyHandler) return server.historyHandler(options);
    return {
      data: {
        sessions: server.savedSessions.map((item) => ({ ...item })),
        historyBoot: server.historyBoot,
        historyVersion: server.historyVersion,
        complete: true,
        canDelete: true,
      },
    };
  }
  if (path.startsWith("/api/session-organization")) {
    if (server.orgHandler) return server.orgHandler(path, options);
    const url = new URL(path, "http://localhost");
    const since = url.searchParams.get("sinceRevision");
    if (since !== null && Number(since) === server.organization.revision) {
      return { ok: true, data: { ...server.organization, unchanged: true } };
    }
    return {
      ok: true,
      data: {
        ...server.organization,
        unchanged: false,
        records: server.orgRecords.map((r) => ({ ...r })),
        excludedSavedIdentities: [],
      },
    };
  }
  throw new Error("unexpected api path: " + path);
}

const sessionOrganizationSync = __withSync ? createSessionOrganizationSync({
  api,
  storage: null,
  isVisible: () => document.visibilityState !== "hidden",
  onChange: () => scheduleTabsRender(),
  onContextDrift: (info) => handleSessionOrganizationContextDrift(info),
  onError: (error) => addEvent(String(error?.message || error), "warn"),
  setTimeout,
  clearTimeout,
  now: () => Date.now(),
}) : null;

const createdSources = [];
const sessionEvents = createSessionEventStream({
  createSource: (url) => {
    const source = {
      url,
      readyState: EventSource.CONNECTING,
      closed: false,
      close() { this.closed = true; this.readyState = EventSource.CLOSED; },
      emitOpen() { this.readyState = EventSource.OPEN; this.onopen?.({}); },
      emitError() { this.readyState = EventSource.CONNECTING; this.onerror?.({}); },
    };
    createdSources.push(source);
    connectEventsLog.push(url);
    return source;
  },
  isCurrent: isCurrentTabContext,
  onOpen: (event, ctx) => handleSessionStreamOpen(event, ctx),
  onMessage: noop,
  onError: () => {
    sessionStreamState = "error";
    syncTabPolling();
  },
});

const attentionScheduler = createAttentionScheduler({
  refresh: ({ signal }) => refreshTabs({ signal }),
  getState: () => ({ tabCount: tabs.length, working: hasWorkingTab(), visible: document.visibilityState !== "hidden", menuOpen: !!openTerminalTabGroupKey }),
  onError: (error) => addEvent(error.message || String(error), "error"),
  setTimeout,
  clearTimeout,
});

const historyVersionWatcher = createHistoryVersionWatcher({
  check: ({ signal }) => refreshTabs({ signal }),
  isWanted: isHistoryVersionWatcherWanted,
  setTimeout,
  clearTimeout,
});

function ensureActiveEventStream(tabContext = activeTabContext()) {
  if (!tabContext.tabId || !isCurrentTabContext(tabContext)) return;
  if (!sessionEvents.source || sessionEvents.source.readyState === EventSource.CLOSED) connectEvents(tabContext);
}

${extracted}
`, context);

  t.after(() => {
    vm.runInContext("attentionScheduler.dispose(); historyVersionWatcher.dispose(); sessionOrganizationSync?.dispose?.();", context);
  });

  return {
    clock,
    server,
    apiLog,
    commandLog,
    eventsLog,
    serverActionResets,
    connectEventsLog,
    refreshAllLog,
    focusPromptInputCalls,
    run: (code) => vm.runInContext(code, context),
  };
}

test("initializeTabs consumes startupCatalog once, keeps ?tab= through initial failure, then uses selectStored:false and health boot on Retry", async (t) => {
  const h = createHarness(t, { urlTabId: "t2" });

  // 1. Initial boot fails (server offline): startupCatalog rejects without unhandled rejection.
  let failTabs = true;
  h.server.tabsHandler = async () => {
    if (failTabs) throw new Error("backend offline");
    return {
      data: {
        tabs: h.server.tabs.map((tab) => ({ ...tab })),
        historyBoot: h.server.historyBoot,
        historyVersion: h.server.historyVersion,
        organization: { ...h.server.organization },
      },
    };
  };

  h.run("startStartupTabsCatalog()");
  await assert.rejects(() => h.run("initializeTabs()"), /backend offline/);
  assert.equal(h.run("initialTabsLoadSucceeded"), false);
  assert.equal(h.run("startupViewReady"), false);
  assert.equal(h.run("initialStartupCatalogPromise"), null, "startup promise is consumed once");

  // 2. Retry connection succeeds: must fetch fresh tabs (never reuse failed startupCatalog),
  // apply health bootIdentity, and honor pending ?tab=t2 selection on first success.
  failTabs = false;
  await h.run("retryServerConnection()");
  await flushMicrotasks();
  assert.equal(h.run("initialTabsLoadSucceeded"), true);
  assert.equal(h.run("startupViewReady"), true);
  assert.equal(h.run("serverBootIdentity"), "boot-1");
  assert.equal(h.run("activeTabId"), "t2", "pending ?tab= selection applies on first successful load");

  // 3. User switches to t1. Server restarts externally to boot-2.
  // Subsequent Retry uses health.bootIdentity, fetches fresh tabs with selectStored:false,
  // and does NOT replay ?tab=t2 or reuse stale boot-1 startupCatalog.
  h.run("setActiveTabId('t1')");
  h.server.health = { bootIdentity: "boot-2" };
  h.server.historyBoot = "boot-2";
  h.server.organization = { ...h.server.organization, boot: "boot-2", revision: 7 };
  h.server.tabs = [
    { id: "t1", title: "One (restarted)", running: true, cwd: "/w/1", activity: { isWorking: false } },
    { id: "t2", title: "Two (restarted)", running: true, cwd: "/w/2", activity: { isWorking: false } },
  ];

  const tabsGetsBefore = h.apiLog.filter((c) => c.path === "/api/tabs").length;
  await h.run("retryServerConnection()");
  await flushMicrotasks();
  assert.equal(h.apiLog.filter((c) => c.path === "/api/tabs").length, tabsGetsBefore + 1, "Retry must fetch fresh tabs");
  assert.equal(h.run("serverBootIdentity"), "boot-2", "Retry must record health bootIdentity");
  assert.equal(h.run("retiredServerBootIdentities.has('boot-1')"), true);
  assert.deepEqual(h.serverActionResets, ["boot-2"], "external restart observed via Retry health resets server actions");
  assert.equal(h.run("activeTabId"), "t1", "Retry after first success must use selectStored:false and never replay ?tab=");
  assert.equal(h.run("tabs[0].title"), "One (restarted)");
  assert.equal(h.run("workspaceOrganizationContext.boot"), "boot-2");
});

test("foreground recovery after failed initial startup preserves reloadView once and never replays it", async (t) => {
  const h = createHarness(t, {
    reloadView: { tabId: null, draftId: "blank", historyLimit: 120 },
  });
  h.server.tabs = [];
  let failTabs = true;
  h.server.tabsHandler = async () => {
    if (failTabs) throw new Error("server starting");
    return {
      data: {
        tabs: [],
        historyBoot: "boot-1",
        historyVersion: 0,
        organization: { ...h.server.organization },
      },
    };
  };

  h.run("startStartupTabsCatalog()");
  await assert.rejects(() => h.run("initializeTabs()"), /server starting/);
  assert.equal(h.run("draftConversations.getBlankCount()"), 0, "failed initial load must not create duplicate blank drafts");

  // Foreground resume recovers initial startup via initializeTabs() and applies reloadView once.
  failTabs = false;
  await h.run("reconcileForegroundState('visibility resume')");
  await flushMicrotasks();
  assert.equal(h.run("initialTabsLoadSucceeded"), true);
  assert.equal(h.run("startupViewReady"), true);
  assert.equal(h.run("historyLimit"), 120, "reloadView state survives initial failure until first success");
  assert.equal(h.run("draftConversations.getBlankCount()"), 1, "exactly one blank draft created");

  // Subsequent Retry/initializeTabs must not replay reloadView or create a second blank draft.
  await h.run("initializeTabs()");
  await flushMicrotasks();
  assert.equal(h.run("draftConversations.getBlankCount()"), 1, "subsequent initializeTabs must not replay reloadView");
});

test("external boot change and pageshow during active startup never cancel ?tab= or lose the newer boot", async (t) => {
  const h = createHarness(t, { urlTabId: "t2" });
  h.run("serverBootIdentity = 'boot-1'");

  const deferredTabs = [];
  h.server.tabsHandler = () => new Promise((resolve) => deferredTabs.push(resolve));

  h.run("startStartupTabsCatalog()");
  const initPromise = h.run("initializeTabs()");
  await flushMicrotasks();
  assert.equal(deferredTabs.length, 1);

  // pageshow arrives while startup is in flight: must wait for activeStartupTabsRequest
  // and must NOT start a competing /api/tabs call that cancels initial ?tab=t2 selection.
  const fgPromise = h.run("reconcileForegroundState('page show')");
  await flushMicrotasks();
  assert.equal(deferredTabs.length, 1, "foreground reconcile must coordinate through activeStartupTabsRequest");

  // Server restarts externally to boot-2 while boot-1 startup response is still in flight.
  assert.equal(h.run("noteServerBootIdentity('boot-2')"), true);
  assert.equal(h.run("retiredServerBootIdentities.has('boot-1')"), true);

  // Stale boot-1 response arrives: must be ignored without applying stale tabs or losing ?tab=t2.
  deferredTabs.shift()({
    data: {
      tabs: [{ id: "old-only", title: "Old Boot", running: true, activity: { isWorking: false } }],
      historyBoot: "boot-1",
      historyVersion: 0,
      organization: { ...h.server.organization, boot: "boot-1", revision: 1 },
    },
  });
  await h.clock.tick(300);
  assert.equal(deferredTabs.length, 1, "startup automatically retries against boot-2 after ignoring retired boot-1");

  // boot-2 responds: applies ?tab=t2 cleanly with zero stale boot-1 overwrite.
  deferredTabs.shift()({
    data: {
      tabs: [
        { id: "t1", title: "One B2", running: true, cwd: "/w/1", activity: { isWorking: false } },
        { id: "t2", title: "Two B2", running: true, cwd: "/w/2", activity: { isWorking: false } },
      ],
      historyBoot: "boot-2",
      historyVersion: 0,
      organization: { ...h.server.organization, boot: "boot-2", revision: 3 },
    },
  });
  await flushMicrotasks();
  // Release the post-startup foreground refreshTabs call.
  while (deferredTabs.length) {
    deferredTabs.shift()({
      data: {
        tabs: [
          { id: "t1", title: "One B2", running: true, cwd: "/w/1", activity: { isWorking: false } },
          { id: "t2", title: "Two B2", running: true, cwd: "/w/2", activity: { isWorking: false } },
        ],
        historyBoot: "boot-2",
        historyVersion: 0,
        organization: { ...h.server.organization, boot: "boot-2", revision: 3 },
      },
    });
    await flushMicrotasks();
  }
  await initPromise;
  await fgPromise;

  assert.equal(h.run("activeTabId"), "t2", "?tab=t2 preserved across mid-startup external boot change and pageshow");
  assert.equal(h.run("historyBoot"), "boot-2");
  assert.equal(h.run("workspaceOrganizationContext.boot"), "boot-2");
  assert.equal(h.run("tabs.some(t => t.id === 'old-only')"), false);
});

test("first 3s SSE greeting & pageshow catch up org/history unconditionally, and overtaking SSE revision chains catch-up with failure backoff", async (t) => {
  const h = createHarness(t);
  const targetA = { kind: "saved", path: "/sessions/s1.jsonl", sessionId: "s1" };
  h.server.orgRecords = [{ ...targetA, revision: 1, place: "top", pinOrder: 1 }];

  h.run("startStartupTabsCatalog()");
  await h.run("initializeTabs()");
  await flushMicrotasks();
  await h.run("refreshSavedSessions({ force: true })");
  await flushMicrotasks();
  assert.equal(h.run("historyStatus"), "ready");
  assert.equal(h.run("savedHistoryVersion"), 0);

  // Inside the 3s grace window (clock.now === 0 < recentFullRefreshFreshUntil === 3000):
  // ordinary foreground refresh for "event stream reconnect" and "page show" is suppressed,
  // but stream greeting STILL catches up both organization AND history unconditionally.
  const historyGetsBefore = h.apiLog.filter((c) => c.path === "/api/tabs/history").length;
  h.server.organization = { ...h.server.organization, revision: 2 };
  h.server.orgRecords = [{ ...targetA, revision: 2, place: "top", pinOrder: 5 }];
  h.server.historyVersion = 2;

  h.run(`
    handleSidebarOrganizationStreamGreeting({ organization: { ...server.organization } });
    handleSessionHistoryStreamGreeting({ historyBoot: "boot-1", historyVersion: 2 });
    scheduleForegroundReconcile("event stream reconnect", 0);
  `);
  await h.clock.tick(10);
  assert.equal(h.run("sessionOrganizationSync.recordFor({ kind: 'saved', path: '/sessions/s1.jsonl', sessionId: 's1' })?.pinOrder"), 5);
  assert.equal(h.run("savedHistoryVersion"), 2, "history catches up via stream greeting during the first 3s");
  assert.equal(h.apiLog.filter((c) => c.path === "/api/tabs/history").length, historyGetsBefore + 1);
  assert.equal(h.refreshAllLog.length, 1, "full transcript refreshAll stayed suppressed during the 3s grace window");

  // pageshow during the first 3s still reconciles sidebar organization without repeating refreshAll.
  const orgGetsBeforePageshow = h.apiLog.filter((c) => c.path.startsWith("/api/session-organization")).length;
  h.run("scheduleForegroundReconcile('page show', 0)");
  await h.clock.tick(10);
  assert.equal(
    h.apiLog.filter((c) => c.path.startsWith("/api/session-organization")).length,
    orgGetsBeforePageshow + 1,
    "pageshow during first 3s still performs lightweight org catch-up",
  );
  assert.equal(h.refreshAllLog.length, 1, "pageshow during first 3s does not repeat full refreshAll");

  // SSE event overtaking an in-flight GET chains a follow-up read to the highest observed revision,
  // without triggering any /api/tabs/history refresh!
  const orgDeferreds = [];
  const historyGetsBeforeRace = h.apiLog.filter((c) => c.path === "/api/tabs/history").length;
  h.server.orgHandler = (path) => new Promise((resolve, reject) => orgDeferreds.push({ path, resolve, reject }));

  h.run("handleSessionOrganizationChangedEvent({ boot: 'boot-1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 3 })");
  await flushMicrotasks();
  assert.equal(orgDeferreds.length, 1);

  // Higher revision 5 overtakes the in-flight read while rev 3 is still pending.
  h.run("handleSessionOrganizationChangedEvent({ boot: 'boot-1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 5 })");
  await flushMicrotasks();
  assert.equal(orgDeferreds.length, 1, "in-flight GET is not duplicated while pending");

  // First GET resolves with stale revision 3 -> immediately chains catch-up GET for rev 5.
  orgDeferreds.shift().resolve({
    ok: true,
    data: { ...h.server.organization, revision: 3, unchanged: false, records: [{ ...targetA, revision: 3, place: "top", pinOrder: 6 }], excludedSavedIdentities: [] },
  });
  await flushMicrotasks();
  assert.equal(orgDeferreds.length, 1, "overtaken read immediately chains follow-up GET");

  // Follow-up fails -> bounded backoff retries instead of spinning tightly.
  orgDeferreds.shift().reject(new Error("temporary network blip"));
  await flushMicrotasks();
  assert.equal(orgDeferreds.length, 0, "failed catch-up backs off before retrying");
  await h.clock.tick(2000);
  assert.equal(orgDeferreds.length, 1, "backed-off retry fires after bounded delay");

  orgDeferreds.shift().resolve({
    ok: true,
    data: { ...h.server.organization, revision: 5, unchanged: false, records: [{ ...targetA, revision: 5, place: "settled", pinOrder: null }], excludedSavedIdentities: [] },
  });
  await flushMicrotasks();
  assert.equal(h.run("sessionOrganizationSync.recordFor({ kind: 'saved', path: '/sessions/s1.jsonl', sessionId: 's1' })?.place"), "settled");
  assert.equal(
    h.apiLog.filter((c) => c.path === "/api/tabs/history").length,
    historyGetsBeforeRace,
    "organization events and catch-up reads must never trigger history scans",
  );
});

test("Classic and top tabs without shelves run one abortable 15s fallback for zero/one idle draft or failed stream, stop on recovery/hide/teardown, and avoid duplicate polls", async (t) => {
  const h = createHarness(t, { usesSessionShelves: false });
  h.server.tabs = [{ id: "t1", title: "Idle One", running: true, cwd: "/w/1", activity: { isWorking: false } }];

  h.run("startStartupTabsCatalog()");
  await h.run("initializeTabs()");
  await flushMicrotasks();

  // Active idle tab with OPEN SSE stream -> NEITHER watcher NOR attentionScheduler polls.
  h.run("createdSources.at(-1).emitOpen()");
  await flushMicrotasks();
  const tabsCallsOpen = h.apiLog.filter((c) => c.path === "/api/tabs").length;
  await h.clock.tick(45_000);
  assert.equal(h.apiLog.filter((c) => c.path === "/api/tabs").length, tabsCallsOpen, "healthy single idle stream needs zero fallback polls");

  // SSE stream fails -> 15s fallback immediately arms even when !usesSessionShelves() (Classic/top tabs).
  const targetA = { kind: "saved", path: "/sessions/s1.jsonl", sessionId: "s1" };
  h.server.organization = { ...h.server.organization, revision: 2 };
  h.server.orgRecords = [{ ...targetA, revision: 2, place: "top", pinOrder: 2 }];
  h.run("createdSources.at(-1).emitError()");
  await h.clock.tick(14_999);
  assert.equal(h.apiLog.filter((c) => c.path === "/api/tabs").length, tabsCallsOpen);
  await h.clock.tick(1);
  assert.equal(h.apiLog.filter((c) => c.path === "/api/tabs").length, tabsCallsOpen + 1, "failed stream falls back within 15s in Classic/top tabs");
  assert.equal(
    h.run("sessionOrganizationSync.recordFor({ kind: 'saved', path: '/sessions/s1.jsonl', sessionId: 's1' })?.pinOrder"),
    2,
    "15s fallback discovers org revision bump and refreshes organization immediately",
  );
  assert.equal(h.apiLog.filter((c) => c.path === "/api/tabs/history").length, 0, "org-only fallback update must not scan history");

  // In-flight fallback aborts immediately on stream recovery.
  let capturedSignal = null;
  h.server.tabsHandler = ({ signal }) => new Promise((_resolve, reject) => {
    capturedSignal = signal;
    signal?.addEventListener("abort", () => reject(signal.reason || Object.assign(new Error("aborted"), { name: "AbortError" })), { once: true });
  });
  await h.clock.tick(15_000);
  assert.ok(capturedSignal && !capturedSignal.aborted);
  h.run("createdSources.at(-1).emitOpen()");
  assert.equal(capturedSignal.aborted, true, "stream recovery aborts in-flight fallback request");

  // Selected draft with zero tabs -> fallback runs; hiding aborts it cleanly.
  h.server.tabs = [];
  h.run("tabs = []; activeTabId = null; sessionEvents.close(); sessionStreamState = 'closed'; syncTabPolling()");
  capturedSignal = null;
  await h.clock.tick(15_000);
  assert.ok(capturedSignal && !capturedSignal.aborted, "zero-tab draft runs fallback in Classic/top tabs");
  h.run("document.visibilityState = 'hidden'; syncTabPolling()");
  assert.equal(capturedSignal.aborted, true, "hiding the page aborts in-flight fallback request");
  assert.equal(h.clock.timers.size, 0, "hiding leaves zero watcher timers");

  // Multiple tabs or working tab -> attentionScheduler owns polling, watcher stays inactive (no duplicate polls).
  h.server.tabsHandler = null;
  h.server.tabs = [
    { id: "t1", title: "One", running: true, cwd: "/w/1", activity: { isWorking: true } },
    { id: "t2", title: "Two", running: true, cwd: "/w/2", activity: { isWorking: false } },
  ];
  h.run("document.visibilityState = 'visible'; tabs = server.tabs.map(x => ({ ...x })); activeTabId = 't1'; syncTabPolling()");
  assert.equal(h.run("isHistoryVersionWatcherWanted()"), false, "watcher yields to attentionScheduler for working/multiple tabs");
  const beforeWorking = h.apiLog.filter((c) => c.path === "/api/tabs").length;
  await h.clock.tick(1_500);
  assert.equal(h.apiLog.filter((c) => c.path === "/api/tabs").length, beforeWorking + 1, "attentionScheduler polls once at 1.5s for working tabs");

  // Teardown disposes both pollers with zero lingering timers.
  h.run("attentionScheduler.dispose(); historyVersionWatcher.dispose()");
  assert.equal(h.clock.timers.size, 0);
});

test("prefetchInactiveTabCommandCatalogs defers until critical startup, drains immediately with 2 tabs, caps concurrency at 2, skips removed/stopped/active/fetched, and preserves Summary", async (t) => {
  // Part A: Only 2 tabs -> deferred during startup, then drains immediately once critical startup completes.
  const twoTab = createHarness(t);
  let releaseCritical;
  twoTab.server.refreshAllHandler = () => new Promise((resolve) => { releaseCritical = resolve; });

  twoTab.run("startStartupTabsCatalog()");
  const initTwo = twoTab.run("initializeTabs()");
  await flushMicrotasks();
  assert.equal(twoTab.commandLog.length, 0, "inactive command prefetch is deferred until critical startup finishes");

  releaseCritical();
  await initTwo;
  await flushMicrotasks();
  assert.deepEqual(twoTab.commandLog.map((c) => c.tabId), ["t2"], "drains immediately after critical startup even with only 2 tabs");
  assert.equal(twoTab.run("commandCatalogsByTab.get('t2')?.available?.[0]?.name"), "summary", "Summary command catalog is populated");

  // Part B: 6 tabs -> max 2 concurrent, skips stopped/active/already fetched/removed while waiting.
  const multi = createHarness(t);
  multi.server.tabs = [
    { id: "t1", title: "Active", running: true, cwd: "/w/1", activity: { isWorking: false } },
    { id: "t2", title: "Run 2", running: true, cwd: "/w/2", activity: { isWorking: false } },
    { id: "t3", title: "Run 3", running: true, cwd: "/w/3", activity: { isWorking: false } },
    { id: "t4", title: "Run 4 (removed later)", running: true, cwd: "/w/4", activity: { isWorking: false } },
    { id: "t5", title: "Run 5 (stopped later)", running: true, cwd: "/w/5", activity: { isWorking: false } },
    { id: "t6", title: "Stopped initially", running: false, cwd: "/w/6", activity: { isWorking: false } },
    { id: "t7", title: "Run 7 (fetched later)", running: true, cwd: "/w/7", activity: { isWorking: false } },
    { id: "t8", title: "Run 8 (survives)", running: true, cwd: "/w/8", activity: { isWorking: false } },
  ];

  let inFlight = 0;
  let peakConcurrent = 0;
  const pendingCmds = new Map();
  multi.server.commandsHandler = (tabId) => {
    inFlight += 1;
    peakConcurrent = Math.max(peakConcurrent, inFlight);
    return new Promise((resolve, reject) => {
      pendingCmds.set(tabId, {
        resolve: () => { inFlight -= 1; resolve({ raw: [{ name: "summary" }], available: [{ name: "summary" }] }); },
        reject: (err) => { inFlight -= 1; reject(err); },
      });
    });
  };

  multi.run("startStartupTabsCatalog()");
  await multi.run("initializeTabs()");
  await flushMicrotasks();

  assert.equal(peakConcurrent, 2, "inactive command requests must be capped at 2 concurrent");
  assert.deepEqual([...pendingCmds.keys()], ["t2", "t3"], "starts first 2 eligible inactive running tabs");

  // While t2 and t3 are in flight: remove t4, stop t5, pre-populate t7.
  multi.run(`
    tabs = tabs.filter((tab) => tab.id !== "t4");
    tabs.find((tab) => tab.id === "t5").running = false;
    commandCatalogsByTab.set("t7", { raw: [{ name: "summary" }], available: [{ name: "summary" }] });
  `);

  // Fail t2 -> frees slot, drains t8 (skipping removed t4, stopped t5, stopped t6, fetched t7), does NOT re-loop on t2.
  pendingCmds.get("t2").reject(new Error("command timeout"));
  pendingCmds.delete("t2");
  await flushMicrotasks();
  assert.equal(peakConcurrent, 2);
  assert.deepEqual([...pendingCmds.keys()], ["t3", "t8"]);

  pendingCmds.get("t3").resolve();
  pendingCmds.delete("t3");
  pendingCmds.get("t8").resolve();
  pendingCmds.delete("t8");
  await flushMicrotasks();

  assert.equal(inFlight, 0);
  assert.deepEqual(
    multi.commandLog.map((c) => c.tabId),
    ["t2", "t3", "t8"],
    "skips active, removed, stopped, and already-fetched tabs and does not loop on failures",
  );
});

test("startup input ownership locks composer through initial 500 failure even when unrelated requests succeed, scrubs private paths, and unlocks on Retry without disabling later reconnects", async (t) => {
  const h = createHarness(t, { urlTabId: "t2" });

  // Before initial load completes, composer is unowned and locked.
  assert.equal(h.run("isComposerInputOwned()"), false);
  assert.equal(h.run("elements.promptInput.disabled"), true);
  assert.equal(h.run("elements.attachButton.disabled"), true);
  assert.equal(h.run("elements.attachmentInput.disabled"), true);
  assert.equal(h.run("elements.sendButton.disabled"), true);

  let failTabs = true;
  h.server.tabsHandler = async () => {
    if (failTabs) {
      const err = new Error("Failed reading /home/user/.pi/secret/sessions.jsonl");
      err.statusCode = 500;
      throw err;
    }
    return {
      data: {
        tabs: h.server.tabs.map((tab) => ({ ...tab })),
        historyBoot: h.server.historyBoot,
        historyVersion: h.server.historyVersion,
        organization: { ...h.server.organization },
      },
    };
  };

  h.run("startStartupTabsCatalog()");
  await assert.rejects(() => h.run("initializeTabs()"), /Failed reading/);

  // Unrelated healthy API calls invoke setBackendOffline(false); startup failure MUST stay visible.
  h.run("setBackendOffline(false)");
  assert.equal(h.run("initialTabsLoadSucceeded"), false);
  assert.equal(h.run("isComposerInputOwned()"), false);
  assert.equal(h.run("elements.promptInput.disabled"), true);
  assert.equal(h.run("elements.attachButton.disabled"), true);
  assert.equal(h.run("elements.attachmentInput.disabled"), true);
  assert.equal(h.run("elements.sendButton.disabled"), true);
  assert.equal(h.run("elements.serverOfflinePanel.hidden"), false);
  assert.equal(h.run("elements.serverOfflinePanel.dataset.mode"), "startup-failure");
  assert.equal(h.run("elements.serverOfflineTitle.textContent"), "Could not load threads");
  assert.equal(h.run("elements.serverOfflineCommand.hidden"), true);
  assert.equal(h.run("elements.copyServerCommandButton.hidden"), true);
  assert.equal(h.run("elements.serverOfflineNote.hidden"), true);
  assert.equal(h.run("elements.retryServerConnectionButton.textContent"), "Retry loading");
  assert.equal(h.run("elements.retryServerConnectionButton.disabled"), false);
  assert.doesNotMatch(h.run("elements.serverOfflineMessage.textContent"), /\/home\/user/, "private paths must not leak into startup error UI");
  assert.match(h.run("elements.serverOfflineMessage.textContent"), /HTTP 500/);

  // Clicking Retry while /api/tabs still fails keeps startup-failure panel visible and composer locked.
  await h.run("retryServerConnection()");
  await flushMicrotasks();
  assert.equal(h.run("elements.serverOfflinePanel.hidden"), false);
  assert.equal(h.run("elements.serverOfflinePanel.dataset.mode"), "startup-failure");
  assert.equal(h.run("elements.retryServerConnectionButton.disabled"), false);
  assert.equal(h.run("elements.retryServerConnectionButton.textContent"), "Retry loading");
  assert.equal(h.run("elements.promptInput.disabled"), true);

  // When /api/tabs recovers, Retry hides panel, honors ?tab=t2, and unlocks composer controls.
  failTabs = false;
  await h.run("retryServerConnection()");
  await flushMicrotasks();
  assert.equal(h.run("initialTabsLoadSucceeded"), true);
  assert.equal(h.run("startupViewReady"), true);
  assert.equal(h.run("activeTabId"), "t2");
  assert.equal(h.run("elements.serverOfflinePanel.hidden"), true);
  assert.equal(h.run("isComposerInputOwned()"), true);
  assert.equal(h.run("elements.promptInput.disabled"), false);
  assert.equal(h.run("elements.attachButton.disabled"), false);
  assert.equal(h.run("elements.attachmentInput.disabled"), false);
  assert.equal(h.run("elements.sendButton.disabled"), false);
  assert.equal(h.run("elements.citationEditor.contentEditable"), "plaintext-only");

  // Later offline outage + Retry after successful initialization must preserve composer ownership
  // and display normal offline recovery copy ("Retry connection").
  h.run("elements.promptInput.value = 'active user edit'");
  h.run("setBackendOffline(true, new Error('connection reset'))");
  assert.equal(h.run("elements.serverOfflinePanel.hidden"), false);
  assert.equal(h.run("elements.serverOfflinePanel.dataset.mode"), "offline");
  assert.equal(h.run("elements.serverOfflineTitle.textContent"), "Pi Web UI server is offline");
  assert.equal(h.run("elements.retryServerConnectionButton.textContent"), "Retry connection");
  assert.equal(h.run("isComposerInputOwned()"), true);
  assert.equal(h.run("elements.promptInput.disabled"), false);
  assert.equal(h.run("elements.promptInput.value"), "active user edit");

  await h.run("retryServerConnection()");
  await flushMicrotasks();
  assert.equal(h.run("elements.serverOfflinePanel.hidden"), true);
  assert.equal(h.run("elements.promptInput.disabled"), false);
  assert.equal(h.run("elements.promptInput.value"), "active user edit");
});

test("zero-tab legacy startup unlocks composer only after legitimate blank draft selection on initial load", async (t) => {
  const h = createHarness(t, { withSync: false });
  h.server.tabs = [];
  h.server.organization = null;

  assert.equal(h.run("isComposerInputOwned()"), false);
  assert.equal(h.run("draftConversations.getBlankCount()"), 0);

  h.run("startStartupTabsCatalog()");
  await h.run("initializeTabs()");
  await flushMicrotasks();

  assert.equal(h.run("initialTabsLoadSucceeded"), true);
  assert.equal(h.run("startupViewReady"), true);
  assert.equal(h.run("activeTabId"), null);
  assert.equal(h.run("draftConversations.getBlankCount()"), 1);
  assert.equal(h.run("isComposerInputOwned()"), true);
  assert.equal(h.run("elements.promptInput.disabled"), false);
  assert.equal(h.run("elements.attachButton.disabled"), false);
  assert.equal(h.run("elements.attachmentInput.disabled"), false);
  assert.equal(h.run("elements.sendButton.disabled"), false);
});

test("boot hop after initial A apply followed by failed B fetch keeps startup failure visible, locks composer, recovers via Retry with hydrated draft, and never replays ?tab=", async (t) => {
  const h = createHarness(t, { urlTabId: "t2" });
  h.server.health = { bootIdentity: "boot-A" };
  h.server.historyBoot = "boot-A";
  h.server.organization = { ...h.server.organization, boot: "boot-A", revision: 1 };
  h.run("composerStore.setDraft('t2', 'persisted t2 draft')");

  let observedBootB = false;
  h.server.onRenderTabs = () => {
    if (!observedBootB && h.run("tabsAuthoritativeApplyCount") === 1) {
      observedBootB = true;
      h.run("noteServerBootIdentity('boot-B')");
    }
  };

  let tabsCalls = 0;
  let failBootB = true;
  h.server.tabsHandler = async () => {
    tabsCalls += 1;
    if (tabsCalls === 1) {
      return {
        data: {
          tabs: h.server.tabs.map((tab) => ({ ...tab })),
          historyBoot: "boot-A",
          historyVersion: 0,
          organization: { ...h.server.organization, boot: "boot-A", revision: 1 },
        },
      };
    }
    if (failBootB) {
      const err = new Error("Failed reading /home/user/.pi/secret/boot-b.jsonl");
      err.statusCode = 500;
      throw err;
    }
    return {
      data: {
        tabs: [
          { id: "t1", title: "One B", running: true, cwd: "/w/1", activity: { isWorking: false } },
          { id: "t2", title: "Two B", running: true, cwd: "/w/2", activity: { isWorking: false } },
        ],
        historyBoot: "boot-B",
        historyVersion: 1,
        organization: { ...h.server.organization, boot: "boot-B", revision: 4 },
      },
    };
  };

  h.run("startStartupTabsCatalog()");
  await assert.rejects(() => h.run("initializeTabs()"), /Failed reading/);
  assert.equal(observedBootB, true, "newer boot B observed immediately after boot A applied");
  assert.equal(tabsCalls, 2, "initial A applied then follow-up B fetch failed");

  // Unrelated healthy startup requests clear backendOffline; startup failure UI must still stay visible.
  h.run("setBackendOffline(false)");
  assert.equal(h.run("startupViewReady"), false);
  assert.equal(h.run("initialTabsSelectionConsumed"), true);
  assert.equal(h.run("initialTabsLoadSucceeded"), false);
  assert.equal(h.run("isComposerInputOwned()"), false);
  assert.equal(h.run("elements.promptInput.disabled"), true);
  assert.equal(h.run("elements.attachButton.disabled"), true);
  assert.equal(h.run("elements.attachmentInput.disabled"), true);
  assert.equal(h.run("elements.sendButton.disabled"), true);
  assert.equal(h.run("elements.promptInput.value"), "", "composer must not hydrate prematurely before startup view is ready");
  assert.equal(h.run("elements.serverOfflinePanel.hidden"), false, "startup failure panel must remain visible after failed B hop");
  assert.equal(h.run("elements.serverOfflinePanel.dataset.mode"), "startup-failure");
  assert.equal(h.run("elements.retryServerConnectionButton.disabled"), false);
  assert.equal(h.run("elements.retryServerConnectionButton.textContent"), "Retry loading");
  assert.doesNotMatch(h.run("elements.serverOfflineMessage.textContent"), /\/home\/user/);
  assert.match(h.run("elements.serverOfflineMessage.textContent"), /HTTP 500/);

  // Clicking Retry while boot B still fails keeps startup failure visible and composer locked.
  h.server.health = { bootIdentity: "boot-B" };
  await h.run("retryServerConnection()");
  await flushMicrotasks();
  assert.equal(tabsCalls, 3);
  assert.equal(h.run("startupViewReady"), false);
  assert.equal(h.run("initialTabsSelectionConsumed"), true);
  assert.equal(h.run("initialTabsLoadSucceeded"), false);
  assert.equal(h.run("elements.serverOfflinePanel.hidden"), false);
  assert.equal(h.run("elements.serverOfflinePanel.dataset.mode"), "startup-failure");
  assert.equal(h.run("elements.retryServerConnectionButton.disabled"), false);
  assert.equal(h.run("elements.retryServerConnectionButton.textContent"), "Retry loading");
  assert.equal(h.run("elements.promptInput.disabled"), true);

  // Boot B recovers -> Retry completes startup with owner, hydrates selected draft, unlocks composer, clears error UI.
  failBootB = false;
  await h.run("retryServerConnection()");
  await flushMicrotasks();
  assert.equal(h.run("startupViewReady"), true);
  assert.equal(h.run("initialTabsLoadSucceeded"), true);
  assert.equal(h.run("activeTabId"), "t2");
  assert.equal(h.run("workspaceOrganizationContext.boot"), "boot-B");
  assert.equal(h.run("isComposerInputOwned()"), true);
  assert.equal(h.run("elements.promptInput.disabled"), false);
  assert.equal(h.run("elements.attachButton.disabled"), false);
  assert.equal(h.run("elements.sendButton.disabled"), false);
  assert.equal(h.run("elements.promptInput.value"), "persisted t2 draft");
  assert.equal(h.run("elements.serverOfflinePanel.hidden"), true);
  assert.equal(h.run("elements.serverOfflinePanel.dataset.mode"), "");
  assert.equal(h.run("initialStartupFailure"), null);

  // Later switch to t1 + offline + Retry must not replay ?tab=t2 and must preserve composer ownership.
  h.run("setActiveTabId('t1'); composerStore.setDraft('t1', 'live edit on t1'); elements.promptInput.value = 'live edit on t1';");
  h.run("setBackendOffline(true, new Error('socket closed'))");
  assert.equal(h.run("elements.serverOfflinePanel.hidden"), false);
  assert.equal(h.run("elements.serverOfflinePanel.dataset.mode"), "offline");
  assert.equal(h.run("elements.retryServerConnectionButton.textContent"), "Retry connection");
  assert.equal(h.run("isComposerInputOwned()"), true);
  assert.equal(h.run("elements.promptInput.disabled"), false);

  await h.run("retryServerConnection()");
  await flushMicrotasks();
  assert.equal(h.run("activeTabId"), "t1", "later Retry must not replay ?tab=t2");
  assert.equal(h.run("elements.promptInput.value"), "live edit on t1");
  assert.equal(h.run("elements.promptInput.disabled"), false);
  assert.equal(h.run("elements.serverOfflinePanel.hidden"), true);
});

test("boot hop after initial A apply with reloadView followed by failed B fetch recovers via pageshow/foreground without replaying reloadView", async (t) => {
  const h = createHarness(t, {
    reloadView: { tabId: null, draftId: "blank", historyLimit: 120 },
  });
  h.server.tabs = [];
  h.server.health = { bootIdentity: "boot-A" };
  h.server.historyBoot = "boot-A";
  h.server.organization = { ...h.server.organization, boot: "boot-A", revision: 1 };

  let observedBootB = false;
  h.server.onRenderTabs = () => {
    if (!observedBootB && h.run("tabsAuthoritativeApplyCount") === 1) {
      observedBootB = true;
      h.run("draftConversations.edit(draftConversations.activeId, 'persisted blank draft')");
      h.run("noteServerBootIdentity('boot-B')");
    }
  };

  let tabsCalls = 0;
  let failBootB = true;
  h.server.tabsHandler = async () => {
    tabsCalls += 1;
    if (tabsCalls === 1) {
      return {
        data: {
          tabs: [],
          historyBoot: "boot-A",
          historyVersion: 0,
          organization: { ...h.server.organization, boot: "boot-A", revision: 1 },
        },
      };
    }
    if (failBootB) {
      const err = new Error("Temporary boot-B catalog error");
      err.statusCode = 500;
      throw err;
    }
    return {
      data: {
        tabs: [],
        historyBoot: "boot-B",
        historyVersion: 0,
        organization: { ...h.server.organization, boot: "boot-B", revision: 2 },
      },
    };
  };

  h.run("startStartupTabsCatalog()");
  await assert.rejects(() => h.run("initializeTabs()"), /Temporary boot-B catalog error/);
  assert.equal(observedBootB, true);
  assert.equal(h.run("draftConversations.getBlankCount()"), 1, "boot A consumed reloadView once");

  // Unrelated healthy calls must not clear the startup failure state.
  h.run("setBackendOffline(false)");
  assert.equal(h.run("startupViewReady"), false);
  assert.equal(h.run("initialTabsSelectionConsumed"), true);
  assert.equal(h.run("initialTabsLoadSucceeded"), false);
  assert.equal(h.run("isComposerInputOwned()"), false);
  assert.equal(h.run("elements.promptInput.disabled"), true);
  assert.equal(h.run("elements.promptInput.value"), "");
  assert.equal(h.run("elements.serverOfflinePanel.hidden"), false);
  assert.equal(h.run("elements.serverOfflinePanel.dataset.mode"), "startup-failure");

  // pageshow triggers foreground recovery via initializeTabs() once boot B recovers,
  // hydrating the selected draft and clearing the error panel without replaying reloadView.
  failBootB = false;
  h.run("scheduleForegroundReconcile('page show', 0)");
  await h.clock.tick(10);

  assert.equal(h.run("startupViewReady"), true);
  assert.equal(h.run("initialTabsLoadSucceeded"), true);
  assert.equal(h.run("workspaceOrganizationContext.boot"), "boot-B");
  assert.equal(h.run("activeTabId"), null);
  assert.equal(h.run("draftConversations.activeId"), "blank-1");
  assert.equal(h.run("draftConversations.getBlankCount()"), 1, "foreground recovery must not replay reloadView");
  assert.equal(h.run("isComposerInputOwned()"), true);
  assert.equal(h.run("elements.promptInput.disabled"), false);
  assert.equal(h.run("elements.attachButton.disabled"), false);
  assert.equal(h.run("elements.sendButton.disabled"), false);
  assert.equal(h.run("elements.promptInput.value"), "persisted blank draft");
  assert.equal(h.run("elements.serverOfflinePanel.hidden"), true);
  assert.equal(h.run("initialStartupFailure"), null);

  // Subsequent initializeTabs() must never replay reloadView or create another blank draft.
  await h.run("initializeTabs()");
  await flushMicrotasks();
  assert.equal(h.run("draftConversations.getBlankCount()"), 1);
});

test("delayed startup focus is suppressed while a distinct interactive user control is active, while normal prompt focus is still requested", async (t) => {
  // 1. Active-tab delayed startup: user focuses a distinct interactive control before /api/tabs resolves.
  {
    const h = createHarness(t);
    let resolveTabs;
    h.server.tabsHandler = () => new Promise((resolve) => { resolveTabs = resolve; });

    h.run("startStartupTabsCatalog()");
    const initPromise = h.run("initializeTabs()");
    await flushMicrotasks();
    assert.equal(typeof resolveTabs, "function");

    h.run("globalThis.activeControl = new HTMLElement({ tagName: 'BUTTON', parentElement: document.body }); document.activeElement = globalThis.activeControl;");
    resolveTabs({
      data: {
        tabs: h.server.tabs.map((tab) => ({ ...tab })),
        historyBoot: h.server.historyBoot,
        historyVersion: h.server.historyVersion,
        organization: { ...h.server.organization },
      },
    });
    await initPromise;
    await flushMicrotasks();

    assert.equal(h.run("activeTabId"), "t1");
    assert.equal(h.run("document.activeElement === globalThis.activeControl"), true);
    assert.deepEqual(h.focusPromptInputCalls, [], "distinct focused user control suppresses delayed startup prompt focus");
  }

  // 2. Zero-tab delayed startup: distinct interactive user control also suppresses delayed startup prompt focus.
  {
    const h = createHarness(t);
    h.server.tabs = [];
    let resolveTabs;
    h.server.tabsHandler = () => new Promise((resolve) => { resolveTabs = resolve; });

    h.run("startStartupTabsCatalog()");
    const initPromise = h.run("initializeTabs()");
    await flushMicrotasks();
    assert.equal(typeof resolveTabs, "function");

    h.run("globalThis.activeControl = new HTMLElement({ tagName: 'INPUT', parentElement: document.body }); document.activeElement = globalThis.activeControl;");
    resolveTabs({
      data: {
        tabs: [],
        historyBoot: h.server.historyBoot,
        historyVersion: h.server.historyVersion,
        organization: { ...h.server.organization },
      },
    });
    await initPromise;
    await flushMicrotasks();

    assert.equal(h.run("activeTabId"), null);
    assert.deepEqual(h.focusPromptInputCalls, [], "distinct focused user control suppresses zero-tab delayed startup prompt focus");
  }

  // 3. Normal active-tab and zero-tab startup still request deferred prompt focus when body, documentElement,
  // promptInput itself, or a detached/hidden/inert element is active.
  for (const scenario of [
    { name: "active tab with body focus", zeroTabs: false, setupFocus: "document.activeElement = document.body;" },
    { name: "zero tabs with body focus", zeroTabs: true, setupFocus: "document.activeElement = document.body;" },
    { name: "active tab with documentElement focus", zeroTabs: false, setupFocus: "document.activeElement = document.documentElement;" },
    { name: "active tab with promptInput focus", zeroTabs: false, setupFocus: "document.activeElement = elements.promptInput;" },
    { name: "active tab with detached element focus", zeroTabs: false, setupFocus: "document.activeElement = new HTMLElement({ tagName: 'BUTTON', isConnected: false });" },
    { name: "active tab with hidden ancestor focus", zeroTabs: false, setupFocus: "const host = new HTMLElement({ tagName: 'DIV', hidden: true, parentElement: document.body }); document.activeElement = new HTMLElement({ tagName: 'BUTTON', parentElement: host });" },
    { name: "active tab with inert ancestor focus", zeroTabs: false, setupFocus: "const host = new HTMLElement({ tagName: 'DIV', inert: true, parentElement: document.body }); document.activeElement = new HTMLElement({ tagName: 'BUTTON', parentElement: host });" },
  ]) {
    const h = createHarness(t);
    if (scenario.zeroTabs) h.server.tabs = [];
    h.run(scenario.setupFocus);

    h.run("startStartupTabsCatalog()");
    await h.run("initializeTabs()");
    await flushMicrotasks();

    assert.deepEqual(
      h.focusPromptInputCalls,
      [{ defer: true }],
      `${scenario.name} should still request deferred prompt focus`,
    );
  }
});
