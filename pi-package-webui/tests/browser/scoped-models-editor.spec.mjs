import { expect } from '@playwright/test';
import { test } from './session-fixture.mjs';

test.use({ video: 'off', serviceWorkers: 'block', viewport: { width: 1440, height: 900 } });

const footerModel = page => page.locator('#statusBar .footer-model.footer-meta-action, #statusBar .footer-tui-model').first();
const dialog = page => page.locator('#nativeCommandDialog');

function scopeData(overrides = {}) {
  return {
    models: [], patterns: [], source: 'none', scopeState: 'unconfigured',
    globalPatterns: null, projectPatterns: null, projectAvailable: true,
    revision: 'rev-1', editable: true, ...overrides,
  };
}

const CONFLICT = { status: 409, json: { ok: false, code: 'CONFLICT', error: 'The saved model scope changed since it was loaded. Reload and try again.' } };

/**
 * Routes GET/PUT /api/scoped-models and POST /api/scoped-models/resolve through
 * `state`, recording PUT bodies on the returned array and resolve calls on
 * `state.resolves`. `state.putResponse` overrides a PUT reply; `state.holdPut`
 * (a promise) delays it; `state.resolveModels(patterns)` answers resolves.
 */
async function routeScope(page, state) {
  const puts = [];
  state.resolves = [];
  state.gets = [];
  await page.route(apiPath('/api/scoped-models/resolve'), async route => {
    const request = route.request();
    const body = request.postDataJSON();
    state.resolves.push({ query: new URL(request.url()).search, patterns: body.patterns });
    if (state.resolveError) return route.fulfill({ status: 500, json: { ok: false, error: 'Resolver offline' } });
    if (state.holdResolve) await state.holdResolve;
    return route.fulfill({ json: { ok: true, data: { models: state.resolveModels ? state.resolveModels(body.patterns) : [] } } });
  });
  await page.route(apiPath('/api/scoped-models'), async route => {
    const request = route.request();
    if (request.method() === 'PUT') {
      const body = request.postDataJSON();
      puts.push(body);
      if (state.holdPut) await state.holdPut;
      if (state.conflict) return route.fulfill(CONFLICT);
      if (state.putResponse) return route.fulfill(state.putResponse);
      const key = body.target === 'project' ? 'projectPatterns' : 'globalPatterns';
      state.data = { ...state.data, [key]: body.patterns, revision: `rev-${puts.length + 1}` };
      return route.fulfill({ json: { ok: true, data: { ...state.data, ...(state.refreshError ? { models: [], scopeState: 'unknown', refreshError: state.refreshError } : {}) } } });
    }
    state.gets.push(new URL(request.url()).search);
    if (state.fail) return route.fulfill({ status: 500, json: { ok: false, error: 'Fixture scope failure' } });
    return route.fulfill({ json: { ok: true, data: state.data } });
  });
  return puts;
}

function apiPath(pathname) {
  return url => url.pathname === pathname;
}

function deferred() {
  let release;
  const promise = new Promise(resolve => { release = resolve; });
  return { promise, release };
}

async function ready(page, ownership) {
  await page.addInitScript(() => localStorage.setItem('pi-webui-shell-preferences-v1', JSON.stringify({ v: 1, desktopLayout: 'classic' })));
  await page.goto(ownership.baseURL);
  await expect(page.locator('#modelSelect')).not.toBeEmpty();
  await expect(footerModel(page)).toBeVisible();
}

async function openEditor(page) {
  await page.locator('#promptInput').fill('/scoped-models');
  await page.locator('#sendButton').click();
  await expect(page.locator('#nativeCommandTitle')).toHaveText('Scoped models');
  await expect(dialog(page).locator('.scoped-models-editor')).toBeVisible();
}

test('unscoped footer opens the searchable catalog directly with a configure action', async ({ page, ownership }) => {
  await routeScope(page, { data: scopeData() });
  await ready(page, ownership);
  await page.locator('#promptInput').fill('Keep my draft');
  await footerModel(page).click();
  await expect(page.locator('#nativeCommandTitle')).toHaveText('Choose model');
  await expect(page.locator('#statusBar .footer-model-picker')).toHaveCount(0);
  await expect(dialog(page).locator('.native-model-provider')).not.toHaveCount(0);
  await page.locator('#nativeCommandSearch').fill('alt');
  await expect(dialog(page).locator('.native-selector-item')).toHaveCount(1);
  await expect(dialog(page).getByRole('button', { name: 'Scoped models…' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#promptInput')).toHaveValue('Keep my draft');
});

test('unmatched and failed scopes stay distinct and recover', async ({ page, ownership }) => {
  const state = { data: scopeData({ patterns: ['gone/*'], source: 'global', scopeState: 'unmatched', globalPatterns: ['gone/*'] }), fail: true };
  await routeScope(page, state);
  await ready(page, ownership);
  await footerModel(page).click();
  const picker = page.locator('#statusBar .footer-model-picker');
  await expect(picker).toHaveAttribute('data-scope-state', 'error');
  await expect(picker).toContainText('Could not load scoped models.');
  state.fail = false;
  await picker.getByRole('button', { name: 'Retry' }).click();
  await expect(picker).toHaveAttribute('data-scope-state', 'unmatched');
  await expect(picker).toContainText('gone/*');
  await expect(picker.getByRole('button', { name: 'Edit scoped models…' })).toBeVisible();
  await picker.getByRole('button', { name: 'Browse all models' }).click();
  await expect(page.locator('#nativeCommandTitle')).toHaveText('Choose model');
});

test('matched picker keeps its order and offers the editor without becoming an option', async ({ page, ownership }) => {
  const models = [{ provider: 'fake', id: 'fake-model-alt', name: 'Alt' }, { provider: 'fake', id: 'fake-model', name: 'Fake' }];
  await routeScope(page, { data: scopeData({ models, patterns: models.map(m => `${m.provider}/${m.id}`), source: 'project', scopeState: 'matched', projectPatterns: models.map(m => `${m.provider}/${m.id}`) }) });
  await ready(page, ownership);
  await footerModel(page).click();
  const picker = page.getByRole('listbox', { name: 'Scoped models', exact: true });
  await expect(picker.locator('[data-footer-model-key]')).toHaveCount(2);
  await expect(picker.getByRole('button', { name: 'Edit scoped models…' })).toBeVisible();
  await picker.getByRole('button', { name: 'Edit scoped models…' }).click();
  await expect(page.locator('#nativeCommandTitle')).toHaveText('Scoped models');
});

test('editor saves an ordered explicit list with Ctrl+S and closing without saving changes nothing', async ({ page, ownership }) => {
  const state = { data: scopeData() };
  const puts = await routeScope(page, state);
  await ready(page, ownership);
  await openEditor(page);
  const editor = dialog(page).locator('.scoped-models-editor');
  await expect(editor.getByRole('radio', { name: /^Project/ })).toBeChecked();
  await editor.locator('input[data-scoped-key="fake/fake-model"]').check();
  await page.locator('#nativeCommandSearch').fill('alt');
  await editor.locator('input[data-scoped-key="fake/fake-model-alt"]').check();
  await page.locator('#nativeCommandSearch').fill('');
  await editor.getByRole('button', { name: 'Move fake/fake-model-alt up' }).click();
  await expect(editor.getByRole('button', { name: 'Move fake/fake-model-alt up' })).toBeDisabled();
  // The disabled button cannot keep focus; its enabled neighbour takes it inside the dialog.
  await expect(editor.getByRole('button', { name: 'Move fake/fake-model-alt down' })).toBeFocused();

  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await page.locator('#confirmationDialog').getByRole('button', { name: 'Discard changes' }).click();
  await expect(dialog(page)).toBeHidden();
  expect(puts).toEqual([]);

  await openEditor(page);
  await editor.locator('input[data-scoped-key="fake/fake-model"]').check();
  await editor.locator('input[data-scoped-key="fake/fake-model-alt"]').check();
  await editor.getByRole('button', { name: 'Move fake/fake-model-alt up' }).click();
  await expect(editor.getByRole('button', { name: 'Move fake/fake-model-alt down' })).toBeFocused();
  await page.keyboard.press('Control+s');
  await expect(dialog(page)).toBeHidden();
  expect(puts).toEqual([{ target: 'project', patterns: ['fake/fake-model-alt', 'fake/fake-model'], revision: 'rev-1' }]);
});

test('project Use all and Inherit Global are distinct, and clear selection never saves', async ({ page, ownership }) => {
  const state = { data: scopeData({ source: 'project', scopeState: 'matched', projectPatterns: ['fake/fake-model'], globalPatterns: ['fake/fake-model-alt'], models: [{ provider: 'fake', id: 'fake-model' }], patterns: ['fake/fake-model'] }) };
  const puts = await routeScope(page, state);
  await ready(page, ownership);
  await openEditor(page);
  await dialog(page).getByRole('button', { name: 'Clear selection' }).click();
  await dialog(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#nativeCommandError')).toContainText('Inherit Global');
  expect(puts).toEqual([]);
  await dialog(page).getByRole('button', { name: 'Use all models' }).click();
  await expect(dialog(page)).toBeHidden();
  expect(puts.at(-1)).toEqual({ target: 'project', patterns: [], revision: 'rev-1' });
  await openEditor(page);
  await dialog(page).getByRole('button', { name: 'Inherit Global' }).click();
  await expect(dialog(page)).toBeHidden();
  expect(puts.at(-1)).toMatchObject({ target: 'project', patterns: null });
});

test('pattern layers are preserved and conversion asks first; conflicts keep edits', async ({ page, ownership }) => {
  const resolved = [{ provider: 'fake', id: 'fake-model' }, { provider: 'fake', id: 'fake-model-alt' }];
  const state = { data: scopeData({ source: 'global', scopeState: 'matched', globalPatterns: ['fake/*'], patterns: ['fake/*'], models: resolved }), resolveModels: () => resolved };
  const puts = await routeScope(page, state);
  await ready(page, ownership);
  await openEditor(page);
  await expect(dialog(page).locator('.scoped-models-patterns')).toHaveValue('fake/*');
  await dialog(page).getByRole('button', { name: 'Use checklist' }).click();
  await dialog(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#confirmationDialog')).toContainText('Replace patterns with explicit models?');
  await page.locator('#confirmationDialog').getByRole('button', { name: 'Cancel' }).click();
  expect(puts).toEqual([]);
  state.conflict = true;
  await dialog(page).getByRole('button', { name: 'Save', exact: true }).click();
  await page.locator('#confirmationDialog').getByRole('button', { name: 'Save explicit list' }).click();
  await expect(page.locator('#nativeCommandError')).toContainText('The saved model scope changed since it was loaded.');
  await expect(page.locator('#nativeCommandError')).toContainText('Refresh');
  await expect(dialog(page)).toBeVisible();
  expect(puts.at(-1)).toEqual({ target: 'global', patterns: ['fake/fake-model', 'fake/fake-model-alt'], revision: 'rev-1' });
});

test('checklist conversion resolves the current text for an inactive layer and keeps unavailable IDs', async ({ page, ownership }) => {
  const state = {
    data: scopeData({ source: 'global', scopeState: 'matched', globalPatterns: ['fake/fake-model'], projectPatterns: ['fake/*:high'], patterns: ['fake/fake-model'], models: [{ provider: 'fake', id: 'fake-model' }] }),
    resolveModels: patterns => patterns.includes('fake/*-alt') ? [{ provider: 'fake', id: 'fake-model-alt' }] : [],
  };
  const puts = await routeScope(page, state);
  await ready(page, ownership);
  await openEditor(page);
  const editor = dialog(page).locator('.scoped-models-editor');
  await expect(editor.getByRole('radio', { name: /^Global/ })).toBeChecked();
  await editor.getByRole('radio', { name: /^Project/ }).check();
  const patterns = editor.locator('.scoped-models-patterns');
  await expect(patterns).toHaveValue('fake/*:high');
  await patterns.fill('retired/model-x\nfake/*-alt');
  await editor.getByRole('button', { name: 'Use checklist' }).click();
  await expect(editor).toHaveAttribute('data-mode', 'visual');
  expect(state.resolves).toEqual([{ query: state.gets.at(-1), patterns: ['retired/model-x', 'fake/*-alt'] }]);
  await expect(editor.locator('.scoped-models-order-row')).toHaveText([/retired\/model-x.*unavailable/, /fake\/fake-model-alt/]);

  // Back to text and saving still asks, because the saved wildcard and effort are gone.
  await editor.getByRole('button', { name: 'Edit as patterns' }).click();
  await expect(patterns).toHaveValue('retired/model-x\nfake/fake-model-alt');
  await page.keyboard.press('Control+s');
  await expect(page.locator('#confirmationDialog')).toContainText('fake/*:high');
  // A second Ctrl+S while the confirmation is open never stacks another request.
  await page.keyboard.press('Control+s');
  await page.locator('#confirmationDialog').getByRole('button', { name: 'Save explicit list' }).click();
  await expect(dialog(page)).toBeHidden();
  expect(puts).toEqual([{ target: 'project', patterns: ['retired/model-x', 'fake/fake-model-alt'], revision: 'rev-1' }]);
});

test('a failed initial lookup still protects a fuzzy ID when the resolver recovers', async ({ page, ownership }) => {
  const prefix = 'fake/fake-model-a';
  const state = {
    data: scopeData({ source: 'global', globalPatterns: [prefix], patterns: [prefix] }),
    resolveError: true,
    resolveModels: () => [{ provider: 'fake', id: 'fake-model-alt', scopePattern: prefix }],
  };
  const puts = await routeScope(page, state);
  await ready(page, ownership);
  await openEditor(page);
  await expect(dialog(page)).toContainText('Resolver offline');
  state.resolveError = false;
  await dialog(page).getByRole('button', { name: 'Use checklist' }).click();
  await expect(dialog(page).locator('.scoped-models-order-row')).toContainText('fake/fake-model-alt');
  await page.keyboard.press('Control+s');
  await expect(page.locator('#confirmationDialog')).toContainText(prefix);
  expect(puts).toHaveLength(0);
  await page.locator('#confirmationDialog').getByRole('button', { name: 'Save explicit list' }).click();
  await expect(dialog(page)).toBeHidden();
  expect(puts[0].patterns).toEqual(['fake/fake-model-alt']);
});

test('a pending save blocks edits, closing and repeated saves', async ({ page, ownership }) => {
  const hold = deferred();
  const state = { data: scopeData(), holdPut: hold.promise };
  const puts = await routeScope(page, state);
  await ready(page, ownership);
  await openEditor(page);
  const editor = dialog(page).locator('.scoped-models-editor');
  await editor.locator('input[data-scoped-key="fake/fake-model"]').check();
  await dialog(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog(page).getByRole('button', { name: 'Saving…' })).toBeDisabled();
  await expect(dialog(page).getByRole('button', { name: 'Cancel' })).toBeDisabled();
  await expect(editor).toHaveAttribute('aria-busy', 'true');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+s');
  await editor.locator('input[data-scoped-key="fake/fake-model-alt"]').dispatchEvent('click');
  await expect(editor).toHaveAttribute('aria-busy', 'true');
  await expect(dialog(page).locator('#nativeCommandSearch')).toBeDisabled();
  await expect(dialog(page)).toBeVisible();
  await expect(editor.locator('.scoped-models-order-row')).toHaveCount(1);
  expect(puts).toHaveLength(1);
  hold.release();
  await expect(dialog(page)).toBeHidden();
  expect(puts).toEqual([{ target: 'project', patterns: ['fake/fake-model'], revision: 'rev-1' }]);
});

test('a committed save with a failed refresh and settings-file errors are reported as they are', async ({ page, ownership }) => {
  const state = { data: scopeData(), putResponse: { status: 409, json: { ok: false, code: 'MALFORMED', error: 'The project Pi settings file is not a valid JSON object. Fix it before saving from Web UI.' } } };
  const puts = await routeScope(page, state);
  await ready(page, ownership);
  await openEditor(page);
  const editor = dialog(page).locator('.scoped-models-editor');
  await editor.locator('input[data-scoped-key="fake/fake-model"]').check();
  await dialog(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#nativeCommandError')).toHaveText('Could not save scoped models: The project Pi settings file is not a valid JSON object. Fix it before saving from Web UI.');
  await expect(dialog(page)).toBeVisible();

  state.putResponse = null;
  state.refreshError = 'Saved, but the model list could not be refreshed: catalog offline';
  await dialog(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog(page)).toBeHidden();
  expect(puts).toHaveLength(2);
  state.data = { ...state.data, scopeState: 'matched', source: 'project', models: [{ provider: 'fake', id: 'fake-model' }], patterns: ['fake/fake-model'] };
  await footerModel(page).click();
  const picker = page.locator('#statusBar .footer-model-picker');
  await expect(picker).toHaveAttribute('data-scope-state', 'error');
  await expect(picker).toContainText('catalog offline');
  await picker.getByRole('button', { name: 'Retry' }).click();
  await expect(picker).toHaveAttribute('data-scope-state', 'matched');
});

test('a failed live catalog shows Retry even without a scope, and never offers another thread\'s catalog', async ({ page, ownership }) => {
  const state = { data: scopeData() };
  await routeScope(page, state);
  await ready(page, ownership);
  let failModels = true;
  await page.route(apiPath('/api/models'), route => failModels
    ? route.fulfill({ status: 500, json: { ok: false, error: 'Fixture catalog failure' } })
    : route.fallback());
  await page.locator(`#tabBar [data-tab-id="${ownership.tabs[1].id}"] .terminal-tab-button`).click();
  await footerModel(page).click();
  const picker = page.locator('#statusBar .footer-model-picker');
  await expect(picker).toHaveAttribute('data-scope-state', 'error');
  await expect(picker).toContainText('Could not load models.');
  await expect(picker).toContainText('Fixture catalog failure');
  await expect(picker.getByRole('button', { name: 'Browse all models' })).toHaveCount(0);
  failModels = false;
  await page.route(apiPath('/api/models'), route => route.fulfill({
    json: { success: true, rpcRunning: false, error: 'Fixture Pi stopped', data: { models: [] } },
  }), { times: 1 });
  await picker.getByRole('button', { name: 'Retry' }).click();
  await expect(picker).toContainText('Fixture Pi stopped');
  await expect(page.locator('#modelSelect option').filter({ hasText: 'fake-model-alt' })).toHaveCount(0);
  await picker.getByRole('button', { name: 'Retry' }).click();
  await expect(picker).toHaveAttribute('data-scope-state', 'unconfigured');
});

test('stopped Pi clears a previously matched shortlist until Retry succeeds', async ({ page, ownership }) => {
  const models = [{ provider: 'fake', id: 'fake-model-alt' }];
  const patterns = ['fake/fake-model-alt'];
  await routeScope(page, { data: scopeData({ models, patterns, source: 'project', scopeState: 'matched', projectPatterns: patterns }) });
  await ready(page, ownership);
  await footerModel(page).click();
  const picker = page.locator('#statusBar .footer-model-picker');
  await expect(picker.locator('[data-footer-model-key]')).toHaveCount(1);
  let stopped = true;
  let stoppedMessage = 'Fixture Pi stopped';
  await page.route(apiPath('/api/models'), route => stopped
    ? route.fulfill({ json: { success: true, rpcRunning: false, error: stoppedMessage, data: { models: [] } } })
    : route.fallback());
  await page.route(apiPath('/api/scoped-models'), route => stopped
    ? route.fulfill({ status: 503, json: { ok: false, error: 'RPC unavailable' } })
    : route.fallback());
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(picker).toContainText('Fixture Pi stopped');
  await expect(picker.locator('[data-footer-model-key]')).toHaveCount(0);
  stoppedMessage = 'Fixture Pi still stopped';
  await picker.getByRole('button', { name: 'Retry' }).click();
  await expect(picker).toContainText(stoppedMessage);
  stopped = false;
  await picker.getByRole('button', { name: 'Retry' }).click();
  await expect(picker.locator('[data-footer-model-key]')).toHaveCount(1);
});

test('no project and --models overrides are explained; touch targets stay usable', async ({ page, ownership }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await routeScope(page, { data: scopeData({ source: 'cli', scopeState: 'matched', projectAvailable: false, models: [{ provider: 'fake', id: 'fake-model' }], patterns: ['fake/fake-model'] }) });
  await ready(page, ownership);
  await openEditor(page);
  const editor = dialog(page).locator('.scoped-models-editor');
  await expect(editor.getByRole('radio', { name: /^Project/ })).toBeDisabled();
  await expect(editor.getByRole('radio', { name: /^Global/ })).toBeChecked();
  await expect(editor).toContainText('--models');
  const box = await editor.locator('.scoped-models-model').first().boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(43);
});
