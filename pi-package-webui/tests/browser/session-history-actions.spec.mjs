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

test('Saved thread remembered at the top stays there with zero tabs across reload and restart, and opening its title keeps it there', async ({ page, history }) => {
  test.info().setTimeout(test.info().timeout + 180_000);
  await history.closeAllTabs();
  await history.writeSession('delta', 'Delta at top', 'Question about delta');
  await history.writeSession('omega', 'Omega unknown', 'Question about omega');
  const entry = Object.fromEntries((await history.catalog()).sessions.map(item => [item.id, item]));
  const inTop = path => shelfBody(page, 'top').locator(`[data-saved-session=${JSON.stringify(path)}]`);
  const inSettled = path => shelfBody(page, 'settled').locator(`[data-saved-session=${JSON.stringify(path)}]`);
  const liveIds = async () => (await history.api('/api/tabs')).tabs.map(tab => tab.id);

  await openPage(page, history);
  await expandSettled(page);
  // Unsettle resumes the closed thread into the top list, unpinned.
  await chooseFromMenu(page, savedRow(page, entry.delta.path), 'Unsettle');
  await expect.poll(liveIds).toHaveLength(1);
  const [firstTab] = await liveIds();
  await expect(shelfBody(page, 'top').locator(`[data-sidebar-key=${JSON.stringify(`tab:${firstTab}`)}]`)).toHaveCount(1);

  // The terminal goes away without an explicit close in this browser, as after a restart.
  await history.closeAllTabs();
  await history.restart();
  // Startup opens a default blank terminal; close it so this view has zero tabs.
  await history.closeAllTabs();
  await page.reload();
  await expect(shelfBody(page, 'top')).toBeVisible();
  expect(await liveIds()).toEqual([]);
  const startsAfterRestart = (await history.starts()).length;
  await expect(inTop(entry.delta.path)).toHaveCount(1);
  await expect(savedRow(page, entry.delta.path)).not.toHaveClass(/terminal-tab-pinned/);
  await expect(rowControl(savedRow(page, entry.delta.path))).toContainText('Saved');
  await expandSettled(page);
  await expect(inSettled(entry.omega.path)).toHaveCount(1);
  await expect(inSettled(entry.delta.path)).toHaveCount(0);
  await page.reload();
  await expect(inTop(entry.delta.path)).toHaveCount(1);
  expect(await liveIds()).toEqual([]);
  expect((await history.starts()).length, 'remembering placement never launches Pi').toBe(startsAfterRestart);

  // Opening the title keeps the thread at the top instead of settling it.
  await rowControl(savedRow(page, entry.delta.path)).click();
  await expect.poll(liveIds).toHaveLength(1);
  const [reopened] = await liveIds();
  const reopenedRow = page.locator(`#tabBar [data-sidebar-key=${JSON.stringify(`tab:${reopened}`)}]`);
  await expect(shelfBody(page, 'top').locator(`[data-sidebar-key=${JSON.stringify(`tab:${reopened}`)}]`)).toHaveCount(1);
  await expect(shelfBody(page, 'settled').locator(`[data-sidebar-key=${JSON.stringify(`tab:${reopened}`)}]`)).toHaveCount(0);
  await expect(reopenedRow).toHaveCount(1);

  // Without a terminal again, the top row offers Settle, which moves it without launching Pi.
  await history.closeAllTabs();
  await page.reload();
  await expect(inTop(entry.delta.path)).toHaveCount(1);
  const startsBeforeSettle = (await history.starts()).length;
  await expect(savedRow(page, entry.delta.path).locator('[data-settlement-action="settle"] svg')).toBeVisible();
  await rowControl(savedRow(page, entry.delta.path)).click({ button: 'right' });
  await expect(menu(page).getByRole('menuitem')).toHaveText(['Resume thread', 'Pin', 'Rename…', 'Settle', 'Delete session…']);
  await menu(page).getByRole('menuitem', { name: 'Settle', exact: true }).click();
  await expandSettled(page);
  await expect(inSettled(entry.delta.path)).toHaveCount(1);
  await expect(inTop(entry.delta.path)).toHaveCount(0);
  expect(await liveIds()).toEqual([]);
  expect((await history.starts()).length).toBe(startsBeforeSettle);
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
