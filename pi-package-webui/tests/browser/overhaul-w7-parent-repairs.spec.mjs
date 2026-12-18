import { expect } from '@playwright/test';
import { test } from './session-fixture.mjs';

for (const width of [390, 768]) {
  test(`More traps reverse Tab from its initial heading and releases on resize at ${width}px`, async ({ page, ownership }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`${ownership.baseURL}/?mobileShell=v2&tabletShell=v2&tab=${ownership.tabs[0].id}`);
    await expect(page.locator('#chat')).toContainText('fake answer');
    await page.locator('#promptInput').fill('Retain this drawer draft');
    await page.locator('#mobileMoreButton').click();
    const surface = page.locator('#mobileShellSurface');
    await expect(page.locator('#mobileSurfaceTitle')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    expect(await surface.evaluate(node => node.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(surface).toBeHidden();
    await expect(page.locator('#mobileMoreButton')).toBeFocused();
    await page.locator('#mobileMoreButton').click();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.locator('#mobileShellV2')).toBeHidden();
    await expect(surface).not.toHaveAttribute('aria-modal', 'true');
    await page.locator('#promptInput').focus();
    await page.keyboard.press('Tab');
    expect(await surface.evaluate(node => node.contains(document.activeElement))).toBe(false);
    await expect(page.locator('#promptInput')).toHaveValue('Retain this drawer draft');
  });
}

test('rapid keyboard resizing accumulates intended widths during the transition', async ({ page, ownership }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(`${ownership.baseURL}/?shell=classic&tab=${ownership.tabs[0].id}`);
  await expect(page.locator('#chat')).toContainText('fake answer');
  const handle = page.locator('#sidePanelResizeHandle');
  await expect(handle).toBeVisible();
  await handle.focus();
  const initial = Number(await handle.getAttribute('aria-valuenow'));
  const maximum = Number(await handle.getAttribute('aria-valuemax'));
  expect(initial + 240).toBeLessThanOrEqual(maximum);
  // Dispatch in one browser task so the layout cannot settle between keys.
  await handle.evaluate(node => {
    for (let index = 0; index < 3; index += 1) {
      node.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true, cancelable: true }));
    }
  });
  await expect(handle).toHaveAttribute('aria-valuenow', String(initial + 240));
  await expect.poll(() => page.locator('#sidePanel').evaluate(node => Math.round(node.getBoundingClientRect().width))).toBe(initial + 240);
  await expect.poll(async () => (await ownership.api('/api/interface-preferences')).layout.sidePanel.panelWidths.right).toBe(initial + 240);
});

// Top navigation keeps the inline Summary button; compact left rows offer the same action and busy state in their menu.
for (const [outcome, navigation] of [['success', 'top'], ['failure', 'top'], ['success', 'left'], ['failure', 'left']]) {
  test(`retired summary ${outcome} releases busy state after same-tab replacement with ${navigation} navigation`, async ({ page, ownership }, testInfo) => {
    const tabId = ownership.tabs[0].id;
    await page.addInitScript(navigation => localStorage.setItem('pi-webui-shell-preferences-v1', JSON.stringify({ v: 1, desktopLayout: 'focused', navigation })), navigation);
    await page.route('**/api/commands?*', route => route.fulfill({ json: { ok: true, data: { commands: [{ name: 'summary', source: 'extension' }, { name: 'summary-setup', source: 'extension' }] } } }));
    await page.route('**/api/session-summary/preferences?*', route => route.fulfill({ json: { ok: true, data: { preferences: { configured: true, enabled: false }, summary: { version: 1, status: 'idle', configured: true, enabled: false, durable: false } } } }));
    let release;
    let requests = 0;
    const gate = new Promise(resolve => { release = resolve; });
    await page.route('**/api/session-summary/generate?*', async route => {
      const first = ++requests === 1;
      if (first) await gate;
      if (first && outcome === 'failure') return route.fulfill({ status: 500, json: { ok: false, error: 'Retired generation failure' } });
      await route.fulfill({ json: { ok: true, data: { summary: { version: 1, status: 'success', configured: true, title: first ? 'OLD TARGET' : 'NEW TARGET', summaryMarkdown: first ? 'Old target result' : 'Replacement result' } } } });
    });
    try {
      await page.goto(`${ownership.baseURL}/?tab=${tabId}`);
      await expect(page.locator('#chat')).toContainText('fake answer');
      await expect(page.locator('#eventLog')).toContainText('connected to');
      const initialState = await ownership.api(`/api/state?tab=${tabId}`);
      const initial = initialState.sessionId;
      const initialTabCount = await page.locator('#tabBar [role="tab"]').count();
      let injectedParentSession = null;
      await page.route('**/api/new-session*', async route => {
        if (route.request().method() !== 'POST') return route.continue();
        const body = JSON.parse(route.request().postData() || '{}');
        // Ordinary New session opens a separate tab; inject explicit parentSession to exercise real in-place replacement.
        injectedParentSession = initialState.sessionFile || 'explicit-parent-session';
        await route.continue({
          postData: JSON.stringify({ ...body, parentSession: injectedParentSession }),
        });
      });
      const inline = page.locator(`#tabBar [data-tab-id="${tabId}"] .terminal-tab-summary-button`);
      const menuItem = page.getByRole('menu').getByRole('menuitem', { name: 'Session summary', exact: true });
      const openMenu = async () => {
        await page.locator(`#tabBar [data-tab-id="${tabId}"] [role="tab"]`).click({ button: 'right' });
        await expect(menuItem).toBeVisible();
      };
      const runSummary = async () => {
        if (navigation === 'top') return inline.click();
        await openMenu();
        await menuItem.click();
      };
      const expectSummaryEnabled = async enabled => {
        if (navigation === 'top') {
          await expect(inline)[enabled ? 'toBeEnabled' : 'toBeDisabled']();
          if (enabled) await expect(inline).toHaveAttribute('aria-busy', 'false');
          return;
        }
        await expect(inline).toHaveCount(0);
        await openMenu();
        await expect(menuItem)[enabled ? 'toBeEnabled' : 'toBeDisabled']();
        // Escape inside the menu closes only the menu, never the summary overlay beneath it.
        await page.getByRole('menu').getByRole('menuitem').first().press('Escape');
        await expect(menuItem).toBeHidden();
      };
      await runSummary();
      await expect.poll(() => requests).toBe(1);
      await expectSummaryEnabled(false);
      await page.locator('#sessionSummaryOverlayCloseButton').click();
      await page.getByRole('navigation', { name: 'Workspace destinations' }).getByRole('button', { name: 'All tools', exact: true }).click();
      await page.locator('#shellToolsLauncher').getByRole('button', { name: 'New session', exact: true }).click();
      await expect(page.locator('#confirmationDialog')).toBeVisible();
      const replacement = page.waitForResponse(response => new URL(response.url()).pathname === '/api/new-session');
      await page.locator('#confirmationConfirmButton').click();
      const replacementResponse = await replacement;
      expect(replacementResponse.ok()).toBe(true);
      const replacementPayload = await replacementResponse.json();
      expect(injectedParentSession).toBeTruthy();
      expect(replacementPayload.data?.nextTabId).toBeUndefined();
      expect(replacementPayload.tab?.id ?? replacementPayload.data?.tab?.id).toBe(tabId);
      await expect(page.locator('#tabBar [role="tab"]')).toHaveCount(initialTabCount);
      await expect(page.locator(`#tabBar [data-tab-id="${tabId}"] [role="tab"]`)).toHaveAttribute('aria-selected', 'true');
      await expect.poll(async () => (await ownership.api(`/api/state?tab=${tabId}`)).sessionId).not.toBe(initial);
      await expect(page.locator('#confirmationDialog')).toBeHidden();
      const completion = page.waitForResponse(response => new URL(response.url()).pathname === '/api/session-summary/generate');
      release();
      await completion;
      await expectSummaryEnabled(true);
      await expect(page.locator('#sessionSummaryOverlay')).not.toContainText('OLD TARGET');
      await runSummary();
      await expect(page.locator('#sessionSummaryOverlay')).toContainText('NEW TARGET');
      await expect(page.locator('#sessionSummaryOverlay')).toContainText('Replacement result');
      await expectSummaryEnabled(true);
      expect(requests).toBe(2);
      await page.screenshot({ path: testInfo.outputPath(`summary-${outcome}-${navigation}-recovered.png`), animations: 'disabled' });
    } finally { release(); }
  });
}
