import { navigateFocused } from './focused-navigation-fixture.mjs';
import { expect } from '@playwright/test';
import { test } from './session-fixture.mjs';

test.use({ video: 'off', serviceWorkers: 'block', viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

const body = (page, section) => page.locator(`[data-session-shelf-body="${section}"]`);
const header = (page, section) => page.locator(`[data-session-shelf-toggle="${section}"]`);
const row = (page, id) => page.locator(`#tabBar [data-tab-id="${id}"]`);

async function openGroupMenu(page, section) {
  await body(page, section).locator('.terminal-tab-group-button').first().click({ button: 'right' });
  await expect(page.getByRole('menu')).toBeVisible();
}

async function ready(page, ownership, preferences = {}) {
  await page.addInitScript(prefs => {
    if (!localStorage.getItem('pi-webui-shell-preferences-v1')) localStorage.setItem('pi-webui-shell-preferences-v1', JSON.stringify({ v: 1, desktopLayout: 'focused', ...prefs }));
  }, preferences);
  const eventsReady = page.waitForResponse(
    resp => resp.request().method() === 'GET' && new URL(resp.url()).pathname === '/api/events' && resp.ok(),
  );
  const orgReady = page.waitForResponse(
    resp => resp.request().method() === 'GET' && new URL(resp.url()).pathname === '/api/session-organization' && resp.ok(),
  );
  await page.goto(ownership.baseURL);
  await Promise.all([eventsReady, orgReady]);
  await expect(page.locator('#eventLog')).toContainText('connected to ');
  await expect(page.locator('#promptInput')).toBeEnabled();
  await expect(page.locator('.focused-composer-model-value')).toContainText('fake-model');
  await expect(body(page, 'top')).toBeVisible();
  await expect(header(page, 'top')).toHaveCount(0);
}

async function openPhoneClassicDrawer(page) {
  await expect(page.locator('#promptInput')).toBeEnabled();
  await expect(page.locator('#tabBar .session-shelves')).toHaveCount(1);
  await expect(page.locator('#terminalTabsDrawerContent')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('#terminalTabsToggleButton')).toBeVisible();
  await page.locator('#terminalTabsToggleButton').click();
  await expect(page.locator('#terminalTabsDrawerContent')).toBeVisible();
}

async function settle(page, id) {
  const settleAck = page.waitForResponse(resp => {
    if (resp.request().method() !== 'PUT' || new URL(resp.url()).pathname !== '/api/session-organization') return false;
    try {
      return resp.request().postDataJSON()?.actions?.some(item => item?.action === 'settle') === true;
    } catch {
      return false;
    }
  });
  await row(page, id).locator('[data-settlement-action="settle"]').click();
  await expect(body(page, 'settled').locator(`[data-tab-id="${id}"]`)).toHaveCount(1);
  const response = await settleAck;
  expect(response.ok(), `expected Settle PUT for ${id} to succeed, got ${response.status()}`).toBe(true);
  const payload = await response.json();
  expect(payload?.ok).toBe(true);
  expect(payload?.data?.committed).toBe(true);
  expect(payload?.data?.results?.[0]?.ok).toBe(true);
  expect(payload?.data?.results?.[0]?.record?.place).toBe('settled');
  await expect(body(page, 'settled').locator(`[data-tab-id="${id}"]`)).toHaveCount(1);
  await expect(page.locator('#tabBar .sidebar-organization-notice-conflict')).toHaveCount(0);
}

test('Settle and Restore organize sessions without stopping them or discarding drafts', async ({ page, ownership }, info) => {
  await ready(page, ownership);
  const first = ownership.tabs[0];
  const mutations = [];
  page.on('request', request => {
    if (request.method() === 'POST' && /\/api\/(abort|close|tabs)/.test(new URL(request.url()).pathname)) mutations.push(request.url());
  });
  await page.locator('#promptInput').fill('Keep my unfinished draft');
  await expect(body(page, 'top').locator('[data-tab-id]')).toHaveCount(2);
  await expect(header(page, 'settled')).toHaveAttribute('aria-expanded', 'false');
  await settle(page, first.id);
  await expect(header(page, 'settled')).toBeFocused();
  await expect(body(page, 'settled')).toBeHidden();
  await expect(page.locator('#promptInput')).toHaveValue('Keep my unfinished draft');
  await header(page, 'settled').press('Enter');
  await expect(body(page, 'settled')).toBeVisible();
  await page.screenshot({ path: info.outputPath('shelves-desktop.png') });
  await page.reload();
  await expect(body(page, 'settled')).toBeVisible();
  await expect(row(page, first.id).locator('[data-settlement-action="restore"]')).toBeVisible();
  await row(page, first.id).locator('[data-settlement-action="restore"]').click();
  await expect(body(page, 'top').locator(`[data-tab-id="${first.id}"]`)).toHaveCount(1);
  expect(mutations).toEqual([]);
  expect((await ownership.api('/api/tabs')).tabs.find(tab => tab.id === first.id).running).toBe(true);
  await expect(page.locator('#newTabButton')).toBeVisible();
  await navigateFocused(page, 'Settings');
  await page.locator('[data-scheme-mode="light"]').click();
  await page.getByRole('navigation', { name: 'Workspace destinations' }).getByRole('button', { name: 'Conversation', exact: true }).click();
  await page.screenshot({ path: info.outputPath('shelves-light.png') });
});

test('background input wakes a settled session into the top list and preserves approval routing', async ({ page, ownership }) => {
  await ready(page, ownership);
  const background = ownership.tabs[1];
  await settle(page, background.id);
  await ownership.api('/api/prompt?tab=' + background.id, { message: 'fixture mobile blocker', requestId: 'shelves-blocker-12345678' });
  await expect(body(page, 'top').locator(`[data-tab-id="${background.id}"]`)).toHaveCount(1, { timeout: 16_000 });
  await expect(row(page, background.id).locator('[data-settlement-action="settle"]')).toBeDisabled();
  await row(page, background.id).locator('.terminal-tab-button').click();
  await expect(page.locator('#extensionDialog')).toBeVisible();
  await page.locator('#extensionDialog').getByRole('button', { name: 'Yes', exact: true }).click();
});

test('work wakes a settled session and completed work returns to the top list without being consumed', async ({ page, ownership }, info) => {
  const finished = (await ownership.api('/api/tabs', {})).tab;
  await ready(page, ownership);
  await settle(page, finished.id);
  const background = ownership.tabs[1];
  await settle(page, background.id);
  await ownership.api('/api/prompt?tab=' + background.id, { message: 'fixture continuity held stream', requestId: 'shelves-stream-12345678' });
  await expect(body(page, 'working').locator(`[data-tab-id="${background.id}"]`)).toHaveCount(1, { timeout: 16_000 });
  await expect(row(page, background.id).locator('[data-settlement-action="settle"]')).toBeDisabled();
  await page.screenshot({ path: info.outputPath('shelves-working.png') });
  await ownership.api('/api/abort?tab=' + background.id, {});
  await expect(body(page, 'top').locator(`[data-tab-id="${background.id}"]`)).toHaveCount(1, { timeout: 16_000 });
  await expect(body(page, 'settled').locator(`[data-tab-id="${background.id}"]`)).toHaveCount(0);
});

test('completion while the browser is away clears settlement on reload', async ({ page, ownership }) => {
  await ready(page, ownership);
  const background = ownership.tabs[1];
  await settle(page, background.id);
  await page.goto('about:blank');
  await ownership.api('/api/prompt?tab=' + background.id, { message: 'fixture continuity delayed stream', requestId: 'shelves-offline-12345678' });
  await expect.poll(async () => (await ownership.api('/api/tabs')).tabs.find(tab => tab.id === background.id)?.activity?.completionSerial, { timeout: 16_000 }).toBeGreaterThan(0);
  await page.goto(ownership.baseURL);
  await expect(body(page, 'top').locator(`[data-tab-id="${background.id}"]`)).toHaveCount(1);
  await expect(body(page, 'settled').locator('[data-tab-id]')).toHaveCount(0);
});

test('shelves preserve unique grouped members and restore Classic, top and phone layouts', async ({ page, ownership }, info) => {
  await ready(page, ownership);
  const [first, second] = ownership.tabs;
  await row(page, first.id).dragTo(row(page, second.id));
  await expect(page.locator('#tabBar [data-custom-group-id]')).toHaveCount(1);
  await settle(page, second.id);
  await header(page, 'settled').click();
  const fragments = page.locator('#tabBar [data-custom-group-id]');
  await expect(fragments).toHaveCount(2);
  expect(new Set(await fragments.evaluateAll(nodes => nodes.map(node => node.dataset.customGroupId))).size).toBe(1);
  await expect(row(page, first.id)).toHaveCount(1);
  await expect(row(page, second.id)).toHaveCount(1);
  await expect(page.locator('#tabBar .terminal-tab-group-close, #tabBar .terminal-tab-close')).toHaveCount(0);
  await openGroupMenu(page, 'settled');
  await expect(page.getByRole('menu').getByRole('menuitem')).toHaveText(['Open thread', 'Pin all', 'Unsettle all', 'Close terminal']);
  await page.keyboard.press('Escape');
  const ids = await page.locator('#tabBar [id]').evaluateAll(nodes => nodes.map(node => node.id));
  expect(new Set(ids).size).toBe(ids.length);
  await page.setViewportSize({ width: 1100, height: 750 });
  await page.screenshot({ path: info.outputPath('shelves-narrow-group.png') });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(ownership.baseURL + '/?shell=classic');
  await expect(page.locator('.session-shelves')).toHaveCount(0);
  await expect(page.locator('#tabBar [data-custom-group-id]')).toHaveCount(1);
  await page.evaluate(() => localStorage.setItem('pi-webui-shell-preferences-v1', JSON.stringify({ v: 1, desktopLayout: 'focused', navigation: 'top' })));
  await page.goto(ownership.baseURL);
  await expect(page.locator('#focusedWorkspace')).toHaveAttribute('data-navigation', 'top');
  await expect(page.locator('.session-shelves')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(ownership.baseURL + '/?mobileShell=v2');
  await page.getByRole('navigation', { name: 'Phone destinations' }).getByRole('button', { name: 'Sessions', exact: true }).click();
  await expect(page.locator('#mobileSessionsRoute')).toBeVisible();
  await expect(page.locator('#mobileSessionsList .session-shelves')).toBeVisible();
  await expect(page.locator('#mobileNewCurrentDirectoryButton')).toBeVisible();
  await expect(page.locator('#mobileResumeSessionButton')).toBeVisible();
  await expect(page.locator('#mobileSessionsCloseAllButton')).toBeVisible();
  const v2Group = page.locator('#mobileSessionsList .terminal-tab-group[data-custom-group-id]').first();
  await expect(v2Group).toBeVisible();
  const v2GroupTrigger = v2Group.locator('> .terminal-tab-group-actions [data-sidebar-menu-trigger]');
  await expect(v2GroupTrigger).toBeVisible();
  await v2GroupTrigger.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await expect(page.locator('#mobileSessionsRoute')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(v2GroupTrigger).toBeFocused();
  await v2Group.locator('.terminal-tab-group-button').click();
  const v2Trigger = page.locator(`#mobileSessionsList [data-sidebar-menu-trigger="tab:${first.id}"]`);
  await expect(v2Trigger).toBeVisible();
  const v2SettledHeader = page.locator('#mobileSessionsList [data-session-shelf-toggle="settled"]');
  if ((await v2SettledHeader.getAttribute('aria-expanded')) !== 'true') await v2SettledHeader.click();
  await expect(page.locator(`#mobileSessionsList [data-session-shelf-body="settled"] [data-tab-id="${second.id}"]`)).toHaveCount(1);
  await page.screenshot({ path: info.outputPath('phone-v2-shelves.png') });

  await page.goto(ownership.baseURL + '/');
  await expect(page.locator('#terminalTabsDrawerContent')).toBeHidden();
  await openPhoneClassicDrawer(page);
  await expect(page.locator('#tabBar .session-shelves')).toBeVisible();
  await expect(page.locator('#newTabButton')).toBeVisible();
  await expect(page.locator('.terminal-sidebar-actions')).toBeVisible();
  await page.locator('#workspaceMenuButton').click();
  await expect(page.locator('#closeAllTabsButton')).toBeVisible();
  await page.locator('#workspaceMenuButton').click();
  const classicGroup = page.locator('#tabBar .terminal-tab-group[data-custom-group-id]').first();
  await expect(classicGroup).toBeVisible();
  await classicGroup.locator('.terminal-tab-group-button').click();
  const classicTrigger = page.locator(`#tabBar [data-sidebar-menu-trigger="tab:${first.id}"]`);
  await expect(classicTrigger).toBeVisible();
  await classicTrigger.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await expect(page.locator('#terminalTabsDrawerContent')).toBeVisible();
  await page.getByRole('menu').getByRole('menuitem', { name: 'Pin', exact: true }).click();
  await expect(page.locator(`#tabBar [data-tab-id="${first.id}"] .terminal-tab-pin-marker`)).toBeVisible();
  await expect(page.locator('#terminalTabsDrawerContent')).toBeVisible();
  await page.screenshot({ path: info.outputPath('phone-classic-shelves.png') });
  await classicTrigger.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(page.locator('#terminalTabsDrawerContent')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#terminalTabsDrawerContent')).toBeHidden();
});

test('long sidebar lists scroll in their own list with thin tracks and keep both toggles reachable', async ({ page, ownership }, info) => {
  for (let index = 0; index < 6; index += 1) await ownership.api('/api/tabs', {});
  await page.setViewportSize({ width: 1440, height: 500 });
  await ready(page, ownership);
  const root = page.locator('.session-shelves');
  const list = body(page, 'top');
  await expect(list.locator('[data-tab-id]')).toHaveCount(8);
  await expect(list).toHaveCSS('scrollbar-width', 'thin');
  await expect(root).toHaveCSS('overflow-y', 'hidden');
  await expect(page.locator('.focused-navigation')).toHaveCSS('scrollbar-width', 'none');
  await expect.poll(() => list.evaluate(node => node.scrollHeight > node.clientHeight)).toBe(true);
  await list.hover();
  await page.mouse.wheel(0, 600);
  await expect.poll(() => list.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
  const viewport = await root.boundingBox();
  for (const section of ['working', 'settled']) {
    const target = await header(page, section).boundingBox();
    expect(target.y).toBeGreaterThanOrEqual(viewport.y - 1);
    expect(target.y + target.height).toBeLessThanOrEqual(viewport.y + viewport.height + 1);
  }
  const before = await list.evaluate(node => node.scrollTop);
  await header(page, 'settled').focus();
  await header(page, 'settled').press('Space');
  await expect(header(page, 'settled')).toHaveAttribute('aria-expanded', 'true');
  const after = await header(page, 'settled').boundingBox();
  expect(after.y).toBeGreaterThanOrEqual(viewport.y - 1);
  expect(await list.evaluate(node => node.scrollTop)).toBeLessThanOrEqual(before);
  await page.screenshot({ path: info.outputPath('shelves-independent-scroll.png') });
});


test('New session keeps a settled source in Settled and opens unpinned Top, while replacing the conversation restores Top', async ({ page, ownership }) => {
  await ready(page, ownership);
  const first = ownership.tabs[0];
  await settle(page, first.id);
  await page.locator('#composerActionsButton').click();
  await page.locator('#newSessionButton').click();
  await expect(page.locator('#confirmationDialog')).toBeVisible();
  const created = page.waitForResponse(response => new URL(response.url()).pathname === '/api/new-session' && response.request().method() === 'POST');
  await page.locator('#confirmationConfirmButton').click();
  const createdPayload = await (await created).json();
  const nextTabId = createdPayload.data?.nextTabId;
  expect(nextTabId).toBeTruthy();
  expect(nextTabId).not.toBe(first.id);
  await expect(body(page, 'top').locator(`[data-tab-id="${nextTabId}"]`)).toHaveCount(1);
  await expect(body(page, 'pinned').locator(`[data-tab-id="${nextTabId}"]`)).toHaveCount(0);
  await expect(body(page, 'settled').locator(`[data-tab-id="${first.id}"]`)).toHaveCount(1);

  // Genuine in-place replacement via explicit parentSession restores the settled tab to Top.
  await header(page, 'settled').click();
  await row(page, first.id).locator('.terminal-tab-button').click();
  const replaced = await page.request.post(`${ownership.baseURL}/api/new-session?tab=${encodeURIComponent(first.id)}`, {
    data: { parentSession: 'explicit-parent-session' },
  });
  expect(replaced.ok()).toBe(true);
  await expect(body(page, 'top').locator(`[data-tab-id="${first.id}"]`)).toHaveCount(1);
  await expect(body(page, 'settled').locator(`[data-tab-id="${first.id}"]`)).toHaveCount(0);
});

test('closing a group fragment closes only its visible members and preserves the other shelf draft', async ({ page, ownership }) => {
  await ready(page, ownership);
  const [first, second] = ownership.tabs;
  await page.locator('#promptInput').fill('Keep the other group member');
  await row(page, first.id).dragTo(row(page, second.id));
  await settle(page, second.id);
  await header(page, 'settled').click();
  const closed = page.waitForRequest(request => request.method() === 'POST' && new URL(request.url()).pathname === '/api/tabs/close');
  await openGroupMenu(page, 'settled');
  await page.getByRole('menu').getByRole('menuitem', { name: /^Close terminal/ }).click();
  expect((await closed).postDataJSON().ids).toEqual([second.id]);
  await expect(body(page, 'settled').locator('[data-tab-id]')).toHaveCount(0);
  await expect(body(page, 'top').locator(`[data-tab-id="${first.id}"]`)).toHaveCount(1);
  await expect(page.locator('#promptInput')).toHaveValue('Keep the other group member');
  expect((await ownership.api('/api/tabs')).tabs.map(tab => tab.id)).toEqual([first.id]);
});

test('focused session remains visible when background work moves it between overflowing shelves', async ({ page, ownership }) => {
  test.setTimeout(45_000);
  for (let index = 0; index < 6; index += 1) await ownership.api('/api/tabs', {});
  await page.setViewportSize({ width: 1440, height: 600 });
  await ready(page, ownership);
  const background = ownership.tabs[1];
  const control = row(page, background.id).locator('.terminal-tab-button');
  await control.focus();
  await expect(control).toBeFocused();
  await ownership.api('/api/prompt?tab=' + background.id, { message: 'fixture continuity held stream', requestId: 'shelves-visible-focus-12345678' });
  await expect(body(page, 'working').locator(`[data-tab-id="${background.id}"]`)).toHaveCount(1, { timeout: 16_000 });
  await expect(control).toBeFocused();
  await expect(control).toBeInViewport({ ratio: 1 });
  await ownership.api('/api/abort?tab=' + background.id, {});
  await expect(body(page, 'top').locator(`[data-tab-id="${background.id}"]`)).toHaveCount(1, { timeout: 16_000 });
  await expect(control).toBeFocused();
  await expect(control).toBeInViewport({ ratio: 1 });
});

test('metadata refresh preserves deliberate wheel scrolling away from retained focus', async ({ page, ownership }, info) => {
  // One-line compact rows need more sessions to give the list a deep scroll range.
  for (let index = 0; index < 18; index += 1) await ownership.api('/api/tabs', {});
  await page.setViewportSize({ width: 1440, height: 600 });
  await ready(page, ownership);
  const list = body(page, 'top');
  const control = row(page, ownership.tabs[1].id).locator('.terminal-tab-button');
  await control.focus();
  await list.hover();
  await page.mouse.wheel(0, 600);
  await expect.poll(() => list.evaluate(node => node.scrollTop)).toBeGreaterThan(200);
  await expect(control).toBeFocused();
  const before = await list.evaluate(node => node.scrollTop);
  const snapshot = await ownership.api('/api/tabs');
  const last = snapshot.tabs.at(-1);
  last.title = 'Title refresh without moving sessions';
  await page.route('**/api/tabs', route => route.fulfill({ json: { ok: true, data: snapshot } }));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(row(page, last.id).locator('.terminal-tab-title')).toHaveText(last.title);
  await expect(control).toBeFocused();
  expect(await list.evaluate(node => node.scrollTop)).toBe(before);
  await page.screenshot({ path: info.outputPath('wheel-position-preserved.png') });
});

test('sidebar focus follows keyboard, Unsettle and menu actions to the rendered destination', async ({ page, ownership }) => {
  await ready(page, ownership);
  const first = ownership.tabs[0];
  const control = () => row(page, first.id).locator('.terminal-tab-button');
  await page.locator('#promptInput').fill('Draft kept through focus moves');
  await row(page, first.id).locator('[data-settlement-action="settle"]').focus();
  await page.keyboard.press('Enter');
  await expect(body(page, 'settled').locator(`[data-tab-id="${first.id}"]`)).toHaveCount(1);
  await expect(header(page, 'settled')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(body(page, 'settled')).toBeVisible();
  await row(page, first.id).locator('[data-settlement-action="restore"]').click();
  await expect(body(page, 'top').locator(`[data-tab-id="${first.id}"]`)).toHaveCount(1);
  await expect(control()).toBeFocused();
  await control().click({ button: 'right' });
  await page.getByRole('menu').getByRole('menuitem', { name: 'Settle', exact: true }).click();
  await expect(body(page, 'settled').locator(`[data-tab-id="${first.id}"]`)).toHaveCount(1);
  await expect(control()).toBeFocused();
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menu').getByRole('menuitem', { name: 'Unsettle', exact: true }).press('Enter');
  await expect(body(page, 'top').locator(`[data-tab-id="${first.id}"]`)).toHaveCount(1);
  await expect(control()).toBeFocused();
  await expect(page.locator('#promptInput')).toHaveValue('Draft kept through focus moves');
});

test('a sidebar render deferred by a pointer press never takes focus from the composer', async ({ page, ownership }) => {
  await ready(page, ownership);
  const first = ownership.tabs[0];
  const settle = row(page, first.id).locator('[data-settlement-action="settle"]');
  await expect(settle).toBeEnabled();
  // Hold the pointer press open so the row redraw is deferred, move focus to
  // the composer, then release: the late redraw must leave the composer focused.
  await settle.evaluate(button => {
    const pointer = { bubbles: true, cancelable: true, pointerId: 41, button: 0, isPrimary: true };
    button.dispatchEvent(new PointerEvent('pointerdown', pointer));
    button.focus();
    button.click();
    document.querySelector('#promptInput').focus();
    button.dispatchEvent(new PointerEvent('pointerup', pointer));
  });
  await expect(body(page, 'settled').locator(`[data-tab-id="${first.id}"]`)).toHaveCount(1);
  await expect(page.locator('#promptInput')).toBeFocused();
  await expect(header(page, 'settled')).not.toBeFocused();
});

/** Each compact row is one line: status, title and detail beside a single Settle or Unsettle control. */
async function expectSingleLineRow(page, id, action) {
  const target = row(page, id);
  await expect(target.locator('.terminal-tab-split-button, .terminal-tab-summary-button, .terminal-tab-close')).toHaveCount(0);
  const button = target.locator('[role="tab"]');
  const control = target.locator('[data-settlement-action]');
  await expect(control).toHaveCount(1);
  await expect(control).toHaveAttribute('data-settlement-action', action);
  await expect(control).toHaveAccessibleName(new RegExp(`^${action === 'settle' ? 'Settle' : 'Unsettle'} \\S`));
  await expect(target).toBeVisible();
  await expect(button).toBeVisible();
  await expect(control).toBeVisible();
  await expect(control).toBeEnabled();
  await expect(target.locator('.terminal-tab-title')).toBeVisible();
  await expect(target.locator('.terminal-tab-meta')).toBeVisible();
  const geometry = await page.evaluate(({ tabId, expectedAction }) => {
    const matches = Array.from(document.querySelectorAll('#tabBar [data-tab-id]'))
      .filter(node => node.dataset.tabId === tabId);
    if (matches.length !== 1) return { ok: false, reason: `expected 1 row for ${tabId}, found ${matches.length}` };
    const rowEl = matches[0];
    const buttonEl = rowEl.querySelector('[role="tab"]');
    const controlEl = rowEl.querySelector('[data-settlement-action]');
    if (!rowEl.isConnected || !buttonEl?.isConnected || !controlEl?.isConnected) {
      return { ok: false, reason: 'row or control disconnected' };
    }
    if (controlEl.getAttribute('data-settlement-action') !== expectedAction) {
      return { ok: false, reason: `expected action ${expectedAction}, found ${controlEl.getAttribute('data-settlement-action')}` };
    }
    const isRenderedVisible = (el) => {
      if (el.closest('[hidden]')) return false;
      const style = getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden';
    };
    const rectOf = (el) => {
      const rect = el.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    };
    return {
      ok: true,
      rowVisible: isRenderedVisible(rowEl),
      buttonVisible: isRenderedVisible(buttonEl),
      controlVisible: isRenderedVisible(controlEl),
      controlDisabled: Boolean(controlEl.disabled),
      rowBox: rectOf(rowEl),
      buttonBox: rectOf(buttonEl),
      controlBox: rectOf(controlEl),
    };
  }, { tabId: id, expectedAction: action });
  expect(geometry.ok, geometry.reason).toBe(true);
  expect(geometry.rowVisible).toBe(true);
  expect(geometry.buttonVisible).toBe(true);
  expect(geometry.controlVisible).toBe(true);
  expect(geometry.controlDisabled).toBe(false);
  const { rowBox, buttonBox, controlBox } = geometry;
  expect(rowBox.width).toBeGreaterThan(0);
  expect(rowBox.height).toBeGreaterThan(0);
  expect(rowBox.height).toBeLessThan(56);
  expect(buttonBox.width).toBeGreaterThan(0);
  expect(buttonBox.height).toBeGreaterThan(0);
  expect(controlBox.width).toBeGreaterThanOrEqual(24);
  expect(controlBox.height).toBeGreaterThanOrEqual(24);
  expect(controlBox.x).toBeGreaterThanOrEqual(buttonBox.x + buttonBox.width - 1);
  expect(controlBox.y).toBeGreaterThanOrEqual(rowBox.y);
  expect(controlBox.y + controlBox.height).toBeLessThanOrEqual(rowBox.y + rowBox.height + 1);
}

test('compact rows keep one line with inline settlement and move Split and Summary to the menu', async ({ page, ownership }, info) => {
  await ready(page, ownership);
  const [first, second] = ownership.tabs;
  const sidebarWidth = await body(page, 'top').evaluate(node => Math.round(node.getBoundingClientRect().width));
  expect(sidebarWidth).toBeLessThanOrEqual(210);
  for (const tab of ownership.tabs) await expectSingleLineRow(page, tab.id, 'settle');

  await row(page, second.id).locator('[role="tab"]').click({ button: 'right' });
  await page.getByRole('menu').getByRole('menuitem', { name: 'Pin', exact: true }).click();
  await expect(row(page, second.id).locator('.terminal-tab-pin-marker')).toBeVisible();
  await expect(row(page, second.id).locator('[role="tab"]')).toHaveAccessibleName(/^Pinned, /);
  await expectSingleLineRow(page, second.id, 'settle');

  await row(page, first.id).locator('[data-settlement-action="settle"]').focus();
  await page.keyboard.press('Enter');
  await expect(body(page, 'settled').locator(`[data-tab-id="${first.id}"]`)).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(body(page, 'settled')).toBeVisible();
  await expectSingleLineRow(page, first.id, 'restore');
  await page.screenshot({ path: info.outputPath('compact-rows-narrow.png'), clip: await page.locator('#tabBar').boundingBox() });
  await row(page, first.id).locator('[data-settlement-action="restore"]').focus();
  await page.keyboard.press('Space');
  await expect(body(page, 'top').locator(`[data-tab-id="${first.id}"]`)).toHaveCount(1);

  const menuItems = page.getByRole('menu').getByRole('menuitem');
  await row(page, first.id).locator('[role="tab"]').click({ button: 'right' });
  await expect(menuItems.filter({ hasText: /^(Open in split view|Session summary)$/ })).toHaveText(['Open in split view', 'Session summary']);
  await page.getByRole('menu').getByRole('menuitem', { name: 'Open in split view', exact: true }).click();
  await expect(page.locator('#terminalSplitShell')).toBeVisible();
  // As with the inline toggle, the new split session's own row offers Close split view.
  const splitId = await page.locator('#terminalSplitFrame').getAttribute('data-tab-id');
  await expectSingleLineRow(page, splitId, 'settle');
  await row(page, splitId).locator('[role="tab"]').click({ button: 'right' });
  await page.getByRole('menu').getByRole('menuitem', { name: 'Close split view', exact: true }).click();
  await expect(page.locator('#terminalSplitShell')).toBeHidden();
  await row(page, first.id).locator('[role="tab"]').click({ button: 'right' });
  await page.getByRole('menu').getByRole('menuitem', { name: 'Session summary', exact: true }).click();
  await expect(page.locator('#nativeCommandDialog')).toBeVisible();
  await expect(page.locator('#nativeCommandTitle')).toHaveText('/summary-setup');
  await page.locator('#nativeCommandActions').getByRole('button', { name: 'Cancel', exact: true }).click();
});

// Gate the newly resumed tab's real GET /api/messages so phone Resume checks
// deterministically verify the provisional saved JSONL transcript before
// fake-pi's distinct authoritative live messages replace it.
async function resumePhoneSavedSession(page, ownership, { trigger, hiddenAfterNavigation }) {
  const existingTabIds = new Set((await ownership.api('/api/tabs')).tabs.map(tab => tab.id));
  const messagesGate = Promise.withResolvers();
  const gatedMessagesRequests = [];
  let unrouting = false;
  const messagesRoute = async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const reqTabId = url.searchParams.get('tab');
    if (req.method() === 'GET' && url.pathname === '/api/messages' && reqTabId && !existingTabIds.has(reqTabId)) {
      gatedMessagesRequests.push(url);
      await messagesGate.promise;
    }
    try {
      await route.continue();
    } catch (error) {
      if (!unrouting) throw error;
    }
  };
  await page.route('**/api/messages**', messagesRoute);

  const chat = page.locator('#chat');
  let resumedTabId = '';
  let authoritativeMessagesDone;
  try {
    try {
      const historyResponsePromise = page.waitForResponse(
        resp => resp.request().method() === 'POST' && new URL(resp.url()).pathname === '/api/tabs/history',
        { timeout: 15_000 },
      );
      const [historyResponse] = await Promise.all([historyResponsePromise, trigger.click()]);
      expect(historyResponse.ok()).toBe(true);
      const historyPayload = await historyResponse.json();
      resumedTabId = historyPayload?.data?.tab?.id || '';
      const snapshotDigest = historyPayload?.data?.initialSnapshot?.digest || '';
      expect(resumedTabId).toBeTruthy();
      expect(existingTabIds.has(resumedTabId)).toBe(false);
      expect(historyPayload?.data?.tab?.organizationTarget).toMatchObject({
        kind: 'saved',
        path: ownership.sessionPath,
        sessionId: 'ownership-resume',
      });
      expect(snapshotDigest).toBeTruthy();

      await expect(hiddenAfterNavigation).toBeHidden();
      await expect.poll(() => gatedMessagesRequests.length, { timeout: 15_000 }).toBeGreaterThan(0);
      expect(gatedMessagesRequests.every(url => url.searchParams.get('tab') === resumedTabId)).toBe(true);
      expect(gatedMessagesRequests[0].searchParams.get('snapshotDigest')).toBe(snapshotDigest);
      expect(gatedMessagesRequests[0].searchParams.has('since')).toBe(false);

      await expect(chat).toContainText('Ownership resume target', { timeout: 15_000 });
      await expect(chat).not.toContainText('fake answer');
      await expect(chat).not.toContainText('fake follow-up');
      await expect(chat).toHaveAttribute('aria-busy', 'true');
      await expect(page.locator(`#tabBar [data-tab-id="${resumedTabId}"] [role="tab"][aria-selected="true"]`)).toHaveCount(1);
      await expect(page.locator('#tabBar [role="tab"][aria-selected="true"]')).toHaveCount(1);
      await expect.poll(() => page.evaluate(() => localStorage.getItem('pi-webui-active-tab'))).toBe(resumedTabId);

      authoritativeMessagesDone = page.waitForResponse(
        resp => {
          if (resp.request().method() !== 'GET') return false;
          const url = new URL(resp.url());
          return url.pathname === '/api/messages' && url.searchParams.get('tab') === resumedTabId;
        },
        { timeout: 15_000 },
      );
    } finally {
      messagesGate.resolve();
    }

    const authoritativeResponse = await authoritativeMessagesDone;
    expect(authoritativeResponse.ok()).toBe(true);
    const authoritativePayload = await authoritativeResponse.json();
    expect(authoritativePayload?.success).toBe(true);
    expect(authoritativePayload?.data?.unchanged).not.toBe(true);
    expect(Array.isArray(authoritativePayload?.data?.messages)).toBe(true);
    expect(authoritativePayload.data.messages.length).toBeGreaterThanOrEqual(3);

    await expect(chat).toContainText('fake answer', { timeout: 15_000 });
    await expect(chat).toContainText('fake follow-up');
    await expect(chat).not.toContainText('Ownership resume target');
    await expect(chat).toHaveAttribute('aria-busy', 'false');
    await expect(hiddenAfterNavigation).toBeHidden();
    await expect(page.locator(`#tabBar [data-tab-id="${resumedTabId}"] [role="tab"][aria-selected="true"]`)).toHaveCount(1);
    await expect(page.locator('#tabBar [role="tab"][aria-selected="true"]')).toHaveCount(1);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('pi-webui-active-tab'))).toBe(resumedTabId);
  } finally {
    unrouting = true;
    messagesGate.resolve();
    await page.unroute('**/api/messages**', messagesRoute);
  }
}

test('phone Classic shelves support zero tabs, metadata-only saved Unsettle/Settle, title Resume, Pin/Unpin, drafts, groups, and busy/degraded/conflict retry UI', async ({ page, ownership }, info) => {
  test.setTimeout(60_000);
  const [first, second] = ownership.tabs;
  // Create a real custom group on desktop, then verify it persists into phone Classic shelves.
  await ready(page, ownership);
  await row(page, first.id).dragTo(row(page, second.id));
  await expect(page.locator('#tabBar [data-custom-group-id]')).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(ownership.baseURL + '/');
  await openPhoneClassicDrawer(page);
  await expect(page.locator('#tabBar .session-shelves')).toBeVisible();

  // Group tap expands inline thread list (+ Thread preserved), and explicit group menu acts on the group.
  const groupRow = page.locator('#tabBar .terminal-tab-group[data-custom-group-id]').first();
  await expect(groupRow).toBeVisible();
  await groupRow.locator('.terminal-tab-group-button').click();
  await expect(groupRow.locator('.terminal-tab-group-menu')).toBeVisible();
  await expect(groupRow.locator('.terminal-tab-group-add')).toBeVisible();
  const groupMenuTrigger = groupRow.locator('> .terminal-tab-group-actions [data-sidebar-menu-trigger]');
  await expect(groupMenuTrigger).toBeVisible();
  await groupMenuTrigger.click();
  await expect(page.getByRole('menu').getByRole('menuitem')).toHaveText(['Open thread', 'Pin all', 'Settle all', 'Close 2 terminals']);
  await page.getByRole('menu').getByRole('menuitem', { name: 'Pin all', exact: true }).click();
  await expect(row(page, first.id).locator('.terminal-tab-pin-marker')).toBeVisible();
  await expect(row(page, second.id).locator('.terminal-tab-pin-marker')).toBeVisible();
  await row(page, first.id).locator('[data-sidebar-menu-trigger]').click();
  await page.getByRole('menu').getByRole('menuitem', { name: 'Unpin all', exact: true }).click();
  await expect(page.locator('#tabBar .terminal-tab-pin-marker')).toHaveCount(0);

  // Busy live tab moves to Working with Settle disabled and Stop run offered in menu.
  await ownership.api('/api/prompt?tab=' + second.id, { message: 'fixture continuity held stream', requestId: 'phone-busy-12345678' });
  await expect(body(page, 'working').locator(`[data-tab-id="${second.id}"]`)).toHaveCount(1, { timeout: 16_000 });
  const workingGroup = body(page, 'working').locator('.terminal-tab-group').first();
  if ((await workingGroup.count()) > 0 && !(await row(page, second.id).isVisible())) {
    await workingGroup.locator('.terminal-tab-group-button').click();
  }
  await expect(row(page, second.id).locator('[data-settlement-action="settle"]')).toBeDisabled();
  await row(page, second.id).locator('[data-sidebar-menu-trigger]').click();
  await expect(page.getByRole('menu').getByRole('menuitem', { name: 'Settle', exact: true })).toBeDisabled();
  const stopRunItem = page.getByRole('menu').getByRole('menuitem', { name: 'Stop run', exact: true });
  await expect(stopRunItem).toBeEnabled();
  await stopRunItem.click();
  await expect(body(page, 'top').locator(`[data-tab-id="${second.id}"]`)).toHaveCount(1, { timeout: 16_000 });

  // Conflict retry UI: inject one 409 conflict on Settle, verify notice and explicit Retry succeed.
  let injectedConflict = false;
  await page.route('**/api/session-organization', async (route) => {
    if (route.request().method() === 'PUT' && !injectedConflict) {
      injectedConflict = true;
      const bodyJson = route.request().postDataJSON();
      const target = bodyJson?.actions?.[0]?.target;
      await route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: false,
          code: 'REVISION_CONFLICT',
          error: 'Sidebar changed on another device.',
          data: {
            context: {
              boot: bodyJson.boot,
              catalogId: bodyJson.catalogId,
              workspaceId: bodyJson.workspaceId,
              activationGeneration: bodyJson.activationGeneration,
              revision: 99,
            },
            revision: 99,
            committed: false,
            partial: false,
            results: [{
              index: 0,
              ok: false,
              code: 'REVISION_CONFLICT',
              currentState: { target, revision: 99, place: 'top', pinOrder: null },
            }],
          },
        }),
      });
      return;
    }
    await route.continue();
  });
  const topGroup = body(page, 'top').locator('.terminal-tab-group').first();
  if ((await topGroup.count()) > 0 && !(await row(page, first.id).isVisible())) {
    await topGroup.locator('.terminal-tab-group-button').click();
  }
  await row(page, first.id).locator('[data-settlement-action="settle"]').click();
  const conflictNotice = page.locator('#tabBar .sidebar-organization-notice-conflict');
  await expect(conflictNotice).toBeVisible();
  const retryButton = conflictNotice.locator('[data-conflict-retry]');
  await expect(retryButton).toBeVisible();
  await page.screenshot({ path: info.outputPath('phone-classic-notices.png') });
  await retryButton.click();
  await expect(conflictNotice).toHaveCount(0);
  await expect(body(page, 'settled').locator(`[data-tab-id="${first.id}"]`)).toHaveCount(1);
  await page.unroute('**/api/session-organization');

  // Zero tabs: close all live tabs, verify saved shelves, metadata-only Unsettle/Settle, Pin/Unpin, draft, and title Resume.
  await ownership.api('/api/tabs/close', { ids: [first.id, second.id], allowEmpty: true });
  await page.goto(ownership.baseURL + '/');
  await openPhoneClassicDrawer(page);
  await expect(page.locator('#tabBar [data-tab-id]')).toHaveCount(0);
  await expect(page.locator('#tabBar .session-shelves')).toBeVisible();

  const historyPosts = [];
  const tabPosts = [];
  page.on('request', req => {
    const pathname = new URL(req.url()).pathname;
    if (req.method() === 'POST' && pathname === '/api/tabs/history') historyPosts.push(req.postDataJSON());
    if (req.method() === 'POST' && pathname === '/api/tabs') tabPosts.push(req.postDataJSON());
  });

  if ((await header(page, 'settled').getAttribute('aria-expanded')) !== 'true') await header(page, 'settled').click();
  const savedKey = `saved:${ownership.sessionPath}`;
  const savedRow = page.locator(`#tabBar [data-sidebar-key=${JSON.stringify(savedKey)}]`);
  await expect(savedRow).toHaveCount(1);
  await savedRow.locator('[data-settlement-action="restore"]').click();
  await expect(body(page, 'top').locator(`[data-sidebar-key=${JSON.stringify(savedKey)}]`)).toHaveCount(1);
  expect(historyPosts, 'Unsettle must not POST /api/tabs/history').toEqual([]);
  expect(tabPosts, 'Unsettle must not launch a Pi tab').toEqual([]);
  await expect(page.locator('#terminalTabsDrawerContent')).toBeVisible();

  // Pin saved row via touch menu, then Settle metadata-only (clears pin, zero launches).
  await savedRow.locator('[data-sidebar-menu-trigger]').click();
  await page.getByRole('menu').getByRole('menuitem', { name: 'Pin', exact: true }).click();
  await expect(savedRow.locator('.terminal-tab-pin-marker')).toBeVisible();
  await page.screenshot({ path: info.outputPath('phone-classic-zero-tabs.png') });
  await savedRow.locator('[data-settlement-action="settle"]').click();
  await expect(body(page, 'settled').locator(`[data-sidebar-key=${JSON.stringify(savedKey)}]`)).toHaveCount(1);
  await expect(savedRow.locator('.terminal-tab-pin-marker')).toHaveCount(0);
  expect(historyPosts).toEqual([]);

  // Standalone draft row via #newTabButton keeps touch menu actions (Pin/Discard).
  await page.locator('#newTabButton').click();
  await expect(page.locator('#newThreadDialog')).toBeVisible();
  await page.locator('#newThreadList').getByRole('option', { name: /No project/ }).click();
  await expect(page.locator('#newThreadDialog')).toBeHidden();
  await page.locator('#promptInput').fill('Phone classic draft note');
  await page.locator('#terminalTabsToggleButton').click();
  const draftRow = page.locator('#tabBar [data-draft-id]').first();
  await expect(draftRow).toBeVisible();
  await draftRow.locator('[data-sidebar-menu-trigger]').click();
  await page.getByRole('menu').getByRole('menuitem', { name: 'Pin', exact: true }).click();
  await expect(draftRow.locator('.terminal-tab-pin-marker')).toBeVisible();

  // Title Resume on saved row opens the thread with includeSnapshot:true, paints provisional text before live, and replaces it after release.
  await resumePhoneSavedSession(page, ownership, {
    trigger: savedRow.locator('[data-saved-session]'),
    hiddenAfterNavigation: page.locator('#terminalTabsDrawerContent'),
  });
  expect(historyPosts).toHaveLength(1);
  expect(historyPosts[0]).toMatchObject({ sessionPath: ownership.sessionPath, includeSnapshot: true });

  // Degraded read-only storage notice disables shared organization controls while keeping thread navigation usable.
  const degradeOrg = (org) => (org ? { ...org, status: 'degraded', readOnly: true, errorCode: 'EACCES' } : org);
  await page.route('**/api/tabs*', async (route) => {
    if (route.request().method() !== 'GET' || new URL(route.request().url()).pathname !== '/api/tabs') { await route.continue(); return; }
    const response = await route.fetch();
    const json = await response.json();
    if (json?.data?.organization) json.data.organization = degradeOrg(json.data.organization);
    await route.fulfill({ response, json });
  });
  await page.route('**/api/workspaces*', async (route) => {
    if (route.request().method() !== 'GET' || new URL(route.request().url()).pathname !== '/api/workspaces') { await route.continue(); return; }
    const response = await route.fetch();
    const json = await response.json();
    if (json?.data?.organization) json.data.organization = degradeOrg(json.data.organization);
    await route.fulfill({ response, json });
  });
  await page.route('**/api/session-organization*', async (route) => {
    if (route.request().method() !== 'GET') { await route.continue(); return; }
    const response = await route.fetch();
    const json = await response.json();
    if (json?.data) {
      json.data.status = 'degraded';
      json.data.readOnly = true;
      json.data.errorCode = 'EACCES';
      if (json.data.context) json.data.context = degradeOrg(json.data.context);
    }
    await route.fulfill({ response, json });
  });
  await page.route('**/api/events*', async (route) => {
    await route.abort();
  });
  await page.goto(ownership.baseURL + '/');
  await openPhoneClassicDrawer(page);
  await expect(page.locator('#tabBar [data-organization-degraded="true"]')).toBeVisible();
  await expect(page.locator('#tabBar [data-settlement-action]').first()).toBeDisabled();
  await expect(page.locator('#newTabButton')).toBeEnabled();
  await page.screenshot({ path: info.outputPath('phone-classic-degraded.png') });
  await page.unroute('**/api/events*');
  await page.unroute('**/api/tabs*');
  await page.unroute('**/api/workspaces*');
  await page.unroute('**/api/session-organization*');
});

test('phone mobile-v2 Sessions route supports saved shelves, independent expansion, search, scrolling, drafts, groups, and close affordances', async ({ page, ownership }, info) => {
  test.setTimeout(60_000);
  const [first, second] = ownership.tabs;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(ownership.baseURL + '/?mobileShell=v2');
  await expect(page.locator('#promptInput')).toBeEnabled();

  const openSessions = async () => {
    await page.getByRole('navigation', { name: 'Phone destinations' }).getByRole('button', { name: 'Sessions', exact: true }).click();
    await expect(page.locator('#mobileSessionsRoute')).toBeVisible();
    await expect(page.locator('#mobileSessionsList .session-shelves')).toBeVisible();
  };

  await openSessions();
  const v2Body = section => page.locator(`#mobileSessionsList [data-session-shelf-body="${section}"]`);
  const v2Header = section => page.locator(`#mobileSessionsList [data-session-shelf-toggle="${section}"]`);
  const savedKey = `saved:${ownership.sessionPath}`;
  const v2SavedRow = page.locator(`#mobileSessionsList [data-sidebar-key=${JSON.stringify(savedKey)}]`);

  // Independent expansion of Settled, metadata-only Unsettle/Settle, Pin/Unpin without changing selection or route.
  const historyPosts = [];
  page.on('request', req => {
    if (req.method() === 'POST' && new URL(req.url()).pathname === '/api/tabs/history') historyPosts.push(req.postDataJSON());
  });
  await expect(v2Header('settled')).toHaveAttribute('aria-expanded', 'false');
  await v2Header('settled').click();
  await expect(v2Header('settled')).toHaveAttribute('aria-expanded', 'true');
  await expect(v2SavedRow).toHaveCount(1);
  await v2SavedRow.locator('[data-settlement-action="restore"]').click();
  await expect(v2Body('top').locator(`[data-sidebar-key=${JSON.stringify(savedKey)}]`)).toHaveCount(1);
  await expect(page.locator('#mobileSessionsRoute')).toBeVisible();
  expect(historyPosts).toEqual([]);

  await v2SavedRow.locator('[data-sidebar-menu-trigger]').click();
  await page.getByRole('menu').getByRole('menuitem', { name: 'Pin', exact: true }).click();
  await expect(v2SavedRow.locator('.terminal-tab-pin-marker')).toBeVisible();
  await v2SavedRow.locator('[data-settlement-action="settle"]').click();
  await expect(v2Body('settled').locator(`[data-sidebar-key=${JSON.stringify(savedKey)}]`)).toHaveCount(1);
  expect(historyPosts).toEqual([]);

  // Collapse Settled, then search finds the saved session without mutating stored Settled expansion.
  await v2Header('settled').click();
  await expect(v2Header('settled')).toHaveAttribute('aria-expanded', 'false');
  await page.locator('#mobileSessionsSearchInput').fill('Ownership');
  await expect(v2SavedRow).toBeVisible();
  await page.locator('#mobileSessionsSearchInput').fill('');
  await expect(v2Header('settled')).toHaveAttribute('aria-expanded', 'false');

  // Dedicated Resume picker remains reachable.
  await page.locator('#mobileResumeSessionButton').click();
  await expect(page.locator('#nativeCommandDialog')).toBeVisible();
  await page.locator('#nativeCommandActions').getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.locator('#nativeCommandDialog')).toBeHidden();

  // Standalone draft appears in top shelf without inflating .mobile-session-select live count.
  await page.locator('#mobileNewCurrentDirectoryButton').click();
  await expect(page.locator('#newThreadDialog')).toBeVisible();
  await page.locator('#newThreadList').getByRole('option', { name: /No project/ }).click();
  await expect(page.locator('#newThreadDialog')).toBeHidden();
  await page.locator('#promptInput').fill('Mobile v2 draft');
  await openSessions();
  await expect(page.locator('#mobileSessionsList .mobile-session-select')).toHaveCount(2);
  const v2DraftRow = page.locator('#mobileSessionsList [data-draft-id]').first();
  await expect(v2DraftRow).toBeVisible();
  await v2DraftRow.locator('[data-sidebar-menu-trigger]').click();
  await page.getByRole('menu').getByRole('menuitem', { name: 'Pin', exact: true }).click();
  await expect(v2DraftRow.locator('.terminal-tab-pin-marker')).toBeVisible();

  // Close a live terminal via explicit touch menu.
  await page.locator(`#mobileSessionsList [data-sidebar-menu-trigger="tab:${second.id}"]`).click();
  await page.getByRole('menu').getByRole('menuitem', { name: 'Close terminal', exact: true }).click();
  await expect(page.locator(`#mobileSessionsList [data-tab-id="${second.id}"]`)).toHaveCount(0);
  await expect(page.locator(`#mobileSessionsList [data-tab-id="${first.id}"]`)).toHaveCount(1);

  // Many tabs scroll independently in Top while Working and Settled toggles stay inside #mobileSessionsList bounds.
  for (let i = 0; i < 8; i += 1) await ownership.api('/api/tabs', {});
  await page.reload();
  await openSessions();
  const shelvesRoot = page.locator('#mobileSessionsList .session-shelves');
  const topList = v2Body('top');
  await expect.poll(() => topList.evaluate(node => node.scrollHeight > node.clientHeight)).toBe(true);
  const bounds = await shelvesRoot.boundingBox();
  for (const section of ['working', 'settled']) {
    const box = await v2Header(section).boundingBox();
    expect(box.y).toBeGreaterThanOrEqual(bounds.y - 1);
    expect(box.y + box.height).toBeLessThanOrEqual(bounds.y + bounds.height + 1);
  }
  await page.screenshot({ path: info.outputPath('phone-v2-sessions-shelves.png') });

  // Title Resume on saved row navigates from Sessions to Chat, paints provisional text before live, and replaces it after release.
  await v2Header('settled').click();
  await resumePhoneSavedSession(page, ownership, {
    trigger: v2SavedRow.locator('[data-saved-session]'),
    hiddenAfterNavigation: page.locator('#mobileSessionsRoute'),
  });
  expect(historyPosts).toHaveLength(1);
  expect(historyPosts[0]).toMatchObject({ sessionPath: ownership.sessionPath, includeSnapshot: true });
});

test('phone mobile-v2 filtered group menu and actions only affect visible shelf fragment while protecting hidden members', async ({ page, ownership }) => {
  test.setTimeout(60_000);
  const [first, second] = ownership.tabs;
  // Create a real custom group containing active A (first) and B (second).
  await ready(page, ownership);
  await row(page, first.id).dragTo(row(page, second.id));
  await expect(page.locator('#tabBar [data-custom-group-id]')).toHaveCount(1);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(ownership.baseURL + '/?mobileShell=v2');
  await expect(page.locator('#promptInput')).toBeEnabled();
  await expect(page.locator('#mobileSessionTitle')).toContainText(first.title);

  const openSessions = async () => {
    await page.getByRole('navigation', { name: 'Phone destinations' }).getByRole('button', { name: 'Sessions', exact: true }).click();
    await expect(page.locator('#mobileSessionsRoute')).toBeVisible();
    await expect(page.locator('#mobileSessionsList .session-shelves')).toBeVisible();
  };
  const v2Body = section => page.locator(`#mobileSessionsList [data-session-shelf-body="${section}"]`);
  const v2Header = section => page.locator(`#mobileSessionsList [data-session-shelf-toggle="${section}"]`);
  const v2TopGroup = () => v2Body('top').locator('.terminal-tab-group[data-custom-group-id]').first();
  const v2TopGroupTrigger = () => v2TopGroup().locator('> .terminal-tab-group-actions [data-sidebar-menu-trigger]');

  await openSessions();

  // Search only B (second), hiding active A (first) from the visible shelf fragment.
  await page.locator('#mobileSessionsSearchInput').fill(second.title);
  await expect(v2TopGroup()).toHaveCount(1);
  await expect(page.locator(`#mobileSessionsList [data-tab-id="${first.id}"]`)).toHaveCount(0);
  await expect(page.locator(`#mobileSessionsList [data-tab-id="${second.id}"]`)).toHaveCount(1);

  // Rerenders must keep mobile-v2 surface ownership separate from hidden Classic shelves.
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await v2TopGroupTrigger().click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await expect(menu).toHaveAttribute('aria-label', /1 thread$/);
  await expect(menu.getByRole('menuitem')).toHaveText(['Open thread', 'Pin all', 'Settle all', 'Close terminal']);

  // Clearing search restores both members on the mobile-v2 fragment; re-filtering narrows it again.
  await page.keyboard.press('Escape');
  await page.locator('#mobileSessionsSearchInput').fill('');
  await v2TopGroupTrigger().click();
  await expect(menu).toHaveAttribute('aria-label', /2 threads$/);
  await expect(menu.getByRole('menuitem')).toHaveText(['Open thread', 'Pin all', 'Settle all', 'Close 2 terminals']);
  await page.keyboard.press('Escape');
  await page.locator('#mobileSessionsSearchInput').fill(second.title);

  // Open selects visible B rather than hidden active A.
  await v2TopGroupTrigger().click();
  await menu.getByRole('menuitem', { name: 'Open thread', exact: true }).click();
  await expect(page.locator('#mobileSessionsRoute')).toBeHidden();
  await expect(page.locator('#mobileSessionTitle')).toContainText(second.title);

  // Make A active again, return to Sessions, and search only B.
  await openSessions();
  await page.locator('#mobileSessionsSearchInput').fill('');
  await v2TopGroup().locator('.terminal-tab-group-button').click();
  await page.locator(`#mobileSessionsList [data-tab-id="${first.id}"] .terminal-tab-button`).click();
  await expect(page.locator('#mobileSessionTitle')).toContainText(first.title);
  await openSessions();
  await page.locator('#mobileSessionsSearchInput').fill(second.title);

  const orgPuts = [];
  page.on('request', req => {
    if (req.method() === 'PUT' && new URL(req.url()).pathname === '/api/session-organization') {
      orgPuts.push(req.postDataJSON());
    }
  });

  // Pin all mutates only visible B, never hidden A.
  const putsBeforePin = orgPuts.length;
  await v2TopGroupTrigger().click();
  await menu.getByRole('menuitem', { name: 'Pin all', exact: true }).click();
  await expect.poll(() => orgPuts.length).toBeGreaterThan(putsBeforePin);
  expect(orgPuts[putsBeforePin].actions).toHaveLength(1);
  expect(orgPuts[putsBeforePin].actions[0]).toMatchObject({ action: 'pin' });
  await page.locator('#mobileSessionsSearchInput').fill('');
  await expect(page.locator(`#mobileSessionsList [data-tab-id="${second.id}"] .terminal-tab-pin-marker`)).toBeVisible();
  await expect(page.locator(`#mobileSessionsList [data-tab-id="${first.id}"] .terminal-tab-pin-marker`)).toHaveCount(0);

  // Unpin B so both return to the unpinned top group fragment.
  await page.locator(`#mobileSessionsList [data-sidebar-menu-trigger="tab:${second.id}"]`).click();
  await menu.getByRole('menuitem', { name: 'Unpin', exact: true }).click();
  await expect(page.locator('#mobileSessionsList .terminal-tab-pin-marker')).toHaveCount(0);

  // Settle all mutates only visible B, leaving hidden A in top (group split across shelves).
  await page.locator('#mobileSessionsSearchInput').fill(second.title);
  const putsBeforeSettle = orgPuts.length;
  await v2TopGroupTrigger().click();
  await menu.getByRole('menuitem', { name: 'Settle all', exact: true }).click();
  await expect.poll(() => orgPuts.length).toBeGreaterThan(putsBeforeSettle);
  expect(orgPuts[putsBeforeSettle].actions).toHaveLength(1);
  expect(orgPuts[putsBeforeSettle].actions[0]).toMatchObject({ action: 'settle' });
  await page.locator('#mobileSessionsSearchInput').fill('');
  await expect(v2Body('top').locator(`[data-tab-id="${first.id}"]`)).toHaveCount(1);
  await expect(v2Body('settled').locator(`[data-tab-id="${second.id}"]`)).toHaveCount(1);

  // Split-shelf group fragment in Settled can Unsettle only B back to Top.
  if ((await v2Header('settled').getAttribute('aria-expanded')) !== 'true') await v2Header('settled').click();
  const settledGroupTrigger = v2Body('settled').locator('.terminal-tab-group[data-custom-group-id] > .terminal-tab-group-actions [data-sidebar-menu-trigger]').first();
  await settledGroupTrigger.click();
  await expect(menu.getByRole('menuitem')).toHaveText(['Open thread', 'Pin all', 'Unsettle all', 'Close terminal']);
  await menu.getByRole('menuitem', { name: 'Unsettle all', exact: true }).click();
  await expect(v2Body('top').locator(`[data-tab-id="${second.id}"]`)).toHaveCount(1);

  // Preserve unfiltered Classic surface with both members before destructive close check.
  await page.goto(ownership.baseURL + '/');
  await openPhoneClassicDrawer(page);
  const classicGroupTrigger = page.locator('#tabBar .terminal-tab-group[data-custom-group-id] > .terminal-tab-group-actions [data-sidebar-menu-trigger]').first();
  await classicGroupTrigger.click();
  await expect(menu).toHaveAttribute('aria-label', /2 threads$/);
  await expect(menu.getByRole('menuitem')).toHaveText(['Open thread', 'Pin all', 'Settle all', 'Close 2 terminals']);
  await page.keyboard.press('Escape');

  // Return to mobile-v2, search only B, and Close: only B closes while hidden active A stays protected.
  await page.goto(ownership.baseURL + '/?mobileShell=v2');
  await expect(page.locator('#mobileSessionTitle')).toContainText(first.title);
  await openSessions();
  await page.locator('#mobileSessionsSearchInput').fill(second.title);
  const closeRequest = page.waitForRequest(req => req.method() === 'POST' && new URL(req.url()).pathname === '/api/tabs/close');
  await v2TopGroupTrigger().click();
  await expect(menu.getByRole('menuitem')).toHaveText(['Open thread', 'Pin all', 'Settle all', 'Close terminal']);
  await menu.getByRole('menuitem', { name: 'Close terminal', exact: true }).click();
  expect((await closeRequest).postDataJSON().ids).toEqual([second.id]);
  await expect(page.locator(`#mobileSessionsList [data-tab-id="${second.id}"]`)).toHaveCount(0);
  await page.locator('#mobileSessionsSearchInput').fill('');
  await expect(page.locator(`#mobileSessionsList [data-tab-id="${first.id}"]`)).toHaveCount(1);
  expect((await ownership.api('/api/tabs')).tabs.map(tab => tab.id)).toEqual([first.id]);
});

test('phone mobile-v2 subagent output rows navigate to Chat for standalone and grouped views without stale focus theft', async ({ page, ownership }) => {
  test.setTimeout(60_000);
  const [first, second] = ownership.tabs;
  await page.addInitScript(() => {
    localStorage.setItem('pi-webui-subagent-open-mode', 'tab');
  });

  const overviewPayload = {
    version: 2,
    available: true,
    updatedAt: Date.now(),
    tabs: [
      { tabId: first.id, tabIndex: 1, tabTitle: first.title, available: true, runs: [], gates: [] },
      { tabId: second.id, tabIndex: 2, tabTitle: second.title, available: true, runs: [], gates: [] },
    ],
    groups: [
      {
        id: `tab:${first.id}`,
        kind: 'tab',
        tabId: first.id,
        tabIndex: 1,
        title: first.title,
        gates: [],
        runs: [{
          id: 'solo-run',
          status: 'done',
          mode: 'single',
          source: 'foreground',
          provider: 'pi-subagents',
          capabilities: { open: true, refresh: true, cancel: false, dismiss: true },
          agents: [{ id: 'solo-agent', name: 'Solo Scout', status: 'done', model: 'fixture/model' }],
        }],
      },
      {
        id: `tab:${second.id}`,
        kind: 'tab',
        tabId: second.id,
        tabIndex: 2,
        title: second.title,
        gates: [],
        runs: [{
          id: 'group-run',
          status: 'done',
          mode: 'parallel',
          source: 'foreground',
          provider: 'pi-subagents',
          capabilities: { open: true, refresh: true, cancel: false, dismiss: true },
          agents: [
            { id: 'group-agent-1', name: 'Group Alpha', status: 'done', model: 'fixture/model' },
            { id: 'group-agent-2', name: 'Group Beta', status: 'done', model: 'fixture/model' },
          ],
        }],
      },
    ],
  };

  const outputsByAgent = {
    'solo-agent': 'Solo scout transcript output',
    'group-agent-1': 'Grouped alpha transcript output',
    'group-agent-2': 'Grouped beta transcript output',
  };

  await page.route('**/api/subagents/output*', async (route) => {
    const url = new URL(route.request().url());
    const agentId = url.searchParams.get('agent') || '';
    const text = outputsByAgent[agentId] || 'Subagent output';
    await route.fulfill({
      json: {
        ok: true,
        data: {
          source: 'foreground',
          updatedAt: Date.now(),
          agent: { id: agentId, name: agentId, status: 'done', recentOutput: [text] },
        },
      },
    });
  });
  await page.route('**/api/subagents', async (route) => {
    if (route.request().method() !== 'GET') { await route.continue(); return; }
    await route.fulfill({ json: { ok: true, data: overviewPayload } });
  });

  const openSessions = async () => {
    await page.getByRole('navigation', { name: 'Phone destinations' }).getByRole('button', { name: 'Sessions', exact: true }).click();
    await expect(page.locator('#mobileSessionsRoute')).toBeVisible();
    await expect(page.locator('#mobileSessionsList .session-shelves')).toBeVisible();
  };

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(ownership.baseURL + '/?mobileShell=v2');
  await expect(page.locator('#promptInput')).toBeEnabled();
  await openSessions();

  // Standalone subagent row navigates from Sessions to Chat, makes .layout interactive, and preserves parent identity.
  const soloRow = page.locator('#mobileSessionsList .terminal-tab.terminal-tab-subagent:not(.terminal-tab-subagent-group)').first();
  await expect(soloRow).toBeVisible();
  await soloRow.locator('.terminal-tab-button').click();
  await expect(page.locator('#mobileSessionsRoute')).toBeHidden();
  await expect.poll(() => page.locator('.layout').evaluate(node => node.inert)).toBe(false);
  await expect(page.locator('#subagentTerminalView')).toBeVisible();
  await expect(page.locator('#subagentTerminalTitle')).toContainText('Solo Scout');
  await expect(page.locator('#subagentTerminalMeta')).toContainText(`parent ${first.title}`);
  await expect(page.locator('#subagentTerminalTranscript')).toContainText('Solo scout transcript output');
  await expect(page.locator('#mobileSessionTitle')).toContainText(first.title);

  // Grouped subagent row expands in Sessions and tapping a member navigates to Chat with the member's parent identity.
  await openSessions();
  const subagentGroup = page.locator('#mobileSessionsList .terminal-tab-subagent-group').first();
  await expect(subagentGroup).toBeVisible();
  await subagentGroup.locator('.terminal-tab-group-button').click();
  const groupMember = subagentGroup.locator('.terminal-tab-group-item.terminal-tab-subagent', { hasText: 'Group Beta' });
  await expect(groupMember).toBeVisible();
  await groupMember.locator('.terminal-tab-group-item-button').click();
  await expect(page.locator('#mobileSessionsRoute')).toBeHidden();
  await expect.poll(() => page.locator('.layout').evaluate(node => node.inert)).toBe(false);
  await expect(page.locator('#subagentTerminalView')).toBeVisible();
  await expect(page.locator('#subagentTerminalTitle')).toContainText('Group Beta');
  await expect(page.locator('#subagentTerminalMeta')).toContainText(`parent ${second.title}`);
  await expect(page.locator('#subagentTerminalTranscript')).toContainText('Grouped beta transcript output');
  await expect(page.locator('#mobileSessionTitle')).toContainText(second.title);

  // Stale operation guard: hold parent switch for first.id, switch to second.id Chat and focus composer, then release.
  let activeHold = null;
  const armHold = () => {
    let resolveEntered;
    let resolveGate;
    const entered = new Promise(resolve => { resolveEntered = resolve; });
    const gate = new Promise(resolve => { resolveGate = resolve; });
    activeHold = { entered, gate, resolveEntered, resolveGate };
    return activeHold;
  };
  await page.route('**/api/state*', async (route) => {
    const url = new URL(route.request().url());
    if (activeHold && url.searchParams.get('tab') === first.id) {
      const hold = activeHold;
      activeHold = null;
      hold.resolveEntered();
      await hold.gate;
    }
    await route.continue();
  });

  // Case A: stale subagent click while user switches to second.id Chat and focuses composer.
  const holdChat = armHold();
  await openSessions();
  await soloRow.locator('.terminal-tab-button').click();
  await holdChat.entered;
  await page.locator(`#mobileSessionsList [data-tab-id="${second.id}"] .terminal-tab-button`).click();
  await expect(page.locator('#mobileSessionsRoute')).toBeHidden();
  await expect(page.locator('#subagentTerminalView')).toBeHidden();
  await expect(page.locator('#mobileSessionTitle')).toContainText(second.title);
  await page.locator('#promptInput').focus();
  await expect(page.locator('#promptInput')).toBeFocused();
  const staleStateDone = page.waitForResponse(resp => new URL(resp.url()).pathname === '/api/state' && new URL(resp.url()).searchParams.get('tab') === first.id);
  holdChat.resolveGate();
  await staleStateDone;
  await expect(page.locator('#subagentTerminalView')).toBeHidden();
  await expect(page.locator('#mobileSessionTitle')).toContainText(second.title);
  await expect(page.locator('#promptInput')).toBeFocused();

  // Case B: stale subagent click while user navigates to Activity route.
  const holdActivity = armHold();
  await openSessions();
  await soloRow.locator('.terminal-tab-button').click();
  await holdActivity.entered;
  await page.getByRole('navigation', { name: 'Phone destinations' }).getByRole('button', { name: 'Activity', exact: true }).click();
  await expect(page.locator('#mobileActivityRoute')).toBeVisible();
  const staleActivityDone = page.waitForResponse(resp => new URL(resp.url()).pathname === '/api/state' && new URL(resp.url()).searchParams.get('tab') === first.id);
  holdActivity.resolveGate();
  await staleActivityDone;
  await expect(page.locator('#mobileActivityRoute')).toBeVisible();
  await expect(page.locator('#subagentTerminalView')).toBeHidden();
  await page.unroute('**/api/state*');

  // Classic phone and desktop keep opening subagent views directly without mobile-v2 routing.
  await page.goto(ownership.baseURL + '/');
  await openPhoneClassicDrawer(page);
  const classicSubGroup = page.locator('#tabBar .terminal-tab-subagent-group').first();
  await expect(classicSubGroup).toBeVisible();
  await classicSubGroup.locator('.terminal-tab-group-button').click();
  await classicSubGroup.locator('.terminal-tab-group-item.terminal-tab-subagent', { hasText: 'Group Alpha' }).locator('.terminal-tab-group-item-button').click();
  await expect(page.locator('#terminalTabsDrawerContent')).toBeHidden();
  await expect(page.locator('#subagentTerminalView')).toBeVisible();
  await expect(page.locator('#subagentTerminalTitle')).toContainText('Group Alpha');
  await expect(page.locator('#subagentTerminalMeta')).toContainText(`parent ${second.title}`);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(ownership.baseURL + '/');
  const desktopSolo = page.locator('#tabBar .terminal-tab.terminal-tab-subagent:not(.terminal-tab-subagent-group)').first();
  await expect(desktopSolo).toBeVisible();
  await desktopSolo.locator('.terminal-tab-button').click();
  await expect(page.locator('#subagentTerminalView')).toBeVisible();
  await expect(page.locator('#subagentTerminalTitle')).toContainText('Solo Scout');
  await expect(page.locator('#subagentTerminalMeta')).toContainText(`parent ${first.title}`);
});

test('settled background input wake disables Settle promptly without history fetches or per-pin tab polls', async ({ page, ownership }) => {
  await ready(page, ownership);
  const [first, background] = ownership.tabs;
  await settle(page, background.id);

  const tabsRequests = [];
  const historyRequests = [];
  const onRequest = (request) => {
    const pathname = new URL(request.url()).pathname;
    if (request.method() === 'GET' && pathname === '/api/tabs') tabsRequests.push(Date.now());
    if (request.method() === 'GET' && pathname === '/api/tabs/history') historyRequests.push(Date.now());
  };
  page.on('request', onRequest);

  try {
    // Ordinary Pin must not trigger a /api/tabs poll or /api/tabs/history read.
    const pinAck = page.waitForResponse(resp => new URL(resp.url()).pathname === '/api/session-organization' && resp.request().method() === 'PUT');
    await row(page, first.id).locator('.terminal-tab-button').click({ button: 'right' });
    await page.getByRole('menu').getByRole('menuitem', { name: 'Pin', exact: true }).click();
    await pinAck;
    await expect(row(page, first.id).locator('.terminal-tab-pin-marker')).toBeVisible();
    await page.waitForTimeout(350);
    expect(tabsRequests).toEqual([]);
    expect(historyRequests).toEqual([]);

    // Background pending input wakes the settled thread and disables Settle well before the 10s idle poll.
    await ownership.api('/api/prompt?tab=' + background.id, { message: 'fixture mobile blocker', requestId: 'shelves-prompt-wake-12345678' });
    await expect(body(page, 'top').locator(`[data-tab-id="${background.id}"]`)).toHaveCount(1, { timeout: 3_000 });
    await expect(row(page, background.id).locator('[data-settlement-action="settle"]')).toBeDisabled({ timeout: 3_000 });
    expect(tabsRequests.length).toBeGreaterThanOrEqual(1);
    expect(historyRequests).toEqual([]);

    await row(page, background.id).locator('.terminal-tab-button').click();
    await expect(page.locator('#extensionDialog')).toBeVisible();
    await page.locator('#extensionDialog').getByRole('button', { name: 'Yes', exact: true }).click();
    await expect(page.locator('#extensionDialog')).toBeHidden();
  } finally {
    page.off('request', onRequest);
  }
});

test('optimistic Settle that loses to background input shows conflict retry, promptly reconciles live state, and preserves approval routing', async ({ page, ownership }) => {
  await ready(page, ownership);
  const background = ownership.tabs[1];

  let holdFirstSettle = true;
  let markSettleHeld;
  let releaseSettleHold;
  const settleHeld = new Promise(resolve => { markSettleHeld = resolve; });
  const settleRelease = new Promise(resolve => { releaseSettleHold = resolve; });

  await page.route('**/api/session-organization', async (route) => {
    const req = route.request();
    if (holdFirstSettle && req.method() === 'PUT') {
      let isSettle = false;
      try {
        isSettle = req.postDataJSON()?.actions?.some(item => item?.action === 'settle') === true;
      } catch {
        isSettle = false;
      }
      if (isSettle) {
        holdFirstSettle = false;
        markSettleHeld();
        await settleRelease;
      }
    }
    await route.continue();
  });

  const tabsRequests = [];
  const historyRequests = [];
  const orgWriteRequests = [];
  let trackTraffic = false;
  const onRequest = (request) => {
    if (!trackTraffic) return;
    const pathname = new URL(request.url()).pathname;
    if (request.method() === 'GET' && pathname === '/api/tabs') tabsRequests.push(Date.now());
    if (request.method() === 'GET' && pathname === '/api/tabs/history') historyRequests.push(Date.now());
    if (request.method() === 'PUT' && pathname === '/api/session-organization') orgWriteRequests.push(Date.now());
  };
  page.on('request', onRequest);

  try {
    const initialSettleResponsePromise = page.waitForResponse(resp => {
      if (resp.request().method() !== 'PUT' || new URL(resp.url()).pathname !== '/api/session-organization') return false;
      try {
        return resp.request().postDataJSON()?.actions?.some(item => item?.action === 'settle') === true;
      } catch {
        return false;
      }
    });

    await row(page, background.id).locator('[data-settlement-action="settle"]').click();
    await expect(body(page, 'settled').locator(`[data-tab-id="${background.id}"]`)).toHaveCount(1);
    await settleHeld;

    await ownership.api('/api/prompt?tab=' + background.id, {
      message: 'fixture mobile blocker',
      requestId: 'shelves-settle-conflict-12345678',
    });
    await expect.poll(
      async () => (await ownership.api('/api/tabs')).tabs.find(tab => tab.id === background.id)?.pendingExtensionUiRequestCount ?? 0,
      { timeout: 10_000 },
    ).toBeGreaterThan(0);

    trackTraffic = true;
    releaseSettleHold();

    const settleResponse = await initialSettleResponsePromise;
    expect(settleResponse.status()).toBe(409);
    const settlePayload = await settleResponse.json();
    expect(settlePayload?.ok).toBe(false);
    expect(settlePayload?.data?.committed).toBe(false);
    expect(settlePayload?.data?.results?.[0]).toMatchObject({
      ok: false,
      action: 'settle',
      code: 'CONVERSATION_ACTIVE',
    });

    const conflictNotice = page.locator('#tabBar .sidebar-organization-notice-conflict[data-conflict-code="CONVERSATION_ACTIVE"]');
    await expect(conflictNotice).toBeVisible();
    await expect(conflictNotice).toContainText('Cannot settle a conversation while it is working or awaiting input');
    await expect(conflictNotice.locator('[data-conflict-retry]')).toHaveText('Retry Settle');
    await expect(conflictNotice.locator('[data-conflict-dismiss]')).toBeVisible();

    await expect(body(page, 'top').locator(`[data-tab-id="${background.id}"]`)).toHaveCount(1, { timeout: 3_000 });
    await expect(body(page, 'settled').locator(`[data-tab-id="${background.id}"]`)).toHaveCount(0);
    await expect(row(page, background.id)).toContainText('Input needed', { timeout: 3_000 });
    await expect(row(page, background.id).locator('[data-settlement-action="settle"]')).toBeDisabled({ timeout: 3_000 });
    await expect(conflictNotice).toBeVisible();
    await expect(conflictNotice.locator('[data-conflict-retry]')).toBeVisible();
    expect(tabsRequests.length).toBeGreaterThanOrEqual(1);
    expect(tabsRequests.length).toBeLessThanOrEqual(2);
    expect(historyRequests).toEqual([]);
    expect(orgWriteRequests).toEqual([]);

    await row(page, background.id).locator('.terminal-tab-button').click();
    await expect(page.locator('#extensionDialog')).toBeVisible();
    await expect(page.locator('#dialogTitle')).toHaveText('Fixture blocker');
    const approvalResponsePromise = page.waitForResponse(
      resp => new URL(resp.url()).pathname === '/api/extension-ui-response' && resp.request().method() === 'POST',
    );
    await page.locator('#extensionDialog').getByRole('button', { name: 'Yes', exact: true }).click();
    const approvalResponse = await approvalResponsePromise;
    expect(approvalResponse.ok()).toBe(true);
    expect(new URL(approvalResponse.url()).searchParams.get('tab')).toBe(background.id);
    expect(approvalResponse.request().postDataJSON()).toMatchObject({
      id: 'fixture_blocker_12345678',
      confirmed: true,
    });
    await expect(page.locator('#extensionDialog')).toBeHidden();
    expect(orgWriteRequests).toEqual([]);

    await expect(row(page, background.id).locator('[data-settlement-action="settle"]')).toBeEnabled({ timeout: 5_000 });
    const retryResponsePromise = page.waitForResponse(
      resp => resp.request().method() === 'PUT' && new URL(resp.url()).pathname === '/api/session-organization',
    );
    await conflictNotice.locator('[data-conflict-retry]').click();
    const retryResponse = await retryResponsePromise;
    expect(retryResponse.ok()).toBe(true);
    const retryPayload = await retryResponse.json();
    expect(retryPayload?.data?.committed).toBe(true);
    expect(retryPayload?.data?.results?.[0]?.record?.place).toBe('settled');
    await expect(conflictNotice).toHaveCount(0);
    await expect(body(page, 'settled').locator(`[data-tab-id="${background.id}"]`)).toHaveCount(1);
    expect(orgWriteRequests).toHaveLength(1);
    expect(historyRequests).toEqual([]);
  } finally {
    releaseSettleHold?.();
    page.off('request', onRequest);
    await page.unroute('**/api/session-organization');
  }
});

test('keyboard menu stays open and focused across held Settle acknowledgement and redraw while preserving Escape and phone drawer dismissal', async ({ page, ownership }) => {
  await ready(page, ownership);
  const first = ownership.tabs[0];
  const control = () => row(page, first.id).locator('.terminal-tab-button');
  await header(page, 'settled').click();
  await expect(body(page, 'settled')).toBeVisible();

  // Hold the Settle PUT so Shift+F10 opens the menu BEFORE network acknowledgement arrives.
  let markPutEntered;
  let releasePut;
  let holdNextPut = true;
  const putEntered = new Promise(resolve => { markPutEntered = resolve; });
  const putGate = new Promise(resolve => { releasePut = resolve; });
  await page.route('**/api/session-organization', async (route) => {
    if (holdNextPut && route.request().method() === 'PUT') {
      holdNextPut = false;
      markPutEntered();
      await putGate;
    }
    await route.continue();
  });

  try {
    await control().click({ button: 'right' });
    await page.getByRole('menu').getByRole('menuitem', { name: 'Settle', exact: true }).click();
    await putEntered;
    await expect(body(page, 'settled').locator(`[data-tab-id="${first.id}"]`)).toHaveCount(1);
    await expect(control()).toBeFocused();

    // Open keyboard menu while Settle ack is still in flight and navigate to Unsettle.
    await page.keyboard.press('Shift+F10');
    const menu = page.getByRole('menu');
    const unsettleItem = menu.getByRole('menuitem', { name: 'Unsettle', exact: true });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    await unsettleItem.focus();
    await expect(unsettleItem).toBeFocused();

    // Release Settle PUT acknowledgement and wait for the post-ack redraw frame to run.
    const putAck = page.waitForResponse(resp => new URL(resp.url()).pathname === '/api/session-organization' && resp.request().method() === 'PUT');
    releasePut();
    await putAck;
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

    // Menu must remain open and keep keyboard focus on Unsettle across the redraw.
    await expect(menu).toBeVisible();
    await expect(unsettleItem).toBeFocused();

    // Normal Escape dismissal still closes the menu and returns focus to the row.
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(control()).toBeFocused();

    // Reopen with Shift+F10 and execute Unsettle via keyboard.
    await page.keyboard.press('Shift+F10');
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitem', { name: 'Unsettle', exact: true }).press('Enter');
    await expect(body(page, 'top').locator(`[data-tab-id="${first.id}"]`)).toHaveCount(1);
    await expect(control()).toBeFocused();
  } finally {
    await page.unroute('**/api/session-organization');
  }

  // Phone Classic: opening the menu inside the drawer and dismissing the drawer closes both.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(ownership.baseURL + '/');
  await openPhoneClassicDrawer(page);
  const trigger = page.locator(`#tabBar [data-sidebar-menu-trigger="tab:${first.id}"]`);
  await expect(trigger).toBeVisible();
  await trigger.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await page.locator('#terminalTabsToggleButton').click();
  await expect(page.locator('#terminalTabsDrawerContent')).toBeHidden();
  await expect(page.getByRole('menu')).toBeHidden();
});
