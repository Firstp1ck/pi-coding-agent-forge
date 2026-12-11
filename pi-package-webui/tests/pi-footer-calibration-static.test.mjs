import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createGitFooterController } from "../public/git-footer-controller.mjs";
import { createTabScopedRegistry } from "../public/tab-scoped-state.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const gitFooterExtension = await readFile(join(root, "..", "pi-extension-git-footer-status", "index.ts"), "utf8");

function makeCalibrationController(overrides = {}) {
  const timers = [];
  const promptCalls = [];
  const apiCalls = [];
  const events = [];
  let activeTabId = "tab-pi";
  let generation = 1;
  let currentState = { isStreaming: false, isCompacting: false };

  const controller = createGitFooterController({
    tabScopedState: createTabScopedRegistry(),
    getContext: (tabId = activeTabId) => ({ tabId, generation }),
    isCurrent: (ctx) => ctx?.tabId === activeTabId && ctx?.generation === generation,
    isAlive: (ctx) => ctx?.tabId === "tab-pi" || ctx?.tabId === "tab-other",
    setTimer: (fn, ms) => {
      const entry = { id: timers.length + 1, fn, ms, cleared: false };
      timers.push(entry);
      return entry.id;
    },
    clearTimer: (id) => {
      const entry = timers.find((t) => t.id === id);
      if (entry) entry.cleared = true;
    },
    getActiveTabId: () => activeTabId,
    getCurrentState: () => currentState,
    resolveAvailableCommandName: (name) => (name === "calibrate" || name === "git-footer-refresh" ? name : ""),
    hasLoadedRpcCommand: () => true,
    sendPrompt: async (kind, text, opts) => {
      promptCalls.push({ kind, text, opts });
    },
    api: async (url, opts) => {
      apiCalls.push({ url, opts });
      return { ok: true };
    },
    addEvent: (message, level) => events.push({ message, level }),
    renderFooter: () => {},
    ...overrides,
  });

  return {
    controller,
    timers,
    promptCalls,
    apiCalls,
    events,
    setActiveTab(id, gen = generation + 1) { activeTabId = id; generation = gen; },
    setCurrentState(next) { currentState = next; },
  };
}

test("PI footer metric always exposes the calibration click action regardless of action metadata", () => {
  const { controller } = makeCalibrationController();
  const options = {};
  const label = controller.applyPiCalibrationOptions({ key: "pi", value: "3.1k" }, options);
  assert.equal(typeof options.onClick, "function");
  assert.match(label, /\/calibrate/);
  assert.equal(options.ariaBusy, undefined);

  // Busy state exposes ariaBusy.
  controller.state.piCalibrationInFlightByTab.add("tab-pi");
  const busyOptions = {};
  controller.applyPiCalibrationOptions({ key: "pi", value: "3.1k" }, busyOptions);
  assert.equal(busyOptions.ariaBusy, true);

  // Negative control: non-pi chip gets no calibration action.
  const nonPiOptions = {};
  assert.equal(controller.applyPiCalibrationOptions({ key: "tokens", value: "1k" }, nonPiOptions), "");
  assert.equal(nonPiOptions.onClick, undefined);
});

test("PI footer click dispatches exactly /calibrate in the background and respects guards", async () => {
  let resolveSend;
  const h = makeCalibrationController({
    sendPrompt: (kind, text, opts) => {
      h.promptCalls.push({ kind, text, opts });
      return new Promise((resolve) => { resolveSend = resolve; });
    },
  });

  // Negative control: streaming/compacting blocks calibration.
  h.setCurrentState({ isStreaming: true, isCompacting: false });
  await h.controller.runPiCalibration({ tabId: "tab-pi", generation: 1 });
  assert.equal(h.promptCalls.length, 0);

  h.setCurrentState({ isStreaming: false, isCompacting: true });
  await h.controller.runPiCalibration({ tabId: "tab-pi", generation: 1 });
  assert.equal(h.promptCalls.length, 0);

  // Idle run sends exact "/calibrate" (never "/calibrate current") and deduplicates in-flight clicks.
  h.setCurrentState({ isStreaming: false, isCompacting: false });
  const pending = h.controller.runPiCalibration({ tabId: "tab-pi", generation: 1 });
  assert.equal(h.controller.state.piCalibrationInFlightByTab.has("tab-pi"), true);
  await h.controller.runPiCalibration({ tabId: "tab-pi", generation: 1 });
  assert.equal(h.promptCalls.length, 1);
  assert.equal(h.promptCalls[0].text, "/calibrate");
  assert.equal(h.promptCalls[0].opts.targetTabId, "tab-pi");
  assert.equal(h.promptCalls[0].opts.throwOnError, true);

  resolveSend();
  await pending;
  assert.equal(h.controller.state.piCalibrationInFlightByTab.has("tab-pi"), false);
});

test("PI calibration schedules bounded delayed footer refreshes [5000, 14000, 30000]", async () => {
  const h = makeCalibrationController();
  await h.controller.runPiCalibration({ tabId: "tab-pi", generation: 1 });
  assert.deepEqual(h.timers.map((t) => t.ms), [5000, 14000, 30000]);

  // Firing the first timer triggers a forced footer payload refresh.
  h.timers[0].fn();
  assert.equal(h.apiCalls.length, 1);
  assert.equal(h.apiCalls[0].url, "/api/prompt");
});

test("PI calibration busy state invalidates the footer render cache key", () => {
  const { controller } = makeCalibrationController();
  const payload = { main: [], meta: [] };
  const idleKey = controller.pickerStateKey(payload);
  controller.state.piCalibrationInFlightByTab.add("tab-pi");
  const busyKey = controller.pickerStateKey(payload);
  assert.notEqual(busyKey, idleKey);
});

test("PI refresh scheduling survives an immediate tab switch", async () => {
  let resolveSend;
  const h = makeCalibrationController({
    sendPrompt: () => new Promise((resolve) => { resolveSend = resolve; }),
  });

  const pending = h.controller.runPiCalibration({ tabId: "tab-pi", generation: 1 });
  // Immediately switch away before /calibrate resolves.
  h.setActiveTab("tab-other", 2);
  resolveSend();
  await pending;
  assert.deepEqual(h.timers.map((t) => t.ms), [5000, 14000, 30000], "delayed refreshes must still be scheduled after switching away");

  // Negative control: timer firing while switched away does NOT refresh the other tab.
  h.timers[0].fn();
  assert.equal(h.apiCalls.length, 0);
});

test("explicit git-footer refresh invalidates stale calibration records", () => {
  assert.match(
    gitFooterExtension,
    /pi\.registerCommand\("git-footer-refresh"[\s\S]*promptCalibrationCache = null;\s+await refreshPromptInjectionEstimate\(ctx\)/,
  );
});
