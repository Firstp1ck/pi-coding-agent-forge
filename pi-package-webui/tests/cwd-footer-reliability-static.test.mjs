import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  GIT_FOOTER_PAYLOAD_REQUEST_TIMEOUT_MS,
  GIT_FOOTER_PAYLOAD_SETTLEMENT_TIMEOUT_MS,
  GIT_FOOTER_WEBUI_PAYLOAD_TYPE,
  GIT_FOOTER_WEBUI_PAYLOAD_VERSION,
  GIT_FOOTER_WEBUI_STATUS_KEY,
  createGitFooterController,
} from "../public/git-footer-controller.mjs";
import { createTabScopedRegistry } from "../public/tab-scoped-state.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [app, server, supervisor] = await Promise.all([
  readFile(join(root, "public", "app.js"), "utf8"),
  readFile(join(root, "bin", "pi-webui.mjs"), "utf8"),
  readFile(join(root, "bin", "pi-webui-rpc-supervisor.mjs"), "utf8"),
]);

assert.match(
  app,
  /function pickCwd\(tab, initialCwd[\s\S]*?if \(pathPickerState\) \{[\s\S]*?working-directory picker is already open[\s\S]*?pathPickerSearchInput\.focus/,
  "a duplicate cwd action should focus the existing picker and explain why no second picker opened",
);
assert.match(
  app,
  /async function changeActiveTabCwd\(\)[\s\S]*?title: "Changing working folder…"[\s\S]*?The existing working folder was kept[\s\S]*?surfaceRuntimeDiagnostic\("Working folder change failed", message\)/,
  "cwd restarts should show immediate progress and transcript-visible failures with an atomicity explanation",
);
assert.match(
  app,
  /const changedTabId = response\.data\?\.tab\?\.id \|\| tab\.id;[\s\S]*?resetGitWorkflowForTab\(changedTabId\);[\s\S]*?clearGitFooterPayloadState\(changedTabId\);[\s\S]*?if \(!isCurrentTabContext\(tabContext\)\)/,
  "a cwd change that finishes after a tab switch should invalidate that tab's old footer state",
);
assert.match(
  app,
  /if \(response\.data\?\.changed !== false\) closeFileViewer\(\);\s*const nextContext = setActiveTabId\(response\.data\?\.tab\?\.id \|\| activeTabId\);\s*resetActiveTabUi\(\);/,
  "a successful cwd change should discard the old workspace viewer instead of restoring its path in the replacement workspace",
);

// Behavioral checks + negative controls for the extracted Git footer controller reliability invariants.
{
  const timers = new Map();
  let nextTimerId = 1;
  const capturedRequests = [];
  const statusEntries = new Map();
  let rpcRefreshAvailable = true;
  let extensionDetected = true;
  let commandsLoaded = true;
  let activeTabId = "tab-cwd";
  let alive = true;
  let renderCount = 0;

  const controller = createGitFooterController({
    tabScopedState: createTabScopedRegistry(),
    getContext: (tabId = activeTabId) => ({ tabId, generation: 1 }),
    isCurrent: (ctx) => ctx?.tabId === activeTabId && ctx?.generation === 1,
    isAlive: () => alive,
    setTimer: (fn, ms) => {
      const id = nextTimerId++;
      timers.set(id, { id, fn, ms });
      return id;
    },
    clearTimer: (id) => timers.delete(id),
    getActiveTabId: () => activeTabId,
    getStatusEntries: () => statusEntries,
    getAvailableCommands: () => (commandsLoaded ? [{ name: "git-footer-refresh" }] : []),
    getRawAvailableCommands: () => (commandsLoaded ? [{ name: "git-footer-refresh" }] : []),
    getOptionalFeatureAvailability: () => ({ gitFooterStatus: extensionDetected }),
    hasAvailableCommand: (name) => name === "git-footer-refresh" && extensionDetected,
    resolveAvailableCommandName: (name) => (name === "git-footer-refresh" && rpcRefreshAvailable ? "git-footer-refresh" : ""),
    api: async (url, opts) => {
      capturedRequests.push({ url, opts });
      return { ok: true };
    },
    renderFooter: () => { renderCount += 1; },
  });

  // Fallback copy distinguishes discovery, waiting, failed, cleared/idle, and unavailable states.
  assert.equal(controller.fallbackMessage(), "Loading git footer status…", "detected extension should report loading");
  extensionDetected = false;
  assert.equal(controller.fallbackMessage(), "Git footer status extension unavailable", "undetected extension should report unavailable");
  extensionDetected = true;

  // Request is bounded by AbortSignal timeout and arms bounded settlement timer.
  await controller.requestPayload({ tabId: "tab-cwd", generation: 1 }, { force: true });
  assert.equal(capturedRequests.length, 1);
  assert.ok(capturedRequests[0].opts.signal instanceof AbortSignal, "hung footer refresh HTTP request must be bounded by AbortSignal");
  assert.equal(GIT_FOOTER_PAYLOAD_REQUEST_TIMEOUT_MS, 10_000);
  assert.equal(controller.fallbackMessage(), "Loading git footer status…");
  assert.equal(timers.size, 1);
  const firstTimer = [...timers.values()][0];
  assert.equal(firstTimer.ms, GIT_FOOTER_PAYLOAD_SETTLEMENT_TIMEOUT_MS);

  // Negative control: stale request serial callback after clearPayloadState must NOT flip state to failed.
  const staleCallback = firstTimer.fn;
  controller.clearPayloadState("tab-cwd");
  controller.settlePayload("tab-cwd", "waiting");
  staleCallback();
  assert.equal(controller.state.payloadStateByTab.get("tab-cwd")?.phase, "waiting", "negative control: stale settlement callback must not overwrite newer state");

  // Active serial timeout transitions waiting -> failed with actionable message.
  controller.clearPayloadState("tab-cwd");
  await controller.requestPayload({ tabId: "tab-cwd", generation: 1 }, { force: true });
  const activeTimer = [...timers.values()][0];
  timers.delete(activeTimer.id);
  activeTimer.fn();
  assert.equal(controller.state.payloadStateByTab.get("tab-cwd")?.phase, "failed");
  assert.equal(controller.fallbackMessage(), "Git footer status was not received — refresh to retry");

  // Late valid live payload recovers failed footer state -> ready; invalid JSON keeps it failed.
  const bad = controller.handleStatusUpdate("{invalid", "tab-cwd");
  assert.equal(bad.valid, false);
  assert.equal(controller.state.payloadStateByTab.get("tab-cwd")?.phase, "failed");
  const validRaw = JSON.stringify({
    type: GIT_FOOTER_WEBUI_PAYLOAD_TYPE,
    version: GIT_FOOTER_WEBUI_PAYLOAD_VERSION,
    main: [{ key: "tokens", label: "tokens", value: "1k" }],
    meta: [{ key: "cwd", label: "cwd", value: "/tmp" }],
  });
  const good = controller.handleStatusUpdate(validRaw, "tab-cwd");
  assert.equal(good.valid, true);
  assert.equal(controller.state.payloadStateByTab.get("tab-cwd")?.phase, "ready");

  // Clearing status moves to idle fallback copy.
  controller.handleStatusUpdate("", "tab-cwd");
  assert.equal(controller.state.payloadStateByTab.get("tab-cwd")?.phase, "idle");
  assert.equal(controller.fallbackMessage(), "Git footer status unavailable — refresh to retry");

  // RPC command discovery timeout settles with actionable reload message.
  rpcRefreshAvailable = false;
  controller.requestPayload({ tabId: "tab-cwd", generation: 1 }, { force: true });
  const discoveryTimer = [...timers.values()][0];
  assert.equal(discoveryTimer.ms, GIT_FOOTER_PAYLOAD_SETTLEMENT_TIMEOUT_MS);
  timers.delete(discoveryTimer.id);
  discoveryTimer.fn();
  assert.equal(controller.state.payloadStateByTab.get("tab-cwd")?.phase, "failed");
  assert.equal(controller.fallbackMessage(), "Git footer refresh command is unavailable — reload to retry");

  // Feature toggle clears status entries, state, timers, and in-flight markers.
  rpcRefreshAvailable = true;
  statusEntries.set(GIT_FOOTER_WEBUI_STATUS_KEY, validRaw);
  controller.state.payloadRefreshInFlightByTab.add("tab-cwd");
  controller.waitForPayloadSettlement({ tabId: "tab-cwd", generation: 1 }, 999);
  controller.handleFeatureToggle();
  assert.equal(statusEntries.has(GIT_FOOTER_WEBUI_STATUS_KEY), false);
  assert.equal(controller.state.payloadStateByTab.size, 0);
  assert.equal(controller.state.payloadSettlementTimersByTab.size, 0);
  assert.equal(controller.state.payloadRefreshInFlightByTab.size, 0);
  assert.equal(timers.size, 0);
  assert.ok(renderCount > 0);
}

// Verify app.js routes feature toggle and incoming setStatus through gitFooterController.
assert.match(
  app,
  /if \(featureId === "gitFooterStatus"\) \{\s*gitFooterController\.handleFeatureToggle\(\);/,
  "app.js feature toggle should delegate gitFooterStatus cleanup to gitFooterController",
);
assert.match(
  app,
  /statusKey === GIT_FOOTER_WEBUI_STATUS_KEY[\s\S]*?gitFooterController\.handleStatusUpdate\(request\.statusText, request\.tabId \|\| activeTabId\)/,
  "app.js incoming git-footer status should delegate settlement/recovery to gitFooterController",
);

assert.match(
  server,
  /async function updateTabCwd\(id, cwd\)[\s\S]*?return await performTabCwdUpdate\(tab, cwd\);[\s\S]*?async function performTabCwdUpdate\(tab, cwd\)[\s\S]*?beginTabTransition\(tab, "cwd"\)[\s\S]*?tab\.cwdChangeInProgress = true;/,
  "overlapping cwd changes should be rejected per tab via beginTabTransition and cwdChangeInProgress",
);
assert.match(
  server,
  /function scheduleSupervisorMetadataUpdate\(tab\)[\s\S]*?if \(tab\.cwdChangeInProgress\) return;[\s\S]*?updateMetadata\(supervisedTabMetadata\(tab\)\)/,
  "stale full metadata writes should be deferred during cwd replacement",
);
assert.match(
  server,
  /async function performTabCwdUpdate\(tab, cwd\)[\s\S]*?!tab\.rpc\.supervisor\.isCurrentVersion\(\)[\s\S]*?Fully shut down Pi WebUI \(not Restart\)[\s\S]*?oldRpc\.replace\([\s\S]*?cwd: nextCwd[\s\S]*?tab\.cwd = nextCwd/,
  "the server should reject stale detached supervisors and publish tab cwd only after replacement succeeds",
);
assert.match(
  server,
  /webui_cwd_change_failed[\s\S]*?makeHttpError\(502, `Could not restart/,
  "replacement failures should produce an actionable SSE event and HTTP error",
);

assert.match(
  supervisor,
  /queueTabCommand\(tabId, operation, readOnly = false\)[\s\S]*?tab\.mutationTail = admission\.catch[\s\S]*?return admission\.then\(\(\) => response\)[\s\S]*?case "command": return this\.queueTabCommand[\s\S]*?case "write": return this\.queueTabMutation/,
  "commands should release their FIFO admission barrier before the full Pi response while writes remain serialized",
);
const dispatchBeforeQueue = supervisor.slice(supervisor.indexOf("  async perform(request, startup) {"), supervisor.indexOf("    switch (request.type)", supervisor.indexOf("  async perform(request, startup) {")));
assert.doesNotMatch(dispatchBeforeQueue, /\bawait\b/, "asynchronous admission must not reorder requests before they enter the tab FIFO");
assert.match(supervisor, /this\.requests\.values\(\)[\s\S]*request\.mutating && !request\.settled/, "an unpublished or queued mutation must prevent an idle update acknowledgement");
assert.doesNotMatch(
  supervisor,
  /async afterTabMutation\(/,
  "commands must not chase a continuously moving mutation tail",
);
assert.match(
  supervisor,
  /async spawnChildCandidate\(child, startup, retainedProfile\)[\s\S]*?return \{ processChild, cwd, startedAt[\s\S]*?commitChild\(tab/,
  "replacement children should be spawned privately before atomic publication",
);
assert.match(
  supervisor,
  /if \(tab\.child === processChild\) this\.handlePiLine[\s\S]*?text && tab\.child === processChild/,
  "retired child stdout and stderr should be generation-fenced",
);
assert.match(
  supervisor,
  /const stopFailures = stopResults\.filter[\s\S]*?shutdown blocked by live child[\s\S]*?return false/,
  "shutdown should retain ownership and state when a child cannot be stopped",
);

console.log("cwd-footer-reliability-static.test.mjs passed");
