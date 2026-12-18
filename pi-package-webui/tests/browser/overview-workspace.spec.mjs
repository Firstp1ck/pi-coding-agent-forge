import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { test } from './session-fixture.mjs';
import { routeMatchedScopedModels } from './scoped-models-fixture.mjs';

test.use({ video: 'off', serviceWorkers: 'block', viewport: { width: 1440, height: 1200 }, actionTimeout: 5000 });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pi-webui-shell-preferences-v1', JSON.stringify({ v: 1, desktopLayout: 'focused', overviewOpen: true })));
  await page.route('**/api/update-status*', route => route.fulfill({ json: { ok: true, data: { updateAvailable: false } } }));
  await page.route('**/api/files/workspace-editors', route => route.fulfill({ json: { ok: true, data: [
    { id: 'zed', label: 'Zed' }, { id: 'code', label: 'VS Code' }, { id: 'files', label: 'Files' },
  ] } }));
});

async function openDraft(page) {
  await page.locator('#newTabButton').click();
  await page.locator('#newThreadList [role="option"]').first().click();
  await expect(page.locator('.conversation-overview')).toContainText('Ready to start');
}

test('drafts and sessions share folder, branches and worktrees, changes, model and reasoning controls', async ({ page, ownership }, info) => {
  const cwd = ownership.tabs[0].cwd;
  const git = (...args) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args], { cwd });
  git('init', '-q', '-b', 'main');
  writeFileSync(join(cwd, 'example.txt'), 'original\n');
  git('add', 'example.txt');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Initial');
  git('branch', 'feat/overview');
  writeFileSync(join(cwd, 'example.txt'), 'new\nline\n');
  let reads = 0;
  await page.route('**/api/codex-usage*', route => route.fulfill({ json: { ok: true, data: {
    source: 'codex-cli', fetchedAt: new Date().toISOString(),
    selected: { primary: { windowDurationMins: 300, usedPercent: ++reads === 1 ? 32 : 34, resetsAt: Date.now() + 8040000 },
      secondary: { windowDurationMins: 10080, usedPercent: 68, resetsAt: Date.now() + 280800000 } },
  } } }));
  const model = { provider: 'openai-codex', id: 'gpt-6.1-sol', reasoning: true, contextWindow: 300000 };
  const claude = { provider: 'anthropic', id: 'claude-fixture', reasoning: true, contextWindow: 200000 };
  await page.route('**/api/claude-usage*', route => route.fulfill({ json: { ok: true, data: {
    windows: [{ label: 'Weekly', usedPercent: 57 }], fetchedAt: new Date().toISOString(),
  } } }));
  await page.route('**/api/models?*', route => route.fulfill({ json: { ok: true, data: {
    models: [model, claude], defaultProvider: model.provider, defaultModel: model.id, enabledModels: [model.id, claude.id], defaultThinkingLevel: 'high',
  } } }));
  await routeMatchedScopedModels(page, [model, claude]);
  await page.goto(ownership.baseURL);
  await expect(page.locator('#chat')).toContainText('fake answer');
  const card = page.locator('.conversation-overview');
  for (const draft of [false, true]) {
    if (draft) {
      await openDraft(page);
      await expect(card).toContainText('32% used');
      await expect(card).toContainText('300k tokens');
      await expect(card).toContainText('68% used');
      await card.getByRole('button', { name: 'Refresh provider limits' }).click();
      await expect(card).toContainText('34% used');
      const limits = card.locator('[data-section="limits"]');
      const short = limits.getByRole('progressbar', { name: '5 hours' });
      const weekly = limits.getByRole('progressbar', { name: 'Weekly' });
      await expect(short).toHaveAttribute('aria-valuenow', '34');
      await expect(short).toHaveAttribute('aria-valuetext', /Under pace .*55% of the window elapsed/);
      await expect(weekly).toHaveAttribute('aria-valuetext', /Ahead of pace .*54% of the window elapsed/);
      await limits.screenshot({ path: info.outputPath('pace.png') });
      const markerPosition = bar => bar.evaluate(node => {
        const line = getComputedStyle(node.firstElementChild, '::after');
        if (line.content === 'none' || line.display === 'none' || line.visibility !== 'visible'
            || Number(line.opacity) === 0 || parseFloat(line.height) <= node.clientHeight) return null;
        return Math.round(100 * parseFloat(line.left) / node.clientWidth);
      });
      expect(await markerPosition(weekly)).toBe(54);
      await weekly.hover();
      const tip = page.getByRole('tooltip');
      await expect(tip).toContainText('At this rate, you may run out early.');
      await expect(tip).toContainText('68%');
      await expect(tip).toContainText('54%');
      await expect(tip).toContainText('Resets in 3d 6h');
      const bounds = await limits.boundingBox();
      const popup = await tip.boundingBox();
      expect(popup.x + popup.width).toBeLessThanOrEqual((await weekly.boundingBox()).x);
      const left = Math.floor(popup.x) - 10;
      await page.screenshot({ path: info.outputPath('pace-hover.png'), clip: {
        x: left, y: bounds.y, width: page.viewportSize().width - left, height: bounds.height,
      } });
      expect(await markerPosition(weekly)).toBe(54);
      await page.mouse.move(0, 0);
      expect(await markerPosition(weekly)).toBe(54);
      await card.getByRole('button', { name: 'Refresh provider limits' }).focus();
      await page.keyboard.press('Tab');
      await expect(short).toBeFocused();
      await expect(tip).toContainText('Under pace');
      await expect(tip).toContainText('34%');
      await expect(tip).toContainText('55%');
      expect(await markerPosition(short)).toBe(55);
      await short.blur();
      await card.screenshot({ path: info.outputPath('draft.png') });
      const style = await page.addStyleTag({ content: '.overview-section-body {outline:2px solid #20baa6;outline-offset:3px;border-radius:6px}' });
      await card.screenshot({ path: info.outputPath('draft-marked.png') });
      await style.evaluate(node => node.remove());
      const before = await card.boundingBox();
      const toggle = card.getByRole('button', { name: 'Choose a workspace application' });
      await toggle.click();
      await expect(card.locator('.overview-editor-choices')).toBeVisible();
      expect(await card.boundingBox()).toEqual(before);
      await card.screenshot({ path: info.outputPath('menu.png') });
      const menuFrame = await page.addStyleTag({ content: '.overview-editor-choices {outline:2px solid #20baa6;outline-offset:1px}' });
      await card.screenshot({ path: info.outputPath('menu-marked.png') });
      await menuFrame.evaluate(node => node.remove());
      await page.keyboard.press('Escape');
      await expect(toggle).toBeFocused();
      await card.getByRole('button', { name: 'Open Model', exact: true }).click();
      await page.locator('.footer-model-option').filter({ hasText: claude.id }).click();
      await expect(card).toContainText('57% used');
      await expect(limits.locator('.usage-paced')).toHaveCount(0);
      await expect(card).not.toContainText('34% used');
      await expect(card).toContainText('200k tokens');
      await card.getByRole('button', { name: 'Work', exact: true }).click();
      await expect(card.getByText('Runner', { exact: true })).toBeHidden();
      await card.getByRole('button', { name: 'Work', exact: true }).click();
    }
    await expect(card.getByRole('button', { name: 'Commit and Push' })).toBeVisible();
    await expect(card.locator('[data-item="changes"]')).toContainText('1 file+2−1');
    for (const [name, selector] of [
      ['Branch', '.footer-branch-picker'], ['Changes', '#gitChangesDialog'], ['Folder', draft ? '.draft-workspace-picker' : '#pathPickerDialog'],
      ['Model', '.footer-model-picker'], ['Reasoning', '.footer-thinking-picker'],
    ]) {
      await card.getByRole('button', { name: 'Open ' + name, exact: true }).click();
      const panel = page.locator(selector);
      await expect(panel).toBeVisible();
      if (name === 'Branch') {
        await expect(panel).toContainText('feat/overview');
        await expect(panel.getByRole('button', { name: 'Switch here' })).toBeVisible();
        const bounds = await panel.boundingBox();
        expect(bounds.x + bounds.width).toBeLessThanOrEqual((await card.boundingBox()).x);
      }
      if (name === 'Changes') await expect(panel).toContainText('example.txt');
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
      await expect(card).toBeVisible();
    }
  }
  expect((await ownership.api('/api/tabs')).tabs).toHaveLength(2);
});

test('a folder outside Git offers setup in both states', async ({ page, ownership }) => {
  await page.goto(ownership.baseURL);
  const setup = page.locator('.conversation-overview').getByRole('button', { name: 'Initialize and publish repository' });
  await expect(setup).toBeVisible();
  await openDraft(page);
  await expect(setup).toBeVisible();
  await setup.click();
  await expect(page.getByText(/Start a thread in .* to set up a Git repository/)).toBeVisible();
  expect((await ownership.api('/api/tabs')).tabs).toHaveLength(2);
});
