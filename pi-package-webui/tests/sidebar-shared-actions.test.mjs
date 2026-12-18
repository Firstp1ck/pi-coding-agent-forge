import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import { createSessionContext } from '../public/session-context.mjs';
import {
  SESSION_ORGANIZATION_STORAGE_KEY,
  createSessionCatalogIndex,
  createSessionOrganization,
  sameSessionPath,
  sessionPathKey,
} from '../public/session-organization.mjs';
import {
  createSessionOrganizationSync,
  normalizeOrganizationTarget,
  organizationTargetKey,
  stripWireTarget,
} from '../public/session-organization-sync.mjs';
import {
  evaluateSidebarContextTransition,
  sameSidebarContextScope,
  sidebarCatalogKey,
} from '../public/sidebar-context-policy.mjs';
import { createSessionShelfState, SESSION_SHELF_STORAGE_KEY } from '../public/session-shelf-state.mjs';
import { createAttentionScheduler } from '../public/session-attention-scheduler.mjs';
import * as actions from '../public/session-sidebar-actions.mjs';

const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

function extract(name) {
  const fn = source.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm'));
  if (fn >= 0) return source.slice(fn, source.indexOf('\n}', fn) + 2);
  const constant = source.search(new RegExp(`^const ${name} = `, 'm'));
  assert.ok(constant >= 0, `Could not extract ${name} from public/app.js`);
  return source.slice(constant, source.indexOf('\n};', constant) + 3);
}

const extractedFunctions = [
  'browserRetiredBootSets', 'isBrowserBootRetired', 'evaluateIncomingBrowserOrganizationContext',
  'isSidebarOrganizationShared', 'isSidebarOrganizationReadOnly',
  'currentSidebarOrganizationScopeKey', 'isSidebarOrganizationScopeStale', 'guardSharedSidebarMutation',
  'sameOrganizationContextScope',
  'sidebarExpansionScopeKey', 'readStoredSidebarExpansionMap', 'writeStoredSidebarExpansionMap',
  'getSidebarExpandedSections', 'setSidebarSectionExpanded',
  'organizationTargetForTab', 'organizationTargetForSaved', 'organizationTargetForRow',
  'liveOrganizationTargetsFromTabs', 'reconcileSidebarLiveTargets',
  'buildSavedCatalogMembershipSignature', 'buildLiveTargetMembershipSignature',
  'maybeTriggerLegacyOrganizationImport', 'handleSavedSessionsCatalogLoaded',
  'handleWorkspaceOrganizationChanged', 'handleSessionOrganizationSyncChange',
  'describeOrganizationActionLabel', 'describeOrganizationRecordState',
  'titleForOrganizationTarget', 'formatSidebarOrganizationConflictMessage',
  'handleSessionOrganizationConflict', 'handleSessionOrganizationContextDrift',
  'handleSessionOrganizationSyncError', 'scheduleSidebarActivityWakeReconcile', 'handleSessionOrganizationChangedEvent',
  'handleSidebarOrganizationStreamGreeting', 'reconcileSidebarOrganizationOnForeground',
  'adoptOrganizationContextUpdate', 'getSharedWorkspacePresence', 'handleDraftPromotedToTab',
  'handleSharedOrganizationActionResult', 'getSidebarOrganizationConflicts',
  'retrySidebarOrganizationConflict', 'dismissSidebarOrganizationConflict',
  'getPendingMetadataRetries', 'recordSidebarMetadataRetry', 'dismissSidebarMetadataRetry',
  'retrySidebarMetadata', 'getSidebarOrganizationStatus', 'renderSidebarOrganizationNotices',
  'reconcileSessionShelves', 'reportSessionShelfResult', 'sidebarBoot',
  'tabSessionPath', 'tabSessionIdForCatalog', 'getSessionCatalogIndex',
  'sessionRefForTab', 'sessionRefForSaved', 'savedSessionForPath', 'savedSessionForTab',
  'parseActivityTime', 'sessionActivityAt', 'savedSessionIsLive', 'savedSessionDeleted',
  'visibleSavedSessions', 'sidebarRows', 'sidebarConversationReplaced', 'applyReplacedConversationTab',
  'projectSessionSidebar', 'sidebarItem', 'unsettleSession', 'settleSavedSidebarRow',
  'unsettleSavedSidebarRow', 'settleSidebarTab', 'createUnsettleButton', 'createTerminalTabSettlementButton',
  'loadSavedSessions', 'newerHistoryVersion', 'pruneSessionOrganization', 'resumeSavedSession',
  'renderSavedSessionRow', 'savedSessionDeletable', 'liveOwnersOfSession', 'noteTitleRouteRefusal',
  'sidebarTargetFor', 'sidebarOrganizationMenuItemState', 'sidebarGroupMapForSurface',
  'defaultSidebarSurface', 'sidebarGroupFragment', 'describeSidebarMenu', 'liveRowMenuState',
  'describeSidebarGroupMenu', 'collectUniqueSharedActions', 'runSidebarGroupAction',
  'runSidebarAction', 'settleFromMenu', 'deleteFailureClosures', 'DELETE_CONFLICT_MESSAGES',
  'refreshDeleteState', 'currentDeleteState', 'deleteSidebarSession',
  'settleSurvivingConversation', 'forgetDeletedSession',
].map(extract).join('\n');

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  const writes = [];
  return {
    writes,
    getItem: key => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => {
      writes.push(key);
      values.set(key, String(value));
    },
    removeItem: key => {
      writes.push(key);
      values.delete(key);
    },
  };
}

function deniedStorage() {
  return {
    writes: [],
    getItem() { throw new Error('SecurityError: storage denied'); },
    setItem() { throw new Error('SecurityError: storage denied'); },
    removeItem() { throw new Error('SecurityError: storage denied'); },
  };
}

function createFakeNode(tag, className = '', text = '') {
  const node = {
    tagName: String(tag || 'div').toUpperCase(),
    className,
    textContent: text,
    dataset: {},
    attributes: {},
    children: [],
    disabled: false,
    type: '',
    draggable: false,
    listeners: {},
    classList: {
      add(...cls) { node.className = [...new Set([...node.className.split(/\s+/).filter(Boolean), ...cls])].join(' '); },
      remove(...cls) { node.className = node.className.split(/\s+/).filter(c => c && !cls.includes(c)).join(' '); },
    },
    setAttribute(k, v) { this.attributes[k] = String(v); },
    getAttribute(k) { return this.attributes[k] ?? null; },
    append(...items) { this.children.push(...items); },
    addEventListener(type, fn) { this.listeners[type] = fn; },
    click(ev = { stopPropagation() {} }) { return this.listeners.click?.(ev); },
    querySelector(sel) {
      if (sel === ':scope > .terminal-tab-button') return this.children.find(c => c?.className?.includes('terminal-tab-button')) || null;
      return null;
    },
    querySelectorAll() { return []; },
  };
  return node;
}

function createFixture({ denied = false, initialStorage = {}, legacyMode = false, extraContext = {} } = {}) {
  const storage = denied ? deniedStorage() : memoryStorage(initialStorage);
  const plain = value => JSON.parse(JSON.stringify(value));
  const sandboxAssert = { ...assert, deepEqual: (actual, expected, message) => assert.deepEqual(plain(actual), plain(expected), message) };
  const context = vm.createContext({
    assert: sandboxAssert,
    structuredClone,
    AbortController,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    Date,
    browserStorage: storage,
    createSessionContext,
    createSessionCatalogIndex,
    createSessionOrganization,
    createSessionOrganizationSync,
    createSessionShelfState,
    createAttentionScheduler,
    sameSessionPath,
    sessionPathKey,
    normalizeOrganizationTarget,
    organizationTargetKey,
    stripWireTarget,
    ...actions,
    SESSION_ORGANIZATION_STORAGE_KEY,
    SESSION_SHELF_STORAGE_KEY,
    evaluateSidebarContextTransition,
    sameSidebarContextScope,
    sidebarCatalogKey,
    storageWrites: () => [...storage.writes],
    legacyOrgRaw: () => { try { return storage.getItem(SESSION_ORGANIZATION_STORAGE_KEY); } catch { return null; } },
    legacyShelfRaw: () => { try { return storage.getItem(SESSION_SHELF_STORAGE_KEY); } catch { return null; } },
    createFakeNode,
    ...extraContext,
  });

  vm.runInContext(`
const SESSION_SHELF_EXPANSION_STORAGE_KEY = 'pi-webui-session-shelf-expansion-v1';
const sidebarExpandedByWorkspace = new Map();
const pendingSidebarMetadataRetries = new Map();
const retiredWorkspaceOrganizationBoots = new Set();
const deletedSessionPaths = new Set();
const closingTerminalTabIds = new Set();
const sidebarGroups = new Map();
const sidebarGroupsBySurface = new Map([['default', sidebarGroups]]);
const remoteTitleSupport = { rename: null, suggest: null };
const provisionalTranscripts = new WeakSet();
const provisionalTranscriptDigests = new WeakMap();
const cachedMessagesByTab = new Map();
const sessionContext = createSessionContext();
const sessionOrganization = createSessionOrganization({ storage: browserStorage });
const sessionShelfState = createSessionShelfState({ storage: browserStorage });

let tabs = [];
let savedSessions = [];
let settledSessionIds = new Set();
let sidebarProjection = null;
let closeUndo = null;
let activeUndoAction = null;
let activeTabId = null;
let draftNavigationRevision = 0;
let openingSession = null;
let historyBoot = 'b1';
let historyVersion = 1;
let savedHistoryVersion = 1;
let historyRequest = 0;
let historyStatus = 'ready';
let savedCanDelete = true;
let agentBackend = 'pi';
let embeddedSplitMode = false;
let startupViewReady = true;
let renderedSessionShelves = true;
let activeWorkspaceSwitchState = null;
let themeCustomizerState = null;
let activeSidebarRenderCatalogIndex = null;
let lastSidebarSavedCatalogSignature = null;
let lastSidebarCatalogContextKey = '';
let lastSidebarCatalogComplete = null;
let lastLegacyImportAttemptKey = '';
let lastSidebarOrgDriftRefreshAt = 0;
const sidebarOrgDriftState = { inFlight: false, pending: null, noProgressKey: '', noProgressCount: 0 };
const sidebarActivityWakeState = { pending: null, waitingForStartup: false, scheduledRevisionByScope: new Map() };
let activeStartupTabsRequest = null;
let lastReportedSidebarOrgErrorKey = '';

let workspaceOrg = ${legacyMode ? 'null' : `{
  boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', initialWorkspaceId: 'ws-1',
  activationGeneration: 1, revision: 1, status: 'ready', readOnly: false, errorCode: null,
  sourceNamedWorkspaceId: null, sourceNamedRevisionId: null,
}`};

const getWorkspaceOrganizationContext = () => (workspaceOrg ? { ...workspaceOrg } : null);
const isWorkspaceOrganizationSupported = () => Boolean(workspaceOrg);
const isWorkspaceOrganizationDegraded = () => Boolean(workspaceOrg && (workspaceOrg.readOnly || workspaceOrg.status === 'degraded'));
const highestSidebarActivationByCatalog = new Map();
const workspaceContextOwnershipKey = (org = workspaceOrg) => org ? [org.boot, org.catalogId, org.workspaceId, org.activationGeneration].join('\\0') : 'legacy';
const normalizeWorkspaceOrganizationContext = raw => (raw && typeof raw === 'object' ? { ...raw } : null);
function adoptWorkspaceOrganizationContext(next) {
  const prev = workspaceOrg ? { ...workspaceOrg } : null;
  workspaceOrg = next ? { ...workspaceOrg, ...next } : null;
  handleWorkspaceOrganizationChanged({ previous: prev, current: workspaceOrg ? { ...workspaceOrg } : null, tabs });
}

const drafts = [];
const draftPinUpdates = [];
const draftConversations = {
  activeId: null,
  error: null,
  list: () => drafts,
  get: id => drafts.find(d => d.id === id) || null,
};
function setLocalDraftPinOrder(draftId, pinOrder) {
  draftPinUpdates.push({ draftId, pinOrder });
  const draft = drafts.find(d => d.id === draftId);
  if (!draft) return false;
  draft.pinOrder = pinOrder === true ? 99 : (pinOrder || null);
  return true;
}

const apiCalls = [];
const events = [];
const focusedMoves = [];
const switchedTabs = [];
const refreshedTabsCalls = [];
const appliedTabMetadata = [];
const confirms = [];
let confirmResult = true;
let renderCount = 0;

const server = {
  records: [],
  excludedSavedIdentities: [],
  saved: [],
  complete: true,
  getOrganizationHandler: null,
  putHandler: null,
  historyPostHandler: null,
  deleteHandler: null,
  switchTabHandler: null,
  refreshTabsHandler: null,
};

async function api(path, options = {}) {
  apiCalls.push({
    path,
    method: options.method || 'GET',
    scoped: options.scoped,
    body: options.body ? JSON.parse(JSON.stringify(options.body)) : undefined,
  });
  if (path.startsWith('/api/session-organization')) {
    if ((options.method || 'GET') === 'GET') {
      if (server.getOrganizationHandler) return server.getOrganizationHandler(path, options);
      return {
        ok: true,
        data: {
          ...workspaceOrg,
          unchanged: false,
          records: server.records.map(r => structuredClone(r)),
          excludedSavedIdentities: server.excludedSavedIdentities.map(e => structuredClone(e)),
        },
      };
    }
    if (options.method === 'PUT') {
      if (server.putHandler) return server.putHandler(options.body);
      const results = [];
      if (Array.isArray(options.body.actions)) {
        workspaceOrg.revision += 1;
        let maxPin = server.records.reduce((m, r) => Math.max(m, r.pinOrder || 0), 0);
        options.body.actions.forEach((act, index) => {
          const key = organizationTargetKey(act.target);
          let rec = server.records.find(r => organizationTargetKey(r) === key);
          if (!rec) {
            rec = { ...act.target, revision: 0 };
            server.records.push(rec);
          }
          rec.revision += 1;
          if (act.action === 'pin') rec.pinOrder = ++maxPin;
          else if (act.action === 'unpin') rec.pinOrder = null;
          else if (act.action === 'settle') { rec.place = 'settled'; rec.pinOrder = null; }
          else if (act.action === 'unsettle') { rec.place = 'top'; rec.mark = null; }
          results.push({ index, ok: true, action: act.action, target: act.target, record: structuredClone(rec) });
        });
        return { ok: true, data: { ...workspaceOrg, committed: true, partial: false, results } };
      }
      if (Array.isArray(options.body.items)) {
        workspaceOrg.revision += 1;
        let maxPin = server.records.reduce((m, r) => Math.max(m, r.pinOrder || 0), 0);
        options.body.items.forEach((item, index) => {
          const key = organizationTargetKey(item.target);
          let rec = server.records.find(r => organizationTargetKey(r) === key);
          if (!rec) {
            rec = { ...item.target, revision: 0 };
            server.records.push(rec);
          }
          rec.revision += 1;
          if (item.place && !rec.place) rec.place = item.place;
          if (item.pinned === true && !rec.pinOrder) rec.pinOrder = ++maxPin;
          results.push({ index, ok: true, acknowledged: true, status: 'applied', target: item.target, record: structuredClone(rec) });
        });
        return { ok: true, data: { ...workspaceOrg, committed: true, partial: false, results } };
      }
    }
  }
  if (path === '/api/tabs/history' && (options.method || 'GET') === 'GET') {
    return {
      ok: true,
      data: {
        sessions: server.saved.map(s => ({ ...s })),
        complete: server.complete,
        historyBoot,
        historyVersion,
        canDelete: true,
      },
    };
  }
  if (path === '/api/tabs/history' && options.method === 'POST') {
    if (server.historyPostHandler) return server.historyPostHandler(options.body);
    throw new Error('Unexpected POST /api/tabs/history');
  }
  if (path === '/api/tabs/history/delete' && options.method === 'POST') {
    if (server.deleteHandler) return server.deleteHandler(options.body);
    throw new Error('Unexpected POST /api/tabs/history/delete');
  }
  throw new Error('Unexpected API call: ' + (options.method || 'GET') + ' ' + path);
}

const sessionOrganizationSync = createSessionOrganizationSync({
  api,
  storage: browserStorage,
  localOrganization: sessionOrganization,
  isVisible: () => true,
  onChange: () => handleSessionOrganizationSyncChange(),
  onConflict: conflict => handleSessionOrganizationConflict(conflict),
  onContextDrift: info => handleSessionOrganizationContextDrift(info),
  onError: error => handleSessionOrganizationSyncError(error),
});

const document = { visibilityState: 'visible' };
const elements = { promptInput: { value: '' }, workspaceSaveButton: { disabled: false } };
const composerStore = { getDraft: () => '' };
const make = (tag, cls, text) => createFakeNode(tag, cls, text);
const sessionMenuIcon = (_doc, name) => ({ icon: name });
const applyStyledTooltip = () => {};
const appendTerminalTabContent = () => {};
const tabGroupTitle = cwd => cwd || 'folder';
const terminalDisplayGroupTitle = (_f, fallback) => fallback;
const threadDisplayTitle = title => title || '';
const normalizeDisplayPath = p => p;
const hasAvailableCommand = () => false;
const markSidebarRow = (el, item) => { el.dataset.sidebarKey = item?.row?.key || ''; return el; };
const draftDisplayTitle = draft => draft?.title || 'Draft';
const tabIndicator = tab => ({ state: tab.state === 'input' ? 'blocked' : tab.state || 'idle' });
const activityForTab = tab => ({ isWorking: tab.state === 'working', completionSerial: tab.activity?.completionSerial || 0 });
const tabPendingBlockerCount = tab => (tab.state === 'input' ? 1 : 0);
const tabAppRunnerRunningRun = () => null;
const workflowRunningCountForTab = () => 0;
const sessionShelfRecord = tab => ({
  id: tab.id,
  identity: JSON.stringify([tab.createdAt || '', tab.sessionFile || '']),
  state: tab.state || 'idle',
  completionSerial: tab.activity?.completionSerial || 0,
});
const addEvent = (message, level) => events.push([level, message]);
const dismissUndoToast = () => {};
const visibleSidebarKeys = () => [];
const focusSidebarAfterRemoval = () => {};
const restoreSidebarRowFocus = () => {};
const focusSidebarDestination = (section, key) => focusedMoves.push({ section, key });
const afterSidebarRender = fn => fn();
const sidebarControl = key => ({ focus() { focusedMoves.push({ controlKey: key }); } });
const activeTabContext = () => ({ tabId: activeTabId, generation: 1 });
const isCurrentTabContext = ctx => ctx.tabId === activeTabId;
const connectEvents = () => {};
const sessionEvents = { close: () => {} };
const cacheMessagesForTab = (tabId, messages, sessionKey) => cachedMessagesByTab.set(tabId, { messages, sessionKey });
function applyTabMetadata(tab, { render = true } = {}) {
  appliedTabMetadata.push({ tab, render });
  const idx = tabs.findIndex(item => item.id === tab.id);
  if (idx === -1) tabs.push(tab);
  else tabs[idx] = { ...tabs[idx], ...tab };
  if (render) renderTabs();
}
function applyClosedTabs(next) { tabs = next.map(t => ({ ...t })); }
async function activateFallbackAfterClose() { return true; }
async function appConfirm(options) { confirms.push(options); return confirmResult; }
async function switchTab(tabId) {
  switchedTabs.push({ tabId, hasCachedProvisional: cachedMessagesByTab.has(tabId) });
  activeTabId = tabId;
  if (server.switchTabHandler) return server.switchTabHandler(tabId);
}
async function refreshTabs() {
  refreshedTabsCalls.push(Date.now());
  if (server.refreshTabsHandler) return server.refreshTabsHandler();
  return tabs;
}
function refreshSavedSessions() {
  historyRequest += 1;
  return loadSavedSessions(historyRequest);
}
function latestHistoryRead() { return false; }
function usesSessionShelves() { return true; }
function renderTabs() {
  renderCount += 1;
  projectSessionSidebar();
}
function scheduleTabsRender() { renderTabs(); }
function flushMicrotasks() { return new Promise(resolve => setTimeout(resolve, 0)); }

${extractedFunctions}
`, context);

  return code => vm.runInContext(`(async () => { try { ${code} } finally { sessionOrganizationSync.dispose(); } })()`, context);
}

test('early shared read, SSE organization change without history scan, and stream greeting reconciliation', async () => {
  await createFixture()(`
    const targetA = { kind: 'saved', path: '/s/a.jsonl', sessionId: 'sa' };
    server.saved = [{ id: 'sa', path: '/s/a.jsonl', cwd: '/w', title: 'Alpha', revision: 'r1' }];
    server.records = [{ ...targetA, revision: 1, place: 'top', pinOrder: 3 }];
    handleWorkspaceOrganizationChanged({ previous: null, current: { ...workspaceOrg }, tabs: [] });
    await flushMicrotasks();
    assert.equal(apiCalls.filter(c => c.path.startsWith('/api/session-organization')).length, 1, 'initial context triggers immediate org read');
    assert.equal(apiCalls.filter(c => c.path === '/api/tabs/history').length, 0, 'org read never triggers a history scan');

    // SSE organization change advances revision and triggers conditional read only.
    workspaceOrg.revision = 2;
    server.records = [{ ...targetA, revision: 2, place: 'settled', pinOrder: null }];
    handleSessionOrganizationChangedEvent({ boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 2 });
    await flushMicrotasks();
    const orgGets = apiCalls.filter(c => c.path.startsWith('/api/session-organization') && c.method === 'GET');
    assert.equal(orgGets.length, 2);
    assert.match(orgGets[1].path, /sinceRevision=1/);
    assert.equal(apiCalls.filter(c => c.path === '/api/tabs/history').length, 0, 'SSE org edit must not trigger history scan');

    // Stream greeting at newer same-scope revision reconciles immediately.
    workspaceOrg.revision = 3;
    server.records = [{ ...targetA, revision: 3, place: 'top', pinOrder: 9 }];
    handleSidebarOrganizationStreamGreeting({ organization: { ...workspaceOrg } });
    await flushMicrotasks();
    assert.equal(sessionOrganizationSync.recordFor(targetA)?.pinOrder, 9);

    // Stale activation in stream greeting is ignored; ahead activation triggers authoritative refreshTabs.
    const refreshesBefore = refreshedTabsCalls.length;
    handleSidebarOrganizationStreamGreeting({ organization: { ...workspaceOrg, activationGeneration: 0 } });
    assert.equal(refreshedTabsCalls.length, refreshesBefore, 'stale activation ignored');
    handleSidebarOrganizationStreamGreeting({ organization: { ...workspaceOrg, workspaceId: 'ws-2', activationGeneration: 2 } });
    assert.equal(refreshedTabsCalls.length, refreshesBefore + 1, 'ahead activation triggers authoritative tabs refresh');
  `);
});

test('catalog membership visibility change refetches full organization without extra history scans', async () => {
  await createFixture()(`
    const targetA = { kind: 'saved', path: '/s/a.jsonl', sessionId: 'sa' };
    server.saved = [{ id: 'sa', path: '/s/a.jsonl', cwd: '/w', title: 'Alpha', revision: 'r1' }];
    server.records = [{ ...targetA, revision: 1, place: 'top', pinOrder: 4 }];
    handleWorkspaceOrganizationChanged({ previous: null, current: { ...workspaceOrg }, tabs: [] });
    await flushMicrotasks();
    await refreshSavedSessions();
    await flushMicrotasks();
    const orgGetsAfterBoot = apiCalls.filter(c => c.path.startsWith('/api/session-organization') && c.method === 'GET').length;
    assert.equal(orgGetsAfterBoot, 1, 'initial history load does not cause redundant org refetch');

    // Folder disappears (same org revision 1!) -> saved catalog membership changes -> full org refetch.
    server.saved = [];
    server.records = [];
    await refreshSavedSessions();
    await flushMicrotasks();
    assert.equal(sessionOrganizationSync.recordFor(targetA), null);

    // Folder returns (still same org revision 1!) -> saved catalog membership changes -> full org refetch restores pin.
    server.saved = [{ id: 'sa', path: '/s/a.jsonl', cwd: '/w', title: 'Alpha', revision: 'r1' }];
    server.records = [{ ...targetA, revision: 1, place: 'top', pinOrder: 4 }];
    await refreshSavedSessions();
    await flushMicrotasks();
    const fullGets = apiCalls.filter(c => c.path === '/api/session-organization' && c.method === 'GET');
    assert.equal(fullGets.length, 3, 'membership disappearance and return each trigger full org refetch');
    assert.equal(sessionOrganizationSync.recordFor(targetA)?.pinOrder, 4, 'pin is restored when folder becomes visible again');
  `);
});

test('verified fill-only legacy migration runs once in initial workspace after visible catalog and tolerates denied storage', async () => {
  const legacyOrg = JSON.stringify({
    v: 1,
    pinSerial: 2,
    entries: [{ sessionId: 'sa', path: '/s/a.jsonl', place: 'top', pin: 2 }],
  });
  await createFixture({ initialStorage: { [SESSION_ORGANIZATION_STORAGE_KEY]: legacyOrg } })(`
    server.saved = [{ id: 'sa', path: '/s/a.jsonl', cwd: '/w', title: 'Alpha', revision: 'r1' }];
    historyStatus = 'loading';
    handleWorkspaceOrganizationChanged({ previous: null, current: { ...workspaceOrg }, tabs: [] });
    await flushMicrotasks();
    assert.equal(apiCalls.filter(c => c.method === 'PUT').length, 0, 'migration waits while saved catalog is still loading');

    await refreshSavedSessions();
    await flushMicrotasks();
    const migrationPuts = apiCalls.filter(c => c.method === 'PUT' && Array.isArray(c.body?.items));
    assert.equal(migrationPuts.length, 1, 'migration runs once after visible saved catalog + org snapshot');
    assert.equal(migrationPuts[0].body.items[0].target.sessionId, 'sa');
    assert.equal(migrationPuts[0].body.items[0].pinned, true);

    // Non-initial workspace never triggers migration.
    workspaceOrg = { ...workspaceOrg, workspaceId: 'ws-2', activationGeneration: 2, revision: 1 };
    handleWorkspaceOrganizationChanged({ previous: { ...workspaceOrg, workspaceId: 'ws-1', activationGeneration: 1 }, current: { ...workspaceOrg }, tabs: [] });
    await flushMicrotasks();
    assert.equal(apiCalls.filter(c => c.method === 'PUT' && Array.isArray(c.body?.items)).length, 1);
  `);

  // Denied storage still allows shared reads, edits, and per-workspace expansion in memory.
  await createFixture({ denied: true })(`
    const targetA = { kind: 'saved', path: '/s/a.jsonl', sessionId: 'sa' };
    server.saved = [{ id: 'sa', path: '/s/a.jsonl', cwd: '/w', title: 'Alpha', revision: 'r1' }];
    handleWorkspaceOrganizationChanged({ previous: null, current: { ...workspaceOrg }, tabs: [] });
    await flushMicrotasks();
    await refreshSavedSessions();
    renderTabs();
    await runSidebarAction('pin', 'saved:/s/a.jsonl');
    await flushMicrotasks();
    assert.equal(sessionOrganizationSync.recordFor(targetA)?.pinOrder, 1, 'shared pin works even when localStorage throws');
    setSidebarSectionExpanded('settled', true);
    assert.equal(getSidebarExpandedSections().settled, true, 'section expansion falls back to memory when storage is denied');
  `);
});

test('inactive-only exclusions, saved top outside Settled count, zero v1 mirroring, and shared presence provider', async () => {
  await createFixture()(`
    const topSaved = { kind: 'saved', path: '/s/top.jsonl', sessionId: 's-top' };
    const excludedSaved = { kind: 'saved', path: '/s/other-ws.jsonl', sessionId: 's-other' };
    server.saved = [
      { id: 's-top', path: '/s/top.jsonl', cwd: '/w', title: 'Top Saved', revision: 'r1' },
      { id: 's-other', path: '/s/other-ws.jsonl', cwd: '/w', title: 'Other WS Unsettled', revision: 'r1' },
      { id: 's-settled', path: '/s/settled.jsonl', cwd: '/w', title: 'Shared Settled', revision: 'r1' },
    ];
    server.records = [{ ...topSaved, revision: 1, place: 'top', pinOrder: 2 }];
    server.excludedSavedIdentities = [{ sessionId: 's-other', path: '/s/other-ws.jsonl' }];
    drafts.push({ id: 'd1', text: 'local draft', title: 'My Draft', pinOrder: 5 });

    handleWorkspaceOrganizationChanged({ previous: null, current: { ...workspaceOrg }, tabs: [] });
    await flushMicrotasks();
    await refreshSavedSessions();
    const proj = projectSessionSidebar();

    assert.equal(proj.excluded.length, 1);
    assert.equal(proj.excluded[0].session.id, 's-other', 'inactive-only row excluded before Settled fallback');
    assert.equal(proj.settled.map(i => i.row.session.id).join(','), 's-settled', 'only non-excluded settled row counts in Settled');
    assert.equal(proj.pinned.map(i => i.row.key).join(','), 'draft:d1,saved:/s/top.jsonl', 'pinned list includes local draft and shared pin');
    assert.equal(savedSessions.some(s => s.id === 's-other'), true, 'excluded row stays available in savedSessions for full Resume picker');

    const presence = getSharedWorkspacePresence();
    assert.deepEqual(presence, { hasSharedChoices: true, savedUnsettledCount: 1, pinCount: 1 }, 'presence counts shared choices excluding local drafts and excluded rows');
    assert.equal(legacyOrgRaw(), null, 'projection never writes to legacy v1 organization key');
    assert.equal(legacyShelfRaw(), null, 'projection never writes to legacy v1 shelf key');
  `);
});

test('pinned drafts stay local until real tab and promotion sends only resulting real target', async () => {
  await createFixture()(`
    drafts.push({ id: 'd1', text: 'hello', title: 'Draft A', pinOrder: null });
    handleWorkspaceOrganizationChanged({ previous: null, current: { ...workspaceOrg }, tabs: [] });
    await flushMicrotasks();
    renderTabs();

    await runSidebarAction('pin', 'draft:d1');
    await flushMicrotasks();
    assert.equal(draftPinUpdates.length, 1);
    assert.equal(apiCalls.filter(c => c.method === 'PUT').length, 0, 'pinning a draft never sends PUT to shared org');

    const realTarget = { kind: 'transient', token: 'tok-9', boot: 'b1', tabId: 't9', createdAt: 'c9', generation: 1 };
    const newTab = { id: 't9', createdAt: 'c9', title: 'Draft A', organizationTarget: realTarget };
    handleDraftPromotedToTab({ draftId: 'd1', tab: newTab, title: 'Draft A', pinned: true });
    await flushMicrotasks();
    const puts = apiCalls.filter(c => c.method === 'PUT');
    assert.equal(puts.length, 1);
    assert.deepEqual(puts[0].body.actions, [{ action: 'pin', target: realTarget, expectedRevision: 0 }]);
    assert.equal(JSON.stringify(puts[0].body).includes('d1'), false, 'no draftId leaks onto the wire');

    // Unpinned draft promotion sends nothing.
    handleDraftPromotedToTab({ draftId: 'd2', tab: newTab, title: 'Draft B', pinned: false });
    await flushMicrotasks();
    assert.equal(apiCalls.filter(c => c.method === 'PUT').length, 1);
  `);
});

test('group pin-all, Unpin all, partial conflict with explicit latest state and explicit Retry/Dismiss without auto-replay', async () => {
  await createFixture()(`
    const t1Target = { kind: 'saved', path: '/s/1.jsonl', sessionId: 's1' };
    const t2Target = { kind: 'saved', path: '/s/2.jsonl', sessionId: 's2' };
    tabs = [
      { id: 't1', createdAt: 'c1', title: 'Alpha', sessionId: 's1', sessionFile: '/s/1.jsonl', organizationTarget: t1Target },
      { id: 't2', createdAt: 'c2', title: 'Beta', sessionId: 's2', sessionFile: '/s/2.jsonl', organizationTarget: t2Target },
    ];
    activeTabId = 't1';
    handleWorkspaceOrganizationChanged({ previous: null, current: { ...workspaceOrg }, tabs });
    await flushMicrotasks();
    renderTabs();

    sidebarGroups.set('group:top:cwd:/w', { key: 'top:cwd:/w', shelfSection: 'top', tabs: [...tabs] });

    let putCount = 0;
    server.putHandler = body => {
      putCount += 1;
      if (putCount === 1) {
        // Reverse order for pin-all: [t2, t1]. t2 conflicts (already settled rev 4), t1 succeeds!
        assert.equal(body.actions[0].target.sessionId, 's2', 'pin-all sends members in reverse order so first row is newest pin');
        assert.equal(body.actions[1].target.sessionId, 's1');
        workspaceOrg.revision = 5;
        const settledB = { ...t2Target, revision: 4, place: 'settled', pinOrder: null };
        const pinnedA = { ...t1Target, revision: 1, place: 'top', pinOrder: 10 };
        server.records = [settledB, pinnedA];
        return {
          ok: true,
          data: {
            ...workspaceOrg,
            committed: true,
            partial: true,
            results: [
              { index: 0, ok: false, action: 'pin', target: t2Target, code: 'REVISION_CONFLICT', message: 'Conversation organization changed; refresh before retrying.', currentState: settledB, currentRevision: 4 },
              { index: 1, ok: true, action: 'pin', target: t1Target, record: pinnedA },
            ],
          },
        };
      }
      // Explicit retry of t2 at expectedRevision 4 succeeds.
      assert.deepEqual(body.actions, [{ action: 'pin', target: t2Target, expectedRevision: 4 }]);
      workspaceOrg.revision = 6;
      const pinnedB = { ...t2Target, revision: 5, place: 'settled', pinOrder: 11 };
      server.records = server.records.map(r => (r.sessionId === 's2' ? pinnedB : r));
      return {
        ok: true,
        data: {
          ...workspaceOrg,
          committed: true,
          partial: false,
          results: [{ index: 0, ok: true, action: 'pin', target: t2Target, record: pinnedB }],
        },
      };
    };

    const focusBefore = focusedMoves.length;
    await runSidebarGroupAction('pin-all', 'group:top:cwd:/w', { focus: false });
    await flushMicrotasks();
    assert.equal(focusedMoves.length, focusBefore, 'focus:false skips desktop focus moves for mobile reuse');
    assert.equal(activeTabId, 't1', 'conflict preserves active selection');
    assert.equal(putCount, 1, 'no automatic replay on conflict');

    // Unrelated success (t1) stays pinned; conflicted thread (t2) shows latest server state (settled).
    renderTabs();
    assert.equal(sidebarProjection.byKey.get('tab:t1').pin, 10);
    assert.equal(sidebarProjection.byKey.get('tab:t2').section, 'settled');
    assert.equal(sidebarProjection.byKey.get('tab:t2').pin, 0);

    const conflicts = getSidebarOrganizationConflicts();
    assert.equal(conflicts.length, 1);
    const notices = renderSidebarOrganizationNotices();
    assert.ok(notices, 'conflict notice rendered');
    const conflictCard = notices.children.find(c => c.dataset.conflictId === conflicts[0].id);
    assert.match(conflictCard.children[0].textContent, /Beta/);
    assert.match(conflictCard.children[0].textContent, /Unpinned · Settled · rev 4/);

    // Explicit Retry applies intended Pin at latest revision 4.
    const retryResult = await retrySidebarOrganizationConflict(conflicts[0].id);
    await flushMicrotasks();
    assert.equal(retryResult.ok, true);
    assert.equal(putCount, 2);
    assert.equal(getSidebarOrganizationConflicts().length, 0);
    assert.equal(sessionOrganizationSync.recordFor(t2Target)?.pinOrder, 11);
  `);
});

test('degraded read-only mode disables shared controls without silent fallback while keeping local draft pins working', async () => {
  await createFixture()(`
    const targetA = { kind: 'saved', path: '/s/a.jsonl', sessionId: 'sa' };
    server.saved = [{ id: 'sa', path: '/s/a.jsonl', cwd: '/w', title: 'Alpha', revision: 'r1' }];
    drafts.push({ id: 'd1', text: 'draft', title: 'Draft', pinOrder: null });
    workspaceOrg = { ...workspaceOrg, status: 'degraded', readOnly: true, errorCode: 'STORE_CORRUPT' };
    handleWorkspaceOrganizationChanged({ previous: null, current: { ...workspaceOrg }, tabs: [] });
    await refreshSavedSessions();
    renderTabs();

    const savedMenu = describeSidebarMenu('saved:/s/a.jsonl');
    const pinItem = savedMenu.items.find(i => i.id === 'pin');
    const unsettleItem = savedMenu.items.find(i => i.id === 'unsettle');
    assert.equal(pinItem.disabled, true, 'shared Pin disabled while degraded');
    assert.equal(unsettleItem.disabled, true, 'shared Unsettle disabled while degraded');

    const rowNode = renderSavedSessionRow(server.saved[0], sidebarItem('saved:/s/a.jsonl'));
    const inlineActionBtn = rowNode.children[1].children[0];
    assert.equal(inlineActionBtn.disabled, true, 'inline saved Unsettle disabled while degraded');

    // Calling runSidebarAction directly refuses without touching legacy v1 storage.
    await runSidebarAction('pin', 'saved:/s/a.jsonl');
    assert.equal(apiCalls.filter(c => c.method === 'PUT').length, 0);
    assert.equal(legacyOrgRaw(), null, 'degraded mode must never silently fall back to local v1 storage');

    // Local draft pin remains allowed.
    const draftMenu = describeSidebarMenu('draft:d1');
    assert.notEqual(draftMenu.items.find(i => i.id === 'pin').disabled, true);
    await runSidebarAction('pin', 'draft:d1');
    assert.equal(draftPinUpdates.length, 1);

    const notices = renderSidebarOrganizationNotices();
    assert.ok(notices.children.some(c => c.dataset.organizationDegraded === 'true'));
  `);
});

test('linear catalog ownership keeps colliding IDs visible and blocks ambiguous destructive delete', async () => {
  await createFixture()(`
    savedSessions = [
      { id: 'dup-id', path: '/s/one.jsonl', cwd: '/w', title: 'One', revision: 'r1' },
      { id: 'dup-id', path: '/s/two.jsonl', cwd: '/w', title: 'Two', revision: 'r1' },
      { id: 'uniq-id', path: '/s/three.jsonl', cwd: '/w', title: 'Three', revision: 'r1' },
    ];
    tabs = [
      { id: 't-pathless-dup', createdAt: 'c1', title: 'Dup Pathless', sessionId: 'dup-id', sessionFile: '', actionToken: 'tok-1' },
      { id: 't-pathless-uniq', createdAt: 'c2', title: 'Uniq Pathless', sessionId: 'uniq-id', sessionFile: '', actionToken: 'tok-2' },
    ];
    const visible = visibleSavedSessions();
    assert.deepEqual(visible.map(s => s.path), ['/s/one.jsonl', '/s/two.jsonl'], 'colliding IDs never hide distinct files; unambiguous pathless owner hides its single saved row');
    assert.deepEqual(liveOwnersOfSession(savedSessions[2]).map(t => t.id), ['t-pathless-uniq']);

    renderTabs();
    const targetOne = sidebarTargetFor(sidebarItem('saved:/s/one.jsonl'));
    assert.equal(targetOne.canDelete, false, 'ambiguous colliding-ID saved row disables destructive delete');
    const targetUniq = sidebarTargetFor(sidebarItem('tab:t-pathless-uniq'));
    assert.equal(targetUniq.canDelete, true, 'unambiguous pathless live owner remains deletable');
  `);
});

test('metadata-only Unsettle never starts Pi or posts to history in both shared and legacy modes', async () => {
  // Shared mode
  await createFixture()(`
    const targetA = { kind: 'saved', path: '/s/a.jsonl', sessionId: 'sa' };
    server.saved = [{ id: 'sa', path: '/s/a.jsonl', cwd: '/w', title: 'Alpha', revision: 'r1' }];
    server.records = [{ ...targetA, revision: 1, place: 'settled', pinOrder: 3 }];
    activeTabId = 'tab-other';
    handleWorkspaceOrganizationChanged({ previous: null, current: { ...workspaceOrg }, tabs: [] });
    await flushMicrotasks();
    await refreshSavedSessions();
    renderTabs();

    await runSidebarAction('unsettle', 'saved:/s/a.jsonl');
    await flushMicrotasks();
    assert.equal(apiCalls.filter(c => c.path === '/api/tabs/history' && c.method === 'POST').length, 0, 'shared Unsettle never calls POST /api/tabs/history');
    assert.equal(switchedTabs.length, 0, 'Unsettle never changes active selection');
    assert.equal(activeTabId, 'tab-other');
    assert.equal(sessionOrganizationSync.recordFor(targetA)?.place, 'top');
    assert.equal(sessionOrganizationSync.recordFor(targetA)?.pinOrder, 3, 'Unsettle retains pin');
    assert.deepEqual(focusedMoves.at(-1), { section: 'top', key: 'saved:/s/a.jsonl' });
  `);

  // Legacy mode (metadata-only Unsettle also never starts Pi!)
  await createFixture({ legacyMode: true })(`
    server.saved = [{ id: 'sa', path: '/s/a.jsonl', cwd: '/w', title: 'Alpha', revision: 'r1' }];
    await refreshSavedSessions();
    renderTabs();
    assert.equal(sidebarProjection.byKey.get('saved:/s/a.jsonl').section, 'settled');

    const rowNode = renderSavedSessionRow(server.saved[0], sidebarItem('saved:/s/a.jsonl'));
    const inlineUnsettle = rowNode.children[1].children[0];
    inlineUnsettle.click();
    await flushMicrotasks();
    assert.equal(apiCalls.filter(c => c.path === '/api/tabs/history' && c.method === 'POST').length, 0, 'legacy Unsettle never starts Pi');
    assert.equal(sidebarProjection.byKey.get('saved:/s/a.jsonl').section, 'top');
    assert.deepEqual(focusedMoves.at(-1), { section: 'top', key: 'saved:/s/a.jsonl' });
  `);
});

test('resumeSavedSession paints provisional snapshot before slow prime, guards duplicates/navigation, and never replays old settlement', async () => {
  await createFixture()(`
    const targetA = { kind: 'saved', path: '/s/a.jsonl', sessionId: 'sa' };
    server.saved = [{ id: 'sa', path: '/s/a.jsonl', cwd: '/w', title: 'Alpha', revision: 'r1' }];
    handleWorkspaceOrganizationChanged({ previous: null, current: { ...workspaceOrg }, tabs: [] });
    await flushMicrotasks();
    await refreshSavedSessions();
    renderTabs();

    let resolveSlowPrime;
    const slowPrime = new Promise(resolve => { resolveSlowPrime = resolve; });
    let resolveHistoryPost;
    const historyPostGate = new Promise(resolve => { resolveHistoryPost = resolve; });
    const provisionalMessages = [{ role: 'user', content: 'Hello from snapshot' }];

    server.historyPostHandler = async body => {
      assert.deepEqual(body, { sessionPath: '/s/a.jsonl', sessionId: 'sa', includeSnapshot: true });
      await historyPostGate;
      return {
        ok: true,
        data: {
          tab: { id: 't-resumed', createdAt: 'c10', title: 'Alpha', sessionId: 'sa', sessionFile: '/s/a.jsonl', organizationTarget: targetA },
          initialSnapshot: { messages: provisionalMessages, digest: 'sha256:abc' },
        },
      };
    };
    server.switchTabHandler = async () => { await slowPrime; };

    const firstOpen = resumeSavedSession(server.saved[0]);
    // Duplicate click while opening is ignored and menu actions are disabled.
    const dupOpen = resumeSavedSession(server.saved[0]);
    const menuDuringOpen = describeSidebarMenu('saved:/s/a.jsonl');
    assert.equal(menuDuringOpen.items.find(i => i.id === 'open').disabled, true);
    assert.equal(menuDuringOpen.items.find(i => i.id === 'pin').disabled, true);

    resolveHistoryPost();
    await Promise.all([firstOpen, dupOpen]);
    await flushMicrotasks();

    assert.equal(apiCalls.filter(c => c.path === '/api/tabs/history' && c.method === 'POST').length, 1, 'only one Pi start');
    assert.equal(switchedTabs.length, 1, 'switchTab called before slow prime completes');
    assert.equal(switchedTabs[0].tabId, 't-resumed');
    assert.equal(switchedTabs[0].hasCachedProvisional, true, 'provisional transcript cached before switchTab');
    assert.equal(provisionalTranscripts.has(provisionalMessages), true);
    assert.equal(provisionalTranscriptDigests.get(provisionalMessages), 'sha256:abc');
    assert.equal(legacyOrgRaw(), null, 'shared Resume never writes or replays old settlement to legacy v1');
    resolveSlowPrime();

    // Newer navigation guard: navigating away while Resume is in flight prevents focus/tab theft.
    let releaseSecondPost;
    server.historyPostHandler = async () => {
      await new Promise(resolve => { releaseSecondPost = resolve; });
      return {
        ok: true,
        data: {
          tab: { id: 't-late', createdAt: 'c11', title: 'Beta', sessionId: 'sb', sessionFile: '/s/b.jsonl', organizationTarget: { kind: 'saved', path: '/s/b.jsonl', sessionId: 'sb' } },
          initialSnapshot: { messages: [{ role: 'user', content: 'Beta' }], digest: 'sha256:def' },
        },
      };
    };
    const lateOpen = resumeSavedSession({ id: 'sb', path: '/s/b.jsonl', cwd: '/w', title: 'Beta' });
    draftNavigationRevision += 1;
    releaseSecondPost();
    await lateOpen;
    assert.equal(switchedTabs.length, 1, 'newer navigation prevents late Resume from stealing active selection');
  `);
});

test('delete partial metadata failure and stop-then-delete-failure retry metadata-only without repeating delete', async () => {
  await createFixture()(`
    const targetA = { kind: 'saved', path: '/s/a.jsonl', sessionId: 'sa' };
    server.saved = [{ id: 'sa', path: '/s/a.jsonl', cwd: '/w', title: 'Alpha', revision: 'r1' }];
    server.records = [{ ...targetA, revision: 1, place: 'top', pinOrder: 2 }];
    handleWorkspaceOrganizationChanged({ previous: null, current: { ...workspaceOrg }, tabs: [] });
    await flushMicrotasks();
    await refreshSavedSessions();
    renderTabs();

    server.deleteHandler = body => {
      if (body.metadataRetryId) {
        workspaceOrg.revision += 1;
        return { ok: true, data: { retried: true, kind: 'delete_retirement', metadataRetryId: body.metadataRetryId, organization: { ...workspaceOrg } } };
      }
      server.saved = [];
      return {
        ok: true,
        data: {
          method: 'trash',
          sessionPath: '/s/a.jsonl',
          closedIds: [],
          tabs: [],
          organization: { ...workspaceOrg },
          organizationMetadataPartial: true,
          organizationMetadataError: {
            code: 'LOCK_TIMEOUT',
            message: 'Sidebar organization storage is busy; retry metadata update shortly.',
            retryable: true,
            retryId: 'retire_1',
          },
        },
      };
    };

    await deleteSidebarSession('saved:/s/a.jsonl');
    assert.equal(sessionOrganizationSync.recordFor(targetA), null, 'deleted target retired locally');
    assert.equal(legacyOrgRaw(), null, 'shared delete never touches legacy v1 storage');
    const pending = getPendingMetadataRetries();
    assert.equal(pending.length, 1);
    assert.equal(pending[0].retryId, 'retire_1');
    assert.equal(pending[0].endpoint, '/api/tabs/history/delete');

    const retried = await retrySidebarMetadata('retire_1');
    assert.equal(retried.ok, true);
    const retryCall = apiCalls.filter(c => c.path === '/api/tabs/history/delete').at(-1);
    assert.deepEqual(retryCall.body, { metadataRetryId: 'retire_1' }, 'metadata retry sends ONLY metadataRetryId and never resends delete fields');
    assert.equal(getPendingMetadataRetries().length, 0);
  `);
});

test('conflict notice resolves latest authoritative state (including promotedTo, optimistic isolation, and deletion/absence) without blind replay', async () => {
  await createFixture()(`
    const targetB = { kind: 'saved', path: '/s/2.jsonl', sessionId: 's2' };
    tabs = [
      { id: 't2', createdAt: 'c2', title: 'Beta', sessionId: 's2', sessionFile: '/s/2.jsonl', organizationTarget: targetB },
    ];
    handleWorkspaceOrganizationChanged({ previous: null, current: { ...workspaceOrg }, tabs });
    await flushMicrotasks();
    renderTabs();

    let putCount = 0;
    server.putHandler = () => {
      putCount += 1;
      workspaceOrg.revision = 2;
      const settledRev2 = { ...targetB, revision: 2, place: 'settled', pinOrder: null };
      server.records = [settledRev2];
      return {
        ok: true,
        data: {
          ...workspaceOrg,
          committed: false,
          partial: true,
          results: [
            {
              index: 0,
              ok: false,
              action: 'pin',
              target: targetB,
              code: 'REVISION_CONFLICT',
              message: 'Conversation organization changed; refresh before retrying.',
              currentState: settledRev2,
              currentRevision: 2,
            },
          ],
        },
      };
    };

    await runSidebarAction('pin', 'tab:t2');
    await flushMicrotasks();
    assert.equal(putCount, 1, 'conflict never blindly replays');
    const conflicts = getSidebarOrganizationConflicts();
    assert.equal(conflicts.length, 1);
    assert.match(formatSidebarOrganizationConflictMessage(conflicts[0]), /Unpinned · Settled · rev 2/);

    // Later authoritative edit arrives: rev 3, top, pinned (pinOrder 7).
    workspaceOrg.revision = 3;
    server.records = [{ ...targetB, revision: 3, place: 'top', pinOrder: 7 }];
    handleSessionOrganizationChangedEvent({ boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 3 });
    await flushMicrotasks();
    assert.equal(putCount, 1, 'authoritative update never triggers blind replay');
    assert.equal(sessionOrganizationSync.recordFor(targetB)?.pinOrder, 7);

    const updatedNotices = renderSidebarOrganizationNotices();
    const updatedCard = updatedNotices.children.find(c => c.dataset.conflictId === conflicts[0].id);
    assert.ok(updatedCard, 'conflict notice remains visible until explicitly retried or dismissed');
    assert.match(updatedCard.children[0].textContent, /Pinned · Top · rev 3/, 'notice reflects later authoritative edit instead of stale detection snapshot');
    assert.doesNotMatch(updatedCard.children[0].textContent, /Unpinned · Settled · rev 2/);

    // Optimistic queued action on the same target must never leak into the authoritative conflict label.
    let holdPut;
    server.putHandler = () => new Promise(resolve => { holdPut = resolve; });
    const optimisticUnpin = sessionOrganizationSync.unpin(targetB);
    assert.equal(sessionOrganizationSync.effectiveRecordFor(targetB)?.pinOrder, null, 'optimistic projection reflects pending unpin');
    assert.match(formatSidebarOrganizationConflictMessage(conflicts[0]), /Pinned · Top · rev 3/, 'conflict message uses authoritative record, never optimistic');
    holdPut({
      ok: true,
      data: {
        ...workspaceOrg,
        revision: 4,
        committed: true,
        partial: false,
        results: [{ index: 0, ok: true, action: 'unpin', target: targetB, record: { ...targetB, revision: 4, place: 'top', pinOrder: null } }],
      },
    });
    await optimisticUnpin;

    // Authoritative absence (record removed in newer full snapshot) must not fall back to stale rev 2 currentState.
    workspaceOrg.revision = 5;
    server.records = [];
    await sessionOrganizationSync.refresh({ full: true });
    assert.equal(sessionOrganizationSync.recordFor(targetB), null);
    const absentMessage = formatSidebarOrganizationConflictMessage(conflicts[0]);
    assert.match(absentMessage, /Default \\(no shared override\\)/, 'absence reflects default state rather than stale conflict snapshot');
    assert.doesNotMatch(absentMessage, /rev 2/);
  `);

  // Also verify promotedTo resolution + deletion/absence for IDENTITY_PROMOTED conflicts.
  await createFixture()(`
    const transientTarget = { kind: 'transient', token: 'tok-1', boot: 'b1', tabId: 't1', createdAt: 'c1', generation: 1 };
    const promotedTarget = { kind: 'saved', path: '/s/promoted.jsonl', sessionId: 's-prom' };
    tabs = [
      { id: 't1', createdAt: 'c1', title: 'Promoted', organizationTarget: transientTarget },
    ];
    savedSessions = [{ id: 's-prom', path: '/s/promoted.jsonl', cwd: '/w', title: 'Promoted', revision: 'r1' }];
    handleWorkspaceOrganizationChanged({ previous: null, current: { ...workspaceOrg }, tabs });
    await flushMicrotasks();
    renderTabs();

    server.putHandler = () => {
      workspaceOrg.revision = 2;
      const promotedRev2 = { ...promotedTarget, revision: 2, place: 'settled', pinOrder: null };
      server.records = [promotedRev2];
      return {
        ok: true,
        data: {
          ...workspaceOrg,
          committed: false,
          partial: true,
          results: [
            {
              index: 0,
              ok: false,
              action: 'pin',
              target: transientTarget,
              code: 'IDENTITY_PROMOTED',
              message: 'Conversation was saved; review latest state before retrying.',
              promotedTo: promotedTarget,
              currentState: promotedRev2,
              currentRevision: 2,
            },
          ],
        },
      };
    };

    await runSidebarAction('pin', 'tab:t1');
    await flushMicrotasks();
    const conflict = getSidebarOrganizationConflicts()[0];
    assert.ok(conflict);
    assert.match(formatSidebarOrganizationConflictMessage(conflict), /Unpinned · Settled · rev 2/);

    // Later authoritative edit on promotedTo updates the displayed latest state.
    workspaceOrg.revision = 3;
    server.records = [{ ...promotedTarget, revision: 3, place: 'top', pinOrder: 7 }];
    handleSessionOrganizationChangedEvent({ boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 3 });
    await flushMicrotasks();
    assert.match(formatSidebarOrganizationConflictMessage(conflict), /Pinned · Top · rev 3/);

    // Deleting promotedTo clears its authoritative record; notice must not fall back to stale rev 2.
    sessionOrganizationSync.noteDeletedTarget(promotedTarget);
    const retiredMsg = formatSidebarOrganizationConflictMessage(conflict);
    assert.match(retiredMsg, /Default \\(no shared override\\)/);
    assert.doesNotMatch(retiredMsg, /rev 2/);
    assert.doesNotMatch(retiredMsg, /rev 3/);

    deletedSessionPaths.add('/s/promoted.jsonl');
    const deletedMsg = formatSidebarOrganizationConflictMessage(conflict);
    assert.match(deletedMsg, /Deleted/);
    assert.doesNotMatch(deletedMsg, /rev 2/);
    assert.doesNotMatch(deletedMsg, /rev 3/);
  `);
});

test('context drift reconciles migration 409 STALE_ACTIVATION, migration response mismatch, lifecycle ahead, and coalesces without dropping or looping', async () => {
  // 1. Real controller migration 409 STALE_ACTIVATION triggers authoritative refreshTabs.
  const legacyOrg = JSON.stringify({
    v: 1,
    pinSerial: 2,
    entries: [{ sessionId: 'sa', path: '/s/a.jsonl', place: 'top', pin: 2 }],
  });
  await createFixture({ initialStorage: { [SESSION_ORGANIZATION_STORAGE_KEY]: legacyOrg } })(`
    server.saved = [{ id: 'sa', path: '/s/a.jsonl', cwd: '/w', title: 'Alpha', revision: 'r1' }];
    server.putHandler = () => {
      const err = new Error('Workspace activation changed; refresh sidebar state.');
      err.statusCode = 409;
      err.data = { ok: false, code: 'STALE_ACTIVATION', error: err.message };
      throw err;
    };
    handleWorkspaceOrganizationChanged({ previous: null, current: { ...workspaceOrg }, tabs: [] });
    await flushMicrotasks();
    const beforeMigration409 = refreshedTabsCalls.length;
    await refreshSavedSessions();
    await flushMicrotasks();
    assert.equal(refreshedTabsCalls.length, beforeMigration409 + 1, 'migration 409 STALE_ACTIVATION triggers authoritative refreshTabs');
  `);

  // 2. Real controller migration_response_context_mismatch triggers authoritative refreshTabs.
  await createFixture({ initialStorage: { [SESSION_ORGANIZATION_STORAGE_KEY]: legacyOrg } })(`
    server.saved = [{ id: 'sa', path: '/s/a.jsonl', cwd: '/w', title: 'Alpha', revision: 'r1' }];
    server.putHandler = () => ({
      ok: true,
      data: {
        ...workspaceOrg,
        workspaceId: 'ws-2',
        activationGeneration: 2,
        committed: true,
        partial: false,
        results: [],
      },
    });
    handleWorkspaceOrganizationChanged({ previous: null, current: { ...workspaceOrg }, tabs: [] });
    await flushMicrotasks();
    const beforeMismatch = refreshedTabsCalls.length;
    await refreshSavedSessions();
    await flushMicrotasks();
    assert.equal(refreshedTabsCalls.length, beforeMismatch + 1, 'migration response context mismatch triggers authoritative refreshTabs');
  `);

  // 3. Lifecycle response context ahead (adoptOrganizationContextUpdate) + coalescing without dropping or looping.
  await createFixture()(`
    handleWorkspaceOrganizationChanged({ previous: null, current: { ...workspaceOrg }, tabs: [] });
    await flushMicrotasks();

    // Unrecognized drift reason never triggers refreshTabs or blocks a real drift right after.
    const before = refreshedTabsCalls.length;
    handleSessionOrganizationContextDrift({ reason: 'unknown_noise' });
    assert.equal(refreshedTabsCalls.length, before);

    // Lifecycle response with newer activation triggers authoritative refreshTabs; stale activation is ignored.
    let resolveFirstRefresh;
    let refreshAttempt = 0;
    server.refreshTabsHandler = () => {
      refreshAttempt += 1;
      if (refreshAttempt === 1) {
        return new Promise(resolve => {
          resolveFirstRefresh = () => {
            adoptWorkspaceOrganizationContext({ ...workspaceOrg, workspaceId: 'ws-2', activationGeneration: 2, revision: 1 });
            resolve(tabs);
          };
        });
      }
      if (refreshAttempt === 2) {
        adoptWorkspaceOrganizationContext({ ...workspaceOrg, workspaceId: 'ws-3', activationGeneration: 3, revision: 1 });
        return Promise.resolve(tabs);
      }
      return Promise.resolve(tabs);
    };

    adoptOrganizationContextUpdate({ ...workspaceOrg, activationGeneration: 0 }, { source: 'close' });
    assert.equal(refreshedTabsCalls.length, before, 'stale lifecycle context ignored');

    adoptOrganizationContextUpdate({ ...workspaceOrg, workspaceId: 'ws-2', activationGeneration: 2 }, { source: 'close' });
    assert.equal(refreshedTabsCalls.length, before + 1, 'lifecycle_context_ahead triggers authoritative refreshTabs');

    // While refresh #1 is in flight, another drift for activationGeneration 3 arrives -> coalesced, not dropped!
    handleSessionOrganizationContextDrift({
      reason: 'migration_context_conflict',
      code: 'STALE_ACTIVATION',
      serverContext: { ...workspaceOrg, workspaceId: 'ws-3', activationGeneration: 3 },
    });
    assert.equal(refreshedTabsCalls.length, before + 1, 'in-flight drift refresh coalesces concurrent drift');

    resolveFirstRefresh();
    await flushMicrotasks();
    assert.equal(refreshedTabsCalls.length, before + 2, 'coalesced drift for newer activation runs follow-up refreshTabs');
    assert.equal(workspaceOrg.activationGeneration, 3);

    // Immediate sequential drift right after progress (within <250ms) is not dropped by a stale throttle.
    server.refreshTabsHandler = () => {
      adoptWorkspaceOrganizationContext({ ...workspaceOrg, workspaceId: 'ws-4', activationGeneration: 4, revision: 1 });
      return Promise.resolve(tabs);
    };
    adoptOrganizationContextUpdate({ ...workspaceOrg, workspaceId: 'ws-4', activationGeneration: 4 }, { source: 'delete' });
    await flushMicrotasks();
    assert.equal(refreshedTabsCalls.length, before + 3, 'subsequent drift after context progress is not dropped');
    assert.equal(workspaceOrg.activationGeneration, 4);

    // Bounded loop protection: repeated re-entrant/no-progress drifts on the same unchanged context do not loop indefinitely.
    const beforeLoop = refreshedTabsCalls.length;
    server.refreshTabsHandler = () => {
      // Simulate a broken server whose refresh never advances context and keeps reporting drift.
      handleSessionOrganizationContextDrift({
        reason: 'read_context_conflict',
        code: 'STALE_ACTIVATION',
        serverContext: null,
      });
      return Promise.resolve(tabs);
    };
    handleSessionOrganizationContextDrift({
      reason: 'read_context_conflict',
      code: 'STALE_ACTIVATION',
      serverContext: null,
    });
    await flushMicrotasks();
    await flushMicrotasks();
    const loopCalls = refreshedTabsCalls.length - beforeLoop;
    assert.ok(loopCalls >= 1 && loopCalls <= 2, 'no-progress drift refresh stops cleanly without infinite loop (got ' + loopCalls + ')');
  `);
});

test('retrySidebarMetadata retains handle on transient/network/timeout errors, honors replacement retryId, clears only on success or explicit terminal rejection, and guards context changes', async () => {
  await createFixture()(`
    const targetA = { kind: 'saved', path: '/s/a.jsonl', sessionId: 'sa' };
    server.saved = [{ id: 'sa', path: '/s/a.jsonl', cwd: '/w', title: 'Alpha', revision: 'r1' }];
    server.records = [{ ...targetA, revision: 1, place: 'top', pinOrder: 2 }];
    handleWorkspaceOrganizationChanged({ previous: null, current: { ...workspaceOrg }, tabs: [] });
    await flushMicrotasks();
    await refreshSavedSessions();
    renderTabs();

    let attempt = 0;
    server.deleteHandler = body => {
      if (!body.metadataRetryId) {
        server.saved = [];
        return {
          ok: true,
          data: {
            method: 'trash',
            sessionPath: '/s/a.jsonl',
            closedIds: [],
            tabs: [],
            organization: { ...workspaceOrg },
            organizationMetadataPartial: true,
            organizationMetadataError: {
              code: 'LOCK_TIMEOUT',
              message: 'Storage busy.',
              retryable: true,
              retryId: 'retire_1',
            },
          },
        };
      }
      attempt += 1;
      if (attempt === 1) {
        // Network error without statusCode or organizationMetadataError.
        throw Object.assign(new TypeError('Failed to fetch'), { backendOffline: true });
      }
      if (attempt === 2) {
        // Timeout error without organizationMetadataError.
        throw Object.assign(new Error('Request timed out'), { name: 'AbortError', apiTimeout: true });
      }
      if (attempt === 3) {
        // Transient 503 without organizationMetadataError.
        throw Object.assign(new Error('Service temporarily unavailable'), { statusCode: 503, data: { ok: false, error: 'Service temporarily unavailable' } });
      }
      if (attempt === 4) {
        // Structured retryable error with replacement retryId.
        const err = new Error('Still busy; use replacement retry handle.');
        err.statusCode = 503;
        err.data = {
          ok: false,
          error: err.message,
          organizationMetadataError: {
            code: 'LOCK_TIMEOUT',
            message: 'Still busy; use replacement retry handle.',
            retryable: true,
            retryId: 'retire_2',
          },
        };
        throw err;
      }
      workspaceOrg.revision += 1;
      return { ok: true, data: { retried: true, kind: 'delete_retirement', metadataRetryId: body.metadataRetryId, organization: { ...workspaceOrg } } };
    };

    await deleteSidebarSession('saved:/s/a.jsonl');
    assert.equal(getPendingMetadataRetries().length, 1);

    // 1. Network error retains handle and resets retrying=false.
    const r1 = await retrySidebarMetadata('retire_1');
    assert.equal(r1.ok, false);
    assert.equal(getPendingMetadataRetries().length, 1);
    assert.equal(getPendingMetadataRetries()[0].retryId, 'retire_1');
    assert.equal(getPendingMetadataRetries()[0].retrying, false);

    // 2. Timeout retains handle and resets retrying=false.
    const r2 = await retrySidebarMetadata('retire_1');
    assert.equal(r2.ok, false);
    assert.equal(getPendingMetadataRetries().length, 1);
    assert.equal(getPendingMetadataRetries()[0].retrying, false);

    // 3. Transient 503 without structured metadata error retains handle.
    const r3 = await retrySidebarMetadata('retire_1');
    assert.equal(r3.ok, false);
    assert.equal(getPendingMetadataRetries().length, 1);
    assert.equal(getPendingMetadataRetries()[0].retrying, false);

    // 4. Replacement retryId replaces old handle with retrying=false.
    const r4 = await retrySidebarMetadata('retire_1');
    assert.equal(r4.ok, false);
    assert.equal(getPendingMetadataRetries().length, 1);
    assert.equal(getPendingMetadataRetries()[0].retryId, 'retire_2');
    assert.equal(getPendingMetadataRetries()[0].retrying, false);

    // 5. Final retry uses replacement retryId, succeeds, never repeats delete payload, and clears handle.
    const r5 = await retrySidebarMetadata('retire_2');
    assert.equal(r5.ok, true);
    assert.equal(getPendingMetadataRetries().length, 0);
    const deleteCalls = apiCalls.filter(c => c.path === '/api/tabs/history/delete');
    assert.equal(deleteCalls.length, 6, '1 original delete + 5 metadata-only retries');
    for (const retryCall of deleteCalls.slice(1)) {
      assert.deepEqual(Object.keys(retryCall.body), ['metadataRetryId'], 'retries never repeat destructive delete fields');
    }
    assert.equal(deleteCalls.at(-1).body.metadataRetryId, 'retire_2');

    // 6. Explicit terminal rejection (404 METADATA_RETRY_NOT_FOUND without organizationMetadataError) clears handle.
    recordSidebarMetadataRetry({
      endpoint: '/api/tabs/history/delete',
      kind: 'delete_retirement',
      error: { code: 'LOCK_TIMEOUT', message: 'Busy', retryable: true, retryId: 'retire_gone' },
      label: 'Deleted Alpha',
      contextKey: workspaceContextOwnershipKey(),
    });
    server.deleteHandler = () => {
      throw Object.assign(new Error('Metadata retry handle was not found.'), {
        statusCode: 404,
        data: { ok: false, code: 'METADATA_RETRY_NOT_FOUND', error: 'Metadata retry handle was not found.' },
      });
    };
    const rGone = await retrySidebarMetadata('retire_gone');
    assert.equal(rGone.ok, false);
    assert.equal(getPendingMetadataRetries().length, 0, 'explicit terminal rejection clears handle');

    // 7. Context change while retry is in flight must not resurrect pruned handle (even on transient or replacement error).
    recordSidebarMetadataRetry({
      endpoint: '/api/tabs/history/delete',
      kind: 'close_settlement',
      error: { code: 'LOCK_TIMEOUT', message: 'Busy', retryable: true, retryId: 'close_ctx_1' },
      label: 'Stopped Alpha',
      contextKey: workspaceContextOwnershipKey(),
    });
    let failInFlight;
    server.deleteHandler = () => new Promise((_resolve, reject) => { failInFlight = reject; });
    const inFlightRetry = retrySidebarMetadata('close_ctx_1');
    // Switch workspace while retry is in flight.
    adoptWorkspaceOrganizationContext({ ...workspaceOrg, workspaceId: 'ws-2', activationGeneration: 2, revision: 1 });
    assert.equal(getPendingMetadataRetries().length, 0, 'workspace change prunes close_settlement retry handle');
    const replacementErr = new Error('Busy');
    replacementErr.statusCode = 503;
    replacementErr.data = {
      ok: false,
      error: 'Busy',
      organizationMetadataError: { code: 'LOCK_TIMEOUT', message: 'Busy', retryable: true, retryId: 'close_ctx_2' },
    };
    failInFlight(replacementErr);
    await inFlightRetry;
    assert.equal(getPendingMetadataRetries().length, 0, 'in-flight error after context change must never resurrect retry handle');

    // 8. delete_retirement survives workspace switch in same boot/catalog, but is pruned and not resurrected on boot change.
    recordSidebarMetadataRetry({
      endpoint: '/api/tabs/history/delete',
      kind: 'delete_retirement',
      error: { code: 'LOCK_TIMEOUT', message: 'Busy', retryable: true, retryId: 'retire_boot_1' },
      label: 'Deleted Beta',
      contextKey: workspaceContextOwnershipKey(),
    });
    adoptWorkspaceOrganizationContext({ ...workspaceOrg, workspaceId: 'ws-3', activationGeneration: 3, revision: 1 });
    assert.equal(getPendingMetadataRetries().length, 1, 'delete_retirement survives same-boot workspace switch');
    let failBootInFlight;
    server.deleteHandler = () => new Promise((_resolve, reject) => { failBootInFlight = reject; });
    const bootInFlight = retrySidebarMetadata('retire_boot_1');
    adoptWorkspaceOrganizationContext({ ...workspaceOrg, boot: 'b2', workspaceId: 'ws-3', activationGeneration: 1, revision: 1 });
    assert.equal(getPendingMetadataRetries().length, 0, 'boot change prunes delete_retirement retry handle');
    failBootInFlight(new TypeError('Failed to fetch'));
    await bootInFlight;
    assert.equal(getPendingMetadataRetries().length, 0, 'network error after boot change must never resurrect delete_retirement handle');

    // 9. Dismissing a retry handle while in flight must never resurrect it on rejection.
    recordSidebarMetadataRetry({
      endpoint: '/api/tabs/history/delete',
      kind: 'delete_retirement',
      error: { code: 'LOCK_TIMEOUT', message: 'Busy', retryable: true, retryId: 'retire_dismiss_1' },
      label: 'Deleted Gamma',
      contextKey: workspaceContextOwnershipKey(),
    });
    let failDismissedInFlight;
    server.deleteHandler = () => new Promise((_resolve, reject) => { failDismissedInFlight = reject; });
    const dismissedInFlight = retrySidebarMetadata('retire_dismiss_1');
    assert.equal(dismissSidebarMetadataRetry('retire_dismiss_1'), true);
    failDismissedInFlight(new TypeError('Failed to fetch'));
    await dismissedInFlight;
    assert.equal(getPendingMetadataRetries().length, 0, 'dismissed retry handle is never resurrected when in-flight request fails');

    // 10. Multi-tab partial retry with REVISION_CONFLICT + explicit retryable:true retains the handle.
    recordSidebarMetadataRetry({
      endpoint: '/api/tabs/history/delete',
      kind: 'close_settlement',
      error: { code: 'LOCK_TIMEOUT', message: 'Busy', retryable: true, retryId: 'close_multi_1' },
      label: 'Closed 2 threads',
      contextKey: workspaceContextOwnershipKey(),
    });
    server.deleteHandler = () => {
      throw Object.assign(new Error('One thread conflicted; another still needs retry.'), {
        statusCode: 409,
        data: {
          ok: false,
          code: 'REVISION_CONFLICT',
          error: 'One thread conflicted; another still needs retry.',
          organizationMetadataPartial: true,
          organizationMetadataError: {
            code: 'REVISION_CONFLICT',
            message: 'One thread conflicted; another still needs retry.',
            retryable: true,
            retryId: 'close_multi_1',
          },
        },
      });
    };
    const rPartialRetryable = await retrySidebarMetadata('close_multi_1');
    assert.equal(rPartialRetryable.ok, false);
    assert.equal(getPendingMetadataRetries().length, 1);
    assert.equal(getPendingMetadataRetries()[0].retryId, 'close_multi_1');
    assert.equal(getPendingMetadataRetries()[0].retrying, false);
  `);
});

test('shared sidebar actions, group actions, menus, and conflict retries are blocked on stale scope', async () => {
  await createFixture()(`
    globalThis.splitTabId = null;
    globalThis.isSidePanelOverlayView = () => false;
    globalThis.sessionSummaryStateForTab = () => null;
    globalThis.sessionSummaryControlStatus = () => '';
    const targetA = { kind: 'saved', path: '/s/a.jsonl', sessionId: 'sa' };
    const liveTab = {
      id: 't1', title: 'Live A', cwd: '/w', running: true, createdAt: 'c1',
      sessionFile: '/s/t1.jsonl', sessionId: 'st1', hasSavedSession: true,
      organizationTarget: { kind: 'transient', token: 'tok-1', boot: 'b1', tabId: 't1', createdAt: 'c1', generation: 1 },
    };
    tabs = [liveTab];
    server.saved = [{ id: 'sa', path: '/s/a.jsonl', cwd: '/w', title: 'Alpha', revision: 'r1' }];
    server.records = [{ ...targetA, revision: 1, place: 'top', pinOrder: 1 }];
    handleWorkspaceOrganizationChanged({ previous: null, current: { ...workspaceOrg }, tabs });
    await flushMicrotasks();
    await refreshSavedSessions();
    await flushMicrotasks();
    renderTabs();

    const putsBefore = () => apiCalls.filter(c => c.path === '/api/session-organization' && c.method === 'PUT').length;
    const basePuts = putsBefore();

    // 1. Active workspace switch blocks shared actions and disables menu items.
    activeWorkspaceSwitchState = { targetId: 'ws-2' };
    const switchMenu = describeSidebarMenu('saved:/s/a.jsonl');
    assert.equal(switchMenu.items.find(i => i.id === 'unpin')?.disabled, true);
    await runSidebarAction('unpin', 'saved:/s/a.jsonl', { focus: false });
    settleSavedSidebarRow('saved:/s/a.jsonl', { focus: false });
    unsettleSavedSidebarRow('saved:/s/a.jsonl', { focus: false });
    await flushMicrotasks();
    assert.equal(putsBefore(), basePuts, 'active workspace switch must not dispatch shared PUTs');
    activeWorkspaceSwitchState = null;

    // 2. External newer serverBootIdentity blocks shared actions on the stale boot.
    globalThis.serverBootIdentity = 'b2';
    const bootMenu = describeSidebarMenu('saved:/s/a.jsonl');
    assert.equal(bootMenu.items.find(i => i.id === 'unpin')?.disabled, true);
    await runSidebarAction('unpin', 'saved:/s/a.jsonl', { focus: false });
    handleDraftPromotedToTab({ tab: liveTab, pinned: true });
    await flushMicrotasks();
    assert.equal(putsBefore(), basePuts, 'newer serverBootIdentity must block actions on old boot');
    globalThis.serverBootIdentity = 'b1';

    // 3. Stale projection scopeKey (captured before activation changed) blocks actions.
    sidebarProjection.scopeKey = 'b1\\0cat-1\\0ws-0\\00';
    await runSidebarAction('unpin', 'saved:/s/a.jsonl', { focus: false });
    await flushMicrotasks();
    assert.equal(putsBefore(), basePuts, 'stale projection scopeKey must block shared actions');
    renderTabs();

    // 4. Stale transient target boot blocks live action even if current context is b1.
    tabs[0] = { ...liveTab, organizationTarget: { ...liveTab.organizationTarget, boot: 'b0' } };
    renderTabs();
    const staleTransientMenu = describeSidebarMenu('tab:t1');
    assert.equal(staleTransientMenu.items.find(i => i.id === 'pin')?.disabled, true);
    await runSidebarAction('pin', 'tab:t1', { focus: false });
    await flushMicrotasks();
    assert.equal(putsBefore(), basePuts, 'transient target from stale boot must be blocked');
    tabs[0] = liveTab;
    renderTabs();

    // 5. Drift refresh in flight blocks shared actions and conflict retries.
    sidebarOrgDriftState.inFlight = true;
    await runSidebarAction('unpin', 'saved:/s/a.jsonl', { focus: false });
    const retryBlocked = await retrySidebarOrganizationConflict('any-id');
    assert.equal(retryBlocked.code, 'STALE_CONTEXT');
    await flushMicrotasks();
    assert.equal(putsBefore(), basePuts, 'in-flight drift reconciliation must block shared writes');
    sidebarOrgDriftState.inFlight = false;
  `);
});

test('phone shelves enable on phone viewports while preserving desktop Classic, top navigation, and embedded split', () => {
  const modeCode = [extract('usesPhoneSessionShelves'), extract('usesSessionShelves')].join('\n');
  const evaluate = (env) => ({ ...vm.runInNewContext(`${modeCode}; ({ phone: usesPhoneSessionShelves(), shelves: usesSessionShelves() })`, env) });
  assert.deepEqual(evaluate({ embeddedSplitMode: false, mobileShellState: { viewportMode: 'phone' }, focusedShell: { active: false }, shellPreferenceState: { value: { navigation: 'left' } } }), { phone: true, shelves: true });
  assert.deepEqual(evaluate({ embeddedSplitMode: false, mobileShellState: { viewportMode: 'desktop' }, focusedShell: { active: false }, shellPreferenceState: { value: { navigation: 'left' } } }), { phone: false, shelves: false });
  assert.deepEqual(evaluate({ embeddedSplitMode: false, mobileShellState: { viewportMode: 'desktop' }, focusedShell: { active: true }, shellPreferenceState: { value: { navigation: 'left' } } }), { phone: false, shelves: true });
  assert.deepEqual(evaluate({ embeddedSplitMode: false, mobileShellState: { viewportMode: 'desktop' }, focusedShell: { active: true }, shellPreferenceState: { value: { navigation: 'top' } } }), { phone: false, shelves: false });
  assert.deepEqual(evaluate({ embeddedSplitMode: true, mobileShellState: { viewportMode: 'phone' }, focusedShell: { active: false }, shellPreferenceState: { value: { navigation: 'left' } } }), { phone: false, shelves: false });
  assert.deepEqual(evaluate({ embeddedSplitMode: false, mobileShellState: { viewportMode: 'tablet' }, focusedShell: { active: false }, shellPreferenceState: { value: { navigation: 'left' } } }), { phone: false, shelves: false });
});

test('group menu description and actions stay scoped to their owning surface without falling back to hidden Classic fragments', async () => {
  await createFixture()(`
    const t1Target = { kind: 'saved', path: '/s/1.jsonl', sessionId: 's1' };
    const t2Target = { kind: 'saved', path: '/s/2.jsonl', sessionId: 's2' };
    tabs = [
      { id: 't1', createdAt: 'c1', title: 'Alpha', sessionId: 's1', sessionFile: '/s/1.jsonl', organizationTarget: t1Target },
      { id: 't2', createdAt: 'c2', title: 'Beta', sessionId: 's2', sessionFile: '/s/2.jsonl', organizationTarget: t2Target },
    ];
    activeTabId = 't1';
    const mobileSwitched = [];
    const closedGroups = [];
    globalThis.isMobileSessionsRouteVisible = () => true;
    globalThis.mobileSwitchToTab = (tabId, opts) => mobileSwitched.push({ tabId, opts });
    globalThis.terminalTabGroupRepresentedTab = members => members.find(tab => tab.id === activeTabId) || members[0] || null;
    globalThis.closeTerminalTabs = async (ids, opts) => closedGroups.push({ ids, opts });

    handleWorkspaceOrganizationChanged({ previous: null, current: { ...workspaceOrg }, tabs });
    await flushMicrotasks();
    renderTabs();

    // Hidden Classic surface holds unfiltered [t1, t2]; mobile-v2 holds filtered [t2].
    sidebarGroupMapForSurface('default').set('group:top:custom:g1', { key: 'top:custom:g1', shelfSection: 'top', shelfLabel: '', tabs: [tabs[0], tabs[1]] });
    sidebarGroupMapForSurface('mobile-v2').set('group:top:custom:g1', { key: 'top:custom:g1', shelfSection: 'top', shelfLabel: '', tabs: [tabs[1]] });

    const mobileMenu = describeSidebarMenu('group:top:custom:g1', { surface: 'mobile-v2' });
    assert.match(mobileMenu.heading, /1 thread$/);
    assert.deepEqual(mobileMenu.items.filter(i => !i.separator).map(i => i.label), ['Open thread', 'Pin all', 'Settle all', 'Close terminal']);

    const defaultMenu = describeSidebarMenu('group:top:custom:g1', { surface: 'default' });
    assert.match(defaultMenu.heading, /2 threads$/);
    assert.deepEqual(defaultMenu.items.filter(i => !i.separator).map(i => i.label), ['Open thread', 'Pin all', 'Settle all', 'Close 2 terminals']);

    // Open, Pin all, Settle all, and Close on mobile-v2 only affect visible t2.
    await runSidebarGroupAction('open', 'group:top:custom:g1', { surface: 'mobile-v2' });
    assert.deepEqual(mobileSwitched.map(entry => entry.tabId), ['t2']);

    await runSidebarGroupAction('pin-all', 'group:top:custom:g1', { focus: false, surface: 'mobile-v2' });
    await flushMicrotasks();
    const pinPut = apiCalls.filter(c => c.method === 'PUT' && c.path === '/api/session-organization').at(-1);
    assert.deepEqual(pinPut.body.actions.map(a => [a.action, a.target.sessionId]), [['pin', 's2']]);

    await runSidebarGroupAction('settle-all', 'group:top:custom:g1', { focus: false, surface: 'mobile-v2' });
    await flushMicrotasks();
    const settlePut = apiCalls.filter(c => c.method === 'PUT' && c.path === '/api/session-organization').at(-1);
    assert.deepEqual(settlePut.body.actions.map(a => [a.action, a.target.sessionId]), [['settle', 's2']]);

    await runSidebarGroupAction('close-all', 'group:top:custom:g1', { focus: false, surface: 'mobile-v2' });
    assert.deepEqual(closedGroups.map(entry => entry.ids), [['t2']]);

    // When mobile-v2 search hides the group completely, it never falls back to hidden Classic fragments.
    sidebarGroupMapForSurface('mobile-v2').clear();
    assert.equal(describeSidebarMenu('group:top:custom:g1', { surface: 'mobile-v2' }), null);
    await runSidebarGroupAction('close-all', 'group:top:custom:g1', { focus: false, surface: 'mobile-v2' });
    assert.equal(closedGroups.length, 1);
  `);
});

test('accepted activity_wake organization events promptly reconcile live tabs via coalesced bounded scheduler without history or per-pin reads', async () => {
  const realDateNow = Date.now;
  let fakeNow = 1000;
  Date.now = () => fakeNow;
  try {
    await createFixture({ extraContext: { advanceHostNow: (next) => { fakeNow = next; } } })(`
      let nextTimerId = 1;
      const timers = new Map();
      const fakeSetTimeout = (fn, delay = 0) => {
        const id = nextTimerId++;
        timers.set(id, { fn, at: Date.now() + Math.max(0, Number(delay) || 0) });
        return id;
      };
      const fakeClearTimeout = (id) => timers.delete(id);
      const tickTimers = async (ms = 0) => {
        const end = Date.now() + ms;
        await flushMicrotasks();
        for (let steps = 0; steps < 200; steps += 1) {
          const due = [...timers.entries()].filter(([, e]) => e.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
          if (!due) break;
          const [id, entry] = due;
          advanceHostNow(entry.at);
          timers.delete(id);
          entry.fn();
          await flushMicrotasks();
        }
        advanceHostNow(end);
        await flushMicrotasks();
      };
      const document = { visibilityState: 'visible' };
      globalThis.document = document;
      let attentionRefreshCalls = 0;
      let heldRefreshResolve = null;
      const attentionScheduler = createAttentionScheduler({
        refresh: ({ signal }) => {
          attentionRefreshCalls += 1;
          return refreshTabs({ signal });
        },
        getState: () => ({ tabCount: tabs.length, working: false, visible: document.visibilityState !== 'hidden', menuOpen: false }),
        setTimeout: fakeSetTimeout,
        clearTimeout: fakeClearTimeout,
      });
      globalThis.attentionScheduler = attentionScheduler;

      try {
        const targetA = { kind: 'saved', path: '/s/a.jsonl', sessionId: 'sa' };
        const targetB = { kind: 'saved', path: '/s/b.jsonl', sessionId: 'sb' };
        tabs = [
          { id: 't1', createdAt: 'c1', title: 'Alpha', sessionId: 'sa', sessionFile: '/s/a.jsonl', organizationTarget: targetA },
          { id: 't2', createdAt: 'c2', title: 'Beta', sessionId: 'sb', sessionFile: '/s/b.jsonl', organizationTarget: targetB },
        ];
        server.records = [{ ...targetB, revision: 1, place: 'settled', pinOrder: null }];
        workspaceOrg.revision = 1;
        handleWorkspaceOrganizationChanged({ previous: null, current: { ...workspaceOrg }, tabs });
        await flushMicrotasks();
        const historyCallsBefore = apiCalls.filter(c => c.path === '/api/tabs/history').length;

        // 1. Ordinary Pin/Unpin/Settle event (no activity_wake reason) must NOT trigger GET /api/tabs.
        workspaceOrg.revision = 2;
        server.records = [{ ...targetA, revision: 2, place: 'top', pinOrder: 1 }, { ...targetB, revision: 1, place: 'settled', pinOrder: null }];
        const pinRes = handleSessionOrganizationChangedEvent({ boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 2 });
        assert.equal(pinRes.ignored, false);
        await tickTimers(500);
        assert.equal(attentionRefreshCalls, 0, 'ordinary organization edits must not trigger tab activity refreshes');

        // 2. Accepted activity_wake event promptly reconciles tabs via attentionScheduler with zero history reads.
        workspaceOrg.revision = 3;
        server.records = [{ ...targetA, revision: 2, place: 'top', pinOrder: 1 }, { ...targetB, revision: 3, place: 'top', pinOrder: null }];
        const wakeRes = handleSessionOrganizationChangedEvent({ boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 3, reason: 'activity_wake' });
        assert.equal(wakeRes.ignored, false);
        await tickTimers(10);
        assert.equal(attentionRefreshCalls, 1, 'accepted activity_wake must promptly trigger a bounded tab refresh');
        assert.equal(apiCalls.filter(c => c.path === '/api/tabs/history').length, historyCallsBefore, 'activity wake must not scan history');

        // 3. Burst of rapid accepted wakes coalesces into a single scheduled read.
        workspaceOrg.revision = 5;
        handleSessionOrganizationChangedEvent({ boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 4, reason: 'activity_wake' });
        handleSessionOrganizationChangedEvent({ boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 5, reason: 'activity_wake' });
        await tickTimers(10);
        assert.equal(attentionRefreshCalls, 2, 'burst wakes before timer fires must coalesce into one read');

        // 4. Wake arriving while a tab refresh is already in flight never overlaps; runs one coalesced follow-up on settlement.
        server.refreshTabsHandler = () => new Promise(resolve => { heldRefreshResolve = resolve; });
        workspaceOrg.revision = 6;
        handleSessionOrganizationChangedEvent({ boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 6, reason: 'activity_wake' });
        await tickTimers(10);
        assert.equal(attentionRefreshCalls, 3);
        workspaceOrg.revision = 8;
        handleSessionOrganizationChangedEvent({ boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 7, reason: 'activity_wake' });
        handleSessionOrganizationChangedEvent({ boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 8, reason: 'activity_wake' });
        await tickTimers(10);
        assert.equal(attentionRefreshCalls, 3, 'in-flight tab refresh must not overlap with new wakes');
        server.refreshTabsHandler = null;
        heldRefreshResolve(tabs);
        await tickTimers(10);
        assert.equal(attentionRefreshCalls, 4, 'queued wakes during in-flight refresh run one coalesced follow-up');

        // 5. Stale/duplicate/retired-boot/wrong-workspace/degraded/hidden/switching wakes are ignored.
        retiredWorkspaceOrganizationBoots.add('boot-old');
        handleSessionOrganizationChangedEvent({ boot: 'boot-old', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 99, reason: 'activity_wake' });
        handleSessionOrganizationChangedEvent({ boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 8, reason: 'activity_wake' });
        handleSessionOrganizationChangedEvent({ boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-wrong', activationGeneration: 1, revision: 9, reason: 'activity_wake' });
        document.visibilityState = 'hidden';
        workspaceOrg.revision = 9;
        handleSessionOrganizationChangedEvent({ boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 9, reason: 'activity_wake' });
        document.visibilityState = 'visible';
        activeWorkspaceSwitchState = { targetId: 'ws-2' };
        workspaceOrg.revision = 10;
        handleSessionOrganizationChangedEvent({ boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 10, reason: 'activity_wake' });
        activeWorkspaceSwitchState = null;
        await tickTimers(50);
        assert.equal(attentionRefreshCalls, 4, 'stale boot, duplicate revision, wrong workspace, hidden page, and active switch must not trigger wake refreshes');

        // 6. Active startup request defers wake until startup settles and drops stale wake if context changed during startup.
        let releaseStartup1;
        activeStartupTabsRequest = { promise: new Promise(resolve => { releaseStartup1 = resolve; }) };
        workspaceOrg.revision = 11;
        handleSessionOrganizationChangedEvent({ boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 11, reason: 'activity_wake' });
        await tickTimers(20);
        assert.equal(attentionRefreshCalls, 4, 'wake during activeStartupTabsRequest must not interrupt startup');
        activeStartupTabsRequest = null;
        releaseStartup1();
        await tickTimers(20);
        assert.equal(attentionRefreshCalls, 5, 'deferred wake reconciles after startup finishes in same scope');

        let releaseStartup2;
        activeStartupTabsRequest = { promise: new Promise(resolve => { releaseStartup2 = resolve; }) };
        workspaceOrg.revision = 12;
        handleSessionOrganizationChangedEvent({ boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 12, reason: 'activity_wake' });
        // Context switches to activation 2 before startup finishes -> stale pending wake must be dropped.
        const prevOrg = { ...workspaceOrg };
        workspaceOrg = { ...workspaceOrg, workspaceId: 'ws-2', activationGeneration: 2, revision: 1 };
        handleWorkspaceOrganizationChanged({ previous: prevOrg, current: { ...workspaceOrg }, tabs });
        activeStartupTabsRequest = null;
        releaseStartup2();
        await tickTimers(20);
        assert.equal(attentionRefreshCalls, 5, 'pending wake from superseded scope must be dropped after startup');
      } finally {
        attentionScheduler.dispose();
      }
    `);
  } finally {
    Date.now = realDateNow;
  }
});

test('equal-revision activity_wake after an in-flight ordinary organization GET still reconciles live tab activity promptly and disables Settle', async () => {
  const realDateNow = Date.now;
  let fakeNow = 1000;
  Date.now = () => fakeNow;
  try {
    await createFixture({ extraContext: { advanceHostNow: (next) => { fakeNow = next; } } })(`
      let nextTimerId = 1;
      const timers = new Map();
      const fakeSetTimeout = (fn, delay = 0) => {
        const id = nextTimerId++;
        timers.set(id, { fn, at: Date.now() + Math.max(0, Number(delay) || 0) });
        return id;
      };
      const fakeClearTimeout = (id) => timers.delete(id);
      const tickTimers = async (ms = 0) => {
        const end = Date.now() + ms;
        await flushMicrotasks();
        for (let steps = 0; steps < 200; steps += 1) {
          const due = [...timers.entries()].filter(([, e]) => e.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
          if (!due) break;
          const [id, entry] = due;
          advanceHostNow(entry.at);
          timers.delete(id);
          entry.fn();
          await flushMicrotasks();
        }
        advanceHostNow(end);
        await flushMicrotasks();
      };
      const document = { visibilityState: 'visible' };
      globalThis.document = document;
      let attentionRefreshCalls = 0;
      let serverTabBState = 'idle';
      server.refreshTabsHandler = () => {
        tabs = tabs.map(t => (t.id === 't2' ? { ...t, state: serverTabBState } : t));
        renderTabs();
        return tabs;
      };
      const attentionScheduler = createAttentionScheduler({
        refresh: ({ signal }) => {
          attentionRefreshCalls += 1;
          return refreshTabs({ signal });
        },
        getState: () => ({ tabCount: tabs.length, working: false, visible: document.visibilityState !== 'hidden', menuOpen: false }),
        setTimeout: fakeSetTimeout,
        clearTimeout: fakeClearTimeout,
      });
      globalThis.attentionScheduler = attentionScheduler;

      try {
        const targetA = { kind: 'saved', path: '/s/a.jsonl', sessionId: 'sa' };
        const targetB = { kind: 'saved', path: '/s/b.jsonl', sessionId: 'sb' };
        tabs = [
          { id: 't1', createdAt: 'c1', title: 'Alpha', sessionId: 'sa', sessionFile: '/s/a.jsonl', state: 'idle', organizationTarget: targetA },
          { id: 't2', createdAt: 'c2', title: 'Beta', sessionId: 'sb', sessionFile: '/s/b.jsonl', state: 'idle', organizationTarget: targetB },
        ];
        server.records = [{ ...targetB, revision: 1, place: 'settled', pinOrder: null }];
        workspaceOrg.revision = 1;
        handleWorkspaceOrganizationChanged({ previous: null, current: { ...workspaceOrg }, tabs });
        await flushMicrotasks();
        renderTabs();
        assert.equal(settledSessionIds.has('t2'), true, 'tab B starts settled');
        const historyCallsBefore = apiCalls.filter(c => c.path === '/api/tabs/history').length;

        // 1. Hold the next ordinary organization GET (started by a non-wake event at rev 2).
        let markOrgGetEntered;
        let releaseOrgGet;
        const orgGetEntered = new Promise(resolve => { markOrgGetEntered = resolve; });
        const orgGetGate = new Promise(resolve => { releaseOrgGet = resolve; });
        server.getOrganizationHandler = async () => {
          markOrgGetEntered();
          const payload = await orgGetGate;
          return { ok: true, data: payload };
        };

        const ordinaryRes = handleSessionOrganizationChangedEvent({
          boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 2,
        });
        assert.equal(ordinaryRes.ignored, false);
        await orgGetEntered;
        await tickTimers(50);
        assert.equal(attentionRefreshCalls, 0, 'ordinary event must not trigger GET /api/tabs');

        // 2. While the ordinary GET is in flight, B needs input on the server (rev 3, placed at top).
        // The held organization GET completes FIRST with rev 3 + top placement, but NO live activity data.
        serverTabBState = 'input';
        server.records = [
          { ...targetA, revision: 2, place: 'top', pinOrder: 1 },
          { ...targetB, revision: 3, place: 'top', pinOrder: null },
        ];
        server.getOrganizationHandler = null;
        releaseOrgGet({
          ...workspaceOrg,
          revision: 3,
          unchanged: false,
          records: server.records.map(r => structuredClone(r)),
          excludedSavedIdentities: [],
        });
        await flushMicrotasks();
        assert.equal(sessionOrganizationSync.loadedRevision, 3);
        assert.equal(sessionOrganizationSync.highestObservedRevision, 3);
        assert.equal(settledSessionIds.has('t2'), false, 'ordinary GET already moved B to top');
        assert.equal(createTerminalTabSettlementButton(tabs[1]).disabled, false, 'before live tab refresh, Settle is still enabled');
        assert.equal(attentionRefreshCalls, 0);

        // An ordinary (non-wake) equal-revision event must still NOT refresh tabs.
        const dupOrdinary = handleSessionOrganizationChangedEvent({
          boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 3,
        });
        assert.equal(dupOrdinary.ignored, true);
        assert.equal(dupOrdinary.reason, 'already-applied');
        await tickTimers(50);
        assert.equal(attentionRefreshCalls, 0, 'ordinary equal-revision event must never poll tabs');

        // A strictly lower activity_wake (rev 2 while loadedRevision=3 and workspaceOrg.revision=1) must be ignored.
        const lowerWake = handleSessionOrganizationChangedEvent({
          boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 2, reason: 'activity_wake',
        });
        assert.equal(lowerWake.ignored, true);
        assert.equal(lowerWake.reason, 'already-applied');
        await tickTimers(50);
        assert.equal(attentionRefreshCalls, 0, 'strictly lower activity_wake must be ignored even when workspaceOrg.revision lags');

        // 3. Now the equal-revision activity_wake SSE arrives at rev 3.
        // handleServerEvent reports already-applied (no duplicate organization GET),
        // yet wake scheduling must trigger one prompt coalesced GET /api/tabs and disable Settle.
        const orgGetCallsBeforeWake = apiCalls.filter(c => c.method === 'GET' && c.path.startsWith('/api/session-organization')).length;
        const wakeRes = handleSessionOrganizationChangedEvent({
          boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 3, reason: 'activity_wake',
        });
        assert.equal(wakeRes.ignored, true);
        assert.equal(wakeRes.reason, 'already-applied');
        await tickTimers(10);
        assert.equal(attentionRefreshCalls, 1, 'equal-revision activity_wake must schedule one prompt GET /api/tabs');
        assert.equal(createTerminalTabSettlementButton(tabs[1]).disabled, true, 'Settle must become disabled once live tab activity is fetched');
        assert.equal(apiCalls.filter(c => c.path === '/api/tabs/history').length, historyCallsBefore, 'activity wake must not scan history');
        assert.equal(
          apiCalls.filter(c => c.method === 'GET' && c.path.startsWith('/api/session-organization')).length,
          orgGetCallsBeforeWake,
          'equal-revision activity_wake must not issue a redundant organization GET',
        );

        // 4. Duplicate of the exact same rev 3 activity_wake is ignored, both before and after same-scope org adoption.
        handleSessionOrganizationChangedEvent({
          boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 3, reason: 'activity_wake',
        });
        const prevSameScope = { ...workspaceOrg };
        workspaceOrg = { ...workspaceOrg, revision: 3 };
        handleWorkspaceOrganizationChanged({ previous: prevSameScope, current: { ...workspaceOrg }, tabs });
        await flushMicrotasks();
        handleSessionOrganizationChangedEvent({
          boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 3, reason: 'activity_wake',
        });
        await tickTimers(50);
        assert.equal(attentionRefreshCalls, 1, 'duplicate equal-revision activity_wake must remain ignored');

        // 5. Retired boot, other workspace, lower activation, and lower revision wakes are rejected with no effects.
        retiredWorkspaceOrganizationBoots.add('boot-retired');
        handleSessionOrganizationChangedEvent({
          boot: 'boot-retired', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 3, reason: 'activity_wake',
        });
        handleSessionOrganizationChangedEvent({
          boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-other', activationGeneration: 1, revision: 3, reason: 'activity_wake',
        });
        handleSessionOrganizationChangedEvent({
          boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 2, reason: 'activity_wake',
        });
        await tickTimers(50);
        assert.equal(attentionRefreshCalls, 1, 'retired boot, other workspace, and lower revision wakes must be ignored');

        // 6. Equal-revision activity_wake during activeStartupTabsRequest defers until startup settles and dedups duplicates.
        let releaseStartup;
        activeStartupTabsRequest = { promise: new Promise(resolve => { releaseStartup = resolve; }) };
        let markOrgGet2;
        let releaseOrgGet2;
        const orgGet2Entered = new Promise(resolve => { markOrgGet2 = resolve; });
        const orgGet2Gate = new Promise(resolve => { releaseOrgGet2 = resolve; });
        server.getOrganizationHandler = async () => {
          markOrgGet2();
          const payload = await orgGet2Gate;
          return { ok: true, data: payload };
        };
        handleSessionOrganizationChangedEvent({
          boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 4,
        });
        await orgGet2Entered;
        server.getOrganizationHandler = null;
        releaseOrgGet2({
          ...workspaceOrg,
          revision: 5,
          unchanged: false,
          records: server.records.map(r => structuredClone(r)),
          excludedSavedIdentities: [],
        });
        await flushMicrotasks();
        assert.equal(sessionOrganizationSync.loadedRevision, 5);
        handleSessionOrganizationChangedEvent({
          boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 5, reason: 'activity_wake',
        });
        handleSessionOrganizationChangedEvent({
          boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 5, reason: 'activity_wake',
        });
        await tickTimers(20);
        assert.equal(attentionRefreshCalls, 1, 'equal-revision wake during startup must defer until startup settles');
        activeStartupTabsRequest = null;
        releaseStartup();
        await tickTimers(20);
        assert.equal(attentionRefreshCalls, 2, 'deferred equal-revision wake reconciles once after startup settles');
        handleSessionOrganizationChangedEvent({
          boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 5, reason: 'activity_wake',
        });
        await tickTimers(20);
        assert.equal(attentionRefreshCalls, 2, 'duplicate equal-revision wake after deferred startup reconcile is ignored');

        // 7. Scope change clears dedup and bounded dedup caps memory across many scopes.
        const beforeSwitch = { ...workspaceOrg };
        workspaceOrg = { ...workspaceOrg, workspaceId: 'ws-2', activationGeneration: 2, revision: 1 };
        handleWorkspaceOrganizationChanged({ previous: beforeSwitch, current: { ...workspaceOrg }, tabs });
        await flushMicrotasks();
        assert.equal(sidebarActivityWakeState.scheduledRevisionByScope.size, 0, 'scope change clears wake dedup state');

        for (let gen = 3; gen <= 75; gen += 1) {
          workspaceOrg = { ...workspaceOrg, workspaceId: 'ws-' + gen, activationGeneration: gen, revision: 1 };
          sessionOrganizationSync.applyOrganizationContext({ ...workspaceOrg }, { fetch: false });
          scheduleSidebarActivityWakeReconcile({
            boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-' + gen, activationGeneration: gen, revision: 1, reason: 'activity_wake',
          });
        }
        assert.ok(sidebarActivityWakeState.scheduledRevisionByScope.size <= 64, 'wake dedup map must remain bounded');
      } finally {
        attentionScheduler.dispose();
      }
    `);
  } finally {
    Date.now = realDateNow;
  }
});

test('setMobileTabsExpanded only closes sidebarMenu on actual mobile drawer dismissal, never on desktop or already-closed redraws', () => {
  const fnSource = extract('setMobileTabsExpanded');
  const bodyClasses = new Set();
  let menuCloseCount = 0;
  let mobileView = false;
  let mobileShellV2 = false;
  let toggleFocusCount = 0;
  const rafQueue = [];
  const toggleButton = {
    isConnected: true,
    attributes: {},
    setAttribute(k, v) { this.attributes[k] = String(v); },
    focus() { toggleFocusCount += 1; },
  };
  const drawerContent = {
    attributes: {},
    setAttribute(k, v) { this.attributes[k] = String(v); },
    removeAttribute(k) { delete this.attributes[k]; },
  };
  const backdrop = { hidden: true };
  const ctx = vm.createContext({
    assert,
    mobileTabsExpanded: false,
    mobileTabsFocusReturn: null,
    activeTabId: 't1',
    draftConversations: { activeId: null },
    isMobileShellV2Active: () => mobileShellV2,
    isMobileView: () => mobileView,
    saveActiveTypedStandaloneDraftIfNeeded: () => {},
    setComposerActionsOpen: () => {},
    setMobileFooterExpanded: () => {},
    scheduleTabsRender: () => {},
    activateDrawerModal: () => {},
    deactivateDrawerModal: () => {},
    requestAnimationFrame: (fn) => rafQueue.push(fn),
    sidebarMenu: { close: () => { menuCloseCount += 1; } },
    document: {
      body: {
        classList: {
          contains: (name) => bodyClasses.has(name),
          toggle: (name, force) => { if (force) bodyClasses.add(name); else bodyClasses.delete(name); },
        },
      },
    },
    elements: {
      terminalTabsToggleButton: toggleButton,
      terminalTabsShell: {},
      terminalTabsBackdrop: backdrop,
      terminalTabsDrawerContent: drawerContent,
      promptInput: { value: '' },
    },
  });
  vm.runInContext(fnSource, ctx);

  // 1. Desktop redraw calls setMobileTabsExpanded(false) -> must NOT close an open desktop sidebarMenu.
  mobileView = false;
  vm.runInContext('setMobileTabsExpanded(false)', ctx);
  assert.equal(menuCloseCount, 0, 'desktop renderTabs redraw must never close sidebarMenu');
  assert.equal(drawerContent.attributes['aria-hidden'], undefined);

  // 2. Phone Classic with drawer already closed -> redraw calling setMobileTabsExpanded(false) must NOT close sidebarMenu.
  mobileView = true;
  vm.runInContext('setMobileTabsExpanded(false)', ctx);
  assert.equal(menuCloseCount, 0, 'already-closed phone drawer redraw must not close sidebarMenu');
  assert.equal(drawerContent.attributes['aria-hidden'], 'true');

  // 3. Phone Classic opens drawer, then dismisses it -> MUST close sidebarMenu and restore focus.
  vm.runInContext('setMobileTabsExpanded(true)', ctx);
  assert.equal(ctx.mobileTabsExpanded, true);
  assert.equal(bodyClasses.has('mobile-tabs-expanded'), true);
  assert.equal(menuCloseCount, 0);
  vm.runInContext('setMobileTabsExpanded(false, { restoreFocus: true })', ctx);
  assert.equal(ctx.mobileTabsExpanded, false);
  assert.equal(menuCloseCount, 1, 'dismissing an actually expanded mobile drawer must close sidebarMenu');
  while (rafQueue.length) rafQueue.shift()();
  assert.equal(toggleFocusCount, 1, 'dismissing mobile drawer with restoreFocus returns focus to toggle button');

  // 4. Phone drawer expanded, then viewport resizes to desktop -> redraw closes drawer AND closes sidebarMenu.
  vm.runInContext('setMobileTabsExpanded(true)', ctx);
  assert.equal(ctx.mobileTabsExpanded, true);
  mobileView = false;
  vm.runInContext('setMobileTabsExpanded(mobileTabsExpanded)', ctx);
  assert.equal(ctx.mobileTabsExpanded, false);
  assert.equal(menuCloseCount, 2, 'collapsing an expanded drawer on desktop resize must close sidebarMenu');

  // 5. Subsequent desktop redraw after drawer is already closed does not close sidebarMenu again.
  vm.runInContext('setMobileTabsExpanded(mobileTabsExpanded)', ctx);
  assert.equal(menuCloseCount, 2);

  // 6. mobile-v2 ignores setMobileTabsExpanded completely.
  mobileShellV2 = true;
  vm.runInContext('setMobileTabsExpanded(false)', ctx);
  assert.equal(menuCloseCount, 2);
});

test('accepted CONVERSATION_ACTIVE settle conflict prompts one coalesced live-tab refresh without extra reads, retries, or synthetic wakes', async () => {
  const realDateNow = Date.now;
  let fakeNow = 1000;
  Date.now = () => fakeNow;
  try {
    await createFixture({ extraContext: { advanceHostNow: (next) => { fakeNow = next; } } })(`
      let nextTimerId = 1;
      const timers = new Map();
      const fakeSetTimeout = (fn, delay = 0) => {
        const id = nextTimerId++;
        timers.set(id, { fn, at: Date.now() + Math.max(0, Number(delay) || 0) });
        return id;
      };
      const fakeClearTimeout = (id) => timers.delete(id);
      const tickTimers = async (ms = 0) => {
        const end = Date.now() + ms;
        await flushMicrotasks();
        for (let steps = 0; steps < 200; steps += 1) {
          const due = [...timers.entries()].filter(([, e]) => e.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
          if (!due) break;
          const [id, entry] = due;
          advanceHostNow(entry.at);
          timers.delete(id);
          entry.fn();
          await flushMicrotasks();
        }
        advanceHostNow(end);
        await flushMicrotasks();
      };
      document.visibilityState = 'visible';
      let attentionRefreshCalls = 0;
      let serverTabBState = 'idle';
      server.refreshTabsHandler = () => {
        tabs = tabs.map(t => (t.id === 't2' ? { ...t, state: serverTabBState } : t));
        renderTabs();
        return tabs;
      };
      const attentionScheduler = createAttentionScheduler({
        refresh: ({ signal }) => {
          attentionRefreshCalls += 1;
          return refreshTabs({ signal });
        },
        getState: () => ({ tabCount: tabs.length, working: false, visible: document.visibilityState !== 'hidden', menuOpen: false }),
        setTimeout: fakeSetTimeout,
        clearTimeout: fakeClearTimeout,
      });
      globalThis.attentionScheduler = attentionScheduler;

      try {
        const targetA = { kind: 'saved', path: '/s/a.jsonl', sessionId: 'sa' };
        const targetB = { kind: 'saved', path: '/s/b.jsonl', sessionId: 'sb' };
        tabs = [
          { id: 't1', createdAt: 'c1', title: 'Alpha', sessionId: 'sa', sessionFile: '/s/a.jsonl', state: 'idle', organizationTarget: targetA },
          { id: 't2', createdAt: 'c2', title: 'Beta', sessionId: 'sb', sessionFile: '/s/b.jsonl', state: 'idle', organizationTarget: targetB },
        ];
        workspaceOrg.revision = 1;
        handleWorkspaceOrganizationChanged({ previous: null, current: { ...workspaceOrg }, tabs });
        await flushMicrotasks();
        renderTabs();
        const historyCallsBefore = apiCalls.filter(c => c.path === '/api/tabs/history').length;

        // 1. Normal edit (Pin) and unrelated conflict (REVISION_CONFLICT) must not schedule tab refreshes.
        await runSidebarAction('pin', 'tab:t1');
        await tickTimers(50);
        assert.equal(attentionRefreshCalls, 0, 'ordinary Pin must not schedule attention refresh');

        server.putHandler = () => {
          const err = new Error('Revision conflict');
          err.statusCode = 409;
          err.data = {
            ok: false,
            code: 'REVISION_CONFLICT',
            error: 'Changed remotely',
            data: {
              ...workspaceOrg,
              revision: 3,
              committed: false,
              partial: false,
              results: [{
                index: 0,
                ok: false,
                action: 'settle',
                target: targetB,
                code: 'REVISION_CONFLICT',
                message: 'Changed remotely',
                currentRevision: 3,
                currentState: { ...targetB, revision: 3, place: 'top', pinOrder: 2 },
              }],
            },
          };
          throw err;
        };
        await runSidebarAction('settle', 'tab:t2');
        await tickTimers(50);
        assert.equal(attentionRefreshCalls, 0, 'REVISION_CONFLICT must not schedule attention refresh');
        assert.equal(getSidebarOrganizationConflicts().length, 1);
        dismissSidebarOrganizationConflict(getSidebarOrganizationConflicts()[0].id);

        // 2. Real 409 CONVERSATION_ACTIVE on Settle schedules one prompt live-tab refresh and disables Settle.
        serverTabBState = 'input';
        const putsBeforeActiveConflict = apiCalls.filter(c => c.method === 'PUT' && c.path === '/api/session-organization').length;
        server.putHandler = () => {
          const err = new Error('Cannot settle a conversation while it is working or awaiting input.');
          err.statusCode = 409;
          err.data = {
            ok: false,
            code: 'CONVERSATION_ACTIVE',
            error: 'Cannot settle a conversation while it is working or awaiting input.',
            data: {
              ...workspaceOrg,
              revision: 3,
              committed: false,
              partial: false,
              results: [{
                index: 0,
                ok: false,
                action: 'settle',
                target: targetB,
                code: 'CONVERSATION_ACTIVE',
                message: 'Cannot settle a conversation while it is working or awaiting input.',
                currentRevision: 3,
                currentState: { ...targetB, revision: 3, place: 'top', pinOrder: 2 },
              }],
            },
          };
          throw err;
        };
        await runSidebarAction('settle', 'tab:t2');
        await tickTimers(10);
        assert.equal(attentionRefreshCalls, 1, 'CONVERSATION_ACTIVE settle rejection must schedule one prompt live-tab refresh');
        assert.equal(createTerminalTabSettlementButton(tabs[1]).disabled, true, 'Settle must become disabled after live-tab refresh');
        assert.equal(getSidebarOrganizationConflicts().length, 1, 'conflict notice and retry handle must be preserved');
        assert.equal(getSidebarOrganizationConflicts()[0].code, 'CONVERSATION_ACTIVE');
        assert.equal(typeof getSidebarOrganizationConflicts()[0].retry, 'function');
        assert.equal(apiCalls.filter(c => c.path === '/api/tabs/history').length, historyCallsBefore, 'must not scan history');
        assert.equal(
          apiCalls.filter(c => c.method === 'PUT' && c.path === '/api/session-organization').length,
          putsBeforeActiveConflict + 1,
          'must not issue implicit retries',
        );
        assert.equal(sidebarActivityWakeState.scheduledRevisionByScope.size, 0, 'must not record synthetic wake revisions');

        // 3. Batch Settle rejecting two active targets coalesces into a single live-tab refresh.
        server.putHandler = (body) => {
          const err = new Error('Cannot settle a conversation while it is working or awaiting input.');
          err.statusCode = 409;
          err.data = {
            ok: false,
            code: 'CONVERSATION_ACTIVE',
            error: 'Cannot settle a conversation while it is working or awaiting input.',
            data: {
              ...workspaceOrg,
              revision: 3,
              committed: false,
              partial: false,
              results: body.actions.map((item, index) => ({
                index,
                ok: false,
                action: item.action,
                target: item.target,
                code: 'CONVERSATION_ACTIVE',
                message: 'Cannot settle a conversation while it is working or awaiting input.',
                currentRevision: 3,
                currentState: { ...item.target, revision: 3, place: 'top', pinOrder: null },
              })),
            },
          };
          throw err;
        };
        await sessionOrganizationSync.applyBatch([
          { action: 'settle', target: targetA },
          { action: 'settle', target: targetB },
        ]);
        await tickTimers(10);
        assert.equal(attentionRefreshCalls, 2, 'multiple CONVERSATION_ACTIVE conflicts in one batch must coalesce into one refresh');

        // 4. Hidden, switching, startup, drifted, stale-boot, read-only, non-settle, zero-tab, and unaccepted conflicts are ignored.
        const currentConflict = getSidebarOrganizationConflicts()[0];
        assert.ok(currentConflict);

        document.visibilityState = 'hidden';
        handleSessionOrganizationConflict(currentConflict);
        document.visibilityState = 'visible';
        await tickTimers(10);
        assert.equal(attentionRefreshCalls, 2, 'hidden page must not schedule live refresh');

        activeWorkspaceSwitchState = { targetId: 'ws-2' };
        handleSessionOrganizationConflict(currentConflict);
        activeWorkspaceSwitchState = null;
        await tickTimers(10);
        assert.equal(attentionRefreshCalls, 2, 'workspace switch must not schedule live refresh');

        activeStartupTabsRequest = { promise: Promise.resolve() };
        handleSessionOrganizationConflict(currentConflict);
        activeStartupTabsRequest = null;
        await tickTimers(10);
        assert.equal(attentionRefreshCalls, 2, 'startup request must not schedule live refresh');

        sidebarOrgDriftState.inFlight = true;
        handleSessionOrganizationConflict(currentConflict);
        sidebarOrgDriftState.inFlight = false;
        await tickTimers(10);
        assert.equal(attentionRefreshCalls, 2, 'in-flight drift must not schedule live refresh');

        sidebarOrgDriftState.pending = { reason: 'activation_ahead' };
        handleSessionOrganizationConflict(currentConflict);
        sidebarOrgDriftState.pending = null;
        await tickTimers(10);
        assert.equal(attentionRefreshCalls, 2, 'pending drift must not schedule live refresh');

        handleSessionOrganizationConflict({ ...currentConflict, action: 'pin' });
        handleSessionOrganizationConflict({ ...currentConflict, id: 'conflict-unaccepted' });
        await tickTimers(10);
        assert.equal(attentionRefreshCalls, 2, 'non-settle or unaccepted conflict must not schedule live refresh');

        const savedTabs = tabs;
        tabs = [];
        handleSessionOrganizationConflict(currentConflict);
        tabs = savedTabs;
        await tickTimers(10);
        assert.equal(attentionRefreshCalls, 2, 'zero live tabs must not schedule live refresh');

        const origReadOnly = workspaceOrg.readOnly;
        workspaceOrg.readOnly = true;
        handleSessionOrganizationConflict(currentConflict);
        workspaceOrg.readOnly = origReadOnly;
        await tickTimers(10);
        assert.equal(attentionRefreshCalls, 2, 'read-only context must not schedule live refresh');

        retiredWorkspaceOrganizationBoots.add('b1');
        handleSessionOrganizationConflict(currentConflict);
        retiredWorkspaceOrganizationBoots.delete('b1');
        await tickTimers(10);
        assert.equal(attentionRefreshCalls, 2, 'retired boot must not schedule live refresh');
      } finally {
        server.putHandler = null;
        attentionScheduler.dispose();
      }
    `);
  } finally {
    Date.now = realDateNow;
  }
});
