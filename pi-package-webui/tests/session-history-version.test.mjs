import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';

// Runs the real app.js catalog-version code against stubbed browser state, so
// version skew between GET /api/tabs and GET /api/tabs/history is exercised in
// the wiring and not only in the comparison helper.
const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const functions = ['newerHistoryVersion', 'refreshSavedSessions', 'renderSavedSessions', 'refreshTabs'].map(name => {
  const start = source.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm'));
  assert.ok(start >= 0, name);
  return source.slice(start, source.indexOf('\n}', start) + 2);
}).join('\n');

function fixture() {
  const context = vm.createContext({ assert, setTimeout });
  vm.runInContext(`
let tabs = [], activeTabId = null, tabsRefreshSerial = 0, savedWorkspacesLoaded = true, savedWorkspacesError = '';
let historyBoot = null, historyRequest = 0, historyStatus = 'initial', savedSessions = [], savedCanDelete = null;
let historyVersion = null, savedHistoryVersion = null, previousLiveFiles = new Set(), draftConversations = { activeId: null };
const HISTORY_PAGE_SIZE = 50; let historyLimit = HISTORY_PAGE_SIZE;
const remoteTitleSupport = { rename: null, suggest: null }, deletedSessionPaths = new Set();
const server = { boot: 'b1', version: 0 }, historyReads = [], pendingHistory = [], events = [];
let holdHistory = false;
const noop = () => {};
const syncTabMetadata = noop, syncBlockedTabNotificationsFromTabs = noop, syncAgentDoneNotificationsFromTabs = noop;
const rememberServerStartCwd = noop, renderSessionSkillTags = noop, syncTabPolling = noop, prefetchInactiveTabCommandCatalogs = noop;
const reconcileSessionShelves = noop, pruneSessionOrganization = noop, setWorkspaceDashboardCollapsed = noop, setActiveTabId = noop;
const initialTabId = () => null, restoreStoredTabId = () => null, usesSessionShelves = () => true;
const activityIntercom = { prune: noop }, subagentTerminalViews = new Map();
const tabsSnapshotSignature = JSON.stringify, tabsRenderSnapshotSignature = JSON.stringify;
const tabSessionPath = tab => tab.path || null, sameSessionPath = (a, b) => a === b;
const addEvent = (message, level) => events.push([level, message]);
let renders = 0;
function renderTabs() { renders++; renderSavedSessions(null, false); }
function scheduleTabsRender() { renders++; renderSavedSessions(null, false); }
function historyResponse(snapshot) {
  return { data: { sessions: [], historyBoot: snapshot.boot, historyVersion: snapshot.version, canDelete: true } };
}
async function api(path) {
  if (path === '/api/tabs') return { data: { tabs, historyBoot: server.boot, historyVersion: server.version } };
  assert.equal(path, '/api/tabs/history');
  historyReads.push(server.version);
  const snapshot = { ...server };
  if (!holdHistory) return historyResponse(snapshot);
  return new Promise(resolve => pendingHistory.push(() => resolve(historyResponse(snapshot))));
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
${functions}
`, context);
  return context;
}

const run = (context, code) => vm.runInContext(code, context);

async function settleAll(context) {
  for (let i = 0; i < 20; i++) await run(context, 'settle()');
}

async function boot(context) {
  await run(context, 'refreshTabs()');
  await settleAll(context);
  assert.equal(run(context, 'historyStatus'), 'ready');
  assert.equal(run(context, 'historyVersion'), 0);
  assert.equal(run(context, 'savedHistoryVersion'), 0);
}

test('newerHistoryVersion orders numeric generations and treats missing values conservatively', () => {
  const { newerHistoryVersion } = fixture();
  assert.equal(newerHistoryVersion(2, 1), true);
  assert.equal(newerHistoryVersion(1, 2), false);
  assert.equal(newerHistoryVersion(1, 1), false);
  assert.equal(newerHistoryVersion(0, null), true);
  assert.equal(newerHistoryVersion(null, 3), false);
  assert.equal(newerHistoryVersion(undefined, null), false);
});

test('a history read newer than the last tab poll settles instead of re-fetching on every render', async () => {
  const context = fixture();
  await boot(context);
  // This client's rename bumps the server version; no tab poll has seen it yet.
  run(context, 'server.version = 1; historyReads.length = 0');
  await run(context, 'refreshSavedSessions()');
  await settleAll(context);
  for (let i = 0; i < 10; i++) run(context, 'renderSavedSessions(null, false)');
  await settleAll(context);
  assert.deepEqual([...run(context, 'historyReads')], [1]);
  assert.equal(run(context, 'historyVersion'), 1);
  assert.equal(run(context, 'savedHistoryVersion'), 1);

  // A poll answered before the rename must not move the version back and make
  // the loaded catalog look stale again.
  run(context, 'server.version = 0');
  await run(context, 'refreshTabs()');
  await settleAll(context);
  run(context, 'renderSavedSessions(null, false)');
  await settleAll(context);
  assert.equal(run(context, 'historyVersion'), 1);
  assert.deepEqual([...run(context, 'historyReads')], [1]);
});

test('a tab poll newer than loaded history reloads it once, including with zero tabs', async () => {
  const context = fixture();
  await boot(context);
  assert.equal(run(context, 'tabs.length'), 0);
  // Another browser renamed a saved conversation.
  run(context, 'server.version = 4; historyReads.length = 0');
  await run(context, 'refreshTabs()');
  await settleAll(context);
  assert.deepEqual([...run(context, 'historyReads')], [4]);
  assert.equal(run(context, 'savedHistoryVersion'), 4);
  // An unchanged poll does not reload again.
  await run(context, 'refreshTabs()');
  await settleAll(context);
  assert.deepEqual([...run(context, 'historyReads')], [4]);
});

test('a history read that lags the tab poll is followed by exactly one catch-up read', async () => {
  const context = fixture();
  await boot(context);
  run(context, 'holdHistory = true; historyReads.length = 0; server.version = 1');
  run(context, 'refreshSavedSessions()');
  // While that read is in flight another client changes history and a poll sees it.
  run(context, 'server.version = 2');
  await run(context, 'refreshTabs()');
  assert.equal(run(context, 'historyVersion'), 2);
  run(context, 'holdHistory = false; pendingHistory.shift()()');
  await settleAll(context);
  assert.equal(run(context, 'savedHistoryVersion'), 2);
  assert.equal(run(context, 'historyVersion'), 2);
  assert.deepEqual([...run(context, 'historyReads')], [1, 2]);
  for (let i = 0; i < 10; i++) run(context, 'renderSavedSessions(null, false)');
  await settleAll(context);
  assert.deepEqual([...run(context, 'historyReads')], [1, 2]);
});

test('a failed history read is not retried by renders; the next good read restores sync', async () => {
  const context = fixture();
  await boot(context);
  run(context, `server.version = 3; historyReads.length = 0;
    globalThis.realApi = api;
    api = async path => { if (path === '/api/tabs/history') { historyReads.push('fail'); throw new Error('offline'); } return realApi(path); };`);
  await run(context, 'refreshTabs()');
  await settleAll(context);
  assert.equal(run(context, 'historyStatus'), 'failed');
  for (let i = 0; i < 10; i++) run(context, 'renderSavedSessions(null, false)');
  await settleAll(context);
  assert.deepEqual([...run(context, 'historyReads')], ['fail']);
  run(context, 'api = realApi');
  await run(context, 'refreshSavedSessions()');
  await settleAll(context);
  assert.equal(run(context, 'historyStatus'), 'ready');
  assert.equal(run(context, 'savedHistoryVersion'), 3);
  assert.equal(run(context, 'historyVersion'), 3);
});

test('a server restart resets the version even though the new count is lower', async () => {
  const context = fixture();
  await boot(context);
  run(context, 'server.version = 7');
  await run(context, 'refreshTabs()');
  await settleAll(context);
  assert.equal(run(context, 'savedHistoryVersion'), 7);

  run(context, "server.boot = 'b2'; server.version = 0; historyReads.length = 0");
  await run(context, 'refreshTabs()');
  await settleAll(context);
  assert.equal(run(context, 'historyBoot'), 'b2');
  assert.equal(run(context, 'historyVersion'), 0);
  assert.equal(run(context, 'savedHistoryVersion'), 0);
  assert.deepEqual([...run(context, 'historyReads')], [0]);
  // The new boot's first change is seen by clients again.
  run(context, 'server.version = 1');
  await run(context, 'refreshTabs()');
  await settleAll(context);
  assert.equal(run(context, 'savedHistoryVersion'), 1);
  assert.deepEqual([...run(context, 'historyReads')], [0, 1]);
});
