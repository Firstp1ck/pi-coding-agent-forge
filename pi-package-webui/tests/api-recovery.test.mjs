import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import {
  DEFAULT_GET_API_TIMEOUT_MS,
  HEALTH_PROBE_TIMEOUT_MS,
  createApiTimeoutError,
  createBoundedFetchSignal,
  isAbortError,
  isApiTimeoutError,
  readJsonBodyWithDeadline,
  resolveApiTimeoutMs,
} from "../public/api-recovery.mjs";
import { createSessionContext } from "../public/session-context.mjs";
import { scopeSensitiveRequestKey } from "../public/scoped-models-editor.mjs";
import {
  evaluateBootObservation,
  evaluateSidebarContextTransition,
  isStaleHealthProbeResult,
  sidebarCatalogKey,
  sidebarContextScopeKey,
} from "../public/sidebar-context-policy.mjs";
import { normalizeWorkspaceOrganizationContext } from "../public/workspace-draft-store.mjs";

const appSource = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");

function extractTopLevelFunction(source, name) {
  const start = source.search(new RegExp(`^(?:async )?function ${name}\\(`, "m"));
  assert.ok(start >= 0, `expected function ${name} in public/app.js`);
  const end = source.indexOf("\n}", start);
  assert.ok(end > start, `expected closing brace for function ${name}`);
  return source.slice(start, end + 2);
}

test("resolveApiTimeoutMs applies default GET/HEAD deadline, preserves mutation semantics, and honors overrides", () => {
  assert.equal(resolveApiTimeoutMs(), DEFAULT_GET_API_TIMEOUT_MS);
  assert.equal(resolveApiTimeoutMs({ method: "GET" }), DEFAULT_GET_API_TIMEOUT_MS);
  assert.equal(resolveApiTimeoutMs({ method: "get" }), DEFAULT_GET_API_TIMEOUT_MS);
  assert.equal(resolveApiTimeoutMs({ method: "HEAD" }), DEFAULT_GET_API_TIMEOUT_MS);
  assert.equal(resolveApiTimeoutMs({ method: "POST" }), 0);
  assert.equal(resolveApiTimeoutMs({ method: "PUT" }), 0);
  assert.equal(resolveApiTimeoutMs({ method: "PATCH" }), 0);
  assert.equal(resolveApiTimeoutMs({ method: "DELETE" }), 0);
  assert.equal(resolveApiTimeoutMs({ method: "GET", timeoutMs: 30_000 }), 30_000);
  assert.equal(resolveApiTimeoutMs({ method: "POST", timeoutMs: 4_000 }), 4_000);
  assert.equal(resolveApiTimeoutMs({ method: "GET", timeoutMs: 0 }), 0);
  assert.equal(resolveApiTimeoutMs({ method: "GET", timeoutMs: null }), 0);
  assert.equal(resolveApiTimeoutMs({ method: "GET", timeoutMs: false }), 0);
});

test("createBoundedFetchSignal times out, classifies error, and cleans up caller abort listeners", async () => {
  let added = 0;
  let removed = 0;
  const caller = new AbortController();
  const origAdd = caller.signal.addEventListener.bind(caller.signal);
  const origRemove = caller.signal.removeEventListener.bind(caller.signal);
  caller.signal.addEventListener = (...args) => {
    added += 1;
    return origAdd(...args);
  };
  caller.signal.removeEventListener = (...args) => {
    removed += 1;
    return origRemove(...args);
  };

  const bounded = createBoundedFetchSignal({ timeoutMs: 25, signal: caller.signal });
  assert.equal(added, 1);
  assert.equal(bounded.didTimeout(), false);
  assert.equal(bounded.didCallerAbort(), false);

  await new Promise((resolve) => {
    bounded.signal.addEventListener("abort", resolve, { once: true });
  });

  assert.equal(bounded.didTimeout(), true);
  assert.equal(bounded.didCallerAbort(), false);
  assert.equal(isApiTimeoutError(bounded.timeoutError()), true);
  assert.equal(isApiTimeoutError(bounded.signal.reason), true);
  assert.equal(isAbortError(bounded.timeoutError()), false);

  bounded.cleanup();
  bounded.cleanup();
  assert.equal(removed, 1, "cleanup must remove caller listener exactly once");
});

test("createBoundedFetchSignal propagates caller abort immediately and clears timeout timer", () => {
  let scheduled = 0;
  let cleared = 0;
  const caller = new AbortController();
  const bounded = createBoundedFetchSignal({
    timeoutMs: 10_000,
    signal: caller.signal,
    setTimeout: () => {
      scheduled += 1;
      return 42;
    },
    clearTimeout: (handle) => {
      assert.equal(handle, 42);
      cleared += 1;
    },
  });

  assert.equal(scheduled, 1);
  const abortReason = new DOMException("User typed again", "AbortError");
  caller.abort(abortReason);

  assert.equal(bounded.signal.aborted, true);
  assert.equal(bounded.signal.reason, abortReason);
  assert.equal(bounded.didCallerAbort(), true);
  assert.equal(bounded.didTimeout(), false);
  assert.equal(cleared, 1, "caller abort must clear pending timeout timer");
  bounded.cleanup();
  assert.equal(cleared, 1);
});

test("createBoundedFetchSignal handles pre-aborted caller signals without scheduling timers", () => {
  let scheduled = 0;
  const caller = new AbortController();
  caller.abort(new DOMException("Pre-aborted", "AbortError"));
  const bounded = createBoundedFetchSignal({
    timeoutMs: 5_000,
    signal: caller.signal,
    setTimeout: () => {
      scheduled += 1;
      return 1;
    },
  });
  assert.equal(scheduled, 0);
  assert.equal(bounded.signal.aborted, true);
  assert.equal(bounded.didCallerAbort(), true);
  assert.equal(bounded.didTimeout(), false);
  bounded.cleanup();
});

test("readJsonBodyWithDeadline escapes .catch(() => ({})) when timeout fires during stalled body read", async () => {
  const bounded = createBoundedFetchSignal({ timeoutMs: 25 });
  // Simulate a response whose headers resolved, but whose json() promise hangs forever
  // without observing the request AbortSignal.
  const stalledResponse = {
    json: () => new Promise(() => {}),
  };

  try {
    await assert.rejects(
      () => readJsonBodyWithDeadline(stalledResponse, {
        signal: bounded.signal,
        didTimeout: bounded.didTimeout,
        timeoutMs: bounded.timeoutMs,
        timeoutError: bounded.timeoutError,
      }),
      (error) => isApiTimeoutError(error) && error.timeoutMs === 25,
    );
  } finally {
    bounded.cleanup();
  }
});

test("readJsonBodyWithDeadline propagates caller abort and cleans up abort listener on normal JSON", async () => {
  const caller = new AbortController();
  let removed = 0;
  const origRemove = caller.signal.removeEventListener.bind(caller.signal);
  caller.signal.removeEventListener = (...args) => {
    removed += 1;
    return origRemove(...args);
  };

  const parsed = await readJsonBodyWithDeadline(
    { json: async () => ({ ok: true, count: 3 }) },
    { signal: caller.signal },
  );
  assert.deepEqual(parsed, { ok: true, count: 3 });
  assert.equal(removed, 1, "abort listener must be detached after normal JSON read");

  // Non-JSON / empty body still returns {} when not aborted.
  const fallback = await readJsonBodyWithDeadline(
    { json: async () => { throw new SyntaxError("Unexpected end of JSON input"); } },
    { signal: caller.signal },
  );
  assert.deepEqual(fallback, {});

  // Caller abort during body read rejects instead of returning {}.
  const stalled = readJsonBodyWithDeadline(
    { json: () => new Promise(() => {}) },
    { signal: caller.signal },
  );
  const reason = new DOMException("Cancelled", "AbortError");
  caller.abort(reason);
  await assert.rejects(() => stalled, (error) => isAbortError(error) && error === reason);
});

test("readJsonBodyWithDeadline cancels unlocked response stream when signal is already aborted", async () => {
  const caller = new AbortController();
  caller.abort(createApiTimeoutError(50));
  let cancelled = false;
  let jsonCalled = false;
  const response = {
    body: {
      locked: false,
      cancel: async () => { cancelled = true; },
    },
    json: () => {
      jsonCalled = true;
      return Promise.resolve({ ok: true });
    },
  };
  await assert.rejects(
    () => readJsonBodyWithDeadline(response, { signal: caller.signal }),
    (error) => isApiTimeoutError(error),
  );
  assert.equal(cancelled, true);
  assert.equal(jsonCalled, false);
});

test("a folder change starts a fresh tabs snapshot and model requests while old responses are pending", async () => {
  const pending = [];
  const context = vm.createContext({
    activeTabId: "tab", activeTabGeneration: 1, tabs: [{ id: "tab", cwd: "/a" }],
    scopedModelsRequestRevision: 0, scopeSensitiveRequestKey, inFlightGetRequests: new Map(),
    scopedApiPath: path => path,
    apiUncached: path => new Promise(resolve => pending.push({ path, resolve })),
  });
  for (const name of ["scopedModelsGetKey", "api"]) vm.runInContext(extractTopLevelFunction(appSource, name), context);
  const refresh = () => Promise.all([
    context.api("/api/tabs", { scoped: false }), context.api("/api/models"), context.api("/api/scoped-models"),
  ]);
  const old = refresh();
  context.tabs[0].cwd = "/b";
  context.scopedModelsRequestRevision++;
  const fresh = refresh();
  const concurrent = refresh();
  assert.equal(pending.length, 6, "only concurrent requests for the same workspace should share a response");
  pending[0].resolve("old tabs");
  for (const request of pending.slice(3)) request.resolve("new");
  assert.deepEqual(await fresh, ["new", "new", "new"]);
  assert.deepEqual(await concurrent, await fresh);
  for (const request of pending.slice(1, 3)) request.resolve("old");
  assert.deepEqual(await old, ["old tabs", "old", "old"]);
  assert.equal(context.inFlightGetRequests.size, 0);
});

test("app.js api() + apiUncached() evict hung GET dedup entries on header and body timeouts and retry cleanly", async () => {
  const apiCode = [
    extractTopLevelFunction(appSource, "api"),
    extractTopLevelFunction(appSource, "apiUncached"),
  ].join("\n");

  const offlineCalls = [];
  const fetchCalls = [];
  let mode = "hang-headers";

  const context = vm.createContext({
    AbortController,
    DOMException,
    URL,
    Promise,
    Error,
    Map,
    Set,
    setTimeout,
    clearTimeout,
    window: { location: { origin: "http://127.0.0.1:8765", pathname: "/", search: "", assign() {} } },
    resolveApiTimeoutMs: ({ method, timeoutMs }) => resolveApiTimeoutMs({ method, timeoutMs, defaultGetTimeoutMs: 30 }),
    createBoundedFetchSignal,
    readJsonBodyWithDeadline,
    isApiTimeoutError,
    isAbortError,
    activeTabId: "tab-1",
    activeTabGeneration: 1,
    inFlightGetRequests: new Map(),
    scopedModelsGetKey: () => "",
    scopedApiPath: (path, tabId) => `${path}?tab=${tabId}`,
    setBackendOffline: (offline, err) => offlineCalls.push({ offline, err }),
    fetch: (url, init) => {
      fetchCalls.push({ url, init });
      if (mode === "hang-headers") {
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(init.signal.reason), { once: true });
        });
      }
      if (mode === "hang-body") {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => new Promise(() => {}),
        });
      }
      if (mode === "slow-45ms") {
        return new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            resolve({ ok: true, status: 200, json: async () => ({ ok: true, data: { slow: true } }) });
          }, 45);
          init.signal?.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(init.signal.reason);
          }, { once: true });
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, data: { attempt: fetchCalls.length } }),
      });
    },
  });

  vm.runInContext(apiCode, context);

  // 1. Stalled headers: two concurrent callers share 1 fetch, both reject with timeout, dedup map evicts.
  const first = context.api("/api/state");
  const second = context.api("/api/state");
  assert.equal(fetchCalls.length, 1, "overlapping GET calls must deduplicate");
  assert.equal(context.inFlightGetRequests.size, 1);

  await assert.rejects(() => first, (error) => isApiTimeoutError(error));
  await assert.rejects(() => second, (error) => isApiTimeoutError(error));
  assert.equal(context.inFlightGetRequests.size, 0, "timed-out GET must be evicted from inFlightGetRequests");
  assert.equal(
    offlineCalls.some((entry) => entry.offline === true),
    false,
    "single GET timeout must not falsely mark the entire backend offline",
  );

  // Retry immediately issues a fresh request and succeeds.
  mode = "ok";
  const recovered = await context.api("/api/state");
  assert.equal(fetchCalls.length, 2);
  assert.equal(recovered.data.attempt, 2);
  assert.equal(context.inFlightGetRequests.size, 0);

  // 2. Stalled body read: headers succeed, body stalls past 30ms deadline -> rejects with timeout + evicts.
  mode = "hang-body";
  await assert.rejects(
    () => context.api("/api/messages"),
    (error) => isApiTimeoutError(error),
  );
  assert.equal(context.inFlightGetRequests.size, 0, "body-read timeout must evict dedup entry");

  // Retry succeeds with a fresh request.
  mode = "ok";
  const recoveredMessages = await context.api("/api/messages");
  assert.equal(recoveredMessages.ok, true);

  // 3. Per-call timeoutMs override allows intentionally slow GET (> default 30ms).
  mode = "slow-45ms";
  const slowResult = await context.api("/api/app-runners", { timeoutMs: 200 });
  assert.deepEqual(slowResult, { ok: true, data: { slow: true } });

  // 4. POST mutations stay on separate timeout semantics (not aborted by 30ms GET default, never auto-retried).
  const beforePostCount = fetchCalls.length;
  const postResult = await context.api("/api/prompt", { method: "POST", body: { message: "hello" } });
  assert.deepEqual(postResult, { ok: true, data: { slow: true } });
  assert.equal(fetchCalls.length, beforePostCount + 1, "POST must never auto-retry");
});

test("app.js handleSessionStreamError parses /api/health bootIdentity and times out stalled probes", async () => {
  const fnSource = [
    "syncTabPolling",
    "getWorkspaceOrganizationContext",
    "browserRetiredBootSets",
    "isBrowserBootRetired",
    "retireBrowserBoot",
    "recordBrowserOnlineObservation",
    "captureBrowserContextRequestToken",
    "evaluateIncomingBrowserBoot",
    "isStaleBrowserHealthFailure",
    "handleSessionStreamError",
  ].map((name) => extractTopLevelFunction(appSource, name)).join("\n");
  const bootIdentities = [];
  const offlineCalls = [];
  const events = [];
  let pollingSyncs = 0;

  let healthBehavior = "new-boot";
  const context = vm.createContext({
    AbortController,
    Promise,
    Error,
    Map,
    Set,
    setTimeout,
    clearTimeout,
    HEALTH_PROBE_TIMEOUT_MS: 30,
    createBoundedFetchSignal,
    readJsonBodyWithDeadline,
    evaluateBootObservation,
    isStaleHealthProbeResult,
    sidebarContextScopeKey,
    sessionStreamState: "open",
    workspaceOrganizationContext: null,
    serverBootIdentity: "",
    historyBoot: "",
    retiredWorkspaceOrganizationBoots: new Set(),
    retiredServerBootIdentities: new Set(),
    highestSidebarActivationByCatalog: new Map(),
    browserBootObservationSeq: 0,
    browserContextObservationSeq: 0,
    browserOnlineObservationSeq: 0,
    attentionScheduler: { sync() { pollingSyncs += 1; } },
    historyVersionWatcher: { sync() { pollingSyncs += 1; } },
    streamOutputController: { flush() {}, cancel() {} },
    flushNormalStreamRenders() {},
    fallbackStreamDerivedOutput() {},
    compactOutputActive: () => false,
    compactLiveScheduler: { flushNow() {} },
    addEvent: (msg, level) => events.push({ msg, level }),
    noteServerBootIdentity: (id) => {
      bootIdentities.push(id);
      if (context.serverBootIdentity && context.serverBootIdentity !== id) {
        context.retireBrowserBoot(context.serverBootIdentity);
      }
      context.serverBootIdentity = id;
      context.browserBootObservationSeq += 1;
      context.browserContextObservationSeq += 1;
      context.recordBrowserOnlineObservation();
    },
    backendOffline: false,
    setBackendOffline: (offline, error) => {
      context.backendOffline = Boolean(offline);
      offlineCalls.push({ offline, error });
    },
    fetch: (_url, init) => {
      if (healthBehavior === "new-boot") {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ ok: true, bootIdentity: "boot-restarted-2" }),
        });
      }
      if (healthBehavior === "retired-boot") {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ ok: true, bootIdentity: "boot-retired-1" }),
        });
      }
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal.reason), { once: true });
      });
    },
  });

  vm.runInContext(fnSource, context);

  // Fast external restart: /api/health returns 200 immediately with a new bootIdentity.
  context.handleSessionStreamError();
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.deepEqual(bootIdentities, ["boot-restarted-2"]);
  assert.equal(offlineCalls.some((c) => c.offline === true), false);
  assert.equal(context.sessionStreamState, "error");
  assert.ok(pollingSyncs >= 2, "stream error must sync both tab polling schedulers");

  // Stalled /api/health probe times out within HEALTH_PROBE_TIMEOUT_MS and marks backend offline.
  healthBehavior = "hang";
  context.handleSessionStreamError();
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(offlineCalls.length, 1);
  assert.equal(offlineCalls[0].offline, true);
  assert.equal(isApiTimeoutError(offlineCalls[0].error), true);
  assert.ok(HEALTH_PROBE_TIMEOUT_MS >= 1000, "production health probe timeout should be >= 1s");

  // Retired boot from /api/health must be rejected by evaluateIncomingBrowserBoot without clearing offline state.
  context.retireBrowserBoot("boot-retired-1");
  healthBehavior = "retired-boot";
  context.handleSessionStreamError();
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.deepEqual(bootIdentities, ["boot-restarted-2"]);
  assert.equal(context.backendOffline, true);
  assert.equal(offlineCalls.length, 1);
});

test("app.js handleEvent syncs bootIdentity and handles webui_tab_closing, webui_cwd_change_failed, and pi_stdin_error", async () => {
  const fnSource = [
    "getWorkspaceOrganizationContext",
    "isWorkspaceOrganizationSupported",
    "browserRetiredBootSets",
    "isBrowserBootRetired",
    "retireBrowserBoot",
    "recordBrowserOnlineObservation",
    "evaluateIncomingBrowserOrganizationContext",
    "isSidebarOrganizationShared",
    "handleSidebarOrganizationStreamGreeting",
    "handleSessionHistoryStreamGreeting",
    "syncTabPolling",
    "handleEvent",
  ].map((name) => extractTopLevelFunction(appSource, name)).join("\n");

  const bootIdentities = [];
  const diagnostics = [];
  const events = [];
  let streamClosed = 0;
  let streamCancelled = 0;
  let runIndicatorCleared = 0;
  let refreshTabsCalls = 0;
  let refreshStateCalls = 0;
  let refreshFooterCalls = 0;
  let resetUiCalls = 0;
  let reconnectCalls = 0;
  let refreshAllCalls = 0;
  let pollingSyncs = 0;
  let tabAClosedOnServer = false;

  const context = vm.createContext({
    Promise,
    Set,
    Map,
    setTimeout,
    performance: { now: () => 10_000 },
    document: {
      documentElement: { dataset: {} },
      querySelector: () => null,
    },
    evaluateSidebarContextTransition,
    normalizeWorkspaceOrganizationContext,
    sidebarCatalogKey,
    sessionStreamState: "connecting",
    workspaceOrganizationContext: null,
    sessionOrganizationSync: null,
    serverBootIdentity: "",
    historyBoot: "",
    activeWorkspaceSwitchState: null,
    pendingExternalBootReconcile: false,
    retiredWorkspaceOrganizationBoots: new Set(),
    retiredServerBootIdentities: new Set(["boot-sse-retired"]),
    highestSidebarActivationByCatalog: new Map(),
    browserBootObservationSeq: 0,
    browserContextObservationSeq: 0,
    browserOnlineObservationSeq: 0,
    attentionScheduler: { sync() { pollingSyncs += 1; } },
    historyVersionWatcher: { sync() { pollingSyncs += 1; } },
    dispatchTranscriptStreamEvent: () => false,
    flushTranscriptStreamBarrier: () => {},
    eventHasTabActivityPayload: () => false,
    eventMayAffectSkillUsage: () => false,
    handleGitWorkflowFallbackLifecycleEvent: () => false,
    eventTargetsActiveTab: (event) => !event?.tabId || event.tabId === context.activeTabId,
    handleInactiveTabEvent: () => {},
    activeTabId: "tab-a",
    tabs: [{ id: "tab-a", title: "Thread A" }, { id: "tab-b", title: "Thread B" }],
    closingTerminalTabIds: new Set(),
    draftNavigationRevision: 1,
    draftConversations: { activeId: null, select() {}, create: () => "draft-1", ensureBlank() { this.activeId = "draft-1"; } },
    activeTabContext: (tabId = context.activeTabId) => ({ tabId, generation: 1 }),
    activityIntercom: { scheduleRefresh() {} },
    projectTargetFromContext: (ctx) => ctx,
    eventStreamPausedForBackground: false,
    backgroundReconnectSnapshotFresh: false,
    foregroundReconnectSnapshotFreshUntil: 0,
    clearFeatureDecisionStateForTab() {},
    acceptOutputModeAcknowledgement() {},
    noteServerBootIdentity: (id) => {
      bootIdentities.push(id);
      context.serverBootIdentity = id;
      context.browserBootObservationSeq += 1;
      context.browserContextObservationSeq += 1;
      return false;
    },
    setWebuiVersion() {},
    agentBackend: "pi",
    setPiVersion() {},
    renderPiVersionButton() {},
    isWebuiDevMetadata: () => false,
    setWebuiDevServer() {},
    threadDisplayTitle: (title) => title,
    normalizeDisplayPath: (p) => p,
    addEvent: (msg, level) => events.push({ msg, level }),
    scheduleForegroundReconcile() {},
    sessionEvents: {
      source: null,
      close() { streamClosed += 1; this.source = null; },
    },
    streamOutputController: { cancel() { streamCancelled += 1; } },
    clearRunIndicatorActivity() { runIndicatorCleared += 1; },
    refreshTabs: async () => {
      refreshTabsCalls += 1;
      if (tabAClosedOnServer) {
        context.tabs = [{ id: "tab-b", title: "Thread B" }];
        context.activeTabId = "tab-b";
      }
      return context.tabs;
    },
    resetActiveTabUi() { resetUiCalls += 1; },
    renderTabs() {},
    restoreActiveDraft() {},
    connectEvents() { reconnectCalls += 1; context.sessionEvents.source = {}; },
    refreshAll: async () => { refreshAllCalls += 1; },
    refreshDraftContext: async () => {},
    surfaceRuntimeDiagnostic: (title, content, level = "error") => diagnostics.push({ title, content, level }),
    scheduleRefreshState: () => { refreshStateCalls += 1; },
    scheduleRefreshFooter: () => { refreshFooterCalls += 1; },
  });

  vm.runInContext(fnSource, context);

  // 0. webui_connected from a retired boot is ignored by isBrowserBootRetired before side effects.
  context.handleEvent({
    type: "webui_connected",
    tabId: "tab-a",
    tabTitle: "Thread A",
    bootIdentity: "boot-sse-retired",
    version: "0.11.7",
    piVersion: "0.1.0",
    cwd: "/tmp/demo",
  });
  assert.deepEqual(bootIdentities, []);
  assert.equal(context.sessionStreamState, "connecting");
  assert.equal(pollingSyncs, 0);

  // 1. webui_connected syncs bootIdentity
  context.handleEvent({
    type: "webui_connected",
    tabId: "tab-a",
    tabTitle: "Thread A",
    bootIdentity: "boot-sse-99",
    version: "0.11.7",
    piVersion: "0.1.0",
    cwd: "/tmp/demo",
  });
  assert.deepEqual(bootIdentities, ["boot-sse-99"]);
  assert.equal(context.sessionStreamState, "open");
  assert.ok(pollingSyncs >= 2);

  // 2. webui_cwd_change_failed surfaces diagnostic + reconciles state
  context.handleEvent({
    type: "webui_cwd_change_failed",
    tabId: "tab-a",
    tabTitle: "Thread A",
    cwd: "/tmp/missing",
    error: "ENOENT: folder missing",
  });
  assert.equal(diagnostics.length, 1);
  assert.equal(diagnostics[0].title, "Working folder change failed");
  assert.match(diagnostics[0].content, /ENOENT: folder missing/);
  assert.equal(refreshStateCalls, 1);
  assert.equal(refreshFooterCalls, 1);

  // 3. pi_stdin_error surfaces diagnostic
  context.handleEvent({
    type: "pi_stdin_error",
    tabId: "tab-a",
    error: "write EPIPE",
  });
  assert.equal(diagnostics.length, 2);
  assert.equal(diagnostics[1].title, "Pi stdin error");
  assert.match(diagnostics[1].content, /write EPIPE/);

  // 4. webui_tab_closing closes EventSource immediately, refreshes tabs, and transitions to tab-b
  const syncsBeforeClose = pollingSyncs;
  tabAClosedOnServer = true;
  context.activeTabId = "tab-a";
  context.sessionEvents.source = { active: true };
  context.handleEvent({
    type: "webui_tab_closing",
    tabId: "tab-a",
    tabTitle: "Thread A",
  });
  assert.equal(streamClosed, 1, "webui_tab_closing must immediately close EventSource");
  assert.equal(context.sessionStreamState, "closed");
  assert.ok(pollingSyncs >= syncsBeforeClose + 2, "webui_tab_closing must sync tab polling");
  assert.equal(streamCancelled, 1);
  assert.equal(runIndicatorCleared, 1);
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.ok(refreshTabsCalls >= 2);
  assert.equal(context.activeTabId, "tab-b");
  assert.equal(resetUiCalls, 1);
  assert.equal(reconnectCalls, 1);
  assert.equal(refreshAllCalls, 1);
});

test("app.js handleEvent webui_tab_closing reconciles delayed server deletion (>250ms) and reconnects on failed close timeout", async () => {
  const fnSource = [
    extractTopLevelFunction(appSource, "syncTabPolling"),
    extractTopLevelFunction(appSource, "handleEvent"),
  ].join("\n");

  // Case A: server deletion completes on poll #4 (after 750ms > old 250ms limit).
  {
    let pollCount = 0;
    let resetUiCalls = 0;
    let reconnectCalls = 0;
    let refreshAllCalls = 0;
    let pollingSyncs = 0;
    const scheduled = [];
    const context = vm.createContext({
      Promise,
      Set,
      Map,
      setTimeout: (cb, ms) => { scheduled.push({ cb, ms }); return scheduled.length; },
      activeTabId: "tab-a",
      tabs: [{ id: "tab-a", title: "Thread A" }, { id: "tab-b", title: "Thread B" }],
      closingTerminalTabIds: new Set(),
      draftNavigationRevision: 1,
      draftConversations: { activeId: null, create: () => "d-1", ensureBlank() { this.activeId = "d-1"; }, select() {} },
      sessionStreamState: "open",
      attentionScheduler: { sync() { pollingSyncs += 1; } },
      historyVersionWatcher: { sync() { pollingSyncs += 1; } },
      sessionEvents: { source: { active: true }, close() { this.source = null; } },
      streamOutputController: { cancel() {} },
      dispatchTranscriptStreamEvent: () => false,
      flushTranscriptStreamBarrier() {},
      eventHasTabActivityPayload: () => false,
      eventMayAffectSkillUsage: () => false,
      handleGitWorkflowFallbackLifecycleEvent: () => false,
      eventTargetsActiveTab: (event) => !event?.tabId || event.tabId === context.activeTabId,
      handleInactiveTabEvent: () => {},
      activeTabContext: () => ({ tabId: context.activeTabId, generation: 1 }),
      isCurrentTabContext: () => true,
      noteServerBootIdentity() {},
      clearRunIndicatorActivity() {},
      addEvent() {},
      threadDisplayTitle: (title) => title,
      refreshTabs: async () => {
        pollCount += 1;
        if (pollCount >= 4) {
          context.tabs = [{ id: "tab-b", title: "Thread B" }];
          context.activeTabId = "tab-b";
        }
      },
      resetActiveTabUi: () => { resetUiCalls += 1; },
      renderTabs() {},
      restoreActiveDraft() {},
      connectEvents: () => { reconnectCalls += 1; context.sessionEvents.source = { active: true }; },
      refreshAll: async () => { refreshAllCalls += 1; },
      refreshDraftContext: async () => {},
    });
    vm.runInContext(fnSource, context);
    context.handleEvent({ type: "webui_tab_closing", tabId: "tab-a", tabTitle: "Thread A" });
    assert.equal(context.sessionStreamState, "closed");
    assert.ok(pollingSyncs >= 2);
    for (let i = 0; i < 6; i += 1) {
      await Promise.resolve();
      await new Promise((resolve) => setImmediate(resolve));
      if (scheduled.length > 0) {
        const next = scheduled.shift();
        assert.equal(next.ms, 250);
        next.cb();
      }
    }
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(pollCount, 4, "must keep reconciling past the old 250ms 2-attempt cap");
    assert.equal(context.activeTabId, "tab-b");
    assert.equal(resetUiCalls, 1, "replacement tab UI must reset once server deletion completes");
    assert.equal(reconnectCalls, 1, "replacement tab EventSource must reconnect once deletion completes");
    assert.equal(refreshAllCalls, 1, "replacement tab must refreshAll once deletion completes");
  }

  // Case B: server close fails/stays fenced past the bounded window -> surviving tab reconnects.
  {
    let pollCount = 0;
    let reconnectCalls = 0;
    let refreshAllCalls = 0;
    let pollingSyncs = 0;
    const events = [];
    const scheduled = [];
    const context = vm.createContext({
      Promise,
      Set,
      Map,
      setTimeout: (cb, ms) => { scheduled.push({ cb, ms }); return scheduled.length; },
      activeTabId: "tab-a",
      tabs: [{ id: "tab-a", title: "Thread A" }, { id: "tab-b", title: "Thread B" }],
      closingTerminalTabIds: new Set(),
      draftNavigationRevision: 1,
      draftConversations: { activeId: null, create: () => "d-1", ensureBlank() { this.activeId = "d-1"; }, select() {} },
      sessionStreamState: "open",
      attentionScheduler: { sync() { pollingSyncs += 1; } },
      historyVersionWatcher: { sync() { pollingSyncs += 1; } },
      sessionEvents: { source: { active: true }, close() { this.source = null; } },
      streamOutputController: { cancel() {} },
      dispatchTranscriptStreamEvent: () => false,
      flushTranscriptStreamBarrier() {},
      eventHasTabActivityPayload: () => false,
      eventMayAffectSkillUsage: () => false,
      handleGitWorkflowFallbackLifecycleEvent: () => false,
      eventTargetsActiveTab: (event) => !event?.tabId || event.tabId === context.activeTabId,
      handleInactiveTabEvent: () => {},
      activeTabContext: () => ({ tabId: context.activeTabId, generation: 1 }),
      isCurrentTabContext: () => true,
      noteServerBootIdentity() {},
      clearRunIndicatorActivity() {},
      addEvent: (msg, level) => events.push({ msg, level }),
      threadDisplayTitle: (title) => title,
      refreshTabs: async () => { pollCount += 1; },
      resetActiveTabUi() {},
      renderTabs() {},
      restoreActiveDraft() {},
      connectEvents: () => { reconnectCalls += 1; context.sessionEvents.source = { active: true }; },
      refreshAll: async () => { refreshAllCalls += 1; },
      refreshDraftContext: async () => {},
    });
    vm.runInContext(fnSource, context);
    context.handleEvent({ type: "webui_tab_closing", tabId: "tab-a", tabTitle: "Thread A" });
    assert.equal(context.sessionStreamState, "closed");
    assert.ok(pollingSyncs >= 2);
    for (let i = 0; i < 25; i += 1) {
      await Promise.resolve();
      await new Promise((resolve) => setImmediate(resolve));
      if (scheduled.length > 0) scheduled.shift().cb();
    }
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(pollCount, 21, "should stop polling at bounded max attempts");
    assert.equal(reconnectCalls, 1, "surviving tab must reconnect when server close never removes it");
    assert.equal(refreshAllCalls, 1);
    assert.ok(events.some((e) => e.level === "warn" && /reconnected/i.test(e.msg)));
  }

  // Case C: independent background tab poll selects replacement tab-b (leaving EventSource absent)
  // between reconciliation attempts -> next reconciliation tick must still reset, connect, and refresh tab-b.
  {
    let resetUiCalls = 0;
    let reconnectCalls = 0;
    let refreshAllCalls = 0;
    let pollingSyncs = 0;
    const scheduled = [];
    const context = vm.createContext({
      Promise,
      Set,
      Map,
      setTimeout: (cb, ms) => { scheduled.push({ cb, ms }); return scheduled.length; },
      activeTabId: "tab-a",
      tabs: [{ id: "tab-a", title: "Thread A" }, { id: "tab-b", title: "Thread B" }],
      closingTerminalTabIds: new Set(),
      draftNavigationRevision: 1,
      draftConversations: { activeId: null, create: () => "d-1", ensureBlank() { this.activeId = "d-1"; }, select() {} },
      sessionStreamState: "open",
      attentionScheduler: { sync() { pollingSyncs += 1; } },
      historyVersionWatcher: { sync() { pollingSyncs += 1; } },
      sessionEvents: { source: { active: true }, close() { this.source = null; } },
      streamOutputController: { cancel() {} },
      dispatchTranscriptStreamEvent: () => false,
      flushTranscriptStreamBarrier() {},
      eventHasTabActivityPayload: () => false,
      eventMayAffectSkillUsage: () => false,
      handleGitWorkflowFallbackLifecycleEvent: () => false,
      eventTargetsActiveTab: (event) => !event?.tabId || event.tabId === context.activeTabId,
      handleInactiveTabEvent: () => {},
      activeTabContext: () => ({ tabId: context.activeTabId, generation: 1 }),
      isCurrentTabContext: () => true,
      noteServerBootIdentity() {},
      clearRunIndicatorActivity() {},
      addEvent() {},
      threadDisplayTitle: (title) => title,
      refreshTabs: async () => {},
      resetActiveTabUi: () => { resetUiCalls += 1; },
      renderTabs() {},
      restoreActiveDraft() {},
      connectEvents: () => { reconnectCalls += 1; context.sessionEvents.source = { active: true }; },
      refreshAll: async () => { refreshAllCalls += 1; },
      refreshDraftContext: async () => {},
    });
    vm.runInContext(fnSource, context);
    context.handleEvent({ type: "webui_tab_closing", tabId: "tab-a", tabTitle: "Thread A" });
    assert.equal(context.sessionStreamState, "closed");
    assert.ok(pollingSyncs >= 2);
    await Promise.resolve();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(scheduled.length, 1, "first attempt should schedule a retry while tab-a is still listed");

    // Simulate an independent background refreshTabs() discovering tab-a is gone and selecting tab-b
    // WITHOUT connecting tab-b's EventSource.
    context.tabs = [{ id: "tab-b", title: "Thread B" }];
    context.activeTabId = "tab-b";
    assert.equal(context.sessionEvents.source, null);

    // Fire the scheduled reconciliation retry -> must reset, connect, and refresh tab-b!
    scheduled.shift().cb();
    await Promise.resolve();
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(context.activeTabId, "tab-b");
    assert.equal(resetUiCalls, 1, "replacement tab UI must reset when background poll selected it");
    assert.equal(reconnectCalls, 1, "replacement tab EventSource must connect when background poll selected it");
    assert.equal(refreshAllCalls, 1, "replacement tab must refreshAll when background poll selected it");
    assert.ok(context.sessionEvents.source, "replacement tab must have an active EventSource");
  }
});

test("app.js sendEmptyStartPrompt aborts on /api/model error, retains text in promoted tab, warns on /api/thinking error, and avoids duplicate optimistic bubbles", async () => {
  const fnSource = extractTopLevelFunction(appSource, "sendEmptyStartPrompt");

  function runScenario({ failModel = false, failThinking = false } = {}) {
    const drafts = new Map([["draft-1", { id: "draft-1", text: "", revision: 0, cwd: "/tmp/project" }]]);
    const composerDrafts = new Map();
    const transient = [];
    const events = [];
    const apiCalls = [];
    const sentPrompts = [];
    let nextOptimisticId = 0;
    let activeOptimisticCounts = [];
    const promotedDrafts = [];

    const sessionContext = createSessionContext();
    const context = vm.createContext({
      Promise,
      Set,
      Map,
      sessionContext,
      activeTabId: null,
      isWorkspaceOrganizationSupported: () => false,
      markClientDraftDisposed: () => false,
      syncSurvivingStandaloneDraftsAfterSend: () => false,
      focusedShellState: "conversation",
      draftNavigationRevision: 1,
      draftSubmissions: new Set(),
      draftSelectionsById: new Map([
        ["draft-1", { model: { provider: "openai", id: "gpt-test" }, thinkingLevel: "high" }],
      ]),
      draftConversations: {
        activeId: "draft-1",
        create: () => "draft-new",
        get: (id) => drafts.get(id),
        edit: (id, text) => {
          const item = drafts.get(id);
          if (item) {
            item.text = text;
            item.revision += 1;
          }
        },
        remove: (id) => drafts.delete(id),
        select: () => {},
      },
      composerStore: {
        setDraft: (tabId, text) => composerDrafts.set(tabId, text),
        getDraft: (tabId) => composerDrafts.get(tabId) || "",
      },
      elements: { promptInput: { value: "My important prompt" } },
      activeTabContext: (tabId = context.activeTabId) => sessionContext.capture(tabId),
      isCurrentTabContext: (ctx) => sessionContext.isCurrent(ctx),
      saveClientDraft() {},
      resizePromptInput() {},
      setRunIndicatorActivity() {},
      clearRunIndicatorActivity() {},
      persistDesktopDrafts() {},
      reportDraftStorageError() {},
      renderTabs() {},
      restoreActiveDraft() {
        context.elements.promptInput.value = composerDrafts.get(context.activeTabId) || "";
      },
      restoreUnstartedDraftPrompt() {},
      NATIVE_SELECTOR_COMMANDS: new Set(),
      slashCommandName: () => "",
      threadDisplayTitle: (title) => title,
      appendOptimisticUserPrompt: (msg) => {
        const id = `opt-${++nextOptimisticId}`;
        transient.push({ role: "user", content: msg, optimisticPromptId: id });
        activeOptimisticCounts.push(transient.filter((m) => m.optimisticPromptId).length);
        return id;
      },
      discardOptimisticUserPrompt: (id) => {
        const idx = transient.findIndex((m) => m.optimisticPromptId === id);
        if (idx >= 0) transient.splice(idx, 1);
      },
      addEvent: (msg, level) => events.push({ msg, level }),
      addTransientMessage: (msg) => transient.push(msg),
      createTerminalTab: async () => ({ id: "tab-promoted", title: "Thread 1" }),
      promoteDraftOrganization: (draftId, tab) => promotedDrafts.push({ draftId, tabId: tab.id }),
      switchTab: async (tabId) => {
        context.activeTabId = tabId;
        sessionContext.activate(tabId);
        transient.length = 0;
      },
      api: async (path, options) => {
        apiCalls.push({ path, options });
        if (path === "/api/model" && failModel) throw new Error("Unknown model openai/gpt-test");
        if (path === "/api/thinking" && failThinking) throw new Error("Thinking unsupported");
        return { ok: true };
      },
      sendPrompt: async (kind, message, opts) => {
        // Real sendPrompt appends its own optimistic user bubble on start.
        context.appendOptimisticUserPrompt(message);
        sentPrompts.push({ kind, message, opts });
      },
    });

    vm.runInContext(fnSource, context);
    return context.sendEmptyStartPrompt("My important prompt").then(() => ({
      activeTabId: context.activeTabId,
      promptInputValue: context.elements.promptInput.value,
      promotedDraft: composerDrafts.get("tab-promoted") || "",
      sourceDraftExists: drafts.has("draft-1"),
      transient,
      events,
      apiCalls,
      sentPrompts,
      promotedDrafts,
      maxConcurrentOptimistic: Math.max(0, ...activeOptimisticCounts),
    }));
  }

  // 1. /api/model failure aborts dispatch and keeps prompt text in promoted tab with clear error.
  const modelFailed = await runScenario({ failModel: true });
  assert.equal(modelFailed.activeTabId, "tab-promoted");
  assert.equal(modelFailed.sourceDraftExists, false, "source draft was already retired before /api/model");
  assert.deepEqual(modelFailed.promotedDrafts, [{ draftId: "draft-1", tabId: "tab-promoted" }], "the draft's sidebar organization must move to the new thread exactly once");
  assert.equal(modelFailed.sentPrompts.length, 0, "prompt must NOT dispatch after /api/model failure");
  assert.equal(modelFailed.promotedDraft, "My important prompt");
  assert.equal(modelFailed.promptInputValue, "My important prompt");
  assert.equal(
    modelFailed.transient.filter((m) => m.optimisticPromptId).length,
    0,
    "optimistic user bubble must be removed on /api/model failure",
  );
  assert.ok(
    modelFailed.transient.some((m) => m.role === "error" && m.title === "Model switch failed"),
    "model switch failure card must be surfaced",
  );
  assert.ok(modelFailed.events.some((e) => e.level === "error" && /openai\/gpt-test/.test(e.msg)));

  // 2. /api/thinking failure warns visibly and still dispatches with zero duplicate optimistic bubbles.
  const thinkingFailed = await runScenario({ failThinking: true });
  assert.equal(thinkingFailed.sentPrompts.length, 1);
  assert.ok(
    thinkingFailed.transient.some((m) => m.role === "warn" && m.title === "Thinking level warning"),
    "thinking failure warning card must be surfaced",
  );
  assert.ok(thinkingFailed.events.some((e) => e.level === "warn" && /Thinking unsupported/.test(e.msg)));
  assert.equal(thinkingFailed.maxConcurrentOptimistic, 1, "must never render duplicate optimistic user bubbles");

  // 3. Happy path with model + thinking renders at most 1 optimistic user bubble at any point.
  const happy = await runScenario();
  assert.equal(happy.sentPrompts.length, 1);
  assert.deepEqual(happy.promotedDrafts, [{ draftId: "draft-1", tabId: "tab-promoted" }]);
  assert.equal(happy.maxConcurrentOptimistic, 1, "must never render duplicate optimistic user bubbles");

  // 4. W3A-02 regression: switch A -> B -> A while /api/model is in flight, type a newer edit,
  // then /api/model fails -> both submitted prompt and newer edit must be merged into live composer
  // and survive a subsequent saveActiveDraft() + error card must remain visible.
  {
    const sessionContext = createSessionContext();
    const drafts = new Map([["draft-1", { id: "draft-1", text: "", revision: 0, cwd: "/tmp/project" }]]);
    const composerDrafts = new Map();
    const transient = [];
    const events = [];
    let releaseModel;
    const modelEntered = new Promise((r) => { releaseModel = { entered: r }; });
    const modelGate = new Promise((r) => { releaseModel.reject = r; });
    const promotedDrafts = [];

    const context = vm.createContext({
      Promise,
      Set,
      Map,
      sessionContext,
      activeTabId: null,
      isWorkspaceOrganizationSupported: () => false,
      markClientDraftDisposed: () => false,
      syncSurvivingStandaloneDraftsAfterSend: () => false,
      focusedShellState: "conversation",
      draftNavigationRevision: 1,
      draftSubmissions: new Set(),
      draftSelectionsById: new Map([
        ["draft-1", { model: { provider: "openai", id: "gpt-test" }, thinkingLevel: "high" }],
      ]),
      draftConversations: {
        activeId: "draft-1",
        create: () => "draft-new",
        get: (id) => drafts.get(id),
        edit: (id, text) => { const item = drafts.get(id); if (item) { item.text = text; item.revision += 1; } },
        remove: (id) => drafts.delete(id),
        select: () => {},
      },
      composerStore: {
        setDraft: (tabId, text) => composerDrafts.set(tabId, text),
        getDraft: (tabId) => composerDrafts.get(tabId) || "",
      },
      elements: { promptInput: { value: "Original submitted prompt" } },
      activeTabContext: (tabId = context.activeTabId) => sessionContext.capture(tabId),
      isCurrentTabContext: (ctx) => sessionContext.isCurrent(ctx),
      saveClientDraft() {},
      resizePromptInput() {},
      setRunIndicatorActivity() {},
      clearRunIndicatorActivity() {},
      persistDesktopDrafts() {},
      reportDraftStorageError() {},
      renderTabs() {},
      restoreActiveDraft() {
        context.elements.promptInput.value = composerDrafts.get(context.activeTabId) || "";
      },
      restoreUnstartedDraftPrompt() {},
      NATIVE_SELECTOR_COMMANDS: new Set(),
      slashCommandName: () => "",
      threadDisplayTitle: (title) => title,
      appendOptimisticUserPrompt: () => "opt-1",
      discardOptimisticUserPrompt() {},
      addEvent: (msg, level) => events.push({ msg, level }),
      addTransientMessage: (msg) => transient.push(msg),
      createTerminalTab: async () => ({ id: "tab-promoted", title: "Thread 1" }),
      promoteDraftOrganization: (draftId, tab) => promotedDrafts.push({ draftId, tabId: tab.id }),
      switchTab: async (tabId) => {
        context.activeTabId = tabId;
        sessionContext.activate(tabId);
      },
      api: async (path) => {
        if (path === "/api/model") {
          releaseModel.entered();
          await modelGate;
          throw new Error("Model unavailable");
        }
        return { ok: true };
      },
      sendPrompt: async () => { assert.fail("must not dispatch prompt after model failure"); },
    });
    vm.runInContext(fnSource, context);

    const pending = context.sendEmptyStartPrompt("Original submitted prompt");
    await modelEntered;
    // User switches A -> B -> A (bumping activation generation!) and types a newer edit.
    context.activeTabId = "tab-other";
    sessionContext.activate("tab-other");
    context.activeTabId = "tab-promoted";
    sessionContext.activate("tab-promoted");
    context.elements.promptInput.value = "Newer follow-up note";
    // Reject /api/model now.
    releaseModel.reject();
    await pending;

    assert.deepEqual(promotedDrafts, [{ draftId: "draft-1", tabId: "tab-promoted" }], "the draft's sidebar organization must move before /api/model fails");
    assert.equal(
      context.elements.promptInput.value,
      "Original submitted prompt\n\nNewer follow-up note",
      "live composer must contain both the recovered prompt and the newer edit after A -> B -> A",
    );
    // Simulate a subsequent saveActiveDraft() on navigation away — must preserve both texts!
    composerDrafts.set(context.activeTabId, context.elements.promptInput.value);
    assert.equal(
      composerDrafts.get("tab-promoted"),
      "Original submitted prompt\n\nNewer follow-up note",
      "subsequent saveActiveDraft() must retain both texts instead of clobbering the recovered prompt",
    );
    assert.ok(
      transient.some((m) => m.role === "error" && m.title === "Model switch failed"),
      "model switch failure card must remain visible after returning to the promoted tab",
    );
  }
});
