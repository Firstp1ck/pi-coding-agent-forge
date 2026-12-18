import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import { closeActionTokens, closeConfirmationSnapshot, closeSnapshotConflict, closeWarningLines } from '../public/session-sidebar-actions.mjs';
import { SESSION_ORGANIZATION_STORAGE_KEY, createSessionCatalogIndex, createSessionOrganization, sameSessionPath, sessionPathKey } from '../public/session-organization.mjs';
import { createSessionOrganizationSync, normalizeOrganizationTarget, organizationTargetKey, stripWireTarget } from '../public/session-organization-sync.mjs';
import { sameSidebarContextScope } from '../public/sidebar-context-policy.mjs';
import { createSessionShelfState, SESSION_SHELF_STORAGE_KEY } from '../public/session-shelf-state.mjs';

// Runs the real app.js close, Undo and sidebar projection code against the
// real organization and v1 shelf records, with a stub server that gives every
// reopened terminal a new tab ID, as the WebUI server does.
const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
function extract(name) {
  const start = source.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm'));
  assert.ok(start >= 0, name);
  return source.slice(start, source.indexOf('\n}', start) + 2);
}
const functions = [
  'closeTerminalTabs', 'reopenClosedTerminalTab', 'restoreClosedOrganization', 'sessionRefForTab', 'sessionRefForSaved', 'tabSessionPath',
  'sidebarBoot', 'closeTargetForTab', 'tabHasCloseWarning', 'closeVisibilityNote', 'deleteFailureClosures', 'sidebarRows',
  'sidebarConversationReplaced', 'projectSessionSidebar', 'reconcileSessionShelves', 'pruneSessionOrganization',
  'visibleSavedSessions', 'savedSessionIsLive', 'savedSessionDeleted',
].map(extract).join('\n');

function memoryStorage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key) };
}

function fixture() {
  const storage = memoryStorage();
  // Sandbox values have their own prototypes; compare their JSON shape instead.
  const plain = value => JSON.parse(JSON.stringify(value));
  const sandboxAssert = { ...assert, deepEqual: (actual, expected, message) => assert.deepEqual(plain(actual), plain(expected), message) };
  const context = vm.createContext({
    assert: sandboxAssert, structuredClone, closeActionTokens, closeConfirmationSnapshot, closeSnapshotConflict, closeWarningLines, sameSessionPath,
    createSessionCatalogIndex,
    isWorkspaceOrganizationSupported: () => false,
    sessionOrganization: createSessionOrganization({ storage }), sessionShelfState: createSessionShelfState({ storage }),
    stored: () => JSON.parse(storage.getItem(SESSION_ORGANIZATION_STORAGE_KEY) || '{"entries":[]}').entries,
  });
  vm.runInContext(`
let tabs = [], savedSessions = [], settledSessionIds = new Set(), sidebarProjection = null, closeUndo = null, activeTabId = null;
const historyBoot = 'b1', historyStatus = 'ready', deletedSessionPaths = new Set(), closingTerminalTabIds = new Set();
const server = { tabs: [], saved: [], next: 2, reopen: null, closedSessions: id => [] };
const offered = [], projections = [], events = [];
const noop = () => {};
const draftConversations = { activeId: null, error: null, list: () => [] };
const sessionShelfRecord = tab => ({ id: tab.id, identity: JSON.stringify([tab.createdAt || '', tab.sessionFile || '']), state: 'idle', completionSerial: tab.activity?.completionSerial || 0 });
const sessionActivityAt = () => null, usesSessionShelves = () => true, reportSessionShelfResult = result => assert.ok(result.ok, JSON.stringify(result));
const tabIndicator = () => ({ state: 'idle' }), activityForTab = tab => tab.activity || {}, tabPendingBlockerCount = () => 0;
const tabAppRunnerRunningRun = () => null, workflowRunningCountForTab = () => 0, threadDisplayTitle = title => title || '';
const addEvent = (message, level) => events.push([level, message]), offerUndo = options => offered.push(options);
const visibleSidebarKeys = () => [], focusSidebarAfterRemoval = noop, connectEvents = noop, activeTabContext = () => ({ tabId: activeTabId });
const sessionEvents = { close: noop };
async function refreshTabsForClose() {}
async function activateFallbackAfterClose() { return true; }
async function switchTab(id) { activeTabId = id; }
async function refreshSavedSessions() { savedSessions = server.saved.map(item => ({ ...item })); return true; }
function applyClosedTabs(next) { tabs = next.map(tab => ({ ...tab })); renderTabs(); }
/** The redraw every tab refresh performs: forget closed unsaved terminals, then project. */
function renderTabs() {
  pruneSessionOrganization();
  const projection = projectSessionSidebar();
  const sections = {};
  for (const [key, item] of projection.byKey) if (item.row.kind === 'live') sections[item.row.tab.id] = item.pin ? 'pinned' : item.section;
  projections.push(sections);
}
async function refreshTabs() { tabs = server.tabs.map(tab => ({ ...tab })); renderTabs(); }
async function api(path, options = {}) {
  if (path === '/api/tabs/close') {
    const ids = options.body.ids;
    server.closed = server.tabs.filter(tab => ids.includes(tab.id));
    server.tabs = server.tabs.filter(tab => !ids.includes(tab.id));
    const closedSessions = ids.flatMap(id => server.closedSessions(id));
    return { data: { closedIds: ids, tabs: server.tabs, ...(closedSessions.length && { closedSessions }) } };
  }
  if (path === '/api/tabs/reopen') {
    const old = server.closed.find(tab => tab.id === options.body.id);
    const tab = { id: 't' + server.next, createdAt: 'c' + server.next, title: old.title, activity: { completionSerial: 0 }, ...server.reopen(old) };
    server.next += 1;
    server.tabs.push(tab);
    return { data: { tab, tabs: server.tabs } };
  }
  throw new Error('unexpected ' + path);
}
const sectionOf = id => projections.at(-1)[id];
const sectionsSince = (start, id) => projections.slice(start).map(item => item[id]).filter(Boolean);
async function start(...list) {
  server.tabs = list.map(tab => ({ title: tab.id, activity: { completionSerial: 0 }, ...tab }));
  await refreshSavedSessions();
  await refreshTabs();
}
async function closeAndUndo(id) {
  await closeTerminalTabs([id], { allowEmpty: true, allowQuickClose: true });
  assert.equal(offered.length, 1, 'a single idle close offers Undo');
  const before = projections.length;
  await offered[0].undo();
  renderTabs();
  return before;
}
const other = { id: 'other', createdAt: 'co', sessionId: 'so', sessionFile: '/s/other.jsonl' };
${functions}
`, context);
  return code => vm.runInContext(`(async () => { ${code} })()`, context);
}

test('Undo restores a pin on an unsaved terminal that has only a tab identity', async () => {
  await fixture()(`
    server.closedSessions = id => [{ id, sessionPath: null }];
    server.reopen = () => ({});
    await start({ id: 't1', createdAt: 'c1' }, other);
    sessionOrganization.pin(sessionRefForTab(tabs[0]));
    sessionOrganization.pin(sessionRefForTab(tabs[1]));
    renderTabs();
    assert.equal(sectionOf('t1'), 'pinned');
    await closeAndUndo('t1');
    assert.equal(sectionOf('t2'), 'pinned', 'the reopened terminal keeps its pin');
    assert.equal(sectionOf('other'), 'pinned', 'an unrelated pin is untouched');
    assert.deepEqual(stored().map(entry => entry.tabId).sort(), ['other@co', 't2@c2'], 'no entry is left for the closed tab ID');
  `);
});

test('Undo of a blank terminal with a reserved path returns it to the top list without stale settlement', async () => {
  // Without a server verdict the reserved path stays in the close-time identity.
  await fixture()(`
    server.reopen = old => ({ sessionFile: old.sessionFile });
    await start({ id: 't1', createdAt: 'c1', sessionFile: '/s/reserved.jsonl' }, other);
    assert.equal(sectionOf('t1'), 'top');
    const before = await closeAndUndo('t1');
    assert.deepEqual(sectionsSince(before, 't2'), ['top', 'top'], 'the reopened blank never shows the placement recorded at close');
    assert.equal(settledSessionIds.has('t2'), false, 'no v1 settlement sticks to it');
    assert.equal(sectionOf('other'), 'top');
  `);
  // With a new session ID and the server's null-path verdict, nothing remains for the dead identity.
  await fixture()(`
    server.closedSessions = id => [{ id, sessionPath: null }];
    server.reopen = () => ({ sessionId: 's-new', sessionFile: '/s/reserved.jsonl' });
    await start({ id: 't1', createdAt: 'c1', sessionId: 's-old', sessionFile: '/s/reserved.jsonl' }, other);
    await closeAndUndo('t1');
    assert.equal(sectionOf('t2'), 'top');
    assert.equal(stored().some(entry => entry.sessionId === 's-old'), false, 'the unsaved conversation leaves no remembered choice');
  `);
});

test('a close the server reports as unsaved forgets that terminal choice without Undo', async () => {
  await fixture()(`
    server.closedSessions = id => [{ id, sessionPath: null }];
    await start({ id: 't1', createdAt: 'c1', sessionId: 's-old', sessionFile: '/s/reserved.jsonl' }, other);
    sessionOrganization.pin(sessionRefForTab(tabs[0]));
    await closeTerminalTabs(['t1'], { allowEmpty: true, allowQuickClose: true });
    assert.deepEqual(stored().map(entry => entry.sessionId), ['so'], 'only the unrelated conversation is remembered');
    assert.match(offered[0].message, /never saved/, 'the notice still says it cannot be resumed');
  `);
});

test('Undo of a saved, pinned conversation restores the pin against the reopened tab before it is shown', async () => {
  await fixture()(`
    server.saved = [{ id: 'sa', path: '/s/a.jsonl', title: 'Alpha' }, { id: 'so', path: '/s/other.jsonl', title: 'Other' }];
    server.closedSessions = id => [{ id, sessionId: 'sa', sessionPath: '/s/a.jsonl' }];
    server.reopen = old => ({ sessionId: old.sessionId, sessionFile: old.sessionFile });
    await start({ id: 't1', createdAt: 'c1', sessionId: 'sa', sessionFile: '/s/a.jsonl' }, other);
    sessionOrganization.pin(sessionRefForTab(tabs[0]));
    renderTabs();
    const before = await closeAndUndo('t1');
    assert.deepEqual(sectionsSince(before, 't2'), ['pinned', 'pinned'], 'the reopened tab is never shown settled first');
    const entry = sessionOrganization.entry({ sessionId: 'sa', path: '/s/a.jsonl' });
    assert.equal(entry.tabId, 't2@c2', 'the restored choice belongs to the reopened tab');
    assert.equal(entry.place, 'top');
    assert.ok(entry.pin > 0);
    assert.equal(settledSessionIds.has('t2'), false);
    assert.equal(stored().filter(item => item.sessionId === 'sa').length, 1, 'one entry per conversation');
  `);
});

test('Undo preserves a legacy settlement underneath a pin before the first session ID', async () => {
  await fixture()(`
    server.closedSessions = id => [{ id, sessionPath: null }];
    server.reopen = () => ({});
    await start({ id: 't1', createdAt: 'c1' }, other);
    sessionShelfState.settle(sessionShelfRecord(tabs[0]));
    renderTabs();
    assert.equal(sectionOf('t1'), 'settled');
    sessionOrganization.pin(sessionRefForTab(tabs[0]));
    renderTabs();
    assert.equal(sectionOf('t1'), 'pinned');
    assert.equal(sessionOrganization.entry(sessionRefForTab(tabs[0])).place, undefined);
    await closeAndUndo('t1');
    assert.equal(sectionOf('t2'), 'pinned');
    sessionOrganization.unpin(sessionRefForTab(tabs.find(tab => tab.id === 't2')));
    renderTabs();
    assert.equal(sectionOf('t2'), 'settled');
    assert.equal(sectionOf('other'), 'top');
  `);
});

test('Undo keeps a settled conversation settled, for saved and unsaved terminals', async () => {
  await fixture()(`
    server.closedSessions = id => [{ id, sessionPath: null }];
    server.reopen = () => ({ sessionId: 's-new' });
    await start({ id: 't1', createdAt: 'c1', sessionId: 's-old', activity: { completionSerial: 4 } }, other);
    sessionOrganization.settle(sessionRefForTab(tabs[0]), { boot: 'b1', serial: 4 });
    renderTabs();
    assert.equal(sectionOf('t1'), 'settled');
    await closeAndUndo('t1');
    assert.equal(sectionOf('t2'), 'settled', 'a new session ID still restores Settled');
    const entry = sessionOrganization.entry({ sessionId: 's-new' });
    assert.deepEqual(entry.mark, { boot: 'b1', serial: 0, at: null }, 'the mark follows the reopened process, so its next completion wakes it');
    assert.equal(stored().some(item => item.sessionId === 's-old'), false);
  `);
  await fixture()(`
    server.saved = [{ id: 'sa', path: '/s/a.jsonl', title: 'Alpha' }];
    server.closedSessions = id => [{ id, sessionId: 'sa', sessionPath: '/s/a.jsonl' }];
    server.reopen = old => ({ sessionId: old.sessionId, sessionFile: old.sessionFile });
    await start({ id: 't1', createdAt: 'c1', sessionId: 'sa', sessionFile: '/s/a.jsonl' }, other);
    sessionOrganization.settle(sessionRefForTab(tabs[0]), { boot: 'b1', serial: 0 });
    renderTabs();
    const before = await closeAndUndo('t1');
    assert.deepEqual(sectionsSince(before, 't2'), ['settled', 'settled']);
    assert.equal(sessionOrganization.entry({ sessionId: 'sa' }).tabId, 't2@c2');
    assert.equal(sectionOf('other'), 'top');
  `);
});

test('Undo after a first save between polls remembers the reopened saved path', async () => {
  await fixture()(`
    server.saved = [{ id: 'sa', path: '/s/a.jsonl', title: 'Alpha' }];
    server.closedSessions = id => [{ id, sessionId: 'sa', sessionPath: '/s/a.jsonl' }];
    server.reopen = () => ({ sessionId: 'sa', sessionFile: '/s/a.jsonl' });
    await start({ id: 't1', createdAt: 'c1', sessionId: 'sa' });
    sessionOrganization.pin(sessionRefForTab(tabs[0]));
    await closeAndUndo('t1');
    assert.equal(sectionOf('t2'), 'pinned');
    assert.deepEqual(stored().map(({ sessionId, path, tabId }) => ({ sessionId, path, tabId })), [{ sessionId: 'sa', path: '/s/a.jsonl', tabId: 't2@c2' }]);
  `);
});

// ----- Shared sidebar organization Close / Undo / Metadata Retry paths -----

const sharedFunctions = [
  'isSidebarOrganizationShared', 'isSidebarOrganizationReadOnly', 'currentSidebarOrganizationScopeKey', 'sameOrganizationContextScope',
  'organizationTargetForTab', 'organizationTargetForSaved', 'liveOrganizationTargetsFromTabs', 'reconcileSidebarLiveTargets',
  'adoptOrganizationContextUpdate', 'recordSidebarMetadataRetry', 'retrySidebarMetadata', 'dismissSidebarMetadataRetry',
  'getPendingMetadataRetries', 'tabSessionPath', 'tabSessionIdForCatalog', 'getSessionCatalogIndex',
  'sessionRefForTab', 'sessionRefForSaved', 'sidebarBoot', 'closeTargetForTab', 'tabHasCloseWarning',
  'closeVisibilityNote', 'deleteFailureClosures', 'sidebarRows', 'projectSessionSidebar', 'reconcileSessionShelves',
  'pruneSessionOrganization', 'visibleSavedSessions', 'savedSessionIsLive', 'savedSessionDeleted',
  'reopenClosedTerminalTab', 'closeTerminalTabs',
].map(extract).join('\n');

function sharedFixture() {
  const storage = memoryStorage();
  const plain = value => JSON.parse(JSON.stringify(value));
  const sandboxAssert = { ...assert, deepEqual: (actual, expected, message) => assert.deepEqual(plain(actual), plain(expected), message) };
  const context = vm.createContext({
    assert: sandboxAssert, structuredClone, AbortController, setTimeout, clearTimeout,
    closeActionTokens, closeConfirmationSnapshot, closeSnapshotConflict, closeWarningLines,
    sameSessionPath, sessionPathKey, createSessionCatalogIndex, createSessionOrganizationSync,
    normalizeOrganizationTarget, organizationTargetKey, stripWireTarget, sameSidebarContextScope,
    sessionOrganization: createSessionOrganization({ storage }),
    sessionShelfState: createSessionShelfState({ storage }),
    legacyOrgRaw: () => storage.getItem(SESSION_ORGANIZATION_STORAGE_KEY),
    legacyShelfRaw: () => storage.getItem(SESSION_SHELF_STORAGE_KEY),
  });
  vm.runInContext(`
let tabs = [], savedSessions = [], settledSessionIds = new Set(), sidebarProjection = null, closeUndo = null, activeTabId = null;
const historyBoot = 'b1', historyStatus = 'ready', deletedSessionPaths = new Set(), closingTerminalTabIds = new Set();
const retiredWorkspaceOrganizationBoots = new Set();
const pendingSidebarMetadataRetries = new Map();
let activeSidebarRenderCatalogIndex = null;
let workspaceOrg = {
  boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', initialWorkspaceId: 'ws-1',
  activationGeneration: 1, revision: 1, status: 'ready', readOnly: false, errorCode: null,
  sourceNamedWorkspaceId: null, sourceNamedRevisionId: null,
};
const getWorkspaceOrganizationContext = () => (workspaceOrg ? { ...workspaceOrg } : null);
const isWorkspaceOrganizationSupported = () => Boolean(workspaceOrg);
const isWorkspaceOrganizationDegraded = () => Boolean(workspaceOrg && (workspaceOrg.readOnly || workspaceOrg.status === 'degraded'));
const workspaceContextOwnershipKey = (org = workspaceOrg) => org ? [org.boot, org.catalogId, org.workspaceId, org.activationGeneration].join('\\0') : 'legacy';
const normalizeWorkspaceOrganizationContext = raw => (raw && typeof raw === 'object' ? { ...raw } : null);
function adoptWorkspaceOrganizationContext(next) {
  workspaceOrg = { ...workspaceOrg, ...next };
  sessionOrganizationSync.applyOrganizationContext(workspaceOrg, { fetch: true });
}
const driftCalls = [];
function handleSessionOrganizationContextDrift(info) { driftCalls.push(info); }
const offered = [], projections = [], events = [], apiCalls = [];
const server = {
  tabs: [], saved: [], records: [], next: 2,
  closeResponse: null, reopenResponse: null, retryResponse: null,
};
const noop = () => {};
const draftConversations = { activeId: null, error: null, list: () => [] };
const sessionShelfRecord = tab => ({ id: tab.id, identity: JSON.stringify([tab.createdAt || '', tab.sessionFile || '']), state: 'idle', completionSerial: tab.activity?.completionSerial || 0 });
const sessionActivityAt = () => null, usesSessionShelves = () => true, reportSessionShelfResult = result => assert.ok(result.ok, JSON.stringify(result));
const tabIndicator = () => ({ state: 'idle' }), activityForTab = tab => tab.activity || {}, tabPendingBlockerCount = () => 0;
const tabAppRunnerRunningRun = () => null, workflowRunningCountForTab = () => 0, threadDisplayTitle = title => title || '';
const addEvent = (message, level) => events.push([level, message]), offerUndo = options => offered.push(options);
const visibleSidebarKeys = () => [], focusSidebarAfterRemoval = noop, connectEvents = noop, activeTabContext = () => ({ tabId: activeTabId });
const sessionEvents = { close: noop };
const scheduleTabsRender = () => renderTabs();
async function refreshTabsForClose() {}
async function activateFallbackAfterClose() { return true; }
async function switchTab(id) { activeTabId = id; }
async function refreshSavedSessions() { savedSessions = server.saved.map(item => ({ ...item })); return true; }
function applyClosedTabs(next) { tabs = next.map(tab => ({ ...tab })); renderTabs(); }
function renderTabs() {
  pruneSessionOrganization();
  const projection = projectSessionSidebar();
  const sections = {};
  for (const [key, item] of projection.byKey) if (item.row.kind === 'live') sections[item.row.tab.id] = item.pin ? 'pinned' : item.section;
  projections.push(sections);
}
async function refreshTabs() {
  tabs = server.tabs.map(tab => ({ ...tab }));
  reconcileSidebarLiveTargets(tabs, { complete: true });
  renderTabs();
}
async function api(path, options = {}) {
  apiCalls.push({ path, method: options.method || 'GET', body: options.body ? JSON.parse(JSON.stringify(options.body)) : undefined });
  if (path.startsWith('/api/session-organization')) {
    return {
      ok: true,
      data: {
        ...workspaceOrg,
        unchanged: false,
        records: server.records.map(r => structuredClone(r)),
        excludedSavedIdentities: [],
      },
    };
  }
  if (path === '/api/tabs/close') {
    if (options.body?.metadataRetryId) {
      if (server.retryResponse) return server.retryResponse(options.body);
      workspaceOrg.revision += 1;
      return { ok: true, data: { retried: true, kind: 'close_settlement', metadataRetryId: options.body.metadataRetryId, organization: { ...workspaceOrg } } };
    }
    if (server.closeResponse) return server.closeResponse(options.body);
    const ids = options.body.ids;
    server.closed = server.tabs.filter(tab => ids.includes(tab.id));
    server.tabs = server.tabs.filter(tab => !ids.includes(tab.id));
    workspaceOrg.revision += 1;
    return { ok: true, data: { closedIds: ids, tabs: server.tabs, organization: { ...workspaceOrg } } };
  }
  if (path === '/api/tabs/reopen') {
    if (server.reopenResponse) return server.reopenResponse(options.body);
    throw new Error('reopenResponse stub required');
  }
  throw new Error('unexpected ' + path);
}
const sessionOrganizationSync = createSessionOrganizationSync({
  api,
  storage: null,
  localOrganization: sessionOrganization,
  onChange: noop,
  onContextDrift: info => driftCalls.push(info),
});
const sectionOf = id => projections.at(-1)[id];
const sectionsSince = (start, id) => projections.slice(start).map(item => item[id]).filter(Boolean);
${sharedFunctions}
`, context);
  return code => vm.runInContext(`(async () => { ${code} })()`, context);
}

test('shared Close and Undo apply organizationRecord before refresh without flashing settled or writing legacy v1', async () => {
  await sharedFixture()(`
    const savedTarget = { kind: 'saved', path: '/s/a.jsonl', sessionId: 'sa' };
    server.saved = [{ id: 'sa', path: '/s/a.jsonl', title: 'Alpha' }];
    server.tabs = [{ id: 't1', createdAt: 'c1', title: 'Alpha', sessionId: 'sa', sessionFile: '/s/a.jsonl', organizationTarget: savedTarget, activity: { completionSerial: 0 } }];
    server.records = [{ ...savedTarget, revision: 1, place: 'top', pinOrder: 5 }];
    sessionOrganizationSync.applyOrganizationContext(workspaceOrg, { fetch: false });
    await sessionOrganizationSync.refresh({ full: true });
    await refreshSavedSessions();
    await refreshTabs();
    assert.equal(sectionOf('t1'), 'pinned');

    server.closeResponse = body => {
      assert.equal(body.reason, 'close');
      server.tabs = [];
      workspaceOrg.revision = 2;
      server.records = [{ ...savedTarget, revision: 2, place: 'settled', pinOrder: null }];
      return { ok: true, data: { closedIds: ['t1'], closedSessions: [{ id: 't1', sessionId: 'sa', sessionPath: '/s/a.jsonl' }], tabs: [], organization: { ...workspaceOrg } } };
    };
    server.reopenResponse = body => {
      assert.deepEqual(body, { id: 't1', boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1 });
      const reopened = { id: 't2', createdAt: 'c2', title: 'Alpha', sessionId: 'sa', sessionFile: '/s/a.jsonl', organizationTarget: savedTarget, activity: { completionSerial: 0 } };
      server.tabs = [reopened];
      workspaceOrg.revision = 3;
      const restoredRecord = { ...savedTarget, revision: 3, place: 'top', pinOrder: 5 };
      server.records = [restoredRecord];
      return { ok: true, data: { tab: reopened, tabs: [reopened], organization: { ...workspaceOrg }, organizationRecord: restoredRecord } };
    };

    await closeTerminalTabs(['t1'], { allowEmpty: true, allowQuickClose: true, fromSidebar: true });
    assert.equal(offered.length, 1);
    const before = projections.length;
    await offered[0].undo();
    renderTabs();
    assert.deepEqual(sectionsSince(before, 't2'), ['pinned', 'pinned'], 'reopened tab never flashes settled before refresh');
    assert.equal(legacyOrgRaw(), null, 'shared mode never mirrors to legacy v1 organization storage');
    assert.equal(legacyShelfRaw(), null, 'shared mode never mirrors to legacy v1 shelf storage');
  `);
});

test('shared Undo with null organizationRecord restores an unsaved blank tab to top before refresh', async () => {
  await sharedFixture()(`
    const transient1 = { kind: 'transient', token: 'tok-1', boot: 'b1', tabId: 't1', createdAt: 'c1', generation: 1 };
    const transient2 = { kind: 'transient', token: 'tok-2', boot: 'b1', tabId: 't2', createdAt: 'c2', generation: 1 };
    server.tabs = [{ id: 't1', createdAt: 'c1', title: 'Blank', organizationTarget: transient1, activity: { completionSerial: 0 } }];
    server.records = [];
    sessionOrganizationSync.applyOrganizationContext(workspaceOrg, { fetch: false });
    await sessionOrganizationSync.refresh({ full: true });
    await refreshTabs();
    assert.equal(sectionOf('t1'), 'top');

    server.reopenResponse = () => {
      const reopened = { id: 't2', createdAt: 'c2', title: 'Blank', organizationTarget: transient2, activity: { completionSerial: 0 } };
      server.tabs = [reopened];
      workspaceOrg.revision = 3;
      server.records = [];
      return { ok: true, data: { tab: reopened, tabs: [reopened], organization: { ...workspaceOrg }, organizationRecord: null } };
    };
    await closeTerminalTabs(['t1'], { allowEmpty: true, allowQuickClose: true });
    const before = projections.length;
    await offered[0].undo();
    assert.deepEqual(sectionsSince(before, 't2'), ['top']);
    assert.equal(legacyOrgRaw(), null);
  `);
});

test('shared Undo rejects before calling reopen when workspace activation changed since close', async () => {
  await sharedFixture()(`
    const savedTarget = { kind: 'saved', path: '/s/a.jsonl', sessionId: 'sa' };
    server.tabs = [{ id: 't1', createdAt: 'c1', title: 'Alpha', sessionId: 'sa', sessionFile: '/s/a.jsonl', organizationTarget: savedTarget, activity: { completionSerial: 0 } }];
    sessionOrganizationSync.applyOrganizationContext(workspaceOrg, { fetch: false });
    await sessionOrganizationSync.refresh({ full: true });
    await refreshTabs();
    await closeTerminalTabs(['t1'], { allowEmpty: true, allowQuickClose: true });
    // Simulate workspace switch before Undo fires.
    workspaceOrg = { ...workspaceOrg, workspaceId: 'ws-2', activationGeneration: 2, revision: 1 };
    sessionOrganizationSync.applyOrganizationContext(workspaceOrg, { fetch: false });
    const callsBefore = apiCalls.length;
    await assert.rejects(() => offered[0].undo(), /Active workspace changed/);
    assert.equal(apiCalls.length, callsBefore, 'stale Undo must never send POST /api/tabs/reopen');
  `);
});

test('shared Close partial metadata failure records retry handle and retries metadata-only without re-closing tabs', async () => {
  await sharedFixture()(`
    const savedTarget = { kind: 'saved', path: '/s/a.jsonl', sessionId: 'sa' };
    server.tabs = [{ id: 't1', createdAt: 'c1', title: 'Alpha', sessionId: 'sa', sessionFile: '/s/a.jsonl', organizationTarget: savedTarget, activity: { completionSerial: 0 } }];
    sessionOrganizationSync.applyOrganizationContext(workspaceOrg, { fetch: false });
    await sessionOrganizationSync.refresh({ full: true });
    await refreshTabs();

    server.closeResponse = () => {
      server.tabs = [];
      return {
        ok: true,
        data: {
          closedIds: ['t1'],
          closedSessions: [{ id: 't1', sessionId: 'sa', sessionPath: '/s/a.jsonl' }],
          tabs: [],
          organization: { ...workspaceOrg },
          organizationMetadataPartial: true,
          organizationMetadataError: {
            code: 'LOCK_TIMEOUT',
            message: 'Sidebar organization storage is busy; retry metadata update shortly.',
            retryable: true,
            retryId: 'meta_close_1',
          },
        },
      };
    };

    await closeTerminalTabs(['t1'], { label: 'Alpha', allowEmpty: true, allowQuickClose: true, fromSidebar: true });
    assert.deepEqual(tabs, [], 'confirmed closed tab is removed even on metadata failure');
    const pending = getPendingMetadataRetries();
    assert.equal(pending.length, 1);
    assert.equal(pending[0].retryId, 'meta_close_1');
    assert.equal(pending[0].endpoint, '/api/tabs/close');

    const result = await retrySidebarMetadata('meta_close_1');
    assert.equal(result.ok, true);
    const retryCall = apiCalls.filter(call => call.path === '/api/tabs/close').at(-1);
    assert.deepEqual(retryCall.body, { metadataRetryId: 'meta_close_1' }, 'metadata retry sends ONLY metadataRetryId and never resends tab ids');
    assert.equal(getPendingMetadataRetries().length, 0);
  `);
});

test('shared Close metadata retry retains handle on transient failures, clears on explicit terminal rejection, and rejects stale context without repeating close', async () => {
  await sharedFixture()(`
    const savedTarget = { kind: 'saved', path: '/s/a.jsonl', sessionId: 'sa' };
    server.tabs = [{ id: 't1', createdAt: 'c1', title: 'Alpha', sessionId: 'sa', sessionFile: '/s/a.jsonl', organizationTarget: savedTarget, activity: { completionSerial: 0 } }];
    sessionOrganizationSync.applyOrganizationContext(workspaceOrg, { fetch: false });
    await sessionOrganizationSync.refresh({ full: true });
    await refreshTabs();

    server.closeResponse = () => {
      server.tabs = [];
      return {
        ok: true,
        data: {
          closedIds: ['t1'],
          closedSessions: [{ id: 't1', sessionId: 'sa', sessionPath: '/s/a.jsonl' }],
          tabs: [],
          organization: { ...workspaceOrg },
          organizationMetadataPartial: true,
          organizationMetadataError: {
            code: 'LOCK_TIMEOUT',
            message: 'Sidebar organization storage is busy.',
            retryable: true,
            retryId: 'meta_close_net',
          },
        },
      };
    };

    await closeTerminalTabs(['t1'], { label: 'Alpha', allowEmpty: true, allowQuickClose: true, fromSidebar: true });
    assert.equal(getPendingMetadataRetries().length, 1);

    // Transient 409 WORKSPACE_SWITCH_IN_PROGRESS without structured organizationMetadataError retains handle and resets retrying.
    server.retryResponse = () => {
      throw Object.assign(new Error('A workspace switch is in progress. Retry shortly.'), {
        statusCode: 409,
        data: { ok: false, code: 'WORKSPACE_SWITCH_IN_PROGRESS', error: 'A workspace switch is in progress. Retry shortly.' },
      });
    };
    const rTransient = await retrySidebarMetadata('meta_close_net');
    assert.equal(rTransient.ok, false);
    assert.equal(getPendingMetadataRetries().length, 1);
    assert.equal(getPendingMetadataRetries()[0].retrying, false);

    // Structured non-retryable terminal rejection clears handle.
    server.retryResponse = () => {
      const err = new Error('Conversation organization changed since close; metadata retry rejected.');
      err.statusCode = 409;
      err.data = {
        ok: false,
        code: 'REVISION_CONFLICT',
        error: err.message,
        organizationMetadataPartial: true,
        organizationMetadataError: {
          code: 'REVISION_CONFLICT',
          message: err.message,
          retryable: false,
          retryId: null,
        },
      };
      throw err;
    };
    const rTerminal = await retrySidebarMetadata('meta_close_net');
    assert.equal(rTerminal.ok, false);
    assert.equal(getPendingMetadataRetries().length, 0, 'explicit non-retryable rejection clears handle');

    // Context change before retry rejects locally without calling POST /api/tabs/close.
    recordSidebarMetadataRetry({
      endpoint: '/api/tabs/close',
      kind: 'close_settlement',
      error: { code: 'LOCK_TIMEOUT', message: 'Busy', retryable: true, retryId: 'meta_close_stale' },
      label: 'Closed Alpha',
      contextKey: workspaceContextOwnershipKey(),
    });
    workspaceOrg = { ...workspaceOrg, workspaceId: 'ws-2', activationGeneration: 2, revision: 1 };
    const closeCallsBefore = apiCalls.filter(call => call.path === '/api/tabs/close').length;
    const rStale = await retrySidebarMetadata('meta_close_stale');
    assert.equal(rStale.ok, false);
    assert.equal(rStale.code, 'STALE_CONTEXT');
    assert.equal(apiCalls.filter(call => call.path === '/api/tabs/close').length, closeCallsBefore, 'stale close metadata retry never sends POST');
    assert.equal(getPendingMetadataRetries().length, 0);
  `);
});
