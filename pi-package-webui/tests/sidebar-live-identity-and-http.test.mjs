import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { createSessionHistory } from "../lib/server/session-history.mjs";
import { createSidebarOrganizationStore } from "../lib/server/sidebar-organization-store.mjs";
import { createSidebarLiveIdentityService } from "../lib/server/sidebar-live-identity.mjs";
import {
  createSidebarOrganizationHttpService,
  validateGetOrganizationQuery,
  validatePutOrganizationBody,
} from "../lib/server/sidebar-organization-http.mjs";
import { createSessionOrganizationSync } from "../public/session-organization-sync.mjs";

async function makeTempDir(prefix) {
  return mkdtemp(path.join(tmpdir(), prefix));
}

function makeSessionContent({ id, cwd, prompt = "Hello", name }) {
  const base = Date.UTC(2026, 6, 1, 10, 0, 0);
  const lines = [
    { type: "session", version: 3, id, timestamp: new Date(base).toISOString(), cwd },
    { type: "message", id: `${id}-u`, parentId: null, timestamp: new Date(base + 1_000).toISOString(), message: { role: "user", content: prompt, timestamp: base + 1_000 } },
    { type: "message", id: `${id}-a`, parentId: `${id}-u`, timestamp: new Date(base + 2_000).toISOString(), message: { role: "assistant", content: [{ type: "text", text: "Done." }], timestamp: base + 2_000 } },
  ];
  if (name) lines.push({ type: "session_info", id: `${id}-n`, parentId: `${id}-a`, timestamp: new Date(base + 3_000).toISOString(), name });
  return `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`;
}

async function createTestHarness(t, {
  bootIdentity = "boot-test-1",
  maxGetBoundedValidations,
  onFileScan,
} = {}) {
  const dir = await makeTempDir("webui-sidebar-unit-");
  t.after(() => rm(dir, { recursive: true, force: true }));

  const agentDir = path.join(dir, "agent");
  const sessionsDir = path.join(dir, "sessions");
  const projectDir = path.join(dir, "project");
  await mkdir(agentDir, { recursive: true });
  await mkdir(sessionsDir, { recursive: true });
  await mkdir(projectDir, { recursive: true });

  const tabs = new Map();
  const events = [];
  const firstSaves = [];
  let startupReady = true;
  let workspaceSwitching = false;
  let clock = 1_700_000_000_000;

  const sessionHistory = createSessionHistory({
    root: sessionsDir,
    customDir: sessionsDir,
    findOpen: () => null,
    resume: () => null,
    onFileScan,
  });

  const store = createSidebarOrganizationStore({
    agentDir,
    profileDir: agentDir,
    sessionRoot: sessionsDir,
    customDir: true,
    agent: "pi",
    bootIdentity,
    now: () => clock,
  });
  await store.open();

  const identity = createSidebarLiveIdentityService({
    store,
    sessionHistory,
    bootIdentity,
    getTabs: () => tabs.values(),
    getTabById: (id) => tabs.get(id) || null,
    tabSessionFile: (tab) => tab.sessionFile,
    tabSessionId: (tab) => tab.sessionId || null,
    tabIsClosing: (tab) => Boolean(tab.closing),
    currentTabActivity: (tab) => ({
      working: tab.working === true || tab.runnerRunning === true,
      pendingInput: tab.pendingInput === true,
      completionSerial: tab.completionSerial || 0,
      activityAt: tab.activityAt || null,
    }),
    isWorkspaceSwitchInProgress: () => workspaceSwitching,
    onOrganizationChanged: (ev) => events.push(ev),
    onFirstSave: (tab, saved) => firstSaves.push({ tabId: tab.id, saved }),
    now: () => clock,
  });

  const http = createSidebarOrganizationHttpService({
    store,
    sessionHistory,
    identityService: identity,
    isStartupReady: () => startupReady,
    isWorkspaceSwitchInProgress: () => workspaceSwitching,
    ...(maxGetBoundedValidations !== undefined ? { maxGetBoundedValidations } : {}),
  });

  function addTab(props = {}) {
    const tab = {
      id: props.id || `tab-${tabs.size + 1}`,
      createdAt: props.createdAt || new Date(clock).toISOString(),
      sessionFile: props.sessionFile,
      sessionId: props.sessionId || null,
      closing: false,
      working: false,
      pendingInput: false,
      runnerRunning: false,
      completionSerial: 0,
      activityAt: null,
      ...props,
    };
    tabs.set(tab.id, tab);
    identity.initTabIdentity(tab, props.identityOptions || {});
    return tab;
  }

  async function httpGet(query = "") {
    return http.handleGet(new URL(`http://127.0.0.1/api/session-organization${query}`));
  }

  async function httpPut(body, headers = { "content-type": "application/json" }) {
    const rawText = typeof body === "string" ? body : JSON.stringify(body);
    return http.handlePut({ headers }, rawText, Buffer.byteLength(rawText, "utf8"));
  }

  return {
    dir,
    agentDir,
    sessionsDir,
    projectDir,
    tabs,
    events,
    firstSaves,
    sessionHistory,
    store,
    identity,
    http,
    addTab,
    httpGet,
    httpPut,
    setStartupReady: (v) => { startupReady = v; },
    setWorkspaceSwitching: (v) => { workspaceSwitching = v; },
    advanceClock: (ms) => { clock += ms; },
  };
}

test("GET /api/session-organization positively verifies cold/invalidated catalogs without trusting denylists or cache alone, and bounds GET validation", async (t) => {
  const scans = [];
  const h = await createTestHarness(t, {
    maxGetBoundedValidations: 2,
    onFileScan: (file) => scans.push(path.basename(file)),
  });

  const missingDir = path.join(h.dir, "missing-proj");
  const f1 = path.join(h.sessionsDir, "s1.jsonl");
  const f2 = path.join(h.sessionsDir, "s2.jsonl");
  const f3 = path.join(h.sessionsDir, "s3.jsonl");
  const fHidden = path.join(h.sessionsDir, "hidden.jsonl");
  await writeFile(f1, makeSessionContent({ id: "id-1", cwd: h.projectDir }));
  await writeFile(f2, makeSessionContent({ id: "id-2", cwd: h.projectDir }));
  await writeFile(f3, makeSessionContent({ id: "id-3", cwd: h.projectDir }));
  await writeFile(fHidden, makeSessionContent({ id: "id-hid", cwd: missingDir }));
  await delay(40);

  // Seed persisted records directly in store including one whose folder is missing (cold catalog!).
  const ctx = h.identity.publicContext();
  await h.store.applyActions({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [
      { action: "pin", target: { kind: "saved", path: f1, sessionId: "id-1" }, expectedRevision: 0 },
      { action: "pin", target: { kind: "saved", path: fHidden, sessionId: "id-hid" }, expectedRevision: 0 },
    ],
  });

  // Catalog is COLD (ready: false, hiddenPathKeys empty!). Positive verification must
  // still exclude fHidden via bounded validateTarget without running a full catalog scan.
  assert.equal(h.sessionHistory.catalogVisibility().ready, false);
  assert.equal(h.sessionHistory.hiddenPathKeys().size, 0);
  const coldGet = await h.httpGet();
  assert.equal(coldGet.statusCode, 200);
  assert.equal(coldGet.headers["cache-control"], "private, no-store");
  assert.deepEqual(coldGet.payload.data.records.map((r) => r.sessionId), ["id-1"]);
  assert.equal(scans.length, 0, "bounded cold GET (<= cap) must not trigger a full history scan");
  assert.equal(h.sessionHistory.hiddenPathKeys().size, 1, "validateTarget recorded hidden path");

  // Replacing f1 on disk with a different sessionId after invalidation must exclude the old (path, id-1) record.
  await writeFile(f1, makeSessionContent({ id: "id-1-replaced", cwd: h.projectDir }));
  h.sessionHistory.invalidate([f1]);
  const afterReplaceGet = await h.httpGet();
  assert.equal(afterReplaceGet.statusCode, 200);
  assert.deepEqual(afterReplaceGet.payload.data.records, [], "replaced file with mismatched ID must not be served");

  // Restore f1 and exceed maxGetBoundedValidations (2) -> single coalesced catalog read instead of unbounded per-row validateTarget calls.
  await writeFile(f1, makeSessionContent({ id: "id-1", cwd: h.projectDir }));
  await h.store.applyActions({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [
      { action: "pin", target: { kind: "saved", path: f2, sessionId: "id-2" }, expectedRevision: 0 },
      { action: "pin", target: { kind: "saved", path: f3, sessionId: "id-3" }, expectedRevision: 0 },
    ],
  });
  h.sessionHistory.invalidate([]);
  let validateCalls = 0;
  const origValidate = h.sessionHistory.validateTarget;
  h.sessionHistory.validateTarget = async (...args) => {
    validateCalls += 1;
    return origValidate(...args);
  };
  const largeColdGet = await h.httpGet();
  assert.equal(largeColdGet.statusCode, 200);
  assert.equal(validateCalls, 0, "when unverified rows exceed GET cap, must use coalesced catalog instead of unbounded per-row validateTarget");
  assert.deepEqual(largeColdGet.payload.data.records.map((r) => r.sessionId).sort(), ["id-1", "id-2", "id-3"]);

  // Steady-state conditional GET with matching sinceRevision returns unchanged: true with zero I/O.
  const rev = largeColdGet.payload.data.revision;
  const scansBefore = scans.length;
  const condGet = await h.httpGet(`?sinceRevision=${rev}&boot=${ctx.boot}&catalogId=${ctx.catalogId}&workspaceId=${ctx.workspaceId}&activationGeneration=${ctx.activationGeneration}`);
  assert.equal(condGet.statusCode, 200);
  assert.equal(condGet.payload.data.unchanged, true);
  assert.equal(Object.hasOwn(condGet.payload.data, "records"), false);
  assert.equal(scans.length, scansBefore);
});

test("strict DTO allowlists, draft rejection, stale context 409, workspace-switch 503/409, and sanitized errors", async (t) => {
  const h = await createTestHarness(t);
  const ctx = h.identity.publicContext();

  // Startup guard -> 503 on both GET and PUT.
  h.setStartupReady(false);
  assert.equal((await h.httpGet()).statusCode, 503);
  assert.equal((await h.httpPut({})).statusCode, 503);
  h.setStartupReady(true);

  // Workspace switch guard -> 503 on GET, 409 on PUT.
  h.setWorkspaceSwitching(true);
  const wsGet = await h.httpGet();
  assert.equal(wsGet.statusCode, 503);
  assert.equal(wsGet.payload.code, "WORKSPACE_SWITCH_IN_PROGRESS");
  const wsPut = await h.httpPut({});
  assert.equal(wsPut.statusCode, 409);
  assert.equal(wsPut.payload.code, "WORKSPACE_SWITCH_IN_PROGRESS");
  h.setWorkspaceSwitching(false);

  // Explicit stale context on GET.
  assert.equal((await h.httpGet("?boot=old-boot")).payload.code, "STALE_BOOT");
  assert.equal((await h.httpGet(`?boot=${ctx.boot}&catalogId=cat1.wrong`)).payload.code, "STALE_CATALOG");
  assert.equal((await h.httpGet(`?boot=${ctx.boot}&catalogId=${ctx.catalogId}&workspaceId=ws-wrong`)).payload.code, "STALE_WORKSPACE");
  assert.equal((await h.httpGet(`?boot=${ctx.boot}&catalogId=${ctx.catalogId}&workspaceId=${ctx.workspaceId}&activationGeneration=99`)).payload.code, "STALE_ACTIVATION");

  // Reject client-supplied activity, draft fields, extra store options, and both actions+items.
  const base = {
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
  };
  const dummyTarget = { kind: "saved", path: path.join(h.sessionsDir, "x.jsonl"), sessionId: "x" };

  assert.throws(() => validatePutOrganizationBody({ ...base, actions: [{ action: "settle", target: dummyTarget, expectedRevision: 0, activity: { working: false } }] }), (e) => e.code === "INVALID_ACTION");
  assert.throws(() => validatePutOrganizationBody({ ...base, actions: [{ action: "pin", target: { ...dummyTarget, draftId: "d1" }, expectedRevision: 0 }] }), (e) => e.code === "DRAFT_DATA_FORBIDDEN");
  assert.throws(() => validatePutOrganizationBody({ ...base, requireInitialWorkspace: false, items: [{ target: dummyTarget, pinned: true }] }), (e) => e.code === "INVALID_REQUEST");
  assert.throws(() => validatePutOrganizationBody({ ...base, actions: [{ action: "pin", target: dummyTarget, expectedRevision: 0 }], items: [{ target: dummyTarget, pinned: true }] }), (e) => e.code === "INVALID_REQUEST");
  assert.throws(() => validatePutOrganizationBody({ ...base, actions: [{ action: "pin", target: { ...dummyTarget, title: "leak" }, expectedRevision: 0 }] }), (e) => e.code === "INVALID_TARGET");
  assert.throws(() => validateGetOrganizationQuery(new URLSearchParams("sinceRevision=-1"), ctx), (e) => e.code === "INVALID_QUERY");

  // Wrong Content-Type -> 415.
  const wrongMedia = await h.httpPut(base, { "content-type": "text/plain" });
  assert.equal(wrongMedia.statusCode, 415);
  assert.equal(wrongMedia.payload.code, "UNSUPPORTED_MEDIA_TYPE");
});

test("§5 transient identity, reserved-path guard, atomic first-save promotion, IDENTITY_PROMOTED, and supervisor conversationKey rebind", async (t) => {
  const h = await createTestHarness(t, { bootIdentity: "boot-1" });
  const reservedPath = path.join(h.sessionsDir, "first-save.jsonl");
  const tab = h.addTab({ id: "tab-blank", sessionFile: reservedPath, sessionId: "sess-first" });

  // Reserved path alone must NOT promote; target stays transient.
  await h.identity.reconcileTabIdentity(tab);
  const initialTarget = h.identity.targetForTab(tab);
  assert.equal(initialTarget.kind, "transient");
  assert.equal(initialTarget.generation, 1);

  // Supervisor metadata persists token under conversationKey (never a key containing "token").
  const supMeta = h.identity.supervisorMetadataFields(tab);
  assert.equal(supMeta.conversationKey, initialTarget.token);
  assert.equal(supMeta.conversationGeneration, 1);
  for (const key of Object.keys(supMeta)) {
    assert.equal(/token/i.test(key), false, `supervisor metadata key ${key} must not match secret stripper`);
  }

  // Pin the blank tab via HTTP PUT.
  const ctx = h.identity.publicContext();
  const pinRes = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "pin", target: initialTarget, expectedRevision: 0 }],
  });
  assert.equal(pinRes.statusCode, 200);
  assert.equal(pinRes.payload.data.committed, true);
  assert.equal(pinRes.payload.data.results[0].record.pinOrder, 1);

  // First save writes the file on disk -> reconcileTabIdentity atomically promotes pin & revision.
  await writeFile(reservedPath, makeSessionContent({ id: "sess-first", cwd: h.projectDir }));
  const promoted = await h.identity.reconcileTabIdentity(tab);
  assert.equal(promoted.promoted, true);
  assert.equal(h.identity.targetForTab(tab).kind, "saved");
  assert.equal(h.identity.targetForTab(tab).sessionId, "sess-first");
  assert.equal(h.firstSaves.length, 1);

  // Delayed client edit targeting the old transient token receives 409 IDENTITY_PROMOTED with promotedTo + currentState.
  const stalePut = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "unpin", target: initialTarget, expectedRevision: 1 }],
  });
  assert.equal(stalePut.statusCode, 409);
  assert.equal(stalePut.payload.data.results[0].code, "IDENTITY_PROMOTED");
  assert.equal(stalePut.payload.data.results[0].promotedTo.kind, "saved");
  assert.equal(stalePut.payload.data.results[0].promotedTo.sessionId, "sess-first");
  assert.equal(stalePut.payload.data.results[0].currentState.pinOrder, 1);

  // Add a second blank pinned tab and an orphan blank pinned tab, then simulate supervised restart on boot-2.
  const keptBlank = h.addTab({ id: "tab-kept-blank" });
  const orphanBlank = h.addTab({ id: "tab-orphan-blank" });
  const keptKey = h.identity.supervisorMetadataFields(keptBlank).conversationKey;
  await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [
      { action: "pin", target: h.identity.targetForTab(keptBlank), expectedRevision: 0 },
      { action: "pin", target: h.identity.targetForTab(orphanBlank), expectedRevision: 0 },
    ],
  });

  // Boot 2 opens the same store on disk and rebinds keptBlank while dropping orphanBlank.
  const store2 = createSidebarOrganizationStore({
    agentDir: h.agentDir,
    profileDir: h.agentDir,
    sessionRoot: h.sessionsDir,
    customDir: true,
    agent: "pi",
    bootIdentity: "boot-2",
  });
  await store2.open();
  const tabs2 = new Map();
  const id2 = createSidebarLiveIdentityService({
    store: store2,
    sessionHistory: h.sessionHistory,
    bootIdentity: "boot-2",
    getTabs: () => tabs2.values(),
    getTabById: (id) => tabs2.get(id) || null,
    tabSessionFile: (tab) => tab.sessionFile,
    tabSessionId: (tab) => tab.sessionId || null,
  });
  const reboundTab = { id: "tab-kept-blank", createdAt: keptBlank.createdAt };
  tabs2.set(reboundTab.id, reboundTab);
  id2.initTabIdentity(reboundTab, { restoredConversationKey: keptKey, restoredGeneration: 1, preserveUndecided: true });

  const rebindRes = await id2.reconcileStartupTabs([reboundTab], { restoredFromSupervisor: true });
  assert.deepEqual(rebindRes.rebound, [keptKey]);
  assert.equal(rebindRes.dropped.length, 1);
  const snap2 = store2.getSnapshot();
  const keptRecord = snap2.records.find((r) => r.kind === "transient" && r.token === keptKey);
  assert.ok(keptRecord, "retained blank tab must keep its pinned transient record on boot-2");
  assert.equal(keptRecord.boot, "boot-2");
  assert.equal(keptRecord.pinOrder, 2);
});

test("§5 in-place replacement (/clone and explicit parent) detaches even when follow-up get_state fails and never retargets successor", async (t) => {
  const h = await createTestHarness(t);
  const tab = h.addTab({ id: "tab-clone" });
  const gen1Target = h.identity.targetForTab(tab);
  const ctx = h.identity.publicContext();

  // Pin gen-1 transient tab.
  const pinRes = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "pin", target: gen1Target, expectedRevision: 0 }],
  });
  assert.equal(pinRes.statusCode, 200);

  // Cancelled replacement leaves identity intact.
  const cancelCap = h.identity.beginInPlaceReplacement(tab);
  await h.identity.completeInPlaceReplacement(tab, cancelCap, { cancelled: true });
  assert.deepEqual(h.identity.targetForTab(tab), gen1Target);

  // Successful replacement with FAILED follow-up get_state:
  // 1) gen-1 is detached and superseded, 2) targetForTab is null (unresolved), 3) delayed edit to gen-1 fails with STALE_IDENTITY.
  const cap = h.identity.beginInPlaceReplacement(tab);
  const replaced = await h.identity.completeInPlaceReplacement(tab, cap, { cancelled: false, followUpStateOk: false });
  assert.equal(replaced.detached, true);
  assert.equal(replaced.detachedTransient, true);
  assert.equal(replaced.unresolved, true);
  assert.equal(h.identity.targetForTab(tab), null, "ambiguous identity after failed follow-up must return null");

  const delayedGen1 = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "settle", target: gen1Target, expectedRevision: 1 }],
  });
  assert.equal(delayedGen1.statusCode, 409);
  assert.equal(delayedGen1.payload.data.results[0].code, "STALE_IDENTITY");

  // Once a later state arrives, successor resolves at generation 2 with NO inherited pin!
  h.identity.noteTabStateUpdated(tab, { sessionId: "fresh-gen-2" });
  await h.identity.awaitTabPendingWork(tab);
  const gen2Target = h.identity.targetForTab(tab);
  assert.equal(gen2Target.kind, "transient");
  assert.equal(gen2Target.generation, 2);
  assert.notEqual(gen2Target.token, gen1Target.token);
  const snap = h.store.getSnapshot();
  assert.equal(snap.records.some((r) => r.pinOrder), false, "fresh successor must inherit no pin from predecessor");
});

test("§6 Settle checks live activity under lock, wakes on work/input/completion/runner, and prevents resurrection via delayed completion or stale work wake", async (t) => {
  const h = await createTestHarness(t);
  const savedFile = path.join(h.sessionsDir, "active-thread.jsonl");
  await writeFile(savedFile, makeSessionContent({ id: "sess-act", cwd: h.projectDir }));
  const tab = h.addTab({
    id: "tab-act",
    sessionFile: savedFile,
    sessionId: "sess-act",
    identityOptions: { verifiedSaved: { path: savedFile, sessionId: "sess-act" } },
  });
  await h.identity.recordResumeTab(tab);
  const target = h.identity.targetForTab(tab);
  const ctx = h.identity.publicContext();

  // Resume defaulted unknown saved thread to Settled (revision 1).
  let snap = h.store.getSnapshot();
  assert.equal(snap.records[0].place, "settled");

  // 1. Work start wakes settled thread to top.
  tab.working = true;
  await h.identity.noteTabActivityEvent(tab, { reason: "work_start" });
  snap = h.store.getSnapshot();
  assert.equal(snap.records[0].place, "top");

  // 2. While working, Settle MUST be rejected with 409 CONVERSATION_ACTIVE (checked inside lock!).
  const settleWhileWorking = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "settle", target, expectedRevision: snap.records[0].revision }],
  });
  assert.equal(settleWhileWorking.statusCode, 409);
  assert.equal(settleWhileWorking.payload.data.results[0].code, "CONVERSATION_ACTIVE");

  // 3. Pending input also blocks Settle and wakes settled thread.
  tab.working = false;
  tab.pendingInput = true;
  const settleWhileInput = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "settle", target, expectedRevision: snap.records[0].revision }],
  });
  assert.equal(settleWhileInput.statusCode, 409);
  assert.equal(settleWhileInput.payload.data.results[0].code, "CONVERSATION_ACTIVE");

  // 4. Turn finishes (completionSerial = 1) -> user Settles (records mark.serial = 1).
  tab.pendingInput = false;
  tab.completionSerial = 1;
  h.advanceClock(1000);
  tab.activityAt = 1_700_000_001_000;
  const settleAfterDone = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "settle", target, expectedRevision: snap.records[0].revision }],
  });
  assert.equal(settleAfterDone.statusCode, 200);
  assert.equal(settleAfterDone.payload.data.results[0].record.place, "settled");
  assert.equal(settleAfterDone.payload.data.results[0].record.mark.serial, 1);

  // 5. Delayed completion wake for the SAME serial (1) must NOT resurrect the newer settlement!
  const delayedWake = await h.identity.noteTabActivityEvent(tab, { reason: "delayed_turn_done", touchActivityAt: false });
  assert.equal(delayedWake.woken, false);
  assert.equal(h.store.getSnapshot().records[0].place, "settled");

  // 6. Newer completion (serial 2 > mark.serial 1) wakes the settled thread!
  tab.completionSerial = 2;
  const newerWake = await h.identity.noteTabActivityEvent(tab, { reason: "turn_done" });
  assert.equal(newerWake.woken, true);
  assert.equal(h.store.getSnapshot().records[0].place, "top");

  // 7. Re-settle, then start an app runner -> runner blocks Settle and wakes settled thread!
  snap = h.store.getSnapshot();
  await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "settle", target, expectedRevision: snap.records[0].revision }],
  });
  assert.equal(h.store.getSnapshot().records[0].place, "settled");

  tab.runnerRunning = true;
  const runnerWake = await h.identity.noteTabActivityEvent(tab, { reason: "app_runner_start" });
  assert.equal(runnerWake.woken, true);
  assert.equal(h.store.getSnapshot().records[0].place, "top");

  snap = h.store.getSnapshot();
  const settleWhileRunner = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "settle", target, expectedRevision: snap.records[0].revision }],
  });
  assert.equal(settleWhileRunner.statusCode, 409);
  assert.equal(settleWhileRunner.payload.data.results[0].code, "CONVERSATION_ACTIVE");
});

test("end-to-end compatibility with public/session-organization-sync.mjs controller over HTTP service", async (t) => {
  const h = await createTestHarness(t);
  const f1 = path.join(h.sessionsDir, "sync-1.jsonl");
  await writeFile(f1, makeSessionContent({ id: "sync-1", cwd: h.projectDir }));
  await delay(40);
  await h.sessionHistory.listCatalog();

  const api = async (url, options = {}) => {
    const parsed = new URL(url, "http://127.0.0.1");
    const method = (options.method || "GET").toUpperCase();
    const outcome = method === "GET"
      ? await h.http.handleGet(parsed)
      : await h.http.handlePut(
          { headers: { "content-type": "application/json" } },
          JSON.stringify(options.body),
          Buffer.byteLength(JSON.stringify(options.body), "utf8"),
        );
    if (outcome.statusCode >= 400) {
      const err = new Error(outcome.payload?.error || `HTTP ${outcome.statusCode}`);
      err.statusCode = outcome.statusCode;
      err.data = outcome.payload;
      throw err;
    }
    return outcome.payload;
  };

  const sync = createSessionOrganizationSync({ api });
  t.after(() => sync.dispose());

  sync.applyOrganizationContext(h.identity.publicContext(), { fetch: false });
  const initial = await sync.refresh({ full: true });
  assert.equal(initial.ok, true);

  const pinOutcome = await sync.pin({ kind: "saved", path: f1, sessionId: "sync-1" });
  assert.equal(pinOutcome.ok, true);
  assert.equal(pinOutcome.record.pinOrder, 1);

  const settleOutcome = await sync.settle({ kind: "saved", path: f1, sessionId: "sync-1" });
  assert.equal(settleOutcome.ok, true);
  assert.equal(settleOutcome.record.place, "settled");
  assert.equal(settleOutcome.record.pinOrder, null);
});

function createTestGate() {
  let arrived;
  let release;
  const reached = new Promise((resolve) => { arrived = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  return {
    reached,
    async wait() {
      arrived();
      await gate;
    },
    release() {
      release();
    },
  };
}

test("§6 Settle rechecks authoritative live activity after async saved-target verification (work, pending input, completion serial)", async (t) => {
  const h = await createTestHarness(t);
  const savedFile = path.join(h.sessionsDir, "delayed-settle.jsonl");
  await writeFile(savedFile, makeSessionContent({ id: "sess-delayed", cwd: h.projectDir }));
  const tab = h.addTab({
    id: "tab-delayed",
    sessionFile: savedFile,
    sessionId: "sess-delayed",
    identityOptions: { verifiedSaved: { path: savedFile, sessionId: "sess-delayed" } },
  });
  await h.identity.recordNewLiveTab(tab);
  const target = h.identity.targetForTab(tab);
  const ctx = h.identity.publicContext();

  // Pin the active top thread so Settle would clear pinOrder if it slipped through.
  const initialRev = h.store.getSnapshot().records[0].revision;
  const pinRes = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "pin", target, expectedRevision: initialRev }],
  });
  assert.equal(pinRes.statusCode, 200);
  const pinnedRev = pinRes.payload.data.results[0].record.revision;
  assert.equal(pinRes.payload.data.results[0].record.pinOrder, 1);

  const origValidate = h.sessionHistory.validateTarget;
  let activeGate = null;
  h.sessionHistory.validateTarget = async (...args) => {
    const gate = activeGate;
    activeGate = null;
    if (gate) await gate.wait();
    return origValidate(...args);
  };

  // 1. Work starts during async saved-target verification -> Settle MUST return
  //    409 CONVERSATION_ACTIVE and retain the pin even while wake queues behind the lock.
  activeGate = createTestGate();
  const workGate = activeGate;
  const settleWorkPromise = h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "settle", target, expectedRevision: pinnedRev }],
  });
  await workGate.reached;
  tab.working = true;
  const queuedWake = h.identity.noteTabActivityEvent(tab, { reason: "work_start" });
  workGate.release();

  const settleWorkRes = await settleWorkPromise;
  await queuedWake;
  assert.equal(settleWorkRes.statusCode, 409, "Settle must conflict when work starts during verification await");
  assert.equal(settleWorkRes.payload.data.committed, false);
  assert.equal(settleWorkRes.payload.data.results[0].code, "CONVERSATION_ACTIVE");
  let rec = h.store.getSnapshot().records.find((r) => r.sessionId === "sess-delayed");
  assert.equal(rec.place, "top");
  assert.equal(rec.pinOrder, 1, "pin must be retained when Settle conflicts on concurrent work");

  // 2. Pending input starts during async saved-target verification -> Settle MUST conflict and retain pin.
  tab.working = false;
  tab.pendingInput = false;
  activeGate = createTestGate();
  const inputGate = activeGate;
  const settleInputPromise = h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "settle", target, expectedRevision: pinnedRev }],
  });
  await inputGate.reached;
  tab.pendingInput = true;
  const queuedInputWake = h.identity.noteTabActivityEvent(tab, { reason: "pending_input" });
  inputGate.release();

  const settleInputRes = await settleInputPromise;
  await queuedInputWake;
  assert.equal(settleInputRes.statusCode, 409, "Settle must conflict when pending input arrives during verification await");
  assert.equal(settleInputRes.payload.data.committed, false);
  assert.equal(settleInputRes.payload.data.results[0].code, "CONVERSATION_ACTIVE");
  rec = h.store.getSnapshot().records.find((r) => r.sessionId === "sess-delayed");
  assert.equal(rec.place, "top");
  assert.equal(rec.pinOrder, 1, "pin must be retained when Settle conflicts on concurrent pending input");

  // 3. Completion serial advances while idle during verification await -> Settle records
  //    the authoritative post-await mark so a delayed wake for that serial cannot resurrect it.
  tab.working = false;
  tab.pendingInput = false;
  tab.completionSerial = 1;
  tab.activityAt = 1_700_000_001_000;
  activeGate = createTestGate();
  const serialGate = activeGate;
  const settleSerialPromise = h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "settle", target, expectedRevision: pinnedRev }],
  });
  await serialGate.reached;
  tab.completionSerial = 2;
  tab.activityAt = 1_700_000_005_000;
  serialGate.release();

  const settleSerialRes = await settleSerialPromise;
  assert.equal(settleSerialRes.statusCode, 200);
  assert.equal(settleSerialRes.payload.data.results[0].record.place, "settled");
  assert.equal(settleSerialRes.payload.data.results[0].record.mark.serial, 2, "Settle mark must reflect post-await completionSerial");
  assert.equal(settleSerialRes.payload.data.results[0].record.mark.at, 1_700_000_005_000);
  const delayedWake = await h.identity.noteTabActivityEvent(tab, { reason: "delayed_turn_done", touchActivityAt: false });
  assert.equal(delayedWake.woken, false);
  assert.equal(h.store.getSnapshot().records.find((r) => r.sessionId === "sess-delayed").place, "settled");
});

test("§5 failed promotion (LOCK_TIMEOUT) stays pending without split identities or stale edits, bounds retries, and recovers cleanly", async (t) => {
  const h = await createTestHarness(t, { bootIdentity: "boot-promo-1" });
  const file1 = path.join(h.sessionsDir, "promo-recover.jsonl");
  const tab1 = h.addTab({ id: "tab-promo-1", sessionFile: file1, sessionId: "sess-promo-1" });
  const transient1 = h.identity.targetForTab(tab1);
  const ctx = h.identity.publicContext();

  // Pin blank tab1 before first save.
  const pin1 = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "pin", target: transient1, expectedRevision: 0 }],
  });
  assert.equal(pin1.statusCode, 200);
  assert.equal(pin1.payload.data.results[0].record.pinOrder, 1);

  // Persist session file on disk and inject LOCK_TIMEOUT for promotion attempts.
  await writeFile(file1, makeSessionContent({ id: "sess-promo-1", cwd: h.projectDir }));
  const origPromote = h.store.promoteTransientToSaved;
  let failRemaining = 3;
  let promoteCalls = 0;
  h.store.promoteTransientToSaved = async (...args) => {
    promoteCalls += 1;
    if (failRemaining > 0) {
      failRemaining -= 1;
      throw Object.assign(new Error("Simulated lock timeout"), { code: "LOCK_TIMEOUT", statusCode: 503 });
    }
    return origPromote(...args);
  };

  // Attempt 1 fails with LOCK_TIMEOUT: MUST NOT set state.saved or split identities.
  const failedAttempt = await h.identity.reconcileTabIdentity(tab1);
  assert.equal(failedAttempt.ok, false);
  assert.equal(failedAttempt.promoted, false);
  assert.equal(failedAttempt.pending, true);
  assert.equal(failedAttempt.code, "LOCK_TIMEOUT");
  assert.equal(h.identity.targetForTab(tab1).kind, "transient", "failed promotion must not prematurely advertise saved target");
  assert.equal(h.identity.targetForTab(tab1).token, transient1.token);
  assert.equal(h.firstSaves.length, 0);

  // Public GET snapshot matches the live transient target (no split/orphan identity).
  const snapPending = await h.httpGet();
  assert.equal(snapPending.statusCode, 200);
  assert.equal(snapPending.payload.data.records.length, 1);
  assert.equal(snapPending.payload.data.records[0].kind, "transient");
  assert.equal(snapPending.payload.data.records[0].token, transient1.token);
  assert.equal(snapPending.payload.data.records[0].pinOrder, 1);

  // While promotion is still blocked, BOTH stale transient edits and premature saved edits
  // MUST be rejected with 409 TARGET_BUSY without splitting or dropping pinOrder.
  const blockedStalePut = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "unpin", target: transient1, expectedRevision: 1 }],
  });
  assert.equal(blockedStalePut.statusCode, 409);
  assert.equal(blockedStalePut.payload.data.committed, false);
  assert.equal(blockedStalePut.payload.data.results[0].code, "TARGET_BUSY");
  assert.equal(h.store.getSnapshot().records[0].pinOrder, 1, "blocked stale transient op must preserve pin");

  const blockedSavedPut = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "settle", target: { kind: "saved", path: file1, sessionId: "sess-promo-1" }, expectedRevision: 0 }],
  });
  assert.equal(blockedSavedPut.statusCode, 409);
  assert.equal(blockedSavedPut.payload.data.committed, false);
  assert.equal(blockedSavedPut.payload.data.results[0].code, "TARGET_BUSY");
  assert.equal(h.store.getSnapshot().records.length, 1, "premature saved op must not create split saved record");
  assert.equal(h.store.getSnapshot().records[0].pinOrder, 1);

  // Recovery: next reconciliation retries (not fast-pathed!) and persists promotion atomically.
  const recovered = await h.identity.reconcileTabIdentity(tab1);
  assert.equal(recovered.ok, true);
  assert.equal(recovered.promoted, true);
  assert.equal(recovered.target.kind, "saved");
  assert.equal(recovered.target.sessionId, "sess-promo-1");
  assert.equal(h.identity.targetForTab(tab1).kind, "saved");
  assert.equal(h.identity.targetForTab(tab1).sessionId, "sess-promo-1");
  assert.equal(h.firstSaves.length, 1);

  // Public GET snapshot now exposes only the promoted saved record with pinOrder: 1 (zero orphan transient).
  const snapRecovered = await h.httpGet();
  assert.equal(snapRecovered.statusCode, 200);
  assert.equal(snapRecovered.payload.data.records.length, 1);
  assert.equal(snapRecovered.payload.data.records[0].kind, "saved");
  assert.equal(snapRecovered.payload.data.records[0].sessionId, "sess-promo-1");
  assert.equal(snapRecovered.payload.data.records[0].pinOrder, 1);
  assert.equal(snapRecovered.payload.data.records.some((r) => r.kind === "transient"), false);

  // Stale transient write after recovery returns 409 IDENTITY_PROMOTED with promotedTo + currentState.
  const staleAfterRecovery = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "unpin", target: transient1, expectedRevision: 1 }],
  });
  assert.equal(staleAfterRecovery.statusCode, 409);
  assert.equal(staleAfterRecovery.payload.data.results[0].code, "IDENTITY_PROMOTED");
  assert.equal(staleAfterRecovery.payload.data.results[0].promotedTo.kind, "saved");
  assert.equal(staleAfterRecovery.payload.data.results[0].promotedTo.sessionId, "sess-promo-1");
  assert.equal(staleAfterRecovery.payload.data.results[0].currentState.pinOrder, 1);

  // Bounded retries: persistent LOCK_TIMEOUT stops hammering the store after cap, then recovers after cooldown.
  const file2 = path.join(h.sessionsDir, "promo-bounded.jsonl");
  const tab2 = h.addTab({ id: "tab-promo-2", sessionFile: file2, sessionId: "sess-promo-2" });
  const transient2 = h.identity.targetForTab(tab2);
  await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "pin", target: transient2, expectedRevision: 0 }],
  });
  await writeFile(file2, makeSessionContent({ id: "sess-promo-2", cwd: h.projectDir }));
  failRemaining = 100;
  promoteCalls = 0;
  for (let i = 0; i < 8; i += 1) {
    await h.identity.reconcileTabIdentity(tab2);
  }
  assert.equal(promoteCalls, 5, "promotion retries must be bounded when lock timeouts persist");
  assert.equal(h.identity.targetForTab(tab2).kind, "transient");

  // Once cooldown elapses and lock clears, recovery succeeds on the next reconcile.
  failRemaining = 0;
  h.advanceClock(10_000);
  const tab2Recovered = await h.identity.reconcileTabIdentity(tab2);
  assert.equal(tab2Recovered.ok, true);
  assert.equal(tab2Recovered.promoted, true);
  assert.equal(h.identity.targetForTab(tab2).kind, "saved");
  assert.equal(h.identity.targetForTab(tab2).sessionId, "sess-promo-2");

  // Replacement clears pending promotion so successor never inherits predecessor state.
  const file3 = path.join(h.sessionsDir, "promo-replace.jsonl");
  const tab3 = h.addTab({ id: "tab-promo-3", sessionFile: file3, sessionId: "sess-promo-3" });
  await writeFile(file3, makeSessionContent({ id: "sess-promo-3", cwd: h.projectDir }));
  failRemaining = 1;
  const tab3Failed = await h.identity.reconcileTabIdentity(tab3);
  assert.equal(tab3Failed.pending, true);
  const cap3 = h.identity.beginInPlaceReplacement(tab3);
  await h.identity.completeInPlaceReplacement(tab3, cap3, { cancelled: false, followUpStateOk: false });
  assert.equal(h.identity.targetForTab(tab3), null);
  assert.equal(h.identity.hasPendingPromotionForTarget({ kind: "saved", path: file3, pathKey: file3, sessionId: "sess-promo-3" }), false);

  // Live ownership loss (tab removed from live map) clears pending promotion without persisting.
  const file4 = path.join(h.sessionsDir, "promo-lost-owner.jsonl");
  const tab4 = h.addTab({ id: "tab-promo-4", sessionFile: file4, sessionId: "sess-promo-4" });
  await writeFile(file4, makeSessionContent({ id: "sess-promo-4", cwd: h.projectDir }));
  failRemaining = 1;
  assert.equal((await h.identity.reconcileTabIdentity(tab4)).pending, true);
  h.tabs.delete(tab4.id);
  const lostOwnerRes = await h.identity.reconcileTabIdentity(tab4);
  assert.equal(lostOwnerRes.ok, false);
  assert.equal(lostOwnerRes.reason, "closed");
  assert.equal(h.identity.hasPendingPromotionForTarget({ kind: "saved", path: file4, pathKey: file4, sessionId: "sess-promo-4" }), false);

  // Activation change while promotion is pending aborts retry and clears pending state.
  const file5 = path.join(h.sessionsDir, "promo-stale-act.jsonl");
  const tab5 = h.addTab({ id: "tab-promo-5", sessionFile: file5, sessionId: "sess-promo-5" });
  await writeFile(file5, makeSessionContent({ id: "sess-promo-5", cwd: h.projectDir }));
  failRemaining = 1;
  assert.equal((await h.identity.reconcileTabIdentity(tab5)).pending, true);
  const origGetStatus = h.store.getStatus;
  h.store.getStatus = () => ({ ...origGetStatus(), activationGeneration: ctx.activationGeneration + 1 });
  const staleActRes = await h.identity.reconcileTabIdentity(tab5);
  h.store.getStatus = origGetStatus;
  assert.equal(staleActRes.ok, false);
  assert.equal(staleActRes.reason, "stale_activation");
  assert.equal(h.identity.hasPendingPromotionForTarget({ kind: "saved", path: file5, pathKey: file5, sessionId: "sess-promo-5" }), false);

  // Ordinary degraded tabs must still work (first save notifies history without crashing).
  const degDir = await makeTempDir("webui-sidebar-degraded-unit-");
  t.after(() => rm(degDir, { recursive: true, force: true }));
  const degAgent = path.join(degDir, "agent");
  const degSessions = path.join(degDir, "sessions");
  const degProject = path.join(degDir, "project");
  await mkdir(degAgent, { recursive: true });
  await mkdir(degSessions, { recursive: true });
  await mkdir(degProject, { recursive: true });
  const degStore = createSidebarOrganizationStore({
    agentDir: degAgent,
    profileDir: degAgent,
    sessionRoot: degSessions,
    customDir: true,
    agent: "pi",
    bootIdentity: "boot-deg",
  });
  await mkdir(path.dirname(degStore.getStatus().storageFile), { recursive: true });
  await writeFile(degStore.getStatus().storageFile, "{corrupt json\n", "utf8");
  await degStore.open();
  assert.equal(degStore.getStatus().readOnly, true);

  const degHistory = createSessionHistory({ root: degSessions, customDir: degSessions, findOpen: () => null, resume: () => null });
  const degTabs = new Map();
  const degFirstSaves = [];
  const degIdentity = createSidebarLiveIdentityService({
    store: degStore,
    sessionHistory: degHistory,
    bootIdentity: "boot-deg",
    getTabs: () => degTabs.values(),
    getTabById: (id) => degTabs.get(id) || null,
    tabSessionFile: (tab) => tab.sessionFile,
    tabSessionId: (tab) => tab.sessionId || null,
    onFirstSave: (tab, saved) => degFirstSaves.push({ tabId: tab.id, saved }),
  });
  const degFile = path.join(degSessions, "deg-1.jsonl");
  const degTab = { id: "tab-deg-1", createdAt: new Date().toISOString(), sessionFile: degFile, sessionId: "sess-deg-1" };
  degTabs.set(degTab.id, degTab);
  degIdentity.initTabIdentity(degTab);
  await writeFile(degFile, makeSessionContent({ id: "sess-deg-1", cwd: degProject }));
  const degReconcile = await degIdentity.reconcileTabIdentity(degTab);
  assert.equal(degReconcile.ok, true);
  assert.equal(degIdentity.targetForTab(degTab).kind, "saved");
  assert.equal(degFirstSaves.length, 1);
});

test("R2-1: batch Settle [A, B] rejects A without losing pin when work, input, serial, or identity changes on A while B validation is delayed", async (t) => {
  const scans = [];
  const h = await createTestHarness(t, {
    onFileScan: (file) => scans.push(path.basename(file)),
  });
  const fileA = path.join(h.sessionsDir, "batch-a.jsonl");
  const fileB = path.join(h.sessionsDir, "batch-b.jsonl");
  await writeFile(fileA, makeSessionContent({ id: "sess-batch-a", cwd: h.projectDir }));
  await writeFile(fileB, makeSessionContent({ id: "sess-batch-b", cwd: h.projectDir }));

  const tabA = h.addTab({
    id: "tab-batch-a",
    sessionFile: fileA,
    sessionId: "sess-batch-a",
    identityOptions: { verifiedSaved: { path: fileA, sessionId: "sess-batch-a" } },
  });
  const tabB = h.addTab({
    id: "tab-batch-b",
    sessionFile: fileB,
    sessionId: "sess-batch-b",
    identityOptions: { verifiedSaved: { path: fileB, sessionId: "sess-batch-b" } },
  });
  await h.identity.recordNewLiveTab(tabA);
  await h.identity.recordNewLiveTab(tabB);

  const targetA = h.identity.targetForTab(tabA);
  const targetB = h.identity.targetForTab(tabB);
  const ctx = h.identity.publicContext();

  // Pin A while both A and B are top.
  const revABeforePin = h.store.getSnapshot().records.find((r) => r.sessionId === "sess-batch-a").revision;
  const pinA = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "pin", target: targetA, expectedRevision: revABeforePin }],
  });
  assert.equal(pinA.statusCode, 200);
  const revAPinned = pinA.payload.data.results[0].record.revision;
  assert.equal(pinA.payload.data.results[0].record.pinOrder, 1);

  const origValidate = h.sessionHistory.validateTarget;
  let gateForB = null;
  h.sessionHistory.validateTarget = async (arg) => {
    if (gateForB && arg?.sessionId === "sess-batch-b") {
      const gate = gateForB;
      gateForB = null;
      await gate.wait();
    }
    return origValidate(arg);
  };

  // 1. Sol reproduction: PUT Settle [A, B]; work starts on A while B validation is delayed.
  //    A must conflict with CONVERSATION_ACTIVE keeping pinOrder 1; B settles (partial 200);
  //    queued wake on A must leave A at top WITH pin intact.
  const revB1 = h.store.getSnapshot().records.find((r) => r.sessionId === "sess-batch-b").revision;
  gateForB = createTestGate();
  const workGateB = gateForB;
  const putWorkPromise = h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [
      { action: "settle", target: targetA, expectedRevision: revAPinned },
      { action: "settle", target: targetB, expectedRevision: revB1 },
    ],
  });
  await workGateB.reached;
  tabA.working = true;
  const queuedWakeA = h.identity.noteTabActivityEvent(tabA, { reason: "work_start" });
  workGateB.release();

  const putWorkRes = await putWorkPromise;
  await queuedWakeA;
  assert.equal(putWorkRes.statusCode, 200);
  assert.equal(putWorkRes.payload.data.committed, true);
  assert.equal(putWorkRes.payload.data.partial, true);
  assert.deepEqual(putWorkRes.payload.data.results.map((r) => r.index), [0, 1]);
  assert.equal(putWorkRes.payload.data.results[0].ok, false);
  assert.equal(putWorkRes.payload.data.results[0].code, "CONVERSATION_ACTIVE");
  assert.equal(putWorkRes.payload.data.results[0].currentState.pinOrder, 1);
  assert.equal(putWorkRes.payload.data.results[1].ok, true);
  assert.equal(putWorkRes.payload.data.results[1].record.place, "settled");

  let recA = h.store.getSnapshot().records.find((r) => r.sessionId === "sess-batch-a");
  assert.equal(recA.place, "top");
  assert.equal(recA.pinOrder, 1, "queued wake must not leave pinned A without its pin");
  assert.equal(recA.revision, revAPinned);
  assert.equal(scans.length, 0, "batch settle must not trigger full catalog scans");

  // 2. Pending input arrives on A while B validation is delayed -> partial success for B only, pin preserved on A.
  tabA.working = false;
  tabA.pendingInput = false;
  await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "unsettle", target: targetB, expectedRevision: putWorkRes.payload.data.results[1].record.revision }],
  });
  const revB2 = h.store.getSnapshot().records.find((r) => r.sessionId === "sess-batch-b").revision;
  gateForB = createTestGate();
  const inputGateB = gateForB;
  const putInputPromise = h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [
      { action: "settle", target: targetA, expectedRevision: revAPinned },
      { action: "settle", target: targetB, expectedRevision: revB2 },
    ],
  });
  await inputGateB.reached;
  tabA.pendingInput = true;
  const queuedInputWake = h.identity.noteTabActivityEvent(tabA, { reason: "pending_input" });
  inputGateB.release();

  const putInputRes = await putInputPromise;
  await queuedInputWake;
  assert.equal(putInputRes.statusCode, 200);
  assert.equal(putInputRes.payload.data.partial, true);
  assert.equal(putInputRes.payload.data.results[0].ok, false);
  assert.equal(putInputRes.payload.data.results[0].code, "CONVERSATION_ACTIVE");
  assert.equal(putInputRes.payload.data.results[1].ok, true);
  recA = h.store.getSnapshot().records.find((r) => r.sessionId === "sess-batch-a");
  assert.equal(recA.place, "top");
  assert.equal(recA.pinOrder, 1);

  // 3. Transient target closes while B validation is delayed -> final live identity guard rejects transient with STALE_IDENTITY.
  const tabTransient = h.addTab({ id: "tab-batch-transient" });
  const transientTarget = h.identity.targetForTab(tabTransient);
  await h.identity.recordNewLiveTab(tabTransient);
  await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "unsettle", target: targetB, expectedRevision: putInputRes.payload.data.results[1].record.revision }],
  });
  const revB3 = h.store.getSnapshot().records.find((r) => r.sessionId === "sess-batch-b").revision;
  const revT = h.store.getSnapshot().records.find((r) => r.kind === "transient" && r.token === transientTarget.token).revision;
  gateForB = createTestGate();
  const transientGateB = gateForB;
  const putTransientPromise = h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [
      { action: "pin", target: transientTarget, expectedRevision: revT },
      { action: "settle", target: targetB, expectedRevision: revB3 },
    ],
  });
  await transientGateB.reached;
  tabTransient.closing = true;
  transientGateB.release();

  const putTransientRes = await putTransientPromise;
  assert.equal(putTransientRes.statusCode, 200);
  assert.equal(putTransientRes.payload.data.partial, true);
  assert.equal(putTransientRes.payload.data.results[0].ok, false);
  assert.equal(putTransientRes.payload.data.results[0].code, "STALE_IDENTITY");
  assert.equal(putTransientRes.payload.data.results[1].ok, true);

  // 4. Completion serial advances on idle A while B validation is delayed -> A records post-await mark.
  tabA.working = false;
  tabA.pendingInput = false;
  tabA.completionSerial = 1;
  tabA.activityAt = 1_700_000_001_000;
  await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "unsettle", target: targetB, expectedRevision: putTransientRes.payload.data.results[1].record.revision }],
  });
  const revB4 = h.store.getSnapshot().records.find((r) => r.sessionId === "sess-batch-b").revision;
  gateForB = createTestGate();
  const serialGateB = gateForB;
  const putSerialPromise = h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [
      { action: "settle", target: targetA, expectedRevision: revAPinned },
      { action: "settle", target: targetB, expectedRevision: revB4 },
    ],
  });
  await serialGateB.reached;
  tabA.completionSerial = 4;
  tabA.activityAt = 1_700_000_009_000;
  serialGateB.release();

  const putSerialRes = await putSerialPromise;
  assert.equal(putSerialRes.statusCode, 200);
  assert.equal(putSerialRes.payload.data.partial, false);
  assert.equal(putSerialRes.payload.data.results[0].record.mark.serial, 4);
  assert.equal(putSerialRes.payload.data.results[0].record.mark.at, 1_700_000_009_000);
  const staleWake = await h.identity.noteTabActivityEvent(tabA, { reason: "delayed_turn_done", touchActivityAt: false });
  assert.equal(staleWake.woken, false);
  assert.equal(scans.length, 0);
});

test("R2-2: in-place replacement after failed first-save promotion (LOCK_TIMEOUT) preserves predecessor pin, never gives to successor, and recovers if storage still fails", async (t) => {
  const h = await createTestHarness(t, { bootIdentity: "boot-r2-2" });
  const ctx = h.identity.publicContext();

  const origPromote = h.store.promoteTransientToSaved;
  let failRemaining = 0;
  h.store.promoteTransientToSaved = async (...args) => {
    if (failRemaining > 0) {
      failRemaining -= 1;
      throw Object.assign(new Error("Simulated lock timeout"), { code: "LOCK_TIMEOUT", statusCode: 503 });
    }
    return origPromote(...args);
  };

  // Case A: Pin blank -> save -> promotion LOCK_TIMEOUT -> cancelled replacement preserves pending ->
  //         successful replacement with failed follow-up atomically promotes predecessor pin before detaching.
  const file1 = path.join(h.sessionsDir, "r2-replace-1.jsonl");
  const tab1 = h.addTab({ id: "tab-r2-1", sessionFile: file1, sessionId: "sess-r2-1" });
  const transient1 = h.identity.targetForTab(tab1);
  const pin1 = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "pin", target: transient1, expectedRevision: 0 }],
  });
  assert.equal(pin1.statusCode, 200);
  assert.equal(pin1.payload.data.results[0].record.pinOrder, 1);

  await writeFile(file1, makeSessionContent({ id: "sess-r2-1", cwd: h.projectDir }));
  failRemaining = 1;
  const failed1 = await h.identity.reconcileTabIdentity(tab1);
  assert.equal(failed1.ok, false);
  assert.equal(failed1.pending, true);
  assert.equal(h.identity.targetForTab(tab1).kind, "transient");

  // Cancellation leaves transient identity and pending promotion intact.
  const cancelCap = h.identity.beginInPlaceReplacement(tab1);
  await h.identity.completeInPlaceReplacement(tab1, cancelCap, { cancelled: true });
  assert.equal(h.identity.targetForTab(tab1).token, transient1.token);
  assert.equal(h.identity.hasPendingPromotionForTarget({ kind: "saved", path: file1, pathKey: file1, sessionId: "sess-r2-1" }), true);

  // Successful replacement with failed follow-up get_state (lock now available):
  const cap1 = h.identity.beginInPlaceReplacement(tab1);
  const rep1 = await h.identity.completeInPlaceReplacement(tab1, cap1, { cancelled: false, followUpStateOk: false });
  assert.equal(rep1.ok, true);
  assert.equal(rep1.unresolved, true);
  assert.equal(rep1.preservedPredecessor, true);
  assert.equal(h.identity.targetForTab(tab1), null, "unresolved successor must return null target");

  // Predecessor saved record MUST retain pinOrder: 1; no orphan transient record remains.
  const snap1 = await h.httpGet();
  assert.equal(snap1.statusCode, 200);
  const savedRec1 = snap1.payload.data.records.find((r) => r.kind === "saved" && r.sessionId === "sess-r2-1");
  assert.ok(savedRec1, "predecessor saved record must be promoted and preserved on replacement");
  assert.equal(savedRec1.pinOrder, 1, "predecessor pin must survive replacement after promotion LOCK_TIMEOUT");
  assert.equal(snap1.payload.data.records.some((r) => r.kind === "transient" && r.token === transient1.token), false);

  // Stale edit to gen-1 transient is rejected (409) and never mutates predecessor or successor.
  const staleEdit1 = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "unpin", target: transient1, expectedRevision: 1 }],
  });
  assert.equal(staleEdit1.statusCode, 409);
  assert.equal(staleEdit1.payload.data.results[0].code, "IDENTITY_PROMOTED");

  // Resolve successor to gen-2: must NOT inherit predecessor's pin!
  tab1.sessionFile = undefined;
  tab1.sessionId = null;
  h.identity.noteTabStateUpdated(tab1, { sessionId: null });
  await h.identity.awaitTabPendingWork(tab1);
  const succ1 = h.identity.targetForTab(tab1);
  assert.equal(succ1.kind, "transient");
  assert.equal(succ1.generation, 2);
  assert.equal(h.store.getSnapshot().records.find((r) => r.kind === "transient" && r.token === succ1.token)?.pinOrder, undefined);

  // Case B: Storage STILL transiently fails with LOCK_TIMEOUT during completeInPlaceReplacement!
  //         Must hold recoverable evidence, never delete transient pin, never give to successor,
  //         block premature saved edits with TARGET_BUSY, reject stale gen-1 edits, and converge once lock clears.
  const file2 = path.join(h.sessionsDir, "r2-replace-2.jsonl");
  const file2Succ = path.join(h.sessionsDir, "r2-replace-2-succ.jsonl");
  const tab2 = h.addTab({ id: "tab-r2-2", sessionFile: file2, sessionId: "sess-r2-2" });
  const transient2 = h.identity.targetForTab(tab2);
  const pin2 = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "pin", target: transient2, expectedRevision: 0 }],
  });
  assert.equal(pin2.statusCode, 200);
  const pinOrder2 = pin2.payload.data.results[0].record.pinOrder;

  await writeFile(file2, makeSessionContent({ id: "sess-r2-2", cwd: h.projectDir }));
  await writeFile(file2Succ, makeSessionContent({ id: "sess-r2-2-succ", cwd: h.projectDir }));
  failRemaining = 4; // Fails reconcile (1), fails replacement promote (2), fails blocked saved PUT retry (3), fails blocked transient PUT retry (4)
  assert.equal((await h.identity.reconcileTabIdentity(tab2)).pending, true);

  const cap2 = h.identity.beginInPlaceReplacement(tab2);
  tab2.sessionFile = file2Succ;
  tab2.sessionId = "sess-r2-2-succ";
  const rep2 = await h.identity.completeInPlaceReplacement(tab2, cap2, { cancelled: false, followUpStateOk: true });
  assert.equal(rep2.ok, true);
  assert.equal(rep2.unresolved, false);
  assert.equal(h.identity.targetForTab(tab2).kind, "saved");
  assert.equal(h.identity.targetForTab(tab2).sessionId, "sess-r2-2-succ");

  // Successor MUST NOT inherit predecessor pin.
  const succ2Rec = h.store.getSnapshot().records.find((r) => r.sessionId === "sess-r2-2-succ");
  assert.equal(succ2Rec?.pinOrder, undefined, "successor must never inherit predecessor pin");
  assert.equal(succ2Rec?.place, "top");

  // Predecessor transient record MUST NOT have been deleted while promotion is transiently failing!
  const heldTransient2 = h.store.getSnapshot().records.find((r) => r.kind === "transient" && r.token === transient2.token);
  assert.ok(heldTransient2, "predecessor transient pin must not be deleted when promotion transiently fails");
  assert.equal(heldTransient2.pinOrder, pinOrder2);

  // Premature edit on predecessor saved target while still blocked -> 409 TARGET_BUSY, no split saved record.
  const busySavedPut = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "settle", target: { kind: "saved", path: file2, sessionId: "sess-r2-2" }, expectedRevision: 0 }],
  });
  assert.equal(busySavedPut.statusCode, 409);
  assert.equal(busySavedPut.payload.data.results[0].code, "TARGET_BUSY");

  // Stale edit on old gen-1 transient while still blocked -> 409 rejection, pin intact.
  const stalePut2 = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "unpin", target: transient2, expectedRevision: 1 }],
  });
  assert.equal(stalePut2.statusCode, 409);
  assert.equal(stalePut2.payload.data.results[0].code, "STALE_IDENTITY");
  assert.equal(h.store.getSnapshot().records.find((r) => r.token === transient2.token)?.pinOrder, pinOrder2);

  // Lock clears (failRemaining is now 0): subsequent reconcile or HTTP PUT converges atomically!
  h.advanceClock(10_000);
  await h.identity.reconcileTabIdentity(tab2);
  const convergedSnap = await h.httpGet();
  const pred2Rec = convergedSnap.payload.data.records.find((r) => r.kind === "saved" && r.sessionId === "sess-r2-2");
  assert.ok(pred2Rec, "recoverable predecessor evidence must converge to saved record once storage recovers");
  assert.equal(pred2Rec.pinOrder, pinOrder2, "recovered predecessor must keep exact pinOrder");
  assert.equal(convergedSnap.payload.data.records.some((r) => r.kind === "transient" && r.token === transient2.token), false);
  assert.equal(h.store.getSnapshot().records.find((r) => r.sessionId === "sess-r2-2-succ")?.pinOrder, undefined);

  // Case C: Activation change while detached predecessor evidence is pending prunes evidence without promoting into new activation.
  const file3 = path.join(h.sessionsDir, "r2-replace-3.jsonl");
  const tab3 = h.addTab({ id: "tab-r2-3", sessionFile: file3, sessionId: "sess-r2-3" });
  const transient3 = h.identity.targetForTab(tab3);
  await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "pin", target: transient3, expectedRevision: 0 }],
  });
  await writeFile(file3, makeSessionContent({ id: "sess-r2-3", cwd: h.projectDir }));
  failRemaining = 2;
  assert.equal((await h.identity.reconcileTabIdentity(tab3)).pending, true);
  const cap3 = h.identity.beginInPlaceReplacement(tab3);
  await h.identity.completeInPlaceReplacement(tab3, cap3, { cancelled: false, followUpStateOk: false });
  assert.equal(h.identity.hasPendingPromotionForTarget({ kind: "saved", path: file3, pathKey: file3, sessionId: "sess-r2-3" }), true);

  const origGetStatus = h.store.getStatus;
  h.store.getStatus = () => ({ ...origGetStatus(), activationGeneration: ctx.activationGeneration + 1 });
  assert.equal(h.identity.hasPendingPromotionForTarget({ kind: "saved", path: file3, pathKey: file3, sessionId: "sess-r2-3" }), false);
  h.store.getStatus = origGetStatus;
});

test("R2-3: failed startup rebind retains and retries verified rebind across saved, blank, and blank-to-saved retained tabs without STALE_IDENTITY, record loss, or busy loops", async (t) => {
  const h = await createTestHarness(t, { bootIdentity: "boot-r2-3-a" });
  const ctx1 = h.identity.publicContext();

  const fileSaved = path.join(h.sessionsDir, "ret-saved.jsonl");
  const fileLaterSaved = path.join(h.sessionsDir, "ret-later.jsonl");
  const fileUnrelated = path.join(h.sessionsDir, "ret-unrelated.jsonl");
  await writeFile(fileUnrelated, makeSessionContent({ id: "sess-ret-unrelated", cwd: h.projectDir }));

  // Boot 1: pin 3 tabs that will be retained across supervised restart, 1 orphan blank tab, and 1 unrelated saved row.
  const tabSaved1 = h.addTab({ id: "tab-ret-saved", sessionFile: fileSaved, sessionId: "sess-ret-saved" });
  const tabBlank1 = h.addTab({ id: "tab-ret-blank" });
  const tabLater1 = h.addTab({ id: "tab-ret-later", sessionFile: fileLaterSaved, sessionId: "sess-ret-later" });
  const tabOrphan1 = h.addTab({ id: "tab-ret-orphan" });

  const keySaved = h.identity.supervisorMetadataFields(tabSaved1).conversationKey;
  const keyBlank = h.identity.supervisorMetadataFields(tabBlank1).conversationKey;
  const keyLater = h.identity.supervisorMetadataFields(tabLater1).conversationKey;
  const keyOrphan = h.identity.supervisorMetadataFields(tabOrphan1).conversationKey;

  const pinBoot1 = await h.httpPut({
    boot: ctx1.boot,
    catalogId: ctx1.catalogId,
    workspaceId: ctx1.workspaceId,
    activationGeneration: ctx1.activationGeneration,
    actions: [
      { action: "pin", target: h.identity.targetForTab(tabSaved1), expectedRevision: 0 },
      { action: "pin", target: h.identity.targetForTab(tabBlank1), expectedRevision: 0 },
      { action: "pin", target: h.identity.targetForTab(tabLater1), expectedRevision: 0 },
      { action: "pin", target: h.identity.targetForTab(tabOrphan1), expectedRevision: 0 },
      { action: "pin", target: { kind: "saved", path: fileUnrelated, sessionId: "sess-ret-unrelated" }, expectedRevision: 0 },
    ],
  });
  assert.equal(pinBoot1.statusCode, 200);

  // During restart, tabSaved1 has already persisted its file on disk; tabBlank1 and tabLater1 are still blank.
  await writeFile(fileSaved, makeSessionContent({ id: "sess-ret-saved", cwd: h.projectDir }));

  // Boot 2 opens the same persisted store on disk.
  let clock2 = 1_700_000_100_000;
  const store2 = createSidebarOrganizationStore({
    agentDir: h.agentDir,
    profileDir: h.agentDir,
    sessionRoot: h.sessionsDir,
    customDir: true,
    agent: "pi",
    bootIdentity: "boot-r2-3-b",
    now: () => clock2,
  });
  await store2.open();

  const origRebind = store2.rebindRetainedTabs;
  let rebindCalls = 0;
  let failRebindRemaining = 10;
  store2.rebindRetainedTabs = async (...args) => {
    rebindCalls += 1;
    if (failRebindRemaining > 0) {
      failRebindRemaining -= 1;
      throw Object.assign(new Error("Simulated startup rebind LOCK_TIMEOUT"), { code: "LOCK_TIMEOUT", statusCode: 503 });
    }
    return origRebind(...args);
  };

  const tabs2 = new Map();
  const firstSaves2 = [];
  const id2 = createSidebarLiveIdentityService({
    store: store2,
    sessionHistory: h.sessionHistory,
    bootIdentity: "boot-r2-3-b",
    getTabs: () => tabs2.values(),
    getTabById: (id) => tabs2.get(id) || null,
    tabSessionFile: (tab) => tab.sessionFile,
    tabSessionId: (tab) => tab.sessionId || null,
    onFirstSave: (tab, saved) => firstSaves2.push({ tabId: tab.id, saved }),
    now: () => clock2,
  });
  const http2 = createSidebarOrganizationHttpService({
    store: store2,
    sessionHistory: h.sessionHistory,
    identityService: id2,
  });
  const http2Put = (body) => {
    const raw = JSON.stringify(body);
    return http2.handlePut({ headers: { "content-type": "application/json" } }, raw, Buffer.byteLength(raw, "utf8"));
  };
  const http2Get = () => http2.handleGet(new URL("http://127.0.0.1/api/session-organization"));

  const tabSaved2 = { id: "tab-ret-saved", createdAt: tabSaved1.createdAt, sessionFile: fileSaved, sessionId: "sess-ret-saved" };
  const tabBlank2 = { id: "tab-ret-blank", createdAt: tabBlank1.createdAt };
  const tabLater2 = { id: "tab-ret-later", createdAt: tabLater1.createdAt, sessionFile: fileLaterSaved, sessionId: "sess-ret-later" };
  for (const tab of [tabSaved2, tabBlank2, tabLater2]) tabs2.set(tab.id, tab);
  id2.initTabIdentity(tabSaved2, { restoredConversationKey: keySaved, restoredGeneration: 1, preserveUndecided: true });
  id2.initTabIdentity(tabBlank2, { restoredConversationKey: keyBlank, restoredGeneration: 1, preserveUndecided: true });
  id2.initTabIdentity(tabLater2, { restoredConversationKey: keyLater, restoredGeneration: 1, preserveUndecided: true });

  // Startup rebind fails with LOCK_TIMEOUT (attempt 1).
  await id2.reconcileStartupTabs([tabSaved2, tabBlank2, tabLater2], { restoredFromSupervisor: true });
  assert.equal(rebindCalls, 1);
  assert.equal(id2.targetForTab(tabSaved2).kind, "transient", "failed startup rebind must not split saved identity");

  // Create a new unrelated boot-2 blank tab and pin it; it must survive the later rebind retry!
  const tabNew2 = { id: "tab-new-boot2", createdAt: new Date(clock2).toISOString() };
  tabs2.set(tabNew2.id, tabNew2);
  id2.initTabIdentity(tabNew2);
  const ctx2 = id2.publicContext();
  const pinNew2 = await http2Put({
    boot: ctx2.boot,
    catalogId: ctx2.catalogId,
    workspaceId: ctx2.workspaceId,
    activationGeneration: ctx2.activationGeneration,
    actions: [{ action: "pin", target: id2.targetForTab(tabNew2), expectedRevision: 0 }],
  });
  assert.equal(pinNew2.statusCode, 200);

  // While rebind is still blocked:
  // 1. Premature PUT on tabSaved2's saved identity returns 409 TARGET_BUSY (no split record).
  const busySaved = await http2Put({
    boot: ctx2.boot,
    catalogId: ctx2.catalogId,
    workspaceId: ctx2.workspaceId,
    activationGeneration: ctx2.activationGeneration,
    actions: [{ action: "settle", target: { kind: "saved", path: fileSaved, sessionId: "sess-ret-saved" }, expectedRevision: 0 }],
  });
  assert.equal(busySaved.statusCode, 409);
  assert.equal(busySaved.payload.data.results[0].code, "TARGET_BUSY");

  // 2. PUT on tabBlank2's boot-2 transient returns 409 TARGET_BUSY (not permanent STALE_IDENTITY).
  const busyBlank = await http2Put({
    boot: ctx2.boot,
    catalogId: ctx2.catalogId,
    workspaceId: ctx2.workspaceId,
    activationGeneration: ctx2.activationGeneration,
    actions: [{ action: "unpin", target: id2.targetForTab(tabBlank2), expectedRevision: 1 }],
  });
  assert.equal(busyBlank.statusCode, 409);
  assert.equal(busyBlank.payload.data.results[0].code, "TARGET_BUSY");

  // 3. Repeated reconciliations are bounded (no busy loop).
  for (let i = 0; i < 10; i += 1) {
    const r = await id2.reconcileTabIdentity(tabSaved2);
    assert.notEqual(r.code, "STALE_IDENTITY", "must never fail with STALE_IDENTITY against old-boot stored transient");
    assert.equal(r.pending, true);
  }
  assert.equal(rebindCalls, 5, "startup rebind retries must be bounded by attempt cap within cooldown");

  // Before lock clears, tabLater2 saves its first file on disk (blank -> saved transition while rebind pending!).
  await writeFile(fileLaterSaved, makeSessionContent({ id: "sess-ret-later", cwd: h.projectDir }));

  // Lock clears and cooldown elapses -> ordinary reconcileTabIdentity converges ALL retained tabs cleanly!
  failRebindRemaining = 0;
  clock2 += 10_000;
  const converged = await id2.reconcileTabIdentity(tabSaved2);
  assert.equal(converged.ok, true);
  assert.equal(converged.promoted, true);
  assert.equal(id2.targetForTab(tabSaved2).kind, "saved");
  assert.equal(id2.targetForTab(tabSaved2).sessionId, "sess-ret-saved");
  assert.equal(id2.targetForTab(tabLater2).kind, "saved");
  assert.equal(id2.targetForTab(tabLater2).sessionId, "sess-ret-later");
  assert.ok(firstSaves2.some((ev) => ev.tabId === "tab-ret-later" && ev.saved.sessionId === "sess-ret-later"));

  const snap2 = await http2Get();
  assert.equal(snap2.statusCode, 200);
  const recs2 = snap2.payload.data.records;
  assert.equal(recs2.find((r) => r.kind === "saved" && r.sessionId === "sess-ret-saved")?.pinOrder, 1);
  assert.equal(recs2.find((r) => r.kind === "transient" && r.token === keyBlank)?.boot, "boot-r2-3-b");
  assert.equal(recs2.find((r) => r.kind === "transient" && r.token === keyBlank)?.pinOrder, 2);
  assert.equal(recs2.find((r) => r.kind === "saved" && r.sessionId === "sess-ret-later")?.pinOrder, 3);
  assert.equal(recs2.some((r) => r.token === keyOrphan), false, "unmatched old-boot orphan must be dropped on convergence");
  assert.equal(recs2.find((r) => r.kind === "saved" && r.sessionId === "sess-ret-unrelated")?.pinOrder, 5, "unrelated saved record preserved");
  assert.ok(recs2.some((r) => r.kind === "transient" && r.token === id2.targetForTab(tabNew2).token && r.boot === "boot-r2-3-b"), "new boot-2 tab preserved");

  // Subsequent HTTP PUT on rebound blank tab2 and promoted saved tab1 both succeed cleanly!
  const unpinBlank2 = await http2Put({
    boot: ctx2.boot,
    catalogId: ctx2.catalogId,
    workspaceId: ctx2.workspaceId,
    activationGeneration: ctx2.activationGeneration,
    actions: [{ action: "unpin", target: id2.targetForTab(tabBlank2), expectedRevision: 1 }],
  });
  assert.equal(unpinBlank2.statusCode, 200);
  assert.equal(unpinBlank2.payload.data.results[0].record.pinOrder, null);

  const savedRecRev = recs2.find((r) => r.kind === "saved" && r.sessionId === "sess-ret-saved").revision;
  const unpinSaved2 = await http2Put({
    boot: ctx2.boot,
    catalogId: ctx2.catalogId,
    workspaceId: ctx2.workspaceId,
    activationGeneration: ctx2.activationGeneration,
    actions: [{ action: "unpin", target: id2.targetForTab(tabSaved2), expectedRevision: savedRecRev }],
  });
  assert.equal(unpinSaved2.statusCode, 200);
  assert.equal(unpinSaved2.payload.data.results[0].record.pinOrder, null);

  // Activation change while startup rebind is pending must abort and clear pending rebind without touching store.
  const store3 = createSidebarOrganizationStore({
    agentDir: h.agentDir,
    profileDir: h.agentDir,
    sessionRoot: h.sessionsDir,
    customDir: true,
    agent: "pi",
    bootIdentity: "boot-r2-3-c",
    now: () => clock2,
  });
  await store3.open();
  let store3RebindCalls = 0;
  store3.rebindRetainedTabs = async () => {
    store3RebindCalls += 1;
    throw Object.assign(new Error("Simulated LOCK_TIMEOUT"), { code: "LOCK_TIMEOUT", statusCode: 503 });
  };
  const tabs3 = new Map();
  const id3 = createSidebarLiveIdentityService({
    store: store3,
    sessionHistory: h.sessionHistory,
    bootIdentity: "boot-r2-3-c",
    getTabs: () => tabs3.values(),
    getTabById: (id) => tabs3.get(id) || null,
    tabSessionFile: (tab) => tab.sessionFile,
    tabSessionId: (tab) => tab.sessionId || null,
    now: () => clock2,
  });
  const tabBlank3 = { id: "tab-ret-blank", createdAt: tabBlank1.createdAt };
  tabs3.set(tabBlank3.id, tabBlank3);
  id3.initTabIdentity(tabBlank3, { restoredConversationKey: keyBlank, restoredGeneration: 1, preserveUndecided: true });
  await id3.reconcileStartupTabs([tabBlank3], { restoredFromSupervisor: true });
  assert.equal(store3RebindCalls, 1);

  const origStatus3 = store3.getStatus;
  store3.getStatus = () => ({ ...origStatus3(), activationGeneration: origStatus3().activationGeneration + 1 });
  const staleAct3 = await id3.reconcileTabIdentity(tabBlank3);
  store3.getStatus = origStatus3;
  assert.equal(staleAct3.ok, false);
  assert.equal(staleAct3.reason, "stale_activation");
  assert.equal(store3RebindCalls, 1, "stale activation must not call rebindRetainedTabs again");

  // Degraded read-only store at startup still permits retained saved and blank tabs without crashing or busy-looping.
  const degDir = await makeTempDir("webui-sidebar-rebind-deg-");
  t.after(() => rm(degDir, { recursive: true, force: true }));
  const degAgent = path.join(degDir, "agent");
  const degSessions = path.join(degDir, "sessions");
  const degProject = path.join(degDir, "project");
  await mkdir(degAgent, { recursive: true });
  await mkdir(degSessions, { recursive: true });
  await mkdir(degProject, { recursive: true });
  const degStore = createSidebarOrganizationStore({
    agentDir: degAgent,
    profileDir: degAgent,
    sessionRoot: degSessions,
    customDir: true,
    agent: "pi",
    bootIdentity: "boot-deg-rebind",
  });
  await mkdir(path.dirname(degStore.getStatus().storageFile), { recursive: true });
  await writeFile(degStore.getStatus().storageFile, "{corrupt json\n", "utf8");
  await degStore.open();
  assert.equal(degStore.getStatus().readOnly, true);
  const degHistory = createSessionHistory({ root: degSessions, customDir: degSessions, findOpen: () => null, resume: () => null });
  const degTabs = new Map();
  const degFirstSaves = [];
  const degId = createSidebarLiveIdentityService({
    store: degStore,
    sessionHistory: degHistory,
    bootIdentity: "boot-deg-rebind",
    getTabs: () => degTabs.values(),
    getTabById: (id) => degTabs.get(id) || null,
    tabSessionFile: (tab) => tab.sessionFile,
    tabSessionId: (tab) => tab.sessionId || null,
    onFirstSave: (tab, saved) => degFirstSaves.push({ tabId: tab.id, saved }),
  });
  const degFileSaved = path.join(degSessions, "deg-ret-saved.jsonl");
  const degFileBlank = path.join(degSessions, "deg-ret-blank.jsonl");
  await writeFile(degFileSaved, makeSessionContent({ id: "sess-deg-ret-saved", cwd: degProject }));
  const degTabSaved = { id: "tab-deg-saved", createdAt: new Date().toISOString(), sessionFile: degFileSaved, sessionId: "sess-deg-ret-saved" };
  const degTabBlank = { id: "tab-deg-blank", createdAt: new Date().toISOString(), sessionFile: degFileBlank, sessionId: "sess-deg-ret-blank" };
  degTabs.set(degTabSaved.id, degTabSaved);
  degTabs.set(degTabBlank.id, degTabBlank);
  degId.initTabIdentity(degTabSaved, { restoredConversationKey: "deg-tok-1", restoredGeneration: 1 });
  degId.initTabIdentity(degTabBlank, { restoredConversationKey: "deg-tok-2", restoredGeneration: 1 });
  await degId.reconcileStartupTabs([degTabSaved, degTabBlank], { restoredFromSupervisor: true });
  assert.equal(degId.targetForTab(degTabSaved).kind, "saved");
  assert.equal(degId.targetForTab(degTabBlank).kind, "transient");
  await writeFile(degFileBlank, makeSessionContent({ id: "sess-deg-ret-blank", cwd: degProject }));
  const degBlankRes = await degId.reconcileTabIdentity(degTabBlank);
  assert.equal(degBlankRes.ok, true);
  assert.equal(degId.targetForTab(degTabBlank).kind, "saved");
  assert.equal(degFirstSaves.length, 1);
});

test("Resume owner inspection and recordResumeTab reject mismatched, unverified, closing, replacing, and stale-activation tabs without relabeling", async (t) => {
  const h = await createTestHarness(t);
  const sharedFile = path.join(h.sessionsDir, "shared-resume.jsonl");
  await writeFile(sharedFile, makeSessionContent({ id: "sess-A", cwd: h.projectDir }));

  // 1. Live tab owning verified A: matches A, rejects B, refuses relabeling via recordResumeTab.
  const tabA = h.addTab({
    id: "tab-A",
    sessionFile: sharedFile,
    sessionId: "sess-A",
    identityOptions: { verifiedSaved: { path: sharedFile, sessionId: "sess-A" } },
  });
  await h.identity.recordResumeTab(tabA, { verifiedSaved: { path: sharedFile, sessionId: "sess-A" } });
  const ctx = h.identity.publicContext();
  await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "pin", target: { kind: "saved", path: sharedFile, sessionId: "sess-A" }, expectedRevision: 1 }],
  });
  const revPinned = h.store.getStatus().revision;

  assert.equal(h.identity.inspectLiveOwnerForResume({ path: sharedFile, sessionId: "sess-A" }).status, "match");
  const mismatch = h.identity.inspectLiveOwnerForResume({ path: sharedFile, sessionId: "sess-B" });
  assert.equal(mismatch.status, "mismatch");
  assert.equal(mismatch.code, "SESSION_IDENTITY_MISMATCH");

  const relabelAttempt = await h.identity.recordResumeTab(tabA, {
    verifiedSaved: { path: sharedFile, sessionId: "sess-B" },
  });
  assert.equal(relabelAttempt.ok, false);
  assert.equal(relabelAttempt.code, "IDENTITY_MISMATCH");
  assert.equal(h.identity.targetForTab(tabA).sessionId, "sess-A", "live tab A must never be relabeled to B");
  assert.equal(h.store.getStatus().revision, revPinned, "mismatched recordResumeTab must not advance store revision");
  const records = h.store.getSnapshot().records;
  assert.equal(records.find((r) => r.sessionId === "sess-A")?.pinOrder, 1);
  assert.equal(records.some((r) => r.sessionId === "sess-B"), false);

  // 2. Closing, replacing, and unresolved tabs are rejected by both inspectLiveOwnerForResume and recordResumeTab.
  tabA.closing = true;
  assert.equal(h.identity.inspectLiveOwnerForResume({ path: sharedFile, sessionId: "sess-A" }).status, "conflict");
  assert.equal((await h.identity.recordResumeTab(tabA, { verifiedSaved: { path: sharedFile, sessionId: "sess-A" } })).ok, false);
  tabA.closing = false;

  const captured = h.identity.beginInPlaceReplacement(tabA);
  assert.equal(h.identity.inspectLiveOwnerForResume({ path: sharedFile, sessionId: "sess-A" }).status, "conflict");
  assert.equal((await h.identity.recordResumeTab(tabA, { verifiedSaved: { path: sharedFile, sessionId: "sess-A" } })).code, "TARGET_BUSY");
  await h.identity.completeInPlaceReplacement(tabA, captured, { followUpStateOk: false });
  assert.equal(h.identity.inspectLiveOwnerForResume({ path: sharedFile, sessionId: "sess-A" }).status, "conflict");
  assert.equal((await h.identity.recordResumeTab(tabA, { verifiedSaved: { path: sharedFile, sessionId: "sess-A" } })).code, "UNRESOLVED_SAVED_IDENTITY");
  h.tabs.delete(tabA.id);
  h.identity.clearTab(tabA);

  // 3. Unverified transient tab holding a reserved path (no RPC sessionId) or mismatched RPC sessionId must never match.
  const reservedFile = path.join(h.sessionsDir, "reserved-only.jsonl");
  await writeFile(reservedFile, makeSessionContent({ id: "sess-real", cwd: h.projectDir }));
  const blankTab = h.addTab({ id: "tab-blank-res", sessionFile: reservedFile, sessionId: null });
  const unverified = h.identity.inspectLiveOwnerForResume({ path: reservedFile, sessionId: "sess-real" });
  assert.equal(unverified.status, "conflict");
  assert.equal(unverified.reason, "unverified_owner");

  blankTab.sessionId = "fake-session-mismatched";
  const mismatchedRpc = h.identity.inspectLiveOwnerForResume({ path: reservedFile, sessionId: "sess-real" });
  assert.equal(mismatchedRpc.status, "mismatch");
  assert.equal(mismatchedRpc.reason, "rpc_identity_mismatch");
  const mismatchedRecord = await h.identity.recordResumeTab(blankTab, {
    verifiedSaved: { path: reservedFile, sessionId: "sess-real" },
  });
  assert.equal(mismatchedRecord.ok, false);
  assert.equal(mismatchedRecord.code, "IDENTITY_MISMATCH");

  // Matching verified RPC (before promotion completes) matches with needsReconcile=true.
  blankTab.sessionId = "sess-real";
  const matchedRpc = h.identity.inspectLiveOwnerForResume({ path: reservedFile, sessionId: "sess-real" });
  assert.equal(matchedRpc.status, "match");
  assert.equal(matchedRpc.tab, blankTab);
  assert.equal(matchedRpc.needsReconcile, true);
});

test("contradictory live RPC sessionId is rejected for existing saved and pending-promotion tabs across inspect, recordResumeTab, and reconcileTabIdentity", async (t) => {
  const h = await createTestHarness(t);
  const fileA = path.join(h.sessionsDir, "rpc-contradiction-a.jsonl");
  const fileB = path.join(h.sessionsDir, "rpc-contradiction-b.jsonl");
  await writeFile(fileA, makeSessionContent({ id: "sess-A", cwd: h.projectDir }));
  await writeFile(fileB, makeSessionContent({ id: "sess-B", cwd: h.projectDir }));

  // 1. Existing state.saved with contradictory current RPC sessionId must NEVER match or record.
  const tabSaved = h.addTab({
    id: "tab-saved-rpc",
    sessionFile: fileA,
    sessionId: "sess-A",
    identityOptions: { verifiedSaved: { path: fileA, sessionId: "sess-A" } },
  });
  const okRecord = await h.identity.recordResumeTab(tabSaved, {
    verifiedSaved: { path: fileA, sessionId: "sess-A" },
  });
  assert.equal(okRecord.ok, true);
  const revBefore = h.store.getStatus().revision;

  tabSaved.sessionId = "fake-session-contradictory";
  const inspectedSaved = h.identity.inspectLiveOwnerForResume({ path: fileA, sessionId: "sess-A" });
  assert.equal(inspectedSaved.status, "mismatch");
  assert.equal(inspectedSaved.reason, "rpc_identity_mismatch");
  assert.equal(inspectedSaved.ownerSessionId, "fake-session-contradictory");

  const recWithTarget = await h.identity.recordResumeTab(tabSaved, {
    verifiedSaved: { path: fileA, sessionId: "sess-A" },
  });
  assert.equal(recWithTarget.ok, false);
  assert.equal(recWithTarget.code, "IDENTITY_MISMATCH");

  const recWithoutTarget = await h.identity.recordResumeTab(tabSaved);
  assert.equal(recWithoutTarget.ok, false);
  assert.equal(recWithoutTarget.code, "IDENTITY_MISMATCH");

  // Reconcile must also refuse to relabel an already-saved tab to a different saved identity.
  tabSaved.sessionFile = fileB;
  tabSaved.sessionId = "sess-B";
  const reconcileMismatch = await h.identity.reconcileTabIdentity(tabSaved, { forceValidate: true });
  assert.equal(reconcileMismatch.ok, false);
  assert.equal(reconcileMismatch.code, "IDENTITY_MISMATCH");
  assert.equal(h.identity.targetForTab(tabSaved).sessionId, "sess-A");
  assert.equal(h.store.getStatus().revision, revBefore);

  h.tabs.delete(tabSaved.id);
  h.identity.clearTab(tabSaved);

  // 2. Existing state.pendingPromotion with contradictory current RPC sessionId must NEVER match or promote.
  const tabPending = h.addTab({
    id: "tab-pending-rpc",
    sessionFile: fileA,
    sessionId: "sess-A",
  });
  await h.identity.recordNewLiveTab(tabPending);
  const origPromote = h.store.promoteTransientToSaved;
  h.store.promoteTransientToSaved = async () => {
    throw Object.assign(new Error("Simulated lock timeout"), { code: "LOCK_TIMEOUT", statusCode: 503 });
  };
  const pendingRes = await h.identity.reconcileTabIdentity(tabPending);
  h.store.promoteTransientToSaved = origPromote;
  assert.equal(pendingRes.pending, true);
  assert.equal(h.identity.inspectLiveOwnerForResume({ path: fileA, sessionId: "sess-A" }).status, "match");

  tabPending.sessionId = "sess-contradictory-pending";
  const inspectedPending = h.identity.inspectLiveOwnerForResume({ path: fileA, sessionId: "sess-A" });
  assert.equal(inspectedPending.status, "mismatch");
  assert.equal(inspectedPending.reason, "rpc_identity_mismatch");

  const recPending = await h.identity.recordResumeTab(tabPending, {
    verifiedSaved: { path: fileA, sessionId: "sess-A" },
  });
  assert.equal(recPending.ok, false);
  assert.equal(recPending.code, "IDENTITY_MISMATCH");
  assert.equal(h.identity.targetForTab(tabPending).kind, "transient", "contradictory RPC must not promote pending tab");
});

test("paused Resume recording interrupted by A->B in-place replacement rejects both initiator and joiner with 409 and never leaks A snapshot or tab B", async (t) => {
  const h = await createTestHarness(t);
  const fileA = path.join(h.sessionsDir, "replace-race-a.jsonl");
  const fileB = path.join(h.sessionsDir, "replace-race-b.jsonl");
  await writeFile(fileA, makeSessionContent({ id: "sess-A", cwd: h.projectDir, prompt: "Prompt A" }));
  await writeFile(fileB, makeSessionContent({ id: "sess-B", cwd: h.projectDir, prompt: "Prompt B" }));

  let markRecordingPaused;
  let releaseRecording;
  const recordingPaused = new Promise((resolve) => { markRecordingPaused = resolve; });
  const recordingGate = new Promise((resolve) => { releaseRecording = resolve; });

  const origRecordResume = h.store.recordResumeSavedConversation;
  let interceptOnce = true;
  h.store.recordResumeSavedConversation = async (args) => {
    if (interceptOnce) {
      interceptOnce = false;
      markRecordingPaused();
      await recordingGate;
    }
    return origRecordResume(args);
  };

  let createdTab = null;
  let resumeCalls = 0;
  const history = createSessionHistory({
    root: h.sessionsDir,
    customDir: h.sessionsDir,
    verifyOpenOwner: (verified) => h.identity.inspectLiveOwnerForResume(verified),
    resume: async (entry, { verifiedSaved, beforeLaunch }) => {
      beforeLaunch?.();
      resumeCalls += 1;
      const tab = h.addTab({
        id: `tab-resume-${resumeCalls}`,
        sessionFile: entry.path,
        sessionId: entry.id,
        identityOptions: { verifiedSaved },
      });
      createdTab = tab;
      const rec = await h.identity.recordResumeTab(tab, { verifiedSaved });
      if (rec && rec.ok === false) {
        throw Object.assign(new Error("Resume recording rejected"), { statusCode: 409, code: rec.code });
      }
      return tab;
    },
    onResumed: async ({ tab, verifiedSaved }) => h.identity.recordResumeTab(tab, { verifiedSaved }),
  });
  await history.list();

  // 1. Initiator starts Resume A (with snapshot) and pauses inside recordResumeTab.
  const firstResume = history.resumeSaved({
    sessionPath: fileA,
    sessionId: "sess-A",
    requireCatalog: true,
    source: "sidebar",
    prepareSnapshot: async () => ({ messages: [{ role: "user", content: "Secret snapshot A" }] }),
  });
  await recordingPaused;
  assert.ok(createdTab, "initiator tab should exist while recording is paused");

  // 2. Second caller joins the pending Resume A.
  const secondResume = history.resumeSaved({
    sessionPath: fileA,
    sessionId: "sess-A",
    requireCatalog: true,
    source: "sidebar",
  });

  // 3. Complete an in-place replacement A -> B on the live tab BEFORE recording releases!
  const captured = h.identity.beginInPlaceReplacement(createdTab);
  createdTab.sessionFile = fileB;
  createdTab.sessionId = "sess-B";
  await h.identity.completeInPlaceReplacement(createdTab, captured, { followUpStateOk: true });
  assert.equal(h.identity.targetForTab(createdTab)?.sessionId, "sess-B");

  // 4. Release the paused recording -> BOTH initiator and joiner MUST reject 409,
  //    never return tab B for A, never leak A's snapshot, and leave tab B alive & intact!
  releaseRecording();
  const [res1, res2] = await Promise.allSettled([firstResume, secondResume]);
  assert.equal(res1.status, "rejected", "initiator must reject when tab was replaced during recording");
  assert.equal(res1.reason?.statusCode, 409);
  assert.equal(res2.status, "rejected", "joined Resume must reject when tab was replaced during recording");
  assert.equal(res2.reason?.statusCode, 409);
  assert.equal(resumeCalls, 1);
  assert.equal(h.tabs.get(createdTab.id), createdTab, "live tab B must not be discarded");
  assert.equal(h.identity.targetForTab(createdTab)?.sessionId, "sess-B", "live tab B must not be relabeled to A");

  // 5. Reuse path (onResumed) interrupted by A->B in-place replacement also rejects 409!
  let markReusePaused;
  let releaseReuse;
  const reusePaused = new Promise((resolve) => { markReusePaused = resolve; });
  const reuseGate = new Promise((resolve) => { releaseReuse = resolve; });
  interceptOnce = true;
  h.store.recordResumeSavedConversation = async (args) => {
    if (interceptOnce) {
      interceptOnce = false;
      markReusePaused();
      await reuseGate;
    }
    return origRecordResume(args);
  };
  await history.list();

  const reuseB = history.resumeSaved({
    sessionPath: fileB,
    sessionId: "sess-B",
    requireCatalog: true,
    source: "sidebar",
  });
  await reusePaused;
  const capturedB = h.identity.beginInPlaceReplacement(createdTab);
  createdTab.sessionFile = fileA;
  createdTab.sessionId = "sess-A";
  await h.identity.completeInPlaceReplacement(createdTab, capturedB, { followUpStateOk: true });
  releaseReuse();

  await assert.rejects(reuseB, (err) => err?.statusCode === 409);
});

test("noteTabActivityEvent broadcasts sanitized activity_wake reason only when woken and omits it for ordinary edits", async (t) => {
  const h = await createTestHarness(t);
  const file = path.join(h.sessionsDir, "wake-reason.jsonl");
  await writeFile(file, makeSessionContent({ id: "sess-wake-reason", cwd: h.projectDir }));

  const tab = h.addTab({
    id: "tab-wake-reason",
    sessionFile: file,
    sessionId: "sess-wake-reason",
    identityOptions: { verifiedSaved: { path: file, sessionId: "sess-wake-reason" } },
  });
  await h.identity.recordNewLiveTab(tab);
  const target = h.identity.targetForTab(tab);
  const ctx = h.identity.publicContext();

  // Ordinary Settle PUT broadcasts without an activity_wake reason.
  const revBeforeSettle = h.store.getSnapshot().records.find((r) => r.sessionId === "sess-wake-reason").revision;
  const settleRes = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "settle", target, expectedRevision: revBeforeSettle }],
  });
  assert.equal(settleRes.statusCode, 200);
  const settleEvent = h.events.at(-1);
  assert.equal(settleEvent.type, "webui_session_organization_changed");
  assert.equal(Object.hasOwn(settleEvent, "reason"), false, "ordinary Settle must not emit activity_wake reason");
  assert.deepEqual(
    Object.keys(settleEvent).sort(),
    ["activationGeneration", "boot", "catalogId", "revision", "type", "workspaceId"],
  );

  // Pending input wakes the settled conversation and emits sanitized activity_wake reason only.
  tab.pendingInput = true;
  const eventsBeforePendingWake = h.events.length;
  const pendingWake = await h.identity.noteTabActivityEvent(tab, { reason: "pending_input" });
  assert.equal(pendingWake.woken, true);
  assert.equal(h.events.length, eventsBeforePendingWake + 1);
  const pendingWakeEvent = h.events.at(-1);
  assert.equal(pendingWakeEvent.reason, "activity_wake");
  assert.deepEqual(
    Object.keys(pendingWakeEvent).sort(),
    ["activationGeneration", "boot", "catalogId", "reason", "revision", "type", "workspaceId"],
    "activity_wake broadcast must never include private tab, session, path, or prompt metadata",
  );

  // Repeat activity while already awake skips store write and emits no broadcast.
  const repeatWake = await h.identity.noteTabActivityEvent(tab, { reason: "pending_input" });
  assert.equal(repeatWake.woken, false);
  assert.equal(h.events.length, eventsBeforePendingWake + 1);

  // Ordinary Pin PUT broadcasts without reason.
  tab.pendingInput = false;
  const revAfterWake = h.store.getSnapshot().records.find((r) => r.sessionId === "sess-wake-reason").revision;
  const pinRes = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "pin", target, expectedRevision: revAfterWake }],
  });
  assert.equal(pinRes.statusCode, 200);
  assert.equal(Object.hasOwn(h.events.at(-1), "reason"), false, "ordinary Pin must not emit activity_wake reason");

  // Work start waking a settled conversation also emits sanitized activity_wake reason.
  const revAfterPin = pinRes.payload.data.results[0].record.revision;
  const settleAgain = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "settle", target, expectedRevision: revAfterPin }],
  });
  assert.equal(settleAgain.statusCode, 200);
  tab.working = true;
  const workWake = await h.identity.noteTabActivityEvent(tab, { reason: "work_start" });
  assert.equal(workWake.woken, true);
  assert.equal(h.events.at(-1).reason, "activity_wake");

  // Non-allowlisted reason values passed to broadcastRevision are stripped.
  h.identity.broadcastRevision(999, { reason: "private_detail" });
  assert.equal(Object.hasOwn(h.events.at(-1), "reason"), false);
});

test("already-saved tab notifies once per verified absent->present transition, rejects replacements, and avoids steady-state reads", async (t) => {
  const h = await createTestHarness(t);
  const file = path.join(h.sessionsDir, "reappear-unit.jsonl");
  const originalContent = makeSessionContent({ id: "sess-reappear-1", cwd: h.projectDir, prompt: "Original" });
  await writeFile(file, originalContent);

  let validateCalls = 0;
  const realValidateTarget = h.sessionHistory.validateTarget;
  h.sessionHistory.validateTarget = async (...args) => {
    validateCalls += 1;
    return realValidateTarget(...args);
  };

  const tab = h.addTab({
    id: "tab-reappear-1",
    sessionFile: file,
    sessionId: "sess-reappear-1",
    identityOptions: { verifiedSaved: { path: file, sessionId: "sess-reappear-1" } },
  });

  // Steady-state saved tab: reconcileTabIdentity performs zero disk validations and zero notifications.
  assert.equal(h.identity.isSavedFileObservedAbsent(tab, file), false);
  const steady1 = await h.identity.reconcileTabIdentity(tab);
  assert.equal(steady1.ok, true);
  assert.equal(steady1.reappeared, undefined);
  assert.equal(validateCalls, 0, "steady-state saved tab must not run validateTarget every event");
  assert.equal(h.firstSaves.length, 0);

  // Wrong file path does not mark this saved tab absent.
  assert.equal(h.identity.noteTabSavedFileAbsent(tab, path.join(h.sessionsDir, "other.jsonl")), false);
  assert.equal(h.identity.isSavedFileObservedAbsent(tab, file), false);

  // Removing the file and observing absence marks only the matching saved tab.
  await rm(file);
  assert.equal(h.identity.noteTabSavedFileAbsent(tab, file), true);
  assert.equal(h.identity.isSavedFileObservedAbsent(tab, file), true);

  // Still missing -> does not notify or clear absent flag.
  const whileMissing = await h.identity.reconcileTabIdentity(tab);
  assert.equal(whileMissing.ok, true);
  assert.equal(whileMissing.reappeared, undefined);
  assert.equal(h.identity.isSavedFileObservedAbsent(tab, file), true);
  assert.equal(h.firstSaves.length, 0);

  // Replacement file with different session ID at the same path -> rejected, never bound, no notification.
  await writeFile(file, makeSessionContent({ id: "sess-replacement-2", cwd: h.projectDir, prompt: "Replacement" }));
  const afterReplace = await h.identity.reconcileTabIdentity(tab);
  assert.equal(afterReplace.ok, true);
  assert.equal(afterReplace.reappeared, undefined);
  assert.equal(h.identity.isSavedFileObservedAbsent(tab, file), true);
  assert.equal(h.identity.targetForTab(tab)?.sessionId, "sess-reappear-1");
  assert.equal(h.firstSaves.length, 0);

  // Corrupt / unreadable header at the same path -> rejected, no notification.
  await writeFile(file, "{broken-header\n");
  const afterCorrupt = await h.identity.reconcileTabIdentity(tab);
  assert.equal(afterCorrupt.ok, true);
  assert.equal(afterCorrupt.reappeared, undefined);
  assert.equal(h.identity.isSavedFileObservedAbsent(tab, file), true);
  assert.equal(h.firstSaves.length, 0);

  // Identical file returns (same path + ID) -> concurrent reconcile calls notify exactly once.
  await writeFile(file, originalContent);
  const [c1, c2, c3] = await Promise.all([
    h.identity.reconcileTabIdentity(tab),
    h.identity.reconcileTabIdentity(tab),
    h.identity.reconcileTabIdentity(tab),
  ]);
  assert.equal(c1.ok, true);
  assert.equal(c2.ok, true);
  assert.equal(c3.ok, true);
  assert.equal([c1, c2, c3].filter((res) => res.reappeared === true).length, 1);
  assert.equal(h.firstSaves.length, 1, "verified absent->present transition notifies once despite concurrent calls");
  assert.equal(h.firstSaves[0].saved.sessionId, "sess-reappear-1");
  assert.equal(h.identity.isSavedFileObservedAbsent(tab, file), false);

  // Back in steady state -> zero additional validateTarget calls or notifications.
  const callsAfterReappear = validateCalls;
  const steady2 = await h.identity.reconcileTabIdentity(tab);
  assert.equal(steady2.ok, true);
  assert.equal(validateCalls, callsAfterReappear, "no extra reads once file is verified present again");
  assert.equal(h.firstSaves.length, 1);

  // A second distinct absent->present cycle notifies once more.
  await rm(file);
  assert.equal(h.identity.noteTabSavedFileAbsent(tab, file), true);
  await writeFile(file, originalContent);
  const secondReappear = await h.identity.reconcileTabIdentity(tab);
  assert.equal(secondReappear.reappeared, true);
  assert.equal(h.firstSaves.length, 2);

  // Actual first save on a genuinely unsaved tab: noteTabSavedFileAbsent is a no-op and first save fires once.
  const unsavedFile = path.join(h.sessionsDir, "actual-first-save.jsonl");
  const unsavedTab = h.addTab({
    id: "tab-unsaved-first",
    sessionFile: unsavedFile,
    sessionId: "sess-first-1",
  });
  assert.equal(h.identity.noteTabSavedFileAbsent(unsavedTab, unsavedFile), false);
  await writeFile(unsavedFile, makeSessionContent({ id: "sess-first-1", cwd: h.projectDir, prompt: "First" }));
  await Promise.all([
    h.identity.reconcileTabIdentity(unsavedTab),
    h.identity.reconcileTabIdentity(unsavedTab),
  ]);
  assert.equal(
    h.firstSaves.filter((item) => item.tabId === unsavedTab.id).length,
    1,
    "actual first save notifies exactly once with no duplicate absent->present signal",
  );
});

function extractServerFunction(source, name, { optional = false } = {}) {
  const match = source.match(new RegExp(`(?:^|\\n)((?:async )?function ${name}\\()`));
  if (!match) {
    if (optional) return "";
    assert.fail(`Expected ${name} in bin/pi-webui.mjs`);
  }
  const start = match.index + (match[0].startsWith("\n") ? 1 : 0);
  const rest = source.slice(start + 1);
  const next = rest.match(/\n(?:async )?function [A-Za-z0-9_$]+\(/);
  const end = next ? start + 1 + next.index : source.length;
  return source.slice(start, end);
}

function extractOnFirstSaveCallback(source) {
  const marker = "onFirstSave: (tab, savedTarget) => {";
  const start = source.indexOf(marker);
  assert.ok(start >= 0, "Expected onFirstSave callback in bin/pi-webui.mjs");
  const arrowStart = source.indexOf("(tab, savedTarget) => {", start);
  const braceStart = source.indexOf("{", arrowStart);
  let depth = 0;
  for (let i = braceStart; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(arrowStart, i + 1);
    }
  }
  assert.fail("Unbalanced braces in onFirstSave callback");
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("delayed negative stat across first save, reappearance, and same-path replacement never re-arms absence or double-notifies", async (t) => {
  const dir = await makeTempDir("webui-sidebar-probe-race-");
  t.after(() => rm(dir, { recursive: true, force: true }));

  const agentDir = path.join(dir, "agent");
  const sessionsDir = path.join(dir, "sessions");
  const projectDir = path.join(dir, "project");
  await mkdir(agentDir, { recursive: true });
  await mkdir(sessionsDir, { recursive: true });
  await mkdir(projectDir, { recursive: true });

  const serverPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "bin", "pi-webui.mjs");
  const serverSource = await readFile(serverPath, "utf8");

  const tabs = new Map();
  const historyBumps = [];
  const invalidations = [];
  let validateCalls = 0;
  let statCalls = 0;
  const statQueue = [];

  const sessionHistory = createSessionHistory({
    root: sessionsDir,
    customDir: sessionsDir,
    findOpen: () => null,
    resume: () => null,
  });
  const realValidateTarget = sessionHistory.validateTarget;
  sessionHistory.validateTarget = async (...args) => {
    validateCalls += 1;
    return realValidateTarget(...args);
  };
  const realInvalidate = sessionHistory.invalidate;
  sessionHistory.invalidate = (paths, opts) => {
    invalidations.push(Array.isArray(paths) ? [...paths] : []);
    return realInvalidate(paths, opts);
  };

  const store = createSidebarOrganizationStore({
    agentDir,
    profileDir: agentDir,
    sessionRoot: sessionsDir,
    customDir: true,
    agent: "pi",
    bootIdentity: "boot-probe-race",
  });
  await store.open();

  const deferredStat = (targetPath) => {
    statCalls += 1;
    if (statQueue.length > 0) {
      const gate = statQueue.shift();
      gate.path = targetPath;
      return gate.deferred.promise;
    }
    return stat(targetPath);
  };
  const deferNextStat = () => {
    const entry = { deferred: createDeferred(), path: null };
    statQueue.push(entry);
    return entry;
  };

  const vmContext = vm.createContext({
    console,
    sessionHistory,
    tabs,
    stat: deferredStat,
    sidebarOrganization: null,
    tabRestorableSessionFile: (tab) => tab?.sessionFile || tab?.lastState?.sessionFile || undefined,
    tabSessionId: (tab) => (typeof tab?.lastState?.sessionId === "string" && tab.lastState.sessionId ? tab.lastState.sessionId : null),
    bumpHistoryVersion: (reason) => historyBumps.push(reason),
    scheduleSupervisorMetadataUpdate: () => {},
  });

  vm.runInContext(`
    ${extractServerFunction(serverSource, "nextSavedSessionProbeSeq", { optional: true })}
    ${extractServerFunction(serverSource, "recordVerifiedSavedSessionProbe", { optional: true })}
    ${extractServerFunction(serverSource, "resetTabSavedSessionProbe", { optional: true })}
    ${extractServerFunction(serverSource, "captureSavedSessionProbeIdentity", { optional: true })}
    ${extractServerFunction(serverSource, "savedSessionProbeIdentityMatches", { optional: true })}
    ${extractServerFunction(serverSource, "forgetTabState")}
    ${extractServerFunction(serverSource, "refreshTabSavedSession")}
    ${extractServerFunction(serverSource, "tabHasSavedSession")}
    ${extractServerFunction(serverSource, "noteTabSessionMaybeSaved")}
    globalThis.serverProbe = {
      refreshTabSavedSession,
      tabHasSavedSession,
      forgetTabState,
      noteTabSessionMaybeSaved,
      onFirstSave: ${extractOnFirstSaveCallback(serverSource)},
    };
  `, vmContext);

  const identity = createSidebarLiveIdentityService({
    store,
    sessionHistory,
    bootIdentity: "boot-probe-race",
    getTabs: () => tabs.values(),
    getTabById: (id) => tabs.get(id) || null,
    tabSessionFile: (tab) => tab?.sessionFile || tab?.lastState?.sessionFile || undefined,
    tabSessionId: (tab) => (typeof tab?.lastState?.sessionId === "string" && tab.lastState.sessionId ? tab.lastState.sessionId : null),
    tabIsClosing: (tab) => Boolean(tab?.closing),
    currentTabActivity: () => ({ working: false, pendingInput: false, completionSerial: 0, activityAt: null }),
    isWorkspaceSwitchInProgress: () => false,
    onFirstSave: (tab, savedTarget) => vmContext.serverProbe.onFirstSave(tab, savedTarget),
  });
  vmContext.sidebarOrganization = identity;

  const { refreshTabSavedSession, tabHasSavedSession, forgetTabState, noteTabSessionMaybeSaved } = vmContext.serverProbe;

  function addTab({ id, file, sessionId, verifiedSaved = null }) {
    const tab = {
      id,
      createdAt: "2026-07-01T10:00:00.000Z",
      sessionFile: file,
      lastState: { sessionFile: file, sessionId },
      closing: false,
      inPlaceReplacementInProgress: false,
      transitionGeneration: 0,
    };
    tabs.set(id, tab);
    identity.initTabIdentity(tab, verifiedSaved ? { verifiedSaved } : {});
    return tab;
  }

  // 1. Delayed negative stat across actual first save.
  const firstFile = path.join(sessionsDir, "delayed-first-save.jsonl");
  const firstContent = makeSessionContent({ id: "sess-first-race", cwd: projectDir, prompt: "First race" });
  const firstTab = addTab({ id: "tab-first-race", file: firstFile, sessionId: "sess-first-race" });

  const firstStatGate = deferNextStat();
  const staleFirstProbe = refreshTabSavedSession(firstTab);
  assert.equal(firstStatGate.path, firstFile);
  assert.equal(statCalls, 1);

  await writeFile(firstFile, firstContent);
  const firstReconcile = await identity.reconcileTabIdentity(firstTab);
  assert.equal(firstReconcile.ok, true);
  assert.equal(historyBumps.length, 1, "actual first save notifies once");
  assert.equal(tabHasSavedSession(firstTab, firstFile), true);
  assert.equal(identity.isSavedFileObservedAbsent(firstTab, firstFile), false);

  // Delayed negative stat resolves after onFirstSave replaced the probe.
  firstStatGate.deferred.reject(Object.assign(new Error("ENOENT"), { code: "ENOENT" }));
  assert.equal(await staleFirstProbe, false);
  assert.equal(identity.isSavedFileObservedAbsent(firstTab, firstFile), false, "delayed negative stat after first save must not re-arm absence");
  assert.equal(tabHasSavedSession(firstTab, firstFile), true, "delayed negative stat after first save must not overwrite verified probe");

  // Steady-state follow-up performs zero disk reads, zero extra stat calls, and no duplicate notification.
  const validatesAfterFirst = validateCalls;
  const statsAfterFirst = statCalls;
  noteTabSessionMaybeSaved(firstTab);
  await identity.reconcileTabIdentity(firstTab);
  assert.equal(validateCalls, validatesAfterFirst, "steady-state saved event after first save must not read disk");
  assert.equal(statCalls, statsAfterFirst, "steady-state saved event must not issue extra stat probes");
  assert.equal(historyBumps.length, 1, "next reconciliation after delayed negative stat must not double-notify");

  // A genuine later disappearance after first save IS still observed and later reappearance notifies once.
  await rm(firstFile);
  assert.equal(await refreshTabSavedSession(firstTab), false);
  assert.equal(tabHasSavedSession(firstTab, firstFile), false);
  assert.equal(identity.isSavedFileObservedAbsent(firstTab, firstFile), true);
  await writeFile(firstFile, firstContent);
  const firstLaterReappear = await identity.reconcileTabIdentity(firstTab);
  assert.equal(firstLaterReappear.reappeared, true);
  assert.equal(historyBumps.length, 2);
  assert.equal(tabHasSavedSession(firstTab, firstFile), true);
  assert.equal(identity.isSavedFileObservedAbsent(firstTab, firstFile), false);

  // 2. Delayed negative stat across verified reappearance.
  const reappearFile = path.join(sessionsDir, "delayed-reappear.jsonl");
  const reappearContent = makeSessionContent({ id: "sess-reappear-race", cwd: projectDir, prompt: "Reappear race" });
  await writeFile(reappearFile, reappearContent);
  const reappearTab = addTab({
    id: "tab-reappear-race",
    file: reappearFile,
    sessionId: "sess-reappear-race",
    verifiedSaved: { path: reappearFile, sessionId: "sess-reappear-race" },
  });
  await refreshTabSavedSession(reappearTab);
  assert.equal(tabHasSavedSession(reappearTab, reappearFile), true);

  // Real removal -> observed absent.
  await rm(reappearFile);
  await refreshTabSavedSession(reappearTab);
  assert.equal(tabHasSavedSession(reappearTab, reappearFile), false);
  assert.equal(identity.isSavedFileObservedAbsent(reappearTab, reappearFile), true);

  // Start another probe while absent, then recreate file and complete verified reappearance.
  const reappearStatGate = deferNextStat();
  const staleReappearProbe = refreshTabSavedSession(reappearTab);
  assert.equal(reappearStatGate.path, reappearFile);

  const bumpsBeforeReappear = historyBumps.length;
  await writeFile(reappearFile, reappearContent);
  const reappearRes = await identity.reconcileTabIdentity(reappearTab);
  assert.equal(reappearRes.reappeared, true);
  assert.equal(historyBumps.length, bumpsBeforeReappear + 1, "reappearance notifies once");
  assert.equal(tabHasSavedSession(reappearTab, reappearFile), true);
  assert.equal(identity.isSavedFileObservedAbsent(reappearTab, reappearFile), false);

  // Delayed negative stat resolves after reappearance onFirstSave.
  reappearStatGate.deferred.reject(Object.assign(new Error("ENOENT"), { code: "ENOENT" }));
  assert.equal(await staleReappearProbe, false);
  assert.equal(identity.isSavedFileObservedAbsent(reappearTab, reappearFile), false, "delayed negative stat after reappearance must not re-arm absence");
  assert.equal(tabHasSavedSession(reappearTab, reappearFile), true, "delayed negative stat after reappearance must preserve verified probe");

  const validatesAfterReappear = validateCalls;
  await identity.reconcileTabIdentity(reappearTab);
  assert.equal(validateCalls, validatesAfterReappear, "steady-state reconciliation after reappearance must perform zero disk reads");
  assert.equal(historyBumps.length, bumpsBeforeReappear + 1, "next reconciliation must not double-notify after reappearance");

  // Genuine later disappearance after reappearance is still observed.
  await rm(reappearFile);
  await refreshTabSavedSession(reappearTab);
  assert.equal(tabHasSavedSession(reappearTab, reappearFile), false);
  assert.equal(identity.isSavedFileObservedAbsent(reappearTab, reappearFile), true);
  await writeFile(reappearFile, reappearContent);
  const secondReappear = await identity.reconcileTabIdentity(reappearTab);
  assert.equal(secondReappear.reappeared, true);
  assert.equal(historyBumps.length, bumpsBeforeReappear + 2);

  // 3. Overlapping probes: genuine later disappearance wins regardless of completion order.
  const olderPosGate = deferNextStat();
  const olderPosProbe = refreshTabSavedSession(reappearTab);
  await rm(reappearFile);
  const newerNegGate = deferNextStat();
  const newerNegProbe = refreshTabSavedSession(reappearTab);
  // Older positive resolves first, then newer negative resolves -> must still observe disappearance.
  olderPosGate.deferred.resolve({ isFile: () => true });
  await olderPosProbe;
  newerNegGate.deferred.reject(Object.assign(new Error("ENOENT"), { code: "ENOENT" }));
  await newerNegProbe;
  assert.equal(tabHasSavedSession(reappearTab, reappearFile), false, "genuine later disappearance must not be rejected by an older probe finishing first");
  assert.equal(identity.isSavedFileObservedAbsent(reappearTab, reappearFile), true);

  // Restore and verify reverse completion order (newer negative finishes before older positive).
  await writeFile(reappearFile, reappearContent);
  await identity.reconcileTabIdentity(reappearTab);
  assert.equal(tabHasSavedSession(reappearTab, reappearFile), true);
  const olderPosGate2 = deferNextStat();
  const olderPosProbe2 = refreshTabSavedSession(reappearTab);
  await rm(reappearFile);
  const newerNegGate2 = deferNextStat();
  const newerNegProbe2 = refreshTabSavedSession(reappearTab);
  newerNegGate2.deferred.reject(Object.assign(new Error("ENOENT"), { code: "ENOENT" }));
  await newerNegProbe2;
  olderPosGate2.deferred.resolve({ isFile: () => true });
  await olderPosProbe2;
  assert.equal(tabHasSavedSession(reappearTab, reappearFile), false, "older positive probe finishing after newer negative probe must not clobber absence");
  assert.equal(identity.isSavedFileObservedAbsent(reappearTab, reappearFile), true);

  // 4. Same-path replacement during awaited stat rejects stale negative and stale positive results.
  const samePathFile = path.join(sessionsDir, "same-path-replace.jsonl");
  const samePathV1 = makeSessionContent({ id: "sess-same-1", cwd: projectDir, prompt: "Same path v1" });
  const samePathV2 = makeSessionContent({ id: "sess-same-2", cwd: projectDir, prompt: "Same path v2" });
  await writeFile(samePathFile, samePathV1);
  const sameTab = addTab({
    id: "tab-same-path",
    file: samePathFile,
    sessionId: "sess-same-1",
    verifiedSaved: { path: samePathFile, sessionId: "sess-same-1" },
  });
  await refreshTabSavedSession(sameTab);
  assert.equal(tabHasSavedSession(sameTab, samePathFile), true);

  // Stale negative stat from generation 1 must not arm absence on generation 2 at the same path.
  const replaceNegGate = deferNextStat();
  const staleReplaceNegProbe = refreshTabSavedSession(sameTab);
  const replacement1 = identity.beginInPlaceReplacement(sameTab);
  sameTab.inPlaceReplacementInProgress = true;
  await writeFile(samePathFile, samePathV2);
  forgetTabState(sameTab);
  sameTab.sessionFile = samePathFile;
  sameTab.lastState = { sessionFile: samePathFile, sessionId: "sess-same-2" };
  await identity.completeInPlaceReplacement(sameTab, replacement1, { cancelled: false, followUpStateOk: true });
  sameTab.inPlaceReplacementInProgress = false;
  await refreshTabSavedSession(sameTab);
  assert.equal(tabHasSavedSession(sameTab, samePathFile), true);

  replaceNegGate.deferred.reject(Object.assign(new Error("ENOENT"), { code: "ENOENT" }));
  assert.equal(await staleReplaceNegProbe, false);
  assert.equal(identity.isSavedFileObservedAbsent(sameTab, samePathFile), false, "stale pre-replacement negative stat must not arm absence on same-path successor");
  assert.equal(tabHasSavedSession(sameTab, samePathFile), true);

  // Stale positive stat from generation 2 must not mark an unsaved generation 3 at the same path as saved
  // even when no probe reset occurred (generation + transient identity guard).
  const replacePosGate = deferNextStat();
  const staleReplacePosProbe = refreshTabSavedSession(sameTab);
  const replacement2 = identity.beginInPlaceReplacement(sameTab);
  sameTab.inPlaceReplacementInProgress = true;
  await rm(samePathFile);
  sameTab.savedSessionProbe = null;
  sameTab.sessionFile = samePathFile;
  sameTab.lastState = { sessionFile: samePathFile, sessionId: "sess-same-3" };
  await identity.completeInPlaceReplacement(sameTab, replacement2, { cancelled: false, followUpStateOk: true });
  sameTab.inPlaceReplacementInProgress = false;

  replacePosGate.deferred.resolve({ isFile: () => true });
  assert.equal(await staleReplacePosProbe, false);
  assert.notEqual(tabHasSavedSession(sameTab, samePathFile), true, "stale pre-replacement positive stat must not mark unsaved same-path successor as saved");

  // Same-path sessionId change without forgetTabState also rejects stale results.
  await writeFile(samePathFile, makeSessionContent({ id: "sess-same-3", cwd: projectDir, prompt: "Same path v3" }));
  await identity.reconcileTabIdentity(sameTab);
  assert.equal(tabHasSavedSession(sameTab, samePathFile), true);
  const sidChangeGate = deferNextStat();
  const staleSidProbe = refreshTabSavedSession(sameTab);
  sameTab.lastState = { sessionFile: samePathFile, sessionId: "sess-same-4" };
  sidChangeGate.deferred.reject(Object.assign(new Error("ENOENT"), { code: "ENOENT" }));
  assert.equal(await staleSidProbe, false);
  assert.equal(identity.isSavedFileObservedAbsent(sameTab, samePathFile), false);
  assert.equal(tabHasSavedSession(sameTab, samePathFile), true);
});

test("PR77 R1: stale queued activity wake behind Settle resamples under lock without undoing newer Settle (saved & transient) and preserves genuine wakes and fast path", async (t) => {
  const h = await createTestHarness(t, { bootIdentity: "boot-pr77-r1-wake" });
  const fileA = path.join(h.sessionsDir, "pr77-saved-a.jsonl");
  const fileB = path.join(h.sessionsDir, "pr77-saved-b.jsonl");
  await writeFile(fileA, makeSessionContent({ id: "sess-pr77-a", cwd: h.projectDir }));
  await writeFile(fileB, makeSessionContent({ id: "sess-pr77-b", cwd: h.projectDir }));

  const tabA = h.addTab({
    id: "tab-pr77-a",
    sessionFile: fileA,
    sessionId: "sess-pr77-a",
    identityOptions: { verifiedSaved: { path: fileA, sessionId: "sess-pr77-a" } },
  });
  const tabB = h.addTab({
    id: "tab-pr77-b",
    sessionFile: fileB,
    sessionId: "sess-pr77-b",
    identityOptions: { verifiedSaved: { path: fileB, sessionId: "sess-pr77-b" } },
  });
  const tabTransient = h.addTab({ id: "tab-pr77-transient" });

  await h.identity.recordNewLiveTab(tabA);
  await h.identity.recordNewLiveTab(tabB);
  await h.identity.recordNewLiveTab(tabTransient);

  const targetA = h.identity.targetForTab(tabA);
  const targetB = h.identity.targetForTab(tabB);
  const targetTransient = h.identity.targetForTab(tabTransient);
  const ctx = h.identity.publicContext();

  // Fast path: when tab is unsettled (top) and no store write is in flight,
  // noteTabActivityEvent must skip store lock acquisition entirely.
  let wakeStoreCalls = 0;
  let onWakeStoreCall = null;
  const origWake = h.store.wakeConversationIfStale;
  h.store.wakeConversationIfStale = (...args) => {
    wakeStoreCalls += 1;
    const cb = onWakeStoreCall;
    onWakeStoreCall = null;
    cb?.();
    return origWake(...args);
  };

  tabA.working = true;
  const fastPathEventsBefore = h.events.length;
  const fastPathRes = await h.identity.noteTabActivityEvent(tabA, { reason: "work_start" });
  assert.equal(fastPathRes.ok, true);
  assert.equal(fastPathRes.woken, false);
  assert.equal(fastPathRes.skipped, true, "fast path must skip store wake when unsettled and idle");
  assert.equal(wakeStoreCalls, 0, "fast path must not acquire store lock");
  assert.equal(h.events.length, fastPathEventsBefore, "fast path must not emit broadcast");
  tabA.working = false;

  // Install deterministic validation gate for Settle.
  const origValidate = h.sessionHistory.validateTarget;
  let activeGate = null;
  h.sessionHistory.validateTarget = async (...args) => {
    const gate = activeGate;
    activeGate = null;
    if (gate) await gate.wait();
    return origValidate(...args);
  };

  // 1. Saved target reproduction:
  //    Hold Settle inside async target validation, start work (working=true) so
  //    noteTabActivityEvent queues wakeConversationIfStale behind Settle, then
  //    finish the turn (working=false, completionSerial=2) and release Settle.
  //    Settle commits mark.serial=2; stale queued wake MUST resample and NOT undo Settle.
  tabA.completionSerial = 1;
  tabA.activityAt = 1_700_000_010_000;
  const revA0 = h.store.getSnapshot().records.find((r) => r.sessionId === "sess-pr77-a").revision;

  activeGate = createTestGate();
  const savedSettleGate = activeGate;
  const savedSettlePromise = h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "settle", target: targetA, expectedRevision: revA0 }],
  });
  await savedSettleGate.reached;

  tabA.working = true;
  const savedWakeQueued = new Promise((resolve) => { onWakeStoreCall = resolve; });
  const queuedSavedWorkWake = h.identity.noteTabActivityEvent(tabA, { reason: "work_start" });
  await savedWakeQueued;

  // Finish the turn BEFORE Settle finishes target validation.
  tabA.working = false;
  tabA.completionSerial = 2;
  tabA.activityAt = 1_700_000_020_000;
  const queuedSavedDoneWake = h.identity.noteTabActivityEvent(tabA, { reason: "turn_done" });

  const eventsBeforeRelease = h.events.length;
  savedSettleGate.release();

  const savedSettleRes = await savedSettlePromise;
  const savedWorkWakeRes = await queuedSavedWorkWake;
  const savedDoneWakeRes = await queuedSavedDoneWake;

  assert.equal(savedSettleRes.statusCode, 200);
  assert.equal(savedSettleRes.payload.data.results[0].record.place, "settled");
  assert.equal(savedSettleRes.payload.data.results[0].record.mark.serial, 2);
  assert.equal(savedWorkWakeRes.woken, false, "stale queued work_start wake must not undo newer Settle");
  assert.equal(savedDoneWakeRes.woken, false, "queued turn_done for already-settled serial must not undo Settle");

  let recA = h.store.getSnapshot().records.find((r) => r.sessionId === "sess-pr77-a");
  assert.equal(recA.place, "settled", "saved thread must remain settled after stale queued wake drains");
  assert.equal(recA.revision, savedSettleRes.payload.data.results[0].record.revision, "no spurious record write");
  assert.equal(h.store.getStatus().revision, savedSettleRes.payload.data.revision, "no spurious store revision bump");
  assert.equal(h.events.length, eventsBeforeRelease + 1, "only Settle broadcast should fire, no spurious activity_wake");
  assert.equal(Object.hasOwn(h.events.at(-1), "reason"), false);

  // 2. Positive controls on saved target: genuine later completion, work, and pending input still wake!
  // 2a. Pin while settled so we also verify wake preserves pins on genuine completion.
  const pinSettledA = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "pin", target: targetA, expectedRevision: recA.revision }],
  });
  assert.equal(pinSettledA.statusCode, 200);
  assert.equal(pinSettledA.payload.data.results[0].record.place, "settled");
  const pinOrderA = pinSettledA.payload.data.results[0].record.pinOrder;
  assert.ok(pinOrderA > 0);

  const eventsBeforeLaterDone = h.events.length;
  tabA.completionSerial = 3;
  tabA.activityAt = 1_700_000_030_000;
  const laterDoneRes = await h.identity.noteTabActivityEvent(tabA, { reason: "turn_done" });
  assert.equal(laterDoneRes.woken, true, "genuine later completion must still wake settled thread");
  recA = h.store.getSnapshot().records.find((r) => r.sessionId === "sess-pr77-a");
  assert.equal(recA.place, "top");
  assert.equal(recA.pinOrder, pinOrderA, "genuine wake must preserve pin");
  assert.equal(h.events.length, eventsBeforeLaterDone + 1);
  assert.equal(h.events.at(-1).reason, "activity_wake");

  // 2b. Re-settle, then genuine later work wakes.
  const settleA2 = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "settle", target: targetA, expectedRevision: recA.revision }],
  });
  assert.equal(settleA2.statusCode, 200);
  tabA.working = true;
  const laterWorkRes = await h.identity.noteTabActivityEvent(tabA, { reason: "work_start" });
  assert.equal(laterWorkRes.woken, true, "genuine later work_start must still wake");
  assert.equal(h.store.getSnapshot().records.find((r) => r.sessionId === "sess-pr77-a").place, "top");
  assert.equal(h.events.at(-1).reason, "activity_wake");

  // 2c. Finish work, re-settle, then genuine later pending input wakes.
  tabA.working = false;
  tabA.completionSerial = 4;
  recA = h.store.getSnapshot().records.find((r) => r.sessionId === "sess-pr77-a");
  const settleA3 = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "settle", target: targetA, expectedRevision: recA.revision }],
  });
  assert.equal(settleA3.statusCode, 200);
  tabA.pendingInput = true;
  const laterPendingRes = await h.identity.noteTabActivityEvent(tabA, { reason: "pending_input" });
  assert.equal(laterPendingRes.woken, true, "genuine later pending_input must still wake");
  assert.equal(h.store.getSnapshot().records.find((r) => r.sessionId === "sess-pr77-a").place, "top");
  assert.equal(h.events.at(-1).reason, "activity_wake");
  tabA.pendingInput = false;

  // 3. Transient target reproduction (batch Settle paused on saved target B validation):
  //    Transient tab starts working -> queues wake behind batch Settle -> finishes turn ->
  //    batch Settle releases and settles transient tab with mark.serial=2 ->
  //    stale queued wake MUST NOT undo transient Settle.
  tabTransient.completionSerial = 1;
  tabTransient.activityAt = 1_700_000_040_000;
  const revB0 = h.store.getSnapshot().records.find((r) => r.sessionId === "sess-pr77-b").revision;
  const revT0 = h.store.getSnapshot().records.find((r) => r.kind === "transient" && r.token === targetTransient.token).revision;

  activeGate = createTestGate();
  const transientBatchGate = activeGate;
  const batchSettlePromise = h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [
      { action: "settle", target: targetB, expectedRevision: revB0 },
      { action: "settle", target: targetTransient, expectedRevision: revT0 },
    ],
  });
  await transientBatchGate.reached;

  tabTransient.working = true;
  const transientWakeQueued = new Promise((resolve) => { onWakeStoreCall = resolve; });
  const queuedTransientWake = h.identity.noteTabActivityEvent(tabTransient, { reason: "work_start" });
  await transientWakeQueued;

  // Finish transient turn before validation releases.
  tabTransient.working = false;
  tabTransient.completionSerial = 2;
  tabTransient.activityAt = 1_700_000_050_000;

  const eventsBeforeTransientRelease = h.events.length;
  transientBatchGate.release();

  const batchSettleRes = await batchSettlePromise;
  const transientWakeRes = await queuedTransientWake;

  assert.equal(batchSettleRes.statusCode, 200);
  assert.equal(batchSettleRes.payload.data.results[1].record.place, "settled");
  assert.equal(batchSettleRes.payload.data.results[1].record.mark.serial, 2);
  assert.equal(transientWakeRes.woken, false, "stale queued wake must not undo newer transient Settle");
  const recT = h.store.getSnapshot().records.find((r) => r.kind === "transient" && r.token === targetTransient.token);
  assert.equal(recT.place, "settled");
  assert.equal(recT.revision, batchSettleRes.payload.data.results[1].record.revision);
  assert.equal(h.store.getStatus().revision, batchSettleRes.payload.data.revision);
  assert.equal(h.events.length, eventsBeforeTransientRelease + 1, "no spurious broadcast for transient stale wake");

  // Positive control on transient target: genuine later pending input wakes it.
  tabTransient.pendingInput = true;
  const transientPendingWake = await h.identity.noteTabActivityEvent(tabTransient, { reason: "pending_input" });
  assert.equal(transientPendingWake.woken, true, "genuine later pending_input must wake transient thread");
  assert.equal(
    h.store.getSnapshot().records.find((r) => r.kind === "transient" && r.token === targetTransient.token).place,
    "top",
  );
  assert.equal(h.events.at(-1).reason, "activity_wake");
  tabTransient.pendingInput = false;

  // 4. Stale queued pending_input wake behind Settle (cleared before validation releases) must not undo Settle.
  const revT1 = h.store.getSnapshot().records.find((r) => r.kind === "transient" && r.token === targetTransient.token).revision;
  const revB1 = h.store.getSnapshot().records.find((r) => r.sessionId === "sess-pr77-b").revision;
  await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "unsettle", target: targetB, expectedRevision: revB1 }],
  });
  const revB2 = h.store.getSnapshot().records.find((r) => r.sessionId === "sess-pr77-b").revision;

  activeGate = createTestGate();
  const pendingInputGate = activeGate;
  const pendingBatchSettle = h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [
      { action: "settle", target: targetB, expectedRevision: revB2 },
      { action: "settle", target: targetTransient, expectedRevision: revT1 },
    ],
  });
  await pendingInputGate.reached;

  tabTransient.pendingInput = true;
  const pendingWakeQueued = new Promise((resolve) => { onWakeStoreCall = resolve; });
  const queuedPendingWake = h.identity.noteTabActivityEvent(tabTransient, { reason: "pending_input" });
  await pendingWakeQueued;

  tabTransient.pendingInput = false;
  tabTransient.completionSerial = 3;
  tabTransient.activityAt = 1_700_000_060_000;
  const eventsBeforePendingRelease = h.events.length;
  pendingInputGate.release();

  const pendingBatchRes = await pendingBatchSettle;
  const pendingWakeRes = await queuedPendingWake;
  assert.equal(pendingBatchRes.statusCode, 200);
  assert.equal(pendingBatchRes.payload.data.results[1].record.place, "settled");
  assert.equal(pendingBatchRes.payload.data.results[1].record.mark.serial, 3);
  assert.equal(pendingWakeRes.woken, false, "stale queued pending_input wake must not undo newer Settle");
  assert.equal(
    h.store.getSnapshot().records.find((r) => r.kind === "transient" && r.token === targetTransient.token).place,
    "settled",
  );
  assert.equal(h.events.length, eventsBeforePendingRelease + 1);
});

test("PR77 R1: queued activity wake re-verifies live owner liveness, generation, identity, and activation under serialized write", async (t) => {
  const h = await createTestHarness(t, { bootIdentity: "boot-pr77-r1-stale-owner" });
  const blockerFile = path.join(h.sessionsDir, "pr77-blocker.jsonl");
  const fileClose = path.join(h.sessionsDir, "pr77-close.jsonl");
  const fileRemoved = path.join(h.sessionsDir, "pr77-removed.jsonl");
  const fileGen = path.join(h.sessionsDir, "pr77-gen.jsonl");
  const fileIdent = path.join(h.sessionsDir, "pr77-ident.jsonl");
  const fileIdentOther = path.join(h.sessionsDir, "pr77-ident-other.jsonl");
  const fileSwitch = path.join(h.sessionsDir, "pr77-switch.jsonl");
  const fileAct = path.join(h.sessionsDir, "pr77-act.jsonl");

  await Promise.all([
    writeFile(blockerFile, makeSessionContent({ id: "sess-blocker", cwd: h.projectDir })),
    writeFile(fileClose, makeSessionContent({ id: "sess-close", cwd: h.projectDir })),
    writeFile(fileRemoved, makeSessionContent({ id: "sess-removed", cwd: h.projectDir })),
    writeFile(fileGen, makeSessionContent({ id: "sess-gen", cwd: h.projectDir })),
    writeFile(fileIdent, makeSessionContent({ id: "sess-ident", cwd: h.projectDir })),
    writeFile(fileIdentOther, makeSessionContent({ id: "sess-ident-other", cwd: h.projectDir })),
    writeFile(fileSwitch, makeSessionContent({ id: "sess-switch", cwd: h.projectDir })),
    writeFile(fileAct, makeSessionContent({ id: "sess-act-change", cwd: h.projectDir })),
  ]);

  const blockerTarget = { kind: "saved", path: blockerFile, sessionId: "sess-blocker" };
  const ctx = h.identity.publicContext();

  const origValidate = h.sessionHistory.validateTarget;
  let blockerGate = null;
  h.sessionHistory.validateTarget = async (arg) => {
    if (blockerGate && arg.sessionId === "sess-blocker") {
      const gate = blockerGate;
      blockerGate = null;
      await gate.wait();
    }
    return origValidate(arg);
  };

  let onWakeStoreCall = null;
  const origWake = h.store.wakeConversationIfStale;
  h.store.wakeConversationIfStale = (...args) => {
    const cb = onWakeStoreCall;
    onWakeStoreCall = null;
    cb?.();
    return origWake(...args);
  };

  async function setupSettledSavedTab(id, file, sessionId) {
    const tab = h.addTab({
      id,
      sessionFile: file,
      sessionId,
      identityOptions: { verifiedSaved: { path: file, sessionId } },
    });
    await h.identity.recordResumeTab(tab);
    assert.equal(h.store.getSnapshot().records.find((r) => r.sessionId === sessionId).place, "settled");
    return tab;
  }

  let blockerActionToggle = true;
  async function runWhileBlockerHeld(tab, mutateWhileQueued) {
    const curCtx = h.identity.publicContext();
    const blockerRev = h.store.getSnapshot().records.find((r) => r.sessionId === "sess-blocker")?.revision ?? 0;
    const action = blockerActionToggle ? "pin" : "unpin";
    blockerActionToggle = !blockerActionToggle;

    blockerGate = createTestGate();
    const gate = blockerGate;
    const blockerPromise = h.httpPut({
      boot: curCtx.boot,
      catalogId: curCtx.catalogId,
      workspaceId: curCtx.workspaceId,
      activationGeneration: curCtx.activationGeneration,
      actions: [{ action, target: blockerTarget, expectedRevision: blockerRev }],
    });
    await gate.reached;

    tab.working = true;
    const wakeQueued = new Promise((resolve) => { onWakeStoreCall = resolve; });
    const wakePromise = h.identity.noteTabActivityEvent(tab, { reason: "work_start" });
    await wakeQueued;

    // Mutate live owner state while wake is queued behind the held store write,
    // keeping tab.working === true so only owner verification can reject it.
    await mutateWhileQueued();

    const eventsBeforeRelease = h.events.length;
    gate.release();

    const blockerRes = await blockerPromise;
    const wakeRes = await wakePromise;
    return { blockerRes, wakeRes, eventsAdded: h.events.length - eventsBeforeRelease };
  }

  // 1. Tab begins closing while wake is queued -> must NOT wake settled record.
  const tabClose = await setupSettledSavedTab("tab-stale-close", fileClose, "sess-close");
  const closeOut = await runWhileBlockerHeld(tabClose, () => {
    tabClose.closing = true;
  });
  assert.equal(closeOut.blockerRes.statusCode, 200);
  assert.equal(closeOut.wakeRes.woken, false);
  assert.equal(closeOut.wakeRes.reason, "closed");
  assert.equal(h.store.getSnapshot().records.find((r) => r.sessionId === "sess-close").place, "settled");
  assert.equal(closeOut.eventsAdded, 1, "only blocker edit should broadcast");

  // 2. Tab removed / ID reused by a different tab object while wake is queued -> must NOT wake.
  const tabRemoved = await setupSettledSavedTab("tab-stale-removed", fileRemoved, "sess-removed");
  const removedOut = await runWhileBlockerHeld(tabRemoved, () => {
    h.tabs.set(tabRemoved.id, { id: tabRemoved.id, closing: false });
  });
  assert.equal(removedOut.blockerRes.statusCode, 200);
  assert.equal(removedOut.wakeRes.woken, false);
  assert.equal(removedOut.wakeRes.reason, "closed");
  assert.equal(h.store.getSnapshot().records.find((r) => r.sessionId === "sess-removed").place, "settled");
  assert.equal(removedOut.eventsAdded, 1);

  // 3. In-place replacement begins while wake is queued -> must NOT wake predecessor.
  const tabGen = await setupSettledSavedTab("tab-stale-gen", fileGen, "sess-gen");
  const genOut = await runWhileBlockerHeld(tabGen, () => {
    h.identity.beginInPlaceReplacement(tabGen);
  });
  assert.equal(genOut.blockerRes.statusCode, 200);
  assert.equal(genOut.wakeRes.woken, false);
  assert.equal(genOut.wakeRes.reason, "replacement_in_flight");
  assert.equal(h.store.getSnapshot().records.find((r) => r.sessionId === "sess-gen").place, "settled");
  assert.equal(genOut.eventsAdded, 1);

  // 4. Live tab identity re-bound to a different conversation while wake is queued -> must NOT wake old target.
  const tabIdent = await setupSettledSavedTab("tab-stale-ident", fileIdent, "sess-ident");
  const identOut = await runWhileBlockerHeld(tabIdent, () => {
    h.identity.initTabIdentity(tabIdent, {
      verifiedSaved: { path: fileIdentOther, sessionId: "sess-ident-other" },
    });
  });
  assert.equal(identOut.blockerRes.statusCode, 200);
  assert.equal(identOut.wakeRes.woken, false);
  assert.equal(h.store.getSnapshot().records.find((r) => r.sessionId === "sess-ident").place, "settled");
  assert.equal(identOut.eventsAdded, 1);

  // 4b. Same-state live identity transition (transient -> saved) while transient wake is queued -> stale_identity.
  const tabPromote = h.addTab({ id: "tab-stale-promote" });
  await h.identity.recordNewLiveTab(tabPromote);
  const transientPromoteTarget = h.identity.targetForTab(tabPromote);
  const revPromote0 = h.store.getSnapshot().records.find((r) => r.kind === "transient" && r.token === transientPromoteTarget.token).revision;
  const settlePromote = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "settle", target: transientPromoteTarget, expectedRevision: revPromote0 }],
  });
  assert.equal(settlePromote.statusCode, 200);
  let resumeInFlight = null;
  const promoteOut = await runWhileBlockerHeld(tabPromote, () => {
    resumeInFlight = h.identity.recordResumeTab(tabPromote, {
      verifiedSaved: { path: fileIdentOther, sessionId: "sess-ident-other" },
    });
  });
  await resumeInFlight;
  assert.equal(promoteOut.blockerRes.statusCode, 200);
  assert.equal(promoteOut.wakeRes.woken, false);
  assert.equal(promoteOut.wakeRes.reason, "stale_identity");
  assert.equal(
    h.store.getSnapshot().records.find((r) => r.kind === "transient" && r.token === transientPromoteTarget.token).place,
    "settled",
  );

  // 5. Workspace switch starts while wake is queued -> must NOT wake.
  const tabSwitch = await setupSettledSavedTab("tab-stale-switch", fileSwitch, "sess-switch");
  const switchOut = await runWhileBlockerHeld(tabSwitch, () => {
    h.setWorkspaceSwitching(true);
  });
  h.setWorkspaceSwitching(false);
  assert.equal(switchOut.wakeRes.woken, false);
  assert.equal(switchOut.wakeRes.reason, "workspace_switch");
  assert.equal(h.store.getSnapshot().records.find((r) => r.sessionId === "sess-switch").place, "settled");
  assert.equal(switchOut.eventsAdded, 0, "blocker itself conflicts during workspace switch and wake must not broadcast");

  // 6. Queued wake behind commitWorkspaceSwitch AND post-switch stale-activation wake must NOT wake new activation.
  const tabAct = await setupSettledSavedTab("tab-stale-act", fileAct, "sess-act-change");
  const revAct0 = h.store.getSnapshot().records.find((r) => r.sessionId === "sess-act-change").revision;
  const pinAct = await h.httpPut({
    boot: ctx.boot,
    catalogId: ctx.catalogId,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
    actions: [{ action: "pin", target: h.identity.targetForTab(tabAct), expectedRevision: revAct0 }],
  });
  assert.equal(pinAct.statusCode, 200);
  assert.equal(pinAct.payload.data.results[0].record.place, "settled");

  const savedWs = await h.store.saveNamedWorkspace({
    name: "Next",
    hasLocalDraftsHint: true,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
  });
  assert.equal(savedWs.ok, true);
  const switchStage = await h.store.stageWorkspaceSwitch({
    targetKind: "named",
    targetId: savedWs.workspace.id,
    workspaceId: ctx.workspaceId,
    activationGeneration: ctx.activationGeneration,
  });
  assert.equal(switchStage.ok, true);

  tabAct.working = true;
  const eventsBeforeCommitSwitch = h.events.length;
  const commitPromise = h.identity.withStoreWrite(() => h.store.commitWorkspaceSwitch(switchStage.switchId));
  const queuedBehindSwitchWake = h.identity.noteTabActivityEvent(tabAct, { reason: "work_start" });
  const [switchCommit, behindSwitchWakeRes] = await Promise.all([commitPromise, queuedBehindSwitchWake]);
  assert.equal(switchCommit.ok, true);
  assert.notEqual(h.identity.getCurrentActivation().activationGeneration, ctx.activationGeneration);
  assert.equal(behindSwitchWakeRes.woken, false, "wake queued behind commitWorkspaceSwitch must not wake new workspace");
  assert.equal(h.store.getSnapshot().records.find((r) => r.sessionId === "sess-act-change").place, "settled");
  assert.equal(h.events.length, eventsBeforeCommitSwitch);

  const staleActWake = await h.identity.noteTabActivityEvent(tabAct, { reason: "work_start" });
  assert.equal(staleActWake.woken, false);
  assert.equal(staleActWake.reason, "stale_activation");
  assert.equal(h.store.getSnapshot().records.find((r) => r.sessionId === "sess-act-change").place, "settled");
  assert.equal(h.events.length, eventsBeforeCommitSwitch);
});
