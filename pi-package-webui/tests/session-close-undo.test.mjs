import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import { closeActionTokens, closeConfirmationSnapshot, closeSnapshotConflict, closeWarningLines } from '../public/session-sidebar-actions.mjs';
import { SESSION_ORGANIZATION_STORAGE_KEY, createSessionOrganization, sameSessionPath } from '../public/session-organization.mjs';
import { createSessionShelfState } from '../public/session-shelf-state.mjs';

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
