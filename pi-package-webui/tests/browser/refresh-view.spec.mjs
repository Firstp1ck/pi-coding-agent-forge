import { expect } from '@playwright/test';
import { test } from './session-fixture.mjs';

test.use({ video: 'off', serviceWorkers: 'block', viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const key = 'pi-webui-shell-preferences-v1';
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ v: 1, desktopLayout: 'focused' }));
  });
});

const thread = (page, tab) => page.locator(`#tabBar [data-tab-id="${tab.id}"] [role="tab"]`);
const selected = (page, tab) => expect(thread(page, tab)).toHaveAttribute('aria-selected', 'true');

test('refresh follows the current thread or draft even after opening a direct link', async ({ page, ownership }) => {
  const [first, second] = ownership.tabs;
  const link = ownership.baseURL + '/?tab=' + first.id;
  await page.goto(link);
  await selected(page, first);
  await thread(page, second).click();
  await selected(page, second);
  await page.locator('#promptInput').fill('Keep this in the second thread');
  await page.getByRole('button', { name: 'Collapse sessions' }).click();
  await page.reload();
  await selected(page, second);
  await expect(page.locator('#promptInput')).toHaveValue('Keep this in the second thread');
  await page.getByRole('button', { name: 'Expand sessions' }).click();
  await page.locator('.focused-brand').click();
  await page.locator('#promptInput').fill('A draft of its own');
  await page.reload();
  await expect(page.locator('#promptInput')).toHaveValue('A draft of its own');
  await expect(page.locator('[data-draft-id] [aria-selected="true"]')).toBeVisible();
  await page.goto(link + '&view=conversation');
  await selected(page, first);
});

test('browser tabs keep independent selections and skip a closed thread', async ({ page, context, ownership }) => {
  const [first, second] = ownership.tabs;
  await page.goto(ownership.baseURL);
  await thread(page, second).click();
  await selected(page, second);
  const other = await context.newPage();
  await other.goto(ownership.baseURL + '/?tab=' + first.id);
  await selected(other, first);
  await page.reload();
  await selected(page, second);
  await ownership.api('/api/tabs/close', { ids: [second.id] });
  await page.reload();
  await selected(page, first);
  expect((await ownership.api('/api/tabs')).tabs.map(t => t.id)).toEqual([first.id]);
});

test('refresh reattaches the same split without starting a new session', async ({ page, ownership }) => {
  await page.goto(ownership.baseURL);
  // Compact left navigation offers Split from the row's context menu.
  await page.locator('#tabBar [data-tab-id] [role="tab"]').first().click({ button: 'right' });
  await page.getByRole('menu').getByRole('menuitem', { name: 'Open in split view', exact: true }).click();
  const frame = page.locator('#terminalSplitFrame');
  const split = page.frameLocator('#terminalSplitFrame');
  await expect(split.locator('#chat')).toContainText('fake answer');
  const id = await frame.getAttribute('data-tab-id');
  await page.locator('#promptInput').fill('Left draft');
  await split.locator('#promptInput').fill('Right draft');
  await page.reload();
  await expect(frame).toHaveAttribute('data-tab-id', id);
  await expect(split.locator('#promptInput')).toHaveValue('Right draft');
  await expect(page.locator('#promptInput')).toHaveValue('Left draft');
  expect((await ownership.api('/api/tabs')).tabs).toHaveLength(3);
  await split.locator('#promptInput').fill('');
  await page.locator('#promptInput').fill('Updated left draft');
  await page.reload();
  await expect(split.locator('#chat')).toContainText('fake answer');
  await expect(split.locator('#promptInput')).toHaveValue('');
  await expect(page.locator('#promptInput')).toHaveValue('Updated left draft');
  await page.locator('#terminalSplitCloseButton').click();
  await page.reload();
  await expect(page.locator('#promptInput')).toHaveValue('Updated left draft');
  await expect(page.locator('#terminalSplitShell')).toBeHidden();
});

test('restores a paused transcript and scrolls the sidebar after saved sessions arrive', async ({ page, ownership }, info) => {
  const messages = Array.from({ length: 80 }, (_, i) => ({ role: 'user', content: 'Question ' + i, timestamp: i + 1 }));
  await page.route('**/api/messages*', route => route.fulfill({ json: { ok: true, data: { messages } } }));
  await page.route('**/api/tabs/history', async route => {
    const response = await route.fetch();
    const json = await response.json();
    json.data.sessions = Array.from({ length: 75 }, (_, i) => ({ ...json.data.sessions[0], path: '/example/' + i, title: 'Saved thread ' + i }));
    await route.fulfill({ response, json });
  });
  await page.goto(ownership.baseURL);
  const chat = page.locator('#chat');
  // Each sidebar list scrolls on its own; saved sessions live in the Settled list.
  const shelves = page.locator('[data-session-shelf-body="settled"]');
  await expect(chat).toContainText('Question 79');
  await page.locator('[data-session-shelf-toggle="settled"]').click();
  await page.locator('[data-history-more]').click();
  await expect(shelves.locator('[data-saved-session]')).toHaveCount(75);
  await shelves.evaluate(node => { node.scrollTop = 2400; });
  await chat.hover();
  await page.mouse.wheel(0, -500);
  await chat.evaluate(node => { node.scrollTop = 500; });
  const top = node => node.evaluate(el => el.scrollTop);
  await expect.poll(() => top(chat)).toBe(500);
  const offset = await top(shelves);
  expect(offset).toBeGreaterThan(0);
  await page.reload();
  await expect(chat).toContainText('Question 79');
  await expect(shelves.locator('[data-saved-session]')).toHaveCount(75);
  await expect.poll(() => top(shelves)).toBe(offset);
  await expect.poll(() => top(chat)).toBe(500);
  await page.screenshot({ path: info.outputPath('positions.png') });
  const highlight = await page.addStyleTag({ content: '[data-session-shelf-body="settled"], #chat { outline: 2px solid #20baa6; outline-offset: -2px; }' });
  await page.screenshot({ path: info.outputPath('positions-marked.png') });
  await highlight.evaluate(node => node.remove());
  await page.locator('#jumpToLatestButton').click();
  await page.reload();
  await expect.poll(() => chat.evaluate(el => el.scrollHeight > el.clientHeight && el.scrollHeight - el.clientHeight - el.scrollTop < 2)).toBe(true);
});

test('a refreshed phone stays on the chosen route after a notification link', async ({ page, ownership }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(ownership.baseURL + '/?mobileShell=v2&mobileRoute=activity&tab=' + ownership.tabs[0].id);
  await expect(page.locator('#mobileActivityRoute')).toBeVisible();
  await page.locator('[data-mobile-route-button="sessions"]').click();
  await expect(page.locator('#mobileSessionsRoute')).toBeVisible();
  await page.reload();
  await expect(page.locator('#mobileSessionsRoute')).toBeVisible();
});

test('a second refresh while startup is retrying keeps the selection and text', async ({ page, ownership }) => {
  const [first, second] = ownership.tabs;
  await page.goto(ownership.baseURL + '/?tab=' + first.id);
  await thread(page, second).click();
  await page.locator('#promptInput').fill('Before the retry');
  const busy = route => route.fulfill({ status: 503, json: { error: 'Starting up' } });
  await page.route('**/api/tabs', busy);
  const retry = page.waitForResponse(response => response.url().endsWith('/api/tabs') && response.status() === 503);
  await page.reload();
  await retry;
  await page.unroute('**/api/tabs', busy);
  await page.reload();
  await selected(page, second);
  await expect(page.locator('#promptInput')).toHaveValue('Before the retry');
});

test('unavailable tab storage falls back to the normal startup selection', async ({ page, ownership }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'sessionStorage', {
    get() { throw new DOMException('Disabled', 'SecurityError'); },
  }));
  await page.goto(ownership.baseURL);
  await thread(page, ownership.tabs[1]).click();
  await selected(page, ownership.tabs[1]);
  await page.reload();
  await selected(page, ownership.tabs[1]);
  await expect(page.locator('#chat')).toContainText('fake answer');
});
