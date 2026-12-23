import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { connect, createServer } from "node:net";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path, { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createSseDelivery } from "../lib/server/sse-delivery.mjs";
import { createFolderReservations } from "../lib/server/folder-reservations.mjs";
import { createSessionPathReservations } from "../lib/server/session-file-actions.mjs";
import { createSidebarLifecycleService } from "../lib/server/sidebar-lifecycle.mjs";
import { sessionPathKey } from "../lib/session-actions.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const serverScript = join(root, "bin", "pi-webui.mjs");
const posix = process.platform !== "win32";

async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function httpJson(port, pathname, { method = "GET", body, headers = {}, timeoutMs = 20_000 } = {}) {
  const response = await fetch(`http://127.0.0.1:${port}${pathname}`, {
    method,
    headers: body !== undefined ? { "content-type": "application/json", ...headers } : headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* ignore */ }
  return { status: response.status, body: parsed, text };
}

async function readLifecycleLog(logPath) {
  try {
    const raw = await readFile(logPath, "utf8");
    return raw.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
  } catch (error) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
}

async function waitForCondition(check, { timeoutMs = 10_000, intervalMs = 50, label = "condition" } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await delay(intervalMs);
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ""}`);
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

// 1. Unit verification: evictSlowSseClient clears keepAliveTimer as well as backpressureTimer.
{
  const delivery = createSseDelivery();
  let ticks = 0;
  const tab = { sseClients: new Set() };
  let ended = 0;
  const client = {
    res: { end() { ended += 1; } },
    tab,
    keepAliveTimer: setInterval(() => { ticks += 1; }, 20),
  };
  tab.sseClients.add(client);
  delivery.evictSlowSseClient(client);
  assert.equal(client.evicted, true);
  assert.equal(client.keepAliveTimer, undefined, "evictSlowSseClient must clear client.keepAliveTimer");
  assert.equal(tab.sseClients.size, 0);
  assert.equal(ended, 1);
  await delay(60);
  assert.equal(ticks, 0, "cleared keepAliveTimer must never tick after eviction");
}

// 2. Unit verification: sendJson and sendError guard against ERR_HTTP_HEADERS_SENT.
{
  const serverSource = await readFile(serverScript, "utf8");
  const sendJsonMatch = serverSource.match(/function sendJson\([\s\S]*?\n\}/);
  const sendErrorMatch = serverSource.match(/function sendError\([\s\S]*?\n\}/);
  assert.ok(sendJsonMatch && sendErrorMatch, "sendJson and sendError definitions should be present");
  const fn = new Function(
    "JSON_COMPRESSION_MIN_BYTES",
    "brotliCompressSync",
    "gzipSync",
    "zlibConstants",
    "sanitizeError",
    "formatCliError",
    `${sendJsonMatch[0]}\n${sendErrorMatch[0]}\nreturn { sendJson, sendError };`,
  );
  const { sendJson, sendError } = fn(2048, () => Buffer.alloc(0), () => Buffer.alloc(0), {}, (e) => String(e), (e) => String(e));
  let writeHeadCalls = 0;
  let endCalls = 0;
  const alreadySentRes = {
    headersSent: true,
    writableEnded: false,
    destroyed: false,
    writeHead() { writeHeadCalls += 1; throw Object.assign(new Error("Cannot set headers after they are sent"), { code: "ERR_HTTP_HEADERS_SENT" }); },
    end() { endCalls += 1; this.writableEnded = true; },
  };
  assert.doesNotThrow(() => sendJson(alreadySentRes, 200, { ok: true }));
  assert.equal(writeHeadCalls, 0, "sendJson must not call writeHead once headersSent is true");
  assert.equal(endCalls, 1, "sendJson must safely end an open post-header response");

  const alreadySentErrRes = {
    headersSent: true,
    writableEnded: false,
    destroyed: false,
    writeHead() { writeHeadCalls += 1; throw Object.assign(new Error("Cannot set headers after they are sent"), { code: "ERR_HTTP_HEADERS_SENT" }); },
    end() { endCalls += 1; this.writableEnded = true; },
  };
  assert.doesNotThrow(() => sendError(alreadySentErrRes, 500, new Error("boom after headers")));
  assert.equal(writeHeadCalls, 0, "sendError must not call writeHead once headersSent is true");
  assert.equal(endCalls, 2, "sendError must safely end an open post-header response");
}

// 2b. Behavioral verification of restartTabRpc and performTabCwdUpdate on failed stop & failed supervised replace.
{
  const serverSource = await readFile(serverScript, "utf8");
  const extractFn = (name) => {
    const start = serverSource.indexOf(`async function ${name}(`);
    const syncStart = start === -1 ? serverSource.indexOf(`function ${name}(`) : start;
    assert.ok(syncStart >= 0, `expected ${name} in bin/pi-webui.mjs`);
    let parenDepth = 0;
    let bodyStart = -1;
    for (let i = serverSource.indexOf("(", syncStart); i < serverSource.length; i += 1) {
      const ch = serverSource[i];
      if (ch === "(") parenDepth += 1;
      else if (ch === ")") {
        parenDepth -= 1;
        if (parenDepth === 0) {
          bodyStart = serverSource.indexOf("{", i);
          break;
        }
      }
    }
    assert.ok(bodyStart >= 0, `expected body brace for ${name}`);
    let depth = 0;
    for (let i = bodyStart; i < serverSource.length; i += 1) {
      const ch = serverSource[i];
      if (ch === "{") depth += 1;
      else if (ch === "}") {
        depth -= 1;
        if (depth === 0) return serverSource.slice(syncStart, i + 1);
      }
    }
    throw new Error(`Could not find closing brace for ${name}`);
  };

  const factory = new Function(
    "deps",
    `
    const {
      tabs, makeHttpError, sanitizeError, displayPath,
      resolveCwd, resolveNoProjectWorkspace, agentDir, options,
      SupervisorPiRpcProcess, PiRpcProcess, rpcSupervisor,
      safeRpcData, STATUS_RPC_TIMEOUT_MS, tabRestorableSessionFile,
      buildPiLaunchForTab, resolvePiCommand, broadcastTabEvent,
      rejectTabBashQueue, stopAppRunnerForTab, clearPendingExtensionUiRequests,
      clearExtensionStatuses, clearExtensionWidgets, clearWebuiSubagents,
      resetNaturalConversationMode, resetCodexFastMode, supervisedTabMetadata,
      piRpcEnvironment, attachRpcToTab, resetTabActivity, gitLiveWatcher,
      workspaceFilesLiveWatcher, primeTabRpc, tabActivitySnapshot,
      rememberTabState, writeNativeRestartMarker, assertRestoredPiState,
      supervisedChild, sessionPathReservations, sessionPathKey, folderReservations,
    } = deps;
    let shutdownInProgress = false;
    let shutdownPreservesSessions = false;
    const inFlightChildSpawns = new Set();
    ${extractFn("shutdownLaunchError")}
    ${extractFn("trackInFlightChildSpawn")}
    ${extractFn("tabSessionPathKeys")}
    ${extractFn("tabSessionBeingMutated")}
    ${extractFn("beginTabTransition")}
    ${extractFn("directStopFailureDetail")}
    ${extractFn("performTabCwdUpdate")}
    ${extractFn("restartTabRpc")}
    return { performTabCwdUpdate, restartTabRpc, inFlightChildSpawns };
    `,
  );

  class FakeSupervisorRpc {}
  let spawnedDirectCount = 0;
  class FakeDirectRpc {
    constructor() { spawnedDirectCount += 1; }
    async start() {}
  }

  const emittedEvents = [];
  const tabsMap = new Map();
  const makeHttpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
  const sessionPathReservations = createSessionPathReservations();
  const folderReservations = createFolderReservations({ makeHttpError });
  const { performTabCwdUpdate, restartTabRpc, inFlightChildSpawns } = factory({
    tabs: tabsMap,
    makeHttpError,
    sanitizeError: (e) => e?.message || String(e),
    displayPath: (p) => p,
    resolveCwd: async (next) => next,
    resolveNoProjectWorkspace: async () => ({ workspaceKind: "project", noProjectId: null }),
    agentDir: "/tmp/agent",
    options: { noSession: false },
    SupervisorPiRpcProcess: FakeSupervisorRpc,
    PiRpcProcess: FakeDirectRpc,
    rpcSupervisor: { closeTab: async () => {} },
    safeRpcData: async () => ({ ok: true, data: {} }),
    STATUS_RPC_TIMEOUT_MS: 1000,
    tabRestorableSessionFile: (tab) => tab.sessionFile,
    buildPiLaunchForTab: async () => ({ args: [], prompt: null }),
    resolvePiCommand: async () => ({ command: "pi", args: [], displayCommand: "pi" }),
    broadcastTabEvent: (_tab, event) => emittedEvents.push(event),
    rejectTabBashQueue: () => {},
    stopAppRunnerForTab: () => {},
    clearPendingExtensionUiRequests: () => {},
    clearExtensionStatuses: () => {},
    clearExtensionWidgets: () => {},
    clearWebuiSubagents: () => {},
    resetNaturalConversationMode: () => {},
    resetCodexFastMode: () => {},
    supervisedTabMetadata: () => ({}),
    supervisedChild: () => ({}),
    piRpcEnvironment: () => ({}),
    attachRpcToTab: (tab, rpc) => { tab.rpc = rpc; },
    resetTabActivity: () => {},
    gitLiveWatcher: { unsubscribe: () => {} },
    workspaceFilesLiveWatcher: { unsubscribe: () => {}, subscribe: () => {} },
    primeTabRpc: async () => {},
    tabActivitySnapshot: () => ({}),
    rememberTabState: () => {},
    writeNativeRestartMarker: async () => {},
    assertRestoredPiState: () => {},
    sessionPathReservations,
    sessionPathKey,
    folderReservations,
  });

  // Direct stop failure refuses replacement on BOTH restartTabRpc and performTabCwdUpdate,
  // preserves tab.rpcUnsubscribe, spawns zero replacement children, and emits webui_cwd_change_failed.
  let listenerUnsubscribed = 0;
  let directStopCalls = 0;
  const failingDirectRpc = {
    isRunning: () => true,
    send: async () => ({ success: true, data: { isStreaming: false, isCompacting: false, sessionFile: "/tmp/s.jsonl" } }),
    stop: async () => (directStopCalls += 1, { ok: false, exited: false, groupEmpty: false, timedOut: true, error: Object.assign(new Error("process tree stuck"), { code: "PROCESS_TREE_STOP_INCOMPLETE" }) }),
  };
  const directTab = {
    id: "tab-direct-fail",
    index: 1,
    title: "Direct Fail Tab",
    cwd: "/workspace/old",
    workspaceKind: "project",
    noProjectId: null,
    sessionFile: "/tmp/s.jsonl",
    transitionGeneration: 0,
    transitionInFlight: null,
    closing: false,
    rpc: failingDirectRpc,
    rpcUnsubscribe: () => { listenerUnsubscribed += 1; },
  };
  tabsMap.set(directTab.id, directTab);

  // While a delete or offline rename holds this tab's session path, a reload must refuse
  // before stopping the old child or spawning a replacement.
  const releaseMutation = sessionPathReservations.reserveMutation([sessionPathKey(directTab.sessionFile)]);
  try {
    await assert.rejects(
      () => restartTabRpc(directTab, "reload"),
      (error) => error.statusCode === 409 && /being changed/i.test(error.message),
      "restartTabRpc must refuse with 409 while the tab's session is being mutated",
    );
  } finally {
    releaseMutation();
  }
  assert.equal(directStopCalls, 0, "restartTabRpc must not stop the old child while the session is being mutated");
  assert.equal(spawnedDirectCount, 0, "restartTabRpc must not spawn a replacement while the session is being mutated");
  assert.equal(listenerUnsubscribed, 0, "restartTabRpc must retain tab.rpcUnsubscribe while the session is being mutated");
  assert.equal(directTab.transitionInFlight, null, "a refused reload must not hold the transition lock");
  assert.equal(directTab.transitionGeneration, 0, "a refused reload must not advance the transition generation");

  await assert.rejects(
    () => restartTabRpc(directTab, "reload"),
    (error) => error.statusCode === 502 && /process tree stuck/i.test(error.message),
    "failed direct stop in restartTabRpc must refuse replacement with 502",
  );
  assert.equal(spawnedDirectCount, 0, "failed direct stop in restartTabRpc must never instantiate a replacement PiRpcProcess");
  assert.equal(listenerUnsubscribed, 0, "failed direct stop in restartTabRpc must retain tab.rpcUnsubscribe");
  assert.equal(directTab.transitionInFlight, null, "transition lock must release after failed direct reload");

  emittedEvents.length = 0;
  await assert.rejects(
    () => performTabCwdUpdate(directTab, "/workspace/new"),
    (error) => error.statusCode === 502 && /process tree stuck/i.test(error.message),
    "failed direct stop in performTabCwdUpdate must refuse replacement with 502",
  );
  assert.equal(spawnedDirectCount, 0, "failed direct stop in performTabCwdUpdate must never instantiate a replacement PiRpcProcess");
  assert.equal(listenerUnsubscribed, 0, "failed direct stop in performTabCwdUpdate must retain tab.rpcUnsubscribe");
  assert.equal(directTab.cwd, "/workspace/old", "failed direct stop must preserve prior tab.cwd");
  assert.ok(emittedEvents.some((e) => e.type === "webui_cwd_change_failed"), "failed direct stop during CWD update must emit webui_cwd_change_failed");
  const hold = folderReservations.hold({ tabId: directTab.id });
  try {
    hold.addFolder("/workspace/new");
  } finally {
    hold.release();
  }

  // Supervised reload failure in oldRpc.replace() preserves old event listener (rpcUnsubscribe never called).
  let supervisedUnsubscribed = 0;
  const failingSupervisedRpc = Object.assign(new FakeSupervisorRpc(), {
    isRunning: () => true,
    supervisor: { isCurrentVersion: () => true },
    send: async () => ({ success: true, data: { isStreaming: false, isCompacting: false, sessionFile: "/tmp/s2.jsonl" } }),
    replace: async () => { throw new Error("supervisor replace rejected"); },
    dispose: () => {},
  });
  const supervisedTab = {
    id: "tab-sup-fail",
    index: 2,
    title: "Supervised Fail Tab",
    cwd: "/workspace/old",
    workspaceKind: "project",
    noProjectId: null,
    sessionFile: "/tmp/s2.jsonl",
    transitionGeneration: 0,
    transitionInFlight: null,
    closing: false,
    rpc: failingSupervisedRpc,
    rpcUnsubscribe: () => { supervisedUnsubscribed += 1; },
  };
  tabsMap.set(supervisedTab.id, supervisedTab);

  await assert.rejects(() => restartTabRpc(supervisedTab, "reload"), /supervisor replace rejected/);
  assert.equal(supervisedUnsubscribed, 0, "failed supervised reload must preserve old tab.rpcUnsubscribe listener");
  assert.equal(supervisedTab.rpc, failingSupervisedRpc, "failed supervised reload must keep old RPC attached");
  assert.equal(inFlightChildSpawns.size, 0, "failed supervised reload must clean up inFlightChildSpawns tracking");

  // 2c. Behavioral verification (W2-R2): rejected tab.rpc.stop() in closeTab releases closing state,
  // restores RPC/watcher subscriptions, retains the advanced transitionGeneration, and allows retry.
  const beginTransitionFn = extractFn("beginTabTransition");
  const invalidateFn = extractFn("invalidateTabTransitionsForClose");
  const closeTabSrc = extractFn("closeTab");
  let reattachedCount = 0;
  let workspaceResubscribed = 0;
  let watcherUnsubscribed = 0;
  let rememberedUndo = 0;
  let closeStopShouldFail = true;
  const closeTabsMap = new Map();
  const buildCloseHarness = new Function(
    "deps",
    `
      const { tabs, makeHttpError, options, safeRpcData, STATUS_RPC_TIMEOUT_MS, rememberClosedRestorableTab, gitLiveWatcher, workspaceFilesLiveWatcher, recordEvent, sendSseToClient, evictSlowSseClient, rejectTabBashQueue, stopAppRunnerForTab, attachRpcToTab, sessionPathReservations, sessionPathKey, tabSessionPathKey, tabRestorableSessionFile, sanitizeError, sidebarLifecycle, sidebarOrganization, bootIdentity, pendingExtensionUiRequests } = deps;
      ${extractFn("normalizedRestoreString")}
      ${extractFn("sessionFileFromState")}
      ${extractFn("tabSessionId")}
      ${extractFn("currentTabOrganizationActivity")}
      ${extractFn("tabSessionPathKeys")}
      ${extractFn("tabSessionBeingMutated")}
      ${beginTransitionFn}
      ${invalidateFn}
      ${extractFn("directStopFailureDetail")}
      ${closeTabSrc}
      return { closeTab, beginTabTransition };
    `,
  );
  const { closeTab, beginTabTransition } = buildCloseHarness({
    tabs: closeTabsMap,
    makeHttpError: (statusCode, message) => Object.assign(new Error(message), { statusCode }),
    options: { noSession: true },
    safeRpcData: async () => ({ ok: false }),
    STATUS_RPC_TIMEOUT_MS: 1000,
    rememberClosedRestorableTab: () => { rememberedUndo += 1; },
    gitLiveWatcher: { unsubscribe: () => { watcherUnsubscribed += 1; } },
    workspaceFilesLiveWatcher: { unsubscribe: () => { watcherUnsubscribed += 1; }, subscribe: () => { workspaceResubscribed += 1; } },
    recordEvent: () => {},
    sendSseToClient: () => {},
    evictSlowSseClient: () => {},
    rejectTabBashQueue: () => {},
    stopAppRunnerForTab: () => {},
    attachRpcToTab: (tab, rpc) => {
      reattachedCount += 1;
      tab.rpc = rpc;
      tab.rpcUnsubscribe = () => {};
    },
    sessionPathReservations: { isMutating: () => false },
    sessionPathKey,
    tabSessionPathKey: () => "",
    tabRestorableSessionFile: () => undefined,
    sanitizeError: (error) => error?.message || String(error),
    sidebarLifecycle: createSidebarLifecycleService({
      sidebarOrganization: null,
      sessionHistory: null,
      bootIdentity: "boot-close-test",
      createTab: async () => { throw new Error("unexpected createTab in close harness"); },
    }),
    sidebarOrganization: null,
    bootIdentity: "boot-close-test",
    pendingExtensionUiRequests: () => [],
  });
  const fencedCloseTab = {
    id: "tab-fenced-close",
    title: "Fenced Close Tab",
    cwd: "/workspace/fenced",
    closing: false,
    transitionGeneration: 3,
    transitionInFlight: null,
    sseClients: new Set(),
    rpcUnsubscribe: () => {},
    rpc: {
      stop: async () => {
        if (closeStopShouldFail) throw new Error("supervisor close fenced during update");
        return { ok: true };
      },
      dispose: () => {},
    },
  };
  closeTabsMap.set(fencedCloseTab.id, fencedCloseTab);
  closeTabsMap.set("tab-other", { id: "tab-other", title: "Other" });

  await assert.rejects(() => closeTab(fencedCloseTab.id), /supervisor close fenced during update/);
  assert.equal(closeTabsMap.has(fencedCloseTab.id), true, "failed close must keep the tab registered");
  assert.equal(fencedCloseTab.closing, false, "failed close must release tab.closing so retry and recovery work");
  assert.equal(fencedCloseTab.transitionInFlight, null, "failed close must clear the close transition token");
  assert.equal(fencedCloseTab.transitionGeneration, 4, "failed close must keep transitionGeneration advanced");
  assert.equal(reattachedCount, 1, "failed close must re-attach the surviving RPC event listener");
  assert.equal(watcherUnsubscribed, 0, "watchers must stay subscribed until the stop is confirmed");
  assert.equal(workspaceResubscribed, 0, "a close that never released watchers must not subscribe them twice");
  assert.equal(rememberedUndo, 0, "a failed close must not offer Undo for a tab that is still open");

  // The direct transport resolves { ok: false } instead of throwing when the process tree survives.
  const unconfirmedStopTab = {
    id: "tab-unconfirmed-stop",
    title: "Unconfirmed Stop",
    cwd: "/workspace/unconfirmed",
    closing: false,
    transitionGeneration: 0,
    transitionInFlight: null,
    sseClients: new Set(),
    rpcUnsubscribe: () => {},
    rpc: { stop: async () => ({ ok: false, timedOut: true }), dispose: () => { throw new Error("must not dispose"); } },
  };
  closeTabsMap.set(unconfirmedStopTab.id, unconfirmedStopTab);
  await assert.rejects(() => closeTab(unconfirmedStopTab.id), (error) => error.statusCode === 500 && /still open/.test(error.message));
  assert.equal(closeTabsMap.has(unconfirmedStopTab.id), true, "an unconfirmed stop must keep the tab registered");
  assert.equal(unconfirmedStopTab.closing, false);
  assert.equal(rememberedUndo, 0, "an unconfirmed stop must not offer Undo");
  assert.equal(watcherUnsubscribed, 0);
  closeTabsMap.delete(unconfirmedStopTab.id);

  // Reload and CWD transitions must succeed on the surviving tab after rejected stop().
  const reloadTx = beginTabTransition(fencedCloseTab, "reload");
  assert.equal(reloadTx.isCurrent(), true);
  reloadTx.release();
  const cwdTx = beginTabTransition(fencedCloseTab, "cwd");
  assert.equal(cwdTx.isCurrent(), true);
  cwdTx.release();

  closeStopShouldFail = false;
  await closeTab(fencedCloseTab.id);
  assert.equal(closeTabsMap.has(fencedCloseTab.id), false, "retried closeTab must succeed once stop() stops rejecting");

  // 2d. Behavioral verification (W2-R1): pending /api/events handshake must reject and never register
  // when remote PIN auth changes, network rebinds, or shutdown occurs during resolvedPiRuntimeVersions await.
  const rebindFn = extractFn("closeSseClientsForRebind");
  const authChangeFn = extractFn("closeSseClientsForRemoteAuthChange");
  const eventsIdx = serverSource.indexOf('if (url.pathname === "/api/events" && req.method === "GET") {');
  assert.ok(eventsIdx >= 0, "expected GET /api/events handler in bin/pi-webui.mjs");
  let eventsDepth = 0;
  let eventsEnd = -1;
  for (let i = serverSource.indexOf("{", eventsIdx); i < serverSource.length; i += 1) {
    if (serverSource[i] === "{") eventsDepth += 1;
    else if (serverSource[i] === "}") {
      eventsDepth -= 1;
      if (eventsDepth === 0) { eventsEnd = i + 1; break; }
    }
  }
  const eventsBlock = serverSource.slice(eventsIdx, eventsEnd);
  const sseTabs = new Map();
  const makeEventsHarness = (initialAuthRequired) => {
    let remoteAuthEnabled = initialAuthRequired;
    let shutdownInProgress = false;
    let resolveVersion;
    const versionEntered = new Promise((r) => { resolveVersion = { markEntered: r }; });
    const versionGate = new Promise((r) => { resolveVersion.release = r; });
    const responses = [];
    const buildSse = new Function(
      "deps",
      `
        let sseAdmissionGeneration = 0;
        let shutdownInProgress = false;
        const {
          tabs, options, piPackageJson, packageJson, bootIdentity, webuiDevServer,
          getRequestedTab, resolvedOutputModeDefault, negotiateOutputMode, evictSlowSseClient,
          resolvedPiRuntimeVersions, shouldChallengeRemoteAuth, sendRemoteAuthRequired, sendJson,
          makeHttpError, encodeBrowserSseEvent, writeSseFrame, sendSseToClient, rpcSupervisor,
          rpcSupervisorSnapshot, rpcSupervisorBrowserState, tabActivitySnapshot,
          pendingExtensionUiRequests, publicAppRunnerState, replayExtensionStatuses,
          replayExtensionWidgets, replayGitWorkflowFallbackLifecycle, publicSessionSummaryState,
          replayPendingExtensionUiRequests, recordEvent, remoteAuthStatus, isLocalHost,
          isWorkspaceSwitchInProgress, workspaceSwitchReadUnavailableError,
          sessionHistory, historyVersion, sidebarOrganization,
        } = deps;
        ${rebindFn}
        ${authChangeFn}
        async function handleEvents(req, res, url) {
          ${eventsBlock}
        }
        return {
          handleEvents,
          closeSseClientsForRemoteAuthChange,
          closeSseClientsForRebind,
          markShutdown: () => { shutdownInProgress = true; sseAdmissionGeneration += 1; },
        };
      `,
    );
    const tab = {
      id: "tab-sse-race",
      title: "SSE Race Tab",
      cwd: "/tmp",
      closing: false,
      sseClients: new Set(),
      rpc: { child: { pid: 123 }, startedAt: Date.now() },
      appRunner: null,
      sessionSummary: null,
    };
    sseTabs.set(tab.id, tab);
    const api = buildSse({
      tabs: sseTabs,
      options: { agent: "pi", piBin: "pi", port: 8787 },
      piPackageJson: { version: "1.0.0" },
      packageJson: { version: "0.11.7" },
      bootIdentity: "boot-race-test",
      webuiDevServer: false,
      getRequestedTab: () => tab,
      resolvedOutputModeDefault: () => ({ mode: "normal", source: "default" }),
      negotiateOutputMode: () => ({ requestedMode: "normal", protocolVersion: 1, activeMode: "normal" }),
      evictSlowSseClient: (c) => { c.evicted = true; if (c.keepAliveTimer) clearInterval(c.keepAliveTimer); tab.sseClients.delete(c); },
      resolvedPiRuntimeVersions: async () => { resolveVersion.markEntered(); await versionGate; return { activeVersion: "1.0.0" }; },
      shouldChallengeRemoteAuth: () => remoteAuthEnabled,
      sendRemoteAuthRequired: (_req, _res) => { responses.push({ kind: "auth-401" }); },
      sendJson: (_res, status, body) => { responses.push({ kind: "json", status, body }); },
      makeHttpError: (statusCode, message) => Object.assign(new Error(message), { statusCode }),
      encodeBrowserSseEvent: (e) => JSON.stringify(e),
      writeSseFrame: () => true,
      sendSseToClient: () => true,
      rpcSupervisor: null,
      rpcSupervisorSnapshot: null,
      rpcSupervisorBrowserState: () => ({}),
      tabActivitySnapshot: () => ({}),
      pendingExtensionUiRequests: () => [],
      publicAppRunnerState: () => null,
      replayExtensionStatuses: () => {},
      replayExtensionWidgets: () => {},
      replayGitWorkflowFallbackLifecycle: () => {},
      publicSessionSummaryState: () => null,
      replayPendingExtensionUiRequests: () => {},
      recordEvent: () => {},
      remoteAuthStatus: () => ({ required: remoteAuthEnabled }),
      isLocalHost: () => false,
      isWorkspaceSwitchInProgress: () => false,
      workspaceSwitchReadUnavailableError: () => Object.assign(new Error("A workspace switch is in progress. Retry shortly."), { statusCode: 503 }),
      sessionHistory: null,
      historyVersion: 0,
      sidebarOrganization: null,
    });
    const fakeReq = { method: "GET", destroyed: false, on() {}, off() {} };
    let writeHeadCalls = 0;
    const fakeRes = {
      destroyed: false,
      writableEnded: false,
      on() {},
      off() {},
      writeHead() { writeHeadCalls += 1; },
      end() { this.writableEnded = true; },
    };
    return {
      api,
      tab,
      fakeReq,
      fakeRes,
      versionEntered,
      releaseVersion: () => resolveVersion.release(),
      setRemoteAuthEnabled: (v) => { remoteAuthEnabled = v; },
      responses,
      getWriteHeadCalls: () => writeHeadCalls,
    };
  };

  // Case A: remote PIN auth enabled while /api/events awaits resolvedPiRuntimeVersions.
  {
    const h = makeEventsHarness(false);
    const pending = h.api.handleEvents(h.fakeReq, h.fakeRes, new URL("http://127.0.0.1:8787/api/events?tab=tab-sse-race"));
    await h.versionEntered;
    h.setRemoteAuthEnabled(true);
    h.api.closeSseClientsForRemoteAuthChange();
    h.releaseVersion();
    await pending;
    assert.equal(h.getWriteHeadCalls(), 0, "stale SSE handshake after remote auth change must not send HTTP 200 headers");
    assert.equal(h.tab.sseClients.size, 0, "stale SSE handshake after remote auth change must not register client");
    assert.deepEqual(h.responses, [{ kind: "auth-401" }], "stale SSE handshake after remote auth enable must receive remote auth challenge");
  }

  // Case B: network rebind during pending /api/events await invalidates handshake with 503.
  {
    const h = makeEventsHarness(false);
    const pending = h.api.handleEvents(h.fakeReq, h.fakeRes, new URL("http://127.0.0.1:8787/api/events?tab=tab-sse-race"));
    await h.versionEntered;
    h.api.closeSseClientsForRebind("0.0.0.0");
    h.releaseVersion();
    await pending;
    assert.equal(h.getWriteHeadCalls(), 0, "stale SSE handshake after rebind must not send HTTP 200 headers");
    assert.equal(h.tab.sseClients.size, 0, "stale SSE handshake after rebind must not register client");
    assert.equal(h.responses[0]?.status, 503);
  }
}

// 3. Real-server harness tests with a controllable direct-mode fake Pi child.
const tempRoot = await mkdtemp(path.join(tmpdir(), "pi-webui-tab-lifecycle-"));
const cwdA = join(tempRoot, "workspace-a");
const cwdB = join(tempRoot, "workspace-b");
const cwdC = join(tempRoot, "workspace-c");
await mkdir(cwdA, { recursive: true });
await mkdir(cwdB, { recursive: true });
await mkdir(cwdC, { recursive: true });

const controlPath = join(tempRoot, "control.json");
const logPath = join(tempRoot, "lifecycle.jsonl");
const escapedPidPath = join(tempRoot, "escaped-pids.jsonl");
const fixturePath = join(tempRoot, "controllable-pi.mjs");

async function setControl(next) {
  await writeFile(controlPath, JSON.stringify(next));
}

await setControl({
  exitDelayMs: 350,
  isStreaming: false,
  escapeGrandchildOnTerm: false,
});

await writeFile(fixturePath, `#!/usr/bin/env node
import { spawn } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import readline from "node:readline";

const controlPath = process.env.LIFECYCLE_CONTROL_PATH;
const logPath = process.env.LIFECYCLE_LOG_PATH;
const escapedPidPath = process.env.LIFECYCLE_ESCAPED_PID_PATH;
const sessionId = "session-" + process.pid;
const sessionFile = process.argv.includes("--session")
  ? process.argv[process.argv.indexOf("--session") + 1]
  : process.env.LIFECYCLE_DEFAULT_SESSION;

function readControl() {
  try { return JSON.parse(readFileSync(controlPath, "utf8")); } catch { return {}; }
}
function record(event, extra = {}) {
  appendFileSync(logPath, JSON.stringify({ event, pid: process.pid, cwd: process.cwd(), ts: Date.now(), ...extra }) + "\\n");
}

record("start", { sessionFile });

let exiting = false;
process.on("SIGTERM", () => {
  if (exiting) return;
  exiting = true;
  const ctrl = readControl();
  record("sigterm", { delayMs: ctrl.exitDelayMs || 0, escape: Boolean(ctrl.escapeGrandchildOnTerm) });
  if (ctrl.ignoreSigterm) {
    record("sigterm_ignored");
    return;
  }
  const waitMs = Number(ctrl.exitDelayMs) || 0;
  setTimeout(() => {
    record("exit");
    process.exit(0);
  }, waitMs);
});

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
let isStreaming = false;
let stdinPaused = false;

rl.on("line", (line) => {
  if (stdinPaused || !line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const ctrl = readControl();
  if (msg.type === "get_state") {
    console.log(JSON.stringify({
      type: "response",
      id: msg.id,
      command: "get_state",
      success: true,
      data: {
        isStreaming: isStreaming || ctrl.isStreaming === true,
        isCompacting: false,
        sessionId,
        sessionFile,
      },
    }));
    return;
  }
  if (msg.type === "get_messages") {
    console.log(JSON.stringify({ type: "response", id: msg.id, command: "get_messages", success: true, data: { messages: [] } }));
    return;
  }
  if (msg.type === "get_available_models") {
    console.log(JSON.stringify({ type: "response", id: msg.id, command: "get_available_models", success: true, data: { models: [] } }));
    return;
  }
  if (msg.type === "get_commands") {
    console.log(JSON.stringify({ type: "response", id: msg.id, command: "get_commands", success: true, data: { commands: [] } }));
    return;
  }
  if (msg.type === "prompt") {
    const text = String(msg.message || "");
    if (text === "emit-probe") {
      console.log(JSON.stringify({ type: "response", id: msg.id, command: "prompt", success: true, data: {} }));
      console.log(JSON.stringify({ type: "agent_start" }));
      console.log(JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "probe-delivered-" + process.pid }] } }));
      console.log(JSON.stringify({ type: "agent_end" }));
      return;
    }
    if (text === "pause-stdin") {
      stdinPaused = true;
      console.log(JSON.stringify({ type: "response", id: msg.id, command: "prompt", success: true, data: {} }));
      setInterval(() => {}, 1000);
      rl.pause();
      process.stdin.pause();
      return;
    }
    if (text === "exit-now") {
      console.log(JSON.stringify({ type: "response", id: msg.id, command: "prompt", success: true, data: {} }));
      setTimeout(() => process.exit(0), 20);
      return;
    }
    console.log(JSON.stringify({ type: "response", id: msg.id, command: "prompt", success: true, data: {} }));
    console.log(JSON.stringify({ type: "agent_start" }));
    console.log(JSON.stringify({ type: "agent_end" }));
    return;
  }
  console.log(JSON.stringify({ type: "response", id: msg.id, command: msg.type, success: true, data: {} }));
});
`, { mode: 0o755 });

const port = await freePort();
const serverChild = spawn(process.execPath, [
  serverScript,
  "--cwd", cwdA,
  "--host", "127.0.0.1",
  "--port", String(port),
  "--pi", fixturePath,
], {
  stdio: ["ignore", "pipe", "pipe"],
  env: {
    ...process.env,
    HOME: tempRoot,
    PI_WEBUI_RPC_SUPERVISOR: "0",
    PI_CODING_AGENT_DIR: join(tempRoot, "agent"),
    PI_WEBUI_SETTINGS_FILE: join(tempRoot, "settings.json"),
    NODE_ENV: "test",
    PI_WEBUI_UPDATE_TEST_HOME: tempRoot,
    LIFECYCLE_CONTROL_PATH: controlPath,
    LIFECYCLE_LOG_PATH: logPath,
    LIFECYCLE_ESCAPED_PID_PATH: escapedPidPath,
    LIFECYCLE_DEFAULT_SESSION: join(tempRoot, "sessions", "default.jsonl"),
  },
});
let serverOutput = "";
serverChild.stdout.on("data", (chunk) => { serverOutput += String(chunk); });
serverChild.stderr.on("data", (chunk) => { serverOutput += String(chunk); });

async function killEscapedPids() {
  try {
    const raw = await readFile(escapedPidPath, "utf8");
    for (const line of raw.trim().split("\n").filter(Boolean)) {
      const { pid } = JSON.parse(line);
      if (Number.isInteger(pid) && pid > 1) {
        try { process.kill(-pid, "SIGKILL"); } catch { /* ignore */ }
        try { process.kill(pid, "SIGKILL"); } catch { /* ignore */ }
      }
    }
  } catch { /* no escaped pids */ }
}

try {
  const health = await waitForCondition(async () => {
    if (serverChild.exitCode !== null) throw new Error(`server exited early:\n${serverOutput}`);
    const res = await httpJson(port, "/api/health");
    return res.status === 200 ? res.body : null;
  }, { timeoutMs: 15_000, intervalMs: 100, label: "server /api/health" });
  assert.ok(typeof health.bootIdentity === "string" && health.bootIdentity.length > 0, "/api/health must expose bootIdentity");

  const tabsRes = await httpJson(port, "/api/tabs");
  const tabId = tabsRes.body?.data?.tabs?.[0]?.id;
  assert.ok(tabId, "initial tab should exist");

  // 3a. SSE first-chunk atomicity with bootIdentity + early disconnect leak check.
  {
    const sse = await fetch(`http://127.0.0.1:${port}/api/events?tab=${encodeURIComponent(tabId)}`, { signal: AbortSignal.timeout(5_000) });
    assert.equal(sse.status, 200);
    const reader = sse.body.getReader();
    const first = await reader.read();
    assert.equal(first.done, false);
    const text = new TextDecoder().decode(first.value);
    assert.match(text, /webui_connected/, "first SSE chunk must contain webui_connected");
    const dataLine = text.split("\n").find((line) => line.startsWith("data: ") && line.includes("webui_connected"));
    assert.ok(dataLine, "first chunk should contain a parseable webui_connected data line");
    const connectedPayload = JSON.parse(dataLine.slice("data: ".length));
    assert.equal(connectedPayload.bootIdentity, health.bootIdentity, "webui_connected must carry the server's bootIdentity");
    await reader.cancel().catch(() => {});

    // Rapid early disconnects before headers arrive must leave zero registered sseClients.
    await Promise.all(Array.from({ length: 5 }, () => new Promise((resolve) => {
      const sock = connect({ host: "127.0.0.1", port });
      sock.once("connect", () => {
        sock.write(`GET /api/events?tab=${encodeURIComponent(tabId)} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n\r\n`);
        setImmediate(() => {
          sock.destroy();
          resolve();
        });
      });
      sock.once("error", () => resolve());
    })));
    await waitForCondition(async () => {
      const refreshed = await httpJson(port, "/api/tabs");
      return refreshed.body?.data?.tabs?.find((item) => item.id === tabId)?.clientCount === 0;
    }, { timeoutMs: 3_000, label: "zero sseClients after early disconnects" });
  }

  // 3b. Delayed-exit direct reload AND direct CWD replacement must wait for old child exit before spawning replacement.
  {
    const initialPid = (await httpJson(port, "/api/tabs")).body.data.tabs.find((t) => t.id === tabId).pid;
    const reloadRes = await httpJson(port, "/api/prompt", { method: "POST", body: { tab: tabId, message: "/reload" } });
    assert.equal(reloadRes.status, 200, `direct reload should succeed: ${reloadRes.body?.error || reloadRes.text}`);
    const afterReloadPid = (await httpJson(port, "/api/tabs")).body.data.tabs.find((t) => t.id === tabId).pid;
    assert.notEqual(afterReloadPid, initialPid, "reload must spawn a replacement child");

    const { oldExit, newStart } = await waitForCondition(async () => {
      const logAfterReload = await readLifecycleLog(logPath);
      const foundOld = logAfterReload.find((entry) => entry.event === "exit" && entry.pid === initialPid);
      const foundNew = logAfterReload.find((entry) => entry.event === "start" && entry.pid === afterReloadPid);
      return foundOld && foundNew ? { oldExit: foundOld, newStart: foundNew } : null;
    }, { timeoutMs: 5_000, label: "reload old exit and replacement start in lifecycle log" });
    assert.ok(newStart.ts >= oldExit.ts, `direct reload must await old child exit (${oldExit.ts}) before starting replacement (${newStart.ts})`);

    const cwdRes = await httpJson(port, `/api/tabs/${encodeURIComponent(tabId)}`, { method: "PATCH", body: { cwd: cwdB } });
    assert.equal(cwdRes.status, 200, `direct CWD update should succeed: ${cwdRes.body?.error || cwdRes.text}`);
    const afterCwdPid = (await httpJson(port, "/api/tabs")).body.data.tabs.find((t) => t.id === tabId).pid;
    assert.notEqual(afterCwdPid, afterReloadPid, "CWD update must spawn a replacement child");

    const { prevExit, cwdStart } = await waitForCondition(async () => {
      const logAfterCwd = await readLifecycleLog(logPath);
      const foundPrev = logAfterCwd.find((entry) => entry.event === "exit" && entry.pid === afterReloadPid);
      const foundCwd = logAfterCwd.find((entry) => entry.event === "start" && entry.pid === afterCwdPid);
      return foundPrev && foundCwd ? { prevExit: foundPrev, cwdStart: foundCwd } : null;
    }, { timeoutMs: 5_000, label: "CWD old exit and replacement start in lifecycle log" });
    assert.ok(cwdStart.ts >= prevExit.ts, `direct CWD replacement must await old child exit (${prevExit.ts}) before starting replacement (${cwdStart.ts})`);
  }

  // 3c. Failed reload (streaming 409) preserves old event delivery (old rpcUnsubscribe remains active).
  {
    const sseEvents = [];
    const sseController = new AbortController();
    const sseRes = await fetch(`http://127.0.0.1:${port}/api/events?tab=${encodeURIComponent(tabId)}`, { signal: sseController.signal });
    const reader = sseRes.body.getReader();
    const decoder = new TextDecoder();
    let sseBuffer = "";
    const pump = (async () => {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });
          const frames = sseBuffer.split("\n\n");
          sseBuffer = frames.pop() || "";
          for (const frame of frames) {
            const line = frame.split("\n").find((l) => l.startsWith("data: "));
            if (line) {
              try { sseEvents.push(JSON.parse(line.slice(6))); } catch { /* ignore */ }
            }
          }
        }
      } catch { /* aborted */ }
    })();

    await waitForCondition(() => sseEvents.some((e) => e.type === "webui_connected"), { label: "webui_connected" });
    await setControl({ exitDelayMs: 350, isStreaming: true, escapeGrandchildOnTerm: false });
    const rejectedReload = await httpJson(port, "/api/prompt", { method: "POST", body: { tab: tabId, message: "/reload" } });
    assert.equal(rejectedReload.status, 409, "reload while streaming must reject with 409");

    await setControl({ exitDelayMs: 350, isStreaming: false, escapeGrandchildOnTerm: false });
    const probeRes = await httpJson(port, "/api/prompt", { method: "POST", body: { tab: tabId, message: "emit-probe" } });
    assert.equal(probeRes.status, 200);
    await waitForCondition(
      () => sseEvents.some((e) => e.type === "message_end" && JSON.stringify(e).includes("probe-delivered-")),
      { timeoutMs: 5_000, label: "live SSE event after rejected reload" },
    );
    sseController.abort();
    await pump;
  }

  // 3d. Concurrent reload/CWD rejects with 409, and closeTab during an in-flight transition never attaches a superseded owner.
  {
    await setControl({ exitDelayMs: 600, isStreaming: false, escapeGrandchildOnTerm: false });
    const firstCwdPromise = httpJson(port, `/api/tabs/${encodeURIComponent(tabId)}`, { method: "PATCH", body: { cwd: cwdA } });
    await delay(80);
    const concurrentReload = await httpJson(port, "/api/prompt", { method: "POST", body: { tab: tabId, message: "/reload" } });
    const concurrentCwd = await httpJson(port, `/api/tabs/${encodeURIComponent(tabId)}`, { method: "PATCH", body: { cwd: cwdC } });
    assert.equal(concurrentReload.status, 409, `concurrent reload during CWD change must return 409 (got ${concurrentReload.status})`);
    assert.equal(concurrentCwd.status, 409, `concurrent CWD change must return 409 (got ${concurrentCwd.status})`);
    const firstCwdRes = await firstCwdPromise;
    assert.equal(firstCwdRes.status, 200, "the winning CWD transition should complete cleanly");

    // Create a second tab so closing it is allowed, start a slow reload on it, then close it mid-stop.
    const secondTabRes = await httpJson(port, "/api/tabs", { method: "POST", body: { cwd: cwdA, title: "race-close-tab" } });
    assert.equal(secondTabRes.status, 201);
    const secondTabId = secondTabRes.body.data.tab.id;
    const startsBeforeCloseRace = (await readLifecycleLog(logPath)).filter((entry) => entry.event === "start").length;

    const slowReloadPromise = httpJson(port, "/api/prompt", { method: "POST", body: { tab: secondTabId, message: "/reload" } });
    await delay(80);
    const closeRes = await httpJson(port, `/api/tabs/${encodeURIComponent(secondTabId)}`, { method: "DELETE" });
    assert.equal(closeRes.status, 200, `closing tab mid-transition should succeed: ${closeRes.body?.error || closeRes.text}`);
    const slowReloadRes = await slowReloadPromise;
    assert.equal(slowReloadRes.status, 409, `in-flight reload invalidated by closeTab must fail with 409 (got ${slowReloadRes.status})`);

    const tabsAfterClose = (await httpJson(port, "/api/tabs")).body.data.tabs;
    assert.equal(tabsAfterClose.some((t) => t.id === secondTabId), false, "closed tab must not remain registered");
    const startsAfterCloseRace = (await readLifecycleLog(logPath)).filter((entry) => entry.event === "start").length;
    assert.equal(startsAfterCloseRace, startsBeforeCloseRace, "reload invalidated during oldRpc.stop() must not spawn a replacement child");
  }

  // 3e. Definite pre-send/admission errors clear tab.activity.isWorking, while unknown-outcome timeouts do NOT.
  {
    const activityTabRes = await httpJson(port, "/api/tabs", { method: "POST", body: { cwd: cwdA, title: "activity-tab" } });
    assert.equal(activityTabRes.status, 201);
    const activityTabId = activityTabRes.body.data.tab.id;

    // Definite pre-send admission error (UPDATE_FENCED via acquire.guard).
    const effectsDir = join(tempRoot, ".local", "state", "pi-webui-updates", "effects");
    const guardFile = join(effectsDir, "acquire.guard");
    await mkdir(effectsDir, { recursive: true, mode: 0o700 });
    await writeFile(guardFile, "test-fence\n");
    try {
      const fencedRes = await httpJson(port, "/api/prompt", { method: "POST", body: { tab: activityTabId, message: "blocked by update fence" } });
      assert.equal(fencedRes.status, 500, "update-fenced prompt should fail");
      const afterFenced = (await httpJson(port, "/api/tabs")).body.data.tabs.find((t) => t.id === activityTabId);
      assert.equal(afterFenced.activity.isWorking, false, "definite pre-send admission error (UPDATE_FENCED) must clear tab.activity.isWorking");
    } finally {
      await rm(guardFile, { force: true });
    }

    // Unknown-outcome timeout: pause child stdin and write a payload larger than the pipe buffer (>64 KiB)
    // so PiRpcProcess.waitForStdinDrain rejects with PI_RPC_STDIN_WRITE_TIMEOUT (~5s).
    const pauseRes = await httpJson(port, "/api/prompt", { method: "POST", body: { tab: activityTabId, message: "pause-stdin" } });
    assert.equal(pauseRes.status, 200);
    const oversizedPrompt = "x".repeat(512 * 1024);
    const timeoutRes = await httpJson(port, "/api/prompt", {
      method: "POST",
      body: { tab: activityTabId, message: oversizedPrompt },
      timeoutMs: 15_000,
    });
    assert.equal(timeoutRes.status, 500, "backpressured stdin flush timeout should fail with 500");
    assert.match(String(timeoutRes.body?.error || ""), /Timed out flushing/i);
    const afterTimeout = (await httpJson(port, "/api/tabs")).body.data.tabs.find((t) => t.id === activityTabId);
    assert.equal(afterTimeout.activity.isWorking, true, "unknown-outcome write/RPC timeout must NOT falsely clear tab.activity.isWorking");

    // Definite pre-send transport-not-running error on a dead direct child clears isWorking.
    const deadTabRes = await httpJson(port, "/api/tabs", { method: "POST", body: { cwd: cwdA, title: "dead-rpc-tab" } });
    assert.equal(deadTabRes.status, 201);
    const deadTabId = deadTabRes.body.data.tab.id;
    await httpJson(port, "/api/prompt", { method: "POST", body: { tab: deadTabId, message: "exit-now" } });
    await waitForCondition(async () => {
      const t = (await httpJson(port, "/api/tabs")).body.data.tabs.find((item) => item.id === deadTabId);
      return t && t.running === false;
    }, { timeoutMs: 5_000, label: "dead-rpc-tab child exit" });
    const deadPromptRes = await httpJson(port, "/api/prompt", { method: "POST", body: { tab: deadTabId, message: "hello dead child" } });
    assert.equal(deadPromptRes.status, 500);
    assert.match(String(deadPromptRes.body?.error || ""), /not running/i);
    const afterDeadPrompt = (await httpJson(port, "/api/tabs")).body.data.tabs.find((t) => t.id === deadTabId);
    assert.equal(afterDeadPrompt.activity.isWorking, false, "definite pre-send transport-not-running error must clear tab.activity.isWorking");

    await httpJson(port, `/api/tabs/${encodeURIComponent(activityTabId)}`, { method: "DELETE" });
    await httpJson(port, `/api/tabs/${encodeURIComponent(deadTabId)}`, { method: "DELETE" });
  }

  // 3f. SIGTERM-ignoring direct child forces SIGKILL escalation and still blocks replacement until termination (POSIX).
  if (posix) {
    const stubbornTabRes = await httpJson(port, "/api/tabs", { method: "POST", body: { cwd: cwdA, title: "stubborn-stop-tab" } });
    assert.equal(stubbornTabRes.status, 201);
    const stubbornTabId = stubbornTabRes.body.data.tab.id;
    const stubbornOldPid = stubbornTabRes.body.data.tab.pid;

    await setControl({ exitDelayMs: 0, isStreaming: false, ignoreSigterm: true });
    const reloadStartedAt = Date.now();
    const reloadRes = await httpJson(port, "/api/prompt", {
      method: "POST",
      body: { tab: stubbornTabId, message: "/reload" },
      timeoutMs: 20_000,
    });
    assert.equal(reloadRes.status, 200, `SIGTERM-ignoring direct child should be reaped via SIGKILL before reload completes: ${reloadRes.body?.error || reloadRes.text}`);
    const stubbornNewPid = (await httpJson(port, "/api/tabs")).body.data.tabs.find((t) => t.id === stubbornTabId).pid;
    assert.notEqual(stubbornNewPid, stubbornOldPid);
    assert.equal(pidAlive(stubbornOldPid), false, "SIGTERM-ignoring old direct child must be dead before replacement is active");

    const { ignoredEntry, replacementStart } = await waitForCondition(async () => {
      const entries = await readLifecycleLog(logPath);
      const ignored = entries.find((e) => e.event === "sigterm_ignored" && e.pid === stubbornOldPid);
      const started = entries.find((e) => e.event === "start" && e.pid === stubbornNewPid);
      return ignored && started ? { ignoredEntry: ignored, replacementStart: started } : null;
    }, { timeoutMs: 5_000, label: "sigterm_ignored and replacement start log entries" });
    assert.ok(
      replacementStart.ts - reloadStartedAt >= 2_500,
      `replacement must wait for SIGTERM grace + SIGKILL reap before spawning (elapsed ${replacementStart.ts - reloadStartedAt}ms, ignored at ${ignoredEntry.ts})`,
    );
    await setControl({ exitDelayMs: 0, isStreaming: false, ignoreSigterm: false });
    await httpJson(port, `/api/tabs/${encodeURIComponent(stubbornTabId)}`, { method: "DELETE" });
  }

  // Verify the server never crashed or emitted ERR_HTTP_HEADERS_SENT across all failure scenarios.
  assert.equal(serverChild.exitCode, null, "server must remain alive after all lifecycle failure tests");
  assert.doesNotMatch(serverOutput, /ERR_HTTP_HEADERS_SENT/, "server must never throw ERR_HTTP_HEADERS_SENT");
} finally {
  await killEscapedPids();
  if (serverChild.exitCode === null) {
    serverChild.kill("SIGTERM");
    await new Promise((resolve) => serverChild.once("exit", resolve));
  }
  // Ensure no fixture child process survived.
  const entries = await readLifecycleLog(logPath);
  for (const pid of new Set(entries.map((entry) => entry.pid))) {
    if (pidAlive(pid)) {
      try { process.kill(-pid, "SIGKILL"); } catch { /* ignore */ }
      try { process.kill(pid, "SIGKILL"); } catch { /* ignore */ }
    }
  }
  await rm(tempRoot, { recursive: true, force: true });
}

console.log("tab-lifecycle-failures-harness.test.mjs passed");
