import { writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { test } from './session-fixture.mjs';
import { navigateFocused } from './focused-navigation-fixture.mjs';

test.use({ video: 'off', serviceWorkers: 'block', reducedMotion: 'reduce' });
test.setTimeout(60_000);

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
