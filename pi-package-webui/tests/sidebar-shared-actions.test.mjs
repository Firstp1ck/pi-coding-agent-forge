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
import { createSessionShelfState, SESSION_SHELF_STORAGE_KEY } from '../public/session-shelf-state.mjs';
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
  'isSidebarOrganizationShared', 'isSidebarOrganizationReadOnly', 'sameOrganizationContextScope',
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
  'handleSessionOrganizationSyncError', 'handleSessionOrganizationChangedEvent',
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
  'sidebarTargetFor', 'sidebarOrganizationMenuItemState', 'describeSidebarMenu', 'liveRowMenuState',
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

function createFixture({ denied = false, initialStorage = {}, legacyMode = false } = {}) {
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
    sameSessionPath,
    sessionPathKey,
    normalizeOrganizationTarget,
    organizationTargetKey,
    stripWireTarget,
    ...actions,
    SESSION_ORGANIZATION_STORAGE_KEY,
    SESSION_SHELF_STORAGE_KEY,
    storageWrites: () => [...storage.writes],
    legacyOrgRaw: () => { try { return storage.getItem(SESSION_ORGANIZATION_STORAGE_KEY); } catch { return null; } },
    legacyShelfRaw: () => { try { return storage.getItem(SESSION_SHELF_STORAGE_KEY); } catch { return null; } },
    createFakeNode,
  });

  vm.runInContext(`
const SESSION_SHELF_EXPANSION_STORAGE_KEY = 'pi-webui-session-shelf-expansion-v1';
const sidebarExpandedByWorkspace = new Map();
const pendingSidebarMetadataRetries = new Map();
const retiredWorkspaceOrganizationBoots = new Set();
const deletedSessionPaths = new Set();
const closingTerminalTabIds = new Set();
const sidebarGroups = new Map();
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
let lastReportedSidebarOrgErrorKey = '';

let workspaceOrg = ${legacyMode ? 'null' : `{
  boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', initialWorkspaceId: 'ws-1',
  activationGeneration: 1, revision: 1, status: 'ready', readOnly: false, errorCode: null,
  sourceNamedWorkspaceId: null, sourceNamedRevisionId: null,
}`};

const getWorkspaceOrganizationContext = () => (workspaceOrg ? { ...workspaceOrg } : null);
const isWorkspaceOrganizationSupported = () => Boolean(workspaceOrg);
const isWorkspaceOrganizationDegraded = () => Boolean(workspaceOrg && (workspaceOrg.readOnly || workspaceOrg.status === 'degraded'));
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
  putHandler: null,
  historyPostHandler: null,
  deleteHandler: null,
  switchTabHandler: null,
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

  return code => vm.runInContext(`(async () => { ${code} })()`, context);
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
