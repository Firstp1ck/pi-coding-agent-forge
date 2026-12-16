import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test.use({
  video: 'off',
  serviceWorkers: 'block',
  reducedMotion: 'reduce',
  viewport: { width: 1000, height: 640 },
  // Hosts without the system Chromium use the Playwright-managed browser.
  launchOptions: { executablePath: existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : process.env.PI_WEBUI_TEST_CHROMIUM || undefined },
});
test.describe.configure({ retries: 0 });

const files = ['session-shelves.mjs', 'session-shelves.css', 'session-context-menu.mjs', 'session-rename-dialog.mjs', 'session-sidebar-actions.mjs', 'styles.css', 'focused-shell-adapter.css'];
const sources = new Map(await Promise.all(files.map(async (name) => [`/${name}`, await readFile(new URL(`../../public/${name}`, import.meta.url), 'utf8')])));

const fixture = `<!doctype html><html lang="en" data-desktop-shell="focused"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sidebar menu fixture</title>
<link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/focused-shell-adapter.css">
<link rel="stylesheet" href="/session-shelves.css">
<style>
body { background: var(--bg); color: var(--text); margin: 0; }
#focusedWorkspace { display: grid; grid-template-columns: 260px minmax(0, 1fr); height: 100dvh; }
.fixture-sidebar { min-height: 0; padding: 10px; display: flex; flex-direction: column; background: var(--panel); }
.fixture-sidebar .terminal-tabs { display: flex; flex-direction: column; flex: 1; min-height: 0; padding: 0; }
</style></head><body>
<main id="focusedWorkspace" data-navigation="left">
<aside class="fixture-sidebar" aria-label="Sessions"><div class="terminal-tabs" id="tabBar"></div></aside>
<section><button type="button" id="outside">Conversation action</button></section>
</main>
<script type="module">
import { createSessionShelves } from '/session-shelves.mjs';
import { createSessionContextMenu } from '/session-context-menu.mjs';
import { createSessionRenameDialog } from '/session-rename-dialog.mjs';
import { sessionMenuEntries, sessionGroupMenuEntries } from '/session-sidebar-actions.mjs';
window.ran = [];
const shelves = createSessionShelves({ document });
document.getElementById('tabBar').append(shelves.element);
shelves.update({ counts: { working: 1, settled: 0 }, expanded: { working: true, settled: true } });
window.targets = {
  'tab:a': { kind: 'live', title: 'Fix login', folder: '~/app', state: 'idle', canRename: true, canDelete: true, splitAvailable: true },
  'tab:b': { kind: 'live', title: 'Run checks', folder: '~/app', state: 'working', agentWorking: true },
  'draft:d': { kind: 'draft', title: 'Release notes', state: 'draft', canRename: true },
};
function row(key, title, slot) {
  const element = document.createElement('div');
  element.className = 'terminal-tab'; element.dataset.sidebarKey = key;
  const button = document.createElement('button'); button.type = 'button'; button.className = 'terminal-tab-button';
  button.setAttribute('aria-haspopup', 'menu'); button.setAttribute('aria-keyshortcuts', 'Shift+F10');
  button.textContent = title; button.addEventListener('click', () => ran.push(['select', key]));
  element.append(button); slot.append(element); return element;
}
row('tab:a', 'Fix login', shelves.slots.top);
row('draft:d', 'Release notes', shelves.slots.top);
row('tab:b', 'Run checks', shelves.slots.working);
const group = row('group:app', 'app', shelves.slots.top);
window.menu = createSessionContextMenu({
  document, root: document.getElementById('tabBar'),
  describe(key) {
    if (key === 'group:app') return { heading: 'app', items: sessionGroupMenuEntries({ section: 'top', members: [targets['tab:a'], targets['tab:b']] }).map(item => ({ ...item, run: () => ran.push([item.id, key]) })) };
    const target = targets[key];
    return target ? { heading: target.title, items: sessionMenuEntries(target).map(item => ({ ...item, run: () => ran.push([item.id, key]) })) } : null;
  },
  findControl: key => [...document.querySelectorAll('[data-sidebar-key]')].find(node => node.dataset.sidebarKey === key)?.querySelector(':scope > .terminal-tab-button') || null,
  fallbackFocus: () => document.getElementById('outside'),
});
window.rename = createSessionRenameDialog({ document, timeoutMs: 300 });
window.ready = true;
</script></body></html>`;

test.beforeEach(async ({ page }) => {
  const errors = [];
  const unexpected = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    const local = url.origin === 'http://menu.test';
    const source = local ? sources.get(url.pathname) : undefined;
    if (source !== undefined || (local && url.pathname === '/')) {
      await route.fulfill({ contentType: url.pathname.endsWith('.mjs') ? 'text/javascript' : url.pathname.endsWith('.css') ? 'text/css' : 'text/html', body: source ?? fixture });
    } else {
      unexpected.push(url.href);
      await route.abort();
    }
  });
  await page.goto('http://menu.test/');
  await page.waitForFunction(() => window.ready);
  page.__errors = errors;
  page.__unexpected = unexpected;
});

test.afterEach(async ({ page }) => {
  expect(page.__errors).toEqual([]);
  expect(page.__unexpected).toEqual([]);
});

const menu = page => page.getByRole('menu');
const rowButton = (page, name) => page.locator('#tabBar').getByRole('button', { name, exact: true });

test('right-click opens an accessible menu without selecting the row, and Escape returns focus', async ({ page }) => {
  await rowButton(page, 'Fix login').click({ button: 'right' });
  await expect(menu(page)).toBeVisible();
  await expect(menu(page)).toHaveAccessibleName('Actions for Fix login');
  const remove = menu(page).getByRole('menuitem', { name: /Delete session/ });
  await expect(remove).toHaveCSS('background-image', 'none');
  await expect(remove).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  expect(await menu(page).evaluate(node => getComputedStyle(node).backgroundColor)).toMatch(/^rgb\(/);
  await expect(menu(page).getByRole('menuitem')).toHaveText(['Open thread', 'Pin', 'Rename…', 'Settle', 'Open in split view', 'Close terminal', 'Delete session…']);
  await expect(menu(page).getByRole('menuitem').first()).toBeFocused();
  await expect(page.locator('[data-sidebar-key="tab:a"]')).toHaveClass(/session-context-target/);
  expect(await page.evaluate(() => ran)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(menu(page)).toBeHidden();
  await expect(rowButton(page, 'Fix login')).toBeFocused();
  await expect(page.locator('.session-context-target')).toHaveCount(0);
});

test('Delete session keeps its warning colour on a plain menu surface', async ({ page }, testInfo) => {
  await page.evaluate(() => {
    targets['tab:a'] = { kind: 'saved', title: 'Fix login', state: 'saved', settled: true, canRename: true, canDelete: true };
  });
  await rowButton(page, 'Fix login').click({ button: 'right' });
  const item = menu(page).getByRole('menuitem', { name: 'Delete session…' });
  await menu(page).screenshot({ path: testInfo.outputPath('saved-session-menu.png'), animations: 'disabled' });
  await expect(menu(page)).toHaveCSS('background-color', 'rgb(30, 30, 46)');
  await expect(item).toHaveCSS('background-image', 'none');
  await expect(item).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(item).toHaveCSS('color', 'rgb(243, 139, 168)');
  await expect(item.locator('svg')).toHaveCSS('color', 'rgb(243, 139, 168)');
  await page.keyboard.press('End');
  await expect(item).toBeFocused();
  await expect(item).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.keyboard.press('Home');
  await item.hover();
  await expect(item).toHaveCSS('background-image', 'none');
  await expect(item).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});

test('Shift+F10 and the ContextMenu key open it; arrows wrap, Home and End jump, Enter runs once', async ({ page }) => {
  await rowButton(page, 'Run checks').focus();
  await page.keyboard.press('Shift+F10');
  const items = menu(page).getByRole('menuitem');
  await expect(items).toHaveText(['Open thread', 'Pin', 'Settle', 'Stop run', 'Close terminal…']);
  await expect(menu(page).getByRole('menuitem', { name: 'Settle' })).toBeDisabled();
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(menu(page).getByRole('menuitem', { name: 'Close terminal…' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowUp');
  // The disabled Settle entry is skipped.
  await expect(menu(page).getByRole('menuitem', { name: 'Stop run' })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(menu(page).getByRole('menuitem', { name: 'Pin' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(menu(page)).toBeHidden();
  await expect(rowButton(page, 'Run checks')).toBeFocused();
  await page.keyboard.press('ContextMenu');
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => ran)).toEqual([['pin', 'tab:b'], ['open', 'tab:b']]);
});

test('group rows get their own menu without bulk delete', async ({ page }) => {
  await rowButton(page, 'app').focus();
  await page.keyboard.press('Shift+F10');
  await expect(menu(page).getByRole('menuitem')).toHaveText(['Open thread', 'Pin all', 'Settle all', 'Close 2 terminals…']);
});

test('Tab, outside clicks, resize and list scrolling dismiss the menu', async ({ page }) => {
  await rowButton(page, 'Fix login').focus();
  await page.keyboard.press('Shift+F10');
  await page.keyboard.press('Tab');
  await expect(menu(page)).toBeHidden();
  await rowButton(page, 'Fix login').click({ button: 'right' });
  await page.locator('#outside').click();
  await expect(menu(page)).toBeHidden();
  await rowButton(page, 'Fix login').click({ button: 'right' });
  await page.setViewportSize({ width: 990, height: 630 });
  await expect(menu(page)).toBeHidden();
  await page.evaluate(() => { const top = document.querySelector('.session-shelf-top'); for (let i = 0; i < 40; i++) { const filler = document.createElement('div'); filler.style.cssText = 'flex: none; height: 30px'; top.append(filler); } });
  await rowButton(page, 'Fix login').click({ button: 'right' });
  expect(await page.evaluate(() => { const top = document.querySelector('.session-shelf-top'); top.scrollTop = 200; return top.scrollTop; })).toBe(200);
  await expect(menu(page)).toBeHidden();
  expect(await page.evaluate(() => ran)).toEqual([]);
});

test('the menu stays inside the viewport near edges and refresh closes it when its row vanishes', async ({ page }) => {
  const box = await rowButton(page, 'Run checks').boundingBox();
  await page.mouse.click(box.x + box.width - 2, box.y + 2, { button: 'right' });
  const bounds = await menu(page).boundingBox();
  const viewport = page.viewportSize();
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width - 4);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height - 4);
  await page.evaluate(() => { document.querySelector('[data-sidebar-key="tab:b"]').remove(); menu.refresh(); });
  await expect(menu(page)).toBeHidden();
  await expect(page.locator('#outside')).toBeFocused();
});

test('touch long press opens the menu, suppresses the trailing click, and movement cancels it', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 420, height: 640 } });
  const page = await context.newPage();
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    const source = sources.get(url.pathname);
    await route.fulfill({ contentType: url.pathname.endsWith('.mjs') ? 'text/javascript' : url.pathname.endsWith('.css') ? 'text/css' : 'text/html', body: source ?? fixture });
  });
  await page.goto('http://menu.test/');
  await page.waitForFunction(() => window.ready);
  const box = await rowButton(page, 'Fix login').boundingBox();
  const point = { x: box.x + 20, y: box.y + box.height / 2 };
  const touch = async (type, x, y) => page.dispatchEvent('[data-sidebar-key="tab:a"] > button', type, { pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true });
  await touch('pointerdown', point.x, point.y);
  await page.waitForTimeout(650);
  await expect(menu(page)).toBeVisible();
  await touch('pointerup', point.x, point.y);
  await page.dispatchEvent('[data-sidebar-key="tab:a"] > button', 'click');
  expect(await page.evaluate(() => ran)).toEqual([]);
  await page.keyboard.press('Escape');
  // Some browsers suppress the trailing click themselves after contextmenu.
  await rowButton(page, 'Fix login').scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await touch('pointerdown', point.x, point.y);
  await expect(menu(page)).toBeVisible();
  await touch('pointerup', point.x, point.y);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => ran)).toEqual([['select', 'tab:a']]);
  await touch('pointerdown', point.x, point.y);
  await touch('pointermove', point.x, point.y + 20);
  await page.waitForTimeout(650);
  await expect(menu(page)).toBeHidden();
  await context.close();
});

test('rename shows the disclosure before any request, previews a suggestion and only Save stores it', async ({ page }) => {
  await page.evaluate(() => {
    window.calls = [];
    window.result = rename.open({
      title: 'Fix login', description: 'Fix login in ~/app', kind: 'live',
      suggest: async () => { calls.push('suggest'); return '  Repair   OAuth login  '; },
      save: async (title) => { calls.push(['save', title]); },
    });
  });
  const dialog = page.getByRole('dialog', { name: 'Rename thread' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.session-rename-disclosure')).toContainText('Nothing is sent until you choose it.');
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(await page.evaluate(() => calls)).toEqual([]);
  await dialog.getByRole('button', { name: 'Suggest with AI' }).click();
  await expect(dialog.getByRole('textbox')).toHaveValue('Repair OAuth login');
  await dialog.getByRole('button', { name: 'Restore my title' }).click();
  await expect(dialog.getByRole('textbox')).toHaveValue('Fix login');
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Suggest with AI' }).click();
  await dialog.getByRole('textbox').fill('Repair OAuth login flow');
  expect(await page.evaluate(() => calls)).toEqual(['suggest', 'suggest']);
  await dialog.getByRole('button', { name: 'Save' }).click();
  expect(await page.evaluate(() => result)).toBe('Repair OAuth login flow');
  expect(await page.evaluate(() => calls.at(-1))).toEqual(['save', 'Repair OAuth login flow']);
  await expect(dialog).toBeHidden();
});

test('a slow suggestion times out, an edited title is never overwritten, and save errors stay inline', async ({ page }) => {
  await page.evaluate(() => {
    window.release = null;
    window.result = rename.open({
      title: 'Draft', description: 'Draft', kind: 'draft',
      suggest: (signal) => new Promise((resolve, reject) => { window.release = resolve; signal.addEventListener('abort', () => reject(signal.reason)); }),
      save: async () => { throw new Error('The thread changed. Reopen Rename.'); },
    });
  });
  const dialog = page.getByRole('dialog', { name: 'Rename thread' });
  await expect(dialog.locator('.session-rename-disclosure')).toContainText('excerpt of this draft');
  await dialog.getByRole('button', { name: 'Suggest with AI' }).click();
  await expect(dialog.locator('.session-rename-note')).toHaveText('The suggestion timed out. Type a title instead.');
  await dialog.getByRole('button', { name: 'Suggest with AI' }).click();
  await dialog.getByRole('textbox').fill('My own');
  await page.evaluate(() => release('Robot title'));
  await expect(dialog.locator('.session-rename-note')).toHaveText('Suggestion ignored because you edited the title.');
  await expect(dialog.getByRole('textbox')).toHaveValue('My own');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('The thread changed. Reopen Rename.');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => result)).toBe(null);
});

test('an unavailable suggestion explains why and sends nothing', async ({ page }) => {
  await page.evaluate(() => {
    window.calls = [];
    rename.open({ title: 'Old', description: 'Old', kind: 'saved', suggest: async () => { calls.push('x'); return 'y'; }, suggestUnavailable: () => 'Send a message first.', save: async () => {} });
  });
  const dialog = page.getByRole('dialog', { name: 'Rename thread' });
  await expect(dialog.getByRole('button', { name: 'Suggest with AI' })).toBeDisabled();
  await expect(dialog.locator('.session-rename-note')).toHaveText('Send a message first.');
  expect(await page.evaluate(() => calls)).toEqual([]);
});
