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

// ----- Confirmation binding ----------------------------------------------
//
// A destructive request may only act on what its confirmation described. These
// helpers freeze that identity before the dialog opens and compare it with the
// state after the dialog closes; any difference aborts instead of adapting.

function hasRevision(entry) {
  return entry?.revision !== undefined && entry?.revision !== null && entry?.revision !== '';
}

/**
 * Whether a saved history entry may be offered for deletion. Requires the
 * catalog's explicit `canDelete: true`, no per-entry restriction and a revision
 * to confirm against. Unknown permission (not loaded, failed, older server) is no.
 */
export function savedEntryDeletable(catalogCanDelete, entry) {
  return catalogCanDelete === true && Boolean(entry) && entry.canDelete !== false
    && typeof entry.path === 'string' && entry.path !== ''
    && typeof entry.id === 'string' && entry.id !== '' && hasRevision(entry);
}

/**
 * The exact target a delete dialog described: the saved entry and revision and,
 * for a live delete, the owning tab with its lifetime, conversation, activity
 * token and the activity state named in the warning.
 */
export function deleteConfirmationIdentity({ session, tab = null, state = '' }) {
  return Object.freeze({
    sessionPath: session.path,
    sessionId: session.id,
    revision: session.revision,
    tabId: tab ? tab.id : null,
    createdAt: tab ? tab.createdAt ?? null : null,
    tabSessionId: tab ? tab.sessionId || '' : null,
    actionToken: tab ? tab.actionToken || '' : null,
    state,
  });
}

/**
 * Why the current state no longer matches a confirmed delete, or '' when it
 * still does. `owners` lists every live tab holding the conversation now.
 * A saved-only confirmation never becomes a live delete.
 */
export function deleteIdentityConflict(confirmed, { session, owners = [], state = '' }) {
  if (!confirmed) return 'gone';
  if (!session || session.id !== confirmed.sessionId) return 'gone';
  if (!hasRevision(session) || session.revision !== confirmed.revision) return 'revision';
  if (owners.length > 1) return 'ambiguous';
  const owner = owners[0] || null;
  if (!confirmed.tabId) return owner ? 'opened' : '';
  if (!owner || owner.id !== confirmed.tabId || (owner.createdAt ?? null) !== confirmed.createdAt
    || (owner.sessionId || '') !== confirmed.tabSessionId) return 'replaced';
  if (!confirmed.actionToken || (owner.actionToken || '') !== confirmed.actionToken) return 'activity';
  if (state !== confirmed.state) return 'activity';
  return '';
}

/** The delete request for a confirmed identity. History-only deletes carry no live identifiers. */
export function deleteRequestBody(confirmed) {
  return {
    confirmed: true,
    sessionPath: confirmed.sessionPath,
    sessionId: confirmed.sessionId,
    revision: confirmed.revision,
    ...(confirmed.tabId ? { tabId: confirmed.tabId, actionToken: confirmed.actionToken } : {}),
  };
}

/** What a close confirmation (or a quick close) decided about one tab. */
export function closeConfirmationSnapshot(tab, warningLines = []) {
  return Object.freeze({
    id: tab.id,
    sessionId: tab.sessionId || '',
    createdAt: tab.createdAt ?? null,
    actionToken: tab.actionToken || '',
    warning: warningLines.join('\n'),
  });
}

/** Why a tab no longer matches its close snapshot, or '' when it still does. */
export function closeSnapshotConflict(snapshot, tab, warningLines = []) {
  if (!tab) return '';
  if ((tab.sessionId || '') !== snapshot.sessionId || (tab.createdAt ?? null) !== snapshot.createdAt) return 'replaced';
  if ((tab.actionToken || '') !== snapshot.actionToken) return 'activity';
  if (warningLines.join('\n') !== snapshot.warning) return 'activity';
  return '';
}

/** Optional action tokens keyed by tab ID, taken from the confirmed snapshots only. */
export function closeActionTokens(snapshots) {
  return Object.fromEntries(snapshots.filter(snapshot => snapshot.actionToken).map(snapshot => [snapshot.id, snapshot.actionToken]));
}
