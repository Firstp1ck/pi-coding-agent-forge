import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  GIT_FOOTER_TOOLTIP_COPY,
  GIT_FOOTER_WEBUI_PAYLOAD_TYPE,
  GIT_FOOTER_WEBUI_PAYLOAD_VERSION,
  GIT_FOOTER_WEBUI_STATUS_KEY,
  applyFooterUsageWindows,
  createGitFooterController,
  gitFooterChipShapeKey,
  normalizeFooterPayloadChip,
  normalizeFooterProviderUsage,
  normalizeFooterProviderUsageWindow,
  parseGitFooterWebuiPayloadRaw,
} from "../public/git-footer-controller.mjs";

const [app, css, producer, parser, usage] = await Promise.all([
  readFile(new URL("../public/app.js", import.meta.url), "utf8"),
  readFile(new URL("../public/styles.css", import.meta.url), "utf8"),
  readFile(new URL("../../pi-extension-git-footer-status/index.ts", import.meta.url), "utf8"),
  readFile(new URL("../../pi-extension-git-footer-status/provider-usage.ts", import.meta.url), "utf8"),
  readFile(new URL("../public/activity-usage-controller.mjs", import.meta.url), "utf8"),
]);

const between = (source, start, end) => {
  const startIndex = source.indexOf(start);
  assert.notEqual(startIndex, -1, `missing section start: ${start}`);
  const endIndex = source.indexOf(end, startIndex + start.length);
  assert.notEqual(endIndex, -1, `missing section end: ${end}`);
  return source.slice(startIndex, endIndex);
};

const claudeUsageSync = between(usage, "function claudeUsageWindowFromProvider", "function claudeUsageResetDate");
const claudeUsageRefresh = between(usage, "async function refreshClaude", "function schedule(provider");

// Producer & parser invariants (extension side).
assert.match(parser, /x-codex-primary-window-minutes/, "Codex parser should read the primary window duration");
assert.match(parser, /x-codex-secondary-window-minutes/, "Codex parser should read the secondary window duration");
assert.match(parser, /windowMinutes === 10_080\) return "weekly"/, "Codex weekly windows should have a truthful compact label");
assert.match(parser, /return fallback;/, "missing Codex durations should use neutral labels rather than guessed 5h\/7d labels");
assert.match(parser, /providerUsageWindows\(usage\)[\s\S]*\.map\(\(window\)/, "formatted text should use every available snapshot window");

assert.match(producer, /usageWindows\?:\s*\{\s*primaryPercent\?:\s*number;\s*secondaryPercent\?:\s*number;/s, "producer should type each usage window as independently optional");
assert.match(producer, /providerUsage\.primary \? \{ primaryPercent: providerUsage\.primary\.usedPercent \}/, "Usage chip should publish an available primary percentage");
assert.match(producer, /providerUsage\.secondary \? \{ secondaryPercent: providerUsage\.secondary\.usedPercent \}/, "Usage chip should publish an available secondary percentage");
assert.match(producer, /\.\.\.\(providerUsage \? \{ providerUsage \} : \{\}\)/, "footer payload should publish structured provider usage independently of Usage-chip visibility");
assert.match(producer, /latestProviderUsage = usage \? \{ \.\.\.usage, capturedAt: Date\.now\(\) \} : null;/, "provider-response capture should timestamp fresh usage snapshots");
assert.match(GIT_FOOTER_TOOLTIP_COPY.usage, /Provider subscription usage\.[^"]*every available provider-reported rate window\./, "Usage tooltip should explain that partial provider windows remain visible");

// Behavioral checks + negative controls for provider usage normalization & visual application.
assert.equal(normalizeFooterProviderUsage({ provider: "unknown", capturedAt: 1000, primary: { usedPercent: 20 } }), null, "negative control: unsupported providers must be rejected");
assert.equal(normalizeFooterProviderUsageWindow({ label: "5h", usedPercent: 120 }), null, "negative control: out-of-range percentages must be rejected");
const normalizedProvider = normalizeFooterProviderUsage({
  provider: "anthropic",
  capturedAt: 1_700_000_000_000,
  primary: { label: "5h", usedPercent: 35, resetAfterSeconds: 3600 },
  secondary: { label: "7d", usedPercent: 12, windowMinutes: 10_080 },
});
assert.equal(normalizedProvider?.provider, "anthropic");
assert.equal(normalizedProvider?.primary?.usedPercent, 35);
assert.equal(normalizedProvider?.secondary?.usedPercent, 12);

const parsedWithUsage = parseGitFooterWebuiPayloadRaw(JSON.stringify({
  type: GIT_FOOTER_WEBUI_PAYLOAD_TYPE,
  version: GIT_FOOTER_WEBUI_PAYLOAD_VERSION,
  main: [{ key: "usage", label: "usage", value: "5h 35% · 7d 12%", usageWindows: { primaryPercent: 35, secondaryPercent: 12 } }],
  meta: [{ key: "git", label: "git", value: "main" }],
  providerUsage: normalizedProvider,
}));
assert.equal(parsedWithUsage?.providerUsage?.provider, "anthropic", "footer payload parsing should retain normalized provider usage metadata");

// Chip usage-window normalization accepts partial windows and never parses display text.
assert.deepEqual(
  normalizeFooterPayloadChip({ key: "usage", value: "5h 40%", usageWindows: { primaryPercent: 40 } }, 0).usageWindows,
  { primaryPercent: 40 },
);
assert.deepEqual(
  normalizeFooterPayloadChip({ key: "usage", value: "7d 65%", usageWindows: { secondaryPercent: 65 } }, 0).usageWindows,
  { secondaryPercent: 65 },
);
assert.equal(
  normalizeFooterPayloadChip({ key: "usage", value: "5h 40% · 7d 65%" }, 0).usageWindows,
  undefined,
  "negative control: usage-window normalization must not parse display text",
);

// Claude Usage panel sync & app.js wiring.
assert.match(claudeUsageSync, /providerUsage\?\.provider !== "anthropic"[\s\S]*source: "git-footer-status-provider-headers"[\s\S]*windows/, "Claude Usage should consume the same live Anthropic header snapshot as the footer");
assert.match(claudeUsageSync, /capturedAt \+ resetAfterSeconds \* 1000/, "relative reset times should be anchored to provider capture time instead of drifting on each render");
assert.match(claudeUsageRefresh, /if \(!forceCli && syncFooter\(\)\) return;/, "scheduled Claude refreshes should prefer the live footer snapshot");
assert.match(app, /onProviderUsage:\s*\(payload\) => activityUsage\.syncFooter\(payload\)/, "incoming footer status should wire live provider usage to activityUsage.syncFooter");
assert.match(app, /activityUsage\.refreshClaude\(\{ forceCli: true \}\)/, "the explicit Refresh usage button should retain the CLI fallback path");

// Behavioral check: incoming status syncs provider usage AND optimistic branch preserves providerUsage.
function makeStyleNode(tag = "span", className = "", text) {
  const classes = new Set(String(className || "").split(/\s+/).filter(Boolean));
  const attrs = new Map();
  const styles = new Map();
  const node = {
    tagName: tag.toUpperCase(),
    children: [],
    _text: text !== undefined ? String(text) : "",
    classList: {
      add: (...c) => c.forEach((x) => x && classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      contains: (c) => classes.has(c),
    },
    style: {
      setProperty: (k, v) => styles.set(k, String(v)),
      getPropertyValue: (k) => styles.get(k) || "",
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    addEventListener() {},
    append(...items) { this.children.push(...items.filter(Boolean)); },
    get textContent() { return this.children.length ? this.children.map((c) => c.textContent).join("") : this._text; },
    set textContent(v) { this.children = []; this._text = String(v ?? ""); },
    querySelector(sel) {
      const cls = sel.replace(/^\./, "");
      for (const c of this.children) {
        if (c.classList.contains(cls)) return c;
        const found = c.querySelector?.(sel);
        if (found) return found;
      }
      return null;
    },
  };
  return node;
}

const syncedPayloads = [];
const statusEntries = new Map();
const controller = createGitFooterController({
  make: makeStyleNode,
  getStatusEntries: () => statusEntries,
  getActiveTabId: () => "tab-1",
  contextUsageActiveColor: (pct) => ({ color: `rgb(${pct},0,0)`, glow: `rgba(${pct},0,0,0.42)` }),
  applyFooterTooltip: (node, tooltip) => {
    node.setAttribute("data-tooltip", tooltip);
    node.setAttribute("aria-label", tooltip.replace(/\s+/g, " "));
    return node;
  },
  onProviderUsage: (payload) => syncedPayloads.push(payload),
});

const rawPayload = JSON.stringify({
  type: GIT_FOOTER_WEBUI_PAYLOAD_TYPE,
  version: GIT_FOOTER_WEBUI_PAYLOAD_VERSION,
  main: [{ key: "usage", label: "usage", value: "5h 35%", title: "5h: 35%", usageWindows: { primaryPercent: 35 } }],
  meta: [{ key: "git", label: "git", value: "main" }],
  providerUsage: normalizedProvider,
});
statusEntries.set(GIT_FOOTER_WEBUI_STATUS_KEY, rawPayload);
controller.handleStatusUpdate(rawPayload, "tab-1");
assert.equal(syncedPayloads.length, 1, "incoming footer status should update Claude Usage immediately");

controller.applyOptimisticBranch("feat/test", { tabId: "tab-1", generation: 1 });
const afterBranch = parseGitFooterWebuiPayloadRaw(statusEntries.get(GIT_FOOTER_WEBUI_STATUS_KEY));
assert.equal(afterBranch.meta.find((c) => c.key === "git").value, "feat/test");
assert.equal(afterBranch.providerUsage?.provider, "anthropic", "optimistic branch updates should preserve the provider snapshot used by Claude Usage");

// Visual lane clamping + missing lane empty.
const laneNode = makeStyleNode("span");
applyFooterUsageWindows(laneNode, { primaryPercent: 140 }, () => ({ color: "#f00", glow: "#f00" }));
assert.equal(laneNode.style.getPropertyValue("--usage-primary"), "100.0%", "primary visual should clamp to 100%");
assert.equal(laneNode.style.getPropertyValue("--usage-secondary"), "0.0%", "missing secondary lane should remain empty");

const negNode = makeStyleNode("span");
applyFooterUsageWindows(negNode, { secondaryPercent: -10 }, () => ({ color: "#0f0", glow: "#0f0" }));
assert.equal(negNode.style.getPropertyValue("--usage-primary"), "0.0%", "missing primary lane should remain empty");
assert.equal(negNode.style.getPropertyValue("--usage-secondary"), "0.0%", "negative percentage should clamp to 0%");

// Shape key ignores changing Usage titles & percentages, tracks visual capability boolean.
const shapeA = gitFooterChipShapeKey({ key: "usage", label: "usage", value: "5h 20%", title: "5h: 20%", usageWindows: { primaryPercent: 20 } });
const shapeB = gitFooterChipShapeKey({ key: "usage", label: "usage", value: "5h 80%", title: "5h: 80%", usageWindows: { primaryPercent: 80 } });
const shapeNoWindows = gitFooterChipShapeKey({ key: "usage", label: "usage", value: "5h 80%", title: "5h: 80%" });
assert.equal(shapeA, shapeB, "dynamic Usage titles and percentages should not force a full footer rebuild");
assert.notEqual(shapeA, shapeNoWindows, "negative control: gaining/losing usageWindows capability must change shape key");

// Initial render + in-place update refresh tooltip, aria-label, and CSS lane widths.
const metricNode = controller.renderPayloadMetric(
  { key: "usage", label: "usage", value: "5h 20%", title: "5h: 20%", usageWindows: { primaryPercent: 20, secondaryPercent: 10 } },
  { main: [], meta: [] },
);
assert.equal(metricNode.style.getPropertyValue("--usage-primary"), "20.0%");
assert.equal(metricNode.style.getPropertyValue("--usage-secondary"), "10.0%");
controller.updateChipNodeValue(
  metricNode,
  { key: "usage", label: "usage", value: "5h 75% · 7d 50%", title: "5h: 75% · resets 1h", usageWindows: { primaryPercent: 75, secondaryPercent: 50 } },
  ".footer-metric-value",
);
assert.equal(metricNode.style.getPropertyValue("--usage-primary"), "75.0%", "live updates should refresh primary width in place");
assert.equal(metricNode.style.getPropertyValue("--usage-secondary"), "50.0%", "live updates should refresh secondary width in place");
assert.match(metricNode.getAttribute("data-tooltip"), /5h: 75% · resets 1h/, "in-place Usage updates should rebuild dynamic tooltip");
assert.match(metricNode.getAttribute("aria-label"), /5h: 75% · resets 1h/, "in-place tooltip updates should keep aria-label current");

const sharedOverlay = css.match(/\.footer-usage-card\.has-usage-windows::before,\s*\.footer-usage-card\.has-usage-windows::after\s*\{([^}]+)\}/s)?.[1] ?? "";
const primaryLane = css.match(/\.footer-usage-card\.has-usage-windows::before\s*\{([^}]+)\}/s)?.[1] ?? "";
const secondaryLane = [...css.matchAll(/\.footer-usage-card\.has-usage-windows::after\s*\{([^}]+)\}/gs)]
  .map((match) => match[1] ?? "")
  .find((body) => /bottom:\s*0/.test(body)) ?? "";
const foreground = css.match(/\.footer-usage-card > \*\s*\{([^}]+)\}/s)?.[1] ?? "";

assert.match(sharedOverlay, /height:\s*50%/, "each usage lane should occupy half the chip height");
assert.match(sharedOverlay, /background:\s*var\(--context-card-gradient\)/, "usage lanes should reuse the Context gradient");
assert.match(sharedOverlay, /opacity:\s*0\.34/, "usage lanes should retain Context-like translucent contrast");
assert.match(primaryLane, /top:\s*0/, "primary lane should be the top lane");
assert.match(primaryLane, /border-bottom:\s*1px solid/, "the two lanes should have a subtle visual separator");
assert.match(primaryLane, /var\(--usage-primary\)/, "top lane width should use the primary percentage");
assert.match(secondaryLane, /bottom:\s*0/, "secondary lane should be the bottom lane");
assert.match(secondaryLane, /var\(--usage-secondary\)/, "bottom lane width should use the secondary percentage");
assert.match(foreground, /position:\s*relative/, "Usage content should establish foreground positioning");
assert.match(foreground, /z-index:\s*1/, "Usage text should stay above both overlays");

console.log("footer provider usage visual static tests passed");
