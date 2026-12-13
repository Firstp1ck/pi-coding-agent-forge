import assert from "node:assert/strict";
import { createTabScopedRegistry } from "../public/tab-scoped-state.mjs";
import {
  GIT_FOOTER_PAYLOAD_REQUEST_TIMEOUT_MS,
  GIT_FOOTER_PAYLOAD_SETTLEMENT_TIMEOUT_MS,
  GIT_FOOTER_WEBUI_PAYLOAD_CACHE_KEY,
  GIT_FOOTER_WEBUI_PAYLOAD_TYPE,
  GIT_FOOTER_WEBUI_PAYLOAD_VERSION,
  GIT_FOOTER_WEBUI_STATUS_KEY,
  applyFooterUsageWindows,
  createGitFooterController,
  footerBranchOptionDetail,
  footerBranchOptionLabel,
  footerBranchPickerRenderKeyForState,
  footerBranchSwitchAvailability,
  footerGitBranchKey,
  gitFailureDisplayText,
  gitFooterChipShapeKey,
  gitFooterPayloadTooltip,
  gitFooterRelevantStateChanged,
  gitFooterSyncAction,
  gitFooterSyncCounts,
  gitFooterTooltipAlign,
  isRedundantFooterTooltipTitle,
  normalizeFooterGitBranches,
  normalizeFooterPayloadChip,
  normalizeFooterProviderUsage,
  parseGitFooterWebuiPayloadRaw,
  setMiddleTruncatedText,
  splitMiddleTruncationText,
} from "../public/git-footer-controller.mjs";

// Minimal deterministic DOM stub for Node-only behavioral testing.
class FakeClassList {
  constructor(initial = "") {
    this._set = new Set(String(initial || "").split(/\s+/).filter(Boolean));
  }
  add(...tokens) { for (const t of tokens) if (t) this._set.add(t); }
  remove(...tokens) { for (const t of tokens) this._set.delete(t); }
  contains(token) { return this._set.has(token); }
  toggle(token, force) {
    if (force === undefined) {
      if (this._set.has(token)) { this._set.delete(token); return false; }
      this._set.add(token);
      return true;
    }
    if (force) this._set.add(token);
    else this._set.delete(token);
    return !!force;
  }
  toString() { return [...this._set].join(" "); }
}

class FakeElement {
  constructor(tagName = "div") {
    this.tagName = String(tagName).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.attributes = new Map();
    this.dataset = {};
    this.listeners = new Map();
    this.styleMap = new Map();
    this.style = {
      setProperty: (k, v) => this.styleMap.set(k, String(v)),
      getPropertyValue: (k) => this.styleMap.get(k) || "",
      removeProperty: (k) => this.styleMap.delete(k),
      left: "",
      top: "",
    };
    this.classList = new FakeClassList();
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.open = false;
    this.type = "";
    this.value = "";
    this.title = "";
    this.id = "";
    this.tabIndex = 0;
    this._textContent = "";
    this.isConnected = true;
    this.focused = false;
  }
  get className() { return this.classList.toString(); }
  set className(val) { this.classList = new FakeClassList(val); }
  get textContent() {
    if (this.children.length > 0) return this.children.map((c) => c.textContent).join("");
    return this._textContent;
  }
  set textContent(val) {
    this.children = [];
    this._textContent = String(val ?? "");
  }
  append(...nodes) {
    for (const node of nodes) {
      if (node == null) continue;
      if (typeof node === "string") {
        this._textContent += node;
      } else {
        node.parentNode = this;
        this.children.push(node);
      }
    }
  }
  replaceChildren(...nodes) {
    this.children = [];
    this._textContent = "";
    this.append(...nodes);
  }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
  removeAttribute(name) { this.attributes.delete(name); }
  hasAttribute(name) { return this.attributes.has(name); }
  addEventListener(type, handler) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(handler);
  }
  dispatch(type, event = {}) {
    const ev = {
      type,
      target: this,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.propagationStopped = true; },
      ...event,
    };
    for (const fn of this.listeners.get(type) || []) fn(ev);
    return ev;
  }
  focus() {
    this.focused = true;
    if (this._doc) this._doc.activeElement = this;
  }
  showModal() { this.open = true; }
  close() { this.open = false; }
  getBoundingClientRect() { return { left: 10, top: 20, width: 120, height: 40, bottom: 60 }; }
  matches(selector) {
    for (const part of selector.split(",").map((s) => s.trim())) {
      if (this._matchesSingle(part)) return true;
    }
    return false;
  }
  _matchesSingle(selector) {
    let rest = selector;
    if (rest.includes(":not([disabled])")) {
      if (this.disabled) return false;
      rest = rest.replace(":not([disabled])", "");
    }
    if (rest.includes(":not([hidden])")) {
      if (this.hidden) return false;
      rest = rest.replace(":not([hidden])", "");
    }
    const attrMatches = [...rest.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)];
    for (const m of attrMatches) {
      const attr = m[1];
      const expected = m[2];
      let actual;
      if (attr.startsWith("data-")) {
        const camel = attr.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        actual = camel in this.dataset ? String(this.dataset[camel]) : this.getAttribute(attr);
      } else {
        actual = this.getAttribute(attr);
      }
      if (expected === undefined) {
        if (actual == null) return false;
      } else if (actual !== expected) {
        return false;
      }
      rest = rest.replace(m[0], "");
    }
    const classMatches = [...rest.matchAll(/\.([A-Za-z0-9_-]+)/g)];
    for (const m of classMatches) {
      if (!this.classList.contains(m[1])) return false;
      rest = rest.replace(m[0], "");
    }
    rest = rest.trim();
    if (rest && rest.toUpperCase() !== this.tagName) return false;
    return true;
  }
  closest(selector) {
    let cur = this;
    while (cur) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }
  querySelectorAll(selector) {
    const out = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (child.matches(selector)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}

function createFakeDocument() {
  const doc = {
    activeElement: null,
    body: new FakeElement("body"),
    createElement(tag) {
      const el = new FakeElement(tag);
      el._doc = doc;
      return el;
    },
  };
  doc.body._doc = doc;
  return doc;
}

function createFakeStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    _map: map,
  };
}

function createFakeTimers() {
  let nextId = 1;
  const scheduled = new Map();
  const cleared = [];
  return {
    scheduled,
    cleared,
    setTimer(fn, ms) {
      const id = nextId++;
      scheduled.set(id, { id, fn, ms });
      return id;
    },
    clearTimer(id) {
      if (scheduled.delete(id)) cleared.push(id);
    },
    runAll() {
      for (const entry of [...scheduled.values()]) {
        if (!scheduled.has(entry.id)) continue;
        scheduled.delete(entry.id);
        entry.fn();
      }
    },
    runByDelay(ms) {
      for (const entry of [...scheduled.values()]) {
        if (entry.ms !== ms || !scheduled.has(entry.id)) continue;
        scheduled.delete(entry.id);
        entry.fn();
      }
    },
  };
}

function makeSamplePayloadRaw(overrides = {}) {
  return JSON.stringify({
    type: GIT_FOOTER_WEBUI_PAYLOAD_TYPE,
    version: GIT_FOOTER_WEBUI_PAYLOAD_VERSION,
    main: [
      { key: "tokens", label: "tokens", value: "↑1k ↓2k", icon: "⚡", tone: "blue" },
      { key: "pi", label: "PI", value: "4.2k", icon: "π", tone: "pink" },
      {
        key: "usage",
        label: "usage",
        value: "5h 42% · 7d 18%",
        icon: "◔",
        tone: "teal",
        title: "5h: 42% (resets in 2h)\n7d: 18%",
        usageWindows: { primaryPercent: 42, secondaryPercent: 18 },
      },
    ],
    meta: [
      { key: "cwd", label: "cwd", value: "/srv/examples/workspaces/synthetic-project-tests", title: "/srv/examples/workspaces/synthetic-project-tests" },
      { key: "git", label: "git", value: "main", title: "git branch: main" },
      { key: "sync", label: "sync", value: "⇣2", title: "sync: ⇣2" },
      { key: "model", label: "model", value: "claude-opus", title: "model: claude-opus" },
    ],
    providerUsage: {
      provider: "anthropic",
      capturedAt: 1_700_000_000_000,
      primary: { label: "5h", usedPercent: 42, resetAfterSeconds: 7200 },
      secondary: { label: "7d", usedPercent: 18, resetAfterSeconds: 86400 },
    },
    ...overrides,
  });
}

function createHarness(overrides = {}) {
  const doc = createFakeDocument();
  const storage = createFakeStorage();
  const timers = createFakeTimers();
  const tabScopedState = createTabScopedRegistry();
  const statusEntries = new Map();
  const draftGitPanelByCwd = new Map();
  const events = [];
  const diagnostics = [];
  const apiCalls = [];
  const promptCalls = [];
  const providerUsageUpdates = [];
  let renderCount = 0;

  let activeTabId = "tab-1";
  let activeGeneration = 1;
  let aliveTabs = new Set(["tab-1", "tab-2"]);
  let tabs = [
    { id: "tab-1", title: "Alpha", cwd: "/repo/alpha" },
    { id: "tab-2", title: "Beta", cwd: "/repo/beta" },
  ];
  let currentState = { isStreaming: false, isCompacting: false, model: { provider: "anthropic", id: "claude-opus", name: "Claude Opus" }, thinkingLevel: "medium" };
  let latestWorkspace = { cwd: "/repo/alpha", displayCwd: "/repo/alpha" };
  let activeDraftCwd = "";
  let featureDisabled = false;
  let availableCommands = [{ name: "git-footer-refresh", source: "extension" }, { name: "git-footer-visibility", source: "extension" }, { name: "calibrate", source: "extension" }];
  let rpcCommands = new Set(["git-footer-refresh", "git-footer-visibility", "calibrate"]);
  let optionalFeatureAvailability = { gitFooterStatus: true };
  let footerScopedModelLayout = "flat";

  const statusBar = doc.createElement("div");
  const contextMenu = doc.createElement("div");
  contextMenu.className = "git-footer-context-menu";
  contextMenu.hidden = true;
  const disableBtn = doc.createElement("button");
  disableBtn.setAttribute("role", "menuitem");
  disableBtn.dataset.gitFooterMenuAction = "disable";
  disableBtn.textContent = "Disable this box";
  const advancedBtn = doc.createElement("button");
  advancedBtn.setAttribute("role", "menuitemcheckbox");
  advancedBtn.setAttribute("aria-checked", "false");
  advancedBtn.dataset.gitFooterMenuAction = "toggle-advanced";
  advancedBtn.hidden = true;
  advancedBtn.textContent = "Toggle advanced";
  const visibilityBtn = doc.createElement("button");
  visibilityBtn.setAttribute("role", "menuitem");
  visibilityBtn.dataset.gitFooterMenuAction = "visibility";
  visibilityBtn.textContent = "Open Git-footer Visibility";
  contextMenu.append(disableBtn, advancedBtn, visibilityBtn);

  const visibilityDialog = doc.createElement("dialog");
  const visibilityBody = doc.createElement("div");
  const visibilityStatus = doc.createElement("div");
  const visibilityApply = doc.createElement("button");
  const visibilityReset = doc.createElement("button");
  const visibilityClose = doc.createElement("button");
  const visibilitySelectAll = doc.createElement("button");
  const visibilitySelectNone = doc.createElement("button");

  const pullErrorDialog = doc.createElement("dialog");
  const pullErrorTitle = doc.createElement("h2");
  const pullErrorDesc = doc.createElement("p");
  const pullErrorOutput = doc.createElement("pre");
  const pullErrorStatus = doc.createElement("div");
  const pullErrorRecovery = doc.createElement("div");
  const pullErrorMerge = doc.createElement("button");
  const pullErrorRebase = doc.createElement("button");
  const pullErrorReview = doc.createElement("button");
  const pullErrorCopy = doc.createElement("button");
  const pullErrorClose = doc.createElement("button");

  const elements = {
    statusBar,
    gitFooterContextMenu: contextMenu,
    gitFooterVisibilityDialog: visibilityDialog,
    gitFooterVisibilityBody: visibilityBody,
    gitFooterVisibilityStatus: visibilityStatus,
    gitFooterVisibilityApplyButton: visibilityApply,
    gitFooterVisibilityResetButton: visibilityReset,
    gitFooterVisibilityCloseButton: visibilityClose,
    gitFooterVisibilitySelectAllButton: visibilitySelectAll,
    gitFooterVisibilitySelectNoneButton: visibilitySelectNone,
    gitPullErrorDialog: pullErrorDialog,
    gitPullErrorDialogTitle: pullErrorTitle,
    gitPullErrorDialogDescription: pullErrorDesc,
    gitPullErrorOutput: pullErrorOutput,
    gitPullErrorStatus: pullErrorStatus,
    gitPullErrorRecovery: pullErrorRecovery,
    gitPullErrorMergeButton: pullErrorMerge,
    gitPullErrorRebaseButton: pullErrorRebase,
    gitPullErrorReviewButton: pullErrorReview,
    gitPullErrorCopyButton: pullErrorCopy,
    gitPullErrorCloseButton: pullErrorClose,
  };

  const make = (tag, className, text) => {
    const el = doc.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  };

  const controller = createGitFooterController({
    tabScopedState,
    getContext: (tabId = activeTabId) => ({ tabId: tabId || null, generation: activeGeneration }),
    isCurrent: (ctx) => !!ctx && ctx.tabId === activeTabId && ctx.generation === activeGeneration,
    isAlive: (ctx) => !!ctx?.tabId && aliveTabs.has(ctx.tabId),
    captureProjectTarget: () => ({ tabId: activeTabId, generation: activeGeneration, cwd: latestWorkspace?.cwd || "" }),
    isCurrentProjectTarget: (target) => !!target && target.tabId === activeTabId && target.generation === activeGeneration,
    isCurrentDraftContext: (ctx) => !activeTabId && ctx?.cwd === activeDraftCwd && ctx?.generation === activeGeneration,
    document: doc,
    window: { innerWidth: 1200, innerHeight: 800, alert() { throw new Error("unexpected alert"); } },
    localStorage: storage,
    elements,
    make,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    scheduleMicrotask: (fn) => fn(),
    getActiveTabId: () => activeTabId,
    getActiveTab: () => tabs.find((t) => t.id === activeTabId) || null,
    getTabs: () => tabs,
    getCurrentState: () => currentState,
    getLatestWorkspace: () => latestWorkspace,
    getStatusEntries: () => statusEntries,
    getAvailableCommands: () => availableCommands,
    getRawAvailableCommands: () => availableCommands,
    getOptionalFeatureAvailability: () => optionalFeatureAvailability,
    isOptionalFeatureDisabled: (id) => id === "gitFooterStatus" && featureDisabled,
    hasAvailableCommand: (name) => availableCommands.some((c) => c.name === name),
    hasLoadedRpcCommand: (name) => rpcCommands.has(name),
    resolveAvailableCommandName: (name, { rpcOnly = false } = {}) => (rpcOnly ? (rpcCommands.has(name) ? name : "") : (availableCommands.some((c) => c.name === name) ? name : "")),
    getActiveDraftCwd: () => activeDraftCwd,
    getDraftGitPanelByCwd: () => draftGitPanelByCwd,
    resolveDraftPreviewModel: () => ({ provider: "anthropic", id: "claude-sonnet", name: "Claude Sonnet" }),
    resolveDraftPreviewThinking: () => "low",
    getFooterScopedModelLayout: () => footerScopedModelLayout,
    toggleFooterScopedModelLayout: () => { footerScopedModelLayout = footerScopedModelLayout === "advanced" ? "flat" : "advanced"; },
    shortModelLabel: (m) => m?.name || m?.id || "",
    footerThinkingDisplay: () => currentState?.thinkingLevel || "off",
    contextUsageActiveColor: (pct) => ({ color: `rgb(${Math.round(pct)},0,0)`, glow: `rgba(${Math.round(pct)},0,0,0.42)` }),
    applyFooterTooltip: (node, tooltip) => {
      node.setAttribute("data-tooltip", tooltip);
      node.setAttribute("aria-label", tooltip.replace(/\s+/g, " "));
      return node;
    },
    api: async (url, opts) => {
      apiCalls.push({ url, opts });
      return { ok: true, data: {} };
    },
    sendPrompt: async (kind, text, opts) => {
      promptCalls.push({ kind, text, opts });
    },
    addEvent: (message, level) => events.push({ message, level }),
    surfaceRuntimeDiagnostic: (title, message, level) => diagnostics.push({ title, message, level }),
    onProviderUsage: (payload) => providerUsageUpdates.push(payload),
    renderFooter: () => { renderCount += 1; },
    ...overrides,
  });

  return {
    doc,
    storage,
    timers,
    tabScopedState,
    statusEntries,
    draftGitPanelByCwd,
    events,
    diagnostics,
    apiCalls,
    promptCalls,
    providerUsageUpdates,
    elements,
    controller,
    get renderCount() { return renderCount; },
    resetRenderCount() { renderCount = 0; },
    setActiveTab(id, gen = activeGeneration + 1) { activeTabId = id; activeGeneration = gen; },
    setAliveTabs(ids) { aliveTabs = new Set(ids); },
    setTabs(next) { tabs = next; },
    setCurrentState(next) { currentState = next; },
    setLatestWorkspace(next) { latestWorkspace = next; },
    setActiveDraftCwd(cwd) { activeDraftCwd = cwd; },
    setFeatureDisabled(flag) { featureDisabled = flag; },
    setAvailableCommands(cmds) { availableCommands = cmds; },
    setRpcCommands(names) { rpcCommands = new Set(names); },
    setOptionalFeatureAvailability(next) { optionalFeatureAvailability = next; },
    setFooterScopedModelLayout(next) { footerScopedModelLayout = next; },
    getFooterScopedModelLayout: () => footerScopedModelLayout,
  };
}

// --- 1. Tab vs draft footer rendering & CWD cache scoping ---
{
  const h = createHarness();
  const raw = makeSamplePayloadRaw();
  h.controller.cachePayload(raw, "tab-1");

  // Cache hits when CWD matches.
  assert.equal(h.controller.readCachedPayloadRaw(), raw, "cached payload should be readable when CWD matches");

  // Negative control: cache misses when active CWD differs.
  h.setLatestWorkspace({ cwd: "/repo/other", displayCwd: "/repo/other" });
  assert.equal(h.controller.readCachedPayloadRaw(), null, "negative control: cached payload must not leak across different CWDs");
  h.setLatestWorkspace({ cwd: "/repo/alpha", displayCwd: "/repo/alpha" });

  // Live tab renders styled git footer chips.
  h.statusEntries.set(GIT_FOOTER_WEBUI_STATUS_KEY, raw);
  const parsed = h.controller.parsePayload();
  assert.ok(parsed, "live tab payload should parse");
  const livePayload = h.controller.payloadWithLiveModel(parsed);
  h.controller.renderPayload(livePayload);
  assert.equal(h.elements.statusBar.classList.contains("statusbar-git-footer"), true);
  assert.equal(h.elements.statusBar.classList.contains("statusbar-tui-footer"), false);

  // Draft footer rendering when activeTabId is null.
  h.setActiveTab(null, 2);
  h.setActiveDraftCwd("/draft/repo");
  h.draftGitPanelByCwd.set("/draft/repo", {
    ok: true,
    data: { branch: { head: "feat/demo", ahead: 1, behind: 2 }, summary: { staged: 1, unstaged: 2 } },
  });
  const draftPayload = h.controller.parsePayload();
  assert.equal(draftPayload.cwd, "/draft/repo");
  assert.deepEqual(
    draftPayload.meta.map((c) => [c.key, c.value]),
    [
      ["cwd", "/draft/repo"],
      ["git", "feat/demo"],
      ["sync", "↑1 ↓2"],
      ["changes", "+1 ~2"],
      ["model", "Claude Opus"],
      ["thinking", "medium"],
    ],
  );

  // Negative control: stale draftContext refresh must NOT overwrite draftGitPanelByCwd or render.
  h.resetRenderCount();
  await h.controller.refreshDraftGitFooter({ cwd: "/draft/stale", generation: 1 });
  assert.equal(h.draftGitPanelByCwd.has("/draft/stale"), false, "negative control: stale draft refresh must not write cache");
  assert.equal(h.renderCount, 0, "negative control: stale draft refresh must not trigger renderFooter");

  // Current draftContext refresh updates cache and renders.
  await h.controller.refreshDraftGitFooter({ cwd: "/draft/repo", generation: 2 });
  assert.equal(h.renderCount, 1);
}

// --- 2. Stale-generation rejection, dead-tab guard, and superseded serial ---
{
  let resolveReq1;
  let resolveReq2;
  let callIndex = 0;
  const h = createHarness({
    api: () => new Promise((resolve) => {
      callIndex += 1;
      if (callIndex === 1) resolveReq1 = resolve;
      else resolveReq2 = resolve;
    }),
  });

  // Negative control: dead tab must NOT dispatch a request.
  h.setAliveTabs(["tab-2"]);
  h.controller.requestPayload({ tabId: "tab-1", generation: 1 }, { force: true });
  assert.equal(callIndex, 0, "negative control: closed/dead tab must not send request");
  assert.equal(h.controller.state.payloadStateByTab.has("tab-1"), false);

  // Start request #1 on live tab-1, then supersede it with clearPayloadState + request #2.
  h.setAliveTabs(["tab-1", "tab-2"]);
  const p1 = h.controller.requestPayload({ tabId: "tab-1", generation: 1 }, { force: true });
  assert.equal(callIndex, 1);
  h.controller.clearPayloadState("tab-1");
  const p2 = h.controller.requestPayload({ tabId: "tab-1", generation: 1 }, { force: true });
  assert.equal(callIndex, 2);

  // Switch active tab to tab-2 before req1 resolves: stale req1 must be completely ignored.
  h.setActiveTab("tab-2", 2);
  h.resetRenderCount();
  resolveReq1({ ok: true });
  await p1;
  assert.equal(h.renderCount, 0, "switched tab must not render when stale request settles");
  assert.equal(h.timers.scheduled.size, 0, "superseded request must not schedule a settlement timer");

  // Request #2 resolves while tab-1 is still alive (background), schedules settlement timer, no render on tab-2.
  resolveReq2({ ok: true });
  await p2;
  assert.equal(h.timers.scheduled.size, 1, "active serial request should arm settlement timer");
  assert.equal(h.renderCount, 0, "background tab must not render onto active sibling tab");
}

// --- 3. Bounded settlement timeout -> "failed" and late valid payload recovery -> "ready" ---
{
  const capturedSignals = [];
  const h = createHarness({
    api: async (url, opts) => {
      capturedSignals.push(opts.signal);
      return { ok: true };
    },
  });

  await h.controller.requestPayload({ tabId: "tab-1", generation: 1 }, { force: true });
  assert.equal(capturedSignals.length, 1);
  assert.ok(capturedSignals[0] instanceof AbortSignal, "request must pass bounded AbortSignal");
  assert.equal(h.controller.state.payloadStateByTab.get("tab-1")?.phase, "waiting");
  assert.equal(h.controller.fallbackMessage(), "Loading git footer status…");
  assert.equal(h.timers.scheduled.size, 1);
  assert.equal([...h.timers.scheduled.values()][0].ms, GIT_FOOTER_PAYLOAD_SETTLEMENT_TIMEOUT_MS);

  // Settlement timer expires with no incoming payload -> "failed".
  h.timers.runByDelay(GIT_FOOTER_PAYLOAD_SETTLEMENT_TIMEOUT_MS);
  assert.equal(h.controller.state.payloadStateByTab.get("tab-1")?.phase, "failed");
  assert.equal(h.controller.fallbackMessage(), "Git footer status was not received — refresh to retry");

  // Negative control: invalid late status must remain "failed" and never sync provider usage.
  const badResult = h.controller.handleStatusUpdate("not-valid-json", "tab-1");
  assert.equal(badResult.valid, false);
  assert.equal(h.controller.state.payloadStateByTab.get("tab-1")?.phase, "failed");
  assert.equal(h.providerUsageUpdates.length, 0);

  // Late valid live payload recovers "failed" -> "ready" and syncs provider usage.
  const goodRaw = makeSamplePayloadRaw();
  const goodResult = h.controller.handleStatusUpdate(goodRaw, "tab-1");
  assert.equal(goodResult.valid, true);
  assert.equal(h.controller.state.payloadStateByTab.get("tab-1")?.phase, "ready");
  assert.equal(h.providerUsageUpdates.length, 1);
  assert.equal(h.providerUsageUpdates[0].providerUsage.provider, "anthropic");

  // Clearing status settles to "idle".
  h.controller.handleStatusUpdate("", "tab-1");
  assert.equal(h.controller.state.payloadStateByTab.get("tab-1")?.phase, "idle");
  assert.equal(h.controller.fallbackMessage(), "Git footer status unavailable — refresh to retry");

  // Command discovery unavailable window also settles to actionable failure within bounded timeout.
  h.setRpcCommands([]);
  h.controller.requestPayload({ tabId: "tab-1", generation: 1 }, { force: true });
  assert.equal(h.controller.state.payloadStateByTab.get("tab-1")?.phase, "waiting");
  h.timers.runByDelay(GIT_FOOTER_PAYLOAD_SETTLEMENT_TIMEOUT_MS);
  assert.equal(h.controller.state.payloadStateByTab.get("tab-1")?.phase, "failed");
  assert.equal(h.controller.fallbackMessage(), "Git footer refresh command is unavailable — reload to retry");
}

// --- 4. Active streaming/compaction guard on steer refresh vs forced refresh after settlement ---
{
  const h = createHarness();
  h.setCurrentState({ isStreaming: true, isCompacting: false });
  h.controller.requestPayload({ tabId: "tab-1", generation: 1 }, { force: true });
  assert.equal(h.apiCalls.length, 0, "negative control: must not send steer refresh while streaming");

  h.setCurrentState({ isStreaming: false, isCompacting: true });
  h.controller.requestPayload({ tabId: "tab-1", generation: 1 }, { force: true });
  assert.equal(h.apiCalls.length, 0, "negative control: must not send steer refresh while compacting");

  // allowDuringRun overrides only when explicitly requested (e.g. manual refresh button).
  await h.controller.requestPayload({ tabId: "tab-1", generation: 1 }, { force: true, allowDuringRun: true });
  assert.equal(h.apiCalls.length, 1);
  assert.equal(h.apiCalls[0].opts.body.streamingBehavior, "steer");

  // After settlement clears streaming/compacting, normal forced refresh proceeds.
  h.setCurrentState({ isStreaming: false, isCompacting: false });
  h.controller.clearPayloadState("tab-1");
  await h.controller.requestPayload({ tabId: "tab-1", generation: 1 }, { force: true });
  assert.equal(h.apiCalls.length, 2);
}

// --- 5. Pi calibration in-flight guard, exact /calibrate dispatch, & delayed refresh ---
{
  let resolvePrompt;
  const h = createHarness({
    sendPrompt: (kind, text, opts) => {
      h.promptCalls.push({ kind, text, opts });
      return new Promise((resolve) => { resolvePrompt = resolve; });
    },
  });

  // Negative control: non-pi chip gets no calibration click handler.
  const otherOptions = {};
  assert.equal(h.controller.applyPiCalibrationOptions({ key: "tokens" }, otherOptions), "");
  assert.equal(otherOptions.onClick, undefined);

  // PI chip always exposes click action even without chip.action metadata.
  const piOptions = {};
  const actionText = h.controller.applyPiCalibrationOptions({ key: "pi", value: "4.2k" }, piOptions);
  assert.match(actionText, /\/calibrate/);
  assert.equal(typeof piOptions.onClick, "function");

  // Streaming guard blocks calibration.
  h.setCurrentState({ isStreaming: true, isCompacting: false });
  await h.controller.runPiCalibration({ tabId: "tab-1", generation: 1 });
  assert.equal(h.promptCalls.length, 0, "negative control: calibration blocked while streaming");

  // Idle run dispatches exact /calibrate and blocks concurrent duplicate call.
  h.setCurrentState({ isStreaming: false, isCompacting: false });
  const run1 = h.controller.runPiCalibration({ tabId: "tab-1", generation: 1 });
  assert.equal(h.controller.state.piCalibrationInFlightByTab.has("tab-1"), true);
  // Picker state key reflects busy calibration state.
  const busyPickerKey = h.controller.pickerStateKey({ main: [], meta: [] });
  await h.controller.runPiCalibration({ tabId: "tab-1", generation: 1 });
  assert.equal(h.promptCalls.length, 1, "negative control: duplicate in-flight calibration must be ignored");
  assert.equal(h.promptCalls[0].text, "/calibrate");

  // Switch tab immediately before prompt resolves: delayed refreshes still schedule for tab-1!
  h.setActiveTab("tab-2", 2);
  resolvePrompt();
  await run1;
  assert.equal(h.controller.state.piCalibrationInFlightByTab.has("tab-1"), false);
  const idlePickerKey = h.controller.pickerStateKey({ main: [], meta: [] });
  assert.notEqual(busyPickerKey, idlePickerKey, "calibration busy state must invalidate picker cache key");
  assert.deepEqual(
    [...h.timers.scheduled.values()].map((t) => t.ms),
    [5000, 14000, 30000],
    "calibration should schedule bounded delayed refreshes even after tab switch",
  );

  // While on tab-2, delayed refresh for tab-1 is skipped (not current).
  h.timers.runByDelay(5000);
  assert.equal(h.apiCalls.length, 0);

  // Switching back to tab-1 with matching generation allows delayed refresh to fire.
  h.setActiveTab("tab-1", 1);
  h.timers.runByDelay(14000);
  assert.equal(h.apiCalls.length, 1);
}

// --- 6. CWD chip middleTruncate, in-place updates, and provider-usage visuals ---
{
  const h = createHarness();
  const payload = parseGitFooterWebuiPayloadRaw(makeSamplePayloadRaw());
  h.controller.renderPayload(payload);

  const [tokensIcon, piIcon] = h.elements.statusBar.querySelectorAll(".footer-metric-icon");
  assert.equal(tokensIcon.textContent, "⚡");
  assert.equal(piIcon.tagName, "IMG");
  assert.equal(piIcon.src, "/favicon.svg");
  assert.equal(piIcon.alt, "");

  const metaNodes = h.elements.statusBar.querySelectorAll(".footer-meta");
  const cwdNode = metaNodes.find((n) => n.classList.contains("footer-workspace"));
  const gitNode = metaNodes.find((n) => n.classList.contains("footer-branch"));
  assert.ok(cwdNode, "cwd chip should render");
  assert.equal(cwdNode.querySelector(".footer-meta-value").classList.contains("middle-truncate-value"), true, "long CWD should use middle truncation");
  assert.equal(gitNode.querySelector(".footer-meta-value").classList.contains("middle-truncate-value"), false, "negative control: non-CWD chip must not middle-truncate");

  const usageNode = h.elements.statusBar.querySelector(".footer-usage-card");
  assert.ok(usageNode, "usage chip should have footer-usage-card class");
  assert.equal(usageNode.style.getPropertyValue("--usage-primary"), "42.0%");
  assert.equal(usageNode.style.getPropertyValue("--usage-secondary"), "18.0%");

  // Fast-path in-place update keeps the exact same DOM node references and updates CWD + usage visuals!
  const updatedPayload = parseGitFooterWebuiPayloadRaw(makeSamplePayloadRaw({
    main: [
      { key: "tokens", label: "tokens", value: "↑9k ↓9k", icon: "⚡", tone: "blue" },
      { key: "pi", label: "PI", value: "4.5k", icon: "π", tone: "pink" },
      {
        key: "usage",
        label: "usage",
        value: "5h 80% · 7d 25%",
        icon: "◔",
        tone: "teal",
        title: "5h: 80% (resets in 1h)\n7d: 25%",
        usageWindows: { primaryPercent: 80, secondaryPercent: 25 },
      },
    ],
    meta: [
      { key: "cwd", label: "cwd", value: "/tmp/short", title: "/srv/examples/workspaces/synthetic-project-tests" },
      { key: "git", label: "git", value: "main", title: "git branch: main" },
      { key: "sync", label: "sync", value: "⇣2", title: "sync: ⇣2" },
      { key: "model", label: "model", value: "claude-opus", title: "model: claude-opus" },
    ],
  }));
  h.controller.renderPayload(updatedPayload);
  const cwdAfter = h.elements.statusBar.querySelector(".footer-workspace");
  assert.equal(cwdAfter, cwdNode, "fast path must update existing DOM node in place without rebuilding");
  assert.equal(cwdAfter.querySelector(".footer-meta-value").textContent, "/tmp/short");
  assert.equal(cwdAfter.querySelector(".footer-meta-value").classList.contains("middle-truncate-value"), false, "short CWD update should drop middle-truncate-value");
  assert.equal(usageNode.style.getPropertyValue("--usage-primary"), "80.0%");
  assert.equal(usageNode.style.getPropertyValue("--usage-secondary"), "25.0%");
  assert.match(usageNode.getAttribute("data-tooltip"), /5h: 80%/);
  assert.match(usageNode.getAttribute("aria-label"), /5h: 80%/);

  // Optimistic branch update preserves providerUsage snapshot.
  h.statusEntries.set(GIT_FOOTER_WEBUI_STATUS_KEY, makeSamplePayloadRaw());
  h.controller.applyOptimisticBranch("feat/new", { tabId: "tab-1", generation: 1 });
  const optimistic = parseGitFooterWebuiPayloadRaw(h.statusEntries.get(GIT_FOOTER_WEBUI_STATUS_KEY));
  assert.equal(optimistic.meta.find((c) => c.key === "git").value, "feat/new");
  assert.equal(optimistic.providerUsage.provider, "anthropic");
}

// --- 7. Context menu & Visibility dialog ---
{
  const h = createHarness();
  const payload = parseGitFooterWebuiPayloadRaw(makeSamplePayloadRaw());
  h.statusEntries.set(GIT_FOOTER_WEBUI_STATUS_KEY, makeSamplePayloadRaw());
  h.controller.renderPayload(payload);

  const modelNode = h.elements.statusBar.querySelector(".footer-model");
  assert.equal(modelNode.getAttribute("aria-keyshortcuts"), "ContextMenu Shift+F10");

  // Open context menu via Shift+F10 on model chip -> Toggle advanced checkbox visible.
  modelNode.dispatch("keydown", { key: "F10", shiftKey: true });
  assert.equal(h.elements.gitFooterContextMenu.hidden, false);
  const disableBtn = h.elements.gitFooterContextMenu.querySelector('[data-git-footer-menu-action="disable"]');
  const advancedBtn = h.elements.gitFooterContextMenu.querySelector('[data-git-footer-menu-action="toggle-advanced"]');
  assert.equal(disableBtn.textContent, "Disable model box");
  assert.equal(advancedBtn.hidden, false);
  assert.equal(advancedBtn.textContent, "Toggle advanced");
  assert.equal(advancedBtn.getAttribute("aria-checked"), "false");

  // Click toggle-advanced switches layout & closes menu.
  h.controller.handleContextMenuClick({ target: advancedBtn });
  assert.equal(h.getFooterScopedModelLayout(), "advanced");
  assert.equal(h.elements.gitFooterContextMenu.hidden, true);

  // Reopen on non-model chip -> Toggle advanced is hidden.
  const gitNode = h.elements.statusBar.querySelector(".footer-branch");
  gitNode.dispatch("contextmenu", { clientX: 1180, clientY: 790 });
  assert.equal(advancedBtn.hidden, true, "negative control: Toggle advanced must stay hidden for non-model chips");
  assert.equal(disableBtn.textContent, "Disable git box");

  // Keyboard Escape closes menu.
  h.controller.handleContextMenuKeydown({ key: "Escape", preventDefault() {} });
  assert.equal(h.elements.gitFooterContextMenu.hidden, true);

  // Visibility dialog opens, toggles a key, saves globally, and rejects stale session target.
  h.controller.openVisibilityDialog();
  assert.equal(h.elements.gitFooterVisibilityDialog.open, true);
  const tokensInput = h.elements.gitFooterVisibilityBody.querySelector('input[data-git-footer-visibility-key="tokens"]');
  assert.ok(tokensInput);
  tokensInput.checked = false;
  await h.controller.applyVisibilityDialog();
  assert.equal(h.promptCalls.at(-1)?.text, "/git-footer-visibility hide webui tokens");
  assert.match(h.elements.gitFooterVisibilityStatus.textContent, /Saved 1 global WebUI footer visibility change/);

  // Negative control: after session switches, applying changes is blocked and status warns.
  h.setActiveTab("tab-2", 2);
  h.controller.syncVisibilityDialogOnTabChange();
  assert.match(h.elements.gitFooterVisibilityStatus.textContent, /The session changed/);
  const promptCountBefore = h.promptCalls.length;
  await h.controller.applyVisibilityDialog();
  assert.equal(h.promptCalls.length, promptCountBefore, "negative control: stale visibility target must not dispatch commands");
}

// --- 8. Feature toggle clears payload state, timers, and in-flight markers ---
{
  const h = createHarness({
    api: () => new Promise(() => {}), // stay pending
  });
  h.statusEntries.set(GIT_FOOTER_WEBUI_STATUS_KEY, makeSamplePayloadRaw());
  h.controller.cachePayload(makeSamplePayloadRaw(), "tab-1");
  h.controller.requestPayload({ tabId: "tab-1", generation: 1 }, { force: true });
  h.controller.waitForPayloadSettlement({ tabId: "tab-1", generation: 1 }, h.controller.state.payloadRequestSerialByTab.get("tab-1"));
  assert.equal(h.controller.state.payloadRefreshInFlightByTab.has("tab-1"), true);
  assert.equal(h.controller.state.payloadSettlementTimersByTab.has("tab-1"), true);

  h.controller.handleFeatureToggle();
  assert.equal(h.statusEntries.has(GIT_FOOTER_WEBUI_STATUS_KEY), false);
  assert.equal(h.storage.getItem(GIT_FOOTER_WEBUI_PAYLOAD_CACHE_KEY), null);
  assert.equal(h.controller.state.payloadStateByTab.size, 0);
  assert.equal(h.controller.state.payloadSettlementTimersByTab.size, 0);
  assert.equal(h.controller.state.payloadRefreshInFlightByTab.size, 0);
  assert.equal(h.timers.scheduled.size, 0);
}

// --- 9. Tab retirement via createTabScopedRegistry clears all 6 collections + timers for retired tab, keeping sibling intact ---
{
  const h = createHarness({
    api: () => new Promise(() => {}), // keep requests pending
  });
  const s = h.controller.state;

  // Populate all 6 tab-scoped collections + calibration refresh timers for BOTH tab-1 and tab-2.
  s.payloadRefreshInFlightByTab.add("tab-1");
  s.payloadRefreshInFlightByTab.add("tab-2");
  s.payloadStateByTab.set("tab-1", { phase: "waiting", error: "" });
  s.payloadStateByTab.set("tab-2", { phase: "ready", error: "" });
  h.controller.waitForPayloadSettlement({ tabId: "tab-1", generation: 1 }, 1);
  h.controller.waitForPayloadSettlement({ tabId: "tab-2", generation: 1 }, 1);
  s.payloadRequestSerialByTab.set("tab-1", 1);
  s.payloadRequestSerialByTab.set("tab-2", 1);
  s.syncInFlightByTab.add("tab-1");
  s.syncInFlightByTab.add("tab-2");
  s.piCalibrationInFlightByTab.add("tab-1");
  s.piCalibrationInFlightByTab.add("tab-2");
  h.controller.schedulePiCalibrationRefresh({ tabId: "tab-1", generation: 1 }, [5000]);
  h.controller.schedulePiCalibrationRefresh({ tabId: "tab-2", generation: 1 }, [5000]);

  const tab1SettlementTimer = s.payloadSettlementTimersByTab.get("tab-1");
  const tab2SettlementTimer = s.payloadSettlementTimersByTab.get("tab-2");

  // Retire tab-1 while keeping tab-2 live.
  h.setAliveTabs(["tab-2"]);
  h.tabScopedState.retireMissing(["tab-2"]);

  // tab-1 must be completely purged from all 6 collections + calibration timers.
  assert.equal(s.payloadRefreshInFlightByTab.has("tab-1"), false);
  assert.equal(s.payloadStateByTab.has("tab-1"), false);
  assert.equal(s.payloadSettlementTimersByTab.has("tab-1"), false);
  assert.equal(s.payloadRequestSerialByTab.has("tab-1"), false);
  assert.equal(s.syncInFlightByTab.has("tab-1"), false);
  assert.equal(s.piCalibrationInFlightByTab.has("tab-1"), false);
  assert.equal(s.piCalibrationRefreshTimersByTab.has("tab-1"), false);
  assert.equal(h.timers.cleared.includes(tab1SettlementTimer), true, "retired tab settlement timer must be cleared");

  // Sibling live tab-2 must remain completely intact!
  assert.equal(s.payloadRefreshInFlightByTab.has("tab-2"), true);
  assert.deepEqual(s.payloadStateByTab.get("tab-2"), { phase: "ready", error: "" });
  assert.equal(s.payloadSettlementTimersByTab.get("tab-2"), tab2SettlementTimer);
  assert.equal(s.payloadRequestSerialByTab.get("tab-2"), 1);
  assert.equal(s.syncInFlightByTab.has("tab-2"), true);
  assert.equal(s.piCalibrationInFlightByTab.has("tab-2"), true);
  assert.equal(s.piCalibrationRefreshTimersByTab.has("tab-2"), true);
  assert.equal(h.timers.cleared.includes(tab2SettlementTimer), false, "live sibling settlement timer must NOT be cleared");
}

// --- 10. Git sync pull / push / divergence recovery & pure helpers ---
{
  assert.deepEqual(gitFooterSyncCounts("⇡3 · ⇣2"), { ahead: 3, behind: 2 });
  assert.equal(gitFooterSyncAction({ key: "sync", value: "⇣2" }), "pull");
  assert.equal(gitFooterSyncAction({ key: "sync", value: "⇡2" }), "push");
  assert.equal(gitFooterSyncAction({ key: "sync", value: "⇡1 · ⇣2" }), "pull-push");
  assert.equal(gitFooterSyncAction({ key: "sync", value: "no upstream" }), "");
  assert.equal(gitFooterSyncAction({ key: "changes", value: "⇣2" }), "");

  // Deduplicated failure display text.
  const dupErr = "fatal: Not possible to fast-forward, aborting.";
  const formatted = gitFailureDisplayText(
    { error: dupErr, hint: "Diverged.", data: { command: "git pull --ff-only origin", stderr: dupErr, exitCode: 128 } },
    "fallback",
    (r) => `$ ${r.command}${r.stderr ? `\n\n${r.stderr}` : ""}\n\n[exit: ${r.exitCode}]`,
  );
  assert.equal(formatted.split(dupErr).length - 1, 1);

  // Branch normalization & switch availability.
  const normalizedBranches = normalizeFooterGitBranches({
    current: "main",
    branches: [
      { name: "main", current: true },
      { name: "main", remote: true, remoteRef: "origin/main" }, // hidden because local exists
      { name: "feat/remote", remote: true, remoteRef: "origin/feat/remote", remoteName: "origin" },
      { name: "feat/remote", remote: true, remoteRef: "upstream/feat/remote", remoteName: "upstream" },
      { name: "broken-remote", remote: true }, // dropped: missing remoteRef
    ],
  });
  assert.deepEqual(
    normalizedBranches.branches.map((b) => b.key),
    ["local:main", "remote:origin/feat/remote", "remote:upstream/feat/remote"],
  );
  assert.equal(footerGitBranchKey({ remote: true, remoteRef: "origin/x" }), "remote:origin/x");
  assert.equal(footerBranchOptionLabel({ displayName: "origin/x", name: "x" }), "origin/x");
  assert.match(footerBranchOptionDetail({ remote: true, name: "x", remoteRef: "origin/x", key: "remote:origin/x" }, {}), /remote-only/);
  assert.equal(footerBranchSwitchAvailability({ name: "feat/a" }, { switching: "origin/main" }, "").label, "Action running…");
  assert.equal(footerBranchSwitchAvailability({ name: "feat/a" }, { loading: true }, "").label, "Refreshing…");
  assert.equal(footerBranchSwitchAvailability({ name: "feat/a", mainWorktree: true }, {}, "/repo").label, "In main worktree");
  assert.equal(footerBranchSwitchAvailability({ name: "feat/a", mainWorktree: false }, {}, "/repo-wt").label, "In another worktree");
  assert.deepEqual(footerBranchSwitchAvailability({ name: "feat/a" }, {}, ""), { disabled: false, label: "Switch here", reason: "" });
  assert.notEqual(
    footerBranchPickerRenderKeyForState(true, { loading: true, branches: [] }),
    footerBranchPickerRenderKeyForState(true, { loading: false, branches: [{ name: "main" }] }),
  );

  // Pure helper invariants + negative controls.
  assert.equal(gitFooterRelevantStateChanged({ thinkingLevel: "low", model: { provider: "a", id: "1" } }, { thinkingLevel: "high", model: { provider: "a", id: "1" } }), true);
  assert.equal(gitFooterRelevantStateChanged({ thinkingLevel: "low", model: { provider: "a", id: "1" } }, { thinkingLevel: "low", model: { provider: "a", id: "1" } }), false);
  assert.equal(gitFooterTooltipAlign({ key: "cwd" }), "start");
  assert.equal(gitFooterTooltipAlign({ key: "model" }), "end");
  assert.equal(gitFooterTooltipAlign({ key: "git" }), "center");
  assert.equal(isRedundantFooterTooltipTitle("cwd: /tmp", { key: "cwd", label: "cwd" }, "/tmp"), true);
  assert.equal(isRedundantFooterTooltipTitle("Workspace: /tmp", { key: "cwd", label: "cwd" }, "/tmp"), false);
  assert.match(gitFooterPayloadTooltip({ key: "usage", value: "5h 10%" }), /Current: 5h 10%/);
  assert.equal(
    gitFooterChipShapeKey({ key: "usage", value: "10%", title: "5h: 10%", usageWindows: { primaryPercent: 10 } }),
    gitFooterChipShapeKey({ key: "usage", value: "90%", title: "5h: 90%", usageWindows: { primaryPercent: 90 } }),
  );
  assert.equal(normalizeFooterProviderUsage({ provider: "unknown", capturedAt: 1, primary: { usedPercent: 10 } }), null);
  assert.equal(normalizeFooterPayloadChip({ key: "usage", value: "5h 50%", usageWindows: { primaryPercent: 50 } }, 0).usageWindows.primaryPercent, 50);
  assert.equal(normalizeFooterPayloadChip({ key: "usage", value: "5h 50%" }, 0).usageWindows, undefined, "negative control: must not parse display text into usageWindows");
  const fakeUsageNode = createFakeDocument().createElement("span");
  applyFooterUsageWindows(fakeUsageNode, { primaryPercent: 150 }, () => ({ color: "#f00", glow: "#f00" }));
  assert.equal(fakeUsageNode.style.getPropertyValue("--usage-primary"), "100.0%");
  assert.equal(fakeUsageNode.style.getPropertyValue("--usage-secondary"), "0.0%");
  const fakeCwdNode = createFakeDocument().createElement("span");
  setMiddleTruncatedText(fakeCwdNode, "/srv/examples/workspaces/synthetic-project-tests", undefined, (tag, cls, txt) => {
    const el = createFakeDocument().createElement(tag);
    el.className = cls;
    el.textContent = txt;
    return el;
  });
  assert.equal(fakeCwdNode.classList.contains("middle-truncate-value"), true);
  assert.equal(fakeCwdNode.textContent, "/srv/examples/workspaces/synthetic-project-tests");
  assert.equal(splitMiddleTruncationText("/tmp/short").end, "");
  assert.equal(GIT_FOOTER_PAYLOAD_REQUEST_TIMEOUT_MS, 10_000);
}

// --- 11. Git sync pull/push/pullThenPush and DIVERGED/NON_FAST_FORWARD behavioral recovery ---
{
  const confirmCalls = [];
  const openedChangesTabs = [];
  const copiedTexts = [];
  let nextApiResult = () => ({ ok: true, data: {} });

  const h = createHarness({
    appConfirmText: async (message, options) => {
      confirmCalls.push({ message, options });
      return true;
    },
    openGitChangesDialog: (tabId) => openedChangesTabs.push(tabId),
    copyText: async (text) => copiedTexts.push(text),
    api: async (url, opts) => {
      h.apiCalls.push({ url, opts });
      return nextApiResult(url, opts);
    },
  });

  // 11a. Direct incoming pull requires NO confirmation and refreshes payload on success.
  assert.equal(await h.controller.pullSync("tab-1", { syncValue: "⇣2" }), true);
  assert.equal(confirmCalls.length, 0, "direct incoming pull must not open a confirmation dialog");
  assert.equal(h.apiCalls[0].url, "/api/git-changes/pull");
  assert.deepEqual(h.apiCalls[0].opts.body, { remote: "origin" });
  assert.equal(h.controller.state.syncInFlightByTab.has("tab-1"), false);

  // 11b. Failed pull with DIVERGED opens native recovery dialog and skips push in pullThenPushSync.
  nextApiResult = (url) => {
    if (url === "/api/git-changes/pull") return { ok: false, code: "DIVERGED", error: "diverged", hint: "Branches diverged" };
    return { ok: true, data: {} };
  };
  const callsBeforePullPush = h.apiCalls.length;
  await h.controller.pullThenPushSync("tab-1", "⇡1 · ⇣2");
  assert.equal(h.apiCalls.length, callsBeforePullPush + 1, "negative control: failed pull must not proceed to push");
  assert.equal(h.elements.gitPullErrorDialog.open, true);
  assert.equal(h.elements.gitPullErrorDialogTitle.textContent, "Branches diverged");
  assert.equal(h.elements.gitPullErrorRecovery.hidden, false);

  // Copy error output preserves full output.
  await h.controller.copyPullErrorOutput();
  assert.equal(copiedTexts.length, 1);
  assert.match(copiedTexts[0], /diverged/);

  // Confirmed merge integration calls /api/git-changes/integrate and resumes push with fresh ahead count.
  nextApiResult = (url) => {
    if (url === "/api/git-changes/integrate") return { ok: true, data: { changes: { summary: { ahead: 2 } } } };
    return { ok: true, data: {} };
  };
  assert.equal(await h.controller.integratePullDivergence("merge"), true);
  const integrateCall = h.apiCalls.find((c) => c.url === "/api/git-changes/integrate");
  assert.deepEqual(integrateCall.opts.body, { mode: "merge", confirmed: true });
  assert.equal(confirmCalls.at(-2).options.danger, false);
  assert.equal(h.apiCalls.some((c) => c.url === "/api/git-workflow/push"), true, "successful merge with fresh ahead count should resume push");

  // Conflicted rebase routes to Git Changes and does NOT push.
  h.controller.openPullErrorDialog("diverged", { code: "DIVERGED", tabId: "tab-2", syncValue: "⇡2 · ⇣1" });
  const pushCountBeforeRebase = h.apiCalls.filter((c) => c.url === "/api/git-workflow/push").length;
  nextApiResult = (url) => {
    if (url === "/api/git-changes/integrate") return { ok: false, code: "CONFLICTS", error: "conflicts" };
    return { ok: true, data: {} };
  };
  assert.equal(await h.controller.integratePullDivergence("rebase"), false);
  assert.equal(confirmCalls.at(-1).options.danger, true);
  assert.deepEqual(openedChangesTabs, ["tab-2"]);
  assert.equal(h.apiCalls.filter((c) => c.url === "/api/git-workflow/push").length, pushCountBeforeRebase, "negative control: conflicted rebase must not push");

  // 11c. NON_FAST_FORWARD push unlocks syncInFlightByTab before entering pull-first recovery.
  let lockedDuringRecoveryPull = null;
  let pushAttempts = 0;
  nextApiResult = (url) => {
    if (url === "/api/git-workflow/push") {
      pushAttempts += 1;
      if (pushAttempts === 1) return { ok: false, code: "NON_FAST_FORWARD", error: "remote ahead" };
      return { ok: true, data: {} };
    }
    if (url === "/api/git-changes/pull") {
      lockedDuringRecoveryPull = h.controller.state.syncInFlightByTab.has("tab-1");
      return { ok: true, data: {} };
    }
    return { ok: true, data: {} };
  };
  h.controller.clearPayloadState("tab-1");
  await h.controller.pushSync("tab-1", "⇡2");
  assert.equal(pushAttempts, 2, "NON_FAST_FORWARD should pull first and retry push");
  assert.equal(lockedDuringRecoveryPull, true, "recovery pull should acquire sync lock cleanly after push released it");
  assert.equal(h.controller.state.syncInFlightByTab.has("tab-1"), false);
}

console.log("git-footer-controller.test.mjs passed");
