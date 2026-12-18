import { writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { test } from './session-fixture.mjs';
import { navigateFocused } from './focused-navigation-fixture.mjs';

test.use({ video: 'off', serviceWorkers: 'block', reducedMotion: 'reduce' });
test.setTimeout(60_000);

test('source search keeps the matching line visible in stacked and wide file viewers', async ({ page, ownership }, info) => {
  const content = '# Trail guide\n\nDistance: 5 km\n';
  await writeFile(join(ownership.tabs[0].cwd, 'README.md'), content);
  await page.setViewportSize({ width: 1152, height: 800 });
  await page.addInitScript(() => localStorage.setItem('pi-webui-shell-preferences-v1', JSON.stringify({ v: 1, desktopLayout: 'focused' })));
  await page.goto(`${ownership.baseURL}/?tab=${encodeURIComponent(ownership.tabs[0].id)}`);
  await expect(page.locator('#chat')).toContainText('fake answer');
  await navigateFocused(page, 'Project');
  await page.getByRole('combobox', { name: 'Project section', exact: true }).selectOption({ label: 'Files' });
  await page.locator('#fileTreeRoot [role="treeitem"][data-path="README.md"]').click();
  await page.locator('#fileViewerSourceModeButton').click();
  const editor = page.locator('#fileViewerEditor');
  await expect(editor).toHaveValue(content);
  await page.getByRole('button', { name: 'Find in file' }).click();
  await expect(page.locator('#fileViewerSearchInput')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#fileViewerSearchBar')).toBeHidden();
  await editor.focus();
  await page.keyboard.press('Control+F');
  await page.locator('#fileViewerSearchInput').fill('Distance');
  await expect(page.locator('#fileViewerSearchCount')).toHaveText('1/1');
  const mark = page.locator('#fileViewerSearchOverlay .current');
  for (const [width, height] of [[1152, 800], [1152, 720], [1280, 800], [1920, 800]]) {
    await page.setViewportSize({ width, height });
    await page.locator('#fileViewerSearchInput').press('Enter');
    await expect(mark).toHaveText('Distance');
    await page.screenshot({ path: info.outputPath(`search-${width}-${height}.png`) });
    if (width === 1152 && height === 720) await page.screenshot({
      path: info.outputPath('search-1152-720-highlighted.png'),
      style: '#fileViewerEditor, #fileViewerSearchBar { outline: 2px solid #ffb454 !important; outline-offset: -2px; }',
    });
    expect(await mark.evaluate(node => {
      const rect = node.getBoundingClientRect();
      const editor = document.querySelector('#fileViewerEditor');
      const bounds = editor.getBoundingClientRect();
      return rect.top >= bounds.top && rect.bottom <= bounds.bottom
        && document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === editor;
    }), `${width}x${height}: matching line is visible and unobscured`).toBe(true);
    expect((await editor.boundingBox()).height, 'usable editor height').toBeGreaterThanOrEqual(100);
    expect(await editor.evaluate(node => node.value.slice(node.selectionStart, node.selectionEnd))).toBe('Distance');
    await expect(page.locator('#fileSelectionBar')).toBeHidden();
  }
  await page.locator('#fileViewerSearchInput').press('Escape');
  await editor.focus();
  await editor.press('Control+Home');
  await editor.press('Control+Shift+ArrowRight');
  await expect(page.locator('#fileSelectionBar')).toBeVisible();
  await page.locator('#fileSelectionCommentInput').fill('Check this trail title');
  await editor.focus();
  await page.keyboard.press('Control+F');
  await expect(page.locator('#fileSelectionBar')).toBeHidden();
  await page.locator('#fileViewerSearchInput').press('Escape');
  await editor.press('Control+Home');
  await editor.press('Control+Shift+ArrowRight');
  await expect(page.locator('#fileSelectionCommentInput')).toHaveValue('Check this trail title');
  await page.locator('#fileSelectionSendButton').click();
  await expect(page.locator('#chat')).toContainText('Check this trail title');
});

test('file viewer preserves a legible composer and separate More and Send targets while resizing', async ({ page, ownership }, info) => {
  const content = '# Review project\n\nDisposable file for responsive composer coverage.\n';
  await writeFile(join(ownership.tabs[0].cwd, 'README.md'), content);
  await page.setViewportSize({ width: 1152, height: 800 });
  await page.addInitScript(() => localStorage.setItem('pi-webui-shell-preferences-v1', JSON.stringify({ v: 1, desktopLayout: 'focused' })));
  await page.goto(`${ownership.baseURL}/?tab=${encodeURIComponent(ownership.tabs[0].id)}`);
  await expect(page.locator('#chat')).toContainText('fake answer');
  await navigateFocused(page, 'Project');
  await page.getByRole('combobox', { name: 'Project section', exact: true }).selectOption({ label: 'Files' });
  const prompt = page.locator('#promptInput');
  const draft = 'Keep this unsent note while reading and editing README.md';
  await prompt.fill(draft);
  await page.locator('#fileTreeRoot [role="treeitem"][data-path="README.md"]').click();
  await expect(page.locator('#fileViewerEditor')).toHaveValue(content);

  async function checkComposer(label) {
    await expect(prompt).toHaveValue(draft);
    await expect(page.locator('#fileTreeRoot')).toBeVisible();
    await page.screenshot({ path: info.outputPath(`${label}.png`) });
    if (label === 'viewer-open-1152') {
      await page.screenshot({ path: info.outputPath(`${label}-highlighted.png`), style: '#focusedWorkspace .composer, #fileViewerPane { outline: 2px solid #ffb454 !important; outline-offset: -2px; }' });
    }
    const input = await prompt.boundingBox();
    expect(input.width, `${label}: readable prompt width`).toBeGreaterThanOrEqual(280);
    const more = page.locator('#composerActionsButton');
    const send = page.locator('#sendButton');
    const moreBox = await more.boundingBox();
    const sendBox = await send.boundingBox();
    expect(moreBox.x + moreBox.width, `${label}: separate action targets`).toBeLessThanOrEqual(sendBox.x - 4);
    for (const control of [prompt, more, send, page.locator('#attachButton')]) {
      expect(await control.evaluate(node => {
        const rect = node.getBoundingClientRect();
        return node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
      }), `${label}: control receives its center click`).toBe(true);
    }
    await more.click({ position: { x: moreBox.width / 2, y: moreBox.height / 2 } });
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#newSessionButton')).toBeVisible();
    await more.click();
    await expect(prompt).toHaveValue(draft);
  }

  for (const width of [1152, 1200, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    await checkComposer(`viewer-open-${width}`);
  }
  const viewer = await page.locator('#fileViewerPane').boundingBox();
  const chat = await page.locator('.focused-conversation .chat-panel').boundingBox();
  expect(viewer.x).toBeGreaterThanOrEqual(chat.x + chat.width);
  expect(viewer.width).toBe(520);
  const resize = page.locator('#fileViewerResizeHandle');
  await resize.focus();
  await resize.press('End');
  await checkComposer('viewer-resized-wide');
  const savedWidth = await page.evaluate(() => localStorage.getItem('pi-webui-file-viewer-width'));
  expect(Number(savedWidth)).toBeGreaterThan(520);
  for (const width of [1440, 1280, 1152, 1920, 1152]) {
    await page.setViewportSize({ width, height: 800 });
    await checkComposer(`viewer-resized-${width}`);
  }
  expect(await page.evaluate(() => localStorage.getItem('pi-webui-file-viewer-width'))).toBe(savedWidth);
  await page.locator('#fileViewerPreviewModeButton').click();
  await expect(page.locator('#fileViewerPreview')).toContainText('Review project');
  await page.locator('#fileViewerSourceModeButton').click();
  const edited = `${content}\nSaved in the isolated fixture.\n`;
  await page.locator('#fileViewerEditor').fill(edited);
  await page.locator('#fileViewerSaveButton').click();
  await expect(page.locator('#fileViewerStatus')).toHaveText('Saved.');
  expect(await readFile(join(ownership.tabs[0].cwd, 'README.md'), 'utf8')).toBe(edited);
  await page.screenshot({ path: info.outputPath('viewer-edited-and-saved-1152.png') });
  await page.locator('#fileViewerCloseButton').click();
  await expect(page.locator('#fileViewerPane')).toBeHidden();
  await checkComposer('viewer-closed');
  expect(await page.evaluate(() => localStorage.getItem('pi-webui-file-viewer-width'))).toBe(savedWidth);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pi-webui-shell-preferences-v1')).desktopLayout)).toBe('focused');
});

test('file separator reports rendered bounds and preserves a constrained wider preference', async ({ page, ownership }, info) => {
  await writeFile(join(ownership.tabs[0].cwd, 'README.md'), '# Resize guide\n');
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.addInitScript(() => localStorage.setItem('pi-webui-shell-preferences-v1', JSON.stringify({ v: 1, desktopLayout: 'focused' })));
  await page.goto(`${ownership.baseURL}/?tab=${encodeURIComponent(ownership.tabs[0].id)}`);
  await expect(page.locator('#chat')).toContainText('fake answer');
  await navigateFocused(page, 'Project');
  await page.getByRole('combobox', { name: 'Project section', exact: true }).selectOption({ label: 'Files' });
  await page.locator('#fileTreeRoot [role="treeitem"][data-path="README.md"]').click();
  const viewer = page.locator('#fileViewerPane');
  const resize = page.locator('#fileViewerResizeHandle');
  const saved = () => page.evaluate(() => localStorage.getItem('pi-webui-file-viewer-width'));
  const actual = async () => Math.round((await viewer.boundingBox()).width);
  async function truthful() {
    await expect.poll(async () => Number(await resize.getAttribute('aria-valuenow')) - await actual()).toBe(0);
    await expect(resize).toHaveAttribute('aria-valuetext', `${await actual()} pixels wide`);
  }
  await expect(page.locator('#fileViewerEditor')).toHaveValue('# Resize guide\n');
  await resize.focus();
  await expect(resize).toBeFocused();
  await truthful();
  await resize.press('End');
  await truthful();
  expect(Number(await resize.getAttribute('aria-valuemax'))).toBe(await actual());
  await page.setViewportSize({ width: 1920, height: 800 });
  await resize.press('End');
  await truthful();
  const wide = await actual();
  const preference = await saved();
  await page.setViewportSize({ width: 1440, height: 800 });
  await truthful();
  await resize.press('ArrowLeft');
  await truthful();
  expect(await saved()).toBe(preference);
  const box = await resize.boundingBox();
  expect(await resize.evaluate(node => { const rect = node.getBoundingClientRect(); return node.contains(document.elementFromPoint(rect.right - 3, rect.y + rect.height / 2)); })).toBe(true);
  await page.mouse.move(box.x + box.width - 3, box.y + box.height / 2);
  await page.mouse.down();
  await expect(page.locator('body')).toHaveClass(/file-viewer-resizing/);
  await page.mouse.move(box.x - 60, box.y + box.height / 2);
  await page.mouse.up();
  expect(await saved()).toBe(preference);
  await page.setViewportSize({ width: 1920, height: 800 });
  await expect.poll(actual).toBe(wide);
  await truthful();
  await page.screenshot({ path: info.outputPath('separator-restored-wide.png') });
  await page.screenshot({ path: info.outputPath('separator-restored-wide-highlighted.png'), style: '#fileViewerResizeHandle { outline: 2px solid #ffb454; outline-offset: 2px; }' });
  await resize.press('ArrowRight');
  await expect.poll(actual).toBe(wide - 24);
  expect(Number(await saved())).toBe(wide - 24);
  await resize.press('End');
  const panePreference = await saved();
  const cancelBox = await resize.boundingBox();
  expect(await resize.evaluate(node => { const rect = node.getBoundingClientRect(); return node.contains(document.elementFromPoint(rect.right - 3, rect.y + rect.height / 2)); })).toBe(true);
  await page.mouse.move(cancelBox.x + cancelBox.width - 3, cancelBox.y + cancelBox.height / 2);
  await page.mouse.down();
  await expect(page.locator('body')).toHaveClass(/file-viewer-resizing/);
  await page.mouse.move(cancelBox.x + 60, cancelBox.y + cancelBox.height / 2);
  await expect.poll(actual).toBeLessThan(wide);
  await resize.dispatchEvent('pointercancel', { pointerId: 1 });
  await page.mouse.up();
  await expect.poll(actual).toBe(wide);
  expect(await saved()).toBe(panePreference);
  for (const [name, key] of [['Resize session sidebar', 'Shift+ArrowRight'], ['Resize inspector', 'Shift+ArrowLeft']]) {
    const previous = await actual();
    await page.getByRole('separator', { name, exact: true }).press(key);
    await expect.poll(actual).toBeLessThan(previous);
    await truthful();
    expect(Number(await resize.getAttribute('aria-valuemax'))).toBe(await actual());
    expect(await saved()).toBe(panePreference);
  }
});
