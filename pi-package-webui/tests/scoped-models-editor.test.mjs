import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildScopedSaveRequest,
  classifyScopedPatterns,
  convertDraftToVisual,
  createScopedEditorDraft,
  defaultScopedTarget,
  filterScopedCatalog,
  moveScopedKey,
  normalizeScopedModelsResponse,
  scopedLayerSummary,
  filterScopedGroups,
  groupScopedCatalog,
  scopedActiveSummary,
  scopedLinesNeedingResolution,
  scopedMatchedLines,
  scopedPatternsToResolve,
  scopedPickerMode,
  scopedSaveDroppedPatterns,
  scopedStartupModel,
  scopeSensitiveRequestKey,
  tabScopedModelsOwnerKeyFor,
  toggleScopedKeys,
} from "../public/scoped-models-editor.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const app = await readFile(join(root, "public", "app.js"), "utf8");
const catalog = [
  { provider: "anthropic", id: "claude-fable-5", name: "Claude Fable 5" },
  { provider: "anthropic", id: "claude-haiku-5", name: "Claude Haiku 5" },
  { provider: "openrouter", id: "anthropic/claude-fable-5:batch", name: "Fable Batch" },
  { provider: "openai", id: "gpt-5", name: "GPT-5" },
];

// Older servers sent {models, patterns, source}; they stay readable but not editable.
const legacy = normalizeScopedModelsResponse({ models: [catalog[0]], patterns: ["*"], source: "fixture" });
assert.equal(legacy.scopeState, "matched");
assert.equal(legacy.editable, false, "a response without a revision cannot guard a save");
assert.equal(legacy.globalPatterns, null);
assert.equal(normalizeScopedModelsResponse({ models: [], patterns: [] }).scopeState, "unconfigured");
assert.equal(normalizeScopedModelsResponse({ models: [], patterns: ["missing/*"] }).scopeState, "unmatched");
assert.equal(normalizeScopedModelsResponse(null).scopeState, "unconfigured");

const full = normalizeScopedModelsResponse({
  models: [catalog[0]], patterns: ["anthropic/claude-fable-5"], source: "project", scopeState: "matched",
  globalPatterns: null, projectPatterns: ["anthropic/claude-fable-5"], projectAvailable: true, revision: "r1", editable: true,
});
assert.equal(full.editable, true);
assert.equal(full.globalPatterns, null, "an absent layer stays null");
assert.deepEqual(normalizeScopedModelsResponse({ projectPatterns: [] }).projectPatterns, [], "an explicit empty layer stays []");
assert.deepEqual(normalizeScopedModelsResponse(full), full, "normalization is idempotent");

// Footer picker states stay distinct.
assert.equal(scopedPickerMode({ status: "loading", scope: full }), "loading");
assert.equal(scopedPickerMode({ status: "error", scope: full }), "error");
assert.equal(scopedPickerMode({ status: "ready", scope: normalizeScopedModelsResponse({}), catalogCount: 3 }), "unconfigured");
assert.equal(scopedPickerMode({ status: "ready", scope: normalizeScopedModelsResponse({}), catalogCount: 0 }), "no-models");
assert.equal(scopedPickerMode({ status: "ready", scope: normalizeScopedModelsResponse({ patterns: ["x/*"] }), catalogCount: 3 }), "unmatched");
assert.equal(scopedPickerMode({ status: "ready", scope: full, catalogCount: 3 }), "matched");

// A committed save whose refresh failed is reported as unknown, not as an unmatched scope.
const refreshFailed = normalizeScopedModelsResponse({ ...full, models: [], scopeState: "unknown", refreshError: "Saved, but the model list could not be refreshed: offline" });
assert.equal(refreshFailed.scopeState, "unknown");
assert.equal(refreshFailed.refreshError, "Saved, but the model list could not be refreshed: offline");
assert.equal(normalizeScopedModelsResponse({ patterns: ["a/*"], refreshError: "x" }).scopeState, "unknown");
assert.equal(scopedPickerMode({ status: "ready", scope: refreshFailed, catalogCount: 3 }), "error");

// The summary never repeats "all models" for an unscoped session.
assert.equal(scopedActiveSummary(normalizeScopedModelsResponse({})), "All models (no scope saved)");
assert.equal(scopedActiveSummary(normalizeScopedModelsResponse({ source: "project", projectPatterns: [] })), "Project settings · all models");
assert.match(scopedActiveSummary(normalizeScopedModelsResponse({ source: "global", patterns: ["gone/*"] })), /no matches.*cycles through all/);
assert.equal(scopedActiveSummary(full), "Project settings · 1 model");
assert.doesNotMatch(scopedActiveSummary(normalizeScopedModelsResponse({ source: "none" })), /all models.*all models/i);

assert.equal(scopedLayerSummary(null, "project"), "Inherits Global");
assert.equal(scopedLayerSummary([], "project"), "All models (overrides Global)");
assert.equal(scopedLayerSummary(null, "global"), "Not set: all models");
assert.equal(scopedLayerSummary(["a/b"], "global"), "1 entry");

// Default target follows the effective saved layer; Project when nothing is saved.
assert.equal(defaultScopedTarget({ ...full, source: "global" }), "global");
assert.equal(defaultScopedTarget({ ...full, source: "project" }), "project");
assert.equal(defaultScopedTarget({ ...full, source: "none" }), "project");
assert.equal(defaultScopedTarget({ ...full, source: "none", projectAvailable: false }), "global", "No Project allows Global only");
assert.equal(defaultScopedTarget({ ...full, source: "cli", projectPatterns: null, globalPatterns: ["a/b"] }), "global");

const classified = classifyScopedPatterns([
  "anthropic/claude-fable-5",
  "openrouter/anthropic/claude-fable-5:batch",
  "anthropic/claude-fable-5:high",
  "openai/gpt-*",
  "gpt-5",
  "retired/model-x",
], catalog);
assert.deepEqual(classified.explicit, ["anthropic/claude-fable-5", "openrouter/anthropic/claude-fable-5:batch"], "colon IDs in the catalog are explicit");
assert.deepEqual(classified.patterns, ["anthropic/claude-fable-5:high", "openai/gpt-*", "gpt-5"], "effort suffixes, wildcards and bare IDs need pattern mode");
assert.deepEqual(classified.unknown, ["retired/model-x"], "missing explicit IDs are preserved as unknown");

// Explicit lists open in the checklist with saved order and unknown entries intact.
const explicitScope = { ...full, globalPatterns: ["openai/gpt-5", "retired/model-x", "anthropic/claude-fable-5"] };
const visual = createScopedEditorDraft({ scope: explicitScope, catalog, target: "global" });
assert.equal(visual.mode, "visual");
assert.deepEqual(visual.selected, ["openai/gpt-5", "retired/model-x", "anthropic/claude-fable-5"]);
assert.deepEqual(buildScopedSaveRequest(visual, { revision: "r1" }).body, {
  target: "global", patterns: ["openai/gpt-5", "retired/model-x", "anthropic/claude-fable-5"], revision: "r1",
});
assert.deepEqual(scopedSaveDroppedPatterns(visual, buildScopedSaveRequest(visual, { revision: "r1" })), []);

// Pattern layers open in pattern mode and saving them keeps the text as written.
const patternScope = { ...full, source: "project", projectPatterns: ["anthropic/*", "openai/gpt-5"], models: catalog.slice(0, 2) };
const patterned = createScopedEditorDraft({ scope: patternScope, catalog, target: "project" });
assert.equal(patterned.mode, "patterns");
assert.deepEqual(buildScopedSaveRequest(patterned, { revision: "r2" }).body.patterns, ["anthropic/*", "openai/gpt-5"]);
assert.deepEqual(scopedSaveDroppedPatterns(patterned, buildScopedSaveRequest(patterned)), [], "saving the patterns as written drops nothing");

// Conversion resolves the current pattern lines and the provider/model lines missing
// from the catalog in one request, for any layer; exact catalog keys need no request.
assert.deepEqual(scopedPatternsToResolve("anthropic/*\nopenai/gpt-5\n\n retired/x \nopenai/gpt-5:high", catalog), ["anthropic/*", "retired/x", "openai/gpt-5:high"]);
const edited = { ...patterned, patternsText: "retired/model-x\nanthropic/*\nopenai/gpt-5" };
const converted = convertDraftToVisual(edited, { catalog, resolved: [catalog[1], catalog[0], { provider: "", id: "bad" }] });
assert.equal(converted.mode, "visual");
assert.deepEqual(converted.selected, ["retired/model-x", "anthropic/claude-haiku-5", "anthropic/claude-fable-5", "openai/gpt-5"], "resolver order is kept where the pattern was; unavailable exact IDs stay");
assert.deepEqual(converted.unknown, ["retired/model-x"]);
assert.deepEqual(scopedSaveDroppedPatterns(converted, buildScopedSaveRequest(converted)), ["anthropic/*"]);
const mixed = convertDraftToVisual({ ...edited, patternsText: "anthropic/*fable*\nopenai/gpt-5\nretired/x\nanthropic/*haiku*" }, {
  catalog, resolved: [{ ...catalog[0], scopePattern: "anthropic/*fable*" }, { ...catalog[1], scopePattern: "anthropic/*haiku*" }],
});
assert.deepEqual(mixed.selected, ["anthropic/claude-fable-5", "openai/gpt-5", "retired/x", "anthropic/claude-haiku-5"]);
const maxDraft = createScopedEditorDraft({ scope: { ...full, globalPatterns: ["openai/gpt-5:max"] }, catalog, target: "global" });
const maxVisual = convertDraftToVisual(maxDraft, { catalog, resolved: [catalog[3]] });
assert.deepEqual(scopedSaveDroppedPatterns(maxVisual, buildScopedSaveRequest(maxVisual)), ["openai/gpt-5:max"]);
assert.deepEqual(convertDraftToVisual(edited, { catalog }).selected, ["retired/model-x", "openai/gpt-5"], "no stale effective-scope models are used");
assert.deepEqual(scopedSaveDroppedPatterns(converted, buildScopedSaveRequest(converted)), ["anthropic/*"]);
assert.deepEqual(scopedSaveDroppedPatterns(converted, buildScopedSaveRequest(converted, { action: "use-all" }), "use-all"), []);

// Patterns -> checklist -> patterns still asks, because the saved wildcard is gone from the text.
const roundTrip = { ...converted, mode: "patterns", patternsText: converted.selected.join("\n") };
assert.deepEqual(scopedSaveDroppedPatterns(roundTrip, buildScopedSaveRequest(roundTrip)), ["anthropic/*"]);
const effortDraft = createScopedEditorDraft({ scope: { ...full, globalPatterns: ["openai/gpt-5:high"] }, catalog, target: "global" });
assert.deepEqual(effortDraft.savedPatterns, ["openai/gpt-5:high"]);
const effortVisual = convertDraftToVisual(effortDraft, { catalog, resolved: [catalog[3]] });
assert.deepEqual(scopedSaveDroppedPatterns(effortVisual, buildScopedSaveRequest(effortVisual)), ["openai/gpt-5:high"], "effort suffixes are confirmed before they are dropped");

// Pi matches provider/model prefixes: openai/gpt-5 selects openai/gpt-5-mini when no
// exact gpt-5 exists. The resolver's answer makes such lines patterns, in any layer,
// while IDs it cannot match stay unavailable entries.
const miniCatalog = [
  { provider: "openai", id: "gpt-5-mini", name: "GPT-5 mini" },
  { provider: "anthropic", id: "claude-haiku-5", name: "Claude Haiku 5" },
];
const fuzzyScope = normalizeScopedModelsResponse({
  ...full,
  globalPatterns: ["anthropic/claude-haiku-5", "openai/gpt-5", "retired/model-x"],
  projectPatterns: ["retired/model-x", "openai/gpt-5", "anthropic/*"],
  projectAvailable: true,
});
assert.deepEqual(scopedLinesNeedingResolution(fuzzyScope, miniCatalog), ["openai/gpt-5", "retired/model-x"], "both layers are checked in one request, without duplicates");
assert.deepEqual(scopedLinesNeedingResolution(normalizeScopedModelsResponse({ ...full, globalPatterns: ["anthropic/claude-haiku-5"], projectPatterns: null }), miniCatalog), [], "exact keys need no request");
const fuzzyMatched = scopedMatchedLines({ models: [{ ...miniCatalog[0], scopePattern: "openai/gpt-5" }], matchedPatterns: ["openai/gpt-5"] });
assert.deepEqual([...scopedMatchedLines({ models: [{ ...miniCatalog[1], scopePattern: "anthropic/*" }], matchedPatterns: ["anthropic/*", "anthropic/claude-h"] })], ["anthropic/*", "anthropic/claude-h"], "a line whose models an earlier line claimed still counts as matched");
assert.deepEqual(classifyScopedPatterns(["openai/gpt-5", "retired/model-x"], miniCatalog), { explicit: [], unknown: ["openai/gpt-5", "retired/model-x"], patterns: [] });
assert.deepEqual(classifyScopedPatterns(["openai/gpt-5", "retired/model-x"], miniCatalog, fuzzyMatched), { explicit: [], unknown: ["retired/model-x"], patterns: ["openai/gpt-5"] });
const fuzzyGlobal = createScopedEditorDraft({ scope: fuzzyScope, catalog: miniCatalog, target: "global", matched: fuzzyMatched });
assert.equal(fuzzyGlobal.mode, "patterns", "a fuzzy line opens in pattern mode instead of reading as unavailable");
assert.deepEqual(fuzzyGlobal.unknown, ["retired/model-x"]);
assert.deepEqual(fuzzyGlobal.savedPatterns, ["openai/gpt-5"]);
const fuzzyProject = createScopedEditorDraft({ scope: fuzzyScope, catalog: miniCatalog, target: "project", matched: fuzzyMatched });
assert.deepEqual(fuzzyProject.savedPatterns, ["openai/gpt-5", "anthropic/*"], "the inactive layer uses the same classification");
const fuzzyVisual = convertDraftToVisual(fuzzyProject, {
  catalog: miniCatalog,
  resolved: [{ ...miniCatalog[0], scopePattern: "openai/gpt-5" }, { ...miniCatalog[1], scopePattern: "anthropic/*" }],
  matched: new Set(["openai/gpt-5", "anthropic/*"]),
});
assert.deepEqual(fuzzyVisual.selected, ["retired/model-x", "openai/gpt-5-mini", "anthropic/claude-haiku-5"], "interleaved order is kept and the missing ID stays");
assert.deepEqual(fuzzyVisual.unknown, ["retired/model-x"]);
assert.deepEqual(scopedSaveDroppedPatterns(fuzzyVisual, buildScopedSaveRequest(fuzzyVisual)), ["openai/gpt-5", "anthropic/*"], "replacing the fuzzy line asks first");
const editedFuzzy = convertDraftToVisual({ ...fuzzyGlobal, patternsText: "openai/gpt-5\nretired/model-x" }, {
  catalog: miniCatalog, resolved: [{ ...miniCatalog[0], scopePattern: "openai/gpt-5" }], matched: new Set(["openai/gpt-5"]),
});
assert.deepEqual(editedFuzzy.selected, ["openai/gpt-5-mini", "retired/model-x"], "edited fuzzy lines resolve as patterns too");

// Draft preview: Pi starts with its saved default when the scope contains it,
// otherwise the first scoped model; explicit WebUI or --model overrides decide instead.
const scopeOrder = [miniCatalog[1], miniCatalog[0]];
assert.equal(scopedStartupModel({ scopedModels: scopeOrder, piDefault: { provider: "openai", modelId: "gpt-5-mini" }, modelSource: "pi" }), miniCatalog[0]);
assert.equal(scopedStartupModel({ scopedModels: scopeOrder, piDefault: { provider: "fake", modelId: "outside" }, modelSource: "pi" }), miniCatalog[1], "a default outside the scope falls back to the first scoped model");
assert.equal(scopedStartupModel({ scopedModels: scopeOrder, piDefault: null, modelSource: "none" }), miniCatalog[1]);
assert.equal(scopedStartupModel({ scopedModels: scopeOrder, piDefault: null, modelSource: "webui" }), null);
assert.equal(scopedStartupModel({ scopedModels: scopeOrder, piDefault: null, modelSource: "cli" }), null);
assert.equal(scopedStartupModel({ scopedModels: [], piDefault: { provider: "openai", modelId: "gpt-5-mini" }, modelSource: "pi" }), null, "without a scope the normal defaults apply");
assert.match(app, /function resolveDraftPreviewModel\(models = availableModels\) \{[\s\S]{0,400}scopedStartupModel\(\{[\s\S]{0,300}footerScopedModelScope\.models/, "the draft preview uses the resolved scope in Pi order");
assert.match(app, /onSaved\(scope, target\) \{[\s\S]{0,400}applyFooterScopedModelsResult\(serial, \{ scope \}\);[\s\S]{0,200}if \(!target\.tabId\) syncDraftPreviewState\(\);/, "a save updates the draft preview before the change event arrives");

// A tab keeps its ID across a workspace change; its cwd separates scope owners and in-flight GETs.
assert.notEqual(tabScopedModelsOwnerKeyFor("t1", "/work/a"), tabScopedModelsOwnerKeyFor("t1", "/work/b"));
assert.match(app, /function tabScopedModelsOwnerKey\(tabId\) \{\s*return tabScopedModelsOwnerKeyFor\(tabId, tabs\.find/);
assert.match(app, /case "webui_cwd_changed":[\s\S]{0,1200}changedTab\.cwd = event\.cwd;[\s\S]{0,300}refreshModels\(tabContext\)/, "a workspace change drops the old list and reloads it");
assert.notEqual(scopeSensitiveRequestKey("/api/scoped-models", { revision: 0, cwd: "/a" }), scopeSensitiveRequestKey("/api/scoped-models", { revision: 0, cwd: "/b" }));
assert.notEqual(scopeSensitiveRequestKey("/api/models?x=1", { revision: 0 }), scopeSensitiveRequestKey("/api/models?x=1", { revision: 1 }), "a scope save starts a new catalog request");
assert.notEqual(scopeSensitiveRequestKey("/api/tabs", { revision: 0 }), scopeSensitiveRequestKey("/api/tabs", { revision: 1 }), "a folder change cannot reuse the old tabs snapshot");
assert.match(app, /case "webui_cwd_changed":[\s\S]{0,950}scopedModelsRequestRevision \+= 1;[\s\S]{0,100}refreshTabs\(\)/);
assert.equal(scopeSensitiveRequestKey("/api/commands", { revision: 3, cwd: "/a" }), "", "other endpoints keep their coalescing");
assert.equal(scopeSensitiveRequestKey("/api/models-extra", { revision: 3 }), "");
assert.match(app, /function scopedModelsGetKey\(path, tabId\) \{\s*return scopeSensitiveRequestKey\(path, \{\s*revision: scopedModelsRequestRevision,/);
assert.match(app, /const requestKey = `\$\{scoped \? `\$\{activeTabGeneration\}:\$\{url\}` : url\}\$\{scopedModelsGetKey\(path, scoped \? tabId : null\)\}\$\{healthScopeSuffix\}`;/, "GET coalescing includes the scope revision and tab cwd");

// Clear selection never saves as "all models"; Use all and Inherit are explicit.
const cleared = { ...visual, selected: [] };
assert.match(buildScopedSaveRequest(cleared).error, /at least one model/);
assert.match(buildScopedSaveRequest({ ...cleared, target: "project" }).error, /Inherit Global/);
assert.deepEqual(buildScopedSaveRequest({ ...visual, target: "project" }, { action: "use-all", revision: "r" }).body, { target: "project", patterns: [], revision: "r" });
assert.deepEqual(buildScopedSaveRequest(visual, { action: "use-all", revision: "r" }).body, { target: "global", patterns: null, revision: "r" });
assert.deepEqual(buildScopedSaveRequest({ ...visual, target: "project" }, { action: "inherit", revision: "r" }).body, { target: "project", patterns: null, revision: "r" });
assert.ok(buildScopedSaveRequest(visual, { action: "inherit" }).error, "Global cannot inherit");
assert.deepEqual(buildScopedSaveRequest({ ...visual, selected: ["a/b", "a/b", "c/d"] }).body.patterns, ["a/b", "c/d"]);

// Reorder and toggles keep the cycle order predictable.
assert.deepEqual(moveScopedKey(["a", "b", "c"], "c", -1), ["a", "c", "b"]);
const unchanged = ["a", "b"];
assert.equal(moveScopedKey(unchanged, "a", -1), unchanged, "moving past the edge is a no-op");
assert.deepEqual(toggleScopedKeys(["b"], ["a", "b", "c"], true), ["b", "a", "c"]);
assert.deepEqual(toggleScopedKeys(["a", "b", "c"], ["b"], false), ["a", "c"]);

// Search spans provider, id and name, grouped by provider; large catalogs stay fast.
assert.deepEqual(filterScopedCatalog(catalog, "haiku").map((group) => group.provider), ["anthropic"]);
assert.deepEqual(filterScopedCatalog(catalog, "OPENAI").flatMap((group) => group.models.map((model) => model.id)), ["gpt-5"]);
const large = Array.from({ length: 5000 }, (_, index) => ({ provider: `p${index % 40}`, id: `model-${index}`, name: `Model ${index}` }));
const started = performance.now();
for (const query of ["model-49", "p3", "Model 4999", ""]) filterScopedCatalog(large, query);
assert.ok(performance.now() - started < 1500, "searching a 5000-model catalog should stay interactive");
const grouped = groupScopedCatalog(catalog);
assert.equal(filterScopedGroups(grouped, ""), grouped, "an empty query reuses the grouped catalog");
assert.deepEqual(filterScopedGroups(grouped, "haiku"), filterScopedCatalog(catalog, "haiku"));

// Browser wiring: unscoped pickers open the catalog, drafts keep choices local,
// the editor is reachable from every entry point and stale results are dropped.
const settings = await readFile(join(root, "public", "settings-workspace.mjs"), "utf8");
const worker = await readFile(join(root, "public", "service-worker.js"), "utf8");
assert.match(app, /from "\.\/scoped-models-editor\.mjs"/);
assert.match(worker, /"\/scoped-models-editor\.mjs"/, "the editor module must be cached for offline shells");
assert.match(app, /function setFooterModelPickerOpen\([\s\S]{0,400}footerScopedPickerMode\(\) === "unconfigured"[\s\S]{0,80}openModelCatalogPicker\(\)/);
assert.match(app, /async function refreshDraftModels\(draftContext\) \{\s*const serial = beginFooterScopedModelsLoad\(draftScopedModelsOwnerKey\(draftContext\)\);\s*const scopedRequest = api\("\/api\/scoped-models", \{ tabId: null/);
assert.match(app, /async function refreshModels\(tabContext = activeTabContext\(\)\) \{\s*if \(!tabContext\.tabId\) return;\s*const serial = beginFooterScopedModelsLoad\(tabScopedModelsOwnerKey/);
assert.match(app, /function applyFooterScopedModelsResult\(serial, \{ scope, error \} = \{\}\) \{\s*if \(serial !== footerScopedModelRequestSerial\) return false;/);
assert.match(app, /function footerScopedPickerMode\(\) \{\s*if \(footerScopedModelOwnerKey !== activeScopedModelsOwnerKey\(\)\) return "loading";/);
assert.match(app, /onSelect: draft \? item => \{\s*if \(!owner\.isCurrent\(\)\) return;\s*setActiveDraftSelection\(\{ model: item\.model \}\);/, "draft catalog choices stay on the draft until the first prompt");
assert.match(app, /case "scoped-models":\s*openScopedModelsEditor\(\);/);
assert.match(app, /id: "native:scoped-models"[^\n]*available: agentBackend !== "omp"[^\n]*run: \(\) => openScopedModelsEditor\(\)/);
assert.match(app, /event\?\.type === "scoped_models_changed"\) \{\s*scopedModelsRequestRevision \+= 1;\s*refreshScopedModelsAfterChange\(\);/, "a scope change must not join a GET started before the save");
assert.match(app, /method: "PUT", body, \.\.\.scopedModelsRequestOptions\(target\)/);
assert.match(settings, /\['models', 'resources', 'Model cycling', 'native:scoped-models'/);
assert.doesNotMatch(app, /editing remains TUI-only|full native scoped-models editor is still TUI-only/);

console.log("scoped-models-editor.test.mjs passed");
