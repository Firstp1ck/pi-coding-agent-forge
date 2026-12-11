import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createTabScopedRegistry } from "../public/tab-scoped-state.mjs";
import { createGitFooterController } from "../public/git-footer-controller.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// 1. Unit tests for createTabScopedRegistry()
{
  const registry = createTabScopedRegistry();
  assert.equal(registry.size(), 0);
  assert.equal(registry.registeredCount(), 0);

  // Returns passed collection directly for ergonomic inline declarations.
  const mapA = registry.register(new Map());
  const setB = registry.register(new Set());
  assert.ok(mapA instanceof Map);
  assert.ok(setB instanceof Set);
  assert.equal(registry.size(), 2);

  // Duplicate registration of the exact same collection without options is idempotent.
  assert.equal(registry.register(mapA), mapA);
  assert.equal(registry.registeredCount(), 2);

  // Custom object supporting delete()+forEach() (no keys())
  const forEachStore = new Map();
  const customForEachCollection = registry.register({
    delete: (id) => forEachStore.delete(id),
    forEach: (fn) => forEachStore.forEach(fn),
  });
  assert.equal(typeof customForEachCollection.delete, "function");

  // Custom object with retire(tabId)
  const customRetired = [];
  registry.register({
    retire(tabId) {
      customRetired.push(tabId);
    },
  });

  // Custom object with retireMissing(liveTabIds)
  const bulkPruneSnapshots = [];
  registry.register({
    retireMissing(liveIds) {
      bulkPruneSnapshots.push([...liveIds].sort());
    },
  });

  // Disposer callback receiving (tabId, liveSet)
  const disposerCalls = [];
  registry.register((tabId, liveSet) => {
    disposerCalls.push({ tabId, live: liveSet ? [...liveSet].sort() : null });
  });

  // Timer map disposer via registerTimers()
  const clearedTimers = [];
  const timerMap = registry.registerTimers(new Map(), (handle) => clearedTimers.push(handle));

  // Map with onDelete hook (e.g. localStorage persistence)
  const persistedDeletes = [];
  const persistedMap = registry.register(new Map(), {
    onDelete(tabId, value) {
      persistedDeletes.push({ tabId, value });
    },
  });

  assert.equal(registry.registeredCount(), 8);

  // Populate live and stale tab IDs.
  mapA.set("tab-live", "keep");
  mapA.set("tab-stale", "drop");
  setB.add("tab-live");
  setB.add("tab-stale");
  forEachStore.set("tab-live", 1);
  forEachStore.set("tab-stale", 2);
  timerMap.set("tab-live", "timer-live");
  timerMap.set("tab-stale", "timer-stale");
  persistedMap.set("tab-live", ["hello"]);
  persistedMap.set("tab-stale", ["bye"]);

  // Seed seenLiveTabIds with a tab that only has disposer-backed state (not in any Map/Set).
  const initialRetired = registry.retireMissing(["tab-live", "tab-disposer-only"]);
  assert.deepEqual(initialRetired, ["tab-stale"]);
  assert.equal(mapA.has("tab-stale"), false);
  assert.equal(mapA.get("tab-live"), "keep");
  assert.equal(setB.has("tab-stale"), false);
  assert.equal(setB.has("tab-live"), true);
  assert.equal(forEachStore.has("tab-stale"), false);
  assert.equal(forEachStore.get("tab-live"), 1);
  assert.deepEqual(clearedTimers, ["timer-stale"], "timer handles for retired tabs must be cleared");
  assert.equal(timerMap.has("tab-stale"), false);
  assert.equal(timerMap.get("tab-live"), "timer-live", "live timers must not be cleared");
  assert.deepEqual(persistedDeletes, [{ tabId: "tab-stale", value: ["bye"] }]);
  assert.deepEqual(customRetired, ["tab-stale"]);
  assert.deepEqual(bulkPruneSnapshots, [["tab-disposer-only", "tab-live"]]);
  assert.deepEqual(disposerCalls, [{ tabId: "tab-stale", live: ["tab-disposer-only", "tab-live"] }]);

  // Next call drops tab-disposer-only: previously tracked live IDs must still trigger disposers.
  const secondRetired = registry.retireMissing(["tab-live"]);
  assert.deepEqual(secondRetired, ["tab-disposer-only"]);
  assert.deepEqual(customRetired, ["tab-stale", "tab-disposer-only"]);
  assert.deepEqual(disposerCalls.at(-1), { tabId: "tab-disposer-only", live: ["tab-live"] });

  // Repeated retirement with the same live set is an idempotent no-op for disposers/collections.
  const thirdRetired = registry.retireMissing(["tab-live"]);
  assert.deepEqual(thirdRetired, []);
  assert.equal(clearedTimers.length, 1);
  assert.equal(persistedDeletes.length, 1);
  assert.equal(customRetired.length, 2);

  // Explicit single-tab retire() clears all entries and ignores empty/non-string IDs.
  assert.equal(registry.retire(""), false);
  assert.equal(registry.retire(null), false);
  assert.equal(registry.retire("tab-live"), true);
  assert.equal(mapA.size, 0);
  assert.equal(setB.size, 0);
  assert.equal(forEachStore.size, 0);
  assert.equal(timerMap.size, 0);
  assert.deepEqual(clearedTimers, ["timer-stale", "timer-live"]);
  assert.equal(persistedMap.size, 0);
  assert.equal(persistedDeletes.length, 2);

  // Explicit knownTabIds parameter lets callers retire IDs not stored in any collection.
  const explicitKnownRetired = registry.retireMissing([], ["tab-external"]);
  assert.deepEqual(explicitKnownRetired, ["tab-external"]);
  assert.equal(customRetired.at(-1), "tab-external");
}

// 2. Invalid target rejection (fail-fast TypeError)
{
  const registry = createTabScopedRegistry();
  for (const invalid of [null, undefined, "tab-1", 42, true, {}, [], { delete() {} }]) {
    assert.throws(
      () => registry.register(invalid),
      TypeError,
      `register(${String(invalid)}) must throw TypeError`,
    );
  }
  for (const invalidTimerTarget of [null, undefined, new Set(), {}, { delete() {}, keys() {} }]) {
    assert.throws(
      () => registry.registerTimers(invalidTimerTarget),
      TypeError,
      `registerTimers(${String(invalidTimerTarget)}) must throw TypeError`,
    );
  }
}

// 3. Per-disposer error isolation (remaining entries still retire)
{
  const isolatedErrors = [];
  const safeRegistry = createTabScopedRegistry({
    onError(error, tabId) {
      isolatedErrors.push({ message: error.message, tabId });
    },
  });
  const afterFailureMap = safeRegistry.register(new Map([["tab-bad", "stale"], ["tab-ok", "live"]]));
  safeRegistry.register(() => {
    throw new Error("boom-disposer");
  });
  const secondAfterFailureMap = safeRegistry.register(new Map([["tab-bad", "stale-2"], ["tab-ok", "live-2"]]));

  safeRegistry.retireMissing(["tab-ok"]);
  assert.equal(afterFailureMap.has("tab-bad"), false);
  assert.equal(secondAfterFailureMap.has("tab-bad"), false, "later collections must still retire after a disposer throws");
  assert.equal(secondAfterFailureMap.get("tab-ok"), "live-2");
  assert.deepEqual(isolatedErrors, [{ message: "boom-disposer", tabId: null }]);

  // Without onError, errors still isolate cleanup of later entries and then rethrow.
  const strictRegistry = createTabScopedRegistry();
  strictRegistry.register(() => {
    throw new Error("strict-boom");
  });
  const cleanedDespiteThrow = strictRegistry.register(new Map([["tab-x", 1]]));
  assert.throws(() => strictRegistry.retire("tab-x"), /strict-boom/);
  assert.equal(cleanedDespiteThrow.has("tab-x"), false, "entry after failing disposer must still be cleaned before rethrowing");
}

// 4. Audit public/app.js: verify previously leaked AND previously hand-deleted collections
//    are registered with registerTabScoped / registerTabScopedTimers, while global/closing maps
//    are NOT mistakenly registered (negative controls).
{
  const appSource = await readFile(path.join(root, "public", "app.js"), "utf8");

  assert.match(
    appSource,
    /import \{ createTabScopedRegistry \} from "\.\/tab-scoped-state\.mjs";/,
    "app.js should import createTabScopedRegistry from ./tab-scoped-state.mjs",
  );
  assert.match(
    appSource,
    /function syncTabMetadata\(nextTabs = \[\]\) \{[\s\S]*?tabScopedState\.retireMissing\(liveIds\);/,
    "syncTabMetadata should retire missing tabs via tabScopedState.retireMissing(liveIds)",
  );

  // Extract every actual registerTabScoped(...) / registerTabScopedTimers(...) call expression.
  const registrationCalls = [];
  const callStartPattern = /\bregisterTabScoped(?:Timers)?\(/g;
  for (const match of appSource.matchAll(callStartPattern)) {
    let depth = 0;
    let end = match.index + match[0].length - 1;
    for (let i = end; i < appSource.length; i++) {
      const ch = appSource[i];
      if (ch === "(") depth += 1;
      else if (ch === ")") {
        depth -= 1;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }
    const lineStart = appSource.lastIndexOf("\n", match.index) + 1;
    registrationCalls.push(appSource.slice(lineStart, end));
  }

  function isRegisteredInApp(name) {
    const word = new RegExp(`\\b${name}\\b`);
    return registrationCalls.some((callText) => word.test(callText));
  }

  const previouslyLeaked = [
    "promptHistoryByTab",
    "latestQueuedMessagesByTab",
    "userBashByTab",
    "userBashQueuesByTab",
    "actionEntrySeenKeysByTab",
    "actionEntryAnimationPrimedTabs",
    "lastUserPromptByTab",
    "promptRoutingTabs",
    "toolBoundaryRunEpochByTab",
    "sessionSummaryGenerationByTab",
    "threadActivationOrder",
    "commandCatalogRefreshesByTab",
    "btwWidgetDismissedIdsByTab",
    "subagentLaunchSlotReloadTabs",
    "samplingParametersDrafts",
    "contextUsageUnknownAfterCompactionByTab",
    "todoProgressWidgetExpandedByTab",
    "todoProgressGoalByTab",
    "todoProgressSignatureByTab",
    "releaseNpmOutputExpandedByTab",
    "workflowTerminalScrollByTab",
    "gitWorkflowMessageLoadsByTab",
    "mobileDismissedActivityKeys",
    "clearBlockedTabNotificationKeys",
    "agentDoneNotificationKeys",
    "suppressPendingAgentDoneNotificationsForTab",
    "removeSubagentTerminalViewsForParent",
    "supervisorEventCursors",
    "supervisorRetiredEpochs",
    "supervisorGapWarnings",
    "supervisorContinuityRefreshes",
  ];

  const previouslyHandDeleted = [
    "tabActivities",
    "tabSeenCompletionSerials",
    "autoRetryingTabs",
    "actionFeedbackByTab",
    "skillUsageByTab",
    "featureCategoryByTab",
    "featureDecisionOutputByTab",
    "tabMessagesCache",
    "tabTranscriptDomCache",
    "widgetsByTab",
    "conversationModeByTab",
    "workflowModeByTab",
    "workflowModeTogglePendingByTab",
    "workflowInspectorByTab",
    "workflowInspectorSelectionByTab",
    "workflowInspectorMinimizedByTab",
    "workflowSubprocessMinimizedByTab",
    "workflowOverlayMinimizedByTab",
    "compactThinkingDisclosureStateByTab",
    "remoteMicConsentTabs",
    "gitWorkflowsByTab",
    "commandCatalogsByTab",
    "tabStateCache",
    "tabStatsCache",
    "tabWorkspaceCache",
    "sessionSummaryByTab",
  ];

  for (const name of [...previouslyLeaked, ...previouslyHandDeleted]) {
    assert.ok(isRegisteredInApp(name), `${name} must be registered with tabScopedState in public/app.js`);
  }

  // Audit public/git-footer-controller.mjs: verify the 6 extracted gitFooter*ByTab collections
  // are registered with the injected tabScopedState and retire cleanly on tab close.
  const gitFooterSource = await readFile(path.join(root, "public", "git-footer-controller.mjs"), "utf8");
  assert.match(
    appSource,
    /createGitFooterController\(\{[\s\S]*?\btabScopedState\b/,
    "app.js must inject tabScopedState into createGitFooterController",
  );
  const extractedGitFooterCollections = [
    "gitFooterPayloadRefreshInFlightByTab",
    "gitFooterPayloadStateByTab",
    "gitFooterPayloadSettlementTimersByTab",
    "gitFooterPayloadRequestSerialByTab",
    "gitFooterSyncInFlightByTab",
    "gitFooterPiCalibrationInFlightByTab",
  ];
  for (const name of extractedGitFooterCollections) {
    assert.match(
      gitFooterSource,
      new RegExp(`const\\s+${name}\\s*=\\s*registerScoped(?:Timers)?\\(`),
      `${name} must be registered with tabScopedState inside public/git-footer-controller.mjs`,
    );
  }
  {
    const registry = createTabScopedRegistry();
    const cleared = [];
    const controller = createGitFooterController({
      tabScopedState: registry,
      setTimer: () => 42,
      clearTimer: (id) => cleared.push(id),
      isAlive: (ctx) => ctx?.tabId === "tab-keep",
    });
    const s = controller.state;
    s.payloadRefreshInFlightByTab.add("tab-drop");
    s.payloadRefreshInFlightByTab.add("tab-keep");
    s.payloadStateByTab.set("tab-drop", { phase: "waiting", error: "" });
    s.payloadStateByTab.set("tab-keep", { phase: "ready", error: "" });
    s.payloadSettlementTimersByTab.set("tab-drop", 42);
    s.payloadSettlementTimersByTab.set("tab-keep", 99);
    s.payloadRequestSerialByTab.set("tab-drop", 3);
    s.payloadRequestSerialByTab.set("tab-keep", 4);
    s.syncInFlightByTab.add("tab-drop");
    s.syncInFlightByTab.add("tab-keep");
    s.piCalibrationInFlightByTab.add("tab-drop");
    s.piCalibrationInFlightByTab.add("tab-keep");

    registry.retireMissing(["tab-keep"]);
    assert.equal(s.payloadRefreshInFlightByTab.has("tab-drop"), false);
    assert.equal(s.payloadStateByTab.has("tab-drop"), false);
    assert.equal(s.payloadSettlementTimersByTab.has("tab-drop"), false);
    assert.equal(s.payloadRequestSerialByTab.has("tab-drop"), false);
    assert.equal(s.syncInFlightByTab.has("tab-drop"), false);
    assert.equal(s.piCalibrationInFlightByTab.has("tab-drop"), false);
    assert.deepEqual(cleared, [42], "retired tab settlement timer must be cleared once");
    assert.equal(s.payloadRefreshInFlightByTab.has("tab-keep"), true);
    assert.equal(s.payloadStateByTab.get("tab-keep")?.phase, "ready");
    assert.equal(s.payloadSettlementTimersByTab.get("tab-keep"), 99);
    assert.equal(s.payloadRequestSerialByTab.get("tab-keep"), 4);
    assert.equal(s.syncInFlightByTab.has("tab-keep"), true);
    assert.equal(s.piCalibrationInFlightByTab.has("tab-keep"), true);
  }

  // Negative controls: non-tab-keyed / mid-close maps must NOT be registered for tab retirement.
  for (const excluded of [
    "draftSelectionsById",
    "draftSubmissions",
    "draftGitPanelByCwd",
    "closingTerminalTabIds",
    "terminalCustomGroups",
  ]) {
    assert.equal(
      isRegisteredInApp(excluded),
      false,
      `negative control: ${excluded} must NOT be registered with tabScopedState`,
    );
  }

  // Ensure promptHistoryByTab and lastUserPromptByTab are never reassigned to untracked Map instances.
  assert.doesNotMatch(
    appSource,
    /\bpromptHistoryByTab\s*=\s*new Map\(/,
    "promptHistoryByTab must mutate in place rather than replacing the registered Map reference",
  );
  assert.doesNotMatch(
    appSource,
    /\blastUserPromptByTab\s*=\s*new Map\(/,
    "lastUserPromptByTab must mutate in place rather than replacing the registered Map reference",
  );
}

console.log("tab-scoped-state tests passed");
