import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { createSessionCatalogIndex, createSessionOrganization } from "../public/session-organization.mjs";
import { createSessionOrganizationSync } from "../public/session-organization-sync.mjs";
import { createSessionShelfState } from "../public/session-shelf-state.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [app, html, css, serviceWorker] = await Promise.all([
  readFile(join(root, "public", "app.js"), "utf8"),
  readFile(join(root, "public", "index.html"), "utf8"),
  readFile(join(root, "public", "styles.css"), "utf8"),
  readFile(join(root, "public", "service-worker.js"), "utf8"),
]);

assert.match(html, /id="mobileShellV2"/, "the flagged phone shell must have one root");
for (const route of ["chat", "sessions", "activity", "project"]) {
  assert.match(html, new RegExp(`data-mobile-route-button="${route}"`), `${route} must be a labelled bottom destination`);
}
assert.match(html, /id="mobileSessionsSearchInput"/, "Sessions must expose search");
assert.match(html, /id="mobileNewCurrentDirectoryButton"[\s\S]*id="mobileNewDirectoryButton"[\s\S]*id="mobileNewWorktreeButton"[\s\S]*id="mobileResumeSessionButton"/, "Sessions must retain the existing new/resume paths");
assert.match(html, /id="mobileProjectTopics"[\s\S]*data-mobile-project-topic="files"[\s\S]*data-mobile-project-topic="git"[\s\S]*data-mobile-project-topic="queue"[\s\S]*data-mobile-project-topic="workflows"/, "Project must provide all parity topics");
assert.match(html, /id="mobileLifecycleAnnouncer"[^>]*role="status"[^>]*aria-live="polite"[^>]*aria-atomic="true"/, "one atomic lifecycle announcer is required");
assert.match(html, /id="mobileShellIndicators"[^>]*role="group"/, "indicator refreshes must not create a second live region");
assert.match(html, /id="chat" class="chat" aria-live="polite"/, "desktop and legacy mobile must retain the canonical transcript live region");
assert.match(app, /if \(active\) elements\.chat\.removeAttribute\("aria-live"\);[\s\S]*?else elements\.chat\.setAttribute\("aria-live", "polite"\)/, "v2 must swap the transcript live region for its lifecycle announcer only while active");
assert.match(html, /id="mobileSurfaceBackButton"[^>]*hidden/, "surfaces need a visible Back control when child pages replace content");
assert.match(html, /id="mobileSurfaceCloseButton"/, "surfaces need a visible Close control");

for (const helper of ["mobileRenderSessions", "mobileRenderActivity", "mobileRenderProject", "mobileRenderMore", "mobileRenderActionSheet", "mobileRenderLifecycle", "installMobilePhoneExperience"]) {
  assert.match(app, new RegExp(`function ${helper}\\(`), `${helper} must implement a functional phone path`);
}
assert.match(app, /switchTab\(tabId\)/, "session selection must call canonical switchTab");
assert.match(app, /mobileCanonicalMountContent\(host, \["sidePanelSectionFiles"\]/, "Files must reuse its canonical node");
assert.match(app, /mobileCanonicalMountContent\(host, \["sidePanelSectionGit"\]/, "Git must reuse its canonical node");
assert.match(app, /mobileCanonicalMountContent\(host, \["sidePanelSectionQueue"\]/, "Queue must reuse its canonical node");
assert.match(app, /mobileCanonicalMountContent\(host, topic\[1\]/, "More must reuse canonical settings/action nodes");
assert.match(app, /await appConfirm\(\{ title: "Abort active run\?"/, "Abort must have visible tap-confirm parity");
assert.match(app, /elements\.optionsConversationModeButton\?\.click\(\)/, "voice entry must retain the existing action");
assert.match(app, /shellHistory\.write\(\{ state: \{ piMobileShellV2: true/, "route and sheet transitions must use the shared history owner");
assert.match(app, /if \(!commitMobileNavigation\(next\)\) return;/, "a failed history write must not update the rendered view");
assert.match(app, /document\.addEventListener\("keydown", \(event\) => \{[\s\S]*?event\.key !== "Escape"[\s\S]*?document\.querySelector\("dialog\[open\]"\)/, "Escape must share mobile Back handling without dismissing a surface under a native dialog");
assert.match(app, /projectTopics\?\.addEventListener\("keydown"[\s\S]*?"ArrowLeft"[\s\S]*?"Home"[\s\S]*?activateProjectTopic/, "Project tabs require arrow/Home/End keyboard activation");
assert.match(app, /function syncMobileShellInteractivity\([\s\S]*?layout\.inert = layoutObscured[\s\S]*?destination\.setAttribute\("role", "main"\)/, "full-screen destinations must inert the obscured layout and own the main landmark");
assert.match(app, /function restoreMobileSurfaceFocus\([\s\S]*?mobileSurfaceFocusReturn/, "closing a transient surface must restore its invoking control");
assert.match(app, /captureMobileSurfaceRenderFocus\([\s\S]*?restoreMobileSurfaceRenderFocus\(surface, surfaceFocusSnapshot\)/, "poll-driven surface rerenders must preserve focus");
assert.match(app, /event\.preventDefault\(\);\n      event\.stopPropagation\(\);\n      mobileBack\(\);/, "v2 Escape consumption must not reach legacy handlers");
assert.match(html, /id="mobileSessionsTitle" tabindex="-1"[\s\S]*id="mobileActivityTitle" tabindex="-1"[\s\S]*id="mobileProjectTitle" tabindex="-1"[\s\S]*id="mobileSurfaceTitle" tabindex="-1"/, "route and surface headings must be programmatically focusable");
assert.match(app, /mobilePresentation = value === "detailed" \? "detailed" : "essential"/, "Essential/Detailed is browser presentation state");
assert.match(app, /This does not enable compact-v1 or change transcript content/, "presentation must not mutate compact-v1 or transcript semantics");
assert.match(app, /mobileDismissedActivityKeys/, "completed activity can be dismissed without deleting session history");
function extractFunction(name) {
  const start = app.search(new RegExp(`^(?:async )?function ${name}\\(`, "m"));
  assert.ok(start >= 0, `Could not extract ${name} from public/app.js`);
  const end = app.indexOf("\n}", start);
  assert.ok(end > start, `Could not find end of ${name} in public/app.js`);
  return app.slice(start, end + 2);
}

const mobileRenderSessionsSource = extractFunction("mobileRenderSessions");
assert.match(
  mobileRenderSessionsSource,
  /projection = projectSessionSidebar\(\);[\s\S]*?populateSessionShelves\(mobileSessionShelves,[\s\S]*?projection,[\s\S]*?surface:\s*"mobile-v2"/,
  "mobile-v2 Sessions must project and populate through the shared sidebar shelves",
);
assert.match(
  extractFunction("renderTerminalTab"),
  /mobile-session-row is-\$\{mobileState\}[\s\S]*?mobile-session-select/,
  "mobile-v2 live rows must expose activity-state classes and mobile-session-select",
);
assert.match(
  extractFunction("renderTerminalTabGroupItem"),
  /mobile-session-row is-\$\{mobileState\}[\s\S]*?mobile-session-select/,
  "mobile-v2 grouped live rows must expose activity-state classes and mobile-session-select",
);

const mobileAttentionBehaviorSource = [
  "tabIndicator",
  "mobileTabActivityState",
  "sessionShelfRecord",
  "reconcileSessionShelves",
  "reportSessionShelfResult",
  "sidebarRows",
  "projectSessionSidebar",
  "sidebarItem",
  "sidebarGroupMapForSurface",
  "markSidebarRow",
  "renderTerminalTab",
  "renderPinnedSidebarItem",
  "populateSessionShelves",
  "mobileSessionMatchesQuery",
  "mobileRenderSessions",
].map(extractFunction).join("\n");

async function verifyMobileSessionsAttentionPriority(mode) {
  const shared = mode === "sync";
  const storageValues = new Map();
  const memoryStorage = {
    getItem: (key) => (storageValues.has(key) ? storageValues.get(key) : null),
    setItem: (key, value) => { storageValues.set(key, String(value)); },
  };
  const makeNode = (tag, className = "", text = "") => {
    const attributes = new Map();
    const classes = new Set(String(className || "").split(/\s+/).filter(Boolean));
    const node = {
      tagName: tag.toUpperCase(),
      textContent: text,
      dataset: {},
      children: [],
      get className() { return [...classes].join(" "); },
      set className(value) {
        classes.clear();
        for (const item of String(value || "").split(/\s+/).filter(Boolean)) classes.add(item);
      },
      classList: {
        add(...items) { for (const item of items) if (item) classes.add(item); },
        contains(item) { return classes.has(item); },
      },
      setAttribute(name, value) { attributes.set(name, String(value)); },
      getAttribute(name) { return attributes.has(name) ? attributes.get(name) : null; },
      append(...items) {
        for (const item of items) if (item && typeof item === "object") this.children.push(item);
      },
      replaceChildren(...items) {
        this.children.length = 0;
        this.append(...items);
      },
      addEventListener() {},
      contains() { return false; },
      querySelector(selector) {
        if (selector === ":scope > .terminal-tab-button") {
          return this.children.find((child) => child.classList?.contains("terminal-tab-button")) || null;
        }
        const targetClass = selector.startsWith(".") ? selector.slice(1) : "";
        if (!targetClass) return null;
        const queue = [...this.children];
        while (queue.length) {
          const current = queue.shift();
          if (current.classList?.contains(targetClass)) return current;
          if (Array.isArray(current.children)) queue.push(...current.children);
        }
        return null;
      },
      querySelectorAll() { return []; },
    };
    return node;
  };

  const tabSpecs = [
    { id: "t-pinned-input", title: "Pinned Blocker", cwd: "/proj/a", running: true, createdAt: 1, sessionId: "s-pinned-input", sessionFile: "/sessions/pinned-input.jsonl", pendingInput: 1, isWorking: false },
    { id: "t-pinned-working", title: "Pinned Worker", cwd: "/proj/b", running: true, createdAt: 2, sessionId: "s-pinned-working", sessionFile: "/sessions/pinned-working.jsonl", pendingInput: 0, isWorking: true },
    { id: "t-input-settled", title: "Woken Blocker", cwd: "/proj/c", running: true, createdAt: 3, sessionId: "s-input-settled", sessionFile: "/sessions/input-settled.jsonl", pendingInput: 1, isWorking: true },
    { id: "t-working-settled", title: "Woken Agent", cwd: "/proj/d", running: true, createdAt: 4, sessionId: "s-working-settled", sessionFile: "/sessions/working-settled.jsonl", pendingInput: 0, isWorking: true },
    { id: "t-runner-settled", title: "Woken Runner", cwd: "/proj/e", running: true, createdAt: 5, sessionId: "s-runner-settled", sessionFile: "/sessions/runner-settled.jsonl", pendingInput: 0, isWorking: false, runner: { status: "running", label: "dev" } },
    { id: "t-workflow-settled", title: "Woken Workflow", cwd: "/proj/f", running: true, createdAt: 6, sessionId: "s-workflow-settled", sessionFile: "/sessions/workflow-settled.jsonl", pendingInput: 0, isWorking: false, workflows: 1 },
    { id: "t-idle-settled", title: "Quiet Settled", cwd: "/proj/g", running: true, createdAt: 7, sessionId: "s-idle-settled", sessionFile: "/sessions/idle-settled.jsonl", pendingInput: 0, isWorking: false },
  ];
  for (const tab of tabSpecs) {
    tab.organizationTarget = { kind: "saved", sessionId: tab.sessionId, path: tab.sessionFile };
  }

  let sync = null;
  const sessionOrganization = createSessionOrganization({ storage: memoryStorage });
  const sessionShelfState = createSessionShelfState({ storage: memoryStorage });
  const orgContext = {
    boot: "boot-1",
    catalogId: "cat1.mobile",
    workspaceId: "ws-init",
    initialWorkspaceId: "ws-init",
    activationGeneration: 1,
    revision: 5,
    status: "ready",
    readOnly: false,
    errorCode: null,
    sourceNamedWorkspaceId: null,
    sourceNamedRevisionId: null,
  };

  if (shared) {
    const serverRecords = [
      { kind: "saved", sessionId: "s-pinned-input", path: "/sessions/pinned-input.jsonl", revision: 2, place: "top", pinOrder: 2 },
      { kind: "saved", sessionId: "s-pinned-working", path: "/sessions/pinned-working.jsonl", revision: 2, place: "settled", pinOrder: 1, mark: { boot: "boot-1", serial: 0, at: 100 } },
      { kind: "saved", sessionId: "s-input-settled", path: "/sessions/input-settled.jsonl", revision: 1, place: "settled", pinOrder: null, mark: { boot: "boot-1", serial: 0, at: 100 } },
      { kind: "saved", sessionId: "s-working-settled", path: "/sessions/working-settled.jsonl", revision: 1, place: "settled", pinOrder: null, mark: { boot: "boot-1", serial: 0, at: 100 } },
      { kind: "saved", sessionId: "s-runner-settled", path: "/sessions/runner-settled.jsonl", revision: 1, place: "settled", pinOrder: null, mark: { boot: "boot-1", serial: 0, at: 100 } },
      { kind: "saved", sessionId: "s-workflow-settled", path: "/sessions/workflow-settled.jsonl", revision: 1, place: "settled", pinOrder: null, mark: { boot: "boot-1", serial: 0, at: 100 } },
      { kind: "saved", sessionId: "s-idle-settled", path: "/sessions/idle-settled.jsonl", revision: 1, place: "settled", pinOrder: null, mark: { boot: "boot-1", serial: 0, at: 100 } },
    ];
    sync = createSessionOrganizationSync({
      api: async () => ({
        ok: true,
        data: {
          ...orgContext,
          unchanged: false,
          records: serverRecords,
          excludedSavedIdentities: [],
        },
      }),
      storage: memoryStorage,
    });
    sync.applyOrganizationContext(orgContext, { fetch: false });
    await sync.refresh({ full: true, reason: "test-init" });
  } else {
    const refFor = (tab) => ({ sessionId: tab.sessionId, path: tab.sessionFile, tabId: `${tab.id}@${tab.createdAt}`, boot: "boot-1" });
    const byId = Object.fromEntries(tabSpecs.map((tab) => [tab.id, tab]));
    sessionOrganization.pin(refFor(byId["t-pinned-working"]));
    sessionOrganization.settle(refFor(byId["t-pinned-working"]), { boot: "boot-1", serial: 0, activityAt: 100, keepPin: true });
    sessionOrganization.pin(refFor(byId["t-pinned-input"]));
    for (const id of ["t-input-settled", "t-working-settled", "t-runner-settled", "t-workflow-settled", "t-idle-settled"]) {
      const tab = byId[id];
      sessionOrganization.settle(refFor(tab), { boot: "boot-1", serial: 0, activityAt: 100 });
      sessionShelfState.settle({ id: tab.id, identity: JSON.stringify([tab.createdAt, tab.sessionFile]), state: "idle", completionSerial: 0 });
    }
  }

  try {
    const listNode = makeNode("div", "mobile-sessions-list");
    const statusNode = makeNode("p", "mobile-sessions-status");
    const closeAllButton = { disabled: false };
    const searchInput = { value: "" };
    let lastShelfUpdate = null;
    let storedExpanded = { working: true, settled: false };

    const sandbox = vm.createContext({
      createSessionCatalogIndex,
      sessionOrganization,
      sessionOrganizationSync: sync,
      sessionShelfState,
      tabs: tabSpecs,
      savedSessions: [],
      deletedSessionPaths: new Set(),
      draftConversations: { activeId: null, list: () => [] },
      activeTabId: "t-idle-settled",
      activeTabGeneration: 1,
      activeSubagentTerminalId: null,
      startupViewReady: true,
      historyBoot: "",
      historyStatus: "ready",
      openTerminalTabGroupKey: null,
      mobileSessionShelves: null,
      mobileSidebarMenu: { refresh() {} },
      activeSidebarRenderSurface: "default",
      activeSidebarRenderCatalogIndex: null,
      sidebarProjection: null,
      settledSessionIds: new Set(),
      tabSeenCompletionSerials: new Map(),
      SIDEBAR_SECTION_LABELS: { top: "", working: "Working", settled: "Settled" },
      sidebarGroups: new Map(),
      sidebarGroupsBySurface: new Map(),
      document: { activeElement: null },
      make: makeNode,
      sessionMenuIcon: () => makeNode("span", "menu-icon"),
      isWorkspaceOrganizationSupported: () => shared,
      getWorkspaceOrganizationContext: () => (shared ? orgContext : null),
      currentSidebarOrganizationScopeKey: () => "boot-1|cat1.mobile|ws-init|1",
      sidebarBoot: () => "boot-1",
      organizationTargetForTab: (tab) => tab.organizationTarget || null,
      organizationTargetForSaved: () => null,
      tabSessionPath: (tab) => tab.sessionFile || "",
      tabSessionIdForCatalog: (tab) => tab.sessionId || "",
      sessionRefForTab: (tab) => ({ sessionId: tab.sessionId, path: tab.sessionFile, tabId: `${tab.id}@${tab.createdAt}`, boot: "boot-1" }),
      sessionRefForSaved: () => null,
      sessionActivityAt: () => 100,
      visibleSavedSessions: () => [],
      sidebarConversationReplaced: () => false,
      activityForTab: (tab) => ({ isWorking: Boolean(tab.isWorking), completionSerial: 0, status: tab.isWorking ? "working" : "idle" }),
      tabPendingBlockerCount: (tab) => tab.pendingInput || 0,
      tabAppRunnerRunningRun: (tab) => tab.runner || null,
      terminalAppRunnerLabel: (run) => run?.label || "",
      tabConversationModeActive: () => false,
      tabConversationMode: () => ({}),
      tabWorkflowModeActive: () => false,
      workflowRunningCountForTab: (id) => tabSpecs.find((tab) => tab.id === id)?.workflows || 0,
      threadDisplayTitle: (title) => title || "Untitled",
      mobileTabCwdLabel: (tab) => tab.cwd || "",
      sidebarStateLabel: (tab) => (tab.pendingInput ? "input" : tab.isWorking ? "working" : "idle"),
      tabGroupTitle: (cwd) => cwd || "",
      draftDisplayTitle: () => "Draft",
      applyStyledTooltip: () => {},
      terminalTabTooltip: () => "",
      appendTerminalTabContent: (button) => { button.append(makeNode("span", "terminal-tab-title-row")); },
      terminalTabMeta: () => "",
      createTerminalTabActions: () => makeNode("div", "terminal-tab-actions"),
      usesSessionShelves: () => true,
      shouldRenderTerminalTabGroup: () => false,
      renderSavedSessions: () => 0,
      renderSidebarOrganizationNotices: () => null,
      mobileWidgetAreaUnmount: () => {},
      mobileCanonicalUnmount: () => {},
      mobileShellElement: (id) => ({
        mobileSessionsList: listNode,
        mobileSessionsStatus: statusNode,
        mobileSessionsCloseAllButton: closeAllButton,
        mobileSessionsSearchInput: searchInput,
      }[id] || null),
      captureScopedControlContinuity: () => null,
      restoreScopedControlContinuity: () => {},
      terminalTabControlKey: () => "",
      installMobileSidebarMenu: () => {},
      tabCwdGroups: () => tabSpecs.map((tab) => ({ key: tab.cwd, cwd: tab.cwd, tabs: [tab] })),
      subagentTerminalViewGroups: () => [],
      getSidebarExpandedSections: () => ({ ...storedExpanded }),
      setSidebarSectionExpanded: (section, value) => { storedExpanded[section] = value; },
      mobileSetText: (node, value) => { node.textContent = value; },
      isMobileSessionsRouteVisible: () => true,
      updateTerminalTabGroupOpenState: () => {},
      syncSidebarMenuTriggerStates: () => {},
      runPendingSidebarFocus: () => {},
      addEvent: () => {},
      createSessionShelves: () => ({
        element: makeNode("div", "session-shelves"),
        slots: {
          top: makeNode("div", "session-shelf-body session-shelf-top"),
          working: makeNode("div", "session-shelf-body"),
          settled: makeNode("div", "session-shelf-body"),
        },
        scrollPositions: () => ({ top: 0, working: 0, settled: 0 }),
        restoreScrollPositions: () => {},
        update(payload) { lastShelfUpdate = payload; },
      }),
    });
    sandbox.sidebarGroupsBySurface.set("default", sandbox.sidebarGroups);
    vm.runInContext(mobileAttentionBehaviorSource, sandbox);

    sandbox.mobileRenderSessions();

    const shelves = sandbox.mobileSessionShelves;
    const topRows = shelves.slots.top.children;
    const workingRows = shelves.slots.working.children;
    const settledRows = shelves.slots.settled.children;

    assert.deepEqual(
      topRows.map((row) => row.dataset.tabId),
      ["t-pinned-input", "t-pinned-working", "t-input-settled"],
      `${mode}: mobile-v2 top shelf must keep pins newest-first and wake pending input above stale settlement and running work`,
    );
    assert.deepEqual(
      workingRows.map((row) => row.dataset.tabId),
      ["t-working-settled", "t-runner-settled", "t-workflow-settled"],
      `${mode}: mobile-v2 Working shelf must surface running agent, app-runner, and workflow tabs over stale settlement`,
    );
    assert.deepEqual(
      settledRows.map((row) => row.dataset.tabId),
      ["t-idle-settled"],
      `${mode}: idle settled sessions must remain in Settled`,
    );

    const rowById = new Map([...topRows, ...workingRows, ...settledRows].map((row) => [row.dataset.tabId, row]));
    for (const blockedId of ["t-pinned-input", "t-input-settled"]) {
      const row = rowById.get(blockedId);
      assert.ok(row.classList.contains("mobile-session-row") && row.classList.contains("is-blocked"), `${mode}: ${blockedId} must expose mobile-session-row.is-blocked`);
      assert.ok(row.querySelector(".mobile-session-select"), `${mode}: ${blockedId} must expose .mobile-session-select`);
    }
    for (const runningId of ["t-pinned-working", "t-working-settled", "t-runner-settled", "t-workflow-settled"]) {
      const row = rowById.get(runningId);
      assert.ok(row.classList.contains("mobile-session-row") && row.classList.contains("is-running"), `${mode}: ${runningId} must expose mobile-session-row.is-running`);
      assert.ok(row.querySelector(".mobile-session-select"), `${mode}: ${runningId} must expose .mobile-session-select`);
    }
    for (const pinnedId of ["t-pinned-input", "t-pinned-working"]) {
      const row = rowById.get(pinnedId);
      assert.ok(row.classList.contains("terminal-tab-pinned"), `${mode}: ${pinnedId} must preserve pinned row styling`);
      assert.match(row.querySelector(":scope > .terminal-tab-button")?.getAttribute("aria-label") || "", /^Pinned, /, `${mode}: ${pinnedId} must preserve Pinned accessible name`);
      assert.ok(sandbox.sidebarProjection.byKey.get(`tab:${pinnedId}`)?.pin > 0, `${mode}: ${pinnedId} must preserve pin order in projection`);
    }
    assert.equal(lastShelfUpdate?.counts?.working, 3, `${mode}: mobile-v2 Working count must match unpinned active runs`);
    assert.equal(lastShelfUpdate?.counts?.settled, 1, `${mode}: mobile-v2 Settled count must match remaining settled tabs`);
    assert.match(statusNode.textContent, /3 working/, `${mode}: mobile-v2 status summary must surface active working count`);

    if (!shared) {
      const pinnedWorkingEntry = sessionOrganization.entry({ sessionId: "s-pinned-working", path: "/sessions/pinned-working.jsonl" });
      assert.ok(pinnedWorkingEntry?.pin > 0, "legacy: waking a pinned working tab must preserve its pin");
      assert.equal(pinnedWorkingEntry?.place, "top", "legacy: waking a settled working tab must clear stale settlement");
      assert.equal(sessionOrganization.entry({ sessionId: "s-input-settled", path: "/sessions/input-settled.jsonl" })?.place, "top", "legacy: pending input must wake stale settlement");
    }

    storedExpanded = { working: false, settled: false };
    searchInput.value = "Woken Agent";
    sandbox.mobileRenderSessions();
    assert.equal(lastShelfUpdate?.expanded?.working, true, `${mode}: searching for a running session must expand Working on mobile-v2`);
    assert.deepEqual(shelves.slots.working.children.map((row) => row.dataset.tabId), ["t-working-settled"], `${mode}: search must keep matching running session in Working`);
    assert.deepEqual(shelves.slots.top.children.map((row) => row.dataset.tabId), [], `${mode}: non-matching top sessions must be filtered out`);
  } finally {
    sync?.dispose();
  }
}

await verifyMobileSessionsAttentionPriority("sync");
await verifyMobileSessionsAttentionPriority("legacy");
assert.match(app, /const badgeLabels = \{[\s\S]*?button\.setAttribute\("aria-label", badgeLabel \? `\$\{base\}, \$\{badgeLabel\}` : base\)/, "destination names must describe the actual badge semantics");
assert.match(app, /tabPendingBlockerCount\(tab\)/, "Activity must consume canonical blocker state");
assert.match(app, /workflowRunningCountForTab\(tab\.id\)/, "Activity must consume canonical workflow state");
assert.match(app, /tabAppRunnerRunningRun\(tab\)/, "Activity must consume canonical app-runner state");
assert.match(app, /installMobilePhoneExperience\(\);/, "the phone shell must be installed at boot");

assert.match(css, /html\[data-mobile-shell="v2"\] \.mobile-shell-v2/, "mobile CSS must be root scoped");
assert.match(css, /--mobile-control-size:\s*40px;[\s\S]*?html\[data-mobile-shell="v2"\][\s\S]*?min-height:\s*var\(--mobile-control-size\)/, "phone v2 targets must use the selected 40px floor");
assert.match(css, /env\(safe-area-inset-bottom\)/, "bottom controls must honor safe areas");
assert.match(css, /data-mobile-presentation="essential"/, "Essential presentation must use progressive disclosures");
assert.match(css, /html\[data-mobile-shell="v2"\] body\.mobile-keyboard-open \.widget-area,[\s\S]*?\.composer-actions-button \{ display: block !important; \}/, "v2 keyboard mode must keep run widgets and the actions entry available");
assert.match(css, /@media \(prefers-reduced-motion: reduce\)/, "reduced-motion behavior is required");
assert.match(css, /@media \(forced-colors: active\)/, "forced-color affordances are required");

console.log("mobile-phone-experience-static.test.mjs passed");
