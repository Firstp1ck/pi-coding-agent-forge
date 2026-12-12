import { expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from './empty-startup-fixture.mjs';

test.use({ video: 'off', serviceWorkers: 'block', viewport: { width: 1440, height: 900 } });

function initGitRepo(dir) {
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: dir, stdio: 'ignore' });
}

test('zero-tab draft exposes slash commands, live git footer + pickers, files, and connected Control Deck before first message', async ({ page, emptyStartup }, info) => {
  const repoDir = join(emptyStartup.root, 'draft-repo');
  await mkdir(repoDir, { recursive: true });
  initGitRepo(repoDir);
  await writeFile(join(repoDir, 'README.md'), '# Draft Repo\nInitial line\n');
  execFileSync('git', ['add', 'README.md'], { cwd: repoDir, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'Initial commit'], { cwd: repoDir, stdio: 'ignore' });
  await writeFile(join(repoDir, 'README.md'), '# Draft Repo\nInitial line\nDirty change\n');

  await emptyStartup.api('/api/path-fast-picks', { picks: [{ cwd: repoDir, displayCwd: repoDir }] });
  await page.route('**/api/update-status*', route => route.fulfill({ json: { ok: true, data: { updateAvailable: false } } }));
  await page.addInitScript(() => localStorage.setItem('pi-webui-shell-preferences-v1', JSON.stringify({ v: 1, desktopLayout: 'classic' })));
  await page.goto(emptyStartup.baseURL);

  await expect(page.locator('#emptyStartTitle')).toHaveText('Start a conversation');
  await expect(page.locator('#promptInput')).toBeEditable();

  // 1. Slash commands work immediately before any thread exists.
  await expect(page.locator('#commandsBox')).not.toHaveText('Loading…');
  await page.locator('#promptInput').click();
  await page.locator('#promptInput').fill('/set');
  await expect(page.locator('#commandSuggest')).toBeVisible();
  await expect(page.locator('#commandSuggest')).toContainText('/settings');
  await page.locator('#promptInput').fill('');

  // 2. Control Deck model & thinking controls are connected before first message.
  await page.locator('#sidePanelSectionToggleControls').click();
  await expect(page.locator('#modelSelect option').first()).toBeAttached();
  await page.locator('#thinkingSelect').selectOption('medium');
  await page.locator('#setThinkingButton').click();
  await expect(page.locator('#statusBar')).toContainText('medium');

  // 3. Selecting a Git folder activates git-footer-status, branch picker, git changes dialog, and files without spawning Pi.
  await page.locator('.empty-start-recent-item').click();
  await expect(page.locator('#statusBar')).toHaveClass(/statusbar-git-footer/);
  await expect(page.locator('#statusBar')).toContainText('main');
  await expect(page.locator('#statusBar')).toContainText('~1');

  // Open branch picker from the draft git footer.
  await page.locator('#statusBar').getByRole('button', { name: /git branch: main/i }).click();
  await expect(page.getByRole('listbox', { name: 'Git branches and worktrees' })).toBeVisible();
  await expect(page.getByRole('listbox', { name: 'Git branches and worktrees' })).toContainText('main');
  await page.keyboard.press('Escape');

  // Open Git Changes diff modal from the draft git footer.
  await page.locator('#statusBar').getByRole('button', { name: /working tree changes/i }).click();
  await expect(page.locator('#gitChangesDialog')).toBeVisible();
  await expect(page.locator('#gitChangesBody')).toContainText('README.md');
  await page.locator('#gitChangesCloseButton').click();
  await expect(page.locator('#gitChangesDialog')).toBeHidden();

  // File tree loaded for the draft folder.
  await page.locator('#sidePanelSectionToggleFiles').click();
  await expect(page.locator('#fileTreeRoot')).toContainText('README.md');

  // Verify zero tabs and zero Pi RPC processes were spawned so far.
  expect((await emptyStartup.api('/api/tabs')).tabs).toEqual([]);
  expect(await emptyStartup.starts()).toEqual([]);

  const shotPath = info.outputPath('draft-connected-experience.png');
  await page.screenshot({ path: shotPath, fullPage: true });
  await info.attach('draft-connected-experience', { path: shotPath, contentType: 'image/png' });

  // 4. Sending the first message creates exactly one tab and forwards the draft thinking level.
  await page.locator('#promptInput').fill('Hello from connected draft');
  await page.locator('#sendButton').click();
  await expect.poll(async () => (await emptyStartup.commands()).filter(item => item.type === 'prompt' && item.message === 'Hello from connected draft').length).toBe(1);
  await expect.poll(async () => (await emptyStartup.commands()).filter(item => item.type === 'set_thinking_level').length).toBeGreaterThanOrEqual(1);
  await expect(page.locator('#thinkingSelect')).toHaveValue('medium');
  expect((await emptyStartup.api('/api/tabs')).tabs).toHaveLength(1);
});

test('Pi release notes dialog never renders vunknown and displays pathGuidance when bundled and PATH Pi differ', async ({ page, emptyStartup }) => {
  await page.route('**/api/update-status*', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      ok: true,
      data: {
        updateAvailable: false,
        canRunUpdate: true,
        updateInProgress: false,
        nativeJobs: { pi: null, webui: null },
        nativeJobDiscoveryError: '',
        pi: {
          checked: true,
          currentVersion: '1.9.1',
          activeRuntimeVersion: '1.8.0',
          pathInstallationVersion: '1.9.1',
          latestVersion: '1.9.1',
          updateAvailable: false,
          pathGuidance: 'Active dev checkout bundles Pi v1.8.0; PATH Pi is v1.9.1. Run npm update in pi-package-webui to align the dev checkout.',
        },
        webui: { checked: true, currentVersion: '0.11.6', latestVersion: '0.11.6', updateAvailable: false },
      },
    }),
  }));
  await page.route('**/api/pi-release-notes', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ ok: true, data: { version: '1.9.1', tagName: 'v1.9.1', title: 'Pi v1.9.1', body: 'Release notes body' } }),
  }));

  await page.addInitScript(() => localStorage.setItem('pi-webui-shell-preferences-v1', JSON.stringify({ v: 1, desktopLayout: 'classic' })));
  await page.goto(emptyStartup.baseURL);
  await expect(page.locator('#piVersionButton')).toBeVisible();
  await page.locator('#piVersionButton').click();
  await expect(page.locator('#piReleaseNotesDialog')).toBeVisible();
  await expect(page.locator('#piComponentUpdateStatus')).not.toContainText('vunknown');
  await expect(page.locator('#piComponentUpdateStatus')).toContainText('Pi is up to date.');
  await expect(page.locator('#piComponentUpdateStatus')).toContainText('PATH Pi is v1.9.1');
});
