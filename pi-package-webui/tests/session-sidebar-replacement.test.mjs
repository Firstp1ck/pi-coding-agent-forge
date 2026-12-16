import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import { createSessionShelfState } from '../public/session-shelf-state.mjs';
import { createSessionOrganization } from '../public/session-organization.mjs';

// Runs the real app.js replacement code against the real organization and v1
// shelf stores: New session in a settled or pinned tab must start the fresh
// conversation in the top list while the old conversation keeps its choice.
const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const functions = ['tabSessionPath', 'sessionRefForTab', 'sidebarBoot', 'reportSessionShelfResult', 'applyReplacedConversationTab', 'sidebarConversationReplaced'].map(name => {
  const start = source.search(new RegExp(`^function ${name}\\(`, 'm'));
  assert.ok(start >= 0, name);
  return source.slice(start, source.indexOf('\n}', start) + 2);
}).join('\n');

function memoryStorage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key) };
}

function fixture() {
  const context = vm.createContext({ assert, createSessionShelfState, createSessionOrganization, memoryStorage });
  vm.runInContext(`
    let tabs = [{ id: 't1', createdAt: 'c1', sessionId: 'old', sessionFile: '', title: 'A' }];
    const historyBoot = 'boot-1', errors = [], refreshes = [];
    let renders = 0;
    const storage = memoryStorage();
    const sessionOrganization = createSessionOrganization({ storage });
    const sessionShelfState = createSessionShelfState({ storage });
    const addEvent = message => errors.push(message);
    const renderTabs = () => { renders += 1; };
    function applyTabMetadata(tab) {
      const index = tabs.findIndex(item => item.id === tab.id);
      tabs[index] = { ...tabs[index], ...tab };
      renderTabs();
      return true;
    }
    async function refreshTabs() { refreshes.push(true); }
    const record = tab => ({ id: tab.id, identity: JSON.stringify([tab.createdAt || '', tab.sessionFile || '']), state: 'idle', completionSerial: 0 });
    ${functions}
  `, context);
  return code => vm.runInContext(`(() => { ${code} })()`, context);
}

test('New session detaches the old choice from the tab and clears the stale identity', () => {
  fixture()(`
    const oldRef = sessionRefForTab(tabs[0]);
    sessionOrganization.settle(oldRef, { boot: 'boot-1', serial: 0 });
    sessionOrganization.pin(oldRef);
    sessionShelfState.settle(record(tabs[0]));
    applyReplacedConversationTab('t1', { id: 't1', title: 'A', conversationStarted: false });
    assert.equal(tabs[0].sessionId, '', 'the server reset the conversation, so the old ID is not kept');
    const fresh = sessionRefForTab(tabs[0]);
    assert.equal(sessionOrganization.entry(fresh), null, 'the fresh conversation inherits no placement or pin');
    const old = sessionOrganization.entry({ sessionId: 'old' });
    assert.equal(old.place, 'settled', 'the old conversation stays settled');
    assert.ok(old.pin, 'the old conversation keeps its pin');
    assert.equal(old.tabId, undefined, 'the old choice no longer follows the tab');
    assert.equal(sessionShelfState.reconcile([record(tabs[0])]).settled.length, 0, 'the v1 mark is cleared for the fresh conversation');
    assert.equal(refreshes.length, 1, 'tabs are read again for the new identity');
    assert.deepEqual(errors, []);
  `);
});

test('a tab-only choice for a never-saved conversation is forgotten on New session', () => {
  fixture()(`
    tabs = [{ id: 't1', createdAt: 'c1', title: 'A' }];
    const ref = sessionRefForTab(tabs[0]);
    sessionOrganization.settle(ref, { boot: 'boot-1', serial: 0 });
    applyReplacedConversationTab('t1', null);
    assert.equal(sessionOrganization.entry(ref), null);
    assert.equal(renders, 1, 'the sidebar redraws even without a returned tab');
  `);
});

test('a conversation replaced elsewhere is detected only until it has its own choice', () => {
  fixture()(`
    const oldRef = sessionRefForTab(tabs[0]);
    sessionOrganization.settle(oldRef, { boot: 'boot-1', serial: 0 });
    assert.equal(sidebarConversationReplaced(tabs[0]), false, 'the same conversation is not a replacement');
    tabs[0] = { ...tabs[0], sessionId: 'new' };
    assert.equal(sidebarConversationReplaced(tabs[0]), true, 'a new session ID in the same tab is a replacement');
    sessionOrganization.settle(sessionRefForTab(tabs[0]), { boot: 'boot-1', serial: 0 });
    assert.equal(sidebarConversationReplaced(tabs[0]), false, 'an explicit choice for the new conversation decides');
    tabs[0] = { id: 't2', createdAt: 'c2', title: 'B' };
    assert.equal(sidebarConversationReplaced(tabs[0]), false, 'a tab without a session ID proves nothing');
  `);
});
