import { groupModelCatalog } from "./model-catalog-order.mjs";

const SCOPE_STATES = new Set(["unconfigured", "matched", "unmatched"]);
const EFFORT_SUFFIXES = new Set(["off", "minimal", "low", "medium", "high", "xhigh"]);
const WILDCARD_PATTERN = /[*?[\]]/;

/** Stable `provider/id` key for a catalog model, or "" when either part is missing. */
export function scopedModelKey(model) {
  return model?.provider && model?.id ? `${model.provider}/${model.id}` : "";
}

function patternList(value) {
  if (!Array.isArray(value)) return null;
  return value.map((entry) => String(entry ?? "").trim()).filter(Boolean);
}

/**
 * Normalizes a `/api/scoped-models` response. Older servers sent only
 * `{models, patterns, source}`; they get a derived scope state and are treated
 * as read-only because they carry no revision to guard a save.
 */
export function normalizeScopedModelsResponse(data) {
  const source = data && typeof data === "object" ? data : {};
  const models = Array.isArray(source.models) ? source.models.filter((model) => scopedModelKey(model)) : [];
  const patterns = patternList(source.patterns) || [];
  const derivedState = patterns.length ? (models.length ? "matched" : "unmatched") : (models.length ? "matched" : "unconfigured");
  const revision = typeof source.revision === "string" ? source.revision : "";
  return {
    models,
    patterns,
    source: typeof source.source === "string" && source.source ? source.source : "none",
    scopeState: SCOPE_STATES.has(source.scopeState) ? source.scopeState : derivedState,
    globalPatterns: patternList(source.globalPatterns),
    projectPatterns: patternList(source.projectPatterns),
    projectAvailable: source.projectAvailable === true,
    revision,
    editable: source.editable === true && Boolean(revision),
  };
}

/**
 * Chooses what the footer model picker shows.
 * Returns one of loading, error, no-models, unconfigured, unmatched, matched or empty.
 */
export function scopedPickerMode({ status = "ready", scope, catalogCount = 0 } = {}) {
  if (status === "loading" || status === "idle") return "loading";
  if (status === "error") return "error";
  const state = scope?.scopeState || "unconfigured";
  if (state === "unconfigured") return catalogCount > 0 ? "unconfigured" : "no-models";
  if (state === "unmatched") return "unmatched";
  return scope?.models?.length ? "matched" : "empty";
}

/** Human label for where the effective scope came from. */
export function scopedSourceLabel(source) {
  switch (source) {
    case "cli": return "Launch arguments (--models)";
    case "project": return "Project settings";
    case "global": return "Global settings";
    case "none": return "No scope: all models";
    default: return source ? `Settings (${source})` : "No scope: all models";
  }
}

/** Describes one saved layer, keeping `null` (absent) distinct from `[]` (explicit all). */
export function scopedLayerSummary(patterns, target) {
  if (patterns === null || patterns === undefined) return target === "project" ? "Inherits Global" : "Not set: all models";
  if (!patterns.length) return target === "project" ? "All models (overrides Global)" : "All models";
  return `${patterns.length} ${patterns.length === 1 ? "entry" : "entries"}`;
}

/** Initial save target: the effective saved layer, otherwise Project when a project exists. */
export function defaultScopedTarget(scope) {
  if (!scope?.projectAvailable) return "global";
  if (scope.source === "project") return "project";
  if (scope.source === "global") return "global";
  if (scope.source === "cli") {
    if (scope.projectPatterns !== null) return "project";
    if (scope.globalPatterns !== null) return "global";
  }
  return "project";
}

/**
 * Splits saved patterns into what the checklist can represent and what it cannot.
 * `explicit` are exact catalog keys, `unknown` look like provider/model IDs that are
 * missing from the catalog (kept unless removed), and `patterns` need pattern mode:
 * wildcards, bare model IDs and effort suffixes such as `provider/model:high`.
 */
export function classifyScopedPatterns(patterns, catalog) {
  const keys = new Set((Array.isArray(catalog) ? catalog : []).map(scopedModelKey).filter(Boolean));
  const result = { explicit: [], unknown: [], patterns: [] };
  for (const raw of Array.isArray(patterns) ? patterns : []) {
    const entry = String(raw ?? "").trim();
    if (!entry) continue;
    if (keys.has(entry)) {
      result.explicit.push(entry);
      continue;
    }
    if (WILDCARD_PATTERN.test(entry) || !entry.includes("/")) {
      result.patterns.push(entry);
      continue;
    }
    const colon = entry.lastIndexOf(":");
    if (colon > 0 && EFFORT_SUFFIXES.has(entry.slice(colon + 1).toLowerCase())) {
      result.patterns.push(entry);
      continue;
    }
    result.unknown.push(entry);
  }
  return result;
}

function layerPatterns(scope, target) {
  return target === "project" ? scope?.projectPatterns ?? null : scope?.globalPatterns ?? null;
}

/**
 * Builds editor state for one target layer. A layer that uses patterns the
 * checklist cannot express opens in pattern mode so nothing is converted silently.
 */
export function createScopedEditorDraft({ scope, catalog, target }) {
  const saved = layerPatterns(scope, target);
  const classified = classifyScopedPatterns(saved || [], catalog);
  const needsPatterns = classified.patterns.length > 0;
  const selected = [];
  for (const entry of saved || []) {
    const value = String(entry ?? "").trim();
    if (!value || selected.includes(value)) continue;
    if (classified.explicit.includes(value) || classified.unknown.includes(value)) selected.push(value);
  }
  return {
    target,
    saved,
    mode: needsPatterns ? "patterns" : "visual",
    selected,
    unknown: [...classified.unknown],
    convertedFrom: needsPatterns ? [...classified.patterns] : [],
    patternsText: (saved || []).join("\n"),
    dirty: false,
  };
}

/**
 * Switches a pattern-mode draft to the checklist. Exact catalog entries and
 * unknown IDs are kept; when the layer is the effective source, its resolved
 * models seed the selection so the visible result matches what Pi cycles today.
 */
export function convertDraftToVisual(draft, { scope, catalog }) {
  const lines = draft.patternsText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const classified = classifyScopedPatterns(lines, catalog);
  const selected = [];
  const push = (key) => { if (key && !selected.includes(key)) selected.push(key); };
  const effectiveLayer = scope?.source === draft.target;
  for (const entry of lines) {
    if (classified.explicit.includes(entry) || classified.unknown.includes(entry)) push(entry);
    else if (effectiveLayer) for (const model of scope.models || []) push(scopedModelKey(model));
  }
  return { ...draft, mode: "visual", selected, unknown: [...classified.unknown], convertedFrom: classified.patterns, dirty: true };
}

/** Moves `key` by `offset` within an ordered list; returns the same array when nothing moves. */
export function moveScopedKey(order, key, offset) {
  const from = order.indexOf(key);
  const to = from + offset;
  if (from < 0 || to < 0 || to >= order.length) return order;
  const next = [...order];
  next.splice(from, 1);
  next.splice(to, 0, key);
  return next;
}

/** Adds or removes keys, appending new ones to the end of the cycle order. */
export function toggleScopedKeys(selected, keys, on) {
  if (on) return [...selected, ...keys.filter((key) => !selected.includes(key))];
  const drop = new Set(keys);
  return selected.filter((key) => !drop.has(key));
}

/** Catalog models matching a free-text query, grouped by provider in catalog order. */
export function filterScopedCatalog(catalog, query = "") {
  const needle = String(query || "").trim().toLowerCase();
  const models = (Array.isArray(catalog) ? catalog : []).filter((model) => {
    if (!scopedModelKey(model)) return false;
    if (!needle) return true;
    return [model.provider, model.id, model.name, scopedModelKey(model)]
      .some((value) => String(value || "").toLowerCase().includes(needle));
  });
  return groupModelCatalog(models);
}

/**
 * Builds the PUT body for one editor action, or `{ error }` when the action would
 * save something the user did not ask for. `save` never turns an empty selection
 * into "all models"; that needs the explicit Use all action.
 */
export function buildScopedSaveRequest(draft, { action = "save", revision = "" } = {}) {
  const target = draft.target === "project" ? "project" : "global";
  if (action === "use-all") return { body: { target, patterns: target === "project" ? [] : null, revision } };
  if (action === "inherit") {
    if (target !== "project") return { error: "Only Project settings can inherit Global." };
    return { body: { target, patterns: null, revision } };
  }
  const patterns = draft.mode === "patterns"
    ? draft.patternsText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    : [...draft.selected];
  const unique = patterns.filter((entry, index) => patterns.indexOf(entry) === index);
  if (!unique.length) {
    return { error: target === "project"
      ? "Select at least one model, or choose Use all models or Inherit Global."
      : "Select at least one model, or choose Use all models." };
  }
  return { body: { target, patterns: unique, revision } };
}

/** True when saving the checklist would replace patterns the checklist cannot express. */
export function scopedSaveNeedsConversion(draft, action = "save") {
  return action === "save" && draft.mode === "visual" && draft.convertedFrom.length > 0;
}

function node(document, tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

/**
 * Dialog controller for the scoped-models editor. It renders into the shared
 * native command dialog supplied by `dialog`, loads data for one captured
 * target, and discards results once the dialog or target has changed.
 */
export function createScopedModelsEditor({
  document,
  dialog,
  loadEditorData,
  saveScope,
  confirm,
  captureTarget,
  isCurrentTarget,
  onSaved = () => {},
  readOnlyReason = () => "",
}) {
  let session = null;

  function owns(current) {
    return current && session === current && dialog.isOwned(current.generation) && isCurrentTarget(current.target);
  }

  function setDirty(current, dirty) {
    current.draft.dirty = dirty;
    dialog.setDirty(dirty);
  }

  async function open() {
    const target = captureTarget();
    const generation = dialog.open({
      title: "Scoped models",
      message: "Choose the models Ctrl/Cmd+P cycles through and the footer offers. Saved lists apply to new and reloaded sessions.",
      searchPlaceholder: "Search models or providers…",
    });
    const current = { generation, target, scope: null, catalog: [], draft: null, saving: false, conflict: false, keydown: null };
    session = current;
    current.keydown = (event) => {
      if (!owns(current)) {
        dialog.element.removeEventListener("keydown", current.keydown, true);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey && String(event.key).toLowerCase() === "s") {
        event.preventDefault();
        event.stopPropagation();
        void save(current, "save");
      }
    };
    dialog.element.addEventListener("keydown", current.keydown, true);
    await load(current);
  }

  async function load(current, { target } = {}) {
    dialog.setError("");
    dialog.loading("Loading models…");
    renderActions(current, { loading: true });
    try {
      const { catalog, scope } = await loadEditorData(current.target);
      if (!owns(current)) return;
      current.catalog = Array.isArray(catalog) ? catalog : [];
      current.scope = normalizeScopedModelsResponse(scope);
      current.conflict = false;
      const nextTarget = target && (target === "global" || current.scope.projectAvailable) ? target : defaultScopedTarget(current.scope);
      current.draft = createScopedEditorDraft({ scope: current.scope, catalog: current.catalog, target: nextTarget });
      setDirty(current, false);
      dialog.search.oninput = () => render(current);
      render(current);
    } catch (error) {
      if (!owns(current)) return;
      dialog.setError(`Could not load scoped models: ${error?.message || String(error)}`);
      dialog.body.replaceChildren(node(document, "div", "native-command-empty muted", "Models could not be loaded."));
      renderActions(current, { failed: true });
    }
  }

  function readOnlyText(current) {
    const reason = readOnlyReason();
    if (reason) return reason;
    if (!current.scope?.editable) return "These settings cannot be edited from this view. Update Web UI or edit settings.json directly.";
    return "";
  }

  function update(current, patch) {
    current.draft = { ...current.draft, ...patch };
    setDirty(current, true);
    render(current);
  }

  async function switchTarget(current, target) {
    if (target === current.draft.target) return;
    if (current.draft.dirty) {
      const ok = await confirm({
        title: "Discard unsaved scope changes?",
        summary: `Switching to ${target === "project" ? "Project" : "Global"} loads that layer and drops the current edits.`,
        affected: "Unsaved changes in the scoped models editor",
        confirmLabel: "Discard and switch",
      });
      if (!ok || !owns(current)) {
        render(current);
        return;
      }
    }
    current.draft = createScopedEditorDraft({ scope: current.scope, catalog: current.catalog, target });
    setDirty(current, false);
    render(current);
  }

  async function switchMode(current) {
    if (current.draft.mode === "visual") {
      update(current, { mode: "patterns", patternsText: current.draft.selected.join("\n") });
      return;
    }
    current.draft = convertDraftToVisual(current.draft, { scope: current.scope, catalog: current.catalog });
    setDirty(current, true);
    render(current);
  }

  async function save(current, action) {
    if (!owns(current) || current.saving || !current.draft || readOnlyText(current)) return;
    const request = buildScopedSaveRequest(current.draft, { action, revision: current.scope.revision });
    if (request.error) {
      dialog.setError(request.error);
      return;
    }
    if (scopedSaveNeedsConversion(current.draft, action)) {
      const ok = await confirm({
        title: "Replace patterns with explicit models?",
        summary: `The saved list uses ${current.draft.convertedFrom.join(", ")}. Saving the checklist stores exact provider/model IDs, so models a provider adds later will no longer match.`,
        affected: `${current.draft.target === "project" ? "Project" : "Global"} enabledModels`,
        confirmLabel: "Save explicit list",
      });
      if (!ok || !owns(current)) return;
    }
    current.saving = true;
    dialog.setError("");
    renderActions(current);
    try {
      const scope = normalizeScopedModelsResponse(await saveScope(current.target, request.body));
      if (!owns(current)) return;
      current.scope = scope;
      setDirty(current, false);
      onSaved(scope, current.target);
      dialog.close({ force: true });
    } catch (error) {
      if (!owns(current)) return;
      current.conflict = error?.statusCode === 409;
      dialog.setError(current.conflict
        ? "These settings changed elsewhere. Refresh to load the latest saved list; your edits are kept until then."
        : `Could not save scoped models: ${error?.message || String(error)}`);
    } finally {
      current.saving = false;
      if (owns(current)) renderActions(current);
    }
  }

  async function refresh(current) {
    if (current.draft?.dirty) {
      const ok = await confirm({
        title: "Discard unsaved scope changes?",
        summary: "Refreshing reloads the saved lists and drops the current edits.",
        affected: "Unsaved changes in the scoped models editor",
        confirmLabel: "Discard and refresh",
      });
      if (!ok || !owns(current)) return;
    }
    await load(current, { target: current.draft?.target });
  }

  function renderActions(current, { loading = false, failed = false } = {}) {
    dialog.resetActions();
    const add = (label, handler, className) => {
      const button = dialog.addAction(label, handler, className);
      button.dataset.scopedAction = className ? className.replace(/^.*scoped-models-action-/, "") : label;
      return button;
    };
    const refreshButton = add(failed ? "Retry" : "Refresh", () => void refresh(current), "scoped-models-action-refresh");
    refreshButton.disabled = loading || current.saving;
    if (loading || failed || !current.draft) return;
    const blocked = Boolean(readOnlyText(current)) || current.saving;
    const target = current.draft.target;
    const useAll = add("Use all models", () => void save(current, "use-all"), "scoped-models-action-use-all");
    useAll.disabled = blocked;
    useAll.title = target === "project"
      ? "Save an explicit empty list in Project so all models are offered even when Global has a list."
      : "Remove the Global list so all models are offered.";
    if (target === "project") {
      const inherit = add("Inherit Global", () => void save(current, "inherit"), "scoped-models-action-inherit");
      inherit.disabled = blocked || current.scope.projectPatterns === null;
      inherit.title = "Remove the Project list so the Global list applies.";
    }
    const saveButton = add(current.saving ? "Saving…" : "Save", () => void save(current, "save"), "primary scoped-models-action-save");
    saveButton.disabled = blocked;
    saveButton.title = "Save (Ctrl/Cmd+S)";
    saveButton.setAttribute("aria-keyshortcuts", "Control+S Meta+S");
  }

  function captureFocus() {
    const active = document.activeElement;
    if (!active || !dialog.body.contains(active)) return null;
    return active.dataset?.focusKey || null;
  }

  function restoreFocus(key) {
    if (!key) return;
    const target = [...dialog.body.querySelectorAll("[data-focus-key]")].find((candidate) => candidate.dataset.focusKey === key);
    target?.focus({ preventScroll: true });
  }

  function render(current) {
    if (!owns(current) || !current.draft) return;
    const focusKey = captureFocus();
    const { scope, draft, catalog } = current;
    const body = node(document, "div", "scoped-models-editor");
    body.dataset.target = draft.target;
    body.dataset.mode = draft.mode;

    const summary = node(document, "p", "scoped-models-summary");
    const activeCount = scope.scopeState === "unconfigured" ? "all models" : `${scope.models.length} ${scope.models.length === 1 ? "model" : "models"}`;
    summary.append(node(document, "strong", undefined, "Active now: "), `${scopedSourceLabel(scope.source)} · ${activeCount}`);
    body.append(summary);
    const notices = [];
    if (scope.source === "cli") notices.push(["warn", "This session was started with --models, which overrides saved lists. Saved changes apply to launches without that argument."]);
    if (scope.scopeState === "unmatched") notices.push(["warn", "None of the active patterns match an available model. Pi offers all models until the list is fixed."]);
    if (!scope.projectAvailable) notices.push(["info", "No project folder is selected, so only Global settings can be saved."]);
    const readOnly = readOnlyText(current);
    if (readOnly) notices.push(["warn", readOnly]);
    for (const [level, text] of notices) {
      const notice = node(document, "p", `scoped-models-notice scoped-models-notice-${level}`, text);
      notice.setAttribute("role", level === "warn" ? "status" : "note");
      body.append(notice);
    }

    const targets = node(document, "fieldset", "scoped-models-targets");
    targets.append(node(document, "legend", undefined, "Save to"));
    for (const [value, label] of [["global", "Global"], ["project", "Project"]]) {
      const option = node(document, "label", "scoped-models-target");
      const input = node(document, "input");
      input.type = "radio";
      input.name = "scopedModelsTarget";
      input.value = value;
      input.checked = draft.target === value;
      input.disabled = value === "project" && !scope.projectAvailable;
      input.dataset.focusKey = `target:${value}`;
      input.addEventListener("change", () => { if (input.checked) void switchTarget(current, value); });
      const layer = value === "project" ? scope.projectPatterns : scope.globalPatterns;
      option.append(input, node(document, "span", "scoped-models-target-label", label),
        node(document, "span", "scoped-models-target-state muted", value === "project" && !scope.projectAvailable ? "No project" : scopedLayerSummary(layer, value)));
      targets.append(option);
    }
    body.append(targets);

    const modeRow = node(document, "div", "scoped-models-mode-row");
    const modeButton = node(document, "button", "scoped-models-mode", draft.mode === "visual" ? "Edit as patterns" : "Use checklist");
    modeButton.type = "button";
    modeButton.dataset.focusKey = "mode";
    modeButton.disabled = Boolean(readOnly);
    modeButton.addEventListener("click", () => void switchMode(current));
    modeRow.append(modeButton);
    if (draft.mode === "visual" && draft.convertedFrom.length) {
      modeRow.append(node(document, "span", "scoped-models-notice scoped-models-notice-warn",
        `Saving replaces ${draft.convertedFrom.join(", ")} with the explicit models below. You will be asked to confirm.`));
    }
    body.append(modeRow);

    dialog.search.hidden = draft.mode === "patterns";
    if (draft.mode === "patterns") renderPatterns(current, body, readOnly);
    else renderChecklist(current, body, catalog, readOnly);

    dialog.body.replaceChildren(body);
    renderActions(current);
    restoreFocus(focusKey);
  }

  function renderPatterns(current, body, readOnly) {
    const label = node(document, "label", "scoped-models-patterns-label", "Patterns, one per line");
    const textarea = node(document, "textarea", "dialog-input scoped-models-patterns");
    textarea.rows = 8;
    textarea.spellcheck = false;
    textarea.value = current.draft.patternsText;
    textarea.disabled = Boolean(readOnly);
    textarea.dataset.focusKey = "patterns";
    textarea.id = "scopedModelsPatterns";
    label.htmlFor = textarea.id;
    textarea.addEventListener("input", () => {
      current.draft = { ...current.draft, patternsText: textarea.value };
      setDirty(current, true);
    });
    body.append(label, textarea, node(document, "p", "muted scoped-models-help",
      "Examples: anthropic/claude-*, openai/gpt-5, provider/model:high. Lines are saved as written, in this order."));
  }

  function renderChecklist(current, body, catalog, readOnly) {
    const { draft } = current;
    const byKey = new Map(catalog.map((model) => [scopedModelKey(model), model]));
    const ordered = node(document, "section", "scoped-models-order");
    ordered.setAttribute("aria-labelledby", "scopedModelsOrderTitle");
    const orderTitle = node(document, "h3", undefined, `Cycle order (${draft.selected.length})`);
    orderTitle.id = "scopedModelsOrderTitle";
    ordered.append(orderTitle);
    if (!draft.selected.length) {
      ordered.append(node(document, "p", "muted", "No models selected. Choose models below, or use Use all models."));
    } else {
      const list = node(document, "ol", "scoped-models-order-list");
      for (const [index, key] of draft.selected.entries()) {
        const model = byKey.get(key);
        const row = node(document, "li", `scoped-models-order-row${model ? "" : " unavailable"}`);
        row.dataset.scopedKey = key;
        const text = node(document, "span", "scoped-models-order-label");
        text.append(node(document, "strong", undefined, key));
        if (model?.name) text.append(node(document, "span", "muted", ` ${model.name}`));
        if (!model) text.append(node(document, "span", "scoped-models-badge", "unavailable"));
        const controls = node(document, "span", "scoped-models-order-controls");
        const move = (offset) => {
          const next = moveScopedKey(current.draft.selected, key, offset);
          if (next !== current.draft.selected) update(current, { selected: next });
        };
        for (const [label, offset, disabled] of [["Up", -1, index === 0], ["Down", 1, index === draft.selected.length - 1]]) {
          const button = node(document, "button", "scoped-models-move", label === "Up" ? "↑" : "↓");
          button.type = "button";
          button.disabled = disabled || Boolean(readOnly);
          button.setAttribute("aria-label", `Move ${key} ${label.toLowerCase()}`);
          button.dataset.focusKey = `move:${label}:${key}`;
          button.addEventListener("click", () => move(offset));
          controls.append(button);
        }
        const remove = node(document, "button", "scoped-models-remove", "Remove");
        remove.type = "button";
        remove.disabled = Boolean(readOnly);
        remove.setAttribute("aria-label", `Remove ${key}`);
        remove.dataset.focusKey = `remove:${key}`;
        remove.addEventListener("click", () => update(current, { selected: toggleScopedKeys(current.draft.selected, [key], false) }));
        controls.append(remove);
        row.addEventListener("keydown", (event) => {
          if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown") || readOnly) return;
          event.preventDefault();
          move(event.key === "ArrowUp" ? -1 : 1);
          restoreFocus(`move:${event.key === "ArrowUp" ? "Up" : "Down"}:${key}`);
        });
        row.append(text, controls);
        list.append(row);
      }
      ordered.append(list);
    }
    body.append(ordered);

    const groups = filterScopedCatalog(catalog, dialog.search.value);
    const shownKeys = groups.flatMap((group) => group.models.map(scopedModelKey));
    const available = node(document, "section", "scoped-models-available");
    available.setAttribute("aria-labelledby", "scopedModelsAvailableTitle");
    const head = node(document, "div", "scoped-models-available-head");
    const availableTitle = node(document, "h3", undefined, "Available models");
    availableTitle.id = "scopedModelsAvailableTitle";
    const selectAll = node(document, "button", "scoped-models-select-all", dialog.search.value.trim() ? "Select all shown" : "Select all");
    selectAll.type = "button";
    selectAll.disabled = Boolean(readOnly) || !shownKeys.length;
    selectAll.dataset.focusKey = "select-all";
    selectAll.addEventListener("click", () => update(current, { selected: toggleScopedKeys(current.draft.selected, shownKeys, true) }));
    const clear = node(document, "button", "scoped-models-clear", "Clear selection");
    clear.type = "button";
    clear.disabled = Boolean(readOnly) || !draft.selected.length;
    clear.dataset.focusKey = "clear";
    clear.title = "Clears the checklist only. Save still needs at least one model.";
    clear.addEventListener("click", () => update(current, { selected: [] }));
    head.append(availableTitle, selectAll, clear);
    available.append(head);
    if (!catalog.length) {
      available.append(node(document, "p", "native-command-empty muted", "No models are available. Check provider sign-in or API keys."));
    } else if (!groups.length) {
      available.append(node(document, "p", "native-command-empty muted", "No models match this search."));
    }
    const selected = new Set(draft.selected);
    for (const group of groups) {
      const keys = group.models.map(scopedModelKey);
      const count = keys.filter((key) => selected.has(key)).length;
      const section = node(document, "div", "scoped-models-provider");
      section.setAttribute("role", "group");
      section.setAttribute("aria-label", group.provider);
      const providerLabel = node(document, "label", "scoped-models-provider-toggle");
      const providerInput = node(document, "input");
      providerInput.type = "checkbox";
      providerInput.checked = count === keys.length;
      providerInput.indeterminate = count > 0 && count < keys.length;
      providerInput.disabled = Boolean(readOnly);
      providerInput.dataset.focusKey = `provider:${group.provider}`;
      providerInput.addEventListener("change", () => update(current, { selected: toggleScopedKeys(current.draft.selected, keys, providerInput.checked) }));
      providerLabel.append(providerInput, node(document, "strong", undefined, group.provider), node(document, "span", "muted", ` ${count}/${keys.length}`));
      section.append(providerLabel);
      for (const model of group.models) {
        const key = scopedModelKey(model);
        const label = node(document, "label", "scoped-models-model");
        const input = node(document, "input");
        input.type = "checkbox";
        input.checked = selected.has(key);
        input.disabled = Boolean(readOnly);
        input.dataset.focusKey = `model:${key}`;
        input.dataset.scopedKey = key;
        input.addEventListener("change", () => update(current, { selected: toggleScopedKeys(current.draft.selected, [key], input.checked) }));
        label.append(input, node(document, "span", "scoped-models-model-id", model.id));
        if (model.name && model.name !== model.id) label.append(node(document, "span", "muted scoped-models-model-name", model.name));
        section.append(label);
      }
      available.append(section);
    }
    body.append(available);
  }

  return { open, isOpen: () => owns(session) };
}
