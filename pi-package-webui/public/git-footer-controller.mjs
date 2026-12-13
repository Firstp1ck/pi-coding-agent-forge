export const GIT_FOOTER_WEBUI_STATUS_KEY = "git-footer-webui";
export const GIT_FOOTER_WEBUI_PAYLOAD_TYPE = "firstpick.git-footer-status.footer";
export const GIT_FOOTER_WEBUI_PAYLOAD_VERSION = 1;
export const GIT_FOOTER_WEBUI_PAYLOAD_CACHE_KEY = "pi-webui-git-footer-webui-payload-cache";
export const GIT_FOOTER_PAYLOAD_REQUEST_TIMEOUT_MS = 10_000;
export const GIT_FOOTER_PAYLOAD_SETTLEMENT_TIMEOUT_MS = 2_000;

export const FOOTER_MIDDLE_TRUNCATION_END_CHARS = 16;
export const FOOTER_MIDDLE_TRUNCATION_MIN_START_CHARS = 6;

export const GIT_BRANCH_TYPE_SUGGESTIONS = Object.freeze([
  "feat",
  "fix",
  "change",
  "perf",
  "test",
  "chore",
  "refactor",
  "docs",
  "style",
  "build",
  "ci",
  "revert",
]);

export const GIT_FOOTER_WEBUI_VISIBILITY_DEFAULTS = Object.freeze({
  tokens: true,
  cache: true,
  pi: true,
  speed: true,
  cost: true,
  context: true,
  model: true,
  thinking: true,
  cwd: true,
  "cwd-branch": true,
  "git-status": true,
  "extension-statuses": true,
  git: true,
  "git-state": true,
  sync: true,
  changes: true,
  "git-extra": true,
  worktree: true,
  "context-meta": true,
  "git-branch-indicator": false,
  "git-detached": true,
  "git-operation": true,
  "git-ahead": true,
  "git-behind": true,
  "git-upstream": true,
  "git-staged": true,
  "git-unstaged": true,
  "git-untracked": true,
  "git-conflicted": true,
  "git-clean": true,
  "git-stash": true,
  "git-submodules": true,
  "git-worktrees": true,
  "git-tag": true,
  "git-last-commit-age": true,
  "git-signing-mismatch": true,
  "webui-fetch-state": true,
  "webui-refresh-button": true,
  "webui-details-button": true,
  "webui-cwd-picker": true,
  "webui-pi-calibration": true,
  "webui-context-auto-compaction": true,
  "webui-branch-picker": true,
  "webui-git-init": true,
  "webui-sync-push": true,
  "webui-changes-modal": true,
  "webui-git-tools-modal": true,
  "webui-model-picker": true,
  "webui-thinking-picker": true,
  "webui-changed-files-popover": true,
});

export const FOOTER_PAYLOAD_TONES = new Set(["pink", "blue", "mauve", "yellow", "green", "teal"]);
export const FOOTER_PAYLOAD_ACTIONS = new Set(["calibrate-current", "calibrate-probe"]);
export const FOOTER_CHANGED_FILE_KINDS = new Set(["modified", "staged", "untracked", "conflicted"]);
export const FOOTER_CHANGED_FILE_KIND_ORDER = Object.freeze(["modified", "staged", "untracked", "conflicted"]);
export const FOOTER_CHANGED_FILE_KIND_LABELS = Object.freeze({
  modified: "Modified",
  staged: "Staged",
  untracked: "Untracked",
  conflicted: "Conflicted",
});
export const FOOTER_META_CLASS_BY_KEY = new Map([
  ["cwd", "footer-workspace"],
  ["git", "footer-branch"],
  ["git-state", "footer-git-state"],
  ["sync", "footer-sync"],
  ["changes", "footer-changes"],
  ["git-extra", "footer-git-extra"],
  ["worktree", "footer-worktree"],
  ["context", "footer-context"],
  ["model", "footer-model"],
  ["thinking", "footer-thinking"],
]);

export const GIT_FOOTER_TOOLTIP_COPY = Object.freeze({
  tokens: "Session token totals. ↑ is input/prompt tokens; ↓ is assistant output tokens.",
  cache: "Provider prompt-cache usage. R is cache-read tokens; W is cache-write tokens.",
  pi: "Estimated initial Pi prompt size before your message. … means the estimate is still pending.",
  speed: "Assistant streaming speed. Shows live output tokens for the current reply and current or last tokens per second.",
  cost: "Estimated session cost. sub means subscription-backed provider; api means metered API usage.",
  context: "Context window pressure. Shows percent used over the model limit; auto means auto-compaction is enabled.",
  usage: "Provider subscription usage. Shows the used share of every available provider-reported rate window.",
  cwd: "Active working directory for this Web UI thread.",
  git: "Current Git branch. detached means HEAD is not on a branch; no repo means the cwd is outside a Git work tree.",
  "git-state": "Active Git operation or detached state. Finish or abort rebase/merge/cherry-pick/revert/bisect before normal commits.",
  sync: "Remote tracking divergence. ↑ means local commits to push; ↓ means remote commits to pull. Incoming-only Sync pulls from origin; outgoing Sync uses the confirmed push flow, including the guarded force-with-lease fallback when needed.",
  changes: "Working tree and fetched remote summary. 🟢 staged, ✏️ modified unstaged, ➕ untracked, ⚠️ conflicted; ⬇️ means fetched remote commits to pull; 🔄/✓/⚠️ fetch shows the thread git fetch state; ✅ means no changes.",
  "git-extra": "Extra Git signals. 📦 stash, 🧩 dirty submodules, 🌳 worktrees, 🏷️ tag at HEAD, 🕒 last commit age, 🔓 signing mismatch.",
  worktree: "Git worktree checkout for this thread. Use branch worktrees to work on branches in parallel without switching this checkout.",
  model: "Scoped model for this thread.",
  thinking: "Reasoning/thinking effort for this thread.",
});

export const GIT_FOOTER_VISIBILITY_GROUPS = Object.freeze([
  {
    label: "Cards & chips",
    description: "Main footer cards and extra status chips rendered in the browser footer.",
    keys: ["tokens", "cache", "pi", "speed", "cost", "context", "cwd", "git", "git-state", "sync", "changes", "git-extra", "worktree", "model", "thinking", "context-meta"],
  },
  {
    label: "Git subitems",
    description: "Fine-grained pieces inside the Git branch, sync, changes, and git+ chips.",
    keys: ["git-branch-indicator", "git-detached", "git-operation", "git-ahead", "git-behind", "git-upstream", "git-staged", "git-unstaged", "git-untracked", "git-conflicted", "git-clean", "git-stash", "git-submodules", "git-worktrees", "git-tag", "git-last-commit-age", "git-signing-mismatch", "webui-fetch-state"],
  },
  {
    label: "WebUI actions & modals",
    description: "Buttons, pickers, popovers, and modal affordances attached to footer chips.",
    keys: ["webui-refresh-button", "webui-details-button", "webui-cwd-picker", "webui-pi-calibration", "webui-context-auto-compaction", "webui-branch-picker", "webui-git-init", "webui-sync-push", "webui-changes-modal", "webui-git-tools-modal", "webui-model-picker", "webui-thinking-picker", "webui-changed-files-popover"],
  },
  {
    label: "Native parity keys",
    description: "Keys shared with the native footer command set; these are kept for parity even when they have little browser-visible effect.",
    keys: ["cwd-branch", "git-status", "extension-statuses"],
  },
]);

export const GIT_FOOTER_VISIBILITY_GROUPED_KEYS = new Set(GIT_FOOTER_VISIBILITY_GROUPS.flatMap((group) => group.keys));
export const GIT_FOOTER_VISIBILITY_DIALOG_KEYS = Object.freeze([
  ...GIT_FOOTER_VISIBILITY_GROUPS.flatMap((group) => group.keys),
  ...Object.keys(GIT_FOOTER_WEBUI_VISIBILITY_DEFAULTS).filter((key) => !GIT_FOOTER_VISIBILITY_GROUPED_KEYS.has(key)),
]);

export const GIT_FOOTER_VISIBILITY_LABELS = Object.freeze({
  tokens: "Tokens card",
  cache: "Cache card",
  pi: "PI estimate card",
  speed: "Speed card",
  cost: "Cost card",
  context: "Context card",
  cwd: "Working directory chip",
  git: "Git branch chip",
  "git-state": "Git state chip",
  sync: "Sync chip",
  changes: "Changes chip",
  "git-extra": "Git+ chip",
  worktree: "Worktree chip",
  model: "Model chip",
  thinking: "Thinking chip",
  "context-meta": "Context meta chip",
  "git-branch-indicator": "Branch indicator",
  "git-detached": "Detached marker",
  "git-operation": "Operation marker",
  "git-ahead": "Ahead count",
  "git-behind": "Behind count",
  "git-upstream": "Upstream name",
  "git-staged": "Staged count",
  "git-unstaged": "Unstaged count",
  "git-untracked": "Untracked count",
  "git-conflicted": "Conflicted count",
  "git-clean": "Clean marker",
  "git-stash": "Stash count",
  "git-submodules": "Submodule state",
  "git-worktrees": "Worktree count",
  "git-tag": "HEAD tag",
  "git-last-commit-age": "Last commit age",
  "git-signing-mismatch": "Signing mismatch",
  "webui-fetch-state": "Fetch state",
  "webui-refresh-button": "Refresh button",
  "webui-details-button": "Details button",
  "webui-cwd-picker": "CWD picker",
  "webui-pi-calibration": "PI calibration action",
  "webui-context-auto-compaction": "Auto-compaction action",
  "webui-branch-picker": "Branch/worktree picker",
  "webui-git-init": "Git init affordance",
  "webui-sync-push": "Sync pull/push action",
  "webui-changes-modal": "Changes modal",
  "webui-git-tools-modal": "Git tools modal",
  "webui-model-picker": "Model picker",
  "webui-thinking-picker": "Thinking picker",
  "webui-changed-files-popover": "Changed-files popover",
  "cwd-branch": "CWD branch suffix",
  "git-status": "Native git status line",
  "extension-statuses": "Extension status line",
});

export const GIT_FOOTER_VISIBILITY_HINTS = Object.freeze({
  "context-meta": "Secondary context chip shown in the footer details row.",
  "git-branch-indicator": "Optional branch glyph/name inside the generated git state section; off by default in WebUI.",
  "git-detached": "Detached-HEAD warning inside the git state chip.",
  "git-operation": "Merge/rebase/cherry-pick/revert/bisect operation text inside the git state chip.",
  "git-ahead": "Outgoing commit count inside the sync chip.",
  "git-behind": "Incoming commit count inside the sync/changes chips.",
  "git-upstream": "Tracked upstream branch name inside the sync chip.",
  "git-staged": "Staged-file count inside the changes chip.",
  "git-unstaged": "Modified-but-unstaged count inside the changes chip.",
  "git-untracked": "Untracked-file count inside the changes chip.",
  "git-conflicted": "Conflict count inside the changes chip.",
  "git-clean": "Clean working-tree checkmark inside the changes chip.",
  "git-stash": "Stash count inside the git+ chip.",
  "git-submodules": "Dirty submodule count inside the git+ chip.",
  "git-worktrees": "Repository worktree count inside the git+ chip.",
  "git-tag": "Tag at HEAD inside the git+ chip.",
  "git-last-commit-age": "Last-commit age inside the git+ chip.",
  "git-signing-mismatch": "Signing-key mismatch marker inside the git+ chip.",
  "webui-fetch-state": "Fetch progress/success/error marker in the changes chip.",
  "webui-refresh-button": "Floating footer refresh button.",
  "webui-details-button": "Mobile/details-row expander button.",
  "webui-cwd-picker": "Click action on the working-directory chip.",
  "webui-pi-calibration": "Click action on the PI card for calibration/probe commands.",
  "webui-context-auto-compaction": "Click action on context chips for auto-compaction.",
  "webui-branch-picker": "Click action on the git branch/worktree chips.",
  "webui-git-init": "Git initialization affordance when a thread has no repository.",
  "webui-sync-push": "Compatibility visibility key for incoming pull and outgoing push actions on Sync chips.",
  "webui-changes-modal": "Click action opening the changes/conflicts modal.",
  "webui-git-tools-modal": "Click action opening extra git tools.",
  "webui-model-picker": "Click action opening the footer model picker.",
  "webui-thinking-picker": "Click action opening the thinking-effort picker.",
  "webui-changed-files-popover": "Hover/focus popover listing changed files from the changes chip.",
  "cwd-branch": "Native footer branch suffix for the cwd text; included here for command parity.",
  "git-status": "Native footer git status status-entry gate; included here for command parity.",
  "extension-statuses": "Native footer extension-status gate; included here for command parity.",
});

const ANSI_ESCAPE_PATTERN = /\u001b\[[0-9;]*m/g;

function cleanText(value) {
  return String(value ?? "").replace(ANSI_ESCAPE_PATTERN, "").replace(/\s+/g, " ").trim();
}

function modelStateKey(model) {
  return model ? `${model.provider || ""}/${model.id || ""}` : "";
}

function pathLooksInside(parentPath, childPath) {
  const normalizePath = (value) => String(value || "").replace(/\\+/g, "/").replace(/\/+$/, "");
  const parent = normalizePath(parentPath);
  const child = normalizePath(childPath);
  return !!parent && !!child && (child === parent || child.startsWith(`${parent}/`));
}

function defaultMakeElement(doc) {
  return (tag, className, text) => {
    const el = doc.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  };
}

export function cleanFooterPayloadText(value, fallback = "", maxLength = 240) {
  const text = cleanText(value).slice(0, maxLength);
  return text || fallback;
}

export function splitMiddleTruncationText(value, endChars = FOOTER_MIDDLE_TRUNCATION_END_CHARS) {
  const characters = Array.from(String(value ?? ""));
  const minimumSuffixLength = Math.max(0, Math.min(Math.trunc(Number(endChars) || 0), characters.length));
  if (!minimumSuffixLength) return { start: characters.join(""), end: "" };
  let componentEnd = characters.length - 1;
  while (componentEnd >= 0 && (characters[componentEnd] === "/" || characters[componentEnd] === "\\")) componentEnd -= 1;
  let separatorIndex = -1;
  for (let index = componentEnd; index >= 0; index -= 1) {
    if (characters[index] === "/" || characters[index] === "\\") {
      separatorIndex = index;
      break;
    }
  }
  const componentSuffixLength = separatorIndex >= 0 ? characters.length - separatorIndex : 0;
  const suffixLength = Math.min(characters.length, Math.max(minimumSuffixLength, componentSuffixLength));
  if (!suffixLength || characters.length <= suffixLength + FOOTER_MIDDLE_TRUNCATION_MIN_START_CHARS) {
    return { start: characters.join(""), end: "" };
  }
  return { start: characters.slice(0, -suffixLength).join(""), end: characters.slice(-suffixLength).join("") };
}

export function setMiddleTruncatedText(
  node,
  value,
  endChars = FOOTER_MIDDLE_TRUNCATION_END_CHARS,
  createEl = defaultMakeElement(globalThis.document),
) {
  const parts = splitMiddleTruncationText(value, endChars);
  if (!parts.end) {
    node.classList.remove("middle-truncate-value");
    node.textContent = parts.start;
    return node;
  }
  node.classList.add("middle-truncate-value");
  node.replaceChildren(
    createEl("span", "middle-truncate-start", parts.start),
    createEl("span", "middle-truncate-end", parts.end),
  );
  return node;
}

export function applyFooterContextUsage(node, contextUsage, getActiveColor = () => ({ color: "", glow: "" })) {
  node.classList.add("footer-context-card");
  const percent = typeof contextUsage?.percent === "number" ? contextUsage.percent : Number.NaN;
  if (Number.isFinite(percent)) {
    const clampedPercent = Math.min(100, Math.max(0, percent));
    const activeColor = getActiveColor(clampedPercent);
    node.classList.add("has-context-usage");
    node.style.setProperty("--context-usage", `${clampedPercent.toFixed(1)}%`);
    node.style.setProperty("--context-active-color", activeColor.color);
    node.style.setProperty("--context-active-glow", activeColor.glow);
  }
  return node;
}

// Dedicated Usage visual apply path: sets available independent lane widths
// (top = primary/first window, bottom = secondary/second window) plus a
// max-window active foreground/glow reusing the Context color interpolation.
// Missing lanes remain empty; exact text and tooltip remain untouched.
export function applyFooterUsageWindows(node, usageWindows, getActiveColor = () => ({ color: "", glow: "" })) {
  node.classList.add("footer-usage-card");
  const primaryPercent = typeof usageWindows?.primaryPercent === "number" ? usageWindows.primaryPercent : Number.NaN;
  const secondaryPercent = typeof usageWindows?.secondaryPercent === "number" ? usageWindows.secondaryPercent : Number.NaN;
  if (Number.isFinite(primaryPercent) || Number.isFinite(secondaryPercent)) {
    const clampedPrimary = Number.isFinite(primaryPercent) ? Math.min(100, Math.max(0, primaryPercent)) : 0;
    const clampedSecondary = Number.isFinite(secondaryPercent) ? Math.min(100, Math.max(0, secondaryPercent)) : 0;
    const activeColor = getActiveColor(Math.max(clampedPrimary, clampedSecondary));
    node.classList.add("has-usage-windows");
    node.style.setProperty("--usage-primary", `${clampedPrimary.toFixed(1)}%`);
    node.style.setProperty("--usage-secondary", `${clampedSecondary.toFixed(1)}%`);
    node.style.setProperty("--usage-active-color", activeColor.color);
    node.style.setProperty("--usage-active-glow", activeColor.glow);
  }
  return node;
}

export function gitFooterVisibilityLabel(key) {
  return GIT_FOOTER_VISIBILITY_LABELS[key] || String(key).split("-").map((part) => (part ? `${part[0].toUpperCase()}${part.slice(1)}` : part)).join(" ");
}

export function gitFooterVisibilityHint(key) {
  return GIT_FOOTER_VISIBILITY_HINTS[key] || GIT_FOOTER_TOOLTIP_COPY[key] || `Controls the ${key} footer visibility key for the Web UI.`;
}

export function normalizeFooterPayloadChangedFile(value) {
  if (!value || typeof value !== "object") return null;
  const path = cleanFooterPayloadText(value.path, "", 1000);
  if (!path) return null;
  const kind = FOOTER_CHANGED_FILE_KINDS.has(value.kind) ? value.kind : "modified";
  const file = {
    kind,
    path,
    status: cleanFooterPayloadText(value.status, "", 12),
  };
  const oldPath = cleanFooterPayloadText(value.oldPath, "", 1000);
  if (oldPath) file.oldPath = oldPath;
  return file;
}

export function normalizeGitFooterWebuiVisibility(value) {
  const visibility = { ...GIT_FOOTER_WEBUI_VISIBILITY_DEFAULTS };
  if (!value || typeof value !== "object") return visibility;
  for (const key of Object.keys(visibility)) {
    if (typeof value[key] === "boolean") visibility[key] = value[key];
  }
  return visibility;
}

export function gitFooterPayloadVisible(payload, key) {
  if (!key) return true;
  if (typeof payload?.visibility?.[key] === "boolean") return payload.visibility[key];
  return GIT_FOOTER_WEBUI_VISIBILITY_DEFAULTS[key] ?? true;
}

export function gitFooterPayloadVisibilityKey(payload) {
  const visibility = normalizeGitFooterWebuiVisibility(payload?.visibility);
  return Object.keys(visibility).sort().map((key) => `${key}:${visibility[key] ? 1 : 0}`).join("|");
}

export function normalizeFooterPayloadChip(value, index) {
  if (!value || typeof value !== "object") return null;
  const key = cleanFooterPayloadText(value.key, `item-${index}`).replace(/[^a-z0-9_.:-]/gi, "-").slice(0, 64) || `item-${index}`;
  const label = cleanFooterPayloadText(value.label, key).slice(0, 32);
  const chip = {
    key,
    label,
    value: cleanFooterPayloadText(value.value, "—"),
    icon: cleanFooterPayloadText(value.icon, "•").slice(0, 8),
    tone: FOOTER_PAYLOAD_TONES.has(value.tone) ? value.tone : "",
    title: cleanFooterPayloadText(value.title, "", 4000),
  };
  if (FOOTER_PAYLOAD_ACTIONS.has(value.action)) chip.action = value.action;
  if (Array.isArray(value.files)) {
    const files = value.files.map(normalizeFooterPayloadChangedFile).filter(Boolean).slice(0, 80);
    if (files.length) {
      chip.files = files;
      const filesTotal = Number(value.filesTotal);
      if (value.filesTruncated === true && Number.isFinite(filesTotal) && filesTotal > files.length) {
        chip.filesTotal = filesTotal;
        chip.filesTruncated = true;
      }
    }
  }
  if (value.contextUsage && typeof value.contextUsage === "object") {
    const percent = typeof value.contextUsage.percent === "number" ? value.contextUsage.percent : Number.NaN;
    const contextWindow = Number(value.contextUsage.contextWindow);
    chip.contextUsage = {
      percent: Number.isFinite(percent) ? percent : null,
      contextWindow: Number.isFinite(contextWindow) ? contextWindow : 0,
    };
  }
  if (value.usageWindows && typeof value.usageWindows === "object") {
    const primaryPercent = typeof value.usageWindows.primaryPercent === "number" ? value.usageWindows.primaryPercent : Number.NaN;
    const secondaryPercent = typeof value.usageWindows.secondaryPercent === "number" ? value.usageWindows.secondaryPercent : Number.NaN;
    if (Number.isFinite(primaryPercent) || Number.isFinite(secondaryPercent)) {
      chip.usageWindows = {
        ...(Number.isFinite(primaryPercent) ? { primaryPercent } : {}),
        ...(Number.isFinite(secondaryPercent) ? { secondaryPercent } : {}),
      };
    }
  }
  return chip;
}

export function normalizeFooterProviderUsageWindow(value) {
  if (!value || typeof value !== "object") return null;
  const label = cleanFooterPayloadText(value.label, "Usage window", 32);
  const usedPercent = Number(value.usedPercent);
  if (!Number.isFinite(usedPercent) || usedPercent < 0 || usedPercent > 100) return null;
  const window = { label, usedPercent };
  const windowMinutes = typeof value.windowMinutes === "number" ? value.windowMinutes : Number.NaN;
  if (Number.isFinite(windowMinutes) && windowMinutes > 0) window.windowMinutes = windowMinutes;
  const resetAt = typeof value.resetAt === "number" ? value.resetAt : Number.NaN;
  if (Number.isFinite(resetAt) && resetAt >= 0) window.resetAt = resetAt;
  const resetAfterSeconds = typeof value.resetAfterSeconds === "number" ? value.resetAfterSeconds : Number.NaN;
  if (Number.isFinite(resetAfterSeconds) && resetAfterSeconds >= 0) window.resetAfterSeconds = resetAfterSeconds;
  return window;
}

export function normalizeFooterProviderUsage(value) {
  if (!value || typeof value !== "object") return null;
  if (value.provider !== "anthropic" && value.provider !== "openai-codex") return null;
  const capturedAt = typeof value.capturedAt === "number" ? value.capturedAt : Number.NaN;
  if (!Number.isFinite(capturedAt) || capturedAt <= 0) return null;
  const primary = normalizeFooterProviderUsageWindow(value.primary);
  const secondary = normalizeFooterProviderUsageWindow(value.secondary);
  if (!primary && !secondary) return null;
  const plan = cleanFooterPayloadText(value.plan, "", 80);
  return {
    provider: value.provider,
    capturedAt,
    ...(primary ? { primary } : {}),
    ...(secondary ? { secondary } : {}),
    ...(plan ? { plan } : {}),
  };
}

export function parseGitFooterWebuiPayloadRaw(raw) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.type !== GIT_FOOTER_WEBUI_PAYLOAD_TYPE || parsed.version !== GIT_FOOTER_WEBUI_PAYLOAD_VERSION) return null;
    const main = Array.isArray(parsed.main) ? parsed.main.map(normalizeFooterPayloadChip).filter(Boolean).slice(0, 8) : [];
    const meta = Array.isArray(parsed.meta) ? parsed.meta.map(normalizeFooterPayloadChip).filter(Boolean).slice(0, 10) : [];
    const visibility = normalizeGitFooterWebuiVisibility(parsed.visibility);
    const providerUsage = normalizeFooterProviderUsage(parsed.providerUsage);
    if (!main.length && !meta.length && !parsed.visibility && !providerUsage) return null;
    return { main, meta, visibility, ...(providerUsage ? { providerUsage } : {}) };
  } catch {
    return null;
  }
}

export function footerPayloadChipVisible(payload, chip, area = "main") {
  if (!chip?.key) return true;
  if (area === "meta" && chip.key === "context") return gitFooterPayloadVisible(payload, "context-meta");
  return gitFooterPayloadVisible(payload, chip.key);
}

export function footerMetaClassForPayload(chip) {
  const base = FOOTER_META_CLASS_BY_KEY.get(chip.key) || "footer-extension-meta";
  const toneClass = chip.tone ? ` tone-${chip.tone}` : "";
  return `${base}${toneClass}`.trim();
}

export function isRedundantFooterTooltipTitle(sourceTitle, chip, value) {
  const normalized = cleanText(sourceTitle).toLowerCase();
  if (!normalized) return true;
  const labels = [chip?.label, chip?.key].map((item) => cleanFooterPayloadText(item, "").toLowerCase()).filter(Boolean);
  return [`current: ${value}`, ...labels.map((label) => `${label}: ${value}`)].some((item) => normalized === cleanText(item).toLowerCase());
}

export function gitFooterPayloadTooltip(chip, options = {}) {
  const key = cleanFooterPayloadText(chip?.key, "");
  const value = cleanFooterPayloadText(chip?.value, "—");
  const sourceTitle = cleanFooterPayloadText(chip?.title, "", 4000);
  const action = cleanFooterPayloadText(options.action, "", 1000);
  const parts = [GIT_FOOTER_TOOLTIP_COPY[key] || "Extension-provided git-footer-status item.", `Current: ${value}`];
  if (sourceTitle && !isRedundantFooterTooltipTitle(sourceTitle, chip, value)) parts.push(sourceTitle);
  if (action) parts.push(action);
  return parts.join("\n");
}

export function gitFooterTooltipAlign(chip) {
  if (["tokens", "cwd"].includes(chip?.key)) return "start";
  if (["model", "thinking"].includes(chip?.key)) return "end";
  return "center";
}

// Shape key for a footer chip with the frequently-changing fields removed, so
// live streaming metrics (token counts, tok/s, cost, context %) can be updated
// in place without tearing down the footer DOM (and any open dropdown inside it).
export function gitFooterChipShapeKey(chip) {
  const shape = {};
  for (const [key, value] of Object.entries(chip || {})) {
    if (key === "value") continue;
    // Usage percentages/reset details make its title dynamic. The fast path
    // refreshes the complete tooltip and aria-label in place.
    if (key === "title" && chip?.key === "usage") continue;
    if (key === "contextUsage") {
      shape.contextUsage = value ? true : false;
      continue;
    }
    if (key === "usageWindows") {
      shape.usageWindows = value ? true : false;
      continue;
    }
    shape[key] = value;
  }
  return JSON.stringify(shape);
}

export function gitFooterSyncCounts(value) {
  const text = String(value || "");
  const aheadMatch = text.match(/[↑⇡]\s*(\d+)/u);
  const behindMatch = text.match(/[↓⇣]\s*(\d+)/u);
  return {
    ahead: aheadMatch ? Number.parseInt(aheadMatch[1] || "0", 10) || 0 : 0,
    behind: behindMatch ? Number.parseInt(behindMatch[1] || "0", 10) || 0 : 0,
  };
}

export function gitFooterSyncAction(chip) {
  if (chip?.key !== "sync") return "";
  const { ahead, behind } = gitFooterSyncCounts(chip.value);
  if (behind > 0 && ahead > 0) return "pull-push";
  if (behind > 0) return "pull";
  if (ahead > 0) return "push";
  return "";
}

export function changedFileDisplayPath(file) {
  if (!file?.oldPath) return file?.path || "";
  return `${file.oldPath} → ${file.path}`;
}

// Route the git+ chip to the tools section matching its leading indicator
// (📦 stash, 🧩 submodules, 🔓 signing, 🏷 tag, 🌳 worktrees).
export function gitToolsSectionForExtraChip(value = "") {
  const text = String(value || "");
  if (text.includes("📦")) return "stash";
  if (text.includes("🧩")) return "submodules";
  if (text.includes("🔓")) return "signing";
  if (text.includes("🏷")) return "tags";
  if (text.includes("🌳")) return "worktrees";
  return "stash";
}

export function gitFooterRelevantStateChanged(previousState, nextState) {
  if (!previousState || !nextState) return false;
  return previousState.thinkingLevel !== nextState.thinkingLevel || modelStateKey(previousState.model) !== modelStateKey(nextState.model);
}

export function gitFailureDisplayText(response, fallback = "Git operation failed", formatGitCommandResult = () => "") {
  const errorText = String(response?.error || "").trim();
  const hintText = String(response?.hint || "").trim();
  const result = response?.data && typeof response.data === "object" ? { ...response.data } : null;
  if (result && errorText) {
    if (String(result.stderr || "").trim() === errorText) result.stderr = "";
    if (String(result.stdout || "").trim() === errorText) result.stdout = "";
  }
  const parts = [errorText || fallback, hintText, formatGitCommandResult(result)].map((part) => String(part || "").trim()).filter(Boolean);
  const seen = new Set();
  return parts.filter((part) => {
    const key = part.replace(/\r\n/g, "\n");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).join("\n\n");
}

export function slugifyGitBranchPart(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function slugifyGitBranchName(value) {
  return cleanText(value)
    .split("/")
    .map((part) => slugifyGitBranchPart(part))
    .filter(Boolean)
    .join("/");
}

export function slugifyWorktreePathPart(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/[-.]{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96) || "branch";
}

export function quoteGitBranchForDisplay(branch) {
  return `'${String(branch || "").replace(/'/g, `'\\''`)}'`;
}

export function gitSwitchCreateCommandDisplay(branch) {
  return `git switch -c ${quoteGitBranchForDisplay(branch)}`;
}

export function footerGitBranchKey(item = {}) {
  // Remote-only rows stay distinct per exact remote ref so same-named branches
  // from different remotes never collapse into a single row.
  return item.remote ? `remote:${item.remoteRef}` : `local:${item.name}`;
}

export function footerBranchOptionLabel(branch = {}) {
  return cleanText(branch.displayName) || cleanText(branch.name);
}

export function normalizeFooterGitBranches(data = {}) {
  const current = cleanText(data.current || data.currentBranch || "");
  const rawBranches = Array.isArray(data.branches) ? data.branches : [];
  const localNames = new Set(
    rawBranches
      .filter((item) => typeof item === "string" || item?.remote !== true)
      .map((item) => cleanText(typeof item === "string" ? item : item?.name))
      .filter(Boolean),
  );
  const seen = new Set();
  const branches = [];
  for (const item of rawBranches) {
    const name = cleanText(typeof item === "string" ? item : item?.name);
    if (!name) continue;
    const remoteRef = cleanFooterPayloadText(item?.remoteRef, "", 4000);
    const remote = item?.remote === true;
    // Never downgrade a remote record without an exact ref into a local row: the
    // browser must not infer a Git command from display text alone.
    if (remote && !remoteRef) continue;
    // A local branch always represents the local name; remote rows for that
    // same name stay hidden until they are materialized locally.
    if (remote && localNames.has(name)) continue;
    const branch = {
      name,
      remote,
      remoteRef: remote ? remoteRef : "",
      remoteName: remote ? cleanText(item?.remoteName) : "",
      displayName: remote ? cleanFooterPayloadText(item?.displayName, remoteRef, 4000) : name,
      current: !remote && (Boolean(item?.current) || (!!current && name === current)),
      occupied: !remote && Boolean(item?.occupied),
      worktreePath: remote ? "" : cleanFooterPayloadText(item?.worktreePath, "", 4000),
      worktreeCurrent: !remote && Boolean(item?.worktreeCurrent),
      mainWorktree: !remote && Boolean(item?.mainWorktree),
    };
    const key = footerGitBranchKey(branch);
    if (seen.has(key)) continue;
    seen.add(key);
    branches.push({ key, ...branch });
  }
  const worktrees = (Array.isArray(data.worktrees) ? data.worktrees : [])
    .map((item) => ({
      path: cleanFooterPayloadText(item?.path, "", 4000),
      branch: cleanText(item?.branch || ""),
      current: Boolean(item?.current),
      isMainWorktree: Boolean(item?.isMainWorktree),
      prunable: Boolean(item?.prunable),
      locked: Boolean(item?.locked),
      ...(item?.detached ? { detached: true } : {}),
      ...(item?.lockedReason ? { lockedReason: cleanFooterPayloadText(item.lockedReason, "", 400) } : {}),
    }))
    .filter((item) => item.path);
  const occupiedBranches = (Array.isArray(data.occupiedBranches) ? data.occupiedBranches : [])
    .map((item) => ({
      branch: cleanText(item?.branch || ""),
      path: cleanFooterPayloadText(item?.path, "", 4000),
      current: Boolean(item?.current),
      isMainWorktree: Boolean(item?.isMainWorktree),
    }))
    .filter((item) => item.branch && item.path);
  return {
    root: cleanFooterPayloadText(data.root || data.currentWorktreePath, "", 4000),
    repoRoot: cleanFooterPayloadText(data.repoRoot || data.root, "", 4000),
    commonGitDir: cleanFooterPayloadText(data.commonGitDir, "", 4000),
    currentWorktreePath: cleanFooterPayloadText(data.currentWorktreePath || data.root, "", 4000),
    defaultWorktreesRoot: cleanFooterPayloadText(data.defaultWorktreesRoot, "", 4000),
    current,
    branches,
    worktrees,
    occupiedBranches,
  };
}

export function footerBranchWorktreePath(branch, state = {}) {
  // Remote-only rows have no checkout yet and must never inherit the worktree
  // of an unrelated same-named local branch.
  if (branch?.remote) return "";
  const direct = cleanFooterPayloadText(branch?.worktreePath, "", 4000);
  if (direct) return direct;
  return cleanFooterPayloadText(state.occupiedBranches?.find((item) => item.branch === branch?.name)?.path, "", 4000);
}

export function footerBranchOptionDetail(branch, state, { selected, worktreePath } = {}) {
  if (state.switchingKey ? state.switchingKey === branch.key : state.switching === footerBranchOptionLabel(branch)) return "opening…";
  if (selected) return branch.worktreeCurrent ? "current branch in this worktree" : "current branch";
  if (branch.remote) return `remote-only · creates local branch ${branch.name} tracking ${branch.remoteRef}`;
  if (worktreePath) return branch.mainWorktree ? "checked out in main worktree · open thread" : "checked out in another worktree · open thread";
  return "open branch in a new worktree thread";
}

export function footerBranchSwitchAvailability(branch = {}, state = {}, worktreePath = "") {
  if (state.switching) {
    return {
      disabled: true,
      label: "Action running…",
      reason: `Cannot switch this checkout while the branch action for ${state.switching} is still running.`,
    };
  }
  if (state.loading) {
    return {
      disabled: true,
      label: "Refreshing…",
      reason: "Cannot switch this checkout until the latest branch and worktree information finishes loading.",
    };
  }
  if (worktreePath) {
    const location = branch.mainWorktree ? "the main worktree" : "another worktree";
    return {
      disabled: true,
      label: branch.mainWorktree ? "In main worktree" : "In another worktree",
      reason: `Cannot switch this checkout because ${branch.name} is already checked out in ${location} at ${worktreePath}. Open that worktree instead.`,
    };
  }
  return { disabled: false, label: "Switch here", reason: "" };
}

export function footerBranchPickerRenderKeyForState(open, state) {
  // Branch data arrives asynchronously after the picker opens. Include its full
  // serializable state so the footer fast path cannot leave the initial loading
  // card mounted after fresher branch/worktree data has arrived.
  return open ? JSON.stringify(state) : "";
}

function emptyBranchPickerState() {
  return {
    loading: false,
    error: "",
    branches: [],
    current: "",
    root: "",
    repoRoot: "",
    currentWorktreePath: "",
    defaultWorktreesRoot: "",
    worktrees: [],
    occupiedBranches: [],
    switching: "",
    switchingKey: "",
    tabId: null,
  };
}

/**
 * Owns Git footer tab-scoped state, payload request/settlement lifecycle,
 * draft-footer preview, rendering, Pi calibration, Git sync pull/push,
 * branch/worktree picker, context menu, and visibility dialog.
 */
export function createGitFooterController(deps = {}) {
  const {
    tabScopedState = null,
    getContext = () => ({ tabId: null, generation: 0 }),
    isCurrent = () => true,
    isAlive = (ctx) => Boolean(ctx?.tabId),
    captureProjectTarget = () => getContext(),
    isCurrentProjectTarget = (target) => isCurrent(target),
    isCurrentDraftContext = () => true,
    document = globalThis.document,
    window = globalThis.window,
    localStorage = typeof globalThis.window !== "undefined" ? globalThis.localStorage : null,
    elements = {},
    make = defaultMakeElement(document),
    setTimer = (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimer = (id) => globalThis.clearTimeout(id),
    scheduleMicrotask = (fn) => globalThis.queueMicrotask(fn),
    requestTimeoutMs = GIT_FOOTER_PAYLOAD_REQUEST_TIMEOUT_MS,
    settlementTimeoutMs = GIT_FOOTER_PAYLOAD_SETTLEMENT_TIMEOUT_MS,
    createRequestSignal = (ms) => AbortSignal.timeout(ms),
    getActiveTabId = () => getContext()?.tabId ?? null,
    getActiveTab = () => null,
    getTabs = () => [],
    getCurrentState = () => null,
    getLatestWorkspace = () => null,
    getStatusEntries = () => new Map(),
    getAvailableCommands = () => [],
    getRawAvailableCommands = () => [],
    getOptionalFeatureAvailability = () => ({ gitFooterStatus: false }),
    isOptionalFeatureDisabled = () => false,
    hasAvailableCommand = () => false,
    hasLoadedRpcCommand = () => false,
    resolveAvailableCommandName = () => "",
    commandUnavailableMessage = (name) => `/${name} is unavailable.`,
    optionalFeatureUnavailableMessage = () => "Git footer status is unavailable.",
    getActiveDraftCwd = () => "",
    getActiveDraftContext = () => ({ draftId: null, cwd: getActiveDraftCwd(), generation: 0 }),
    getDraftGitPanelByCwd = () => new Map(),
    resolveDraftPreviewModel = () => null,
    resolveDraftPreviewThinking = () => "off",
    getFocusedShellActive = () => false,
    getMobileFooterExpanded = () => false,
    setMobileFooterExpanded = () => {},
    setMobileFooterExpandedRaw = () => {},
    isMobileView = () => false,
    isMobileShellV2Active = () => false,
    getMobileShellState = () => ({ route: "chat", surface: "none" }),
    mobileNavigate = () => {},
    getFooterModelPickerOpen = () => false,
    isOverviewPicker = () => false,
    onBranchChanged = () => {},
    setFooterModelPickerOpen = () => {},
    setFooterModelPickerOpenRaw = () => {},
    getFooterThinkingPickerOpen = () => false,
    setFooterThinkingPickerOpen = () => {},
    setFooterThinkingPickerOpenRaw = () => {},
    getFooterScopedModelLayout = () => "flat",
    toggleFooterScopedModelLayout = () => {},
    footerModelPickerRenderKey = () => "",
    renderFooterModelPicker = () => make("div"),
    renderFooterThinkingPicker = () => make("div"),
    isFooterPickerOpen = () => false,
    updateFooterModelPickerPosition = () => {},
    scheduleDeferredUiFlushAfterDropdownClose = () => {},
    shortModelLabel = (model) => model?.name || model?.id || "",
    footerThinkingDisplay = () => "off",
    footerModelLine = () => "",
    footerContextDisplayWithAuto = (value) => String(value ?? ""),
    footerAutoCompactionEnabled = () => false,
    footerAutoCompactionToggleAction = () => "",
    getFooterAutoCompactionToggleInFlight = () => false,
    toggleFooterAutoCompaction = () => {},
    contextUsageUnknownAfterCompaction = () => false,
    unknownFooterContextText = () => "?%",
    contextUsageWithUnknownPercent = (usage) => usage,
    fallbackFooterStats = () => [],
    normalizeDisplayPath = (value) => String(value || ""),
    normalizeGitWorkspaceInfo = (value) => value || null,
    gitWorkspaceBadgeLabel = () => "",
    threadDisplayTitle = (value) => String(value || ""),
    formatPathReference = (path) => `@${path}`,
    formatGitCommandResult = () => "",
    contextUsageActiveColor = () => ({ color: "", glow: "" }),
    applyFooterTooltip = (node) => node,
    hideFooterTooltip = () => {},
    getFooterTooltipTarget = () => null,
    getFooterTooltipNode = () => null,
    positionFooterTooltip = () => {},
    runFooterControlAction = (action, event) => action(event),
    tabHasActiveAgent = () => false,
    resizePromptInput = () => {},
    copyText = async () => {},
    api = async () => ({ ok: false }),
    sendPrompt = async () => {},
    addEvent = () => {},
    surfaceRuntimeDiagnostic = () => {},
    appConfirm = async () => false,
    appConfirmText = async () => false,
    chooseGitWorktreeBase = async () => "origin/main",
    renderFooter = () => {},
    renderTabs = () => {},
    switchTab = async () => {},
    applyAuthoritativeTabSnapshot = () => {},
    syncTabMetadata = () => {},
    applyTabMetadata = () => {},
    onProviderUsage = () => {},
    refreshDraftContext = async () => {},
    changeActiveTabCwd = () => {},
    chooseClientDraftWorkspace = () => {},
    startGitInitWorkflow = () => {},
    startDraftGitInitWorkflow = () => {},
    openGitChangesDialog = () => {},
    openGitToolsFromFooter = () => {},
    setOptionsMenuOpen = () => {},
    setComposerActionsOpen = () => {},
    setMobileTabsExpanded = () => {},
    closeOtherContextMenus = () => {},
  } = deps;

  const registerScoped = (target, options) => (tabScopedState?.register ? tabScopedState.register(target, options) : target);
  const registerScopedTimers = (map, clearFn) => (tabScopedState?.registerTimers ? tabScopedState.registerTimers(map, clearFn) : map);

  const gitFooterPayloadRefreshInFlightByTab = registerScoped(new Set());
  const gitFooterPayloadStateByTab = registerScoped(new Map());
  const gitFooterPayloadSettlementTimersByTab = registerScopedTimers(new Map(), clearTimer);
  const gitFooterPayloadRequestSerialByTab = registerScoped(new Map());
  const gitFooterSyncInFlightByTab = registerScoped(new Set());
  const gitFooterPiCalibrationInFlightByTab = registerScoped(new Set());
  const piCalibrationRefreshTimersByTab = registerScoped(new Map(), {
    disposeValue(timers) {
      if (!timers) return;
      for (const timer of timers) clearTimer(timer);
      timers.clear();
    },
  });

  // Ensure retired tabs invalidate any in-flight serial before dropping the key.
  registerScoped((tabId) => {
    clearPayloadState(tabId);
    gitFooterPayloadRequestSerialByTab.delete(tabId);
    const calibrationTimers = piCalibrationRefreshTimersByTab.get(tabId);
    if (calibrationTimers) {
      for (const timer of calibrationTimers) clearTimer(timer);
      calibrationTimers.clear();
      piCalibrationRefreshTimersByTab.delete(tabId);
    }
  });

  let gitFooterRenderCache = null;
  let gitFooterContextMenuState = null;
  let gitFooterVisibilityTarget = null;
  let gitFooterVisibilityApplyInFlight = false;
  let gitFooterVisibilityDirty = false;
  let gitPullErrorText = "";
  let gitPullErrorContext = { code: "", tabId: null, syncValue: "", busy: false, requestId: 0 };
  let footerBranchPickerOpen = false;
  let footerBranchPickerState = emptyBranchPickerState();
  let footerBranchCreateDraft = { type: "", name: "" };
  let footerBranchPickerRequestSerial = 0;

  function resolveTabContext(tabContext) {
    if (!tabContext) return getContext();
    if (tabContext.generation === undefined && tabContext.tabId) {
      const captured = getContext(tabContext.tabId);
      return { ...captured, ...tabContext, generation: captured?.generation };
    }
    return tabContext;
  }

  function clearSettlementTimer(tabId) {
    const timer = gitFooterPayloadSettlementTimersByTab.get(tabId);
    if (timer !== undefined && timer !== null) clearTimer(timer);
    gitFooterPayloadSettlementTimersByTab.delete(tabId);
  }

  function clearPayloadState(tabId) {
    if (!tabId) return;
    gitFooterPayloadRequestSerialByTab.set(tabId, (gitFooterPayloadRequestSerialByTab.get(tabId) || 0) + 1);
    clearSettlementTimer(tabId);
    gitFooterPayloadStateByTab.delete(tabId);
    gitFooterPayloadRefreshInFlightByTab.delete(tabId);
  }

  function settlePayload(tabId, phase, error = "") {
    if (!tabId) return;
    clearSettlementTimer(tabId);
    gitFooterPayloadStateByTab.set(tabId, { phase, error });
  }

  function waitForPayloadSettlement(tabContext, requestSerial) {
    clearSettlementTimer(tabContext.tabId);
    const timer = setTimer(() => {
      gitFooterPayloadSettlementTimersByTab.delete(tabContext.tabId);
      if (!isAlive(tabContext)) return;
      if (gitFooterPayloadRequestSerialByTab.get(tabContext.tabId) !== requestSerial) return;
      if (gitFooterPayloadStateByTab.get(tabContext.tabId)?.phase === "waiting") {
        settlePayload(tabContext.tabId, "failed", "Git footer status was not received — refresh to retry");
      }
      if (isCurrent(tabContext)) renderFooter();
    }, settlementTimeoutMs);
    gitFooterPayloadSettlementTimersByTab.set(tabContext.tabId, timer);
  }

  function requestPayload(tabContext = getContext(), { force = false, silent = true, allowDuringRun = false } = {}) {
    const resolvedContext = resolveTabContext(tabContext);
    if (!resolvedContext?.tabId || isOptionalFeatureDisabled("gitFooterStatus") || !isAlive(resolvedContext)) return;
    const currentState = getCurrentState();
    if (!allowDuringRun && (currentState?.isStreaming || currentState?.isCompacting)) return;
    const refreshCommand = resolveAvailableCommandName("git-footer-refresh", { rpcOnly: true });
    if (!refreshCommand) {
      if (hasAvailableCommand("git-footer-refresh") || getOptionalFeatureAvailability()?.gitFooterStatus) {
        gitFooterPayloadRefreshInFlightByTab.delete(resolvedContext.tabId);
        const requestSerial = (gitFooterPayloadRequestSerialByTab.get(resolvedContext.tabId) || 0) + 1;
        gitFooterPayloadRequestSerialByTab.set(resolvedContext.tabId, requestSerial);
        settlePayload(resolvedContext.tabId, "waiting");
        const timer = setTimer(() => {
          gitFooterPayloadSettlementTimersByTab.delete(resolvedContext.tabId);
          if (!isAlive(resolvedContext)) return;
          if (gitFooterPayloadRequestSerialByTab.get(resolvedContext.tabId) !== requestSerial) return;
          if (gitFooterPayloadStateByTab.get(resolvedContext.tabId)?.phase === "waiting") {
            settlePayload(resolvedContext.tabId, "failed", "Git footer refresh command is unavailable — reload to retry");
          }
          if (isCurrent(resolvedContext)) renderFooter();
        }, settlementTimeoutMs);
        gitFooterPayloadSettlementTimersByTab.set(resolvedContext.tabId, timer);
        if (isCurrent(resolvedContext)) renderFooter();
      }
      return;
    }
    if (!force && getStatusEntries().has(GIT_FOOTER_WEBUI_STATUS_KEY)) return;
    if (gitFooterPayloadRefreshInFlightByTab.has(resolvedContext.tabId)) return;

    const requestSerial = (gitFooterPayloadRequestSerialByTab.get(resolvedContext.tabId) || 0) + 1;
    gitFooterPayloadRequestSerialByTab.set(resolvedContext.tabId, requestSerial);
    settlePayload(resolvedContext.tabId, "waiting");
    gitFooterPayloadRefreshInFlightByTab.add(resolvedContext.tabId);
    if (isCurrent(resolvedContext)) renderFooter();
    return api("/api/prompt", {
      method: "POST",
      body: { message: `/${refreshCommand}${silent ? " --webui-silent" : ""}`, streamingBehavior: "steer" },
      tabId: resolvedContext.tabId,
      signal: createRequestSignal(requestTimeoutMs),
    }).then(() => {
      if (!isAlive(resolvedContext)) return;
      if (gitFooterPayloadRequestSerialByTab.get(resolvedContext.tabId) !== requestSerial) return;
      if (gitFooterPayloadStateByTab.get(resolvedContext.tabId)?.phase === "waiting") {
        waitForPayloadSettlement(resolvedContext, requestSerial);
      }
    }).catch((error) => {
      if (!isAlive(resolvedContext)) return;
      if (gitFooterPayloadRequestSerialByTab.get(resolvedContext.tabId) !== requestSerial) return;
      const message = `Git footer refresh failed: ${error?.message || String(error)}`;
      settlePayload(resolvedContext.tabId, "failed", "Git footer refresh failed — refresh to retry");
      if (isCurrent(resolvedContext)) {
        if (silent) addEvent(message, "warn");
        else surfaceRuntimeDiagnostic("Git footer refresh failed", message, "warn");
      }
    }).finally(() => {
      gitFooterPayloadRefreshInFlightByTab.delete(resolvedContext.tabId);
      if (!isAlive(resolvedContext)) return;
      if (gitFooterPayloadRequestSerialByTab.get(resolvedContext.tabId) !== requestSerial) return;
      if (isCurrent(resolvedContext)) renderFooter();
    });
  }

  function handleStatusUpdate(statusText, tabId = getActiveTabId()) {
    const resolvedTabId = tabId || getActiveTabId();
    if (statusText) {
      const footerPayload = parseGitFooterWebuiPayloadRaw(statusText);
      const validPayload = !!footerPayload;
      cachePayload(statusText, resolvedTabId);
      settlePayload(
        resolvedTabId,
        validPayload ? "ready" : "failed",
        validPayload ? "" : "Git footer returned invalid status data — refresh to retry",
      );
      if (footerPayload) onProviderUsage(footerPayload);
      return { valid: validPayload, payload: footerPayload };
    }
    settlePayload(resolvedTabId, "idle");
    return { valid: false, payload: null };
  }

  function handleFeatureToggle() {
    getStatusEntries().delete(GIT_FOOTER_WEBUI_STATUS_KEY);
    clearPayloadCache();
    for (const tabId of new Set([
      ...gitFooterPayloadStateByTab.keys(),
      ...gitFooterPayloadSettlementTimersByTab.keys(),
      ...gitFooterPayloadRefreshInFlightByTab,
    ])) {
      clearPayloadState(tabId);
    }
    for (const [tabId, timers] of piCalibrationRefreshTimersByTab.entries()) {
      for (const timer of timers) clearTimer(timer);
      timers.clear();
      piCalibrationRefreshTimersByTab.delete(tabId);
    }
    invalidateRenderCache();
  }

  function currentCacheCwd(tabId = getActiveTabId()) {
    const tab = getTabs().find((item) => item.id === tabId) || getActiveTab();
    return getLatestWorkspace()?.cwd || tab?.cwd || "";
  }

  function readCachedPayloadRaw() {
    try {
      const cached = JSON.parse(localStorage?.getItem(GIT_FOOTER_WEBUI_PAYLOAD_CACHE_KEY) || "null");
      if (!cached || typeof cached.raw !== "string") return null;
      const cachedCwd = typeof cached.cwd === "string" ? cached.cwd : "";
      const currentCwd = currentCacheCwd();
      if (cachedCwd && currentCwd && cachedCwd !== currentCwd) return null;
      return cached.raw;
    } catch {
      return null;
    }
  }

  function cachePayload(raw, tabId = getActiveTabId()) {
    if (!parseGitFooterWebuiPayloadRaw(raw)) return;
    try {
      localStorage?.setItem(GIT_FOOTER_WEBUI_PAYLOAD_CACHE_KEY, JSON.stringify({
        raw,
        cwd: currentCacheCwd(tabId),
        savedAt: Date.now(),
      }));
    } catch {
      // Cached footer payloads are best-effort; live extension payloads still work.
    }
  }

  function clearPayloadCache() {
    try {
      localStorage?.removeItem(GIT_FOOTER_WEBUI_PAYLOAD_CACHE_KEY);
    } catch {
      // Ignore storage failures; toggles should still work for this page load.
    }
  }

  function buildDraftPayload() {
    const draftCwd = getActiveDraftCwd();
    if (getActiveTabId() || isOptionalFeatureDisabled("gitFooterStatus")) return null;
    const displayCwd = draftCwd ? normalizeDisplayPath(draftCwd) : "No Project";
    const panelEntry = draftCwd ? getDraftGitPanelByCwd().get(draftCwd) : null;
    const meta = [
      {
        key: "cwd",
        label: "cwd",
        value: displayCwd,
        title: draftCwd ? `Workspace: ${displayCwd}` : "No Project: your first message starts the conversation in its own folder",
      },
    ];
    if (draftCwd && panelEntry) {
      if (panelEntry.ok && panelEntry.data) {
        const data = panelEntry.data;
        const rawBranch = typeof data.branch === "string" ? data.branch : (data.branch?.head || "");
        const branchHead = cleanText(rawBranch);
        const branchLabel = branchHead && branchHead !== "(detached)" ? branchHead : (data.branch?.oid ? String(data.branch.oid).slice(0, 7) : "HEAD");
        meta.push({ key: "git", label: "git", value: branchLabel, title: `git branch: ${branchLabel}` });
        const ahead = Number(data.branch?.ahead || data.summary?.ahead || 0);
        const behind = Number(data.branch?.behind || data.summary?.behind || 0);
        if (ahead > 0 || behind > 0) {
          const parts = [];
          if (ahead > 0) parts.push(`↑${ahead}`);
          if (behind > 0) parts.push(`↓${behind}`);
          meta.push({ key: "sync", label: "sync", value: parts.join(" "), title: `Upstream sync: ${parts.join(" ")}` });
        }
        const staged = Number(data.summary?.staged || 0);
        const unstaged = Number(data.summary?.unstaged || 0);
        const untracked = Number(data.summary?.untracked || 0);
        const conflicted = Number(data.summary?.conflicted || 0);
        const changeParts = [];
        if (staged > 0) changeParts.push(`+${staged}`);
        if (unstaged > 0) changeParts.push(`~${unstaged}`);
        if (untracked > 0) changeParts.push(`?${untracked}`);
        if (conflicted > 0) changeParts.push(`!${conflicted}`);
        if (changeParts.length) {
          meta.push({
            key: "changes",
            label: "changes",
            value: changeParts.join(" "),
            title: `Working tree changes: ${changeParts.join(" ")}`,
          });
        }
      } else if (!panelEntry.ok) {
        meta.push({ key: "git", label: "git", value: "no repo", title: "No Git repository detected in this folder" });
      }
    }
    const currentState = getCurrentState();
    const model = currentState?.model || resolveDraftPreviewModel();
    const modelText = model?.name || model?.id || "Select model";
    meta.push({
      key: "model",
      label: "model",
      value: modelText,
      title: model?.provider && model?.id ? `${model.provider}/${model.id}` : "Choose model for this new thread",
    });
    const thinking = currentState?.thinkingLevel || resolveDraftPreviewThinking();
    meta.push({
      key: "thinking",
      label: "thinking",
      value: thinking,
      title: `Thinking effort: ${thinking}`,
    });
    return {
      type: GIT_FOOTER_WEBUI_PAYLOAD_TYPE,
      version: GIT_FOOTER_WEBUI_PAYLOAD_VERSION,
      cwd: draftCwd || "",
      main: [],
      meta,
      visibility: null,
    };
  }

  async function refreshDraftGitFooter(draftContext) {
    if (!draftContext?.cwd) return;
    try {
      const response = await api("/api/git-panel", { tabId: null });
      if (!isCurrentDraftContext(draftContext)) return;
      getDraftGitPanelByCwd().set(draftContext.cwd, response);
      renderFooter();
    } catch (error) {
      if (!isCurrentDraftContext(draftContext)) return;
      getDraftGitPanelByCwd().set(draftContext.cwd, { ok: false, error: error?.message || String(error) });
      renderFooter();
    }
  }

  function parsePayload() {
    if (isOptionalFeatureDisabled("gitFooterStatus")) return null;
    if (!getActiveTabId()) return buildDraftPayload();

    const livePayload = parseGitFooterWebuiPayloadRaw(getStatusEntries().get(GIT_FOOTER_WEBUI_STATUS_KEY));
    if (livePayload) return livePayload;

    const commandsStillLoading = getAvailableCommands().length === 0 && getRawAvailableCommands().length === 0;
    const extensionDetected = hasAvailableCommand("git-footer-refresh") || getOptionalFeatureAvailability()?.gitFooterStatus;
    if (!commandsStillLoading && !extensionDetected) return null;
    return parseGitFooterWebuiPayloadRaw(readCachedPayloadRaw());
  }

  function currentPayloadVisible(key) {
    return gitFooterPayloadVisible(parsePayload(), key);
  }

  function payloadWithLiveModel(payload) {
    if (!payload) return payload;
    const currentState = getCurrentState();
    const visible = (key) => gitFooterPayloadVisible(payload, key);
    const mainSource = payload.main.filter((chip) => footerPayloadChipVisible(payload, chip, "main"));
    const metaSource = payload.meta.filter((chip) => footerPayloadChipVisible(payload, chip, "meta"));
    const model = currentState?.model ? shortModelLabel(currentState.model) : "";
    const effort = footerThinkingDisplay();
    const workspace = normalizeGitWorkspaceInfo(getActiveTab()?.gitWorkspace);
    const worktreeLabel = gitWorkspaceBadgeLabel(workspace);
    const hasThinkingChip = [...mainSource, ...metaSource].some((chip) => chip?.key === "thinking");
    const hasWorktreeChip = [...mainSource, ...metaSource].some((chip) => chip?.key === "worktree");
    const contextChip = (chip) => {
      const usageUnknown = contextUsageUnknownAfterCompaction();
      const value = usageUnknown ? footerContextDisplayWithAuto(unknownFooterContextText(chip?.contextUsage)) : footerContextDisplayWithAuto(chip?.value);
      const contextUsage = usageUnknown ? contextUsageWithUnknownPercent(chip?.contextUsage) : chip?.contextUsage;
      return { ...chip, value, title: `context: ${value}`, ...(contextUsage ? { contextUsage } : {}) };
    };
    const effortChip = (chip) => ({ ...chip, key: "thinking", label: "effort", value: effort, title: `effort: ${effort}`, tone: "mauve" });
    const worktreeChip = () => ({ key: "worktree", label: "worktree", value: worktreeLabel, icon: "🌳", tone: workspace?.isMainWorktree ? "teal" : "green", title: workspace?.worktreePath || "Git worktree" });
    const splitChip = (chip) => {
      if (chip?.key === "context") return [contextChip(chip)];
      if (chip?.key === "thinking") return visible("thinking") ? [effortChip(chip)] : [];
      if (chip?.key !== "model" || !model) return [chip];
      const modelChip = { ...chip, value: model, title: `model: ${model}` };
      return hasThinkingChip || !visible("thinking") ? [modelChip] : [modelChip, effortChip(chip)];
    };
    const meta = metaSource.flatMap(splitChip);
    if (visible("worktree") && worktreeLabel && !hasWorktreeChip) meta.splice(Math.min(meta.length, 2), 0, worktreeChip());
    return {
      main: mainSource.flatMap(splitChip),
      meta,
      visibility: payload.visibility,
    };
  }

  function applyOptimisticBranch(branch, tabContext = getContext()) {
    const nextBranch = cleanText(branch);
    if (!nextBranch) return;
    const statusEntries = getStatusEntries();
    const raw = statusEntries.get(GIT_FOOTER_WEBUI_STATUS_KEY) || readCachedPayloadRaw();
    const payload = parseGitFooterWebuiPayloadRaw(raw);
    if (!payload) return;
    const nextPayload = {
      type: GIT_FOOTER_WEBUI_PAYLOAD_TYPE,
      version: GIT_FOOTER_WEBUI_PAYLOAD_VERSION,
      generatedAt: Date.now(),
      ...(payload.providerUsage ? { providerUsage: payload.providerUsage } : {}),
      main: payload.main,
      meta: payload.meta.map((chip) => (chip.key === "git" ? { ...chip, value: nextBranch, title: `git branch: ${nextBranch}` } : chip)),
      visibility: payload.visibility,
    };
    const nextRaw = JSON.stringify(nextPayload);
    statusEntries.set(GIT_FOOTER_WEBUI_STATUS_KEY, nextRaw);
    cachePayload(nextRaw, tabContext?.tabId);
  }

  function fallbackMessage() {
    if (isOptionalFeatureDisabled("gitFooterStatus")) return "";
    const tabContext = getContext();
    const commandsStillLoading = getAvailableCommands().length === 0 && getRawAvailableCommands().length === 0;
    const footerRefreshPending = tabContext?.tabId ? gitFooterPayloadRefreshInFlightByTab.has(tabContext.tabId) : false;
    const payloadState = tabContext?.tabId ? gitFooterPayloadStateByTab.get(tabContext.tabId) : null;
    const extensionDetected = hasAvailableCommand("git-footer-refresh") || getOptionalFeatureAvailability()?.gitFooterStatus;
    if (commandsStillLoading || footerRefreshPending || payloadState?.phase === "waiting") return "Loading git footer status…";
    if (payloadState?.phase === "failed") return payloadState.error || "Git footer status was not received — refresh to retry";
    if (payloadState?.phase === "idle") return "Git footer status unavailable — refresh to retry";
    if (extensionDetected) return "Loading git footer status…";
    return "Git footer status extension unavailable";
  }

  // --- Pi calibration ---

  function schedulePiCalibrationRefresh(tabContext, delays = [5000, 14000, 30000]) {
    if (!tabContext?.tabId || !isAlive(tabContext)) return;
    let timers = piCalibrationRefreshTimersByTab.get(tabContext.tabId);
    if (!timers) {
      timers = new Set();
      piCalibrationRefreshTimersByTab.set(tabContext.tabId, timers);
    }
    for (const delayMs of delays) {
      let timerHandle;
      timerHandle = setTimer(() => {
        timers.delete(timerHandle);
        if (timers.size === 0 && piCalibrationRefreshTimersByTab.get(tabContext.tabId) === timers) {
          piCalibrationRefreshTimersByTab.delete(tabContext.tabId);
        }
        if (isAlive(tabContext) && isCurrent(tabContext)) {
          requestPayload(tabContext, { force: true });
        }
      }, delayMs);
      timers.add(timerHandle);
    }
  }

  async function runPiCalibration(tabContext = getContext()) {
    const resolvedContext = resolveTabContext(tabContext);
    if (!resolvedContext?.tabId || !isAlive(resolvedContext)) return;
    if (gitFooterPiCalibrationInFlightByTab.has(resolvedContext.tabId)) return;
    const currentState = getCurrentState();
    if (currentState?.isStreaming || currentState?.isCompacting) {
      addEvent("PI calibration can run after the active agent work finishes.", "warn");
      return;
    }

    const commandName = resolveAvailableCommandName("calibrate", { rpcOnly: true });
    if (!commandName) {
      addEvent("PI calibration unavailable: /calibrate is not loaded in this Pi thread.", "warn");
      return;
    }

    gitFooterPiCalibrationInFlightByTab.add(resolvedContext.tabId);
    renderFooter();
    try {
      await sendPrompt("prompt", `/${commandName}`, { targetTabId: resolvedContext.tabId, throwOnError: true });
      if (isAlive(resolvedContext)) schedulePiCalibrationRefresh(resolvedContext);
      if (!isCurrent(resolvedContext)) return;
      addEvent("PI calibration started in the background; refreshing the footer value after it records…", "info");
    } catch (error) {
      if (isCurrent(resolvedContext)) addEvent(error?.message || String(error), "error");
    } finally {
      gitFooterPiCalibrationInFlightByTab.delete(resolvedContext.tabId);
      if (isCurrent(resolvedContext)) renderFooter();
    }
  }

  function applyPiCalibrationOptions(chip, options) {
    if (chip?.key !== "pi") return "";
    const tabContext = getContext();
    const busy = !!tabContext?.tabId && gitFooterPiCalibrationInFlightByTab.has(tabContext.tabId);
    options.onClick = () => {
      void runPiCalibration();
    };
    if (busy) options.ariaBusy = true;
    return busy
      ? "Calibrating PI estimate in the background and refreshing this value…"
      : "Click to run /calibrate in the background and refresh this PI token count.";
  }

  function applyContextToggleOptions(chip, options) {
    if (chip?.key !== "context") return "";
    options.onClick = () => toggleFooterAutoCompaction();
    options.ariaPressed = footerAutoCompactionEnabled();
    const busy = getFooterAutoCompactionToggleInFlight();
    if (busy) options.ariaBusy = true;
    return busy ? "Updating auto-compaction…" : footerAutoCompactionToggleAction();
  }

  // --- Visibility dialog ---

  function visibilityCommandName() {
    return resolveAvailableCommandName("git-footer-visibility", { rpcOnly: true });
  }

  function visibilityCommandAvailable() {
    return !!visibilityCommandName();
  }

  function currentVisibilityState() {
    return normalizeGitFooterWebuiVisibility(parsePayload()?.visibility);
  }

  function setVisibilityStatus(message = "", level = "muted") {
    if (!elements.gitFooterVisibilityStatus) return;
    elements.gitFooterVisibilityStatus.textContent = message;
    elements.gitFooterVisibilityStatus.className = `git-footer-visibility-status ${level || "muted"}`;
    elements.gitFooterVisibilityStatus.hidden = !message;
  }

  function isCurrentVisibilityTarget(target) {
    return !!target && gitFooterVisibilityTarget === target && elements.gitFooterVisibilityDialog?.open && isCurrentProjectTarget(target);
  }

  function setVisibilityBusy(busy) {
    gitFooterVisibilityApplyInFlight = !!busy;
    const commandAvailable = visibilityCommandAvailable() && isCurrentVisibilityTarget(gitFooterVisibilityTarget);
    for (const button of [elements.gitFooterVisibilityApplyButton, elements.gitFooterVisibilityResetButton]) {
      if (button) button.disabled = gitFooterVisibilityApplyInFlight || !commandAvailable;
    }
    const inputs = elements.gitFooterVisibilityBody?.querySelectorAll("input[data-git-footer-visibility-key]") || [];
    for (const input of inputs) input.disabled = gitFooterVisibilityApplyInFlight || !commandAvailable;
    for (const button of [elements.gitFooterVisibilitySelectAllButton, elements.gitFooterVisibilitySelectNoneButton]) {
      if (button) button.disabled = gitFooterVisibilityApplyInFlight || !commandAvailable;
    }
    if (elements.gitFooterVisibilityCloseButton) elements.gitFooterVisibilityCloseButton.disabled = gitFooterVisibilityApplyInFlight;
  }

  function renderVisibilityToggle(key, visibility) {
    const label = make("label", "toggle-control git-footer-visibility-toggle");
    const input = make("input");
    input.type = "checkbox";
    input.checked = visibility[key] ?? true;
    input.dataset.gitFooterVisibilityKey = key;
    input.addEventListener("change", () => {
      gitFooterVisibilityDirty = true;
      setVisibilityStatus("Unsaved WebUI footer visibility changes.", "warn");
    });
    const text = make("span", "git-footer-visibility-toggle-text");
    text.append(
      make("span", "toggle-control-label", gitFooterVisibilityLabel(key)),
      make("span", "toggle-control-hint", gitFooterVisibilityHint(key)),
      make("code", "git-footer-visibility-key", key),
    );
    label.append(input, text);
    return label;
  }

  function renderVisibilityDialog() {
    if (!elements.gitFooterVisibilityBody) return;
    const visibility = currentVisibilityState();
    elements.gitFooterVisibilityBody.replaceChildren();
    for (const group of GIT_FOOTER_VISIBILITY_GROUPS) {
      const section = make("section", "git-footer-visibility-group");
      const header = make("div", "git-footer-visibility-group-header");
      header.append(make("h3", "", group.label), make("p", "muted", group.description));
      const grid = make("div", "git-footer-visibility-grid");
      for (const key of group.keys) grid.append(renderVisibilityToggle(key, visibility));
      section.append(header, grid);
      elements.gitFooterVisibilityBody.append(section);
    }
    setVisibilityBusy(gitFooterVisibilityApplyInFlight);
    if (!gitFooterVisibilityDirty) {
      setVisibilityStatus(
        visibilityCommandAvailable()
          ? "Changes are saved globally and reused by every Pi session. Reset WebUI removes the saved WebUI overrides."
          : commandUnavailableMessage("git-footer-visibility"),
        visibilityCommandAvailable() ? "muted" : "warn",
      );
    }
  }

  function readVisibilitySelection() {
    const next = currentVisibilityState();
    const inputs = elements.gitFooterVisibilityBody?.querySelectorAll("input[data-git-footer-visibility-key]") || [];
    for (const input of inputs) {
      const key = input.dataset.gitFooterVisibilityKey;
      if (key && key in next) next[key] = input.checked;
    }
    return next;
  }

  async function runVisibilityCommand(action, keys = [], target = gitFooterVisibilityTarget, { dialogOwned = true } = {}) {
    if (!(dialogOwned ? isCurrentVisibilityTarget(target) : target && isCurrentProjectTarget(target))) {
      throw new Error("The session changed. Reopen Git-footer Visibility before applying changes.");
    }
    const commandName = target.commandName;
    if (!commandName) throw new Error(commandUnavailableMessage("git-footer-visibility"));
    const suffix = keys.length > 0 ? ` ${keys.join(" ")}` : "";
    await sendPrompt("prompt", `/${commandName} ${action} webui${suffix}`, { targetTabId: target.tabId, throwOnError: true });
  }

  async function applyVisibilityDialog() {
    const target = gitFooterVisibilityTarget;
    if (gitFooterVisibilityApplyInFlight || !isCurrentVisibilityTarget(target)) return;
    const current = currentVisibilityState();
    const next = readVisibilitySelection();
    const show = [];
    const hide = [];
    for (const key of GIT_FOOTER_VISIBILITY_DIALOG_KEYS) {
      if (next[key] === current[key]) continue;
      if (next[key]) show.push(key);
      else hide.push(key);
    }
    if (show.length === 0 && hide.length === 0) {
      gitFooterVisibilityDirty = false;
      setVisibilityStatus("No footer visibility changes to apply.", "muted");
      return;
    }

    setVisibilityBusy(true);
    setVisibilityStatus("Applying WebUI footer visibility…", "muted");
    try {
      if (hide.length) await runVisibilityCommand("hide", hide, target);
      if (show.length) await runVisibilityCommand("show", show, target);
      if (!isCurrentVisibilityTarget(target)) return;
      gitFooterVisibilityDirty = false;
      setVisibilityStatus(`Saved ${hide.length + show.length} global WebUI footer visibility change${hide.length + show.length === 1 ? "" : "s"}.`, "success");
      requestPayload(target, { force: true, allowDuringRun: true });
      renderFooter();
    } catch (error) {
      if (!isCurrentVisibilityTarget(target)) return;
      setVisibilityStatus(error?.message || String(error), "error");
    } finally {
      if (gitFooterVisibilityTarget === target) setVisibilityBusy(false);
    }
  }

  async function resetVisibilityDialog() {
    const target = gitFooterVisibilityTarget;
    if (gitFooterVisibilityApplyInFlight || !isCurrentVisibilityTarget(target)) return;
    setVisibilityBusy(true);
    setVisibilityStatus("Resetting WebUI footer visibility…", "muted");
    try {
      await runVisibilityCommand("reset", [], target);
      if (!isCurrentVisibilityTarget(target)) return;
      gitFooterVisibilityDirty = false;
      setVisibilityStatus("Removed the saved global WebUI footer visibility overrides.", "success");
      requestPayload(target, { force: true, allowDuringRun: true });
    } catch (error) {
      if (!isCurrentVisibilityTarget(target)) return;
      setVisibilityStatus(error?.message || String(error), "error");
    } finally {
      if (gitFooterVisibilityTarget === target) setVisibilityBusy(false);
    }
  }

  function setVisibilitySelection(checked) {
    const inputs = elements.gitFooterVisibilityBody?.querySelectorAll("input[data-git-footer-visibility-key]") || [];
    for (const input of inputs) input.checked = !!checked;
    gitFooterVisibilityDirty = true;
    setVisibilityStatus(checked ? "Selected all WebUI footer options." : "Deselected all WebUI footer options.", "warn");
  }

  function openVisibilityDialog() {
    if (!elements.gitFooterVisibilityDialog) return;
    setOptionsMenuOpen(false);
    closeContextMenu({ returnFocus: false });
    hideFooterTooltip();
    gitFooterVisibilityTarget = { ...captureProjectTarget(), commandName: visibilityCommandName() };
    gitFooterVisibilityApplyInFlight = false;
    gitFooterVisibilityDirty = false;
    if (!elements.gitFooterVisibilityDialog.open) elements.gitFooterVisibilityDialog.showModal();
    renderVisibilityDialog();
    scheduleMicrotask(() => elements.gitFooterVisibilityBody?.querySelector("input")?.focus());
  }

  function closeVisibilityDialog() {
    gitFooterVisibilityTarget = null;
    gitFooterVisibilityDirty = false;
    gitFooterVisibilityApplyInFlight = false;
    if (elements.gitFooterVisibilityDialog?.open) elements.gitFooterVisibilityDialog.close();
  }

  function handleVisibilityDialogClose() {
    if (elements.gitFooterVisibilityDialog?.open) return;
    gitFooterVisibilityTarget = null;
    gitFooterVisibilityDirty = false;
    gitFooterVisibilityApplyInFlight = false;
  }

  function syncVisibilityDialogOnTabChange() {
    if (!elements.gitFooterVisibilityDialog?.open) return;
    setVisibilityBusy(gitFooterVisibilityApplyInFlight);
    if (!isCurrentVisibilityTarget(gitFooterVisibilityTarget)) {
      setVisibilityStatus("The session changed. Reopen Git-footer Visibility before applying changes.", "warn");
    }
  }

  // --- Context menu ---

  function closeContextMenu({ returnFocus = true } = {}) {
    const trigger = gitFooterContextMenuState?.trigger;
    gitFooterContextMenuState = null;
    if (elements.gitFooterContextMenu) elements.gitFooterContextMenu.hidden = true;
    if (returnFocus && trigger?.isConnected) scheduleMicrotask(() => trigger.focus?.({ preventScroll: true }));
  }

  function syncAdvancedMenuItem(key = gitFooterContextMenuState?.key) {
    const advancedButton = elements.gitFooterContextMenu?.querySelector('[data-git-footer-menu-action="toggle-advanced"]');
    if (!advancedButton) return;
    const layout = getFooterScopedModelLayout();
    advancedButton.hidden = key !== "model";
    advancedButton.textContent = layout === "advanced" ? "Toggle Simple" : "Toggle advanced";
    advancedButton.setAttribute("aria-checked", layout === "advanced" ? "true" : "false");
  }

  function showContextMenu(event, chip, trigger) {
    const menu = elements.gitFooterContextMenu;
    const key = cleanText(chip?.key);
    if (!menu || !key) return;
    event.preventDefault();
    event.stopPropagation();
    closeOtherContextMenus();
    closeContextMenu({ returnFocus: false });
    hideFooterTooltip();

    const label = cleanText(chip?.label) || gitFooterVisibilityLabel(key);
    gitFooterContextMenuState = { key, label, trigger };
    const disableButton = menu.querySelector('[data-git-footer-menu-action="disable"]');
    if (disableButton) disableButton.textContent = `Disable ${label} box`;
    syncAdvancedMenuItem(key);
    menu.hidden = false;
    const rect = menu.getBoundingClientRect ? menu.getBoundingClientRect() : { width: 0, height: 0 };
    const viewportWidth = Number(window?.innerWidth) || 0;
    const viewportHeight = Number(window?.innerHeight) || 0;
    const left = Math.min(event.clientX, Math.max(8, viewportWidth - rect.width - 8));
    const top = Math.min(event.clientY, Math.max(8, viewportHeight - rect.height - 8));
    menu.style.left = `${Math.max(8, left)}px`;
    menu.style.top = `${Math.max(8, top)}px`;
    menu.querySelector('[role="menuitem"]')?.focus?.({ preventScroll: true });
  }

  function bindContextMenu(node, chip) {
    if (!node || !chip?.key) return node;
    node.setAttribute("aria-keyshortcuts", "ContextMenu Shift+F10");
    node.addEventListener("contextmenu", (event) => showContextMenu(event, chip, node));
    node.addEventListener("keydown", (event) => {
      if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
      const rect = node.getBoundingClientRect ? node.getBoundingClientRect() : { left: 0, width: 0, bottom: 0 };
      showContextMenu({
        preventDefault: () => event.preventDefault(),
        stopPropagation: () => event.stopPropagation(),
        clientX: rect.left + Math.min(rect.width, 24),
        clientY: rect.bottom,
      }, chip, node);
    });
    return node;
  }

  async function disableContextChip(key, label) {
    const target = { ...captureProjectTarget(), commandName: visibilityCommandName() };
    try {
      await runVisibilityCommand("hide", [key], target, { dialogOwned: false });
      if (!isCurrentProjectTarget(target)) return;
      addEvent(`Disabled the ${label || key} Git footer box.`, "success");
      requestPayload(target, { force: true, allowDuringRun: true });
    } catch (error) {
      if (!isCurrentProjectTarget(target)) return;
      addEvent(error?.message || String(error), "error");
    }
  }

  function handleContextMenuKeydown(event) {
    const menu = elements.gitFooterContextMenu;
    if (!menu) return;
    const items = [...menu.querySelectorAll('[role="menuitem"]:not([disabled]):not([hidden]), [role="menuitemcheckbox"]:not([disabled]):not([hidden])')];
    const index = items.indexOf(document?.activeElement);
    if (event.key === "Escape") {
      event.preventDefault();
      closeContextMenu();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!items.length) return;
      const direction = event.key === "ArrowDown" ? 1 : -1;
      items[(Math.max(0, index) + direction + items.length) % items.length]?.focus?.({ preventScroll: true });
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      if (!items.length) return;
      items[event.key === "Home" ? 0 : items.length - 1]?.focus?.({ preventScroll: true });
    }
  }

  function handleContextMenuClick(event) {
    const button = event.target?.closest?.("[data-git-footer-menu-action]");
    const state = gitFooterContextMenuState;
    if (!button || !state) return;
    const action = button.dataset.gitFooterMenuAction;
    closeContextMenu({ returnFocus: action !== "visibility" });
    if (action === "disable") void disableContextChip(state.key, state.label);
    else if (action === "toggle-advanced" && state.key === "model") toggleFooterScopedModelLayout();
    else if (action === "visibility") openVisibilityDialog();
  }

  function handleDocumentPointerDown(event) {
    if (elements.gitFooterContextMenu && !elements.gitFooterContextMenu.hidden && !event.target?.closest?.(".git-footer-context-menu")) {
      closeContextMenu();
    }
  }

  // --- Git sync pull / push / divergence recovery ---

  function currentBranch() {
    const gitChip = parsePayload()?.meta?.find((chip) => chip.key === "git");
    const value = cleanFooterPayloadText(gitChip?.value, "").toLowerCase();
    return value && value !== "no repo" ? cleanFooterPayloadText(gitChip.value, "") : "";
  }

  function setPullErrorBusy(busy) {
    gitPullErrorContext = { ...gitPullErrorContext, busy: !!busy };
    for (const button of [elements.gitPullErrorMergeButton, elements.gitPullErrorRebaseButton, elements.gitPullErrorReviewButton, elements.gitPullErrorCloseButton]) {
      if (button) button.disabled = !!busy;
    }
    if (elements.gitPullErrorDialog) elements.gitPullErrorDialog.setAttribute("aria-busy", busy ? "true" : "false");
  }

  function closePullErrorDialog() {
    if (gitPullErrorContext.busy) return;
    if (elements.gitPullErrorDialog?.open) elements.gitPullErrorDialog.close();
  }

  function openPullErrorDialog(message, { code = "", tabId = null, syncValue = "" } = {}) {
    const text = String(message || "git pull from origin failed").trim();
    const diverged = code === "DIVERGED";
    gitPullErrorText = text;
    gitPullErrorContext = {
      code,
      tabId: typeof tabId === "string" && tabId ? tabId : null,
      syncValue: String(syncValue || ""),
      busy: false,
      requestId: gitPullErrorContext.requestId + 1,
    };
    if (!elements.gitPullErrorDialog?.showModal || !elements.gitPullErrorOutput) {
      window?.alert?.(`${diverged ? "Branches diverged" : "Git pull failed"}\n\n${text}`);
      return;
    }
    if (elements.gitPullErrorDialogTitle) elements.gitPullErrorDialogTitle.textContent = diverged ? "Branches diverged" : "Git pull failed";
    if (elements.gitPullErrorDialogDescription) {
      elements.gitPullErrorDialogDescription.textContent = diverged
        ? "Local and remote contain unique commits. This does not mean conflicts exist; conflicts are known only after a merge or rebase is attempted."
        : "The repository was not changed by the failed pull. Review or copy the complete error output below.";
    }
    elements.gitPullErrorOutput.textContent = text;
    if (elements.gitPullErrorRecovery) elements.gitPullErrorRecovery.hidden = !diverged;
    elements.gitPullErrorCloseButton?.classList?.toggle("primary", !diverged);
    if (elements.gitPullErrorStatus) {
      elements.gitPullErrorStatus.textContent = diverged
        ? "Review the incoming changes, merge them, or rebase your local commits. No integration runs without confirmation."
        : "Select the output or use Copy error output.";
      elements.gitPullErrorStatus.classList?.remove("error", "success");
    }
    setPullErrorBusy(false);
    if (!elements.gitPullErrorDialog.open) elements.gitPullErrorDialog.showModal();
    scheduleMicrotask(() => (diverged ? elements.gitPullErrorReviewButton : elements.gitPullErrorCopyButton)?.focus?.({ preventScroll: true }));
  }

  async function copyPullErrorOutput() {
    if (!gitPullErrorText) return;
    if (elements.gitPullErrorCopyButton) elements.gitPullErrorCopyButton.disabled = true;
    try {
      await copyText(gitPullErrorText);
      if (elements.gitPullErrorStatus) {
        elements.gitPullErrorStatus.textContent = "Error output copied to the clipboard.";
        elements.gitPullErrorStatus.classList?.add("success");
        elements.gitPullErrorStatus.classList?.remove("error");
      }
      addEvent("copied Git pull error output", "info");
    } catch (error) {
      const message = `Copy failed: ${error?.message || String(error)}`;
      if (elements.gitPullErrorStatus) {
        elements.gitPullErrorStatus.textContent = message;
        elements.gitPullErrorStatus.classList?.add("error");
        elements.gitPullErrorStatus.classList?.remove("success");
      }
      addEvent(`Git pull error output copy failed: ${error?.message || String(error)}`, "error");
    } finally {
      if (elements.gitPullErrorCopyButton) elements.gitPullErrorCopyButton.disabled = false;
    }
  }

  function reviewPullDivergence() {
    if (gitPullErrorContext.code !== "DIVERGED" || !gitPullErrorContext.tabId || gitPullErrorContext.busy) return;
    const tabId = gitPullErrorContext.tabId;
    closePullErrorDialog();
    openGitChangesDialog(tabId);
  }

  async function integratePullDivergence(mode) {
    if (!["merge", "rebase"].includes(mode) || gitPullErrorContext.code !== "DIVERGED" || !gitPullErrorContext.tabId || gitPullErrorContext.busy) return false;
    const { tabId, syncValue, requestId } = gitPullErrorContext;
    const targetTab = getTabs().find((tab) => tab.id === tabId);
    const activeBranch = tabId === getActiveTabId() ? currentBranch() : "";
    const target = activeBranch || threadDisplayTitle(targetTab?.title) || targetTab?.cwd || "the selected branch";
    const merge = mode === "merge";
    const confirmed = await appConfirmText([
      `${merge ? "Merge upstream changes into" : "Rebase local commits onto the upstream of"} ${target}?`,
      "",
      merge
        ? "This preserves both histories and may create a merge commit. Conflicts are possible but are not currently known."
        : "This replays local commits on top of upstream and rewrites their commit IDs. Conflicts are possible but are not currently known.",
    ].join("\n"), {
      affected: `Git history for ${target}`,
      confirmLabel: merge ? "Merge changes" : "Rebase commits",
      danger: !merge,
    });
    if (!confirmed || gitPullErrorContext.requestId !== requestId) return false;

    const tabContext = getContext(tabId);
    let pushSyncValue = "";
    setPullErrorBusy(true);
    gitFooterSyncInFlightByTab.add(tabId);
    if (isCurrent(tabContext)) renderFooter();
    if (elements.gitPullErrorStatus) elements.gitPullErrorStatus.textContent = merge ? "Merging upstream changes…" : "Rebasing local commits…";
    try {
      const response = await api("/api/git-changes/integrate", { method: "POST", body: { mode, confirmed: true }, tabId });
      if (gitPullErrorContext.requestId !== requestId) return false;
      if (!response.ok) {
        const message = gitFailureDisplayText(response, `git ${mode} failed`, formatGitCommandResult);
        addEvent(message, "error");
        setPullErrorBusy(false);
        if (response.code === "CONFLICTS") {
          closePullErrorDialog();
          openGitChangesDialog(tabId);
          return false;
        }
        openPullErrorDialog(message, { code: response.code || "", tabId, syncValue });
        return false;
      }
      setPullErrorBusy(false);
      closePullErrorDialog();
      addEvent(`${merge ? "Merged" : "Rebased"} upstream changes.`, "success");
      if (isAlive(tabContext)) requestPayload(tabContext, { force: true });
      const freshAheadValue = response.data?.changes?.summary?.ahead;
      const freshAhead = Number(freshAheadValue);
      if (freshAheadValue !== undefined) {
        if (Number.isFinite(freshAhead) && freshAhead > 0) pushSyncValue = `⇡${freshAhead}`;
      } else if (gitFooterSyncCounts(syncValue).ahead > 0) {
        pushSyncValue = syncValue;
      }
    } catch (error) {
      if (gitPullErrorContext.requestId !== requestId) return false;
      const message = error?.message || String(error);
      addEvent(message, "error");
      setPullErrorBusy(false);
      openPullErrorDialog(message, { tabId, syncValue });
      return false;
    } finally {
      gitFooterSyncInFlightByTab.delete(tabId);
      if (isCurrent(tabContext)) renderFooter();
    }
    if (pushSyncValue && isAlive(tabContext)) await pushSync(tabId, pushSyncValue);
    return true;
  }

  async function pullSync(tabId = getActiveTabId(), { syncValue = "" } = {}) {
    if (!tabId || gitFooterSyncInFlightByTab.has(tabId)) return false;
    const tabContext = getContext(tabId);
    if (!isAlive(tabContext)) return false;
    hideFooterTooltip();
    gitFooterSyncInFlightByTab.add(tabId);
    if (isCurrent(tabContext)) renderFooter();
    try {
      const response = await api("/api/git-changes/pull", { method: "POST", body: { remote: "origin" }, tabId });
      if (!response.ok) {
        const message = gitFailureDisplayText(response, "git pull from origin failed", formatGitCommandResult);
        addEvent(message, "error");
        openPullErrorDialog(message, { code: response.code || "", tabId, syncValue });
        return false;
      }
      addEvent("Pulled Git changes from origin.", "success");
      if (isAlive(tabContext)) requestPayload(tabContext, { force: true });
      return true;
    } catch (error) {
      const message = error?.message || String(error);
      addEvent(message, "error");
      openPullErrorDialog(message, { code: error?.code || "", tabId, syncValue });
      return false;
    } finally {
      gitFooterSyncInFlightByTab.delete(tabId);
      if (isCurrent(tabContext)) renderFooter();
    }
  }

  async function pullThenPushSync(tabId = getActiveTabId(), syncValue = "") {
    const pulled = await pullSync(tabId, { syncValue });
    if (!pulled) return;
    await pushSync(tabId, syncValue);
  }

  async function pushSync(tabId = getActiveTabId(), syncValue = "") {
    if (!tabId || gitFooterSyncInFlightByTab.has(tabId)) return;
    const outgoing = gitFooterSyncCounts(syncValue).ahead;
    if (outgoing <= 0) return;
    let recoverWithPullFirst = false;
    const tabContext = getContext(tabId);
    if (!isAlive(tabContext)) return;
    const tab = getTabs().find((item) => item.id === tabId);
    const target = threadDisplayTitle(tab?.title) || tab?.cwd || "this thread";
    hideFooterTooltip();
    const branch = currentBranch();
    const protectedWarning = ["main", "master"].includes(branch)
      ? `\n\nWarning: ${branch} is usually a protected/shared branch. Consider pushing a feature branch and opening a PR instead.`
      : "";
    if (!(await appConfirmText(`Run git push for ${outgoing} outgoing commit${outgoing === 1 ? "" : "s"} in ${target}?${protectedWarning}`, { affected: `Remote Git branch ${branch || "current branch"}`, confirmLabel: "Push commits" }))) return;
    if (!isAlive(tabContext)) return;

    gitFooterSyncInFlightByTab.add(tabId);
    if (isCurrent(tabContext)) renderFooter();
    try {
      const response = await api("/api/git-workflow/push", { method: "POST", body: {}, tabId });
      if (!response.ok) {
        if (response.code === "NO_UPSTREAM") {
          const publish = await appConfirmText(`${response.error}\n\n${response.hint || ""}\n\nRun git push -u to publish ${branch || "the current branch"} and set its upstream?`, { affected: `Remote Git branch ${branch || "current branch"}`, confirmLabel: "Publish branch" });
          if (publish) {
            const upstreamResponse = await api("/api/git-workflow/push", { method: "POST", body: { setUpstream: true }, tabId });
            if (!upstreamResponse.ok) throw new Error([upstreamResponse.error, upstreamResponse.hint].filter(Boolean).join("\n"));
            addEvent(`Published ${upstreamResponse.data?.branch || "branch"} to ${upstreamResponse.data?.remote || "the remote"} and set its upstream.`, "success");
            if (isAlive(tabContext)) requestPayload(tabContext, { force: true });
            return;
          }
          throw new Error([response.error, response.hint].filter(Boolean).join("\n"));
        }
        if (response.code === "NON_FAST_FORWARD") {
          recoverWithPullFirst = true;
        } else {
          const detail = [response.error, response.hint, formatGitCommandResult(response.data)].filter(Boolean).join("\n\n").trim();
          throw new Error(detail || "git push failed");
        }
      } else {
        addEvent(`Pushed ${outgoing} outgoing commit${outgoing === 1 ? "" : "s"}.`, "success");
        if (isAlive(tabContext)) requestPayload(tabContext, { force: true });
      }
    } catch (error) {
      addEvent(error?.message || String(error), "error");
    } finally {
      gitFooterSyncInFlightByTab.delete(tabId);
      if (isCurrent(tabContext)) renderFooter();
    }
    if (recoverWithPullFirst && isAlive(tabContext)) {
      addEvent("Push found incoming commits. Starting pull-first recovery.", "info");
      await pullThenPushSync(tabId, syncValue);
    }
  }

  // --- Branch & worktree picker ---

  function closeBranchPickerSilently() {
    footerBranchPickerOpen = false;
    footerBranchPickerRequestSerial += 1;
  }

  async function loadBranchPicker(tabContext = getContext()) {
    const requestSerial = ++footerBranchPickerRequestSerial;
    const tabId = tabContext?.tabId || getActiveTabId();
    const preserveState = footerBranchPickerState.tabId === tabId ? footerBranchPickerState : {};
    footerBranchPickerState = {
      loading: true,
      error: "",
      branches: preserveState.branches || [],
      current: preserveState.current || "",
      root: preserveState.root || "",
      repoRoot: preserveState.repoRoot || "",
      commonGitDir: preserveState.commonGitDir || "",
      currentWorktreePath: preserveState.currentWorktreePath || "",
      defaultWorktreesRoot: preserveState.defaultWorktreesRoot || "",
      worktrees: preserveState.worktrees || [],
      occupiedBranches: preserveState.occupiedBranches || [],
      switching: "",
      switchingKey: "",
      tabId,
    };
    if (isCurrent(tabContext)) {
      renderFooter();
      updateFooterModelPickerPosition();
    }
    try {
      const response = await api("/api/git-branches", { tabId });
      if (requestSerial !== footerBranchPickerRequestSerial || !footerBranchPickerOpen || !isCurrent(tabContext)) return;
      if (!response.ok) throw new Error(response.error || "Failed to load git branches");
      footerBranchPickerState = { loading: false, error: "", switching: "", switchingKey: "", tabId, ...normalizeFooterGitBranches(response.data || {}) };
    } catch (error) {
      if (requestSerial !== footerBranchPickerRequestSerial || !footerBranchPickerOpen || !isCurrent(tabContext)) return;
      footerBranchPickerState = { ...footerBranchPickerState, loading: false, switching: "", switchingKey: "", error: error?.message || String(error) };
    }
    if (isCurrent(tabContext)) {
      renderFooter();
      updateFooterModelPickerPosition();
    }
  }

  function setBranchPickerOpen(open) {
    const wasOpen = footerBranchPickerOpen;
    footerBranchPickerOpen = !!open;
    if (footerBranchPickerOpen) {
      setFooterModelPickerOpenRaw(false);
      setFooterThinkingPickerOpenRaw(false);
      if (isMobileView()) {
        setMobileFooterExpandedRaw(false);
        document?.body?.classList?.remove("footer-details-expanded");
        setComposerActionsOpen(false);
        setMobileTabsExpanded(false);
      }
      loadBranchPicker(getContext()).catch((error) => addEvent(error?.message || String(error), "error"));
    } else {
      footerBranchPickerRequestSerial += 1;
    }
    document?.body?.classList?.toggle("footer-model-picker-open", isFooterPickerOpen());
    renderFooter();
    updateFooterModelPickerPosition();
    if (wasOpen && !footerBranchPickerOpen) scheduleDeferredUiFlushAfterDropdownClose();
  }

  function openBranchWorktreePicker() {
    setMobileTabsExpanded(false);
    setComposerActionsOpen(false);
    const mobileState = getMobileShellState();
    if (isMobileShellV2Active() && (mobileState?.route !== "chat" || mobileState?.surface !== "none")) {
      mobileNavigate("chat", { focus: false });
    }
    setBranchPickerOpen(true);
  }

  function branchActiveAgentTabs(tabContext = getContext()) {
    const active = getActiveTab();
    const activeCwd = getLatestWorkspace()?.cwd || active?.cwd || "";
    const root = footerBranchPickerState.root || "";
    const currentState = getCurrentState();
    return getTabs().filter((tab) => {
      const sameWorktree = root ? pathLooksInside(root, tab.cwd) : !!activeCwd && tab.cwd === activeCwd;
      if (!sameWorktree) return false;
      if (tab.id === tabContext?.tabId) return currentState?.isStreaming || currentState?.isCompacting || tabHasActiveAgent(tab);
      return tabHasActiveAgent(tab);
    });
  }

  function branchAgentWarningLines(tabContext = getContext()) {
    const busyTabs = branchActiveAgentTabs(tabContext);
    if (!busyTabs.length) return [];
    const list = busyTabs.slice(0, 4).map((tab) => `- ${threadDisplayTitle(tab.title) || tab.id}`).join("\n");
    const extra = busyTabs.length > 4 ? `\n- … +${busyTabs.length - 4} more` : "";
    return [
      "",
      `WARNING: ${busyTabs.length === 1 ? "An agent is" : "Agents are"} still running or waiting for input in this Git working tree:`,
      `${list}${extra}`,
      "Switching branches can change files underneath the running agent.",
    ];
  }

  function branchDirtySummaryLines() {
    const changesChip = parsePayload()?.meta?.find((chip) => chip.key === "changes");
    const files = Array.isArray(changesChip?.files) ? changesChip.files : [];
    if (!files.length) return [];
    const counts = {};
    for (const file of files) counts[file.kind] = (counts[file.kind] || 0) + 1;
    const parts = FOOTER_CHANGED_FILE_KIND_ORDER
      .filter((kind) => counts[kind])
      .map((kind) => `${counts[kind]} ${FOOTER_CHANGED_FILE_KIND_LABELS[kind]?.toLowerCase() || kind}`);
    const total = changesChip?.filesTruncated && changesChip?.filesTotal ? changesChip.filesTotal : files.length;
    return [
      `Dirty working tree: ${total} changed file${total === 1 ? "" : "s"} (${parts.join(", ")}).`,
      "Switching branches carries these changes along; consider a worktree instead.",
    ];
  }

  async function confirmGitBranchAction(branch, { create = false, requireConfirm = false, tabContext = getContext(), remoteRef = "" } = {}) {
    const branchName = cleanText(branch);
    const trackedRemoteRef = cleanText(remoteRef);
    const warningLines = branchAgentWarningLines(tabContext);
    const dirtyLines = branchDirtySummaryLines();
    if (!requireConfirm && warningLines.length === 0 && dirtyLines.length === 0) return true;
    const action = trackedRemoteRef ? "Create local tracking branch and switch to it" : create ? "Create and switch to new git branch" : "Switch git branch";
    const message = [
      `${action}: ${branchName}?`,
      "",
      `Repository: ${footerBranchPickerState.root || currentCacheCwd(tabContext?.tabId) || "current thread"}`,
      ...(trackedRemoteRef ? [`Remote ref: ${trackedRemoteRef}`, `Command: git switch --track -c ${branchName} ${trackedRemoteRef}`] : []),
      ...dirtyLines,
      ...warningLines,
      "",
      "Continue?",
    ].join("\n");
    return appConfirmText(message, {
      affected: branchName || "the current branch",
      confirmLabel: trackedRemoteRef ? "Create tracking branch" : create ? "Create branch" : "Switch branch",
    });
  }

  async function confirmGitWorktreeAction(branch, { path = "", create = false, requireConfirm = false, remoteRef = "" } = {}) {
    const branchName = cleanText(branch);
    if (!requireConfirm) return true;
    const trackedRemoteRef = cleanText(remoteRef);
    const targetPath = cleanFooterPayloadText(path, "", 4000);
    const message = [
      `${create ? "Create" : "Open"} branch worktree: ${branchName || targetPath}?`,
      "",
      `Repository: ${footerBranchPickerState.repoRoot || footerBranchPickerState.root || currentCacheCwd() || "current thread"}`,
      ...(trackedRemoteRef ? [`Remote ref: ${trackedRemoteRef}`, `Creates local branch ${branchName} tracking ${trackedRemoteRef}.`] : []),
      targetPath ? `Worktree: ${targetPath}` : `Default location: ${footerBranchPickerState.defaultWorktreesRoot || "repo sibling .worktrees directory"}`,
      "",
      "This creates a separate checkout without changing this thread's branch.",
      "After creation, you can choose whether to open it in a separate Pi thread and switch to it.",
      "Ignored dependencies such as node_modules or .venv are not copied; bootstrap them manually if needed.",
      "",
      "Continue?",
    ].join("\n");
    return appConfirmText(message, { affected: targetPath || branchName, confirmLabel: create ? "Create worktree" : "Open worktree", danger: false });
  }

  function branchCreateType(value = footerBranchCreateDraft.type) {
    return slugifyGitBranchPart(value);
  }

  function branchCreateName() {
    const type = branchCreateType();
    const rawName = cleanText(footerBranchCreateDraft.name);
    if (!type || !rawName) return "";
    return slugifyGitBranchName(`${type}/${rawName}`);
  }

  function branchCreatePreviewName() {
    const type = branchCreateType() || "<type>";
    const rawName = cleanText(footerBranchCreateDraft.name);
    const name = rawName ? slugifyGitBranchName(rawName) : "<branch-name>";
    return `${type}/${name}`;
  }

  function updateBranchCreateDraft(patch = {}) {
    const has = (key) => Object.prototype.hasOwnProperty.call(patch, key);
    footerBranchCreateDraft = {
      type: has("type") ? branchCreateType(patch.type) : branchCreateType(),
      name: has("name") ? String(patch.name || "") : footerBranchCreateDraft.name,
    };
  }

  function branchCreateWorktreePathPreview(branch = branchCreateName(), state = footerBranchPickerState) {
    const root = state.defaultWorktreesRoot || "<repo>.worktrees";
    return `${root.replace(/\/+$/, "")}/${slugifyWorktreePathPart(branch || branchCreatePreviewName())}`;
  }

  function worktreeCreateCommandDisplay(branch, state = footerBranchPickerState, baseRef = "origin/main") {
    return `git worktree add -b ${quoteGitBranchForDisplay(branch)} ${quoteGitBranchForDisplay(branchCreateWorktreePathPreview(branch, state))} ${quoteGitBranchForDisplay(baseRef)}`;
  }

  function branchCreateTooltip(branchName = branchCreateName(), state = footerBranchPickerState) {
    const command = worktreeCreateCommandDisplay(branchName || branchCreatePreviewName(), state);
    return [
      "Create branch worktree",
      "A branch worktree is a separate checkout for parallel changes.",
      "",
      `This will run roughly: ${command}`,
      "",
      "What happens:",
      "• asks whether to base the new branch on origin/main (default) or this workspace's current HEAD",
      "• creates the worktree, then asks whether to open and switch to it in a separate Pi thread",
      "• does not switch this thread's branch, commit, push, or delete anything",
      "",
      "Tip: ignored dependencies such as node_modules or .venv are not copied.",
    ].join("\n");
  }

  async function createGitBranch(branch = branchCreateName()) {
    const branchName = cleanText(branch);
    if (!branchName) {
      addEvent("Enter a branch name before creating a new git branch.", "warn");
      return;
    }
    const tabContext = getContext();
    if (!(await confirmGitBranchAction(branchName, { create: true, requireConfirm: true, tabContext }))) return;
    await applyGitBranch(branchName, { create: true, tabContext, skipConfirm: true });
  }

  async function openWorktreeResponseTab(response, { branchName = "", action = "open", announce = true } = {}) {
    if (!response.ok) throw new Error(response.error || `Failed to ${action} branch worktree`);
    const payload = response.data || {};
    if (Array.isArray(payload.tabs)) {
      applyAuthoritativeTabSnapshot(payload.tabs);
      syncTabMetadata(getTabs());
    }
    if (payload.tab) applyTabMetadata(payload.tab);
    closeBranchPickerSilently();
    footerBranchPickerState = { ...footerBranchPickerState, loading: false, switching: "", switchingKey: "" };
    renderTabs();
    const targetTab = payload.tab;
    if (targetTab?.id) await switchTab(targetTab.id);
    const branch = cleanText(payload.worktree?.branch || payload.branch || branchName || targetTab?.gitWorkspace?.branch || "");
    const where = payload.worktree?.path || payload.path || targetTab?.cwd || "worktree";
    const prefix = payload.created ? "Created" : payload.openedExisting || payload.openedExistingTab ? "Opened existing" : "Opened";
    if (announce) addEvent(`${prefix} branch worktree${branch ? ` ${branch}` : ""} at ${normalizeDisplayPath(where)}.`, "success");
    if (payload.session?.warning) addEvent(payload.session.warning, "warn");
    if (payload.dependencyHint) addEvent(payload.dependencyHint, "info");
    requestPayload(getContext(), { force: true });
  }

  async function confirmSwitchToCreatedGitWorktree(payload = {}, branchName = "") {
    if (payload.created !== true) return false;
    const branch = cleanText(payload.worktree?.branch || payload.branch || branchName);
    const worktreePath = cleanFooterPayloadText(payload.worktree?.path || payload.path, "", 4000);
    if (!worktreePath) return false;
    return appConfirm({
      title: "Switch to new worktree?",
      summary: `The${branch ? ` ${branch}` : ""} worktree was created. Open it in a separate Pi thread and switch to it now? The worktree remains available if you stay here.`,
      affected: normalizeDisplayPath(worktreePath),
      undoable: true,
      confirmLabel: "Switch to worktree",
      danger: false,
    });
  }

  async function createGitBranchWorktree(branch = branchCreateName(), { tabContext = getContext(), skipConfirm = false, chooseBase = true, remoteRef = "", switchingLabel = "", switchingKey = "" } = {}) {
    const branchName = cleanText(branch);
    if (!branchName) {
      addEvent("Enter a branch name before creating a branch worktree.", "warn");
      return;
    }
    const trackedRemoteRef = cleanFooterPayloadText(remoteRef, "", 4000);
    if (!skipConfirm && !(await confirmGitWorktreeAction(branchName, { create: true, requireConfirm: true, remoteRef: trackedRemoteRef }))) return;
    const baseRef = trackedRemoteRef ? "" : chooseBase ? await chooseGitWorktreeBase(branchName) : "HEAD";
    if (baseRef === null) return;
    const tabId = tabContext?.tabId || getActiveTabId();
    try {
      footerBranchPickerState = { ...footerBranchPickerState, loading: true, error: "", switching: switchingLabel || branchName, switchingKey, tabId };
      renderFooter();
      // Remote-only creation submits the exact advertised remote ref instead of a
      // base ref; the server re-verifies it and creates a local tracking branch.
      const response = trackedRemoteRef
        ? await api("/api/git-worktrees", { method: "POST", body: { branchName, remoteRef: trackedRemoteRef, sessionMode: "fork-current", openTab: false }, tabId })
        : await api("/api/git-worktrees", { method: "POST", body: { branchName, baseRef, sessionMode: "fork-current", openTab: false }, tabId });
      if (!response.ok) throw new Error(response.error || "Failed to create branch worktree");
      const payload = response.data || {};
      const worktreePath = cleanFooterPayloadText(payload.worktree?.path || payload.path, "", 4000);
      if (!worktreePath) throw new Error("Git worktree creation did not return a path");
      if (payload.created) {
        await openWorktreeResponseTab(response, { branchName, action: "create" });
        if (await confirmSwitchToCreatedGitWorktree(payload, branchName)) {
          await openGitWorktree(worktreePath, { branchName, tabContext, skipConfirm: true, announce: false });
        }
      } else {
        await openGitWorktree(worktreePath, { branchName, tabContext, skipConfirm: true });
      }
    } catch (error) {
      if (isCurrent(tabContext)) {
        footerBranchPickerState = { ...footerBranchPickerState, loading: false, switching: "", switchingKey: "", error: error?.message || String(error) };
        renderFooter();
        updateFooterModelPickerPosition();
      }
      addEvent(error?.message || String(error), "error");
    }
  }

  async function openGitWorktree(path, { branchName = "", tabContext = getContext(), skipConfirm = false, switchingKey = "", announce = true } = {}) {
    const worktreePath = cleanFooterPayloadText(path, "", 4000);
    if (!worktreePath) return;
    if (!skipConfirm && !(await confirmGitWorktreeAction(branchName, { path: worktreePath, requireConfirm: false }))) return;
    const tabId = tabContext?.tabId || getActiveTabId();
    try {
      footerBranchPickerState = { ...footerBranchPickerState, loading: true, error: "", switching: branchName || worktreePath, switchingKey, tabId };
      renderFooter();
      const response = await api("/api/git-worktrees/open", { method: "POST", body: { path: worktreePath, sessionMode: "fork-current", openTab: true }, tabId });
      await openWorktreeResponseTab(response, { branchName, action: "open", announce });
    } catch (error) {
      if (isCurrent(tabContext)) {
        footerBranchPickerState = { ...footerBranchPickerState, loading: false, switching: "", switchingKey: "", error: error?.message || String(error) };
        renderFooter();
        updateFooterModelPickerPosition();
      }
      addEvent(error?.message || String(error), "error");
    }
  }

  async function applyGitBranch(branch, { create = false, tabContext = getContext(), skipConfirm = false, remoteRef = "", switchingLabel = "", switchingKey = "" } = {}) {
    const branchName = cleanText(branch);
    if (!branchName) return;
    const tabId = tabContext?.tabId || getActiveTabId();
    const trackedRemoteRef = cleanFooterPayloadText(remoteRef, "", 4000);
    if (!skipConfirm && !(await confirmGitBranchAction(branchName, { create, tabContext, remoteRef: trackedRemoteRef }))) return;
    try {
      footerBranchPickerState = { ...footerBranchPickerState, loading: true, error: "", switching: switchingLabel || branchName, switchingKey, tabId };
      renderFooter();
      // Remote-only switching sends the exact remote ref plus the intended local
      // branch; the server creates a tracking branch instead of detaching HEAD.
      const response = trackedRemoteRef
        ? await api("/api/git-branch", { method: "POST", body: { branch: branchName, create, remoteRef: trackedRemoteRef }, tabId })
        : await api("/api/git-branch", { method: "POST", body: { branch: branchName, create }, tabId });
      if (!isCurrent(tabContext)) return;
      if (!response.ok) throw new Error(response.error || (trackedRemoteRef ? `Failed to create local branch ${branchName} tracking ${trackedRemoteRef}` : `Failed to ${create ? "create and switch to" : "switch to"} ${branchName}`));
      const switchedBranch = cleanText(response.data?.branch || branchName);
      closeBranchPickerSilently();
      footerBranchPickerState = { ...footerBranchPickerState, loading: false, switching: "", switchingKey: "", current: switchedBranch };
      if (create) updateBranchCreateDraft({ name: "" });
      if (tabContext?.tabId) {
        applyOptimisticBranch(switchedBranch, tabContext);
        onBranchChanged();
      } else {
        refreshDraftGitFooter(getActiveDraftContext()).catch(() => {});
      }
      addEvent(trackedRemoteRef ? `Created local branch ${switchedBranch} tracking ${trackedRemoteRef} and switched this checkout.` : response.data?.created ? `Created and switched to git branch ${switchedBranch}.` : response.data?.switched === false ? `Already on git branch ${switchedBranch}.` : `Switched git branch to ${switchedBranch}.`, "info");
      requestPayload(tabContext, { force: true });
    } catch (error) {
      if (isCurrent(tabContext)) {
        footerBranchPickerState = { ...footerBranchPickerState, loading: false, switching: "", switchingKey: "", error: error?.message || String(error) };
        addEvent(error?.message || String(error), "error");
      }
    } finally {
      if (isCurrent(tabContext)) {
        document?.body?.classList?.toggle("footer-model-picker-open", isFooterPickerOpen());
        renderFooter();
        updateFooterModelPickerPosition();
      }
    }
  }

  function renderBranchCreateForm(state = footerBranchPickerState) {
    const form = make("form", "footer-branch-create-form");
    form.setAttribute("aria-label", "Create branch worktree");

    const header = make("div", "footer-branch-create-header");
    header.append(make("strong", "footer-branch-create-title", "Create branch worktree"));

    const fields = make("div", "footer-branch-create-fields");
    const typeField = make("div", "footer-branch-create-type-field");
    const typeInput = make("input", "footer-branch-create-dropdown-inputfield");
    typeInput.id = "footerBranchCreateType";
    typeInput.type = "text";
    typeInput.value = branchCreateType();
    typeInput.placeholder = "type";
    typeInput.setAttribute("aria-label", "Branch type suggestion or custom prefix");
    typeInput.setAttribute("aria-haspopup", "listbox");
    typeInput.autocomplete = "off";
    typeInput.autocapitalize = "none";
    typeInput.spellcheck = false;

    const typeSuggestions = make("div", "footer-branch-type-suggestions");
    typeSuggestions.setAttribute("role", "listbox");
    typeSuggestions.hidden = true;
    const renderTypeSuggestions = () => {
      const filter = slugifyGitBranchPart(typeInput.value);
      const matches = GIT_BRANCH_TYPE_SUGGESTIONS.filter((type) => !filter || type.includes(filter));
      const shown = matches.length ? matches : GIT_BRANCH_TYPE_SUGGESTIONS;
      typeSuggestions.replaceChildren(...shown.map((type) => {
        const button = make("button", `footer-branch-type-suggestion${branchCreateType(typeInput.value) === type ? " active" : ""}`, type);
        button.type = "button";
        button.setAttribute("role", "option");
        button.setAttribute("aria-selected", branchCreateType(typeInput.value) === type ? "true" : "false");
        button.addEventListener("pointerdown", (event) => event.preventDefault());
        button.addEventListener("click", () => {
          typeInput.value = type;
          updateBranchCreateDraft({ type });
          updatePreview();
          typeSuggestions.hidden = true;
          nameInput.focus();
        });
        return button;
      }));
    };

    const slash = make("span", "footer-branch-create-slash", "/");

    const nameInput = make("input", "footer-branch-create-input-field");
    nameInput.id = "footerBranchCreateName";
    nameInput.type = "text";
    nameInput.value = footerBranchCreateDraft.name;
    nameInput.placeholder = "short-feature-name";
    nameInput.autocomplete = "off";
    nameInput.autocapitalize = "none";
    nameInput.spellcheck = false;
    nameInput.setAttribute("aria-label", "New branch name");

    const submitButton = make("button", "footer-branch-create-submit", state.switching ? "Opening…" : "Open worktree thread");
    submitButton.type = "submit";

    const preview = make("div", "footer-branch-create-preview");
    const updatePreview = () => {
      const branchName = branchCreateName();
      preview.textContent = worktreeCreateCommandDisplay(branchName || branchCreatePreviewName(), state);
      const submitDisabled = Boolean(state.switching) || !branchName;
      submitButton.disabled = false;
      submitButton.classList.toggle("footer-branch-create-submit-disabled", submitDisabled);
      submitButton.setAttribute("aria-disabled", submitDisabled ? "true" : "false");
      submitButton.dataset.tooltip = branchCreateTooltip(branchName, state);
      submitButton.setAttribute("aria-label", branchName ? `Create and open branch worktree ${branchName}` : "Create branch worktree: enter both a branch type and name first");
      submitButton.removeAttribute("title");
    };

    typeInput.addEventListener("focus", () => {
      renderTypeSuggestions();
      typeSuggestions.hidden = false;
    });
    typeInput.addEventListener("blur", () => {
      setTimer(() => { typeSuggestions.hidden = true; }, 120);
    });
    typeInput.addEventListener("input", () => {
      updateBranchCreateDraft({ type: typeInput.value });
      updatePreview();
      renderTypeSuggestions();
      typeSuggestions.hidden = false;
    });
    typeInput.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        typeSuggestions.hidden = true;
        return;
      }
      if (event.key !== "/" && event.key !== "Enter") return;
      event.preventDefault();
      typeSuggestions.hidden = true;
      nameInput.focus();
      nameInput.select?.();
    });
    nameInput.addEventListener("input", () => {
      updateBranchCreateDraft({ name: nameInput.value });
      updatePreview();
    });
    nameInput.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      form.requestSubmit?.();
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (state.switching) return;
      const branchName = branchCreateName();
      createGitBranchWorktree(branchName).catch((error) => addEvent(error?.message || String(error), "error"));
    });

    updatePreview();
    renderTypeSuggestions();
    typeField.append(typeInput, typeSuggestions);
    fields.append(typeField, slash, nameInput, submitButton);
    form.append(header, fields, preview);
    return form;
  }

  function openBranchOption(branch, state = footerBranchPickerState) {
    if (branch.remote) {
      return createGitBranchWorktree(branch.name, {
        skipConfirm: true,
        chooseBase: false,
        remoteRef: branch.remoteRef,
        switchingLabel: footerBranchOptionLabel(branch),
        switchingKey: branch.key,
      });
    }
    const worktreePath = footerBranchWorktreePath(branch, state);
    if (worktreePath && !branch.worktreeCurrent) {
      return openGitWorktree(worktreePath, { branchName: branch.name, skipConfirm: true, switchingKey: branch.key });
    }
    return createGitBranchWorktree(branch.name, { skipConfirm: true, chooseBase: false, switchingKey: branch.key });
  }

  function renderBranchOption(branch, state = footerBranchPickerState) {
    const selected = !branch.remote && (branch.current || (!!state.current && branch.name === state.current));
    const worktreePath = footerBranchWorktreePath(branch, state);
    const busy = state.loading || !!state.switching;
    const primaryDisabled = busy || selected;
    const row = make("div", `footer-branch-option-row${selected ? " active" : ""}${branch.remote ? " remote-only" : ""}${worktreePath && !branch.worktreeCurrent ? " worktree-occupied" : ""}`);
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", selected ? "true" : "false");

    const primary = make("button", "footer-model-option footer-branch-option footer-branch-primary-action");
    primary.type = "button";
    primary.disabled = primaryDisabled;
    primary.title = selected
      ? `Current branch: ${branch.name}`
      : branch.remote
        ? `Remote-only branch ${branch.remoteRef}: create local branch ${branch.name} tracking it and open a new Git worktree thread`
        : worktreePath ? `Open existing worktree: ${worktreePath}` : `Open ${branch.name} in a new Git worktree thread`;
    primary.append(
      make("span", "footer-model-option-main", footerBranchOptionLabel(branch)),
      make("span", "footer-model-option-name", footerBranchOptionDetail(branch, state, { selected, worktreePath })),
    );
    if (!primaryDisabled) primary.addEventListener("click", () => openBranchOption(branch, state));
    row.append(primary);

    if (!selected) {
      const availability = footerBranchSwitchAvailability(branch, state, worktreePath);
      const advanced = make("button", "footer-branch-advanced-action", availability.label);
      advanced.type = "button";
      advanced.disabled = availability.disabled;
      advanced.title = availability.reason || (branch.remote
        ? `Advanced: git switch --track -c ${branch.name} ${branch.remoteRef} in this checkout`
        : `Advanced: git switch ${branch.name} in this checkout`);
      if (availability.reason) {
        advanced.dataset.disabledReason = availability.reason;
        advanced.setAttribute("aria-label", `${availability.label}. ${availability.reason}`);
      } else {
        advanced.addEventListener("click", () => (branch.remote
          ? applyGitBranch(branch.name, { remoteRef: branch.remoteRef, switchingLabel: footerBranchOptionLabel(branch), switchingKey: branch.key })
          : applyGitBranch(branch.name, { switchingKey: branch.key })));
      }
      row.append(advanced);
    }
    return row;
  }

  async function removeGitWorktree(worktree, tabContext = getContext()) {
    const tabId = tabContext?.tabId || getActiveTabId();
    if (!(await appConfirmText([
      `Remove worktree ${worktree.path}?`,
      "",
      `Branch: ${worktree.branch || "detached"}`,
      "Command: git worktree remove",
      "This deletes the checkout directory. Dirty worktrees and worktrees with open threads are refused.",
    ].join("\n"), { affected: worktree.path, confirmLabel: "Remove worktree" }))) return;
    footerBranchPickerState = { ...footerBranchPickerState, loading: true, error: "" };
    renderFooter();
    try {
      const response = await api("/api/git-worktrees", { method: "DELETE", body: { path: worktree.path, confirmed: true }, tabId });
      if (!response.ok) throw new Error(response.error || "Failed to remove the worktree");
      addEvent(`Removed worktree ${worktree.path}.`, "success");
    } catch (error) {
      addEvent(error?.message || String(error), "error");
    }
    if (isCurrent(tabContext)) await loadBranchPicker(tabContext).catch(() => {});
  }

  async function pruneGitWorktrees(tabContext = getContext()) {
    const tabId = tabContext?.tabId || getActiveTabId();
    try {
      const preview = await api("/api/git-worktrees/prune", { tabId });
      const previewData = preview?.data || {};
      const prunable = previewData.prunable || [];
      const output = String(previewData.output || "").trim();
      if (!prunable.length && !output) {
        addEvent("No stale worktree records to prune.", "info");
        return;
      }
      const lines = prunable.map((item) => `${item.path}${item.reason ? ` (${item.reason})` : ""}`).join("\n");
      if (!(await appConfirmText(`Prune stale worktree records?\n\nDry run:\n${output || lines || "(no output)"}\n\nThis removes administrative records for worktree directories that no longer exist.`, { affected: "Stale Git worktree administration records", confirmLabel: "Prune records" }))) return;
      const response = await api("/api/git-worktrees/prune", { method: "POST", body: { confirmed: true }, tabId });
      if (!response.ok) throw new Error(response.error || "Failed to prune worktrees");
      addEvent("Pruned stale worktree records.", "success");
    } catch (error) {
      addEvent(error?.message || String(error), "error");
    }
    if (isCurrent(tabContext)) await loadBranchPicker(tabContext).catch(() => {});
  }

  function renderWorktreeList(state = footerBranchPickerState) {
    const allWorktrees = (state.worktrees || []).filter((item) => item.path);
    const worktrees = allWorktrees.filter((item) => !item.prunable);
    const prunableCount = allWorktrees.length - worktrees.length;
    if (worktrees.length <= 1 && prunableCount === 0) return null;
    const busy = state.loading || !!state.switching;
    const section = make("div", "footer-branch-worktree-section");
    section.append(make("div", "footer-branch-section-title", `Open worktrees (${worktrees.length})`));
    for (const worktree of worktrees.slice(0, 8)) {
      const selected = worktree.current || worktree.path === state.currentWorktreePath;
      const row = make("div", "footer-branch-option-row");
      const button = make("button", `footer-model-option footer-worktree-option${selected ? " active" : ""}`);
      button.type = "button";
      button.disabled = selected || busy;
      button.title = selected ? `Current worktree: ${worktree.path}` : `Open worktree: ${worktree.path}`;
      const health = [
        worktree.detached ? "detached" : "",
        worktree.locked ? `locked${worktree.lockedReason ? `: ${worktree.lockedReason}` : ""}` : "",
      ].filter(Boolean).join(" · ");
      button.append(
        make("span", "footer-model-option-main", worktree.branch || "detached"),
        make("span", "footer-model-option-name", `${selected ? "current" : "open"}${health ? ` · ${health}` : ""} · ${normalizeDisplayPath(worktree.path)}`),
      );
      if (!button.disabled) button.addEventListener("click", () => openGitWorktree(worktree.path, { branchName: worktree.branch || "", skipConfirm: true }));
      row.append(button);
      if (!selected && !worktree.isMainWorktree) {
        const remove = make("button", "footer-branch-advanced-action footer-worktree-remove", "Remove");
        remove.type = "button";
        remove.disabled = busy || worktree.locked;
        remove.title = worktree.locked ? `Worktree is locked${worktree.lockedReason ? `: ${worktree.lockedReason}` : ""}` : `git worktree remove ${worktree.path}`;
        remove.addEventListener("click", () => removeGitWorktree(worktree));
        row.append(remove);
      }
      section.append(row);
    }
    if (prunableCount > 0) {
      const prune = make("button", "footer-branch-advanced-action footer-worktree-prune", `Prune ${prunableCount} stale worktree record${prunableCount === 1 ? "" : "s"}…`);
      prune.type = "button";
      prune.disabled = busy;
      prune.title = "git worktree prune (with dry-run preview)";
      prune.addEventListener("click", () => pruneGitWorktrees());
      section.append(prune);
    }
    return section;
  }

  function renderBranchPicker() {
    const picker = make("div", "footer-model-picker footer-branch-picker");
    picker.setAttribute("role", "listbox");
    picker.setAttribute("aria-label", "Git branches and worktrees");
    const state = footerBranchPickerState;
    const current = state.current || "detached";
    picker.append(make("div", "footer-model-picker-title", "Git branches & worktrees"));
    picker.append(make("div", "footer-model-picker-source", `${state.loading ? "Refreshing" : "Current"}: ${state.switching || current}${state.currentWorktreePath ? ` · ${normalizeDisplayPath(state.currentWorktreePath)}` : state.root ? ` · ${state.root}` : ""}`));

    if (state.error) {
      const error = make("div", "footer-model-picker-empty error");
      error.append(make("strong", undefined, "Cannot load branches."), make("span", undefined, ` ${state.error}`));
      picker.append(error);
      return picker;
    }
    if (state.loading && state.branches.length === 0) {
      picker.append(make("div", "footer-model-picker-empty muted", "Loading local and fetched remote branches and worktrees… Worktree creation is available once branch data loads."), renderBranchCreateForm(state));
      return picker;
    }

    const hasOtherBranches = state.branches.some((branch) => branch.remote || (!branch.current && branch.name !== state.current));
    if (!state.loading && !hasOtherBranches) {
      const empty = make("div", "footer-model-picker-empty muted");
      empty.append(make("strong", undefined, "No other local or fetched remote branches available."), make("span", undefined, " Fetch to list remote branches, or create a branch worktree from origin/main or the current workspace HEAD to continue."));
      picker.append(empty);
    }

    picker.append(renderBranchCreateForm(state));
    const worktreeSection = renderWorktreeList(state);
    if (worktreeSection) picker.append(worktreeSection);
    picker.append(make("div", "footer-branch-section-title", "Branches"));

    for (const branch of state.branches) picker.append(renderBranchOption(branch, state));
    return picker;
  }

  // --- Footer rendering, chips, changed-files popover, and in-place updates ---

  function footerMetric(icon, label, value, tone = "", options = {}) {
    const isAction = typeof options.onClick === "function";
    const node = make(isAction ? "button" : "span", ["footer-metric", tone, isAction ? "footer-metric-action" : ""].filter(Boolean).join(" "));
    if (isAction) {
      node.type = "button";
      node.addEventListener("click", (event) => runFooterControlAction(options.onClick, event));
      if (options.ariaPressed !== undefined) node.setAttribute("aria-pressed", options.ariaPressed ? "true" : "false");
      if (options.ariaBusy) node.setAttribute("aria-busy", "true");
    }
    const badge = options.piLogo ? make("img", "footer-metric-icon") : make("span", "footer-metric-icon", icon);
    if (options.piLogo) {
      badge.src = "/favicon.svg";
      badge.alt = "";
    }
    node.append(badge, make("span", "footer-metric-label", label), make("span", "footer-metric-value", value));
    return applyFooterTooltip(node, options.title || `${label}: ${value}`, { align: options.tooltipAlign, targetKey: options.targetKey });
  }

  function footerMeta(label, value, className = "", options = {}) {
    const isAction = typeof options.onClick === "function";
    const node = make(isAction ? "button" : "span", ["footer-meta", className, isAction ? "footer-meta-action" : ""].filter(Boolean).join(" "));
    if (isAction) {
      node.type = "button";
      node.addEventListener("click", (event) => runFooterControlAction(options.onClick, event));
      if (options.ariaPressed !== undefined) node.setAttribute("aria-pressed", options.ariaPressed ? "true" : "false");
      if (options.ariaBusy) node.setAttribute("aria-busy", "true");
      if (options.disabled) {
        node.disabled = true;
        node.setAttribute("aria-disabled", "true");
      }
    }
    const valueNode = make("span", "footer-meta-value");
    if (options.middleTruncate) setMiddleTruncatedText(valueNode, value, FOOTER_MIDDLE_TRUNCATION_END_CHARS, make);
    else valueNode.textContent = String(value ?? "");
    node.append(make("span", "footer-meta-label", label), valueNode);
    return applyFooterTooltip(node, options.title || `${label}: ${value}`, { align: options.tooltipAlign });
  }

  function footerTuiItem(value, className = "", options = {}) {
    const text = cleanText(value);
    const isAction = typeof options.onClick === "function";
    const node = make(isAction ? "button" : "span", `footer-tui-item ${className}${isAction ? " footer-tui-action" : ""}`.trim());
    if (options.middleTruncate) setMiddleTruncatedText(node, text, FOOTER_MIDDLE_TRUNCATION_END_CHARS, make);
    else node.textContent = text;
    if (isAction) {
      node.type = "button";
      node.addEventListener("click", options.onClick);
    }
    if (options.title) node.title = options.title;
    return node;
  }

  function renderTuiLine({ cwd, cwdTitle, message = "", stats = [], model = "" } = {}) {
    const tab = getActiveTab();
    const workspace = normalizeGitWorkspaceInfo(tab?.gitWorkspace);
    const worktreeLabel = gitWorkspaceBadgeLabel(workspace);
    const line = make("div", "footer-line footer-line-tui");
    line.append(footerTuiItem(cwd || "loading…", "footer-tui-cwd", tab ? {
      onClick: changeActiveTabCwd,
      title: cwdTitle || `Change cwd for ${threadDisplayTitle(tab.title)}: ${cwd}`,
      middleTruncate: true,
    } : { title: cwdTitle, middleTruncate: true }));
    if (worktreeLabel) line.append(footerTuiItem(worktreeLabel, "footer-tui-worktree", { title: workspace?.worktreePath || worktreeLabel }));
    if (message) line.append(footerTuiItem(message, "footer-tui-status"));
    for (const stat of stats.filter(Boolean)) line.append(footerTuiItem(stat, "footer-tui-stat"));
    if (model) {
      line.append(make("span", "footer-tui-spacer"));
      const modelButton = footerTuiItem(model, "footer-tui-model", {
        onClick: () => setFooterModelPickerOpen(!getFooterModelPickerOpen()),
        title: `Change scoped model for this thread: ${model}`,
      });
      modelButton.setAttribute("aria-haspopup", "listbox");
      modelButton.setAttribute("aria-expanded", String(getFooterModelPickerOpen()));
      line.append(modelButton);
      const currentState = getCurrentState();
      const level = currentState?.pendingThinkingLevel || currentState?.thinkingLevel || "off";
      const effort = footerTuiItem(`Effort: ${level}`, "footer-thinking footer-meta-action", {
        onClick: () => setFooterThinkingPickerOpen(!getFooterThinkingPickerOpen()),
        title: "Change thinking effort for this thread",
      });
      effort.setAttribute("aria-haspopup", "listbox");
      effort.setAttribute("aria-expanded", String(getFooterThinkingPickerOpen()));
      line.append(effort);
    }
    return line;
  }

  function insertChangedFilePathReference(path) {
    const input = elements.promptInput;
    if (!input) return;
    const reference = formatPathReference(path);
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    const before = input.value.slice(0, start);
    const after = input.value.slice(end);
    const prefix = before && !/\s$/.test(before) ? " " : "";
    const suffix = after && !/^\s/.test(after) ? " " : "";
    input.value = `${before}${prefix}${reference}${suffix}${after}`;
    const cursor = before.length + prefix.length + reference.length + suffix.length;
    input.setSelectionRange?.(cursor, cursor);
    input.focus?.();
    resizePromptInput();
    addEvent(`Added ${reference} to the prompt`, "info");
  }

  function renderChangedFileButton(file) {
    const button = make("button", `footer-changed-file ${file.kind}`.trim());
    button.type = "button";
    button.title = `Add ${file.path} as an @ reference`;
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      insertChangedFilePathReference(file.path);
    });
    button.append(
      make("span", "footer-changed-file-status", file.status || ""),
      make("span", "footer-changed-file-path", changedFileDisplayPath(file)),
    );
    return button;
  }

  function renderChangedFilesGroup(kind, files) {
    if (!files.length) return null;
    const group = make("span", "footer-changed-files-group");
    group.append(make("span", "footer-changed-files-heading", `${FOOTER_CHANGED_FILE_KIND_LABELS[kind] || kind} (${files.length})`));
    const list = make("span", "footer-changed-files-list");
    list.append(...files.map(renderChangedFileButton));
    group.append(list);
    return group;
  }

  function applyChangedFilesDropdown(node, chip, payload) {
    if (!gitFooterPayloadVisible(payload, "webui-changed-files-popover") || chip?.key !== "changes" || !Array.isArray(chip.files) || chip.files.length === 0) return node;
    node.classList.add("footer-changes-with-files");
    node.tabIndex = 0;
    node.removeAttribute("data-tooltip");
    node.setAttribute("aria-label", `changes: ${chip.value}. Hover or focus to choose changed files. Click a file to add it as an @ reference.`);

    const popover = make("span", "footer-changed-files-popover");
    popover.append(make("span", "footer-changed-files-title", chip.filesTruncated ? `Changed files (showing ${chip.files.length} of ${chip.filesTotal})` : "Changed files"));
    for (const kind of FOOTER_CHANGED_FILE_KIND_ORDER) {
      const group = renderChangedFilesGroup(kind, chip.files.filter((file) => file.kind === kind));
      if (group) popover.append(group);
    }
    if (chip.filesTruncated) {
      popover.append(make("span", "footer-changed-files-truncated", `${chip.filesTotal - chip.files.length} more files not shown; open the Git Changes dialog for the full list.`));
    }
    node.append(popover);
    return node;
  }

  function renderPayloadMetric(chip, payload) {
    const options = { tooltipAlign: gitFooterTooltipAlign(chip), targetKey: `git-footer:metric:${chip.key}`, piLogo: chip.key === "pi" };
    const piAction = gitFooterPayloadVisible(payload, "webui-pi-calibration") ? applyPiCalibrationOptions(chip, options) : "";
    const contextAction = gitFooterPayloadVisible(payload, "webui-context-auto-compaction") ? applyContextToggleOptions(chip, options) : "";
    const action = piAction || contextAction;
    options.title = gitFooterPayloadTooltip(chip, { action });
    const node = footerMetric(chip.icon || "•", chip.label, chip.value, chip.tone ? `tone-${chip.tone}` : "", options);
    if (["model", "thinking"].includes(chip.key) && options.onClick) {
      node.setAttribute("aria-haspopup", "listbox");
      node.setAttribute("aria-expanded", String(chip.key === "model" ? getFooterModelPickerOpen() : getFooterThinkingPickerOpen()));
    }
    if (chip.contextUsage) applyFooterContextUsage(node, chip.contextUsage, contextUsageActiveColor);
    if (chip.usageWindows) applyFooterUsageWindows(node, chip.usageWindows, contextUsageActiveColor);
    return bindContextMenu(node, chip);
  }

  function renderPayloadMeta(chip, tab, payload) {
    const options = { targetKey: `git-footer:meta:${chip.key}` };
    const visible = (key) => gitFooterPayloadVisible(payload, key);
    let action = "";
    if (chip.key === "cwd" && visible("webui-cwd-picker")) {
      if (tab) {
        options.onClick = changeActiveTabCwd;
        action = `Click to change the working directory for ${threadDisplayTitle(tab.title)}.`;
      } else {
        options.onClick = () => chooseClientDraftWorkspace();
        action = "Click to choose or change the workspace folder for this draft.";
      }
    } else if (chip.key === "git" && cleanFooterPayloadText(chip.value, "").toLowerCase() === "no repo" && visible("webui-git-init")) {
      if (tab) {
        options.onClick = () => startGitInitWorkflow(tab.id);
        action = "No Git repository detected. Click to initialize a repo, create README.md, add origin, and push main.";
      } else {
        options.onClick = () => startDraftGitInitWorkflow();
        action = "No Git repository detected. Click to start this thread and initialize a repo, create README.md, add origin, and push main.";
      }
    } else if (chip.key === "git" && visible("webui-branch-picker")) {
      options.onClick = () => setBranchPickerOpen(!footerBranchPickerOpen);
      action = "Click to open, create, or switch branches. Worktree actions are the safe default for parallel work.";
    } else if (chip.key === "worktree" && visible("webui-branch-picker")) {
      options.onClick = () => setBranchPickerOpen(!footerBranchPickerOpen);
      action = "Click to manage branch worktrees for this repository.";
    } else if (chip.key === "sync" && visible("webui-sync-push")) {
      const tabId = tab?.id || getActiveTabId();
      const syncAction = gitFooterSyncAction(chip);
      const inFlight = tabId ? gitFooterSyncInFlightByTab.has(tabId) : false;
      if (syncAction === "pull") {
        options.onClick = () => pullSync(tabId);
        action = inFlight ? "Pulling from origin." : "Click to pull from origin with fast-forward only.";
      } else if (syncAction === "pull-push") {
        options.onClick = () => pullThenPushSync(tabId, chip.value);
        action = inFlight ? "Pulling from origin before pushing local commits." : "Click to pull from origin with fast-forward only, then push if the pull succeeds.";
      } else if (syncAction === "push") {
        options.onClick = () => pushSync(tabId, chip.value);
        action = inFlight ? "Pushing local commits to the configured remote." : "Click to push local commits to the configured remote.";
      }
      options.ariaBusy = inFlight;
      options.disabled = inFlight;
    } else if (chip.key === "changes" && visible("webui-changes-modal")) {
      options.onClick = () => openGitChangesDialog(tab?.id || getActiveTabId());
      action = "Click to view the current git diff.";
    } else if (chip.key === "git-state" && visible("webui-changes-modal")) {
      options.onClick = () => openGitChangesDialog(tab?.id || getActiveTabId());
      action = "Click to open the conflicts and operation panel with continue/abort actions.";
    } else if (chip.key === "git-extra" && visible("webui-git-tools-modal")) {
      const toolsSection = gitToolsSectionForExtraChip(chip.value);
      options.onClick = () => openGitToolsFromFooter(toolsSection);
      action = `Click to open git tools (${toolsSection} first): stash, worktrees, undo, submodules, tags, signing.`;
    } else if (chip.key === "model" && visible("webui-model-picker")) {
      options.onClick = () => setFooterModelPickerOpen(!getFooterModelPickerOpen());
      action = "Click to choose another model.";
    } else if (chip.key === "thinking" && visible("webui-thinking-picker")) {
      options.onClick = () => setFooterThinkingPickerOpen(!getFooterThinkingPickerOpen());
      action = "Click to change thinking effort.";
    }
    action = (visible("webui-context-auto-compaction") ? applyContextToggleOptions(chip, options) : "") || action;
    options.title = gitFooterPayloadTooltip(chip, { action });
    options.tooltipAlign = gitFooterTooltipAlign(chip);
    options.middleTruncate = chip.key === "cwd";
    const node = footerMeta(chip.label, chip.value, footerMetaClassForPayload(chip), options);
    applyChangedFilesDropdown(node, chip, payload);
    if (["git", "worktree"].includes(chip.key) && options.onClick && cleanFooterPayloadText(chip.value, "").toLowerCase() !== "no repo") {
      node.setAttribute("aria-haspopup", "listbox");
      node.setAttribute("aria-expanded", footerBranchPickerOpen ? "true" : "false");
    }
    if (chip.contextUsage) applyFooterContextUsage(node, chip.contextUsage, contextUsageActiveColor);
    if (chip.usageWindows) applyFooterUsageWindows(node, chip.usageWindows, contextUsageActiveColor);
    return bindContextMenu(node, chip);
  }

  function branchPickerRenderKey() {
    return footerBranchPickerRenderKeyForState(footerBranchPickerOpen, footerBranchPickerState);
  }

  function pickerStateKey(payload) {
    const tabContext = getContext();
    const refreshInFlight = tabContext?.tabId ? gitFooterPayloadRefreshInFlightByTab.has(tabContext.tabId) : false;
    const syncInFlight = tabContext?.tabId ? gitFooterSyncInFlightByTab.has(tabContext.tabId) : false;
    const piCalibrationInFlight = tabContext?.tabId ? gitFooterPiCalibrationInFlightByTab.has(tabContext.tabId) : false;
    const refreshAvailable = hasLoadedRpcCommand("git-footer-refresh");
    return `${getFooterModelPickerOpen() ? 1 : 0}|${footerModelPickerRenderKey()}|${getFooterThinkingPickerOpen() ? 1 : 0}|${footerBranchPickerOpen ? 1 : 0}|${branchPickerRenderKey()}|${getMobileFooterExpanded() ? 1 : 0}|${refreshInFlight ? 1 : 0}|${syncInFlight ? 1 : 0}|${piCalibrationInFlight ? 1 : 0}|${refreshAvailable ? 1 : 0}|${gitFooterPayloadVisibilityKey(payload)}`;
  }

  function updateChipNodeValue(node, chip, valueSelector) {
    if (!node) return;
    const valueNode = node.querySelector(valueSelector);
    const nextValue = String(chip.value ?? "");
    const middleTruncate = chip.key === "cwd";
    const middleTruncateActive = middleTruncate && !!splitMiddleTruncationText(nextValue).end;
    if (valueNode && (valueNode.textContent !== nextValue || valueNode.classList.contains("middle-truncate-value") !== middleTruncateActive)) {
      if (middleTruncate) setMiddleTruncatedText(valueNode, nextValue, FOOTER_MIDDLE_TRUNCATION_END_CHARS, make);
      else {
        valueNode.classList.remove("middle-truncate-value");
        valueNode.textContent = nextValue;
      }
    }
    const previousTooltip = node.getAttribute("data-tooltip");
    if (previousTooltip) {
      const nextTooltip = chip.key === "usage"
        ? gitFooterPayloadTooltip(chip)
        : previousTooltip.replace(/Current: [^\n]*/u, `Current: ${cleanFooterPayloadText(chip.value, "—")}`);
      if (nextTooltip !== previousTooltip) {
        node.setAttribute("data-tooltip", nextTooltip);
        node.setAttribute("aria-label", nextTooltip.replace(/\s+/g, " "));
        const tooltipNode = getFooterTooltipNode();
        if (getFooterTooltipTarget() === node && tooltipNode && !tooltipNode.hidden) {
          tooltipNode.textContent = nextTooltip;
          positionFooterTooltip(node);
        }
      }
    }
    if (chip.contextUsage) applyFooterContextUsage(node, chip.contextUsage, contextUsageActiveColor);
    if (chip.usageWindows) applyFooterUsageWindows(node, chip.usageWindows, contextUsageActiveColor);
  }

  function invalidateRenderCache() {
    gitFooterRenderCache = null;
  }

  function triggerRefreshFromButton() {
    const tabContext = getContext();
    if (!tabContext?.tabId) {
      refreshDraftContext({ force: true }).catch(() => {});
      return;
    }
    if (gitFooterPayloadRefreshInFlightByTab.has(tabContext.tabId)) return;
    if (!resolveAvailableCommandName("git-footer-refresh", { rpcOnly: true })) {
      addEvent(optionalFeatureUnavailableMessage("gitFooterStatus"), "warn");
      return;
    }
    requestPayload(tabContext, { force: true, silent: false, allowDuringRun: true });
  }

  function renderRefreshButton() {
    const tabContext = getContext();
    const inFlight = tabContext?.tabId ? gitFooterPayloadRefreshInFlightByTab.has(tabContext.tabId) : false;
    const commandAvailable = !tabContext?.tabId || !!resolveAvailableCommandName("git-footer-refresh", { rpcOnly: true });
    const button = make("button", "git-footer-refresh-button");
    button.type = "button";
    button.title = inFlight
      ? "Refreshing git footer status…"
      : !tabContext?.tabId
        ? "Refresh draft workspace, Git status, models, and commands"
        : commandAvailable
          ? "Refresh git footer status (/git-footer-refresh)"
          : optionalFeatureUnavailableMessage("gitFooterStatus");
    button.setAttribute("aria-label", inFlight ? "Refreshing git footer status" : "Refresh git footer status");
    if (!commandAvailable) button.setAttribute("aria-disabled", "true");
    if (inFlight) button.setAttribute("aria-busy", "true");
    button.disabled = inFlight;
    button.append(make("span", "git-footer-refresh-icon", "↻"));
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      triggerRefreshFromButton();
    });
    return button;
  }

  function renderPayload(payload) {
    const statusBar = elements.statusBar;
    if (!statusBar) return;
    const tab = getActiveTab();
    const pickerVisible = key => isOverviewPicker() || gitFooterPayloadVisible(payload, key);
    if (!gitFooterPayloadVisible(payload, "webui-details-button")) setMobileFooterExpandedRaw(false);
    if (!pickerVisible("webui-model-picker")) setFooterModelPickerOpenRaw(false);
    if (!pickerVisible("webui-thinking-picker")) setFooterThinkingPickerOpenRaw(false);
    if (!pickerVisible("webui-branch-picker")) footerBranchPickerOpen = false;
    const pickerKey = pickerStateKey(payload);
    const mainKeys = payload.main.map(gitFooterChipShapeKey);
    const metaKeys = payload.meta.map(gitFooterChipShapeKey);

    // Fast path: only live metric values changed. Update text in place instead of
    // rebuilding the footer so buttons do not flicker and an open dropdown is not
    // destroyed/recreated/repositioned during streaming.
    const cache = gitFooterRenderCache;
    if (
      cache &&
      statusBar.classList.contains("statusbar-git-footer") &&
      cache.pickerKey === pickerKey &&
      cache.mainKeys.length === mainKeys.length &&
      cache.metaKeys.length === metaKeys.length &&
      cache.mainKeys.every((key, index) => key === mainKeys[index]) &&
      cache.metaKeys.every((key, index) => key === metaKeys[index]) &&
      cache.mainNodes.every((node) => node.isConnected) &&
      cache.metaNodes.every((node) => node.isConnected)
    ) {
      payload.main.forEach((chip, index) => updateChipNodeValue(cache.mainNodes[index], chip, ".footer-metric-value"));
      payload.meta.forEach((chip, index) => updateChipNodeValue(cache.metaNodes[index], chip, ".footer-meta-value"));
      if (isFooterPickerOpen()) updateFooterModelPickerPosition();
      return;
    }

    closeContextMenu({ returnFocus: false });
    statusBar.replaceChildren();
    statusBar.classList.remove("statusbar-tui-footer");
    statusBar.classList.add("statusbar-git-footer");
    document?.body?.classList?.toggle("footer-model-picker-open", isFooterPickerOpen());

    const mainNodes = payload.main.map((chip) => renderPayloadMetric(chip, payload));
    const row1 = make("div", "footer-line footer-line-main");
    row1.append(...mainNodes);

    const metaNodes = payload.meta.map((chip) => renderPayloadMeta(chip, tab, payload));
    const row2 = make("div", "footer-line footer-line-meta");
    const row2Children = [...metaNodes];
    if (gitFooterPayloadVisible(payload, "webui-details-button")) {
      const expanded = getMobileFooterExpanded();
      const footerToggle = make("button", "footer-details-toggle", expanded ? "−" : "Details");
      footerToggle.type = "button";
      footerToggle.setAttribute("aria-label", expanded ? "Minimize Git footer details" : "Show Git footer details");
      footerToggle.setAttribute("title", expanded ? "Minimize Git footer details" : "Show Git footer details");
      footerToggle.setAttribute("aria-expanded", expanded ? "true" : "false");
      footerToggle.addEventListener("click", () => setMobileFooterExpanded(!getMobileFooterExpanded(), { restoreFocus: true }));
      row2Children.push(footerToggle);
    }
    row2.append(...row2Children);

    const statusChildren = [row1, row2];
    if (gitFooterPayloadVisible(payload, "webui-refresh-button")) statusChildren.push(renderRefreshButton());
    statusBar.append(...statusChildren);
    if (getFooterModelPickerOpen() && pickerVisible("webui-model-picker")) statusBar.append(renderFooterModelPicker());
    if (getFooterThinkingPickerOpen() && pickerVisible("webui-thinking-picker")) statusBar.append(renderFooterThinkingPicker());
    if (footerBranchPickerOpen && pickerVisible("webui-branch-picker")) statusBar.append(renderBranchPicker());
    gitFooterRenderCache = { pickerKey, mainKeys, metaKeys, mainNodes, metaNodes };
    setMobileFooterExpanded(getMobileFooterExpanded());
    updateFooterModelPickerPosition();
  }

  function renderMinimal() {
    const statusBar = elements.statusBar;
    if (!statusBar) return;
    invalidateRenderCache();
    const tab = getActiveTab();
    const draftCwd = tab ? "" : getActiveDraftCwd();
    const workspace = getLatestWorkspace();
    const workspaceLabel = workspace?.displayCwd || (tab?.cwd ? normalizeDisplayPath(tab.cwd) : draftCwd ? normalizeDisplayPath(draftCwd) : "No Project");
    const modelLine = footerModelLine();
    const footerMessage = tab ? fallbackMessage() : "Ready for your first message";

    statusBar.replaceChildren();
    statusBar.classList.remove("statusbar-git-footer");
    statusBar.classList.add("statusbar-tui-footer");
    document?.body?.classList?.toggle("footer-model-picker-open", isFooterPickerOpen());
    statusBar.append(renderTuiLine({
      cwd: workspaceLabel,
      cwdTitle: tab ? `Change cwd for ${threadDisplayTitle(tab.title)}: ${workspaceLabel}` : undefined,
      message: footerMessage,
      stats: fallbackFooterStats(),
      model: modelLine,
    }));
    if (getFooterModelPickerOpen()) statusBar.append(renderFooterModelPicker());
    if (getFooterThinkingPickerOpen()) statusBar.append(renderFooterThinkingPicker());
    if (footerBranchPickerOpen) statusBar.append(renderBranchPicker());
    setMobileFooterExpanded(false);
    updateFooterModelPickerPosition();
  }

  return {
    // Tab-scoped state accessors (primarily for diagnostics and tests)
    state: {
      payloadRefreshInFlightByTab: gitFooterPayloadRefreshInFlightByTab,
      payloadStateByTab: gitFooterPayloadStateByTab,
      payloadSettlementTimersByTab: gitFooterPayloadSettlementTimersByTab,
      payloadRequestSerialByTab: gitFooterPayloadRequestSerialByTab,
      syncInFlightByTab: gitFooterSyncInFlightByTab,
      piCalibrationInFlightByTab: gitFooterPiCalibrationInFlightByTab,
      piCalibrationRefreshTimersByTab,
    },
    get contextMenuState() { return gitFooterContextMenuState; },
    get visibilityTarget() { return gitFooterVisibilityTarget; },
    get visibilityApplyInFlight() { return gitFooterVisibilityApplyInFlight; },
    get visibilityDirty() { return gitFooterVisibilityDirty; },
    get pullErrorContext() { return gitPullErrorContext; },
    get branchPickerOpen() { return footerBranchPickerOpen; },
    get branchPickerState() { return footerBranchPickerState; },
    get branchCreateDraft() { return footerBranchCreateDraft; },

    // Payload lifecycle & caching
    clearPayloadState,
    settlePayload,
    waitForPayloadSettlement,
    requestPayload,
    handleStatusUpdate,
    handleFeatureToggle,
    currentCacheCwd,
    readCachedPayloadRaw,
    cachePayload,
    clearPayloadCache,
    buildDraftPayload,
    refreshDraftGitFooter,
    parsePayload,
    currentPayloadVisible,
    payloadWithLiveModel,
    applyOptimisticBranch,
    fallbackMessage,

    // Pi calibration
    schedulePiCalibrationRefresh,
    runPiCalibration,
    applyPiCalibrationOptions,
    applyContextToggleOptions,

    // Visibility dialog
    visibilityCommandName,
    visibilityCommandAvailable,
    currentVisibilityState,
    setVisibilityStatus,
    setVisibilityBusy,
    renderVisibilityToggle,
    renderVisibilityDialog,
    readVisibilitySelection,
    isCurrentVisibilityTarget,
    runVisibilityCommand,
    applyVisibilityDialog,
    resetVisibilityDialog,
    setVisibilitySelection,
    openVisibilityDialog,
    closeVisibilityDialog,
    handleVisibilityDialogClose,
    syncVisibilityDialogOnTabChange,

    // Context menu
    closeContextMenu,
    syncAdvancedMenuItem,
    showContextMenu,
    bindContextMenu,
    disableContextChip,
    handleContextMenuKeydown,
    handleContextMenuClick,
    handleDocumentPointerDown,

    // Git sync pull/push & pull-error dialog
    currentBranch,
    setPullErrorBusy,
    closePullErrorDialog,
    openPullErrorDialog,
    copyPullErrorOutput,
    reviewPullDivergence,
    integratePullDivergence,
    pullSync,
    pullThenPushSync,
    pushSync,

    // Branch & worktree picker
    closeBranchPickerSilently,
    loadBranchPicker,
    setBranchPickerOpen,
    openBranchWorktreePicker,
    branchActiveAgentTabs,
    branchAgentWarningLines,
    branchDirtySummaryLines,
    confirmGitBranchAction,
    confirmGitWorktreeAction,
    branchCreateType,
    branchCreateName,
    branchCreatePreviewName,
    updateBranchCreateDraft,
    branchCreateWorktreePathPreview,
    worktreeCreateCommandDisplay,
    branchCreateTooltip,
    createGitBranch,
    openWorktreeResponseTab,
    confirmSwitchToCreatedGitWorktree,
    createGitBranchWorktree,
    openGitWorktree,
    applyGitBranch,
    renderBranchCreateForm,
    openBranchOption,
    renderBranchOption,
    removeGitWorktree,
    pruneGitWorktrees,
    renderWorktreeList,
    renderBranchPicker,
    branchPickerRenderKey,

    // Rendering & fast-path updates
    footerMetric,
    footerMeta,
    footerTuiItem,
    renderTuiLine,
    insertChangedFilePathReference,
    renderChangedFileButton,
    renderChangedFilesGroup,
    applyChangedFilesDropdown,
    renderPayloadMetric,
    renderPayloadMeta,
    pickerStateKey,
    updateChipNodeValue,
    invalidateRenderCache,
    triggerRefreshFromButton,
    renderRefreshButton,
    renderPayload,
    renderMinimal,
  };
}
