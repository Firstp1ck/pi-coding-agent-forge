import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SESSION_ORGANIZATION_STORAGE_KEY,
  createRefIndex,
  createSessionCatalogIndex,
  createSessionOrganization,
  sameSessionPath,
  sessionPathKey,
  sessionRefsMatch,
} from "../public/session-organization.mjs";
import {
  ORGANIZATION_ENDPOINT,
  createSessionOrganizationSync,
} from "../public/session-organization-sync.mjs";

function makeDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeContext(overrides = {}) {
  return {
    boot: "boot-1",
    catalogId: "cat1.alpha",
    workspaceId: "ws-init",
    initialWorkspaceId: "ws-init",
    activationGeneration: 1,
    revision: 0,
    status: "ready",
    readOnly: false,
    errorCode: null,
    sourceNamedWorkspaceId: null,
    sourceNamedRevisionId: null,
    ...overrides,
  };
}

function savedTarget(id, path = `/sessions/${id}.jsonl`) {
  return { kind: "saved", sessionId: id, path };
}

function transientTarget(token, overrides = {}) {
  return {
    kind: "transient",
    token,
    boot: "boot-1",
    tabId: `tab-${token}`,
    createdAt: "2026-12-17T10:00:00.000Z",
    generation: 1,
    ...overrides,
  };
}

function savedRecord(id, extra = {}, path = `/sessions/${id}.jsonl`) {
  return {
    kind: "saved",
    sessionId: id,
    path,
    pathKey: sessionPathKey(path),
    revision: 1,
    ...extra,
  };
}

function makeApiError(statusCode, envelope) {
  const error = new Error(envelope?.error || `HTTP ${statusCode}`);
  error.statusCode = statusCode;
  error.data = envelope;
  return error;
}

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    writes: 0,
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem(key, value) {
      this.writes += 1;
      map.set(key, String(value));
    },
    raw: key => (map.has(key) ? map.get(key) : null),
  };
}

function deniedStorage() {
  return {
    getItem() {
      throw new DOMException("Access denied", "SecurityError");
    },
    setItem() {
      throw new DOMException("Access denied", "SecurityError");
    },
  };
}

function fakeTimers() {
  let nextId = 1;
  let nowMs = 1_000;
  const timers = new Map();
  return {
    now: () => nowMs,
    setTimeout(fn, delay = 0) {
      const id = nextId++;
      timers.set(id, { fn, at: nowMs + Math.max(0, delay) });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    pendingCount: () => timers.size,
    async advance(ms) {
      nowMs += ms;
      while (true) {
        const due = [...timers.entries()]
          .filter(([, entry]) => entry.at <= nowMs)
          .sort((a, b) => a[1].at - b[1].at);
        if (due.length === 0) break;
        const [id, entry] = due[0];
        timers.delete(id);
        entry.fn();
        await Promise.resolve();
        await Promise.resolve();
      }
    },
  };
}

// ---------------------------------------------------------------------------
// §9 Catalog Index & Ref Index regressions
// ---------------------------------------------------------------------------

test("createRefIndex matches linear lookup, earliest match, learned identities and Windows aliases", () => {
  const entries = [
    { id: "e0", sessionId: "x", path: "/a.jsonl" },
    { id: "e1", path: "/b.jsonl" },
    { id: "e2", sessionId: "x" },
    { id: "e3", path: "C:/Users/Me//Sub/Win.jsonl" },
    { id: "e4", tabId: "t1@1", boot: "b1" },
  ];
  const index = createRefIndex(entries);

  const queries = [
    { sessionId: "x", path: "/b.jsonl" },
    { sessionId: "x" },
    { path: "c:\\users\\me\\sub\\win.jsonl" },
    { tabId: "t1@1", boot: "b1" },
    { tabId: "t1@1", boot: "b2" },
    { sessionId: "missing", path: "/none.jsonl" },
  ];

  for (const query of queries) {
    const expected = entries.find(item => sessionRefsMatch(item, query)) || null;
    assert.equal(index.find(query), expected);
    const expectedAll = entries.filter(item => sessionRefsMatch(item, query));
    assert.deepEqual(index.findAll(query), expectedAll);
  }

  // Learning new identity fields keeps earliest insertion order.
  entries[4].sessionId = "learned-s";
  entries[4].path = "/learned.jsonl";
  index.add(entries[4]);
  const later = { id: "e5", sessionId: "learned-s", path: "/learned.jsonl" };
  index.add(later);
  assert.equal(index.find({ sessionId: "learned-s" }), entries[4]);
  assert.deepEqual(index.findAll({ sessionId: "learned-s" }), [entries[4], later]);
  assert.equal(sameSessionPath("C:/Users/Me//Sub/Win.jsonl", "c:\\users\\me\\sub\\win.jsonl"), true);
  assert.equal(sessionPathKey("\\\\Server\\Share\\\\A.jsonl"), "\\\\server\\share\\a.jsonl");
});

test("createSessionCatalogIndex handles ID collisions without hiding distinct files and blocks ambiguous destructive actions", () => {
  const fileA = { id: "dup-id", path: "/proj-a/1.jsonl" };
  const fileB = { id: "dup-id", path: "/proj-b/2.jsonl" };
  const uniqueFile = { id: "uniq-id", path: "/proj-c/3.jsonl" };
  const winFile = { id: "win-id", path: "C:\\Work\\Chat.jsonl" };

  // Tab owns /proj-a/1.jsonl with dup-id: must NOT hide /proj-b/2.jsonl!
  const tabA = { id: "t-a", sessionId: "dup-id", historyPath: "/proj-a/1.jsonl" };
  const tabWin = { id: "t-win", sessionId: "win-id", sessionFile: "c:/work/chat.jsonl" };
  const index = createSessionCatalogIndex({
    savedSessions: [fileA, fileB, uniqueFile, winFile],
    tabs: [tabA, tabWin],
  });

  assert.deepEqual(index.liveOwnersOfSession(fileA), [tabA]);
  assert.equal(index.isSessionLive(fileA), true);
  assert.equal(index.isDestructiveActionSafe(fileA), true);

  assert.deepEqual(index.liveOwnersOfSession(fileB), []);
  assert.equal(index.isSessionLive(fileB), false);
  assert.equal(index.isDestructiveActionSafe(fileB), true);
  assert.deepEqual(index.visibleSavedSessions(), [fileB, uniqueFile]);

  assert.equal(index.findSavedForTab(tabWin), winFile);
  assert.deepEqual(index.liveOwnersOfSession(winFile), [tabWin]);

  // Pathless live tab with colliding ID: must NOT claim either file, and marks destructive actions ambiguous.
  const pathlessDup = { id: "t-pathless-dup", sessionId: "dup-id" };
  const pathlessUniq = { id: "t-pathless-uniq", sessionId: "uniq-id" };
  const indexPathless = createSessionCatalogIndex({
    savedSessions: [fileA, fileB, uniqueFile],
    tabs: [pathlessDup, pathlessUniq],
  });

  assert.equal(indexPathless.findSavedForTab(pathlessDup), null);
  assert.deepEqual(indexPathless.liveOwnersOfSession(fileA), []);
  assert.deepEqual(indexPathless.liveOwnersOfSession(fileB), []);
  assert.equal(indexPathless.isDestructiveActionSafe(fileA), false);
  assert.equal(indexPathless.inspectSessionOwnership(fileA).ambiguityReason, "colliding-id-pathless-tab");
  assert.equal(indexPathless.isDestructiveActionSafe(fileB), false);

  // Unambiguous pathless ID fallback works when only one saved file has that ID.
  assert.equal(indexPathless.findSavedForTab(pathlessUniq), uniqueFile);
  assert.deepEqual(indexPathless.liveOwnersOfSession(uniqueFile), [pathlessUniq]);
  assert.equal(indexPathless.isSessionLive(uniqueFile), true);
  assert.equal(indexPathless.isDestructiveActionSafe(uniqueFile), true);
  assert.deepEqual(indexPathless.visibleSavedSessions(), [fileA, fileB]);
});

test("createSessionCatalogIndex rejects same path with different ID and flags multiple owners as ambiguous", () => {
  const saved = { id: "old-session", path: "/sessions/shared.jsonl" };
  const replacedTab = { id: "t1", sessionId: "new-session", historyPath: "/sessions/shared.jsonl" };
  const index = createSessionCatalogIndex({ savedSessions: [saved], tabs: [replacedTab] });

  assert.equal(index.findSavedForTab(replacedTab), null);
  assert.deepEqual(index.liveOwnersOfSession(saved), []);
  assert.equal(index.isSessionLive(saved), false);
  const ownership = index.inspectSessionOwnership(saved);
  assert.equal(ownership.ambiguous, true);
  assert.equal(ownership.ambiguityReason, "same-path-different-id");

  // Multiple live tabs owning the same saved session make destructive actions unavailable.
  const owner1 = { id: "t1", sessionId: "old-session", historyPath: "/sessions/shared.jsonl" };
  const owner2 = { id: "t2", sessionId: "old-session", historyPath: "/sessions/shared.jsonl" };
  const multi = createSessionCatalogIndex({ savedSessions: [saved], tabs: [owner1, owner2] });
  assert.deepEqual(multi.liveOwnersOfSession(saved), [owner1, owner2]);
  assert.equal(multi.isDestructiveActionSafe(saved), false);
  assert.equal(multi.inspectSessionOwnership(saved).ambiguityReason, "multiple-owners");
});

test("createSessionCatalogIndex keeps lookup probes bounded O(1) across 2,500 saved rows", () => {
  let pathReads = 0;
  const savedSessions = Array.from({ length: 2500 }, (_, i) => {
    const rawPath = `/bulk/dir-${i % 20}/session-${i}.jsonl`;
    return {
      id: `s-${i}`,
      get path() {
        pathReads += 1;
        return rawPath;
      },
    };
  });
  const tabs = Array.from({ length: 100 }, (_, i) => ({
    id: `t-${i}`,
    sessionId: `s-${i * 10}`,
    historyPath: `/bulk/dir-${(i * 10) % 20}/session-${i * 10}.jsonl`,
  }));

  const index = createSessionCatalogIndex({ savedSessions, tabs });
  pathReads = 0;
  for (let i = 0; i < 200; i += 1) {
    const found = index.findSavedByPath(`/bulk/dir-${i % 20}/session-${i}.jsonl`, `s-${i}`);
    assert.equal(found?.id, `s-${i}`);
  }
  // Each O(1) bucket lookup reads at most one candidate path, never scanning all 2,500 rows.
  assert.ok(pathReads <= 400, `expected bounded O(1) lookups, saw ${pathReads} path reads`);
});

// ---------------------------------------------------------------------------
// Sync controller: projection, exclusions, drafts, optimistic actions & races
// ---------------------------------------------------------------------------

test("projection enforces inactive-only exclusions before Settled fallback, keeps drafts separate, and never writes", async () => {
  const calls = [];
  const storage = memoryStorage({
    [SESSION_ORGANIZATION_STORAGE_KEY]: JSON.stringify({
      v: 1,
      pinSerial: 5,
      entries: [{ draftId: "d1", pin: 5, title: "Local draft" }],
    }),
  });
  const localOrg = createSessionOrganization({ storage });
  const initialStorageWrites = storage.writes;

  const sync = createSessionOrganizationSync({
    storage,
    localOrganization: localOrg,
    api: async (url, options) => {
      calls.push({ url, options });
      assert.equal(options.scoped, false);
      return {
        ok: true,
        data: {
          ...makeContext({ revision: 3 }),
          unchanged: false,
          records: [
            savedRecord("active-top", { place: "top", revision: 2 }),
            savedRecord("both-ws", { place: "settled", pinOrder: 9, revision: 1 }),
            savedRecord("settled-pinned", { place: "settled", pinOrder: 4, revision: 1 }),
          ],
          excludedSavedIdentities: [
            { sessionId: "inactive-only", path: "/sessions/inactive-only.jsonl", pathKey: "/sessions/inactive-only.jsonl" },
            // Active workspace has an explicit choice for `both-ws`, which must take precedence.
            { sessionId: "both-ws", path: "/sessions/both-ws.jsonl", pathKey: "/sessions/both-ws.jsonl" },
          ],
        },
      };
    },
  });

  sync.applyOrganizationContext(makeContext({ revision: 3 }));
  await sync.refresh();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, ORGANIZATION_ENDPOINT);

  const rows = [
    { key: "draft:d1", kind: "draft", ref: { draftId: "d1" }, state: "draft" },
    { key: "saved:inactive", kind: "saved", session: { id: "inactive-only", path: "/sessions/inactive-only.jsonl" } },
    { key: "saved:same-path-other-id", kind: "saved", session: { id: "other-id", path: "/sessions/inactive-only.jsonl" } },
    { key: "saved:both", kind: "saved", session: { id: "both-ws", path: "/sessions/both-ws.jsonl" } },
    { key: "saved:top", kind: "saved", session: { id: "active-top", path: "/sessions/active-top.jsonl" } },
    { key: "saved:unassigned", kind: "saved", session: { id: "unassigned", path: "/sessions/unassigned.jsonl" } },
    { key: "saved:settled-pinned", kind: "saved", session: { id: "settled-pinned", path: "/sessions/settled-pinned.jsonl" } },
  ];

  const view = sync.project(rows);
  assert.deepEqual(view.excluded.map(r => r.key), ["saved:inactive"]);
  assert.equal(sync.isExcluded(savedTarget("inactive-only")), true);
  assert.equal(sync.isExcluded(savedTarget("both-ws")), false);
  assert.deepEqual(view.pinned.map(i => i.row.key), ["saved:both", "draft:d1", "saved:settled-pinned"]);
  assert.equal(view.byKey.get("draft:d1").title, "Local draft");
  assert.deepEqual(view.top.map(i => i.row.key), ["saved:top"]);
  // Unassigned and same-path-different-ID default to Settled; inactive-only is excluded from Settled & counts.
  assert.deepEqual(view.settled.map(i => i.row.key), ["saved:same-path-other-id", "saved:unassigned"]);
  assert.equal(calls.length, 1, "project() must never perform shared writes");
  assert.equal(storage.writes, initialStorageWrites, "project() must never write browser storage");

  // Draft targets and draft fields are strictly refused before any HTTP call.
  const draftPin = await sync.pin({ draftId: "d1" });
  assert.equal(draftPin.ok, false);
  assert.equal(draftPin.code, "DRAFT_DATA_FORBIDDEN");
  const leakyTarget = await sync.pin({ ...savedTarget("unassigned"), draftText: "secret" });
  assert.equal(leakyTarget.ok, false);
  assert.equal(leakyTarget.code, "DRAFT_DATA_FORBIDDEN");
  assert.equal(calls.length, 1);
});

test("optimistic Pin→Unpin queues per-thread with revision chaining while unrelated threads proceed independently", async () => {
  const putDeferreds = [];
  const putBodies = [];
  const sync = createSessionOrganizationSync({
    api: async (url, options = {}) => {
      assert.equal(options.scoped, false);
      if ((options.method || "GET") === "GET") {
        return {
          ok: true,
          data: { ...makeContext({ revision: 1 }), unchanged: false, records: [], excludedSavedIdentities: [] },
        };
      }
      putBodies.push(options.body);
      const d = makeDeferred();
      putDeferreds.push(d);
      return d.promise;
    },
  });

  sync.applyOrganizationContext(makeContext({ revision: 1 }), { fetch: false });
  await sync.refresh();

  const targetA = savedTarget("a");
  const targetB = savedTarget("b");
  const rows = [
    { key: "saved:a", kind: "saved", session: { id: "a", path: targetA.path } },
    { key: "saved:b", kind: "saved", session: { id: "b", path: targetB.path } },
  ];

  // Pin A -> immediately visible optimistically, PUT #1 sent with expectedRevision 0.
  const pinAPromise = sync.pin(targetA);
  assert.deepEqual(sync.project(rows).pinned.map(i => i.row.key), ["saved:a"]);
  assert.equal(putBodies.length, 1);
  assert.equal(putBodies[0].actions[0].action, "pin");
  assert.equal(putBodies[0].actions[0].expectedRevision, 0);

  // Rapid Unpin A while Pin A is in flight -> immediately unpinned optimistically, queued behind Pin A.
  const unpinAPromise = sync.unpin(targetA);
  assert.deepEqual(sync.project(rows).pinned.map(i => i.row.key), []);
  assert.equal(putBodies.length, 1, "Unpin A waits for in-flight Pin A");

  // Unrelated thread B pins immediately in parallel!
  const pinBPromise = sync.pin(targetB);
  assert.deepEqual(sync.project(rows).pinned.map(i => i.row.key), ["saved:b"]);
  assert.equal(putBodies.length, 2, "Unrelated thread B dispatches without waiting for A");
  assert.equal(putBodies[1].actions[0].target.sessionId, "b");

  // Complete Pin B first (out of order with A).
  putDeferreds[1].resolve({
    ok: true,
    data: {
      ...makeContext({ revision: 2 }),
      committed: true,
      partial: false,
      results: [{ ok: true, index: 0, record: savedRecord("b", { pinOrder: 1, revision: 1 }) }],
    },
  });
  const pinBRes = await pinBPromise;
  assert.equal(pinBRes.ok, true);

  // Complete Pin A -> queued Unpin A chains automatically with expectedRevision: 1!
  putDeferreds[0].resolve({
    ok: true,
    data: {
      ...makeContext({ revision: 3 }),
      committed: true,
      partial: false,
      results: [{ ok: true, index: 0, record: savedRecord("a", { pinOrder: 2, revision: 1 }) }],
    },
  });
  const pinARes = await pinAPromise;
  assert.equal(pinARes.ok, true);
  await Promise.resolve();
  assert.equal(putBodies.length, 3);
  assert.equal(putBodies[2].actions[0].action, "unpin");
  assert.equal(putBodies[2].actions[0].expectedRevision, 1, "Unpin chains off Pin acknowledged revision");
  // While Unpin A is in flight, A stays visually unpinned (no flicker).
  assert.deepEqual(sync.project(rows).pinned.map(i => i.row.key), ["saved:b"]);

  putDeferreds[2].resolve({
    ok: true,
    data: {
      ...makeContext({ revision: 4 }),
      committed: true,
      partial: false,
      results: [{ ok: true, index: 0, record: savedRecord("a", { pinOrder: null, revision: 2 }) }],
    },
  });
  const unpinARes = await unpinAPromise;
  assert.equal(unpinARes.ok, true);
  assert.equal(sync.recordFor(targetA).pinOrder, null);
  assert.equal(sync.recordFor(targetA).revision, 2);
});

test("explicit batch partial conflict keeps unrelated successes, cancels conflicted thread dependents, and offers explicit retry", async () => {
  const conflicts = [];
  const putBodies = [];
  const sync = createSessionOrganizationSync({
    onConflict: c => conflicts.push(c),
    api: async (url, options = {}) => {
      if ((options.method || "GET") === "GET") {
        return {
          ok: true,
          data: { ...makeContext({ revision: 1 }), unchanged: false, records: [], excludedSavedIdentities: [] },
        };
      }
      putBodies.push(options.body);
      if (putBodies.length === 1) {
        return {
          ok: true,
          data: {
            ...makeContext({ revision: 2 }),
            committed: true,
            partial: true,
            results: [
              { ok: true, index: 0, record: savedRecord("ok-1", { pinOrder: 1, revision: 1 }) },
              {
                ok: false,
                index: 1,
                code: "REVISION_CONFLICT",
                message: "Changed remotely",
                currentRevision: 4,
                currentState: savedRecord("bad-1", { place: "settled", pinOrder: null, revision: 4 }),
              },
            ],
          },
        };
      }
      // Explicit retry succeeds at revision 4 -> 5.
      assert.equal(options.body.actions[0].expectedRevision, 4);
      return {
        ok: true,
        data: {
          ...makeContext({ revision: 3 }),
          committed: true,
          partial: false,
          results: [{ ok: true, index: 0, record: savedRecord("bad-1", { place: "settled", pinOrder: 2, revision: 5 }) }],
        },
      };
    },
  });

  sync.applyOrganizationContext(makeContext({ revision: 1 }), { fetch: false });
  await sync.refresh();

  const tOk = savedTarget("ok-1");
  const tBad = savedTarget("bad-1");
  const batchPromise = sync.applyBatch([
    { action: "pin", target: tOk },
    { action: "pin", target: tBad },
  ]);
  // Queue a dependent action on tBad before the batch settles.
  const dependentOnBad = sync.unsettle(tBad);

  const batchResult = await batchPromise;
  assert.equal(batchResult.ok, true);
  assert.equal(batchResult.partial, true);
  assert.equal(batchResult.results[0].ok, true);
  assert.equal(batchResult.results[1].ok, false);
  assert.equal(batchResult.results[1].code, "REVISION_CONFLICT");

  const depRes = await dependentOnBad;
  assert.equal(depRes.ok, false);
  assert.equal(depRes.cancelled, true);

  // Unrelated success kept; conflicted thread shows latest server state; no blind replay happened.
  assert.equal(sync.recordFor(tOk).pinOrder, 1);
  assert.equal(sync.recordFor(tBad).place, "settled");
  assert.equal(sync.recordFor(tBad).revision, 4);
  assert.equal(putBodies.length, 1, "conflict must never auto-retry");
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].retryable, true);

  // Explicit user-triggered retry succeeds against rev 4.
  const retryResult = await conflicts[0].retry();
  assert.equal(retryResult.ok, true);
  assert.equal(sync.recordFor(tBad).pinOrder, 2);
  assert.equal(sync.recordFor(tBad).revision, 5);
  assert.equal(sync.getConflicts().length, 0);
});

test("superseded identity (STALE_IDENTITY / clone / replacement) never offers retry against a successor", async () => {
  const conflicts = [];
  let putCalls = 0;
  const sync = createSessionOrganizationSync({
    onConflict: c => conflicts.push(c),
    api: async (url, options = {}) => {
      if ((options.method || "GET") === "GET") {
        return {
          ok: true,
          data: { ...makeContext({ revision: 2 }), unchanged: false, records: [], excludedSavedIdentities: [] },
        };
      }
      putCalls += 1;
      if (putCalls === 1) {
        throw makeApiError(409, {
          ok: false,
          error: "Stale identity",
          code: "STALE_IDENTITY",
          data: {
            committed: false,
            results: [{ ok: false, index: 0, code: "STALE_IDENTITY", message: "Replaced by /clone", currentState: null }],
          },
        });
      }
      // Second call: REVISION_CONFLICT on transient T2 before it gets replaced locally.
      throw makeApiError(409, {
        ok: false,
        error: "Conflict",
        code: "REVISION_CONFLICT",
        data: {
          committed: false,
          results: [{
            ok: false,
            index: 0,
            code: "REVISION_CONFLICT",
            currentRevision: 2,
            currentState: { ...transientTarget("tok2"), place: "top", revision: 2 },
          }],
        },
      });
    },
  });

  sync.applyOrganizationContext(makeContext({ revision: 1 }), { fetch: false });
  await sync.refresh();

  const t1 = transientTarget("tok1");
  const r1 = await sync.pin(t1);
  assert.equal(r1.ok, false);
  assert.equal(r1.code, "STALE_IDENTITY");
  assert.equal(r1.retryable, false);
  assert.equal(r1.retry, null);

  // Even if a transient tab had a retryable REVISION_CONFLICT, replacing that tab blocks the captured retry!
  const t2Old = transientTarget("tok2", { tabId: "tab-x", generation: 1 });
  const r2 = await sync.settle(t2Old);
  assert.equal(r2.ok, false);
  assert.equal(r2.retryable, true);
  const capturedRetry = r2.retry;

  // Tab tab-x is cloned -> generation advances to 2 (successor).
  const t2Successor = transientTarget("tok2", { tabId: "tab-x", generation: 2 });
  sync.reconcileLiveTargets([t2Successor]);
  const blockedRetry = await capturedRetry();
  assert.equal(blockedRetry.ok, false);
  assert.equal(blockedRetry.code, "STALE_IDENTITY");
  assert.equal(putCalls, 2, "blocked retry must never transmit against successor");
});

test("IDENTITY_PROMOTED updates promoted saved state and explicit retry targets the verified saved identity", async () => {
  const putBodies = [];
  const tTransient = transientTarget("tok-save");
  const promoted = savedTarget("s-promoted", "/sessions/s-promoted.jsonl");
  const sync = createSessionOrganizationSync({
    api: async (url, options = {}) => {
      if ((options.method || "GET") === "GET") {
        return {
          ok: true,
          data: { ...makeContext({ revision: 1 }), unchanged: false, records: [], excludedSavedIdentities: [] },
        };
      }
      putBodies.push(options.body);
      if (putBodies.length === 1) {
        throw makeApiError(409, {
          ok: false,
          code: "IDENTITY_PROMOTED",
          data: {
            committed: false,
            results: [{
              ok: false,
              index: 0,
              code: "IDENTITY_PROMOTED",
              promotedTo: { kind: "saved", sessionId: promoted.sessionId, path: promoted.path, pathKey: promoted.path },
              currentState: savedRecord("s-promoted", { place: "top", revision: 3 }, promoted.path),
            }],
          },
        });
      }
      return {
        ok: true,
        data: {
          ...makeContext({ revision: 2 }),
          committed: true,
          partial: false,
          results: [{ ok: true, index: 0, record: savedRecord("s-promoted", { place: "top", pinOrder: 7, revision: 4 }, promoted.path) }],
        },
      };
    },
  });

  sync.applyOrganizationContext(makeContext({ revision: 1 }), { fetch: false });
  await sync.refresh();

  const res = await sync.pin(tTransient);
  assert.equal(res.ok, false);
  assert.equal(res.code, "IDENTITY_PROMOTED");
  assert.equal(res.retryable, true);
  assert.equal(sync.recordFor(promoted).revision, 3);

  const retryRes = await res.retry();
  assert.equal(retryRes.ok, true);
  assert.equal(putBodies[1].actions[0].target.kind, "saved");
  assert.equal(putBodies[1].actions[0].target.sessionId, "s-promoted");
  assert.equal(putBodies[1].actions[0].expectedRevision, 3);
});

test("uncertain ack reads first, recognizes convergence without pin reordering, and handles lost-ack Pin→Unpin both ways", async () => {
  // Case 1: Single lost-ack Pin where server DID commit -> converged, ZERO replay!
  {
    let puts = 0;
    let gets = 0;
    let serverCommitted = false;
    const sync = createSessionOrganizationSync({
      api: async (url, options = {}) => {
        if ((options.method || "GET") === "GET") {
          gets += 1;
          return {
            ok: true,
            data: {
              ...makeContext({ revision: serverCommitted ? 2 : 1 }),
              unchanged: false,
              records: serverCommitted ? [savedRecord("a", { pinOrder: 10, revision: 1 })] : [],
              excludedSavedIdentities: [],
            },
          };
        }
        puts += 1;
        serverCommitted = true;
        const err = new Error("Connection reset");
        err.backendOffline = true;
        throw err;
      },
    });
    sync.applyOrganizationContext(makeContext({ revision: 1 }), { fetch: false });
    await sync.refresh();
    const res = await sync.pin(savedTarget("a"));
    assert.equal(res.ok, true);
    assert.equal(res.converged, true);
    assert.equal(puts, 1, "must never blindly replay converged Pin");
    assert.equal(gets, 2, "must perform authoritative re-read");
    assert.equal(sync.recordFor(savedTarget("a")).pinOrder, 10);
  }

  // Case 2: Single lost-ack Pin where server did NOT commit -> NO blind replay, offers explicit retry.
  {
    let puts = 0;
    const sync = createSessionOrganizationSync({
      api: async (url, options = {}) => {
        if ((options.method || "GET") === "GET") {
          return {
            ok: true,
            data: { ...makeContext({ revision: 1 }), unchanged: false, records: [], excludedSavedIdentities: [] },
          };
        }
        puts += 1;
        const err = new Error("Timed out");
        err.isTimeout = true;
        err.code = "API_TIMEOUT";
        throw err;
      },
    });
    sync.applyOrganizationContext(makeContext({ revision: 1 }), { fetch: false });
    await sync.refresh();
    const res = await sync.pin(savedTarget("a"));
    assert.equal(res.ok, false);
    assert.equal(res.code, "UNCERTAIN_OUTCOME");
    assert.equal(res.retryable, true);
    assert.equal(puts, 1, "never blindly replays when unconfirmed");
    assert.equal(sync.effectiveRecordFor(savedTarget("a")), null);
  }

  // Case 3: Lost-ack Pin followed by queued Unpin when server DID commit Pin -> Unpin chains at rev 1.
  {
    const putActions = [];
    const put1 = makeDeferred();
    let serverRecord = null;
    let serverRev = 1;
    const sync = createSessionOrganizationSync({
      api: async (url, options = {}) => {
        if ((options.method || "GET") === "GET") {
          return {
            ok: true,
            data: {
              ...makeContext({ revision: serverRev }),
              unchanged: false,
              records: serverRecord ? [serverRecord] : [],
              excludedSavedIdentities: [],
            },
          };
        }
        putActions.push(options.body.actions[0]);
        if (putActions.length === 1) {
          serverRecord = savedRecord("a", { pinOrder: 5, revision: 1 });
          serverRev = 2;
          return put1.promise;
        }
        serverRecord = savedRecord("a", { pinOrder: null, revision: 2 });
        serverRev = 3;
        return {
          ok: true,
          data: {
            ...makeContext({ revision: 3 }),
            committed: true,
            partial: false,
            results: [{ ok: true, index: 0, record: serverRecord }],
          },
        };
      },
    });
    sync.applyOrganizationContext(makeContext({ revision: 1 }), { fetch: false });
    await sync.refresh();
    const p1 = sync.pin(savedTarget("a"));
    const p2 = sync.unpin(savedTarget("a"));
    put1.reject(Object.assign(new Error("Dropped"), { backendOffline: true }));
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1.ok, true);
    assert.equal(r1.converged, true);
    assert.equal(r2.ok, true);
    assert.equal(putActions.length, 2);
    assert.equal(putActions[1].action, "unpin");
    assert.equal(putActions[1].expectedRevision, 1);
    assert.equal(sync.recordFor(savedTarget("a")).pinOrder, null);
  }

  // Case 4: Lost-ack Pin followed by queued Unpin when server did NOT commit Pin -> drops Pin, runs Unpin at rev 0.
  {
    const putActions = [];
    const put1 = makeDeferred();
    let serverRecord = null;
    const sync = createSessionOrganizationSync({
      api: async (url, options = {}) => {
        if ((options.method || "GET") === "GET") {
          return {
            ok: true,
            data: {
              ...makeContext({ revision: 1 }),
              unchanged: false,
              records: serverRecord ? [serverRecord] : [],
              excludedSavedIdentities: [],
            },
          };
        }
        putActions.push(options.body.actions[0]);
        if (putActions.length === 1) return put1.promise;
        serverRecord = savedRecord("a", { pinOrder: null, revision: 1 });
        return {
          ok: true,
          data: {
            ...makeContext({ revision: 2 }),
            committed: true,
            partial: false,
            results: [{ ok: true, index: 0, record: serverRecord }],
          },
        };
      },
    });
    sync.applyOrganizationContext(makeContext({ revision: 1 }), { fetch: false });
    await sync.refresh();
    const p1 = sync.pin(savedTarget("a"));
    const p2 = sync.unpin(savedTarget("a"));
    put1.reject(Object.assign(new Error("Dropped"), { backendOffline: true }));
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1.ok, true);
    assert.equal(r1.superseded, true);
    assert.equal(r2.ok, true);
    assert.equal(putActions.length, 2, "never replayed Pin");
    assert.equal(putActions[1].action, "unpin");
    assert.equal(putActions[1].expectedRevision, 0);
    assert.equal(sync.recordFor(savedTarget("a")).pinOrder, null);
  }
});

test("reads coalesce, higher SSE revision chains over stale in-flight GET, and context changes cancel pending work", async () => {
  const getCalls = [];
  const getDeferreds = [];
  const driftEvents = [];
  const sync = createSessionOrganizationSync({
    onContextDrift: info => driftEvents.push(info),
    api: async (url, options = {}) => {
      assert.equal(options.scoped, false);
      getCalls.push(url);
      const d = makeDeferred();
      getDeferreds.push(d);
      return d.promise;
    },
  });

  // Startup full read coalesces with foreground and reconnect calls into 1 GET.
  sync.applyOrganizationContext(makeContext({ revision: 1 }));
  const pFg = sync.handleForeground();
  const pReconnect = sync.handleStreamOpen();
  assert.equal(getCalls.length, 1);

  // While GET #1 is in flight, SSE event with revision 2 arrives -> does not start concurrent GET #2 yet.
  const evRes = sync.handleServerEvent({
    boot: "boot-1",
    catalogId: "cat1.alpha",
    workspaceId: "ws-init",
    activationGeneration: 1,
    revision: 2,
  });
  assert.equal(evRes.ignored, false);
  assert.equal(getCalls.length, 1);

  // GET #1 returns stale revision 1 -> immediately chains GET #2 with sinceRevision=1!
  getDeferreds[0].resolve({
    ok: true,
    data: { ...makeContext({ revision: 1 }), unchanged: false, records: [], excludedSavedIdentities: [] },
  });
  await Promise.all([pFg, pReconnect]);
  await Promise.resolve();
  assert.equal(getCalls.length, 2);
  assert.match(getCalls[1], /sinceRevision=1/);

  getDeferreds[1].resolve({
    ok: true,
    data: {
      ...makeContext({ revision: 2 }),
      unchanged: false,
      records: [savedRecord("remote", { pinOrder: 3, revision: 1 })],
      excludedSavedIdentities: [],
    },
  });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(sync.loadedRevision, 2);
  assert.equal(sync.recordFor(savedTarget("remote")).pinOrder, 3);

  // Stale SSE event from an older activation or different workspace is ignored; ahead activation reports drift.
  assert.equal(sync.handleServerEvent({
    boot: "boot-1",
    catalogId: "cat1.alpha",
    workspaceId: "ws-other",
    activationGeneration: 1,
    revision: 99,
  }).ignored, true);
  assert.equal(sync.handleServerEvent({
    boot: "boot-1",
    catalogId: "cat1.alpha",
    workspaceId: "ws-init",
    activationGeneration: 2,
    revision: 3,
  }).reason, "activation-ahead");
  assert.equal(driftEvents.length, 1);

  // Context switch A (gen 1) -> B (gen 2) -> A (gen 3) cancels in-flight work and discards out-of-order responses.
  const staleRead = sync.refresh({ full: true });
  assert.equal(getCalls.length, 3);
  sync.applyOrganizationContext(makeContext({ workspaceId: "ws-b", activationGeneration: 2, revision: 5 }));
  assert.equal(getCalls.length, 4);

  // Late response for gen 1 resolves AFTER switch to B -> completely discarded!
  getDeferreds[2].resolve({
    ok: true,
    data: {
      ...makeContext({ workspaceId: "ws-init", activationGeneration: 1, revision: 9 }),
      unchanged: false,
      records: [savedRecord("leaked-from-a", { pinOrder: 99, revision: 1 })],
      excludedSavedIdentities: [],
    },
  });
  assert.equal((await staleRead).cancelled, true);
  assert.equal(sync.recordFor(savedTarget("leaked-from-a")), null);

  getDeferreds[3].resolve({
    ok: true,
    data: {
      ...makeContext({ workspaceId: "ws-b", activationGeneration: 2, revision: 5 }),
      unchanged: false,
      records: [savedRecord("in-b", { place: "top", revision: 1 })],
      excludedSavedIdentities: [],
    },
  });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(sync.recordFor(savedTarget("in-b")).place, "top");

  // Returning to A (gen 3) drops B's records and ignores stale gen-1 events.
  sync.applyOrganizationContext(makeContext({ workspaceId: "ws-init", activationGeneration: 3, revision: 6 }), { fetch: false });
  assert.equal(sync.recordFor(savedTarget("in-b")), null);
  assert.equal(sync.handleServerEvent({
    boot: "boot-1",
    catalogId: "cat1.alpha",
    workspaceId: "ws-init",
    activationGeneration: 1,
    revision: 100,
  }).reason, "stale-activation");
});

test("bounded read retries respect visibility, degraded mode retains last good view, denied storage allows shared edits, and applyServerRecord restores Undo", async () => {
  const clock = fakeTimers();
  let visible = true;
  let getAttempts = 0;
  let shouldFailGet = true;

  const sync = createSessionOrganizationSync({
    storage: deniedStorage(),
    isVisible: () => visible,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    now: clock.now,
    maxReadRetries: 2,
    baseRetryDelayMs: 500,
    maxRetryDelayMs: 2000,
    api: async (url, options = {}) => {
      if ((options.method || "GET") === "GET") {
        getAttempts += 1;
        if (shouldFailGet) throw new Error("network down");
        return {
          ok: true,
          data: {
            ...makeContext({ revision: 2 }),
            unchanged: false,
            records: [savedRecord("s1", { place: "top", pinOrder: 3, revision: 1 })],
            excludedSavedIdentities: [],
          },
        };
      }
      return {
        ok: true,
        data: {
          ...makeContext({ revision: 3 }),
          committed: true,
          partial: false,
          results: [{ ok: true, index: 0, record: savedRecord("s2", { pinOrder: 4, revision: 1 }) }],
        },
      };
    },
  });

  sync.applyOrganizationContext(makeContext({ revision: 2 }));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(getAttempts, 1);
  assert.equal(clock.pendingCount(), 1);

  // Backoff retry 1 (500ms) and retry 2 (1000ms), then bounded stop!
  await clock.advance(500);
  assert.equal(getAttempts, 2);
  await clock.advance(1000);
  assert.equal(getAttempts, 3);
  await clock.advance(10_000);
  assert.equal(getAttempts, 3, "automatic retries stop after maxReadRetries");

  // Page becomes visible again after backend recovers -> loads snapshot.
  shouldFailGet = false;
  sync.handleVisibilityChange(false);
  visible = true;
  sync.handleVisibilityChange(true);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(sync.hasFullSnapshot, true);
  assert.equal(sync.recordFor(savedTarget("s1")).pinOrder, 3);

  // Shared edit works even with denied browser storage.
  const pinRes = await sync.pin(savedTarget("s2"));
  assert.equal(pinRes.ok, true);
  assert.equal(sync.recordFor(savedTarget("s2")).pinOrder, 4);

  // Undo restores a single choice directly before projection.
  assert.equal(sync.applyServerRecord(savedRecord("s3", { place: "top", pinOrder: 8, revision: 2 }), { revision: 4 }), true);
  assert.equal(sync.recordFor(savedTarget("s3")).pinOrder, 8);

  // Same-context degraded mode retains last good view and refuses edits without switching to local authority.
  sync.applyOrganizationContext(makeContext({ revision: 4, status: "degraded", readOnly: true, errorCode: "CORRUPT_STORE" }));
  assert.equal(sync.supported, true, "degraded server must not silently switch to local authority");
  assert.equal(sync.readOnly, true);
  assert.equal(sync.recordFor(savedTarget("s1")).pinOrder, 3, "retains last good view");
  const blocked = await sync.pin(savedTarget("s4"));
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, "STORE_READ_ONLY");

  // Unsupported server cleanly drops back to local mode.
  sync.applyOrganizationContext(null);
  assert.equal(sync.supported, false);
  assert.equal(sync.getStatus().mode, "local");
});

test("idle-to-working settle race (CONVERSATION_ACTIVE), live wake projection, context-invalidated retry and >100 action batch chunking", async () => {
  const putSizes = [];
  let conflictPut = true;
  const sync = createSessionOrganizationSync({
    api: async (url, options = {}) => {
      if ((options.method || "GET") === "GET") {
        return {
          ok: true,
          data: {
            ...makeContext({ revision: 1 }),
            unchanged: false,
            records: [
              savedRecord("settled-live", {
                place: "settled",
                mark: { boot: "boot-1", serial: 2, at: 1_000 },
                revision: 1,
              }),
            ],
            excludedSavedIdentities: [],
          },
        };
      }
      putSizes.push(options.body.actions.length);
      if (conflictPut) {
        conflictPut = false;
        throw makeApiError(409, {
          ok: false,
          code: "CONVERSATION_ACTIVE",
          data: {
            committed: false,
            results: [{
              ok: false,
              index: 0,
              code: "CONVERSATION_ACTIVE",
              message: "Conversation started working",
              currentRevision: 1,
              currentState: savedRecord("race-idle", { place: "top", revision: 1 }),
            }],
          },
        });
      }
      return {
        ok: true,
        data: {
          ...makeContext({ revision: 2 }),
          committed: true,
          partial: false,
          results: options.body.actions.map((item, idx) => ({
            ok: true,
            index: idx,
            record: savedRecord(item.target.sessionId, { pinOrder: idx + 1, revision: 1 }, item.target.path),
          })),
        },
      };
    },
  });

  sync.applyOrganizationContext(makeContext({ revision: 1 }), { fetch: false });
  await sync.refresh();

  // Live row wake projection (without writes): same-boot newer serial wakes settled row to top;
  // working state projects to working; idle at same serial stays settled.
  const settledTab = { id: "t-settled", organizationTarget: savedTarget("settled-live") };
  assert.deepEqual(
    sync.project([{ key: "tab:1", kind: "live", state: "idle", serial: 2, tab: settledTab }]).settled.map(i => i.row.key),
    ["tab:1"],
  );
  assert.deepEqual(
    sync.project([{ key: "tab:1", kind: "live", state: "idle", serial: 3, tab: settledTab }]).top.map(i => i.row.key),
    ["tab:1"],
  );
  assert.deepEqual(
    sync.project([{ key: "tab:1", kind: "live", state: "working", serial: 2, tab: settledTab }]).working.map(i => i.row.key),
    ["tab:1"],
  );

  // Idle-to-working race: settle returns CONVERSATION_ACTIVE with retry callback.
  const settleRes = await sync.settle(savedTarget("race-idle"));
  assert.equal(settleRes.ok, false);
  assert.equal(settleRes.code, "CONVERSATION_ACTIVE");
  assert.equal(settleRes.retryable, true);
  const capturedRetry = settleRes.retry;

  // Explicit batch of 125 distinct threads chunks into 100 + 25 without exceeding server limits.
  const bulkActions = Array.from({ length: 125 }, (_, i) => ({
    action: "pin",
    target: savedTarget(`bulk-${i + 1}`),
  }));
  const bulkRes = await sync.applyBatch(bulkActions);
  assert.equal(bulkRes.ok, true);
  assert.equal(bulkRes.results.length, 125);
  assert.equal(bulkRes.results.every(r => r.ok), true);
  assert.deepEqual(putSizes, [1, 100, 25]);

  // Switching context invalidates the earlier captured retry callback (never fires in new context).
  sync.applyOrganizationContext(makeContext({ workspaceId: "ws-2", activationGeneration: 2, revision: 3 }), { fetch: false });
  const staleRetry = await capturedRetry();
  assert.equal(staleRetry.ok, false);
  assert.equal(staleRetry.code, "STALE_CONTEXT");
  assert.equal(putSizes.length, 3, "context-invalidated retry must send no PUT");
});
