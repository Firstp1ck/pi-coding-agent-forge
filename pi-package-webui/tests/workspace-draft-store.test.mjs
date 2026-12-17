import assert from "node:assert/strict";
import { test } from "node:test";
import { createDraftConversations, DRAFT_STORAGE_KEY } from "../public/draft-conversations.mjs";
import { SESSION_ORGANIZATION_STORAGE_KEY } from "../public/session-organization.mjs";
import {
  AUTOMATIC_WORKSPACE_SLOT_ID,
  WORKSPACE_DRAFT_STORAGE_KEY,
  buildWorkspaceLoadBody,
  buildWorkspaceSaveBody,
  compareWorkspaceOrganizationContext,
  createWorkspaceDraftStore,
  normalizeWorkspaceOrganizationContext,
  readLegacyBrowserDraftSources,
  resolveTabConversationIdentity,
} from "../public/workspace-draft-store.mjs";

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  let blockedRead = false;
  let blockedWrite = false;
  let writeError = "Storage denied";
  const storage = {
    getItem(key) {
      if (blockedRead) throw new Error("Storage read denied");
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
    blockRead: (value) => { blockedRead = value; },
    blockWrite: (value, message = "Storage denied") => { blockedWrite = value; writeError = message; },
  };
}

function makeOrg(overrides = {}) {
  return {
    boot: "boot-1",
    catalogId: "cat-1",
    workspaceId: "ws-init",
    initialWorkspaceId: "ws-init",
    activationGeneration: 1,
    revision: 1,
    status: "ready",
    readOnly: false,
    errorCode: null,
    sourceNamedWorkspaceId: null,
    sourceNamedRevisionId: null,
    loadedRevisionId: null,
    ...overrides,
  };
}

function savedTab(id, path, sessionId, extra = {}) {
  return {
    id,
    cwd: "/work/repo",
    sessionFile: path,
    sessionId,
    hasSavedSession: true,
    organizationTarget: { kind: "saved", path, sessionId },
    ...extra,
  };
}

function blankTab(id, token, boot = "boot-1", extra = {}) {
  return {
    id,
    cwd: "/work/repo",
    hasSavedSession: false,
    organizationTarget: { kind: "transient", token, boot, tabId: id, createdAt: 100, generation: 1 },
    ...extra,
  };
}

test("wire payload builders enforce contract fields, legacy fallback, and block all private draft data", () => {
  const org = makeOrg({ workspaceId: "ws-a", activationGeneration: 4, revision: 9 });
  const saveBody = buildWorkspaceSaveBody({
    name: "Workspace A",
    groups: [{ title: "Core", tabIds: ["t1", "t2"] }],
    activeTabId: "t1",
    organization: org,
    hasLocalDraftsHint: true,
    localDraftsDirty: false,
  });
  assert.deepEqual(saveBody, {
    name: "Workspace A",
    groups: [{ title: "Core", tabIds: ["t1", "t2"] }],
    activeTabId: "t1",
    boot: "boot-1",
    catalogId: "cat-1",
    workspaceId: "ws-a",
    activationGeneration: 4,
    hasLocalDraftsHint: true,
    localDraftsDirty: false,
  });

  const loadBody = buildWorkspaceLoadBody({
    organization: org,
    groups: [{ title: "Core", tabIds: ["t1", "t2"] }],
    activeTabId: "t1",
    hasLocalDraftsHint: true,
    localDraftsDirty: true,
    confirmedTabs: [{ id: "t1", actionToken: "tok-1" }, { id: "t2" }],
    targetRevisionId: "rev-b1",
  });
  assert.deepEqual(loadBody, {
    boot: "boot-1",
    catalogId: "cat-1",
    workspaceId: "ws-a",
    activationGeneration: 4,
    groups: [{ title: "Core", tabIds: ["t1", "t2"] }],
    activeTabId: "t1",
    hasLocalDraftsHint: true,
    localDraftsDirty: true,
    replaceOpenTabs: true,
    autoSaveCurrent: true,
    confirmedTabs: [{ id: "t1", actionToken: "tok-1" }, { id: "t2" }],
    targetRevisionId: "rev-b1",
  });

  // Legacy server (no organization): retains saveCurrent/discardCurrent compatibility and empty zero-tab body.
  const legacySave = buildWorkspaceSaveBody({ name: "Old", groups: [], activeTabId: "t1", organization: null });
  assert.equal("boot" in legacySave, false);
  assert.equal("hasLocalDraftsHint" in legacySave, false);
  const legacyLoadZero = buildWorkspaceLoadBody({ organization: null, legacyDecision: {} });
  assert.deepEqual(legacyLoadZero, {});
  const legacyLoadDiscard = buildWorkspaceLoadBody({ organization: null, legacyDecision: { replaceOpenTabs: true, discardCurrent: true } });
  assert.deepEqual(legacyLoadDiscard, { replaceOpenTabs: true, discardCurrent: true });

  // Private draft keys must be rejected if smuggled via legacyDecision.
  assert.throws(
    () => buildWorkspaceLoadBody({ organization: null, legacyDecision: { draftText: "secret" } }),
    /must never transmit private draft field/,
  );
  assert.throws(
    () => buildWorkspaceLoadBody({ organization: null, legacyDecision: { nested: { draftId: "draft:1" } } }),
    /must never transmit private draft field/,
  );
});

test("monotonic organization context adoption rejects stale activation, stale revision, and retired boots", () => {
  const retiredBoots = new Set(["boot-0"]);
  const current = normalizeWorkspaceOrganizationContext(makeOrg({ boot: "boot-1", activationGeneration: 3, revision: 5 }));
  assert.equal(compareWorkspaceOrganizationContext(current, makeOrg({ boot: "boot-1", activationGeneration: 2, revision: 9 })).accept, false);
  assert.equal(compareWorkspaceOrganizationContext(current, makeOrg({ boot: "boot-1", activationGeneration: 3, revision: 4 })).accept, false);
  assert.equal(compareWorkspaceOrganizationContext(current, makeOrg({ boot: "boot-1", workspaceId: "ws-other", activationGeneration: 3, revision: 6 })).accept, false);
  assert.equal(compareWorkspaceOrganizationContext(current, makeOrg({ boot: "boot-0", activationGeneration: 99, revision: 99 }), { retiredBoots }).accept, false);

  const nextAct = compareWorkspaceOrganizationContext(current, makeOrg({ boot: "boot-1", workspaceId: "ws-b", activationGeneration: 4, revision: 1 }));
  assert.equal(nextAct.accept, true);
  assert.equal(nextAct.transition, "workspace");

  const nextBoot = compareWorkspaceOrganizationContext(current, makeOrg({ boot: "boot-2", activationGeneration: 1, revision: 1 }), { retiredBoots });
  assert.equal(nextBoot.accept, true);
  assert.equal(nextBoot.transition, "boot");
});

test("A -> edit A -> B -> Named A vs Automatic draft keeps distinct revisions and remaps verified tab identities", () => {
  let clock = 1000;
  const mem = memoryStorage();
  const store = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });

  const tabA1 = savedTab("t-a1", "/proj/s1.jsonl", "sess-1");
  const tabABlank = blankTab("t-a-blank", "tok-blank-a");
  const tabSettled = savedTab("t-settled", "/proj/settled.jsonl", "sess-settled");

  // 1. Initial workspace A
  const initOrg = makeOrg({ workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 1 });
  store.adoptContext(initOrg, { tabs: [tabA1, tabABlank, tabSettled] });
  store.saveStandaloneDrafts({
    activeId: "draft:a1",
    records: [{ id: "draft:a1", text: "Named A standalone", cwd: "/proj", title: "Alpha", pinOrder: 2, revision: 1, updatedAt: clock }],
  });
  store.setComposerTextForTab(tabA1, "Named A saved composer");
  store.setComposerTextForTab(tabABlank, "Named A blank composer");
  store.setComposerTextForTab(tabSettled, "Excluded settled note", { isExcludedSettled: true });

  // 2. Explicit Save as Named A (rev-A1)
  store.snapshotNamedRevision("rev-A1", {
    tabs: [tabA1, tabABlank, tabSettled],
    composerEntries: [["t-a1", "Named A saved composer"], ["t-a-blank", "Named A blank composer"], ["t-settled", "Excluded settled note"]],
    draftSnapshot: {
      activeId: "draft:a1",
      records: [{ id: "draft:a1", text: "Named A standalone", cwd: "/proj", title: "Alpha", pinOrder: 2, revision: 1, updatedAt: clock }],
    },
    excludedSettledTabIds: new Set(["t-settled"]),
    sourceNamedWorkspaceId: "ws-a",
  });
  // Update active org to reflect named save
  const orgNamedA = makeOrg({ workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 1, revision: 2, sourceNamedWorkspaceId: "ws-a", sourceNamedRevisionId: "rev-A1", loadedRevisionId: "rev-A1" });
  store.adoptContext(orgNamedA, { tabs: [tabA1, tabABlank, tabSettled] });
  assert.equal(store.getWorkspaceDraftSignals().localDraftsDirty, false);

  // 3. Edit working copy of A after saving Named A
  store.saveStandaloneDrafts({
    activeId: "draft:a1",
    records: [{ id: "draft:a1", text: "Edited A standalone", cwd: "", title: "Alpha Edited", pinOrder: 5, revision: 2, updatedAt: clock }],
  });
  store.setComposerTextForTab(tabA1, "Edited A saved composer");
  store.setComposerTextForTab(tabABlank, "Edited A blank composer");
  assert.equal(store.getWorkspaceDraftSignals().localDraftsDirty, true);

  // 4. Switch A -> B (server creates automatic draft rev-auto-1)
  const tabB1 = savedTab("t-b1", "/proj/sb.jsonl", "sess-b");
  const orgB = makeOrg({ workspaceId: "ws-b", initialWorkspaceId: "ws-a", activationGeneration: 2, revision: 3, sourceNamedWorkspaceId: "ws-b", sourceNamedRevisionId: "rev-B1", loadedRevisionId: "rev-B1" });
  const toB = store.adoptContext(orgB, {
    tabs: [tabB1],
    previousTabs: [tabA1, tabABlank, tabSettled],
    previousComposerEntries: [["t-a1", "Edited A saved composer"], ["t-a-blank", "Edited A blank composer"], ["t-settled", "Excluded settled note"]],
    previousDraftSnapshot: {
      activeId: "draft:a1",
      records: [{ id: "draft:a1", text: "Edited A standalone", cwd: "", title: "Alpha Edited", pinOrder: 5, revision: 2, updatedAt: clock }],
    },
    excludedSettledTabIds: new Set(["t-settled"]),
    savedAutomaticDraft: true,
    automaticDraft: { slotId: AUTOMATIC_WORKSPACE_SLOT_ID, revisionId: "rev-auto-1", originWorkspaceId: "ws-a" },
  });
  assert.equal(toB.accepted, true);
  assert.deepEqual(toB.restoredDrafts.records, [], "A's drafts must not leak into B");
  assert.equal(toB.composerByTabId.get("t-b1"), undefined);

  // Excluded Settled terminal text is still recoverable when that exact Settled conversation is resumed in B!
  const resumedSettledInB = savedTab("t-b-settled", "/proj/settled.jsonl", "sess-settled");
  assert.equal(store.getComposerTextForTab(resumedSettledInB), "Excluded settled note");
  // And excluded Settled composer text alone does NOT flag B as having workspace drafts.
  assert.equal(store.getWorkspaceDraftSignals().hasLocalDraftsHint, false);

  // 5. Simulate fresh browser reload and load Named A (rev-A1) with remapped tab IDs!
  const reloaded = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const remappedTabA1 = savedTab("t-a1-remapped", "/proj/s1.jsonl", "sess-1");
  const remappedTabABlank = blankTab("t-a-blank-remapped", "tok-blank-a", "boot-2");
  const orgLoadNamedA = makeOrg({ boot: "boot-2", workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 3, revision: 4, sourceNamedWorkspaceId: "ws-a", sourceNamedRevisionId: "rev-A1", loadedRevisionId: "rev-A1" });
  const loadedNamedA = reloaded.adoptContext(orgLoadNamedA, { tabs: [remappedTabA1, remappedTabABlank] });
  assert.equal(loadedNamedA.restoredDrafts.records.length, 1);
  assert.equal(loadedNamedA.restoredDrafts.records[0].text, "Named A standalone");
  assert.equal(loadedNamedA.restoredDrafts.records[0].cwd, "/proj");
  assert.equal(loadedNamedA.restoredDrafts.records[0].title, "Alpha");
  assert.equal(loadedNamedA.restoredDrafts.records[0].pinOrder, 2);
  assert.equal(loadedNamedA.composerByTabId.get("t-a1-remapped"), "Named A saved composer");
  assert.equal(loadedNamedA.composerByTabId.get("t-a-blank-remapped"), "Named A blank composer");

  // 6. Now load Automatic Draft (rev-auto-1) -> restores the EDITED copy distinctly from Named A!
  const remappedAutoA1 = savedTab("t-auto-1", "/proj/s1.jsonl", "sess-1");
  const remappedAutoBlank = blankTab("t-auto-blank", "tok-blank-a", "boot-2");
  const orgLoadAuto = makeOrg({ boot: "boot-2", workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 4, revision: 5, sourceNamedWorkspaceId: "ws-a", sourceNamedRevisionId: "rev-A1", loadedRevisionId: "rev-auto-1" });
  const loadedAuto = reloaded.adoptContext(orgLoadAuto, { tabs: [remappedAutoA1, remappedAutoBlank] });
  assert.equal(loadedAuto.restoredDrafts.records.length, 1);
  assert.equal(loadedAuto.restoredDrafts.records[0].text, "Edited A standalone");
  assert.equal(loadedAuto.restoredDrafts.records[0].cwd, undefined, "No Project choice preserved");
  assert.equal(loadedAuto.restoredDrafts.records[0].title, "Alpha Edited");
  assert.equal(loadedAuto.restoredDrafts.records[0].pinOrder, 5);
  assert.equal(loadedAuto.composerByTabId.get("t-auto-1"), "Edited A saved composer");
  assert.equal(loadedAuto.composerByTabId.get("t-auto-blank"), "Edited A blank composer");
});

test("never rebinds private composer text to a replacement file at same path or legacy path-only descriptor", () => {
  let clock = 2000;
  const mem = memoryStorage();
  const store = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });

  const original = savedTab("t1", "/proj/shared.jsonl", "sess-original");
  store.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1 }), { tabs: [original] });
  store.setComposerTextForTab(original, "Private prompt for original session");
  store.snapshotNamedRevision("rev-1", {
    tabs: [original],
    composerEntries: [["t1", "Private prompt for original session"]],
    draftSnapshot: { activeId: null, records: [] },
  });

  // Replacement file at exact same path with different sessionId
  const replacement = savedTab("t2", "/proj/shared.jsonl", "sess-replacement");
  // Legacy path-only descriptor (no organizationTarget / no verified sessionId)
  const legacyPathOnly = { id: "t3", cwd: "/proj", sessionFile: "/proj/shared.jsonl", organizationTarget: null };
  assert.equal(resolveTabConversationIdentity(legacyPathOnly), null);

  const loaded = store.adoptContext(
    makeOrg({ workspaceId: "ws-a", activationGeneration: 2, loadedRevisionId: "rev-1" }),
    { tabs: [replacement, legacyPathOnly] },
  );
  assert.equal(loaded.composerByTabId.has("t2"), false, "replacement sessionId at same path must never inherit private text");
  assert.equal(loaded.composerByTabId.has("t3"), false, "legacy path-only tab must never inherit private text");

  // Original verified identity still recovers its text intact.
  assert.equal(store.getComposerTextForTab(savedTab("t4", "/proj/shared.jsonl", "sess-original")), "Private prompt for original session");
});

test("sent and discarded drafts and sent composer prompts never resurrect from older revision snapshots", () => {
  let clock = 3000;
  const mem = memoryStorage();
  const store = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const tab = savedTab("t1", "/proj/s1.jsonl", "sess-1");

  store.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1 }), { tabs: [tab] });
  store.saveStandaloneDrafts({
    activeId: "draft:d1",
    records: [
      { id: "draft:d1", text: "Will be sent", revision: 1, updatedAt: clock },
      { id: "draft:d2", text: "Will be discarded", revision: 1, updatedAt: clock },
      { id: "draft:d3", text: "Stays unsent", revision: 1, updatedAt: clock },
    ],
  });
  store.setComposerTextForTab(tab, "Prompt about to send");
  store.snapshotNamedRevision("rev-A1", {
    tabs: [tab],
    composerEntries: [["t1", "Prompt about to send"]],
    draftSnapshot: {
      activeId: "draft:d1",
      records: [
        { id: "draft:d1", text: "Will be sent", revision: 1, updatedAt: clock },
        { id: "draft:d2", text: "Will be discarded", revision: 1, updatedAt: clock },
        { id: "draft:d3", text: "Stays unsent", revision: 1, updatedAt: clock },
      ],
    },
  });

  // Dispose d1 (sent), d2 (discarded), and send tab composer prompt.
  store.markDraftDisposed("draft:d1", { reason: "sent", revision: 1 });
  store.markDraftDisposed("draft:d2", { reason: "discarded", revision: 1 });
  store.markComposerSent(tab, { reason: "sent" });

  // Switch away and load rev-A1 again: sent/discarded items must NOT resurrect!
  store.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: 2 }), { tabs: [] });
  const backToA = store.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 3, loadedRevisionId: "rev-A1" }), { tabs: [tab] });
  assert.deepEqual(backToA.restoredDrafts.records.map(r => r.id), ["draft:d3"]);
  assert.equal(backToA.composerByTabId.has("t1"), false);
});

test("split panes merge concurrent edits and protect late edits flushed after automatic switch", () => {
  let clock = 4000;
  const mem = memoryStorage();
  const paneA = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId: "pane-a" });
  const paneB = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId: "pane-b" });

  const tab1 = savedTab("t1", "/proj/s1.jsonl", "sess-1");
  const tab2 = savedTab("t2", "/proj/s2.jsonl", "sess-2");
  const orgA = makeOrg({ workspaceId: "ws-a", activationGeneration: 1 });
  paneA.adoptContext(orgA, { tabs: [tab1, tab2] });
  paneB.adoptContext(orgA, { tabs: [tab1, tab2] });

  paneA.setComposerTextForTab(tab1, "Pane A edit on tab 1");
  paneB.setComposerTextForTab(tab2, "Pane B edit on tab 2");
  // Pane A persists another edit on tab 1 without overwriting Pane B's tab 2 edit.
  paneA.setComposerTextForTab(tab1, "Pane A second edit on tab 1");

  const mergedInA = paneA.mergeExternalStorageChange();
  assert.equal(paneA.getComposerTextForTab(tab1), "Pane A second edit on tab 1");
  assert.equal(paneA.getComposerTextForTab(tab2), "Pane B edit on tab 2");
  assert.ok(mergedInA);

  // Pane A switches ws-a -> ws-b creating automatic draft rev-auto-1.
  paneA.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: 2 }), {
    tabs: [],
    previousTabs: [tab1, tab2],
    previousComposerEntries: [["t1", "Pane A second edit on tab 1"]],
    savedAutomaticDraft: true,
    automaticDraft: { slotId: AUTOMATIC_WORKSPACE_SLOT_ID, revisionId: "rev-auto-1", originWorkspaceId: "ws-a" },
  });

  // Pane B (unaware of switch yet) flushes a late edit on tab 2 into ws-a.
  paneB.setComposerTextForTab(tab2, "Late split-pane edit after switch");

  // Loading rev-auto-1 recovers Pane B's newer late edit instead of overwriting it with the older snapshot!
  const restoredAuto = paneA.adoptContext(
    makeOrg({ workspaceId: "ws-a", activationGeneration: 3, loadedRevisionId: "rev-auto-1" }),
    { tabs: [tab1, tab2] },
  );
  assert.equal(restoredAuto.composerByTabId.get("t1"), "Pane A second edit on tab 1");
  assert.equal(restoredAuto.composerByTabId.get("t2"), "Late split-pane edit after switch");
});

test("catalog switch captures old drafts before binding new catalog and never leaks across catalogs", () => {
  let clock = 5000;
  const mem = memoryStorage();
  const store = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const tab1 = savedTab("t1", "/proj/s1.jsonl", "sess-1");

  store.adoptContext(makeOrg({ catalogId: "cat-1", workspaceId: "ws-1", initialWorkspaceId: "ws-1", activationGeneration: 1 }), { tabs: [tab1] });
  store.setComposerTextForTab(tab1, "Catalog 1 draft");

  const toCat2 = store.adoptContext(
    makeOrg({ boot: "boot-2", catalogId: "cat-2", workspaceId: "ws-1", initialWorkspaceId: "ws-1", activationGeneration: 1 }),
    {
      tabs: [tab1],
      previousTabs: [tab1],
      previousComposerEntries: [["t1", "Catalog 1 draft"]],
      previousDraftSnapshot: {
        activeId: "draft:cat1",
        records: [{ id: "draft:cat1", text: "Cat 1 standalone", revision: 1, updatedAt: clock }],
      },
    },
  );
  assert.equal(toCat2.transition, "catalog");
  assert.equal(toCat2.composerByTabId.has("t1"), false, "Catalog 1 text must not leak into Catalog 2");
  assert.deepEqual(toCat2.restoredDrafts.records, []);

  // Returning to Catalog 1 recovers the captured drafts intact.
  const backToCat1 = store.adoptContext(
    makeOrg({ boot: "boot-3", catalogId: "cat-1", workspaceId: "ws-1", initialWorkspaceId: "ws-1", activationGeneration: 2 }),
    { tabs: [tab1] },
  );
  assert.equal(backToCat1.composerByTabId.get("t1"), "Catalog 1 draft");
  assert.deepEqual(backToCat1.restoredDrafts.records.map(r => r.text), ["Cat 1 standalone"]);
});

test("legacy drafts import into initial workspace only, preserve legacy records for rollback, and never mirror globally", () => {
  let clock = 6000;
  const legacyDraftRaw = JSON.stringify({
    version: 1,
    activeId: "draft:legacy1",
    records: [{ id: "draft:legacy1", text: "Pre-upgrade standalone", cwd: "/legacy", revision: 1, updatedAt: 100 }],
  });
  const legacyOrgRaw = JSON.stringify({
    version: 1,
    entries: [{ draftId: "draft:legacy1", title: "Legacy Title", pin: 3 }],
  });
  const legacyDesktopRaw = JSON.stringify({
    v: 1,
    drafts: { "tab-1": "Legacy desktop composer" },
    savedAt: 100,
  });
  const mem = memoryStorage({
    [DRAFT_STORAGE_KEY]: legacyDraftRaw,
    [SESSION_ORGANIZATION_STORAGE_KEY]: legacyOrgRaw,
    "pi-webui-composer-drafts-v1": legacyDesktopRaw,
  });

  const store = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const liveTab = savedTab("tab-1", "/legacy/s1.jsonl", "sess-legacy");
  const legacySources = readLegacyBrowserDraftSources({ storage: () => mem.storage });

  // Non-initial workspace does NOT import legacy records.
  const nonInit = store.adoptContext(
    makeOrg({ catalogId: "cat-noninit", workspaceId: "ws-other", initialWorkspaceId: "ws-init", activationGeneration: 2 }),
    { tabs: [liveTab], legacySources },
  );
  assert.equal(nonInit.legacyImported, false);
  assert.deepEqual(nonInit.restoredDrafts.records, []);

  // Initial workspace imports legacy standalone drafts (with title/pin) and verified live composer drafts once.
  const init = store.adoptContext(
    makeOrg({ catalogId: "cat-main", workspaceId: "ws-init", initialWorkspaceId: "ws-init", activationGeneration: 1 }),
    { tabs: [liveTab], legacySources },
  );
  assert.equal(init.legacyImported, true);
  assert.equal(init.restoredDrafts.records.length, 1);
  assert.equal(init.restoredDrafts.records[0].text, "Pre-upgrade standalone");
  assert.equal(init.restoredDrafts.records[0].title, "Legacy Title");
  assert.equal(init.restoredDrafts.records[0].pinOrder, 3);
  assert.equal(init.composerByTabId.get("tab-1"), "Legacy desktop composer");

  // Bind draftConversations in scoped mode and edit: legacy keys remain completely untouched for rollback!
  const drafts = createDraftConversations({ storage: () => mem.storage });
  drafts.bindScopeAdapter({
    writeSnapshot: (snapshot, opts) => store.saveStandaloneDrafts(snapshot, opts),
    onDispose: (id, opts) => store.markDraftDisposed(id, opts),
  }, init.restoredDrafts);
  drafts.edit("draft:legacy1", "Edited inside scoped workspace");
  assert.equal(mem.map.get(DRAFT_STORAGE_KEY), legacyDraftRaw, "legacy standalone drafts must remain untouched for rollback");
  assert.equal(mem.map.get(SESSION_ORGANIZATION_STORAGE_KEY), legacyOrgRaw, "legacy organization must remain untouched for rollback");
  assert.equal(mem.map.get("pi-webui-composer-drafts-v1"), legacyDesktopRaw, "legacy desktop drafts must remain untouched for rollback");

  // Switching to a second workspace in the same catalog never re-seeds from legacy records.
  const ws2 = store.adoptContext(
    makeOrg({ catalogId: "cat-main", workspaceId: "ws-2", initialWorkspaceId: "ws-init", activationGeneration: 2 }),
    { tabs: [], legacySources },
  );
  assert.equal(ws2.legacyImported, false);
  assert.deepEqual(ws2.restoredDrafts.records, []);
});

test("blank tab promotion moves local composer text atomically from transient token to verified saved identity", () => {
  let clock = 7000;
  const mem = memoryStorage();
  const store = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const before = blankTab("tab-1", "tok-promote");
  const after = savedTab("tab-1", "/proj/new.jsonl", "sess-new");

  store.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1 }), { tabs: [before] });
  store.setComposerTextForTab(before, "Draft typed before first save");
  assert.equal(store.promoteTabIdentity(before, after), true);
  assert.equal(store.getComposerTextForTab(after), "Draft typed before first save");
  assert.equal(store.getComposerTextForTab(before), "");
});

test("storage denied and quota errors warn while retaining accessible recoverable in-memory text", () => {
  let clock = 8000;
  const mem = memoryStorage();
  const store = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const tab = savedTab("t1", "/proj/s1.jsonl", "sess-1");
  store.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1 }), { tabs: [tab] });

  mem.blockWrite(true, "QuotaExceededError");
  const ok = store.setComposerTextForTab(tab, "Unsaved critical prompt during quota failure");
  assert.equal(ok, false);
  assert.match(store.error, /could not be saved.*QuotaExceededError/);
  assert.equal(store.getComposerTextForTab(tab), "Unsaved critical prompt during quota failure");
  const recoverable = store.getRecoverableTextSnapshot();
  assert.equal(recoverable.length, 1);
  assert.equal(recoverable[0].text, "Unsaved critical prompt during quota failure");

  // Recovery once storage is available again clears the error.
  mem.blockWrite(false);
  assert.equal(store.persist(), true);
  assert.equal(store.error, "");
  assert.ok(mem.map.has(WORKSPACE_DRAFT_STORAGE_KEY));
});

test("scoped draftConversations supports title, pinOrder, ensureBlank deduplication, and clean legacy fallback", () => {
  const mem = memoryStorage();
  let serial = 0;
  const drafts = createDraftConversations({ storage: () => mem.storage, randomId: () => `scoped-${++serial}`, now: () => 500 });
  const persistedSnapshots = [];
  drafts.bindScopeAdapter({
    writeSnapshot(snapshot) {
      persistedSnapshots.push(snapshot);
      return { ok: true, error: "" };
    },
  }, { activeId: "blank", records: [] });

  // Repeated ensureBlank on empty workspace reuses the single blank draft (no duplicates!).
  const b1 = drafts.ensureBlank();
  const b2 = drafts.ensureBlank();
  assert.equal(b1, b2);

  drafts.edit(b1, "Scoped draft body");
  drafts.save(b1);
  drafts.setTitle(b1, "Custom Draft Title");
  drafts.setPinOrder(b1, 4);
  drafts.setCwd(b1, "/proj/alpha");
  const current = drafts.get(b1);
  assert.equal(current.title, "Custom Draft Title");
  assert.equal(current.pinOrder, 4);
  assert.equal(current.cwd, "/proj/alpha");
  assert.equal(mem.map.has(DRAFT_STORAGE_KEY), false, "scoped adapter must never write legacy DRAFT_STORAGE_KEY");
  assert.equal(persistedSnapshots.at(-1).records[0].title, "Custom Draft Title");
  assert.equal(persistedSnapshots.at(-1).records[0].pinOrder, 4);

  // Unbinding returns cleanly to legacy storage mode.
  drafts.unbindScopeAdapter();
  assert.equal(drafts.scoped, false);
});

test("server restart preserves dirty working copy instead of reverting to loadedRevisionId", () => {
  let clock = 9000;
  const mem = memoryStorage();
  const store = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const tab = savedTab("t1", "/proj/s1.jsonl", "sess-1");

  store.adoptContext(makeOrg({ boot: "boot-1", workspaceId: "ws-a", activationGeneration: 1 }), { tabs: [tab] });
  store.setComposerTextForTab(tab, "Saved A text");
  store.snapshotNamedRevision("rev-A1", {
    tabs: [tab],
    composerEntries: [["t1", "Saved A text"]],
    draftSnapshot: { activeId: null, records: [] },
    sourceNamedWorkspaceId: "ws-a",
  });
  store.adoptContext(makeOrg({ boot: "boot-1", workspaceId: "ws-a", activationGeneration: 1, revision: 2, sourceNamedWorkspaceId: "ws-a", sourceNamedRevisionId: "rev-A1", loadedRevisionId: "rev-A1" }), { tabs: [tab] });

  // Edit after save -> working copy is dirty.
  store.setComposerTextForTab(tab, "Unsaved edit before restart");

  // Server restarts (boot-2) on same workspace/revision.
  const reloaded = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const afterRestart = reloaded.adoptContext(
    makeOrg({ boot: "boot-2", workspaceId: "ws-a", activationGeneration: 1, revision: 2, sourceNamedWorkspaceId: "ws-a", sourceNamedRevisionId: "rev-A1", loadedRevisionId: "rev-A1" }),
    { tabs: [tab] },
  );
  assert.equal(afterRestart.composerByTabId.get("t1"), "Unsaved edit before restart");
});

test("partial load failure preserves automatic draft snapshot and stale responses never overwrite newer activation", () => {
  let clock = 10_000;
  const mem = memoryStorage();
  const store = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const tabA = savedTab("t-a", "/proj/a.jsonl", "sess-a");
  const tabB = savedTab("t-b", "/proj/b.jsonl", "sess-b");

  store.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 2 }), { tabs: [tabA] });
  store.setComposerTextForTab(tabA, "Outgoing prompt before partial failure");

  // Server saved automatic draft before partial load failure left ws-a active (or partially switched).
  assert.equal(store.snapshotAutomaticDraft("rev-auto-partial", {
    originWorkspaceId: "ws-a",
    tabs: [tabA],
    composerEntries: [["t-a", "Outgoing prompt before partial failure"]],
    draftSnapshot: { activeId: "draft:p1", records: [{ id: "draft:p1", text: "Draft before failure", revision: 1, updatedAt: clock }] },
  }), true);

  // Advance to ws-b at activationGeneration 3.
  const switched = store.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: 3 }), {
    tabs: [tabB],
    previousTabs: [tabA],
    previousComposerEntries: [["t-a", "Outgoing prompt before partial failure"]],
  });
  assert.equal(switched.accepted, true);

  // Stale response from activationGeneration 2 is rejected without touching ws-b.
  const stale = store.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 2, revision: 99 }), { tabs: [tabA] });
  assert.equal(stale.accepted, false);
  assert.equal(stale.reason, "stale_activation");
  assert.equal(store.activeContext.workspaceId, "ws-b");

  // Loading the preserved partial automatic draft recovers both composer and standalone draft.
  const recovered = store.adoptContext(
    makeOrg({ workspaceId: "ws-a", activationGeneration: 4, loadedRevisionId: "rev-auto-partial" }),
    { tabs: [savedTab("t-a-new", "/proj/a.jsonl", "sess-a")] },
  );
  assert.equal(recovered.composerByTabId.get("t-a-new"), "Outgoing prompt before partial failure");
  assert.deepEqual(recovered.restoredDrafts.records.map(r => r.text), ["Draft before failure"]);
});

test("reconnect to empty workspace preserves single blank draft without duplicates", () => {
  let clock = 11_000;
  const mem = memoryStorage();
  const store = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  let serial = 0;
  const drafts = createDraftConversations({ storage: () => mem.storage, randomId: () => `empty-${++serial}`, now: () => clock });

  const orgEmpty = makeOrg({ workspaceId: "ws-empty", activationGeneration: 1 });
  const init = store.adoptContext(orgEmpty, { tabs: [] });
  drafts.bindScopeAdapter({
    writeSnapshot: (snapshot, opts) => store.saveStandaloneDrafts(snapshot, opts),
  }, init.restoredDrafts);
  const firstBlank = drafts.ensureBlank();
  assert.ok(firstBlank);

  // Reconnect with same activation returns same transition and keeps single blank draft.
  const reconnect = store.adoptContext(makeOrg({ workspaceId: "ws-empty", activationGeneration: 1 }), { tabs: [] });
  assert.equal(reconnect.transition, "same");
  assert.equal(drafts.ensureBlank(), firstBlank);

  // Switch to another empty workspace does not create duplicate blank drafts.
  const secondEmpty = store.adoptContext(makeOrg({ workspaceId: "ws-empty-2", activationGeneration: 2 }), { tabs: [] });
  drafts.replaceScopedSnapshot(secondEmpty.restoredDrafts, { preserveBlankSelection: true });
  const secondBlank = drafts.ensureBlank();
  assert.equal(drafts.ensureBlank(), secondBlank);
  assert.deepEqual(drafts.list(), []);
});

test("unreadable or future-version scoped storage stays untouched while keeping edits recoverable in memory", () => {
  for (const raw of ["{corrupt-json", JSON.stringify({ version: 99, catalogs: {} })]) {
    const mem = memoryStorage({ [WORKSPACE_DRAFT_STORAGE_KEY]: raw });
    const store = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => 500 });
    assert.equal(store.unreadable, true);
    assert.match(store.error, /could not be loaded/);
    const tab = savedTab("t1", "/proj/s1.jsonl", "sess-1");
    store.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1 }), { tabs: [tab] });
    assert.equal(store.setComposerTextForTab(tab, "Keep me recoverable"), false);
    assert.equal(mem.map.get(WORKSPACE_DRAFT_STORAGE_KEY), raw, "corrupt/future storage must never be overwritten");
    assert.equal(store.getComposerTextForTab(tab), "Keep me recoverable");
    assert.equal(store.getRecoverableTextSnapshot()[0].text, "Keep me recoverable");
  }
});
