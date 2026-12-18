import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { createSessionContext } from "../public/session-context.mjs";

const appSource = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");

function extractFunction(name) {
  const start = appSource.search(new RegExp(`^(?:async )?function ${name}\\(`, "m"));
  assert.ok(start >= 0, `expected function ${name} in public/app.js`);
  const end = appSource.indexOf("\n}", start);
  assert.ok(end > start, `expected closing brace for ${name}`);
  return appSource.slice(start, end + 2);
}

function extractConst(name) {
  const match = appSource.match(new RegExp(`^const ${name} = [^;]+;`, "m"));
  assert.ok(match, `expected const ${name} in public/app.js`);
  return match[0];
}

const extractedConstants = [
  "ABORT_LONG_PRESS_MS",
  "ABORT_LONG_PRESS_TICK_MS",
  "ABORT_LONG_PRESS_RELEASE_GRACE_MS",
  "EMPTY_PROMPT_ESCAPE_AFTER_ABORT_GRACE_MS",
].map(extractConst).join("\n");

const extractedFunctions = [
  "abortButtonHoldSeconds",
  "abortButtonReadyTitle",
  "suppressEmptyPromptEscapeAction",
  "finishEscapeAbortHoldSuppression",
  "shouldSuppressEmptyPromptEscapeAction",
  "clearAbortLongPressResetTimer",
  "clearAbortLongPressCompletionTimers",
  "isAbortLongPressActive",
  "abortLongPressRemainingMs",
  "formatAbortLongPressRemaining",
  "abortLongPressLabel",
  "renderAbortLongPressAffordance",
  "completeAbortLongPress",
  "tickAbortLongPressAffordance",
  "resumeAbortLongPressAffordance",
  "scheduleAbortLongPressReleaseReset",
  "resetAbortLongPressAffordance",
  "startAbortLongPress",
].map(extractFunction).join("\n\n");

class FakeTimerClock {
  now = 1000;
  nextId = 1;
  timers = new Map();

  setTimeout = (fn, delay = 0) => {
    const id = this.nextId++;
    this.timers.set(id, {
      fn,
      at: this.now + Math.max(0, Number(delay) || 0),
      interval: null,
    });
    return id;
  };

  clearTimeout = (id) => {
    this.timers.delete(id);
  };

  setInterval = (fn, delay = 0) => {
    const interval = Math.max(1, Number(delay) || 0);
    const id = this.nextId++;
    this.timers.set(id, {
      fn,
      at: this.now + interval,
      interval,
    });
    return id;
  };

  clearInterval = (id) => {
    this.timers.delete(id);
  };

  advance(ms) {
    const end = this.now + ms;
    for (let steps = 0; ; steps += 1) {
      assert.ok(steps < 2000, "fake timer progression must remain bounded");
      const due = [...this.timers.entries()]
        .filter(([, entry]) => entry.at <= end)
        .sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!due) break;
      const [id, entry] = due;
      this.now = entry.at;
      if (entry.interval !== null) {
        entry.at = this.now + entry.interval;
      } else {
        this.timers.delete(id);
      }
      entry.fn();
    }
    this.now = end;
  }
}

function createAbortHarness(t, { initialTabId = "tab-a" } = {}) {
  const clock = new FakeTimerClock();
  t.mock.method(Date, "now", () => clock.now);

  const abortCalls = [];
  let composerModeUpdates = 0;
  const sessionContext = createSessionContext();
  const initialCtx = sessionContext.activate(initialTabId);

  const classes = new Set();
  const styles = new Map();
  const attrs = new Map();
  const abortButton = {
    textContent: "Abort",
    title: "",
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      contains: (name) => classes.has(name),
    },
    style: {
      setProperty: (name, value) => styles.set(name, String(value)),
      removeProperty: (name) => styles.delete(name),
      getPropertyValue: (name) => styles.get(name) || "",
    },
    setAttribute: (name, value) => attrs.set(name, String(value)),
    getAttribute: (name) => attrs.get(name) ?? null,
  };

  const context = vm.createContext({
    assert,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
    performance: { now: () => clock.now },
    elements: { abortButton },
    sessionContext,
    __recordAbortCall: (source, tabId, generation) => { abortCalls.push({ source, tabId, generation }); },
    __bumpComposerModeUpdates: () => { composerModeUpdates += 1; },
    __initialTabId: initialCtx.tabId,
    __initialTabGeneration: initialCtx.generation,
  });

  vm.runInContext(`
${extractedConstants}

let activeTabId = __initialTabId;
let activeTabGeneration = __initialTabGeneration;
let abortAvailable = true;
let abortRequestInFlight = false;
let abortTapHintTimer = null;
let abortLongPressTimer = null;
let abortLongPressTickTimer = null;
let abortLongPressResetTimer = null;
let abortLongPressStartedAt = 0;
let abortLongPressDeadlineAt = 0;
let abortLongPressSource = "long-press";
let abortLongPressTabId = null;
let abortLongPressTabGeneration = 0;
let abortLongPressReleasePending = false;
let abortLongPressHandled = false;
let escapeAbortHoldSuppressesDoubleEscape = false;
let lastEmptyPromptEscapeTime = 0;
let suppressEmptyPromptEscapeUntil = 0;

function isAbortAvailable() { return abortAvailable; }
function updateComposerModeButtons() { __bumpComposerModeUpdates(); }
function abortActiveRun({ source = "button" } = {}) {
  __recordAbortCall(source, activeTabId, activeTabGeneration);
  resetAbortLongPressAffordance();
  updateComposerModeButtons();
}

function switchActiveTab(tabId) {
  const next = sessionContext.activate(tabId);
  activeTabId = next.tabId;
  activeTabGeneration = next.generation;
  return next;
}

function replaceActiveTabInPlace() {
  const next = sessionContext.invalidate(activeTabId);
  activeTabId = next.tabId;
  activeTabGeneration = next.generation;
  return next;
}

${extractedFunctions}
`, context);

  t.after(() => {
    vm.runInContext("resetAbortLongPressAffordance();", context);
  });

  return {
    clock,
    abortCalls,
    abortButton,
    get composerModeUpdates() { return composerModeUpdates; },
    run: (code) => vm.runInContext(code, context),
  };
}

test("positive same-tab control: abort hold ticks countdown and completes abort on originating tab and generation", (t) => {
  // Pointer/button long-press
  {
    const h = createAbortHarness(t, { initialTabId: "tab-a" });
    assert.equal(h.run("startAbortLongPress({ button: 0 })"), true);
    assert.equal(h.run("isAbortLongPressActive()"), true);
    assert.equal(h.run("abortLongPressTabId"), "tab-a");
    assert.equal(h.run("abortLongPressTabGeneration"), 1);
    assert.equal(h.abortButton.classList.contains("long-pressing"), true);
    assert.equal(h.abortButton.style.getPropertyValue("--abort-long-press-duration"), "1200ms");

    // Advance just short of the hold duration: label updates, no premature abort.
    h.clock.advance(1100);
    assert.deepEqual(h.abortCalls, []);
    assert.equal(h.run("isAbortLongPressActive()"), true);
    assert.equal(h.abortButton.textContent, "Hold 0.1s");

    // Reaching deadline triggers completeAbortLongPress and aborts tab-a generation 1.
    h.clock.advance(100);
    assert.deepEqual(h.abortCalls, [{ source: "long-press", tabId: "tab-a", generation: 1 }]);
    assert.equal(h.run("abortLongPressHandled"), true);
    assert.equal(h.run("isAbortLongPressActive()"), false);
    assert.equal(h.abortButton.classList.contains("long-pressing"), false);
    assert.equal(h.clock.timers.size, 0, "all abort timers cleared after completion");
  }

  // Escape long-press
  {
    const h = createAbortHarness(t, { initialTabId: "tab-a" });
    assert.equal(h.run("startAbortLongPress({ key: 'Escape' }, { source: 'escape' })"), true);
    h.clock.advance(600);
    assert.equal(h.abortButton.textContent, "Hold Esc 0.6s");
    assert.deepEqual(h.abortCalls, []);

    h.clock.advance(600);
    assert.deepEqual(h.abortCalls, [{ source: "escape", tabId: "tab-a", generation: 1 }]);
    assert.equal(h.run("escapeAbortHoldSuppressesDoubleEscape"), true);
    assert.equal(h.run("isAbortLongPressActive()"), false);
    assert.equal(h.clock.timers.size, 0);
  }
});

test("abort hold started on tab A cannot abort tab B via timer tick, direct completion, or resume", (t) => {
  // 1. Timer tick path after switching A -> B
  {
    const h = createAbortHarness(t, { initialTabId: "tab-a" });
    assert.equal(h.run("startAbortLongPress({ button: 0 })"), true);
    h.clock.advance(600);
    assert.equal(h.run("isAbortLongPressActive()"), true);

    h.run("switchActiveTab('tab-b')");
    assert.equal(h.run("activeTabId"), "tab-b");
    assert.equal(h.run("activeTabGeneration"), 2);

    const updatesBefore = h.composerModeUpdates;
    h.clock.advance(700);

    assert.deepEqual(h.abortCalls, [], "hold started on tab A must never abort tab B");
    assert.equal(h.run("isAbortLongPressActive()"), false);
    assert.equal(h.run("abortLongPressHandled"), false);
    assert.equal(h.abortButton.classList.contains("long-pressing"), false);
    assert.equal(h.abortButton.textContent, "Abort");
    assert.equal(h.clock.timers.size, 0, "stale timers are cleared on cross-tab mismatch");
    assert.ok(h.composerModeUpdates > updatesBefore, "composer mode buttons refresh on stale reset");
  }

  // 2. Direct completeAbortLongPress() path after switching A -> B (past deadline without prior tick)
  {
    const h = createAbortHarness(t, { initialTabId: "tab-a" });
    assert.equal(h.run("startAbortLongPress({ key: 'Escape' }, { source: 'escape' })"), true);
    h.clock.now += 1250;
    h.run("switchActiveTab('tab-b')");

    const updatesBefore = h.composerModeUpdates;
    h.run("completeAbortLongPress()");

    assert.deepEqual(h.abortCalls, [], "direct completion on tab B must be rejected");
    assert.equal(h.run("isAbortLongPressActive()"), false);
    assert.equal(h.run("abortLongPressHandled"), false);
    assert.equal(h.clock.timers.size, 0);
    assert.ok(h.composerModeUpdates > updatesBefore);
  }

  // 3. Repeat startAbortLongPress / resumeAbortLongPressAffordance after switching A -> B clears stale hold
  {
    const h = createAbortHarness(t, { initialTabId: "tab-a" });
    assert.equal(h.run("startAbortLongPress({ button: 0 })"), true);
    h.clock.now += 1250;
    h.run("switchActiveTab('tab-b')");

    h.run("startAbortLongPress({ button: 0 })");
    assert.deepEqual(h.abortCalls, [], "resuming a stale hold on tab B must not abort tab B");
    assert.equal(h.run("isAbortLongPressActive()"), false);
    assert.equal(h.clock.timers.size, 0);
  }
});

test("abort hold started on tab A cannot abort the same tab ID under a different activation generation", (t) => {
  // 1. A (gen 1) -> B (gen 2) -> A (gen 3) before timer completes
  {
    const h = createAbortHarness(t, { initialTabId: "tab-a" });
    assert.equal(h.run("startAbortLongPress({ button: 0 })"), true);
    h.clock.advance(500);

    h.run("switchActiveTab('tab-b'); switchActiveTab('tab-a');");
    assert.equal(h.run("activeTabId"), "tab-a");
    assert.equal(h.run("activeTabGeneration"), 3);

    const updatesBefore = h.composerModeUpdates;
    h.clock.advance(800);

    assert.deepEqual(h.abortCalls, [], "ABA re-activation of same tab ID must reject prior generation's hold");
    assert.equal(h.run("isAbortLongPressActive()"), false);
    assert.equal(h.run("abortLongPressHandled"), false);
    assert.equal(h.abortButton.classList.contains("long-pressing"), false);
    assert.equal(h.clock.timers.size, 0);
    assert.ok(h.composerModeUpdates > updatesBefore);

    // Positive follow-up: a fresh hold started in generation 3 succeeds normally.
    assert.equal(h.run("startAbortLongPress({ button: 0 })"), true);
    h.clock.advance(1200);
    assert.deepEqual(h.abortCalls, [{ source: "long-press", tabId: "tab-a", generation: 3 }]);
  }

  // 2. Same tab ID invalidated/replaced in place (gen 1 -> gen 2) with direct completeAbortLongPress()
  {
    const h = createAbortHarness(t, { initialTabId: "tab-a" });
    assert.equal(h.run("startAbortLongPress({ button: 0 })"), true);
    h.clock.now += 1250;
    h.run("replaceActiveTabInPlace()");
    assert.equal(h.run("activeTabId"), "tab-a");
    assert.equal(h.run("activeTabGeneration"), 2);

    const updatesBefore = h.composerModeUpdates;
    h.run("completeAbortLongPress()");

    assert.deepEqual(h.abortCalls, [], "in-place replacement generation bump must reject stale completeAbortLongPress");
    assert.equal(h.run("isAbortLongPressActive()"), false);
    assert.equal(h.run("abortLongPressHandled"), false);
    assert.equal(h.clock.timers.size, 0);
    assert.ok(h.composerModeUpdates > updatesBefore);
  }
});
