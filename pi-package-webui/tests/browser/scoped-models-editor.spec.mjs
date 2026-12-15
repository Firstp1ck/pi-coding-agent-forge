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

/** Routes GET/PUT /api/scoped-models through `state`, recording PUT bodies. */
async function routeScope(page, state) {
  const puts = [];
  await page.route('**/api/scoped-models*', async route => {
    const request = route.request();
    if (request.method() === 'PUT') {
      const body = request.postDataJSON();
      puts.push(body);
      if (state.conflict) return route.fulfill({ status: 409, json: { ok: false, error: 'revision mismatch' } });
      const key = body.target === 'project' ? 'projectPatterns' : 'globalPatterns';
      state.data = { ...state.data, [key]: body.patterns, revision: `rev-${puts.length + 1}` };
      return route.fulfill({ json: { ok: true, data: state.data } });
    }
    if (state.fail) return route.fulfill({ status: 500, json: { ok: false, error: 'Fixture scope failure' } });
    return route.fulfill({ json: { ok: true, data: state.data } });
  });
  return puts;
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
  await editor.locator('[data-scoped-key="fake/fake-model"]').check();
  await page.locator('#nativeCommandSearch').fill('alt');
  await editor.locator('[data-scoped-key="fake/fake-model-alt"]').check();
  await page.locator('#nativeCommandSearch').fill('');
  await editor.getByRole('button', { name: 'Move fake/fake-model-alt up' }).click();
  await expect(editor.getByRole('button', { name: 'Move fake/fake-model-alt up' })).toBeDisabled();

  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await page.locator('#confirmationDialog').getByRole('button', { name: 'Discard changes' }).click();
  await expect(dialog(page)).toBeHidden();
  expect(puts).toEqual([]);

  await openEditor(page);
  await editor.locator('[data-scoped-key="fake/fake-model-alt"]').check();
  await editor.locator('[data-scoped-key="fake/fake-model"]').check();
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
  const state = { data: scopeData({ source: 'global', scopeState: 'matched', globalPatterns: ['fake/*'], patterns: ['fake/*'], models: [{ provider: 'fake', id: 'fake-model' }, { provider: 'fake', id: 'fake-model-alt' }] }) };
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
  await expect(page.locator('#nativeCommandError')).toContainText('changed elsewhere');
  await expect(dialog(page)).toBeVisible();
  expect(puts.at(-1)).toEqual({ target: 'global', patterns: ['fake/fake-model', 'fake/fake-model-alt'], revision: 'rev-1' });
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
