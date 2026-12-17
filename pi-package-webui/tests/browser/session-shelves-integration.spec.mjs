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
  await page.goto(ownership.baseURL);
  await expect(page.locator('.focused-composer-model-value')).toContainText('fake-model');
  await expect(body(page, 'top')).toBeVisible();
  await expect(header(page, 'top')).toHaveCount(0);
}

async function settle(page, id) {
  await row(page, id).locator('[data-settlement-action="settle"]').click();
  await expect(body(page, 'settled').locator(`[data-tab-id="${id}"]`)).toHaveCount(1);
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
  await expect(page.locator('.session-shelves')).toHaveCount(0);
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
  const control = target.locator('[data-settlement-action]');
  await expect(control).toHaveCount(1);
  await expect(control).toHaveAttribute('data-settlement-action', action);
  await expect(control).toHaveAccessibleName(new RegExp(`^${action === 'settle' ? 'Settle' : 'Unsettle'} \\S`));
  await expect(target.locator('.terminal-tab-title')).toBeVisible();
  await expect(target.locator('.terminal-tab-meta')).toBeVisible();
  const [rowBox, buttonBox, controlBox] = await Promise.all([target.boundingBox(), target.locator('[role="tab"]').boundingBox(), control.boundingBox()]);
  expect(rowBox.height).toBeLessThan(56);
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
