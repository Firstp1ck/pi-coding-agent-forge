import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createGitFooterController } from "../public/git-footer-controller.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [html, app, css] = await Promise.all([
  readFile(join(root, "public", "index.html"), "utf8"),
  readFile(join(root, "public", "app.js"), "utf8"),
  readFile(join(root, "public", "styles.css"), "utf8"),
]);

assert.match(
  html,
  /id="gitFooterContextMenu"[^>]*role="menu"[^>]*aria-label="Git footer box actions"[^>]*hidden[\s\S]*data-git-footer-menu-action="disable"[\s\S]*Disable this box[\s\S]*data-git-footer-menu-action="visibility"[\s\S]*Open Git-footer Visibility/,
  "the page should provide both requested Git footer context-menu actions",
);
assert.match(
  html,
  /role="menuitemcheckbox"[^>]*aria-checked="false"[^>]*data-git-footer-menu-action="toggle-advanced"[^>]*hidden>Toggle advanced<\/button>/,
  "the advanced-layout action should be a hidden-by-default checkbox menu item",
);

// Behavioral verification + negative controls for Git footer context menu on extracted controller.
{
  function makeNode(tag, className = "", text) {
    const classes = new Set(String(className || "").split(/\s+/).filter(Boolean));
    const attrs = new Map();
    const listeners = new Map();
    const node = {
      tagName: tag.toUpperCase(),
      children: [],
      parentNode: null,
      dataset: {},
      style: { left: "", top: "", setProperty() {} },
      hidden: false,
      disabled: false,
      focused: false,
      isConnected: true,
      _text: text !== undefined ? String(text) : "",
      classList: {
        add: (...c) => c.forEach((x) => x && classes.add(x)),
        remove: (...c) => c.forEach((x) => classes.delete(x)),
        contains: (c) => classes.has(c),
        toggle: (c, f) => (f ? classes.add(c) : classes.delete(c)),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      removeAttribute: (k) => attrs.delete(k),
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatch(type, ev = {}) {
        const event = { target: node, preventDefault() {}, stopPropagation() {}, ...ev };
        for (const fn of listeners.get(type) || []) fn(event);
      },
      append(...items) {
        for (const item of items) {
          if (!item) continue;
          item.parentNode = node;
          node.children.push(item);
        }
      },
      replaceChildren(...items) {
        node.children = [];
        node.append(...items);
      },
      get textContent() { return node.children.length ? node.children.map((c) => c.textContent).join("") : node._text; },
      set textContent(v) { node.children = []; node._text = String(v ?? ""); },
      focus() { node.focused = true; doc.activeElement = node; },
      getBoundingClientRect() { return { left: 10, top: 20, width: 160, height: 80, bottom: 100 }; },
      matches(sel) {
        for (const part of sel.split(",").map((s) => s.trim())) {
          let r = part;
          if (r.includes(":not([disabled])")) { if (node.disabled) continue; r = r.replace(":not([disabled])", ""); }
          if (r.includes(":not([hidden])")) { if (node.hidden) continue; r = r.replace(":not([hidden])", ""); }
          let ok = true;
          for (const m of r.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)) {
            const k = m[1];
            const val = k.startsWith("data-")
              ? node.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())]
              : node.getAttribute(k);
            if (m[2] === undefined ? val == null : String(val) !== m[2]) ok = false;
            r = r.replace(m[0], "");
          }
          for (const m of r.matchAll(/\.([A-Za-z0-9_-]+)/g)) {
            if (!node.classList.contains(m[1])) ok = false;
            r = r.replace(m[0], "");
          }
          if (ok) return true;
        }
        return false;
      },
      closest(sel) {
        let cur = node;
        while (cur) {
          if (cur.matches(sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of n.children) {
            if (c.matches(sel)) out.push(c);
            walk(c);
          }
        };
        walk(node);
        return out;
      },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
    };
    return node;
  }

  const doc = { activeElement: null, body: makeNode("body") };
  const menu = makeNode("div", "git-footer-context-menu");
  menu.hidden = true;
  const disableBtn = makeNode("button");
  disableBtn.setAttribute("role", "menuitem");
  disableBtn.dataset.gitFooterMenuAction = "disable";
  const advancedBtn = makeNode("button");
  advancedBtn.setAttribute("role", "menuitemcheckbox");
  advancedBtn.setAttribute("aria-checked", "false");
  advancedBtn.dataset.gitFooterMenuAction = "toggle-advanced";
  advancedBtn.hidden = true;
  const visibilityBtn = makeNode("button");
  visibilityBtn.setAttribute("role", "menuitem");
  visibilityBtn.dataset.gitFooterMenuAction = "visibility";
  menu.append(disableBtn, advancedBtn, visibilityBtn);

  const visibilityDialog = makeNode("dialog");
  visibilityDialog.open = false;
  visibilityDialog.showModal = () => { visibilityDialog.open = true; };
  visibilityDialog.close = () => { visibilityDialog.open = false; };
  const visibilityBody = makeNode("div");
  const visibilityStatus = makeNode("div");

  let layout = "flat";
  const promptCalls = [];
  const apiCalls = [];
  const controller = createGitFooterController({
    document: doc,
    window: { innerWidth: 300, innerHeight: 200 },
    elements: {
      gitFooterContextMenu: menu,
      gitFooterVisibilityDialog: visibilityDialog,
      gitFooterVisibilityBody: visibilityBody,
      gitFooterVisibilityStatus: visibilityStatus,
    },
    make: makeNode,
    scheduleMicrotask: (fn) => fn(),
    getContext: () => ({ tabId: "t1", generation: 1 }),
    isCurrent: () => true,
    isAlive: () => true,
    captureProjectTarget: () => ({ tabId: "t1", generation: 1 }),
    isCurrentProjectTarget: () => true,
    getFooterScopedModelLayout: () => layout,
    toggleFooterScopedModelLayout: () => { layout = layout === "advanced" ? "flat" : "advanced"; },
    resolveAvailableCommandName: (name) => name,
    sendPrompt: async (kind, text, opts) => { promptCalls.push({ kind, text, opts }); },
    api: async (url, opts) => { apiCalls.push({ url, opts }); return { ok: true }; },
  });

  // Metric and metadata chips both bind context menu with pointer & keyboard shortcuts.
  const metricNode = controller.renderPayloadMetric({ key: "tokens", label: "tokens", value: "1k" }, { main: [], meta: [] });
  const metaNode = controller.renderPayloadMeta({ key: "model", label: "model", value: "opus" }, { id: "t1", title: "T1" }, { main: [], meta: [] });
  assert.equal(metricNode.getAttribute("aria-keyshortcuts"), "ContextMenu Shift+F10");
  assert.equal(metaNode.getAttribute("aria-keyshortcuts"), "ContextMenu Shift+F10");

  // Pointer contextmenu clamps inside viewport and names the clicked box.
  metricNode.dispatch("contextmenu", { clientX: 290, clientY: 190 });
  assert.equal(menu.hidden, false);
  assert.equal(disableBtn.textContent, "Disable tokens box");
  assert.equal(advancedBtn.hidden, true, "negative control: Toggle advanced must stay hidden on non-model chips");
  assert.equal(menu.style.left, "132px", "menu x must clamp inside viewport width");
  assert.equal(menu.style.top, "112px", "menu y must clamp inside viewport height");

  // Outside click closes menu; click inside does NOT close menu (negative control).
  controller.handleDocumentPointerDown({ target: disableBtn });
  assert.equal(menu.hidden, false, "negative control: pointerdown inside menu must not close it");
  controller.handleDocumentPointerDown({ target: makeNode("div", "outside") });
  assert.equal(menu.hidden, true, "clicking outside should close the Git footer context menu");

  // Keyboard activation (ContextMenu & Shift+F10) on model chip reveals Toggle advanced checkbox.
  metaNode.dispatch("keydown", { key: "ContextMenu" });
  assert.equal(menu.hidden, false);
  assert.equal(advancedBtn.hidden, false);
  assert.equal(advancedBtn.textContent, "Toggle advanced");
  assert.equal(advancedBtn.getAttribute("aria-checked"), "false");

  // Keyboard navigation: ArrowDown, ArrowUp, End, Home, Escape.
  controller.handleContextMenuKeydown({ key: "ArrowDown", preventDefault() {} });
  assert.equal(doc.activeElement, advancedBtn);
  controller.handleContextMenuKeydown({ key: "End", preventDefault() {} });
  assert.equal(doc.activeElement, visibilityBtn);
  controller.handleContextMenuKeydown({ key: "Home", preventDefault() {} });
  assert.equal(doc.activeElement, disableBtn);
  controller.handleContextMenuKeydown({ key: "ArrowUp", preventDefault() {} });
  assert.equal(doc.activeElement, visibilityBtn);
  controller.handleContextMenuKeydown({ key: "Escape", preventDefault() {} });
  assert.equal(menu.hidden, true);

  // Sync advanced menu item after layout flips to advanced -> "Toggle Simple" + aria-checked="true".
  layout = "advanced";
  metaNode.dispatch("keydown", { key: "F10", shiftKey: true });
  assert.equal(advancedBtn.textContent, "Toggle Simple");
  assert.equal(advancedBtn.getAttribute("aria-checked"), "true");

  // Dispatch disable action -> persists hide key and requests forced payload refresh.
  controller.handleContextMenuClick({ target: disableBtn });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(promptCalls.at(-1)?.text, "/git-footer-visibility hide webui model");
  assert.equal(apiCalls.at(-1)?.url, "/api/prompt");

  // Dispatch visibility action -> opens visibility dialog.
  metaNode.dispatch("contextmenu", { clientX: 20, clientY: 20 });
  controller.handleContextMenuClick({ target: visibilityBtn });
  assert.equal(visibilityDialog.open, true);
}

// Scoped model picker & layout assertions (still in app.js + styles.css).
assert.match(
  app,
  /const FOOTER_SCOPED_MODEL_LAYOUT_STORAGE_KEY = "pi-webui-footer-scoped-model-layout-v1"[\s\S]*function normalizeFooterScopedModelLayout\(value\)[\s\S]*value === "advanced" \? "advanced" : "flat"[\s\S]*localStorage\.setItem\(FOOTER_SCOPED_MODEL_LAYOUT_STORAGE_KEY, next\)/,
  "the browser-local layout preference should normalize unknown values and persist explicit flat or advanced state",
);
assert.match(
  app,
  /window\.addEventListener\("storage"[\s\S]*event\.key === FOOTER_SCOPED_MODEL_LAYOUT_STORAGE_KEY[\s\S]*setFooterScopedModelLayout\(event\.newValue, \{ persist: false \}\)/,
  "same-origin Web UI tabs should adopt advanced-layout storage changes without rewriting them",
);
assert.match(
  app,
  /function setFooterScopedModelLayout\([\s\S]*syncGitFooterAdvancedMenuItem\(\)[\s\S]*renderFooter\(\)/,
  "live layout adoption should refresh an open checkbox",
);
assert.match(
  app,
  /function footerModelPickerRenderKey\(\)[\s\S]*footerScopedModelLayout[\s\S]*orderedFooterScopedModels\(\)/,
  "layout and scoped order should invalidate open-picker fast rendering",
);
assert.match(
  app,
  /function footerScopedModelProviderGroups\(models = orderedFooterScopedModels\(\)\)[\s\S]*modelsByProvider\.get\(provider\)\.push\(model\)[\s\S]*sort\(\(\[a\], \[b\]\) => compareFooterScopedModelProviders\(a, b\)\)[\s\S]*models: providerModels/,
  "provider grouping should sort provider columns while preserving each provider's existing model order",
);
assert.match(
  app,
  /footer-model-provider-column[\s\S]*dataset\.footerProviderIndex = String\(providerIndex\)[\s\S]*setAttribute\("role", "group"\)[\s\S]*setAttribute\("aria-labelledby", heading\.id\)[\s\S]*renderFooterModelOption\(model, \{ advanced: true, providerIndex, modelIndex, initialKey \}\)/,
  "advanced rendering should expose labelled provider groups and stable provider/model indices",
);
assert.match(
  app,
  /function footerScopedModelOrderWithProviderOrder\(provider, providerOrder\)[\s\S]*allowedKeys[\s\S]*nextProviderKeys[\s\S]*String\(model\?\.provider \|\| ""\) === provider[\s\S]*function commitFooterScopedModelProviderOrder[\s\S]*commitFooterScopedModelOrder\(nextOrder/,
  "advanced provider reordering should replace only that provider's existing global order slots",
);
assert.match(
  app,
  /function handleAdvancedFooterModelKeydown\(event, model\)[\s\S]*event\.key === "Enter" \|\| event\.key === " "[\s\S]*!event\.repeat[\s\S]*applyFooterModel\(model\)[\s\S]*event\.key === "Escape"[\s\S]*setFooterModelPickerOpen\(false, \{ restoreFocus: true \}\)[\s\S]*event\.altKey[\s\S]*moveFooterScopedModelWithinProviderByOffset[\s\S]*event\.key === "ArrowUp" \|\| event\.key === "ArrowDown" \|\| event\.key === "Home" \|\| event\.key === "End"[\s\S]*event\.key === "ArrowLeft" \|\| event\.key === "ArrowRight"/,
  "advanced options should implement provider-local reorder, apply, close/focus restoration, row, and provider keyboard contracts",
);
assert.match(
  app,
  /function focusAdvancedFooterModelOption\([\s\S]*scrollIntoView\(\{ block: "nearest", inline: "nearest" \}\)/,
  "advanced navigation should reveal focused options",
);
assert.match(
  app,
  /function syncAdvancedFooterModelRovingTabStop\([\s\S]*option\.tabIndex = option === target \? 0 : -1[\s\S]*restoreScopedControlContinuity[\s\S]*syncAdvancedFooterModelRovingTabStop\(\)/,
  "footer rerenders should preserve one advanced roving tab stop",
);
assert.match(
  app,
  /let footerModelApplyInFlight = false[\s\S]*async function applyFooterModel\(model\)[\s\S]*footerModelApplyInFlight[\s\S]*footerModelPickerOpen = false[\s\S]*renderFooter\(\)[\s\S]*await api\("\/api\/model"[\s\S]*footerModelApplyInFlight = false/,
  "model application should close synchronously and reject duplicate in-flight activation",
);
assert.match(
  app,
  /Drag within provider[\s\S]*Alt\+Up\/Down reorders[\s\S]*Home\/End[\s\S]*Enter\/Space[\s\S]*help\.id = "footerModelPickerHelp"[\s\S]*setAttribute\("aria-describedby", help\.id\)/,
  "the picker should programmatically associate complete advanced reorder and keyboard help",
);
assert.match(
  app,
  /if \(advanced\) \{[\s\S]*handleAdvancedFooterModelKeydown\(event, model\)[\s\S]*\} else \{[\s\S]*event\.altKey[\s\S]*moveFooterScopedModelByOffset[\s\S]*\}\s*button\.addEventListener\("pointerdown", \(event\) => beginFooterScopedModelPointerDrag/,
  "flat and advanced options should share pointer reordering while retaining their mode-specific keyboard handlers",
);
assert.match(
  css,
  /body\.footer-model-picker-open \.workspace-column \{[\s\S]*z-index:\s*112;[\s\S]*body\.footer-model-picker-open \.workspace-column > \.chat-panel,[\s\S]*overflow:\s*visible;/,
  "an open picker should escape the chat-panel clip and stack its workspace above side panels",
);
assert.match(
  css,
  /\.footer-model-picker-advanced \{[\s\S]*width:\s*max-content;[\s\S]*max-width:\s*calc\(100vw - 1rem\);[\s\S]*\.footer-model-picker-advanced \.footer-model-picker-source \{[\s\S]*contain:\s*inline-size;[\s\S]*width:\s*100%;[\s\S]*max-width:\s*none;[\s\S]*\.footer-model-provider-columns \{[\s\S]*grid-auto-flow:\s*column;[\s\S]*grid-auto-columns:\s*13rem;[\s\S]*width:\s*fit-content;[\s\S]*max-width:\s*calc\(100vw - 2\.5rem\);[\s\S]*overflow:\s*auto;/,
  "desktop advanced layout should give help text the full picker width, grow by provider count, stop at the viewport, and scroll internally",
);
assert.match(
  css,
  /\.footer-model-picker-advanced \.footer-model-option\[data-footer-model-key\] \{[\s\S]*cursor:\s*grab;[\s\S]*touch-action:\s*none;[\s\S]*user-select:\s*none;/,
  "advanced models should expose draggable styling",
);
assert.match(
  css,
  /\.footer-model-provider-column:focus-within[\s\S]*\.footer-model-provider-title[\s\S]*\.footer-model-picker-advanced \.footer-model-option:focus-visible/,
  "provider headings, focused columns, and focused models should remain visible",
);
assert.match(
  css,
  /@media \(max-width: 720px\), \(max-device-width: 720px\), \(pointer: coarse\) and \(hover: none\)[\s\S]*\.footer-model-picker-advanced \{[\s\S]*overflow:\s*hidden;[\s\S]*\.footer-model-provider-columns \{[\s\S]*grid-auto-flow:\s*row;[\s\S]*grid-template-columns:\s*minmax\(0, 1fr\);[\s\S]*overflow-x:\s*hidden;/,
  "narrow advanced layout should stack providers and keep horizontal overflow inside the viewport",
);

console.log("git-footer-context-menu-static.test.mjs passed");
