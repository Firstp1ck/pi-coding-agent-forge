import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createSessionHistory } from "../lib/server/session-history.mjs";
import { createSidebarOrganizationStore } from "../lib/server/sidebar-organization-store.mjs";
import { createSidebarLiveIdentityService } from "../lib/server/sidebar-live-identity.mjs";
import {
  createSidebarOrganizationHttpService,
  validateGetOrganizationQuery,
  validatePutOrganizationBody,
} from "../lib/server/sidebar-organization-http.mjs";
import { createSessionOrganizationSync } from "../public/session-organization-sync.mjs";

const SCRATCH_BASE = "/mnt/SSD_NVME_4TB/Development/Build/tmp";

async function makeTempDir(prefix) {
  await mkdir(SCRATCH_BASE, { recursive: true }).catch(() => {});
  const base = await mkdir(SCRATCH_BASE, { recursive: true }).then(() => SCRATCH_BASE).catch(() => os.tmpdir());
  return mkdtemp(path.join(base, prefix));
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
