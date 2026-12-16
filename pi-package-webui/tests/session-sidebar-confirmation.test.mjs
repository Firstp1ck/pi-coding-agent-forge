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
  'refreshTabsForClose', 'closeTerminalTabs', 'requestTitleSuggestion', 'settleSurvivingConversation',
].map(extract).join('\n');

function fixture() {
  const context = vm.createContext({ assert, AbortController, setTimeout, clearTimeout, ...actions });
  vm.runInContext(`
    let tabs = [], savedSessions = [], historyBoot = 'b1', historyStatus = 'ready', savedCanDelete = true;
    let historyRequest = 0, activeTabId = null, agentBackend = 'pi', embeddedSplitMode = false, sidebarProjection = { pinned: [] };
    let closeUndo = null, activeUndoAction = null;
    const remoteTitleSupport = { rename: null, suggest: null };
    const deletedSessionPaths = new Set(), closingTerminalTabIds = new Set();
    const calls = [], events = [], confirms = [];
    const hooks = { refreshTabs: null, refreshHistory: null, confirm: null, apiError: null, closeData: null };
    let confirmResult = true;
    const noop = () => {};
    const state = tab => tab.state || 'idle';
    async function refreshTabs() { hooks.refreshTabs?.(); }
    async function refreshSavedSessions() { if (hooks.refreshHistory) return hooks.refreshHistory() !== false; return true; }
    async function appConfirm(options) { confirms.push(options); hooks.confirm?.(); return confirmResult; }
    async function confirmCloseTerminalTabs(targets) { confirms.push({ close: targets.map(tab => tab.id) }); hooks.confirm?.(); return confirmResult; }
    const settled = [], reconnects = [], closingDuringRequest = [];
    let eventStreamsClosed = 0;
    async function api(path, options = {}) {
      calls.push({ path, body: JSON.parse(JSON.stringify(options.body)) });
      closingDuringRequest.push([...closingTerminalTabIds]);
      if (hooks.apiError) throw hooks.apiError;
      if (path === '/api/tabs/close' && hooks.closeData) return { data: hooks.closeData(options.body) };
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
    const sessionOrganization = { remove: () => ({ ok: true }), entry: () => null, settle: (ref, options) => { settled.push({ ref, options }); return { ok: true }; }, batch: fn => fn() };
    const reportSessionShelfResult = noop, dismissUndoToast = noop, renderTabs = noop, focusSidebarAfterRemoval = noop;
    const sessionRefForSaved = session => ({ sessionId: session.id, path: session.path });
    const sessionRefForTab = tab => ({ sessionId: tab.sessionId, path: tab.sessionFile, tabId: tab.id });
    const visibleSidebarKeys = () => [], addEvent = (message, level) => events.push([level, message]);
    function applyClosedTabs(next) { tabs = next; }
    async function activateFallbackAfterClose() { return true; }
    const sidebarBoot = () => 'b1', sessionActivityAt = () => null, usesSessionShelves = () => false;
    const offerUndo = noop, closeVisibilityNote = () => '', activeTabContext = () => ({ tabId: activeTabId });
    const connectEvents = context => reconnects.push(context);
    const sessionEvents = { close: () => { eventStreamsClosed += 1; } };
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

test('temporary sessions offer local draft titles without unsupported server actions', async () => {
  await fixture()(`
    historyBoot = null;
    tabs = [live()];
    const target = sidebarTargetFor(sidebarItem('tab:t1'));
    assert.equal(target.canRename, false);
    assert.equal(target.canSuggest, false);
    assert.equal(target.canDelete, false);
    const draft = sidebarTargetFor({ row: { kind: 'draft', draft: { id: 'd1', title: 'Draft', text: 'hello' } } });
    assert.equal(draft.canRename, true);
    assert.equal(draft.canSuggest, false);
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

test('a live delete marks the terminal as closing during the request and always releases it', async () => {
  await fixture()(`
    savedSessions = [saved()];
    tabs = [live()];
    activeTabId = 't1';
    await deleteSidebarSession('tab:t1');
    assert.deepEqual(closingDuringRequest, [['t1']], 'the expected shutdown must not look like a lost connection');
    assert.equal(eventStreamsClosed, 1, 'the active stream closes before the server stops the terminal');
    assert.equal(closingTerminalTabIds.size, 0);
  `);
  await fixture()(`
    savedSessions = [saved()];
    tabs = [live()];
    activeTabId = 't1';
    hooks.apiError = Object.assign(new Error('Busy'), { statusCode: 409, data: {} });
    await deleteSidebarSession('tab:t1');
    assert.deepEqual(closingDuringRequest, [['t1']]);
    assert.equal(closingTerminalTabIds.size, 0, 'a refusal releases the marker');
    assert.deepEqual(reconnects, [{ tabId: 't1' }], 'a refused delete reconnects the surviving terminal');
    assert.equal(settled.length, 0, 'nothing closed, so nothing is settled');
  `);
  await fixture()(`
    savedSessions = [saved()];
    tabs = [live()];
    hooks.refreshTabs = () => { if (calls.length) throw new Error('offline'); };
    hooks.apiError = new Error('network');
    await deleteSidebarSession('tab:t1');
    assert.equal(closingTerminalTabIds.size, 0, 'a failed reconciliation still releases the marker');
  `);
});

test('a saved-only delete never marks a terminal as closing', async () => {
  await fixture()(`
    savedSessions = [saved()];
    tabs = [live({ id: 't9', sessionId: 'sz', sessionFile: '/s/z.jsonl' })];
    activeTabId = 't9';
    await deleteSidebarSession('saved:/s/a.jsonl');
    assert.deepEqual(closingDuringRequest, [[]]);
    assert.equal(eventStreamsClosed, 0, 'an unrelated active stream stays connected');
  `);
});

test('stop then failed deletion settles the surviving conversation once and only refreshes', async () => {
  await fixture()(`
    savedSessions = [saved()];
    tabs = [live({ state: 'working' })];
    activeTabId = 't1';
    let refreshes = 0;
    hooks.refreshHistory = () => { refreshes += 1; return true; };
    hooks.apiError = Object.assign(new Error('Trash failed'), { statusCode: 500, data: { data: { closedIds: ['t1'], tabs: [], closedSessions: [{ id: 't1', sessionPath: '/s/a.jsonl' }] } } });
    await deleteSidebarSession('tab:t1');
    assert.equal(calls.length, 1, 'the delete request is never retried');
    assert.deepEqual(tabs, [], 'the stopped terminal is removed');
    assert.equal(settled.length, 1, 'the surviving conversation is settled like a close');
    assert.deepEqual(settled[0].ref, { sessionId: 'sa', path: '/s/a.jsonl', tabId: 't1' });
    assert.notEqual(settled[0].options.keepPin, true, 'settling after close clears the pin');
    assert.equal(deletedSessionPaths.size, 0, 'the surviving file is not hidden as deleted');
    assert.match(events.at(-1)[1], /stopped and closed, but the conversation was not deleted: Trash failed\. It remains in Settled/);
    assert.ok(refreshes >= 3, 'tabs and history are read again after the failure');
    assert.equal(closingTerminalTabIds.size, 0);
  `);
});

test('close refreshes stale activity tokens before deciding, so new work asks first and sends its fresh token', async () => {
  await fixture()(`
    // The event stream already showed work, but the catalog still held the idle token.
    tabs = [live()];
    activeTabId = 't1';
    hooks.refreshTabs = () => { tabs = [live({ state: 'working', actionToken: 'tok-2' })]; };
    await closeTerminalTabs(['t1'], { allowEmpty: true, allowQuickClose: true });
    assert.deepEqual(confirms, [{ close: ['t1'] }], 'fresh work replaces the quick close with a warning');
    assert.deepEqual(calls[0].body, { ids: ['t1'], allowEmpty: true, actionTokens: { t1: 'tok-2' } });
  `);
  await fixture()(`
    tabs = [live()];
    hooks.refreshTabs = () => { tabs = [live({ actionToken: 'tok-2' })]; };
    await closeTerminalTabs(['t1'], { allowEmpty: true, allowQuickClose: true });
    assert.equal(confirms.length, 0, 'an idle tab still closes at once');
    assert.deepEqual(calls[0].body.actionTokens, { t1: 'tok-2' });
  `);
  await fixture()(`
    tabs = [live({ state: 'working' })];
    let refreshed = 0;
    hooks.refreshTabs = () => { refreshed += 1; };
    hooks.confirm = () => { tabs = [live({ state: 'working', actionToken: 'tok-3' })]; };
    await closeTerminalTabs(['t1'], { allowEmpty: true, allowQuickClose: true });
    assert.equal(refreshed, 1, 'the refresh happens once, before the dialog');
    assert.equal(calls.length, 0, 'a token that changes after consent is never adopted');
    assert.match(events.at(-1)[1], /changed while you were confirming/);
  `);
});

test('the pre-close refresh never follows a tab ID to a different conversation or adds members', async () => {
  for (const change of ['live({ createdAt: 11 })', "live({ sessionId: 'other' })"]) {
    await fixture()(`
      tabs = [live({ state: 'working' })];
      hooks.refreshTabs = () => { tabs = [${change}]; };
      await closeTerminalTabs(['t1'], { allowEmpty: true, allowQuickClose: true });
      assert.equal(confirms.length, 0, ${JSON.stringify(change)});
      assert.equal(calls.length, 0);
      assert.match(events.at(-1)[1], /changed before it could be closed/);
    `);
  }
  await fixture()(`
    tabs = [live({ sessionId: '', sessionFile: '' })];
    hooks.refreshTabs = () => { tabs = [live()]; };
    await closeTerminalTabs(['t1'], { allowEmpty: true, allowQuickClose: true });
    assert.deepEqual(calls[0].body.ids, ['t1'], 'a blank terminal that learned its first conversation ID is the same target');
  `);
  await fixture()(`
    const second = live({ id: 't2', sessionId: 'sb', sessionFile: '/s/b.jsonl', actionToken: 'tok-b' });
    tabs = [live(), second];
    hooks.refreshTabs = () => { tabs = [live(), live({ id: 't3', sessionId: 'sc', sessionFile: '/s/c.jsonl', actionToken: 'tok-c' })]; };
    await closeTerminalTabs(['t1', 't2'], { label: 'group' });
    assert.deepEqual(confirms, [{ close: ['t1'] }], 'a member closed meanwhile drops out and a new tab never joins');
    assert.deepEqual(calls[0].body, { ids: ['t1'], allowEmpty: false, actionTokens: { t1: 'tok-1' } });
  `);
});

test('a partial group close reconnects the surviving active terminal', async () => {
  await fixture()(`
    const second = live({ id: 't2', sessionId: 'sb', sessionFile: '/s/b.jsonl', actionToken: 'tok-b' });
    tabs = [live(), second];
    activeTabId = 't1';
    hooks.apiError = Object.assign(new Error('t1 refused'), { statusCode: 409, data: { data: { closedIds: ['t2'], tabs: [live()] } } });
    await closeTerminalTabs(['t1', 't2'], { label: 'group' });
    assert.equal(eventStreamsClosed, 1, 'the active stream closes before the request');
    assert.deepEqual(tabs.map(tab => tab.id), ['t1']);
    assert.deepEqual(reconnects, [{ tabId: 't1' }], 'the surviving active terminal gets its stream back');
    assert.ok(events.some(([level, message]) => level === 'error' && /t1 refused/.test(message)), 'the partial failure is reported');
  `);
  await fixture()(`
    tabs = [live()];
    activeTabId = 't1';
    await closeTerminalTabs(['t1'], { allowEmpty: true, allowQuickClose: true });
    assert.deepEqual(reconnects, [], 'a completed close does not reconnect the closed terminal');
  `);
});

test('an explicit null session path in the close result is never reported as saved', async () => {
  await fixture()(`
    tabs = [live({ sessionFile: '/s/reserved.jsonl' })];
    hooks.closeData = () => ({ closedIds: ['t1'], tabs: [], closedSessions: [{ id: 't1', sessionPath: null }] });
    await closeTerminalTabs(['t1'], { allowEmpty: true, allowQuickClose: true });
    assert.equal(settled.length, 1);
    assert.equal('path' in settled[0].ref, false, 'the reserved file is not a saved conversation');
    assert.equal(settled[0].ref.sessionId, 'sa', 'the conversation keeps its own organization');
    assert.equal(closeUndo.path, null, 'Undo is not tied to the reserved file');
  `);
  await fixture()(`
    tabs = [live()];
    hooks.closeData = () => ({ closedIds: ['t1'], tabs: [] });
    await closeTerminalTabs(['t1'], { allowEmpty: true, allowQuickClose: true });
    assert.equal(settled[0].ref.path, '/s/a.jsonl', 'without a verdict the known saved path is kept');
  `);
});
