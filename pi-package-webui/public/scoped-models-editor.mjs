import { groupModelCatalog } from "./model-catalog-order.mjs";

// "unknown" comes from a committed save whose model-list refresh failed.
const SCOPE_STATES = new Set(["unconfigured", "matched", "unmatched", "unknown"]);
const EFFORT_SUFFIXES = new Set(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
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
  const refreshError = typeof source.refreshError === "string" ? source.refreshError : "";
  const derivedState = refreshError ? "unknown" : patterns.length ? (models.length ? "matched" : "unmatched") : (models.length ? "matched" : "unconfigured");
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
    refreshError,
  };
}

/**
 * The model Pi starts a new session with when nothing selects one explicitly:
 * the saved Pi default if the resolved scope contains it, otherwise the first
 * scoped model in Pi's cycle order. Returns null without a scope, or when a
 * WebUI default or a --model launch argument decides instead.
 *
 * @param {object} options
 * @param {Array} options.scopedModels Resolved scope in Pi's order.
 * @param {{provider: string, modelId: string}|null} options.piDefault Pi's saved default.
 * @param {string} options.modelSource Where the effective default comes from: cli, webui, pi or none.
 */
export function scopedStartupModel({ scopedModels, piDefault, modelSource } = {}) {
  if (modelSource === "cli" || modelSource === "webui") return null;
  const scoped = Array.isArray(scopedModels) ? scopedModels.filter((model) => scopedModelKey(model)) : [];
  if (!scoped.length) return null;
  const saved = piDefault?.provider && piDefault?.modelId
    ? scoped.find((model) => model.provider === piDefault.provider && model.id === piDefault.modelId)
    : null;
  return saved || scoped[0];
}

/** Footer scope owner of a tab. A tab keeps its ID across a workspace change, so its cwd is part of the owner. */
export function tabScopedModelsOwnerKeyFor(tabId, cwd = "") {
  return `tab:${tabId}:${cwd || ""}`;
}

const SCOPE_SENSITIVE_GET_PATH = /^\/api\/(?:tabs|models|scoped-models)(?:[?#]|$)/;

/**
 * Extra coalescing key for GETs whose answer depends on the saved scope or the
 * tab's workspace. Include the tabs snapshot itself so an older response
 * cannot restore the previous folder after a workspace change.
 */
export function scopeSensitiveRequestKey(path, { revision = 0, cwd = "" } = {}) {
  if (!SCOPE_SENSITIVE_GET_PATH.test(String(path || ""))) return "";
  return `|scope:${revision}:${cwd || ""}`;
}

/**
 * Chooses what the footer model picker shows.
 * Returns one of loading, error, no-models, unconfigured, unmatched, matched or empty.
 */
export function scopedPickerMode({ status = "ready", scope, catalogCount = 0 } = {}) {
  if (status === "loading" || status === "idle") return "loading";
  if (status === "error") return "error";
  const state = scope?.scopeState || "unconfigured";
  if (state === "unknown") return "error";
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

/** One-line description of the scope Pi is using now, for the editor summary. */
export function scopedActiveSummary(scope) {
  const count = scope?.models?.length || 0;
  const models = `${count} ${count === 1 ? "model" : "models"}`;
  switch (scope?.scopeState) {
    case "unconfigured": return scope.source && scope.source !== "none"
      ? `${scopedSourceLabel(scope.source)} · all models`
      : "All models (no scope saved)";
    case "unknown": return `${scopedSourceLabel(scope.source)} · model list could not be loaded`;
    case "unmatched": return `${scopedSourceLabel(scope.source)} · no matches. Ctrl/Cmd+P cycles through all available models.`;
    default: return `${scopedSourceLabel(scope?.source)} · ${models}`;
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
 * `matched` holds provider/model lines Pi's resolver matched although they are not
 * catalog keys (Pi matches `openai/gpt-5` to `openai/gpt-5-mini`); they are
 * patterns, not unavailable IDs.
 */
export function classifyScopedPatterns(patterns, catalog, matched = null) {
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
    if (matched?.has(entry)) {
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
export function createScopedEditorDraft({ scope, catalog, target, matched = null }) {
  const saved = layerPatterns(scope, target);
  const classified = classifyScopedPatterns(saved || [], catalog, matched);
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
    patternsText: (saved || []).join("\n"),
    savedPatterns: [...classified.patterns],
    dirty: false,
  };
}

/** Lines of the pattern text, trimmed, without blanks. */
export function scopedPatternLines(text) {
  return String(text ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

/**
 * Lines that need Pi's resolver: patterns the checklist cannot express, and
 * provider/model lines missing from the catalog, which Pi may still match.
 * Sending them in one request keeps conversion to a single round trip.
 */
export function scopedPatternsToResolve(text, catalog) {
  const lines = scopedPatternLines(text);
  const explicit = new Set(classifyScopedPatterns(lines, catalog).explicit);
  return lines.filter((line) => !explicit.has(line));
}

/** Saved lines of both layers that only Pi's resolver can classify. */
export function scopedLinesNeedingResolution(scope, catalog) {
  const lines = [...(scope?.globalPatterns || []), ...(scope?.projectPatterns || [])];
  const unknown = classifyScopedPatterns(lines, catalog).unknown;
  return unknown.filter((entry, index) => unknown.indexOf(entry) === index);
}

/**
 * Lines the resolver matched to at least one model: its `matchedPatterns`, which
 * also names lines whose models an earlier line claimed, plus `scopePattern` tags.
 */
export function scopedMatchedLines(result) {
  const models = Array.isArray(result) ? result : Array.isArray(result?.models) ? result.models : [];
  const named = Array.isArray(result?.matchedPatterns) ? result.matchedPatterns : [];
  return new Set([...named, ...models.map((model) => model?.scopePattern)].filter((pattern) => typeof pattern === "string" && pattern));
}

/**
 * Switches a pattern-mode draft to the checklist. Exact catalog entries and
 * unknown IDs keep their line position. Each expansion belongs to the first
 * pattern that matched it, including when exact IDs separate two wildcards.
 */
export function convertDraftToVisual(draft, { catalog, resolved = [], matched = scopedMatchedLines(resolved) }) {
  const lines = scopedPatternLines(draft.patternsText);
  const classified = classifyScopedPatterns(lines, catalog, matched);
  const byPattern = new Map();
  for (const model of resolved) {
    const key = scopedModelKey(model);
    if (!key) continue;
    const pattern = model.scopePattern ?? classified.patterns[0];
    if (!byPattern.has(pattern)) byPattern.set(pattern, []);
    byPattern.get(pattern).push(key);
  }
  const keys = new Set();
  for (const entry of lines) {
    if (classified.explicit.includes(entry) || classified.unknown.includes(entry)) {
      keys.add(entry);
    } else {
      for (const key of byPattern.get(entry) || []) keys.add(key);
    }
  }
  const selected = [...keys];
  return { ...draft, mode: "visual", selected, unknown: [...classified.unknown], dirty: true };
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

/** Groups a catalog by provider once, so searches can filter without sorting again. */
export function groupScopedCatalog(catalog) {
  return groupModelCatalog((Array.isArray(catalog) ? catalog : []).filter((model) => scopedModelKey(model)));
}

/** Filters pre-grouped models by a free-text query, keeping group and model order. */
export function filterScopedGroups(groups, query = "") {
  const needle = String(query || "").trim().toLowerCase();
  if (!needle) return groups;
  const matches = (model) => [model.provider, model.id, model.name, scopedModelKey(model)]
    .some((value) => String(value || "").toLowerCase().includes(needle));
  return groups
    .map((group) => ({ ...group, models: group.models.filter(matches) }))
    .filter((group) => group.models.length);
}

/** Catalog models matching a free-text query, grouped by provider in catalog order. */
export function filterScopedCatalog(catalog, query = "") {
  return filterScopedGroups(groupScopedCatalog(catalog), query);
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
  const patterns = draft.mode === "patterns" ? scopedPatternLines(draft.patternsText) : [...draft.selected];
  const unique = patterns.filter((entry, index) => patterns.indexOf(entry) === index);
  if (!unique.length) {
    return { error: target === "project"
      ? "Select at least one model, or choose Use all models or Inherit Global."
      : "Select at least one model, or choose Use all models." };
  }
  return { body: { target, patterns: unique, revision } };
}

/**
 * Saved wildcard, effort-suffix and bare-ID entries that a Save would drop. This
 * looks at the saved layer and the outgoing list only, so a round trip through
 * the checklist and back to patterns still asks before discarding them.
 * Use all and Inherit are explicit choices and never ask.
 */
export function scopedSaveDroppedPatterns(draft, request, action = "save") {
  if (action !== "save" || !request?.body || !Array.isArray(request.body.patterns)) return [];
  const outgoing = new Set(request.body.patterns);
  return (draft.savedPatterns || []).filter((entry) => !outgoing.has(entry));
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
 *
 * While a confirmation, pattern conversion or save is pending the editor is
 * busy: edits, target and mode switches, Refresh, Save, Ctrl/Cmd+S and closing
 * are refused, so a second request or a half-applied draft cannot start.
 * `dialog.setBusy(busy)` lets the host refuse Cancel and Escape meanwhile.
 * `resolvePatterns(target, patterns)` resolves pattern lines with Pi's matcher
 * for the same tab or draft and returns `{ models }`.
 */
export function createScopedModelsEditor({
  document,
  dialog,
  loadEditorData,
  saveScope,
  resolvePatterns,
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

  function editorElement() {
    return dialog.body.querySelector(".scoped-models-editor");
  }

  /** Marks the editor busy (`reason`) or idle (`null`) without rebuilding the form, so focus stays put. */
  function setBusy(current, reason) {
    current.busy = reason;
    if (!dialog.isOwned(current.generation)) return;
    const busy = Boolean(reason);
    dialog.setBusy(busy);
    dialog.search.disabled = busy;
    const editor = editorElement();
    if (editor) {
      editor.inert = busy;
      editor.toggleAttribute("data-busy", busy);
      if (busy) editor.setAttribute("aria-busy", "true");
      else editor.removeAttribute("aria-busy");
      const textarea = editor.querySelector(".scoped-models-patterns");
      if (textarea) textarea.readOnly = busy;
      const modeButton = editor.querySelector(".scoped-models-mode");
      if (modeButton && current.draft) {
        modeButton.textContent = reason === "converting" ? "Resolving patterns…" : (current.draft.mode === "visual" ? "Edit as patterns" : "Use checklist");
      }
    }
    renderActions(current);
  }

  async function whileBusy(current, reason, task) {
    setBusy(current, reason);
    try {
      return await task();
    } finally {
      if (session === current) setBusy(current, null);
    }
  }

  /** Asks for confirmation once; resolves false when declined or when the editor moved on. */
  async function ask(current, options) {
    const ok = await whileBusy(current, "confirming", () => confirm(options));
    return Boolean(ok) && owns(current);
  }

  async function open() {
    const target = captureTarget();
    const generation = dialog.open({
      title: "Scoped models",
      message: "Choose the models the footer offers and Ctrl/Cmd+P cycles through. Web UI uses a saved list right away; Pi's own model cycling picks it up when a session starts.",
      searchPlaceholder: "Search models or providers…",
    });
    const current = { generation, target, scope: null, catalog: [], groups: [], matched: new Set(), draft: null, busy: null, conflict: false, focusFallbacks: [], keydown: null };
    session = current;
    // Listen on the document so Ctrl/Cmd+S still saves when a re-render or a
    // disabled control has moved focus to <body>.
    current.keydown = (event) => {
      if (!owns(current)) {
        document.removeEventListener("keydown", current.keydown, true);
        return;
      }
      if (!(event.ctrlKey || event.metaKey) || event.altKey || String(event.key).toLowerCase() !== "s") return;
      event.preventDefault();
      const origin = event.target;
      if (!(dialog.element.contains(origin) || origin === document.body || origin === document.documentElement)) return;
      event.stopPropagation();
      void save(current, "save");
    };
    document.addEventListener("keydown", current.keydown, true);
    await load(current);
  }

  async function load(current, { target } = {}) {
    dialog.setError("");
    dialog.loading("Loading models…");
    current.draft = null;
    dialog.setDirty(false);
    renderActions(current, { loading: true });
    try {
      const { catalog, scope } = await loadEditorData(current.target);
      if (!owns(current)) return;
      current.catalog = Array.isArray(catalog) ? catalog : [];
      current.groups = groupScopedCatalog(current.catalog);
      current.scope = normalizeScopedModelsResponse(scope);
      current.conflict = false;
      current.matched = await matchedSavedLines(current);
      if (!owns(current)) return;
      const nextTarget = target && (target === "global" || current.scope.projectAvailable) ? target : defaultScopedTarget(current.scope);
      current.draft = createScopedEditorDraft({ scope: current.scope, catalog: current.catalog, target: nextTarget, matched: current.matched });
      setDirty(current, false);
      dialog.search.oninput = () => { if (!current.busy) render(current); };
      render(current);
    } catch (error) {
      if (!owns(current)) return;
      dialog.setError(`Could not load scoped models: ${error?.message || String(error)}`);
      dialog.body.replaceChildren(node(document, "div", "native-command-empty muted", "Models could not be loaded."));
      renderActions(current, { failed: true });
    }
  }

  /**
   * Asks Pi's resolver once about saved provider/model lines of both layers that
   * are not catalog keys, so fuzzy matches open as patterns. If Pi cannot
   * classify them, require confirmation before dropping any of those lines.
   */
  async function matchedSavedLines(current) {
    const lines = scopedLinesNeedingResolution(current.scope, current.catalog);
    if (!lines.length) return new Set();
    try {
      return scopedMatchedLines(await resolvePatterns(current.target, lines));
    } catch (error) {
      if (owns(current)) dialog.setError(`Pi could not check some saved entries. They will be treated as patterns until you refresh. ${error?.message || String(error)}`);
      return new Set(lines);
    }
  }

  function readOnlyText(current) {
    const reason = readOnlyReason();
    if (reason) return reason;
    if (!current.scope?.editable) return "These settings cannot be edited from this view. Update Web UI or edit settings.json directly.";
    return "";
  }

  /** Applies an edit, or re-renders to undo the control's own change while busy. */
  function update(current, patch, focusFallbacks = []) {
    if (!owns(current) || !current.draft) return;
    if (current.busy) {
      render(current);
      return;
    }
    current.draft = { ...current.draft, ...patch };
    setDirty(current, true);
    current.focusFallbacks = focusFallbacks;
    render(current);
  }

  async function switchTarget(current, target) {
    if (!owns(current) || !current.draft || current.busy || target === current.draft.target) {
      render(current);
      return;
    }
    if (current.draft.dirty) {
      const ok = await ask(current, {
        title: "Discard unsaved scope changes?",
        summary: `Switching to ${target === "project" ? "Project" : "Global"} loads that layer and drops the current edits.`,
        affected: "Unsaved changes in the scoped models editor",
        confirmLabel: "Discard and switch",
      });
      if (!ok) {
        render(current);
        return;
      }
    }
    current.draft = createScopedEditorDraft({ scope: current.scope, catalog: current.catalog, target, matched: current.matched });
    setDirty(current, false);
    render(current);
  }

  function currentPatternText(current) {
    const textarea = editorElement()?.querySelector(".scoped-models-patterns");
    return textarea ? textarea.value : current.draft.patternsText;
  }

  async function switchMode(current) {
    if (!owns(current) || !current.draft || current.busy) return;
    if (current.draft.mode === "visual") {
      update(current, { mode: "patterns", patternsText: current.draft.selected.join("\n") });
      return;
    }
    const text = currentPatternText(current);
    if (text !== current.draft.patternsText) {
      current.draft = { ...current.draft, patternsText: text };
      setDirty(current, true);
    }
    const pending = scopedPatternsToResolve(text, current.catalog);
    let resolved = [];
    let matched = new Set();
    if (pending.length) {
      dialog.setError("");
      try {
        const result = await whileBusy(current, "converting", () => resolvePatterns(current.target, pending));
        resolved = Array.isArray(result?.models) ? result.models.filter((model) => scopedModelKey(model)) : [];
        matched = scopedMatchedLines(result);
      } catch (error) {
        // Unavailable-looking IDs alone can stay unavailable entries; real patterns need the resolver.
        if (owns(current) && classifyScopedPatterns(scopedPatternLines(text), current.catalog).patterns.length) {
          dialog.setError(`Could not resolve the patterns, so the list stays as text: ${error?.message || String(error)}`);
          return;
        }
        if (!owns(current)) return;
      }
      if (!owns(current) || currentPatternText(current) !== text) return;
    }
    current.draft = convertDraftToVisual(current.draft, { catalog: current.catalog, resolved, matched });
    setDirty(current, true);
    current.focusFallbacks = ["mode"];
    render(current);
  }

  async function save(current, action) {
    if (!owns(current) || current.busy || !current.draft || readOnlyText(current)) return;
    if (current.draft.mode === "patterns") current.draft = { ...current.draft, patternsText: currentPatternText(current) };
    const request = buildScopedSaveRequest(current.draft, { action, revision: current.scope.revision });
    if (request.error) {
      dialog.setError(request.error);
      return;
    }
    const dropped = scopedSaveDroppedPatterns(current.draft, request, action);
    if (dropped.length) {
      const ok = await ask(current, {
        title: "Replace patterns with explicit models?",
        summary: `The saved list uses ${dropped.join(", ")}. This save drops ${dropped.length === 1 ? "it" : "them"}, so effort suffixes are lost and models a provider adds later will no longer match.`,
        affected: `${current.draft.target === "project" ? "Project" : "Global"} enabledModels`,
        confirmLabel: "Save explicit list",
      });
      if (!ok) return;
    }
    dialog.setError("");
    let saved = null;
    await whileBusy(current, "saving", async () => {
      try {
        saved = normalizeScopedModelsResponse(await saveScope(current.target, request.body));
      } catch (error) {
        if (!owns(current)) return;
        const message = error?.message || String(error);
        const code = error?.data?.code;
        current.conflict = error?.statusCode === 409 && (!code || code === "CONFLICT");
        dialog.setError(current.conflict
          ? `Could not save scoped models: ${message} Your edits are kept until you choose Refresh.`
          : `Could not save scoped models: ${message}`);
      }
    });
    if (!saved || !owns(current)) return;
    current.scope = saved;
    setDirty(current, false);
    onSaved(saved, current.target);
    dialog.close({ force: true });
  }

  async function refresh(current) {
    if (!owns(current) || current.busy) return;
    if (current.draft?.dirty) {
      const ok = await ask(current, {
        title: "Discard unsaved scope changes?",
        summary: "Refreshing reloads the saved lists and drops the current edits.",
        affected: "Unsaved changes in the scoped models editor",
        confirmLabel: "Discard and refresh",
      });
      if (!ok) return;
    }
    await load(current, { target: current.draft?.target });
  }

  function renderActions(current, { loading = false, failed = false } = {}) {
    if (!dialog.isOwned(current.generation)) return;
    const focusedAction = document.activeElement?.dataset?.scopedAction || "";
    const busy = Boolean(current.busy);
    const cancel = dialog.resetActions();
    if (cancel) cancel.disabled = busy;
    const add = (label, handler, className) => {
      const button = dialog.addAction(label, handler, className);
      button.dataset.scopedAction = className ? className.replace(/^.*scoped-models-action-/, "") : label;
      return button;
    };
    const refreshButton = add(failed ? "Retry" : "Refresh", () => void refresh(current), "scoped-models-action-refresh");
    refreshButton.disabled = loading || busy;
    if (!loading && !failed && current.draft) {
      const blocked = Boolean(readOnlyText(current)) || busy;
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
      const saveButton = add(current.busy === "saving" ? "Saving…" : "Save", () => void save(current, "save"), "primary scoped-models-action-save");
      saveButton.disabled = blocked;
      saveButton.title = "Save (Ctrl/Cmd+S)";
      saveButton.setAttribute("aria-keyshortcuts", "Control+S Meta+S");
    }
    if (focusedAction) {
      const again = [...dialog.element.querySelectorAll("[data-scoped-action]")].find((button) => button.dataset.scopedAction === focusedAction);
      if (again && !again.disabled) again.focus({ preventScroll: true });
    }
  }

  function captureFocus() {
    const active = document.activeElement;
    if (!active || !dialog.body.contains(active)) return null;
    return active.dataset?.focusKey || null;
  }

  /**
   * Restores focus after a re-render. When the focused control is gone or now
   * disabled (a row moved to an edge, or was removed), the first enabled
   * fallback gets focus, so keyboard users and Ctrl/Cmd+S keep working.
   */
  function restoreFocus(key, fallbacks = []) {
    if (!key) return;
    const candidates = [...dialog.body.querySelectorAll("[data-focus-key]")];
    for (const wanted of [key, ...fallbacks]) {
      const target = candidates.find((candidate) => candidate.dataset.focusKey === wanted);
      if (target && !target.disabled) {
        target.focus({ preventScroll: true });
        return;
      }
    }
    const fallback = !dialog.search.hidden ? dialog.search : candidates.find((candidate) => !candidate.disabled);
    fallback?.focus({ preventScroll: true });
  }

  function render(current) {
    if (!owns(current) || !current.draft) return;
    const focusKey = captureFocus();
    const fallbacks = current.focusFallbacks;
    current.focusFallbacks = [];
    const { scope, draft } = current;
    const body = node(document, "div", "scoped-models-editor");
    body.dataset.target = draft.target;
    body.dataset.mode = draft.mode;

    const summary = node(document, "p", "scoped-models-summary");
    summary.append(node(document, "strong", undefined, "Active now: "), scopedActiveSummary(scope));
    body.append(summary);
    const notices = [];
    if (scope.source === "cli") notices.push(["warn", "This session was started with --models, which overrides saved lists. Saved changes apply to launches without that argument."]);
    if (scope.refreshError) notices.push(["warn", scope.refreshError]);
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
    const dropped = scopedSaveDroppedPatterns(draft, { body: { patterns: draft.selected } });
    if (draft.mode === "visual" && dropped.length) {
      modeRow.append(node(document, "span", "scoped-models-notice scoped-models-notice-warn",
        `Saving replaces ${dropped.join(", ")} with the explicit models below. You will be asked to confirm.`));
    }
    body.append(modeRow);

    dialog.search.hidden = draft.mode === "patterns";
    if (draft.mode === "patterns") renderPatterns(current, body, readOnly);
    else renderChecklist(current, body, readOnly);

    dialog.body.replaceChildren(body);
    if (current.busy) return setBusy(current, current.busy);
    renderActions(current);
    restoreFocus(focusKey, fallbacks);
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
      if (current.busy) {
        textarea.value = current.draft.patternsText;
        return;
      }
      current.draft = { ...current.draft, patternsText: textarea.value };
      setDirty(current, true);
    });
    body.append(label, textarea, node(document, "p", "muted scoped-models-help",
      "Examples: anthropic/claude-*, openai/gpt-5, provider/model:high. Lines are saved as written, in this order."));
  }

  function renderChecklist(current, body, readOnly) {
    const { draft, catalog } = current;
    const byKey = new Map(catalog.map((model) => [scopedModelKey(model), model]));
    const ordered = node(document, "section", "scoped-models-order");
    ordered.setAttribute("aria-labelledby", "scopedModelsOrderTitle");
    const orderTitle = node(document, "h3", undefined, `Cycle order (${draft.selected.length})`);
    orderTitle.id = "scopedModelsOrderTitle";
    ordered.append(orderTitle);
    if (!draft.selected.length) {
      ordered.append(node(document, "p", "muted", "No models selected. Choose models below. To offer every model instead, save with the Use all models button."));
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
          const other = offset < 0 ? "Down" : "Up";
          if (next !== current.draft.selected) update(current, { selected: next }, [`move:${other}:${key}`, `remove:${key}`]);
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
        remove.addEventListener("click", () => {
          const next = toggleScopedKeys(current.draft.selected, [key], false);
          const neighbours = [next[index], next[index - 1]].filter(Boolean).map((neighbour) => `remove:${neighbour}`);
          update(current, { selected: next }, [...neighbours, "select-all"]);
        });
        controls.append(remove);
        row.addEventListener("keydown", (event) => {
          if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown") || readOnly) return;
          event.preventDefault();
          move(event.key === "ArrowUp" ? -1 : 1);
        });
        row.append(text, controls);
        list.append(row);
      }
      ordered.append(list);
    }
    body.append(ordered);

    const groups = filterScopedGroups(current.groups, dialog.search.value);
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
    clear.addEventListener("click", () => update(current, { selected: [] }, ["select-all"]));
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
