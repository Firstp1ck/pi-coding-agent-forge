import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import * as actions from '../public/session-sidebar-actions.mjs';

// Runs the real app.js delete, close and permission code against stubbed
// browser state, so a regression in the wiring (not only in the pure helpers)
// fails here.
const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
function extract(name) {
  const fn = source.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm'));
  if (fn >= 0) return source.slice(fn, source.indexOf('\n}', fn) + 2);
  const constant = source.search(new RegExp(`^const ${name} = `, 'm'));
  assert.ok(constant >= 0, name);
  return source.slice(constant, source.indexOf('\n};', constant) + 3);
}
const functions = [
  'tabSessionPath', 'savedSessionForPath', 'savedSessionForTab', 'savedSessionDeletable', 'liveOwnersOfSession',
  'noteTitleRouteRefusal', 'sidebarTargetFor', 'deleteFailureClosures', 'DELETE_CONFLICT_MESSAGES', 'refreshDeleteState',
  'currentDeleteState', 'deleteSidebarSession', 'forgetDeletedSession', 'closeTargetForTab', 'tabHasCloseWarning',
  'closeTerminalTabs', 'requestTitleSuggestion',
].map(extract).join('\n');

function fixture() {
  const context = vm.createContext({ assert, ...actions });
  vm.runInContext(`
    let tabs = [], savedSessions = [], historyBoot = 'b1', historyStatus = 'ready', savedCanDelete = true;
    let historyRequest = 0, activeTabId = null, agentBackend = 'pi', embeddedSplitMode = false, sidebarProjection = { pinned: [] };
    let closeUndo = null, activeUndoAction = null;
    const remoteTitleSupport = { rename: null, suggest: null };
    const deletedSessionPaths = new Set(), closingTerminalTabIds = new Set();
    const calls = [], events = [], confirms = [];
    const hooks = { refreshTabs: null, refreshHistory: null, confirm: null, apiError: null };
    let confirmResult = true;
    const noop = () => {};
    const state = tab => tab.state || 'idle';
    async function refreshTabs() { hooks.refreshTabs?.(); }
    async function refreshSavedSessions() { if (hooks.refreshHistory) return hooks.refreshHistory() !== false; return true; }
    async function appConfirm(options) { confirms.push(options); hooks.confirm?.(); return confirmResult; }
    async function confirmCloseTerminalTabs(targets) { confirms.push({ close: targets.map(tab => tab.id) }); hooks.confirm?.(); return confirmResult; }
    async function api(path, options = {}) {
      calls.push({ path, body: JSON.parse(JSON.stringify(options.body)) });
      if (hooks.apiError) throw hooks.apiError;
      const closed = path === '/api/tabs/close' ? options.body.ids : options.body.tabId ? [options.body.tabId] : [];
      return { data: { method: 'trash', sessionPath: options.body.sessionPath, closedIds: closed, tabs: tabs.filter(tab => !closed.includes(tab.id)) } };
    }
    const sameSessionPath = (a, b) => Boolean(a) && a === b;
    const sessionShelfRecord = tab => ({ id: tab.id, state: state(tab), completionSerial: 0 });
    function sidebarItem(key) {
      if (key.startsWith('tab:')) {
        const tab = tabs.find(item => item.id === key.slice(4));
        return tab ? { row: { kind: 'live', tab, state: state(tab), ref: {} }, section: 'top' } : null;
      }
      const session = savedSessions.find(item => 'saved:' + item.path === key);
      return session ? { row: { kind: 'saved', session, ref: {} }, section: 'settled' } : null;
    }
    const tabIndicator = tab => ({ state: tab.state === 'input' ? 'blocked' : tab.state || 'idle' });
    const activityForTab = tab => ({ isWorking: tab.state === 'working' });
    const tabPendingBlockerCount = tab => tab.state === 'input' ? 1 : 0;
    const tabAppRunnerRunningRun = tab => tab.runner || null, workflowRunningCountForTab = () => 0;
    const threadDisplayTitle = title => title || '', normalizeDisplayPath = path => path, hasAvailableCommand = () => false;
    const elements = { promptInput: { value: '' } }, composerStore = { getDraft: () => '' };
    const draftConversations = { activeId: null }, draftDisplayTitle = draft => draft.title;
    const sessionOrganization = { remove: () => ({ ok: true }), entry: () => null, settle: noop, batch: fn => fn() };
    const reportSessionShelfResult = noop, dismissUndoToast = noop, renderTabs = noop, focusSidebarAfterRemoval = noop;
    const sessionRefForSaved = session => ({ sessionId: session.id, path: session.path });
    const sessionRefForTab = tab => ({ sessionId: tab.sessionId, path: tab.sessionFile, tabId: tab.id });
    const visibleSidebarKeys = () => [], addEvent = (message, level) => events.push([level, message]);
    function applyClosedTabs(next) { tabs = next; }
    async function activateFallbackAfterClose() { return true; }
    const sidebarBoot = () => 'b1', sessionActivityAt = () => null, usesSessionShelves = () => false;
    const offerUndo = noop, closeVisibilityNote = () => '', connectEvents = noop, activeTabContext = noop;
    const sessionEvents = { close: noop };
    const saved = (extra = {}) => ({ path: '/s/a.jsonl', id: 'sa', cwd: '/w', title: 'Alpha', revision: 'r1', ...extra });
    const live = (extra = {}) => ({ id: 't1', createdAt: 10, sessionId: 'sa', sessionFile: '/s/a.jsonl', title: 'Alpha', actionToken: 'tok-1', state: 'idle', ...extra });
    ${functions}
  `, context);
  return code => vm.runInContext(`(async () => { ${code} })()`, context);
}

test('delete is offered only with explicit catalog permission, entry permission and a revision', async () => {
  await fixture()(`
    savedSessions = [saved()];
    const savedTarget = () => sidebarTargetFor(sidebarItem('saved:/s/a.jsonl'));
    assert.equal(savedTarget().canDelete, true);
    savedCanDelete = null;
    assert.equal(savedTarget().canDelete, false, 'unknown catalog permission is no');
    savedCanDelete = false;
    savedSessions = [saved({ canDelete: true })];
    assert.equal(savedTarget().canDelete, false, 'an entry cannot override a refused catalog');
    savedCanDelete = true;
    savedSessions = [saved({ canDelete: false })];
    assert.equal(savedTarget().canDelete, false, 'a per-entry restriction is honoured');
    savedSessions = [saved({ revision: undefined })];
    assert.equal(savedTarget().canDelete, false, 'nothing to confirm against');
    savedSessions = [saved()];
    historyStatus = 'loading';
    assert.equal(savedTarget().canDelete, false, 'a loading catalog is not permission');
  `);
});

test('a live tab never infers delete permission from its own presence', async () => {
  await fixture()(`
    tabs = [live({ hasSavedSession: true })];
    const liveTarget = () => sidebarTargetFor(sidebarItem('tab:t1'));
    historyStatus = 'loading';
    assert.equal(liveTarget().canDelete, false, 'no guess while history loads');
    historyStatus = 'ready';
    assert.equal(liveTarget().canDelete, false, 'no saved entry, no delete');
    savedSessions = [saved()];
    assert.equal(liveTarget().canDelete, true);
    tabs = [live({ actionToken: '' })];
    assert.equal(liveTarget().canDelete, false, 'a live delete needs an activity token');
    tabs = [live({ sessionId: '', sessionFile: '' })];
    assert.equal(liveTarget().canDelete, false, 'a blank terminal owns no saved conversation');
  `);
});

test('a saved delete sends the confirmed revision and no live identifiers', async () => {
  await fixture()(`
    savedSessions = [saved()];
    await deleteSidebarSession('saved:/s/a.jsonl');
    assert.equal(confirms.length, 1);
    assert.deepEqual(calls.map(call => call.path), ['/api/tabs/history/delete']);
    assert.deepEqual(calls[0].body, { confirmed: true, sessionPath: '/s/a.jsonl', sessionId: 'sa', revision: 'r1' });
  `);
});

test('a live delete sends the token the dialog described', async () => {
  await fixture()(`
    savedSessions = [saved()];
    tabs = [live({ state: 'working' })];
    await deleteSidebarSession('tab:t1');
    assert.equal(confirms[0].confirmLabel, 'Stop and delete');
    assert.deepEqual(calls[0].body, { confirmed: true, sessionPath: '/s/a.jsonl', sessionId: 'sa', revision: 'r1', tabId: 't1', actionToken: 'tok-1' });
  `);
});

test('a changed activity token while the dialog is open aborts without a request', async () => {
  await fixture()(`
    savedSessions = [saved()];
    tabs = [live()];
    hooks.confirm = () => { tabs = [live({ actionToken: 'tok-2' })]; };
    await deleteSidebarSession('tab:t1');
    assert.equal(calls.length, 0, 'the new token must not be sent for the old confirmation');
    assert.match(events.at(-1)[1], /activity changed/);
  `);
});

test('new work in the same token aborts because the warning described idle work', async () => {
  await fixture()(`
    savedSessions = [saved()];
    tabs = [live()];
    hooks.confirm = () => { tabs[0].state = 'working'; };
    await deleteSidebarSession('tab:t1');
    assert.equal(calls.length, 0);
  `);
});

test('a stale saved row that is now live is not promoted to a live delete', async () => {
  await fixture()(`
    savedSessions = [saved()];
    hooks.refreshTabs = () => { tabs = [live()]; };
    await deleteSidebarSession('saved:/s/a.jsonl');
    assert.equal(confirms.length, 0, 'no dialog describing a different target');
    assert.equal(calls.length, 0);
    assert.match(events.at(-1)[1], /now open in a terminal/);
  `);
});

test('a saved row opened while the dialog is open aborts instead of becoming live', async () => {
  await fixture()(`
    savedSessions = [saved()];
    hooks.confirm = () => { hooks.refreshTabs = () => { tabs = [live()]; }; };
    await deleteSidebarSession('saved:/s/a.jsonl');
    assert.equal(confirms.length, 1);
    assert.equal(calls.length, 0);
    assert.match(events.at(-1)[1], /opened in a terminal/);
  `);
});

test('a replaced tab, second owner or new revision after confirmation aborts', async () => {
  for (const [change, pattern] of [
    ["tabs = [live({ createdAt: 11 })]", /changed or closed/],
    ["tabs = [live(), live({ id: 't2' })]", /more than one terminal/],
    ["savedSessions = [saved({ revision: 'r2' })]", /saved again/],
    ["savedSessions = []", /removed/],
  ]) {
    await fixture()(`
      savedSessions = [saved()];
      tabs = [live()];
      hooks.confirm = () => { ${change}; };
      await deleteSidebarSession('tab:t1');
      assert.equal(calls.length, 0, ${JSON.stringify(change)});
      assert.match(events.at(-1)[1], ${pattern});
    `);
  }
});

test('a failed refresh after confirmation fails closed', async () => {
  await fixture()(`
    savedSessions = [saved()];
    hooks.confirm = () => { hooks.refreshHistory = () => false; };
    await deleteSidebarSession('saved:/s/a.jsonl');
    assert.equal(calls.length, 0);
    assert.match(events.at(-1)[1], /Nothing was deleted/);
  `);
});

test('a refused catalog never reaches the dialog', async () => {
  await fixture()(`
    savedSessions = [saved()];
    savedCanDelete = false;
    await deleteSidebarSession('saved:/s/a.jsonl');
    assert.equal(confirms.length, 0);
    assert.equal(calls.length, 0);
  `);
});

test('close sends only the confirmed tokens and aborts when activity changes during the dialog', async () => {
  await fixture()(`
    tabs = [live({ state: 'working' }), live({ id: 't2', sessionId: 'sb', sessionFile: '/s/b.jsonl', actionToken: 'tok-b' })];
    hooks.confirm = () => { tabs[0] = { ...tabs[0], actionToken: 'tok-new' }; };
    await closeTerminalTabs(['t1', 't2'], { label: 'group' });
    assert.equal(calls.length, 0, 'a newer token must not stand in for the confirmed one');
    assert.match(events.at(-1)[1], /changed while you were confirming/);
  `);
  await fixture()(`
    tabs = [live(), live({ id: 't2', sessionId: 'sb', sessionFile: '/s/b.jsonl', actionToken: 'tok-b' })];
    hooks.confirm = () => { tabs[1] = { ...tabs[1], state: 'working' }; };
    await closeTerminalTabs(['t1', 't2'], { label: 'group' });
    assert.equal(calls.length, 0, 'new work after an idle warning aborts the group close');
  `);
  await fixture()(`
    tabs = [live({ state: 'working' }), live({ id: 't2', sessionId: 'sb', sessionFile: '/s/b.jsonl', actionToken: 'tok-b' })];
    await closeTerminalTabs(['t1', 't2'], { label: 'group' });
    assert.deepEqual(calls[0].body, { ids: ['t1', 't2'], allowEmpty: false, actionTokens: { t1: 'tok-1', t2: 'tok-b' } });
  `);
});

test('a quick close of an idle tab sends the token it checked', async () => {
  await fixture()(`
    tabs = [live()];
    await closeTerminalTabs(['t1'], { allowEmpty: true, allowQuickClose: true });
    assert.equal(confirms.length, 0);
    assert.deepEqual(calls[0].body, { ids: ['t1'], allowEmpty: true, actionTokens: { t1: 'tok-1' } });
  `);
});

test('a local-only refusal hides remote rename and suggestions but keeps draft rename', async () => {
  await fixture()(`
    savedSessions = [saved()];
    tabs = [live()];
    const forbidden = Object.assign(new Error('Local access only'), { statusCode: 403 });
    hooks.apiError = forbidden;
    await assert.rejects(requestTitleSuggestion({ tabId: 't1' }), /Local access only/);
    assert.equal(sidebarTargetFor(sidebarItem('tab:t1')).canSuggest, false);
    assert.equal(sidebarTargetFor(sidebarItem('saved:/s/a.jsonl')).canSuggest, false);
    assert.equal(sidebarTargetFor(sidebarItem('tab:t1')).canRename, true, 'a suggestion refusal says nothing about rename');
    noteTitleRouteRefusal(forbidden, 'rename');
    assert.equal(sidebarTargetFor(sidebarItem('saved:/s/a.jsonl')).canRename, false);
    const draft = sidebarTargetFor({ row: { kind: 'draft', draft: { id: 'd1', title: 'Draft', text: 'hello' } } });
    assert.equal(draft.canRename, true);
    assert.equal(draft.canSuggest, false);
    noteTitleRouteRefusal(Object.assign(new Error('busy'), { statusCode: 409 }), 'rename');
  `);
});
