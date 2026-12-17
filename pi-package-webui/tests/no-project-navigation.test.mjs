import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import { evaluateSidebarContextTransition, normalizeSidebarOrganizationContext, sidebarContextScopeKey } from '../public/sidebar-context-policy.mjs';

const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const start = source.indexOf('async function followFreshConversationResponse(');
assert.ok(start >= 0);
const follow = source.slice(start, source.indexOf('\n}', start) + 2);
const driftStart = source.indexOf('function handleSessionOrganizationContextDrift(');
assert.ok(driftStart >= 0);
const realDriftHandler = source.slice(driftStart, source.indexOf('\n}', driftStart) + 2);

function fixture({
  current = true,
  refresh,
  serverBootIdentity = '',
  historyBoot = '',
  retiredBoots = [],
  org = null,
  draftNavigationRevision = 0,
} = {}) {
  const calls = [];
  const retired = new Set(retiredBoots);
  let currentOrg = org ? normalizeSidebarOrganizationContext(org) : null;
  const highestByCatalog = new Map();
  if (currentOrg) highestByCatalog.set(`${currentOrg.boot}\u0000${currentOrg.catalogId}`, currentOrg.activationGeneration);

  const context = {
    tabs: [],
    activeTabId: 'source',
    serverBootIdentity,
    historyBoot,
    draftNavigationRevision,
    isBrowserBootRetired(boot) { return retired.has(boot); },
    isWorkspaceOrganizationSupported() { return Boolean(currentOrg); },
    isSidebarOrganizationShared() { return Boolean(currentOrg); },
    getWorkspaceOrganizationContext() { return currentOrg; },
    normalizeWorkspaceOrganizationContext(value) { return normalizeSidebarOrganizationContext(value); },
    workspaceContextOwnershipKey(value = currentOrg) { return sidebarContextScopeKey(value); },
    evaluateIncomingBrowserOrganizationContext(rawOrg, opts = {}) {
      return evaluateSidebarContextTransition({
        current: currentOrg,
        incoming: rawOrg,
        retiredBoots: retired,
        highestActivationByCatalog: highestByCatalog,
        ...opts,
      });
    },
    handleSessionOrganizationContextDrift(info) { calls.push(['drift', info.reason]); },
    sessionOrganizationSync: {
      refresh(opts) { calls.push(['org-refresh', opts?.reason || '']); return Promise.resolve(); },
    },
    syncResponseTabs(response, opts) {
      context.tabs = response.data?.tabs || [];
      calls.push('metadata');
      return { opts };
    },
    async refreshTabs() {
      if (refresh) await refresh(context);
    },
    isCurrentTabContext() { return current && context.activeTabId === 'source'; },
    async switchTab(id) { calls.push(['switch', id]); context.activeTabId = id; },
    navigateFocusedShell(...args) { calls.push(['navigate', ...args]); },
    focusPromptInput() { calls.push('focus'); },
    setCurrentOrg(next) {
      currentOrg = next ? normalizeSidebarOrganizationContext(next) : null;
      if (currentOrg) {
        const key = `${currentOrg.boot}\u0000${currentOrg.catalogId}`;
        highestByCatalog.set(key, Math.max(highestByCatalog.get(key) || 0, currentOrg.activationGeneration));
      }
    },
  };
  vm.createContext(context);
  vm.runInContext(`${follow}\nthis.follow = followFreshConversationResponse;`, context);
  return { context, calls };
}

test('fresh response follows only its still-current source after authoritative metadata', async () => {
  const { context, calls } = fixture();
  assert.equal(await context.follow({ data: { nextTabId: 'next', tabs: [{ id: 'source' }, { id: 'next' }] } }, {}), true);
  assert.deepEqual(calls, ['metadata', ['switch', 'next'], ['navigate', 'conversation', null], 'focus']);
});

test('a delayed No Project response retains its new tab without stealing navigation', async () => {
  const { context, calls } = fixture({ current: false });
  assert.equal(await context.follow({ nextTabId: 'next', data: { tabs: [{ id: 'next' }] } }, {}), true);
  assert.deepEqual(calls, ['metadata']);
  assert.equal(context.activeTabId, 'source');
});

test('navigation during missing-tab refresh prevents automatic switching', async () => {
  const { context, calls } = fixture({ refresh: async state => {
    state.activeTabId = 'chosen';
    state.tabs.push({ id: 'next' });
  } });
  assert.equal(await context.follow({ nextTabId: 'next' }, {}), true);
  assert.deepEqual(calls, ['metadata']);
  assert.equal(context.activeTabId, 'chosen');
});

test('ordinary reset responses preserve their existing handling', async () => {
  const { context, calls } = fixture();
  assert.equal(await context.follow({ success: true, data: {} }, {}), false);
  assert.deepEqual(calls, []);
});

test('stale boot or retired historyBoot is ignored before applying late tabs or switching focus', async () => {
  const orgB2 = { boot: 'boot-2', catalogId: 'cat-1', workspaceId: 'ws-a', initialWorkspaceId: 'ws-a', activationGeneration: 1, revision: 2 };
  let refreshCount = 0;
  const { context, calls } = fixture({
    serverBootIdentity: 'boot-2',
    historyBoot: 'boot-2',
    retiredBoots: ['boot-1'],
    org: orgB2,
    refresh: async () => { refreshCount += 1; },
  });
  context.tabs = [{ id: 'source' }];
  const lateResponse = {
    data: {
      nextTabId: 'late-next',
      tabs: [{ id: 'source' }, { id: 'late-next' }],
      historyBoot: 'boot-1',
      organization: { ...orgB2, boot: 'boot-1', revision: 1 },
    },
  };
  assert.equal(await context.follow(lateResponse, {}, { expectedBoot: 'boot-1' }), true);
  assert.deepEqual(calls, []);
  assert.equal(refreshCount, 0);
  assert.deepEqual(context.tabs, [{ id: 'source' }]);
  assert.equal(context.activeTabId, 'source');
});

test('stale workspace activation (A1 -> B2 -> A3) is ignored before applying late tabs or taking focus', async () => {
  const orgA1 = { boot: 'boot-1', catalogId: 'cat-1', workspaceId: 'ws-a', initialWorkspaceId: 'ws-a', activationGeneration: 1, revision: 2 };
  const orgA3 = { boot: 'boot-1', catalogId: 'cat-1', workspaceId: 'ws-a', initialWorkspaceId: 'ws-a', activationGeneration: 3, revision: 5 };
  let refreshCount = 0;
  const { context, calls } = fixture({
    serverBootIdentity: 'boot-1',
    historyBoot: 'boot-1',
    org: orgA3,
    refresh: async () => { refreshCount += 1; },
  });
  context.tabs = [{ id: 'source' }];
  const lateA1Response = {
    data: {
      nextTabId: 'a1-next',
      tabs: [{ id: 'source' }, { id: 'a1-next' }],
      historyBoot: 'boot-1',
      organization: orgA1,
    },
  };
  assert.equal(
    await context.follow(lateA1Response, {}, { expectedScopeKey: sidebarContextScopeKey(orgA1), expectedBoot: 'boot-1' }),
    true,
  );
  assert.deepEqual(calls, []);
  assert.equal(refreshCount, 0);
  assert.deepEqual(context.tabs, [{ id: 'source' }]);
  assert.equal(context.activeTabId, 'source');
});

test('forward workspace activation drift triggers drift handler without applying unverified tabs or stealing focus', async () => {
  const orgA1 = { boot: 'boot-1', catalogId: 'cat-1', workspaceId: 'ws-a', initialWorkspaceId: 'ws-a', activationGeneration: 1, revision: 2 };
  const orgB2 = { boot: 'boot-1', catalogId: 'cat-1', workspaceId: 'ws-b', initialWorkspaceId: 'ws-a', activationGeneration: 2, revision: 3 };
  const { context, calls } = fixture({
    serverBootIdentity: 'boot-1',
    historyBoot: 'boot-1',
    org: orgA1,
  });
  context.tabs = [{ id: 'source' }];
  const aheadResponse = {
    data: {
      nextTabId: 'b2-next',
      tabs: [{ id: 'b2-next' }],
      historyBoot: 'boot-1',
      organization: orgB2,
    },
  };
  assert.equal(
    await context.follow(aheadResponse, {}, { expectedScopeKey: sidebarContextScopeKey(orgA1), expectedBoot: 'boot-1' }),
    true,
  );
  assert.deepEqual(calls, [['drift', 'new_session_ahead']]);
  assert.deepEqual(context.tabs, [{ id: 'source' }]);
  assert.equal(context.activeTabId, 'source');
});

test('same-activation stale revision skips stale response tabs, refreshes authoritative tabs, and follows if still current', async () => {
  const orgRev7 = { boot: 'boot-1', catalogId: 'cat-1', workspaceId: 'ws-a', initialWorkspaceId: 'ws-a', activationGeneration: 1, revision: 7 };
  const orgRev6 = { ...orgRev7, revision: 6 };
  let refreshCount = 0;
  const { context, calls } = fixture({
    serverBootIdentity: 'boot-1',
    historyBoot: 'boot-1',
    org: orgRev7,
    refresh: async (state) => {
      refreshCount += 1;
      state.tabs = [{ id: 'source' }, { id: 'next' }, { id: 'peer-rev7' }];
    },
  });
  context.tabs = [{ id: 'source' }, { id: 'peer-rev7' }];
  const response = {
    data: {
      nextTabId: 'next',
      tabs: [{ id: 'source' }, { id: 'next' }],
      historyBoot: 'boot-1',
      organization: orgRev6,
    },
  };
  assert.equal(
    await context.follow(response, {}, { expectedScopeKey: sidebarContextScopeKey(orgRev7), expectedBoot: 'boot-1' }),
    true,
  );
  assert.equal(refreshCount, 1);
  assert.equal(calls.includes('metadata'), false, 'must not overwrite newer tabs with stale revision payload.tabs');
  assert.deepEqual(context.tabs.map((tab) => tab.id), ['source', 'next', 'peer-rev7']);
  assert.equal(context.activeTabId, 'next');
});

test('draft navigation before ack keeps fresh tab metadata without stealing focus', async () => {
  const org = { boot: 'boot-1', catalogId: 'cat-1', workspaceId: 'ws-a', initialWorkspaceId: 'ws-a', activationGeneration: 1, revision: 3 };
  const { context, calls } = fixture({
    serverBootIdentity: 'boot-1',
    historyBoot: 'boot-1',
    org,
    draftNavigationRevision: 2,
  });
  const response = {
    data: {
      nextTabId: 'next',
      tabs: [{ id: 'source' }, { id: 'next' }],
      historyBoot: 'boot-1',
      organization: org,
    },
  };
  assert.equal(
    await context.follow(response, {}, { expectedScopeKey: sidebarContextScopeKey(org), expectedBoot: 'boot-1', expectedDraftRevision: 1 }),
    true,
  );
  assert.equal(calls[0], 'metadata');
  assert.equal(calls.some((entry) => Array.isArray(entry) && entry[0] === 'switch'), false);
  assert.equal(context.activeTabId, 'source');
});

test('real handleSessionOrganizationContextDrift performs one authoritative refresh on new_session_ahead without applying stale tabs or focus', async () => {
  const orgA1 = normalizeSidebarOrganizationContext({
    boot: 'boot-1',
    catalogId: 'cat-1',
    workspaceId: 'ws-a',
    initialWorkspaceId: 'ws-a',
    activationGeneration: 1,
    revision: 2,
  });
  const orgB2 = normalizeSidebarOrganizationContext({
    boot: 'boot-1',
    catalogId: 'cat-1',
    workspaceId: 'ws-b',
    initialWorkspaceId: 'ws-a',
    activationGeneration: 2,
    revision: 3,
  });

  let currentOrg = orgA1;
  let reloads = 0;
  let synced = 0;
  let resolveRefresh;
  const calls = [];
  const context = {
    activeWorkspaceSwitchState: null,
    serverBootIdentity: orgA1.boot,
    historyBoot: orgA1.boot,
    tabs: [{ id: 'source' }],
    activeTabId: 'source',
    sidebarOrgDriftState: { noProgressCount: 0, noProgressKey: '', inFlight: false, pending: null, waitingForStartup: false },
    lastSidebarOrgDriftRefreshAt: 0,
    getWorkspaceOrganizationContext: () => currentOrg,
    workspaceContextOwnershipKey: (value = currentOrg) => sidebarContextScopeKey(value),
    isWorkspaceOrganizationSupported: () => true,
    isSidebarOrganizationShared: () => true,
    normalizeWorkspaceOrganizationContext: normalizeSidebarOrganizationContext,
    sameOrganizationContextScope: (left, right) => sidebarContextScopeKey(left) === sidebarContextScopeKey(right),
    evaluateIncomingBrowserOrganizationContext: (incoming, opts = {}) => evaluateSidebarContextTransition({
      current: currentOrg,
      incoming,
      ...opts,
    }),
    syncResponseTabs: () => {
      synced += 1;
      calls.push('metadata');
    },
    refreshTabs: () => {
      reloads += 1;
      calls.push('refresh');
      return new Promise((resolve) => {
        resolveRefresh = () => {
          currentOrg = orgB2;
          resolve();
        };
      });
    },
    isCurrentTabContext: () => true,
    switchTab: async (id) => { calls.push(['switch', id]); context.activeTabId = id; },
    navigateFocusedShell: (...args) => { calls.push(['navigate', ...args]); },
    focusPromptInput: () => { calls.push('focus'); },
  };
  vm.createContext(context);
  vm.runInContext(`${realDriftHandler}\n${follow}\nthis.follow = followFreshConversationResponse;`, context);

  const aheadResponse = {
    data: {
      nextTabId: 'b2-next',
      tabs: [{ id: 'b2-next' }],
      historyBoot: orgA1.boot,
      organization: orgB2,
    },
  };
  const opts = { expectedScopeKey: sidebarContextScopeKey(orgA1), expectedBoot: orgA1.boot };

  assert.equal(await context.follow(aheadResponse, {}, opts), true);
  // A second ahead response while the first authoritative refresh is in flight coalesces cleanly.
  assert.equal(await context.follow(aheadResponse, {}, opts), true);
  assert.equal(reloads, 1);
  assert.equal(synced, 0);
  assert.deepEqual(context.tabs, [{ id: 'source' }]);
  assert.equal(context.activeTabId, 'source');

  resolveRefresh();
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(reloads, 1, 'should run exactly one authoritative refresh when context converges');
  assert.equal(synced, 0, 'must never apply unverified tabs from an ahead response');
  assert.deepEqual(calls, ['refresh']);
  assert.equal(context.activeTabId, 'source');
});
