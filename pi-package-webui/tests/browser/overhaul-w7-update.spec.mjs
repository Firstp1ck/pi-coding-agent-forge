import { writeFile } from 'node:fs/promises';
import { expect } from '@playwright/test';
import { test } from './session-fixture.mjs';
import { navigateFocused } from './focused-navigation-fixture.mjs';

test.use({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', video: 'off', reducedMotion: 'reduce', actionTimeout: 5_000 });
test.setTimeout(60_000);

const plan = {
  requested: 'webui', transactionId: 'w7-webui-job', digest: '7'.repeat(64),
  active: { pi: '0.87.1', piRoot: '/fixture/pi', webui: '0.8.1', webuiRoot: '/fixture/webui' },
  pathPi: { eligible: true, version: '0.87.1', packageRoot: '/fixture/pi', executable: '/fixture/node', cli: '/fixture/pi/cli.js' },
  context: { shell: '/bin/bash', cwd: '/fixture/project', agentDir: '/fixture/agent', npmPrefix: '/fixture/prefix' },
  targets: ['npm-global', 'pi-user'].map(installation => ({
    id: `webui:${installation}`, packageName: 'Web UI', beforeVersion: '0.8.1',
    installedRoot: `/fixture/${installation}/webui`, effectRoot: `/fixture/${installation}`,
    command: { command: '/fixture/node', args: ['/fixture/updater', installation] },
  })),
  refusals: ['Project installations require manual maintenance.'],
  warning: 'Simulated plan only. Native lifecycle commands are never executed by this fixture.',
};

function partialJob() {
  return { transactionId: plan.transactionId, plan, phase: 'partial', outcome: 'partial', receipts: [
    { id: 'webui:npm-global', status: 'changed', stdout: 'W7 simulated npm receipt' },
    { id: 'webui:pi-user', status: 'failed', stderr: 'W7 simulated installation failure' },
  ], verifiedTargets: [{ id: 'webui:npm-global', status: 'healthy' }] };
}

async function mockUpdates(page, initialJob = null) {
  const state = { job: initialJob, writes: [], reads: [], discoveryError: '', networkAvailable: true };
  await page.route('**/api/update-status*', route => {
    if (!state.networkAvailable) return route.abort('internetdisconnected');
    state.reads.push('status');
    const running = state.job && !['partial', 'unknown', 'success', 'failed', 'unchanged'].includes(state.job.phase);
    return route.fulfill({ json: { ok: true, data: {
      // Leave the host permissive for partial results to verify the client gate itself.
      canRunUpdate: !running && state.job?.phase !== 'unknown', updateInProgress: !!running,
      nativeJobs: { pi: null, webui: state.job }, nativeJobDiscoveryError: state.discoveryError,
      pi: { checked: true, currentVersion: '0.87.1', latestVersion: '0.87.1' },
      webui: { checked: true, currentVersion: '0.8.1', latestVersion: '0.8.2', updateAvailable: true },
    } } });
  });
  await page.route('**/api/update/**', route => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    if (request.method() === 'GET' && pathname === `/api/update/transactions/${plan.transactionId}`) {
      if (!state.networkAvailable) return route.abort('internetdisconnected');
      state.reads.push(plan.transactionId);
      return route.fulfill({ json: { ok: true, data: state.job } });
    }
    state.writes.push({ pathname, body: request.postDataJSON() });
    if (pathname === '/api/update/plan') return route.fulfill({ status: 201, json: { ok: true, data: { plan } } });
    if (pathname === '/api/update/apply') {
      state.job = { transactionId: plan.transactionId, plan, phase: 'running', receipts: [], verifiedTargets: [] };
      return route.fulfill({ status: 202, json: { ok: true, data: { transactionId: plan.transactionId, phase: 'running' } } });
    }
    return route.fulfill({ status: 409, json: { ok: false, error: 'W7 forbids every unmocked update mutation' } });
  });
  return state;
}

async function openFocused(page, ownership) {
  await page.addInitScript(() => localStorage.setItem('pi-webui-shell-preferences-v1', JSON.stringify({ v: 1, desktopLayout: 'focused' })));
  await page.goto(`${ownership.baseURL}/?tab=${ownership.tabs[0].id}`);
  await expect(page.locator('#focusedWorkspace')).toBeVisible();
  await expect(page.locator('#modelSelect')).not.toBeEmpty();
}

async function openSystem(page) {
  await navigateFocused(page, 'Settings');
  await page.getByRole('navigation', { name: 'Settings categories' }).getByRole('button', { name: 'System', exact: true }).click();
  await expect(page.locator('#serverActionSelect')).toBeVisible();
}

test('System update keeps its job through destination changes and a real browser disconnect/reconnect', async ({ page, context, ownership }, info) => {
  const state = await mockUpdates(page);
  const streams = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/api/events') streams.push(url.searchParams.get('tab'));
  });
  await openFocused(page, ownership);
  await expect.poll(() => streams.length).toBeGreaterThan(0);
  await page.locator('#promptInput').fill('update navigation retains the live draft');
  await page.evaluate(() => { window.w7Prompt = document.querySelector('#promptInput'); });
  const streamCount = streams.length;
  await openSystem(page);
  await page.locator('#serverActionSelect').selectOption('update-webui');
  await page.locator('#runServerActionButton').click();
  await expect(page.locator('#confirmationDialog')).toBeHidden();
  await expect(page.locator('#webuiVersionButton')).toHaveAttribute('data-update-state', 'running');
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  const commandResults = page.getByLabel('Command results', { exact: true });
  await expect(commandResults).toContainText('/fixture/npm-global/webui');
  await expect(commandResults).toContainText('/fixture/pi-user/webui');
  await expect(commandResults).toContainText('/fixture/updater');
  await expect(commandResults).not.toContainText(plan.transactionId);
  await page.keyboard.press('Escape');
  await navigateFocused(page, 'Project');
  await expect(page.locator('#fileTreeSearchInput')).toBeVisible();
  await page.locator('#fileTreeSearchInput').fill('retained project filter');
  expect(streams.length, 'Destination changes must retain the existing active-tab stream').toBe(streamCount);
  await expect(page.locator('#webuiVersionButton')).toHaveAttribute('data-update-state', 'running');
  try {
    state.networkAvailable = false;
    await context.setOffline(true);
    await page.locator('#fileTreeRefreshButton').click();
    await expect(page.locator('#serverOfflinePanel')).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
  await page.getByRole('button', { name: 'Retry connection', exact: true }).click();
  state.networkAvailable = true;
  await expect.poll(() => streams.length, { timeout: 15_000 }).toBeGreaterThan(streamCount);
  await expect(page.locator('#serverOfflinePanel')).toBeHidden();
  await expect.poll(() => state.reads, { timeout: 12_000 }).toContain(plan.transactionId);
  state.job = partialJob();
  await expect(page.locator('#webuiVersionButton')).toHaveAttribute('data-update-state', 'partial', { timeout: 12_000 });
  await expect.soft(page.locator('#fileTreeSearchInput'), 'Reconnect in the same tab must preserve the Project filter').toHaveValue('retained project filter');
  await openSystem(page);
  await page.locator('#webuiVersionButton').click();
  expect(state.reads).toContain(plan.transactionId);
  await expect(page.locator('#webuiComponentUpdateStatus')).toContainText('Partial result. Some commands failed.');
  await expect(page.locator('#webuiComponentUpdateStatus')).not.toContainText(plan.transactionId);
  await expect(page.locator('#webuiComponentUpdateOutput')).toContainText('W7 simulated npm receipt');
  await expect(page.locator('#webuiComponentUpdateOutput')).toContainText('W7 simulated installation failure');
  await expect(page.locator('#webuiComponentUpdateOutput')).toContainText('verification healthy');
  await page.screenshot({ path: info.outputPath('system-update-reconnected-receipts.png') });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Close settings', exact: true }).click();
  await expect(page.locator('#promptInput')).toHaveValue('update navigation retains the live draft');
  expect(await page.evaluate(() => window.w7Prompt === document.querySelector('#promptInput'))).toBe(true);
  expect(streams.every(id => id === ownership.tabs[0].id)).toBe(true);
  expect(state.writes).toEqual([
    { pathname: '/api/update/plan', body: { targets: ['webui'] } },
    { pathname: '/api/update/apply', body: { transactionId: plan.transactionId, planDigest: plan.digest } },
  ]);
  const evidencePath = info.outputPath('update-and-stream-evidence.json');
  await writeFile(evidencePath, JSON.stringify({ ...state, streams }, null, 2));
  await info.attach('mock update requests and real stream targets', { path: evidencePath, contentType: 'application/json' });
});

for (const phase of ['unknown']) {
  test(`${phase} job survives reload and blocks a new plan from both version dialog and System`, async ({ page, ownership }, info) => {
    const state = await mockUpdates(page, { ...partialJob(), phase });
    await openFocused(page, ownership);
    await openSystem(page);
    await page.locator('#webuiVersionButton').click();
    await expect(page.locator('#webuiVersionButton')).toHaveAttribute('data-update-state', 'unknown');
    await expect(page.locator('#webuiComponentUpdateStatus')).toContainText('Update completion is unknown');
    await expect(page.locator('#webuiComponentUpdateStatus')).not.toContainText(plan.transactionId);
    await expect(page.locator('#webuiComponentUpdateOutput')).toContainText('W7 simulated installation failure');
    await page.reload();
    await expect(page.getByRole('dialog', { name: 'Settings', exact: true })).toBeVisible();
    await expect(page.locator('#serverActionSelect')).toBeVisible();
    await page.locator('#webuiVersionButton').click();
    await expect(page.locator('#webuiVersionButton')).toHaveAttribute('data-update-state', 'unknown');
    await expect(page.locator('#webuiComponentUpdateStatus')).toContainText(phase === 'unknown' ? 'Update completion is unknown' : 'Partial result');
    await expect(page.locator('#webuiComponentUpdateStatus')).not.toContainText(plan.transactionId);
    await expect(page.locator('#webuiComponentUpdateOutput')).toContainText('W7 simulated installation failure');
    await page.screenshot({ path: info.outputPath(`${phase}-recovered-job.png`) });
    await expect.soft(page.locator('#webuiComponentUpdateButton'), `${phase} receipts require recovery before a second plan`).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.locator('#serverActionSelect').selectOption('update-webui');
    await page.locator('#runServerActionButton').click();
    await expect(page.locator('#serverActionStatus')).toContainText('Update completion is unknown');
    const evidencePath = info.outputPath('update-mutation-requests.json');
    await writeFile(evidencePath, JSON.stringify(state.writes, null, 2));
    await info.attach('update mutation requests', { path: evidencePath, contentType: 'application/json' });
    await expect.soft(page.locator('#confirmationDialog')).toBeHidden();
    expect(state.writes, `${phase} must prevent a new plan rather than merely blocking apply`).toEqual([]);
  });
}

test('partial results permit an explicit new update without automatically retrying commands', async ({ page, ownership }) => {
  const state = await mockUpdates(page, partialJob());
  await openFocused(page, ownership);
  await openSystem(page);
  await expect(page.locator('#webuiVersionButton')).toHaveAttribute('data-update-state', 'partial');
  await page.locator('#webuiVersionButton').click();
  await expect(page.locator('#webuiComponentUpdateStatus')).toContainText('Partial result. Some commands failed.');
  await expect(page.locator('#webuiComponentUpdateButton')).toBeEnabled();
  await page.keyboard.press('Escape');
  expect(state.writes).toEqual([]);
  await page.locator('#serverActionSelect').selectOption('update-webui');
  await page.locator('#runServerActionButton').click();
  await expect(page.locator('#confirmationDialog')).toBeHidden();
  await expect(page.locator('#webuiVersionButton')).toHaveAttribute('data-update-state', 'running');
  await expect.poll(() => state.writes.length).toBe(2);
  expect(state.writes).toEqual([
    { pathname: '/api/update/plan', body: { targets: ['webui'] } },
    { pathname: '/api/update/apply', body: { transactionId: plan.transactionId, planDigest: plan.digest } },
  ]);
});

test('System restart reconnect rejects the old boot identity and retains the live draft', async ({ page, ownership }, info) => {
  const state = await mockUpdates(page, { ...partialJob(), phase: 'unknown' });
  const originalHealth = await (await page.request.get(`${ownership.baseURL}/api/health`)).json();
  const oldBoot = originalHealth.bootIdentity;
  let restarting = false;
  let oldBootReads = 0;
  let newBootReads = 0;
  let restartRequests = 0;
  let permitNewBoot = false;
  let stalePostRestartTabsServed = 0;
  let reconciledPostRestartTabsServed = 0;
  let postRestartOrgReads = 0;
  let postRestartEventStreams = 0;
  const postRestartOrgRequestedBoots = [];
  let latestPostRestartTabsData = null;
  const changedBoot = '77777777-7777-4777-8777-777777777777';
  const staleTabTitle = 'Stale retired-boot tab';
  const reconciledTabTitle = 'Reconciled after restart';
  const rewriteBootDeep = (value) => {
    if (value === oldBoot) return changedBoot;
    if (Array.isArray(value)) return value.map(rewriteBootDeep);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, rewriteBootDeep(entry)]));
    }
    return value;
  };
  await page.route('**/api/health*', route => {
    const changed = restarting && permitNewBoot;
    if (restarting) changed ? newBootReads += 1 : oldBootReads += 1;
    return route.fulfill({ json: { ...originalHealth, bootIdentity: changed ? changedBoot : oldBoot } });
  });
  await page.route('**/api/restart', route => {
    restartRequests += 1;
    restarting = true;
    return route.fulfill({ json: { ok: true, data: { restarting: true } } });
  });
  await page.route('**/api/tabs', async route => {
    const url = new URL(route.request().url());
    if (route.request().method() !== 'GET' || url.pathname !== '/api/tabs' || !(restarting && permitNewBoot)) {
      return route.fallback();
    }
    const response = await route.fetch();
    const payload = await response.json();
    // Deliver one retired-boot /api/tabs snapshot after health switches to verify
    // the client rejects stale boot catalogs rather than accepting them.
    if (stalePostRestartTabsServed === 0) {
      stalePostRestartTabsServed += 1;
      const stalePayload = structuredClone(payload);
      if (Array.isArray(stalePayload?.data?.tabs) && stalePayload.data.tabs[0]) {
        stalePayload.data.tabs[0].title = staleTabTitle;
      }
      return route.fulfill({ status: response.status(), json: stalePayload });
    }
    const rewritten = rewriteBootDeep(payload);
    if (Array.isArray(rewritten?.data?.tabs) && rewritten.data.tabs[0]) {
      rewritten.data.tabs[0].title = reconciledTabTitle;
    }
    latestPostRestartTabsData = rewritten?.data || null;
    reconciledPostRestartTabsServed += 1;
    return route.fulfill({ status: response.status(), json: rewritten });
  });
  await page.route('**/api/session-organization*', async route => {
    if (!(restarting && permitNewBoot)) return route.fallback();
    const url = new URL(route.request().url());
    const requestedBoot = url.searchParams.get('boot') || '';
    postRestartOrgReads += 1;
    postRestartOrgRequestedBoots.push(requestedBoot);
    if (requestedBoot === changedBoot) url.searchParams.set('boot', oldBoot);
    const response = await route.fetch({ url: url.toString() });
    const payload = await response.json();
    return route.fulfill({ status: response.status(), json: rewriteBootDeep(payload) });
  });
  await page.route('**/api/tabs/history*', async route => {
    if (route.request().method() !== 'GET' || !(restarting && permitNewBoot)) return route.fallback();
    const response = await route.fetch();
    const payload = await response.json();
    return route.fulfill({ status: response.status(), json: rewriteBootDeep(payload) });
  });
  await page.route('**/api/events*', async route => {
    if (!(restarting && permitNewBoot)) return route.fallback();
    postRestartEventStreams += 1;
    const url = new URL(route.request().url());
    const requestedTabId = url.searchParams.get('tab') || ownership.tabs[0].id;
    const matchedTab = latestPostRestartTabsData?.tabs?.find(tab => tab.id === requestedTabId) || latestPostRestartTabsData?.tabs?.[0];
    const connectedEvent = {
      type: 'webui_connected',
      bootIdentity: changedBoot,
      version: originalHealth.webuiVersion,
      agent: originalHealth.agent || 'pi',
      piVersion: originalHealth.piVersion,
      outputMode: {
        protocolVersion: 1,
        requestedMode: url.searchParams.get('outputMode') || 'auto',
        activeMode: 'normal',
        serverDefault: 'normal',
        serverDefaultSource: 'default',
      },
      tabId: matchedTab?.id || requestedTabId,
      tabTitle: matchedTab?.title || reconciledTabTitle,
      cwd: matchedTab?.cwd || originalHealth.cwd,
      historyBoot: changedBoot,
      historyVersion: latestPostRestartTabsData?.historyVersion ?? 0,
      ...(latestPostRestartTabsData?.organization ? {
        organization: latestPostRestartTabsData.organization,
        automaticDraft: latestPostRestartTabsData.automaticDraft ?? null,
      } : {}),
    };
    return route.fulfill({
      status: 200,
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
      },
      body: `: connected\n\ndata: ${JSON.stringify(connectedEvent)}\n\n`,
    }).catch(() => {});
  });
  await openFocused(page, ownership);
  await page.locator('#promptInput').fill('same document restart draft');
  await page.evaluate(() => { window.w7Prompt = document.querySelector('#promptInput'); });
  await openSystem(page);
  await page.locator('#serverActionSelect').selectOption('restart');
  await page.locator('#runServerActionButton').click();
  await page.locator('#confirmationConfirmButton').click();
  await expect.poll(() => oldBootReads).toBeGreaterThanOrEqual(2);
  await expect(page.locator('#serverActionStatus')).not.toContainText('Server restarted and reconnected.');
  permitNewBoot = true;
  await expect(page.locator('#serverActionStatus')).toContainText('Server restarted and reconnected.');
  expect(newBootReads).toBeGreaterThan(0);
  expect(restartRequests).toBe(1);
  expect(stalePostRestartTabsServed).toBe(1);
  expect(reconciledPostRestartTabsServed).toBeGreaterThan(0);
  await expect(page.locator(`#tabBar [data-tab-id="${ownership.tabs[0].id}"]`)).toContainText(reconciledTabTitle);
  await expect(page.locator('#tabBar')).not.toContainText(staleTabTitle);
  await expect.poll(() => postRestartOrgReads).toBeGreaterThan(0);
  expect(postRestartOrgRequestedBoots.every(boot => boot !== oldBoot)).toBe(true);
  await expect.poll(() => postRestartEventStreams).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Close settings', exact: true }).click();
  await expect(page.locator('#promptInput')).toHaveValue('same document restart draft');
  await expect(page.locator('#promptInput')).toBeEditable();
  expect(await page.evaluate(() => window.w7Prompt === document.querySelector('#promptInput'))).toBe(true);
  await page.screenshot({ path: info.outputPath('changed-boot-reconnect.png') });
  expect(state.writes).toEqual([]);
  const evidencePath = info.outputPath('boot-handshake.json');
  await writeFile(evidencePath, JSON.stringify({
    oldBoot,
    changedBoot,
    oldBootReads,
    newBootReads,
    restartRequests,
    stalePostRestartTabsServed,
    reconciledPostRestartTabsServed,
    postRestartOrgReads,
    postRestartOrgRequestedBoots,
    postRestartEventStreams,
  }, null, 2));
  await info.attach('simulated boot handshake', { path: evidencePath, contentType: 'application/json' });
});

test('System stop panel resets when the server returns with a new boot identity after an external restart', async ({ page, ownership }) => {
  await mockUpdates(page);
  const originalHealth = await (await page.request.get(`${ownership.baseURL}/api/health`)).json();
  const changedBoot = '55555555-5555-4555-8555-555555555555';
  let serverDown = false;
  let restartedElsewhere = false;
  let shutdownRequests = 0;
  await page.route('**/api/health*', route => route.fulfill({ json: { ...originalHealth, bootIdentity: restartedElsewhere ? changedBoot : originalHealth.bootIdentity } }));
  await page.route('**/api/shutdown', route => {
    shutdownRequests += 1;
    serverDown = true;
    return route.fulfill({ json: { ok: true, data: { stopping: true } } });
  });
  // Registered last so it takes precedence: while the server is "down" every API call fails like a refused connection.
  await page.route('**/api/**', route => (serverDown ? route.abort('connectionrefused') : route.fallback()));
  await openFocused(page, ownership);
  await openSystem(page);
  await page.locator('#serverActionSelect').selectOption('stop');
  await page.locator('#runServerActionButton').click();
  await page.locator('#confirmationConfirmButton').click();
  await expect(page.locator('#runServerActionButton')).toHaveText('Stopping…');
  await expect(page.locator('#serverActionSelect')).toBeDisabled();
  expect(shutdownRequests).toBe(1);

  restartedElsewhere = true;
  serverDown = false;
  await page.getByRole('button', { name: 'Close settings', exact: true }).click();
  await openSystem(page);
  await expect(page.locator('#serverActionSelect')).toBeEnabled();
  await expect(page.locator('#serverActionSelect')).toHaveValue('');
  await expect(page.locator('#runServerActionButton')).toBeDisabled();
  await expect(page.locator('#runServerActionButton')).toHaveText('Run');
  await expect(page.locator('#serverActionStatus')).toContainText('Server restarted and reconnected.');
  expect(shutdownRequests).toBe(1);
});
