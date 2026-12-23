import { navigateFocused } from './focused-navigation-fixture.mjs';
import { expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { test } from './session-fixture.mjs';

test.use({ video: 'off', serviceWorkers: 'block', viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
test.setTimeout(45000);

async function ready(page, ownership, extra = '') {
  await page.addInitScript(() => localStorage.setItem('pi-webui-shell-preferences-v1', JSON.stringify({ v: 1, desktopLayout: 'focused' })));
  await page.goto(`${ownership.baseURL}/?tab=${encodeURIComponent(ownership.tabs[0].id)}${extra}`);
  await expect(page.locator('#promptInput')).toBeVisible();
  await expect(page.locator('#chat')).toContainText('fake answer');
  await page.locator('#promptInput').fill('original draft');
}
async function sessionMenu(page, item) {
  if (!await page.locator('#optionsMenuButton').isVisible()) await page.locator('#composerActionsButton').click();
  await page.locator('#optionsMenuButton').click();
  await page.locator('#optionsSessionSubmenuButton').focus();
  await page.locator('#optionsSessionSubmenuButton').press('ArrowRight');
  await page.locator(item).click();
}
async function preserve(page, ownership) {
  await page.locator(`#tabBar [data-tab-id="${ownership.tabs[0].id}"] .terminal-tab-button`).click();
  await expect(page.locator('#promptInput')).toHaveValue('original draft');
}

test('directory picker Escape closes and restores focus', async ({ page, ownership }, info) => {
  await ready(page, ownership);
  await page.locator('#newTabButton').click();
  await page.locator('#newThreadList').getByRole('option', { name: /Browse…/ }).click();
  await expect(page.locator('#pathPickerDialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#pathPickerDialog')).toBeHidden();
  await expect(page.locator('#newTabButton')).toBeFocused();
  await preserve(page, ownership);
  await page.screenshot({ path: info.outputPath('directory-escape.png') });
});

test('rename sends command to source tab without replacing draft', async ({ page, ownership }) => {
  await ready(page, ownership);
  await sessionMenu(page, '#optionsNameButton');
  await page.getByPlaceholder('New session name').fill('Fixture renamed');
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/prompt' && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Name session', exact: true }).click();
  const request = (await response).request();
  expect(new URL(request.url()).searchParams.get('tab')).toBe(ownership.tabs[0].id);
  expect(request.postDataJSON().message).toBe('/name Fixture renamed');
  await preserve(page, ownership);
});

test('tree cancel and selection target the original tab', async ({ page, ownership }) => {
  await ready(page, ownership);
  await page.route('**/api/session-tree?*', route => route.fulfill({ json: { ok: true, data: { nodes: [{ id: 'tree-1', type: 'message', title: 'Fixture user', text: 'tree point' }] } } }));
  await page.route('**/api/tree-navigate?*', route => route.fulfill({ json: { ok: true, data: { message: 'Navigated fixture' } } }));
  await sessionMenu(page, '#optionsTreeButton');
  await expect(page.locator('#nativeCommandTitle')).toHaveText('/tree');
  await page.keyboard.press('Escape');
  await expect(page.locator('#nativeCommandDialog')).toBeHidden();
  await preserve(page, ownership);
  await sessionMenu(page, '#optionsTreeButton');
  const item = page.locator('.native-selector-item').first();
  await expect(item).toBeVisible();
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/tree-navigate' && r.request().method() === 'POST');
  await item.click();
  expect(new URL((await response).url()).searchParams.get('tab')).toBe(ownership.tabs[0].id);
});

test('effort applies to source session', async ({ page, ownership }) => {
  await ready(page, ownership);
  await page.locator('#statusBar .footer-thinking.footer-meta-action').click();
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/thinking' && r.request().method() === 'POST');
  await page.getByRole('listbox', { name: 'Thinking effort', exact: true }).getByRole('option', { name: 'high', exact: true }).click();
  const req = (await response).request();
  expect(new URL(req.url()).searchParams.get('tab')).toBe(ownership.tabs[0].id);
  expect(req.postDataJSON()).toMatchObject({ level: 'high' });
  await preserve(page, ownership);
});

test('message copy and edit retry cancellation retain draft', async ({ page, ownership, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await ready(page, ownership);
  const copy = page.locator('#chat .message-copy-button').first();
  await copy.click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).not.toBe('');
  await page.locator('#chat .message-edit-retry-button').first().click();
  await expect(page.locator('#editRetryDialog')).toBeVisible();
  await page.locator('#editRetryText').fill('edited fixture');
  await page.locator('#editRetryCancelButton').click();
  await expect(page.locator('#editRetryDialog')).toBeHidden();
  await preserve(page, ownership);
});

test('focused split keeps Compact controls and preserves source and split sessions', async ({ page, ownership }, info) => {
  await page.addInitScript(() => {
    localStorage.setItem('pi-webui-mobile-shell-v2', 'preview');
    localStorage.setItem('pi-webui-tablet-shell-v2', 'preview');
    const raw = JSON.stringify({
      type: 'firstpick.git-footer-status.footer', version: 1, generatedAt: Date.now(), visibility: {},
      main: [{ key: 'tokens', label: 'tokens', value: '320' }, { key: 'context', label: 'context', value: '2%' }],
      meta: [{ key: 'cwd', label: 'cwd', value: 'project' }, { key: 'model', label: 'model', value: 'fake/fake-model' },
        { key: 'thinking', label: 'effort', value: 'off' }],
    });
    localStorage.setItem('pi-webui-git-footer-webui-payload-cache', JSON.stringify({ raw, cwd: '', savedAt: Date.now() }));
  });
  await page.route('**/api/commands*', route => route.fulfill({
    json: { ok: true, data: { commands: [{ name: 'git-footer-refresh', source: 'extension' }] } },
  }));
  await page.route('**/api/update-status*', route => route.fulfill({ json: { ok: true, data: { updateAvailable: false } } }));
  await ready(page, ownership);
  // Compact left navigation offers Split from the row's context menu.
  await page.locator(`#tabBar [data-tab-id="${ownership.tabs[0].id}"] [role="tab"]`).click({ button: 'right' });
  await page.getByRole('menu').getByRole('menuitem', { name: 'Open in split view', exact: true }).click();
  await expect(page.locator('#terminalSplitShell')).toBeVisible();
  const splitId = await page.locator('#terminalSplitFrame').getAttribute('data-tab-id');
  const split = page.frameLocator('#terminalSplitFrame');
  await expect(split.locator('#chat')).toContainText('fake answer');
  await page.mouse.move(500, 400);
  await split.locator('#promptInput').fill('independent draft');
  await page.setViewportSize({ width: 1920, height: 1000 });
  await expect(split.locator('.footer-line-main')).toBeVisible();
  await expect.poll(async () => (await split.locator('#chat').boundingBox()).y)
    .toBe((await page.locator('#chat').boundingBox()).y);
  await page.screenshot({ path: info.outputPath('focused-split.png') });
  const marker = await page.addStyleTag({ content: '#terminalSplitShell { outline: 3px solid #26baa9; outline-offset: -3px; }' });
  await page.screenshot({ path: info.outputPath('focused-split-marked.png') });
  await marker.evaluate(node => node.remove());
  await expect(split.locator('#focusedWorkspace #chat')).toBeVisible();
  await expect(split.locator('.focused-rail')).toBeHidden();
  await expect(split.locator('#focusedWorkspaceNavigation')).toBeHidden();
  await expect(split.locator('#busyPromptBehaviorTag')).toBeHidden();
  await expect(split.locator('#composerActionsButton')).toHaveText('More');
  await expect(split.locator('#composerActionsPanel')).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(split.locator('#focusedWorkspace #chat')).toBeVisible();
  await expect(split.locator('#composerActionsButton')).toBeVisible();
  await expect(split.locator('.footer-line-main')).toBeVisible();
  await expect(split.locator('.footer-line-meta .footer-model')).toBeVisible();
  await expect(split.locator('.footer-details-toggle')).toBeHidden();
  await expect(split.locator('body')).not.toHaveClass(/mobile-keyboard-open/);
  await page.screenshot({ path: info.outputPath('focused-split-narrow.png') });
  await split.locator('#composerActionsButton').click({ timeout: 5000 });
  await expect(split.locator('#composerActionsPanel')).toBeVisible();
  await expect(page.locator('#composerActionsPanel')).toBeHidden();
  await split.locator('#composerActionsButton').press('Escape');
  await expect(split.locator('#composerActionsPanel')).toBeHidden();
  const overview = split.getByRole('button', { name: 'Overview', exact: true });
  await overview.click({ timeout: 5000 });
  await expect(split.locator('.conversation-overview')).toBeVisible();
  await expect(page.locator('.conversation-overview')).toBeHidden();
  await overview.click({ timeout: 5000 });
  await expect(split.locator('#promptInput')).toHaveValue('independent draft');
  await expect(page.locator('#promptInput')).toHaveValue('original draft');
  await page.locator('#terminalSplitCloseButton').click();
  await expect(page.locator('#terminalSplitShell')).toBeHidden();
  expect((await ownership.api('/api/tabs')).tabs.map(tab => tab.id)).toContain(splitId);
  await preserve(page, ownership);
});

test('phone More closes and restores focus while retaining draft', async ({ page, ownership }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page, ownership, '&mobileShell=v2');
  await page.locator('#mobileMoreButton').click();
  await expect(page.locator('#mobileShellSurface')).toBeVisible();
  await page.screenshot({ path: info.outputPath('phone-menu.png') });
  await page.locator('#mobileSurfaceCloseButton').click();
  await expect(page.locator('#mobileShellSurface')).toBeHidden();
  await expect(page.locator('#mobileMoreButton')).toBeFocused();
  await expect(page.locator('#promptInput')).toHaveValue('original draft');
});


test('path suggestions select and cancel without submitting', async ({ page, ownership }) => {
  await writeFile(join(dirname(dirname(ownership.sessionPath)), 'project', 'fixture-path.txt'), 'fixture');
  await ready(page, ownership);
  await page.locator('#promptInput').fill('original draft @fixture');
  await expect(page.locator('.path-suggest-item').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.path-suggest-item')).toHaveCount(0);
  await expect(page.locator('#promptInput')).toHaveValue('original draft @fixture');
  await page.locator('#promptInput').fill('original draft @fixtur');
  await expect(page.locator('.path-suggest-item').first()).toBeVisible();
  await page.locator('.path-suggest-item').first().click();
  await expect(page.locator('#promptInput')).toHaveValue(/@fixture-path\.txt/);
  await page.locator('#promptInput').fill('original draft');
  await preserve(page, ownership);
});

test('fork selector targets source tab with simulated fork response', async ({ page, ownership }) => {
  const forkTab = (await ownership.api('/api/tabs', {})).tab;
  await page.route('**/api/fork?*', route => route.fulfill({ json: { ok: true, data: { tab: forkTab, text: 'forked draft' } } }));
  await ready(page, ownership);
  await sessionMenu(page, '#optionsForkButton');
  await expect(page.locator('#nativeCommandTitle')).toHaveText('/fork');
  const item = page.locator('.native-selector-item').first();
  await expect(item).toBeVisible();
  const request = page.waitForRequest(r => new URL(r.url()).pathname === '/api/fork');
  await item.click();
  expect(new URL((await request).url()).searchParams.get('tab')).toBe(ownership.tabs[0].id);
  await expect(page.locator('#promptInput')).toHaveValue('forked draft');
  await preserve(page, ownership);
});


test('export offers browser download from a simulated RPC result', async ({ page, ownership, context }) => {
  await page.route('**/api/prompt?*', async route => {
    if (route.request().postDataJSON()?.message === '/export') {
      await route.fulfill({ json: { ok: true, command: 'native_slash_command', data: { command: 'export', download: { fileName: 'fixture.html', url: '/fixture-export.html' } } } });
    } else await route.continue();
  });
  await context.route('**/fixture-export.html*', route => route.fulfill({ contentType: 'text/html', body: '<h1>Fixture export</h1>' }));
  await ready(page, ownership);
  await sessionMenu(page, '#optionsExportButton');
  await expect(page.locator('#nativeCommandDialog')).toContainText('fixture.html');
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Open in browser' }).click();
  const exported = await popup;
  await expect(exported.locator('h1')).toHaveText('Fixture export');
  await exported.close();
  await preserve(page, ownership);
});

test('desktop light theme is selectable and keeps draft', async ({ page, ownership }, info) => {
  await ready(page, ownership);
  await navigateFocused(page, 'Settings');
  const light = page.locator('[data-scheme-mode="light"]');
  await light.click();
  await expect(light).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: info.outputPath('desktop-light.png') });
  await page.getByRole('navigation', { name: 'Workspace destinations' }).getByRole('button', { name: 'Conversation', exact: true }).click();
  await preserve(page, ownership);
});


test('edit and fork only restores edited prompt in simulated fork tab', async ({ page, ownership }) => {
  const forkTab = (await ownership.api('/api/tabs', {})).tab;
  await page.route('**/api/fork?*', route => route.fulfill({ json: { ok: true, data: { tab: forkTab } } }));
  await ready(page, ownership);
  await page.locator('#chat .message-edit-retry-button').first().click();
  await page.locator('#editRetryText').fill('edited fixture');
  const request = page.waitForRequest(r => new URL(r.url()).pathname === '/api/fork');
  await page.locator('#editRetryForkButton').click();
  expect(new URL((await request).url()).searchParams.get('tab')).toBe(ownership.tabs[0].id);
  await expect(page.locator('#promptInput')).toHaveValue('edited fixture');
  await preserve(page, ownership);
});

test('phone sessions navigation returns to chat with the source draft', async ({ page, ownership }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page, ownership, '&mobileShell=v2');
  await page.locator('#mobileSessionButton').click();
  await expect(page.locator('#mobileSessionsTitle')).toBeVisible();
  await page.getByRole('navigation', { name: 'Phone destinations' }).getByRole('button', { name: 'Chat', exact: true }).click();
  await expect(page.locator('#promptInput')).toHaveValue('original draft');
});


test('directory picker Escape after loading closes and returns focus', async ({ page, ownership }, info) => {
  await ready(page, ownership);
  await page.locator('#newTabButton').click();
  await page.locator('#newThreadList').getByRole('option', { name: /Browse…/ }).click();
  await expect(page.locator('#pathPickerChooseButton')).toBeEnabled();
  await page.screenshot({ path: info.outputPath('directory-loaded.png') });
  await page.keyboard.press('Escape');
  await expect(page.locator('#pathPickerDialog')).toBeHidden();
  await expect(page.locator('#newTabButton')).toBeFocused();
  await preserve(page, ownership);
});


test('pending picker cancellation and reopen ignore the late result', async ({ page, ownership }) => {
  await ready(page, ownership);
  let release;
  let entered;
  let finishStale;
  const pending = new Promise(resolve => { release = resolve; });
  const intercepted = new Promise(resolve => { entered = resolve; });
  const staleHandled = new Promise(resolve => { finishStale = resolve; });
  let count = 0;
  await page.route('**/api/directories?*', async route => {
    count += 1;
    if (count === 1) {
      entered();
      await pending;
      await route.fulfill({ json: { ok: true, data: { cwd: '/stale', displayCwd: 'Stale response', directories: [] } } });
      finishStale();
    } else {
      await route.fulfill({ json: { ok: true, data: { cwd: '/fresh', displayCwd: 'Fresh response', directories: [] } } });
    }
  });
  await page.locator('#newTabButton').click();
  await page.locator('#newThreadList').getByRole('option', { name: /Browse…/ }).click();
  await intercepted;
  await expect(page.locator('#pathPickerCancelButton')).toBeFocused();
  const aborted = page.waitForEvent('requestfailed', request => new URL(request.url()).pathname === '/api/directories');
  await page.keyboard.press('Escape');
  expect((await aborted).failure().errorText).toMatch(/abort|cancel/i);
  await expect(page.locator('#pathPickerDialog')).toBeHidden();
  await expect(page.locator('#newTabButton')).toBeFocused();
  await page.locator('#newTabButton').click();
  await page.locator('#newThreadList').getByRole('option', { name: /Browse…/ }).click();
  await expect(page.locator('#pathPickerCurrent')).toHaveText('Fresh response');
  release();
  await staleHandled;
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expect(page.locator('#pathPickerCurrent')).toHaveText('Fresh response');
  await expect(page.locator('#pathPickerDialog')).toBeVisible();
  await page.locator('#pathPickerCancelButton').click();
  await expect(page.locator('#newTabButton')).toBeFocused();
  await preserve(page, ownership);
});

test('switching tabs while picker is open does not restore stale focus', async ({ page, ownership }) => {
  await ready(page, ownership);
  await page.locator('#newTabButton').click();
  await page.locator('#newThreadList').getByRole('option', { name: /Browse…/ }).click();
  await expect(page.locator('#pathPickerDialog')).toBeVisible();
  await page.locator(`#tabBar [data-tab-id="${ownership.tabs[1].id}"] .terminal-tab-button`).evaluate(button => button.click());
  await expect(page.locator('#pathPickerDialog')).toBeHidden();
  await expect(page.locator('#promptInput')).toBeFocused();
  await expect(page.locator('#newTabButton')).not.toBeFocused();
  await preserve(page, ownership);
});

test('directory load error can be cancelled back to the original caller', async ({ page, ownership }) => {
  await ready(page, ownership);
  await page.route('**/api/directories?*', route => route.fulfill({ status: 500, json: { ok: false, error: 'Fixture directory error' } }));
  const caller = page.locator('.footer-tui-cwd');
  await caller.click();
  await expect(page.locator('#pathPickerError')).toHaveText('Fixture directory error');
  await page.locator('#pathPickerCancelButton').click();
  await expect(page.locator('#pathPickerDialog')).toBeHidden();
  await expect(caller).toBeFocused();
  await expect(page.locator('#promptInput')).toHaveValue('original draft');
});

const attachmentLine = '- 1. notes.txt (text/plain, 5 B): saved at /tmp/pi-webui-uploads/fixture/notes.txt';

/** Answers the rewind routes with the shapes that tests/session-rewind-agent.test.mjs checks against a real agent. */
async function mockRewind(page, { files, attachments = { files: [], missing: [], recoveredLines: [] }, rewind } = {}) {
  const posts = [];
  await page.route(/\/api\/session-rewind(\/attachments)?\?/, async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/attachments')) return route.fulfill({ json: { ok: true, data: attachments } });
    const target = { entryId: 'entry-1', sessionId: 'session-1', leafId: 'leaf-1' };
    if (route.request().method() === 'GET') {
      return route.fulfill({ json: { ok: true, data: { ...target, session: { available: true }, ...(url.searchParams.get('files') === '1' ? { files } : {}) } } });
    }
    posts.push({ tab: url.searchParams.get('tab'), ...route.request().postDataJSON() });
    return rewind ? rewind(route, posts.length) : route.fulfill({ json: { ok: true, data: { ...target, durable: true, files: { reverted: false } } } });
  });
  return posts;
}
const noFiles = { available: false, reason: 'No file checkpoint was saved before this message.' };
const someFiles = {
  available: true, checkpointId: 'cp-1', token: 'token-1', ignored: ['src/app.js'],
  restored: { count: 1, paths: ['src/app.js'] }, deleted: { count: 2, paths: ['src/new.js', 'src/other.js'] }, kept: { count: 0, paths: [] },
  staged: { count: 1, paths: ['src/staged.js'] }, folders: { count: 0, paths: [] },
};

test('rewind keeping files returns the prompt and attachments next to the draft in the same tab', async ({ page, ownership }) => {
  const posts = await mockRewind(page, {
    files: noFiles,
    attachments: { files: [{ name: 'notes.txt', mimeType: 'text/plain', size: 5, data: Buffer.from('notes').toString('base64') }], missing: [], recoveredLines: [attachmentLine] },
  });
  await ready(page, ownership);
  const tabs = await page.locator('#tabBar [data-tab-id]').count();
  await page.locator('#chat .message-edit-retry-button').first().click();
  const dialog = page.locator('#editRetryDialog');
  await expect(dialog.getByRole('heading', { level: 3 })).toHaveText(['This session', 'New fork']);
  await expect(dialog.locator('#editRetryKeepButton')).toBeEnabled();
  await expect(dialog.locator('#editRetryFilesHint')).toContainText('No file checkpoint was saved');
  await expect(dialog.locator('#editRetryRevertButton')).toBeDisabled();
  await page.locator('#editRetryText').fill(`edited fixture\n\nAttached files:\n${attachmentLine}`);
  await page.locator('#editRetryKeepButton').click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#promptInput')).toHaveValue('edited fixture\n\noriginal draft');
  await expect(page.locator('#attachmentTray')).toContainText('notes.txt');
  expect(posts).toEqual([{ tab: ownership.tabs[0].id, entryId: 'entry-1', sessionId: 'session-1', leafId: 'leaf-1', files: 'keep' }]);
  expect(await page.locator('#tabBar [data-tab-id]').count()).toBe(tabs);
});

test('rewind reverting files shows them first and keeps the edited text after a refusal', async ({ page, ownership }, info) => {
  const posts = await mockRewind(page, {
    files: someFiles,
    rewind: (route, attempt) => attempt === 1
      ? route.fulfill({ status: 409, json: { ok: false, error: 'Files in this worktree changed after the list was shown.' } })
      : route.fulfill({ json: { ok: true, data: { entryId: 'entry-1', sessionId: 'session-1', durable: true, files: { reverted: true, restored: 1, deleted: 2, kept: 0, backupRef: 'mxzdem49-0b3f647a' } } } }),
  });
  await ready(page, ownership);
  await page.locator('#promptInput').fill('');
  await page.locator('#chat .message-edit-retry-button').first().click();
  const revert = page.locator('#editRetryRevertButton');
  await expect(revert).toBeEnabled();
  await expect(page.locator('#editRetryFilesHint')).toContainText('1 file will be restored, 2 files added since then will be deleted');
  await page.locator('#editRetryFiles summary').click();
  await expect(page.locator('#editRetryFilesList li')).toHaveText(['Restore src/app.js (now ignored by Git)', 'Delete src/new.js', 'Delete src/other.js', 'Reset staging of src/staged.js']);
  await page.locator('#editRetryText').fill('edited fixture');
  await page.screenshot({ path: info.outputPath('rewind-dialog.png') });
  await revert.click();
  await expect(page.locator('#editRetryStatus')).toContainText('changed after the list was shown');
  await expect(page.locator('#editRetryText')).toHaveValue('edited fixture');
  await expect(page.locator('#editRetryText')).toHaveJSProperty('readOnly', false);
  await expect(page.locator('#promptInput')).toHaveValue('');
  await expect(revert).toBeEnabled();
  await revert.click();
  await expect(page.locator('#editRetryDialog')).toBeHidden();
  await expect(page.locator('#promptInput')).toHaveValue('edited fixture');
  expect(posts.map(({ files, checkpointId, token }) => ({ files, checkpointId, token }))).toEqual(Array(2).fill({ files: 'revert', checkpointId: 'cp-1', token: 'token-1' }));
});

test('rewind that finishes after a tab switch keeps the prompt with its own tab', async ({ page, ownership }) => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await mockRewind(page, { files: noFiles, rewind: async route => {
    await held;
    await route.fulfill({ json: { ok: true, data: { entryId: 'entry-1', sessionId: 'session-1', durable: true, files: { reverted: false } } } });
  } });
  await ready(page, ownership);
  await page.locator('#chat .message-edit-retry-button').first().click();
  await expect(page.locator('#editRetryKeepButton')).toBeEnabled();
  await page.locator('#editRetryText').fill('edited fixture');
  await page.locator('#editRetryKeepButton').click();
  await expect(page.locator('#editRetryCancelButton')).toBeDisabled();
  await expect(page.locator('#editRetryText')).toHaveJSProperty('readOnly', true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#editRetryDialog')).toBeVisible();
  await page.evaluate(id => document.querySelector(`#tabBar [data-tab-id="${id}"] .terminal-tab-button`).click(), ownership.tabs[1].id);
  await expect(page.locator('#promptInput')).toHaveValue('');
  release();
  await expect(page.locator('#editRetryDialog')).toBeHidden();
  await expect(page.locator('#promptInput')).toHaveValue('');
  await page.locator(`#tabBar [data-tab-id="${ownership.tabs[0].id}"] .terminal-tab-button`).click();
  await expect(page.locator('#promptInput')).toHaveValue('edited fixture\n\noriginal draft');
});

test('rewind that finishes after the session was replaced keeps the prompt in the dialog', async ({ page, ownership }) => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await mockRewind(page, { files: noFiles, rewind: async route => {
    await held;
    await route.fulfill({ json: { ok: true, data: { entryId: 'entry-1', sessionId: 'session-1', durable: true, files: { reverted: false } } } });
  } });
  await ready(page, ownership);
  await page.locator('#chat .message-edit-retry-button').first().click();
  await page.locator('#editRetryText').fill('edited fixture');
  await page.locator('#editRetryKeepButton').click();
  await page.route(/\/api\/state\?/, async route => {
    const response = await route.fetch();
    const json = await response.json();
    if (new URL(route.request().url()).searchParams.get('tab') === ownership.tabs[0].id) json.data.sessionId = 'replacement-session';
    await route.fulfill({ response, json });
  });
  const open = id => page.evaluate(tab => document.querySelector(`#tabBar [data-tab-id="${tab}"] .terminal-tab-button`).click(), id);
  await open(ownership.tabs[1].id);
  await expect(page.locator('#promptInput')).toHaveValue('');
  const replaced = page.waitForResponse(response => response.url().includes('/api/state?') && response.url().includes(ownership.tabs[0].id));
  await open(ownership.tabs[0].id);
  await replaced;
  await page.waitForTimeout(200);
  const before = await page.locator('#promptInput').inputValue();
  release();
  await expect(page.locator('#editRetryStatus')).toContainText('shows another session by now');
  await expect(page.locator('#editRetryText')).toHaveValue('edited fixture');
  await expect(page.locator('#editRetryText')).toHaveJSProperty('readOnly', false);
  await expect(page.locator('#promptInput')).toHaveValue(before);
  expect(before).not.toContain('edited fixture');
});

test('an unavailable rewind explains why and leaves forking usable', async ({ page, ownership }) => {
  await page.route(/\/api\/session-rewind\?/, route => route.fulfill({ status: 409, json: { ok: false, error: 'This message is no longer part of the active conversation.' } }));
  await ready(page, ownership);
  await page.locator('#chat .message-edit-retry-button').first().click();
  await expect(page.locator('#editRetrySessionHint')).toContainText('Not available: This message is no longer part');
  await expect(page.locator('#editRetryKeepButton')).toBeDisabled();
  await expect(page.locator('#editRetryRevertButton')).toBeDisabled();
  await expect(page.locator('#editRetryForkButton')).toBeEnabled();
  await expect(page.locator('#editRetrySendButton')).toBeEnabled();
});
