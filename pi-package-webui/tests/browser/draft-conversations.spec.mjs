import { expect } from '@playwright/test';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from './empty-startup-fixture.mjs';

const workspaceDraftStorageKey = 'pi-webui-workspace-drafts-v1';
const legacyDraftStorageKey = 'pi-webui-draft-conversations-v1';
test.use({ video: 'off', serviceWorkers: 'block', viewport: { width: 1440, height: 900 } });

async function readScopedWorkspaceDrafts(page, fixture) {
  const { organization } = await fixture.api('/api/tabs');
  expect(organization?.catalogId, 'scoped organization catalogId').toBeTruthy();
  expect(organization?.workspaceId, 'scoped organization workspaceId').toBeTruthy();
  const raw = await page.evaluate(key => localStorage.getItem(key), workspaceDraftStorageKey);
  const legacyRaw = await page.evaluate(key => localStorage.getItem(key), legacyDraftStorageKey);
  expect(raw, 'scoped workspace draft storage').not.toBeNull();
  const doc = JSON.parse(raw);
  expect(doc.version).toBe(2);
  const catalog = doc.catalogs?.[organization.catalogId];
  expect(catalog, `catalog ${organization.catalogId}`).toBeTruthy();
  const workingCopy = catalog.workingCopies?.[organization.workspaceId];
  expect(workingCopy, `working copy ${organization.workspaceId}`).toBeTruthy();
  const draftVersions = catalog.draftVersions || {};
  const records = (workingCopy.draftRefs || []).map(refId => {
    expect(draftVersions[refId], `draftVersions[${refId}]`).toBeTruthy();
    return draftVersions[refId];
  });
  return { raw, legacyRaw, doc, organization, catalog, workingCopy, draftVersions, records };
}

async function stripOrganizationSupport(page) {
  await page.route(/\/api\/(tabs|workspaces)(\?|$)/, async route => {
    const response = await route.fetch();
    const json = await response.json();
    if (json?.data && typeof json.data === 'object') {
      delete json.data.organization;
      delete json.data.automaticDraft;
      if (Array.isArray(json.data.tabs)) {
        for (const tab of json.data.tabs) delete tab.organizationTarget;
      }
      if (json.data.tab && typeof json.data.tab === 'object') {
        delete json.data.tab.organizationTarget;
      }
    }
    await route.fulfill({ response, json });
  });
}

async function ready(page, fixture) {
  await page.addInitScript(() => localStorage.setItem('pi-webui-shell-preferences-v1', JSON.stringify({ v: 1, desktopLayout: 'focused' })));
  await page.goto(fixture.baseURL);
  await expect(page.locator('#emptyStartTitle')).toHaveText('Start a conversation');
  await expect(page.locator('#promptInput')).toBeEditable();
}

async function capture(page, info, name) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true });
  await info.attach(name, { path, contentType: 'image/png' });
}

function track(page) {
  const requests = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/')) requests.push({ path: url.pathname, tab: url.searchParams.get('tab'), method: request.method(), body: request.postData() });
  });
  return requests;
}

async function promote(page, fixture, text) {
  await page.locator('#promptInput').fill(text);
  await page.locator('#sendButton').click();
  await expect.poll(async () => (await fixture.commands()).filter(item => item.type === 'prompt' && item.message === text.trim()).length).toBe(1);
  const tabs = (await fixture.api('/api/tabs')).tabs;
  return tabs.at(-1);
}

async function holdCreation(page) {
  let created;
  let release;
  const pending = new Promise(resolve => { created = resolve; });
  const released = new Promise(resolve => { release = resolve; });
  let held = false;
  await page.route('**/api/tabs', async route => {
    if (route.request().method() !== 'POST' || held) return route.continue();
    held = true;
    const response = await route.fetch();
    created((await response.json()).data.tab);
    await Promise.race([released, delay(5000)]);
    await route.fulfill({ response });
  });
  return { created: pending, release };
}

// Compact sidebar drafts have no close button; Discard lives in the row's context menu.
async function discardDraft(page, row) {
  await row.getByRole('tab').click({ button: 'right' });
  await page.getByRole('menu').getByRole('menuitem', { name: 'Discard draft…' }).click();
  await page.locator('#confirmationDialog').getByRole('button', { name: 'Discard draft', exact: true }).click();
}

/** Compact left navigation renders the shelves; Classic and top tabs do not. */
async function usesCompactSidebar(page) {
  const compact = await page.locator('#tabBar .session-shelves').count() > 0;
  await expect(page.locator('#tabBar')).toHaveClass(compact ? /has-session-shelves/ : /^(?!.*has-session-shelves)/);
  return compact;
}

/** Long draft titles must ellipsize inside the row, keeping the pin marker and metadata within the button's content box. */
async function expectDraftRowBounded(row, { pinned }) {
  const geometry = await row.locator('.terminal-tab-button').evaluate(button => {
    const style = getComputedStyle(button);
    const outer = button.getBoundingClientRect();
    const left = outer.left + parseFloat(style.paddingLeft);
    const right = outer.right - parseFloat(style.paddingRight);
    const box = selector => {
      const rect = button.querySelector(selector)?.getBoundingClientRect();
      return rect ? { left: rect.left, right: rect.right, width: rect.width } : null;
    };
    const title = button.querySelector('.terminal-tab-title');
    return {
      left, right,
      titleRow: box('.terminal-tab-title-row'),
      title: box('.terminal-tab-title'),
      marker: box('.terminal-tab-pin-marker'),
      meta: box('.terminal-tab-meta'),
      titleTruncated: title.scrollWidth > title.clientWidth,
    };
  });
  const inside = (rect, name) => {
    expect(rect, name).not.toBeNull();
    expect(rect.left, `${name} left`).toBeGreaterThanOrEqual(geometry.left - 0.5);
    expect(rect.right, `${name} right`).toBeLessThanOrEqual(geometry.right + 0.5);
  };
  inside(geometry.titleRow, 'title row');
  inside(geometry.title, 'title');
  inside(geometry.meta, 'metadata');
  expect(geometry.titleTruncated, 'long title ellipsizes').toBe(true);
  if (pinned) {
    inside(geometry.marker, 'pin marker');
    expect(geometry.marker.width, 'pin marker keeps its size').toBeGreaterThan(0);
    expect(geometry.marker.left, 'pin marker follows the title').toBeGreaterThanOrEqual(geometry.title.right - 0.5);
    expect(geometry.marker.right, 'pin marker inside the title row').toBeLessThanOrEqual(geometry.titleRow.right + 0.5);
  } else expect(geometry.marker).toBeNull();
}

async function openNoProjectMenu(page) {
  await page.locator('#newTabButton').click();
  await page.locator('#newThreadList').getByRole('option', { name: /No project/ }).click();
}

test('blank openings allocate nothing; leaving text creates a top-list draft that resumes, reloads, and closes locally', async ({ page, emptyStartup }, info) => {
  const requests = track(page);
  await ready(page, emptyStartup);
  await page.locator('.focused-brand').click();
  await openNoProjectMenu(page);
  await expect(page.locator('[data-draft-id]')).toHaveCount(0);
  expect((await emptyStartup.api('/api/tabs')).tabs).toEqual([]);
  expect(await emptyStartup.starts()).toEqual([]);
  expect(await emptyStartup.ownedDirectories()).toEqual([]);
  await capture(page, info, 'empty-state-no-new-tabs');
  const original = 'Local draft before choosing a project\nsecond line λ';
  await page.locator('#promptInput').fill(original);
  await page.locator('.focused-brand').click();
  const row = page.locator('[data-session-shelf-body="top"] [data-draft-id]');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Draft · No project');
  await expect(row.locator('.terminal-tab-close')).toHaveCount(0);
  await expect(row.locator('[data-settlement-action], [data-tab-id], .terminal-tab-actions')).toHaveCount(0);
  await expect(page.locator('#promptInput')).toHaveValue('');
  await capture(page, info, 'saved-draft');
  // A narrower desktop window keeps the compact sidebar while forcing this long title to overflow.
  await page.setViewportSize({ width: 1090, height: 900 });
  await expectDraftRowBounded(row, { pinned: false });
  await row.getByRole('tab').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Pin', exact: true }).click();
  await expect(row.locator('.terminal-tab-pin-marker')).toBeVisible();
  await expectDraftRowBounded(row, { pinned: true });
  await expect(page.locator('#promptInput')).toHaveValue('');
  await row.getByRole('tab').click();
  await expect(page.locator('#promptInput')).toHaveValue(original);
  await page.locator('#promptInput').fill(`${original}\nedited after resume`);
  await capture(page, info, 'resume-draft');
  await page.reload();
  await expect(page.locator('#promptInput')).toHaveValue(`${original}\nedited after resume`);
  await expect(row).toHaveCount(1);
  await expect(row.locator('.terminal-tab-pin-marker')).toBeVisible();
  await discardDraft(page, row);
  await expect(row).toHaveCount(0);
  await expect(page.locator('#promptInput')).toHaveValue('');
  await page.reload();
  await expect(row).toHaveCount(0);
  expect((await emptyStartup.api('/api/tabs')).tabs).toEqual([]);
  expect(await emptyStartup.starts()).toEqual([]);
  expect(requests.filter(item => item.method !== 'GET' && !['/api/interface-preferences'].includes(item.path))).toEqual([]);
  expect(requests.filter(item => item.tab?.startsWith('draft:'))).toEqual([]);
});

test('saved draft promotes once to its real No Project session and disappears from local storage', async ({ page, emptyStartup }, info) => {
  const requests = track(page);
  await ready(page, emptyStartup);
  const text = '  Promote this saved draft\nwith its full text λ \n';
  await page.locator('#promptInput').fill(text);
  await page.locator('.focused-brand').click();
  const draftRow = page.locator('[data-draft-id]');
  await expect(draftRow).toHaveCount(1);
  const draftId = await draftRow.getAttribute('data-draft-id');
  expect(draftId).toMatch(/^draft:/);
  await page.getByRole('tab', { name: /^Draft: Promote this/ }).click();
  const before = await readScopedWorkspaceDrafts(page, emptyStartup);
  expect(before.legacyRaw).toBeNull();
  expect(before.workingCopy.draftRefs).toHaveLength(1);
  expect(before.records).toEqual([expect.objectContaining({ id: draftId, text })]);
  expect(before.records[0].cwd).toBeUndefined();
  expect(Object.keys(before.draftVersions)).toEqual(before.workingCopy.draftRefs);
  const tab = await promote(page, emptyStartup, text);
  expect(tab.workspaceKind).toBe('no-project');
  await expect(page.locator('[data-draft-id]')).toHaveCount(0);
  await expect(page.locator(`#tabBar [data-tab-id="${tab.id}"] .terminal-tab-button`)).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#promptInput')).toHaveValue('');
  const after = await readScopedWorkspaceDrafts(page, emptyStartup);
  expect(after.legacyRaw).toBeNull();
  expect(after.workingCopy.draftRefs).toEqual([]);
  expect(after.records).toEqual([]);
  expect(Object.keys(after.draftVersions)).toEqual([]);
  expect(after.catalog.disposedDrafts?.[draftId]).toEqual(expect.objectContaining({ reason: 'sent' }));
  expect(after.raw).not.toContain('Promote this saved draft');
  expect(requests.filter(item => item.path === '/api/tabs' && item.method === 'POST').map(item => JSON.parse(item.body))).toEqual([{ workspaceKind: 'no-project' }]);
  expect(requests.filter(item => item.path === '/api/prompt').map(item => item.tab)).toEqual([tab.id]);
  expect(JSON.parse(requests.find(item => item.path === '/api/prompt').body).message).toBe(text);
  expect(requests.filter(item => item.tab?.startsWith('draft:'))).toEqual([]);
  await capture(page, info, 'first-prompt-promotion');
  await page.reload();
  await expect(page.locator(`#tabBar [data-tab-id="${tab.id}"] .terminal-tab-button`)).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-draft-id]')).toHaveCount(0);
  await expect(page.locator('#promptInput')).toHaveValue('');
});

test('Home and + Thread leave existing sessions intact while selecting fresh blank client state', async ({ page, emptyStartup }) => {
  await ready(page, emptyStartup);
  const source = await promote(page, emptyStartup, 'Existing conversation');
  await page.locator('#promptInput').fill('Existing session composer');
  await page.locator('.focused-brand').click();
  await expect(page.locator('#promptInput')).toHaveValue('');
  await expect(page.locator('#emptyStartTitle')).toHaveText('Start a conversation');
  await page.locator('#promptInput').fill('First browser draft');
  await openNoProjectMenu(page);
  await expect(page.locator('#promptInput')).toHaveValue('');
  await expect(page.getByRole('tab', { name: 'Draft: First browser draft', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator('#promptInput')).toHaveValue('');
  await expect(page.locator('#emptyStartTitle')).toHaveText('Start a conversation');
  await page.locator(`#tabBar [data-tab-id="${source.id}"] .terminal-tab-button`).click();
  await expect(page.locator('#promptInput')).toHaveValue('Existing session composer');
  await page.getByRole('tab', { name: 'Draft: First browser draft', exact: true }).click();
  await expect(page.locator('#promptInput')).toHaveValue('First browser draft');
  expect((await emptyStartup.api('/api/tabs')).tabs.map(tab => tab.id)).toEqual([source.id]);
  expect(await emptyStartup.ownedDirectories()).toEqual([source.noProjectId]);
});

for (const mode of ['denied', 'failed writes', 'malformed', 'future']) test(`draft storage ${mode} is exposed and memory edits remain reopenable`, async ({ page, emptyStartup }) => {
  const seededRaw = mode === 'malformed' ? '{invalid' : JSON.stringify({ version: 9, catalogs: {} });
  await page.addInitScript(({ mode, storageKey, seededRaw }) => {
    if (mode === 'denied') {
      Object.defineProperty(window, 'localStorage', { get() { throw new Error('Storage disabled for this browser'); } });
    } else if (mode === 'failed writes') {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key === storageKey) throw new Error('Draft quota exceeded');
        return original.call(this, key, value);
      };
    } else {
      localStorage.setItem(storageKey, seededRaw);
    }
  }, { mode, storageKey: workspaceDraftStorageKey, seededRaw });
  if (mode === 'denied') {
    await page.goto(emptyStartup.baseURL);
    // Without storage the browser cannot remember a layout answer, so the
    // first-visit layout question appears. Close it without saving, as a user
    // would; the app then keeps its default shell.
    const layoutChoice = page.locator('#layoutChoiceDialog');
    await expect(layoutChoice).toBeVisible();
    await layoutChoice.getByRole('button', { name: 'Close without saving' }).click();
    await expect(layoutChoice).toBeHidden();
    // Storage-denied startup falls back to the default shell; the composer and
    // canonical roster remain the same owners in both layouts.
    await expect(page.locator('#emptyStartTitle')).toHaveText('Start a conversation');
    await expect(page.locator('#draftStorageStatus')).toBeVisible();
    await expect(page.locator('#promptInput')).toBeEditable();
  } else await ready(page, emptyStartup);
  const text = `Keep this ${mode} draft`;
  await page.locator('#promptInput').fill(text);
  if (mode === 'denied') {
    // The focused brand is absent in the classic fallback layout.
    await openNoProjectMenu(page);
  } else await page.locator('.focused-brand').click();
  const expectedStatus = mode === 'failed writes'
    ? /Workspace drafts could not be saved\. Draft quota exceeded/
    : /Workspace drafts could not be loaded\./;
  await expect(page.locator('#draftStorageStatus')).toContainText(expectedStatus);
  await expect(page.locator('#draftStorageStatus .draft-storage-recovery-text')).toHaveValue(new RegExp(text));
  await page.getByRole('tab', { name: `Draft: ${text}`, exact: true }).click();
  await expect(page.locator('#promptInput')).toHaveValue(text);
  expect((await emptyStartup.api('/api/tabs')).tabs).toEqual([]);
  if (mode === 'failed writes') {
    expect(await page.evaluate(key => localStorage.getItem(key), workspaceDraftStorageKey)).toBeNull();
  } else if (mode === 'malformed' || mode === 'future') {
    const raw = await page.evaluate(key => localStorage.getItem(key), workspaceDraftStorageKey);
    expect(raw).toBe(seededRaw);
    expect(await page.evaluate(key => localStorage.getItem(key), legacyDraftStorageKey)).toBeNull();
  }
});

test('unsupported organization context retains legacy v1 draft storage promotion and unreadable fallback', async ({ page, emptyStartup }) => {
  await stripOrganizationSupport(page);
  await ready(page, emptyStartup);
  const text = 'Legacy v1 promotion draft';
  await page.locator('#promptInput').fill(text);
  await page.locator('.focused-brand').click();
  await page.getByRole('tab', { name: `Draft: ${text}`, exact: true }).click();
  const before = JSON.parse(await page.evaluate(key => localStorage.getItem(key), legacyDraftStorageKey));
  expect(before.version).toBe(1);
  expect(before.records).toEqual([expect.objectContaining({ text })]);
  expect(await page.evaluate(key => localStorage.getItem(key), workspaceDraftStorageKey)).toBeNull();
  const tab = await promote(page, emptyStartup, text);
  expect(tab.workspaceKind).toBe('no-project');
  await expect(page.locator('[data-draft-id]')).toHaveCount(0);
  expect(JSON.parse(await page.evaluate(key => localStorage.getItem(key), legacyDraftStorageKey)).records).toEqual([]);
  expect(await page.evaluate(key => localStorage.getItem(key), workspaceDraftStorageKey)).toBeNull();
});

for (const mode of ['failed writes', 'malformed', 'future']) test(`unsupported organization context exposes legacy v1 ${mode} storage and keeps memory edits`, async ({ page, emptyStartup }) => {
  const seededRaw = mode === 'malformed' ? '{invalid' : JSON.stringify({ version: 9, records: [], activeId: null });
  await stripOrganizationSupport(page);
  await page.addInitScript(({ mode, storageKey, seededRaw }) => {
    if (mode === 'failed writes') {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key === storageKey) throw new Error('Draft quota exceeded');
        return original.call(this, key, value);
      };
    } else {
      localStorage.setItem(storageKey, seededRaw);
    }
  }, { mode, storageKey: legacyDraftStorageKey, seededRaw });
  await ready(page, emptyStartup);
  const text = `Keep legacy ${mode} draft`;
  await page.locator('#promptInput').fill(text);
  await page.locator('.focused-brand').click();
  const expectedStatus = mode === 'failed writes'
    ? /Browser drafts could not be saved\. Draft quota exceeded/
    : /Browser drafts could not be loaded\./;
  await expect(page.locator('#draftStorageStatus')).toContainText(expectedStatus);
  await page.getByRole('tab', { name: `Draft: ${text}`, exact: true }).click();
  await expect(page.locator('#promptInput')).toHaveValue(text);
  expect((await emptyStartup.api('/api/tabs')).tabs).toEqual([]);
  if (mode === 'failed writes') {
    expect(await page.evaluate(key => localStorage.getItem(key), legacyDraftStorageKey)).toBeNull();
  } else {
    expect(await page.evaluate(key => localStorage.getItem(key), legacyDraftStorageKey)).toBe(seededRaw);
  }
  expect(await page.evaluate(key => localStorage.getItem(key), workspaceDraftStorageKey)).toBeNull();
});

for (const navigation of ['selected', 'another blank']) test(`failed first dispatch retains captured and newer text after ${navigation}, retry reuses its real session`, async ({ page, emptyStartup }) => {
  await ready(page, emptyStartup);
  const hold = await holdCreation(page);
  const captured = 'Captured submission';
  await page.route('**/api/prompt?*', route => route.fulfill({ status: 503, json: { success: false, error: 'Dispatch unavailable' } }));
  await page.locator('#promptInput').fill(captured);
  await page.locator('#sendButton').click();
  const tab = await hold.created;
  await page.locator('#promptInput').fill('Newer edit');
  if (navigation === 'another blank') {
    await page.locator('.focused-brand').click();
    await page.locator('#promptInput').fill('Other blank stays selected');
  }
  hold.release();
  if (navigation === 'another blank') {
    await expect(page.getByText('Dispatch unavailable').first()).toBeAttached();
    await expect(page.locator('#promptInput')).toHaveValue('Other blank stays selected');
    await page.locator(`#tabBar [data-tab-id="${tab.id}"] .terminal-tab-button`).click();
  }
  await expect(page.locator('#promptInput')).toHaveValue(`${captured}\n\nNewer edit`);
  await expect(page.getByRole('tab', { name: 'Draft: Captured submission', exact: true })).toHaveCount(0);
  expect((await emptyStartup.api('/api/tabs')).tabs.map(item => item.id)).toEqual([tab.id]);
  await page.unroute('**/api/prompt?*');
  await page.locator('#sendButton').click();
  await expect.poll(async () => (await emptyStartup.commands()).filter(item => item.type === 'prompt' && item.message === `${captured}\n\nNewer edit`).length).toBe(1);
  expect((await emptyStartup.api('/api/tabs')).tabs).toHaveLength(1);
});

test('crossed promotion responses and newer navigation keep both exact server targets', async ({ page, emptyStartup }) => {
  await ready(page, emptyStartup);
  const hold = await holdCreation(page);
  await page.locator('#promptInput').fill('First delayed promotion');
  await page.locator('#sendButton').click();
  const first = await hold.created;
  await page.locator('.focused-brand').click();
  const second = await promote(page, emptyStartup, 'Second promotion');
  expect(second.id).not.toBe(first.id);
  await page.locator('#promptInput').fill('Newer real session draft');
  hold.release();
  await expect.poll(async () => (await emptyStartup.commands()).filter(item => item.type === 'prompt' && item.message === 'First delayed promotion').length).toBe(1);
  await expect(page.locator('#promptInput')).toHaveValue('Newer real session draft');
  await expect(page.locator(`#tabBar [data-tab-id="${second.id}"] .terminal-tab-button`)).toHaveAttribute('aria-selected', 'true');
  const commands = await emptyStartup.commands();
  expect(commands.find(item => item.message === 'First delayed promotion').cwd).toBe(first.cwd);
  expect(commands.find(item => item.message === 'Second promotion').cwd).toBe(second.cwd);
  expect((await emptyStartup.api('/api/tabs')).tabs).toHaveLength(2);
});

test('closing a pending draft never redirects its submitted prompt or revives its local entry', async ({ page, emptyStartup }) => {
  await ready(page, emptyStartup);
  const hold = await holdCreation(page);
  await page.locator('#promptInput').fill('Submitted before closing');
  await page.locator('#sendButton').click();
  const first = await hold.created;
  await page.locator('.focused-brand').click();
  await discardDraft(page, page.locator('[data-draft-id]').filter({ hasText: 'Submitted before closing' }));
  await page.locator('#promptInput').fill('Unrelated blank text');
  hold.release();
  await expect.poll(async () => (await emptyStartup.commands()).filter(item => item.type === 'prompt' && item.message === 'Submitted before closing').length).toBe(1);
  expect((await emptyStartup.commands()).find(item => item.message === 'Submitted before closing').cwd).toBe(first.cwd);
  await expect(page.locator('#promptInput')).toHaveValue('Unrelated blank text');
  await expect(page.getByRole('tab', { name: /^Draft: Submitted before/ })).toHaveCount(0);
});

test('deferred native selectors retain both the command and newer edits in their real session', async ({ page, emptyStartup }) => {
  await ready(page, emptyStartup);
  const hold = await holdCreation(page);
  await page.locator('#promptInput').fill('/name');
  await page.locator('#sendButton').click();
  const tab = await hold.created;
  await page.locator('#promptInput').fill('Newer unsent text');
  await page.locator('.focused-brand').click();
  hold.release();
  await expect(page.getByText(/Its command is saved in that conversation's draft\./).first()).toBeAttached();
  await expect(page.locator('#nativeCommandDialog')).not.toBeVisible();
  await page.locator(`#tabBar [data-tab-id="${tab.id}"] .terminal-tab-button`).click();
  await expect(page.locator('#promptInput')).toHaveValue('/name\n\nNewer unsent text');
  expect((await emptyStartup.commands()).filter(item => item.type === 'prompt' && item.message === '/name')).toEqual([]);
});

for (const width of [1200, 1024]) test(`draft actions stay visible and keyboard reachable at ${width}px`, async ({ page, emptyStartup }, info) => {
  await page.setViewportSize({ width, height: 768 });
  await ready(page, emptyStartup);
  await page.locator('#promptInput').fill('Draft with a long title that must truncate without covering its close action');
  if (await page.locator('.focused-brand').isVisible()) await page.locator('.focused-brand').click();
  else await openNoProjectMenu(page);
  const row = page.locator('#tabBar [data-draft-id]');
  const resume = row.getByRole('tab');
  await expect(resume).toBeInViewport();
  await resume.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#promptInput')).toHaveValue('Draft with a long title that must truncate without covering its close action');
  // The width decides the layout; check the controls of whichever one is shown.
  const close = row.locator('.terminal-tab-close');
  if (await usesCompactSidebar(page)) {
    await expect(close).toHaveCount(0);
    await resume.focus();
    await page.keyboard.press('Shift+F10');
    const discard = page.getByRole('menu').getByRole('menuitem', { name: 'Discard draft…' });
    await expect(discard).toBeInViewport();
    await capture(page, info, `narrow-draft-actions-${width}`);
    await discard.press('Enter');
    await page.locator('#confirmationDialog').getByRole('button', { name: 'Discard draft', exact: true }).press('Enter');
  } else {
    // Classic and top tabs keep the × control, reachable by keyboard.
    await expect(close).toBeInViewport();
    await close.focus();
    await expect(close).toBeFocused();
    await capture(page, info, `narrow-draft-actions-${width}`);
    await page.keyboard.press('Enter');
  }
  await expect(row).toHaveCount(0);
  expect((await emptyStartup.api('/api/tabs')).tabs).toEqual([]);
});
