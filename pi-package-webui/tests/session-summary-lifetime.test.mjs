import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { createSessionContext } from '../public/session-context.mjs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const start = app.indexOf('async function requestSessionSummaryGeneration(');
const end = app.indexOf('\nasync function openSessionSummaryForTab(', start);
assert.ok(start >= 0 && end > start);
const source = app.slice(start, end);

for (const outcome of ['success', 'failure']) {
  for (const replacement of ['none', 'authoritative state', 'new request']) {
    test(`retired summary ${outcome} preserves ${replacement}`, async () => {
      const target = { tabId: 'tab', generation: 1 };
      const newerTarget = { tabId: 'tab', generation: 2 };
      const states = new Map([['tab', { status: 'idle', configured: true }]]);
      const pending = new Map();
      let alive = true;
      let resolve, reject;
      const response = new Promise((yes, no) => { resolve = yes; reject = no; });
      const generate = vm.runInNewContext(`${source}\nrequestSessionSummaryGeneration`, {
        projectTargetFromContext: () => target,
        activeTabContext: () => ({}),
        isAliveProjectTarget: candidate => candidate === newerTarget || alive,
        sessionSummaryGenerationByTab: pending,
        sessionSummaryByTab: states,
        sessionSummaryStateForTab: tab => states.get(tab),
        updateSessionSummaryForTab: (tab, value) => { states.set(tab, value); return value; },
        SESSION_SUMMARY_PROTOCOL_VERSION: 1,
        SESSION_SUMMARY_REQUEST_TIMEOUT_MS: 1000,
        api: () => response,
        renderSessionSummaryControls() {},
        scheduleTabsRender() {},
        sessionSummaryOverlayTabId: null,
        renderSessionSummaryOverlay() {},
      });
      const settled = generate('tab').then(value => ({ value }), error => ({ error }));
      assert.equal(states.get('tab').status, 'generating');
      alive = false;
      const newerState = { status: replacement === 'new request' ? 'generating' : 'success', summaryMarkdown: 'Replacement content' };
      if (replacement !== 'none') states.set('tab', newerState);
      if (replacement === 'new request') pending.set('tab', newerTarget);
      if (outcome === 'failure') reject(new Error('Retired failure'));
      else resolve({ data: { summary: { status: 'success', summaryMarkdown: 'Retired content' } } });
      const result = await settled;
      if (outcome === 'failure') assert.equal(result.error.message, 'Retired failure');
      if (replacement === 'none') assert.equal(states.has('tab'), false);
      else assert.equal(states.get('tab'), newerState);
      if (replacement === 'new request') assert.equal(pending.get('tab'), newerTarget);
      else assert.equal(pending.has('tab'), false);
    });
  }
}

function extractSummaryBundle() {
  const block1Start = app.indexOf('function normalizeSessionSummaryClientState(');
  const block1End = app.indexOf('\nfunction createTerminalTabSplitButton(', block1Start);
  assert.ok(block1Start >= 0 && block1End > block1Start, 'expected summary state block');

  const controlsStart = app.indexOf('\nfunction renderSessionSummaryControls(');
  assert.ok(controlsStart >= 0, 'expected renderSessionSummaryControls');
  const controlsEnd = app.indexOf('\n}\n', controlsStart);
  assert.ok(controlsEnd > controlsStart, 'expected end of renderSessionSummaryControls');
  const block2Start = controlsEnd + 3;
  const block2End = app.indexOf('\nfunction slashCommandName(', block2Start);
  assert.ok(block2End > block2Start, 'expected summary overlay/open block');

  const block3Start = app.indexOf('\nasync function openNativeSessionSummarySetupDialog(');
  const block3End = app.indexOf('\nasync function openNativeGitWorkflowSetupDialog(', block3Start);
  assert.ok(block3Start >= 0 && block3End > block3Start, 'expected summary setup dialog block');

  const stateStart = app.indexOf('let sessionSummaryOverlayTabId = null;');
  const stateEnd = app.indexOf('\nlet pathPickerState = null;', stateStart);
  assert.ok(stateStart >= 0 && stateEnd > stateStart, 'expected summary state declarations');

  return [
    app.slice(stateStart, stateEnd),
    app.slice(block1Start, block1End),
    app.slice(block2Start, block2End),
    app.slice(block3Start, block3End),
  ].join('\n\n');
}

function extractRealNativeDialogBundle() {
  const stateStart = app.indexOf('let nativeCommandTabId = null;');
  const stateEnd = app.indexOf('\nconst settingsResources =', stateStart);
  assert.ok(stateStart >= 0 && stateEnd > stateStart, 'expected native command dialog state declarations');

  const fnStart = app.indexOf('\nfunction openNativeCommandDialog(');
  const fnEnd = app.indexOf('\nfunction nativeCommandApi(', fnStart);
  assert.ok(fnStart >= 0 && fnEnd > fnStart, 'expected native command dialog open/close functions');

  const listenerStart = app.indexOf('elements.nativeCommandDialog.addEventListener("cancel",');
  const listenerEnd = app.indexOf('\nelements.undoToastButton?.addEventListener(', listenerStart);
  assert.ok(listenerStart >= 0 && listenerEnd > listenerStart, 'expected native command dialog cancel/close listeners');

  return [
    app.slice(stateStart, stateEnd),
    app.slice(fnStart, fnEnd),
    app.slice(listenerStart, listenerEnd),
  ].join('\n\n');
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

async function flushMicrotasks(turns = 12) {
  for (let i = 0; i < turns; i += 1) await Promise.resolve();
}

function makePrefsPayload({ configured = false, summary = null } = {}) {
  return {
    version: 1,
    preferences: {
      version: 1,
      configured,
      enabled: false,
      model: { provider: 'fake', modelId: 'fake-model', thinkingLevel: 'off' },
      prompts: { title: 'Create a bounded title', summary: 'Create a bounded Markdown summary' },
      input: { scope: 'text-and-tool-names' },
      context: { injectLatest: false },
      title: { enabled: true, minSettledTurns: 3 },
    },
    models: [{ provider: 'fake', id: 'fake-model', name: 'Fake Model', reasoning: false }],
    modelThinkingLevels: { 'fake/fake-model': ['off'] },
    disclosure: {
      scope: 'Active-branch user text, final assistant text, and tool names only.',
      cost: 'One configured-model request with no fallback.',
      persistence: 'Preferences and validated output are stored locally.',
    },
    summary,
  };
}

function makeGeneratedSummary(title = 'Validated fixture title', markdown = '## Goal\n\nSummary body.') {
  return {
    version: 1,
    status: 'success',
    configured: true,
    enabled: false,
    durable: false,
    title,
    summaryMarkdown: markdown,
    updatedAt: '2026-12-18T00:00:00.000Z',
  };
}

function createSummaryHarness({
  initialTabs = [
    {
      id: 'tab-inactive',
      title: 'Inactive thread',
      cwd: '/proj',
      createdAt: 1001,
      sessionId: 'sess-inactive-1',
      sessionFile: '/sessions/inactive-1.jsonl',
      organizationTarget: { kind: 'saved', path: '/sessions/inactive-1.jsonl', sessionId: 'sess-inactive-1' },
    },
    {
      id: 'tab-active',
      title: 'Active thread',
      cwd: '/proj',
      createdAt: 1002,
      sessionId: 'sess-active-1',
      sessionFile: '/sessions/active-1.jsonl',
      organizationTarget: { kind: 'saved', path: '/sessions/active-1.jsonl', sessionId: 'sess-active-1' },
    },
  ],
  initialActiveTabId = 'tab-active',
  initialDraftId = null,
  initialWorkspace = {
    boot: 'boot-1',
    catalogId: 'cat-1',
    workspaceId: 'ws-a',
    activationGeneration: 1,
    readOnly: false,
    status: 'ready',
  },
  apiHandler,
  confirmHandler,
  useRealNativeDialog = false,
} = {}) {
  const sessionContext = createSessionContext();
  if (initialActiveTabId) sessionContext.activate(initialActiveTabId);

  const tabScopedCleanups = [];
  const registerTabScoped = (target) => {
    tabScopedCleanups.push(target);
    return target;
  };
  const retireTab = (tabId) => {
    sessionContext.invalidate(tabId);
    for (const entry of tabScopedCleanups) {
      if (typeof entry === 'function') entry(tabId);
      else if (entry instanceof Map) entry.delete(tabId);
    }
  };

  class FakeHTMLElement {
    constructor(tag = 'div', className = '', text = '') {
      this.tagName = tag.toUpperCase();
      this.className = className;
      this.textContent = text;
      this.hidden = false;
      this.disabled = false;
      this.open = false;
      this.isConnected = true;
      this.dataset = {};
      this.attributes = new Map();
      this.children = [];
      this.listeners = new Map();
      this.focusCount = 0;
      this.groupKey = null;
      this.classList = {
        _set: new Set(String(className || '').split(/\s+/).filter(Boolean)),
        toggle(name, force) {
          if (force === undefined) {
            if (this._set.has(name)) this._set.delete(name);
            else this._set.add(name);
          } else if (force) this._set.add(name);
          else this._set.delete(name);
        },
        contains(name) { return this._set.has(name); },
      };
    }
    setAttribute(name, value) { this.attributes.set(name, String(value)); }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    removeAttribute(name) { this.attributes.delete(name); }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = [...nodes]; }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    dispatch(type, event = {}) {
      const list = this.listeners.get(type) || [];
      return Promise.all(list.map((fn) => fn(event)));
    }
    click() { return this.dispatch('click', {}); }
    focus() {
      this.focusCount += 1;
      document.activeElement = this;
    }
    closest(selector) {
      if (selector === '[data-group-key]' && this.groupKey) return { dataset: { groupKey: this.groupKey } };
      return null;
    }
    querySelector() { return null; }
    showModal() { this.open = true; }
    close() {
      const wasOpen = this.open;
      this.open = false;
      if (wasOpen && typeof this.onNativeCloseQueued === 'function') this.onNativeCloseQueued();
    }
  }

  const promptInput = new FakeHTMLElement('textarea');
  promptInput.id = 'promptInput';

  const tabButtons = new Map();
  const makeTabSummaryButton = (tabId, { groupKey = null } = {}) => {
    const btn = new FakeHTMLElement('button', 'terminal-tab-summary-button');
    btn.controlKey = `terminal-tab:${tabId}:summary`;
    btn.groupKey = groupKey;
    tabButtons.set(btn.controlKey, btn);
    return btn;
  };
  for (const tab of initialTabs) makeTabSummaryButton(tab.id);

  const openExtraDialogs = new Set();
  const nativeCommandDialog = new FakeHTMLElement('dialog');
  const queuedNativeCloseEvents = [];
  if (useRealNativeDialog) {
    nativeCommandDialog.onNativeCloseQueued = () => {
      queuedNativeCloseEvents.push(() => nativeCommandDialog.dispatch('close', {}));
    };
  }
  const sessionSummaryOverlay = new FakeHTMLElement('div');
  sessionSummaryOverlay.hidden = true;

  const elements = {
    nativeCommandDialog,
    nativeCommandTitle: new FakeHTMLElement('h2'),
    nativeCommandMessage: new FakeHTMLElement('p'),
    nativeCommandSearch: Object.assign(new FakeHTMLElement('input'), { value: '', placeholder: '', oninput: null }),
    nativeCommandBody: new FakeHTMLElement('div'),
    nativeCommandError: new FakeHTMLElement('div'),
    nativeCommandActions: new FakeHTMLElement('div'),
    sessionSummaryOverlay,
    sessionSummaryOverlayTitle: new FakeHTMLElement('h2'),
    sessionSummaryOverlayMeta: new FakeHTMLElement('div'),
    sessionSummaryOverlayStatus: new FakeHTMLElement('div'),
    sessionSummaryOverlayBody: new FakeHTMLElement('div'),
    sessionSummaryOverlayCopyButton: new FakeHTMLElement('button'),
    sessionSummaryOverlayRefreshButton: new FakeHTMLElement('button'),
    tabBar: {
      querySelectorAll(selector) {
        if (selector === 'button') return [...tabButtons.values()].filter((btn) => btn.isConnected);
        return [];
      },
    },
    promptInput,
  };

  const document = {
    activeElement: promptInput,
    querySelectorAll(selector) {
      if (selector === 'dialog[open]') {
        const list = [];
        if (nativeCommandDialog.open) list.push(nativeCommandDialog);
        for (const dlg of openExtraDialogs) {
          if (dlg.open) list.push(dlg);
        }
        return list;
      }
      return [];
    },
  };

  const requests = [];
  const appliedMetadata = [];
  const openedGroups = [];
  const draftConversations = {
    activeId: initialDraftId,
    select(id) { this.activeId = id || null; },
  };

  const context = {
    HTMLElement: FakeHTMLElement,
    document,
    elements,
    console,
    queueMicrotask,
    AbortSignal,
    SESSION_SUMMARY_PROTOCOL_VERSION: 1,
    SESSION_SUMMARY_MARKDOWN_MAX_CHARS: 16384,
    SESSION_SUMMARY_REQUEST_TIMEOUT_MS: 5000,
    SESSION_SUMMARY_PROMPT_MAX_CHARS: 8192,
    SETTINGS_THINKING_OPTIONS: ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
    tabs: initialTabs.map((t) => ({ ...t })),
    sessionContext,
    activeTabId: sessionContext.activeTabId,
    activeTabGeneration: sessionContext.generation,
    draftConversations,
    draftNavigationRevision: 0,
    activeDraftCwdValue: '/draft-cwd',
    activeDraftCwd() { return context.activeDraftCwdValue; },
    workspaceOrganizationContext: initialWorkspace ? { ...initialWorkspace } : null,
    serverBootIdentity: initialWorkspace?.boot || '',
    retiredBoots: new Set(),
    settingsResources: { close() {} },
    handleNativeSelectorSearchKeydown() {},
    ...(useRealNativeDialog ? {} : {
      nativeCommandTabId: null,
      nativeCommandDialogGeneration: 0,
      nativeSettingsDirty: false,
    }),
    nativeCommandBusy: false,
    registerTabScoped,
    activeTabContext(tabId = context.activeTabId) {
      return sessionContext.capture(tabId);
    },
    projectTargetFromContext(tabCtx = context.activeTabContext()) {
      const cwd = tabCtx.tabId
        ? (context.tabs.find((tab) => tab.id === tabCtx.tabId)?.cwd || '')
        : context.activeDraftCwd();
      return { ...tabCtx, lifetime: sessionContext.captureLifetime(tabCtx.tabId), cwd };
    },
    isAliveProjectTarget(target) {
      return sessionContext.isLifetimeCurrent(target?.lifetime)
        && context.tabs.some((tab) => tab.id === target.tabId && (tab.cwd || '') === target.cwd);
    },
    isCurrentTabContext(tabCtx) {
      return sessionContext.isCurrent(tabCtx);
    },
    isCurrentProjectTarget(target) {
      return context.isCurrentTabContext(target) && context.isAliveProjectTarget(target);
    },
    captureWorkspaceScopeGuard(org = context.workspaceOrganizationContext) {
      if (!org) {
        return Object.freeze({ supported: false, degraded: false, scopeKey: 'legacy', organization: null });
      }
      const scopeKey = `${org.boot}\u0000${org.catalogId}\u0000${org.workspaceId}\u0000${org.activationGeneration}`;
      return Object.freeze({
        supported: true,
        degraded: Boolean(org.readOnly || org.status === 'degraded'),
        scopeKey,
        organization: Object.freeze({ ...org }),
      });
    },
    isBrowserBootRetired(boot) {
      return Boolean(boot && context.retiredBoots.has(boot));
    },
    hasAvailableCommand(name, { tabId } = {}) {
      return Boolean(tabId && context.tabs.some((tab) => tab.id === tabId));
    },
    ...(useRealNativeDialog ? {} : {
      openNativeCommandDialog({ title, message = '' } = {}) {
        context.nativeCommandDialogGeneration += 1;
        const gen = context.nativeCommandDialogGeneration;
        context.nativeCommandBusy = false;
        context.nativeCommandTabId ||= context.activeTabId;
        elements.nativeCommandTitle.textContent = title || 'Pi command';
        elements.nativeCommandMessage.textContent = message;
        elements.nativeCommandBody.replaceChildren();
        elements.nativeCommandError.hidden = true;
        elements.nativeCommandError.textContent = '';
        elements.nativeCommandActions.replaceChildren();
        context.addNativeCommandAction('Cancel', context.closeNativeCommandDialog);
        if (!elements.nativeCommandDialog.open) elements.nativeCommandDialog.showModal();
        return gen;
      },
      closeNativeCommandDialog({ force = false } = {}) {
        if (context.nativeCommandBusy && !force) return;
        context.nativeCommandDialogGeneration += 1;
        if (elements.nativeCommandDialog.open) elements.nativeCommandDialog.close();
        context.nativeSettingsDirty = false;
        context.nativeCommandBusy = false;
        context.nativeCommandTabId = null;
      },
    }),
    setNativeCommandError(msg) {
      elements.nativeCommandError.textContent = msg || '';
      elements.nativeCommandError.hidden = !msg;
    },
    addNativeCommandAction(label, handler, className) {
      const btn = new FakeHTMLElement('button', className || '', label);
      btn.addEventListener('click', handler);
      elements.nativeCommandActions.append(btn);
      return btn;
    },
    renderNativeLoading(label = 'Loading…') {
      elements.nativeCommandBody.replaceChildren(new FakeHTMLElement('div', 'native-command-empty', label));
    },
    setNativeActionBusy(button, busy, label = 'Working…') {
      if (!button) return;
      if (!button.dataset.defaultLabel) button.dataset.defaultLabel = button.textContent || '';
      button.disabled = busy;
      button.textContent = busy ? label : button.dataset.defaultLabel;
    },
    gitWorkflowSetupModelKey(model) {
      return model?.provider && model?.id ? `${model.provider}/${model.id}` : '';
    },
    nativeSettingSelect(label, value, options) {
      const select = Object.assign(new FakeHTMLElement('select'), { value: String(value ?? ''), options: options || [] });
      return { select };
    },
    nativeSettingToggle(label, checked) {
      const input = Object.assign(new FakeHTMLElement('input'), { checked: Boolean(checked) });
      return { input };
    },
    nativeSettingTextarea(label, value) {
      const textarea = Object.assign(new FakeHTMLElement('textarea'), { value: String(value ?? '') });
      return { textarea };
    },
    replaceNativeSettingSelectOptions(select, levels, current) {
      const list = Array.isArray(levels) && levels.length ? levels : ['off'];
      select.value = list.includes(current) ? current : list[0];
    },
    nativeSettingsNote(title, text) { return new FakeHTMLElement('div', 'note', `${title}: ${text}`); },
    nativeSettingsSection(title, desc, controls) { return new FakeHTMLElement('section', 'section', title); },
    make(tag, className, text) { return new FakeHTMLElement(tag, className, text); },
    renderMarkdown(container, markdown) {
      container.replaceChildren(new FakeHTMLElement('div', 'markdown', markdown));
    },
    threadDisplayTitle(title) { return title || ''; },
    tabsSnapshotSignature(value) { return JSON.stringify(value); },
    renderSessionSummaryControls() {},
    scheduleTabsRender() {},
    applyTabMetadata(tab) {
      appliedMetadata.push(tab);
      const index = context.tabs.findIndex((item) => item.id === tab.id);
      if (index >= 0) context.tabs[index] = { ...context.tabs[index], ...tab };
      return true;
    },
    terminalTabControlKey(node) { return node?.controlKey || ''; },
    setOpenTerminalTabGroup(groupKey) { openedGroups.push(groupKey); },
    async appConfirm(opts) {
      if (typeof confirmHandler === 'function') return confirmHandler(opts);
      return true;
    },
    async api(path, options = {}) {
      const req = { path, method: options.method || 'GET', tabId: options.tabId ?? context.activeTabId, body: options.body };
      requests.push(req);
      if (typeof apiHandler === 'function') return apiHandler(req, options);
      if (path === '/api/session-summary/preferences' && req.method === 'GET') {
        return { data: makePrefsPayload({ configured: false }) };
      }
      if (path === '/api/session-summary/preferences' && req.method === 'PUT') {
        return { data: makePrefsPayload({ configured: true }) };
      }
      if (path === '/api/session-summary/generate' && req.method === 'POST') {
        return { data: { requested: true, summary: makeGeneratedSummary() } };
      }
      throw new Error(`Unexpected api call: ${req.method} ${path}`);
    },
    nativeCommandApi(path, options = {}) {
      const tabId = Object.hasOwn(options, 'tabId') ? options.tabId : (context.nativeCommandTabId || context.activeTabId);
      return context.api(path, { ...options, tabId });
    },
  };

  const vmSource = [
    useRealNativeDialog ? extractRealNativeDialogBundle() : '',
    extractSummaryBundle(),
    'globalThis.__summaryInternals = { getByTab: () => sessionSummaryByTab, getGenerationByTab: () => sessionSummaryGenerationByTab, getDialogGeneration: () => nativeCommandDialogGeneration };',
  ].filter(Boolean).join('\n\n');
  vm.runInNewContext(vmSource, context);

  return {
    context,
    sessionSummaryByTab: context.__summaryInternals.getByTab(),
    sessionSummaryGenerationByTab: context.__summaryInternals.getGenerationByTab(),
    getDialogGeneration: () => context.__summaryInternals.getDialogGeneration(),
    queuedNativeCloseEvents,
    async flushQueuedNativeCloseEvents() {
      const pending = queuedNativeCloseEvents.splice(0);
      for (const run of pending) await run();
      return pending.length;
    },
    async pressNativeDialogEscape() {
      let prevented = false;
      await nativeCommandDialog.dispatch('cancel', { preventDefault() { prevented = true; } });
      if (!prevented && nativeCommandDialog.open) nativeCommandDialog.close();
      return prevented;
    },
    elements,
    document,
    requests,
    appliedMetadata,
    openedGroups,
    tabButtons,
    promptInput,
    makeTabSummaryButton,
    retireTab,
    openExtraDialog() {
      const dlg = new FakeHTMLElement('dialog');
      dlg.open = true;
      openExtraDialogs.add(dlg);
      return dlg;
    },
    closeExtraDialog(dlg) {
      dlg.open = false;
      openExtraDialogs.delete(dlg);
    },
    activateTab(tabId) {
      const prev = context.activeTabId;
      if (tabId && draftConversations.activeId) draftConversations.select(null);
      if (prev !== (tabId || null)) context.closeSessionSummaryOverlay({ restoreFocus: false });
      const next = sessionContext.activate(tabId);
      context.activeTabId = next.tabId;
      context.activeTabGeneration = next.generation;
    },
    selectDraft(draftId) {
      context.draftNavigationRevision += 1;
      draftConversations.select(draftId);
      if (context.activeTabId !== null) context.closeSessionSummaryOverlay({ restoreFocus: false });
      const next = sessionContext.activate(null);
      context.activeTabId = next.tabId;
      context.activeTabGeneration = next.generation;
    },
    findAction(label) {
      return elements.nativeCommandActions.children.find((btn) => btn.textContent === label) || null;
    },
  };
}

test('intentional inactive tab summary setup stays scoped to inactive tab without activating it', async () => {
  const genDeferred = deferred();
  const h = createSummaryHarness({
    apiHandler: async (req) => {
      if (req.path === '/api/session-summary/preferences' && req.method === 'GET') {
        return { data: makePrefsPayload({ configured: false }) };
      }
      if (req.path === '/api/session-summary/preferences' && req.method === 'PUT') {
        return { data: makePrefsPayload({ configured: true }) };
      }
      if (req.path === '/api/session-summary/generate' && req.method === 'POST') {
        return genDeferred.promise;
      }
      throw new Error(`Unexpected ${req.method} ${req.path}`);
    },
  });

  const inactiveButton = h.tabButtons.get('terminal-tab:tab-inactive:summary');
  inactiveButton.focus();
  const focusBefore = inactiveButton.focusCount;

  await h.context.openSessionSummaryForTab('tab-inactive', { focusReturnKey: 'terminal-tab:tab-inactive:summary' });

  assert.equal(h.elements.nativeCommandDialog.open, true, 'setup dialog should open for intentional inactive tab');
  assert.equal(h.elements.nativeCommandTitle.textContent, '/summary-setup');
  assert.equal(h.context.activeTabId, 'tab-active', 'active tab must not switch');

  const saveBtn = h.findAction('Save and generate');
  assert.ok(saveBtn, 'Save and generate action should be rendered');
  const savePromise = saveBtn.click();
  await flushMicrotasks();

  assert.equal(h.elements.nativeCommandDialog.open, false);
  assert.equal(h.elements.sessionSummaryOverlay.hidden, false);
  assert.equal(h.context.activeTabId, 'tab-active');
  assert.equal(h.context.sessionSummaryStateForTab('tab-inactive')?.status, 'generating');
  assert.notEqual(h.context.sessionSummaryStateForTab('tab-active')?.status, 'generating');
  assert.deepEqual(
    h.requests.map((r) => `${r.method} ${r.path}?tab=${r.tabId}`),
    [
      'GET /api/session-summary/preferences?tab=tab-inactive',
      'PUT /api/session-summary/preferences?tab=tab-inactive',
      'POST /api/session-summary/generate?tab=tab-inactive',
    ],
  );

  genDeferred.resolve({ data: { requested: true, summary: makeGeneratedSummary('Inactive Title', '## Done') } });
  await savePromise;

  assert.equal(h.context.sessionSummaryStateForTab('tab-inactive')?.status, 'success');
  assert.equal(h.elements.sessionSummaryOverlayTitle.textContent, 'Inactive Title');
  assert.equal(h.context.activeTabId, 'tab-active');

  h.context.closeSessionSummaryOverlay();
  await flushMicrotasks();
  assert.equal(h.elements.sessionSummaryOverlay.hidden, true);
  assert.equal(inactiveButton.focusCount, focusBefore + 1, 'focus should return to inactive tab summary button');
  assert.equal(h.context.activeTabId, 'tab-active');
});

test('direct openNativeSessionSummarySetupDialog rejects accidental inactive target and preserves active /summary-setup', async () => {
  const h = createSummaryHarness();
  await h.context.openNativeSessionSummarySetupDialog({ tabId: 'tab-inactive' });
  assert.equal(h.elements.nativeCommandDialog.open, false, 'direct inactive setup call must be rejected');
  assert.equal(h.context.nativeCommandTabId, null);
  assert.equal(h.requests.length, 0);

  let savedPrefs = null;
  h.promptInput.focus();
  await h.context.openNativeSessionSummarySetupDialog({ onSaved: (prefs) => { savedPrefs = prefs; } });
  assert.equal(h.elements.nativeCommandDialog.open, true, 'active /summary-setup must open');
  assert.equal(h.context.nativeCommandTabId, 'tab-active');

  const saveBtn = h.findAction('Save and generate');
  assert.ok(saveBtn);
  await saveBtn.click();
  await flushMicrotasks();

  assert.equal(h.elements.nativeCommandDialog.open, false);
  assert.equal(h.elements.sessionSummaryOverlay.hidden, false);
  assert.equal(h.elements.sessionSummaryOverlayTitle.textContent, 'Validated fixture title');
  assert.ok(savedPrefs, 'onSaved should run for active /summary-setup');
  assert.deepEqual(
    h.requests.map((r) => `${r.method} ${r.path}?tab=${r.tabId}`),
    [
      'GET /api/session-summary/preferences?tab=tab-active',
      'PUT /api/session-summary/preferences?tab=tab-active',
      'POST /api/session-summary/generate?tab=tab-active',
    ],
  );
  const promptFocusBefore = h.promptInput.focusCount;
  h.context.closeSessionSummaryOverlay();
  await flushMicrotasks();
  assert.equal(h.promptInput.focusCount, promptFocusBefore + 1, 'active /summary-setup overlay close should return focus to promptInput');
});

for (const perturbation of ['closure', 'tab-reuse', 'in-place-replacement', 'navigation-aba', 'other-native-dialog', 'other-modal-dialog', 'workspace-drift', 'boot-retired']) {
  test(`inactive summary rejects delayed prefs response on ${perturbation}`, async () => {
    const prefsDeferred = deferred();
    const h = createSummaryHarness({
      apiHandler: async (req) => {
        if (req.path === '/api/session-summary/preferences' && req.method === 'GET') {
          return prefsDeferred.promise;
        }
        throw new Error(`Unexpected ${req.method} ${req.path}`);
      },
    });
    h.context.tabs.push({
      id: 'tab-other',
      title: 'Other thread',
      cwd: '/proj',
      createdAt: 1003,
      sessionId: 'sess-other-1',
      sessionFile: '/sessions/other-1.jsonl',
      organizationTarget: { kind: 'saved', path: '/sessions/other-1.jsonl', sessionId: 'sess-other-1' },
    });

    const openPromise = h.context.openSessionSummaryForTab('tab-inactive', { focusReturnKey: 'terminal-tab:tab-inactive:summary' });
    await flushMicrotasks();

    let extraDialog = null;
    if (perturbation === 'closure') {
      h.context.tabs = h.context.tabs.filter((t) => t.id !== 'tab-inactive');
      h.retireTab('tab-inactive');
    } else if (perturbation === 'tab-reuse') {
      h.retireTab('tab-inactive');
      h.context.tabs = h.context.tabs.map((t) => (t.id === 'tab-inactive'
        ? { ...t, createdAt: 9999, sessionId: 'sess-reused', sessionFile: '/sessions/reused.jsonl', organizationTarget: { kind: 'saved', path: '/sessions/reused.jsonl', sessionId: 'sess-reused' } }
        : t));
    } else if (perturbation === 'in-place-replacement') {
      h.context.tabs = h.context.tabs.map((t) => (t.id === 'tab-inactive'
        ? { ...t, sessionId: 'sess-replaced', sessionFile: '/sessions/replaced.jsonl', organizationTarget: { kind: 'saved', path: '/sessions/replaced.jsonl', sessionId: 'sess-replaced' } }
        : t));
    } else if (perturbation === 'navigation-aba') {
      h.activateTab('tab-other');
      h.activateTab('tab-active');
    } else if (perturbation === 'other-native-dialog') {
      h.context.openNativeCommandDialog({ title: '/model' });
    } else if (perturbation === 'other-modal-dialog') {
      extraDialog = h.openExtraDialog();
    } else if (perturbation === 'workspace-drift') {
      h.context.workspaceOrganizationContext = { ...h.context.workspaceOrganizationContext, workspaceId: 'ws-b', activationGeneration: 2 };
    } else if (perturbation === 'boot-retired') {
      h.context.retiredBoots.add('boot-1');
    }

    prefsDeferred.resolve({ data: makePrefsPayload({ configured: false }) });
    await openPromise;
    await flushMicrotasks();

    if (perturbation === 'other-native-dialog') {
      assert.equal(h.elements.nativeCommandDialog.open, true);
      assert.equal(h.elements.nativeCommandTitle.textContent, '/model', 'other native dialog must not be clobbered');
    } else {
      assert.equal(h.elements.nativeCommandDialog.open, false, `setup dialog must not open after ${perturbation}`);
    }
    if (extraDialog) assert.equal(extraDialog.open, true);
    assert.equal(h.elements.sessionSummaryOverlay.hidden, true);
    assert.equal(h.sessionSummaryByTab.has('tab-inactive'), false, `stale prefs must not write state after ${perturbation}`);
    assert.equal(h.requests.length, 1, 'no PUT or generate may fire');
  });
}

for (const stage of ['confirm', 'put']) {
  for (const perturbation of ['navigation', 'closure', 'tab-reuse', 'in-place-replacement', 'other-dialog', 'workspace-drift']) {
    test(`inactive setup aborts during ${stage} on ${perturbation} without save/generate/focus theft`, async () => {
      const confirmDeferred = deferred();
      const putDeferred = deferred();
      const h = createSummaryHarness({
        confirmHandler: () => (stage === 'confirm' ? confirmDeferred.promise : true),
        apiHandler: async (req) => {
          if (req.path === '/api/session-summary/preferences' && req.method === 'GET') {
            return { data: makePrefsPayload({ configured: false }) };
          }
          if (req.path === '/api/session-summary/preferences' && req.method === 'PUT') {
            return stage === 'put' ? putDeferred.promise : { data: makePrefsPayload({ configured: true }) };
          }
          if (req.path === '/api/session-summary/generate') {
            throw new Error('generate must not be called after drift');
          }
          throw new Error(`Unexpected ${req.method} ${req.path}`);
        },
      });
      h.context.tabs.push({
        id: 'tab-other',
        title: 'Other thread',
        cwd: '/proj',
        createdAt: 1003,
        sessionId: 'sess-other-1',
        sessionFile: '/sessions/other-1.jsonl',
        organizationTarget: { kind: 'saved', path: '/sessions/other-1.jsonl', sessionId: 'sess-other-1' },
      });

      const inactiveButton = h.tabButtons.get('terminal-tab:tab-inactive:summary');
      const focusBefore = inactiveButton.focusCount;
      await h.context.openSessionSummaryForTab('tab-inactive', { focusReturnKey: 'terminal-tab:tab-inactive:summary' });
      assert.equal(h.elements.nativeCommandDialog.open, true);

      const saveBtn = h.findAction('Save and generate');
      const savePromise = saveBtn.click();
      await flushMicrotasks();

      if (perturbation === 'navigation') {
        h.activateTab('tab-other');
      } else if (perturbation === 'closure') {
        h.context.tabs = h.context.tabs.filter((t) => t.id !== 'tab-inactive');
        h.retireTab('tab-inactive');
      } else if (perturbation === 'tab-reuse') {
        h.retireTab('tab-inactive');
        h.context.tabs = h.context.tabs.map((t) => (t.id === 'tab-inactive'
          ? { ...t, createdAt: 8888, sessionId: 'sess-reused', sessionFile: '/sessions/reused.jsonl', organizationTarget: { kind: 'saved', path: '/sessions/reused.jsonl', sessionId: 'sess-reused' } }
          : t));
      } else if (perturbation === 'in-place-replacement') {
        h.context.tabs = h.context.tabs.map((t) => (t.id === 'tab-inactive'
          ? { ...t, sessionId: 'sess-replaced', sessionFile: '/sessions/replaced.jsonl', organizationTarget: { kind: 'saved', path: '/sessions/replaced.jsonl', sessionId: 'sess-replaced' } }
          : t));
      } else if (perturbation === 'other-dialog') {
        h.context.openNativeCommandDialog({ title: '/settings' });
      } else if (perturbation === 'workspace-drift') {
        h.context.workspaceOrganizationContext = { ...h.context.workspaceOrganizationContext, workspaceId: 'ws-b', activationGeneration: 2 };
      }

      if (stage === 'confirm') confirmDeferred.resolve(true);
      else putDeferred.resolve({ data: makePrefsPayload({ configured: true }) });

      await savePromise;
      await flushMicrotasks();

      assert.equal(h.elements.sessionSummaryOverlay.hidden, true, 'overlay must stay hidden');
      assert.equal(inactiveButton.focusCount, focusBefore, 'focus must not be stolen');
      assert.equal(h.requests.some((r) => r.path === '/api/session-summary/generate'), false, 'generate must not fire');
      if (stage === 'confirm') {
        assert.equal(h.requests.some((r) => r.method === 'PUT'), false, 'PUT must not fire after drift during confirm');
      }
      if (perturbation === 'other-dialog') {
        assert.equal(h.elements.nativeCommandDialog.open, true, 'replacement native dialog must remain open');
        assert.equal(h.elements.nativeCommandTitle.textContent, '/settings');
      } else {
        assert.equal(h.elements.nativeCommandDialog.open, false, 'stale setup dialog should be closed');
      }
    });
  }
}

test('in-flight inactive generation does not mark a replaced/reused/drifted tab busy or write stale metadata', async () => {
  const genDeferred = deferred();
  const h = createSummaryHarness({
    apiHandler: async (req) => {
      if (req.path === '/api/session-summary/generate') return genDeferred.promise;
      throw new Error(`Unexpected ${req.method} ${req.path}`);
    },
  });

  const genPromise = h.context.requestSessionSummaryGeneration('tab-inactive', { refresh: true });
  await flushMicrotasks();
  assert.equal(h.context.sessionSummaryStateForTab('tab-inactive')?.status, 'generating');

  // In-place replacement of the inactive tab without even calling sessionContext.invalidate:
  h.context.tabs = h.context.tabs.map((t) => (t.id === 'tab-inactive'
    ? { ...t, sessionId: 'sess-new', sessionFile: '/sessions/new.jsonl', organizationTarget: { kind: 'saved', path: '/sessions/new.jsonl', sessionId: 'sess-new' } }
    : t));

  // Replacement tab must not inherit the predecessor's busy status.
  assert.notEqual(h.context.sessionSummaryStateForTab('tab-inactive')?.status, 'generating');

  genDeferred.resolve({
    data: {
      requested: true,
      summary: makeGeneratedSummary('Stale Title', '## Stale'),
      tab: { id: 'tab-inactive', title: 'Stale Title' },
    },
  });
  await genPromise;

  assert.equal(h.appliedMetadata.length, 0, 'stale tab metadata must not be applied');
  assert.equal(h.sessionSummaryByTab.has('tab-inactive'), false, 'stale generating state must be cleaned up');
});

for (const outcome of ['success', 'error']) {
  test(`reopened refresh deduplicates generation and clears placeholder on replacement (${outcome})`, async () => {
    const genDeferred = deferred();
    const h = createSummaryHarness({
      apiHandler: async (req) => {
        if (req.path === '/api/session-summary/preferences' && req.method === 'GET') {
          return { data: makePrefsPayload({ configured: true }) };
        }
        if (req.path === '/api/session-summary/generate' && req.method === 'POST') {
          return genDeferred.promise;
        }
        throw new Error(`Unexpected ${req.method} ${req.path}`);
      },
    });

    const firstOpen = h.context.openSessionSummaryForTab('tab-inactive', { refresh: true });
    await flushMicrotasks();
    assert.equal(h.context.sessionSummaryStateForTab('tab-inactive')?.status, 'generating');

    h.context.closeSessionSummaryOverlay();
    await h.context.openSessionSummaryForTab('tab-inactive', { refresh: true });
    assert.equal(
      h.requests.filter((r) => r.path === '/api/session-summary/generate').length,
      1,
      'second refresh before completion must deduplicate generation',
    );
    assert.equal(h.context.sessionSummaryStateForTab('tab-inactive')?.status, 'generating');

    h.context.tabs = h.context.tabs.map((t) => (t.id === 'tab-inactive'
      ? { ...t, sessionId: 'sess-new', sessionFile: '/sessions/new.jsonl', organizationTarget: { kind: 'saved', path: '/sessions/new.jsonl', sessionId: 'sess-new' } }
      : t));

    assert.notEqual(
      h.context.sessionSummaryStateForTab('tab-inactive')?.status,
      'generating',
      'replacement tab must not appear generating while prior request is pending',
    );

    if (outcome === 'error') {
      genDeferred.reject(new Error('Prior generation failed'));
    } else {
      genDeferred.resolve({
        data: {
          requested: true,
          summary: makeGeneratedSummary('Stale Title', '## Stale'),
          tab: { id: 'tab-inactive', title: 'Stale Title' },
        },
      });
    }
    await firstOpen;
    await flushMicrotasks();

    assert.notEqual(
      h.context.sessionSummaryStateForTab('tab-inactive')?.status,
      'generating',
      'replacement tab must not remain generating after prior request settles',
    );
    assert.equal(h.sessionSummaryByTab.has('tab-inactive'), false, 'stale generating placeholder must be removed');
    assert.equal(h.sessionSummaryGenerationByTab.has('tab-inactive'), false, 'pending generation must be cleared');
    assert.equal(h.appliedMetadata.length, 0, 'stale tab metadata must not be applied');
    assert.equal(h.elements.sessionSummaryOverlay.hidden, true, 'overlay owned by replaced tab must close');
  });

  test(`reopened refresh preserves authoritative replacement state and newer request on retired ${outcome}`, async () => {
    const gen1 = deferred();
    const h1 = createSummaryHarness({
      apiHandler: async (req) => {
        if (req.path === '/api/session-summary/preferences' && req.method === 'GET') {
          return { data: makePrefsPayload({ configured: true, summary: makeGeneratedSummary('Old Title', '## Old') }) };
        }
        if (req.path === '/api/session-summary/generate' && req.method === 'POST') {
          return gen1.promise;
        }
        throw new Error(`Unexpected ${req.method} ${req.path}`);
      },
    });

    const firstOpen = h1.context.openSessionSummaryForTab('tab-inactive', { refresh: true });
    await flushMicrotasks();
    h1.context.closeSessionSummaryOverlay();
    await h1.context.openSessionSummaryForTab('tab-inactive', { refresh: true });
    assert.equal(h1.requests.filter((r) => r.path === '/api/session-summary/generate').length, 1);

    h1.context.tabs = h1.context.tabs.map((t) => (t.id === 'tab-inactive'
      ? { ...t, sessionId: 'sess-new', sessionFile: '/sessions/new.jsonl', organizationTarget: { kind: 'saved', path: '/sessions/new.jsonl', sessionId: 'sess-new' } }
      : t));

    const authoritative = makeGeneratedSummary('Replacement Title', '## Replacement');
    h1.context.handleSessionSummaryEvent({ tabId: 'tab-inactive', summary: { ...authoritative, sessionId: 'sess-new' } });
    assert.equal(h1.context.sessionSummaryStateForTab('tab-inactive')?.status, 'success');
    assert.equal(h1.context.sessionSummaryStateForTab('tab-inactive')?.title, 'Replacement Title');

    if (outcome === 'error') gen1.reject(new Error('Retired error'));
    else gen1.resolve({ data: { requested: true, summary: makeGeneratedSummary('Stale Title', '## Stale') } });
    await firstOpen;
    await flushMicrotasks();

    assert.equal(h1.context.sessionSummaryStateForTab('tab-inactive')?.status, 'success');
    assert.equal(h1.context.sessionSummaryStateForTab('tab-inactive')?.title, 'Replacement Title');
    assert.equal(h1.context.sessionSummaryStateForTab('tab-inactive')?.summaryMarkdown, '## Replacement');
    assert.equal(h1.sessionSummaryGenerationByTab.has('tab-inactive'), false);

    // Newer request on the replacement tab must survive the retired request settling
    // without inheriting the predecessor's cached summary text.
    const genPrior = deferred();
    const genNewer = deferred();
    let prefsCalls = 0;
    let genCalls = 0;
    const h2 = createSummaryHarness({
      apiHandler: async (req) => {
        if (req.path === '/api/session-summary/preferences' && req.method === 'GET') {
          prefsCalls += 1;
          return {
            data: makePrefsPayload({
              configured: true,
              summary: prefsCalls === 1 ? makeGeneratedSummary('Old Title', '## Old') : null,
            }),
          };
        }
        if (req.path === '/api/session-summary/generate' && req.method === 'POST') {
          genCalls += 1;
          return genCalls === 1 ? genPrior.promise : genNewer.promise;
        }
        throw new Error(`Unexpected ${req.method} ${req.path}`);
      },
    });

    const priorOpen = h2.context.openSessionSummaryForTab('tab-inactive', { refresh: true });
    await flushMicrotasks();
    h2.context.closeSessionSummaryOverlay();
    await h2.context.openSessionSummaryForTab('tab-inactive', { refresh: true });
    assert.equal(genCalls, 1);

    h2.context.tabs = h2.context.tabs.map((t) => (t.id === 'tab-inactive'
      ? { ...t, sessionId: 'sess-new', sessionFile: '/sessions/new.jsonl', organizationTarget: { kind: 'saved', path: '/sessions/new.jsonl', sessionId: 'sess-new' } }
      : t));

    const newerOpen = h2.context.openSessionSummaryForTab('tab-inactive', { refresh: true });
    await flushMicrotasks();
    assert.equal(genCalls, 2, 'replacement tab must start its own generation');
    assert.equal(h2.context.sessionSummaryStateForTab('tab-inactive')?.status, 'generating');
    assert.equal(h2.context.sessionSummaryStateForTab('tab-inactive')?.summaryMarkdown, '', 'newer request must not inherit predecessor summary');

    if (outcome === 'error') genPrior.reject(new Error('Retired error'));
    else genPrior.resolve({ data: { requested: true, summary: makeGeneratedSummary('Stale Title', '## Stale') } });
    await priorOpen;
    await flushMicrotasks();

    assert.equal(h2.context.sessionSummaryStateForTab('tab-inactive')?.status, 'generating', 'newer request must stay generating');
    assert.equal(h2.sessionSummaryGenerationByTab.has('tab-inactive'), true, 'newer pending generation must remain registered');

    genNewer.resolve({ data: { requested: true, summary: makeGeneratedSummary('Newer Title', '## Newer') } });
    await newerOpen;
    await flushMicrotasks();

    assert.equal(h2.context.sessionSummaryStateForTab('tab-inactive')?.status, 'success');
    assert.equal(h2.context.sessionSummaryStateForTab('tab-inactive')?.title, 'Newer Title');
    assert.equal(h2.sessionSummaryGenerationByTab.has('tab-inactive'), false);
  });
}

for (const reason of ['in-place-replacement', 'tab-reuse-coalesced', 'workspace-drift', 'other-modal-dialog']) {
  test(`closing summary overlay does not steal focus or open groups after ${reason}`, async () => {
    const h = createSummaryHarness({
      apiHandler: async (req) => {
        if (req.path === '/api/session-summary/preferences' && req.method === 'GET') {
          return { data: makePrefsPayload({ configured: true, summary: makeGeneratedSummary('Existing') }) };
        }
        throw new Error(`Unexpected ${req.method} ${req.path}`);
      },
    });
    const inactiveBtn = h.tabButtons.get('terminal-tab:tab-inactive:summary');
    inactiveBtn.groupKey = 'group-1';
    const focusBefore = inactiveBtn.focusCount;

    await h.context.openSessionSummaryForTab('tab-inactive', { focusReturnKey: 'terminal-tab:tab-inactive:summary' });
    assert.equal(h.elements.sessionSummaryOverlay.hidden, false);

    if (reason === 'in-place-replacement') {
      h.context.tabs = h.context.tabs.map((t) => (t.id === 'tab-inactive'
        ? { ...t, sessionId: 'sess-replaced', sessionFile: '/sessions/replaced.jsonl', organizationTarget: { kind: 'saved', path: '/sessions/replaced.jsonl', sessionId: 'sess-replaced' } }
        : t));
    } else if (reason === 'tab-reuse-coalesced') {
      h.context.tabs = h.context.tabs.map((t) => (t.id === 'tab-inactive'
        ? { ...t, createdAt: 7777, sessionId: 'sess-reused', sessionFile: '/sessions/reused.jsonl', organizationTarget: { kind: 'saved', path: '/sessions/reused.jsonl', sessionId: 'sess-reused' } }
        : t));
    } else if (reason === 'workspace-drift') {
      h.context.workspaceOrganizationContext = { ...h.context.workspaceOrganizationContext, workspaceId: 'ws-b', activationGeneration: 2 };
    } else if (reason === 'other-modal-dialog') {
      h.openExtraDialog();
    }

    h.context.closeSessionSummaryOverlay();
    await flushMicrotasks();

    assert.equal(h.elements.sessionSummaryOverlay.hidden, true);
    assert.equal(inactiveBtn.focusCount, focusBefore, `focus must not be restored after ${reason}`);
    assert.equal(h.openedGroups.length, 0, `group must not open after ${reason}`);
  });
}

test('draft selection supports intentional inactive summary and rejects draft ABA switch', async () => {
  const prefsDeferred = deferred();
  const h = createSummaryHarness({
    initialActiveTabId: null,
    initialDraftId: 'draft-1',
    apiHandler: async (req) => {
      if (req.path === '/api/session-summary/preferences' && req.method === 'GET') {
        return prefsDeferred.promise;
      }
      throw new Error(`Unexpected ${req.method} ${req.path}`);
    },
  });

  const openPromise = h.context.openSessionSummaryForTab('tab-inactive', { focusReturnKey: 'terminal-tab:tab-inactive:summary' });
  await flushMicrotasks();
  h.selectDraft('draft-2');
  h.selectDraft('draft-1');
  prefsDeferred.resolve({ data: makePrefsPayload({ configured: false }) });
  await openPromise;
  await flushMicrotasks();

  assert.equal(h.elements.nativeCommandDialog.open, false, 'draft ABA switch must reject delayed inactive setup');

  const h2 = createSummaryHarness({
    initialActiveTabId: null,
    initialDraftId: 'draft-1',
  });
  await h2.context.openSessionSummaryForTab('tab-inactive', { focusReturnKey: 'terminal-tab:tab-inactive:summary' });
  assert.equal(h2.elements.nativeCommandDialog.open, true, 'inactive setup should work while staying on launching draft');
  assert.equal(h2.context.activeTabId, null);
  assert.equal(h2.context.draftConversations.activeId, 'draft-1');
});

for (const closeVia of ['cancel-button', 'escape', 'native-close']) {
  test(`immediate summary reopen after ${closeVia} survives queued dialog close event while preferences are in flight`, async () => {
    let prefsCall = 0;
    const secondPrefs = deferred();
    const h = createSummaryHarness({
      useRealNativeDialog: true,
      apiHandler: async (req) => {
        if (req.path === '/api/session-summary/preferences' && req.method === 'GET') {
          prefsCall += 1;
          if (prefsCall === 1) return { data: makePrefsPayload({ configured: false }) };
          if (prefsCall === 2) return secondPrefs.promise;
        }
        throw new Error(`Unexpected ${req.method} ${req.path}`);
      },
    });

    await h.context.openSessionSummaryForTab('tab-active', { focusReturnKey: 'terminal-tab:tab-active:summary' });
    assert.equal(h.elements.nativeCommandDialog.open, true);
    assert.equal(h.elements.nativeCommandTitle.textContent, '/summary-setup');

    if (closeVia === 'cancel-button') {
      const cancelBtn = h.findAction('Cancel');
      assert.ok(cancelBtn, 'Cancel action should exist');
      await cancelBtn.click();
    } else if (closeVia === 'escape') {
      await h.pressNativeDialogEscape();
    } else {
      h.elements.nativeCommandDialog.close();
    }
    assert.equal(h.elements.nativeCommandDialog.open, false);
    assert.equal(h.queuedNativeCloseEvents.length, 1, 'browser queues one async close event after dialog.close()');

    // Second click starts immediately, before the queued close event from the prior dismissal runs.
    const secondOpen = h.context.openSessionSummaryForTab('tab-active', { focusReturnKey: 'terminal-tab:tab-active:summary' });
    await flushMicrotasks();
    assert.equal(prefsCall, 2, 'second click should start a fresh preferences fetch');

    // Now the queued close event fires while the second preferences request is still in flight.
    assert.equal(await h.flushQueuedNativeCloseEvents(), 1);
    secondPrefs.resolve({ data: makePrefsPayload({ configured: false }) });
    await secondOpen;
    await flushMicrotasks();

    assert.equal(h.elements.nativeCommandDialog.open, true, `second click after ${closeVia} must reopen setup dialog`);
    assert.equal(h.elements.nativeCommandTitle.textContent, '/summary-setup');
    assert.equal(h.context.activeTabId, 'tab-active');
  });
}

test('real native dialog close ownership still rejects intervening other dialogs and duplicate summary launches', async () => {
  // 1. Opening and closing another native dialog while preferences are in flight must invalidate the stale summary launch.
  for (const dismissOther of ['cancel', 'escape']) {
    const prefs = deferred();
    const h = createSummaryHarness({
      useRealNativeDialog: true,
      apiHandler: async (req) => {
        if (req.path === '/api/session-summary/preferences' && req.method === 'GET') return prefs.promise;
        throw new Error(`Unexpected ${req.method} ${req.path}`);
      },
    });

    const staleOpen = h.context.openSessionSummaryForTab('tab-inactive', { focusReturnKey: 'terminal-tab:tab-inactive:summary' });
    await flushMicrotasks();

    h.context.openNativeCommandDialog({ title: '/model' });
    assert.equal(h.elements.nativeCommandDialog.open, true);
    if (dismissOther === 'cancel') {
      await h.findAction('Cancel').click();
    } else {
      await h.pressNativeDialogEscape();
    }
    await h.flushQueuedNativeCloseEvents();
    assert.equal(h.elements.nativeCommandDialog.open, false);

    prefs.resolve({ data: makePrefsPayload({ configured: false }) });
    await staleOpen;
    await flushMicrotasks();

    assert.equal(h.elements.nativeCommandDialog.open, false, `intervening /model (${dismissOther}) must still reject stale summary launch`);
    assert.equal(h.sessionSummaryByTab.has('tab-inactive'), false);
    assert.equal(h.context.activeTabId, 'tab-active');
  }

  // 2. Rapid duplicate summary clicks: first launch is superseded; only the second opens for its target.
  const firstPrefs = deferred();
  const secondPrefs = deferred();
  let call = 0;
  const hDup = createSummaryHarness({
    useRealNativeDialog: true,
    apiHandler: async (req) => {
      if (req.path === '/api/session-summary/preferences' && req.method === 'GET') {
        call += 1;
        return call === 1 ? firstPrefs.promise : secondPrefs.promise;
      }
      throw new Error(`Unexpected ${req.method} ${req.path}`);
    },
  });

  const first = hDup.context.openSessionSummaryForTab('tab-inactive', { focusReturnKey: 'terminal-tab:tab-inactive:summary' });
  await flushMicrotasks();
  const second = hDup.context.openSessionSummaryForTab('tab-active', { focusReturnKey: 'terminal-tab:tab-active:summary' });
  await flushMicrotasks();

  firstPrefs.resolve({ data: makePrefsPayload({ configured: false }) });
  await first;
  await flushMicrotasks();
  assert.equal(hDup.elements.nativeCommandDialog.open, false, 'superseded first click must not open setup');
  assert.equal(hDup.sessionSummaryByTab.has('tab-inactive'), false);

  secondPrefs.resolve({ data: makePrefsPayload({ configured: false }) });
  await second;
  await flushMicrotasks();
  assert.equal(hDup.elements.nativeCommandDialog.open, true, 'latest click must open setup');
  assert.equal(hDup.elements.nativeCommandTitle.textContent, '/summary-setup');
  assert.equal(hDup.context.activeTabId, 'tab-active');
});
