import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AUTOMATIC_WORKSPACE_SLOT_ID,
  WORKSPACE_DRAFT_LIMITS,
  WORKSPACE_DRAFT_STORAGE_KEY,
  createWorkspaceDraftStore,
  resolveTabConversationIdentity,
} from "../public/workspace-draft-store.mjs";

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  let blockedWrite = false;
  let writeError = "QuotaExceededError";
  const storage = {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      if (blockedWrite) throw new Error(writeError);
      map.set(key, String(value));
    },
    removeItem(key) {
      if (blockedWrite) throw new Error(writeError);
      map.delete(key);
    },
  };
  return {
    storage,
    map,
    blockWrite(value, message = "QuotaExceededError") {
      blockedWrite = value;
      writeError = message;
    },
  };
}

function makeOrg(overrides = {}) {
  return {
    boot: "boot-1",
    catalogId: "cat-1",
    workspaceId: "ws-a",
    initialWorkspaceId: "ws-a",
    activationGeneration: 1,
    revision: 1,
    status: "ready",
    readOnly: false,
    errorCode: null,
    sourceNamedWorkspaceId: null,
    sourceNamedRevisionId: null,
    loadedRevisionId: null,
    loadedOriginActivationGeneration: null,
    ...overrides,
  };
}

function savedTab(id, filePath, sessionId) {
  return {
    id,
    cwd: "/work/repo",
    sessionFile: filePath,
    sessionId,
    hasSavedSession: true,
    organizationTarget: { kind: "saved", path: filePath, sessionId },
  };
}

function countSubstring(haystack, needle) {
  if (!haystack || !needle) return 0;
  let count = 0;
  let index = 0;
  while ((index = haystack.indexOf(needle, index)) !== -1) {
    count += 1;
    index += needle.length;
  }
  return count;
}

test("100 unchanged departures alternating named A and B stay bounded, store one text copy, and persist later edits across reload", () => {
  let clock = 100_000;
  const mem = memoryStorage();
  const createStore = (instanceId = "main") =>
    createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId });

  const store = createStore();
  const tabA = savedTab("t-a", "/proj/session-a.jsonl", "sess-a");
  const tabB = savedTab("t-b", "/proj/session-b.jsonl", "sess-b");
  const org = (ws, act) => makeOrg({
    workspaceId: ws,
    initialWorkspaceId: "ws-a",
    activationGeneration: act,
    revision: act,
    sourceNamedWorkspaceId: ws,
    loadedRevisionId: `rev-${ws}`,
    sourceNamedRevisionId: `rev-${ws}`,
  });

  const unchangedComposerA = "UNIQUE_MARKER_UNCHANGED_COMPOSER_A";
  const unchangedStandaloneA = "UNIQUE_MARKER_UNCHANGED_STANDALONE_A";
  const unchangedComposerB = "UNIQUE_MARKER_UNCHANGED_COMPOSER_B";

  store.adoptContext(org("ws-a", 1), { tabs: [tabA] });
  assert.equal(store.setComposerTextForTab(tabA, unchangedComposerA), true);
  const draftTsA = clock;
  const savedDraftRes = store.saveStandaloneDrafts({
    activeId: "draft:a-steady",
    records: [{ id: "draft:a-steady", text: unchangedStandaloneA, cwd: "/proj", title: "Steady A", pinOrder: 2, revision: 1, updatedAt: draftTsA }],
  });
  assert.equal(savedDraftRes.ok, true);
  assert.equal(store.snapshotNamedRevision("rev-ws-a", {
    tabs: [tabA],
    composerEntries: [["t-a", unchangedComposerA]],
    draftSnapshot: {
      activeId: "draft:a-steady",
      records: [{ id: "draft:a-steady", text: unchangedStandaloneA, cwd: "/proj", title: "Steady A", pinOrder: 2, revision: 1, updatedAt: draftTsA }],
    },
    sourceNamedWorkspaceId: "ws-a",
  }), true);

  for (let i = 1; i <= 100; i += 1) {
    store.adoptContext(org("ws-b", i * 2), {
      previousTabs: [tabA],
      previousComposerEntries: [["t-a", unchangedComposerA]],
      previousDraftSnapshot: {
        activeId: "draft:a-steady",
        records: [{ id: "draft:a-steady", text: unchangedStandaloneA, cwd: "/proj", title: "Steady A", pinOrder: 2, revision: 1, updatedAt: draftTsA }],
      },
      tabs: [tabB],
    });
    if (i === 1) {
      assert.equal(store.setComposerTextForTab(tabB, unchangedComposerB), true);
      assert.equal(store.snapshotNamedRevision("rev-ws-b", {
        tabs: [tabB],
        composerEntries: [["t-b", unchangedComposerB]],
        draftSnapshot: { activeId: null, records: [] },
        sourceNamedWorkspaceId: "ws-b",
      }), true);
    }
    assert.equal(store.error, "", `unexpected storage error on departure ${i} from A: ${store.error}`);

    store.adoptContext(org("ws-a", i * 2 + 1), {
      previousTabs: [tabB],
      previousComposerEntries: [["t-b", unchangedComposerB]],
      tabs: [tabA],
    });
    assert.equal(store.error, "", `unexpected storage error on return ${i} to A: ${store.error}`);
  }

  const rawAfter100 = mem.map.get(WORKSPACE_DRAFT_STORAGE_KEY);
  assert.ok(rawAfter100, "serialized workspace draft storage must exist");
  assert.equal(countSubstring(rawAfter100, unchangedComposerA), 1, "unchanged A composer text must be stored once");
  assert.equal(countSubstring(rawAfter100, unchangedStandaloneA), 1, "unchanged A standalone text must be stored once");
  assert.equal(countSubstring(rawAfter100, unchangedComposerB), 1, "unchanged B composer text must be stored once");

  const parsedAfter100 = JSON.parse(rawAfter100);
  const catAfter100 = parsedAfter100.catalogs["cat-1"];
  assert.ok(
    Object.keys(catAfter100.outgoingRecoveries).length <= 2,
    `expected bounded outgoingRecoveries (<=2), got ${Object.keys(catAfter100.outgoingRecoveries).length}`,
  );
  for (const rec of Object.values(catAfter100.outgoingRecoveries)) {
    if (Array.isArray(rec.activations)) {
      assert.ok(
        rec.activations.length <= WORKSPACE_DRAFT_LIMITS.outgoingRecoveriesPerCatalog,
        `expected bounded activation references per recovery, got ${rec.activations.length}`,
      );
    }
  }

  // Edit A after 100 unchanged departures and verify fresh reload recovers the new edits.
  assert.equal(store.setComposerTextForTab(tabA, "Edited A composer after 100 switches"), true);
  assert.equal(store.error, "");
  const editDraftTs = (clock += 10);
  const editDraftRes = store.saveStandaloneDrafts({
    activeId: "draft:a-steady",
    records: [{ id: "draft:a-steady", text: "Edited A standalone after 100 switches", cwd: "/proj", title: "Steady A", pinOrder: 2, revision: 2, updatedAt: editDraftTs }],
  });
  assert.equal(editDraftRes.ok, true);

  const reloaded = createStore("reloaded");
  const sameActRestored = reloaded.adoptContext(org("ws-a", 201), { tabs: [tabA] });
  assert.equal(sameActRestored.composerByTabId.get("t-a"), "Edited A composer after 100 switches");
  assert.equal(reloaded.getComposerTextForTab(tabA), "Edited A composer after 100 switches");
  assert.equal(sameActRestored.restoredDrafts.records.find(r => r.id === "draft:a-steady")?.text, "Edited A standalone after 100 switches");

  // Named revision rev-ws-a must still restore the original saved snapshot intact.
  const namedRestored = reloaded.adoptContext(org("ws-a", 202), { tabs: [tabA] });
  assert.equal(namedRestored.composerByTabId.get("t-a"), unchangedComposerA);
  assert.equal(namedRestored.restoredDrafts.records.find(r => r.id === "draft:a-steady")?.text, unchangedStandaloneA);
});

test("dirty automatic draft and named revision both survive >48 unchanged named round trips", () => {
  let clock = 200_000;
  const mem = memoryStorage();
  const createStore = (instanceId = "main") =>
    createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId });

  const store = createStore();
  const tabA = savedTab("t-a", "/proj/a.jsonl", "sess-a");
  const orgNamed = (ws, act) => makeOrg({
    workspaceId: ws,
    initialWorkspaceId: "ws-a",
    activationGeneration: act,
    revision: act,
    sourceNamedWorkspaceId: ws,
    loadedRevisionId: `rev-${ws}`,
    sourceNamedRevisionId: `rev-${ws}`,
  });

  // Save Named A at act 1, then edit A at act 1 before departing to B at act 2.
  store.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1 }), { tabs: [tabA] });
  store.setComposerTextForTab(tabA, "Named A clean composer");
  const baseDraftTs = clock;
  store.saveStandaloneDrafts({
    activeId: "draft:a1",
    records: [{ id: "draft:a1", text: "Named A clean standalone", revision: 1, updatedAt: baseDraftTs }],
  });
  store.snapshotNamedRevision("rev-ws-a", {
    tabs: [tabA],
    composerEntries: [["t-a", "Named A clean composer"]],
    draftSnapshot: {
      activeId: "draft:a1",
      records: [{ id: "draft:a1", text: "Named A clean standalone", revision: 1, updatedAt: baseDraftTs }],
    },
    sourceNamedWorkspaceId: "ws-a",
  });
  store.adoptContext(orgNamed("ws-a", 1), { tabs: [tabA] });

  // Edit A at act 1 (dirty working copy).
  store.setComposerTextForTab(tabA, "Dirty A1 composer");
  const dirtyDraftTs = (clock += 10);
  store.saveStandaloneDrafts({
    activeId: "draft:a1",
    records: [{ id: "draft:a1", text: "Dirty A1 standalone", revision: 2, updatedAt: dirtyDraftTs }],
  });

  // Depart A(1) -> B(2) with missed SSE (no automaticDraft hint yet; discovered only via loadedOriginActivationGeneration later!).
  store.adoptContext(orgNamed("ws-b", 2), {
    previousTabs: [tabA],
    previousComposerEntries: [["t-a", "Dirty A1 composer"]],
    previousDraftSnapshot: {
      activeId: "draft:a1",
      records: [{ id: "draft:a1", text: "Dirty A1 standalone", revision: 2, updatedAt: dirtyDraftTs }],
    },
    tabs: [],
  });
  store.snapshotNamedRevision("rev-ws-b", { tabs: [], sourceNamedWorkspaceId: "ws-b" });

  // Alternate Named A <-> Named B 60 times unchanged.
  for (let i = 1; i <= 60; i += 1) {
    store.adoptContext(orgNamed("ws-a", i * 2 + 1), { previousTabs: [], tabs: [tabA] });
    assert.equal(store.error, "");
    store.adoptContext(orgNamed("ws-b", i * 2 + 2), {
      previousTabs: [tabA],
      previousComposerEntries: [["t-a", "Named A clean composer"]],
      tabs: [],
    });
    assert.equal(store.error, "");
  }

  // Fresh reload: load Named A -> clean; then load Automatic Draft from originAct 1 -> dirty A1!
  const reloaded = createStore("reloaded");
  const loadedNamed = reloaded.adoptContext(orgNamed("ws-a", 123), { tabs: [tabA] });
  assert.equal(loadedNamed.composerByTabId.get("t-a"), "Named A clean composer");
  assert.equal(loadedNamed.restoredDrafts.records.find(r => r.id === "draft:a1")?.text, "Named A clean standalone");

  const loadedAuto = reloaded.adoptContext(
    makeOrg({
      workspaceId: "ws-a",
      activationGeneration: 124,
      revision: 124,
      loadedRevisionId: "rev-auto-origin-1",
      loadedOriginActivationGeneration: 1,
    }),
    { tabs: [tabA] },
  );
  assert.equal(loadedAuto.composerByTabId.get("t-a"), "Dirty A1 composer");
  assert.equal(loadedAuto.restoredDrafts.records.find(r => r.id === "draft:a1")?.text, "Dirty A1 standalone");
});

test("stale split-pane late edit on original activation stays isolated after >48 unchanged departures", () => {
  let clock = 300_000;
  const mem = memoryStorage();
  const createStore = (instanceId) =>
    createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId });

  const tab1 = savedTab("t1", "/proj/s1.jsonl", "sess-1");
  const tab2 = savedTab("t2", "/proj/s2.jsonl", "sess-2");
  const orgNamed = (ws, act) => makeOrg({
    workspaceId: ws,
    initialWorkspaceId: "ws-a",
    activationGeneration: act,
    revision: act,
    sourceNamedWorkspaceId: ws,
    loadedRevisionId: `rev-${ws}`,
    sourceNamedRevisionId: `rev-${ws}`,
  });

  const pane1 = createStore("pane-1");
  const pane2 = createStore("pane-2");

  pane1.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1 }), { tabs: [tab1, tab2] });
  pane1.setComposerTextForTab(tab1, "Original unchanged A1");
  pane1.snapshotNamedRevision("rev-ws-a", {
    tabs: [tab1, tab2],
    composerEntries: [["t1", "Original unchanged A1"]],
    draftSnapshot: { activeId: null, records: [] },
    sourceNamedWorkspaceId: "ws-a",
  });
  pane1.adoptContext(orgNamed("ws-a", 1), { tabs: [tab1, tab2] });

  // Pane 2 also starts on activation 1 of ws-a.
  pane2.adoptContext(orgNamed("ws-a", 1), { tabs: [tab1, tab2] });
  assert.equal(pane2.getComposerTextForTab(tab1), "Original unchanged A1");

  // Pane 1 alternates Named A <-> Named B 60 times unchanged.
  for (let i = 1; i <= 60; i += 1) {
    pane1.adoptContext(orgNamed("ws-b", i * 2), {
      previousTabs: [tab1, tab2],
      previousComposerEntries: [["t1", "Original unchanged A1"]],
      tabs: [],
    });
    if (i === 1) {
      pane1.snapshotNamedRevision("rev-ws-b", { tabs: [], sourceNamedWorkspaceId: "ws-b" });
    }
    assert.equal(pane1.error, "");
    pane1.adoptContext(orgNamed("ws-a", i * 2 + 1), { previousTabs: [], tabs: [tab1, tab2] });
    assert.equal(pane1.error, "");
  }

  // Stale Pane 2 (still at act 1!) flushes a late composer edit and late standalone draft.
  assert.equal(pane2.setComposerTextForTab(tab2, "Late split-pane edit from act 1"), true);
  const lateDraftTs = (clock += 10);
  const lateDraftRes = pane2.saveStandaloneDrafts({
    activeId: "draft:late1",
    records: [{ id: "draft:late1", text: "Late standalone draft from act 1", revision: 1, updatedAt: lateDraftTs }],
  });
  assert.equal(lateDraftRes.ok, true);

  // Active Named A at act 121 must NOT be polluted by act 1's late edit.
  pane1.mergeExternalStorageChange();
  assert.equal(pane1.getComposerTextForTab(tab1), "Original unchanged A1");
  assert.equal(pane1.getComposerTextForTab(tab2), "");

  // Fresh reload: rev-ws-a stays clean, while loading originAct 1 recovers BOTH original tab1 AND late act 1 edits!
  const reloaded = createStore("reloaded");
  const checkNamed = reloaded.adoptContext(orgNamed("ws-a", 122), { tabs: [tab1, tab2] });
  assert.equal(checkNamed.composerByTabId.get("t1"), "Original unchanged A1");
  assert.equal(checkNamed.composerByTabId.has("t2"), false);
  assert.equal(checkNamed.restoredDrafts.records.some(r => r.id === "draft:late1"), false);

  const checkOrigin1 = reloaded.adoptContext(
    makeOrg({
      workspaceId: "ws-a",
      activationGeneration: 123,
      revision: 123,
      loadedRevisionId: "rev-auto-act1",
      loadedOriginActivationGeneration: 1,
    }),
    { tabs: [tab1, tab2] },
  );
  assert.equal(checkOrigin1.composerByTabId.get("t1"), "Original unchanged A1");
  assert.equal(checkOrigin1.composerByTabId.get("t2"), "Late split-pane edit from act 1");
  assert.equal(checkOrigin1.restoredDrafts.records.find(r => r.id === "draft:late1")?.text, "Late standalone draft from act 1");

  // Also cover the path where a stale pane merges external storage FIRST, then makes a late edit on its original activation.
  const memMerged = memoryStorage();
  const makeMergedStore = (instanceId) =>
    createWorkspaceDraftStore({ storage: () => memMerged.storage, now: () => (clock += 10), instanceId });
  const m1 = makeMergedStore("m-1");
  const m2 = makeMergedStore("m-2");
  m1.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1 }), { tabs: [tab1, tab2] });
  m1.setComposerTextForTab(tab1, "Merged-case unchanged A1");
  m1.snapshotNamedRevision("rev-ws-a", {
    tabs: [tab1, tab2],
    composerEntries: [["t1", "Merged-case unchanged A1"]],
    draftSnapshot: { activeId: null, records: [] },
    sourceNamedWorkspaceId: "ws-a",
  });
  m1.adoptContext(orgNamed("ws-a", 1), { tabs: [tab1, tab2] });
  m2.adoptContext(orgNamed("ws-a", 1), { tabs: [tab1, tab2] });

  for (let i = 1; i <= 55; i += 1) {
    m1.adoptContext(orgNamed("ws-b", i * 2), {
      previousTabs: [tab1, tab2],
      previousComposerEntries: [["t1", "Merged-case unchanged A1"]],
      tabs: [],
    });
    if (i === 1) m1.snapshotNamedRevision("rev-ws-b", { tabs: [], sourceNamedWorkspaceId: "ws-b" });
    m1.adoptContext(orgNamed("ws-a", i * 2 + 1), { previousTabs: [], tabs: [tab1, tab2] });
    assert.equal(m1.error, "");
  }

  // m2 merges storage first (so its memory knows ws-a moved to act 111), then flushes a late edit from act 1!
  assert.ok(m2.mergeExternalStorageChange());
  assert.equal(m2.setComposerTextForTab(tab2, "Late post-merge edit from act 1"), true);

  const reloadedMerged = makeMergedStore("m-reload");
  const checkMergedNamed = reloadedMerged.adoptContext(orgNamed("ws-a", 112), { tabs: [tab1, tab2] });
  assert.equal(checkMergedNamed.composerByTabId.get("t1"), "Merged-case unchanged A1");
  assert.equal(checkMergedNamed.composerByTabId.has("t2"), false);

  const checkMergedAuto = reloadedMerged.adoptContext(
    makeOrg({
      workspaceId: "ws-a",
      activationGeneration: 113,
      revision: 113,
      loadedRevisionId: "rev-auto-m1",
      loadedOriginActivationGeneration: 1,
    }),
    { tabs: [tab1, tab2] },
  );
  assert.equal(checkMergedAuto.composerByTabId.get("t1"), "Merged-case unchanged A1");
  assert.equal(checkMergedAuto.composerByTabId.get("t2"), "Late post-merge edit from act 1");
});

test("repeated unchanged automatic-draft round trips stay within limits and keep single text copy", () => {
  let clock = 400_000;
  const mem = memoryStorage();
  const createStore = (instanceId = "main") =>
    createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId });

  const store = createStore();
  const tabA = savedTab("t-a", "/proj/auto.jsonl", "sess-auto");
  const steadyText = "UNIQUE_MARKER_UNSAVED_AUTO_STEADY";

  store.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1 }), { tabs: [tabA] });
  assert.equal(store.setComposerTextForTab(tabA, steadyText), true);

  for (let i = 1; i <= 60; i += 1) {
    const revAuto = `rev-auto-${i}`;
    store.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: i * 2, revision: i * 2 }), {
      previousTabs: [tabA],
      previousComposerEntries: [["t-a", steadyText]],
      tabs: [],
      savedAutomaticDraft: true,
      automaticDraft: {
        slotId: AUTOMATIC_WORKSPACE_SLOT_ID,
        revisionId: revAuto,
        originWorkspaceId: "ws-a",
        originActivationGeneration: i * 2 - 1,
      },
    });
    assert.equal(store.error, "", `unexpected error on auto departure ${i}: ${store.error}`);

    const back = store.adoptContext(makeOrg({
      workspaceId: "ws-a",
      activationGeneration: i * 2 + 1,
      revision: i * 2 + 1,
      loadedRevisionId: revAuto,
      loadedOriginActivationGeneration: i * 2 - 1,
    }), { tabs: [tabA] });
    assert.equal(store.error, "");
    assert.equal(back.composerByTabId.get("t-a"), steadyText);
  }

  const raw = mem.map.get(WORKSPACE_DRAFT_STORAGE_KEY);
  assert.equal(countSubstring(raw, steadyText), 1, "repeated automatic draft text must be stored once");
  const parsed = JSON.parse(raw);
  const cat = parsed.catalogs["cat-1"];
  assert.ok(Object.keys(cat.revisions).length <= WORKSPACE_DRAFT_LIMITS.revisionsPerCatalog);
  assert.ok(Object.keys(cat.outgoingRecoveries).length <= WORKSPACE_DRAFT_LIMITS.outgoingRecoveriesPerCatalog);

  // Subsequent edit persists and survives fresh reload.
  assert.equal(store.setComposerTextForTab(tabA, "Edited after 60 auto round trips"), true);
  const reloaded = createStore("reloaded");
  const restored = reloaded.adoptContext(makeOrg({
    workspaceId: "ws-a",
    activationGeneration: 121,
    revision: 121,
    loadedRevisionId: "rev-auto-60",
    loadedOriginActivationGeneration: 119,
  }), { tabs: [tabA] });
  assert.equal(restored.composerByTabId.get("t-a"), "Edited after 60 auto round trips");
});

test("explicit send and discard retire deduplicated versions while preserving independent composers and excluded Settled text", () => {
  let clock = 500_000;
  const mem = memoryStorage();
  const createStore = (instanceId = "main") =>
    createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId });

  const store = createStore();
  const sharedA = savedTab("t-shared-a", "/proj/shared.jsonl", "sess-shared");
  const sharedB = savedTab("t-shared-b", "/proj/shared.jsonl", "sess-shared");
  const settledTab = savedTab("t-settled", "/proj/settled.jsonl", "sess-settled");
  const orgNamed = (ws, act) => makeOrg({
    workspaceId: ws,
    initialWorkspaceId: "ws-b",
    activationGeneration: act,
    revision: act,
    sourceNamedWorkspaceId: ws,
    loadedRevisionId: `rev-${ws}`,
    sourceNamedRevisionId: `rev-${ws}`,
  });

  // Workspace B has an independent composer on sess-shared AND an excluded Settled composer.
  store.adoptContext(makeOrg({ workspaceId: "ws-b", initialWorkspaceId: "ws-b", activationGeneration: 1 }), { tabs: [sharedB, settledTab] });
  store.setComposerTextForTab(sharedB, "B_INDEPENDENT_PROMPT");
  store.setComposerTextForTab(settledTab, "EXCLUDED_SETTLED_PROMPT", { isExcludedSettled: true });
  store.snapshotNamedRevision("rev-ws-b", {
    tabs: [sharedB, settledTab],
    composerEntries: [["t-shared-b", "B_INDEPENDENT_PROMPT"], ["t-settled", "EXCLUDED_SETTLED_PROMPT"]],
    draftSnapshot: { activeId: null, records: [] },
    excludedSettledTabIds: new Set(["t-settled"]),
    sourceNamedWorkspaceId: "ws-b",
  });

  // Workspace A has its own prompt on sess-shared + standalone draft, saved as rev-ws-a.
  store.adoptContext(makeOrg({ workspaceId: "ws-a", initialWorkspaceId: "ws-b", activationGeneration: 2 }), {
    previousTabs: [sharedB, settledTab],
    previousComposerEntries: [["t-shared-b", "B_INDEPENDENT_PROMPT"], ["t-settled", "EXCLUDED_SETTLED_PROMPT"]],
    excludedSettledTabIds: new Set(["t-settled"]),
    tabs: [sharedA],
  });
  store.setComposerTextForTab(sharedA, "A_DEDUP_SENT_PROMPT");
  const draftTs = clock;
  store.saveStandaloneDrafts({
    activeId: "draft:a-retire",
    records: [{ id: "draft:a-retire", text: "A_DEDUP_DISCARDED_DRAFT", revision: 1, updatedAt: draftTs }],
  });
  store.snapshotNamedRevision("rev-ws-a", {
    tabs: [sharedA],
    composerEntries: [["t-shared-a", "A_DEDUP_SENT_PROMPT"]],
    draftSnapshot: {
      activeId: "draft:a-retire",
      records: [{ id: "draft:a-retire", text: "A_DEDUP_DISCARDED_DRAFT", revision: 1, updatedAt: draftTs }],
    },
    sourceNamedWorkspaceId: "ws-a",
  });
  store.adoptContext(orgNamed("ws-a", 2), { tabs: [sharedA] });

  // Alternate A <-> B 55 times unchanged.
  for (let i = 1; i <= 55; i += 1) {
    store.adoptContext(orgNamed("ws-b", i * 2 + 1), {
      previousTabs: [sharedA],
      previousComposerEntries: [["t-shared-a", "A_DEDUP_SENT_PROMPT"]],
      tabs: [sharedB, settledTab],
    });
    assert.equal(store.error, "");
    store.adoptContext(orgNamed("ws-a", i * 2 + 2), {
      previousTabs: [sharedB, settledTab],
      previousComposerEntries: [["t-shared-b", "B_INDEPENDENT_PROMPT"], ["t-settled", "EXCLUDED_SETTLED_PROMPT"]],
      excludedSettledTabIds: new Set(["t-settled"]),
      tabs: [sharedA],
    });
    assert.equal(store.error, "");
  }

  // Explicitly send A's composer and discard A's standalone draft!
  assert.equal(store.markComposerSent(sharedA, { reason: "sent" }), true);
  assert.equal(store.markDraftDisposed("draft:a-retire", { reason: "discarded", revision: 1 }), true);

  const rawAfterDispose = mem.map.get(WORKSPACE_DRAFT_STORAGE_KEY);
  assert.equal(countSubstring(rawAfterDispose, "A_DEDUP_SENT_PROMPT"), 0, "sent composer text must be retired from storage");
  assert.equal(countSubstring(rawAfterDispose, "A_DEDUP_DISCARDED_DRAFT"), 0, "discarded draft text must be retired from storage");
  assert.equal(countSubstring(rawAfterDispose, "B_INDEPENDENT_PROMPT"), 1, "independent B composer must remain stored once");

  // Reload fresh: rev-ws-a must not resurrect sent/discarded copies or leak B's text.
  const reloaded = createStore("reloaded");
  const reloadA = reloaded.adoptContext(orgNamed("ws-a", 200), { tabs: [sharedA] });
  assert.equal(reloadA.composerByTabId.has("t-shared-a"), false);
  assert.equal(reloadA.restoredDrafts.records.some(r => r.id === "draft:a-retire"), false);

  // Reload B: independent composer and excluded Settled text both survive intact.
  const reloadB = reloaded.adoptContext(orgNamed("ws-b", 201), { tabs: [sharedB, settledTab] });
  assert.equal(reloadB.composerByTabId.get("t-shared-b"), "B_INDEPENDENT_PROMPT");
  assert.equal(reloadB.composerByTabId.get("t-settled"), "EXCLUDED_SETTLED_PROMPT");
  assert.equal(reloaded.getComposerTextForTab(settledTab), "EXCLUDED_SETTLED_PROMPT");
});

test("genuine unique outgoing recovery overflow (>48 distinct texts) warns, preserves disk, keeps all 49 recoverable, and supports quota recovery", () => {
  let clock = 600_000;
  const mem = memoryStorage();
  const createStore = (instanceId = "main") =>
    createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId });

  const store = createStore();
  const tabA = savedTab("t-a", "/proj/unique.jsonl", "sess-unique");
  store.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1 }), { tabs: [tabA] });

  // 48 genuinely distinct outgoing recoveries must all succeed.
  for (let i = 1; i <= WORKSPACE_DRAFT_LIMITS.outgoingRecoveriesPerCatalog; i += 1) {
    assert.equal(store.setComposerTextForTab(tabA, `Unique outgoing edit #${i}`), true);
    store.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: i * 2, revision: i * 2 }), {
      previousTabs: [tabA],
      previousComposerEntries: [["t-a", `Unique outgoing edit #${i}`]],
      tabs: [],
    });
    assert.equal(store.error, "", `expected unique departure #${i} to persist cleanly`);
    store.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: i * 2 + 1, revision: i * 2 + 1 }), {
      previousTabs: [],
      tabs: [tabA],
    });
    assert.equal(store.error, "");
  }

  // 49th genuinely distinct outgoing recovery MUST warn without silently pruning or clobbering disk.
  const overflowText = `Unique outgoing edit #${WORKSPACE_DRAFT_LIMITS.outgoingRecoveriesPerCatalog + 1}`;
  assert.equal(store.setComposerTextForTab(tabA, overflowText), true);
  const diskAtCap = mem.map.get(WORKSPACE_DRAFT_STORAGE_KEY);
  assert.ok(diskAtCap);
  store.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: 200, revision: 200 }), {
    previousTabs: [tabA],
    previousComposerEntries: [["t-a", overflowText]],
    tabs: [],
  });
  assert.match(store.error, /49\/48 outgoing recovery snapshots/i);
  assert.equal(mem.map.get(WORKSPACE_DRAFT_STORAGE_KEY), diskAtCap, "disk at cap must stay untouched on genuine overflow");

  const recoverableTexts = new Set(store.getRecoverableTextSnapshot().map(item => item.text));
  for (let i = 1; i <= WORKSPACE_DRAFT_LIMITS.outgoingRecoveriesPerCatalog + 1; i += 1) {
    assert.ok(recoverableTexts.has(`Unique outgoing edit #${i}`), `unique text #${i} must remain recoverable in memory`);
  }

  // Fresh reload still reads the intact 48-entry document cleanly.
  const reloaded = createStore("reloaded");
  assert.equal(reloaded.unreadable, false);
  assert.equal(reloaded.error, "");
  const reloadedTexts = new Set(reloaded.getRecoverableTextSnapshot().map(item => item.text));
  assert.ok(reloadedTexts.has("Unique outgoing edit #1"));
  assert.ok(reloadedTexts.has(`Unique outgoing edit #${WORKSPACE_DRAFT_LIMITS.outgoingRecoveriesPerCatalog}`));

  // Quota failure notice + clean recovery still works on deduplicated store.
  const memQuota = memoryStorage();
  const qStore = createWorkspaceDraftStore({ storage: () => memQuota.storage, now: () => (clock += 10) });
  qStore.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1 }), { tabs: [tabA] });
  memQuota.blockWrite(true, "QuotaExceededError");
  assert.equal(qStore.setComposerTextForTab(tabA, "Held during quota failure"), false);
  assert.match(qStore.error, /QuotaExceededError/);
  assert.equal(qStore.getComposerTextForTab(tabA), "Held during quota failure");
  memQuota.blockWrite(false);
  assert.equal(qStore.persist(), true);
  assert.equal(qStore.error, "");
  const qReloaded = createWorkspaceDraftStore({ storage: () => memQuota.storage, now: () => (clock += 10) });
  qReloaded.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1 }), { tabs: [tabA] });
  assert.equal(qReloaded.getComposerTextForTab(tabA), "Held during quota failure");
});

test("readable v1 storage including at-cap 48-recovery documents loads cleanly while over-cap v1 and corrupt refs stay rejected", () => {
  const tabA = savedTab("t-a", "/proj/v1.jsonl", "sess-v1");
  const idA = resolveTabConversationIdentity(tabA);
  const makeComposer = (text, version) => ({
    identity: { kind: "saved", path: idA.path, pathKey: idA.pathKey, sessionId: idA.sessionId },
    text,
    updatedAt: 1000 + version,
    editSeq: version,
    lineageId: "cl:v1:1",
    version,
  });

  const makeV1Doc = (recoveryCount) => {
    const outgoingRecoveries = {};
    for (let i = 1; i <= recoveryCount; i += 1) {
      outgoingRecoveries[`ws-a\u0000${i}`] = {
        workspaceId: "ws-a",
        boot: "boot-1",
        activationGeneration: i,
        capturedAt: 2000 + i,
        activeDraftId: null,
        drafts: [],
        composers: { [idA.key]: makeComposer(`V1 recovery #${i}`, i) },
      };
    }
    return JSON.stringify({
      version: 1,
      catalogs: {
        "cat-1": {
          legacyImported: true,
          updatedAt: 5000,
          workingCopies: {
            "ws-a": {
              workspaceId: "ws-a",
              boot: "boot-1",
              activationGeneration: 100,
              baseRevisionId: "rev-v1",
              sourceNamedWorkspaceId: "ws-a",
              sourceNamedRevisionId: "rev-v1",
              dirty: false,
              updatedAt: 5000,
              activeDraftId: "draft:v1",
              drafts: [{ id: "draft:v1", text: "V1 standalone draft", revision: 1, updatedAt: 4000 }],
              composers: { [idA.key]: makeComposer("V1 active composer", 100) },
              detachedSettled: {},
            },
          },
          revisions: {
            "rev-v1": {
              revisionId: "rev-v1",
              kind: "named",
              workspaceId: "ws-a",
              boot: "boot-1",
              originActivationGeneration: 1,
              capturedAt: 3000,
              activeDraftId: "draft:v1",
              drafts: [{ id: "draft:v1", text: "V1 standalone draft", revision: 1, updatedAt: 4000 }],
              composers: { [idA.key]: makeComposer("V1 active composer", 100) },
            },
          },
          outgoingRecoveries,
          settledComposers: {},
          legacyRecoveryComposers: {},
          disposedDrafts: {},
          disposedComposers: {},
        },
      },
    });
  };

  // At-cap v1 document (48 distinct recoveries) must load cleanly and preserve all data!
  const memAtCap = memoryStorage({ [WORKSPACE_DRAFT_STORAGE_KEY]: makeV1Doc(WORKSPACE_DRAFT_LIMITS.outgoingRecoveriesPerCatalog) });
  const atCapStore = createWorkspaceDraftStore({ storage: () => memAtCap.storage, now: () => 6000 });
  assert.equal(atCapStore.unreadable, false);
  assert.equal(atCapStore.error, "");
  const restored = atCapStore.adoptContext(makeOrg({
    workspaceId: "ws-a",
    activationGeneration: 100,
    loadedRevisionId: "rev-v1",
    sourceNamedWorkspaceId: "ws-a",
    sourceNamedRevisionId: "rev-v1",
  }), { tabs: [tabA] });
  assert.equal(restored.composerByTabId.get("t-a"), "V1 active composer");
  assert.equal(restored.restoredDrafts.records.find(r => r.id === "draft:v1")?.text, "V1 standalone draft");
  assert.equal(atCapStore.getRecoverableTextSnapshot().some(item => item.text === "V1 recovery #1"), true);
  assert.equal(atCapStore.getRecoverableTextSnapshot().some(item => item.text === "V1 recovery #48"), true);

  // Over-cap v1 document (49 recoveries) must remain rejected as unreadable without touching disk!
  const overCapRaw = makeV1Doc(WORKSPACE_DRAFT_LIMITS.outgoingRecoveriesPerCatalog + 1);
  const memOverCap = memoryStorage({ [WORKSPACE_DRAFT_STORAGE_KEY]: overCapRaw });
  const overCapStore = createWorkspaceDraftStore({ storage: () => memOverCap.storage, now: () => 6000 });
  assert.equal(overCapStore.unreadable, true);
  assert.match(overCapStore.error, /limit/i);
  assert.equal(memOverCap.map.get(WORKSPACE_DRAFT_STORAGE_KEY), overCapRaw);

  // Corrupt v2 document with dangling version reference must be rejected without touching disk!
  const corruptV2 = JSON.stringify({
    version: 2,
    catalogs: {
      "cat-1": {
        legacyImported: true,
        updatedAt: 5000,
        draftVersions: {},
        composerVersions: {},
        workingCopies: {
          "ws-a": {
            workspaceId: "ws-a",
            boot: "boot-1",
            activationGeneration: 1,
            dirty: true,
            updatedAt: 5000,
            activeDraftId: null,
            draftRefs: [],
            composerRefs: { [idA.key]: "missing-ref" },
            detachedSettled: {},
          },
        },
        revisions: {},
        outgoingRecoveries: {},
        settledComposers: {},
        legacyRecoveryComposers: {},
        disposedDrafts: {},
        disposedComposers: {},
      },
    },
  });
  const memCorrupt = memoryStorage({ [WORKSPACE_DRAFT_STORAGE_KEY]: corruptV2 });
  const corruptStore = createWorkspaceDraftStore({ storage: () => memCorrupt.storage, now: () => 6000 });
  assert.equal(corruptStore.unreadable, true);
  assert.equal(memCorrupt.map.get(WORKSPACE_DRAFT_STORAGE_KEY), corruptV2);

  // Corrupt v2 document with duplicate activation reference across two outgoing recoveries must be rejected.
  const dupActV2 = JSON.stringify({
    version: 2,
    catalogs: {
      "cat-1": {
        legacyImported: true,
        updatedAt: 5000,
        draftVersions: {},
        composerVersions: {
          c1: makeComposer("Rec 1", 1),
          c2: makeComposer("Rec 2", 2),
        },
        workingCopies: {},
        revisions: {},
        outgoingRecoveries: {
          "ws-a\u00001": {
            workspaceId: "ws-a",
            boot: "boot-1",
            activationGeneration: 1,
            activations: [{ boot: "boot-1", activationGeneration: 1 }],
            capturedAt: 2001,
            activeDraftId: null,
            draftRefs: [],
            composerRefs: { [idA.key]: "c1" },
          },
          "ws-a\u00003": {
            workspaceId: "ws-a",
            boot: "boot-1",
            activationGeneration: 3,
            activations: [
              { boot: "boot-1", activationGeneration: 1 },
              { boot: "boot-1", activationGeneration: 3 },
            ],
            capturedAt: 2003,
            activeDraftId: null,
            draftRefs: [],
            composerRefs: { [idA.key]: "c2" },
          },
        },
        settledComposers: {},
        legacyRecoveryComposers: {},
        disposedDrafts: {},
        disposedComposers: {},
      },
    },
  });
  const memDupAct = memoryStorage({ [WORKSPACE_DRAFT_STORAGE_KEY]: dupActV2 });
  const dupActStore = createWorkspaceDraftStore({ storage: () => memDupAct.storage, now: () => 6000 });
  assert.equal(dupActStore.unreadable, true);
  assert.equal(memDupAct.map.get(WORKSPACE_DRAFT_STORAGE_KEY), dupActV2);
});

test("evicted intermediate activation preserves full originating baseline across missed hint until load (with and without storage merge)", () => {
  for (const [label, originAct, mergeBeforeEdit] of [
    ["earliest-merged", 1, true],
    ["intermediate-merged", 3, true],
    ["intermediate-unmerged", 3, false],
    ["recent-merged", 129, true],
  ]) {
    let clock = 700_000;
    const mem = memoryStorage();
    const createStore = (instanceId) =>
      createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId });

    const main = createStore("main");
    const pane2 = createStore("pane-2");
    const tab1 = savedTab("t1", "/proj/mid-s1.jsonl", "sess-mid-1");
    const tab2 = savedTab("t2", "/proj/mid-s2.jsonl", "sess-mid-2");
    const tabs = [tab1, tab2];
    const orgNamed = (ws, act) => makeOrg({
      workspaceId: ws,
      initialWorkspaceId: "ws-a",
      activationGeneration: act,
      revision: act,
      sourceNamedWorkspaceId: ws,
      sourceNamedRevisionId: `rev-${ws}`,
      loadedRevisionId: `rev-${ws}`,
    });

    const origT1 = "UNIQUE_MID_MISSED_ORIG_T1";
    const origT2 = "UNIQUE_MID_MISSED_ORIG_T2";
    const origStandalone = "UNIQUE_MID_MISSED_STANDALONE";

    main.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1 }), { tabs });
    assert.equal(main.setComposerTextForTab(tab1, origT1), true);
    assert.equal(main.setComposerTextForTab(tab2, origT2), true);
    const baseDraftTs = clock;
    assert.equal(main.saveStandaloneDrafts({
      activeId: "draft:mid-s1",
      records: [{ id: "draft:mid-s1", text: origStandalone, cwd: "/proj", title: "Mid S1", pinOrder: 3, revision: 1, updatedAt: baseDraftTs }],
    }).ok, true);
    assert.equal(main.snapshotNamedRevision("rev-ws-a", {
      tabs,
      composerEntries: [["t1", origT1], ["t2", origT2]],
      draftSnapshot: {
        activeId: "draft:mid-s1",
        records: [{ id: "draft:mid-s1", text: origStandalone, cwd: "/proj", title: "Mid S1", pinOrder: 3, revision: 1, updatedAt: baseDraftTs }],
      },
      sourceNamedWorkspaceId: "ws-a",
    }), true);
    main.adoptContext(orgNamed("ws-a", 1), { tabs });

    for (let i = 1; i <= 65; i += 1) {
      if (i * 2 - 1 === originAct) {
        pane2.adoptContext(orgNamed("ws-a", originAct), { tabs });
        assert.equal(pane2.getComposerTextForTab(tab1), origT1, `${label}: pane2 initial t1`);
        assert.equal(pane2.getComposerTextForTab(tab2), origT2, `${label}: pane2 initial t2`);
      }
      main.adoptContext(orgNamed("ws-b", i * 2), {
        previousTabs: tabs,
        previousComposerEntries: [["t1", origT1], ["t2", origT2]],
        previousDraftSnapshot: {
          activeId: "draft:mid-s1",
          records: [{ id: "draft:mid-s1", text: origStandalone, cwd: "/proj", title: "Mid S1", pinOrder: 3, revision: 1, updatedAt: baseDraftTs }],
        },
        tabs: [],
      });
      if (i === 1) {
        main.snapshotNamedRevision("rev-ws-b", { tabs: [], sourceNamedWorkspaceId: "ws-b" });
      }
      assert.equal(main.error, "", `${label}: unexpected error on departure ${i}`);
      main.adoptContext(orgNamed("ws-a", i * 2 + 1), { previousTabs: [], tabs });
      assert.equal(main.error, "", `${label}: unexpected error on return ${i}`);
    }

    if (mergeBeforeEdit) {
      const merged = pane2.mergeExternalStorageChange();
      assert.ok(merged, `${label}: mergeExternalStorageChange must succeed`);
      assert.equal(pane2.getComposerTextForTab(tab1), origT1, `${label}: pane2 t1 must remain readable after storage merge`);
      assert.equal(pane2.getComposerTextForTab(tab2), origT2, `${label}: pane2 t2 must remain readable after storage merge`);
      assert.equal(merged.drafts.records.find(r => r.id === "draft:mid-s1")?.text, origStandalone, `${label}: pane2 standalone draft must remain readable after merge`);
    }

    assert.equal(pane2.setComposerTextForTab(tab2, `Late edit (${label})`), true);
    assert.equal(pane2.error, "");

    // Active Named A working copy at act 131 must stay unpolluted.
    main.mergeExternalStorageChange();
    assert.equal(main.getComposerTextForTab(tab1), origT1, `${label}: active act 131 t1 untouched`);
    assert.equal(main.getComposerTextForTab(tab2), origT2, `${label}: active act 131 t2 untouched`);

    // Unchanged markers stay deduplicated to a single stored copy and caps hold.
    const raw = mem.map.get(WORKSPACE_DRAFT_STORAGE_KEY);
    assert.equal(countSubstring(raw, origT1), 1, `${label}: unchanged t1 must stay stored once`);
    assert.equal(countSubstring(raw, origStandalone), 1, `${label}: unchanged standalone must stay stored once`);
    const parsedCat = JSON.parse(raw).catalogs["cat-1"];
    assert.ok(Object.keys(parsedCat.outgoingRecoveries).length <= WORKSPACE_DRAFT_LIMITS.outgoingRecoveriesPerCatalog);
    for (const rec of Object.values(parsedCat.outgoingRecoveries)) {
      if (Array.isArray(rec.activations)) {
        assert.ok(rec.activations.length <= WORKSPACE_DRAFT_LIMITS.outgoingRecoveriesPerCatalog);
      }
    }

    const fresh = createStore("fresh");
    const loadedNamed = fresh.adoptContext(orgNamed("ws-a", 132), { tabs });
    assert.equal(loadedNamed.composerByTabId.get("t1"), origT1, `${label}: named t1 intact`);
    assert.equal(loadedNamed.composerByTabId.get("t2"), origT2, `${label}: named t2 intact`);
    assert.equal(loadedNamed.restoredDrafts.records.find(r => r.id === "draft:mid-s1")?.text, origStandalone, `${label}: named standalone intact`);

    const loadedAuto = fresh.adoptContext(
      makeOrg({
        workspaceId: "ws-a",
        activationGeneration: 133,
        revision: 133,
        loadedRevisionId: "rev-auto-missed",
        loadedOriginActivationGeneration: originAct,
      }),
      { tabs },
    );
    assert.equal(loadedAuto.composerByTabId.get("t1"), origT1, `${label}: automatic draft must preserve unchanged t1`);
    assert.equal(loadedAuto.composerByTabId.get("t2"), `Late edit (${label})`, `${label}: automatic draft must include late t2`);
    assert.equal(loadedAuto.restoredDrafts.records.find(r => r.id === "draft:mid-s1")?.text, origStandalone, `${label}: automatic draft must preserve unchanged standalone draft`);
  }
});

test("known exact automaticDraft hint refreshed after intermediate late edits preserves unchanged baseline alongside late edits", () => {
  for (const [label, originAct, mergeBeforeEdit] of [
    ["earliest-refreshed", 1, true],
    ["intermediate-refreshed-merged", 3, true],
    ["intermediate-refreshed-unmerged", 3, false],
    ["recent-refreshed", 129, true],
  ]) {
    let clock = 800_000;
    const mem = memoryStorage();
    const createStore = (instanceId) =>
      createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId });

    const main = createStore("main");
    const pane2 = createStore("pane-2");
    const tab1 = savedTab("t1", "/proj/known-s1.jsonl", "sess-known-1");
    const tab2 = savedTab("t2", "/proj/known-s2.jsonl", "sess-known-2");
    const tabs = [tab1, tab2];
    const orgNamed = (ws, act) => makeOrg({
      workspaceId: ws,
      initialWorkspaceId: "ws-a",
      activationGeneration: act,
      revision: act,
      sourceNamedWorkspaceId: ws,
      sourceNamedRevisionId: `rev-${ws}`,
      loadedRevisionId: `rev-${ws}`,
    });

    const origT1 = "UNIQUE_MID_KNOWN_ORIG_T1";
    const origT2 = "UNIQUE_MID_KNOWN_ORIG_T2";
    const origStandalone = "UNIQUE_MID_KNOWN_STANDALONE";
    const autoHint = {
      slotId: AUTOMATIC_WORKSPACE_SLOT_ID,
      revisionId: "rev-auto-known",
      originWorkspaceId: "ws-a",
      originActivationGeneration: originAct,
    };

    main.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1 }), { tabs });
    assert.equal(main.setComposerTextForTab(tab1, origT1), true);
    assert.equal(main.setComposerTextForTab(tab2, origT2), true);
    const baseDraftTs = clock;
    assert.equal(main.saveStandaloneDrafts({
      activeId: "draft:known-s1",
      records: [{ id: "draft:known-s1", text: origStandalone, cwd: "/proj", title: "Known S1", pinOrder: 2, revision: 1, updatedAt: baseDraftTs }],
    }).ok, true);
    assert.equal(main.snapshotNamedRevision("rev-ws-a", {
      tabs,
      composerEntries: [["t1", origT1], ["t2", origT2]],
      draftSnapshot: {
        activeId: "draft:known-s1",
        records: [{ id: "draft:known-s1", text: origStandalone, cwd: "/proj", title: "Known S1", pinOrder: 2, revision: 1, updatedAt: baseDraftTs }],
      },
      sourceNamedWorkspaceId: "ws-a",
    }), true);
    main.adoptContext(orgNamed("ws-a", 1), { tabs });

    for (let i = 1; i <= 65; i += 1) {
      if (i * 2 - 1 === originAct) {
        pane2.adoptContext(orgNamed("ws-a", originAct), { tabs });
        assert.equal(pane2.getComposerTextForTab(tab1), origT1);
        assert.equal(pane2.getComposerTextForTab(tab2), origT2);
      }
      main.adoptContext(orgNamed("ws-b", i * 2), {
        automaticDraft: i * 2 > originAct ? autoHint : null,
        savedAutomaticDraft: i * 2 - 1 === originAct,
        previousTabs: tabs,
        previousComposerEntries: [["t1", origT1], ["t2", origT2]],
        previousDraftSnapshot: {
          activeId: "draft:known-s1",
          records: [{ id: "draft:known-s1", text: origStandalone, cwd: "/proj", title: "Known S1", pinOrder: 2, revision: 1, updatedAt: baseDraftTs }],
        },
        tabs: [],
      });
      if (i === 1) {
        main.snapshotNamedRevision("rev-ws-b", { tabs: [], sourceNamedWorkspaceId: "ws-b" });
      }
      assert.equal(main.error, "");
      main.adoptContext(orgNamed("ws-a", i * 2 + 1), {
        previousTabs: [],
        tabs,
        automaticDraft: i * 2 > originAct ? autoHint : null,
      });
      assert.equal(main.error, "");
    }

    if (mergeBeforeEdit) {
      const merged = pane2.mergeExternalStorageChange();
      assert.ok(merged);
      assert.equal(pane2.getComposerTextForTab(tab1), origT1);
      assert.equal(pane2.getComposerTextForTab(tab2), origT2);
    }

    // Pane 2 makes both a late composer edit and a late standalone draft edit on originAct.
    assert.equal(pane2.setComposerTextForTab(tab2, `Late known t2 (${label})`), true);
    const lateDraftTs = (clock += 10);
    assert.equal(pane2.saveStandaloneDrafts({
      activeId: "draft:known-late",
      records: [
        { id: "draft:known-s1", text: origStandalone, cwd: "/proj", title: "Known S1", pinOrder: 2, revision: 1, updatedAt: baseDraftTs },
        { id: "draft:known-late", text: `Late known standalone (${label})`, revision: 1, updatedAt: lateDraftTs },
      ],
    }).ok, true);

    // Main pane merges external storage and receives a refreshed same-context snapshot with the exact same automaticDraft hint.
    main.mergeExternalStorageChange();
    main.adoptContext(orgNamed("ws-a", 131), { tabs, automaticDraft: autoHint });
    assert.equal(main.error, "");

    const raw = mem.map.get(WORKSPACE_DRAFT_STORAGE_KEY);
    assert.equal(countSubstring(raw, origT1), 1, `${label}: unchanged t1 must stay stored once`);
    assert.equal(countSubstring(raw, origStandalone), 1, `${label}: unchanged standalone must stay stored once`);

    const fresh = createStore("fresh");
    const loadedNamed = fresh.adoptContext(orgNamed("ws-a", 132), { tabs });
    assert.equal(loadedNamed.composerByTabId.get("t1"), origT1);
    assert.equal(loadedNamed.composerByTabId.get("t2"), origT2);
    assert.deepEqual(loadedNamed.restoredDrafts.records.map(r => r.id), ["draft:known-s1"]);

    const loadedAuto = fresh.adoptContext(
      makeOrg({
        workspaceId: "ws-a",
        activationGeneration: 133,
        revision: 133,
        loadedRevisionId: "rev-auto-known",
        loadedOriginActivationGeneration: originAct,
      }),
      { tabs },
    );
    assert.equal(loadedAuto.composerByTabId.get("t1"), origT1, `${label}: refreshed automatic revision must retain unchanged t1`);
    assert.equal(loadedAuto.composerByTabId.get("t2"), `Late known t2 (${label})`, `${label}: refreshed automatic revision must retain late t2`);
    assert.equal(loadedAuto.restoredDrafts.records.find(r => r.id === "draft:known-s1")?.text, origStandalone, `${label}: refreshed automatic revision must retain original standalone`);
    assert.equal(loadedAuto.restoredDrafts.records.find(r => r.id === "draft:known-late")?.text, `Late known standalone (${label})`, `${label}: refreshed automatic revision must retain late standalone`);
  }
});

test("evicted intermediate baseline never copies newer working copy edits and never resurrects sent or discarded items", () => {
  // Part 1: Newer working copy edit at act 131 must not leak into act 3's late recovery.
  {
    let clock = 900_000;
    const mem = memoryStorage();
    const createStore = (instanceId) =>
      createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId });

    const main = createStore("main");
    const pane2 = createStore("pane-2");
    const tab1 = savedTab("t1", "/proj/iso-s1.jsonl", "sess-iso-1");
    const tab2 = savedTab("t2", "/proj/iso-s2.jsonl", "sess-iso-2");
    const tabs = [tab1, tab2];
    const orgNamed = (ws, act) => makeOrg({
      workspaceId: ws,
      initialWorkspaceId: "ws-a",
      activationGeneration: act,
      revision: act,
      sourceNamedWorkspaceId: ws,
      sourceNamedRevisionId: `rev-${ws}`,
      loadedRevisionId: `rev-${ws}`,
    });

    main.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1 }), { tabs });
    main.setComposerTextForTab(tab1, "Act 3 original t1");
    main.setComposerTextForTab(tab2, "Act 3 original t2");
    main.snapshotNamedRevision("rev-ws-a", {
      tabs,
      composerEntries: [["t1", "Act 3 original t1"], ["t2", "Act 3 original t2"]],
      sourceNamedWorkspaceId: "ws-a",
    });
    main.adoptContext(orgNamed("ws-a", 1), { tabs });

    for (let i = 1; i <= 65; i += 1) {
      if (i * 2 - 1 === 3) {
        pane2.adoptContext(orgNamed("ws-a", 3), { tabs });
      }
      main.adoptContext(orgNamed("ws-b", i * 2), {
        previousTabs: tabs,
        previousComposerEntries: [["t1", "Act 3 original t1"], ["t2", "Act 3 original t2"]],
        tabs: [],
      });
      if (i === 1) main.snapshotNamedRevision("rev-ws-b", { tabs: [], sourceNamedWorkspaceId: "ws-b" });
      main.adoptContext(orgNamed("ws-a", i * 2 + 1), { previousTabs: [], tabs });
    }

    // Main pane edits t1 on newer activation 131 (working copy only).
    assert.equal(main.setComposerTextForTab(tab1, "Newer act 131 working copy t1"), true);

    // Pane 2 on evicted act 3 merges storage and edits t2; it must see act 3's original t1, never act 131's edit.
    assert.ok(pane2.mergeExternalStorageChange());
    assert.equal(pane2.getComposerTextForTab(tab1), "Act 3 original t1");
    assert.equal(pane2.getComposerTextForTab(tab2), "Act 3 original t2");
    assert.equal(pane2.setComposerTextForTab(tab2, "Late act 3 t2"), true);

    const fresh = createStore("fresh");
    const latestWorking = fresh.adoptContext(orgNamed("ws-a", 131), { tabs });
    assert.equal(latestWorking.composerByTabId.get("t1"), "Newer act 131 working copy t1");
    assert.equal(latestWorking.composerByTabId.get("t2"), "Act 3 original t2");

    const autoAct3 = fresh.adoptContext(
      makeOrg({
        workspaceId: "ws-a",
        activationGeneration: 132,
        revision: 132,
        loadedRevisionId: "rev-auto-iso",
        loadedOriginActivationGeneration: 3,
      }),
      { tabs },
    );
    assert.equal(autoAct3.composerByTabId.get("t1"), "Act 3 original t1");
    assert.equal(autoAct3.composerByTabId.get("t2"), "Late act 3 t2");
  }

  // Part 2: Sent composer and discarded standalone draft must never resurrect from pane 2's baseline.
  for (const mergeBeforeEdit of [true, false]) {
    let clock = 950_000;
    const mem = memoryStorage();
    const createStore = (instanceId) =>
      createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId });

    const main = createStore("main");
    const pane2 = createStore("pane-2");
    const tab1 = savedTab("t1", "/proj/disp-s1.jsonl", "sess-disp-1");
    const tab2 = savedTab("t2", "/proj/disp-s2.jsonl", "sess-disp-2");
    const tabs = [tab1, tab2];
    const orgNamed = (ws, act) => makeOrg({
      workspaceId: ws,
      initialWorkspaceId: "ws-a",
      activationGeneration: act,
      revision: act,
      sourceNamedWorkspaceId: ws,
      sourceNamedRevisionId: `rev-${ws}`,
      loadedRevisionId: `rev-${ws}`,
    });

    main.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1 }), { tabs });
    main.setComposerTextForTab(tab1, "SENT_MID_T1");
    main.setComposerTextForTab(tab2, "KEPT_MID_T2");
    const baseDraftTs = clock;
    main.saveStandaloneDrafts({
      activeId: "draft:disp-mid",
      records: [{ id: "draft:disp-mid", text: "DISCARDED_MID_STANDALONE", revision: 1, updatedAt: baseDraftTs }],
    });
    main.snapshotNamedRevision("rev-ws-a", {
      tabs,
      composerEntries: [["t1", "SENT_MID_T1"], ["t2", "KEPT_MID_T2"]],
      draftSnapshot: {
        activeId: "draft:disp-mid",
        records: [{ id: "draft:disp-mid", text: "DISCARDED_MID_STANDALONE", revision: 1, updatedAt: baseDraftTs }],
      },
      sourceNamedWorkspaceId: "ws-a",
    });
    main.adoptContext(orgNamed("ws-a", 1), { tabs });

    for (let i = 1; i <= 65; i += 1) {
      if (i * 2 - 1 === 3) {
        pane2.adoptContext(orgNamed("ws-a", 3), { tabs });
      }
      main.adoptContext(orgNamed("ws-b", i * 2), {
        previousTabs: tabs,
        previousComposerEntries: [["t1", "SENT_MID_T1"], ["t2", "KEPT_MID_T2"]],
        previousDraftSnapshot: {
          activeId: "draft:disp-mid",
          records: [{ id: "draft:disp-mid", text: "DISCARDED_MID_STANDALONE", revision: 1, updatedAt: baseDraftTs }],
        },
        tabs: [],
      });
      if (i === 1) main.snapshotNamedRevision("rev-ws-b", { tabs: [], sourceNamedWorkspaceId: "ws-b" });
      main.adoptContext(orgNamed("ws-a", i * 2 + 1), { previousTabs: [], tabs });
    }

    // Main pane explicitly sends t1 and discards the standalone draft.
    assert.equal(main.markComposerSent(tab1, { reason: "sent" }), true);
    assert.equal(main.markDraftDisposed("draft:disp-mid", { reason: "discarded", revision: 1 }), true);

    if (mergeBeforeEdit) {
      const merged = pane2.mergeExternalStorageChange();
      assert.ok(merged);
      assert.equal(pane2.getComposerTextForTab(tab1), "", "sent t1 must not resurrect after merge");
      assert.equal(pane2.getComposerTextForTab(tab2), "KEPT_MID_T2", "unsent t2 must remain readable after merge");
      assert.equal(merged.drafts.records.some(r => r.id === "draft:disp-mid"), false, "discarded draft must not resurrect");
    }

    assert.equal(pane2.setComposerTextForTab(tab2, "Late t2 after dispose"), true);

    const raw = mem.map.get(WORKSPACE_DRAFT_STORAGE_KEY);
    assert.equal(countSubstring(raw, "SENT_MID_T1"), 0, "sent t1 must stay retired from storage");
    assert.equal(countSubstring(raw, "DISCARDED_MID_STANDALONE"), 0, "discarded standalone must stay retired from storage");

    const fresh = createStore("fresh");
    const loadedAuto = fresh.adoptContext(
      makeOrg({
        workspaceId: "ws-a",
        activationGeneration: 132,
        revision: 132,
        loadedRevisionId: "rev-auto-disp",
        loadedOriginActivationGeneration: 3,
      }),
      { tabs },
    );
    assert.equal(loadedAuto.composerByTabId.has("t1"), false, "sent t1 must never resurrect on automatic load");
    assert.equal(loadedAuto.composerByTabId.get("t2"), "Late t2 after dispose");
    assert.equal(loadedAuto.restoredDrafts.records.some(r => r.id === "draft:disp-mid"), false, "discarded draft must never resurrect");
  }

  // Part 3: Originating baseline must never leak across workspace or boot changes, and explicit clear on evicted activation stays cleared.
  {
    let clock = 980_000;
    const mem = memoryStorage();
    const createStore = (instanceId) =>
      createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId });

    const main = createStore("main");
    const pane2 = createStore("pane-2");
    const tab1 = savedTab("t1", "/proj/leak-s1.jsonl", "sess-leak-1");
    const tab2 = savedTab("t2", "/proj/leak-s2.jsonl", "sess-leak-2");
    const tabs = [tab1, tab2];
    const orgNamed = (ws, act, boot = "boot-1") => makeOrg({
      boot,
      workspaceId: ws,
      initialWorkspaceId: "ws-a",
      activationGeneration: act,
      revision: act,
      sourceNamedWorkspaceId: ws,
      sourceNamedRevisionId: `rev-${ws}`,
      loadedRevisionId: `rev-${ws}`,
    });

    main.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1 }), { tabs });
    main.setComposerTextForTab(tab1, "BOOT1_WSA_T1");
    main.setComposerTextForTab(tab2, "BOOT1_WSA_T2");
    main.snapshotNamedRevision("rev-ws-a", {
      tabs,
      composerEntries: [["t1", "BOOT1_WSA_T1"], ["t2", "BOOT1_WSA_T2"]],
      sourceNamedWorkspaceId: "ws-a",
    });
    main.adoptContext(orgNamed("ws-a", 1), { tabs });

    for (let i = 1; i <= 65; i += 1) {
      if (i * 2 - 1 === 3) {
        pane2.adoptContext(orgNamed("ws-a", 3), { tabs });
      }
      main.adoptContext(orgNamed("ws-b", i * 2), {
        previousTabs: tabs,
        previousComposerEntries: [["t1", "BOOT1_WSA_T1"], ["t2", "BOOT1_WSA_T2"]],
        tabs: [],
      });
      if (i === 1) main.snapshotNamedRevision("rev-ws-b", { tabs: [], sourceNamedWorkspaceId: "ws-b" });
      main.adoptContext(orgNamed("ws-a", i * 2 + 1), { previousTabs: [], tabs });
    }

    // Explicit clear of t1 on evicted act 3 after storage merge must clear t1 locally without dropping t2.
    assert.ok(pane2.mergeExternalStorageChange());
    assert.equal(pane2.setComposerTextForTab(tab1, ""), true);
    assert.equal(pane2.getComposerTextForTab(tab1), "");
    assert.equal(pane2.getComposerTextForTab(tab2), "BOOT1_WSA_T2");

    // Switching pane2 to a new boot with the same workspaceId and activationGeneration 3 must never leak boot-1's baseline.
    const nextBootRes = pane2.adoptContext(makeOrg({
      boot: "boot-2",
      workspaceId: "ws-a",
      initialWorkspaceId: "ws-a",
      activationGeneration: 3,
      revision: 1,
      loadedRevisionId: "rev-clean-boot2",
    }), { tabs });
    assert.equal(nextBootRes.accepted, true);
    assert.equal(nextBootRes.composerByTabId.has("t1"), false);
    assert.equal(nextBootRes.composerByTabId.has("t2"), false);
    assert.equal(pane2.getComposerTextForTab(tab1), "");
    assert.equal(pane2.getComposerTextForTab(tab2), "");
  }
});

test("retried failed write forks only its originating coalesced recovery and automatic revision without mutating sibling activations", () => {
  let clock = 1_100_000;
  const mem = memoryStorage();
  const createStore = (instanceId) =>
    createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId });

  const online = createStore("coal-online");
  const offline = createStore("coal-offline");
  const tab = savedTab("t1", "/proj/coal.jsonl", "sess-coal");
  const tabs = [tab];
  const orgNamed = (ws, act) => makeOrg({
    workspaceId: ws,
    initialWorkspaceId: "ws-a",
    activationGeneration: act,
    revision: act,
    sourceNamedWorkspaceId: ws === "ws-a" ? "ws-a" : null,
    sourceNamedRevisionId: ws === "ws-a" ? "rev-named-a" : null,
    loadedRevisionId: ws === "ws-a" ? "rev-named-a" : null,
  });

  const baseDraft = { id: "draft:coal", revision: 1, updatedAt: clock, text: "shared base draft" };
  const baseSnap = { activeId: "draft:coal", records: [baseDraft] };

  online.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1 }), { tabs });
  online.saveStandaloneDrafts(baseSnap);
  online.setComposerTextForTab(tab, "shared base composer");
  online.snapshotNamedRevision("rev-named-a", {
    tabs,
    composerEntries: [["t1", "shared base composer"]],
    draftSnapshot: baseSnap,
    sourceNamedWorkspaceId: "ws-a",
  });
  online.adoptContext(orgNamed("ws-a", 1), { tabs });
  offline.adoptContext(orgNamed("ws-a", 1), { tabs });

  // Offline pane fails a composer clear and a draft edit on activation 1.
  mem.blockWrite(true);
  assert.equal(offline.saveStandaloneDrafts({
    activeId: "draft:coal",
    records: [{ id: "draft:coal", revision: 2, updatedAt: (clock += 10), text: "act1 retried draft" }],
  }).ok, false);
  assert.equal(offline.setComposerTextForTab(tab, ""), false);
  mem.blockWrite(false);

  // Online pane leaves A1 -> B2 (automatic rev-auto-a1), returns to named A3, and leaves A3 -> B4 (automatic rev-auto-a3),
  // coalescing identical outgoing recoveries for A1 and A3 into one deduplicated entry.
  online.adoptContext(orgNamed("ws-b", 2), {
    tabs: [],
    previousTabs: tabs,
    previousComposerEntries: [["t1", "shared base composer"]],
    previousDraftSnapshot: baseSnap,
    savedAutomaticDraft: true,
    automaticDraft: {
      slotId: AUTOMATIC_WORKSPACE_SLOT_ID,
      revisionId: "rev-auto-a1",
      originWorkspaceId: "ws-a",
      originActivationGeneration: 1,
    },
  });
  online.adoptContext(orgNamed("ws-a", 3), { tabs });
  online.adoptContext(orgNamed("ws-b", 4), {
    tabs: [],
    previousTabs: tabs,
    previousComposerEntries: [["t1", "shared base composer"]],
    previousDraftSnapshot: baseSnap,
    savedAutomaticDraft: true,
    automaticDraft: {
      slotId: AUTOMATIC_WORKSPACE_SLOT_ID,
      revisionId: "rev-auto-a3",
      originWorkspaceId: "ws-a",
      originActivationGeneration: 3,
    },
  });

  // Verify A1 and A3 were coalesced before retry.
  const preDoc = JSON.parse(mem.map.get(WORKSPACE_DRAFT_STORAGE_KEY));
  const preRecoveries = Object.values(preDoc.catalogs["cat-1"].outgoingRecoveries);
  assert.equal(preRecoveries.length, 1, "identical A1 and A3 outgoing recoveries should coalesce before retry");

  // Retry offline A1 persist: must update ONLY A1's recovery and rev-auto-a1, leaving sibling A3 and rev-auto-a3 untouched!
  assert.equal(offline.persist(), true);

  const reloadA1 = createStore("reload-a1").adoptContext(
    makeOrg({
      workspaceId: "ws-a",
      activationGeneration: 5,
      revision: 5,
      loadedRevisionId: "rev-auto-a1",
      loadedOriginActivationGeneration: 1,
    }),
    { tabs },
  );
  assert.deepEqual(reloadA1.restoredDrafts.records.map(r => r.text), ["act1 retried draft"]);
  assert.equal(reloadA1.composerByTabId.get("t1") || "", "");

  const reloadA3 = createStore("reload-a3").adoptContext(
    makeOrg({
      workspaceId: "ws-a",
      activationGeneration: 6,
      revision: 6,
      loadedRevisionId: "rev-auto-a3",
      loadedOriginActivationGeneration: 3,
    }),
    { tabs },
  );
  assert.deepEqual(reloadA3.restoredDrafts.records.map(r => r.text), ["shared base draft"], "coalesced sibling A3 draft must stay untouched");
  assert.equal(reloadA3.composerByTabId.get("t1"), "shared base composer", "coalesced sibling A3 composer must stay untouched");
});
