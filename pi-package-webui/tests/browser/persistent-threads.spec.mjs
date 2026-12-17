import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { expect } from '@playwright/test';
import { test } from './session-fixture.mjs';

test.use({ video: 'off', serviceWorkers: 'block', viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pi-webui-shell-preferences-v1', JSON.stringify({ v: 1, desktopLayout: 'focused' })));
});

const shelf = (page, section) => page.locator(`[data-session-shelf-body="${section}"]`);
const settled = page => page.locator('[data-session-shelf-toggle="settled"]');

test('opening a saved thread with zero live tabs keeps it settled across reloads', async ({ page, ownership }, info) => {
  await ownership.api('/api/tabs/close', { ids: ownership.tabs.map(t => t.id), allowEmpty: true });
  await page.goto(ownership.baseURL);
  await expect(settled(page)).toContainText('1');
  await settled(page).click();
  const saved = shelf(page, 'settled').getByRole('button', { name: /^Resume Ownership resume target/ });
  await expect(saved).toBeVisible();
  expect((await ownership.api('/api/tabs')).tabs).toEqual([]);
  await page.locator('.session-shelves').screenshot({ path: info.outputPath('saved-threads.png') });
  await saved.click();
  await expect(page.locator('#tabBar [data-tab-id]')).toHaveCount(1);
  const selected = shelf(page, 'settled').locator('[data-tab-id] [aria-selected="true"]');
  await expect(selected).toBeVisible();
  await expect(shelf(page, 'top').locator('[data-tab-id]')).toHaveCount(0);
  const { tabs } = await ownership.api('/api/tabs');
  expect(tabs.map(t => t.sessionFile)).toEqual([ownership.sessionPath]);
  await expect(page.locator('#tabBar [data-saved-session]')).toHaveCount(0);
  await page.reload();
  await expect(selected).toBeVisible();
  await expect(page.locator('#tabBar [data-tab-id]')).toHaveCount(1);
  await expect(page.locator('#tabBar [data-saved-session]')).toHaveCount(0);
});

test('Unsettle moves a saved session to the top list without replacing the selected session or its draft', async ({ page, ownership }, info) => {
  const historyPosts = [];
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/tabs/history') {
      historyPosts.push(request.postDataJSON?.() ?? null);
    }
  });
  const waitForOrganizationPut = async action => {
    const responsePromise = page.waitForResponse(
      res => res.request().method() === 'PUT' && new URL(res.url()).pathname === '/api/session-organization',
    );
    await action();
    const res = await responsePromise;
    expect(res.status(), 'PUT /api/session-organization status').toBe(200);
  };

  await page.goto(ownership.baseURL);
  await expect(page.locator('#chat')).toContainText('fake answer');
  await page.locator('#promptInput').fill('Keep this conversation selected');
  const current = page.locator('#tabBar [data-tab-id]:has([aria-selected="true"])');
  const activeId = await current.getAttribute('data-tab-id');
  const beforeTabIds = (await ownership.api('/api/tabs')).tabs.map(tab => tab.id).sort();
  expect(beforeTabIds).toHaveLength(2);
  await settled(page).click();
  const saved = shelf(page, 'settled').getByRole('button', { name: /^Unsettle Ownership resume target/ });
  await expect(saved).toBeVisible();
  // The top list has no header and cannot be collapsed.
  await expect(page.locator('[data-session-shelf-toggle="top"], [data-session-shelf-toggle="inbox"]')).toHaveCount(0);
  await waitForOrganizationPut(() => saved.click());
  await expect(shelf(page, 'top')).toBeVisible();
  await expect(shelf(page, 'top').locator('[data-tab-id]')).toHaveCount(2);
  const topSaved = shelf(page, 'top').locator('[data-saved-session]');
  await expect(topSaved).toHaveCount(1);
  await expect(topSaved).toHaveAttribute('data-saved-session', ownership.sessionPath);
  await expect(shelf(page, 'settled').locator('[data-saved-session]')).toHaveCount(0);
  await expect(settled(page)).toContainText('0');
  await expect(topSaved).toBeFocused();
  await expect(current).toHaveAttribute('data-tab-id', activeId);
  await expect(page.locator('#promptInput')).toHaveValue('Keep this conversation selected');
  expect(historyPosts).toEqual([]);
  const tabsAfterUnsettle = (await ownership.api('/api/tabs')).tabs;
  expect(tabsAfterUnsettle.map(tab => tab.id).sort()).toEqual(beforeTabIds);
  expect(tabsAfterUnsettle.filter(tab => tab.sessionFile === ownership.sessionPath)).toHaveLength(0);

  // Explicitly clicking the moved title opens it live at the top for live Settle and keyboard Unsettle coverage.
  await topSaved.click();
  await expect(shelf(page, 'top').locator('[data-tab-id]')).toHaveCount(3);
  await expect(shelf(page, 'top').locator('[data-saved-session]')).toHaveCount(0);
  expect(historyPosts).toHaveLength(1);
  const opened = (await ownership.api('/api/tabs')).tabs.filter(tab => tab.sessionFile === ownership.sessionPath);
  expect(opened).toHaveLength(1);
  const row = `[data-tab-id="${opened[0].id}"]`;
  await waitForOrganizationPut(() => shelf(page, 'top').locator(row).locator('[data-settlement-action="settle"]').click());
  const live = shelf(page, 'settled').locator(row);
  await live.getByRole('tab').click();
  await expect(live.getByRole('tab')).toHaveAttribute('aria-selected', 'true');
  const control = live.getByRole('button', { name: /^Unsettle / });
  await expect(control).toBeVisible();
  const sidebar = page.locator('.session-shelves');
  await sidebar.screenshot({ path: info.outputPath('unsettle.png') });
  const frame = await page.addStyleTag({ content: '[data-settlement-action="restore"] { outline: 2px solid #20baa6; outline-offset: 0; }' });
  await sidebar.screenshot({ path: info.outputPath('unsettle-marked.png') });
  await frame.evaluate(node => node.remove());
  await waitForOrganizationPut(() => control.press('Enter'));
  await expect(shelf(page, 'top').locator(row)).toBeVisible();
  await page.reload();
  await expect(shelf(page, 'top').locator(row)).toBeVisible();
});

test('a pending or failed scan cannot look like an empty history', async ({ page, ownership }, info) => {
  const { promise, resolve } = Promise.withResolvers();
  await page.route('**/api/tabs/history', async route => {
    await promise;
    await route.fulfill({ status: 503, json: { error: 'History unavailable' } });
  }, { times: 1 });
  try {
    await page.goto(ownership.baseURL);
    await expect(settled(page)).toContainText('…');
    await expect(settled(page)).toHaveAccessibleName(/Loading saved sessions/);
    await settled(page).screenshot({ path: info.outputPath('loading.png') });
  } finally {
    resolve();
  }
  await expect(settled(page)).toContainText('!');
  await settled(page).click();
  await shelf(page, 'settled').getByRole('button', { name: 'Retry loading saved sessions' }).click();
  await expect(settled(page)).toContainText('1');
  await expect(shelf(page, 'settled').locator('[data-saved-session]')).toHaveCount(1);
});

test('first catalog settles saved idle sessions while work and pending input stay visible', async ({ page, ownership }, info) => {
  const [working, blocked] = ownership.tabs;
  const idle = (await ownership.api('/api/switch-session?tab=' + working.id, { sessionPath: ownership.sessionPath })).tab;
  await ownership.api('/api/prompt?tab=' + working.id, { message: 'fixture continuity held stream', requestId: 'history-held-12345678' });
  await ownership.api('/api/prompt?tab=' + blocked.id, { message: 'fixture mobile blocker', requestId: 'history-blocker-12345678' });
  await page.goto(ownership.baseURL);
  await expect(shelf(page, 'working').locator(`[data-tab-id="${working.id}"]`)).toBeVisible();
  await expect(shelf(page, 'top').locator(`[data-tab-id="${blocked.id}"]`)).toContainText('Input needed');
  await expect(settled(page)).toContainText('1');
  await settled(page).click();
  const row = `[data-tab-id="${idle.id}"]`;
  await expect(shelf(page, 'settled').locator(row)).toBeVisible();
  await page.locator('.session-shelves').screenshot({ path: info.outputPath('live-threads.png') });
  await shelf(page, 'settled').locator(row).locator('[data-settlement-action="restore"]').click();
  await page.reload();
  await expect(shelf(page, 'top').locator(row)).toBeVisible();
  await expect(settled(page)).toContainText('0');
});

test('Undo, Resume and the sidebar share one Pi process for a saved file', async ({ ownership }) => {
  const sessionPath = ownership.sessionPath;
  const resume = () => ownership.api('/api/switch-session?tab=' + ownership.tabs[0].id, { sessionPath });
  const original = (await resume()).tab;
  await ownership.api('/api/tabs/close', { ids: [original.id] });
  const { sessions } = await ownership.api('/api/tabs/history');
  const [sidebar, picker, undo] = await Promise.all([
    ownership.api('/api/tabs/history', { sessionPath, sessionId: sessions[0].id }),
    resume(),
    ownership.api('/api/tabs/reopen', { id: original.id }),
  ]);
  expect(picker.tab.id).toBe(sidebar.tab.id);
  expect(undo.tab.id).toBe(sidebar.tab.id);
  expect((await ownership.api('/api/tabs')).tabs.filter(t => t.sessionFile === sessionPath)).toHaveLength(1);
});

test('saved history reaches beyond the Resume picker limit without spawning Pi', async ({ page, ownership }) => {
  const large = process.env.PI_WEBUI_HISTORY_BENCH === '1';
  const count = 250;
  const dir = dirname(ownership.sessionPath);
  const payload = 'x'.repeat(large ? 512 * 1024 : 128);
  for (let i = 0; i < count; i++) {
    const timestamp = new Date(Date.UTC(2026, 2, 1, 0, i)).toISOString();
    const entries = [
      { type: 'session', version: 3, id: 'item-' + i, timestamp, cwd: ownership.tabs[0].cwd },
      { type: 'message', id: 'u', parentId: null, timestamp, message: { role: 'user', content: 'Project ' + i } },
      { type: 'message', id: 't', parentId: 'u', timestamp, message: { role: 'toolResult', content: [{ type: 'text', text: payload }] } },
      { type: 'session_info', name: 'Review ' + i, id: 's', parentId: 't', timestamp },
    ];
    await writeFile(join(dir, i + '.jsonl'), entries.map(item => JSON.stringify(item)).join('\n') + '\n');
  }
  await page.addInitScript(() => {
    localStorage.setItem('pi-webui-session-shelves-v1', JSON.stringify({
      v: 1, settled: [], expanded: { inbox: true, working: true, settled: true },
    }));
    const observer = new MutationObserver(() => {
      if (!document.querySelector('[data-saved-session]')) return;
      observer.disconnect();
      requestAnimationFrame(() => { window.historyReadyMs = performance.now(); });
    });
    observer.observe(document, { childList: true, subtree: true });
  });
  for (let i = 0; i < (large ? 5 : 1); i++) {
    await page.goto(ownership.baseURL);
    await page.waitForFunction(() => window.historyReadyMs > 0);
    await expect(settled(page)).toContainText('251');
    await expect(page.locator('[data-saved-session]')).toHaveCount(50);
    await expect(page.locator('[data-saved-session]').first()).toContainText('Review 249');
    if (large) console.log('history', i, await page.evaluate(() => ({
      pageMs: window.historyReadyMs,
      requestMs: performance.getEntriesByType('resource').find(entry => entry.name.endsWith('/api/tabs/history')).duration,
    })));
  }
  for (let i = 0; i < 5; i++) await page.locator('[data-history-more]').click();
  await expect(page.locator('[data-saved-session]')).toHaveCount(count + 1);
  await expect(page.locator('[data-saved-session]').last()).toContainText('Ownership resume target');
  expect((await ownership.api('/api/tabs')).tabs).toHaveLength(2);
});

test('navigating to another tab while a saved session is opening preserves selection and draft', async ({ page, ownership }) => {
  await page.goto(ownership.baseURL);
  await expect(page.locator('#chat')).toContainText('fake answer');
  await settled(page).click();
  const saved = shelf(page, 'settled').getByRole('button', { name: /^Resume Ownership resume target/ });
  await expect(saved).toBeVisible();

  const otherTab = ownership.tabs[1];
  const { promise, resolve } = Promise.withResolvers();
  await page.route('**/api/tabs/history', async route => {
    if (route.request().method() === 'POST') {
      await promise;
      await route.continue();
      return;
    }
    await route.continue();
  }, { times: 1 });

  try {
    await saved.click();
    await expect(saved).toBeDisabled();
    // User navigates to another live tab and types a draft before POST finishes.
    await page.locator(`#tabBar [data-tab-id="${otherTab.id}"] [role="tab"]`).click();
    await expect(page.locator(`#tabBar [data-tab-id="${otherTab.id}"] [aria-selected="true"]`)).toBeVisible();
    await page.locator('#promptInput').fill('Draft in other tab');
  } finally {
    resolve();
  }

  // The saved session opens in Settled without hijacking the active tab or its draft.
  await expect(shelf(page, 'settled').locator('[data-tab-id]')).toHaveCount(1);
  await expect(page.locator(`#tabBar [data-tab-id="${otherTab.id}"] [aria-selected="true"]`)).toBeVisible();
  await expect(page.locator('#promptInput')).toHaveValue('Draft in other tab');
});

test('opening a saved session that changed on disk reports an error and refreshes the sidebar', async ({ page, ownership }) => {
  await page.goto(ownership.baseURL);
  await settled(page).click();
  const saved = shelf(page, 'settled').getByRole('button', { name: /^Resume Ownership resume target/ });
  await expect(saved).toBeVisible();

  // Overwrite session header ID on disk after the sidebar list loaded.
  const timestamp = '2026-01-01T00:00:00.000Z';
  await writeFile(ownership.sessionPath, [
    { type: 'session', version: 3, id: 'ownership-resume-changed', timestamp, cwd: ownership.tabs[0].cwd },
    { type: 'message', id: 'seed-user', parentId: null, timestamp, message: { role: 'user', content: 'Updated resume target', timestamp: Date.parse(timestamp) } },
  ].map(entry => JSON.stringify(entry)).join('\n') + '\n');

  await saved.click();
  await expect(shelf(page, 'settled').getByRole('button', { name: /^Resume Updated resume target/ })).toBeVisible();
  expect((await ownership.api('/api/tabs')).tabs).toHaveLength(2);
});

test('a saved transcript appears before live messages and is replaced even at the same count', async ({ page, ownership }) => {
  await ownership.api('/api/tabs/close', { ids: ownership.tabs.map(t => t.id), allowEmpty: true });
  const timestamp = '2026-01-01T00:00:00.000Z';
  await writeFile(ownership.sessionPath, [
    { type: 'session', version: 3, id: 'ownership-resume', timestamp, cwd: ownership.tabs[0].cwd },
    { type: 'message', id: 'a', parentId: null, timestamp, message: { role: 'user', content: 'Saved first message', timestamp: 1000 } },
    { type: 'message', id: 'b', parentId: 'a', timestamp, message: { role: 'assistant', content: [{ type: 'text', text: 'Saved reply' }], timestamp: 2000 } },
    { type: 'message', id: 'c', parentId: 'b', timestamp, message: { role: 'user', content: 'fake follow-up', timestamp: 3000 } },
  ].map(entry => JSON.stringify(entry)).join('\n') + '\n');
  await page.goto(ownership.baseURL);
  await settled(page).click();
  const gate = Promise.withResolvers();
  const requests = [];
  await page.route('**/api/messages**', async route => {
    requests.push(new URL(route.request().url()));
    await gate.promise;
    await route.continue();
  });
  const chat = page.locator('#chat');
  try {
    await shelf(page, 'settled').getByRole('button', { name: /^Resume Saved first message/ }).click();
    await expect(chat).toContainText('Saved reply');
    await page.locator('#promptInput').fill('Draft while connecting');
    await expect(chat).toHaveAttribute('aria-busy', 'true');
  } finally {
    gate.resolve();
  }
  await expect(chat).toContainText('fake answer');
  await expect(chat).not.toContainText('Saved first message');
  expect(requests[0].searchParams.has('since')).toBe(false);
  await expect(page.locator('#promptInput')).toHaveValue('Draft while connecting');
  await expect(shelf(page, 'settled').getByRole('tab', { selected: true })).toBeVisible();
});

test('long saved session defers off-tail shells and hydrates them on scroll and details toggle', async ({ page, ownership }) => {
  await ownership.api('/api/tabs/close', { ids: ownership.tabs.map(t => t.id), allowEmpty: true });
  const baseMs = Date.UTC(2026, 2, 1, 10, 0, 0);
  const entries = [
    { type: 'session', version: 3, id: 'ownership-resume', timestamp: new Date(baseMs).toISOString(), cwd: ownership.tabs[0].cwd },
  ];
  let parentId = null;
  for (let i = 1; i <= 30; i += 1) {
    const uId = `u-${i}`;
    const aId = `a-${i}`;
    const tId = `t-${i}`;
    const ts = new Date(baseMs + i * 60_000).toISOString();
    entries.push({
      type: 'message', id: uId, parentId, timestamp: ts,
      message: { role: 'user', content: `Long thread prompt ${i}`, timestamp: baseMs + i * 60_000 },
    });
    entries.push({
      type: 'message', id: aId, parentId: uId, timestamp: ts,
      message: {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: `Reasoning for turn ${i}` },
          { type: 'toolCall', id: `call-${i}`, name: 'read', arguments: { path: `src/file-${i}.mjs` } },
          { type: 'text', text: `Long thread reply ${i}` },
        ],
        provider: 'openai', model: 'gpt-5', timestamp: baseMs + i * 60_000 + 2_000,
      },
    });
    entries.push({
      type: 'message', id: tId, parentId: aId, timestamp: ts,
      message: {
        role: 'toolResult', toolCallId: `call-${i}`, toolName: 'read',
        content: [{ type: 'text', text: Array.from({ length: 12 }, (_, k) => `Tool output payload for turn ${i} line ${k + 1}`).join('\n') }],
        timestamp: baseMs + i * 60_000 + 3_000,
      },
    });
    parentId = tId;
  }
  entries.push({ type: 'session_info', id: 'si-long', parentId, timestamp: new Date(baseMs + 31 * 60_000).toISOString(), name: 'Long deferred session' });
  await writeFile(ownership.sessionPath, entries.map(entry => JSON.stringify(entry)).join('\n') + '\n');

  let snapshotDigestFromPost = '';
  let digestMatched = false;
  await page.route('**/api/tabs/history', async route => {
    const res = await route.fetch();
    if (route.request().method() === 'POST') {
      const json = await res.json();
      snapshotDigestFromPost = json?.data?.initialSnapshot?.digest || '';
      await route.fulfill({ response: res, json });
      return;
    }
    await route.fulfill({ response: res });
  });
  await page.route('**/api/messages**', async route => {
    const url = new URL(route.request().url());
    const requestedDigest = url.searchParams.get('snapshotDigest');
    if (requestedDigest && snapshotDigestFromPost && requestedDigest === snapshotDigestFromPost) {
      digestMatched = true;
      await route.fulfill({
        status: 200,
        json: { success: true, data: { unchanged: true, totalCount: 90, digest: snapshotDigestFromPost } },
      });
      return;
    }
    await route.continue();
  });

  await page.goto(ownership.baseURL);
  await settled(page).click();
  await shelf(page, 'settled').getByRole('button', { name: /^Resume Long deferred session/ }).click();

  const chat = page.locator('#chat');
  await expect(chat).toContainText('Long thread reply 30');
  await expect.poll(() => digestMatched).toBe(true);

  // Early off-tail assistant/tool messages start as lightweight deferred shells while the tail is hydrated.
  const initialShellCount = await chat.locator('.transcript-deferred-shell').count();
  expect(initialShellCount).toBeGreaterThanOrEqual(15);

  // Scrolling up pauses bottom-follow and hydrates early shells into full messages with interactive tool details.
  const bottomTop = await chat.evaluate(node => node.scrollTop);
  await chat.hover();
  await page.mouse.wheel(0, -500);
  await expect(page.locator('#jumpToLatestButton')).toBeVisible();
  await expect.poll(() => chat.evaluate(node => node.scrollTop)).toBeLessThan(bottomTop);
  await chat.evaluate(node => { node.scrollTo({ top: 0, behavior: 'instant' }); });
  await expect(chat.locator('.message.assistant:not(.transcript-deferred-shell) p').filter({ hasText: /^Long thread reply 1$/ }).first()).toBeVisible();
  const firstTurnTool = chat.locator('.message:not(.transcript-deferred-shell)').filter({ hasText: 'src/file-1.mjs' }).first();
  await expect(firstTurnTool).toBeVisible();
  const toolDetails = firstTurnTool.locator('.tool-output-details').first();
  await expect(toolDetails).toBeVisible();
  await toolDetails.locator('summary').click();
  await expect(toolDetails).toContainText('Tool output payload for turn 1 line 12');
  const rawDetails = firstTurnTool.locator('.tool-raw-details').first();
  await rawDetails.locator('summary').click();
  await expect(rawDetails).toContainText('src/file-1.mjs');
});
