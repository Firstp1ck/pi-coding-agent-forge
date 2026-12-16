export const SESSION_TITLE_MAX_LENGTH = 120;
export const SESSION_TITLE_SUGGESTION_TIMEOUT_MS = 45_000;

/** What leaves the browser when the user asks for a suggestion. Shown before any request. */
export function titleSuggestionDisclosure(kind) {
  return kind === 'draft'
    ? 'Suggest with AI sends a short excerpt of this draft to your configured summary model. Nothing is sent until you choose it.'
    : 'Suggest with AI sends a short excerpt of your own messages in this conversation to your configured summary model. Answers, tool output, attachments and hidden context are not sent. Nothing is sent until you choose it.';
}

function normalizedTitle(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * Rename dialog shared by drafts, live and saved conversations.
 * Suggestions only fill an editable preview; only Save calls `save`.
 *
 * `open` resolves with the saved title, or null after Cancel.
 */
export function createSessionRenameDialog({ document, timeoutMs = SESSION_TITLE_SUGGESTION_TIMEOUT_MS } = {}) {
  const dialog = document.createElement('dialog');
  dialog.className = 'session-rename-dialog';
  dialog.setAttribute('aria-labelledby', 'sessionRenameTitle');
  dialog.setAttribute('aria-describedby', 'sessionRenameTarget');
  dialog.innerHTML = `<form method="dialog" class="session-rename-form">
    <h2 id="sessionRenameTitle">Rename thread</h2>
    <p id="sessionRenameTarget" class="session-rename-target"></p>
    <label class="session-rename-label" for="sessionRenameInput">Title</label>
    <input id="sessionRenameInput" class="session-rename-input" autocomplete="off" spellcheck="true">
    <div class="session-rename-suggestion">
      <button type="button" class="session-rename-suggest" data-rename-suggest></button>
      <span class="session-rename-note" role="status" aria-live="polite"></span>
    </div>
    <p class="session-rename-disclosure"></p>
    <p class="session-rename-error" role="alert" hidden></p>
    <div class="session-rename-actions">
      <button type="button" class="session-rename-cancel" data-rename-cancel>Cancel</button>
      <button type="submit" class="primary session-rename-save" data-rename-save>Save</button>
    </div>
  </form>`;
  document.body.append(dialog);
  const form = dialog.querySelector('form');
  const input = dialog.querySelector('input');
  const target = dialog.querySelector('.session-rename-target');
  const suggest = dialog.querySelector('[data-rename-suggest]');
  const note = dialog.querySelector('.session-rename-note');
  const disclosure = dialog.querySelector('.session-rename-disclosure');
  const error = dialog.querySelector('.session-rename-error');
  const save = dialog.querySelector('[data-rename-save]');
  const cancel = dialog.querySelector('[data-rename-cancel]');
  input.maxLength = SESSION_TITLE_MAX_LENGTH;

  let session = null;
  let serial = 0;

  function sync() {
    if (!session) return;
    const value = normalizedTitle(input.value);
    save.disabled = session.saving || !value || value === session.current;
    cancel.disabled = session.saving;
    if (session.pending) {
      suggest.textContent = 'Cancel suggestion';
      suggest.disabled = false;
    } else if (session.original !== undefined) {
      suggest.textContent = 'Restore my title';
      suggest.disabled = session.saving;
    } else {
      suggest.textContent = 'Suggest with AI';
      const reason = session.suggestUnavailable?.();
      suggest.disabled = session.saving || !session.suggest || Boolean(reason);
      if (reason && !session.noteSticky) note.textContent = reason;
    }
    suggest.hidden = !session.suggest;
    disclosure.hidden = !session.suggest;
  }

  function finish(value) {
    const current = session;
    if (!current) return;
    current.controller?.abort();
    session = null;
    serial += 1;
    if (dialog.open) dialog.close();
    current.resolve(value);
  }

  async function requestSuggestion() {
    const current = session;
    const requestSerial = ++serial;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new DOMException('Timed out', 'TimeoutError')), timeoutMs);
    current.pending = true;
    current.controller = controller;
    current.noteSticky = true;
    const typed = input.value;
    note.textContent = 'Suggesting a title…';
    error.hidden = true;
    sync();
    try {
      const suggestion = normalizedTitle(await current.suggest(controller.signal)).slice(0, SESSION_TITLE_MAX_LENGTH);
      if (session !== current || requestSerial !== serial) return;
      if (!suggestion) {
        note.textContent = 'No title could be suggested. Type one instead.';
      } else if (input.value !== typed) {
        // Never overwrite text the user changed while waiting.
        note.textContent = 'Suggestion ignored because you edited the title.';
      } else {
        current.original = typed;
        input.value = suggestion;
        note.textContent = 'Suggested title. Edit it or restore your own before saving.';
        input.focus();
        input.select();
      }
    } catch (cause) {
      if (session !== current || requestSerial !== serial) return;
      const timedOut = controller.signal.reason?.name === 'TimeoutError';
      note.textContent = timedOut ? 'The suggestion timed out. Type a title instead.'
        : controller.signal.aborted ? 'Suggestion cancelled.'
          : `No suggestion: ${cause?.message || cause}`;
    } finally {
      clearTimeout(timer);
      if (session === current && requestSerial === serial) {
        current.pending = false;
        current.controller = null;
        sync();
      }
    }
  }

  suggest.addEventListener('click', () => {
    if (!session || session.saving) return;
    if (session.pending) {
      session.controller?.abort();
      return;
    }
    if (session.original !== undefined) {
      input.value = session.original;
      delete session.original;
      note.textContent = 'Your title was restored.';
      session.noteSticky = true;
      sync();
      input.focus();
      return;
    }
    void requestSuggestion();
  });

  input.addEventListener('input', () => {
    error.hidden = true;
    sync();
  });

  // While Save is in flight the outcome is unknown, so the dialog stays until it settles.
  cancel.addEventListener('click', () => {
    if (!session?.saving) finish(null);
  });
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    if (!session?.saving) finish(null);
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const current = session;
    if (!current || save.disabled) return;
    const value = normalizedTitle(input.value);
    current.controller?.abort();
    current.saving = true;
    error.hidden = true;
    sync();
    try {
      await current.save(value);
      if (session === current) finish(value);
    } catch (cause) {
      if (session !== current) return;
      current.saving = false;
      error.textContent = cause?.message || String(cause);
      error.hidden = false;
      sync();
      input.focus();
    }
  });

  /**
   * @param {object} options
   * @param {string} options.title current title
   * @param {string} options.description names the conversation and folder
   * @param {'draft'|'live'|'saved'} options.kind
   * @param {(signal: AbortSignal) => Promise<string>} [options.suggest] omitted when unavailable
   * @param {() => string} [options.suggestUnavailable] reason the suggestion cannot run now
   * @param {(title: string) => Promise<void>} options.save
   */
  function open({ title = '', description = '', kind = 'live', suggest: suggestTitle = null, suggestUnavailable = null, save: saveTitle } = {}) {
    if (session) finish(null);
    return new Promise(resolve => {
      session = { resolve, current: normalizedTitle(title), suggest: suggestTitle, suggestUnavailable, save: saveTitle, pending: false, saving: false };
      target.textContent = description;
      input.value = title;
      note.textContent = '';
      error.hidden = true;
      disclosure.textContent = titleSuggestionDisclosure(kind);
      sync();
      dialog.showModal();
      input.focus();
      input.select();
    });
  }

  return { element: dialog, open, close: () => finish(null), isOpen: () => Boolean(session) };
}
