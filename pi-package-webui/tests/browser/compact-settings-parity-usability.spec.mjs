import { expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from './session-fixture.mjs';
import { navigateFocused } from './focused-navigation-fixture.mjs';

test.use({ video: 'off', serviceWorkers: 'block', viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce' });
test.setTimeout(60_000);

const SCREENSHOT_DIR = process.env.COMPACT_AUDIT_SCREENSHOT_DIR || '';
const settings = page => page.locator('.settings-workspace');
const category = (page, name) => settings(page).getByRole('navigation', { name: 'Settings categories' }).getByRole('button', { name, exact: true });
const search = page => settings(page).getByRole('searchbox', { name: 'Search settings', exact: true });
const result = (page, label) => settings(page).getByRole('listitem').filter({ has: page.locator('.settings-navigation-result-label').getByText(label, { exact: true }) });
const card = (page, name) => settings(page).getByRole('button', { name, exact: true });
const gear = page => page.locator('#focusedWorkspace .terminal-sidebar-actions .terminal-settings-button');
const reply = (route, data) => route.fulfill({ json: { ok: true, data } });

async function maybeShot(page, name) {
  if (!SCREENSHOT_DIR) return;
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({ path: join(SCREENSHOT_DIR, name), animations: 'disabled' });
}

async function seedCompact(page) {
  await page.addInitScript(() => {
    if (window.top === window && !localStorage.getItem('pi-webui-shell-preferences-v1')) {
      localStorage.setItem('pi-webui-shell-preferences-v1', JSON.stringify({ v: 1, desktopLayout: 'focused' }));
    }
  });
}

async function stubBaselineRoutes(page, { commands = [], updateStatus = true } = {}) {
  if (updateStatus) {
    await page.route(/\/api\/update-status(?:\?|$)/, route => reply(route, { components: {} }));
  }
  if (commands.length) {
    await page.route(/\/api\/commands(?:\?|$)/, route => reply(route, { commands }));
  }
}

test('reachability, Home toggle, Top bar gear, and collapsed All tools navigation meet measurable budgets', async ({ page, ownership }) => {
  await seedCompact(page);
  await stubBaselineRoutes(page);
  await page.goto(`${ownership.baseURL}/?tab=${ownership.tabs[0].id}`);
  await expect(page.locator('#focusedWorkspace')).toBeVisible();
  await expect(page.locator('#modelSelect')).not.toBeEmpty();

  // 1. Sidebar: 1 click to Settings, 1 click to Home and back without blanking across real tab/transcript render
  await expect(gear(page)).toBeVisible();
  await page.locator('#workspaceDashboardToggleButton').click();
  await expect(page.locator('#focusedWorkspace')).toHaveAttribute('data-destination', 'home');
  await expect(page.locator('#workspaceDashboard')).toBeVisible();
  // Switch to Thread 2 while Home is open -> triggers full transcript render/restore; Home must not blank out
  await page.locator(`#tabBar [data-tab-id="${ownership.tabs[1].id}"] .terminal-tab-button`).click();
  await expect(page.locator('#focusedWorkspace')).toHaveAttribute('data-destination', 'home');
  await expect(page.locator('#workspaceDashboard')).toBeVisible();
  await page.locator(`#tabBar [data-tab-id="${ownership.tabs[0].id}"] .terminal-tab-button`).click();
  await expect(page.locator('#workspaceDashboard')).toBeVisible();
  await page.locator('#workspaceDashboardToggleButton').click();
  await expect(page.locator('#focusedWorkspace')).toHaveAttribute('data-destination', 'conversation');

  // 2. 1-click Settings from Sidebar
  await gear(page).click();
  await expect(settings(page)).toBeVisible();
  await maybeShot(page, 'compact-appearance-1440.png');

  // 3. Top bar navigation keeps Settings gear visible without wrap or horizontal overflow at 1440px and 1100px
  await page.locator('#focusedNavigationSelect').selectOption('top');
  await expect(page.locator('#focusedWorkspace')).toHaveAttribute('data-navigation', 'top');
  await expect(gear(page)).toBeVisible();
  for (const width of [1440, 1100]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(gear(page)).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
    const actionsWrap = await page.locator('#focusedWorkspace .terminal-sidebar-actions').evaluate(el => getComputedStyle(el).flexWrap);
    expect(actionsWrap).toBe('nowrap');
  }
  await maybeShot(page, 'compact-topbar-settings-gear.png');

  // 4. Collapsed navigation: All tools search "settings" finds Settings and omits Classic-only "Show side panel"
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.locator('#focusedNavigationSelect').selectOption('left');
  await page.getByRole('button', { name: 'Back to conversation', exact: true }).click();
  await page.getByRole('navigation', { name: 'Workspace destinations' }).getByRole('button', { name: 'Collapse sessions', exact: true }).click();
  await expect(gear(page)).toBeHidden();
  await page.keyboard.press('Control+k');
  const toolsSearch = page.getByRole('searchbox', { name: 'Search all tools' });
  await expect(toolsSearch).toBeVisible();
  await toolsSearch.fill('side panel');
  await expect(page.locator('#shellToolsLauncher button.tools-launcher-action', { hasText: /side panel/i })).toHaveCount(0);
  await toolsSearch.fill('settings');
  const settingsTool = page.locator('#shellToolsLauncher button.tools-launcher-action[aria-label="Settings"]');
  await expect(settingsTool).toBeEnabled();
  await settingsTool.click();
  await expect(settings(page)).toBeVisible();
});

test('layout scoping, idle busy-prompt control, Control visibility filtering, and Compact->Classic Left deck restoration', async ({ page, ownership }) => {
  await stubBaselineRoutes(page);
  // Start in Classic and set Control Deck placement to Left first
  await page.goto(`${ownership.baseURL}/?tab=${ownership.tabs[0].id}`);
  await expect(page.locator('body')).toHaveClass(/control-deck-/);
  await expect(page.locator('#modelSelect')).not.toBeEmpty();
  await page.locator('#sidePanelSectionToggleControls').click();
  await expect(page.locator('#sidePanelSectionControls')).toBeVisible();

  // Classic hides Compact-only rows and labels Output mode clearly
  await expect(page.locator('.focused-navigation-control-field')).toBeHidden();
  await expect(page.locator('.busy-prompt-behavior-control-field')).toBeHidden();
  await expect(page.locator('label[for="fastOutputModeSelect"]')).toHaveText('Output mode (Experimental)');
  await expect(page.locator('.terminal-tabs-layout-control-field')).toBeVisible();
  await expect(page.locator('.control-deck-placement-control-field')).toBeVisible();
  await maybeShot(page, 'classic-controls-1440.png');

  // Place Classic Control Deck on Left, then switch to Compact
  await page.locator('#controlDeckPlacementSelect').selectOption('left');
  await expect(page.locator('#sidePanelLeft')).toBeVisible();
  await page.locator('#desktopShellSelect').selectOption('focused');
  await expect(page.locator('#focusedWorkspace')).toBeVisible();
  await navigateFocused(page, 'Settings');

  // Compact hides Classic placement controls AND omits them from search
  await expect(page.locator('.terminal-tabs-layout-control-field')).toBeHidden();
  await expect(page.locator('.control-deck-placement-control-field')).toBeHidden();
  await expect(page.locator('.focused-navigation-control-field')).toBeVisible();
  await expect(page.locator('.busy-prompt-behavior-control-field')).toBeVisible();
  await search(page).fill('placement');
  await expect(settings(page).locator('.settings-navigation-result')).toHaveCount(0);
  await search(page).fill('');

  // Idle busy-prompt selector updates stored preference and syncs with Runtime /settings
  await page.locator('#busyPromptBehaviorSelect').selectOption('steer');
  expect(await page.evaluate(() => localStorage.getItem('pi-webui-busy-prompt-behavior'))).toBe('steer');

  // Control visibility in Compact filters out Classic-only steer/follow-up/prompt-behavior tag
  await card(page, 'Control visibility').click();
  const visDialog = page.locator('#controlVisibilitySetupDialog');
  await expect(visDialog).toBeVisible();
  await expect(visDialog.locator('[data-visibility-setup-id="composer.steer"]')).toHaveCount(0);
  await expect(visDialog.locator('[data-visibility-setup-id="composer.follow-up"]')).toHaveCount(0);
  await expect(visDialog.locator('[data-visibility-setup-id="tag.prompt-behavior"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(visDialog).toBeHidden();
  await expect(card(page, 'Control visibility')).toBeFocused();

  // Return to Classic -> version row and Open Issue footer must land inside active Left Control Deck!
  await page.locator('#desktopShellSelect').selectOption('classic');
  await expect(page.locator('#focusedWorkspace')).toBeHidden();
  await expect(page.locator('#sidePanelLeft .side-panel-version-row')).toHaveCount(1);
  await expect(page.locator('#sidePanelLeft [data-control-deck-shared-footer]')).toHaveCount(1);
  await expect(page.locator('#sidePanelLeft #openIssueButton')).toBeVisible();
});

test('search never mutates settings; read-first Setup dialogs open cleanly and restore card focus', async ({ page, ownership }) => {
  await seedCompact(page);
  await stubBaselineRoutes(page, {
    commands: [
      { name: 'settings', source: 'builtin', description: 'Open settings' },
      { name: 'git-guided-workflow', source: 'extension', description: 'Guided Git' },
      { name: 'workflow-setup', source: 'extension', description: 'Workflow setup' },
      { name: 'safety-guard-setup', source: 'extension', description: 'Safety guard setup' },
    ],
  });
  await page.route(/\/api\/safety-guard\/config(?:\?|$)/, route => reply(route, {
    config: { enabled: true, categories: { git: true }, protectedPaths: { write: true, edit: true }, contextLines: { before: 3, after: 3 }, autoReview: { enabled: false, model: {} } },
    defaults: { enabled: true, categories: { git: true }, protectedPaths: { write: true, edit: true }, contextLines: { before: 3, after: 3 }, autoReview: { enabled: false, model: {} } },
    models: [],
    categories: ['git'],
  }));
  await page.route(/\/api\/workflow-policy(?:\?|$)/, route => reply(route, {
    exists: false,
    revision: null,
    filePath: '/tmp/workflow-policy.json',
    policy: { schemaVersion: 1, permissions: { write: false, shell: false, network: false }, shellAllowlist: [], networkAllowlist: [], verificationCommands: [] },
    suggestions: { shellAllowlist: [], networkAllowlist: [], verificationCommands: [] },
  }));
  await page.route(/\/api\/git-workflow\/config(?:\?|$)/, route => reply(route, {
    config: { version: 1 },
    defaults: { version: 1 },
    models: [],
  }));

  const writes = [];
  page.on('request', req => {
    if (req.method() !== 'GET' && /\/api\/(settings|safety-guard|workflow-policy|git-workflow|ui-layout|interface-preferences)/.test(req.url())) {
      writes.push(`${req.method()} ${new URL(req.url()).pathname}`);
    }
  });

  const initialPrefsLoaded = page.waitForResponse(
    res => res.url().includes('/api/interface-preferences') && res.request().method() === 'GET',
  );
  await page.goto(`${ownership.baseURL}/?tab=${ownership.tabs[0].id}`);
  await initialPrefsLoaded;
  await expect(page.locator('#modelSelect')).not.toBeEmpty();
  await navigateFocused(page, 'Settings');
  expect(writes).toEqual([]);

  // Seed a hidden control so Show all controls / Reset control visibility would visibly mutate if invoked
  await page.evaluate(() => localStorage.setItem('pi-webui-control-visibility-hidden-ids-v1', JSON.stringify(['workspace.save'])));

  // 1. Mutating actions must ONLY focus their card button with zero writes
  for (const label of ['Tool output expansion', 'Show all controls', 'Reset control visibility']) {
    const beforeToolOutput = await page.evaluate(() => localStorage.getItem('pi-webui-tool-output-expanded'));
    const beforeVis = await page.evaluate(() => localStorage.getItem('pi-webui-control-visibility-hidden-ids-v1'));
    await search(page).fill(label);
    await result(page, label).getByRole('button').click();
    await expect(card(page, label)).toBeFocused();
    expect(await page.evaluate(() => localStorage.getItem('pi-webui-tool-output-expanded'))).toBe(beforeToolOutput);
    expect(await page.evaluate(() => localStorage.getItem('pi-webui-control-visibility-hidden-ids-v1'))).toBe(beforeVis);
  }

  // 2. Read-first Setup dialogs open with zero writes and Escape restores focus to card button
  for (const [label, dialogSelector] of [
    ['Control visibility', '#controlVisibilitySetupDialog'],
    ['Runtime settings', '#nativeCommandDialog'],
    ['Guided Git Setup', '#nativeCommandDialog'],
    ['Workflow Permission Setup', '#nativeCommandDialog'],
    ['Safety Guard Setup', '#nativeCommandDialog'],
  ]) {
    await search(page).fill(label);
    await result(page, label).getByRole('button').click();
    await expect(page.locator(dialogSelector)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator(dialogSelector)).toBeHidden();
    await expect(card(page, label)).toBeFocused();
  }
  expect(writes).toEqual([]);

  // 3. Back/Forward never re-opens modals
  await page.goBack();
  await expect(page.locator('#nativeCommandDialog')).toBeHidden();
  await expect(page.locator('#controlVisibilitySetupDialog')).toBeHidden();

  // 4. Workflow Setup confirmation retirement: closing the native dialog while confirmation is pending blocks POST /api/workflow-policy
  let workflowPosts = 0;
  await page.route(/\/api\/workflow-policy(?:\?|$)/, async route => {
    if (route.request().method() === 'POST') {
      workflowPosts += 1;
      await reply(route, { filePath: '/tmp/workflow-policy.json' });
      return;
    }
    await reply(route, {
      exists: false,
      revision: null,
      filePath: '/tmp/workflow-policy.json',
      policy: { schemaVersion: 1, permissions: { write: false, shell: false, network: false }, shellAllowlist: [], networkAllowlist: [], verificationCommands: [] },
      suggestions: { shellAllowlist: [], networkAllowlist: [], verificationCommands: [] },
    });
  });
  await search(page).fill('Workflow Permission Setup');
  await result(page, 'Workflow Permission Setup').getByRole('button').click();
  await expect(page.locator('#nativeCommandDialog')).toBeVisible();
  await page.locator('#nativeCommandActions').getByRole('button', { name: 'Review and save', exact: true }).click();
  await expect(page.locator('#confirmationDialog')).toBeVisible();
  // Close the underlying native command dialog before confirming
  await page.locator('#nativeCommandDialog').evaluate(node => node.close());
  await page.locator('#confirmationConfirmButton').click();
  await page.waitForTimeout(150);
  expect(workflowPosts).toBe(0);
});

test('draft thread in Compact supports Runtime settings, Accounts, explicit Voice notice, and Connection empty states', async ({ page, ownership }) => {
  await seedCompact(page);
  await stubBaselineRoutes(page);
  let voiceRequests = 0;
  page.on('request', req => {
    if (req.url().includes('/api/conversation-voices')) voiceRequests += 1;
  });

  // Close live tabs via API so we enter a pure draft state
  const tabsRes = await page.request.get(`${ownership.baseURL}/api/tabs`);
  const tabsData = await tabsRes.json();
  const ids = (tabsData.data?.tabs || []).map(t => t.id);
  if (ids.length) {
    await page.request.post(`${ownership.baseURL}/api/tabs/close`, { data: { ids, allowEmpty: true } });
  }

  await page.goto(`${ownership.baseURL}/`);
  await expect(page.locator('#focusedWorkspace')).toBeVisible();
  await navigateFocused(page, 'Settings');

  // 1. Voice on draft shows explicit notice immediately and makes 0 voice API calls
  await category(page, 'Voice').click();
  const voiceNotice = page.locator('#conversationVoiceMenuPanel .composer-conversation-voice-notice');
  await expect(voiceNotice).toContainText('Open or start a session to load and switch Piper voices.');
  const voiceNoticeMetrics = await voiceNotice.evaluate(el => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    width: el.getBoundingClientRect().width,
  }));
  expect(voiceNoticeMetrics.scrollWidth).toBeLessThanOrEqual(voiceNoticeMetrics.clientWidth + 1);
  expect(voiceNoticeMetrics.width).toBeGreaterThan(240);
  expect(voiceRequests).toBe(0);
  await maybeShot(page, 'compact-draft-voice.png');

  // 2. Connection empty state explains Remote WebUI is unavailable and offers Manage in Features
  await category(page, 'Connection').click();
  await expect(settings(page).locator('.settings-connection-empty')).toBeVisible();
  const manageBtn = settings(page).getByRole('button', { name: 'Manage in Features', exact: true });
  await expect(manageBtn).toBeVisible();
  await maybeShot(page, 'compact-connection-empty.png');
  await manageBtn.click();
  await expect(category(page, 'Features')).toHaveAttribute('aria-current', 'page');

  // 3. Accounts login/logout are enabled on drafts
  await category(page, 'Accounts').click();
  await expect(card(page, 'Provider login')).toBeEnabled();
  await expect(card(page, 'Provider logout')).toBeEnabled();

  // 4. Runtime settings opens on draft, disables live-only fields, omits Model…, and saves cleanly without starting a thread
  await category(page, 'Models and resources').click();
  await expect(card(page, 'Runtime settings')).toBeEnabled();
  await expect(card(page, 'Model cycling')).toBeEnabled();
  await card(page, 'Runtime settings').click();
  const dialog = page.locator('#nativeCommandDialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Available once a session starts').first()).toBeVisible();
  await expect(dialog.locator('#nativeCommandActions').getByRole('button', { name: 'Model…', exact: true })).toHaveCount(0);
  await expect(dialog.locator('#nativeCommandActions').getByRole('button', { name: 'Theme…', exact: true })).toBeVisible();
  await maybeShot(page, 'compact-draft-runtime.png');

  // Change Double-escape action and Apply on draft
  const doubleEscape = dialog.locator('.native-settings-field', { hasText: 'Double-escape action' }).locator('select');
  await doubleEscape.selectOption('fork');
  await dialog.locator('#nativeCommandActions').getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(dialog).toBeHidden();
  const afterTabs = await (await page.request.get(`${ownership.baseURL}/api/tabs`)).json();
  expect((afterTabs.data?.tabs || []).length).toBe(0);

  // 5. Same-folder draft switch while Runtime settings Apply is in flight rejects/reports failure without touching a newer dialog
  let holdPost = false;
  let postStarted;
  let releaseHeldPost;
  const postStartedPromise = new Promise(resolve => { postStarted = resolve; });
  const heldPostPromise = new Promise(resolve => { releaseHeldPost = resolve; });
  await page.route(/\/api\/settings(?:\?|$)/, async route => {
    if (route.request().method() === 'POST' && holdPost) {
      holdPost = false;
      postStarted();
      await heldPostPromise;
      await route.fulfill({ status: 500, json: { ok: false, error: 'Simulated settings write failure' } });
      return;
    }
    await route.continue();
  });
  await card(page, 'Runtime settings').click();
  await expect(dialog).toBeVisible();
  await dialog.locator('.native-settings-field', { hasText: 'Double-escape action' }).locator('select').selectOption('tree');
  holdPost = true;
  await dialog.locator('#nativeCommandActions').getByRole('button', { name: 'Apply', exact: true }).click();
  await postStartedPromise;
  // Supersede with Theme dialog while POST /api/settings is in flight
  await dialog.evaluate(node => node.close());
  await page.keyboard.press('Control+k');
  await page.getByRole('searchbox', { name: 'Search all tools' }).fill('/theme');
  await page.locator('#shellToolsLauncher button.tools-launcher-action', { hasText: '/theme' }).click();
  await expect(dialog.locator('#nativeCommandTitle')).toHaveText('/theme');
  releaseHeldPost();
  await page.waitForTimeout(250);
  // Newer Theme dialog must stay intact with no error banner, while Events records the partial-Apply error
  await expect(dialog.locator('#nativeCommandTitle')).toHaveText('/theme');
  await expect(dialog.locator('#nativeCommandError')).toBeHidden();
  await expect(page.locator('#eventLog')).toContainText('Settings Apply failed after the active thread or dialog changed');
  await page.keyboard.press('Escape');

  // 6. Retired PUT /api/webui-output-mode failure also preserves the operation error in Events without touching a newer dialog
  let holdOutputModePut = false;
  let outputModePutStarted;
  let releaseHeldOutputModePut;
  const outputModePutStartedPromise = new Promise(resolve => { outputModePutStarted = resolve; });
  const heldOutputModePromise = new Promise(resolve => { releaseHeldOutputModePut = resolve; });
  await page.route(/\/api\/webui-output-mode(?:\?|$)/, async route => {
    if (route.request().method() === 'PUT' && holdOutputModePut) {
      holdOutputModePut = false;
      outputModePutStarted();
      await heldOutputModePromise;
      await route.fulfill({ status: 500, json: { ok: false, error: 'Simulated output-mode PUT failure' } });
      return;
    }
    await route.continue();
  });
  await card(page, 'Runtime settings').click();
  await expect(dialog).toBeVisible();
  await dialog.locator('.native-settings-field', { hasText: 'Output processing' }).locator('select').selectOption('compact-v1');
  holdOutputModePut = true;
  await dialog.locator('#nativeCommandActions').getByRole('button', { name: 'Apply', exact: true }).click();
  await outputModePutStartedPromise;
  // Supersede with Theme dialog while PUT /api/webui-output-mode is in flight
  await dialog.evaluate(node => node.close());
  await page.keyboard.press('Control+k');
  await page.getByRole('searchbox', { name: 'Search all tools' }).fill('/theme');
  await page.locator('#shellToolsLauncher button.tools-launcher-action', { hasText: '/theme' }).click();
  await expect(dialog.locator('#nativeCommandTitle')).toHaveText('/theme');
  releaseHeldOutputModePut();
  await page.waitForTimeout(250);
  await expect(dialog.locator('#nativeCommandTitle')).toHaveText('/theme');
  await expect(dialog.locator('#nativeCommandError')).toBeHidden();
  await expect(page.locator('#eventLog')).toContainText('Simulated output-mode PUT failure');
  await page.keyboard.press('Escape');
});

test('Agent models & Sampling nested borrow round-trip, visible Event display mode, delayed GET guard, single-owner Thinking, CSS & Axe audit', async ({ page, ownership }) => {
  await seedCompact(page);
  await stubBaselineRoutes(page);
  await page.route(/\/api\/subagents\/config(?:\?|$)/, route => reply(route, {
    scope: 'user',
    revision: 1,
    inherited: false,
    roleMetadata: [{ id: 'worker', title: 'Worker', description: 'General tasks' }],
    models: [{ provider: 'fake', id: 'fake-model', name: 'Fake Model' }],
    modelThinkingLevels: { 'fake/fake-model': ['off', 'high'] },
    roles: { worker: [{ id: 'base', model: '', thinkingLevel: '' }] },
  }));

  let holdSettingsGetMode = null;
  let releaseHeldGet;
  let heldGetPromise;
  await page.route(/\/api\/settings(?:\?|$)/, async route => {
    if (route.request().method() === 'GET' && holdSettingsGetMode) {
      const mode = holdSettingsGetMode;
      holdSettingsGetMode = null;
      await heldGetPromise;
      if (mode === 'error') {
        await route.fulfill({ status: 500, json: { ok: false, error: 'Delayed settings load failed' } });
        return;
      }
    }
    await route.continue();
  });

  await page.goto(`${ownership.baseURL}/?tab=${ownership.tabs[0].id}`);
  await expect(page.locator('#focusedWorkspace')).toBeVisible();
  await expect(page.locator('#modelSelect')).not.toBeEmpty();
  await navigateFocused(page, 'Settings');

  // 1. Agent models borrowed into Models & resources, searchable, and round-trips to Activity -> Agents and back to Classic
  await search(page).fill('agent models');
  await result(page, 'Agent models').getByRole('button').click();
  await expect(category(page, 'Models and resources')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#subagentLaunchSlots')).toBeVisible();
  await expect(page.locator('#subagentLaunchSlots')).toHaveAttribute('open', '');
  await maybeShot(page, 'compact-resources-agent-models.png');

  // 2. Single-owner Thinking output: hide thinking in WebUI defaults, then Apply density in Runtime settings -> thinking stays hidden!
  const thinkingToggle = page.locator('#thinkingVisibilityToggle');
  await expect(thinkingToggle).toBeChecked();
  await thinkingToggle.uncheck();
  await expect(thinkingToggle).not.toBeChecked();
  await card(page, 'Runtime settings').click();
  const dialog = page.locator('#nativeCommandDialog');
  await expect(dialog).toBeVisible();
  // Browser workflow no longer owns Show thinking output; Hide thinking block is under Native TUI advanced
  await expect(dialog.locator('.native-settings-field', { hasText: 'Show thinking output' })).toHaveCount(0);
  const densitySelect = dialog.locator('.native-settings-field', { hasText: 'Interface density' }).locator('select');
  await expect(densitySelect.locator('option[value="compact"]')).toHaveText('Dense');
  await densitySelect.selectOption('compact');
  await dialog.locator('#nativeCommandActions').getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(thinkingToggle).not.toBeChecked();

  // 3. Delayed /api/settings GET (both success and failure) cannot overwrite a newer dialog (Theme selector)
  for (const mode of ['success', 'error']) {
    heldGetPromise = new Promise(resolve => { releaseHeldGet = resolve; });
    holdSettingsGetMode = mode;
    await card(page, 'Runtime settings').click();
    await expect(dialog).toBeVisible();
    await dialog.locator('#nativeCommandActions').getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toBeHidden();
    await page.keyboard.press('Control+k');
    await page.getByRole('searchbox', { name: 'Search all tools' }).fill('/theme');
    await page.locator('#shellToolsLauncher button.tools-launcher-action', { hasText: '/theme' }).click();
    await expect(dialog.locator('#nativeCommandTitle')).toHaveText('/theme');
    releaseHeldGet();
    await page.waitForTimeout(250);
    await expect(dialog.locator('#nativeCommandTitle')).toHaveText('/theme');
    await expect(dialog.locator('#nativeCommandError')).toBeHidden();
    await page.keyboard.press('Escape');
  }

  // 4. CSS specificity & button-sizing hygiene in Compact Settings (Apply buttons, Theme mode pills, Clear button, search results)
  await category(page, 'Models and resources').click();
  const applyBox = await page.locator('#setModelButton').boundingBox();
  const rowBox = await page.locator('#modelSelect').locator('..').boundingBox();
  expect(applyBox.width).toBeLessThan(rowBox.width * 0.5);
  await category(page, 'Appearance').click();
  const themeModeButtons = page.locator('#themeSchemeToggle button');
  const toggleGroupBox = await page.locator('#themeSchemeToggle').boundingBox();
  const lightBox = await themeModeButtons.nth(0).boundingBox();
  expect(lightBox.width).toBeLessThan(toggleGroupBox.width * 0.5);

  // 5. Axe WCAG 2.1 AA across all Settings categories
  for (const cat of ['Appearance', 'Models and resources', 'Features', 'Accounts', 'Voice', 'Connection', 'System', 'Help']) {
    await category(page, cat).click();
    const audit = await new AxeBuilder({ page }).include('.settings-workspace').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(audit.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(n => n.target) })), `Axe violations in ${cat}`).toEqual([]);
  }

  // 6. Storage rollback on Storage.setItem throw + cross-tab StorageEvent sync
  await category(page, 'Appearance').click();
  await page.evaluate(() => {
    const orig = Storage.prototype.setItem;
    window.__restoreSetItem = () => { Storage.prototype.setItem = orig; };
    Storage.prototype.setItem = () => { throw new Error('QuotaExceededError'); };
  });
  await page.locator('#focusedNavigationSelect').selectOption('top');
  await expect(page.locator('#focusedNavigationSelect')).toHaveValue('left');
  await expect(page.locator('#focusedWorkspace')).toHaveAttribute('data-navigation', 'left');
  await page.evaluate(() => window.__restoreSetItem());
  // Cross-tab storage sync with real origin URL updates navigation select and workspace
  await page.evaluate(() => {
    localStorage.setItem('pi-webui-shell-preferences-v1', JSON.stringify({ v: 1, desktopLayout: 'focused', navigation: 'top' }));
    window.dispatchEvent(new StorageEvent('storage', {
      key: 'pi-webui-shell-preferences-v1',
      newValue: JSON.stringify({ v: 1, desktopLayout: 'focused', navigation: 'top' }),
      url: window.location.href,
    }));
  });
  await expect(page.locator('#focusedNavigationSelect')).toHaveValue('top');
  await expect(page.locator('#focusedWorkspace')).toHaveAttribute('data-navigation', 'top');
  await page.locator('#focusedNavigationSelect').selectOption('left');

  // 7. Activity -> Events visible Event display mode selector works even with 0 events, and Agent models restores to Activity -> Agents
  await page.getByRole('button', { name: 'Back to conversation', exact: true }).click();
  await navigateFocused(page, 'Activity');
  const inspectorPicker = page.locator('#focusedWorkspace select[aria-label="Activity section"]');
  await inspectorPicker.selectOption('subagents');
  await expect(page.locator('#subagentLaunchSlots')).toBeVisible();
  await inspectorPicker.selectOption('events');
  const eventMode = page.locator('#eventDisplayModeSelect');
  await expect(eventMode).toBeVisible();
  await maybeShot(page, 'compact-activity-events-view-select.png');
  await eventMode.selectOption('compact');
  await expect(page.locator('#eventLog')).toHaveAttribute('data-display-mode', 'compact');
  await eventMode.selectOption('detailed');
  await expect(page.locator('#eventLog')).toHaveAttribute('data-display-mode', 'detailed');
});
