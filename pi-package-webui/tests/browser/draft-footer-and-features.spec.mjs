import { expect } from '@playwright/test';
import { access, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { OPTIONAL_FEATURE_CATALOG } from '../../lib/optional-feature-catalog.mjs';
import { test } from './empty-startup-fixture.mjs';
import { navigateFocused } from './focused-navigation-fixture.mjs';

test.use({ video: 'off', serviceWorkers: 'block', viewport: { width: 1440, height: 900 }, actionTimeout: 8_000 });
test.setTimeout(60_000);

const usernamePrompt = 'git-footer-status-setup: GitHub username for origin remotes';

async function capture(page, info, name) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true });
  await info.attach(name, { path, contentType: 'image/png' });
}

test('No Project draft renders the git-footer-status footer and its cwd chip opens the folder picker', async ({ page, emptyStartup }, info) => {
  await page.addInitScript(() => localStorage.setItem('pi-webui-shell-preferences-v1', JSON.stringify({ v: 1, desktopLayout: 'classic' })));
  await page.goto(emptyStartup.baseURL);
  await expect(page.locator('#emptyStartTitle')).toHaveText('Start a conversation');

  const statusBar = page.locator('#statusBar');
  await expect(statusBar).toHaveClass(/statusbar-git-footer/);
  await expect(statusBar).not.toContainText('Ready for your first message');
  const cwdChip = statusBar.getByRole('button', { name: /No Project/ });
  await expect(cwdChip).toBeVisible();
  await capture(page, info, 'no-project-draft-footer');

  await cwdChip.click();
  await expect(page.locator('#pathPickerDialog')).toBeVisible();
  expect(await emptyStartup.starts()).toEqual([]);
});

test('"no repo" chip on a draft starts the thread in that folder and opens Git setup', async ({ page, emptyStartup }, info) => {
  const plainDir = join(emptyStartup.root, 'plain-folder');
  await mkdir(plainDir, { recursive: true });
  await emptyStartup.api('/api/path-fast-picks', { picks: [{ cwd: plainDir, displayCwd: plainDir }] });
  await page.addInitScript(() => localStorage.setItem('pi-webui-shell-preferences-v1', JSON.stringify({ v: 1, desktopLayout: 'classic' })));
  await page.goto(emptyStartup.baseURL);
  await expect(page.locator('#promptInput')).toBeEditable();

  await page.locator('.empty-start-recent-item').click();
  const noRepo = page.locator('#statusBar').getByRole('button', { name: /no repo/i });
  await expect(noRepo).toBeVisible();
  await page.locator('#promptInput').fill('Keep this draft text');

  await noRepo.click();
  await expect(page.locator('#confirmationDialog')).toBeVisible();
  expect(await emptyStartup.starts()).toEqual([]);
  const answered = page.waitForEvent('dialog').then(async dialog => {
    expect(dialog.message()).toBe(usernamePrompt);
    await dialog.accept('octocat');
  });
  await page.getByRole('button', { name: 'Start thread', exact: true }).click();
  await answered;

  await expect(page.locator('#gitWorkflowTitle')).toHaveText('Initialize Git repository');
  const tabs = (await emptyStartup.api('/api/tabs')).tabs;
  expect(tabs).toHaveLength(1);
  expect(tabs[0].cwd).toBe(plainDir);
  await expect(page.locator('#promptInput')).toHaveValue('Keep this draft text');
  // Starting the thread must not send the draft text as a prompt.
  expect((await emptyStartup.commands()).filter(item => item.type === 'prompt' && item.message.includes('Keep this draft text'))).toEqual([]);

  await page.locator('#gitWorkflowActions').getByRole('button', { name: /^Run git init/ }).click();
  await expect(page.locator('#gitWorkflowTitle')).toHaveText('Choose repository stack');
  await access(join(plainDir, '.git', 'HEAD'));
  await capture(page, info, 'draft-no-repo-git-init');
});

test('draft Optional features read as enabled for registered packages instead of "Available locally"', async ({ page, emptyStartup }, info) => {
  const ready = { btwCommand: 'local-resource', questionnaire: 'registered', gitFooterStatus: 'local-resource' };
  const snapshot = {
    revision: 'draft-features', phase: 'ready', installKind: 'fresh', summary: { ready: 3, missing: OPTIONAL_FEATURE_CATALOG.length - 3 },
    features: OPTIONAL_FEATURE_CATALOG.map(feature => {
      const state = ready[feature.featureId] || 'missing';
      const isReady = state !== 'missing';
      return { ...feature, state, installed: isReady, configured: state === 'registered', locallyConfigured: state === 'local-resource', ready: isReady, installedVersion: isReady ? '9.9.9' : '' };
    }),
  };
  await page.route('**/api/optional-features', route => route.fulfill({ json: { ok: true, data: snapshot } }));
  // The server's draft probe lists commands of registered companions; btw is one.
  await page.route('**/api/commands?*', async route => {
    const url = new URL(route.request().url());
    if (url.searchParams.get('draft') !== '1') return route.fallback();
    await route.fulfill({ json: { ok: true, data: { draft: true, rpcRunning: false, commands: [
      { name: 'settings', source: 'native', description: 'Open settings menu' },
      { name: 'btw', source: 'extension', description: 'Ask a side question' },
    ] } } });
  });
  await page.addInitScript(() => localStorage.setItem('pi-webui-shell-preferences-v1', JSON.stringify({ v: 1, desktopLayout: 'focused' })));
  await page.goto(emptyStartup.baseURL);
  await expect(page.locator('#promptInput')).toBeEditable();

  await navigateFocused(page, 'Settings');
  await page.getByRole('navigation', { name: 'Settings categories' }).getByRole('button', { name: 'Features', exact: true }).click();
  const box = page.locator('#optionalFeaturesBox');
  await expect(box).toBeVisible();

  const row = id => box.locator(`[data-settings-feature="${id}"]`);
  // Detected through the draft command catalog.
  await expect(row('btwCommand').locator('.optional-feature-pill')).toHaveText('Enabled');
  // No command to detect; registration stands in until the thread starts.
  await expect(row('questionnaire').locator('.optional-feature-pill')).toHaveText('Enabled');
  await expect(row('questionnaire')).toContainText('loads when your first message starts the thread');
  await expect(box).not.toContainText('Available locally');
  await expect(box.getByRole('button', { name: 'Reload', exact: true })).toHaveCount(0);
  await expect(row('releaseNpm').locator('.optional-feature-pill')).toHaveText('Install needed');
  expect(await emptyStartup.starts()).toEqual([]);
  await capture(page, info, 'draft-optional-features');
});

test('startup warning Reload also retries the package check on a draft', async ({ page, emptyStartup }) => {
  let audit = { revision: 'draft-audit', phase: 'degraded', features: [], summary: {} };
  await page.route('**/api/optional-features', route => route.fulfill({ json: { ok: true, data: audit } }));
  await page.route('**/api/optional-feature-migration/recheck', route => {
    audit = { ...audit, phase: 'ready' };
    return route.fulfill({ json: { ok: true, data: audit } });
  });
  await page.goto(emptyStartup.baseURL);
  await expect(page.locator('#promptInput')).toBeEditable();

  const warning = page.locator('#optionalFeatureMigrationSurface');
  await expect(warning).toContainText('Web UI started safely without optional companions');
  await warning.getByRole('button', { name: 'Reload', exact: true }).click();
  await expect(warning).toBeHidden();
  expect(audit.phase).toBe('ready');
  expect(await emptyStartup.starts()).toEqual([]);
});
