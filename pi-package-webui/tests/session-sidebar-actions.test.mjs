import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  closeWarningLines,
  deleteConfirmationCopy,
  draftSuggestionExcerpt,
  sessionGroupMenuEntries,
  sessionMenuEntries,
  titleSuggestionAvailability,
} from '../public/session-sidebar-actions.mjs';

const ids = entries => entries.map(entry => entry.separator ? '---' : entry.id);
const liveTarget = (extra = {}) => ({ kind: 'live', title: 'Fix login', folder: '~/app', state: 'idle', canRename: true, splitAvailable: true, summaryAvailable: true, ...extra });

test('an idle live row offers navigation first and Close and Delete after a separator', () => {
  assert.deepEqual(ids(sessionMenuEntries(liveTarget({ canDelete: true }))),
    ['open', 'pin', 'rename', 'settle', 'split', 'summary', '---', 'close', 'delete']);
  const del = sessionMenuEntries(liveTarget({ canDelete: true })).find(entry => entry.id === 'delete');
  assert.equal(del.danger, true);
  assert.equal(del.label, 'Delete session…');
});

test('a running row can stop but not settle, and Close asks first', () => {
  const entries = sessionMenuEntries(liveTarget({ state: 'working', agentWorking: true }));
  assert.equal(entries.find(entry => entry.id === 'settle').disabled, true);
  assert.ok(entries.some(entry => entry.id === 'stop'));
  assert.equal(entries.find(entry => entry.id === 'close').label, 'Close terminal…');
});

test('pinned, settled and saved rows show the matching reverse actions', () => {
  const pinned = sessionMenuEntries(liveTarget({ pinned: true, settled: true }));
  assert.ok(ids(pinned).includes('unpin'));
  assert.ok(ids(pinned).includes('unsettle'));
  const saved = sessionMenuEntries({ kind: 'saved', state: 'saved', settled: true, canDelete: true });
  assert.equal(saved[0].label, 'Resume thread');
  assert.deepEqual(ids(saved), ['open', 'pin', 'unsettle', '---', 'delete']);
});

test('a draft can be discarded but never closed, settled or deleted on the server', () => {
  assert.deepEqual(ids(sessionMenuEntries({ kind: 'draft', state: 'draft', canRename: true })), ['open', 'pin', 'rename', '---', 'discard']);
});

test('without a delete capability no Delete entry appears', () => {
  assert.ok(!ids(sessionMenuEntries(liveTarget())).includes('delete'));
});

test('group menus act on displayed members and never offer bulk delete', () => {
  const members = [liveTarget({ pinned: true }), liveTarget({ state: 'working' }), { kind: 'saved', state: 'saved', settled: true }];
  const entries = sessionGroupMenuEntries({ section: 'top', members });
  assert.deepEqual(ids(entries), ['open', 'pin-all', 'unpin-all', 'settle-all', '---', 'close-all']);
  assert.equal(entries.at(-1).label, 'Close 2 terminals…');
  assert.ok(!ids(entries).some(id => /delete/.test(id || '')));
  const settled = sessionGroupMenuEntries({ section: 'settled', members: [liveTarget({ settled: true })] });
  assert.ok(ids(settled).includes('unsettle-all'));
  assert.ok(!ids(settled).includes('settle-all'));
});

test('delete copy names the work it stops, unsent text and the trash fallback', () => {
  const busy = deleteConfirmationCopy(liveTarget({ state: 'working', unsentText: true }));
  assert.match(busy.summary, /Stop the running task/);
  assert.match(busy.summary, /Unsent text/);
  assert.match(busy.summary, /removed permanently/);
  assert.equal(busy.confirmLabel, 'Stop and delete');
  const input = deleteConfirmationCopy(liveTarget({ state: 'input' }));
  assert.match(input.summary, /Cancel the pending request/);
  const saved = deleteConfirmationCopy({ kind: 'saved', title: 'Old', folder: '~/x', state: 'saved' });
  assert.match(saved.summary, /^Delete the saved conversation in ~\/x\./);
  assert.equal(saved.confirmLabel, 'Delete session');
  assert.equal(saved.affected, '“Old” in ~/x');
});

test('close warnings list every kind of active work and nothing for idle rows', () => {
  assert.deepEqual(closeWarningLines([{ title: 'Idle' }]), []);
  assert.deepEqual(closeWarningLines([{ title: 'A', pendingInput: true, runners: true, workflows: true }]),
    ['A: waiting for your answer, app runner active, workflow running']);
});

test('suggestions need content and an available backend', () => {
  assert.equal(titleSuggestionAvailability({ canSuggest: false }).available, false);
  assert.equal(titleSuggestionAvailability({ canSuggest: true, kind: 'draft', draftText: '  ' }).available, false);
  assert.equal(titleSuggestionAvailability({ canSuggest: true, kind: 'live', hasMessages: false }).available, false);
  assert.equal(titleSuggestionAvailability({ canSuggest: true, kind: 'draft', draftText: 'Plan' }).available, true);
});

test('draft excerpts collapse whitespace and stay bounded', () => {
  assert.equal(draftSuggestionExcerpt('  a\n\n b  '), 'a b');
  assert.equal(draftSuggestionExcerpt('x'.repeat(3000)).length, 2000);
});
