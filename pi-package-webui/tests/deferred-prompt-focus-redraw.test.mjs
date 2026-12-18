import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const appSource = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");

function extractFunction(name) {
  const start = appSource.search(new RegExp(`^(?:async )?function ${name}\\(`, "m"));
  assert.ok(start >= 0, `expected function ${name} in public/app.js`);
  const end = appSource.indexOf("\n}", start);
  assert.ok(end > start, `expected closing brace for ${name}`);
  return appSource.slice(start, end + 2);
}

const extracted = [
  "isMeaningfulConnectedFocus",
  "captureScopedControlContinuity",
  "restoreScopedControlContinuity",
  "terminalTabControlKey",
  "hasDistinctInteractiveFocus",
  "clearPendingPromptInputFocusTracking",
  "selectedTabSwitchControlKey",
  "tabSwitchControlSurfaceRoot",
  "captureSelectedTabSwitchFocus",
  "noteRedrawnPromptTabSwitchFocus",
  "isRedrawnSelectedTabSwitchFocus",
  "focusPromptInput",
].map(extractFunction).join("\n\n");

function createHarness() {
  const focusinListeners = new Set();
  const rafQueue = new Map();
  let nextRafId = 1;
  const promptFocusCalls = [];
  const promptFocusSuppressed = [];
  const mobileInputScrollSyncCalls = [];

  class FakeClassList {
    constructor(classes = []) {
      this._set = new Set(classes);
    }
    contains(name) { return this._set.has(name); }
    add(...names) { for (const name of names) this._set.add(name); }
    remove(...names) { for (const name of names) this._set.delete(name); }
  }

  class FakeHTMLElement {
    constructor({
      tagName = "DIV",
      id = "",
      classes = [],
      dataset = {},
      hidden = false,
      inert = false,
      disabled = false,
      parentElement = null,
      rootConnected = false,
    } = {}) {
      this.tagName = tagName;
      this.id = id;
      this.classList = new FakeClassList(classes);
      this.dataset = { ...dataset };
      this.hidden = hidden;
      this.inert = inert;
      this.disabled = disabled;
      this.parentElement = null;
      this.children = [];
      this._rootConnected = rootConnected;
      this.scrollTop = 0;
      this.scrollLeft = 0;
      this.scrollHeight = 0;
      this.clientHeight = 0;
      this.scrollWidth = 0;
      this.clientWidth = 0;
      if (parentElement) parentElement.append(this);
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur._rootConnected) return true;
        cur = cur.parentElement;
      }
      return false;
    }

    append(...nodes) {
      for (const node of nodes) {
        if (!node) continue;
        if (node.parentElement) {
          const siblings = node.parentElement.children;
          const idx = siblings.indexOf(node);
          if (idx >= 0) siblings.splice(idx, 1);
        }
        node.parentElement = this;
        this.children.push(node);
      }
    }

    replaceChildren(...nodes) {
      for (const child of this.children) {
        child.parentElement = null;
      }
      this.children = [];
      if (document.activeElement && !document.activeElement.isConnected) {
        document.activeElement = document.body;
      }
      this.append(...nodes);
    }

    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }

    matches(selector) {
      for (const part of selector.split(",").map((s) => s.trim())) {
        if (part === "[hidden]" && this.hidden) return true;
        if (part === "[inert]" && this.inert) return true;
        if (part === "[data-tab-id]" && this.dataset.tabId !== undefined) return true;
        if (part === "[data-draft-id]" && this.dataset.draftId !== undefined) return true;
        if (part === "[data-subagent-view-id]" && this.dataset.subagentViewId !== undefined) return true;
        if (part === "[data-group-key]" && this.dataset.groupKey !== undefined) return true;
        if (part === "button" && this.tagName === "BUTTON") return true;
      }
      return false;
    }

    closest(selector) {
      let cur = this;
      while (cur) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }

    querySelectorAll(selector) {
      const results = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (child.matches(selector)) results.push(child);
          walk(child);
        }
      };
      walk(this);
      return results;
    }

    focus() {
      if (!this.isConnected || this.disabled || this.closest("[hidden], [inert]")) return;
      const changed = document.activeElement !== this;
      document.activeElement = this;
      if (changed) {
        for (const listener of [...focusinListeners]) {
          listener({ target: this });
        }
      }
    }
  }

  class FakeHTMLInputElement extends FakeHTMLElement {
    constructor(opts = {}) {
      super({ tagName: "INPUT", ...opts });
      this.value = opts.value || "";
      this.selectionStart = 0;
      this.selectionEnd = 0;
      this.selectionDirection = "none";
    }
    setSelectionRange(start, end, direction = "none") {
      this.selectionStart = start;
      this.selectionEnd = end;
      this.selectionDirection = direction;
    }
  }

  class FakeHTMLTextAreaElement extends FakeHTMLInputElement {
    constructor(opts = {}) {
      super({ tagName: "TEXTAREA", ...opts });
    }
  }

  const documentElement = new FakeHTMLElement({ tagName: "HTML", rootConnected: true });
  const body = new FakeHTMLElement({ tagName: "BODY", parentElement: documentElement });
  const tabBar = new FakeHTMLElement({ tagName: "DIV", id: "tabBar", parentElement: body });
  const mobileSessionsList = new FakeHTMLElement({ tagName: "DIV", id: "mobileSessionsList", parentElement: body });
  const composerHost = new FakeHTMLElement({ tagName: "DIV", id: "composerHost", parentElement: body });
  const promptInput = new FakeHTMLTextAreaElement({ id: "promptInput", parentElement: composerHost });
  const abortButton = new FakeHTMLElement({ tagName: "BUTTON", id: "abortButton", parentElement: body });
  const fileTreeSearchInput = new FakeHTMLInputElement({ id: "fileTreeSearchInput", parentElement: body });
  const newTabMenu = new FakeHTMLElement({ tagName: "DIV", id: "newTabMenu", parentElement: body });

  let openModalDialog = null;

  const document = {
    documentElement,
    body,
    activeElement: body,
    visibilityState: "visible",
    addEventListener(type, fn) {
      if (type === "focusin") focusinListeners.add(fn);
    },
    removeEventListener(type, fn) {
      if (type === "focusin") focusinListeners.delete(fn);
    },
    querySelector(selector) {
      if (selector === "dialog[open]") return openModalDialog;
      return null;
    },
  };

  const elements = {
    tabBar,
    promptInput,
    abortButton,
    fileTreeSearchInput,
    newTabMenu,
    serverOfflinePanel: { hidden: true },
    dialog: { open: false },
    issueWizardDialog: { open: false },
    pathPickerDialog: { open: false },
    gitChangesDialog: { open: false },
    commandPaletteDialog: { open: false },
    editRetryDialog: { open: false },
    nativeCommandDialog: { open: false },
    remoteQrDialog: { open: false },
    appRunnerInfoDialog: { open: false },
    gitFooterVisibilityDialog: { open: false },
    statsOverlayDialog: { open: false },
    promptListDialog: { open: false },
    attachmentTextDialog: { open: false },
    skillEditorDialog: { open: false },
  };

  const state = {
    composerOwned: true,
    abortLongPressActive: false,
    mobileShellV2Active: false,
    mobileShellState: { route: "chat", surface: "none" },
    focusedShell: { active: true },
    focusedShellState: { destination: "conversation" },
  };

  const context = vm.createContext({
    HTMLElement: FakeHTMLElement,
    HTMLInputElement: FakeHTMLInputElement,
    HTMLTextAreaElement: FakeHTMLTextAreaElement,
    document,
    elements,
    requestAnimationFrame(fn) {
      const id = nextRafId++;
      rafQueue.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    setTimeout() { return 0; },
    clearTimeout() {},
    citations: {
      focus() {
        promptFocusCalls.push(true);
        promptFocusSuppressed.push(Boolean(vm.runInContext("suppressDeferredMobileFocusScroll", context)));
        promptInput.focus();
      },
    },
    syncMobileChatToBottomForInput() {
      mobileInputScrollSyncCalls.push({
        suppressed: Boolean(vm.runInContext("suppressDeferredMobileFocusScroll", context)),
      });
    },
    updateVisualViewportVars() {},
    isComposerInputOwned: () => state.composerOwned,
    isAbortLongPressActive: () => state.abortLongPressActive,
    isMobileShellV2Active: () => state.mobileShellV2Active,
    mobileShellElement: (id) => (id === "mobileSessionsList" ? mobileSessionsList : null),
    mobileShellState: state.mobileShellState,
    focusedShell: state.focusedShell,
    focusedShellState: state.focusedShellState,
    draftConversations: { activeId: null },
  });

  vm.runInContext(`
let activeTabId = "t2";
let activeTabGeneration = 2;
let activeSubagentTerminalId = null;
let draftNavigationRevision = 1;
let mobileNavigationSerial = 1;
let autoFollowChat = true;
let suppressDeferredMobileFocusScroll = false;
let restoringScopedControlContinuity = false;
let pendingPromptInputFocusFrame = null;
let pendingPromptInputSwitchFocus = null;
let pendingPromptInputFocusinCleanup = null;

${extracted}
`, context);

  function makeTabRow(root, tabId, { grouped = false, includeActions = true } = {}) {
    const row = new FakeHTMLElement({
      tagName: "DIV",
      classes: grouped ? ["terminal-tab-group-item"] : ["terminal-tab"],
      dataset: { tabId },
      parentElement: root,
    });
    const switchButton = new FakeHTMLElement({
      tagName: "BUTTON",
      classes: grouped ? ["terminal-tab-button", "terminal-tab-group-item-button"] : ["terminal-tab-button"],
      parentElement: row,
    });
    const controls = { row, switchButton };
    if (includeActions) {
      controls.summaryButton = new FakeHTMLElement({
        tagName: "BUTTON",
        classes: ["terminal-tab-summary-button"],
        parentElement: row,
      });
      controls.splitButton = new FakeHTMLElement({
        tagName: "BUTTON",
        classes: ["terminal-tab-split-button"],
        parentElement: row,
      });
      controls.closeButton = new FakeHTMLElement({
        tagName: "BUTTON",
        classes: ["terminal-tab-close"],
        parentElement: row,
      });
      controls.settlementButton = new FakeHTMLElement({
        tagName: "BUTTON",
        classes: ["terminal-tab-settlement-button"],
        parentElement: row,
      });
      controls.menuButton = new FakeHTMLElement({
        tagName: "BUTTON",
        dataset: { sidebarMenuTrigger: `tab:${tabId}` },
        parentElement: row,
      });
    }
    return controls;
  }

  function makeDraftRow(root, draftId) {
    const row = new FakeHTMLElement({
      tagName: "DIV",
      classes: ["terminal-tab", "terminal-tab-draft"],
      dataset: { draftId },
      parentElement: root,
    });
    const switchButton = new FakeHTMLElement({
      tagName: "BUTTON",
      classes: ["terminal-tab-button"],
      parentElement: row,
    });
    const closeButton = new FakeHTMLElement({
      tagName: "BUTTON",
      classes: ["terminal-tab-close"],
      parentElement: row,
    });
    return { row, switchButton, closeButton };
  }

  function redrawSurface(root, renderFn) {
    const contextKey = vm.runInContext(
      '`${activeTabId || draftConversations.activeId || ""}:${activeTabGeneration}:${activeSubagentTerminalId || ""}`',
      context,
    );
    const snapshot = context.captureScopedControlContinuity(root, contextKey, context.terminalTabControlKey);
    root.replaceChildren();
    const rendered = renderFn(root);
    context.restoreScopedControlContinuity(
      root,
      contextKey,
      snapshot,
      (key) => root.querySelectorAll("button").find((node) => context.terminalTabControlKey(node) === key),
    );
    return rendered;
  }

  function flushAnimationFrames() {
    const pending = [...rafQueue.entries()];
    rafQueue.clear();
    for (const [, fn] of pending) fn();
  }

  return {
    FakeHTMLElement,
    document,
    elements,
    tabBar,
    mobileSessionsList,
    composerHost,
    promptInput,
    abortButton,
    fileTreeSearchInput,
    state,
    promptFocusCalls,
    promptFocusSuppressed,
    mobileInputScrollSyncCalls,
    focusinListeners,
    setOpenModalDialog: (node) => { openModalDialog = node; },
    makeTabRow,
    makeDraftRow,
    redrawSurface,
    flushAnimationFrames,
    run: (code) => vm.runInContext(code, context),
  };
}

test("deferred prompt focus preserves composer focus when redraw replaces the same selected tab switch button", () => {
  // 1. Single redraw of selected live tab switch button in #tabBar.
  {
    const h = createHarness();
    const initial = h.makeTabRow(h.tabBar, "t2");
    initial.switchButton.focus();

    h.run("focusPromptInput({ defer: true })");
    assert.equal(h.focusinListeners.size, 1, "tracks user focusin only while frame is pending");

    const redrawn = h.redrawSurface(h.tabBar, (root) => h.makeTabRow(root, "t2"));
    assert.equal(initial.switchButton.isConnected, false, "scheduled switch button detached on redraw");
    assert.equal(h.document.activeElement, redrawn.switchButton, "continuity restored focus to replacement switch button");

    h.flushAnimationFrames();
    assert.equal(h.promptFocusCalls.length, 1);
    assert.equal(h.document.activeElement, h.promptInput, "composer receives deferred focus after same-tab redraw");
    assert.equal(h.focusinListeners.size, 0, "temporary focusin listener cleaned up after frame runs");
  }

  // 2. Multiple consecutive redraws before rAF fires.
  {
    const h = createHarness();
    const first = h.makeTabRow(h.tabBar, "t2");
    first.switchButton.focus();

    h.run("focusPromptInput({ defer: true })");
    const second = h.redrawSurface(h.tabBar, (root) => h.makeTabRow(root, "t2"));
    const third = h.redrawSurface(h.tabBar, (root) => h.makeTabRow(root, "t2"));
    assert.equal(h.document.activeElement, third.switchButton);
    assert.equal(second.switchButton.isConnected, false);

    h.flushAnimationFrames();
    assert.equal(h.document.activeElement, h.promptInput, "composer receives deferred focus across chained redraws");
    assert.equal(h.focusinListeners.size, 0);
  }

  // 3. Grouped tab switch button (.terminal-tab-button.terminal-tab-group-item-button) redraw.
  {
    const h = createHarness();
    const initial = h.makeTabRow(h.tabBar, "t2", { grouped: true });
    initial.switchButton.focus();

    h.run("focusPromptInput({ defer: true })");
    const redrawn = h.redrawSurface(h.tabBar, (root) => h.makeTabRow(root, "t2", { grouped: true }));
    assert.equal(h.document.activeElement, redrawn.switchButton);

    h.flushAnimationFrames();
    assert.equal(h.document.activeElement, h.promptInput, "grouped tab switch button redraw preserves composer focus");
  }

  // 4. Selected client draft switch button redraw.
  {
    const h = createHarness();
    h.run('activeTabId = null; draftConversations.activeId = "draft-1";');
    const initial = h.makeDraftRow(h.tabBar, "draft-1");
    initial.switchButton.focus();

    h.run("focusPromptInput({ defer: true })");
    const redrawn = h.redrawSurface(h.tabBar, (root) => h.makeDraftRow(root, "draft-1"));
    assert.equal(h.document.activeElement, redrawn.switchButton);

    h.flushAnimationFrames();
    assert.equal(h.document.activeElement, h.promptInput, "selected draft switch redraw preserves composer focus");
  }

  // 5. Synchronous focusPromptInput cancels any pending frame and cleans up tracking listener.
  {
    const h = createHarness();
    const initial = h.makeTabRow(h.tabBar, "t2");
    initial.switchButton.focus();

    h.run("focusPromptInput({ defer: true })");
    assert.equal(h.focusinListeners.size, 1);
    h.run("focusPromptInput({ defer: false })");
    assert.equal(h.focusinListeners.size, 0);
    assert.equal(h.document.activeElement, h.promptInput);
  }
});

test("deferred prompt focus does not override user focus on another tab or another action on the same tab", () => {
  // 1. User moves focus to another tab button before rAF (with and without redraw).
  for (const withRedraw of [false, true]) {
    const h = createHarness();
    const tab2 = h.makeTabRow(h.tabBar, "t2");
    const tab3 = h.makeTabRow(h.tabBar, "t3");
    tab2.switchButton.focus();

    h.run("focusPromptInput({ defer: true })");
    tab3.switchButton.focus();
    let expected = tab3.switchButton;
    if (withRedraw) {
      const rendered = h.redrawSurface(h.tabBar, (root) => ({
        t2: h.makeTabRow(root, "t2"),
        t3: h.makeTabRow(root, "t3"),
      }));
      expected = rendered.t3.switchButton;
    }

    h.flushAnimationFrames();
    assert.equal(h.promptFocusCalls.length, 0, `must not focus composer when another tab is focused (withRedraw=${withRedraw})`);
    assert.equal(h.document.activeElement, expected);
  }

  // 2. User moves focus to a different action button on the SAME selected tab (summary, split, close, settlement, menu).
  for (const actionProp of ["summaryButton", "splitButton", "closeButton", "settlementButton", "menuButton"]) {
    const h = createHarness();
    const tab2 = h.makeTabRow(h.tabBar, "t2");
    tab2.switchButton.focus();

    h.run("focusPromptInput({ defer: true })");
    tab2[actionProp].focus();
    const redrawn = h.redrawSurface(h.tabBar, (root) => h.makeTabRow(root, "t2"));
    assert.equal(h.document.activeElement, redrawn[actionProp]);

    h.flushAnimationFrames();
    assert.equal(h.promptFocusCalls.length, 0, `must not steal focus from same-tab ${actionProp}`);
    assert.equal(h.document.activeElement, redrawn[actionProp]);
  }

  // 3. User moves focus away to Stop button, redraw detaches scheduled tab button, then user manually focuses redrawn same-tab button.
  {
    const h = createHarness();
    const initial = h.makeTabRow(h.tabBar, "t2");
    initial.switchButton.focus();

    h.run("focusPromptInput({ defer: true })");
    h.abortButton.focus();
    const redrawn = h.redrawSurface(h.tabBar, (root) => h.makeTabRow(root, "t2"));
    redrawn.switchButton.focus();

    h.flushAnimationFrames();
    assert.equal(h.promptFocusCalls.length, 0, "manual re-focus onto redrawn button after focusing another control must not be overridden");
    assert.equal(h.document.activeElement, redrawn.switchButton);
  }

  // 4. Redraw restores same-tab button, then user moves focus away and back before rAF.
  {
    const h = createHarness();
    const initial = h.makeTabRow(h.tabBar, "t2");
    initial.switchButton.focus();

    h.run("focusPromptInput({ defer: true })");
    const redrawn = h.redrawSurface(h.tabBar, (root) => h.makeTabRow(root, "t2"));
    h.abortButton.focus();
    redrawn.switchButton.focus();

    h.flushAnimationFrames();
    assert.equal(h.promptFocusCalls.length, 0, "focus away-and-back invalidates redraw continuity exemption");
    assert.equal(h.document.activeElement, redrawn.switchButton);
  }

  // 5. Scheduled activeElement was document.body, then user focuses the selected tab switch button (even across redraw).
  {
    const h = createHarness();
    const initial = h.makeTabRow(h.tabBar, "t2");
    h.document.activeElement = h.document.body;

    h.run("focusPromptInput({ defer: true })");
    initial.switchButton.focus();
    const redrawn = h.redrawSurface(h.tabBar, (root) => h.makeTabRow(root, "t2"));

    h.flushAnimationFrames();
    assert.equal(h.promptFocusCalls.length, 0, "user-initiated tab focus after body-scheduled defer must not be overridden");
    assert.equal(h.document.activeElement, redrawn.switchButton);
  }

  // 6. Scheduled activeElement was an UNSELECTED tab's switch button, then redraw replaces it.
  {
    const h = createHarness();
    const tab1 = h.makeTabRow(h.tabBar, "t1");
    h.makeTabRow(h.tabBar, "t2");
    tab1.switchButton.focus();

    h.run("focusPromptInput({ defer: true })");
    const rendered = h.redrawSurface(h.tabBar, (root) => ({
      t1: h.makeTabRow(root, "t1"),
      t2: h.makeTabRow(root, "t2"),
    }));

    h.flushAnimationFrames();
    assert.equal(h.promptFocusCalls.length, 0, "redrawn unselected tab button must not be treated as selected tab switch");
    assert.equal(h.document.activeElement, rendered.t1.switchButton);
  }

  // 7. Scheduled button remains connected while another matching switch button gains focus.
  {
    const h = createHarness();
    const first = h.makeTabRow(h.tabBar, "t2");
    const duplicate = h.makeTabRow(h.tabBar, "t2");
    first.switchButton.focus();

    h.run("focusPromptInput({ defer: true })");
    duplicate.switchButton.focus();

    h.flushAnimationFrames();
    assert.equal(h.promptFocusCalls.length, 0, "connected scheduled button with focus on another node must be treated as distinct focus");
    assert.equal(h.document.activeElement, duplicate.switchButton);
  }
});

test("deferred prompt focus still yields to Stop holds, mobile Project Files search, surface/context changes, stale navigation, and overlays", () => {
  // 1. Pending Stop hold blocks deferred prompt focus even after selected tab redraw.
  {
    const h = createHarness();
    const initial = h.makeTabRow(h.tabBar, "t2");
    initial.switchButton.focus();

    h.run("focusPromptInput({ defer: true })");
    const redrawn = h.redrawSurface(h.tabBar, (root) => h.makeTabRow(root, "t2"));
    h.state.abortLongPressActive = true;

    h.flushAnimationFrames();
    assert.equal(h.promptFocusCalls.length, 0, "active Stop hold blocks deferred prompt focus");
    assert.equal(h.document.activeElement, redrawn.switchButton);
  }

  // 2. Direct focus on Stop button blocks deferred prompt focus.
  {
    const h = createHarness();
    const initial = h.makeTabRow(h.tabBar, "t2");
    initial.switchButton.focus();

    h.run("focusPromptInput({ defer: true })");
    h.abortButton.focus();

    h.flushAnimationFrames();
    assert.equal(h.promptFocusCalls.length, 0);
    assert.equal(h.document.activeElement, h.abortButton);
  }

  // 3. Mobile Project Files search focus blocks deferred prompt focus.
  {
    const h = createHarness();
    const initial = h.makeTabRow(h.tabBar, "t2");
    initial.switchButton.focus();

    h.run("focusPromptInput({ defer: true })");
    h.state.mobileShellV2Active = true;
    h.state.mobileShellState.route = "project";
    h.fileTreeSearchInput.focus();

    h.flushAnimationFrames();
    assert.equal(h.promptFocusCalls.length, 0);
    assert.equal(h.document.activeElement, h.fileTreeSearchInput);
  }

  // 4. Cross-surface switch (#tabBar -> #mobileSessionsList) or shell destination change blocks redraw match.
  {
    const h = createHarness();
    const initial = h.makeTabRow(h.tabBar, "t2");
    initial.switchButton.focus();

    h.run("focusPromptInput({ defer: true })");
    h.tabBar.replaceChildren();
    const mobileRow = h.makeTabRow(h.mobileSessionsList, "t2");
    mobileRow.switchButton.focus();

    h.flushAnimationFrames();
    assert.equal(h.promptFocusCalls.length, 0, "different surface root cannot satisfy redraw match");
    assert.equal(h.document.activeElement, mobileRow.switchButton);
  }
  {
    const h = createHarness();
    const initial = h.makeTabRow(h.tabBar, "t2");
    initial.switchButton.focus();

    h.run("focusPromptInput({ defer: true })");
    const redrawn = h.redrawSurface(h.tabBar, (root) => h.makeTabRow(root, "t2"));
    h.state.focusedShellState.destination = "settings";

    h.flushAnimationFrames();
    assert.equal(h.promptFocusCalls.length, 0, "focused shell destination change blocks redraw match");
    assert.equal(h.document.activeElement, redrawn.switchButton);
  }

  // 5. Stale navigation checks (tabId, generation, draftId, draftRevision, mobileNavigationSerial).
  for (const mutation of [
    'activeTabId = "t3";',
    'activeTabGeneration += 1;',
    'draftConversations.activeId = "draft-2";',
    'draftNavigationRevision += 1;',
    'mobileNavigationSerial += 1;',
  ]) {
    const h = createHarness();
    const initial = h.makeTabRow(h.tabBar, "t2");
    initial.switchButton.focus();

    h.run("focusPromptInput({ defer: true })");
    const redrawn = h.redrawSurface(h.tabBar, (root) => h.makeTabRow(root, "t2"));
    h.run(mutation);

    h.flushAnimationFrames();
    assert.equal(h.promptFocusCalls.length, 0, `stale navigation (${mutation}) must block deferred prompt focus`);
    assert.equal(h.document.activeElement, redrawn.switchButton);
  }

  // 6. Overlays, hidden/inert composer, and hidden document block deferred prompt focus even after redraw.
  for (const [label, applyOverlay] of [
    ["open dialog[open]", (h) => h.setOpenModalDialog(new h.FakeHTMLElement({ tagName: "DIALOG" }))],
    ["commandPaletteDialog.open", (h) => { h.elements.commandPaletteDialog.open = true; }],
    ["file-viewer-open body class", (h) => { h.document.body.classList.add("file-viewer-open"); }],
    ["serverOfflinePanel visible", (h) => { h.elements.serverOfflinePanel.hidden = false; }],
    ["inert composer host", (h) => { h.composerHost.inert = true; }],
    ["hidden document", (h) => { h.document.visibilityState = "hidden"; }],
  ]) {
    const h = createHarness();
    const initial = h.makeTabRow(h.tabBar, "t2");
    initial.switchButton.focus();

    h.run("focusPromptInput({ defer: true })");
    const redrawn = h.redrawSurface(h.tabBar, (root) => h.makeTabRow(root, "t2"));
    applyOverlay(h);

    h.flushAnimationFrames();
    assert.equal(h.promptFocusCalls.length, 0, `${label} must block deferred prompt focus`);
    assert.equal(h.document.activeElement, redrawn.switchButton);
  }
});

test("deferred prompt focus preserves paused mobile scroll versus normal following without leaking suppression", () => {
  // 1. Normal following (autoFollowChat = true) focuses composer after redraw and runs mobile input scroll sync unsuppressed.
  {
    const h = createHarness();
    const initial = h.makeTabRow(h.tabBar, "t2");
    initial.switchButton.focus();

    let focusinSuppressed = null;
    h.document.addEventListener("focusin", (event) => {
      if (event.target === h.promptInput) {
        focusinSuppressed = h.run("suppressDeferredMobileFocusScroll");
      }
    });

    h.run("focusPromptInput({ defer: true })");
    h.redrawSurface(h.tabBar, (root) => h.makeTabRow(root, "t2"));
    h.flushAnimationFrames();

    assert.equal(h.document.activeElement, h.promptInput, "composer receives deferred focus while following");
    assert.deepEqual(h.promptFocusSuppressed, [false], "mobile scroll sync is not suppressed while auto-following");
    assert.equal(focusinSuppressed, false, "promptInput focusin observes unsuppressed mobile scroll state while following");
    assert.deepEqual(h.mobileInputScrollSyncCalls, [{ suppressed: false }], "mobile input scroll sync runs when following");
    assert.equal(h.run("suppressDeferredMobileFocusScroll"), false);
  }

  // 2. Paused reader (autoFollowChat = false) still focuses composer after redraw while suppressing mobile scroll sync cleanly.
  for (const pauseTiming of ["before-schedule", "before-raf"]) {
    const h = createHarness();
    const initial = h.makeTabRow(h.tabBar, "t2");
    initial.switchButton.focus();

    let focusinSuppressed = null;
    h.document.addEventListener("focusin", (event) => {
      if (event.target === h.promptInput) {
        focusinSuppressed = h.run("suppressDeferredMobileFocusScroll");
      }
    });

    if (pauseTiming === "before-schedule") h.run("autoFollowChat = false;");
    h.run("focusPromptInput({ defer: true })");
    h.redrawSurface(h.tabBar, (root) => h.makeTabRow(root, "t2"));
    if (pauseTiming === "before-raf") h.run("autoFollowChat = false;");
    h.flushAnimationFrames();

    assert.equal(h.document.activeElement, h.promptInput, `composer still focuses when paused (${pauseTiming})`);
    assert.deepEqual(h.promptFocusSuppressed, [true], `citations.focus observes active suppression when paused (${pauseTiming})`);
    assert.equal(focusinSuppressed, true, `promptInput focusin observes active suppression when paused (${pauseTiming})`);
    assert.equal(h.mobileInputScrollSyncCalls.length, 0, `paused deferred focus skips mobile scroll sync (${pauseTiming})`);
    assert.equal(h.run("suppressDeferredMobileFocusScroll"), false, `suppression resets after frame (${pauseTiming})`);
  }

  // 3. Suppression does not leak to subsequent synchronous or following deferred focus calls.
  {
    const h = createHarness();
    const initial = h.makeTabRow(h.tabBar, "t2");
    initial.switchButton.focus();

    h.run("autoFollowChat = false; focusPromptInput({ defer: true });");
    h.redrawSurface(h.tabBar, (root) => h.makeTabRow(root, "t2"));
    h.flushAnimationFrames();
    assert.equal(h.mobileInputScrollSyncCalls.length, 0);
    assert.equal(h.run("suppressDeferredMobileFocusScroll"), false);

    // Explicit synchronous focus still syncs even while autoFollowChat is false.
    h.document.activeElement = h.document.body;
    h.run("focusPromptInput({ defer: false })");
    assert.equal(h.document.activeElement, h.promptInput);
    assert.deepEqual(h.promptFocusSuppressed, [true, false]);
    assert.deepEqual(h.mobileInputScrollSyncCalls, [{ suppressed: false }]);
    assert.equal(h.run("suppressDeferredMobileFocusScroll"), false);

    // Subsequent deferred focus after resuming auto-follow runs unsuppressed.
    const row = h.redrawSurface(h.tabBar, (root) => h.makeTabRow(root, "t2"));
    row.switchButton.focus();
    h.run("autoFollowChat = true; focusPromptInput({ defer: true });");
    h.redrawSurface(h.tabBar, (root) => h.makeTabRow(root, "t2"));
    h.flushAnimationFrames();
    assert.equal(h.document.activeElement, h.promptInput);
    assert.deepEqual(h.promptFocusSuppressed, [true, false, false]);
    assert.deepEqual(h.mobileInputScrollSyncCalls, [{ suppressed: false }, { suppressed: false }]);
    assert.equal(h.run("suppressDeferredMobileFocusScroll"), false);
  }

  // 4. Fallback promptInput.focus() and thrown focus errors still restore suppressDeferredMobileFocusScroll.
  {
    const h = createHarness();
    const initial = h.makeTabRow(h.tabBar, "t2");
    initial.switchButton.focus();

    let fallbackFocusinSuppressed = null;
    h.document.addEventListener("focusin", (event) => {
      if (event.target === h.promptInput) {
        fallbackFocusinSuppressed = h.run("suppressDeferredMobileFocusScroll");
      }
    });
    h.run('citations.focus = () => { throw new Error("citations unavailable"); };');
    h.run("autoFollowChat = false; focusPromptInput({ defer: true });");
    h.redrawSurface(h.tabBar, (root) => h.makeTabRow(root, "t2"));
    h.flushAnimationFrames();

    assert.equal(h.document.activeElement, h.promptInput, "fallback focus still lands on composer");
    assert.equal(fallbackFocusinSuppressed, true, "fallback focus still runs under paused scroll suppression");
    assert.equal(h.mobileInputScrollSyncCalls.length, 0);
    assert.equal(h.run("suppressDeferredMobileFocusScroll"), false, "suppression does not leak after fallback focus");
  }
  {
    const h = createHarness();
    const initial = h.makeTabRow(h.tabBar, "t2");
    initial.switchButton.focus();
    h.run('citations.focus = () => { throw new Error("citations failed"); };');
    h.promptInput.focus = () => { throw new Error("prompt focus failed"); };

    h.run("autoFollowChat = false; focusPromptInput({ defer: true });");
    h.redrawSurface(h.tabBar, (root) => h.makeTabRow(root, "t2"));
    assert.throws(() => h.flushAnimationFrames(), /prompt focus failed/);
    assert.equal(h.mobileInputScrollSyncCalls.length, 0);
    assert.equal(h.run("suppressDeferredMobileFocusScroll"), false, "suppression does not leak when focus throws");
  }
});
