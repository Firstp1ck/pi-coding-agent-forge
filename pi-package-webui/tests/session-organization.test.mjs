import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  SESSION_ORGANIZATION_STORAGE_KEY,
  createSessionOrganization,
  sameSessionPath,
  sessionRefsMatch,
} from '../public/session-organization.mjs';

function memoryStorage(initial = null) {
  const values = new Map(initial === null ? [] : [[SESSION_ORGANIZATION_STORAGE_KEY, initial]]);
  return {
    writes: 0,
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem(key, value) { this.writes += 1; values.set(key, value); },
    raw: () => values.get(SESSION_ORGANIZATION_STORAGE_KEY) ?? null,
  };
}

const live = (id, extra = {}) => ({ ref: { sessionId: `s-${id}`, path: `/s/${id}.jsonl`, tabId: `${id}@1`, boot: 'b1' }, kind: 'live', state: 'idle', serial: 0, ...extra });

test('Windows session paths compare without case or separator differences', () => {
  assert.equal(sameSessionPath('C:\\Users\\Me\\a.jsonl', 'c:/users/me/A.jsonl'), true);
  assert.equal(sameSessionPath('/home/me/a.jsonl', '/home/me/A.jsonl'), false);
  assert.equal(sameSessionPath('', ''), false);
});

test('identity matches by session id unless the saved paths contradict', () => {
  assert.equal(sessionRefsMatch({ sessionId: 'x', path: '/a' }, { sessionId: 'x' }), true);
  assert.equal(sessionRefsMatch({ sessionId: 'x', path: '/a' }, { sessionId: 'x', path: '/b' }), false);
  assert.equal(sessionRefsMatch({ path: '/a' }, { sessionId: 'y', path: '/a' }), true);
  assert.equal(sessionRefsMatch({ tabId: 't@1', boot: 'b1' }, { tabId: 't@1', boot: 'b2' }), false);
  assert.equal(sessionRefsMatch({ draftId: 'd' }, { sessionId: 'd' }), false);
});

test('pins survive a reload, list newest first and keep their placement', () => {
  const storage = memoryStorage();
  const first = createSessionOrganization({ storage });
  first.pin(live('a').ref);
  first.settle(live('b').ref, { boot: 'b1' });
  first.pin(live('b').ref);
  const reloaded = createSessionOrganization({ storage });
  const view = reloaded.reconcile([live('a'), live('b'), live('c')], { boot: 'b1' });
  assert.deepEqual(view.pinned.map(item => item.row.ref.sessionId), ['s-b', 's-a']);
  assert.equal(view.pinned[0].section, 'settled');
  assert.deepEqual(view.top.map(item => item.row.ref.sessionId), ['s-c']);
});

test('explicit Settle clears a pin unless the caller keeps it', () => {
  const organization = createSessionOrganization({ storage: memoryStorage() });
  const { ref } = live('a');
  organization.pin(ref);
  organization.settle(ref, { boot: 'b1', keepPin: true });
  assert.ok(organization.entry(ref).pin > 0);
  organization.settle(ref, { boot: 'b1' });
  assert.equal(organization.entry(ref).pin, undefined);
  assert.equal(organization.entry(ref).place, 'settled');
});

test('input and work always wake settlement; same-boot completions compare serials', () => {
  const organization = createSessionOrganization({ storage: memoryStorage() });
  organization.settle(live('a').ref, { boot: 'b1', serial: 2 });
  assert.equal(organization.reconcile([live('a', { serial: 2 })], { boot: 'b1' }).settled.length, 1);
  assert.equal(organization.reconcile([live('a', { serial: 3 })], { boot: 'b1' }).top.length, 1);
  organization.settle(live('a').ref, { boot: 'b1', serial: 3 });
  assert.equal(organization.reconcile([live('a', { state: 'working', serial: 3 })], { boot: 'b1' }).working.length, 1);
  assert.equal(organization.entry(live('a').ref).place, 'top');
  organization.settle(live('a').ref, { boot: 'b1', serial: 3 });
  assert.equal(organization.reconcile([live('a', { state: 'input', serial: 3 })], { boot: 'b1' }).top.length, 1);
});

test('across restarts, only newer durable activity wakes a settled conversation', () => {
  const storage = memoryStorage();
  createSessionOrganization({ storage }).settle(live('a').ref, { boot: 'b1', serial: 9, activityAt: 1000 });
  const restarted = createSessionOrganization({ storage });
  const row = live('a', { ref: { ...live('a').ref, tabId: 'new@2', boot: 'b2' }, serial: 0, activityAt: 1000 });
  assert.equal(restarted.reconcile([row], { boot: 'b2' }).settled.length, 1);
  assert.equal(restarted.reconcile([{ ...row, activityAt: 2000 }], { boot: 'b2' }).top.length, 1);
});

test('a saved conversation remembered at the top stays there after its terminal is gone', () => {
  const storage = memoryStorage();
  const organization = createSessionOrganization({ storage });
  // An unpinned live thread in the top list is remembered there.
  organization.reconcile([live('a')], { boot: 'b1' });
  assert.equal(organization.entry(live('a').ref).place, 'top');
  // After a restart the terminal is gone and only the saved conversation remains.
  const restarted = createSessionOrganization({ storage });
  const saved = { ref: { sessionId: 's-a', path: '/s/a.jsonl' }, kind: 'saved', state: 'saved' };
  const view = restarted.reconcile([saved, { ref: { sessionId: 'new', path: '/s/new.jsonl' }, kind: 'saved', state: 'saved' }], { boot: 'b2' });
  assert.deepEqual(view.top.map(item => item.row.ref.sessionId), ['s-a'], 'remembered top placement is honored');
  assert.deepEqual(view.settled.map(item => item.row.ref.sessionId), ['new'], 'an unknown saved row defaults to Settled');
  assert.equal(view.pinned.length, 0, 'placement does not invent a pin');
  // Opening its title keeps it at the top; an explicit close settles it.
  assert.equal(restarted.reconcile([live('a', { ref: { sessionId: 's-a', path: '/s/a.jsonl', tabId: 'x@2', boot: 'b2' } })], { boot: 'b2' }).top.length, 1);
  restarted.settle(saved.ref, { boot: 'b2' });
  assert.equal(restarted.reconcile([saved], { boot: 'b2' }).settled.length, 1);
  restarted.unsettle(saved.ref);
  assert.equal(restarted.reconcile([saved], { boot: 'b2' }).top.length, 1);
});

test('saved rows are settled and drafts stay in the top list', () => {
  const organization = createSessionOrganization({ storage: memoryStorage() });
  const view = organization.reconcile([
    { ref: { sessionId: 'old', path: '/old' }, kind: 'saved', state: 'saved' },
    { ref: { draftId: 'd1' }, kind: 'draft', state: 'draft' },
  ], { boot: 'b1' });
  assert.equal(view.settled.length, 1);
  assert.equal(view.top[0].row.kind, 'draft');
});

test('a draft title and pin transfer to the live thread it starts', () => {
  const organization = createSessionOrganization({ storage: memoryStorage() });
  organization.setTitle({ draftId: 'd1' }, 'Plan release');
  organization.pin({ draftId: 'd1' });
  assert.equal(organization.reconcile([{ ref: { draftId: 'd1' }, kind: 'draft', state: 'draft' }]).pinned[0].title, 'Plan release');
  organization.transfer({ draftId: 'd1' }, { tabId: 't@1', boot: 'b1' });
  assert.equal(organization.entry({ draftId: 'd1' }), null);
  assert.ok(organization.entry({ tabId: 't@1', boot: 'b1' }).pin > 0);
  // The first save teaches the entry its stable identity.
  const view = organization.reconcile([{ ref: { sessionId: 's', path: '/s', tabId: 't@1', boot: 'b1' }, kind: 'live', state: 'idle' }], { boot: 'b1' });
  assert.equal(view.pinned.length, 1);
  assert.equal(organization.entry({ sessionId: 's' }).path, '/s');
});

test('Undo restores the exact previous entry, including its absence', () => {
  const organization = createSessionOrganization({ storage: memoryStorage() });
  const { ref } = live('a');
  organization.pin(ref);
  const before = organization.entry(ref);
  organization.settle(ref, { boot: 'b1' });
  organization.restore(ref, before);
  assert.deepEqual(organization.entry(ref), before);
  const absent = organization.entry(live('z').ref);
  organization.settle(live('z').ref, { boot: 'b1' });
  organization.restore(live('z').ref, absent);
  assert.equal(organization.entry(live('z').ref), null);
});

test('prune forgets only what a complete catalog proves absent', () => {
  const organization = createSessionOrganization({ storage: memoryStorage() });
  organization.pin(live('a').ref);
  organization.pin({ tabId: 'unsaved@1', boot: 'b1' });
  organization.pin({ draftId: 'd1' });
  organization.prune({ refs: [], liveComplete: true, savedComplete: false });
  assert.ok(organization.entry(live('a').ref), 'a partial history refresh keeps saved choices');
  assert.equal(organization.entry({ tabId: 'unsaved@1', boot: 'b1' }), null);
  assert.ok(organization.entry({ draftId: 'd1' }));
  organization.prune({ refs: [], liveComplete: true, savedComplete: true, draftsComplete: true });
  assert.equal(organization.entry({ draftId: 'd1' }), null, 'a complete draft list proves a discarded draft is gone');
  assert.ok(organization.entry(live('a').ref), 'a scan that skipped a folder or file cannot prove a saved conversation is gone');
});

test('a saved conversation missing from one scan keeps its organization until it is removed explicitly', () => {
  const storage = memoryStorage();
  const organization = createSessionOrganization({ storage });
  const saved = { ref: { sessionId: 's-a', path: '/s/a.jsonl' }, kind: 'saved', state: 'saved' };
  organization.unsettle(saved.ref);
  organization.pin({ sessionId: 's-b', path: '/s/b.jsonl' });
  // The scan skipped a missing folder and a file it could not read.
  organization.prune({ refs: [], liveComplete: true, savedComplete: true, draftsComplete: true });
  const restarted = createSessionOrganization({ storage });
  assert.equal(restarted.reconcile([saved], { boot: 'b2' }).top.length, 1, 'the next scan finds it where it was');
  assert.ok(restarted.entry({ sessionId: 's-b' }).pin > 0);
  restarted.remove(saved.ref);
  assert.equal(restarted.entry(saved.ref), null, 'a confirmed delete forgets it');
});

test('live placement is remembered so a restart does not reapply first-visit defaults', () => {
  const storage = memoryStorage();
  const organization = createSessionOrganization({ storage });
  organization.reconcile([live('a', { legacySettled: true })], { boot: 'b1' });
  assert.equal(organization.entry(live('a').ref).place, 'settled');
  const restarted = createSessionOrganization({ storage });
  assert.equal(restarted.reconcile([live('a', { ref: { sessionId: 's-a', tabId: 'x@9', boot: 'b2' } })], { boot: 'b2' }).settled.length, 1);
});

test('unreadable or newer storage is never overwritten', () => {
  for (const raw of ['{broken', JSON.stringify({ v: 2, entries: [] })]) {
    const storage = memoryStorage(raw);
    const organization = createSessionOrganization({ storage });
    assert.equal(organization.persistence.ok, false);
    organization.pin(live('a').ref);
    assert.equal(storage.raw(), raw);
    assert.equal(storage.writes, 0);
  }
});

test('batch writes once and invalid references are refused', () => {
  const storage = memoryStorage();
  const organization = createSessionOrganization({ storage });
  organization.batch(() => {
    organization.pin(live('a').ref);
    organization.pin(live('b').ref);
  });
  assert.equal(storage.writes, 1);
  assert.deepEqual(organization.pin({}), { ok: false, reason: 'invalid-ref' });
  assert.deepEqual(organization.setTitle(live('a').ref, 'x'), { ok: false, reason: 'invalid-ref' });
});

test('more than 512 surviving conversations keep their choices across a reload', () => {
  const storage = memoryStorage();
  const organization = createSessionOrganization({ storage });
  const refs = Array.from({ length: 700 }, (_, index) => ({ sessionId: `s-${index}`, path: `/s/${index}.jsonl` }));
  organization.batch(() => { for (const ref of refs) organization.settle(ref, { boot: 'b1', serial: index(ref) }); });
  function index(ref) { return Number(ref.sessionId.slice(2)); }
  const reloaded = createSessionOrganization({ storage });
  const rows = refs.map(ref => ({ ref, kind: 'live', state: 'idle', serial: index(ref) }));
  assert.equal(reloaded.reconcile(rows, { boot: 'b1' }).settled.length, 700);
});

const stored = storage => JSON.parse(storage.raw()).entries;
const sections = projection => Object.fromEntries(['pinned', 'top', 'working', 'settled'].map(name => [name, projection[name].map(item => item.row.key)]));

test('reopen gives the pre-close choice to the reopened identity and forgets the closed one', () => {
  const storage = memoryStorage();
  const organization = createSessionOrganization({ storage });
  const closed = { tabId: 'old@1', boot: 'b1' };
  const other = { tabId: 'other@1', boot: 'b1' };
  organization.pin(closed);
  organization.pin(other);
  const snapshot = organization.entry(closed);
  organization.settle(closed, { boot: 'b1' });
  assert.equal(organization.reopen(closed, snapshot, { tabId: 'new@2', boot: 'b1' }).ok, true);
  assert.deepEqual(stored(storage).map(entry => [entry.tabId, entry.pin]), [['other@1', 2], ['new@2', 1]]);
  assert.equal(organization.entry({ tabId: 'new@2', boot: 'b1' }).place, undefined, 'the placement recorded at close is gone');

  // A saved conversation keeps one entry, now naming the reopened tab.
  const saved = { sessionId: 'sa', path: 'C:/s/a.jsonl', tabId: 't1@1', boot: 'b1' };
  organization.unsettle(saved);
  const before = organization.entry(saved);
  organization.settle(saved, { boot: 'b1' });
  organization.reopen(saved, before, { sessionId: 'sa', path: 'c:\\S\\A.jsonl', tabId: 't2@2', boot: 'b1' });
  const entries = stored(storage).filter(entry => entry.sessionId === 'sa');
  assert.deepEqual(entries.map(({ place, tabId, path }) => ({ place, tabId, path })), [{ place: 'top', tabId: 't2@2', path: 'c:\\S\\A.jsonl' }]);

  // Without a snapshot nothing is remembered, and an unsaved session ID never moves to the new identity.
  organization.settle({ sessionId: 'dead', tabId: 'b@1', boot: 'b1' }, { boot: 'b1' });
  organization.reopen({ sessionId: 'dead', tabId: 'b@1', boot: 'b1' }, null, { sessionId: 'fresh', tabId: 'b@2', boot: 'b1' });
  assert.equal(organization.entry({ sessionId: 'dead' }), null);
  assert.equal(organization.entry({ sessionId: 'fresh' }), null);
  organization.reopen({ tabId: 'x@1', boot: 'b1' }, { sessionId: 'dead', tabId: 'x@1', boot: 'b1', place: 'settled' }, { tabId: 'x@2', boot: 'b1' });
  assert.deepEqual(organization.entry({ tabId: 'x@2', boot: 'b1' }), { tabId: 'x@2', boot: 'b1', place: 'settled' });
  assert.deepEqual(organization.reopen(closed, snapshot, { draftId: 'd' }), { ok: false, reason: 'invalid-ref' });
});

test('reconcile picks the earliest matching entry, as a linear scan would', () => {
  const entries = [
    { sessionId: 'x', path: '/a', place: 'settled' },
    { path: '/b', place: 'top' },
    { sessionId: 'x', place: 'settled', pin: 1 },
    { path: 'C:/Users/Me/W.jsonl', place: 'settled' },
  ];
  const organization = createSessionOrganization({ storage: memoryStorage(JSON.stringify({ v: 1, pinSerial: 1, entries })) });
  const projection = organization.reconcile([
    { key: 'contradicted', ref: { sessionId: 'x', path: '/b' }, kind: 'saved', state: 'saved' },
    { key: 'alias', ref: { sessionId: 'w', path: 'c:\\users\\me\\w.jsonl' }, kind: 'saved', state: 'saved' },
    { key: 'id-only', ref: { sessionId: 'x' }, kind: 'saved', state: 'saved' },
  ]);
  // `x` at /b skips the contradicting first entry and finds /b before the pinned ID-only entry.
  assert.deepEqual(sections(projection), { pinned: [], top: ['contradicted'], working: [], settled: ['alias', 'id-only'] });
});

test('identity learned or created during one reconcile is found by later rows', () => {
  const storage = memoryStorage();
  const organization = createSessionOrganization({ storage });
  organization.settle({ tabId: 't@1', boot: 'b1' }, { boot: 'b1' });
  const projection = organization.reconcile([
    // The live row teaches the tab-only entry its session ID and path.
    { key: 'live', ref: { sessionId: 'n', path: '/n.jsonl', tabId: 't@1', boot: 'b1' }, kind: 'live', state: 'idle', serial: 0 },
    { key: 'learned', ref: { sessionId: 'n' }, kind: 'saved', state: 'saved' },
    // A new live conversation's remembered placement applies to its later saved row.
    { key: 'fresh', ref: { sessionId: 'f', tabId: 'f@1', boot: 'b1' }, kind: 'live', state: 'idle', serial: 0 },
    { key: 'fresh-saved', ref: { sessionId: 'f', path: '/f.jsonl' }, kind: 'saved', state: 'saved' },
  ], { boot: 'b1' });
  assert.deepEqual(sections(projection), { pinned: [], top: ['fresh', 'fresh-saved'], working: [], settled: ['live', 'learned'] });
  assert.equal(stored(storage).length, 2, 'each conversation has one entry');
});

test('prune skips work when it cannot remove anything and keeps matched tab and draft entries', () => {
  const storage = memoryStorage();
  const organization = createSessionOrganization({ storage });
  organization.batch(() => {
    organization.pin({ sessionId: 'saved', path: '/saved.jsonl' });
    organization.pin({ tabId: 'live@1', boot: 'b1' });
    organization.pin({ tabId: 'gone@1', boot: 'b1' });
    organization.setTitle({ draftId: 'kept' }, 'Kept');
    organization.setTitle({ draftId: 'gone' }, 'Gone');
  });
  const writes = storage.writes;
  organization.prune({ refs: [], liveComplete: false, draftsComplete: false });
  organization.prune({ refs: [{ draftId: 'kept' }, { draftId: 'gone' }, { sessionId: 's', tabId: 'live@1', boot: 'b1' }, { tabId: 'gone@1', boot: 'b1' }], liveComplete: true, draftsComplete: true });
  assert.equal(storage.writes, writes, 'nothing removable means no write');
  organization.prune({ refs: [{ draftId: 'kept' }, { sessionId: 's', tabId: 'live@1', boot: 'b1' }], liveComplete: true, draftsComplete: true });
  assert.deepEqual(stored(storage).map(entry => entry.draftId || entry.tabId || entry.sessionId), ['saved', 'live@1', 'kept']);
});
