import { expect } from '@playwright/test';
import { test } from './session-fixture.mjs';

test.use({ video: 'off', serviceWorkers: 'block', viewport: { width: 1440, height: 900 }, actionTimeout: 5000 });

test.beforeEach(async ({ page, ownership }) => {
  await page.addInitScript(() => localStorage.setItem('pi-webui-shell-preferences-v1', JSON.stringify({ v: 1, desktopLayout: 'focused', overviewOpen: true })));
  await page.route('**/api/update-status*', route => route.fulfill({ json: { ok: true, data: { updateAvailable: false } } }));
  await page.route('**/api/files/workspace-editors', route => route.fulfill({ json: { ok: true, data: [
    { id: 'zed', label: 'Zed' }, { id: 'code', label: 'VS Code' }, { id: 'files', label: 'Files' },
  ] } }));
  await page.goto(ownership.baseURL);
  await expect(page.locator('#chat')).toContainText('fake answer');
});

test('editor selection follows the workspace and preserves the three work rows', async ({ page, ownership }, info) => {
  const opened = [];
  await page.route('**/api/files/open-workspace*', route => {
    const request = route.request();
    const query = new URL(request.url()).searchParams;
    opened.push({ ...request.postDataJSON(), tab: query.get('tab'), draft: query.get('draft'), cwd: query.get('cwd') });
    return route.fulfill({ json: { ok: true, data: {} } });
  });
  const overview = page.locator('.conversation-overview');
  const work = overview.locator('.conversation-overview-section').filter({ hasText: /^WorkRunner/ });
  await expect(work.locator('.conversation-overview-label')).toHaveText(['Runner', 'Agents', 'Queue']);
  const toggle = overview.getByRole('button', { name: 'Choose a workspace application' });
  await expect(overview.getByRole('button', { name: 'Open in Zed' })).toBeVisible();
  const initialWidth = (await overview.boundingBox()).width;
  await toggle.click();
  const choices = overview.locator('.overview-editor-option');
  await expect(choices).toHaveText(['Zed', 'VS Code', 'Files']);
  await page.setViewportSize({ width: 1440, height: 810 });
  await expect.poll(() => page.locator('#focusedWorkspaceOverview').evaluate(node => node.clientHeight))
    .toBeLessThan((await overview.boundingBox()).height);
  expect((await overview.boundingBox()).width).toBe(initialWidth);
  await page.setViewportSize({ width: 1440, height: 1050 });
  await expect.poll(() => page.locator('#focusedWorkspaceOverview').evaluate(node => node.clientHeight))
    .toBeGreaterThan((await overview.boundingBox()).height);
  await overview.screenshot({ path: info.outputPath('overview-editors.png') });
  const frame = await page.addStyleTag({ content: `
    .overview-launcher, .conversation-overview-section:nth-child(2) .conversation-overview-items {
      outline: 2px solid #20baa6;
      outline-offset: 3px;
      border-radius: 6px;
    }` });
  await overview.screenshot({ path: info.outputPath('overview-editors-marked.png') });
  await frame.evaluate(node => node.remove());
  await page.keyboard.press('Escape');
  await expect(toggle).toBeFocused();
  await expect(choices.first()).toBeHidden();
  await toggle.click();
  await choices.nth(1).click();
  const preferred = overview.getByRole('button', { name: 'Open in VS Code' });
  await expect(preferred).toBeVisible();
  const { id, cwd } = ownership.tabs[0];
  expect(opened).toEqual([{ tab: id, editor: 'code', expectedCwd: cwd, draft: null, cwd: null }]);
  await page.locator('#newTabButton').click();
  await page.locator('#newThreadList [role="option"]').first().click();
  await expect(overview).toContainText('Ready to start');
  await expect(overview).not.toContainText('missing its target thread');
  await expect(work.locator('.conversation-overview-label')).toHaveText(['Runner', 'Agents', 'Queue']);
  await preferred.click();
  await expect.poll(() => opened.length).toBe(2);
  expect(opened[1]).toEqual({ tab: null, editor: 'code', expectedCwd: cwd, draft: '1', cwd });
  expect((await ownership.api('/api/tabs')).tabs).toHaveLength(2);
});

test('failed launch reports the error and refreshes the available choices', async ({ page }) => {
  await page.route('**/api/files/workspace-editors', route => route.fulfill({ json: { ok: true, data: [
    { id: 'files', label: 'Files' },
  ] } }));
  await page.route('**/api/files/open-workspace*', route => route.fulfill({
    status: 400, json: { ok: false, error: 'This editor is unavailable.' },
  }));
  const overview = page.locator('.conversation-overview');
  await overview.getByRole('button', { name: 'Open in Zed' }).click();
  await expect(overview.getByRole('status')).toContainText('This editor is unavailable.');
  await expect(overview.getByRole('button', { name: 'Open in Files' })).toBeEnabled();
  await expect(overview.locator('.overview-editor-toggle')).toBeHidden();
});

test('hover uses one styled hint for native, nested, dynamic and already styled controls', async ({ page }) => {
  const tooltip = page.locator('#footerFloatingTooltip');
  const button = page.locator('.overview-editor-toggle');
  await button.evaluate(node => {
    node.title = 'Duplicate browser tooltip';
    node.parentElement.title = 'Inherited browser tooltip';
  });
  await button.hover();
  await expect(tooltip).toHaveText('Choose an editor or file manager');
  await expect(tooltip).toBeVisible();
  expect(await button.evaluate(node => !!node.closest('[title]'))).toBe(false);
  await page.keyboard.press('Escape');
  await expect(tooltip).toBeHidden();
  const native = page.getByRole('button', { name: 'Overview', exact: true });
  await native.hover();
  await expect(tooltip).toHaveText('Overview');
  await native.evaluate(node => node.title = 'Updated while hovering');
  await expect(tooltip).toHaveText('Updated while hovering');
  await expect(native).not.toHaveAttribute('title', /.+/);
  await page.mouse.move(12, 12);
  await expect(tooltip).toBeHidden();
  await page.keyboard.press('Tab');
  await button.focus();
  await expect(tooltip).toHaveText('Choose an editor or file manager');
  await expect(tooltip).toBeVisible();
});
