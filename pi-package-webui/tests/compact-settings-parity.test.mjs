import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { test } from "node:test";
import { createViewHost } from "../public/shell-view-host.mjs";
import { createFocusedShellAdapter } from "../public/focused-shell-adapter.mjs";
import { createSettingsWorkspace } from "../public/settings-workspace.mjs";
import { createSessionContext } from "../public/session-context.mjs";

const appSource = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");

function extractFunction(name) {
  const start = appSource.search(new RegExp(`^(?:async )?function ${name}\\(`, "m"));
  assert.ok(start >= 0, `missing function ${name}`);
  const end = appSource.indexOf("\n}", start);
  assert.ok(end > start, `unterminated function ${name}`);
  return appSource.slice(start, end + 2);
}

function makeFakeDom() {
  class FakeClassList {
    constructor(el) { this.el = el; this.set = new Set(); }
    add(...names) { for (const n of names) if (n) this.set.add(n); }
    remove(...names) { for (const n of names) this.set.delete(n); }
    toggle(name, force) {
      const next = force === undefined ? !this.set.has(name) : Boolean(force);
      if (next) this.set.add(name);
      else this.set.delete(name);
      return next;
    }
    contains(name) { return this.set.has(name); }
  }
  class FakeElement {
    constructor(tagName = "div") {
      this.tagName = tagName.toUpperCase();
      this.ownerDocument = doc;
      this.children = [];
      this.parentNode = null;
      this.attributes = new Map();
      this.dataset = {};
      this.style = { setProperty() {} };
      this.hidden = false;
      this.disabled = false;
      this.open = false;
      this.value = "";
      this.textContent = "";
      this.classList = new FakeClassList(this);
      this.listeners = new Map();
      this.focused = false;
      this.scrollHeight = 0;
      this.clientHeight = 400;
      this.clientWidth = 800;
    }
    get parentElement() { return this.parentNode; }
    get childNodes() { return this.children; }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.body || cur === doc.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    get firstChild() { return this.children[0] || null; }
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.children.indexOf(this);
      return idx >= 0 ? this.parentNode.children[idx + 1] || null : null;
    }
    get nextElementSibling() { return this.nextSibling; }
    set className(val) {
      this.classList.set = new Set(String(val || "").split(/\s+/).filter(Boolean));
    }
    get className() { return [...this.classList.set].join(" "); }
    set id(val) { this.attributes.set("id", String(val)); }
    get id() { return this.attributes.get("id") || ""; }
    setAttribute(name, val) {
      this.attributes.set(name, String(val));
      if (name === "id") this.id = String(val);
      if (name.startsWith("data-")) {
        const key = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[key] = String(val);
      }
    }
    getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
    removeAttribute(name) { this.attributes.delete(name); }
    append(...nodes) {
      for (const node of nodes) {
        if (!node) continue;
        if (node.parentNode) node.remove();
        node.parentNode = this;
        this.children.push(node);
      }
    }
    prepend(...nodes) {
      for (let i = nodes.length - 1; i >= 0; i -= 1) {
        const node = nodes[i];
        if (!node) continue;
        if (node.parentNode) node.remove();
        node.parentNode = this;
        this.children.unshift(node);
      }
    }
    insertBefore(node, ref) {
      if (!node) return node;
      if (node.parentNode) node.remove();
      const idx = ref ? this.children.indexOf(ref) : -1;
      node.parentNode = this;
      if (idx === -1) this.children.push(node);
      else this.children.splice(idx, 0, node);
      return node;
    }
    replaceChildren(...nodes) {
      for (const child of [...this.children]) child.parentNode = null;
      this.children = [];
      this.append(...nodes);
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      const list = this.listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    }
    dispatchEvent(event) {
      const list = this.listeners.get(event.type) || [];
      for (const fn of [...list]) fn(event);
    }
    matches(selector) {
      return selector.split(",").some((part) => {
        const s = part.trim();
        if (!s) return false;
        if (s === "[hidden]") return this.hidden === true;
        if (s === "[data-side-panel-section]") return this.attributes.has("data-side-panel-section") || "sidePanelSection" in this.dataset;
        if (s === "dialog:modal" || s === ":modal") return this.tagName === "DIALOG" && this.open;
        if (s.startsWith("#")) return this.id === s.slice(1);
        if (s.startsWith(".")) return this.classList.contains(s.slice(1));
        if (/^[a-z]+$/i.test(s)) return this.tagName === s.toUpperCase();
        if (s === "[tabindex]") return this.tabIndex !== undefined;
        return false;
      });
    }
    closest(selector) {
      let cur = this;
      while (cur) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (el) => {
        for (const child of el.children) {
          if (child.matches(selector)) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    getBoundingClientRect() { return { top: 0, bottom: 400, left: 0, right: 800, width: 800, height: 400 }; }
    scrollIntoView() {}
    scrollTo() {}
    focus() { doc.activeElement = this; this.focused = true; }
    showModal() { this.open = true; }
    close() { this.open = false; }
  }
  const doc = {
    documentElement: null,
    body: null,
    activeElement: null,
    defaultView: {
      ResizeObserver: class { observe() {} disconnect() {} },
      MutationObserver: class { observe() {} disconnect() {} },
      addEventListener() {},
      removeEventListener() {},
      scrollTo() {},
      scrollX: 0,
      scrollY: 0,
    },
    createElement(tag) { return new FakeElement(tag); },
    createElementNS(_ns, tag) { return new FakeElement(tag); },
    createComment(text) { const c = new FakeElement("#comment"); c.textContent = text || ""; return c; },
    getSelection() { return null; },
    getElementById(id) { return this.body.querySelector(`#${id}`); },
    querySelector(sel) { return this.body.querySelector(sel); },
    querySelectorAll(sel) { return this.body.querySelectorAll(sel); },
    addEventListener() {},
    removeEventListener() {},
  };
  doc.documentElement = new FakeElement("html");
  doc.body = new FakeElement("body");
  doc.documentElement.append(doc.body);
  return { doc, FakeElement };
}

test("adapter and Classic collapse ownership stay consistent across durable collapse sync and unmount", () => {
  const { doc } = makeFakeDom();
  const viewHost = createViewHost({ document: doc });

  const layout = doc.createElement("div");
  const conversation = doc.createElement("div");
  const navigation = doc.createElement("div");
  const navActions = doc.createElement("div");
  navActions.className = "terminal-sidebar-actions";
  const updateBtn = doc.createElement("button");
  updateBtn.id = "sidebarUpdateButton";
  navActions.append(updateBtn);
  navigation.append(navActions);
  const home = doc.createElement("div");
  const composer = doc.createElement("div");
  const chat = doc.createElement("div");

  // Classic Events section initially collapsed (hidden=true)
  const eventsSection = doc.createElement("section");
  eventsSection.setAttribute("data-side-panel-section", "events");
  eventsSection.classList.add("collapsed");
  const eventsButton = doc.createElement("button");
  const eventsContent = doc.createElement("div");
  eventsContent.hidden = true;
  eventsSection.append(eventsButton, eventsContent);

  // Classic Optional Features section initially collapsed (hidden=true)
  const optionalSection = doc.createElement("section");
  optionalSection.setAttribute("data-side-panel-section", "optional-features");
  optionalSection.classList.add("collapsed");
  const optionalContent = doc.createElement("div");
  optionalContent.id = "sidePanelSectionOptionalFeatures";
  optionalContent.hidden = true;
  optionalSection.append(optionalContent);

  layout.append(conversation, navigation, home, composer, chat, eventsSection, optionalSection);
  doc.body.append(layout);

  const settingsWorkspace = createSettingsWorkspace({
    document: doc,
    viewHost,
    onNavigate() {},
    onInvoke() {},
  });
  const parking = doc.createElement("div");
  parking.append(settingsWorkspace.element);
  doc.body.append(parking);

  const adapter = createFocusedShellAdapter({
    document: doc,
    viewHost,
    nodes: { layout, conversation, navigation, home, composer, chat, settingsRoot: settingsWorkspace.element },
    sections: [{ id: "events", section: eventsSection, button: eventsButton, content: eventsContent }],
    onNavigate() {},
    onPreferences: () => true,
    onInvoke() {},
    getTools: () => ({ actions: [], pinnedIds: [], contextLabel: "" }),
    getContextActions: () => [],
    onBehaviorChange() {},
    onModel() {},
    onEffort() {},
    onScopedModels() {},
    getAttention: () => ({ items: [] }),
    onAttentionSelect() {},
    onOverviewAction() {},
    onHome() {},
  });

  // Mount Compact with Events inspector open
  adapter.update({ enabled: true, destination: "activity", inspector: "events", navigation: "left", title: "T1", homeCollapsed: true });
  settingsWorkspace.update({ enabled: true, destination: "activity", category: "appearance", target: {}, actions: [], features: [] });
  assert.equal(eventsContent.hidden, false, "mounted Events inspector must be visible");
  assert.equal(optionalContent.hidden, false, "mounted Optional Features settings content must be visible");

  // Simulate setSidePanelSectionCollapsed (from durable Classic collapse sync) while Events is mounted in Compact
  const setCollapsedFn = vm.runInNewContext(`(syncUsageVisibility, updateSidePanelSectionEditAffordance, clearUnreadEvents, revealSubagentLaunchSlotConfigIfDeferred, renderGitPanel, ensureGitPanelRepositoriesDiscovered, ensureSamplingParametersLoaded, persistSidePanelSectionState) => { ${extractFunction("setSidePanelSectionCollapsed")} return setSidePanelSectionCollapsed; }`)(
    () => {}, () => {}, () => {}, () => {}, () => {}, () => {}, () => {}, () => {},
  );
  // 1) Sync collapses Events in Classic while mounted in Compact: content must remain visible!
  setCollapsedFn({ id: "events", section: eventsSection, button: eventsButton, content: eventsContent }, true, { persist: false });
  assert.equal(eventsSection.classList.contains("collapsed"), true);
  assert.equal(eventsContent.hidden, false, "durable collapse sync must not hide content while borrowed into Compact");

  // 2) Later durable sync expands Events and Optional Features in Classic while still in Compact
  setCollapsedFn({ id: "events", section: eventsSection, button: eventsButton, content: eventsContent }, false, { persist: false });
  optionalSection.classList.remove("collapsed");
  assert.equal(eventsContent.hidden, false);

  // 3) Return to Classic: unmount must restore from CURRENT section class (expanded -> hidden=false), NOT stale mount-time snapshot (hidden=true)
  adapter.update({ enabled: false, destination: "conversation", inspector: null, navigation: "left", title: "T1", homeCollapsed: true });
  settingsWorkspace.update({ enabled: false, destination: "conversation", category: "appearance", target: {}, actions: [], features: [] });
  assert.equal(eventsContent.parentElement, eventsSection, "Events content returned to Classic section");
  assert.equal(eventsContent.hidden, false, "Events restored from current expanded section class, not stale mount snapshot");
  assert.equal(optionalContent.parentElement, optionalSection, "Optional Features content returned to Classic section");
  assert.equal(optionalContent.hidden, false, "Optional Features restored from current expanded section class");

  // 4) Top bar mode keeps Settings button visible
  adapter.update({ enabled: true, destination: "conversation", inspector: null, navigation: "top", title: "T1", homeCollapsed: true });
  const settingsBtn = navigation.querySelector(".terminal-settings-button");
  assert.ok(settingsBtn, "Settings gear button should exist in navigation actions");
  assert.equal(settingsBtn.hidden, false, "Settings gear must stay visible in Top bar mode");
});

test("saveSubagentLaunchSlotConfig guards A->B->A and same-tab session replacement on both success and failure", async () => {
  const ctx = vm.createContext({ assert, createSessionContext, cloneLaunchSlotRoles: (r) => JSON.parse(JSON.stringify(r)) });
  vm.runInContext(`
const sessionContext = createSessionContext();
let activeTabId = 'tab-A', activeTabGeneration = 0;
let tabs = [{ id: 'tab-A', cwd: '/a' }, { id: 'tab-B', cwd: '/b' }];
const activeDraftCwd = () => '';
function activeTabContext(tabId = activeTabId) { return sessionContext.capture(tabId); }
function isCurrentTabContext(c) { return sessionContext.isCurrent(c); }
${extractFunction("projectTargetFromContext")}
${extractFunction("isAliveProjectTarget")}
${extractFunction("isCurrentProjectTarget")}
let subagentLaunchSlotConfig = { revision: 1, roles: { worker: [{ id: 's1', model: 'm1' }] } };
let subagentLaunchSlotConfigTabId = 'tab-A';
let subagentLaunchSlotDraft = { worker: [{ id: 's1', model: 'm1' }] };
let subagentLaunchSlotScope = 'user';
let subagentLaunchSlotSaving = false;
let subagentLaunchSlotError = '';
let subagentLaunchSlotRequestToken = 0;
let subagentLaunchSlotReloadRequired = false;
const subagentLaunchSlotReloadTabs = new Set();
const announcements = [];
const reloadLoads = [];
const subagentLaunchSlotDraftRoles = () => subagentLaunchSlotDraft;
const renderSubagentLaunchSlots = () => {};
const setSubagentLaunchSlotAnnouncement = (m) => announcements.push(m);
const loadSubagentLaunchSlotConfig = async () => reloadLoads.push(activeTabId);
let apiResolver = null, apiRejector = null;
async function api() {
  return new Promise((resolve, reject) => { apiResolver = resolve; apiRejector = reject; });
}
let promptResolver = null, promptRejector = null;
const promptCalls = [];
async function sendPrompt(_kind, text, opts) {
  promptCalls.push({ text, targetTabId: opts?.targetTabId });
  return new Promise((resolve, reject) => { promptResolver = resolve; promptRejector = reject; });
}
${extractFunction("applySavedSubagentLaunchSlotConfig")}
${extractFunction("saveSubagentLaunchSlotConfig")}
${extractFunction("reloadActiveTabForSubagentLaunchSlots")}
`, ctx);

  await vm.runInContext(`(async () => {
    sessionContext.activate('tab-A');
    sessionContext.observeSession('tab-A', 'sess-1');
    // Start save on tab-A
    const save1 = saveSubagentLaunchSlotConfig();
    assert.equal(subagentLaunchSlotSaving, true);
    const resolveSave1 = apiResolver;

    // Switch A -> B -> A (generation advances, lifetime stays alive for tab-A)
    sessionContext.activate('tab-B');
    activeTabId = 'tab-B';
    sessionContext.activate('tab-A');
    activeTabId = 'tab-A';
    subagentLaunchSlotDraft = { worker: [{ id: 's1', model: 'newer-edit' }] };

    // Old save1 completes with reloadRequired:true -> reload tab IS remembered for alive tab-A,
    // but newer draft on tab-A must NOT be overwritten!
    resolveSave1({ data: { revision: 2, roles: { worker: [{ id: 's1', model: 'old-saved' }] }, changed: true, reloadRequired: true } });
    await save1;
    assert.equal(subagentLaunchSlotReloadTabs.has('tab-A'), true, 'alive origin tab should retain reload reminder');
    assert.equal(subagentLaunchSlotDraft.worker[0].model, 'newer-edit', 'stale save completion must not overwrite newer draft after A->B->A');
    assert.equal(announcements.length, 0);

    // Same-tab session replacement: error path must not pollute replacement session error state
    const save2 = saveSubagentLaunchSlotConfig();
    const rejectSave2 = apiRejector;
    sessionContext.observeSession('tab-A', 'sess-2');
    rejectSave2(new Error('stale failure'));
    await save2;
    assert.equal(subagentLaunchSlotError, '', 'stale failure after same-tab session replacement must not set error');

    // Launch-slot reload race: switching to tab-B while tab-A reloads clears tab-A reminder without reloading tab-B config
    subagentLaunchSlotReloadRequired = true;
    subagentLaunchSlotConfigTabId = 'tab-A';
    subagentLaunchSlotReloadTabs.add('tab-A');
    const reload1 = reloadActiveTabForSubagentLaunchSlots();
    const resolvePrompt1 = promptResolver;
    assert.equal(promptCalls.at(-1).targetTabId, 'tab-A');
    sessionContext.activate('tab-B');
    activeTabId = 'tab-B';
    resolvePrompt1();
    await reload1;
    assert.equal(subagentLaunchSlotReloadTabs.has('tab-A'), false, 'reloaded origin tab reminder should clear');
    assert.equal(reloadLoads.length, 0, 'stale reload completion must not load config into tab-B');

    // Launch-slot reload failure race: switching away before /reload rejects must not pollute tab-B error state
    sessionContext.activate('tab-A');
    activeTabId = 'tab-A';
    subagentLaunchSlotReloadRequired = true;
    subagentLaunchSlotConfigTabId = 'tab-A';
    subagentLaunchSlotError = '';
    const reload2 = reloadActiveTabForSubagentLaunchSlots();
    const rejectPrompt2 = promptRejector;
    sessionContext.activate('tab-B');
    activeTabId = 'tab-B';
    rejectPrompt2(new Error('reload boom'));
    await reload2;
    assert.equal(subagentLaunchSlotError, '', 'stale reload rejection must not pollute another tab error state');
  })()`, ctx);
});

test("opposite-scheme theme pick persists aligned themeSchemeMode and survives OS change; unavailable theme leaves mode intact", async () => {
  const ctx = vm.createContext({ assert });
  vm.runInContext(`
const stored = new Map();
let themeSchemeMode = 'dark';
let currentThemeName = 'catppuccin-mocha';
let osDark = true;
const events = [];
const availableThemes = [
  { name: 'catppuccin-mocha', label: 'Mocha', exports: { pageBg: '#11111b' } },
  { name: 'catppuccin-latte', label: 'Latte', exports: { pageBg: '#eff1f5' } },
];
const colorSchemeMedia = {
  get matches() { return osDark; },
  listeners: [],
  addEventListener(_t, fn) { if (!this.listeners.includes(fn)) this.listeners.push(fn); },
  removeEventListener(_t, fn) { const i = this.listeners.indexOf(fn); if (i >= 0) this.listeners.splice(i, 1); },
};
const document = {
  documentElement: { style: { setProperty() {}, colorScheme: '' } },
  body: { classList: { toggle() {} } },
  querySelector() { return null; },
};
const getComputedStyle = () => ({ getPropertyValue: () => '' });
const elements = { themeSelect: { value: '' }, themeSchemeToggle: null };
const themeColor = (_t, _k, fb) => fb;
const themeExportColor = (t, k, fb) => t.exports?.[k] || fb;
const themeExportCssValue = (_t, _k, fb) => fb;
const LOCAL_BACKGROUND_IMAGE_PATTERN = /.*/;
const BACKGROUND_OVERLAY_PATTERN = /.*/;
const SAFE_BACKGROUND_TOKEN_PATTERN = /.*/;
const rgbTriplet = (_c, fb) => fb;
const colorWithAlpha = (_c, _a, fb) => fb;
const applyCustomBackgroundOverride = () => {};
const displayThemeName = (n) => n;
const themeDisplayLabel = (t) => t.label || t.name;
const storeSchemeTheme = (s, n) => stored.set('scheme:' + s, n);
const storedSchemeTheme = (s) => stored.get('scheme:' + s) || null;
const storeThemeName = (n) => stored.set('theme', n);
const storeThemeMode = (m) => stored.set('mode', m);
const addEvent = (m) => events.push(m);
const THEME_DARK_DEFAULT = 'catppuccin-mocha';
const THEME_LIGHT_DEFAULT = 'catppuccin-latte';
const THEME_SCHEME_MODES = new Set(['light', 'dark', 'auto']);
let customBackgroundLoading = false;
const isOptionalFeatureEnabled = () => true;
const populateThemeSelect = () => {};
const setCustomBackgroundRecord = () => {};
const renderBackgroundControl = () => {};
const loadCustomBackgroundForTheme = async () => {};
function relativeLuminance(hex) { return hex === '#eff1f5' ? 0.9 : 0.05; }
${extractFunction("setThemeByName")}
${extractFunction("applyTheme")}
${extractFunction("osPrefersDark")}
${extractFunction("effectiveScheme")}
${extractFunction("effectiveThemeName")}
${extractFunction("renderThemeSchemeToggle")}
${extractFunction("applySchemeTheme")}
${extractFunction("chooseTheme")}
${extractFunction("handleOsSchemeChange")}
${extractFunction("updateColorSchemeListener")}
`, ctx);

  await vm.runInContext(`(async () => {
    // 1. Dark mode -> pick Light theme: mode switches to light and persists
    await chooseTheme('catppuccin-latte', { announce: true });
    assert.equal(themeSchemeMode, 'light');
    assert.equal(stored.get('mode'), 'light');
    assert.equal(stored.get('scheme:light'), 'catppuccin-latte');
    assert.equal(effectiveThemeName(), 'catppuccin-latte', 'reload uses persisted light theme');

    // 2. Auto mode (OS dark) -> pick Light theme: mode switches from auto to light, announces, and OS change does not revert it
    themeSchemeMode = 'auto';
    updateColorSchemeListener();
    await chooseTheme('catppuccin-latte', { announce: true });
    assert.equal(themeSchemeMode, 'light');
    assert.equal(colorSchemeMedia.listeners.length, 0, 'OS listener detached after leaving auto');
    assert.ok(events.some(e => /Theme mode switched from Auto to Light/.test(e)));
    osDark = true;
    handleOsSchemeChange();
    assert.equal(currentThemeName, 'catppuccin-latte');

    // 3. Real setThemeByName returns quietly for unavailable themes without altering active theme or persisted mode
    await chooseTheme('missing-theme', { announce: true });
    assert.equal(currentThemeName, 'catppuccin-latte');
    assert.equal(themeSchemeMode, 'light');
    assert.equal(stored.get('mode'), 'light');
    assert.equal(stored.get('theme'), 'catppuccin-latte');
  })()`, ctx);
});

test("Runtime settings passes requestPermission:true, reports retired Apply write failures, and Safety Guard Reset defaults updates dirty state", () => {
  const settingsDialogSource = extractFunction("openNativeSettingsDialog");
  assert.match(
    settingsDialogSource,
    /setAgentDoneNotificationsEnabled\(controls\.doneNotifications\.input\.checked, \{ requestPermission: true \}\);[\s\S]*if \(!dialogAlive\(\)\) \{ notifyRetiredApply\(\); return; \}[\s\S]*controls\.doneNotifications\.input\.checked = actualEnabled;/,
    "Runtime settings notifications must pass requestPermission:true, re-verify dialogAlive, and keep actual returned state",
  );
  assert.match(
    settingsDialogSource,
    /\} catch \(error\) \{\s*if \(!dialogAlive\(\)\) throw error;\s*outputModeApiDiagnostic =[\s\S]*?catch \(error\) \{\s*if \(!dialogAlive\(\)\) \{\s*addEvent\(`Settings Apply failed after the active thread or dialog changed: \$\{error\.message \|\| String\(error\)\}\. Earlier completed steps were not rolled back\.`, "error"\);\s*return;\s*\}\s*setNativeCommandError/,
    "Retired Runtime Apply write failures (including output-mode PUT failures) must emit an independent error event without touching a newer dialog",
  );
  assert.doesNotMatch(
    settingsDialogSource,
    /setThinkingOutputVisible\(/,
    "Runtime settings must not overwrite WebUI defaults thinkingOutputVisible",
  );
  const safetyGuardSource = extractFunction("openNativeSafetyGuardSetupDialog");
  assert.match(
    safetyGuardSource,
    /const updateSafetyGuardDirtyState = \(\) => \{[\s\S]*nativeSettingsDirty = JSON\.stringify\(collectConfig\(\)\) !== initialConfigJson;[\s\S]*body\.addEventListener\("input", updateSafetyGuardDirtyState\)[\s\S]*body\.addEventListener\("change", updateSafetyGuardDirtyState\)[\s\S]*"Reset defaults"[\s\S]*applyConfig\(defaults\)[\s\S]*updateSafetyGuardDirtyState\(\)/,
    "Safety Guard Setup must track dirty state on input, change, and Reset defaults",
  );
});
