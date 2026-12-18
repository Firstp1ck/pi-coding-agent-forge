import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';

// Runs the real app.js catalog-version code against stubbed browser state, so
// version skew between GET /api/tabs and GET /api/tabs/history is exercised in
// the wiring and not only in the comparison helper.
const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const required = ['newerHistoryVersion', 'refreshSavedSessions', 'renderSavedSessions', 'refreshTabs', 'closeVisibilityNote', 'handleSessionHistoryChanged', 'handleSessionHistoryStreamGreeting'];
// Helpers that refreshSavedSessions may delegate to; absent in older versions.
const optional = ['loadSavedSessions', 'latestHistoryRead'];
const functions = [...required, ...optional].map(name => {
  const start = source.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm'));
  if (start < 0 && optional.includes(name)) return '';
  assert.ok(start >= 0, name);
  return source.slice(start, source.indexOf('\n}', start) + 2);
}).join('\n');

function fixture({ shared = false } = {}) {
  const context = vm.createContext({ assert, setTimeout });
  vm.runInContext(`
let tabs = [], activeTabId = null, tabsRefreshSerial = 0, tabsAuthoritativeApplyCount = 0;
let savedWorkspacesLoaded = true, savedWorkspacesError = '', startupViewReady = false;
let historyBoot = null, historyRequest = 0, historyStatus = 'initial', savedSessions = [], savedCanDelete = null;
let historyVersion = null, savedHistoryVersion = null, previousLiveFiles = new Set();
const draftConversations = { activeId: null, ensureBlank() { this.activeId = 'draft-1'; } };
let pendingHistoryRead = null;
// Explicit legacy/shared boundary controls for the extracted VM fixture.
let workspaceOrganizationContext = null;
let automaticWorkspaceDraft = null;
let activeWorkspaceSwitchState = null;
let serverBootIdentity = '';
let serverRestartInProgress = false;
let observedExternalBootDuringStartup = false;
let activeStartupTabsRequest = null;
const retiredServerBootIdentities = new Set();
const orgAdoptions = [];
let nextOrgAdoptionAccepted = true;
const isWorkspaceOrganizationSupported = () => ${shared ? 'Boolean(workspaceOrganizationContext)' : 'false'};
const isSidebarOrganizationShared = () => isWorkspaceOrganizationSupported();
const adoptWorkspaceOrganizationContext = (org, opts) => {
  orgAdoptions.push({ org, opts });
  if (!nextOrgAdoptionAccepted) return { accepted: false, transition: 'rejected', previousContext: workspaceOrganizationContext, currentContext: workspaceOrganizationContext };
  const previousContext = workspaceOrganizationContext;
  workspaceOrganizationContext = org ? { ...org } : null;
  return { accepted: true, transition: previousContext ? 'same' : 'initial', previousContext, currentContext: workspaceOrganizationContext };
};
const reconcileLiveTabIdentityPromotions = () => {};
const restoreScopedComposerDraftsForTabs = () => {};
const handleSavedSessionsCatalogLoaded = () => {};
const noteServerBootIdentity = (boot) => { if (boot && !retiredServerBootIdentities.has(boot)) serverBootIdentity = boot; return false; };
const visibleSavedSessions = () => savedSessions;
const HISTORY_PAGE_SIZE = 50; let historyLimit = HISTORY_PAGE_SIZE;
const remoteTitleSupport = { rename: null, suggest: null }, deletedSessionPaths = new Set();
const server = { boot: 'b1', version: 0, organization: null }, historyReads = [], pendingHistory = [], events = [];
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
  const sessions = snapshot.sessions || [];
  return { data: { sessions, historyBoot: snapshot.boot, historyVersion: snapshot.version, canDelete: true } };
}
async function api(path) {
  if (path === '/api/tabs') {
    return {
      data: {
        tabs,
        historyBoot: server.boot,
        historyVersion: server.version,
        ...(server.organization ? { organization: { ...server.organization } } : {}),
      },
    };
  }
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

test('closing a thread reads history once, and the close sees the loaded catalog instead of a failure', async () => {
  const context = fixture();
  run(context, "tabs = [{ id: 'a', path: '/s/a.jsonl' }]");
  await boot(context);
  assert.deepEqual([...run(context, 'previousLiveFiles')], ['/s/a.jsonl']);
  // The close removes the tab, starts its forced read, then the tab list redraws
  // while that read is still in flight.
  run(context, "holdHistory = true; historyReads.length = 0; server.sessions = [{ path: '/s/a.jsonl' }]; tabs = []");
  run(context, 'globalThis.closeRefresh = refreshSavedSessions({ force: true })');
  run(context, 'renderTabs()');
  assert.deepEqual([...run(context, 'historyReads')], [0]);
  run(context, 'holdHistory = false; while (pendingHistory.length) pendingHistory.shift()()');
  assert.equal(await run(context, 'closeRefresh'), true);
  assert.equal(run(context, 'historyStatus'), 'ready');
  assert.equal(run(context, "closeVisibilityNote({ path: '/s/a.jsonl' })"), ' It is in Settled.');
  await settleAll(context);
  assert.deepEqual([...run(context, 'historyReads')], [0]);
});

test('a superseded history read resolves with the newer read, and only that read applies', async () => {
  const context = fixture();
  await boot(context);
  run(context, "holdHistory = true; historyReads.length = 0; server.version = 1; server.sessions = [{ path: '/old' }]");
  run(context, 'globalThis.first = refreshSavedSessions({ force: true })');
  run(context, "server.version = 2; server.sessions = [{ path: '/new' }]");
  run(context, 'globalThis.second = refreshSavedSessions({ force: true })');
  // The newer read answers first; the older answer must not replace it.
  run(context, 'pendingHistory.pop()()');
  assert.equal(await run(context, 'second'), true);
  run(context, 'pendingHistory.pop()()');
  assert.equal(await run(context, 'first'), true);
  assert.equal(run(context, 'savedHistoryVersion'), 2);
  assert.deepEqual([...run(context, 'savedSessions.map(item => item.path)')], ['/new']);
  assert.deepEqual([...run(context, 'historyReads')], [1, 2]);
});

test('a close reports a failed history read, but not one that is still loading', async () => {
  const context = fixture();
  await boot(context);
  const ref = "({ path: '/s/a.jsonl' })";
  run(context, "historyStatus = 'loading'");
  assert.doesNotMatch(run(context, `closeVisibilityNote(${ref})`), /could not be refreshed/);
  run(context, "historyStatus = 'failed'");
  assert.match(run(context, `closeVisibilityNote(${ref})`), /could not be refreshed/);
});

test('shared organization revision changes adopt context without refreshing saved history', async () => {
  const context = fixture({ shared: true });
  run(context, "server.organization = { boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 1 }");
  await boot(context);
  run(context, 'historyReads.length = 0');

  // Organization revision advances on the server, historyVersion does not change.
  run(context, "server.organization = { ...server.organization, revision: 4 }");
  await run(context, 'refreshTabs()');
  await settleAll(context);
  assert.equal(run(context, 'workspaceOrganizationContext.revision'), 4);
  assert.deepEqual([...run(context, 'historyReads')], [], 'org-only revision changes must not refetch saved history');

  // A rejected stale organization snapshot is ignored without advancing historyVersion.
  run(context, 'nextOrgAdoptionAccepted = false; server.version = 9; server.organization = { ...server.organization, revision: 1 }');
  await run(context, 'refreshTabs()');
  await settleAll(context);
  assert.equal(run(context, 'historyVersion'), 0, 'rejected org snapshot must not advance historyVersion');
  assert.deepEqual([...run(context, 'historyReads')], []);
});

test('stream greeting and history events ignore stale boots and reload once for newer versions', async () => {
  const context = fixture({ shared: true });
  run(context, "server.organization = { boot: 'b1', catalogId: 'cat-1', workspaceId: 'ws-1', activationGeneration: 1, revision: 1 }");
  await boot(context);
  run(context, "historyReads.length = 0; retiredServerBootIdentities.add('b0')");

  // Retired boot or mismatched boot events are ignored.
  run(context, "handleSessionHistoryStreamGreeting({ historyBoot: 'b0', historyVersion: 99 })");
  run(context, "handleSessionHistoryChanged({ historyBoot: 'b0', historyVersion: 99 })");
  await settleAll(context);
  assert.equal(run(context, 'historyVersion'), 0);
  assert.deepEqual([...run(context, 'historyReads')], []);

  // Matching boot greeting with a newer historyVersion triggers one history refresh even without a tab poll.
  run(context, "server.version = 3; handleSessionHistoryStreamGreeting({ historyBoot: 'b1', historyVersion: 3 })");
  await settleAll(context);
  assert.equal(run(context, 'historyVersion'), 3);
  assert.equal(run(context, 'savedHistoryVersion'), 3);
  assert.deepEqual([...run(context, 'historyReads')], [3]);
});
