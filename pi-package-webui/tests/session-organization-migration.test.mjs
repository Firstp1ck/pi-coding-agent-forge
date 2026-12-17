import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createSidebarOrganizationStore } from "../lib/server/sidebar-organization-store.mjs";
import { SESSION_ORGANIZATION_STORAGE_KEY } from "../public/session-organization.mjs";
import { SESSION_SHELF_STORAGE_KEY } from "../public/session-shelf-state.mjs";
import {
  ORGANIZATION_ENDPOINT,
  SESSION_ORGANIZATION_IMPORT_PROGRESS_KEY,
  createSessionOrganizationSync,
} from "../public/session-organization-sync.mjs";

const SCRATCH_BASE = "/mnt/SSD_NVME_4TB/Development/Build/tmp";

async function makeTempDir(prefix) {
  await fs.mkdir(SCRATCH_BASE, { recursive: true }).catch(() => {});
  const base = await fs.access(SCRATCH_BASE).then(() => SCRATCH_BASE).catch(() => os.tmpdir());
  return fs.mkdtemp(path.join(base, prefix));
}

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    writes: new Map(),
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem(key, value) {
      this.writes.set(key, (this.writes.get(key) || 0) + 1);
      map.set(key, String(value));
    },
    raw: key => (map.has(key) ? map.get(key) : null),
  };
}

/**
 * Connects a real `createSidebarOrganizationStore` to the browser sync
 * controller via the exact HTTP wire contract (`GET`/`PUT /api/session-organization`).
 */
function createStoreBackedApi(store, {
  verifyTarget = null,
  activityForTarget = null,
  onPut = null,
} = {}) {
  const requests = [];
  async function api(url, options = {}) {
    assert.equal(options.scoped, false, "organization endpoint must be called with scoped:false");
    const method = (options.method || "GET").toUpperCase();
    requests.push({ method, url, body: options.body ? structuredClone(options.body) : null });

    if (method === "GET") {
      const parsed = new URL(url, "http://localhost");
      assert.equal(parsed.pathname, ORGANIZATION_ENDPOINT);
      const sinceRaw = parsed.searchParams.get("sinceRevision");
      const snap = store.getSnapshot({
        sinceRevision: sinceRaw !== null ? Number(sinceRaw) : undefined,
        workspaceId: parsed.searchParams.get("workspaceId") || undefined,
        activationGeneration: parsed.searchParams.get("activationGeneration")
          ? Number(parsed.searchParams.get("activationGeneration"))
          : undefined,
      });
      return { ok: true, data: snap };
    }

    if (method === "PUT") {
      if (onPut) {
        const override = await onPut(options.body, requests.length);
        if (override !== undefined) return override;
      }
      const body = options.body;
      try {
        if (Array.isArray(body.items)) {
          const itemsWithActivity = body.items.map(item => ({
            ...item,
            ...(activityForTarget ? { activity: activityForTarget(item.target) } : {}),
          }));
          const res = await store.applyMigrationBatch({
            boot: body.boot,
            catalogId: body.catalogId,
            workspaceId: body.workspaceId,
            activationGeneration: body.activationGeneration,
            items: itemsWithActivity,
            requireInitialWorkspace: true,
            verifyTarget,
          });
          return { ok: true, data: res };
        }
        const actionsWithActivity = body.actions.map(action => ({
          ...action,
          ...(activityForTarget ? { activity: activityForTarget(action.target) } : {}),
        }));
        const res = await store.applyActions({
          boot: body.boot,
          catalogId: body.catalogId,
          workspaceId: body.workspaceId,
          activationGeneration: body.activationGeneration,
          actions: actionsWithActivity,
          verifyTarget,
        });
        if (!res.ok) {
          const err = new Error("Conflict");
          err.statusCode = res.statusCode || 409;
          err.data = { ok: false, error: "Conflict", code: "CONFLICT", data: res };
          throw err;
        }
        return { ok: true, data: res };
      } catch (error) {
        if (error.statusCode && error.data) throw error;
        const wrapped = new Error(error.message);
        wrapped.statusCode = error.statusCode || 400;
        wrapped.data = { ok: false, error: error.message, code: error.code || "ERROR", data: error };
        throw wrapped;
      }
    }
    throw new Error(`Unexpected method ${method}`);
  }

  return { api, requests };
}

async function openTestStore(tmpDir, overrides = {}) {
  const store = createSidebarOrganizationStore({
    agentDir: path.join(tmpDir, "agent"),
    sessionRoot: path.join(tmpDir, "sessions"),
    bootIdentity: "boot-1",
    ...overrides,
  });
  await store.open();
  return store;
}

function contextFromStore(store) {
  const snap = store.getSnapshot();
  return {
    boot: snap.boot,
    catalogId: snap.catalogId,
    workspaceId: snap.workspaceId,
    initialWorkspaceId: snap.initialWorkspaceId,
    activationGeneration: snap.activationGeneration,
    revision: snap.revision,
    status: snap.status,
    readOnly: snap.readOnly,
    errorCode: snap.errorCode,
    sourceNamedWorkspaceId: snap.sourceNamedWorkspaceId,
    sourceNamedRevisionId: snap.sourceNamedRevisionId,
  };
}

test("both import orders honor first missing field wins and treat absent v1 pin as unknown", async (t) => {
  const tmpDir = await makeTempDir("org-mig-orders-");
  t.after(() => fs.rm(tmpDir, { recursive: true, force: true }));

  for (const order of ["A-then-B", "B-then-A"]) {
    const dir = path.join(tmpDir, order);
    const store = await openTestStore(dir);
    const saved = [
      { id: "s1", path: path.join(dir, "sessions", "s1.jsonl") },
      { id: "s2", path: path.join(dir, "sessions", "s2.jsonl") },
    ];

    // Browser A has place:"top" on s1 (pin absent = unknown!), place:"top" on s2.
    const rawA = JSON.stringify({
      v: 1,
      pinSerial: 0,
      entries: [
        { sessionId: "s1", path: saved[0].path, place: "top" },
        { sessionId: "s2", path: saved[1].path, place: "top" },
      ],
    });
    // Browser B has pin:4 on s1 (place absent!), place:"settled" on s2.
    const rawB = JSON.stringify({
      v: 1,
      pinSerial: 4,
      entries: [
        { sessionId: "s1", path: saved[0].path, pin: 4 },
        { sessionId: "s2", path: saved[1].path, place: "settled" },
      ],
    });

    const storageA = memoryStorage({ [SESSION_ORGANIZATION_STORAGE_KEY]: rawA });
    const storageB = memoryStorage({ [SESSION_ORGANIZATION_STORAGE_KEY]: rawB });
    const { api: apiA } = createStoreBackedApi(store);
    const { api: apiB } = createStoreBackedApi(store);
    const syncA = createSessionOrganizationSync({ api: apiA, storage: storageA });
    const syncB = createSessionOrganizationSync({ api: apiB, storage: storageB });

    const first = order === "A-then-B" ? syncA : syncB;
    const second = order === "A-then-B" ? syncB : syncA;

    first.applyOrganizationContext(contextFromStore(store), { fetch: false });
    await first.refresh();
    await first.maybeRunLegacyImport({ savedSessions: saved, tabs: [] });

    second.applyOrganizationContext(contextFromStore(store), { fetch: false });
    await second.refresh();
    await second.maybeRunLegacyImport({ savedSessions: saved, tabs: [] });

    const snap = store.getSnapshot();
    const rec1 = snap.records.find(r => r.sessionId === "s1");
    const rec2 = snap.records.find(r => r.sessionId === "s2");
    // In BOTH orders, s1 merges Browser A's place:"top" + Browser B's pinOrder!
    assert.equal(rec1.place, "top", `${order}: s1 keeps place:"top"`);
    assert.equal(rec1.pinOrder, 1, `${order}: absent pin in A does not block B's pin`);
    // For s2, first browser to write wins `place`.
    assert.equal(rec2.place, order === "A-then-B" ? "top" : "settled");
    // Original v1 keys remain completely unmodified!
    assert.equal(storageA.raw(SESSION_ORGANIZATION_STORAGE_KEY), rawA);
    assert.equal(storageB.raw(SESSION_ORGANIZATION_STORAGE_KEY), rawB);
  }
});

test("more than 100 legacy pins import oldest-first across sequential batches and display newest-first", async (t) => {
  const tmpDir = await makeTempDir("org-mig-135-");
  t.after(() => fs.rm(tmpDir, { recursive: true, force: true }));

  const store = await openTestStore(tmpDir);
  const count = 135;
  const saved = Array.from({ length: count }, (_, i) => ({
    id: `s-${i + 1}`,
    path: path.join(tmpDir, "sessions", `s-${i + 1}.jsonl`),
  }));
  // Shuffle v1 entries so input order is NOT sorted; pin numbers 1..135 define chronological order.
  const entries = saved.map((session, i) => ({
    sessionId: session.id,
    path: session.path,
    place: "top",
    pin: count - i, // reverse order in storage: pin 135 first, pin 1 last
  }));
  const rawOrg = JSON.stringify({ v: 1, pinSerial: count, entries });
  const storage = memoryStorage({ [SESSION_ORGANIZATION_STORAGE_KEY]: rawOrg });

  let inFlightPuts = 0;
  let maxConcurrentPuts = 0;
  const batchSizes = [];
  const { api } = createStoreBackedApi(store, {
    onPut: async (body) => {
      inFlightPuts += 1;
      maxConcurrentPuts = Math.max(maxConcurrentPuts, inFlightPuts);
      batchSizes.push(body.items.length);
      await Promise.resolve();
      inFlightPuts -= 1;
      return undefined;
    },
  });

  const sync = createSessionOrganizationSync({ api, storage });
  sync.applyOrganizationContext(contextFromStore(store), { fetch: false });
  await sync.refresh();
  const result = await sync.maybeRunLegacyImport({ savedSessions: saved, tabs: [] });

  assert.equal(result.ran, true);
  assert.equal(result.imported, count);
  assert.equal(result.batches, 2);
  assert.deepEqual(batchSizes, [100, 35]);
  assert.equal(maxConcurrentPuts, 1, "must wait for batch 1 acknowledgment before sending batch 2");

  // Projecting after import displays newest pin (v1 pin 135 = s-1) FIRST and oldest (v1 pin 1 = s-135) LAST!
  await sync.refresh({ full: true });
  const view = sync.project(saved.map(s => ({ key: `saved:${s.id}`, kind: "saved", session: s })));
  assert.equal(view.pinned.length, count);
  assert.equal(view.pinned[0].row.session.id, "s-1");
  assert.equal(view.pinned[count - 1].row.session.id, `s-${count}`);
  assert.equal(storage.raw(SESSION_ORGANIZATION_STORAGE_KEY), rawOrg, "v1 org untouched");
});

test("pin-only v1 record merges underlying legacy shelf settlement mark and respects newer live work", async (t) => {
  const tmpDir = await makeTempDir("org-mig-shelf-");
  t.after(() => fs.rm(tmpDir, { recursive: true, force: true }));

  const store = await openTestStore(tmpDir);
  const pathIdle = path.join(tmpDir, "sessions", "idle.jsonl");
  const pathWoken = path.join(tmpDir, "sessions", "woken.jsonl");

  const rawOrg = JSON.stringify({
    v: 1,
    pinSerial: 5,
    entries: [
      // Pin-only entries (no `place` field!)
      { sessionId: "s-idle", path: pathIdle, pin: 3 },
      { sessionId: "s-woken", path: pathWoken, pin: 5 },
    ],
  });
  const rawShelf = JSON.stringify({
    v: 1,
    initialBoot: "boot-1",
    settled: [
      { id: "tab-idle", identity: JSON.stringify(["2026-12-17T09:00:00Z", pathIdle]), completionSerial: 2 },
      { id: "tab-woken", identity: JSON.stringify(["2026-12-17T09:01:00Z", pathWoken]), completionSerial: 2 },
    ],
    expanded: { inbox: false, working: true, settled: false },
  });
  const storage = memoryStorage({
    [SESSION_ORGANIZATION_STORAGE_KEY]: rawOrg,
    [SESSION_SHELF_STORAGE_KEY]: rawShelf,
  });

  const tabs = [
    {
      id: "tab-idle",
      createdAt: "2026-12-17T09:00:00Z",
      sessionId: "s-idle",
      sessionFile: pathIdle,
      organizationTarget: { kind: "saved", sessionId: "s-idle", path: pathIdle },
    },
    {
      id: "tab-woken",
      createdAt: "2026-12-17T09:01:00Z",
      sessionId: "s-woken",
      sessionFile: pathWoken,
      organizationTarget: { kind: "saved", sessionId: "s-woken", path: pathWoken },
    },
  ];

  const { api } = createStoreBackedApi(store, {
    activityForTarget: (target) => (target.sessionId === "s-woken"
      ? { working: false, pendingInput: false, completionSerial: 5 }
      : { working: false, pendingInput: false, completionSerial: 2 }),
  });

  const sync = createSessionOrganizationSync({ api, storage });
  sync.applyOrganizationContext(contextFromStore(store), { fetch: false });
  await sync.refresh();
  const res = await sync.maybeRunLegacyImport({ savedSessions: [], tabs });
  assert.equal(res.imported, 2);

  const recIdle = sync.recordFor({ kind: "saved", sessionId: "s-idle", path: pathIdle });
  const recWoken = sync.recordFor({ kind: "saved", sessionId: "s-woken", path: pathWoken });
  assert.equal(recIdle.place, "settled", "pin-only entry inherits underlying legacy shelf settlement");
  assert.ok(recIdle.pinOrder > 0);
  assert.equal(recWoken.place, "top", "newer completion wakes stale legacy shelf settlement mark");
  assert.ok(recWoken.pinOrder > recIdle.pinOrder);

  // Unpinning the idle row reveals its underlying Settled placement!
  await sync.unpin({ kind: "saved", sessionId: "s-idle", path: pathIdle });
  const view = sync.project([{ key: "tab:idle", kind: "live", state: "idle", serial: 2, tab: tabs[0] }]);
  assert.deepEqual(view.settled.map(i => i.row.key), ["tab:idle"]);
  assert.equal(storage.raw(SESSION_ORGANIZATION_STORAGE_KEY), rawOrg);
  assert.equal(storage.raw(SESSION_SHELF_STORAGE_KEY), rawShelf);
});

test("immediate upgrade after SIGINT preserves durable top despite old tabId/boot while skipping stale/recycled/path-only/draft entries", async (t) => {
  const tmpDir = await makeTempDir("org-mig-sigint-");
  t.after(() => fs.rm(tmpDir, { recursive: true, force: true }));

  const store = await openTestStore(tmpDir, { bootIdentity: "boot-after-sigint" });
  const durablePath = path.join(tmpDir, "sessions", "durable.jsonl");
  const replacedPath = path.join(tmpDir, "sessions", "replaced.jsonl");
  const pathOnlyFile = path.join(tmpDir, "sessions", "path-only.jsonl");

  const rawOrg = JSON.stringify({
    v: 1,
    pinSerial: 9,
    entries: [
      // Durable top from prior boot before SIGINT (still carries old tabId/boot).
      { sessionId: "s-durable", path: durablePath, tabId: "t1@2026-12-17T08:00:00Z", boot: "boot-before-sigint", place: "top", pin: 4 },
      // Same path, different ID on disk -> must NOT match!
      { sessionId: "s-old-gone", path: replacedPath, place: "top", pin: 5 },
      // Path-only (missing sessionId) -> skipped.
      { path: pathOnlyFile, place: "top", pin: 6 },
      // SessionId-only without live binding -> skipped.
      { sessionId: "s-durable", place: "settled" },
      // Stale tab-only from prior boot -> skipped.
      { tabId: "t2@2026-12-17T08:00:00Z", boot: "boot-before-sigint", place: "settled" },
      // Recycled tab ID in current boot (different createdAt) -> skipped.
      { tabId: "t-live@2026-12-17T07:00:00Z", boot: "boot-after-sigint", place: "settled" },
      // Valid current-boot tab-only live binding -> verified!
      { tabId: "t-live@2026-12-17T10:00:00Z", boot: "boot-after-sigint", pin: 8 },
      // Local draft -> NEVER uploaded!
      { draftId: "draft-secret", pin: 9, title: "Private draft" },
    ],
  });
  const storage = memoryStorage({ [SESSION_ORGANIZATION_STORAGE_KEY]: rawOrg });
  const { api, requests } = createStoreBackedApi(store);

  const liveTransient = {
    kind: "transient",
    token: "live_tok1",
    boot: "boot-after-sigint",
    tabId: "t-live",
    createdAt: "2026-12-17T10:00:00Z",
    generation: 1,
  };
  const savedSessions = [
    { id: "s-durable", path: durablePath },
    { id: "s-new-replacement", path: replacedPath },
    { id: "s-path-only", path: pathOnlyFile },
  ];
  const tabs = [{
    id: "t-live",
    createdAt: "2026-12-17T10:00:00Z",
    organizationTarget: liveTransient,
  }];

  const sync = createSessionOrganizationSync({ api, storage });
  sync.applyOrganizationContext(contextFromStore(store), { fetch: false });
  await sync.refresh();
  const res = await sync.maybeRunLegacyImport({ savedSessions, tabs });

  assert.equal(res.imported, 2);
  assert.equal(res.draftCount, 1);
  assert.equal(res.deferred, 1, "unmatched (s-old-gone, replacedPath) stays deferred, never applied to s-new-replacement");

  const snap = store.getSnapshot();
  assert.equal(snap.records.length, 2);
  const durableRec = snap.records.find(r => r.sessionId === "s-durable");
  assert.equal(durableRec.place, "top", "durable top preserved after SIGINT");
  assert.ok(durableRec.pinOrder > 0);
  assert.equal(snap.records.find(r => r.sessionId === "s-new-replacement"), undefined);
  assert.equal(snap.records.find(r => r.sessionId === "s-path-only"), undefined);
  assert.ok(snap.records.find(r => r.token === "live_tok1").pinOrder > durableRec.pinOrder);

  // Confirm no draft data ever appeared in any HTTP request.
  assert.equal(JSON.stringify(requests).includes("draft-secret"), false);
  assert.equal(JSON.stringify(requests).includes("Private draft"), false);
});

test("pending hidden rows defer without retry loops and import once their folder becomes visible", async (t) => {
  const tmpDir = await makeTempDir("org-mig-hidden-");
  t.after(() => fs.rm(tmpDir, { recursive: true, force: true }));

  const store = await openTestStore(tmpDir);
  const hiddenPath = path.join(tmpDir, "sessions", "hidden.jsonl");
  const visiblePath = path.join(tmpDir, "sessions", "visible.jsonl");
  const rawOrg = JSON.stringify({
    v: 1,
    pinSerial: 2,
    entries: [
      { sessionId: "s-vis", path: visiblePath, place: "top", pin: 1 },
      { sessionId: "s-hid", path: hiddenPath, place: "top", pin: 2 },
    ],
  });
  const storage = memoryStorage({ [SESSION_ORGANIZATION_STORAGE_KEY]: rawOrg });

  let hideOnServer = true;
  const { api, requests } = createStoreBackedApi(store, {
    verifyTarget: (target) => (hideOnServer && target.sessionId === "s-hid"
      ? { ok: false, code: "TARGET_UNAVAILABLE" }
      : { ok: true }),
  });

  const sync = createSessionOrganizationSync({ api, storage });
  sync.applyOrganizationContext(contextFromStore(store), { fetch: false });
  await sync.refresh();

  // Pass 1: hidden row absent from catalog -> only s-vis imported; s-hid deferred, NOT marked complete.
  const pass1 = await sync.maybeRunLegacyImport({ savedSessions: [{ id: "s-vis", path: visiblePath }], tabs: [] });
  assert.equal(pass1.imported, 1);
  assert.equal(pass1.deferred, 1);
  const putsAfterPass1 = requests.filter(r => r.method === "PUT").length;
  assert.equal(putsAfterPass1, 1);

  // Re-running with unchanged catalog triggers ZERO PUTs (no retry loop).
  const pass1Repeat = await sync.maybeRunLegacyImport({ savedSessions: [{ id: "s-vis", path: visiblePath }], tabs: [] });
  assert.equal(pass1Repeat.batches, 0);
  assert.equal(requests.filter(r => r.method === "PUT").length, 1);

  // Pass 2: s-hid appears in catalog, but server verifyTarget still defers it -> NOT marked complete, no retry loop.
  const bothSaved = [{ id: "s-vis", path: visiblePath }, { id: "s-hid", path: hiddenPath }];
  const pass2 = await sync.maybeRunLegacyImport({ savedSessions: bothSaved, tabs: [] });
  assert.equal(pass2.imported, 0);
  assert.equal(pass2.deferred, 1);
  assert.equal(requests.filter(r => r.method === "PUT").length, 2);

  const pass2Repeat = await sync.maybeRunLegacyImport({ savedSessions: bothSaved, tabs: [] });
  assert.equal(pass2Repeat.batches, 0, "server-deferred row must not spin in a retry loop on unchanged catalog");

  // Pass 3: catalog updates (another session appears) and hidden folder is now readable on server -> imports!
  hideOnServer = false;
  const pass3 = await sync.maybeRunLegacyImport({
    savedSessions: [...bothSaved, { id: "s-other", path: path.join(tmpDir, "sessions", "other.jsonl") }],
    tabs: [],
  });
  assert.equal(pass3.imported, 1);
  assert.equal(sync.recordFor({ kind: "saved", sessionId: "s-hid", path: hiddenPath }).place, "top");
});

test("interrupted import advances progress only for acknowledged batches and resumes without reordering pins", async (t) => {
  const tmpDir = await makeTempDir("org-mig-interrupt-");
  t.after(() => fs.rm(tmpDir, { recursive: true, force: true }));

  const store = await openTestStore(tmpDir);
  const count = 120;
  const saved = Array.from({ length: count }, (_, i) => ({
    id: `s-${i + 1}`,
    path: path.join(tmpDir, "sessions", `s-${i + 1}.jsonl`),
  }));
  const rawOrg = JSON.stringify({
    v: 1,
    pinSerial: count,
    entries: saved.map((s, i) => ({ sessionId: s.id, path: s.path, pin: i + 1 })),
  });
  const storage = memoryStorage({ [SESSION_ORGANIZATION_STORAGE_KEY]: rawOrg });

  let putCount = 0;
  let dropBatch2 = true;
  const { api } = createStoreBackedApi(store, {
    onPut: async () => {
      putCount += 1;
      if (dropBatch2 && putCount === 2) {
        const err = new Error("Socket closed");
        err.backendOffline = true;
        throw err;
      }
      return undefined;
    },
  });

  const sync = createSessionOrganizationSync({ api, storage });
  sync.applyOrganizationContext(contextFromStore(store), { fetch: false });
  await sync.refresh();

  // First run: batch 1 (100) acknowledged, batch 2 (20) drops!
  const run1 = await sync.maybeRunLegacyImport({ savedSessions: saved, tabs: [] });
  assert.equal(run1.imported, 100);
  assert.ok(run1.error);
  const progressAfterRun1 = JSON.parse(storage.raw(SESSION_ORGANIZATION_IMPORT_PROGRESS_KEY));
  const completedCount1 = Object.keys(progressAfterRun1.catalogs[store.getStatus().catalogId].completed).length;
  assert.equal(completedCount1, 100, "only acknowledged batch 1 persisted to progress");

  // Reload / reconnect: resumes with ONLY the remaining 20 items in batch 2!
  dropBatch2 = false;
  const reloaded = createSessionOrganizationSync({ api, storage });
  reloaded.applyOrganizationContext(contextFromStore(store), { fetch: false });
  await reloaded.refresh();
  const run2 = await reloaded.maybeRunLegacyImport({ savedSessions: saved, tabs: [] });
  assert.equal(run2.imported, 20);
  assert.equal(run2.batches, 1);

  const snap = store.getSnapshot();
  const pin1 = snap.records.find(r => r.sessionId === "s-1").pinOrder;
  const pin100 = snap.records.find(r => r.sessionId === "s-100").pinOrder;
  const pin120 = snap.records.find(r => r.sessionId === "s-120").pinOrder;
  assert.ok(pin1 < pin100 && pin100 < pin120, "strict oldest-first pin allocation preserved across interruption");
});

test("explicit clears, older client rewrites, non-initial workspaces, catalog switches and corrupt/future/denied storage are handled safely", async (t) => {
  const tmpDir = await makeTempDir("org-mig-edge-");
  t.after(() => fs.rm(tmpDir, { recursive: true, force: true }));

  const store = await openTestStore(tmpDir);
  const p1 = path.join(tmpDir, "sessions", "s1.jsonl");
  const p2 = path.join(tmpDir, "sessions", "s2.jsonl");
  const saved = [{ id: "s1", path: p1 }, { id: "s2", path: p2 }];

  // Server already has an explicit negative clear (pinOrder: null) on s1.
  const ctx0 = contextFromStore(store);
  await store.applyActions({
    boot: ctx0.boot,
    catalogId: ctx0.catalogId,
    workspaceId: ctx0.workspaceId,
    activationGeneration: ctx0.activationGeneration,
    actions: [{ action: "settle", target: { kind: "saved", sessionId: "s1", path: p1 }, expectedRevision: 0 }],
  });

  const rawV1Initial = JSON.stringify({
    v: 1,
    pinSerial: 2,
    entries: [{ sessionId: "s1", path: p1, place: "top", pin: 2 }],
  });
  const storage = memoryStorage({ [SESSION_ORGANIZATION_STORAGE_KEY]: rawV1Initial });
  const { api } = createStoreBackedApi(store);
  const sync = createSessionOrganizationSync({ api, storage });
  sync.applyOrganizationContext(contextFromStore(store), { fetch: false });
  await sync.refresh();

  // Explicit clear on s1 is preserved (never overwritten by v1 pin/top).
  await sync.maybeRunLegacyImport({ savedSessions: saved, tabs: [] });
  const s1After = store.getSnapshot().records.find(r => r.sessionId === "s1");
  assert.equal(s1After.place, "settled");
  assert.equal(s1After.pinOrder, null);

  // Older client rewrites v1 adding s2 -> new client discovers and imports s2!
  const rawV1Rewritten = JSON.stringify({
    v: 1,
    pinSerial: 5,
    entries: [
      { sessionId: "s1", path: p1, place: "top", pin: 2 },
      { sessionId: "s2", path: p2, place: "top", pin: 5 },
    ],
  });
  storage.setItem(SESSION_ORGANIZATION_STORAGE_KEY, rawV1Rewritten);
  const rewriteRes = await sync.maybeRunLegacyImport({ savedSessions: saved, tabs: [] });
  assert.equal(rewriteRes.imported, 1);
  assert.equal(store.getSnapshot().records.find(r => r.sessionId === "s2").place, "top");

  // Non-initial workspace NEVER runs unscoped legacy import.
  const nonInitialCtx = { ...contextFromStore(store), workspaceId: "ws-other", activationGeneration: 2 };
  sync.applyOrganizationContext(nonInitialCtx, { fetch: false });
  const nonInitialRes = await sync.maybeRunLegacyImport({ savedSessions: saved, tabs: [] });
  assert.equal(nonInitialRes.ran, false);
  assert.equal(nonInitialRes.reason, "awaiting-snapshot");

  // Even with a loaded snapshot on a non-initial workspace, migration is strictly refused.
  const nonInitSync = createSessionOrganizationSync({
    storage,
    api: async () => ({
      ok: true,
      data: { ...nonInitialCtx, unchanged: false, records: [], excludedSavedIdentities: [] },
    }),
  });
  nonInitSync.applyOrganizationContext(nonInitialCtx, { fetch: false });
  await nonInitSync.refresh();
  const nonInitLoadedRes = await nonInitSync.maybeRunLegacyImport({ savedSessions: saved, tabs: [] });
  assert.equal(nonInitLoadedRes.ran, false);
  assert.equal(nonInitLoadedRes.reason, "non-initial-workspace");

  // Switching session root (different catalogId) uses separate progress and never guesses across catalogs.
  const storeOtherRoot = await openTestStore(path.join(tmpDir, "other-root"), {
    sessionRoot: path.join(tmpDir, "other-sessions"),
  });
  const { api: apiOther } = createStoreBackedApi(storeOtherRoot);
  const syncOther = createSessionOrganizationSync({ api: apiOther, storage });
  syncOther.applyOrganizationContext(contextFromStore(storeOtherRoot), { fetch: false });
  await syncOther.refresh();
  const otherCatalogRes = await syncOther.maybeRunLegacyImport({
    savedSessions: [{ id: "foreign-s", path: path.join(tmpDir, "other-sessions", "foreign.jsonl") }],
    tabs: [],
  });
  assert.equal(otherCatalogRes.imported, 0);
  assert.equal(storeOtherRoot.getSnapshot().records.length, 0);

  // Corrupt or future-version storage is NEVER overwritten and uploads NO defaults.
  for (const badRaw of ["{corrupt", JSON.stringify({ v: 2, pinSerial: 1, entries: [] })]) {
    const badStorage = memoryStorage({ [SESSION_ORGANIZATION_STORAGE_KEY]: badRaw });
    let puts = 0;
    const badSync = createSessionOrganizationSync({
      storage: badStorage,
      api: async (url, opts = {}) => {
        if ((opts.method || "GET") === "PUT") puts += 1;
        return {
          ok: true,
          data: { ...contextFromStore(storeOtherRoot), unchanged: false, records: [], excludedSavedIdentities: [] },
        };
      },
    });
    badSync.applyOrganizationContext(contextFromStore(storeOtherRoot), { fetch: false });
    await badSync.refresh();
    const badRes = await badSync.maybeRunLegacyImport({ savedSessions: saved, tabs: [] });
    assert.equal(badRes.ran, false);
    assert.equal(puts, 0);
    assert.equal(badStorage.raw(SESSION_ORGANIZATION_STORAGE_KEY), badRaw);
  }

  // Future progress storage is preserved unmodified.
  const futureProgress = JSON.stringify({ v: 2, catalogs: {} });
  const futureProgStorage = memoryStorage({
    [SESSION_ORGANIZATION_STORAGE_KEY]: rawV1Initial,
    [SESSION_ORGANIZATION_IMPORT_PROGRESS_KEY]: futureProgress,
  });
  const progSync = createSessionOrganizationSync({
    storage: futureProgStorage,
    api: async () => ({
      ok: true,
      data: { ...contextFromStore(storeOtherRoot), unchanged: false, records: [], excludedSavedIdentities: [] },
    }),
  });
  progSync.applyOrganizationContext(contextFromStore(storeOtherRoot), { fetch: false });
  await progSync.refresh();
  const progRes = await progSync.maybeRunLegacyImport({ savedSessions: saved, tabs: [] });
  assert.equal(progRes.ran, false);
  assert.equal(progRes.reason, "future-storage");
  assert.equal(futureProgStorage.raw(SESSION_ORGANIZATION_IMPORT_PROGRESS_KEY), futureProgress);
});

test("migration race: workspace switch mid-import aborts remaining batches without marking unacknowledged items complete", async (t) => {
  const tmpDir = await makeTempDir("org-mig-race-");
  t.after(() => fs.rm(tmpDir, { recursive: true, force: true }));

  const store = await openTestStore(tmpDir);
  const count = 110;
  const saved = Array.from({ length: count }, (_, i) => ({
    id: `r-${i + 1}`,
    path: path.join(tmpDir, "sessions", `r-${i + 1}.jsonl`),
  }));
  const storage = memoryStorage({
    [SESSION_ORGANIZATION_STORAGE_KEY]: JSON.stringify({
      v: 1,
      pinSerial: count,
      entries: saved.map((s, i) => ({ sessionId: s.id, path: s.path, pin: i + 1 })),
    }),
  });

  let batch1Started;
  const batch1Gate = new Promise(resolve => { batch1Started = resolve; });
  let releaseBatch1;
  const batch1Hold = new Promise(resolve => { releaseBatch1 = resolve; });
  let putCalls = 0;

  const { api } = createStoreBackedApi(store, {
    onPut: async () => {
      putCalls += 1;
      if (putCalls === 1) {
        batch1Started();
        await batch1Hold;
      }
      return undefined;
    },
  });

  const sync = createSessionOrganizationSync({ api, storage });
  const initCtx = contextFromStore(store);
  sync.applyOrganizationContext(initCtx, { fetch: false });
  await sync.refresh();

  const importPromise = sync.maybeRunLegacyImport({ savedSessions: saved, tabs: [] });
  await batch1Gate;

  // Switch workspace while batch 1 is in flight!
  sync.applyOrganizationContext({ ...initCtx, workspaceId: "ws-second", activationGeneration: 2 }, { fetch: false });
  releaseBatch1();
  await importPromise;

  assert.equal(putCalls, 1, "batch 2 must never be sent after workspace switch");
  assert.equal(storage.raw(SESSION_ORGANIZATION_IMPORT_PROGRESS_KEY), null, "aborted batch 1 must not mark progress complete");
});

test("concurrent two-browser migration race converges cleanly under lock and advances both browsers progress", async (t) => {
  const tmpDir = await makeTempDir("org-mig-concurrent-");
  t.after(() => fs.rm(tmpDir, { recursive: true, force: true }));

  const store = await openTestStore(tmpDir);
  const p1 = path.join(tmpDir, "sessions", "c1.jsonl");
  const p2 = path.join(tmpDir, "sessions", "c2.jsonl");
  const saved = [{ id: "c1", path: p1 }, { id: "c2", path: p2 }];

  const storageA = memoryStorage({
    [SESSION_ORGANIZATION_STORAGE_KEY]: JSON.stringify({
      v: 1,
      pinSerial: 2,
      entries: [
        { sessionId: "c1", path: p1, place: "top" },
        { sessionId: "c2", path: p2, place: "settled", pin: 2 },
      ],
    }),
  });
  const storageB = memoryStorage({
    [SESSION_ORGANIZATION_STORAGE_KEY]: JSON.stringify({
      v: 1,
      pinSerial: 5,
      entries: [
        { sessionId: "c1", path: p1, pin: 5 },
        { sessionId: "c2", path: p2, place: "top" },
      ],
    }),
  });

  const { api: apiA } = createStoreBackedApi(store);
  const { api: apiB } = createStoreBackedApi(store);
  const syncA = createSessionOrganizationSync({ api: apiA, storage: storageA });
  const syncB = createSessionOrganizationSync({ api: apiB, storage: storageB });

  const ctx = contextFromStore(store);
  syncA.applyOrganizationContext(ctx, { fetch: false });
  syncB.applyOrganizationContext(ctx, { fetch: false });
  await Promise.all([syncA.refresh(), syncB.refresh()]);

  // Both browsers race to import simultaneously from empty snapshots.
  const [resA, resB] = await Promise.all([
    syncA.maybeRunLegacyImport({ savedSessions: saved, tabs: [] }),
    syncB.maybeRunLegacyImport({ savedSessions: saved, tabs: [] }),
  ]);

  assert.equal(resA.ran, true);
  assert.equal(resB.ran, true);
  assert.equal(resA.imported + resA.alreadyDecided, 2);
  assert.equal(resB.imported + resB.alreadyDecided, 2);

  // Under lock, c1 gets both place:"top" (from A) and pinOrder (from B).
  const snap = store.getSnapshot();
  const rec1 = snap.records.find(r => r.sessionId === "c1");
  const rec2 = snap.records.find(r => r.sessionId === "c2");
  assert.equal(rec1.place, "top");
  assert.ok(rec1.pinOrder > 0);
  assert.ok(rec2.place === "settled" || rec2.place === "top");
  assert.ok(rec2.pinOrder > 0);

  // Both browsers persisted acknowledged progress so re-running sends zero PUTs.
  const repeatA = await syncA.maybeRunLegacyImport({ savedSessions: saved, tabs: [] });
  const repeatB = await syncB.maybeRunLegacyImport({ savedSessions: saved, tabs: [] });
  assert.equal(repeatA.batches, 0);
  assert.equal(repeatB.batches, 0);
});

test("Sol R1 #1: late migration ack (global/record 1) arriving after SSE 2 + GET 2 Unpin preserves newer record while advancing progress", async (t) => {
  const tmpDir = await makeTempDir("org-mig-late-ack-");
  t.after(() => fs.rm(tmpDir, { recursive: true, force: true }));

  const store = await openTestStore(tmpDir);
  const p1 = path.join(tmpDir, "sessions", "m1.jsonl");
  const saved = [{ id: "m1", path: p1 }];
  const storage = memoryStorage({
    [SESSION_ORGANIZATION_STORAGE_KEY]: JSON.stringify({
      v: 1,
      pinSerial: 2,
      entries: [{ sessionId: "m1", path: p1, place: "top", pin: 2 }],
    }),
  });

  let migrationCommitted;
  const committedGate = new Promise(resolve => { migrationCommitted = resolve; });
  let releaseMigrationAck;
  const ackHold = new Promise(resolve => { releaseMigrationAck = resolve; });

  const { api } = createStoreBackedApi(store, {
    onPut: async (body) => {
      if (Array.isArray(body.items)) {
        const res = await store.applyMigrationBatch({
          boot: body.boot,
          catalogId: body.catalogId,
          workspaceId: body.workspaceId,
          activationGeneration: body.activationGeneration,
          items: body.items,
          requireInitialWorkspace: true,
        });
        migrationCommitted();
        await ackHold;
        return { ok: true, data: res };
      }
      return undefined;
    },
  });

  const sync = createSessionOrganizationSync({ api, storage });
  const ctx0 = contextFromStore(store);
  sync.applyOrganizationContext(ctx0, { fetch: false });
  await sync.refresh();

  // Start migration; server commits at global 1 / record 1 (pinOrder: 1), but HTTP ack is delayed!
  const importPromise = sync.maybeRunLegacyImport({ savedSessions: saved, tabs: [] });
  await committedGate;

  // Meanwhile, another device Unpins m1 -> global 2 / record 2 (pinOrder: null).
  await store.applyActions({
    boot: ctx0.boot,
    catalogId: ctx0.catalogId,
    workspaceId: ctx0.workspaceId,
    activationGeneration: ctx0.activationGeneration,
    actions: [{ action: "unpin", target: { kind: "saved", sessionId: "m1", path: p1 }, expectedRevision: 1 }],
  });

  // Client receives SSE 2 + GET 2 -> loadedRevision = 2, m1 is unpinned (rev 2).
  sync.handleServerEvent({
    boot: ctx0.boot,
    catalogId: ctx0.catalogId,
    workspaceId: ctx0.workspaceId,
    activationGeneration: ctx0.activationGeneration,
    revision: 2,
  });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(sync.loadedRevision, 2);
  assert.equal(sync.recordFor({ kind: "saved", sessionId: "m1", path: p1 }).pinOrder, null);
  assert.equal(sync.recordFor({ kind: "saved", sessionId: "m1", path: p1 }).revision, 2);

  // Release delayed migration ack (global 1 / record 1, pinOrder: 1).
  releaseMigrationAck();
  const migRes = await importPromise;
  assert.equal(migRes.imported, 1);

  // Monotonic ingestion preserves newer rev 2 Unpin while progress is persisted!
  const rec = sync.recordFor({ kind: "saved", sessionId: "m1", path: p1 });
  assert.equal(rec.pinOrder, null, "late migration ack must not resurrect pinOrder 1 over newer rev 2 Unpin");
  assert.equal(rec.revision, 2);
  const progress = JSON.parse(storage.raw(SESSION_ORGANIZATION_IMPORT_PROGRESS_KEY));
  assert.equal(Object.keys(progress.catalogs[ctx0.catalogId].completed).length, 1);
});

test("Sol R1 #3: degraded transition during migration aborts remaining batches, settles concurrent queued actions, and recovers cleanly", async (t) => {
  const tmpDir = await makeTempDir("org-mig-degraded-");
  t.after(() => fs.rm(tmpDir, { recursive: true, force: true }));

  const store = await openTestStore(tmpDir);
  const count = 110;
  const saved = Array.from({ length: count }, (_, i) => ({
    id: `d-${i + 1}`,
    path: path.join(tmpDir, "sessions", `d-${i + 1}.jsonl`),
  }));
  const storage = memoryStorage({
    [SESSION_ORGANIZATION_STORAGE_KEY]: JSON.stringify({
      v: 1,
      pinSerial: count,
      entries: saved.map((s, i) => ({ sessionId: s.id, path: s.path, pin: i + 1 })),
    }),
  });

  let batch1Started;
  const batch1Gate = new Promise(resolve => { batch1Started = resolve; });
  let releaseBatch1;
  const batch1Hold = new Promise(resolve => { releaseBatch1 = resolve; });
  let releaseActionPut;
  const actionHold = new Promise(resolve => { releaseActionPut = resolve; });
  let actionPutSettled;
  const actionDone = new Promise(resolve => { actionPutSettled = resolve; });
  let migPuts = 0;

  const { api } = createStoreBackedApi(store, {
    onPut: async (body) => {
      if (Array.isArray(body.items)) {
        migPuts += 1;
        if (migPuts === 1) {
          batch1Started();
          await batch1Hold;
        }
        return undefined;
      }
      if (releaseActionPut) {
        await actionHold;
        const res = await store.applyActions({
          boot: body.boot,
          catalogId: body.catalogId,
          workspaceId: body.workspaceId,
          activationGeneration: body.activationGeneration,
          actions: body.actions,
        });
        actionPutSettled();
        return { ok: true, data: res };
      }
      return undefined;
    },
  });

  const sync = createSessionOrganizationSync({ api, storage });
  const initCtx = contextFromStore(store);
  sync.applyOrganizationContext(initCtx, { fetch: false });
  await sync.refresh();

  // Start migration batch 1 AND concurrent action + queued follow-up on an unrelated target.
  const otherTarget = { kind: "saved", sessionId: "other", path: path.join(tmpDir, "sessions", "other.jsonl") };
  const importPromise = sync.maybeRunLegacyImport({ savedSessions: saved, tabs: [] });
  await batch1Gate;
  const p1 = sync.pin(otherTarget);
  const p2 = sync.unpin(otherTarget);

  // Advertise same-context degraded while migration batch 1 and Pin/Unpin are active.
  sync.applyOrganizationContext({ ...initCtx, status: "degraded", readOnly: true, errorCode: "IO_ERR" });
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.ok, false);
  assert.equal(r1.code, "STORE_READ_ONLY");
  assert.equal(r2.ok, false);
  assert.equal(r2.code, "STORE_READ_ONLY");
  assert.equal(sync.getStatus().pendingCount, 0);

  // Release held promises after degradation -> batch 2 never sent, aborted batch 1 NOT marked complete.
  releaseBatch1();
  releaseActionPut();
  releaseActionPut = null;
  const [migRes] = await Promise.all([importPromise, actionDone]);
  assert.equal(migPuts, 1, "batch 2 must never be sent after degradation");
  assert.equal(migRes.reason, "STORE_READ_ONLY");
  assert.equal(storage.raw(SESSION_ORGANIZATION_IMPORT_PROGRESS_KEY), null, "aborted batch must not mark progress complete");

  // Recover to ready -> full refresh reconciles server state and new action + resumed migration succeed!
  sync.applyOrganizationContext({ ...contextFromStore(store), status: "ready", readOnly: false, errorCode: null });
  await sync.refresh();
  const afterRecover = await sync.settle(otherTarget);
  assert.equal(afterRecover.ok, true);
  assert.equal(sync.recordFor(otherTarget).place, "settled");
  const resumedMig = await sync.maybeRunLegacyImport({ savedSessions: saved, tabs: [] });
  assert.equal(resumedMig.ran, true);
  assert.equal(resumedMig.imported + resumedMig.alreadyDecided, count);
});
