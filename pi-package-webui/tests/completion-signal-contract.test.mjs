import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const server = await readFile(join(root, "bin", "pi-webui.mjs"), "utf8");
const app = await readFile(join(root, "public", "app.js"), "utf8");

function functionSource(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} should exist`);
  const next = source.slice(start + 1).match(/\n(?:async )?function [A-Za-z0-9_$]+\(/);
  const end = next ? start + 1 + next.index : source.length;
  return source.slice(start, end);
}

const context = vm.createContext({ console });
vm.runInContext(`
  const TAB_ACTIVITY_IDLE_RECONCILE_GRACE_MS = 1200;
  // The production server imports randomUUID from node:crypto; keep the
  // extracted lifecycle contract deterministic while exercising run creation.
  function randomUUID() { return "run_12345678"; }
  function pendingExtensionUiRequests() { return []; }
  function patchTabState(tab, patch) { tab.lastState = { ...(tab.lastState || {}), ...patch }; }
  function rememberTabState(tab, state) { tab.lastState = state; }
  // Saved-session discovery touches disk and history caches; the contract
  // only needs to prove assistant message ends request it.
  const savedSessionProbes = [];
  function noteTabSessionMaybeSaved(tab) { savedSessionProbes.push(tab); }
  // Sidebar activity wake notifications serialize against the store lock and
  // return a promise; capture each invocation with the tab's updated activity
  // snapshot so transitions verify both emitted reasons and rejection safety.
  const activityEvents = [];
  let nextActivityEventError = null;
  const sidebarOrganization = {
    noteTabActivityEvent(tab, { reason = "activity", touchActivityAt = true } = {}) {
      activityEvents.push({
        tab,
        reason,
        touchActivityAt,
        activity: tabActivitySnapshot(tab),
      });
      if (nextActivityEventError) {
        const error = nextActivityEventError;
        nextActivityEventError = null;
        return Promise.reject(error);
      }
      return Promise.resolve({ ok: true, woken: false, skipped: true, reason });
    },
  };

  ${functionSource(server, "createTabActivity")}
  ${functionSource(server, "tabActivitySnapshot")}
  ${functionSource(server, "markTabWorking")}
  ${functionSource(server, "markTabDone")}
  ${functionSource(server, "markTabFailed")}
  ${functionSource(server, "markTabIdle")}
  ${functionSource(server, "stateHasVisibleWork")}
  ${functionSource(server, "activityRecentlyStarted")}
  ${functionSource(server, "reconcileTabActivityFromState")}
  ${functionSource(server, "updateTabActivityFromEvent")}

  globalThis.activityContract = {
    createTab() { return { activity: createTabActivity(), lastState: {} }; },
    event(tab, event) { return updateTabActivityFromEvent(tab, event); },
    submit(tab, timestamp) { markTabWorking(tab, timestamp); return tabActivitySnapshot(tab); },
    start(tab, timestamp) { markTabWorking(tab, timestamp, { runStarted: true }); return tabActivitySnapshot(tab); },
    reconcile(tab, state, timestamp) { return reconcileTabActivityFromState(tab, state, timestamp); },
    savedSessionProbes,
    activityEventsFor(tab) { return activityEvents.filter((entry) => entry.tab === tab); },
    failNextActivityEvent(error) { nextActivityEventError = error; },
  };
`, context);

const contract = context.activityContract;
const activityEventsFor = (targetTab) => Array.from(
  contract.activityEventsFor(targetTab),
  ({ reason, touchActivityAt, activity }) => ({
    reason,
    touchActivityAt,
    status: activity.status,
    isWorking: activity.isWorking,
    runStarted: activity.runStarted,
    completionSerial: activity.completionSerial,
  }),
);
const activityReasonsFor = (targetTab) => activityEventsFor(targetTab).map((entry) => entry.reason);

const tab = contract.createTab();
assert.equal(tab.activity.completionSerial, 0);
assert.equal(tab.activity.runStarted, false);

contract.event(tab, { type: "agent_start" });
assert.equal(tab.activity.isWorking, true);
assert.equal(tab.activity.runStarted, true);
assert.equal(tab.lastState.isStreaming, true);
assert.deepEqual(
  activityEventsFor(tab),
  [{ reason: "work_start", touchActivityAt: true, status: "working", isWorking: true, runStarted: true, completionSerial: 0 }],
  "agent_start must notify sidebar activity with work_start after updating tab activity",
);

contract.event(tab, { type: "agent_end" });
assert.equal(tab.activity.isWorking, true, "agent_end is only a low-level run boundary");
assert.equal(tab.activity.completionSerial, 0, "agent_end must not create a completion");
assert.equal(tab.lastState.isStreaming, true, "agent_end must not expose an idle window before continuation");
assert.deepEqual(activityReasonsFor(tab), ["work_start"], "agent_end must not emit a completion activity event");

contract.event(tab, { type: "agent_settled" });
assert.equal(tab.activity.isWorking, false);
assert.equal(tab.activity.status, "done");
assert.equal(tab.activity.completionSerial, 1, "settlement should create exactly one completion");
assert.equal(tab.lastState.isStreaming, false);
assert.deepEqual(
  activityEventsFor(tab),
  [
    { reason: "work_start", touchActivityAt: true, status: "working", isWorking: true, runStarted: true, completionSerial: 0 },
    { reason: "turn_done", touchActivityAt: true, status: "done", isWorking: false, runStarted: false, completionSerial: 1 },
  ],
  "successful settlement must notify sidebar activity with turn_done after updating completion state",
);

contract.event(tab, { type: "agent_settled" });
assert.equal(tab.activity.status, "done", "duplicate settlement should preserve the completed state");
assert.equal(tab.activity.completionSerial, 1, "duplicate settlement must be idempotent");
assert.deepEqual(
  activityReasonsFor(tab),
  ["work_start", "turn_done"],
  "duplicate settlement must not emit a second turn_done activity event",
);

const handledPromptTab = contract.createTab();
contract.submit(handledPromptTab, "2020-01-01T00:00:00.000Z");
contract.reconcile(handledPromptTab, { isStreaming: false, isCompacting: false, pendingMessageCount: 0 }, "2020-01-01T00:00:02.000Z");
assert.equal(handledPromptTab.activity.status, "idle", "a handled prompt without agent_start should return to idle");
assert.equal(handledPromptTab.activity.completionSerial, 0, "a handled prompt must not look completed");
assert.deepEqual(
  activityReasonsFor(handledPromptTab),
  ["work_start"],
  "returning an unstarted prompt to idle must not emit a completion activity event",
);

const missedSettlementTab = contract.createTab();
contract.start(missedSettlementTab, "2020-01-01T00:00:00.000Z");
contract.reconcile(missedSettlementTab, { isStreaming: false, isCompacting: false, pendingMessageCount: 0 }, "2020-01-01T00:00:02.000Z");
assert.equal(missedSettlementTab.activity.completionSerial, 1, "authoritative idle may recover a missed settlement only after a real start");
assert.deepEqual(
  activityEventsFor(missedSettlementTab),
  [
    { reason: "work_start", touchActivityAt: true, status: "working", isWorking: true, runStarted: true, completionSerial: 0 },
    { reason: "turn_done", touchActivityAt: true, status: "done", isWorking: false, runStarted: false, completionSerial: 1 },
  ],
  "recovering a missed settlement must emit turn_done once after work_start",
);

const compactionTab = contract.createTab();
contract.event(compactionTab, { type: "compaction_start" });
contract.event(compactionTab, { type: "compaction_end" });
assert.equal(compactionTab.activity.status, "idle");
assert.equal(compactionTab.activity.completionSerial, 0, "standalone compaction must not emit agent completion");
assert.deepEqual(
  activityReasonsFor(compactionTab),
  ["work_start"],
  "standalone compaction must not emit a completion activity event",
);

const failedTurnTab = contract.createTab();
contract.event(failedTurnTab, { type: "agent_start" });
contract.event(failedTurnTab, { type: "message_end", message: { role: "assistant", stopReason: "error" } });
assert.equal(contract.savedSessionProbes.filter((probed) => probed === failedTurnTab).length, 1, "an assistant message end should check once whether the session was saved");
contract.event(failedTurnTab, { type: "agent_settled" });
assert.equal(failedTurnTab.activity.status, "failed", "a terminal assistant error must remain distinct from successful completion");
assert.equal(failedTurnTab.activity.completionSerial, 1);
assert.equal(contract.savedSessionProbes.filter((probed) => probed === failedTurnTab).length, 2, "agent_settled should also request saved-session reconciliation on completion");
assert.deepEqual(
  activityEventsFor(failedTurnTab),
  [
    { reason: "work_start", touchActivityAt: true, status: "working", isWorking: true, runStarted: true, completionSerial: 0 },
    { reason: "turn_failed", touchActivityAt: true, status: "failed", isWorking: false, runStarted: false, completionSerial: 1 },
  ],
  "a terminal assistant error must notify sidebar activity with turn_failed",
);
contract.event(failedTurnTab, { type: "agent_settled" });
assert.equal(failedTurnTab.activity.status, "failed", "duplicate settlement after a failed turn must preserve the failed state");
assert.equal(failedTurnTab.activity.completionSerial, 1, "duplicate settlement after a failed turn must be idempotent");
assert.deepEqual(
  activityReasonsFor(failedTurnTab),
  ["work_start", "turn_failed"],
  "duplicate settlement after a failed turn must not emit a second turn_failed activity event",
);

const savedProbeTab = contract.createTab();
contract.event(savedProbeTab, { type: "message_end", message: { role: "user" } });
assert.equal(contract.savedSessionProbes.includes(savedProbeTab), false, "a user message end must not probe for a saved session");
contract.event(savedProbeTab, { type: "message_end", message: { role: "assistant", stopReason: "stop" } });
assert.equal(contract.savedSessionProbes.filter((probed) => probed === savedProbeTab).length, 1, "a successful assistant message end should probe for a saved session");

const failedProcessTab = contract.createTab();
contract.event(failedProcessTab, { type: "agent_start" });
contract.event(failedProcessTab, { type: "pi_process_error" });
assert.equal(failedProcessTab.activity.status, "failed");
assert.equal(failedProcessTab.activity.completionSerial, 1, "a failed process must create one failed completion, not a successful one");
assert.deepEqual(
  activityEventsFor(failedProcessTab),
  [
    { reason: "work_start", touchActivityAt: true, status: "working", isWorking: true, runStarted: true, completionSerial: 0 },
    { reason: "turn_failed", touchActivityAt: true, status: "failed", isWorking: false, runStarted: false, completionSerial: 1 },
  ],
  "a failed process must notify sidebar activity with turn_failed",
);

const rejectedActivityTab = contract.createTab();
contract.failNextActivityEvent(new Error("sidebar store busy on work_start"));
contract.event(rejectedActivityTab, { type: "agent_start" });
assert.equal(rejectedActivityTab.activity.status, "working");
contract.failNextActivityEvent(new Error("sidebar store busy on turn_done"));
contract.event(rejectedActivityTab, { type: "agent_settled" });
assert.equal(rejectedActivityTab.activity.status, "done");
assert.equal(rejectedActivityTab.activity.completionSerial, 1);
contract.event(rejectedActivityTab, { type: "agent_start" });
contract.event(rejectedActivityTab, { type: "message_end", message: { role: "assistant", stopReason: "error" } });
contract.failNextActivityEvent(new Error("sidebar store busy on turn_failed"));
contract.event(rejectedActivityTab, { type: "agent_settled" });
assert.equal(rejectedActivityTab.activity.status, "failed");
assert.equal(rejectedActivityTab.activity.completionSerial, 2);
await new Promise((resolve) => setImmediate(resolve));
assert.deepEqual(
  activityReasonsFor(rejectedActivityTab),
  ["work_start", "turn_done", "work_start", "turn_failed"],
  "rejected noteTabActivityEvent promises must be caught without disrupting activity transitions",
);

assert.match(app, /case "agent_settled":[\s\S]*?notifyAgentDone\(/, "the browser should notify only from settlement");
assert.doesNotMatch(functionSource(app, "handleInactiveTabEvent"), /event\.type === "agent_end"[\s\S]*?notifyAgentDone/, "background low-level run ends must not notify");
assert.doesNotMatch(app.match(/case "agent_end":[\s\S]*?case "message_start":/)?.[0] || "", /notifyAgentDone|isStreaming: false/, "active low-level run ends must not notify or look idle");
assert.match(functionSource(app, "markTabWorkingLocally"), /suppressPendingAgentDoneNotificationsForTab\(tabId\)/, "starting new work should cancel a delayed stale completion notification");
assert.match(functionSource(app, "queueAgentDoneBrowserNotification"), /activityForTab\(tab\)\.isWorking/, "the delayed notification should re-check that the tab is still idle");

const notificationContext = vm.createContext({ console, setTimeout, clearTimeout });
vm.runInContext(`
  const AGENT_DONE_NOTIFICATION_RETRY_GRACE_MS = 5;
  let tabs = [{ id: "tab-1", working: false }];
  let promptRoutingTabs = new Set();
  let autoRetryingTabs = new Set();
  let pendingAgentDoneNotificationTimers = new Map();
  let agentDoneNotificationKeys = new Set();
  let shown = [];
  function activityForTab(tab) { return { isWorking: tab?.working === true }; }
  function isAutoRetryingTab(tabId) { return autoRetryingTabs.has(tabId); }
  function showAgentDoneBrowserNotification(payload) { shown.push(payload); }

  ${functionSource(app, "clearPendingAgentDoneNotification")}
  ${functionSource(app, "queueAgentDoneBrowserNotification")}

  globalThis.notificationContract = {
    queue(key) { queueAgentDoneBrowserNotification({ key, tabId: "tab-1", title: "done", body: "done" }); },
    setWorking(value) { tabs[0].working = value; },
    setRouting(value) { if (value) promptRoutingTabs.add("tab-1"); else promptRoutingTabs.delete("tab-1"); },
    setRetrying(value) { if (value) autoRetryingTabs.add("tab-1"); else autoRetryingTabs.delete("tab-1"); },
    shown() { return shown.length; },
    reset() {
      for (const pending of pendingAgentDoneNotificationTimers.values()) clearTimeout(pending.timer);
      pendingAgentDoneNotificationTimers.clear();
      promptRoutingTabs.clear();
      autoRetryingTabs.clear();
      tabs[0].working = false;
      shown = [];
    },
  };
`, notificationContext);

const notifications = notificationContext.notificationContract;
const waitForNotificationTimer = () => new Promise((resolve) => setTimeout(resolve, 20));
notifications.queue("idle");
await waitForNotificationTimer();
assert.equal(notifications.shown(), 1, "an idle settled tab should notify once");

notifications.reset();
notifications.queue("new-work");
notifications.setWorking(true);
await waitForNotificationTimer();
assert.equal(notifications.shown(), 0, "new work during the grace window should suppress the stale done notification");

notifications.reset();
notifications.queue("routing");
notifications.setRouting(true);
await waitForNotificationTimer();
assert.equal(notifications.shown(), 0, "prompt routing during the grace window should suppress the stale done notification");

notifications.reset();
notifications.queue("retry");
notifications.setRetrying(true);
await waitForNotificationTimer();
assert.equal(notifications.shown(), 0, "an automatic retry should suppress an intermediate done notification");

console.log("completion signal contract checks passed");
