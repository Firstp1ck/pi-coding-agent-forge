import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AUTHORITATIVE_FAKE_PI_MARKER,
  SESSION_SELECTOR_LIMIT,
  assertHistoryCatalogPayload,
  assertProvisionalPaintBoundary,
  assertResumePickerPayload,
  createApiRecorderCore,
  expectedResumePickerExpectation,
  expectedSettledBadge,
  findCompletedResumedTabResponses,
  isResumedTabAuthoritativeResponse,
} from "./browser/sidebar-performance-fixture.mjs";

const PROJECT_CWD = "/tmp/pi-webui-bench/project";

function makeHistorySessions(count, { prefix = "bench", topOverride = null, cwd = PROJECT_CWD } = {}) {
  const sessions = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const id = `${prefix}-${String(i).padStart(4, "0")}`;
    sessions.push({
      id,
      path: `/tmp/pi-webui-bench/sessions/${id}.jsonl`,
      cwd,
      title: `Bench ${String(i).padStart(4, "0")}`,
      hasMessages: true,
      sortTime: 1_700_000_000_000 + i * 10_000,
    });
  }
  if (topOverride) {
    sessions[0] = { ...sessions[0], ...topOverride };
  }
  return sessions;
}

function makePickerSessions(count, { total = count, topOverride = null, cwd = PROJECT_CWD } = {}) {
  const sessions = makeHistorySessions(count, { topOverride, cwd }).map((entry) => ({
    id: entry.id,
    path: entry.path,
    cwd: entry.cwd,
    name: entry.title,
    firstMessage: `PROVISIONAL_USER_${entry.id}`,
    messageCount: 2,
    current: false,
  }));
  return {
    ok: true,
    data: {
      scope: "current",
      sessions,
      limited: total > SESSION_SELECTOR_LIMIT,
    },
  };
}

function makeValidPaintSnapshot(overrides = {}) {
  return {
    chatVisible: true,
    userMarkerVisible: true,
    replyMarkerVisible: true,
    promptVisible: true,
    promptEnabled: true,
    dialogClosed: true,
    ariaBusy: "true",
    hasAuthoritativeText: false,
    completedResumedFetches: [],
    ...overrides,
  };
}

test("createApiRecorderCore exposes completed responses immediately without waiting for async body parsing", async () => {
  const recorder = createApiRecorderCore();

  // Pre-action response on the same tab must be ignored once marked.
  recorder.recordResponse({
    pathname: "/api/state",
    method: "GET",
    status: 200,
    tabParam: "tab-resumed",
    payloadPromise: Promise.resolve({ ok: true }),
  });
  const mark = recorder.mark();

  // Simulate a 200 response whose response.json() body parse is still pending.
  let resolveBody;
  const pendingBody = new Promise((resolve) => {
    resolveBody = resolve;
  });
  const record = recorder.recordResponse({
    pathname: "/api/messages",
    method: "GET",
    status: 200,
    tabParam: "tab-resumed",
    payloadPromise: pendingBody,
  });

  assert.equal(record.payloadDone, false);

  const completed = recorder.completedResponses(
    (entry) => isResumedTabAuthoritativeResponse(entry, "tab-resumed"),
    { after: mark },
  );
  assert.equal(completed.length, 1);
  assert.equal(completed[0].pathname, "/api/messages");
  assert.equal(completed[0].payloadDone, false);

  // waitFor still waits until payloadDone becomes true.
  let settled = false;
  const waiter = recorder.waitFor(
    (entry) => entry.pathname === "/api/messages" && entry.tabParam === "tab-resumed",
    { after: mark, timeoutMs: 2_000, description: "pending messages response" },
  ).then((matched) => {
    settled = true;
    return matched;
  });

  await Promise.resolve();
  assert.equal(settled, false);

  resolveBody({ ok: true, data: { messages: [] } });
  const matched = await waiter;
  assert.equal(settled, true);
  assert.equal(matched.payloadDone, true);
  assert.deepEqual(matched.payload, { ok: true, data: { messages: [] } });
});

test("assertProvisionalPaintBoundary accepts a clean paint-boundary snapshot and ignores non-matching traffic", () => {
  assert.doesNotThrow(() => {
    assertProvisionalPaintBoundary(
      makeValidPaintSnapshot({
        completedResumedFetches: [
          { method: "GET", pathname: "/api/state", tabParam: "tab-other", status: 200 },
          { method: "GET", pathname: "/api/messages", tabParam: "tab-resumed", status: 503 },
          { method: "POST", pathname: "/api/tabs/history", tabParam: "", status: 200 },
        ],
      }),
      {
        resumedTabId: "tab-resumed",
        primingDelayMs: 1500,
        expectDialogClosed: true,
        networkResponses: [
          { seq: 1, method: "GET", pathname: "/api/state", tabParam: "tab-other", status: 200, payloadDone: false },
          { seq: 2, method: "GET", pathname: "/api/messages", tabParam: "tab-resumed", status: 500, payloadDone: false },
        ],
      },
    );
  });
});

test("assertProvisionalPaintBoundary rejects reconciliation or premature authoritative responses at paint boundary", () => {
  // Reconciliation completed before/by paint (aria-busy flipped to false).
  assert.throws(
    () => assertProvisionalPaintBoundary(makeValidPaintSnapshot({ ariaBusy: "false" }), {
      resumedTabId: "tab-resumed",
      primingDelayMs: 1500,
    }),
    /#chat\[aria-busy\] was "false" at paint boundary/,
  );

  // Authoritative fake-pi text already visible at paint boundary.
  assert.throws(
    () => assertProvisionalPaintBoundary(makeValidPaintSnapshot({ hasAuthoritativeText: true }), {
      resumedTabId: "tab-resumed",
      primingDelayMs: 1500,
    }),
    new RegExp(AUTHORITATIVE_FAKE_PI_MARKER),
  );

  // Hidden provisional markers, disabled prompt, or dialog still open.
  assert.throws(
    () => assertProvisionalPaintBoundary(makeValidPaintSnapshot({ userMarkerVisible: false }), {
      resumedTabId: "tab-resumed",
      primingDelayMs: 1500,
    }),
    /provisional user marker was not visibly rendered/,
  );
  assert.throws(
    () => assertProvisionalPaintBoundary(makeValidPaintSnapshot({ replyMarkerVisible: false }), {
      resumedTabId: "tab-resumed",
      primingDelayMs: 1500,
    }),
    /provisional reply marker was not visibly rendered/,
  );
  assert.throws(
    () => assertProvisionalPaintBoundary(makeValidPaintSnapshot({ promptEnabled: false }), {
      resumedTabId: "tab-resumed",
      primingDelayMs: 1500,
    }),
    /#promptInput was not enabled/,
  );
  assert.throws(
    () => assertProvisionalPaintBoundary(makeValidPaintSnapshot({ dialogClosed: false }), {
      resumedTabId: "tab-resumed",
      primingDelayMs: 1500,
      expectDialogClosed: true,
    }),
    /#nativeCommandDialog was not closed/,
  );

  // Browser fetch already completed GET /api/state for resumedTabId by the second rAF.
  assert.throws(
    () => assertProvisionalPaintBoundary(
      makeValidPaintSnapshot({
        completedResumedFetches: [
          { method: "GET", pathname: "/api/state", tabParam: "tab-resumed", status: 200 },
        ],
      }),
      {
        resumedTabId: "tab-resumed",
        primingDelayMs: 1500,
      },
    ),
    /browser fetch already completed resumed-tab authoritative response/,
  );

  // Playwright network recorder observed GET /api/messages 200 even with payloadDone=false.
  assert.throws(
    () => assertProvisionalPaintBoundary(
      makeValidPaintSnapshot(),
      {
        resumedTabId: "tab-resumed",
        primingDelayMs: 1500,
        networkResponses: [
          { seq: 5, method: "GET", pathname: "/api/messages", tabParam: "tab-resumed", status: 200, payloadDone: false },
        ],
      },
    ),
    /network recorder observed completed resumed-tab authoritative response/,
  );

  assert.equal(
    findCompletedResumedTabResponses(
      [{ seq: 3, method: "GET", pathname: "/api/state", tabParam: "tab-resumed", status: 200, payloadDone: false }],
      { resumedTabId: "tab-resumed", afterSeq: 3 },
    ).length,
    0,
  );
});

test("expectedResumePickerExpectation and assertResumePickerPayload enforce exact min(expected, 200) and limited flag", () => {
  assert.deepEqual(expectedResumePickerExpectation(2000), {
    expectedPickerCount: 200,
    expectedLimited: true,
    limit: SESSION_SELECTOR_LIMIT,
  });
  assert.deepEqual(expectedResumePickerExpectation(2001), {
    expectedPickerCount: 200,
    expectedLimited: true,
    limit: SESSION_SELECTOR_LIMIT,
  });
  assert.deepEqual(expectedResumePickerExpectation(200), {
    expectedPickerCount: 200,
    expectedLimited: false,
    limit: SESSION_SELECTOR_LIMIT,
  });
  assert.deepEqual(expectedResumePickerExpectation(50), {
    expectedPickerCount: 50,
    expectedLimited: false,
    limit: SESSION_SELECTOR_LIMIT,
  });

  // Valid 2000 initial payload (capped at 200, limited=true).
  const initialTop = { id: "bench-0199", title: "Bench 0199" };
  const initialPayload = makePickerSessions(200, { total: 2000 });
  const initialResult = assertResumePickerPayload(initialPayload, {
    expectedCount: 2000,
    expectedProjectCwd: PROJECT_CWD,
    expectedTop: initialTop,
  });
  assert.equal(initialResult.returnedSessionCount, 200);
  assert.equal(initialResult.limited, true);

  // Valid 2001 reconnect payload (capped at 200, limited=true, reconnect marker on top).
  const reconnectTop = { id: "bench-reconnect-01", title: "Reconnect 01" };
  const reconnectPayload = makePickerSessions(200, { total: 2001, topOverride: reconnectTop });
  assert.doesNotThrow(() => {
    assertResumePickerPayload(reconnectPayload, {
      expectedCount: 2001,
      expectedProjectCwd: PROJECT_CWD,
      expectedTop: reconnectTop,
    });
  });

  // Valid uncapped 50 payload (limited=false).
  const smallPayload = makePickerSessions(50, { total: 50 });
  assert.doesNotThrow(() => {
    assertResumePickerPayload(smallPayload, {
      expectedCount: 50,
      expectedProjectCwd: PROJECT_CWD,
      expectedTop: { id: "bench-0049", title: "Bench 0049" },
    });
  });

  // Negative checks: positive-but-truncated count (e.g. 1 or 50 when 2000 expected) must fail.
  assert.throws(
    () => assertResumePickerPayload(makePickerSessions(1, { total: 2000 }), {
      expectedCount: 2000,
      expectedProjectCwd: PROJECT_CWD,
    }),
    /expected exact min\(2000, 200\) = 200 picker sessions; got 1/,
  );

  // Negative check: wrong limited flag (false when 2000 expected).
  const wrongLimited = makePickerSessions(200, { total: 200 });
  assert.throws(
    () => assertResumePickerPayload(wrongLimited, {
      expectedCount: 2000,
      expectedProjectCwd: PROJECT_CWD,
    }),
    /expected data\.limited===true/,
  );

  // Negative check: wrong limited flag (true when 200 expected).
  const falseLimited = makePickerSessions(200, { total: 2000 });
  assert.throws(
    () => assertResumePickerPayload(falseLimited, {
      expectedCount: 200,
      expectedProjectCwd: PROJECT_CWD,
    }),
    /expected data\.limited===false/,
  );

  // Negative check: foreign project cwd leaked into single-project fixture.
  const foreignCwdPayload = makePickerSessions(50, { total: 50 });
  foreignCwdPayload.data.sessions[10].cwd = "/tmp/other-project";
  assert.throws(
    () => assertResumePickerPayload(foreignCwdPayload, {
      expectedCount: 50,
      expectedProjectCwd: PROJECT_CWD,
    }),
    /expected single-project cwd/,
  );

  // Negative check: duplicate session IDs inflating count.
  const duplicatePayload = makePickerSessions(50, { total: 50 });
  duplicatePayload.data.sessions[1].id = duplicatePayload.data.sessions[0].id;
  assert.throws(
    () => assertResumePickerPayload(duplicatePayload, {
      expectedCount: 50,
      expectedProjectCwd: PROJECT_CWD,
    }),
    /expected 50 unique session IDs; got 49/,
  );
});

test("assertHistoryCatalogPayload enforces exact full 2000/2001 counts, boot identity, uniqueness, and single project", () => {
  const initialSessions = makeHistorySessions(2000);
  const initialPayload = {
    ok: true,
    data: {
      historyBoot: "boot-cold-1",
      sessions: initialSessions,
    },
  };
  assert.doesNotThrow(() => {
    assertHistoryCatalogPayload(initialPayload, {
      expectedBootIdentity: "boot-cold-1",
      expectedCount: 2000,
      expectedProjectCwd: PROJECT_CWD,
      expectedTop: initialSessions[0],
      requiredIds: [initialSessions[0].id, initialSessions[1].id, initialSessions[2].id],
    });
  });

  // Reconnect with 2001 sessions and fresh reconnect marker on top.
  const reconnectSessions = [
    {
      id: "bench-reconnect-01",
      path: "/tmp/pi-webui-bench/sessions/bench-reconnect-01.jsonl",
      cwd: PROJECT_CWD,
      title: "Reconnect 01",
      hasMessages: true,
      sortTime: 1_800_000_000_000,
    },
    ...initialSessions,
  ];
  const reconnectPayload = {
    ok: true,
    data: {
      historyBoot: "boot-warm-2",
      sessions: reconnectSessions,
    },
  };
  assert.doesNotThrow(() => {
    assertHistoryCatalogPayload(reconnectPayload, {
      expectedBootIdentity: "boot-warm-2",
      expectedCount: 2001,
      expectedProjectCwd: PROJECT_CWD,
      expectedTop: reconnectSessions[0],
      requiredIds: ["bench-reconnect-01", initialSessions[0].id],
    });
  });

  // Negative check: capped/truncated count (200 or 2000 when 2001 expected) must fail.
  assert.throws(
    () => assertHistoryCatalogPayload(initialPayload, {
      expectedBootIdentity: "boot-cold-1",
      expectedCount: 2001,
      expectedProjectCwd: PROJECT_CWD,
    }),
    /expected exact 2001 history sessions; got 2000/,
  );

  // Negative check: stale historyBoot must fail.
  assert.throws(
    () => assertHistoryCatalogPayload(initialPayload, {
      expectedBootIdentity: "boot-warm-2",
      expectedCount: 2000,
      expectedProjectCwd: PROJECT_CWD,
    }),
    /expected historyBoot "boot-warm-2"; got "boot-cold-1"/,
  );

  // Negative check: duplicate canonical paths must fail.
  const dupPathSessions = makeHistorySessions(10);
  dupPathSessions[2].path = dupPathSessions[1].path;
  assert.throws(
    () => assertHistoryCatalogPayload({ ok: true, data: { historyBoot: "b1", sessions: dupPathSessions } }, {
      expectedBootIdentity: "b1",
      expectedCount: 10,
      expectedProjectCwd: PROJECT_CWD,
    }),
    /expected 10 unique canonical session paths; got 9/,
  );

  // Negative check: missing required ID must fail.
  assert.throws(
    () => assertHistoryCatalogPayload(initialPayload, {
      expectedBootIdentity: "boot-cold-1",
      expectedCount: 2000,
      expectedProjectCwd: PROJECT_CWD,
      requiredIds: ["bench-reconnect-01"],
    }),
    /expected session id "bench-reconnect-01"/,
  );
});

test("expectedSettledBadge matches sidebar shelf badge formatting and rejects invalid inputs", () => {
  assert.equal(expectedSettledBadge(0), "0");
  assert.equal(expectedSettledBadge(50), "50");
  assert.equal(expectedSettledBadge(999), "999");
  assert.equal(expectedSettledBadge(1000), "999+");
  assert.equal(expectedSettledBadge(2000), "999+");
  assert.equal(expectedSettledBadge(2001), "999+");
  assert.throws(() => expectedSettledBadge(-1), /non-negative integer/);
  assert.throws(() => expectedSettledBadge(1.5), /non-negative integer/);
});
