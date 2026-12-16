/**
 * Pure decisions for sidebar row and group actions. The app supplies targets:
 * `{ kind: 'live'|'saved'|'draft', title, folder, state, settled, pinned,
 *    canDelete, canRename, canSuggest, splitAvailable, summaryAvailable,
 *    unsentText, agentWorking, runners, workflows, pendingInput }`
 * where `state` is input, working, done, failed, idle, saved or draft.
 */

const BUSY = new Set(['input', 'working']);

export function isBusyTarget(target) {
  return BUSY.has(target?.state);
}

/** Menu entries in display order. `separator` entries split navigation from destructive actions. */
export function sessionMenuEntries(target) {
  if (!target) return [];
  const draft = target.kind === 'draft';
  const saved = target.kind === 'saved';
  const busy = isBusyTarget(target);
  const entries = [
    { id: 'open', icon: saved ? 'resume' : 'open', label: saved ? 'Resume thread' : draft ? 'Open draft' : 'Open thread' },
    { id: target.pinned ? 'unpin' : 'pin', icon: 'pin', label: target.pinned ? 'Unpin' : 'Pin' },
  ];
  if (target.canRename) entries.push({ id: 'rename', icon: 'rename', label: 'Rename…' });
  if (!draft) {
    entries.push(target.settled
      ? { id: 'unsettle', icon: 'unsettle', label: 'Unsettle', disabled: busy && !saved }
      : { id: 'settle', icon: 'settle', label: 'Settle', disabled: busy,
        title: busy ? 'Finish the current work or answer the pending input first.' : '' });
    if (target.agentWorking) entries.push({ id: 'stop', icon: 'stop', label: 'Stop run' });
  }
  if (target.kind === 'live' && target.splitAvailable) entries.push({ id: 'split', icon: 'split', label: 'Open in split view' });
  if (target.kind === 'live' && target.summaryAvailable) entries.push({ id: 'summary', icon: 'summary', label: 'Session summary' });
  const destructive = [];
  if (draft) destructive.push({ id: 'discard', icon: 'remove', label: 'Discard draft…', danger: true });
  else {
    if (target.kind === 'live') destructive.push({ id: 'close', icon: 'close', label: busy ? 'Close terminal…' : 'Close terminal' });
    if (target.canDelete) destructive.push({ id: 'delete', icon: 'remove', label: 'Delete session…', danger: true });
  }
  if (destructive.length) entries.push({ separator: true }, ...destructive);
  return entries;
}

/** Group entries act only on the members displayed in that list. Bulk deletion is never offered. */
export function sessionGroupMenuEntries(group) {
  if (!group) return [];
  const members = group.members || [];
  const live = members.filter(member => member.kind === 'live');
  const entries = [{ id: 'open', icon: 'open', label: 'Open thread' }];
  if (members.some(member => !member.pinned)) entries.push({ id: 'pin-all', icon: 'pin', label: 'Pin all' });
  if (members.some(member => member.pinned)) entries.push({ id: 'unpin-all', icon: 'pin', label: 'Unpin all' });
  const settleable = live.filter(member => !member.settled && !isBusyTarget(member));
  if (group.section !== 'settled' && settleable.length) entries.push({ id: 'settle-all', icon: 'settle', label: 'Settle all' });
  if (group.section === 'settled' && live.some(member => member.settled)) entries.push({ id: 'unsettle-all', icon: 'unsettle', label: 'Unsettle all' });
  if (live.length) {
    const busy = live.some(isBusyTarget);
    entries.push({ separator: true }, { id: 'close-all', icon: 'close', label: `Close ${live.length === 1 ? 'terminal' : `${live.length} terminals`}${busy ? '…' : ''}` });
  }
  return entries;
}

/** One informed confirmation for a direct delete, including the work it will stop. */
export function deleteConfirmationCopy(target) {
  const title = target?.title || 'this conversation';
  const folder = target?.folder || 'its folder';
  const consequence = target?.kind === 'saved' ? 'Delete the saved conversation'
    : target?.state === 'input' ? 'Cancel the pending request, close its terminal and delete the conversation'
      : target?.state === 'working' ? 'Stop the running task, close its terminal and delete the conversation'
        : 'Close the terminal and delete the conversation';
  const summary = [
    `${consequence} in ${folder}.`,
    target?.unsentText ? 'Unsent text in the message box will be lost.' : '',
    'The file moves to the system trash when one is available. Otherwise it is removed permanently.',
  ].filter(Boolean).join(' ');
  return {
    title: 'Delete session?',
    summary,
    affected: `“${title}” in ${folder}`,
    confirmLabel: isBusyTarget(target) ? 'Stop and delete' : 'Delete session',
  };
}

/** Warning lines for closing terminals that still have input or work. Empty when nothing is active. */
export function closeWarningLines(targets = []) {
  const lines = [];
  for (const target of targets) {
    const reasons = [
      target.pendingInput ? 'waiting for your answer' : '',
      target.agentWorking ? 'agent running' : '',
      target.runners ? 'app runner active' : '',
      target.workflows ? 'workflow running' : '',
    ].filter(Boolean);
    if (reasons.length) lines.push(`${target.title}: ${reasons.join(', ')}`);
  }
  return lines;
}

/**
 * Local eligibility shared by the menu, the dialog and the request: the server
 * applies its own checks, but the browser never asks for a target it would hide.
 */
export function titleSuggestionAvailability(target) {
  if (!target?.canSuggest) return { available: false, reason: 'AI suggestions are unavailable for this thread.' };
  if (target.kind === 'draft' && !String(target.draftText || '').trim()) return { available: false, reason: 'Add some draft text first.' };
  if (target.kind !== 'draft' && target.hasMessages === false) return { available: false, reason: 'Send a message first.' };
  return { available: true, reason: '' };
}

/** A short, bounded excerpt of explicitly requested draft text. */
export function draftSuggestionExcerpt(text, limit = 2000) {
  return String(text || '').replace(/\s+/g, ' ').trim().slice(0, limit);
}
