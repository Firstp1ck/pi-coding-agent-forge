import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relativePath) => readFile(path.join(root, relativePath), "utf8");
const [html, app, css] = await Promise.all([
  read("public/index.html"),
  read("public/app.js"),
  read("public/styles.css"),
]);

function extractFunction(source, name) {
  const match = new RegExp(`^(?:async )?function ${name}\\(`, "m").exec(source);
  assert.ok(match, `expected function ${name} in public/app.js`);
  const start = match.index;
  const parenStart = source.indexOf("(", start);
  let parenDepth = 0;
  let paramEnd = -1;
  for (let i = parenStart; i < source.length; i += 1) {
    if (source[i] === "(") parenDepth += 1;
    else if (source[i] === ")") {
      parenDepth -= 1;
      if (parenDepth === 0) { paramEnd = i; break; }
    }
  }
  assert.ok(paramEnd > start, `unterminated parameter list for ${name}`);
  const braceStart = source.indexOf("{", paramEnd);
  assert.ok(braceStart > paramEnd, `missing body for ${name}`);
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;
  let escaped = false;
  for (let i = braceStart; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (inLineComment) {
      if (ch === "\n") inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === "*" && next === "/") { inBlockComment = false; i += 1; }
      continue;
    }
    if (escaped) { escaped = false; continue; }
    if (inSingle) {
      if (ch === "\\") escaped = true;
      else if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === "\\") escaped = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inTemplate) {
      if (ch === "\\") escaped = true;
      else if (ch === "`") inTemplate = false;
      continue;
    }
    if (ch === "/" && next === "/") { inLineComment = true; i += 1; continue; }
    if (ch === "/" && next === "*") { inBlockComment = true; i += 1; continue; }
    if (ch === "'") { inSingle = true; continue; }
    if (ch === '"') { inDouble = true; continue; }
    if (ch === "`") { inTemplate = true; continue; }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`unterminated function ${name}`);
}

const actionStart = html.indexOf('<div class="terminal-sidebar-actions"');
const actionEnd = html.indexOf("</div>", actionStart);
const saveButton = html.indexOf('id="workspaceSaveButton"', actionStart);
assert.ok(actionStart >= 0 && saveButton > actionStart && saveButton < actionEnd, "Save workspace must be a header action");
assert.match(html, /workspaceSaveButton[\s\S]*?aria-label="Save workspace"/, "Save workspace must be labelled");
const saveTooltip = app.match(/applyStyledTooltip\(elements\.workspaceSaveButton,[\s\S]*?\);/)?.[0];
assert.ok(saveTooltip, "Save workspace must use the shared styled tooltip owner");
assert.doesNotMatch(saveTooltip, /floating: false/, "Save workspace must escape clipped sidebar ancestors");
assert.match(css, /\[data-tooltip-floating="true"\]::after[^}]*display: none !important/, "Shared tooltips must suppress duplicate pseudo tooltips");

const saveFlow = extractFunction(app, "saveWebuiWorkspace");
const refreshWorkspacesFlow = extractFunction(app, "refreshSavedWorkspaces");
const loadFlow = extractFunction(app, "loadWebuiWorkspace");
const deleteFlow = extractFunction(app, "deleteWebuiWorkspace");
const hydrateActiveFlow = extractFunction(app, "hydrateLoadedWorkspaceActiveTab");
const installGroupsFlow = extractFunction(app, "installLoadedWorkspaceGroups");
const closeAllFlow = extractFunction(app, "closeAllTerminalTabs");
const closeTabsFlow = extractFunction(app, "closeTerminalTabs");
const applyClosedFlow = extractFunction(app, "applyClosedTabs");
const initTabsFlow = extractFunction(app, "initializeTabs");
const emptyStart = extractFunction(app, "renderEmptyStartState");
const loadDialogFlow = extractFunction(app, "renderWorkspaceLoadDialog");
const replacementTabRowFlow = extractFunction(app, "workspaceReplacementTabRow");
const saveCurrentDecisionFlow = extractFunction(app, "workspaceSaveCurrentDecision");
const retireClosedFlow = extractFunction(app, "retireClosedWorkspaceTabContexts");
const canSaveFlow = extractFunction(app, "canSaveCurrentWorkspace");
const autoDraftBlockFlow = extractFunction(app, "renderAutomaticDraftBlock");
const switchWarningsFlow = extractFunction(app, "workspaceSwitchWarningLines");
const recoverableDraftFlow = extractFunction(app, "formatRecoverableDraftTextForUser");
const reportDraftStorageErrorFlow = extractFunction(app, "reportDraftStorageError");

assert.match(saveFlow, /api\("\/api\/workspaces", \{ method: "POST", body, scoped: false \}\)/, "Save must use an unscoped workspace API call");
assert.match(refreshWorkspacesFlow, /api\("\/api\/workspaces", \{ scoped: false \}\)/, "Workspace list must use an unscoped API call");
assert.match(deleteFlow, /method: "DELETE", scoped: false/, "Delete must use an unscoped API call");
assert.match(saveFlow, /appConfirm\(\{[\s\S]*?confirmLabel: "Overwrite"/, "Duplicate saves must use the existing confirmation modal");

assert.match(loadFlow, /\/api\/workspaces\/\$\{encodeURIComponent\(workspaceId\)\}\/load/, "Load must call the workspace load endpoint");
assert.match(loadFlow, /scoped: false/, "Load must be unscoped");
assert.ok(loadFlow.indexOf("await refreshTabs();") < loadFlow.indexOf("installLoadedWorkspaceGroups"), "Tabs must refresh before restored groups are installed");
assert.match(loadFlow, /await hydrateLoadedWorkspaceActiveTab\(data\.activeTabId\)/, "Load must hydrate the restored active tab even when refreshTabs selected it already");
assert.match(loadFlow, /settleUndoToast\(/, "Load must show a bounded restore summary");
assert.match(loadFlow, /addEvent\(/, "Load must record restore warnings/events");

assert.match(hydrateActiveFlow, /connectEvents\(tabContext\);[\s\S]*?await refreshAll\(tabContext\)/, "A restored tab already selected by refreshTabs must still connect events and hydrate session state");
assert.match(installGroupsFlow, /terminalCustomGroups = new Map\(\);[\s\S]*?nextTerminalCustomGroupId\(\)[\s\S]*?persistTerminalCustomGroups\(\)/, "Restored groups must replace stale groups, use local ids, and persist");
assert.match(app, /const TERMINAL_CUSTOM_GROUPS_STORAGE_KEY = "pi-webui-terminal-custom-groups-v1"/, "The existing custom-group storage key must remain unchanged");
assert.match(app, /const savedWorkspacePanel = !tabs\.length \? renderSavedWorkspacePicker\(\) : null/, "The saved-workspace picker must be dashboard-only at zero tabs");
assert.match(app, /label: "Workspace: Save"/, "The command palette must offer workspace save when tabs exist");
assert.match(app, /label: "Workspace: Load…"/, "The command palette must offer workspace load when no tabs exist");
assert.match(closeAllFlow, /allowEmpty: true/, "Close all must permit the planned zero-tab workspace-load state");
assert.match(closeTabsFlow, /applyClosedTabs\(/, "Closing tabs must use the shared closed-tab cleanup");
assert.match(applyClosedFlow, /if \(!tabs\.length\) setWorkspaceDashboardCollapsed\(false, \{ persist: false \}\)/, "Closing all tabs must reveal the workspace picker dashboard");
assert.match(initTabsFlow, /if \(!loadedTabs\.length\)[\s\S]*?refreshSavedWorkspaces\(\)/, "Empty startup must retain saved workspace discovery without requiring a folder choice");

assert.match(emptyStart, /title: "Load workspace"[\s\S]*?description: "Restore a saved thread constellation"[\s\S]*?openWorkspaceLoadPicker/, "The empty-start card must offer a labelled saved-workspace picker action");
assert.match(html, /id="workspaceLoadDialog"[\s\S]*?aria-labelledby="workspaceLoadDialogTitle"/, "The saved-workspace picker must use a labelled dialog");
assert.match(html, /id="workspaceReplaceDialog"[\s\S]*?workspaceReplaceCurrentTabsList[\s\S]*?workspaceReplaceSaveName[\s\S]*?Load without saving[\s\S]*?Save &amp; load/, "The replacement dialog must expose current tabs, a save name, and explicit discard/save choices");
assert.match(loadDialogFlow, /Loading saved workspaces…[\s\S]*?workspace-load-dialog-retry[\s\S]*?No saved workspaces yet[\s\S]*?loadWebuiWorkspace[\s\S]*?workspace-load-dialog-item-delete danger[\s\S]*?deleteWebuiWorkspace[\s\S]*?workspaceLoadDialogCloseButton\?\.focus/, "The dialog picker must render loading, retry/error, empty, load, and destructive delete states while preserving focus after deletion");
assert.match(loadDialogFlow, /const result = await loadWebuiWorkspace[\s\S]*?result === "cancelled"[\s\S]*?openWorkspaceLoadPicker[\s\S]*?result === "error"[\s\S]*?focusReturn\.focus/, "Cancelled and failed picker loads must restore a usable keyboard destination");
assert.match(replacementTabRowFlow, /tabIndicator\(tab\)[\s\S]*?tab\.id === activeTabId[\s\S]*?normalizeDisplayPath\(tab\.cwd/, "The replacement dialog must identify each current tab's activity, active state, and cwd");
assert.match(saveCurrentDecisionFlow, /replaceOpenTabs: true[\s\S]*?groups: workspaceGroupsForSave\(\)[\s\S]*?activeTabId/, "Save-and-load must send only UI-owned group and active-tab metadata");
assert.match(app, /workspaceReplaceDiscardButton[\s\S]*?replaceOpenTabs: true, discardCurrent: true/, "Discard-and-load must require its own explicit dialog action");
assert.match(loadFlow, /const decision = await chooseWorkspaceReplacement[\s\S]*?const requestBody = buildWorkspaceLoadBody\([\s\S]*?Object\.keys\(requestBody\)\.length[\s\S]*?body: requestBody/, "Workspace loading must build contract-compliant request bodies while keeping legacy zero-tab loads empty");
assert.match(loadFlow, /workspace with that name already exists[\s\S]*?confirmLabel: "Overwrite & load"[\s\S]*?overwrite: true/, "Duplicate save-and-load names must confirm overwrite before retrying");
assert.match(loadFlow, /data\.closedIds[\s\S]*?retireClosedWorkspaceTabContexts\(closedIds\)/, "The client must reconcile closed tabs on load");
assert.match(loadFlow, /data\.savedCurrent\?\.workspaces/, "Legacy save-and-load responses must still reconcile saved-current workspaces");
assert.match(loadFlow, /data\.savedAutomaticDraft[\s\S]*?Previous workspace saved to Automatic draft in Load workspace/, "Automatic-save loads must tell the user where to find the saved draft");
assert.match(loadFlow, /partialClosedIds[\s\S]*?retireClosedWorkspaceTabContexts\(partialClosedIds\)/, "Partial load failures must reconcile only confirmed closures and recover state");
assert.match(loadFlow, /isWorkspaceContextConflictCode\(code\)[\s\S]*?refreshTabs\(\)[\s\S]*?refreshSavedWorkspaces/, "Context and competing switch conflicts must refresh authoritative state without blind retries");
assert.match(retireClosedFlow, /clearAttachments[\s\S]*?composerStore\.clearTab[\s\S]*?projectFiles\.forgetTab[\s\S]*?removeSubagentTerminalViewsForParent/, "Workspace replacement must retire per-tab client state along with closed tabs");

// Scoped workspace organization & automatic-draft contract assertions
assert.match(html, /id="workspaceReplaceAutoSaveNotice"[\s\S]*?id="workspaceReplaceWarnings"[\s\S]*?id="workspaceReplaceSwitchButton"/, "Replacement dialog must include automatic-save notice, switch warnings, and switch button without a name prompt");
assert.match(canSaveFlow, /isWorkspaceOrganizationSupported\(\)[\s\S]*?isWorkspaceOrganizationDegraded\(\)[\s\S]*?hasLocalWorkspaceDrafts\(\)[\s\S]*?hasSharedWorkspaceChoices\(\)/, "Explicit workspace save must allow draft-only, closed Unsettled, and pinned workspaces while blocking degraded storage");
assert.match(autoDraftBlockFlow, /Automatic draft[\s\S]*?outside named workspaces/, "Automatic draft must be rendered distinctly outside the named workspaces list");
assert.match(app, /AUTOMATIC_WORKSPACE_SLOT_ID/, "Automatic draft loads must target the automatic_draft slot");
assert.match(switchWarningsFlow, /closeWarningLines[\s\S]*?unsaved terminal/, "Workspace switches must preserve active-work and unsaved-terminal warnings");
assert.match(app, /event\?\.type === "webui_workspace_loaded"[\s\S]*?handleWorkspaceLoadedEvent[\s\S]*?event\?\.type === "webui_workspace_saved"[\s\S]*?handleWorkspaceSavedEvent[\s\S]*?event\?\.type === "webui_tab_closing" && event\?\.reason === "workspace_switch"[\s\S]*?handleWorkspaceSwitchTabClosingEvent/, "Event stream must handle workspace load, save, and workspace_switch tab closures");
assert.match(app, /function registerWorkspaceOrganizationListener\(/, "app.js must expose registerWorkspaceOrganizationListener hook");
assert.match(app, /function setSharedWorkspacePresenceProvider\(/, "app.js must expose setSharedWorkspacePresenceProvider hook");
assert.match(app, /function adoptWorkspaceOrganizationContext\(/, "app.js must expose adoptWorkspaceOrganizationContext hook");
assert.match(recoverableDraftFlow, /workspaceDraftStore\.getRecoverableTextSnapshot\(\)/, "Recoverable draft formatter must collect workspace draft recovery snapshots");
assert.match(reportDraftStorageErrorFlow, /formatRecoverableDraftTextForUser\(\)[\s\S]*?draft-storage-recovery[\s\S]*?Recoverable unsent draft text/, "Storage errors must keep unsent draft text accessible and recoverable in the UI");
assert.match(app, /event\.key === WORKSPACE_DRAFT_STORAGE_KEY[\s\S]*?mergeExternalStorageChange/, "Split panes must reconcile scoped draft storage changes without clobbering edits");

assert.match(css, /body\.terminal-tabs-left \.terminal-sidebar-actions \{[\s\S]*?grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/, "The left tab layout must provide four action slots");
assert.match(css, /\.workspace-saved-workspaces/, "Saved-workspace picker styles must be scoped");
assert.match(css, /\.workspace-load-dialog,[\s\S]*?\.workspace-replace-dialog/, "Workspace loading and replacement dialogs must have scoped styles");
assert.match(css, /\.workspace-replace-current-tabs-list[\s\S]*?max-height:[\s\S]*?overflow: auto/, "The replacement tab disclosure must remain bounded and scrollable");
assert.match(css, /\.workspace-load-dialog-item-actions button \{ flex: 1 1 7rem; min-height: 44px; \}/, "Picker load and delete actions must remain touch-friendly on narrow layouts");
assert.match(css, /\.workspace-replace-dialog menu button \{ flex: 1 1 9rem; min-height: 44px; \}/, "Replacement decisions must remain touch-friendly on narrow layouts");
assert.match(css, /@media \(max-width: 720px\)[\s\S]*?\.workspace-saved-workspace-actions button \{ flex: 1 1 7rem; min-height: 44px; \}/, "Saved-workspace actions must stay touch-friendly on narrow layouts");

console.log("workspace-save-load-static.test.mjs passed");
