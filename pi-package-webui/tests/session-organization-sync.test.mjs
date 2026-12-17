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

// ---------------------------------------------------------------------------
// Sol R1 Regressions: monotonic record ingestion, context guards, degraded recovery
// ---------------------------------------------------------------------------

test("Sol R1 #1: late PUT Pin ack (global/record 1) after SSE 2 + GET 2 Unpin never regresses state and chains queued follow-up from latest", async () => {
  const putDeferreds = [];
  const putBodies = [];
  let getCount = 0;
  let serverRev = 0;
  let serverRecords = [];

  const sync = createSessionOrganizationSync({
    api: async (url, options = {}) => {
      if ((options.method || "GET") === "GET") {
        getCount += 1;
        const parsed = new URL(url, "http://localhost");
        const sinceRaw = parsed.searchParams.get("sinceRevision");
        if (sinceRaw !== null && Number(sinceRaw) === serverRev) {
          return { ok: true, data: { ...makeContext({ revision: serverRev }), unchanged: true } };
        }
        return {
          ok: true,
          data: {
            ...makeContext({ revision: serverRev }),
            unchanged: false,
            records: structuredClone(serverRecords),
            excludedSavedIdentities: [],
          },
        };
      }
      putBodies.push(structuredClone(options.body));
      const d = makeDeferred();
      putDeferreds.push(d);
      return d.promise;
    },
  });

  sync.applyOrganizationContext(makeContext({ revision: 0 }), { fetch: false });
  await sync.refresh();
  assert.equal(sync.loadedRevision, 0);

  const targetA = savedTarget("a");
  const rows = [{ key: "saved:a", kind: "saved", session: { id: "a", path: targetA.path } }];

  // Start Pin A (PUT #1, expectedRevision 0) and queue follow-up Unsettle A behind it.
  const pinPromise = sync.pin(targetA);
  const unsettlePromise = sync.unsettle(targetA);
  assert.equal(putBodies.length, 1);
  assert.equal(putBodies[0].actions[0].action, "pin");
  assert.equal(putBodies[0].actions[0].expectedRevision, 0);

  // Server commits Pin at global 1 / record 1 (ack still delayed), then remote Unpins at global 2 / record 2.
  serverRev = 2;
  serverRecords = [savedRecord("a", { pinOrder: null, revision: 2 })];
  sync.handleServerEvent({
    boot: "boot-1",
    catalogId: "cat1.alpha",
    workspaceId: "ws-init",
    activationGeneration: 1,
    revision: 2,
  });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(sync.loadedRevision, 2);
  assert.equal(sync.recordFor(targetA).pinOrder, null);
  assert.equal(sync.recordFor(targetA).revision, 2);

  // Late PUT #1 Pin ack arrives with global/record 1 -> MUST NOT regress record A to pinOrder: 1!
  putDeferreds[0].resolve({
    ok: true,
    data: {
      ...makeContext({ revision: 1 }),
      committed: true,
      partial: false,
      results: [{ ok: true, index: 0, record: savedRecord("a", { pinOrder: 1, revision: 1 }) }],
    },
  });
  const pinRes = await pinPromise;
  assert.equal(pinRes.ok, true);
  assert.equal(sync.recordFor(targetA).pinOrder, null, "late Pin ack must not replace newer Unpin");
  assert.equal(sync.recordFor(targetA).revision, 2);
  assert.equal(sync.loadedRevision, 2);

  // Queued follow-up Unsettle A chains from latest revision 2 (NOT stale 1), with zero silent Pin replay!
  await Promise.resolve();
  assert.equal(putBodies.length, 2);
  assert.equal(putBodies[1].actions[0].action, "unsettle");
  assert.equal(putBodies[1].actions[0].expectedRevision, 2, "queued follow-up must chain from latest server revision");

  serverRev = 3;
  serverRecords = [savedRecord("a", { place: "top", pinOrder: null, revision: 3 })];
  putDeferreds[1].resolve({
    ok: true,
    data: {
      ...makeContext({ revision: 3 }),
      committed: true,
      partial: false,
      results: [{ ok: true, index: 0, record: serverRecords[0] }],
    },
  });
  const unsettleRes = await unsettlePromise;
  assert.equal(unsettleRes.ok, true);
  assert.equal(sync.recordFor(targetA).place, "top");
  assert.equal(sync.recordFor(targetA).pinOrder, null);
  assert.equal(sync.recordFor(targetA).revision, 3);
  assert.deepEqual(sync.project(rows).pinned, []);
  assert.deepEqual(sync.project(rows).top.map(i => i.row.key), ["saved:a"]);

  // Subsequent conditional unchanged read preserves the converged state.
  const unchangedRes = await sync.refresh();
  assert.equal(unchangedRes.unchanged, true);
  assert.equal(sync.recordFor(targetA).pinOrder, null);
  assert.ok(getCount >= 3);
});

test("Sol R1 #1: monotonic ingestion guards conflict currentState, Undo single records, null/omitted tombstones, and deleted/superseded identities", async () => {
  const putDeferreds = [];
  let serverRev = 1;
  let serverRecords = [savedRecord("a", { place: "top", pinOrder: 1, revision: 1 })];

  const sync = createSessionOrganizationSync({
    api: async (url, options = {}) => {
      if ((options.method || "GET") === "GET") {
        return {
          ok: true,
          data: {
            ...makeContext({ revision: serverRev }),
            unchanged: false,
            records: structuredClone(serverRecords),
            excludedSavedIdentities: [],
          },
        };
      }
      const d = makeDeferred();
      putDeferreds.push({ d, body: structuredClone(options.body) });
      return d.promise;
    },
  });

  sync.applyOrganizationContext(makeContext({ revision: 1 }), { fetch: false });
  await sync.refresh();
  const targetA = savedTarget("a");
  const targetB = savedTarget("b");
  const targetDel = savedTarget("del");

  // 1) Delayed 409 conflict currentState (global 2, rev 2) arriving after SSE 3 + GET 3 (global 3, rev 3).
  const staleConflictPromise = sync.unpin(targetA);
  serverRev = 3;
  serverRecords = [savedRecord("a", { place: "settled", pinOrder: null, revision: 3 })];
  sync.handleServerEvent({
    boot: "boot-1",
    catalogId: "cat1.alpha",
    workspaceId: "ws-init",
    activationGeneration: 1,
    revision: 3,
  });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(sync.recordFor(targetA).revision, 3);

  putDeferreds[0].d.reject(makeApiError(409, {
    ok: false,
    code: "REVISION_CONFLICT",
    data: {
      ...makeContext({ revision: 2 }),
      committed: false,
      results: [{
        ok: false,
        index: 0,
        code: "REVISION_CONFLICT",
        currentRevision: 2,
        currentState: savedRecord("a", { place: "top", pinOrder: 5, revision: 2 }),
      }],
    },
  }));
  const conflictRes = await staleConflictPromise;
  assert.equal(conflictRes.ok, false);
  assert.equal(sync.recordFor(targetA).place, "settled", "stale conflict currentState must not overwrite newer record");
  assert.equal(sync.recordFor(targetA).pinOrder, null);
  assert.equal(sync.recordFor(targetA).revision, 3);
  assert.equal(conflictRes.currentState.revision, 3, "conflict surfaces latest known state");

  // 2) Delayed Undo single-record applyServerRecord (global 2, rev 2) is rejected; newer Undo (global 4, rev 4) accepted.
  assert.equal(
    sync.applyServerRecord(savedRecord("a", { place: "top", pinOrder: 9, revision: 2 }), { revision: 2 }),
    false,
    "stale single record must be rejected",
  );
  assert.equal(sync.recordFor(targetA).revision, 3);
  assert.equal(
    sync.applyServerRecord(savedRecord("a", { place: "top", pinOrder: 9, revision: 4 }), { revision: 4 }),
    true,
  );
  assert.equal(sync.recordFor(targetA).revision, 4);
  assert.equal(sync.loadedRevision, 4);

  // 3) Null tombstone at global 5 clears A; stale record at global 4 cannot resurrect it; recreate at global 6 CAN!
  assert.equal(sync.applyServerRecord(null, { target: targetA, revision: 5 }), true);
  assert.equal(sync.recordFor(targetA), null);
  assert.equal(sync.loadedRevision, 5);
  assert.equal(
    sync.applyServerRecord(savedRecord("a", { place: "top", pinOrder: 9, revision: 4 }), { revision: 4 }),
    false,
    "stale record cannot resurrect tombstoned key",
  );
  assert.equal(sync.recordFor(targetA), null);
  assert.equal(
    sync.applyServerRecord(savedRecord("a", { pinOrder: 10, revision: 1 }), { revision: 6 }),
    true,
    "recreated record at newer global revision succeeds after tombstone",
  );
  assert.equal(sync.recordFor(targetA).pinOrder, 10);
  assert.equal(sync.recordFor(targetA).revision, 1);

  // 4) Omitted tombstone in snapshot: PUT Pin B at global 7 (delayed), then SSE 8 + GET 8 omits B -> late PUT ack rejected!
  const pinBPromise = sync.pin(targetB);
  serverRev = 8;
  serverRecords = [savedRecord("a", { pinOrder: 10, revision: 1 })];
  sync.handleServerEvent({
    boot: "boot-1",
    catalogId: "cat1.alpha",
    workspaceId: "ws-init",
    activationGeneration: 1,
    revision: 8,
  });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(sync.loadedRevision, 8);
  assert.equal(sync.recordFor(targetB), null);

  putDeferreds[1].d.resolve({
    ok: true,
    data: {
      ...makeContext({ revision: 7 }),
      committed: true,
      partial: false,
      results: [{ ok: true, index: 0, record: savedRecord("b", { pinOrder: 11, revision: 1 }) }],
    },
  });
  await pinBPromise;
  assert.equal(sync.recordFor(targetB), null, "late PUT ack must not resurrect key omitted from newer snapshot");

  // 5) Confirmed deletion / superseded identity cannot be resurrected by late PUT ack, Undo, or stale snapshot.
  const pinDelPromise = sync.pin(targetDel);
  sync.noteDeletedTarget(targetDel);
  putDeferreds[2].d.resolve({
    ok: true,
    data: {
      ...makeContext({ revision: 9 }),
      committed: true,
      partial: false,
      results: [{ ok: true, index: 0, record: savedRecord("del", { pinOrder: 12, revision: 1 }) }],
    },
  });
  await pinDelPromise;
  assert.equal(sync.recordFor(targetDel), null, "deleted target must not be resurrected by late ack");
  assert.equal(
    sync.applyServerRecord(savedRecord("del", { pinOrder: 12, revision: 2 }), { revision: 10 }),
    false,
    "deleted target must not be resurrected by applyServerRecord",
  );
  assert.equal(sync.recordFor(targetDel), null);
});

test("Sol R1 #1: concurrent unrelated per-thread writes survive global revision jump and intermediate snapshot while forcing gap catch-up", async () => {
  const putDeferreds = [];
  const getDeferreds = [];
  const getUrls = [];

  const sync = createSessionOrganizationSync({
    api: async (url, options = {}) => {
      if ((options.method || "GET") === "GET") {
        getUrls.push(url);
        const d = makeDeferred();
        getDeferreds.push(d);
        return d.promise;
      }
      const d = makeDeferred();
      putDeferreds.push({ d, body: structuredClone(options.body) });
      return d.promise;
    },
  });

  sync.applyOrganizationContext(makeContext({ revision: 1 }));
  assert.equal(getDeferreds.length, 1);
  const initRead = sync.refresh();
  getDeferreds[0].resolve({
    ok: true,
    data: { ...makeContext({ revision: 1 }), unchanged: false, records: [], excludedSavedIdentities: [] },
  });
  await initRead;
  assert.equal(sync.loadedRevision, 1);

  const targetA = savedTarget("a");
  const targetB = savedTarget("b");
  const pinA = sync.pin(targetA);
  const pinB = sync.pin(targetB);
  assert.equal(putDeferreds.length, 2);

  // PUT B (global 3) acks FIRST -> gap from loadedRevision 1 -> accepts B and triggers catch-up GET #2!
  putDeferreds[1].d.resolve({
    ok: true,
    data: {
      ...makeContext({ revision: 3 }),
      committed: true,
      partial: false,
      results: [{ ok: true, index: 0, record: savedRecord("b", { pinOrder: 2, revision: 1 }) }],
    },
  });
  await pinB;
  assert.equal(sync.recordFor(targetB).pinOrder, 2);
  assert.equal(sync.loadedRevision, 1);
  assert.equal(sync.highestObservedRevision, 3);
  assert.equal(getDeferreds.length, 2, "revision gap forces catch-up read");

  // PUT A (global 2) acks SECOND while highestObservedRevision is 3 -> valid unrelated thread A MUST be accepted!
  putDeferreds[0].d.resolve({
    ok: true,
    data: {
      ...makeContext({ revision: 2 }),
      committed: true,
      partial: false,
      results: [{ ok: true, index: 0, record: savedRecord("a", { pinOrder: 1, revision: 1 }) }],
    },
  });
  await pinA;
  assert.equal(sync.recordFor(targetA).pinOrder, 1, "valid unrelated thread A at rev 2 must not be discarded");
  assert.equal(sync.recordFor(targetB).pinOrder, 2, "thread B at rev 3 remains intact");

  // Catch-up GET #2 returns intermediate snapshot at global 2 (omitting B, which committed at global 3!).
  // Snapshot omission at rev 2 MUST NOT wipe B (watermark rev 3), and MUST chain catch-up GET #3 for rev 3!
  const catchup2 = sync.refresh();
  getDeferreds[1].resolve({
    ok: true,
    data: {
      ...makeContext({ revision: 2 }),
      unchanged: false,
      records: [savedRecord("a", { pinOrder: 1, revision: 1 })],
      excludedSavedIdentities: [],
    },
  });
  await catchup2;
  assert.equal(sync.recordFor(targetB).pinOrder, 2, "intermediate snapshot rev 2 must not discard B from rev 3");
  assert.equal(sync.loadedRevision, 2);
  assert.equal(getDeferreds.length, 3, "must chain catch-up read until loadedRevision catches up to 3");

  const catchup3 = sync.refresh();
  getDeferreds[2].resolve({
    ok: true,
    data: {
      ...makeContext({ revision: 3 }),
      unchanged: false,
      records: [
        savedRecord("a", { pinOrder: 1, revision: 1 }),
        savedRecord("b", { pinOrder: 2, revision: 1 }),
      ],
      excludedSavedIdentities: [],
    },
  });
  await catchup3;
  assert.equal(sync.loadedRevision, 3);
  assert.equal(sync.recordFor(targetA).pinOrder, 1);
  assert.equal(sync.recordFor(targetB).pinOrder, 2);
});

test("Sol R1 #2: applyServerRecord rejects mismatched context and authoritative switches guard A→B→A and changed boot while preserving active work", async () => {
  const putDeferreds = [];
  const driftEvents = [];
  let activeSnapshotCtx = makeContext({ workspaceId: "ws-a", activationGeneration: 1, revision: 1 });
  let activeSnapshotRecords = [];

  const sync = createSessionOrganizationSync({
    onContextDrift: info => driftEvents.push(info),
    api: async (url, options = {}) => {
      if ((options.method || "GET") === "GET") {
        return {
          ok: true,
          data: {
            ...activeSnapshotCtx,
            unchanged: false,
            records: structuredClone(activeSnapshotRecords),
            excludedSavedIdentities: [],
          },
        };
      }
      const d = makeDeferred();
      putDeferreds.push({ d, body: structuredClone(options.body) });
      return d.promise;
    },
  });

  const ctxA1 = makeContext({ workspaceId: "ws-a", activationGeneration: 1, revision: 1 });
  const ctxB2 = makeContext({ workspaceId: "ws-b", activationGeneration: 2, revision: 2 });
  const ctxA3 = makeContext({ workspaceId: "ws-a", activationGeneration: 3, revision: 3 });
  const ctxBoot2 = makeContext({ boot: "boot-2", workspaceId: "ws-a", activationGeneration: 1, revision: 1 });

  // Start in A (activation 1), then switch to B (activation 2).
  sync.applyOrganizationContext(ctxA1, { fetch: false });
  await sync.refresh();
  activeSnapshotCtx = ctxB2;
  activeSnapshotRecords = [savedRecord("b-existing", { place: "top", revision: 1 })];
  sync.applyOrganizationContext(ctxB2, { fetch: false });
  await sync.refresh();

  // Start an active mutation in B (activation 2).
  const targetB = savedTarget("b-work");
  const pinBPromise = sync.pin(targetB);
  assert.equal(putDeferreds.length, 1);

  // Delayed Undo from A (activation 1) calls applyServerRecord with mismatched context -> MUST BE REJECTED!
  const staleUndoApplied = sync.applyServerRecord(
    savedRecord("a-undo", { place: "top", pinOrder: 5, revision: 2 }),
    { context: ctxA1, revision: 2 },
  );
  assert.equal(staleUndoApplied, false, "mismatched single-record context must be rejected");
  assert.equal(sync.context.workspaceId, "ws-b", "must NOT switch back to A");
  assert.equal(sync.context.activationGeneration, 2);
  assert.equal(sync.recordFor(savedTarget("a-undo")), null);
  assert.equal(sync.recordFor(savedTarget("b-existing")).place, "top", "B records must remain intact");

  // Delayed null-tombstone Undo from A (activation 1) is also rejected without affecting B.
  assert.equal(
    sync.applyServerRecord(null, { target: savedTarget("b-existing"), context: ctxA1, revision: 9 }),
    false,
  );
  assert.equal(sync.recordFor(savedTarget("b-existing")).place, "top");

  // Delayed authoritative switch or stream open from A (activation 1) MUST be ignored, preserving B's active work!
  const staleSwitchRes = sync.applyOrganizationContext(ctxA1);
  assert.equal(staleSwitchRes.changed, false);
  assert.equal(staleSwitchRes.stale, true);
  const staleStreamRes = await sync.handleStreamOpen({ organization: ctxA1 });
  assert.equal(staleStreamRes.ok, false);
  assert.equal(staleStreamRes.stale, true);
  assert.equal(sync.context.workspaceId, "ws-b");
  assert.equal(sync.context.activationGeneration, 2);

  // Active work in B completes cleanly without cancellation!
  putDeferreds[0].d.resolve({
    ok: true,
    data: {
      ...ctxB2,
      revision: 3,
      committed: true,
      partial: false,
      results: [{ ok: true, index: 0, record: savedRecord("b-work", { pinOrder: 1, revision: 1 }) }],
    },
  });
  const pinBRes = await pinBPromise;
  assert.equal(pinBRes.ok, true, "active work in B must survive delayed A responses");
  assert.equal(sync.recordFor(targetB).pinOrder, 1);

  // Switch B (activation 2) -> A (activation 3): delayed A1 & B2 switches and Undo responses are rejected.
  activeSnapshotCtx = ctxA3;
  activeSnapshotRecords = [];
  sync.applyOrganizationContext(ctxA3, { fetch: false });
  await sync.refresh();
  const pinA3Promise = sync.pin(savedTarget("a3-work"));
  assert.equal(sync.applyOrganizationContext(ctxA1).stale, true);
  assert.equal(sync.applyOrganizationContext(ctxB2).stale, true);
  assert.equal(
    sync.applyServerRecord(savedRecord("a1-late", { pinOrder: 3, revision: 1 }), { context: ctxA1, revision: 5 }),
    false,
  );
  // Contradictory different workspace at the SAME activationGeneration 3 is also rejected with drift notice.
  const driftBefore = driftEvents.length;
  assert.equal(
    sync.applyOrganizationContext(makeContext({ workspaceId: "ws-other", activationGeneration: 3, revision: 4 })).stale,
    true,
  );
  assert.equal(driftEvents.length, driftBefore + 1);
  assert.equal(sync.context.workspaceId, "ws-a");
  assert.equal(sync.context.activationGeneration, 3);

  putDeferreds[1].d.resolve({
    ok: true,
    data: {
      ...ctxA3,
      revision: 4,
      committed: true,
      partial: false,
      results: [{ ok: true, index: 0, record: savedRecord("a3-work", { pinOrder: 2, revision: 1 }) }],
    },
  });
  assert.equal((await pinA3Promise).ok, true);

  // Server restarts -> boot-2 (activationGeneration resets to 1). Delayed boot-1 responses MUST be rejected!
  activeSnapshotCtx = ctxBoot2;
  activeSnapshotRecords = [];
  assert.equal(sync.applyOrganizationContext(ctxBoot2, { fetch: false }).changed, true);
  await sync.refresh();
  const pinBoot2Promise = sync.pin(savedTarget("boot2-work"));

  // Even a higher activationGeneration from the superseded boot-1 is strictly rejected.
  assert.equal(
    sync.applyOrganizationContext(makeContext({ boot: "boot-1", workspaceId: "ws-a", activationGeneration: 99, revision: 99 })).stale,
    true,
  );
  assert.equal(
    sync.applyServerRecord(savedRecord("boot1-late", { pinOrder: 7, revision: 1 }), { context: ctxA3, revision: 99 }),
    false,
  );
  assert.equal((await sync.handleStreamOpen({ organization: ctxA3 })).stale, true);
  assert.equal(sync.context.boot, "boot-2");

  putDeferreds[2].d.resolve({
    ok: true,
    data: {
      ...ctxBoot2,
      revision: 2,
      committed: true,
      partial: false,
      results: [{ ok: true, index: 0, record: savedRecord("boot2-work", { pinOrder: 1, revision: 1 }) }],
    },
  });
  assert.equal((await pinBoot2Promise).ok, true, "boot-2 active work must survive delayed boot-1 responses");
  assert.equal(sync.recordFor(savedTarget("boot2-work")).pinOrder, 1);
});

test("Sol R1 #3: same-context degraded transition settles in-flight and queued actions, avoids blind replay, forces full recovery, and unblocks new actions", async () => {
  const putDeferreds = [];
  const putBodies = [];
  const getUrls = [];
  let serverRev = 1;
  let serverRecords = [];

  const sync = createSessionOrganizationSync({
    api: async (url, options = {}) => {
      if ((options.method || "GET") === "GET") {
        getUrls.push(url);
        return {
          ok: true,
          data: {
            ...makeContext({ revision: serverRev }),
            unchanged: false,
            records: structuredClone(serverRecords),
            excludedSavedIdentities: [],
          },
        };
      }
      putBodies.push(structuredClone(options.body));
      const d = makeDeferred();
      putDeferreds.push(d);
      return d.promise;
    },
  });

  sync.applyOrganizationContext(makeContext({ revision: 1 }), { fetch: false });
  await sync.refresh();
  const targetA = savedTarget("a");

  // Exact Sol R1 sequence: delay Pin, queue Unpin, advertise degraded, resolve Pin, then recover ready.
  const pinPromise = sync.pin(targetA);
  const unpinPromise = sync.unpin(targetA);
  assert.equal(putBodies.length, 1);
  assert.equal(sync.getStatus().pendingCount, 2);

  // Advertise same-context degraded -> immediately settles BOTH Pin and queued Unpin!
  sync.applyOrganizationContext(makeContext({ revision: 1, status: "degraded", readOnly: true, errorCode: "DISK_FULL" }));
  assert.equal(sync.readOnly, true);
  assert.equal(sync.getStatus().pendingCount, 0, "degraded transition must clear all queued actions");

  const [pinRes, unpinRes] = await Promise.all([pinPromise, unpinPromise]);
  assert.equal(pinRes.ok, false);
  assert.equal(pinRes.cancelled, true);
  assert.equal(pinRes.uncertain, true);
  assert.equal(pinRes.code, "STORE_READ_ONLY");
  assert.equal(unpinRes.ok, false);
  assert.equal(unpinRes.cancelled, true);
  assert.equal(unpinRes.code, "STORE_READ_ONLY");

  // Resolve delayed Pin PUT (server committed Pin before entering degraded) -> updates retained view, NEVER replays Unpin!
  serverRev = 2;
  serverRecords = [savedRecord("a", { pinOrder: 1, revision: 1 })];
  putDeferreds[0].resolve({
    ok: true,
    data: {
      ...makeContext({ revision: 2 }),
      committed: true,
      partial: false,
      results: [{ ok: true, index: 0, record: serverRecords[0] }],
    },
  });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(putBodies.length, 1, "cancelled queued Unpin must never be sent or replayed");
  assert.equal(sync.recordFor(targetA).pinOrder, 1, "committed Pin reconciles into retained view");

  // Delayed stale ready context from rev 0 must NOT prematurely clear degraded when degraded was at rev 1.
  assert.equal(sync.applyOrganizationContext(makeContext({ revision: 0, status: "ready", readOnly: false })).stale, true);
  assert.equal(sync.readOnly, true);

  // Recover to ready -> MUST force an authoritative full GET (no sinceRevision query param)!
  const getsBeforeRecovery = getUrls.length;
  sync.applyOrganizationContext(makeContext({ revision: 1, status: "ready", readOnly: false, errorCode: null }));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(sync.readOnly, false);
  assert.equal(getUrls.length, getsBeforeRecovery + 1, "recovery must force an authoritative refresh");
  assert.equal(getUrls[getUrls.length - 1], ORGANIZATION_ENDPOINT, "recovery refresh must be a full snapshot read");
  assert.equal(sync.recordFor(targetA).pinOrder, 1);

  // New action after recovery works cleanly and chains from reconciled revision 1!
  const settlePromise = sync.settle(targetA);
  assert.equal(putBodies.length, 2);
  assert.equal(putBodies[1].actions[0].action, "settle");
  assert.equal(putBodies[1].actions[0].expectedRevision, 1);
  putDeferreds[1].resolve({
    ok: true,
    data: {
      ...makeContext({ revision: 3 }),
      committed: true,
      partial: false,
      results: [{ ok: true, index: 0, record: savedRecord("a", { place: "settled", pinOrder: null, revision: 2 }) }],
    },
  });
  const settleRes = await settlePromise;
  assert.equal(settleRes.ok, true);
  assert.equal(sync.recordFor(targetA).place, "settled");
  assert.equal(sync.recordFor(targetA).revision, 2);
});

test("Sol R1 #3: every degradation path (snapshot degraded, uncertain-ack degraded, read 503, mid-batch chunking) settles all promises without hang or blind replay", async () => {
  // Path A: Uncertain-ack timeout -> reconciliation GET returns status:"degraded" -> settles Pin + queued Unpin, recovers via full GET.
  {
    const putDeferreds = [];
    const getUrls = [];
    let degradedOnServer = false;
    let serverRev = 1;
    let serverRecords = [];

    const sync = createSessionOrganizationSync({
      api: async (url, options = {}) => {
        if ((options.method || "GET") === "GET") {
          getUrls.push(url);
          if (degradedOnServer) {
            return {
              ok: true,
              data: {
                ...makeContext({ revision: serverRev, status: "degraded", readOnly: true, errorCode: "IO_ERR" }),
                unchanged: false,
                records: [],
                excludedSavedIdentities: [],
              },
            };
          }
          return {
            ok: true,
            data: {
              ...makeContext({ revision: serverRev }),
              unchanged: false,
              records: structuredClone(serverRecords),
              excludedSavedIdentities: [],
            },
          };
        }
        const d = makeDeferred();
        putDeferreds.push({ d, body: structuredClone(options.body) });
        return d.promise;
      },
    });

    sync.applyOrganizationContext(makeContext({ revision: 1 }), { fetch: false });
    await sync.refresh();

    const targetA = savedTarget("a");
    const p1 = sync.pin(targetA);
    const p2 = sync.unpin(targetA);
    degradedOnServer = true;
    // Pin times out while server is now degraded.
    putDeferreds[0].d.reject(Object.assign(new Error("Timed out"), { isTimeout: true, code: "API_TIMEOUT" }));
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1.ok, false);
    assert.equal(r1.code, "STORE_READ_ONLY");
    assert.equal(r2.ok, false);
    assert.equal(r2.code, "STORE_READ_ONLY");
    assert.equal(sync.readOnly, true);
    assert.equal(sync.getStatus().pendingCount, 0);
    assert.equal(putDeferreds.length, 1, "no blind replay on uncertain-ack degradation");

    // Server recovers (and suppose Pin actually never committed).
    degradedOnServer = false;
    sync.applyOrganizationContext(makeContext({ revision: 1, status: "ready", readOnly: false }));
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(getUrls[getUrls.length - 1], ORGANIZATION_ENDPOINT);

    // New action works immediately!
    const p3 = sync.pin(targetA);
    assert.equal(putDeferreds.length, 2);
    putDeferreds[1].d.resolve({
      ok: true,
      data: {
        ...makeContext({ revision: 2 }),
        committed: true,
        partial: false,
        results: [{ ok: true, index: 0, record: savedRecord("a", { pinOrder: 1, revision: 1 }) }],
      },
    });
    assert.equal((await p3).ok, true);
  }

  // Path B: Read 503 STORE_READ_ONLY while queued actions exist settles all promises; hung in-flight PUT never blocks.
  {
    const putDeferreds = [];
    let failGet503 = false;
    const sync = createSessionOrganizationSync({
      api: async (url, options = {}) => {
        if ((options.method || "GET") === "GET") {
          if (failGet503) {
            throw makeApiError(503, { ok: false, code: "STORE_READ_ONLY", data: { degradedErrorCode: "LOCK_CORRUPT" } });
          }
          return {
            ok: true,
            data: { ...makeContext({ revision: 1 }), unchanged: false, records: [], excludedSavedIdentities: [] },
          };
        }
        const d = makeDeferred();
        putDeferreds.push(d);
        return d.promise;
      },
    });
    sync.applyOrganizationContext(makeContext({ revision: 1 }), { fetch: false });
    await sync.refresh();

    const t = savedTarget("hung");
    // In-flight PUT #1 will NEVER resolve (simulates wedged socket).
    const p1 = sync.pin(t);
    const p2 = sync.settle(t);
    failGet503 = true;
    const readRes = await sync.refresh({ full: true });
    assert.equal(readRes.degraded, true);
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1.code, "STORE_READ_ONLY");
    assert.equal(r2.code, "STORE_READ_ONLY");
    assert.equal(sync.getStatus().pendingCount, 0);
  }

  // Path C: Multi-chunk applyBatch (>100 actions) enters degraded during chunk 1 -> all 125 promises settle, chunk 2 never sent!
  {
    let putCalls = 0;
    const sync = createSessionOrganizationSync({
      api: async (url, options = {}) => {
        if ((options.method || "GET") === "GET") {
          return {
            ok: true,
            data: { ...makeContext({ revision: 1 }), unchanged: false, records: [], excludedSavedIdentities: [] },
          };
        }
        putCalls += 1;
        throw makeApiError(503, { ok: false, code: "STORE_READ_ONLY", data: { degradedErrorCode: "DISK_FULL" } });
      },
    });
    sync.applyOrganizationContext(makeContext({ revision: 1 }), { fetch: false });
    await sync.refresh();

    const actions = Array.from({ length: 125 }, (_, i) => ({ action: "pin", target: savedTarget(`deg-${i}`) }));
    const batchRes = await sync.applyBatch(actions);
    assert.equal(batchRes.ok, false);
    assert.equal(batchRes.results.length, 125);
    assert.equal(batchRes.results.every(r => r.code === "STORE_READ_ONLY" && r.cancelled === true), true);
    assert.equal(putCalls, 1, "chunk 2 must never be dispatched after degradation");
    assert.equal(sync.getStatus().pendingCount, 0);
  }
});

// ---------------------------------------------------------------------------
// Sol R2 & Parent R2 Regressions: recovery write gate & same-revision visibility
// ---------------------------------------------------------------------------

test("Sol R2 #1: same-context degraded → ready gates all writes and public readOnly until current authoritative full snapshot resolves", async (t) => {
  const clock = fakeTimers();
  const putDeferreds = [];
  const putBodies = [];
  const getDeferreds = [];
  const getUrls = [];
  const targetA = savedTarget("a");
  const targetConflict = savedTarget("c");

  const storage = memoryStorage({
    [SESSION_ORGANIZATION_STORAGE_KEY]: JSON.stringify({
      v: 1,
      pinSerial: 2,
      entries: [{ sessionId: "mig-1", path: "/sessions/mig-1.jsonl", place: "top", pin: 2 }],
    }),
  });

  const sync = createSessionOrganizationSync({
    storage,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    now: clock.now,
    api: async (url, options = {}) => {
      if ((options.method || "GET") === "GET") {
        getUrls.push(url);
        const d = makeDeferred();
        getDeferreds.push(d);
        return d.promise;
      }
      putBodies.push(structuredClone(options.body));
      const d = makeDeferred();
      putDeferreds.push(d);
      return d.promise;
    },
  });
  t.after(() => sync.dispose());

  // Ordinary initial startup (not degraded) keeps readOnly false even while initial GET is held.
  sync.applyOrganizationContext(makeContext({ revision: 0, status: "ready", readOnly: false }));
  assert.equal(getDeferreds.length, 1);
  assert.equal(sync.readOnly, false, "ordinary initial startup must not be marked read-only");
  assert.equal(sync.context.readOnly, false);
  assert.equal(sync.getStatus().readOnly, false);
  const initRead = sync.refresh();
  getDeferreds[0].resolve({
    ok: true,
    data: { ...makeContext({ revision: 0 }), unchanged: false, records: [], excludedSavedIdentities: [] },
  });
  await initRead;
  assert.equal(sync.hasFullSnapshot, true);

  // Capture a retryable conflict callback before degradation so we can verify retry() is also gated during recovery.
  const conflictAttempt = sync.pin(targetConflict);
  assert.equal(putBodies.length, 1);
  putDeferreds[0].reject(makeApiError(409, {
    ok: false,
    code: "REVISION_CONFLICT",
    data: {
      ...makeContext({ revision: 0 }),
      committed: false,
      results: [{
        ok: false,
        index: 0,
        code: "REVISION_CONFLICT",
        currentRevision: 1,
        currentState: savedRecord("c", { place: "top", revision: 1 }),
      }],
    },
  }));
  const conflictRes = await conflictAttempt;
  assert.equal(conflictRes.ok, false);
  assert.equal(conflictRes.retryable, true);
  const capturedRetry = conflictRes.retry;

  // Exact Sol R2 sequence: delay Pin, queue Unpin, degrade (server commits Pin at rev 1 before degrading).
  const pinPromise = sync.pin(targetA);
  const unpinPromise = sync.unpin(targetA);
  assert.equal(putBodies.length, 2);
  assert.equal(putBodies[1].actions[0].action, "pin");
  assert.equal(putBodies[1].actions[0].expectedRevision, 0);

  sync.applyOrganizationContext(makeContext({ revision: 0, status: "degraded", readOnly: true, errorCode: "IO_ERR" }));
  const [pinRes, unpinRes] = await Promise.all([pinPromise, unpinPromise]);
  assert.equal(pinRes.ok, false);
  assert.equal(pinRes.cancelled, true);
  assert.equal(pinRes.uncertain, true);
  assert.equal(pinRes.code, "STORE_READ_ONLY");
  assert.equal(unpinRes.ok, false);
  assert.equal(unpinRes.cancelled, true);
  assert.equal(unpinRes.code, "STORE_READ_ONLY");
  assert.equal(sync.readOnly, true);

  // Advertise same-context ready while recovery GET #1 is held!
  const getsBeforeReady = getDeferreds.length;
  sync.applyOrganizationContext(makeContext({ revision: 1, status: "ready", readOnly: false, errorCode: null }));
  assert.equal(getDeferreds.length, getsBeforeReady + 1, "degraded → ready must start forced full recovery GET");
  assert.equal(getUrls[getUrls.length - 1], ORGANIZATION_ENDPOINT);

  // While recovery GET is held: public read-only status stays true and ALL write paths are gated with ZERO new PUTs.
  assert.equal(sync.readOnly, true, "sync.readOnly must remain true while recovery GET is pending");
  assert.equal(sync.context.readOnly, true, "sync.context.readOnly must remain true while recovery GET is pending");
  assert.equal(sync.getStatus().readOnly, true, "getStatus().readOnly must remain true while recovery GET is pending");
  assert.equal(sync.getStatus().context.readOnly, true, "getStatus().context.readOnly must remain true while recovery GET is pending");

  const blockedUnpin = await sync.unpin(targetA);
  assert.equal(blockedUnpin.ok, false);
  assert.equal(blockedUnpin.code, "STORE_READ_ONLY");

  const blockedBatch = await sync.applyBatch([{ action: "unpin", target: targetA }]);
  assert.equal(blockedBatch.ok, false);
  assert.equal(blockedBatch.code, "STORE_READ_ONLY");

  const blockedRetry = await capturedRetry();
  assert.equal(blockedRetry.ok, false);
  assert.equal(blockedRetry.code, "STORE_READ_ONLY");

  const blockedImport = await sync.maybeRunLegacyImport({
    savedSessions: [{ id: "mig-1", path: "/sessions/mig-1.jsonl" }],
    tabs: [],
  });
  assert.equal(blockedImport.ran, false);
  assert.equal(blockedImport.batches, 0);

  assert.equal(
    sync.applyServerRecord(savedRecord("a", { pinOrder: 9, revision: 2 }), { revision: 2 }),
    false,
    "applyServerRecord must stay blocked while authoritative recovery is pending",
  );
  assert.equal(putBodies.length, 2, "no PUT may be dispatched while authoritative recovery is pending");

  // Reconnect / foreground reads remain eligible while recovery is pending (coalescing onto in-flight full GET).
  const coalescedReconnect = sync.handleStreamOpen();
  assert.equal(getDeferreds.length, getsBeforeReady + 1, "reconnect coalesces onto held recovery full GET");

  // Failed recovery GET #1 -> writes stay gated, reconnect remains eligible to retry!
  getDeferreds[getsBeforeReady].reject(new Error("recovery network error"));
  const failedReadRes = await coalescedReconnect;
  assert.equal(failedReadRes.ok, false);
  assert.equal(sync.readOnly, true, "failed recovery GET must keep readOnly true");
  assert.equal(sync.context.readOnly, true);
  assert.equal((await sync.unpin(targetA)).code, "STORE_READ_ONLY");
  assert.equal(putBodies.length, 2, "no PUT after failed recovery GET");

  // Stale recovery GET #2 (revision 0 behind observed revision 1) -> writes stay gated and triggers full catchup GET #3!
  const staleReconnect = sync.handleStreamOpen();
  assert.equal(getDeferreds.length, getsBeforeReady + 2);
  assert.equal(getUrls[getUrls.length - 1], ORGANIZATION_ENDPOINT);
  getDeferreds[getsBeforeReady + 1].resolve({
    ok: true,
    data: { ...makeContext({ revision: 0 }), unchanged: false, records: [], excludedSavedIdentities: [] },
  });
  await staleReconnect;
  await Promise.resolve();
  assert.equal(sync.readOnly, true, "behind-revision recovery GET must keep readOnly true");
  assert.equal(sync.context.readOnly, true);
  assert.equal((await sync.unpin(targetA)).code, "STORE_READ_ONLY");
  assert.equal(putBodies.length, 2, "no PUT after behind-revision recovery GET");
  assert.equal(getDeferreds.length, getsBeforeReady + 3, "behind-revision recovery chains a full catchup GET");
  assert.equal(getUrls[getUrls.length - 1], ORGANIZATION_ENDPOINT);

  // Non-authoritative unchanged reply to recovery GET #3 -> still stays gated!
  const unchangedRead = sync.refresh({ full: true });
  getDeferreds[getsBeforeReady + 2].resolve({
    ok: true,
    data: { ...makeContext({ revision: 1 }), unchanged: true },
  });
  await unchangedRead;
  assert.equal(sync.readOnly, true, "unchanged reply must never clear authoritative recovery");
  assert.equal((await sync.unpin(targetA)).code, "STORE_READ_ONLY");
  assert.equal(putBodies.length, 2);

  // Final authoritative current full snapshot (revision 1 with committed Pin A at record revision 1) -> reopens writes!
  const finalRecovery = sync.handleForeground();
  assert.equal(getDeferreds.length, getsBeforeReady + 4);
  assert.equal(getUrls[getUrls.length - 1], ORGANIZATION_ENDPOINT);
  getDeferreds[getsBeforeReady + 3].resolve({
    ok: true,
    data: {
      ...makeContext({ revision: 1 }),
      unchanged: false,
      records: [savedRecord("a", { pinOrder: 1, revision: 1 })],
      excludedSavedIdentities: [],
    },
  });
  const finalRecoveryRes = await finalRecovery;
  assert.equal(finalRecoveryRes.ok, true);
  assert.equal(sync.readOnly, false, "writes reopen after current authoritative full snapshot");
  assert.equal(sync.context.readOnly, false);
  assert.equal(sync.getStatus().readOnly, false);
  assert.equal(sync.getStatus().context.readOnly, false);
  assert.equal(sync.recordFor(targetA).pinOrder, 1);
  assert.equal(sync.recordFor(targetA).revision, 1);
  assert.equal(putBodies.length, 2, "cancelled Unpin must never be blindly replayed on recovery");

  // Fresh subsequent Unpin chains cleanly from committed record revision 1 (never expectedRevision 0)!
  const freshUnpin = sync.unpin(targetA);
  assert.equal(putBodies.length, 3);
  assert.equal(putBodies[2].actions[0].action, "unpin");
  assert.equal(putBodies[2].actions[0].expectedRevision, 1, "fresh edit after recovery must chain from committed revision 1");
  putDeferreds[2].resolve({
    ok: true,
    data: {
      ...makeContext({ revision: 2 }),
      committed: true,
      partial: false,
      results: [{ ok: true, index: 0, record: savedRecord("a", { pinOrder: null, revision: 2 }) }],
    },
  });
  const freshUnpinRes = await freshUnpin;
  assert.equal(freshUnpinRes.ok, true);
  assert.equal(sync.recordFor(targetA).pinOrder, null);
  assert.equal(sync.recordFor(targetA).revision, 2);

  // Also verify stale snapshot (< loadedRevision) during recovery keeps writes gated until current full snapshot resolves.
  sync.applyOrganizationContext(makeContext({ revision: 2, status: "degraded", readOnly: true, errorCode: "LOCK_ERR" }));
  assert.equal(sync.readOnly, true);
  sync.applyOrganizationContext(makeContext({ revision: 2, status: "ready", readOnly: false, errorCode: null }));
  const staleRevIdx = getDeferreds.length - 1;
  const staleRevRead = sync.refresh({ full: true });
  getDeferreds[staleRevIdx].resolve({
    ok: true,
    data: { ...makeContext({ revision: 1 }), unchanged: false, records: [], excludedSavedIdentities: [] },
  });
  await staleRevRead;
  assert.equal(sync.readOnly, true, "snapshot older than loadedRevision must keep readOnly true");
  assert.equal((await sync.pin(targetA)).code, "STORE_READ_ONLY");
  assert.equal(putBodies.length, 3);

  const recoverFinal = sync.refresh({ full: true });
  getDeferreds[getDeferreds.length - 1].resolve({
    ok: true,
    data: {
      ...makeContext({ revision: 2 }),
      unchanged: false,
      records: [savedRecord("a", { pinOrder: null, revision: 2 })],
      excludedSavedIdentities: [],
    },
  });
  await recoverFinal;
  assert.equal(sync.readOnly, false);
});

test("Parent R2 #2: same-revision full snapshots restore a temporarily filtered saved identity while keeping stale acks, older snapshots, and explicit retirement blocked", async () => {
  const ctx = makeContext({ revision: 4, status: "ready", readOnly: false });
  const targetA = savedTarget("a", "/sessions/a.jsonl");
  const recA = savedRecord("a", { place: "top", pinOrder: 1, revision: 1 }, "/sessions/a.jsonl");
  const targetB = savedTarget("b", "/sessions/b.jsonl");
  const recB = savedRecord("b", { place: "top", pinOrder: 2, revision: 1 }, "/sessions/b.jsonl");
  const targetC = savedTarget("c", "/sessions/c.jsonl");
  const recC = savedRecord("c", { place: "top", pinOrder: 3, revision: 1 }, "/sessions/c.jsonl");
  const targetD = savedTarget("d", "/sessions/d.jsonl");
  const recD = savedRecord("d", { place: "top", pinOrder: 4, revision: 1 }, "/sessions/d.jsonl");

  const getQueue = [];
  const putDeferreds = [];

  const ctrl = createSessionOrganizationSync({
    api: async (url, options = {}) => {
      if ((options.method || "GET") === "GET") {
        assert.ok(getQueue.length > 0, `unexpected GET ${url}`);
        return getQueue.shift();
      }
      const d = makeDeferred();
      putDeferreds.push(d);
      return d.promise;
    },
  });

  ctrl.applyOrganizationContext(ctx, { fetch: false });

  // Exact parent R2 sequence: three sequential awaited full snapshots at identical revision 4:
  // [pinned saved A], [], [pinned saved A] (folder temporarily unavailable then comes back without org edits).
  getQueue.push(
    { ok: true, data: { ...ctx, unchanged: false, records: [recA], excludedSavedIdentities: [] } },
    { ok: true, data: { ...ctx, unchanged: false, records: [], excludedSavedIdentities: [] } },
    { ok: true, data: { ...ctx, unchanged: false, records: [recA], excludedSavedIdentities: [] } },
  );

  await ctrl.refresh({ full: true });
  assert.equal(ctrl.recordFor(targetA)?.pinOrder, 1);

  await ctrl.refresh({ full: true });
  assert.equal(ctrl.recordFor(targetA), null);

  await ctrl.refresh({ full: true });
  assert.equal(ctrl.recordFor(targetA)?.pinOrder, 1, "latest authoritative full snapshot at same revision must restore temporarily filtered saved identity");
  assert.equal(ctrl.recordFor(targetA)?.place, "top");

  // Hide A again at rev 4 and verify stale acks, older snapshots, and explicit tombstones cannot resurrect absent identities.
  const pinBPromise = ctrl.pin(targetB);
  assert.equal(putDeferreds.length, 1);

  getQueue.push({ ok: true, data: { ...ctx, unchanged: false, records: [recC, recD], excludedSavedIdentities: [] } });
  await ctrl.refresh({ full: true });
  assert.equal(ctrl.recordFor(targetA), null);
  assert.equal(ctrl.recordFor(targetB), null);
  assert.equal(ctrl.recordFor(targetC)?.pinOrder, 3);
  assert.equal(ctrl.recordFor(targetD)?.pinOrder, 4);

  // 1) Older snapshot (revision 3) containing A must NOT resurrect A.
  getQueue.push({ ok: true, data: { ...makeContext({ revision: 3 }), unchanged: false, records: [recA], excludedSavedIdentities: [] } });
  const olderSnapRes = await ctrl.refresh({ full: true });
  assert.equal(olderSnapRes.stale, true);
  assert.equal(ctrl.recordFor(targetA), null, "older snapshot must not resurrect hidden saved identity");

  // 2) Stale single-record updates at rev 3 or rev 4 must NOT resurrect A.
  assert.equal(ctrl.applyServerRecord(recA, { revision: 3 }), false);
  assert.equal(ctrl.applyServerRecord(recA, { revision: 4 }), false);
  assert.equal(ctrl.recordFor(targetA), null, "non-snapshot single record at same/older revision must not resurrect A");

  // 3) Delayed PUT ack at rev 4 for B (after rev 4 snapshot omitted B) must NOT resurrect B.
  putDeferreds[0].resolve({
    ok: true,
    data: {
      ...ctx,
      committed: true,
      partial: false,
      results: [{ ok: true, index: 0, record: recB }],
    },
  });
  await pinBPromise;
  assert.equal(ctrl.recordFor(targetB), null, "stale PUT ack at same revision must not resurrect omitted identity");

  // 4) Explicit deletion on A and explicit supersession on D must NEVER be resurrected by rev 4 snapshot.
  ctrl.noteDeletedTarget(targetA);
  ctrl.noteSupersededTarget(targetD);

  getQueue.push({
    ok: true,
    data: { ...ctx, unchanged: false, records: [recA, recC, recD], excludedSavedIdentities: [] },
  });
  await ctrl.refresh({ full: true });
  assert.equal(ctrl.recordFor(targetA), null, "explicitly deleted identity must never be resurrected by full snapshot");
  assert.equal(ctrl.recordFor(targetC)?.pinOrder, 3);
  assert.equal(ctrl.recordFor(targetD), null, "explicitly superseded identity must never be resurrected by full snapshot");

  // 5) Explicit null tombstone at rev 5 on C must NOT be resurrected by a same-revision rev 5 snapshot,
  // and deleted A / superseded D stay retired even at newer global revision 5.
  assert.equal(ctrl.applyServerRecord(null, { target: targetC, revision: 5 }), true);
  assert.equal(ctrl.recordFor(targetC), null);

  getQueue.push({
    ok: true,
    data: { ...makeContext({ revision: 5 }), unchanged: false, records: [recA, recC, recD], excludedSavedIdentities: [] },
  });
  await ctrl.refresh({ full: true });
  assert.equal(ctrl.recordFor(targetA), null, "deleted identity stays retired at newer revision");
  assert.equal(ctrl.recordFor(targetC), null, "explicitly tombstoned identity must not be resurrected at same revision");
  assert.equal(ctrl.recordFor(targetD), null, "superseded identity stays retired at newer revision");
});
