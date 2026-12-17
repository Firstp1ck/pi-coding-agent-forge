import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { expect, test } from './session-history-actions-fixture.mjs';

// End-to-end chain for the integrated sidebar actions: actual app.js against
// real localhost WebUI routes and the real Pi CLI offline, in a disposable
// profile with a private trash helper. No prompt is ever sent to Pi.
test.use({ video: 'off', serviceWorkers: 'block', viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
test.describe.configure({ retries: 0 });

const shelfBody = (page, section) => page.locator(`[data-session-shelf-body="${section}"]`);
const shelfToggle = (page, section) => page.locator(`[data-session-shelf-toggle="${section}"]`);
const keyed = (page, key) => page.locator(`#tabBar [data-sidebar-key=${JSON.stringify(key)}]`);
const savedRow = (page, path) => keyed(page, `saved:${path}`);
const liveRow = (page, id) => keyed(page, `tab:${id}`);
const rowControl = row => row.locator(':scope > .terminal-tab-button');
const menu = page => page.getByRole('menu');
const confirmation = page => page.locator('#confirmationDialog');

async function openPage(page, history) {
  await page.addInitScript(() => {
    if (!localStorage.getItem('pi-webui-shell-preferences-v1')) {
      localStorage.setItem('pi-webui-shell-preferences-v1', JSON.stringify({ v: 1, desktopLayout: 'focused' }));
    }
  });
  await page.goto(history.baseURL);
  await expect(shelfBody(page, 'top')).toBeVisible();
  await expect(shelfToggle(page, 'settled')).toBeVisible();
}

async function expandSettled(page) {
  const toggle = shelfToggle(page, 'settled');
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(shelfBody(page, 'settled')).toBeVisible();
}

async function chooseFromMenu(page, row, label) {
  await rowControl(row).click({ button: 'right' });
  await expect(menu(page)).toBeVisible();
  await menu(page).getByRole('menuitem', { name: label, exact: true }).click();
  await expect(menu(page)).toBeHidden();
}

async function waitForOrganizationPut(page, action) {
  const responsePromise = page.waitForResponse(
    res => res.request().method() === 'PUT' && new URL(res.url()).pathname === '/api/session-organization',
  );
  await action();
  const res = await responsePromise;
  expect(res.status(), 'PUT /api/session-organization status').toBe(200);
  return res;
}

async function reloadPage(page) {
  const orgReady = page.waitForResponse(
    res => res.request().method() === 'GET' && new URL(res.url()).pathname === '/api/session-organization' && res.status() === 200,
  );
  await page.reload();
  await orgReady;
  await expect(shelfBody(page, 'top')).toBeVisible();
  await expect(shelfToggle(page, 'settled')).toBeVisible();
}

async function withFreshBrowser(browser, history, check) {
  const context = await browser.newContext({
    serviceWorkers: 'block',
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  });
  expect((await context.storageState()).origins).toEqual([]);
  const freshPage = await context.newPage();
  try {
    const orgReady = freshPage.waitForResponse(
      res => res.request().method() === 'GET' && new URL(res.url()).pathname === '/api/session-organization' && res.status() === 200,
    );
    await freshPage.goto(history.baseURL);
    await orgReady;
    const chooser = freshPage.locator('#layoutChoiceDialog');
    await expect(chooser).toBeVisible();
    await chooser.locator('button[value="focused"]').click();
    await expect(chooser).toBeHidden();
    await expect(shelfBody(freshPage, 'top')).toBeVisible();
    await expect(shelfToggle(freshPage, 'settled')).toBeVisible();
    expect(await freshPage.evaluate(() => ({
      org: localStorage.getItem('pi-webui-session-organization-v1'),
      shelves: localStorage.getItem('pi-webui-session-shelves-v1'),
    }))).toEqual({ org: null, shelves: null });
    await check(freshPage);
  } finally {
    await context.close();
  }
}

/** Every sidebar request that could open, close, rename or delete a conversation. */
function recordMutations(page) {
  const mutations = [];
  page.on('request', request => {
    const { pathname } = new URL(request.url());
    if (request.method() === 'POST' && /^\/api\/(tabs|session-delete|abort|prompt)/.test(pathname)) {
      mutations.push({ pathname, body: request.postDataJSON?.() ?? null });
    }
  });
  return mutations;
}

async function displayedSavedPaths(page) {
  return (await page.locator('#tabBar [data-saved-session]').evaluateAll(nodes => nodes.map(node => node.dataset.savedSession))).sort();
}

test('saved history: pin without opening survives reload and restart, cancel then delete with zero tabs', async ({ page, history }) => {
  test.info().setTimeout(test.info().timeout + 120_000);
  await history.closeAllTabs();
  const files = {
    alpha: await history.writeSession('alpha', 'Alpha pinned', 'Question about alpha'),
    beta: await history.writeSession('beta', 'Beta saved', 'Question about beta'),
    gamma: await history.writeSession('gamma', 'Gamma doomed', 'Question about gamma'),
  };
  const unrelated = join(history.sessions, 'notes.txt');
  await writeFile(unrelated, 'keep me\n');
  const catalog = await history.catalog();
  expect(catalog.canDelete).toBe(true);
  const entry = Object.fromEntries(catalog.sessions.map(item => [item.id, item]));
  expect(Object.keys(entry).sort()).toEqual(['alpha', 'beta', 'gamma']);
  const baselineStarts = (await history.starts()).length;
  const gammaBytes = await readFile(files.gamma);

  await openPage(page, history);
  const mutations = recordMutations(page);
  await expandSettled(page);
  for (const id of ['alpha', 'beta', 'gamma']) await expect(shelfBody(page, 'settled').locator(`[data-saved-session=${JSON.stringify(entry[id].path)}]`)).toHaveCount(1);
  await page.locator('#promptInput').fill('Unrelated draft stays');

  // Right-click Pin on a saved row: it moves above everything, marked, and nothing is opened.
  await rowControl(savedRow(page, entry.alpha.path)).click({ button: 'right' });
  await expect(menu(page).getByRole('menuitem')).toHaveText(['Resume thread', 'Pin', 'Rename…', 'Unsettle', 'Delete session…']);
  await menu(page).getByRole('menuitem', { name: 'Pin', exact: true }).click();
  const pinned = shelfBody(page, 'top').locator(`[data-saved-session=${JSON.stringify(entry.alpha.path)}]`);
  await expect(pinned).toHaveCount(1);
  await expect(savedRow(page, entry.alpha.path)).toHaveClass(/terminal-tab-pinned/);
  await expect(savedRow(page, entry.alpha.path)).toHaveCount(1);
  await expect(shelfBody(page, 'settled').locator(`[data-saved-session=${JSON.stringify(entry.alpha.path)}]`)).toHaveCount(0);
  expect(mutations).toEqual([]);
  expect((await history.api('/api/tabs')).tabs).toEqual([]);

  await page.reload();
  await expect(shelfBody(page, 'top').locator(`[data-saved-session=${JSON.stringify(entry.alpha.path)}]`)).toHaveCount(1);
  await expect(savedRow(page, entry.alpha.path)).toHaveClass(/terminal-tab-pinned/);
  await expandSettled(page);
  await expect(page.locator('#promptInput')).toHaveValue('Unrelated draft stays');

  // One cancelled confirmation has no effect; the next one deletes directly with zero tabs.
  await chooseFromMenu(page, savedRow(page, entry.gamma.path), 'Delete session…');
  await expect(confirmation(page)).toBeVisible();
  await expect(page.locator('#confirmationTitle')).toHaveText('Delete session?');
  await expect(page.locator('#confirmationSummary')).toContainText('Delete the saved conversation in');
  await expect(page.locator('#confirmationSummary')).toContainText('system trash');
  await expect(page.locator('#confirmationAffected')).toContainText('Gamma doomed');
  await expect(page.locator('#confirmationConfirmButton')).toHaveText('Delete session');
  await expect(page.locator('#confirmationCancelButton')).toBeFocused();
  await page.locator('#confirmationCancelButton').click();
  await expect(confirmation(page)).toBeHidden();
  expect(mutations.some(item => /delete/.test(item.pathname))).toBe(false);
  expect(await readFile(files.gamma)).toEqual(gammaBytes);
  await expect(savedRow(page, entry.gamma.path)).toHaveCount(1);

  await chooseFromMenu(page, savedRow(page, entry.gamma.path), 'Delete session…');
  await page.locator('#confirmationConfirmButton').click();
  await expect(savedRow(page, entry.gamma.path)).toHaveCount(0);
  const deletes = mutations.filter(item => item.pathname === '/api/tabs/history/delete');
  expect(deletes).toHaveLength(1);
  expect(deletes[0].body).toEqual({ confirmed: true, sessionPath: entry.gamma.path, sessionId: 'gamma', revision: entry.gamma.revision });
  await expect(stat(files.gamma)).rejects.toMatchObject({ code: 'ENOENT' });
  expect(await readdir(history.trashDir)).toEqual([basename(files.gamma)]);
  expect(await readFile(unrelated, 'utf8')).toBe('keep me\n');
  await expect(page.locator('#promptInput')).toHaveValue('Unrelated draft stays');

  // The sidebar and the server agree, and nothing was started along the way.
  const afterDelete = await history.catalog();
  expect(afterDelete.sessions.map(item => item.id).sort()).toEqual(['alpha', 'beta']);
  await expect.poll(() => displayedSavedPaths(page)).toEqual(afterDelete.sessions.map(item => item.path).sort());
  expect((await history.api('/api/tabs')).tabs).toEqual([]);
  expect(mutations.some(item => ['/api/tabs', '/api/tabs/history', '/api/tabs/reopen'].includes(item.pathname))).toBe(false);
  expect((await history.starts()).length).toBe(baselineStarts);

  // After a real server restart the pinned and unpinned saved rows keep their places and no saved file is resumed.
  await history.restart();
  await page.reload();
  await expect(shelfBody(page, 'top').locator(`[data-saved-session=${JSON.stringify(entry.alpha.path)}]`)).toHaveCount(1);
  await expect(savedRow(page, entry.alpha.path)).toHaveClass(/terminal-tab-pinned/);
  await expandSettled(page);
  await expect(shelfBody(page, 'settled').locator(`[data-saved-session=${JSON.stringify(entry.beta.path)}]`)).toHaveCount(1);
  await expect(savedRow(page, entry.beta.path)).not.toHaveClass(/terminal-tab-pinned/);
  await expect(savedRow(page, entry.gamma.path)).toHaveCount(0);
  const resumed = (await history.starts()).filter(start => start.args.some(arg => /alpha|beta|gamma/.test(arg)));
  expect(resumed).toEqual([]);
});

test('Saved thread remembered at the top survives non-preserving SIGINT shutdown across reload, fresh browser and restart', async ({ browser, page, history }) => {
  test.info().setTimeout(test.info().timeout + 180_000);
  await history.closeAllTabs();
  await history.writeSession('delta', 'Delta live unsettled', 'Question about delta');
  await history.writeSession('pinlive', 'Pinlive live pinned', 'Question about pinlive');
  await history.writeSession('topsaved', 'Topsaved unpinned', 'Question about topsaved');
  await history.writeSession('pinsaved', 'Pinsaved pinned', 'Question about pinsaved');
  await history.writeSession('omega', 'Omega unknown', 'Question about omega');
  const entry = Object.fromEntries((await history.catalog()).sessions.map(item => [item.id, item]));
  const inTop = (targetPage, path) => shelfBody(targetPage, 'top').locator(`[data-saved-session=${JSON.stringify(path)}]`);
  const inSettled = (targetPage, path) => shelfBody(targetPage, 'settled').locator(`[data-saved-session=${JSON.stringify(path)}]`);
  const liveIds = async () => (await history.api('/api/tabs')).tabs.map(tab => tab.id);
  const startsFor = async pattern => (await history.starts()).filter(start => start.args.some(arg => pattern.test(arg)));

  await openPage(page, history);
  await expandSettled(page);

  // Explicitly open delta and pinlive by clicking their titles, then Unsettle delta (unpinned) and Pin pinlive.
  await rowControl(savedRow(page, entry.delta.path)).click();
  await expect.poll(liveIds).toHaveLength(1);
  const [deltaTabId] = await liveIds();
  await history.knownLiveTab(deltaTabId);
  await waitForOrganizationPut(page, () => chooseFromMenu(page, liveRow(page, deltaTabId), 'Unsettle'));
  await expect(shelfBody(page, 'top').locator(`[data-sidebar-key=${JSON.stringify(`tab:${deltaTabId}`)}]`)).toHaveCount(1);
  await expect(liveRow(page, deltaTabId)).not.toHaveClass(/terminal-tab-pinned/);

  await rowControl(savedRow(page, entry.pinlive.path)).click();
  await expect.poll(liveIds).toHaveLength(2);
  const pinLiveTabId = (await liveIds()).find(id => id !== deltaTabId);
  await history.knownLiveTab(pinLiveTabId);
  await waitForOrganizationPut(page, () => chooseFromMenu(page, liveRow(page, pinLiveTabId), 'Pin'));
  await expect(shelfBody(page, 'top').locator(`[data-sidebar-key=${JSON.stringify(`tab:${pinLiveTabId}`)}]`)).toHaveCount(1);
  await expect(liveRow(page, pinLiveTabId)).toHaveClass(/terminal-tab-pinned/);

  // Keep topsaved (unpinned) and pinsaved (pinned) as saved top rows with zero launches.
  await waitForOrganizationPut(page, () => chooseFromMenu(page, savedRow(page, entry.topsaved.path), 'Unsettle'));
  await expect(inTop(page, entry.topsaved.path)).toHaveCount(1);
  await expect(savedRow(page, entry.topsaved.path)).not.toHaveClass(/terminal-tab-pinned/);

  await waitForOrganizationPut(page, () => chooseFromMenu(page, savedRow(page, entry.pinsaved.path), 'Pin'));
  await expect(inTop(page, entry.pinsaved.path)).toHaveCount(1);
  await expect(savedRow(page, entry.pinsaved.path)).toHaveClass(/terminal-tab-pinned/);

  expect(await startsFor(/topsaved|pinsaved|omega/)).toEqual([]);
  const beforeTabs = await history.api('/api/tabs');
  const beforeBoot = beforeTabs.organization.boot;
  expect(beforeTabs.tabs).toHaveLength(2);
  const startsBeforeRestart = (await history.starts()).length;

  // Send a true non-preserving SIGINT shutdown without calling closeAllTabs().
  await history.restart({ signal: 'SIGINT' });
  const afterTabs = await history.api('/api/tabs');
  const savedPaths = new Set(Object.values(entry).map(item => item.path));
  expect(afterTabs.organization.boot).not.toBe(beforeBoot);
  expect(afterTabs.tabs.filter(tab => tab.hasSavedSession || savedPaths.has(tab.sessionFile))).toEqual([]);
  expect((await history.starts()).slice(startsBeforeRestart).filter(start => start.args.some(arg => /delta|pinlive|topsaved|pinsaved|omega/.test(arg)))).toEqual([]);

  const assertPreserved = async targetPage => {
    await expect(inTop(targetPage, entry.delta.path)).toHaveCount(1);
    await expect(savedRow(targetPage, entry.delta.path)).not.toHaveClass(/terminal-tab-pinned/);
    await expect(rowControl(savedRow(targetPage, entry.delta.path))).toContainText('Saved');
    await expect(inTop(targetPage, entry.pinlive.path)).toHaveCount(1);
    await expect(savedRow(targetPage, entry.pinlive.path)).toHaveClass(/terminal-tab-pinned/);
    await expect(inTop(targetPage, entry.topsaved.path)).toHaveCount(1);
    await expect(savedRow(targetPage, entry.topsaved.path)).not.toHaveClass(/terminal-tab-pinned/);
    await expect(inTop(targetPage, entry.pinsaved.path)).toHaveCount(1);
    await expect(savedRow(targetPage, entry.pinsaved.path)).toHaveClass(/terminal-tab-pinned/);
    await expandSettled(targetPage);
    await expect(inSettled(targetPage, entry.omega.path)).toHaveCount(1);
    await expect(savedRow(targetPage, entry.omega.path)).not.toHaveClass(/terminal-tab-pinned/);
    for (const id of ['delta', 'pinlive', 'topsaved', 'pinsaved']) {
      await expect(inSettled(targetPage, entry[id].path)).toHaveCount(0);
    }
  };

  await reloadPage(page);
  await assertPreserved(page);
  await withFreshBrowser(browser, history, assertPreserved);

  // Close only the unrelated default blank startup tab to verify zero-tab persistence and explicit title reopen.
  expect(afterTabs.tabs.every(tab => !tab.hasSavedSession && !savedPaths.has(tab.sessionFile))).toBe(true);
  await history.closeAllTabs();
  const startsAtZeroTabs = (await history.starts()).length;
  await reloadPage(page);
  expect(await liveIds()).toEqual([]);
  await assertPreserved(page);
  expect((await history.starts()).length, 'remembering placement never launches Pi').toBe(startsAtZeroTabs);

  // Explicitly clicking the remembered top title reopens it at the top instead of settling it.
  await rowControl(savedRow(page, entry.delta.path)).click();
  await expect.poll(liveIds).toHaveLength(1);
  const [reopened] = await liveIds();
  await expect(shelfBody(page, 'top').locator(`[data-sidebar-key=${JSON.stringify(`tab:${reopened}`)}]`)).toHaveCount(1);
  await expect(shelfBody(page, 'settled').locator(`[data-sidebar-key=${JSON.stringify(`tab:${reopened}`)}]`)).toHaveCount(0);
  await expect(liveRow(page, reopened)).not.toHaveClass(/terminal-tab-pinned/);
});

test('explicit Close settles live pinned and top threads and clears pins across reload, fresh browser and restart', async ({ browser, page, history }) => {
  test.info().setTimeout(test.info().timeout + 180_000);
  await history.closeAllTabs();
  await history.writeSession('closeui', 'Close via menu', 'Question about UI close');
  await history.writeSession('closeapi', 'Close via server API', 'Question about API close');
  const entry = Object.fromEntries((await history.catalog()).sessions.map(item => [item.id, item]));
  const inTop = (targetPage, path) => shelfBody(targetPage, 'top').locator(`[data-saved-session=${JSON.stringify(path)}]`);
  const inSettled = (targetPage, path) => shelfBody(targetPage, 'settled').locator(`[data-saved-session=${JSON.stringify(path)}]`);
  const liveIds = async () => (await history.api('/api/tabs')).tabs.map(tab => tab.id);

  await openPage(page, history);
  const mutations = recordMutations(page);
  await expandSettled(page);

  // Open both saved threads live, Unsettle and Pin both in top.
  await rowControl(savedRow(page, entry.closeui.path)).click();
  await expect.poll(liveIds).toHaveLength(1);
  const [uiTabId] = await liveIds();
  await history.knownLiveTab(uiTabId);
  await waitForOrganizationPut(page, () => chooseFromMenu(page, liveRow(page, uiTabId), 'Unsettle'));
  await waitForOrganizationPut(page, () => chooseFromMenu(page, liveRow(page, uiTabId), 'Pin'));
  await expect(shelfBody(page, 'top').locator(`[data-sidebar-key=${JSON.stringify(`tab:${uiTabId}`)}]`)).toHaveCount(1);
  await expect(liveRow(page, uiTabId)).toHaveClass(/terminal-tab-pinned/);

  await rowControl(savedRow(page, entry.closeapi.path)).click();
  await expect.poll(liveIds).toHaveLength(2);
  const apiTabId = (await liveIds()).find(id => id !== uiTabId);
  await history.knownLiveTab(apiTabId);
  await waitForOrganizationPut(page, () => chooseFromMenu(page, liveRow(page, apiTabId), 'Unsettle'));
  await waitForOrganizationPut(page, () => chooseFromMenu(page, liveRow(page, apiTabId), 'Pin'));
  await expect(shelfBody(page, 'top').locator(`[data-sidebar-key=${JSON.stringify(`tab:${apiTabId}`)}]`)).toHaveCount(1);
  await expect(liveRow(page, apiTabId)).toHaveClass(/terminal-tab-pinned/);

  // Explicit Close from the UI menu and directly through POST /api/tabs/close both settle and clear pins.
  await chooseFromMenu(page, liveRow(page, uiTabId), 'Close terminal');
  await expect(liveRow(page, uiTabId)).toHaveCount(0);
  await expect(page.locator('#undoToast')).toBeVisible();
  expect(mutations.filter(item => item.pathname === '/api/tabs/close').map(item => item.body.ids)).toEqual([[uiTabId]]);

  await history.api('/api/tabs/close', { ids: [apiTabId], allowEmpty: true });
  expect(await liveIds()).toEqual([]);

  const assertSettledUnpinned = async targetPage => {
    await expandSettled(targetPage);
    for (const id of ['closeui', 'closeapi']) {
      await expect(inTop(targetPage, entry[id].path)).toHaveCount(0);
      await expect(inSettled(targetPage, entry[id].path)).toHaveCount(1);
      await expect(savedRow(targetPage, entry[id].path)).not.toHaveClass(/terminal-tab-pinned/);
    }
  };

  await reloadPage(page);
  await assertSettledUnpinned(page);
  await withFreshBrowser(browser, history, assertSettledUnpinned);

  const beforeBoot = (await history.api('/api/tabs')).organization.boot;
  const startsBeforeRestart = (await history.starts()).length;
  await history.restart({ signal: 'SIGINT' });
  expect((await history.api('/api/tabs')).organization.boot).not.toBe(beforeBoot);
  expect((await history.starts()).slice(startsBeforeRestart).filter(start => start.args.some(arg => /closeui|closeapi/.test(arg)))).toEqual([]);

  await reloadPage(page);
  await assertSettledUnpinned(page);
  await withFreshBrowser(browser, history, assertSettledUnpinned);
});

test('metadata-only Unsettle and Settle move saved rows with zero tabs and zero Pi launches', async ({ browser, page, history }) => {
  test.info().setTimeout(test.info().timeout + 120_000);
  await history.closeAllTabs();
  await history.writeSession('delta', 'Delta metadata top', 'Question about delta');
  await history.writeSession('omega', 'Omega settled', 'Question about omega');
  const entry = Object.fromEntries((await history.catalog()).sessions.map(item => [item.id, item]));
  const inTop = (targetPage, path) => shelfBody(targetPage, 'top').locator(`[data-saved-session=${JSON.stringify(path)}]`);
  const inSettled = (targetPage, path) => shelfBody(targetPage, 'settled').locator(`[data-saved-session=${JSON.stringify(path)}]`);
  const liveIds = async () => (await history.api('/api/tabs')).tabs.map(tab => tab.id);
  const baselineStarts = (await history.starts()).length;

  await openPage(page, history);
  const mutations = recordMutations(page);
  expect(await liveIds()).toEqual([]);
  await expect(shelfToggle(page, 'settled')).toContainText('2');
  await expandSettled(page);

  // Unsettle moves the saved row to top with zero live tabs and zero Pi launches.
  await rowControl(savedRow(page, entry.delta.path)).click({ button: 'right' });
  await expect(menu(page).getByRole('menuitem')).toHaveText(['Resume thread', 'Pin', 'Rename…', 'Unsettle', 'Delete session…']);
  await expect(menu(page).locator('[role="separator"]')).toHaveCount(1);
  await waitForOrganizationPut(page, () => menu(page).getByRole('menuitem', { name: 'Unsettle', exact: true }).click());
  await expect(menu(page)).toBeHidden();
  await expect(inTop(page, entry.delta.path)).toHaveCount(1);
  await expect(savedRow(page, entry.delta.path)).not.toHaveClass(/terminal-tab-pinned/);
  await expect(rowControl(savedRow(page, entry.delta.path))).toContainText('Saved');
  await expect(rowControl(savedRow(page, entry.delta.path))).toBeFocused();
  await expect(inSettled(page, entry.delta.path)).toHaveCount(0);
  await expect(shelfToggle(page, 'settled')).toContainText('1');
  expect(mutations).toEqual([]);
  expect(await liveIds()).toEqual([]);
  expect((await history.starts()).length).toBe(baselineStarts);

  const assertTopSaved = async targetPage => {
    await expect(inTop(targetPage, entry.delta.path)).toHaveCount(1);
    await expect(savedRow(targetPage, entry.delta.path)).not.toHaveClass(/terminal-tab-pinned/);
    await expect(rowControl(savedRow(targetPage, entry.delta.path))).toContainText('Saved');
    await expect(shelfToggle(targetPage, 'settled')).toContainText('1');
    await expandSettled(targetPage);
    await expect(inSettled(targetPage, entry.omega.path)).toHaveCount(1);
    await expect(inSettled(targetPage, entry.delta.path)).toHaveCount(0);
  };

  await reloadPage(page);
  await assertTopSaved(page);
  await withFreshBrowser(browser, history, assertTopSaved);
  expect((await history.starts()).length).toBe(baselineStarts);

  // Restart via SIGINT without any close call before testing preservation.
  const beforeBoot = (await history.api('/api/tabs')).organization.boot;
  await history.restart({ signal: 'SIGINT' });
  const afterRestartTabs = await history.api('/api/tabs');
  expect(afterRestartTabs.organization.boot).not.toBe(beforeBoot);
  expect((await history.starts()).slice(baselineStarts).filter(start => start.args.some(arg => /delta|omega/.test(arg)))).toEqual([]);
  expect(afterRestartTabs.tabs.every(tab => !tab.hasSavedSession && ![entry.delta.path, entry.omega.path].includes(tab.sessionFile))).toBe(true);
  await history.closeAllTabs();
  const startsBeforeTopActions = (await history.starts()).length;

  await reloadPage(page);
  await assertTopSaved(page);
  await withFreshBrowser(browser, history, assertTopSaved);

  // Top saved row exposes inline Settle, keeps current Open label without terminal Close, and Settle clears Pin with zero launches.
  await expect(savedRow(page, entry.delta.path).locator('[data-settlement-action="settle"] svg')).toBeVisible();
  await rowControl(savedRow(page, entry.delta.path)).click({ button: 'right' });
  await expect(menu(page).getByRole('menuitem')).toHaveText(['Resume thread', 'Pin', 'Rename…', 'Settle', 'Delete session…']);
  await expect(menu(page).locator('[role="separator"]')).toHaveCount(1);
  await waitForOrganizationPut(page, () => menu(page).getByRole('menuitem', { name: 'Pin', exact: true }).click());
  await expect(savedRow(page, entry.delta.path)).toHaveClass(/terminal-tab-pinned/);

  await expandSettled(page);
  await rowControl(savedRow(page, entry.delta.path)).click({ button: 'right' });
  await expect(menu(page).getByRole('menuitem')).toHaveText(['Resume thread', 'Unpin', 'Rename…', 'Settle', 'Delete session…']);
  await expect(menu(page).locator('[role="separator"]')).toHaveCount(1);
  await waitForOrganizationPut(page, () => menu(page).getByRole('menuitem', { name: 'Settle', exact: true }).click());
  await expect(inSettled(page, entry.delta.path)).toHaveCount(1);
  await expect(inTop(page, entry.delta.path)).toHaveCount(0);
  await expect(savedRow(page, entry.delta.path)).not.toHaveClass(/terminal-tab-pinned/);
  await expect(rowControl(savedRow(page, entry.delta.path))).toBeFocused();
  await expect(shelfToggle(page, 'settled')).toContainText('2');
  expect(await liveIds()).toEqual([]);
  expect((await history.starts()).length).toBe(startsBeforeTopActions);

  const assertSettledAfterAction = async targetPage => {
    await expect(shelfToggle(targetPage, 'settled')).toContainText('2');
    await expandSettled(targetPage);
    await expect(inSettled(targetPage, entry.delta.path)).toHaveCount(1);
    await expect(inTop(targetPage, entry.delta.path)).toHaveCount(0);
    await expect(savedRow(targetPage, entry.delta.path)).not.toHaveClass(/terminal-tab-pinned/);
  };

  await reloadPage(page);
  await assertSettledAfterAction(page);
  await withFreshBrowser(browser, history, assertSettledAfterAction);
  expect((await history.starts()).length).toBe(startsBeforeTopActions);
});

test('a zero-tab saved history view shows a rename made by another client without a reload', async ({ page, history }) => {
  test.info().setTimeout(test.info().timeout + 60_000);
  await history.closeAllTabs();
  await history.writeSession('beta', 'Beta saved', 'Question about beta');
  const entry = (await history.catalog()).sessions.find(item => item.id === 'beta');
  await openPage(page, history);
  await expandSettled(page);
  await expect(savedRow(page, entry.path).locator('.terminal-tab-title')).toHaveText('Beta saved');
  const reads = [];
  page.on('request', request => {
    if (request.method() === 'GET' && new URL(request.url()).pathname === '/api/tabs/history') reads.push(Date.now());
  });
  // Another client renames it; this view has no tab and so no event stream.
  await history.api('/api/tabs/history/rename', { name: 'Beta renamed elsewhere', sessionPath: entry.path, sessionId: 'beta', revision: entry.revision });
  await expect(savedRow(page, entry.path).locator('.terminal-tab-title')).toHaveText('Beta renamed elsewhere', { timeout: 25_000 });
  expect((await history.api('/api/tabs')).tabs).toEqual([]);
  // A settled version reads history again only when it moves.
  const settledReads = reads.length;
  await page.waitForTimeout(16_000);
  expect(reads.length - settledReads, 'no repeated catalog reads after the version settled').toBe(0);
});

test('a selected draft sees history changes from another client with one idle terminal', async ({ page, history }) => {
  test.info().setTimeout(test.info().timeout + 45_000);
  await history.writeSession('beta', 'Beta saved', 'Question about beta');
  const entry = (await history.catalog()).sessions.find(item => item.id === 'beta');
  const { tabs } = await history.api('/api/tabs');
  expect(tabs).toHaveLength(1);
  // The rename must run with an idle terminal whose ownership Pi has reported.
  await history.knownLiveTab(tabs[0].id);
  await openPage(page, history);
  await expandSettled(page);
  const title = savedRow(page, entry.path).locator('.terminal-tab-title');
  await expect(title).toHaveText('Beta saved');
  await page.locator('#newTabButton').click();
  await page.locator('#newThreadList').getByRole('option', { name: /No project/ }).click();
  await page.locator('#promptInput').fill('Keep this draft');
  await expect(rowControl(liveRow(page, tabs[0].id))).toHaveAttribute('aria-selected', 'false');
  await history.api('/api/tabs/history/rename', { name: 'Changed during draft', sessionPath: entry.path, sessionId: 'beta', revision: entry.revision });
  await expect(title).toHaveText('Changed during draft', { timeout: 25_000 });
  await expect(page.locator('#promptInput')).toHaveValue('Keep this draft');
  expect((await history.api('/api/tabs')).tabs.map(tab => tab.id)).toEqual([tabs[0].id]);
});

test('manual rename of a saved conversation with zero tabs refreshes history a bounded number of times', async ({ page, history }) => {
  test.info().setTimeout(test.info().timeout + 60_000);
  await history.closeAllTabs();
  const file = await history.writeSession('beta', 'Beta saved', 'Question about beta');
  const entry = (await history.catalog()).sessions.find(item => item.id === 'beta');
  const baselineStarts = (await history.starts()).length;
  await openPage(page, history);
  const mutations = recordMutations(page);
  await expandSettled(page);

  await chooseFromMenu(page, savedRow(page, entry.path), 'Rename…');
  const rename = page.getByRole('dialog', { name: 'Rename thread' });
  await expect(rename.getByRole('textbox')).toHaveValue('Beta saved');
  await rename.getByRole('textbox').fill('Beta renamed by hand');
  await rename.getByRole('button', { name: 'Save' }).click();
  await expect(rename).toBeHidden();
  await expect(savedRow(page, entry.path).locator('.terminal-tab-title')).toHaveText('Beta renamed by hand');
  expect(mutations).toEqual([{
    pathname: '/api/tabs/history/rename',
    body: { name: 'Beta renamed by hand', sessionPath: entry.path, sessionId: 'beta', revision: entry.revision },
  }]);
  const renamed = (await history.catalog()).sessions.find(item => item.id === 'beta');
  expect(renamed.title).toBe('Beta renamed by hand');
  expect(renamed.revision).not.toBe(entry.revision);
  await expect(stat(file)).resolves.toBeTruthy();
  expect((await history.api('/api/tabs')).tabs).toEqual([]);
  expect((await history.starts()).length).toBe(baselineStarts);

  // The rename advances historyVersion. Without a tab poll to catch up, a stale
  // comparison must not turn every render into another full catalog request.
  const reads = [];
  page.on('request', request => {
    if (request.method() === 'GET' && new URL(request.url()).pathname === '/api/tabs/history') reads.push(Date.now());
  });
  await page.waitForTimeout(4_000);
  expect(reads.length, `GET /api/tabs/history requests in 4 s after one rename: ${reads.length}`).toBeLessThanOrEqual(3);
  // A settled catalog keeps the Delete permission it advertises.
  await rowControl(savedRow(page, entry.path)).click({ button: 'right' });
  await expect(menu(page).getByRole('menuitem')).toHaveText(['Resume thread', 'Pin', 'Rename…', 'Unsettle', 'Delete session…']);
  await page.keyboard.press('Escape');
});

test('live close from Settled keeps one Saved row, deleting it retires Undo, and live delete needs no prior close', async ({ page, history }) => {
  test.info().setTimeout(test.info().timeout + 120_000);
  const files = {
    closing: await history.writeSession('closing', 'Close me from Settled', 'Question about closing'),
    live: await history.writeSession('livedel', 'Delete me while open', 'Question about deletion'),
  };
  const [keeper] = (await history.api('/api/tabs')).tabs;
  expect(keeper).toBeTruthy();
  const catalog = await history.catalog();
  const entry = Object.fromEntries(catalog.sessions.map(item => [item.id, item]));
  const closingTab = (await history.api('/api/tabs/history', { sessionPath: entry.closing.path, sessionId: 'closing' })).tab;
  const liveTab = (await history.api('/api/tabs/history', { sessionPath: entry.livedel.path, sessionId: 'livedel' })).tab;
  await history.knownLiveTab(closingTab.id);
  await history.knownLiveTab(liveTab.id);
  const closingBytes = await readFile(files.closing);
  const baselineStarts = (await history.starts()).length;

  await openPage(page, history);
  const mutations = recordMutations(page);
  for (const id of [keeper.id, closingTab.id, liveTab.id]) await expect(liveRow(page, id)).toHaveCount(1);
  await rowControl(liveRow(page, keeper.id)).click();
  await page.locator('#promptInput').fill('Draft in the unrelated thread');

  // Settle, then close from Settled: one fewer live tab, byte-identical history, exactly one Saved row.
  // A conversation resumed from saved history may already start in Settled; settle it explicitly otherwise.
  await expandSettled(page);
  const settleButton = shelfBody(page, 'top').locator(`[data-tab-id="${closingTab.id}"] [data-settlement-action="settle"]`);
  if (await settleButton.count()) await settleButton.click();
  await expect(shelfBody(page, 'settled').locator(`[data-tab-id="${closingTab.id}"]`)).toHaveCount(1);
  await chooseFromMenu(page, liveRow(page, closingTab.id), 'Close terminal');
  await expect(liveRow(page, closingTab.id)).toHaveCount(0);
  await expect(shelfBody(page, 'settled').locator(`[data-saved-session=${JSON.stringify(entry.closing.path)}]`)).toHaveCount(1);
  await expect(page.locator('#tabBar [data-saved-session]')).toHaveCount(1);
  await expect(page.locator('#undoToast')).toBeVisible();
  await expect(page.locator('#undoToastMessage')).toContainText('Closed Close me from Settled');
  expect((await history.api('/api/tabs')).tabs.map(tab => tab.id).sort()).toEqual([keeper.id, liveTab.id].sort());
  expect(await readFile(files.closing)).toEqual(closingBytes);
  const close = mutations.filter(item => item.pathname === '/api/tabs/close');
  expect(close).toHaveLength(1);
  expect(close[0].body.ids).toEqual([closingTab.id]);

  // Deleting the closed conversation while its Undo is offered retires the Undo.
  await chooseFromMenu(page, savedRow(page, entry.closing.path), 'Delete session…');
  await expect(page.locator('#confirmationSummary')).toContainText('Delete the saved conversation in');
  await expect(page.locator('#undoToast')).toBeVisible();
  await page.locator('#confirmationConfirmButton').click();
  await expect(savedRow(page, entry.closing.path)).toHaveCount(0);
  await expect(page.locator('#undoToast')).toBeHidden();
  await expect(stat(files.closing)).rejects.toMatchObject({ code: 'ENOENT' });
  const staleUndo = await history.raw('/api/tabs/reopen', { id: closingTab.id });
  expect(staleUndo.status, JSON.stringify(staleUndo.json)).toBe(404);
  await expect(stat(files.closing)).rejects.toMatchObject({ code: 'ENOENT' });

  // Direct delete of an open, idle conversation: one dialog, no separate close.
  await chooseFromMenu(page, liveRow(page, liveTab.id), 'Delete session…');
  await expect(page.locator('#confirmationSummary')).toContainText('Close the terminal and delete the conversation in');
  await expect(page.locator('#confirmationAffected')).toContainText('Delete me while open');
  await expect(page.locator('#confirmationConfirmButton')).toHaveText('Delete session');
  const closesBefore = mutations.filter(item => item.pathname === '/api/tabs/close').length;
  await page.locator('#confirmationConfirmButton').click();
  await expect(liveRow(page, liveTab.id)).toHaveCount(0);
  await expect(savedRow(page, entry.livedel.path)).toHaveCount(0);
  const liveDelete = mutations.filter(item => item.pathname === '/api/tabs/history/delete').at(-1);
  expect(liveDelete.body).toMatchObject({ confirmed: true, sessionPath: entry.livedel.path, sessionId: 'livedel', tabId: liveTab.id });
  expect(liveDelete.body.actionToken).toMatch(/^a1\./);
  expect(mutations.filter(item => item.pathname === '/api/tabs/close')).toHaveLength(closesBefore);
  await expect(stat(files.live)).rejects.toMatchObject({ code: 'ENOENT' });
  expect((await readdir(history.trashDir)).sort()).toEqual([basename(files.closing), basename(files.live)].sort());

  // Sidebar, server and the unrelated thread all agree; nothing was started.
  expect((await history.api('/api/tabs')).tabs.map(tab => tab.id)).toEqual([keeper.id]);
  expect((await history.catalog()).sessions).toEqual([]);
  await expect(page.locator('#tabBar [data-saved-session]')).toHaveCount(0);
  await expect(liveRow(page, keeper.id)).toHaveCount(1);
  await expect(page.locator('#promptInput')).toHaveValue('Draft in the unrelated thread');
  expect(mutations.some(item => ['/api/tabs', '/api/tabs/history', '/api/tabs/reopen', '/api/prompt'].includes(item.pathname))).toBe(false);
  expect((await history.starts()).length).toBe(baselineStarts);
});

test('cancelling Delete from the keyboard returns focus to the live or saved row and deletes nothing', async ({ page, history }) => {
  await history.writeSession('focuslive', 'Keep focus when open', 'Question about focus');
  const savedFile = await history.writeSession('focussaved', 'Keep focus when saved', 'Question about saved focus');
  const entry = Object.fromEntries((await history.catalog()).sessions.map(item => [item.id, item]));
  const liveTab = (await history.api('/api/tabs/history', { sessionPath: entry.focuslive.path, sessionId: 'focuslive' })).tab;
  await history.knownLiveTab(liveTab.id);
  const savedBytes = await readFile(savedFile);

  await openPage(page, history);
  await expandSettled(page);
  const mutations = recordMutations(page);
  const deleteRequests = () => mutations.filter(item => /delete/.test(item.pathname));

  async function cancelDeleteFromKeyboard(row, cancel) {
    await rowControl(row).focus();
    await page.keyboard.press('Shift+F10');
    await expect(menu(page)).toBeVisible();
    await page.keyboard.press('End');
    await expect(menu(page).getByRole('menuitem', { name: 'Delete session…', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(confirmation(page)).toBeVisible();
    await expect(page.locator('#confirmationCancelButton')).toBeFocused();
    await cancel();
    await expect(confirmation(page)).toBeHidden();
    // Activity polls redraw the sidebar; focus must follow the row, not stay on a replaced node.
    await expect(rowControl(row)).toBeFocused();
    await page.waitForTimeout(1500);
    await expect(rowControl(row)).toBeFocused();
    await expect(menu(page)).toBeHidden();
  }

  const live = liveRow(page, liveTab.id);
  const saved = savedRow(page, entry.focussaved.path);
  await expect(live).toHaveCount(1);
  await expect(saved).toHaveCount(1);
  await cancelDeleteFromKeyboard(live, () => page.keyboard.press('Escape'));
  await cancelDeleteFromKeyboard(live, () => page.locator('#confirmationCancelButton').click());
  await cancelDeleteFromKeyboard(saved, () => page.keyboard.press('Escape'));
  await cancelDeleteFromKeyboard(saved, () => page.locator('#confirmationCancelButton').click());

  expect(deleteRequests()).toEqual([]);
  expect(mutations).toEqual([]);
  await expect(live).toHaveCount(1);
  expect(await readFile(savedFile)).toEqual(savedBytes);
  expect((await history.api('/api/tabs')).tabs.some(tab => tab.id === liveTab.id)).toBe(true);
});

// ----- Rename with an explicit AI suggestion ---------------------------------
// Rename itself goes through the real server. Only the suggestion response is
// stubbed in the browser, so no model is configured or called; the stub records
// exactly what the page sends.
async function stubSuggestions(page, title) {
  const sent = [];
  await page.route('**/api/tabs/history/suggest-title', route => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true, data: { title } } });
  });
  return sent;
}

/** The page stores its own layout, but asking for a title must not configure a summary model. */
async function expectNoSummarySettings(history) {
  await expect(stat(join(history.root, 'home', '.pi', 'agent', 'session-summary.json'))).rejects.toMatchObject({ code: 'ENOENT' });
  expect(await readFile(join(history.root, 'settings.json'), 'utf8')).not.toMatch(/summary|suggest|Stub|redirect/i);
}

const renameDialog = page => page.getByRole('dialog', { name: 'Rename thread' });

test('Rename suggestions for saved and live threads fill an editable preview that only Save applies', async ({ page, history }) => {
  test.info().setTimeout(test.info().timeout + 90_000);
  await history.writeSession('beta', 'Beta saved', 'Question about beta');
  await history.writeSession('livesrc', 'Live source', 'Question about the live thread');
  const entry = Object.fromEntries((await history.catalog()).sessions.map(item => [item.id, item]));
  const opened = (await history.api('/api/tabs/history', { sessionPath: entry.livesrc.path, sessionId: 'livesrc' })).tab;
  const live = await history.knownLiveTab(opened.id);
  const tabIds = (await history.api('/api/tabs')).tabs.map(tab => tab.id).sort();
  const baselineStarts = (await history.starts()).length;

  await openPage(page, history);
  const mutations = recordMutations(page);
  const suggested = await stubSuggestions(page, 'Stub suggested title');
  await page.locator('#promptInput').fill('Composer text that must stay local');
  await expandSettled(page);

  // Saved thread without a terminal: nothing leaves before Suggest, the preview
  // replaces typed text, Restore brings it back, and the edited preview saves.
  await chooseFromMenu(page, savedRow(page, entry.beta.path), 'Rename…');
  const dialog = renameDialog(page);
  const input = dialog.getByRole('textbox');
  await expect(input).toHaveValue('Beta saved');
  await expect(dialog.locator('.session-rename-disclosure')).toContainText('excerpt of your own messages');
  await input.fill('My typed title');
  expect(suggested).toEqual([]);
  await dialog.getByRole('button', { name: 'Suggest with AI' }).click();
  await expect(input).toHaveValue('Stub suggested title');
  expect(suggested).toEqual([{ sessionPath: entry.beta.path, sessionId: 'beta', revision: entry.beta.revision }]);
  expect(mutations.filter(item => item.pathname === '/api/tabs/history/rename')).toEqual([]);
  expect((await history.catalog()).sessions.find(item => item.id === 'beta').title).toBe('Beta saved');
  await dialog.getByRole('button', { name: 'Restore my title' }).click();
  await expect(input).toHaveValue('My typed title');
  await dialog.getByRole('button', { name: 'Suggest with AI' }).click();
  await expect(input).toHaveValue('Stub suggested title');
  await input.fill('Stub suggested title, edited');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(savedRow(page, entry.beta.path).locator('.terminal-tab-title')).toHaveText('Stub suggested title, edited');
  expect(mutations.filter(item => item.pathname === '/api/tabs/history/rename')).toEqual([{
    pathname: '/api/tabs/history/rename',
    body: { name: 'Stub suggested title, edited', sessionPath: entry.beta.path, sessionId: 'beta', revision: entry.beta.revision },
  }]);
  expect((await history.catalog()).sessions.find(item => item.id === 'beta').title).toBe('Stub suggested title, edited');

  // Live thread: the suggestion names only this tab, Cancel discards the
  // preview, and a manual title still saves through the live tab.
  const renames = () => mutations.filter(item => item.pathname === '/api/tabs/history/rename');
  await chooseFromMenu(page, liveRow(page, live.id), 'Rename…');
  await expect(input).toHaveValue('Live source');
  await dialog.getByRole('button', { name: 'Suggest with AI' }).click();
  await expect(input).toHaveValue('Stub suggested title');
  expect(suggested).toHaveLength(3);
  expect(suggested[2]).toEqual({ tabId: live.id, actionToken: expect.stringMatching(/^a1\./) });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  expect(renames()).toHaveLength(1);
  expect((await history.api('/api/tabs')).tabs.find(tab => tab.id === live.id).title).toBe('Live source');

  await chooseFromMenu(page, liveRow(page, live.id), 'Rename…');
  await input.fill('Live renamed by hand');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(liveRow(page, live.id).locator('.terminal-tab-title')).toHaveText('Live renamed by hand');
  expect(renames()).toHaveLength(2);
  expect(renames()[1].body).toEqual({ name: 'Live renamed by hand', tabId: live.id, actionToken: expect.stringMatching(/^a1\./) });
  await expect.poll(async () => (await history.api('/api/tabs')).tabs.find(tab => tab.id === live.id).title).toBe('Live renamed by hand');
  await expect.poll(async () => (await history.catalog()).sessions.find(item => item.id === 'livesrc')?.title).toBe('Live renamed by hand');

  // No suggestion carried composer text, and nothing was launched, opened, sent or configured.
  expect(suggested).toHaveLength(3);
  expect(JSON.stringify(suggested)).not.toContain('Composer text');
  const other = mutations.filter(item => !['/api/tabs/history/rename', '/api/tabs/history/suggest-title'].includes(item.pathname));
  expect(other, 'only the two renames mutate').toEqual([]);
  expect((await history.api('/api/tabs')).tabs.map(tab => tab.id).sort()).toEqual(tabIds);
  expect((await history.starts()).length).toBe(baselineStarts);
  await expectNoSummarySettings(history);
  await expect(page.locator('#promptInput')).toHaveValue('Composer text that must stay local');
});

test('Rename suggestion for an unsent draft sends its text only on request and saves the title locally', async ({ page, history }) => {
  test.info().setTimeout(test.info().timeout + 60_000);
  const tabIds = (await history.api('/api/tabs')).tabs.map(tab => tab.id);
  await openPage(page, history);
  const baselineStarts = (await history.starts()).length;
  const mutations = recordMutations(page);
  const suggested = await stubSuggestions(page, 'Login redirect draft');

  await page.locator('#newTabButton').click();
  await page.locator('#newThreadList').getByRole('option', { name: /No project/ }).click();
  await page.locator('#promptInput').fill('Fix the   login\nredirect loop');
  // Leaving the draft keeps it as a sidebar row with its unsent text.
  await page.locator('.focused-brand').click();
  const draft = shelfBody(page, 'top').locator('[data-draft-id]');
  await expect(draft).toHaveCount(1);
  const draftKey = await draft.getAttribute('data-sidebar-key');

  await chooseFromMenu(page, draft, 'Rename…');
  const dialog = renameDialog(page);
  const input = dialog.getByRole('textbox');
  const original = await input.inputValue();
  await expect(dialog.locator('.session-rename-disclosure')).toContainText('excerpt of this draft');
  expect(suggested, 'typing and opening Rename send nothing').toEqual([]);
  await dialog.getByRole('button', { name: 'Suggest with AI' }).click();
  await expect(input).toHaveValue('Login redirect draft');
  expect(suggested).toEqual([{ draftText: 'Fix the login redirect loop' }]);
  await dialog.getByRole('button', { name: 'Restore my title' }).click();
  await expect(input).toHaveValue(original);
  await dialog.getByRole('button', { name: 'Suggest with AI' }).click();
  await expect(input).toHaveValue('Login redirect draft');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(keyed(page, draftKey).locator('.terminal-tab-title')).toHaveText('Login redirect draft');

  // A draft title stays in this browser: no server rename, terminal or launch.
  expect(suggested).toHaveLength(2);
  expect(mutations.filter(item => item.pathname !== '/api/tabs/history/suggest-title')).toEqual([]);
  await page.reload();
  await expect(keyed(page, draftKey).locator('.terminal-tab-title')).toHaveText('Login redirect draft');
  expect((await history.api('/api/tabs')).tabs.map(tab => tab.id)).toEqual(tabIds);
  expect((await history.starts()).length).toBe(baselineStarts);
  await expectNoSummarySettings(history);
});
