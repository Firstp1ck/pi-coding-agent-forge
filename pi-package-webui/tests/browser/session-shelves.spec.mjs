import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test.use({
  video: 'off',
  serviceWorkers: 'block',
  reducedMotion: 'reduce',
  viewport: { width: 1100, height: 760 },
  // Hosts without the system Chromium use the Playwright-managed browser.
  launchOptions: { executablePath: existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : process.env.PI_WEBUI_TEST_CHROMIUM || undefined },
});
test.describe.configure({ retries: 0 });

const sources = new Map(await Promise.all([
  'session-shelves.mjs', 'session-shelves.css', 'styles.css', 'focused-shell-adapter.css',
].map(async (name) => [`/${name}`, await readFile(new URL(`../../public/${name}`, import.meta.url), 'utf8')])));

const fixture = `<!doctype html><html lang="en" data-desktop-shell="focused"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Session shelves component fixture</title>
<link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/focused-shell-adapter.css">
<link rel="stylesheet" href="/session-shelves.css">
<style>
body { background: var(--bg); color: var(--text); }
#focusedWorkspace { display: grid; grid-template-columns: var(--fixture-sidebar-width, 280px) minmax(0, 1fr); height: 100dvh; }
.fixture-sidebar { min-height: 0; min-width: 0; padding: 10px; border-right: 1px solid var(--border); background: var(--panel); }
.fixture-sidebar .terminal-tabs-shell { padding: 0; background: transparent; border: 0; box-shadow: none; }
.fixture-sidebar .terminal-tabs { padding: 0; gap: 0; }
.fixture-conversation { padding: 32px; min-width: 0; }
.fixture-conversation h1 { font-size: 20px; }
.fixture-conversation p { color: var(--muted); font-size: 14px; }
#outside { margin-top: 16px; }
html.light {
  color-scheme: light; --bg: #eff1f5; --text: #4c4f69; --muted: #5c5f77;
  --panel: #e6e9ef; --panel-2: #dce0e8; --border: #9ca0b0; --accent: #8839ef;
  --ctp-text: #4c4f69; --ctp-subtext: #5c5f77; --ctp-subtext-rgb: 92,95,119;
  --ctp-crust: #dce0e8; --ctp-crust-rgb: 220,224,232; --ctp-base-rgb: 239,241,245;
  --ctp-mantle-rgb: 230,233,239; --ctp-surface-rgb: 204,208,218;
  --ctp-teal: #179299; --ctp-green: #40a02b; --ctp-blue: #1e66f5;
  --ctp-mauve: #8839ef; --ctp-red: #d20f39; --ctp-yellow: #df8e1d; --ctp-peach: #fe640b;
}
</style></head><body>
<main id="focusedWorkspace" data-navigation="left">
<aside class="fixture-sidebar" aria-label="Sessions"><div class="terminal-tabs-shell">
<button type="button" id="newSession">New session</button><div class="terminal-tabs" id="tabBar"></div>
</div></aside>
<section class="fixture-conversation"><h1>Session shelves</h1>
<p>Canonical Pi session rows supplied by the parent.</p><button type="button" id="outside">Conversation action</button></section>
</main><div id="reclaimed"></div>
<script type="module">
import { createSessionShelves } from '/session-shelves.mjs';
window.createSessionShelves = createSessionShelves;
window.toggles = []; window.actions = []; window.autoApply = true;
window.expansion = { working: true, settled: false };
window.shelves = createSessionShelves({ document, onToggle(section, nextExpanded) {
  toggles.push([section, nextExpanded]);
  if (autoApply) { expansion[section] = nextExpanded; shelves.update({ expanded: expansion }); }
} });
window.detachedAtConstruction = !shelves.element.isConnected;
document.getElementById('tabBar').append(shelves.element);

window.makeRow = (id, title, state = 'idle', groupItem = false, settled = false) => {
  const row = document.createElement('div');
  row.className = (groupItem ? 'terminal-tab-group-item' : 'terminal-tab') + ' activity-' + state;
  row.dataset.tabId = id;
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'terminal-tab-button' + (groupItem ? ' terminal-tab-group-item-button' : '');
  button.setAttribute('role', 'tab'); button.setAttribute('aria-selected', String(id === 'top-0'));
  button.setAttribute('aria-label', title); button.title = title;
  const titleRow = document.createElement('span'); titleRow.className = 'terminal-tab-title-row';
  const indicator = document.createElement('span'); indicator.className = 'terminal-tab-activity-indicator'; indicator.setAttribute('aria-hidden', 'true');
  const label = document.createElement('span'); label.className = 'terminal-tab-title'; label.textContent = title;
  titleRow.append(indicator, label);
  const meta = document.createElement('span'); meta.className = 'terminal-tab-meta';
  meta.textContent = '/workspace/npm-packages · ' + state; button.append(titleRow, meta);
  button.addEventListener('click', () => actions.push(['select', id]));
  const actionHost = document.createElement('div'); actionHost.className = 'terminal-tab-actions';
  // Compact rows carry one inline Settle or Unsettle icon, as app.js renders them.
  const action = settled ? 'Unsettle' : 'Settle';
  const control = document.createElement('button'); control.type = 'button';
  control.className = 'terminal-tab-settlement-button';
  control.dataset.settlementAction = settled ? 'restore' : 'settle';
  control.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
  control.setAttribute('aria-label', action + ' ' + title);
  control.addEventListener('click', () => actions.push([action, id])); actionHost.append(control);
  row.append(button, actionHost);
  return row;
};
window.rows = [];
for (const [section, titles] of Object.entries({
  top: ['Package documentation', 'Approve release notes', 'Review completed checks'],
  working: ['Implement session shelves', 'Run focused browser checks'],
  settled: ['Previous release', 'Archived investigation'],
})) {
  const slot = shelves.slots[section];
  slot.setAttribute('role', 'tablist'); slot.setAttribute('aria-label', section + ' sessions');
  for (const [index, title] of titles.entries()) {
    const state = section === 'working' ? 'working' : section === 'top' && index === 1 ? 'blocked' : 'done';
    const row = makeRow(section + '-' + index, title, state, false, section === 'settled'); rows.push(row); slot.append(row);
  }
}
window.counts = { working: 2, settled: 2 };
shelves.update({ counts, expanded: expansion });
window.ready = true;
</script></body></html>`;

test.beforeEach(async ({ page }) => {
  const errors = [];
  const unexpectedRequests = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    const source = url.origin === 'http://shelves.test' ? sources.get(url.pathname) : undefined;
    if (source !== undefined || (url.origin === 'http://shelves.test' && url.pathname === '/')) {
      await route.fulfill({
        contentType: url.pathname.endsWith('.mjs') ? 'text/javascript' : url.pathname.endsWith('.css') ? 'text/css' : 'text/html',
        body: source ?? fixture,
      });
    } else {
      unexpectedRequests.push(url.href);
      await route.abort();
    }
  });
  await page.goto('http://shelves.test/');
  await page.waitForFunction(() => window.ready);
  page.__shelfErrors = errors;
  page.__shelfRequests = unexpectedRequests;
});

test.afterEach(async ({ page }) => {
  expect(page.__shelfErrors).toEqual([]);
  expect(page.__shelfRequests).toEqual([]);
});

const header = (page, section) => page.locator(`[data-session-shelf-toggle="${section}"]`);
const body = (page, section) => page.locator(`[data-session-shelf-body="${section}"]`);

test('starts detached with an unnamed top list, named bottom lists and collapsed Settled', async ({ page }) => {
  expect(await page.evaluate(() => detachedAtConstruction)).toBe(true);
  await expect(page.locator('[data-session-shelf-toggle="top"]')).toHaveCount(0);
  await expect(page.locator('.session-shelf-top')).toBeVisible();
  expect(await page.evaluate(() => [shelves.element.firstElementChild === shelves.slots.top, shelves.slots.top.closest('section')])).toEqual([true, null]);
  await expect(page.getByRole('region', { name: 'Inbox' })).toHaveCount(0);
  for (const [section, label, count, expanded] of [['working', 'Working', 2, true], ['settled', 'Settled', 2, false]]) {
    await expect(page.getByRole('region', { name: label, exact: true })).toBeVisible();
    await expect(header(page, section)).toHaveAccessibleName(`${label} ${count}`);
    await expect(header(page, section)).toHaveAttribute('aria-expanded', String(expanded));
    await expect(body(page, section)).toHaveJSProperty('hidden', !expanded);
    expect(await header(page, section).getAttribute('aria-controls')).toBe(await body(page, section).getAttribute('id'));
  }
  expect(await page.evaluate(() => {
    const second = createSessionShelves({ document });
    const third = createSessionShelves({ document });
    document.getElementById('reclaimed').append(second.element, third.element);
    const ids = [...document.querySelectorAll('[id]')].map((node) => node.id);
    const result = ids.length === new Set(ids).size;
    second.dispose(); third.dispose(); return result;
  })).toBe(true);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
});

test('compact rows carry no close button and no overflow control', async ({ page }) => {
  await expect(page.locator('.session-shelves .terminal-tab-close')).toHaveCount(0);
  await expect(page.locator('.session-shelves').getByRole('button', { name: /^(Close|More)/ })).toHaveCount(0);
});

test('shows empty states for empty lists, and history status instead while Settled loads or fails', async ({ page }) => {
  await expect(page.locator('.session-shelf-empty')).toHaveCount(0);
  await page.evaluate(() => { for (const row of [...shelves.slots.working.children]) row.remove(); for (const row of [...shelves.slots.settled.children]) row.remove(); shelves.update({ counts: { working: 0, settled: 0 }, expanded: { settled: true } }); });
  await expect(body(page, 'working').locator('.session-shelf-empty')).toHaveText('No active runs');
  await expect(body(page, 'settled').locator('.session-shelf-empty')).toHaveText('No settled threads');
  await page.evaluate(() => shelves.update({ counts: { settled: 0 }, historyStatus: 'loading' }));
  await expect(header(page, 'settled').locator('.session-shelf-count')).toHaveText('…');
  await expect(header(page, 'settled')).toHaveAccessibleName(/Settled, Loading saved sessions/);
  await expect(body(page, 'settled').locator('.session-shelf-empty')).toHaveCount(0);
  await page.evaluate(() => shelves.update({ counts: { settled: 0 }, historyStatus: 'failed' }));
  await expect(header(page, 'settled').locator('.session-shelf-count')).toHaveText('!');
  await expect(header(page, 'settled')).toHaveAccessibleName(/Could not load saved sessions/);
  await page.evaluate(() => shelves.update({ counts: { settled: 4 }, historyStatus: 'ready' }));
  await expect(header(page, 'settled')).toHaveAccessibleName('Settled 4');
  await expect(body(page, 'working').locator('.session-shelf-empty')).toHaveText('No active runs');
});

test('uses native click, Enter and Space once and waits for parent state', async ({ page }) => {
  await page.evaluate(() => { autoApply = false; });
  await header(page, 'working').click();
  await expect(header(page, 'working')).toHaveAttribute('aria-expanded', 'true');
  await page.evaluate(() => shelves.update({ expanded: { working: false } }));
  await page.keyboard.press('Enter');
  await expect(header(page, 'working')).toHaveAttribute('aria-expanded', 'false');
  await page.evaluate(() => { expansion.working = false; autoApply = true; });
  await page.keyboard.press('Space');
  await expect(header(page, 'working')).toHaveAttribute('aria-expanded', 'true');
  await header(page, 'settled').focus();
  await page.keyboard.press('Space');
  await expect(body(page, 'settled')).toBeVisible();
  expect(await page.evaluate(() => toggles)).toEqual([
    ['working', false], ['working', true], ['working', true], ['settled', true],
  ]);
});

test('moves focus out of collapsed rows and otherwise preserves focused controls', async ({ page }) => {
  const rowControl = body(page, 'working').getByRole('tab').first();
  await rowControl.focus();
  await page.evaluate(() => shelves.update({ counts: { working: 7 }, expanded: { settled: false } }));
  await expect(rowControl).toBeFocused();
  await page.evaluate(() => shelves.update({ expanded: { working: false } }));
  await expect(header(page, 'working')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(header(page, 'settled')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#outside')).toBeFocused();
  await page.evaluate(() => shelves.update({ expanded: { working: true, settled: true } }));
  await expect(page.locator('#outside')).toBeFocused();
  await body(page, 'settled').getByRole('button', { name: 'Unsettle Previous release', exact: true }).focus();
  await page.evaluate(() => shelves.update({ expanded: { settled: false } }));
  await expect(header(page, 'settled')).toBeFocused();
});

test('retains canonical rows, groups, slots, headers and row listeners across updates', async ({ page }) => {
  await page.evaluate(() => {
    window.originalHeaders = [...shelves.element.querySelectorAll('[data-session-shelf-toggle]')];
    window.originalSlots = { ...shelves.slots };
    window.group = document.createElement('div'); group.className = 'terminal-tab terminal-tab-group';
    const groupLabel = document.createElement('button'); groupLabel.type = 'button';
    groupLabel.className = 'terminal-tab-button terminal-tab-group-button'; groupLabel.textContent = 'npm-packages';
    groupLabel.setAttribute('aria-expanded', 'true');
    const groupMenu = document.createElement('div'); groupMenu.className = 'terminal-tab-group-menu';
    groupMenu.append(makeRow('group-a', 'Shared workspace member', 'idle', true));
    group.append(groupLabel, groupMenu); shelves.slots.top.append(group);
    window.groupHTML = group.outerHTML;
    window.rowHTML = rows.map((row) => row.outerHTML);
    window.observedRowChanges = [];
    const observer = new MutationObserver((records) => observedRowChanges.push(...records.map((r) => r.type)));
    for (const row of [...rows, group]) observer.observe(row, { subtree: true, childList: true, attributes: true, characterData: true });
    window.rowObserver = observer;
    for (let index = 0; index < 30; index++) shelves.update({ counts: { working: index }, expanded: { settled: index % 2 === 0 } });
    shelves.update();
  });
  expect(await page.evaluate(() => ({
    stableHeaders: originalHeaders.every((node, index) => node === shelves.element.querySelectorAll('[data-session-shelf-toggle]')[index]),
    stableSlots: Object.keys(originalSlots).every((key) => originalSlots[key] === shelves.slots[key]),
    stableRows: rows.every((row, index) => row.isConnected && row.outerHTML === rowHTML[index]),
    stableGroup: group.isConnected && group.outerHTML === groupHTML,
    observedRowChanges,
  }))).toEqual({ stableHeaders: true, stableSlots: true, stableRows: true, stableGroup: true, observedRowChanges: [] });
  await body(page, 'working').getByRole('tab').first().click();
  await body(page, 'working').getByRole('button', { name: 'Settle Implement session shelves', exact: true }).click();
  expect(await page.evaluate(() => actions)).toEqual([['select', 'working-0'], ['Settle', 'working-0']]);
  await page.evaluate(() => rowObserver.disconnect());
});

test('bounds count text and rejects invalid values without interpreting markup', async ({ page }) => {
  for (const [value, label] of [[0, '0'], [999, '999'], [1000, '999+'], [Number.MAX_SAFE_INTEGER, '999+'], [-1, '0'], [1.5, '0'], ['<img src=x>', '0'], [null, '0']]) {
    await page.evaluate((value) => shelves.update({ counts: { working: value } }), value);
    await expect(header(page, 'working').locator('.session-shelf-count')).toHaveText(label);
  }
  await page.evaluate(() => shelves.update({ counts: { working: NaN, settled: {} } }));
  await expect(page.locator('.session-shelf-count')).toHaveText(['0', '0']);
  await expect(page.locator('.session-shelf-header img')).toHaveCount(0);
});

test('allows the parent to move the same row between shelves without losing its state or actions', async ({ page }) => {
  await page.evaluate(() => {
    rows[0].dataset.parentState = 'retained';
    shelves.slots.settled.append(rows[0]);
    shelves.update({ counts: { settled: 3 }, expanded: { settled: true } });
  });
  const moved = body(page, 'settled').getByRole('tab', { name: 'Package documentation', exact: true });
  await expect(moved).toBeVisible();
  await moved.click();
  expect(await page.evaluate(() => ({
    identity: shelves.slots.settled.lastElementChild === rows[0],
    state: rows[0].dataset.parentState,
    occurrences: document.querySelectorAll('[data-tab-id="top-0"]').length,
    actions,
  }))).toEqual({ identity: true, state: 'retained', occurrences: 1, actions: [['select', 'top-0']] });
});

test('disposes idempotently, preserves detached rows and releases retained header listeners', async ({ page }) => {
  expect(await page.evaluate(() => {
    const retainedHeader = shelves.element.querySelector('[data-session-shelf-toggle]');
    const original = rows.map((row) => row.outerHTML);
    const reclaimed = document.getElementById('reclaimed');
    reclaimed.append(rows[0]);
    shelves.dispose(); shelves.dispose();
    const disposedHTML = shelves.element.outerHTML;
    shelves.update({ counts: { working: 99 }, expanded: { settled: true } });
    retainedHeader.click();
    rows[0].querySelector('button').click();
    rows[3].querySelector('button').click();
    return {
      detached: !shelves.element.isConnected,
      unchanged: disposedHTML === shelves.element.outerHTML && rows.every((row, index) => row.outerHTML === original[index]),
      reclaim: rows[0].parentElement === reclaimed && rows[0].isConnected,
      retained: rows[3].parentElement === shelves.slots.working && !rows[3].isConnected,
      toggles, actions,
    };
  })).toEqual({ detached: true, unchanged: true, reclaim: true, retained: true, toggles: [], actions: [['select', 'top-0'], ['select', 'working-0']] });
});

for (const sidebarWidth of [280, 192]) {
  test(`keeps populated shelves bounded and reachable in a ${sidebarWidth}px sidebar, dark and light`, async ({ page }, testInfo) => {
    await page.evaluate((width) => document.documentElement.style.setProperty('--fixture-sidebar-width', width + 'px'), sidebarWidth);
    for (const appearance of ['dark', 'light']) {
      await page.evaluate((appearance) => {
        document.documentElement.classList.toggle('light', appearance === 'light');
        shelves.update({ expanded: { settled: false } });
        shelves.restoreScrollPositions({ top: 0, working: 0, settled: 0 });
      }, appearance);
      const settledBox = await header(page, 'settled').boundingBox();
      const shelvesBox = await page.locator('.session-shelves').boundingBox();
      expect(Math.abs(settledBox.y + settledBox.height - shelvesBox.y - shelvesBox.height)).toBeLessThan(2);
      await page.locator('.fixture-sidebar').screenshot({ path: testInfo.outputPath(`shelves-${sidebarWidth}-${appearance}-collapsed.png`), animations: 'disabled' });
      await header(page, 'settled').click();
      for (const section of ['top', 'working', 'settled']) {
        await expect(body(page, section).getByRole('tab').last()).toBeInViewport({ ratio: 1 });
        for (const control of await body(page, section).locator('button').all()) await control.click({ trial: true });
      }
      await page.mouse.move(700, 100);
      await page.locator('.fixture-sidebar').screenshot({ path: testInfo.outputPath(`shelves-${sidebarWidth}-${appearance}-expanded.png`), animations: 'disabled' });
      expect(await page.evaluate(() => {
        const root = shelves.element;
        const bounds = root.getBoundingClientRect();
        return root.scrollWidth <= root.clientWidth && [...root.querySelectorAll('button')].every((button) => {
          const rect = button.getBoundingClientRect();
          return rect.left >= bounds.left && rect.right <= bounds.right + 1;
        });
      })).toBe(true);
      // Each row is one line: the settlement icon sits beside the title, never on a row of its own.
      for (const row of await page.locator('.session-shelves .terminal-tab').all()) {
        const [rowBox, buttonBox, controlBox] = await Promise.all([row.boundingBox(), row.locator('.terminal-tab-button').boundingBox(), row.locator('[data-settlement-action]').boundingBox()]);
        expect(rowBox.height).toBeLessThan(56);
        expect(controlBox.x).toBeGreaterThanOrEqual(buttonBox.x + buttonBox.width - 1);
        expect(controlBox.y).toBeGreaterThanOrEqual(rowBox.y);
        expect(controlBox.y + controlBox.height).toBeLessThanOrEqual(rowBox.y + rowBox.height + 1);
      }
    }
  });
}

test('scrolls each list independently and keeps both toggles reachable with long lists', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 900, height: 520 });
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--fixture-sidebar-width', '192px');
    for (let index = 0; index < 30; index++) {
      shelves.slots.top.append(makeRow('long-' + index, 'Long unbroken session title ' + 'x'.repeat(512)));
      shelves.slots.working.append(makeRow('run-' + index, 'Running ' + index, 'working'));
      shelves.slots.settled.append(makeRow('old-' + index, 'Settled ' + index));
    }
    shelves.update({ counts: { working: 32, settled: 32 }, expanded: { settled: true } });
  });
  expect(await page.evaluate(() => {
    const scrolls = section => shelves.slots[section].scrollHeight > shelves.slots[section].clientHeight;
    return {
      root: shelves.element.scrollHeight <= shelves.element.clientHeight + 1,
      top: scrolls('top'), working: scrolls('working'), settled: scrolls('settled'),
      bounded: shelves.element.scrollWidth <= shelves.element.clientWidth,
      pageBounded: document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight,
    };
  })).toEqual({ root: true, top: true, working: true, settled: true, bounded: true, pageBounded: true });
  await page.locator('#newSession').click({ trial: true });
  for (const appearance of ['dark', 'light']) {
    await page.evaluate((appearance) => document.documentElement.classList.toggle('light', appearance === 'light'), appearance);
    await expect(header(page, 'working')).toBeInViewport({ ratio: 1 });
    await expect(header(page, 'settled')).toBeInViewport({ ratio: 1 });
    // Scrolling one list leaves the others where they were.
    await page.evaluate(() => shelves.restoreScrollPositions({ top: 0, working: 0, settled: 0 }));
    await body(page, 'top').getByRole('tab').last().focus();
    await expect(body(page, 'top').getByRole('tab').last()).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => [shelves.slots.top.scrollTop > 0, shelves.slots.working.scrollTop, shelves.slots.settled.scrollTop])).toEqual([true, 0, 0]);
    const last = body(page, 'settled').getByRole('tab', { name: 'Settled 29', exact: true });
    await last.focus();
    await expect(last).toBeInViewport({ ratio: 1 });
    const saved = await page.evaluate(() => shelves.scrollPositions());
    await page.evaluate(() => shelves.restoreScrollPositions({ top: 0, working: 0, settled: 0 }));
    await page.evaluate((positions) => shelves.restoreScrollPositions(positions), saved);
    expect(await page.evaluate(() => shelves.scrollPositions())).toEqual(saved);
    await page.mouse.move(700, 100);
    await page.locator('.fixture-sidebar').screenshot({ path: testInfo.outputPath(`shelves-overflow-${appearance}.png`), animations: 'disabled' });
    await page.evaluate(() => shelves.update({ expanded: { settled: false } }));
    await expect(header(page, 'settled')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(body(page, 'settled')).toBeVisible();
  }
});
