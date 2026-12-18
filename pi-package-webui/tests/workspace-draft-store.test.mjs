import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { createDraftConversations, DRAFT_STORAGE_KEY } from "../public/draft-conversations.mjs";
import { createSessionComposerStore } from "../public/session-composer-store.mjs";
import { SESSION_ORGANIZATION_STORAGE_KEY } from "../public/session-organization.mjs";
import { SESSION_SHELF_STORAGE_KEY } from "../public/session-shelf-state.mjs";
import {
  evaluateBootObservation,
  evaluateSidebarContextTransition,
  isStaleHealthProbeResult,
  normalizeSidebarOrganizationContext,
  sameSidebarContextScope,
  sidebarCatalogKey,
  sidebarContextScopeKey,
} from "../public/sidebar-context-policy.mjs";
import {
  AUTOMATIC_WORKSPACE_SLOT_ID,
  WORKSPACE_DRAFT_LIMITS,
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

  // Initial workspace imports legacy standalone drafts (with title/pin) once,
  // while bare tabId composer text without continuity evidence stays in manual recovery.
  const init = store.adoptContext(
    makeOrg({ catalogId: "cat-main", workspaceId: "ws-init", initialWorkspaceId: "ws-init", activationGeneration: 1 }),
    { tabs: [liveTab], legacySources },
  );
  assert.equal(init.legacyImported, true);
  assert.equal(init.restoredDrafts.records.length, 1);
  assert.equal(init.restoredDrafts.records[0].text, "Pre-upgrade standalone");
  assert.equal(init.restoredDrafts.records[0].title, "Legacy Title");
  assert.equal(init.restoredDrafts.records[0].pinOrder, 3);
  assert.equal(init.composerByTabId.has("tab-1"), false, "bare tabId legacy composer text must not attach without continuity evidence");
  assert.equal(store.getComposerTextForTab(liveTab), "");
  assert.ok(
    store.getRecoverableTextSnapshot().some(item => item.kind === "legacy-composer" && item.text === "Legacy desktop composer"),
    "unverified legacy composer text must remain accessible for manual recovery",
  );
  assert.ok(store.recoveryNotice && store.recoveryNotice.length > 0, "unverified legacy composer text must surface a recovery notice");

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

// ---- Sol R1 Regressions (Findings 1-7) ------------------------------------

const APP_JS_SOURCE = readFileSync(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/app.js"),
  "utf8",
);

function extractAppFunction(source, signature) {
  const start = source.indexOf(signature);
  assert.ok(start >= 0, `Could not find ${signature} in public/app.js`);
  const parenStart = source.indexOf("(", start);
  assert.ok(parenStart >= 0, `Could not find parameter list for ${signature}`);
  let parenDepth = 0;
  let paramEnd = -1;
  for (let i = parenStart; i < source.length; i += 1) {
    if (source[i] === "(") parenDepth += 1;
    else if (source[i] === ")") {
      parenDepth -= 1;
      if (parenDepth === 0) {
        paramEnd = i;
        break;
      }
    }
  }
  assert.ok(paramEnd > parenStart, `Unterminated parameter list for ${signature}`);
  const braceStart = source.indexOf("{", paramEnd);
  assert.ok(braceStart >= 0, `Could not find opening brace for ${signature}`);
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;
  let escape = false;
  for (let i = braceStart; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (inLineComment) {
      if (ch === "\n") inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }
    if (escape) {
      escape = false;
      continue;
    }
    if (inSingle) {
      if (ch === "\\") escape = true;
      else if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === "\\") escape = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inTemplate) {
      if (ch === "\\") escape = true;
      else if (ch === "`") inTemplate = false;
      continue;
    }
    if (ch === "/" && next === "/") {
      inLineComment = true;
      i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      inBlockComment = true;
      i += 1;
      continue;
    }
    if (ch === "'") { inSingle = true; continue; }
    if (ch === '"') { inDouble = true; continue; }
    if (ch === "`") { inTemplate = true; continue; }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`Unterminated function ${signature}`);
}

function createAppUiHarness({ mem, apiHandler, now = () => 1000, mobile = false } = {}) {
  const promptInput = { value: "" };
  const elements = { promptInput, composer: { append() {} } };
  const workspaceDraftStore = createWorkspaceDraftStore({ storage: () => mem.storage, now });
  const draftConversations = createDraftConversations({ storage: () => mem.storage, now });
  const composerStore = createSessionComposerStore();

  const fnSources = [
    "function readDesktopDrafts(",
    "function persistDesktopDrafts(",
    "function restoreDesktopDrafts(",
    "function readMobileContinuityState(",
    "function persistMobileContinuityState(",
    "function restoreMobileContinuityState(",
    "function getWorkspaceOrganizationContext(",
    "function isWorkspaceOrganizationSupported(",
    "function isWorkspaceOrganizationDegraded(",
    "function currentExcludedSettledTabIds(",
    "function currentPinnedTabIds(",
    "function flushActiveInputIntoLocalStores(",
    "function flushScopedComposerDrafts(",
    "function restoreScopedComposerDraftsForTabs(",
    "function reconcileLiveTabIdentityPromotions(",
    "function bindDraftConversationsToWorkspaceStore(",
    "function getWorkspaceDraftSignals(",
    "function captureOutgoingWorkspaceDrafts(",
    "function adoptWorkspaceOrganizationContext(",
    "function setSavedWorkspaces(",
    "async function hydrateLoadedWorkspaceActiveTab(",
    "function retireClosedWorkspaceTabContexts(",
    "async function handleWorkspaceLoadedEvent(",
    "async function loadWebuiWorkspace(",
    "function restoreActiveDraft(",
    "async function refreshTabs(",
  ].map((sig) => extractAppFunction(APP_JS_SOURCE, sig));

  // Include any helper functions added in app.js for prompt ownership / workspace load tracking.
  for (const optionalSig of [
    "function browserRetiredBootSets(",
    "function isBrowserBootRetired(",
    "function retireBrowserBoot(",
    "function recordBrowserOnlineObservation(",
    "function recordAcceptedSidebarContext(",
    "function captureBrowserContextRequestToken(",
    "function evaluateIncomingBrowserOrganizationContext(",
    "function evaluateIncomingBrowserBoot(",
    "function isStaleBrowserHealthFailure(",
    "function workspaceContextOwnershipKey(",
    "function workspaceActivationKey(",
    "function currentPromptInputOwner(",
    "function syncPromptInputOwner(",
    "function promptInputMatchesCurrentOwner(",
    "function clearLegacyHydratedComposerCache(",
    "function clearPendingDraftPersistTimers(",
    "function markWorkspaceLoadActivationHandled(",
    "function hasHandledWorkspaceLoadActivation(",
    "function markWorkspaceGroupActivationHandled(",
    "function hasHandledWorkspaceGroupActivation(",
    "function storedTerminalCustomGroupActivationKey(",
    "function resolveApplicableWorkspaceLayout(",
    "function resolveWorkspaceLayoutActiveTabId(",
    "function applyWorkspaceLayoutFromTabsSnapshot(",
    "function captureWorkspaceScopeGuard(",
    "function workspaceScopeGuardConflict(",
    "function workspaceTabIdentitySignature(",
    "function captureWorkspaceLoadConfirmation(",
    "function workspaceLoadConfirmationConflict(",
    "function workspaceLoadConflictMessage(",
    "function rememberLegacyHydratedComposerDraft(",
    "function clearLegacyHydratedComposerDraft(",
  ]) {
    if (APP_JS_SOURCE.indexOf(optionalSig) >= 0) {
      fnSources.unshift(extractAppFunction(APP_JS_SOURCE, optionalSig));
    }
  }

  const sandbox = {
    console,
    Map,
    Set,
    Promise,
    Date,
    Object,
    Array,
    Number,
    String,
    Boolean,
    JSON,
    Math,
    Error,
    setTimeout,
    clearTimeout,
    encodeURIComponent,
    structuredClone,
    localStorage: mem.storage,
    browserStorage: mem.storage,
    elements,
    workspaceDraftStore,
    draftConversations,
    composerStore,
    AUTOMATIC_WORKSPACE_SLOT_ID,
    WORKSPACE_DRAFT_STORAGE_KEY,
    DESKTOP_DRAFT_STORAGE_KEY: "pi-webui-composer-drafts-v1",
    MOBILE_CONTINUITY_STORAGE_KEY: "pi-webui-mobile-continuity-v1",
    MOBILE_CONTINUITY_MAX_SESSIONS: 20,
    MOBILE_FAILED_SEND_RECOVERY_TTL_MS: 600_000,
    ATTACHMENT_MAX_FILES: 10,
    DESKTOP_DRAFT_MAX_TABS: 24,
    HISTORY_PAGE_SIZE: 50,
    buildWorkspaceLoadBody,
    buildWorkspaceSaveBody,
    normalizeWorkspaceOrganizationContext,
    evaluateBootObservation,
    evaluateSidebarContextTransition,
    isStaleHealthProbeResult,
    normalizeSidebarOrganizationContext,
    sameSidebarContextScope,
    sidebarCatalogKey,
    sidebarContextScopeKey,
    readLegacyBrowserDraftSources,
    resolveTabConversationIdentity,
    tabs: [],
    activeTabId: null,
    startupViewReady: true,
    savedWorkspaces: [],
    automaticWorkspaceDraft: null,
    savedWorkspacesLoaded: false,
    savedWorkspacesError: "",
    workspaceOrganizationContext: null,
    retiredWorkspaceOrganizationBoots: new Set(),
    highestSidebarActivationByCatalog: new Map(),
    browserBootObservationSeq: 0,
    browserContextObservationSeq: 0,
    browserOnlineObservationSeq: 0,
    savedWorkspacesRequestSerial: 0,
    savedWorkspacesRefreshContextSeq: 0,
    workspaceDeleteRequestSerial: 0,
    workspaceOrganizationListeners: new Set(),
    reportedDegradedWorkspaceKey: "",
    workspaceSaveRequestSerial: 0,
    workspaceLoadRequestSerial: 0,
    activeWorkspaceSwitchState: null,
    workspaceSwitchRecoveryTimer: null,
    lastObservedTabById: new Map(),
    draftSubmissions: new Set(),
    settledSessionIds: new Set(),
    sidebarProjection: { pinned: [], top: [], working: [], settled: [], byKey: new Map() },
    desktopDraftPersistTimer: null,
    mobileContinuityPersistTimer: null,
    lastDesktopDrafts: new Map(),
    mobileShellState: { route: "chat" },
    mobileFailedSend: null,
    reloadView: null,
    initialUrlParams: new URLSearchParams(),
    pendingMobileNavigationTarget: null,
    tabsRefreshSerial: 0,
    tabsAuthoritativeApplyCount: 0,
    serverBootIdentity: "",
    serverRestartInProgress: false,
    retiredServerBootIdentities: new Set(),
    noteServerBootIdentity: () => false,
    historyBoot: null,
    historyVersion: null,
    savedHistoryVersion: null,
    historyRequest: 0,
    historyStatus: "initial",
    savedSessions: [],
    savedCanDelete: null,
    remoteTitleSupport: { rename: null, suggest: null },
    historyLimit: 50,
    btwWidgetDismissedIdsByTab: new Set(),
    subagentTerminalViews: new Map(),
    promptInputOwner: null,
    legacyHydratedComposerDrafts: new Map(),
    handledWorkspaceLoadActivations: new Set(),
    handledWorkspaceGroupActivations: new Set(),
    lastInstalledWorkspaceLayoutGroupKey: "",
    eventsLog: [],
    renderCount: 0,
    hydratedCalls: [],
    api: apiHandler,
    isMobileShellV2Active: () => mobile,
    sidebarItem: () => null,
    attachmentsForTab: () => [],
    mobileAttachmentMetadata: (item) => item,
    recordMobileDiagnostic: () => {},
    reduceMobileShellState: (state) => state,
    reportDraftStorageError: () => {},
    reportWorkspaceOrganizationDegradedNotice: () => {},
    invalidatePendingCloseUndo: () => {},
    clearAttachments: () => {},
    sessionContext: { invalidate() {}, activate(id) { return { tabId: id, generation: 1 }; } },
    projectFiles: { forgetTab() {} },
    removeSubagentTerminalViewsForParent: () => {},
    syncTerminalCustomGroupsWithTabs: () => {},
    clearOpenTerminalTabGroup: () => {},
    applyAuthoritativeTabSnapshot: (next) => { sandbox.tabs = [...next]; },
    syncTabMetadata: () => {},
    tabsSnapshotSignature: (list) => JSON.stringify((list || []).map(t => [t.id, t.organizationTarget || null])),
    tabsRenderSnapshotSignature: (list) => JSON.stringify((list || []).map(t => t.id)),
    activityIntercom: { prune() {} },
    syncBlockedTabNotificationsFromTabs: () => {},
    syncAgentDoneNotificationsFromTabs: () => {},
    newerHistoryVersion: () => false,
    reconcileSessionShelves: () => {},
    initialTabId: () => null,
    restoreStoredTabId: () => null,
    rememberServerStartCwd: () => {},
    setWorkspaceDashboardCollapsed: () => {},
    refreshSavedWorkspaces: async () => [],
    renderSessionSkillTags: () => {},
    renderTabs: () => { sandbox.renderCount += 1; },
    syncTabPolling: () => {},
    refreshSavedSessions: async () => {},
    prefetchInactiveTabCommandCatalogs: () => {},
    resetPromptHistoryNavigation: () => {},
    resizePromptInput: () => {},
    renderCommandSuggestions: () => {},
    renderAttachmentTray: () => {},
    resetActiveTabUi: () => {},
    restoreActiveTabTranscript: () => {},
    refreshDraftContext: async () => {},
    focusPromptInput: () => {},
    connectEvents: () => {},
    refreshAll: async () => {},
    markTabOutputSeen: () => {},
    isCurrentTabContext: () => true,
    activeTabContext: () => ({ tabId: sandbox.activeTabId, generation: 1 }),
    setActiveTabId: (id) => {
      const nextTabId = id || null;
      if (nextTabId && draftConversations.activeId) draftConversations.select(null);
      sandbox.activeTabId = nextTabId;
      return { tabId: nextTabId, generation: 1 };
    },
    switchTab: async (id) => {
      sandbox.hydratedCalls.push(id);
      sandbox.setActiveTabId(id);
      sandbox.restoreActiveDraft();
    },
    installLoadedWorkspaceGroups: () => {},
    addEvent: (msg, level) => { sandbox.eventsLog.push({ msg, level }); },
    settleUndoToast: () => {},
    workspaceRestoreSummary: (count) => `${count} threads restored`,
    chooseWorkspaceReplacement: async () => ({ replaceOpenTabs: true, autoSaveCurrent: true }),
    refreshTabsForClose: async () => {},
    closeConfirmationSnapshot: () => ({}),
    closeWarningLines: () => [],
    closeTargetForTab: (tab) => tab,
    closeSnapshotConflict: () => false,
    workspaceGroupsForSave: () => [],
    hasSharedWorkspaceChoices: () => false,
    extractApiErrorCode: (err) => String(err?.data?.code || err?.code || ""),
    isWorkspaceContextConflictCode: () => false,
    appConfirm: async () => false,
    workspaceDefaultName: () => "ws",
  };

  vm.createContext(sandbox);
  vm.runInContext(fnSources.join("\n\n"), sandbox);
  return sandbox;
}

test("Finding 1: SSE, direct load, and snapshot switches from live A to zero-tab B preserve B's draft and resist late/duplicate replies", async () => {
  let clock = 20_000;
  const mem = memoryStorage();
  const tabA1 = savedTab("t-a1", "/proj/a1.jsonl", "sess-a1");
  const orgA = makeOrg({ workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 1, revision: 1 });
  const orgB = makeOrg({ workspaceId: "ws-b", initialWorkspaceId: "ws-a", activationGeneration: 2, revision: 2 });

  // Seed persisted storage with Workspace B having a saved standalone draft and Workspace A having live tab A.
  {
    const seed = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
    seed.adoptContext(makeOrg({ workspaceId: "ws-b", initialWorkspaceId: "ws-a", activationGeneration: 1, revision: 1 }), { tabs: [] });
    seed.saveStandaloneDrafts({
      activeId: "draft:b1",
      records: [{ id: "draft:b1", text: "B untouched draft", revision: 1, updatedAt: clock }],
    });
  }

  // (1a) SSE switch A (live tab with visible input) -> B (zero tabs with saved draft)
  let serverTabs = [tabA1];
  let serverOrg = orgA;
  const ui = createAppUiHarness({
    mem,
    now: () => (clock += 10),
    apiHandler: async (url) => {
      if (url === "/api/tabs") return { ok: true, data: { tabs: serverTabs, organization: serverOrg, complete: true, startupReady: true } };
      throw new Error(`Unexpected api call: ${url}`);
    },
  });

  await ui.refreshTabs();
  assert.equal(ui.activeTabId, "t-a1");
  ui.elements.promptInput.value = "Still visible A input";
  ui.composerStore.setDraft("t-a1", "Still visible A input");

  // Server switches to B (zero tabs) and delivers SSE webui_workspace_loaded before refreshTabs.
  serverTabs = [];
  serverOrg = orgB;
  await ui.handleWorkspaceLoadedEvent({
    type: "webui_workspace_loaded",
    organization: orgB,
    closedIds: ["t-a1"],
    tabs: [],
    activeTabId: null,
    savedAutomaticDraft: true,
    automaticDraft: { slotId: AUTOMATIC_WORKSPACE_SLOT_ID, revisionId: "rev-auto-sse", originWorkspaceId: "ws-a", originActivationGeneration: 1 },
  });

  assert.equal(ui.activeTabId, null);
  assert.equal(ui.elements.promptInput.value, "B untouched draft", "visible input must immediately show B's draft, not A's");
  assert.equal(ui.draftConversations.get("draft:b1")?.text, "B untouched draft", "refreshTabs re-adoption must not overwrite B's draft with A's visible input");

  // True persisted reload verifies B's draft and A's captured outgoing composer both survived on disk.
  const reloadedAfterSse = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const reloadedB = reloadedAfterSse.adoptContext(orgB, { tabs: [] });
  assert.equal(reloadedB.restoredDrafts.records.find(r => r.id === "draft:b1")?.text, "B untouched draft");
  const reloadedAutoA = reloadedAfterSse.adoptContext(
    makeOrg({ workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 3, revision: 3, loadedRevisionId: "rev-auto-sse", loadedOriginActivationGeneration: 1 }),
    { tabs: [savedTab("t-a1-new", "/proj/a1.jsonl", "sess-a1")] },
  );
  assert.equal(reloadedAutoA.composerByTabId.get("t-a1-new"), "Still visible A input");

  // (1b) Direct loadWebuiWorkspace response path A (live) -> B (zero tabs with draft)
  const memDirect = memoryStorage();
  {
    const seed = createWorkspaceDraftStore({ storage: () => memDirect.storage, now: () => (clock += 10) });
    seed.adoptContext(makeOrg({ workspaceId: "ws-b", initialWorkspaceId: "ws-a", activationGeneration: 1, revision: 1 }), { tabs: [] });
    seed.saveStandaloneDrafts({
      activeId: "draft:b2",
      records: [{ id: "draft:b2", text: "B direct draft", revision: 1, updatedAt: clock }],
    });
  }
  let directTabs = [tabA1];
  let directOrg = orgA;
  const uiDirect = createAppUiHarness({
    mem: memDirect,
    now: () => (clock += 10),
    apiHandler: async (url) => {
      if (url === "/api/tabs") return { ok: true, data: { tabs: directTabs, organization: directOrg, complete: true, startupReady: true } };
      if (url === "/api/workspaces/ws-b/load") {
        directTabs = [];
        directOrg = orgB;
        return {
          ok: true,
          data: {
            organization: orgB,
            closedIds: ["t-a1"],
            tabs: [],
            activeTabId: null,
            groups: [],
            warnings: [],
            savedAutomaticDraft: true,
            automaticDraft: { slotId: AUTOMATIC_WORKSPACE_SLOT_ID, revisionId: "rev-auto-direct", originWorkspaceId: "ws-a", originActivationGeneration: 1 },
          },
        };
      }
      throw new Error(`Unexpected api call: ${url}`);
    },
  });
  await uiDirect.refreshTabs();
  uiDirect.elements.promptInput.value = "Direct A visible input";
  uiDirect.composerStore.setDraft("t-a1", "Direct A visible input");
  const loadOutcome = await uiDirect.loadWebuiWorkspace("ws-b");
  assert.equal(loadOutcome, "loaded");
  assert.equal(uiDirect.elements.promptInput.value, "B direct draft");
  assert.equal(uiDirect.draftConversations.get("draft:b2")?.text, "B direct draft");

  // User now edits B's draft; a late duplicate SSE webui_workspace_loaded for orgB and a stale /api/tabs from orgA must NOT clobber it!
  uiDirect.draftConversations.edit("draft:b2", "User typed in B");
  uiDirect.elements.promptInput.value = "User typed in B";
  await uiDirect.handleWorkspaceLoadedEvent({
    type: "webui_workspace_loaded",
    organization: orgB,
    closedIds: ["t-a1"],
    tabs: [],
    activeTabId: null,
  });
  assert.equal(uiDirect.elements.promptInput.value, "User typed in B");
  assert.equal(uiDirect.draftConversations.get("draft:b2")?.text, "User typed in B");

  // Late stale /api/tabs reply from orgA (activation 1 < 2) must be ignored without restoring A's tab or clobbering B's draft!
  directTabs = [tabA1];
  directOrg = orgA;
  await uiDirect.refreshTabs();
  assert.equal(uiDirect.tabs.length, 0, "stale /api/tabs reply from older activation must not overwrite tabs");
  assert.equal(uiDirect.activeTabId, null);
  assert.equal(uiDirect.elements.promptInput.value, "User typed in B");

  // (1c) Snapshot switch path (missed SSE event discovered via GET /api/tabs with automaticDraft hint):
  const memSnap = memoryStorage();
  {
    const seed = createWorkspaceDraftStore({ storage: () => memSnap.storage, now: () => (clock += 10) });
    seed.adoptContext(makeOrg({ workspaceId: "ws-b", initialWorkspaceId: "ws-a", activationGeneration: 1, revision: 1 }), { tabs: [] });
    seed.saveStandaloneDrafts({
      activeId: "draft:b3",
      records: [{ id: "draft:b3", text: "B snapshot draft", revision: 1, updatedAt: clock }],
    });
  }
  let snapTabs = [tabA1];
  let snapOrg = orgA;
  let snapAutoDraft = null;
  const uiSnap = createAppUiHarness({
    mem: memSnap,
    now: () => (clock += 10),
    apiHandler: async (url) => {
      if (url === "/api/tabs") {
        return {
          ok: true,
          data: {
            tabs: snapTabs,
            organization: snapOrg,
            automaticDraft: snapAutoDraft,
            complete: true,
            startupReady: true,
          },
        };
      }
      throw new Error(`Unexpected api call: ${url}`);
    },
  });
  await uiSnap.refreshTabs();
  uiSnap.elements.promptInput.value = "Snapshot A visible input";
  uiSnap.composerStore.setDraft("t-a1", "Snapshot A visible input");

  // Switch A -> B discovered solely via GET /api/tabs with data.automaticDraft hint!
  snapTabs = [];
  snapOrg = orgB;
  snapAutoDraft = {
    slotId: AUTOMATIC_WORKSPACE_SLOT_ID,
    originWorkspaceId: "ws-a",
    originActivationGeneration: 1,
    revisionId: "rev-auto-snap",
  };
  await uiSnap.refreshTabs();
  assert.equal(uiSnap.activeTabId, null);
  assert.equal(uiSnap.elements.promptInput.value, "B snapshot draft");
  assert.equal(uiSnap.draftConversations.get("draft:b3")?.text, "B snapshot draft");

  // Reload from disk and load rev-auto-snap: proves GET /api/tabs automaticDraft reconciled A's outgoing text!
  const reloadedSnap = createWorkspaceDraftStore({ storage: () => memSnap.storage, now: () => (clock += 10) });
  const restoredSnapAuto = reloadedSnap.adoptContext(
    makeOrg({ workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 3, revision: 3, loadedRevisionId: "rev-auto-snap", loadedOriginActivationGeneration: 1 }),
    { tabs: [savedTab("t-a1-back", "/proj/a1.jsonl", "sess-a1")] },
  );
  assert.equal(restoredSnapAuto.composerByTabId.get("t-a1-back"), "Snapshot A visible input");
});

test("Finding 2: explicit named revision restore is authoritative for working copy, preserves outgoing recovery, and protects same-activation edits", () => {
  let clock = 30_000;
  const mem = memoryStorage();
  const tab = savedTab("t1", "/proj/s1.jsonl", "sess-1");

  const store = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  store.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1 }), { tabs: [tab] });
  store.saveStandaloneDrafts({
    activeId: "draft:a1",
    records: [{ id: "draft:a1", text: "Named A draft", revision: 1, updatedAt: clock }],
  });
  store.setComposerTextForTab(tab, "Named A composer");
  store.snapshotNamedRevision("rev-A1", {
    tabs: [tab],
    composerEntries: [["t1", "Named A composer"]],
    draftSnapshot: { activeId: "draft:a1", records: [{ id: "draft:a1", text: "Named A draft", revision: 1, updatedAt: clock }] },
    sourceNamedWorkspaceId: "ws-a",
  });
  store.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1, revision: 2, sourceNamedWorkspaceId: "ws-a", sourceNamedRevisionId: "rev-A1", loadedRevisionId: "rev-A1" }), { tabs: [tab] });

  // Edit working copy at activation 1 (newer timestamp on disk than rev-A1!).
  store.saveStandaloneDrafts({
    activeId: "draft:a1",
    records: [{ id: "draft:a1", text: "Dirty A draft", revision: 2, updatedAt: clock }],
  });
  store.setComposerTextForTab(tab, "Dirty A composer");
  assert.equal(store.getWorkspaceDraftSignals().localDraftsDirty, true);

  // Switch A -> B creating rev-auto-1, then load Named A (rev-A1, activation 3).
  store.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: 2, revision: 3 }), {
    tabs: [],
    previousTabs: [tab],
    previousComposerEntries: [["t1", "Dirty A composer"]],
    previousDraftSnapshot: { activeId: "draft:a1", records: [{ id: "draft:a1", text: "Dirty A draft", revision: 2, updatedAt: clock }] },
    savedAutomaticDraft: true,
    automaticDraft: { slotId: AUTOMATIC_WORKSPACE_SLOT_ID, revisionId: "rev-auto-1", originWorkspaceId: "ws-a", originActivationGeneration: 1 },
  });

  const orgNamedA3 = makeOrg({ workspaceId: "ws-a", activationGeneration: 3, revision: 4, sourceNamedWorkspaceId: "ws-a", sourceNamedRevisionId: "rev-A1", loadedRevisionId: "rev-A1" });
  const restored = store.adoptContext(orgNamedA3, { tabs: [tab] });
  assert.equal(restored.composerByTabId.get("t1"), "Named A composer");
  assert.equal(restored.restoredDrafts.records[0].text, "Named A draft");

  // CRITICAL: live getters and persisted state must NOT revert to Dirty A due to higher timestamp!
  assert.equal(store.getComposerTextForTab(tab), "Named A composer", "getComposerTextForTab must reflect authoritative named restore, not older-activation dirty text");
  assert.equal(store.getWorkspaceDraftSignals().localDraftsDirty, false, "named restore must start clean");

  // True persisted reload at same activation 3 must also restore Named A cleanly.
  const reloaded = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const reloadedNamed = reloaded.adoptContext(orgNamedA3, { tabs: [tab] });
  assert.equal(reloadedNamed.composerByTabId.get("t1"), "Named A composer");
  assert.equal(reloadedNamed.restoredDrafts.records[0].text, "Named A draft");
  assert.equal(reloaded.getComposerTextForTab(tab), "Named A composer");
  assert.equal(reloaded.getWorkspaceDraftSignals().localDraftsDirty, false);

  // Outgoing dirty A from activation 1 remains independently recoverable!
  assert.ok(reloaded.getRecoverableTextSnapshot().some(item => item.text === "Dirty A composer"));

  // Protect edits made in the SAME activation (activation 3) against another pane adopting activation 3!
  reloaded.setComposerTextForTab(tab, "Fresh edit in activation 3");
  const pane2 = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId: "pane-2" });
  const pane2Adopted = pane2.adoptContext(orgNamedA3, { tabs: [tab] });
  assert.equal(pane2Adopted.composerByTabId.get("t1"), "Fresh edit in activation 3");
  assert.equal(pane2.getComposerTextForTab(tab), "Fresh edit in activation 3");
});

test("Finding 3: stale split pane empty capture must not delete another pane's new draft, unseen edit, or unseen send", () => {
  let clock = 40_000;
  const mem = memoryStorage();
  const tab1 = savedTab("t1", "/proj/s1.jsonl", "sess-1");
  const orgA = makeOrg({ workspaceId: "ws-a", activationGeneration: 1 });

  const paneA = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId: "pane-a" });
  const paneB = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId: "pane-b" });
  paneA.adoptContext(orgA, { tabs: [tab1] });
  paneB.adoptContext(orgA, { tabs: [tab1] });

  // Pane B creates a brand-new standalone draft and edits t1 composer.
  const draftsB = createDraftConversations({ storage: () => mem.storage, randomId: () => "b-new", now: () => (clock += 10) });
  draftsB.bindScopeAdapter({
    writeSnapshot: (snapshot, opts) => paneB.saveStandaloneDrafts(snapshot, opts),
    onDispose: (id, opts) => paneB.markDraftDisposed(id, opts),
  }, { activeId: null, records: [] });
  const bDraftId = draftsB.create();
  draftsB.edit(bDraftId, "Pane B brand new draft");
  draftsB.save(bDraftId);
  paneB.setComposerTextForTab(tab1, "Pane B composer text");

  // Pane A is stale (still sees empty drafts [] and empty composer "") and captures working copy!
  paneA.captureWorkingCopy({
    tabs: [tab1],
    composerEntries: [["t1", ""]],
    draftSnapshot: { activeId: null, records: [] },
    markDirty: false,
  });

  // Reload from disk: Pane B's new standalone draft and composer MUST survive!
  const check1 = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const r1 = check1.adoptContext(orgA, { tabs: [tab1] });
  assert.equal(r1.restoredDrafts.records.find(r => r.id === bDraftId)?.text, "Pane B brand new draft");
  assert.equal(r1.composerByTabId.get("t1"), "Pane B composer text");

  // Now Pane A loads the shared state, then Pane B edits the draft AND sends t1.
  const syncedA = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId: "pane-a-2" });
  const syncedInit = syncedA.adoptContext(orgA, { tabs: [tab1] });
  const staleDraftSnapFromA = structuredClone(syncedInit.restoredDrafts);

  draftsB.edit(bDraftId, "Pane B edited draft v2");
  paneB.markComposerSent(tab1, { reason: "sent" });

  // Pane A captures with its stale snapshot (v1 draft + pre-send composer text) -> must not downgrade draft or resurrect sent composer!
  syncedA.captureWorkingCopy({
    tabs: [tab1],
    composerEntries: [["t1", "Pane B composer text"]],
    draftSnapshot: staleDraftSnapFromA,
    markDirty: false,
  });

  const check2 = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const r2 = check2.adoptContext(orgA, { tabs: [tab1] });
  assert.equal(r2.restoredDrafts.records.find(r => r.id === bDraftId)?.text, "Pane B edited draft v2");
  assert.equal(r2.composerByTabId.has("t1"), false, "stale pane must not resurrect composer sent by another pane");

  // Explicit removal by Pane B removes ONLY the explicitly removed draft while preserving a second draft from Pane A.
  const draftsA = createDraftConversations({ storage: () => mem.storage, randomId: () => "a-new", now: () => (clock += 10) });
  draftsA.bindScopeAdapter({
    writeSnapshot: (snapshot, opts) => syncedA.saveStandaloneDrafts(snapshot, opts),
    onDispose: (id, opts) => syncedA.markDraftDisposed(id, opts),
  }, { activeId: null, records: [] });
  const aDraftId = draftsA.create();
  draftsA.edit(aDraftId, "Pane A concurrent draft");
  draftsA.save(aDraftId);

  // Pane B explicitly deletes bDraftId without ever seeing aDraftId.
  draftsB.remove(bDraftId);
  const check3 = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const r3 = check3.adoptContext(orgA, { tabs: [tab1] });
  assert.equal(r3.restoredDrafts.records.some(r => r.id === bDraftId), false, "explicit removal deletes target draft");
  assert.equal(r3.restoredDrafts.records.find(r => r.id === aDraftId)?.text, "Pane A concurrent draft", "explicit removal must preserve unseen draft from other pane");
});

test("Finding 4: sending composer in workspace A does not erase different unsent text for same conversation in workspace B while preventing resurrection", () => {
  let clock = 50_000;
  const mem = memoryStorage();
  const sharedTabA = savedTab("t-a", "/proj/shared.jsonl", "sess-shared");
  const sharedTabB = savedTab("t-b", "/proj/shared.jsonl", "sess-shared");

  const store = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });

  // 1. Workspace B writes an independent prompt on sess-shared.
  store.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: 1 }), { tabs: [sharedTabB] });
  store.setComposerTextForTab(sharedTabB, "Workspace B independent prompt");

  // 2. Switch to Workspace A, write a different prompt on sess-shared, and save Named A (rev-A1).
  store.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 2 }), {
    tabs: [sharedTabA],
    previousTabs: [sharedTabB],
    previousComposerEntries: [["t-b", "Workspace B independent prompt"]],
  });
  store.setComposerTextForTab(sharedTabA, "Workspace A prompt");
  store.snapshotNamedRevision("rev-A1", {
    tabs: [sharedTabA],
    composerEntries: [["t-a", "Workspace A prompt"]],
    draftSnapshot: { activeId: null, records: [] },
    sourceNamedWorkspaceId: "ws-a",
  });

  // 3. Send Workspace A's prompt!
  store.markComposerSent(sharedTabA, { reason: "sent" });

  // 4. Reload Named A: A's sent prompt must NOT resurrect!
  store.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: 3 }), { tabs: [sharedTabB] });
  const backToNamedA = store.adoptContext(
    makeOrg({ workspaceId: "ws-a", activationGeneration: 4, loadedRevisionId: "rev-A1" }),
    { tabs: [sharedTabA] },
  );
  assert.equal(backToNamedA.composerByTabId.has("t-a"), false, "sent copy in rev-A1 must not resurrect");

  // 5. Switch to Workspace B after a true persisted reload: B's independent prompt MUST STILL BE THERE!
  const reloaded = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const backToB = reloaded.adoptContext(
    makeOrg({ workspaceId: "ws-b", activationGeneration: 5 }),
    { tabs: [sharedTabB] },
  );
  assert.equal(backToB.composerByTabId.get("t-b"), "Workspace B independent prompt", "sending A must never erase B's independent prompt on the same conversation");
  assert.equal(reloaded.getComposerTextForTab(sharedTabB), "Workspace B independent prompt");
});

test("Finding 5: missed event A->B via tabs, load Named A, edit, then load original automatic A preserves original without leaking Named A edits", () => {
  let clock = 60_000;
  const mem = memoryStorage();
  const tab1 = savedTab("t1", "/proj/s1.jsonl", "sess-1");
  const tab2 = savedTab("t2", "/proj/s2.jsonl", "sess-2");

  // (5a) Full server hints (GET /api/tabs automaticDraft + loadedOriginActivationGeneration) + late split-pane edit scoping
  const paneA = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId: "pane-a" });
  const paneB = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId: "pane-b" });
  const orgA1 = makeOrg({ workspaceId: "ws-a", activationGeneration: 1, revision: 1 });
  paneA.adoptContext(orgA1, { tabs: [tab1, tab2] });
  paneB.adoptContext(orgA1, { tabs: [tab1, tab2] });

  paneA.setComposerTextForTab(tab1, "Named A base text");
  paneA.snapshotNamedRevision("rev-A1", {
    tabs: [tab1, tab2],
    composerEntries: [["t1", "Named A base text"]],
    draftSnapshot: { activeId: null, records: [] },
    sourceNamedWorkspaceId: "ws-a",
  });
  paneA.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1, revision: 2, sourceNamedWorkspaceId: "ws-a", sourceNamedRevisionId: "rev-A1", loadedRevisionId: "rev-A1" }), { tabs: [tab1, tab2] });

  // Edit A at activation 1 before switching away.
  paneA.setComposerTextForTab(tab1, "Original dirty A (act 1)");

  // Missed SSE event! Pane A discovers switch A -> B via GET /api/tabs (savedAutomaticDraft is false, automaticDraft hint provided).
  paneA.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: 2, revision: 3 }), {
    tabs: [],
    previousTabs: [tab1, tab2],
    previousComposerEntries: [["t1", "Original dirty A (act 1)"]],
    savedAutomaticDraft: false,
    automaticDraft: {
      slotId: AUTOMATIC_WORKSPACE_SLOT_ID,
      originWorkspaceId: "ws-a",
      originActivationGeneration: 1,
      revisionId: "rev-auto-1",
    },
  });

  // Load Named A (act 3) and edit it!
  const namedA3 = paneA.adoptContext(
    makeOrg({ workspaceId: "ws-a", activationGeneration: 3, revision: 4, sourceNamedWorkspaceId: "ws-a", sourceNamedRevisionId: "rev-A1", loadedRevisionId: "rev-A1" }),
    { tabs: [tab1, tab2] },
  );
  assert.equal(namedA3.composerByTabId.get("t1"), "Named A base text");
  paneA.setComposerTextForTab(tab1, "Later edit on Named A (act 3)");

  // Meanwhile, stale Pane B (still on act 1!) flushes a late edit on tab 2.
  // It must NOT pollute Named A (act 3), and MUST attach to act 1's outgoing recovery / automatic draft!
  paneB.setComposerTextForTab(tab2, "Late split-pane edit from act 1");
  paneA.mergeExternalStorageChange();
  assert.equal(paneA.getComposerTextForTab(tab1), "Later edit on Named A (act 3)");
  assert.equal(paneA.getComposerTextForTab(tab2), "", "late act 1 split-pane edit must not leak into act 3 Named A");

  // Reload fresh and load original automatic draft rev-auto-1 (act 4, loadedOriginActivationGeneration: 1)!
  const reloaded = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const loadedOrigAuto = reloaded.adoptContext(
    makeOrg({
      workspaceId: "ws-a",
      activationGeneration: 4,
      revision: 5,
      loadedRevisionId: "rev-auto-1",
      loadedOriginActivationGeneration: 1,
    }),
    { tabs: [tab1, tab2] },
  );
  assert.equal(loadedOrigAuto.composerByTabId.get("t1"), "Original dirty A (act 1)", "must restore original act 1 automatic draft, never later act 3 Named A edit");
  assert.equal(loadedOrigAuto.composerByTabId.get("t2"), "Late split-pane edit from act 1", "must include late split-pane edit scoped to originating act 1");

  // (5b) Missing ALL server hints: must NOT erroneously serve act 3's later edit as unmapped rev-auto-missing, and must keep both recoverable!
  const memNoHint = memoryStorage();
  const noHintStore = createWorkspaceDraftStore({ storage: () => memNoHint.storage, now: () => (clock += 10) });
  noHintStore.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1 }), { tabs: [tab1] });
  noHintStore.setComposerTextForTab(tab1, "Named A clean");
  noHintStore.snapshotNamedRevision("rev-A1", { tabs: [tab1], composerEntries: [["t1", "Named A clean"]], draftSnapshot: { activeId: null, records: [] } });
  noHintStore.setComposerTextForTab(tab1, "Original dirty A no-hint (act 1)");
  // Missed event to B with NO automaticDraft hint at all.
  noHintStore.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: 2 }), {
    tabs: [],
    previousTabs: [tab1],
    previousComposerEntries: [["t1", "Original dirty A no-hint (act 1)"]],
  });
  // Load Named A (act 3) and edit it.
  noHintStore.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 3, loadedRevisionId: "rev-A1" }), { tabs: [tab1] });
  noHintStore.setComposerTextForTab(tab1, "Later Named A edit no-hint (act 3)");
  // Load original automatic draft with NO loadedOriginActivationGeneration hint and NO revision snapshot.
  const loadedNoHint = noHintStore.adoptContext(
    makeOrg({ workspaceId: "ws-a", activationGeneration: 4, loadedRevisionId: "rev-auto-unmapped" }),
    { tabs: [tab1] },
  );
  assert.notEqual(loadedNoHint.composerByTabId.get("t1"), "Later Named A edit no-hint (act 3)", "must never serve later act 3 edit as an unmapped automatic draft");
  const recoverable = noHintStore.getRecoverableTextSnapshot().map(item => item.text);
  assert.ok(recoverable.includes("Original dirty A no-hint (act 1)"), "original act 1 text must stay safely recoverable");
  assert.ok(recoverable.includes("Later Named A edit no-hint (act 3)"), "act 3 text must also stay safely recoverable");
});

test("Finding 6: 121st text-bearing identity is never silently pruned; rejects overflow with warning, recovery, and intact disk storage", () => {
  let clock = 70_000;
  const mem = memoryStorage();
  const store = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const tabs = Array.from({ length: WORKSPACE_DRAFT_LIMITS.composersPerScope + 1 }, (_, i) =>
    savedTab(`t-${i}`, `/proj/s-${i}.jsonl`, `sess-${i}`),
  );
  store.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1 }), { tabs });

  // Persist up to the exact limit (120).
  for (let i = 0; i < WORKSPACE_DRAFT_LIMITS.composersPerScope; i += 1) {
    assert.equal(store.setComposerTextForTab(tabs[i], `Prompt ${i}`), true);
  }
  const diskBeforeOverflow = mem.map.get(WORKSPACE_DRAFT_STORAGE_KEY);
  assert.ok(diskBeforeOverflow);
  assert.equal(store.error, "");

  // Adding the 121st text-bearing identity must reject persistence with warning, keep disk unchanged, and keep ALL 121 in memory!
  const overflowTab = tabs[WORKSPACE_DRAFT_LIMITS.composersPerScope];
  const overflowOk = store.setComposerTextForTab(overflowTab, "Prompt 120 overflow");
  assert.equal(overflowOk, false, "121st composer must be rejected instead of silently evicting #0");
  assert.match(store.error, /limit/i, "overflow must expose a visible warning");
  assert.equal(mem.map.get(WORKSPACE_DRAFT_STORAGE_KEY), diskBeforeOverflow, "previous disk data must remain untouched on overflow");
  assert.equal(store.getComposerTextForTab(tabs[0]), "Prompt 0", "oldest entry must not be silently evicted from memory");
  assert.equal(store.getComposerTextForTab(overflowTab), "Prompt 120 overflow", "121st entry must stay accessible in memory");
  const recoverable = store.getRecoverableTextSnapshot();
  assert.equal(recoverable.length, WORKSPACE_DRAFT_LIMITS.composersPerScope + 1, "all 121 text-bearing identities must be recoverable");

  // Reloading from disk still has all 120 previously saved entries intact.
  const reloaded = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  reloaded.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 1 }), { tabs });
  assert.equal(reloaded.getComposerTextForTab(tabs[0]), "Prompt 0");
  assert.equal(reloaded.getComposerTextForTab(tabs[WORKSPACE_DRAFT_LIMITS.composersPerScope - 1]), `Prompt ${WORKSPACE_DRAFT_LIMITS.composersPerScope - 1}`);

  // Clearing one item brings count back to 120 so persistence recovers cleanly.
  assert.equal(store.setComposerTextForTab(tabs[0], ""), true);
  assert.equal(store.error, "");
  assert.equal(store.getComposerTextForTab(overflowTab), "Prompt 120 overflow");

  // Over-limit disk storage on load must fail cleanly as unreadable without silently pruning or overwriting disk.
  const overLimitComposers = {};
  for (let i = 0; i < WORKSPACE_DRAFT_LIMITS.composersPerScope + 1; i += 1) {
    const id = resolveTabConversationIdentity(tabs[i]);
    overLimitComposers[id.key] = {
      identity: { kind: "saved", path: id.path, pathKey: id.pathKey, sessionId: id.sessionId },
      text: `Disk prompt ${i}`,
      updatedAt: 100 + i,
      editSeq: i + 1,
      lineageId: `cl:disk:${i}`,
      version: 1,
    };
  }
  const overLimitRaw = JSON.stringify({
    version: 1,
    catalogs: {
      "cat-1": {
        legacyImported: true,
        updatedAt: 1000,
        workingCopies: {
          "ws-a": {
            workspaceId: "ws-a",
            boot: "boot-1",
            activationGeneration: 1,
            dirty: true,
            updatedAt: 1000,
            activeDraftId: null,
            drafts: [],
            composers: overLimitComposers,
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
  const memOver = memoryStorage({ [WORKSPACE_DRAFT_STORAGE_KEY]: overLimitRaw });
  const overStore = createWorkspaceDraftStore({ storage: () => memOver.storage, now: () => 5000 });
  assert.equal(overStore.unreadable, true);
  assert.match(overStore.error, /limit/i);
  assert.equal(memOver.map.get(WORKSPACE_DRAFT_STORAGE_KEY), overLimitRaw, "over-limit disk storage must remain untouched");
});

test("Finding 7: legacy composer text requires continuity evidence, protects legacy data on missed binding, and blocks hydrated tab-keyed cache bypass", async () => {
  let clock = 80_000;
  const createdAt = "2026-01-01T10:00:00.000Z";
  const savedAt = Date.parse("2026-01-01T10:05:00.000Z");
  const legacyDesktopRaw = JSON.stringify({
    v: 1,
    drafts: { "tab-1": "Legacy verified prompt", "tab-2": "Legacy unverified prompt" },
    savedAt,
  });
  const legacyOrgRaw = JSON.stringify({
    version: 1,
    entries: [
      { tabId: `tab-1@${createdAt}`, boot: "boot-1", sessionId: "sess-1", path: "/proj/s1.jsonl", place: "top" },
      { tabId: `tab-2@${createdAt}`, boot: "boot-1", sessionId: "sess-old", path: "/proj/old.jsonl", place: "top" },
    ],
  });
  const mem = memoryStorage({
    "pi-webui-composer-drafts-v1": legacyDesktopRaw,
    [SESSION_ORGANIZATION_STORAGE_KEY]: legacyOrgRaw,
  });

  // tab-1 matches continuity evidence; tab-2 was recycled to a DIFFERENT conversation (sess-new)!
  const tab1Verified = savedTab("tab-1", "/proj/s1.jsonl", "sess-1", { createdAt });
  const tab2Different = savedTab("tab-2", "/proj/new.jsonl", "sess-new", { createdAt: "2026-01-01T11:00:00.000Z" });

  const store = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const legacySources = readLegacyBrowserDraftSources({ storage: () => mem.storage });
  const init = store.adoptContext(
    makeOrg({ boot: "boot-1", catalogId: "cat-1", workspaceId: "ws-init", initialWorkspaceId: "ws-init", activationGeneration: 1 }),
    { tabs: [tab1Verified, tab2Different], legacySources },
  );

  assert.equal(init.composerByTabId.get("tab-1"), "Legacy verified prompt", "verified continuity evidence binds legacy composer text");
  assert.equal(init.composerByTabId.has("tab-2"), false, "different conversation on recycled tab-2 must NOT receive legacy text");
  assert.equal(store.getComposerTextForTab(tab2Different), "");
  assert.ok(
    store.getRecoverableTextSnapshot().some(item => item.kind === "legacy-composer" && item.text === "Legacy unverified prompt"),
    "unverified legacy text must stay accessible for manual recovery",
  );
  assert.equal(mem.map.get("pi-webui-composer-drafts-v1"), legacyDesktopRaw, "legacy desktop key must stay untouched");

  // Reloading preserves unverified legacy recovery even after missed binding!
  const reloaded = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  reloaded.adoptContext(
    makeOrg({ boot: "boot-1", catalogId: "cat-1", workspaceId: "ws-init", initialWorkspaceId: "ws-init", activationGeneration: 1 }),
    { tabs: [tab1Verified, tab2Different] },
  );
  assert.ok(
    reloaded.getRecoverableTextSnapshot().some(item => item.kind === "legacy-composer" && item.text === "Legacy unverified prompt"),
    "unverified legacy recovery must survive reload",
  );

  // UI boundary check: previously hydrated tab-keyed composer cache in app.js MUST NOT bypass continuity checks!
  const memUi = memoryStorage({
    "pi-webui-composer-drafts-v1": JSON.stringify({ v: 1, drafts: { "tab-1": "Legacy bare tab text" }, savedAt }),
  });
  const differentTab1 = savedTab("tab-1", "/proj/different.jsonl", "sess-different", { createdAt: "2026-01-01T12:00:00.000Z" });
  const ui = createAppUiHarness({
    mem: memUi,
    now: () => (clock += 10),
    apiHandler: async () => ({
      ok: true,
      data: {
        tabs: [differentTab1],
        organization: makeOrg({ boot: "boot-1", catalogId: "cat-ui", workspaceId: "ws-init", initialWorkspaceId: "ws-init", activationGeneration: 1 }),
        complete: true,
        startupReady: true,
      },
    }),
  });
  // Hydrate composerStore from legacy tab-keyed storage BEFORE data.organization is adopted (legacy mode / pre-org hydration).
  ui.tabs = [differentTab1];
  ui.activeTabId = "tab-1";
  ui.restoreDesktopDrafts();
  ui.restoreActiveDraft();
  assert.equal(ui.composerStore.getDraft("tab-1"), "Legacy bare tab text");
  assert.equal(ui.elements.promptInput.value, "Legacy bare tab text");

  // Now server advertises data.organization via refreshTabs -> bare tab-keyed cache must NOT leak into differentTab1!
  await ui.refreshTabs();
  assert.equal(ui.composerStore.getDraft("tab-1"), "", "previously hydrated legacy tab-keyed composer cache must be cleared on initial org adoption");
  assert.equal(ui.elements.promptInput.value, "", "visible composer must not retain unverified legacy bare-tab text");
  assert.equal(ui.workspaceDraftStore.getComposerTextForTab(differentTab1), "", "unverified legacy text must never be persisted under different conversation");
  assert.ok(
    ui.workspaceDraftStore.getRecoverableTextSnapshot().some(item => item.kind === "legacy-composer" && item.text === "Legacy bare tab text"),
    "legacy text remains accessible for manual recovery",
  );
});

// ---- Sol R2 Regressions (Findings 1-3) ------------------------------------

test("Sol R2 Finding 1: stale pane merging newer activation must not overwrite automatic-A recovery or named revisions while preserving late edits separately", () => {
  let clock = 90_000;
  const mem = memoryStorage();
  const tab1 = savedTab("t1", "/proj/s1.jsonl", "sess-1");
  const tab2 = savedTab("t2", "/proj/s2.jsonl", "sess-2");

  const orgA1 = makeOrg({ boot: "boot-1", workspaceId: "ws-a", activationGeneration: 1, revision: 1 });
  const orgA1Named = makeOrg({
    boot: "boot-1",
    workspaceId: "ws-a",
    activationGeneration: 1,
    revision: 2,
    sourceNamedWorkspaceId: "ws-a",
    sourceNamedRevisionId: "rev-A1",
    loadedRevisionId: "rev-A1",
  });
  const orgB2 = makeOrg({ boot: "boot-1", workspaceId: "ws-b", activationGeneration: 2, revision: 3 });
  const orgA3 = makeOrg({
    boot: "boot-1",
    workspaceId: "ws-a",
    activationGeneration: 3,
    revision: 4,
    sourceNamedWorkspaceId: "ws-a",
    sourceNamedRevisionId: "rev-A1",
    loadedRevisionId: "rev-A1",
  });
  const autoHintA1 = {
    slotId: AUTOMATIC_WORKSPACE_SLOT_ID,
    revisionId: "rev-auto-1",
    originWorkspaceId: "ws-a",
    originActivationGeneration: 1,
  };

  // (1a) Exact Sol R2 Finding 1 reproduction:
  // Pane B stays on A1; Pane A saves dirty A1 automatically, loads Named A3 and edits;
  // Pane B merges storage then adopts A3 with automaticDraft hint.
  const paneA = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId: "pane-a" });
  const paneB = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId: "pane-b" });

  paneA.adoptContext(orgA1, { tabs: [tab1, tab2] });
  paneB.adoptContext(orgA1, { tabs: [tab1, tab2] });

  paneA.setComposerTextForTab(tab1, "Named A base");
  paneA.saveStandaloneDrafts({
    activeId: "draft:a1",
    records: [{ id: "draft:a1", text: "Named A draft base", revision: 1, updatedAt: clock }],
  });
  paneA.snapshotNamedRevision("rev-A1", {
    tabs: [tab1, tab2],
    composerEntries: [["t1", "Named A base"]],
    draftSnapshot: { activeId: "draft:a1", records: [{ id: "draft:a1", text: "Named A draft base", revision: 1, updatedAt: clock }] },
    sourceNamedWorkspaceId: "ws-a",
  });
  paneA.adoptContext(orgA1Named, { tabs: [tab1, tab2] });

  // Dirty A1 edits saved automatically on A1 -> B2.
  paneA.setComposerTextForTab(tab1, "Original dirty A1");
  const dirtyA1DraftUpdatedAt = clock;
  paneA.saveStandaloneDrafts({
    activeId: "draft:a1",
    records: [{ id: "draft:a1", text: "Original dirty A1 draft", revision: 2, updatedAt: dirtyA1DraftUpdatedAt }],
  });
  paneA.adoptContext(orgB2, {
    tabs: [],
    previousTabs: [tab1, tab2],
    previousComposerEntries: [["t1", "Original dirty A1"]],
    previousDraftSnapshot: {
      activeId: "draft:a1",
      records: [{ id: "draft:a1", text: "Original dirty A1 draft", revision: 2, updatedAt: dirtyA1DraftUpdatedAt }],
    },
    savedAutomaticDraft: true,
    automaticDraft: autoHintA1,
  });

  // Pane A loads Named A3 and edits it.
  const loadedA3 = paneA.adoptContext(orgA3, { tabs: [tab1, tab2] });
  assert.equal(loadedA3.composerByTabId.get("t1"), "Named A base");
  paneA.setComposerTextForTab(tab1, "Later A3 edit");
  const a3DraftUpdatedAt = clock;
  paneA.saveStandaloneDrafts({
    activeId: "draft:a1",
    records: [{ id: "draft:a1", text: "Later A3 draft", revision: 3, updatedAt: a3DraftUpdatedAt }],
  });

  // Stale Pane B (still on A1) merges external storage then adopts A3 with hints.
  paneB.mergeExternalStorageChange();
  const paneBAdoptedA3 = paneB.adoptContext(orgA3, {
    tabs: [tab1, tab2],
    previousTabs: [tab1, tab2],
    previousComposerEntries: [],
    previousDraftSnapshot: { activeId: null, records: [] },
    automaticDraft: autoHintA1,
  });
  assert.equal(paneBAdoptedA3.composerByTabId.get("t1"), "Later A3 edit");
  assert.equal(paneBAdoptedA3.restoredDrafts.records.find(r => r.id === "draft:a1")?.text, "Later A3 draft");

  // True persisted reload loading automatic A1 MUST restore Original dirty A1, NEVER Later A3 edit!
  const reloadedAuto = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const loadedOrigAuto = reloadedAuto.adoptContext(
    makeOrg({
      boot: "boot-1",
      workspaceId: "ws-a",
      activationGeneration: 4,
      revision: 5,
      loadedRevisionId: "rev-auto-1",
      loadedOriginActivationGeneration: 1,
    }),
    { tabs: [tab1, tab2] },
  );
  assert.equal(loadedOrigAuto.composerByTabId.get("t1"), "Original dirty A1", "automatic A1 must keep original dirty A1 composer text");
  assert.equal(loadedOrigAuto.restoredDrafts.records.find(r => r.id === "draft:a1")?.text, "Original dirty A1 draft", "automatic A1 must keep original dirty A1 standalone draft");
  assert.ok(
    reloadedAuto.getRecoverableTextSnapshot().some(item => item.text === "Later A3 edit"),
    "A3 edit must remain independently recoverable",
  );

  // (1b) Stale Pane B on A1 with a REAL late edit (composer + standalone draft) after merging A3:
  // late edits stay attached to A1 recovery/automatic draft and NEVER leak into A3!
  const memLate = memoryStorage();
  const pA = createWorkspaceDraftStore({ storage: () => memLate.storage, now: () => (clock += 10), instanceId: "late-a" });
  const pB = createWorkspaceDraftStore({ storage: () => memLate.storage, now: () => (clock += 10), instanceId: "late-b" });
  pA.adoptContext(orgA1, { tabs: [tab1, tab2] });
  pB.adoptContext(orgA1, { tabs: [tab1, tab2] });
  pA.setComposerTextForTab(tab1, "Named A base");
  pA.snapshotNamedRevision("rev-A1", {
    tabs: [tab1, tab2],
    composerEntries: [["t1", "Named A base"]],
    draftSnapshot: { activeId: null, records: [] },
    sourceNamedWorkspaceId: "ws-a",
  });
  pA.adoptContext(orgA1Named, { tabs: [tab1, tab2] });
  pA.setComposerTextForTab(tab1, "Original dirty A1");
  pA.adoptContext(orgB2, {
    tabs: [],
    previousTabs: [tab1, tab2],
    previousComposerEntries: [["t1", "Original dirty A1"]],
    savedAutomaticDraft: true,
    automaticDraft: autoHintA1,
  });
  pA.adoptContext(orgA3, { tabs: [tab1, tab2] });
  pA.setComposerTextForTab(tab1, "Later A3 edit");

  pB.mergeExternalStorageChange();
  const lateDraftTs = (clock += 10);
  const pBToA3 = pB.adoptContext(orgA3, {
    tabs: [tab1, tab2],
    previousTabs: [tab1, tab2],
    previousComposerEntries: [["t2", "Pane B real late edit on A1"]],
    previousDraftSnapshot: {
      activeId: "draft:blate",
      records: [{ id: "draft:blate", text: "Pane B late draft on A1", revision: 1, updatedAt: lateDraftTs }],
    },
    automaticDraft: autoHintA1,
  });
  assert.equal(pBToA3.composerByTabId.get("t1"), "Later A3 edit");
  assert.equal(pBToA3.composerByTabId.has("t2"), false, "late A1 composer edit must not leak into A3");
  assert.equal(pBToA3.restoredDrafts.records.some(r => r.id === "draft:blate"), false, "late A1 standalone draft must not leak into A3");

  // Persisted reload at A3 keeps A3 clean.
  const reloadLateA3 = createWorkspaceDraftStore({ storage: () => memLate.storage, now: () => (clock += 10) });
  const checkA3 = reloadLateA3.adoptContext(orgA3, { tabs: [tab1, tab2] });
  assert.equal(checkA3.composerByTabId.get("t1"), "Later A3 edit");
  assert.equal(checkA3.composerByTabId.has("t2"), false);
  assert.equal(checkA3.restoredDrafts.records.some(r => r.id === "draft:blate"), false);

  // Persisted reload loading automatic A1 gets original A1 + Pane B's real late A1 edits, ZERO A3 edits!
  const reloadLateAuto = createWorkspaceDraftStore({ storage: () => memLate.storage, now: () => (clock += 10) });
  const checkAuto = reloadLateAuto.adoptContext(
    makeOrg({
      boot: "boot-1",
      workspaceId: "ws-a",
      activationGeneration: 4,
      revision: 5,
      loadedRevisionId: "rev-auto-1",
      loadedOriginActivationGeneration: 1,
    }),
    { tabs: [tab1, tab2] },
  );
  assert.equal(checkAuto.composerByTabId.get("t1"), "Original dirty A1");
  assert.equal(checkAuto.composerByTabId.get("t2"), "Pane B real late edit on A1");
  assert.equal(checkAuto.restoredDrafts.records.find(r => r.id === "draft:blate")?.text, "Pane B late draft on A1");

  // (1c) Equivalent stale paths: snapshotNamedRevision, transition="revision", snapshotAutomaticDraft,
  // adoptContext(null), and different boot must never copy mismatched working copy into A1 recovery or Named A1!
  const memEq = memoryStorage();
  const eqA = createWorkspaceDraftStore({ storage: () => memEq.storage, now: () => (clock += 10), instanceId: "eq-a" });
  const eqStaleNamed = createWorkspaceDraftStore({ storage: () => memEq.storage, now: () => (clock += 10), instanceId: "eq-stale-named" });
  const eqStaleRev = createWorkspaceDraftStore({ storage: () => memEq.storage, now: () => (clock += 10), instanceId: "eq-stale-rev" });
  const eqStaleAuto = createWorkspaceDraftStore({ storage: () => memEq.storage, now: () => (clock += 10), instanceId: "eq-stale-auto" });
  const eqStaleDrop = createWorkspaceDraftStore({ storage: () => memEq.storage, now: () => (clock += 10), instanceId: "eq-stale-drop" });

  eqA.adoptContext(orgA1, { tabs: [tab1] });
  eqStaleNamed.adoptContext(orgA1, { tabs: [tab1] });
  eqStaleRev.adoptContext(orgA1, { tabs: [tab1] });
  eqStaleAuto.adoptContext(orgA1, { tabs: [tab1] });
  eqStaleDrop.adoptContext(orgA1, { tabs: [tab1] });

  eqA.setComposerTextForTab(tab1, "Named A base");
  eqA.snapshotNamedRevision("rev-A1", {
    tabs: [tab1],
    composerEntries: [["t1", "Named A base"]],
    draftSnapshot: { activeId: null, records: [] },
    sourceNamedWorkspaceId: "ws-a",
  });
  eqA.adoptContext(orgA1Named, { tabs: [tab1] });
  eqA.setComposerTextForTab(tab1, "Original dirty A1");
  eqA.adoptContext(orgB2, {
    tabs: [],
    previousTabs: [tab1],
    previousComposerEntries: [["t1", "Original dirty A1"]],
    savedAutomaticDraft: true,
    automaticDraft: autoHintA1,
  });
  eqA.adoptContext(orgA3, { tabs: [tab1] });
  eqA.setComposerTextForTab(tab1, "Later A3 edit");

  // Exercise all four equivalent stale paths from A1 after disk moved to A3:
  eqStaleNamed.mergeExternalStorageChange();
  eqStaleNamed.snapshotNamedRevision("rev-A1", {
    tabs: [tab1],
    composerEntries: [],
    draftSnapshot: { activeId: null, records: [] },
    sourceNamedWorkspaceId: "ws-a",
  });

  eqStaleRev.mergeExternalStorageChange();
  eqStaleRev.adoptContext(orgA1Named, {
    tabs: [tab1],
    previousTabs: [tab1],
    previousComposerEntries: [],
    savedRevisionId: "rev-A1",
  });

  eqStaleAuto.mergeExternalStorageChange();
  eqStaleAuto.snapshotAutomaticDraft("rev-auto-1", {
    originWorkspaceId: "ws-a",
    originActivationGeneration: 1,
    tabs: [tab1],
    composerEntries: [],
    draftSnapshot: { activeId: null, records: [] },
  });

  eqStaleDrop.mergeExternalStorageChange();
  eqStaleDrop.adoptContext(null, {
    previousTabs: [tab1],
    previousComposerEntries: [],
    previousDraftSnapshot: { activeId: null, records: [] },
  });

  // Fresh persisted reload verifies BOTH Named A1 ("Named A base") and Automatic A1 ("Original dirty A1") survived intact!
  const verifyEq = createWorkspaceDraftStore({ storage: () => memEq.storage, now: () => (clock += 10) });
  const checkEqA3 = verifyEq.adoptContext(orgA3, { tabs: [tab1] });
  assert.equal(checkEqA3.composerByTabId.get("t1"), "Later A3 edit");
  assert.equal(verifyEq.getWorkspaceDraftSignals().localDraftsDirty, true, "stale named snapshot must not clear A3 dirty flag");

  const checkEqNamed = verifyEq.adoptContext(
    makeOrg({ boot: "boot-1", workspaceId: "ws-a", activationGeneration: 4, revision: 5, loadedRevisionId: "rev-A1" }),
    { tabs: [tab1] },
  );
  assert.equal(checkEqNamed.composerByTabId.get("t1"), "Named A base", "stale pane must not overwrite rev-A1 with Later A3 edit");

  const checkEqAuto = verifyEq.adoptContext(
    makeOrg({
      boot: "boot-1",
      workspaceId: "ws-a",
      activationGeneration: 5,
      revision: 6,
      loadedRevisionId: "rev-auto-1",
      loadedOriginActivationGeneration: 1,
    }),
    { tabs: [tab1] },
  );
  assert.equal(checkEqAuto.composerByTabId.get("t1"), "Original dirty A1", "stale equivalent paths must not overwrite automatic A1 recovery");

  // (1d) Boot mismatch at identical activationGeneration (boot-1 act 1 vs boot-2 act 1):
  const memBoot = memoryStorage();
  const bootA = createWorkspaceDraftStore({ storage: () => memBoot.storage, now: () => (clock += 10), instanceId: "boot-a" });
  const bootB = createWorkspaceDraftStore({ storage: () => memBoot.storage, now: () => (clock += 10), instanceId: "boot-b" });
  const orgBoot1A1 = makeOrg({ boot: "boot-1", workspaceId: "ws-a", activationGeneration: 1, revision: 1 });
  const orgBoot2A1 = makeOrg({ boot: "boot-2", workspaceId: "ws-a", activationGeneration: 1, revision: 1 });

  bootA.adoptContext(orgBoot1A1, { tabs: [tab1] });
  bootB.adoptContext(orgBoot1A1, { tabs: [tab1] });
  bootA.setComposerTextForTab(tab1, "Boot 1 dirty A1");
  bootA.snapshotAutomaticDraft("rev-auto-boot1", {
    originWorkspaceId: "ws-a",
    originActivationGeneration: 1,
    tabs: [tab1],
    composerEntries: [["t1", "Boot 1 dirty A1"]],
    draftSnapshot: { activeId: null, records: [] },
  });
  // Server restarts to boot-2 (still activationGeneration 1) and bootA edits.
  bootA.adoptContext(orgBoot2A1, { tabs: [tab1] });
  bootA.setComposerTextForTab(tab1, "Boot 2 fresh edit");

  // Stale bootB (still on boot-1 act 1!) merges storage and adopts boot-2 act 1.
  bootB.mergeExternalStorageChange();
  bootB.adoptContext(orgBoot2A1, {
    tabs: [tab1],
    previousTabs: [tab1],
    previousComposerEntries: [],
    automaticDraft: {
      slotId: AUTOMATIC_WORKSPACE_SLOT_ID,
      revisionId: "rev-auto-boot1",
      originWorkspaceId: "ws-a",
      originActivationGeneration: 1,
    },
  });

  const verifyBoot = createWorkspaceDraftStore({ storage: () => memBoot.storage, now: () => (clock += 10) });
  const checkBoot2 = verifyBoot.adoptContext(orgBoot2A1, { tabs: [tab1] });
  assert.equal(checkBoot2.composerByTabId.get("t1"), "Boot 2 fresh edit");
  const checkBoot1Auto = verifyBoot.adoptContext(
    makeOrg({
      boot: "boot-2",
      workspaceId: "ws-a",
      activationGeneration: 2,
      revision: 2,
      loadedRevisionId: "rev-auto-boot1",
      loadedOriginActivationGeneration: 1,
    }),
    { tabs: [tab1] },
  );
  assert.equal(checkBoot1Auto.composerByTabId.get("t1"), "Boot 1 dirty A1", "boot mismatch must not copy boot-2 working copy into boot-1 recovery");
});

test("Sol R2 Finding 2: markComposerSent deletes only matching lineage/version, guards stale merge deletion deltas, and never attaches unrelated settled text", () => {
  let clock = 100_000;
  const mem = memoryStorage();
  const sharedTabA = savedTab("t-a", "/proj/shared.jsonl", "sess-shared");
  const sharedTabB = savedTab("t-b", "/proj/shared.jsonl", "sess-shared");
  const orgB1 = makeOrg({ workspaceId: "ws-b", activationGeneration: 1, revision: 1 });
  const orgA2 = makeOrg({ workspaceId: "ws-a", activationGeneration: 2, revision: 2 });

  // (2a) Exact Sol R2 Finding 2 reproduction:
  // B saves independent text with isExcludedSettled:true; A writes then sends different text on same conversation.
  const store = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId: "s2a" });
  store.adoptContext(orgB1, { tabs: [sharedTabB] });
  store.setComposerTextForTab(sharedTabB, "B settled independent text", { isExcludedSettled: true });

  store.adoptContext(orgA2, {
    tabs: [sharedTabA],
    previousTabs: [sharedTabB],
    previousComposerEntries: [["t-b", "B settled independent text"]],
    excludedSettledTabIds: new Set(["t-b"]),
  });
  store.setComposerTextForTab(sharedTabA, "A independent prompt", { isExcludedSettled: false });
  store.snapshotNamedRevision("rev-A1", {
    tabs: [sharedTabA],
    composerEntries: [["t-a", "A independent prompt"]],
    draftSnapshot: { activeId: null, records: [] },
    sourceNamedWorkspaceId: "ws-a",
  });

  // A sends its prompt!
  assert.equal(store.markComposerSent(sharedTabA, { reason: "sent" }), true);

  // Immediately in A: must NOT attach B's unrelated settled text!
  assert.equal(store.getComposerTextForTab(sharedTabA), "", "A must not attach B's unrelated settled text right after sending A");

  // Fresh persisted reload of B: B's independent settled text MUST survive!
  const reloadB = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const restoredB = reloadB.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: 3, revision: 3 }), { tabs: [sharedTabB] });
  assert.equal(restoredB.composerByTabId.get("t-b"), "B settled independent text", "fresh B must still recover its independent excluded settled text");
  assert.equal(reloadB.getComposerTextForTab(sharedTabB), "B settled independent text");

  // Fresh persisted reload of A (same activation & Named A rev-A1): must NOT resurrect A's sent copy OR attach B's settled text!
  const reloadA = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const restoredASame = reloadA.adoptContext(orgA2, { tabs: [sharedTabA] });
  assert.equal(restoredASame.composerByTabId.has("t-a"), false, "fresh A must not attach B's unrelated settled text");
  assert.equal(reloadA.getComposerTextForTab(sharedTabA), "");

  const restoredNamedA = reloadA.adoptContext(
    makeOrg({ workspaceId: "ws-a", activationGeneration: 4, revision: 4, loadedRevisionId: "rev-A1" }),
    { tabs: [sharedTabA] },
  );
  assert.equal(restoredNamedA.composerByTabId.has("t-a"), false, "reloading Named A must neither resurrect sent A text nor attach B's settled text");
  assert.equal(reloadA.getComposerTextForTab(sharedTabA), "");

  // (2b) Clearing A's wcEntry before markComposerSent still tombstones A's lineage without touching B's settled text!
  const memClear = memoryStorage();
  const clearStore = createWorkspaceDraftStore({ storage: () => memClear.storage, now: () => (clock += 10), instanceId: "s2b" });
  clearStore.adoptContext(orgB1, { tabs: [sharedTabB] });
  clearStore.setComposerTextForTab(sharedTabB, "B settled survives clear-then-send", { isExcludedSettled: true });
  clearStore.adoptContext(orgA2, { tabs: [sharedTabA] });
  clearStore.setComposerTextForTab(sharedTabA, "A prompt cleared before send", { isExcludedSettled: false });
  clearStore.snapshotNamedRevision("rev-A2", {
    tabs: [sharedTabA],
    composerEntries: [["t-a", "A prompt cleared before send"]],
    draftSnapshot: { activeId: null, records: [] },
  });
  clearStore.setComposerTextForTab(sharedTabA, "", { isExcludedSettled: false });
  clearStore.markComposerSent(sharedTabA, { reason: "sent" });

  const reloadClear = createWorkspaceDraftStore({ storage: () => memClear.storage, now: () => (clock += 10) });
  const clearCheckB = reloadClear.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: 3 }), { tabs: [sharedTabB] });
  assert.equal(clearCheckB.composerByTabId.get("t-b"), "B settled survives clear-then-send");
  const clearCheckA = reloadClear.adoptContext(
    makeOrg({ workspaceId: "ws-a", activationGeneration: 4, loadedRevisionId: "rev-A2" }),
    { tabs: [sharedTabA] },
  );
  assert.equal(clearCheckA.composerByTabId.has("t-a"), false, "clear-then-send in A must tombstone A's lineage and not attach B's settled text");

  // (2c) Sending B's settled entry itself deletes B's settled entry while preserving A's independent text!
  const memSendB = memoryStorage();
  const sendBStore = createWorkspaceDraftStore({ storage: () => memSendB.storage, now: () => (clock += 10), instanceId: "s2c" });
  sendBStore.adoptContext(orgA2, { tabs: [sharedTabA] });
  sendBStore.setComposerTextForTab(sharedTabA, "A stays intact when B sends", { isExcludedSettled: false });
  sendBStore.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: 3 }), { tabs: [sharedTabB] });
  sendBStore.setComposerTextForTab(sharedTabB, "B settled to be sent", { isExcludedSettled: true });
  sendBStore.markComposerSent(sharedTabB, { reason: "sent" });

  const reloadSendB = createWorkspaceDraftStore({ storage: () => memSendB.storage, now: () => (clock += 10) });
  const bAfterSend = reloadSendB.adoptContext(makeOrg({ workspaceId: "ws-b", activationGeneration: 3 }), { tabs: [sharedTabB] });
  assert.equal(bAfterSend.composerByTabId.has("t-b"), false, "sent settled entry must be deleted");
  const aAfterSendB = reloadSendB.adoptContext(makeOrg({ workspaceId: "ws-a", activationGeneration: 4 }), { tabs: [sharedTabA] });
  assert.equal(aAfterSendB.composerByTabId.get("t-a"), "A stays intact when B sends");

  // (2d) Stale disk merge deletion deltas must not delete a newer version or independent lineage!
  // Settled composer newer version on disk:
  const memDelta = memoryStorage();
  const dPane1 = createWorkspaceDraftStore({ storage: () => memDelta.storage, now: () => (clock += 10), instanceId: "dp-1" });
  const dPane2 = createWorkspaceDraftStore({ storage: () => memDelta.storage, now: () => (clock += 10), instanceId: "dp-2" });
  dPane1.adoptContext(orgB1, { tabs: [sharedTabB] });
  dPane2.adoptContext(orgB1, { tabs: [sharedTabB] });
  dPane1.setComposerTextForTab(sharedTabB, "Settled v1", { isExcludedSettled: true });
  dPane2.mergeExternalStorageChange();
  dPane2.setComposerTextForTab(sharedTabB, "Settled v2", { isExcludedSettled: true });
  // Stale dPane1 (still holds v1 in memory, now with a later clock!) sends its stale v1.
  dPane1.markComposerSent(sharedTabB, { reason: "sent" });
  const checkSettledV2 = createWorkspaceDraftStore({ storage: () => memDelta.storage, now: () => (clock += 10) });
  checkSettledV2.adoptContext(orgB1, { tabs: [sharedTabB] });
  assert.equal(checkSettledV2.getComposerTextForTab(sharedTabB), "Settled v2", "stale v1 send deletion delta must not delete newer settled v2 on disk");

  // Working copy independent lineage on disk:
  const memWcDelta = memoryStorage();
  const wPane1 = createWorkspaceDraftStore({ storage: () => memWcDelta.storage, now: () => (clock += 10), instanceId: "wp-1" });
  const wPane2 = createWorkspaceDraftStore({ storage: () => memWcDelta.storage, now: () => (clock += 10), instanceId: "wp-2" });
  wPane1.adoptContext(orgA2, { tabs: [sharedTabA] });
  wPane2.adoptContext(orgA2, { tabs: [sharedTabA] });
  wPane1.setComposerTextForTab(sharedTabA, "Lineage 1 text", { isExcludedSettled: false });
  wPane2.mergeExternalStorageChange();
  wPane2.markComposerSent(sharedTabA, { reason: "sent" });
  wPane2.setComposerTextForTab(sharedTabA, "Independent Lineage 2 text", { isExcludedSettled: false });
  // Stale wPane1 (still holding Lineage 1 in memory, later clock!) clears/sends Lineage 1.
  wPane1.markComposerSent(sharedTabA, { reason: "sent" });
  const checkWcL2 = createWorkspaceDraftStore({ storage: () => memWcDelta.storage, now: () => (clock += 10) });
  const resWcL2 = checkWcL2.adoptContext(orgA2, { tabs: [sharedTabA] });
  assert.equal(resWcL2.composerByTabId.get("t-a"), "Independent Lineage 2 text", "stale Lineage 1 deletion delta must not delete independent Lineage 2 on disk");
});

test("Sol R2 Finding 3: mergeExternalStorageChange keeps displayed pane knowledge distinct until a real edit and blocks sent-text resurrection", () => {
  let clock = 110_000;
  const mem = memoryStorage();
  const tab1 = savedTab("t1", "/proj/s1.jsonl", "sess-1");
  const tab2 = savedTab("t2", "/proj/s2.jsonl", "sess-2");
  const orgA = makeOrg({ workspaceId: "ws-a", activationGeneration: 1, revision: 1 });

  // (3a) Exact Sol R2 Finding 3 reproduction:
  // Pane A writes & both panes display "Prompt to send"; Pane A sends;
  // Pane B runs mergeExternalStorageChange while its UI leaves active composer unchanged;
  // Pane B runs unchanged capture (and duplicate stale captures) -> must NOT generate new lineage or resurrect!
  const paneA = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId: "f3-a" });
  paneA.adoptContext(orgA, { tabs: [tab1, tab2] });
  paneA.setComposerTextForTab(tab1, "Prompt to send");

  const paneB = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId: "f3-b" });
  const initB = paneB.adoptContext(orgA, { tabs: [tab1, tab2] });
  assert.equal(initB.composerByTabId.get("t1"), "Prompt to send");

  // Pane A sends tab1.
  assert.equal(paneA.markComposerSent(tab1, { reason: "sent" }), true);

  // Real storage merge in Pane B (UI leaves active tab1 composer unchanged at "Prompt to send").
  const mergedB = paneB.mergeExternalStorageChange();
  assert.ok(mergedB);
  assert.equal(mergedB.composers[resolveTabConversationIdentity(tab1).key], undefined);

  // Unchanged composer capture + stale duplicate capture:
  paneB.captureWorkingCopy({
    tabs: [tab1, tab2],
    composerEntries: [["t1", "Prompt to send"]],
    draftSnapshot: { activeId: null, records: [] },
    markDirty: false,
  });
  paneB.captureWorkingCopy({
    tabs: [tab1, tab2],
    composerEntries: [["t1", "Prompt to send"]],
    draftSnapshot: { activeId: null, records: [] },
    markDirty: false,
  });

  // True persisted reload MUST be empty (sent text did NOT resurrect under a new lineage!).
  const reloadAfterSend = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const restoredAfterSend = reloadAfterSend.adoptContext(orgA, { tabs: [tab1, tab2] });
  assert.equal(restoredAfterSend.composerByTabId.has("t1"), false, "persisted reload must not restore sent text after storage merge + unchanged capture");
  assert.equal(reloadAfterSend.getComposerTextForTab(tab1), "");

  // Stale flushScopedComposerDrafts-style call with unchanged active composer must also be a no-op:
  assert.equal(paneB.setComposerTextForTab(tab1, "Prompt to send"), false, "unchanged active composer flush after external send must be a no-op");
  const reloadAfterFlush = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  assert.equal(reloadAfterFlush.adoptContext(orgA, { tabs: [tab1, tab2] }).composerByTabId.has("t1"), false);

  // Real subsequent edit in Pane B MUST persist under a fresh lineage and survive reload!
  paneB.captureWorkingCopy({
    tabs: [tab1, tab2],
    composerEntries: [["t1", "Real follow-up edit in Pane B"]],
    draftSnapshot: { activeId: null, records: [] },
    markDirty: true,
  });
  // Stale duplicate capture of the same new edit is harmless.
  paneB.captureWorkingCopy({
    tabs: [tab1, tab2],
    composerEntries: [["t1", "Real follow-up edit in Pane B"]],
    draftSnapshot: { activeId: null, records: [] },
    markDirty: false,
  });
  const reloadAfterEdit = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const restoredAfterEdit = reloadAfterEdit.adoptContext(orgA, { tabs: [tab1, tab2] });
  assert.equal(restoredAfterEdit.composerByTabId.get("t1"), "Real follow-up edit in Pane B");

  // (3b) Real storage listener contract (app.js:54165-54175):
  // Active tab1 stays "" while Pane A writes tab1; inactive tab2 is copied via getComposerTextForTab then sent by Pane A!
  const memUiFlow = memoryStorage();
  const uiA = createWorkspaceDraftStore({ storage: () => memUiFlow.storage, now: () => (clock += 10), instanceId: "f3-ui-a" });
  const uiB = createWorkspaceDraftStore({ storage: () => memUiFlow.storage, now: () => (clock += 10), instanceId: "f3-ui-b" });
  uiA.adoptContext(orgA, { tabs: [tab1, tab2] });
  uiB.adoptContext(orgA, { tabs: [tab1, tab2] });

  // Pane A writes both tabs.
  uiA.setComposerTextForTab(tab1, "Pane A active tab text");
  uiA.setComposerTextForTab(tab2, "Pane A inactive tab text");

  // Storage event #1 in Pane B: active tab1 stays "" in UI; inactive tab2 reads getComposerTextForTab into composerStore.
  assert.ok(uiB.mergeExternalStorageChange());
  const inactiveCopiedText = uiB.getComposerTextForTab(tab2);
  assert.equal(inactiveCopiedText, "Pane A inactive tab text");

  // Pane A sends tab2.
  uiA.markComposerSent(tab2, { reason: "sent" });

  // Storage event #2 in Pane B: app.js skips clearing inactive tab2 because getComposerTextForTab(tab2) is "".
  assert.ok(uiB.mergeExternalStorageChange());
  assert.equal(uiB.getComposerTextForTab(tab2), "");

  // Pane B captures its unchanged UI state (active tab1: "", inactive tab2: stale "Pane A inactive tab text").
  uiB.captureWorkingCopy({
    tabs: [tab1, tab2],
    composerEntries: [["t1", ""], ["t2", inactiveCopiedText]],
    draftSnapshot: { activeId: null, records: [] },
    markDirty: false,
  });
  assert.equal(uiB.setComposerTextForTab(tab1, ""), false, "unchanged empty active tab flush after merge must not delete Pane A's edit");
  assert.equal(uiB.setComposerTextForTab(tab2, inactiveCopiedText), false, "unchanged stale inactive tab flush must not resurrect Pane A's sent text");

  const reloadUiFlow = createWorkspaceDraftStore({ storage: () => memUiFlow.storage, now: () => (clock += 10) });
  const resUiFlow = reloadUiFlow.adoptContext(orgA, { tabs: [tab1, tab2] });
  assert.equal(resUiFlow.composerByTabId.get("t1"), "Pane A active tab text", "unchanged empty active tab must not delete Pane A's edit");
  assert.equal(resUiFlow.composerByTabId.has("t2"), false, "unchanged stale inactive tab must not resurrect Pane A's sent text");

  // Real subsequent edit on tab2 persists cleanly.
  assert.equal(uiB.setComposerTextForTab(tab2, "Real new edit on tab 2"), true);
  const reloadUiFlow2 = createWorkspaceDraftStore({ storage: () => memUiFlow.storage, now: () => (clock += 10) });
  assert.equal(reloadUiFlow2.adoptContext(orgA, { tabs: [tab1, tab2] }).composerByTabId.get("t2"), "Real new edit on tab 2");

  // (3c) Standalone draft with real storage merge when Pane B leaves draftConversations unchanged (!activeTabId):
  const memDraft = memoryStorage();
  const dA = createWorkspaceDraftStore({ storage: () => memDraft.storage, now: () => (clock += 10), instanceId: "f3-da" });
  const dB = createWorkspaceDraftStore({ storage: () => memDraft.storage, now: () => (clock += 10), instanceId: "f3-db" });
  dA.adoptContext(orgA, { tabs: [] });
  const d1Ts = clock;
  dA.saveStandaloneDrafts({
    activeId: "draft:d1",
    records: [{ id: "draft:d1", text: "Draft 1 initial", revision: 1, updatedAt: d1Ts }],
  });
  const initDb = dB.adoptContext(orgA, { tabs: [] });
  assert.equal(initDb.restoredDrafts.records.find(r => r.id === "draft:d1")?.text, "Draft 1 initial");

  // Pane A deletes draft:d1 (via explicit remove without tombstone) and creates draft:d2.
  const d2Ts = (clock += 10);
  dA.saveStandaloneDrafts({
    activeId: "draft:d2",
    records: [{ id: "draft:d2", text: "Draft 2 from A", revision: 1, updatedAt: d2Ts }],
  }, { deletedIds: ["draft:d1"] });

  // Pane B merges external storage while its UI (!activeTabId) leaves draftConversations unchanged at [draft:d1 rev 1].
  assert.ok(dB.mergeExternalStorageChange());
  dB.captureWorkingCopy({
    tabs: [],
    composerEntries: [],
    draftSnapshot: {
      activeId: "draft:d1",
      records: [{ id: "draft:d1", text: "Draft 1 initial", revision: 1, updatedAt: d1Ts }],
    },
    markDirty: false,
  });

  const reloadDraft = createWorkspaceDraftStore({ storage: () => memDraft.storage, now: () => (clock += 10) });
  const resDraft = reloadDraft.adoptContext(orgA, { tabs: [] });
  assert.equal(resDraft.restoredDrafts.records.some(r => r.id === "draft:d1"), false, "unchanged draft capture after merge must not resurrect removed draft");
  assert.equal(resDraft.restoredDrafts.records.find(r => r.id === "draft:d2")?.text, "Draft 2 from A");

  // Real subsequent edit to draft:d1 in Pane B persists!
  const d1EditTs = (clock += 10);
  dB.captureWorkingCopy({
    tabs: [],
    composerEntries: [],
    draftSnapshot: {
      activeId: "draft:d1",
      records: [{ id: "draft:d1", text: "Draft 1 real subsequent edit", revision: 2, updatedAt: d1EditTs }],
    },
    markDirty: true,
  });
  const reloadDraft2 = createWorkspaceDraftStore({ storage: () => memDraft.storage, now: () => (clock += 10) });
  const resDraft2 = reloadDraft2.adoptContext(orgA, { tabs: [] });
  assert.equal(resDraft2.restoredDrafts.records.find(r => r.id === "draft:d1")?.text, "Draft 1 real subsequent edit");
  assert.equal(resDraft2.restoredDrafts.records.find(r => r.id === "draft:d2")?.text, "Draft 2 from A");
});

test("§7b viewing an unchanged standalone draft in loaded Named A keeps localDraftsDirty false while real equal-clock edits and clears mark dirty", () => {
  const fixedNow = () => 50_000;
  const mem = memoryStorage();
  const tabA = savedTab("t-a1", "/proj/a1.jsonl", "sess-a1");
  const orgInitA = makeOrg({ workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 1, revision: 1 });
  const orgNamedA1 = makeOrg({
    workspaceId: "ws-a",
    initialWorkspaceId: "ws-a",
    activationGeneration: 1,
    revision: 2,
    sourceNamedWorkspaceId: "ws-a",
    sourceNamedRevisionId: "rev-A1",
    loadedRevisionId: "rev-A1",
  });
  const orgB2 = makeOrg({
    workspaceId: "ws-b",
    initialWorkspaceId: "ws-a",
    activationGeneration: 2,
    revision: 3,
    sourceNamedWorkspaceId: "ws-b",
    sourceNamedRevisionId: "rev-B1",
    loadedRevisionId: "rev-B1",
  });

  const store = createWorkspaceDraftStore({ storage: () => mem.storage, now: fixedNow, instanceId: "view-main" });
  const drafts = createDraftConversations({ storage: () => mem.storage, randomId: () => "view-1", now: fixedNow });
  const bindDrafts = (snapshot) => {
    drafts.bindScopeAdapter({
      writeSnapshot: (snap, opts) => store.saveStandaloneDrafts(snap, opts),
      onDispose: (id, opts) => store.markDraftDisposed(id, opts),
    }, snapshot);
  };

  // 1. Seed Named A with one live tab + one standalone draft and save rev-A1.
  const initA = store.adoptContext(orgInitA, { tabs: [tabA] });
  bindDrafts(initA.restoredDrafts);
  const draftId = drafts.create();
  drafts.edit(draftId, "PRIVATE_UNCHANGED_VIEW_DRAFT");
  drafts.setCwd(draftId, "/proj/a");
  drafts.setTitle(draftId, "Alpha Draft");
  drafts.setPinOrder(draftId, 2);
  drafts.save(draftId);
  drafts.select(null);

  store.snapshotNamedRevision("rev-A1", {
    tabs: [tabA],
    composerEntries: [],
    draftSnapshot: drafts.exportSnapshot(),
    sourceNamedWorkspaceId: "ws-a",
  });
  store.adoptContext(orgNamedA1, { tabs: [tabA] });
  assert.equal(store.getWorkspaceDraftSignals().localDraftsDirty, false);

  // 2. Dirty A and switch to B so Dirty A occupies automatic_draft (rev-auto-1).
  store.setComposerTextForTab(tabA, "Dirty A composer for automatic_draft");
  assert.equal(store.getWorkspaceDraftSignals().localDraftsDirty, true);
  store.adoptContext(orgB2, {
    tabs: [],
    previousTabs: [tabA],
    previousComposerEntries: [["t-a1", "Dirty A composer for automatic_draft"]],
    previousDraftSnapshot: drafts.exportSnapshot(),
    savedAutomaticDraft: true,
    automaticDraft: {
      slotId: AUTOMATIC_WORKSPACE_SLOT_ID,
      revisionId: "rev-auto-1",
      originWorkspaceId: "ws-a",
      originActivationGeneration: 1,
    },
  });

  // 3. Load Named A (activation 3), click its standalone draft strictly to view it,
  //    then return to live tab without editing (exact saveClientDraft({ leaving: true }) path).
  const orgNamedA3 = makeOrg({
    workspaceId: "ws-a",
    initialWorkspaceId: "ws-a",
    activationGeneration: 3,
    revision: 4,
    sourceNamedWorkspaceId: "ws-a",
    sourceNamedRevisionId: "rev-A1",
    loadedRevisionId: "rev-A1",
  });
  const loadedA3 = store.adoptContext(orgNamedA3, { tabs: [tabA] });
  drafts.replaceScopedSnapshot(loadedA3.restoredDrafts);
  assert.equal(store.getWorkspaceDraftSignals().hasLocalDraftsHint, true);
  assert.equal(store.getWorkspaceDraftSignals().localDraftsDirty, false);

  // Click draft to view -> selection persists on reload, localDraftsDirty stays false.
  assert.equal(drafts.select(draftId), true);
  assert.equal(store.getWorkspaceDraftSignals().localDraftsDirty, false);
  const reloadSelected = createWorkspaceDraftStore({ storage: () => mem.storage, now: fixedNow });
  const restoredSelected = reloadSelected.adoptContext(orgNamedA3, { tabs: [tabA] });
  assert.equal(restoredSelected.restoredDrafts.activeId, draftId, "active draft selection must survive reload");
  assert.equal(reloadSelected.getWorkspaceDraftSignals().localDraftsDirty, false);

  // Leave draft without editing (saveClientDraft({ leaving: true }) -> edit + save, then select(null)).
  drafts.edit(draftId, "PRIVATE_UNCHANGED_VIEW_DRAFT");
  drafts.save(draftId);
  drafts.select(null);
  assert.equal(store.getWorkspaceDraftSignals().hasLocalDraftsHint, true);
  assert.equal(
    store.getWorkspaceDraftSignals().localDraftsDirty,
    false,
    "viewing and leaving an unchanged standalone draft must not set localDraftsDirty",
  );

  // Direct store.saveStandaloneDrafts with an identical snapshot and markDirty:true must also stay clean.
  assert.equal(store.saveStandaloneDrafts(drafts.exportSnapshot(), { markDirty: true, deletedIds: [] }).ok, true);
  assert.equal(
    store.getWorkspaceDraftSignals().localDraftsDirty,
    false,
    "direct no-op saveStandaloneDrafts with identical draft must not mark dirty",
  );

  const reloadAfterView = createWorkspaceDraftStore({ storage: () => mem.storage, now: fixedNow });
  const restoredAfterView = reloadAfterView.adoptContext(orgNamedA3, { tabs: [tabA] });
  assert.equal(restoredAfterView.restoredDrafts.activeId, null);
  assert.equal(restoredAfterView.restoredDrafts.records[0]?.text, "PRIVATE_UNCHANGED_VIEW_DRAFT");
  assert.equal(reloadAfterView.getWorkspaceDraftSignals().localDraftsDirty, false);

  // 4. Positive equal-clock edit controls: every real edit/clear/delete MUST mark localDraftsDirty:true and survive reload.
  let nextAct = 4;
  function loadFreshNamedA() {
    const act = nextAct++;
    const org = makeOrg({
      workspaceId: "ws-a",
      initialWorkspaceId: "ws-a",
      activationGeneration: act,
      revision: act + 1,
      sourceNamedWorkspaceId: "ws-a",
      sourceNamedRevisionId: "rev-A1",
      loadedRevisionId: "rev-A1",
    });
    const freshStore = createWorkspaceDraftStore({ storage: () => mem.storage, now: fixedNow, instanceId: `pos-${act}` });
    const freshDrafts = createDraftConversations({ storage: () => mem.storage, randomId: () => `new-${act}`, now: fixedNow });
    const loaded = freshStore.adoptContext(org, { tabs: [tabA] });
    freshDrafts.bindScopeAdapter({
      writeSnapshot: (snap, opts) => freshStore.saveStandaloneDrafts(snap, opts),
      onDispose: (id, opts) => freshStore.markDraftDisposed(id, opts),
    }, loaded.restoredDrafts);
    assert.equal(freshStore.getWorkspaceDraftSignals().localDraftsDirty, false);
    return { org, freshStore, freshDrafts };
  }

  // (a) Equal-clock text edit
  {
    const { org, freshStore, freshDrafts } = loadFreshNamedA();
    freshDrafts.edit(draftId, "Edited text on same clock");
    freshDrafts.save(draftId);
    assert.equal(freshStore.getWorkspaceDraftSignals().localDraftsDirty, true);
    const check = createWorkspaceDraftStore({ storage: () => mem.storage, now: fixedNow });
    assert.equal(check.adoptContext(org, { tabs: [tabA] }).restoredDrafts.records[0]?.text, "Edited text on same clock");
    assert.equal(check.getWorkspaceDraftSignals().localDraftsDirty, true);
  }

  // (b) Equal-clock title change & explicit clear
  {
    const { org, freshStore, freshDrafts } = loadFreshNamedA();
    freshDrafts.setTitle(draftId, "");
    assert.equal(freshStore.getWorkspaceDraftSignals().localDraftsDirty, true);
    const check = createWorkspaceDraftStore({ storage: () => mem.storage, now: fixedNow });
    assert.equal(check.adoptContext(org, { tabs: [tabA] }).restoredDrafts.records[0]?.title, undefined);
    assert.equal(check.getWorkspaceDraftSignals().localDraftsDirty, true);
  }

  // (c) Equal-clock pin change & explicit unpin
  {
    const { org, freshStore, freshDrafts } = loadFreshNamedA();
    freshDrafts.setPinOrder(draftId, null);
    assert.equal(freshStore.getWorkspaceDraftSignals().localDraftsDirty, true);
    const check = createWorkspaceDraftStore({ storage: () => mem.storage, now: fixedNow });
    assert.equal(check.adoptContext(org, { tabs: [tabA] }).restoredDrafts.records[0]?.pinOrder, undefined);
    assert.equal(check.getWorkspaceDraftSignals().localDraftsDirty, true);
  }

  // (d) Equal-clock cwd clear (to No Project)
  {
    const { org, freshStore, freshDrafts } = loadFreshNamedA();
    freshDrafts.setCwd(draftId, "");
    assert.equal(freshStore.getWorkspaceDraftSignals().localDraftsDirty, true);
    const check = createWorkspaceDraftStore({ storage: () => mem.storage, now: fixedNow });
    assert.equal(check.adoptContext(org, { tabs: [tabA] }).restoredDrafts.records[0]?.cwd, undefined);
    assert.equal(check.getWorkspaceDraftSignals().localDraftsDirty, true);
  }

  // (e) Equal-clock, equal-revision direct saveStandaloneDrafts text edit
  {
    const { org, freshStore, freshDrafts } = loadFreshNamedA();
    const snap = freshDrafts.exportSnapshot();
    snap.records[0].text = "Direct equal-clock equal-rev edit";
    assert.equal(freshStore.saveStandaloneDrafts(snap, { markDirty: true, deletedIds: [] }).ok, true);
    assert.equal(freshStore.getWorkspaceDraftSignals().localDraftsDirty, true);
    const check = createWorkspaceDraftStore({ storage: () => mem.storage, now: fixedNow });
    assert.equal(check.adoptContext(org, { tabs: [tabA] }).restoredDrafts.records[0]?.text, "Direct equal-clock equal-rev edit");
  }

  // (f) Explicit text clear to empty
  {
    const { org, freshStore, freshDrafts } = loadFreshNamedA();
    freshDrafts.edit(draftId, "");
    freshDrafts.save(draftId);
    assert.equal(freshStore.getWorkspaceDraftSignals().localDraftsDirty, true);
    const check = createWorkspaceDraftStore({ storage: () => mem.storage, now: fixedNow });
    assert.deepEqual(check.adoptContext(org, { tabs: [tabA] }).restoredDrafts.records, []);
    assert.equal(check.getWorkspaceDraftSignals().localDraftsDirty, true);
  }

  // (g) Direct saveStandaloneDrafts deletion by omission (deletedIds: null)
  {
    const { org, freshStore } = loadFreshNamedA();
    assert.equal(freshStore.saveStandaloneDrafts({ activeId: null, records: [] }, { markDirty: true }).ok, true);
    assert.equal(freshStore.getWorkspaceDraftSignals().localDraftsDirty, true);
    const check = createWorkspaceDraftStore({ storage: () => mem.storage, now: fixedNow });
    assert.deepEqual(check.adoptContext(org, { tabs: [tabA] }).restoredDrafts.records, []);
    assert.equal(check.getWorkspaceDraftSignals().localDraftsDirty, true);
  }

  // (h) Explicit discard removal (keep last because markDraftDisposed tombstones draftId)
  {
    const { org, freshStore, freshDrafts } = loadFreshNamedA();
    freshDrafts.remove(draftId, { reason: "discarded" });
    assert.equal(freshStore.getWorkspaceDraftSignals().localDraftsDirty, true);
    const check = createWorkspaceDraftStore({ storage: () => mem.storage, now: fixedNow });
    assert.deepEqual(check.adoptContext(org, { tabs: [tabA] }).restoredDrafts.records, []);
    assert.equal(check.getWorkspaceDraftSignals().localDraftsDirty, true);
  }
});

test("§7b split-pane no-op draft view/leave never overwrites equal-clock edits, resurrects deletions, or churns stale recoveries", () => {
  const fixedNow = () => 60_000;
  const mem = memoryStorage();
  const orgA1 = makeOrg({ workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 1, revision: 1 });

  const paneA = createWorkspaceDraftStore({ storage: () => mem.storage, now: fixedNow, instanceId: "sp-a" });
  const paneB = createWorkspaceDraftStore({ storage: () => mem.storage, now: fixedNow, instanceId: "sp-b" });
  paneA.adoptContext(orgA1, { tabs: [] });
  paneA.saveStandaloneDrafts({
    activeId: "draft:sp1",
    records: [{ id: "draft:sp1", text: "Initial shared draft", revision: 1, updatedAt: 60_000 }],
  });

  const initB = paneB.adoptContext(orgA1, { tabs: [] });
  const draftsB = createDraftConversations({ storage: () => mem.storage, randomId: () => "sp-b-new", now: fixedNow });
  draftsB.bindScopeAdapter({
    writeSnapshot: (snap, opts) => paneB.saveStandaloneDrafts(snap, opts),
    onDispose: (id, opts) => paneB.markDraftDisposed(id, opts),
  }, initB.restoredDrafts);

  // 1. Pane A edits draft:sp1 at the EXACT same clock and same revision; Pane B leaves unchanged -> Pane A's edit survives.
  paneA.saveStandaloneDrafts({
    activeId: "draft:sp1",
    records: [{ id: "draft:sp1", text: "Pane A equal-clock edit", revision: 1, updatedAt: 60_000 }],
  });
  draftsB.edit("draft:sp1", "Initial shared draft");
  draftsB.save("draft:sp1");
  draftsB.select(null);

  const checkEdit = createWorkspaceDraftStore({ storage: () => mem.storage, now: fixedNow });
  assert.equal(checkEdit.adoptContext(orgA1, { tabs: [] }).restoredDrafts.records[0]?.text, "Pane A equal-clock edit");

  // 2. Pane A deletes draft:sp1 without tombstone; Pane B (still holding unchanged Initial shared draft) leaves -> no resurrection.
  paneA.saveStandaloneDrafts({ activeId: null, records: [] }, { deletedIds: ["draft:sp1"] });
  assert.equal(paneB.saveStandaloneDrafts({
    activeId: null,
    records: [{ id: "draft:sp1", text: "Initial shared draft", revision: 1, updatedAt: 60_000 }],
  }, { markDirty: false, deletedIds: [] }).ok, true);
  const checkDel = createWorkspaceDraftStore({ storage: () => mem.storage, now: fixedNow });
  assert.deepEqual(checkDel.adoptContext(orgA1, { tabs: [] }).restoredDrafts.records, []);

  // 3. Stale pane on older activation: unchanged save does not churn outgoing recovery, real late edit does save.
  const memStale = memoryStorage();
  let clock = 70_000;
  const sA = createWorkspaceDraftStore({ storage: () => memStale.storage, now: () => (clock += 10), instanceId: "stale-a" });
  const sB = createWorkspaceDraftStore({ storage: () => memStale.storage, now: () => (clock += 10), instanceId: "stale-b" });
  sA.adoptContext(orgA1, { tabs: [] });
  const seedTs = clock;
  sA.saveStandaloneDrafts({
    activeId: "draft:st1",
    records: [{ id: "draft:st1", text: "Act 1 draft", revision: 1, updatedAt: seedTs }],
  });
  const initStaleB = sB.adoptContext(orgA1, { tabs: [] });
  sA.snapshotNamedRevision("rev-S1", {
    tabs: [],
    composerEntries: [],
    draftSnapshot: { activeId: "draft:st1", records: [{ id: "draft:st1", text: "Act 1 draft", revision: 1, updatedAt: seedTs }] },
    sourceNamedWorkspaceId: "ws-a",
  });
  sA.adoptContext(makeOrg({ workspaceId: "ws-b", initialWorkspaceId: "ws-a", activationGeneration: 2, revision: 2 }), {
    tabs: [],
    previousDraftSnapshot: { activeId: "draft:st1", records: [{ id: "draft:st1", text: "Act 1 draft", revision: 1, updatedAt: seedTs }] },
    savedAutomaticDraft: true,
    automaticDraft: { slotId: AUTOMATIC_WORKSPACE_SLOT_ID, revisionId: "rev-auto-s1", originWorkspaceId: "ws-a", originActivationGeneration: 1 },
  });
  sA.adoptContext(makeOrg({
    workspaceId: "ws-a",
    initialWorkspaceId: "ws-a",
    activationGeneration: 3,
    revision: 3,
    sourceNamedWorkspaceId: "ws-a",
    sourceNamedRevisionId: "rev-S1",
    loadedRevisionId: "rev-S1",
  }), { tabs: [] });

  const rawBeforeStaleNoOp = memStale.map.get(WORKSPACE_DRAFT_STORAGE_KEY);
  assert.equal(sB.saveStandaloneDrafts(initStaleB.restoredDrafts, { markDirty: true, deletedIds: [] }).ok, true);
  assert.equal(
    memStale.map.get(WORKSPACE_DRAFT_STORAGE_KEY),
    rawBeforeStaleNoOp,
    "stale pane no-op save must not rewrite storage or bump outgoing recovery",
  );

  // Real late edit in stale Pane B still routes into activation 1 outgoing recovery without polluting activation 3!
  const lateTs = (clock += 10);
  assert.equal(sB.saveStandaloneDrafts({
    activeId: "draft:st1",
    records: [{ id: "draft:st1", text: "Late edit from stale Act 1 pane", revision: 2, updatedAt: lateTs }],
  }, { markDirty: true, deletedIds: [] }).ok, true);
  const checkStale = createWorkspaceDraftStore({ storage: () => memStale.storage, now: () => (clock += 10) });
  const act3Check = checkStale.adoptContext(makeOrg({
    workspaceId: "ws-a",
    initialWorkspaceId: "ws-a",
    activationGeneration: 3,
    revision: 3,
    sourceNamedWorkspaceId: "ws-a",
    sourceNamedRevisionId: "rev-S1",
    loadedRevisionId: "rev-S1",
  }), { tabs: [] });
  assert.equal(act3Check.restoredDrafts.records[0]?.text, "Act 1 draft", "activation 3 must stay isolated from stale Act 1 edit");
  const autoCheck = checkStale.adoptContext(makeOrg({
    workspaceId: "ws-a",
    initialWorkspaceId: "ws-a",
    activationGeneration: 4,
    revision: 4,
    loadedRevisionId: "rev-auto-s1",
    loadedOriginActivationGeneration: 1,
  }), { tabs: [] });
  assert.equal(autoCheck.restoredDrafts.records[0]?.text, "Late edit from stale Act 1 pane");
});

test("§7b send ownership: immutable composer submission retires only submitted version across peer edits, stale UI, captured activation, promotion, excluded Settled, unpersisted input, and failure", () => {
  let clock = 200_000;
  const mem = memoryStorage();
  const orgA1 = makeOrg({ workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 1, revision: 1 });
  const tab1 = savedTab("t1", "/proj/s1.jsonl", "sess-1");

  // 1. Live peer edit observed via storage merge while send is in flight:
  const sender = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId: "send-1" });
  const peer = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId: "peer-1" });
  sender.adoptContext(orgA1, { tabs: [tab1] });
  sender.setComposerTextForTab(tab1, "original to submit");
  sender.snapshotNamedRevision("rev-A1", {
    tabs: [tab1],
    composerEntries: [["t1", "original to submit"]],
    draftSnapshot: { activeId: null, records: [] },
    sourceNamedWorkspaceId: "ws-a",
  });
  peer.adoptContext(orgA1, { tabs: [tab1] });
  assert.equal(peer.getComposerTextForTab(tab1), "original to submit");

  // Capture immutable submission BEFORE clearing/await, then note programmatic clear.
  const sub1 = sender.captureComposerSubmission(tab1, { text: "original to submit" });
  assert.ok(sub1 && sub1.lineageId && sub1.version === 1);
  assert.equal(Object.isFrozen(sub1), true);
  sender.noteComposerClearedForSend(tab1, sub1);

  // Peer types a newer version while response is held, and sender observes storage event.
  peer.setComposerTextForTab(tab1, "peer edit during send");
  sender.mergeExternalStorageChange();

  // Programmatic empty flush while in flight must NOT delete peer's newer text.
  assert.equal(sender.setComposerTextForTab(tab1, ""), false);

  // Delayed ack retires ONLY submitted version (v1); peer's v2 MUST survive on disk and fresh reload!
  assert.equal(sender.markComposerSent(tab1, { reason: "sent", submission: sub1 }), true);
  const freshAfterPeer = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const rAfterPeer = freshAfterPeer.adoptContext(orgA1, { tabs: [tab1] });
  assert.equal(rAfterPeer.composerByTabId.get("t1"), "peer edit during send");

  // Reloading named rev-A1 must NOT resurrect the retired v1!
  const revCheck = freshAfterPeer.adoptContext(
    makeOrg({ workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 2, revision: 2, loadedRevisionId: "rev-A1" }),
    { tabs: [tab1] },
  );
  assert.equal(revCheck.composerByTabId.has("t1"), false, "retired v1 copy in rev-A1 must not resurrect");

  // 2. Stale same-origin UI (peer edited BEFORE sender even clicked Send) + unpersisted input:
  const memStaleUi = memoryStorage();
  const staleSender = createWorkspaceDraftStore({ storage: () => memStaleUi.storage, now: () => (clock += 10), instanceId: "su-1" });
  const stalePeer = createWorkspaceDraftStore({ storage: () => memStaleUi.storage, now: () => (clock += 10), instanceId: "su-2" });
  staleSender.adoptContext(orgA1, { tabs: [tab1] });
  stalePeer.adoptContext(orgA1, { tabs: [tab1] });
  stalePeer.setComposerTextForTab(tab1, "peer independent text");
  staleSender.mergeExternalStorageChange();
  // Sender never persisted its quick input "quick unpersisted"; capturing must NOT steal peer's lineage.
  const subUnpersisted = staleSender.captureComposerSubmission(tab1, { text: "quick unpersisted" });
  assert.equal(subUnpersisted.lineageId, null);
  staleSender.noteComposerClearedForSend(tab1, subUnpersisted);
  staleSender.markComposerSent(tab1, { reason: "sent", submission: subUnpersisted });
  const checkUnpersisted = createWorkspaceDraftStore({ storage: () => memStaleUi.storage, now: () => (clock += 10) });
  assert.equal(checkUnpersisted.adoptContext(orgA1, { tabs: [tab1] }).composerByTabId.get("t1"), "peer independent text");

  // 3. First-save promotion (transient -> saved) during in-flight send:
  const memPromo = memoryStorage();
  const liveBlankTab = blankTab("t-blank", "tok-first");
  const promotedTab = { ...savedTab("t-blank", "/proj/first.jsonl", "sess-first"), organizationPromotedFromToken: "tok-first" };
  const pSender = createWorkspaceDraftStore({ storage: () => memPromo.storage, now: () => (clock += 10), instanceId: "pr-1" });
  const pPeer = createWorkspaceDraftStore({ storage: () => memPromo.storage, now: () => (clock += 10), instanceId: "pr-2" });
  pSender.adoptContext(orgA1, { tabs: [liveBlankTab] });
  pSender.setComposerTextForTab(liveBlankTab, "first blank prompt");
  pPeer.adoptContext(orgA1, { tabs: [liveBlankTab] });
  const subPromo = pSender.captureComposerSubmission(liveBlankTab, { text: "first blank prompt" });
  pSender.noteComposerClearedForSend(liveBlankTab, subPromo);
  // First save promotes transient -> saved, and peer writes v2 under the promoted saved identity!
  pPeer.promoteTabIdentity(liveBlankTab, promotedTab);
  pPeer.setComposerTextForTab(promotedTab, "peer edit after promotion");
  pSender.mergeExternalStorageChange();
  pSender.promoteTabIdentity(liveBlankTab, promotedTab);
  assert.equal(pSender.markComposerSent(promotedTab, { reason: "sent", submission: subPromo }), true);
  const checkPromo = createWorkspaceDraftStore({ storage: () => memPromo.storage, now: () => (clock += 10) });
  assert.equal(checkPromo.adoptContext(orgA1, { tabs: [promotedTab] }).composerByTabId.get("t-blank"), "peer edit after promotion");

  // Control: first-save promotion with NO peer edit retires the promoted v1 copy cleanly.
  const memPromoCtrl = memoryStorage();
  const pcSender = createWorkspaceDraftStore({ storage: () => memPromoCtrl.storage, now: () => (clock += 10), instanceId: "prc-1" });
  pcSender.adoptContext(orgA1, { tabs: [liveBlankTab] });
  pcSender.setComposerTextForTab(liveBlankTab, "first blank to retire");
  const subPromoCtrl = pcSender.captureComposerSubmission(liveBlankTab, { text: "first blank to retire" });
  pcSender.noteComposerClearedForSend(liveBlankTab, subPromoCtrl);
  pcSender.promoteTabIdentity(liveBlankTab, promotedTab);
  assert.equal(pcSender.markComposerSent(promotedTab, { reason: "sent", submission: subPromoCtrl }), true);
  const checkPromoCtrl = createWorkspaceDraftStore({ storage: () => memPromoCtrl.storage, now: () => (clock += 10) });
  assert.equal(checkPromoCtrl.adoptContext(orgA1, { tabs: [promotedTab] }).composerByTabId.has("t-blank"), false);

  // 4. Excluded Settled composer: peer edit during held send survives; no-peer-edit retires cleanly.
  const memSettled = memoryStorage();
  const sSender = createWorkspaceDraftStore({ storage: () => memSettled.storage, now: () => (clock += 10), instanceId: "st-1" });
  const sPeer = createWorkspaceDraftStore({ storage: () => memSettled.storage, now: () => (clock += 10), instanceId: "st-2" });
  sSender.adoptContext(orgA1, { tabs: [tab1] });
  sSender.setComposerTextForTab(tab1, "settled v1", { isExcludedSettled: true });
  sPeer.adoptContext(orgA1, { tabs: [tab1] });
  const subSettled = sSender.captureComposerSubmission(tab1, { text: "settled v1", isExcludedSettled: true });
  assert.equal(subSettled.target, "settled");
  sSender.noteComposerClearedForSend(tab1, subSettled);
  sPeer.setComposerTextForTab(tab1, "settled v2", { isExcludedSettled: true });
  sSender.mergeExternalStorageChange();
  assert.equal(sSender.markComposerSent(tab1, { reason: "sent", submission: subSettled }), true);
  const checkSettled = createWorkspaceDraftStore({ storage: () => memSettled.storage, now: () => (clock += 10) });
  assert.equal(checkSettled.adoptContext(orgA1, { tabs: [tab1] }).composerByTabId.get("t1"), "settled v2");

  // 5. Captured activation: A1 -> B2 -> A3 while A1 send is in flight retires A1 outgoing copy without touching A3.
  const memAct = memoryStorage();
  const actSender = createWorkspaceDraftStore({ storage: () => memAct.storage, now: () => (clock += 10), instanceId: "act-1" });
  const actPeer = createWorkspaceDraftStore({ storage: () => memAct.storage, now: () => (clock += 10), instanceId: "act-2" });
  actSender.adoptContext(orgA1, { tabs: [tab1] });
  actSender.setComposerTextForTab(tab1, "act1 prompt");
  const subAct1 = actSender.captureComposerSubmission(tab1, { text: "act1 prompt" });
  actSender.noteComposerClearedForSend(tab1, subAct1);
  // Peer switches A1 -> B2 -> A3 (new independent text in A3).
  actPeer.adoptContext(orgA1, { tabs: [tab1] });
  actPeer.adoptContext(makeOrg({ workspaceId: "ws-b", initialWorkspaceId: "ws-a", activationGeneration: 2, revision: 2 }), {
    tabs: [],
    previousTabs: [tab1],
    previousComposerEntries: [["t1", "act1 prompt"]],
    savedAutomaticDraft: true,
    automaticDraft: { slotId: AUTOMATIC_WORKSPACE_SLOT_ID, revisionId: "rev-auto-act1", originWorkspaceId: "ws-a", originActivationGeneration: 1 },
  });
  actPeer.adoptContext(makeOrg({ workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 3, revision: 3 }), { tabs: [tab1] });
  actPeer.setComposerTextForTab(tab1, "act3 independent prompt");
  // Sender's delayed ack for subAct1 arrives after sender also adopted A3:
  actSender.adoptContext(makeOrg({ workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 3, revision: 3 }), { tabs: [tab1] });
  assert.equal(actSender.markComposerSent(tab1, { reason: "sent", submission: subAct1 }), true);
  const checkAct = createWorkspaceDraftStore({ storage: () => memAct.storage, now: () => (clock += 10) });
  assert.equal(
    checkAct.adoptContext(makeOrg({ workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 3, revision: 3 }), { tabs: [tab1] }).composerByTabId.get("t1"),
    "act3 independent prompt",
  );
  // And reloading rev-auto-act1 must NOT resurrect the sent act1 prompt!
  assert.equal(
    checkAct.adoptContext(
      makeOrg({ workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 4, revision: 4, loadedRevisionId: "rev-auto-act1", loadedOriginActivationGeneration: 1 }),
      { tabs: [tab1] },
    ).composerByTabId.has("t1"),
    false,
  );

  // 6. Same-pane identical re-type during held send creates v2 and survives ack of v1; failed send restores ownership.
  const memSame = memoryStorage();
  const sameSender = createWorkspaceDraftStore({ storage: () => memSame.storage, now: () => (clock += 10), instanceId: "same-1" });
  sameSender.adoptContext(orgA1, { tabs: [tab1] });
  sameSender.setComposerTextForTab(tab1, "repeat me");
  const subFail = sameSender.captureComposerSubmission(tab1, { text: "repeat me" });
  sameSender.noteComposerClearedForSend(tab1, subFail);
  sameSender.restoreComposerAfterSendFailure(tab1, subFail, "repeat me");
  // Retry send, and while in flight user types identical "repeat me" again!
  const subRetry = sameSender.captureComposerSubmission(tab1, { text: "repeat me" });
  assert.equal(subRetry.lineageId, subFail.lineageId);
  assert.equal(subRetry.version, 1);
  sameSender.noteComposerClearedForSend(tab1, subRetry);
  assert.equal(sameSender.setComposerTextForTab(tab1, "repeat me"), true, "re-typing identical text during in-flight send must create v2");
  assert.equal(sameSender.markComposerSent(tab1, { reason: "sent", submission: subRetry }), true);
  const checkSame = createWorkspaceDraftStore({ storage: () => memSame.storage, now: () => (clock += 10) });
  assert.equal(checkSame.adoptContext(orgA1, { tabs: [tab1] }).composerByTabId.get("t1"), "repeat me");
});

test("§7b standalone draft send ownership: markDraftDisposed and version-guarded deletes preserve newer peer revision and concurrent equal-revision edits while retiring original", () => {
  let clock = 250_000;
  const mem = memoryStorage();
  const orgA1 = makeOrg({ workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 1, revision: 1 });

  const senderStore = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId: "ds-1" });
  const peerStore = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId: "ds-2" });
  senderStore.adoptContext(orgA1, { tabs: [] });

  const senderDrafts = createDraftConversations({ storage: () => mem.storage, randomId: () => "shared1", now: () => (clock += 10) });
  senderDrafts.bindScopeAdapter({
    writeSnapshot: (snapshot, opts) => senderStore.saveStandaloneDrafts(snapshot, opts),
    onDispose: (id, opts) => senderStore.markDraftDisposed(id, opts),
  }, { activeId: null, records: [] });

  const draftId = senderDrafts.create();
  senderDrafts.edit(draftId, "original standalone");
  senderDrafts.save(draftId);
  senderStore.snapshotNamedRevision("rev-D1", {
    tabs: [],
    composerEntries: [],
    draftSnapshot: senderDrafts.exportSnapshot(),
    sourceNamedWorkspaceId: "ws-a",
  });

  const peerInit = peerStore.adoptContext(orgA1, { tabs: [] });
  const peerDrafts = createDraftConversations({ storage: () => mem.storage, randomId: () => "peer-unused", now: () => (clock += 10) });
  peerDrafts.bindScopeAdapter({
    writeSnapshot: (snapshot, opts) => peerStore.saveStandaloneDrafts(snapshot, opts),
    onDispose: (id, opts) => peerStore.markDraftDisposed(id, opts),
  }, peerInit.restoredDrafts);
  assert.equal(peerDrafts.get(draftId)?.text, "original standalone");

  // Capture immutable submission BEFORE clearing/awaiting POST /api/tabs.
  const sub = senderStore.captureDraftSubmission(senderDrafts.get(draftId));
  assert.ok(sub && sub.draftId === draftId && sub.revision === 1 && sub.contentHash);
  assert.equal(Object.isFrozen(sub), true);

  // Peer revises draft while POST /api/tabs is held, and sender observes storage event.
  peerDrafts.edit(draftId, "peer standalone revision");
  senderStore.mergeExternalStorageChange();

  // Launch succeeds: dispose & remove ONLY captured submission!
  assert.equal(senderStore.markDraftDisposed(draftId, { reason: "sent", submission: sub }), true);
  assert.equal(senderDrafts.remove(draftId, { reason: "sent", submission: sub }), true);

  // Fresh reload MUST restore peer's revision!
  const fresh = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10) });
  const restored = fresh.adoptContext(orgA1, { tabs: [] });
  assert.equal(restored.restoredDrafts.records.find(r => r.id === draftId)?.text, "peer standalone revision");

  // Reloading named rev-D1 must NOT resurrect the retired v1 original!
  const revD1 = fresh.adoptContext(
    makeOrg({ workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 2, revision: 2, loadedRevisionId: "rev-D1" }),
    { tabs: [] },
  );
  assert.equal(revD1.restoredDrafts.records.some(r => r.id === draftId), false, "retired v1 in rev-D1 must not resurrect");

  // Concurrent equal-revision edit (both panes increment 1 -> 2 independently with different text):
  const memEq = memoryStorage();
  let eqClock = 300_000;
  const eqSender = createWorkspaceDraftStore({ storage: () => memEq.storage, now: () => eqClock, instanceId: "eq-1" });
  const eqPeer = createWorkspaceDraftStore({ storage: () => memEq.storage, now: () => eqClock, instanceId: "eq-2" });
  eqSender.adoptContext(orgA1, { tabs: [] });
  eqSender.saveStandaloneDrafts({
    activeId: "draft:eq1",
    records: [{ id: "draft:eq1", text: "base v1", revision: 1, updatedAt: eqClock }],
  });
  eqPeer.adoptContext(orgA1, { tabs: [] });
  // Sender edits locally to rev 2 and submits at same clock tick, while peer independently writes rev 2 with different text.
  const senderRec = { id: "draft:eq1", text: "sender v2", revision: 2, updatedAt: eqClock };
  const eqSub = eqSender.captureDraftSubmission(senderRec);
  eqPeer.saveStandaloneDrafts({
    activeId: "draft:eq1",
    records: [{ id: "draft:eq1", text: "peer concurrent v2", revision: 2, updatedAt: eqClock }],
  });
  eqSender.mergeExternalStorageChange();
  eqSender.markDraftDisposed("draft:eq1", { reason: "sent", submission: eqSub });
  const freshEq = createWorkspaceDraftStore({ storage: () => memEq.storage, now: () => (eqClock += 10) });
  assert.equal(
    freshEq.adoptContext(orgA1, { tabs: [] }).restoredDrafts.records.find(r => r.id === "draft:eq1")?.text,
    "peer concurrent v2",
    "concurrent equal-revision peer edit must survive disposal of sender's different v2",
  );
});

test("§7b composer promotion preserves pending cleared ownership for identical retype without resurrecting sent or clobbering peer edits", () => {
  const runRetypeMode = (mode) => {
    let clock = 310_000;
    const mem = memoryStorage();
    const create = (id) => createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId: id });
    const s = create("sender");
    const first = blankTab("t", "transient-key");
    const saved = { ...savedTab("t", "/proj/s.jsonl", "sid"), organizationPromotedFromToken: "transient-key" };
    const to = mode === "plain" ? first : saved;

    s.adoptContext(makeOrg(), { tabs: [first] });
    assert.equal(s.setComposerTextForTab(first, "repeat me"), true);
    const sub = s.captureComposerSubmission(first, { text: "repeat me" });
    assert.ok(sub && sub.lineageId && sub.version === 1);
    assert.equal(s.noteComposerClearedForSend(first, sub), true);

    if (mode === "peerPromotedFirst") {
      const peer = create("peer");
      peer.adoptContext(makeOrg(), { tabs: [first] });
      assert.equal(peer.promoteTabIdentity(first, saved), true);
      s.mergeExternalStorageChange();
      s.promoteTabIdentity(first, saved);
    } else if (to !== first) {
      assert.equal(s.promoteTabIdentity(first, to), true);
      if (mode === "duplicatePromoteEmpty" || mode === "duplicatePromoteRetype") {
        assert.equal(s.promoteTabIdentity(first, to), false);
        s.adoptContext(makeOrg(), { tabs: [to] });
      }
    }

    const isEmpty = mode === "emptyControl" || mode === "duplicatePromoteEmpty";
    const text = isEmpty ? "" : "repeat me";
    const wrote = (mode === "captureOnly" || isEmpty) ? null : s.setComposerTextForTab(to, text);
    if (mode === "emptyControl") {
      // Programmatic empty flush before ack must not wipe pending v1 failure-recovery copy.
      assert.equal(s.setComposerTextForTab(to, ""), false);
    }

    s.adoptContext(makeOrg({ workspaceId: "b", activationGeneration: 2, revision: 2 }), {
      tabs: [],
      previousTabs: [to],
      previousComposerEntries: [["t", text]],
      savedAutomaticDraft: true,
      automaticDraft: {
        slotId: AUTOMATIC_WORKSPACE_SLOT_ID,
        revisionId: "auto",
        originWorkspaceId: "ws-init",
        originActivationGeneration: 1,
      },
    });
    assert.equal(s.markComposerSent(null, { reason: "sent", submission: sub }), true);

    const reloaded = create("reload").adoptContext(
      makeOrg({
        activationGeneration: 3,
        revision: 3,
        loadedRevisionId: "auto",
        loadedOriginActivationGeneration: 1,
      }),
      { tabs: [to] },
    ).composerByTabId.get("t") || "";
    return { wrote, reloaded };
  };

  assert.deepEqual(runRetypeMode("plain"), { wrote: true, reloaded: "repeat me" });
  assert.deepEqual(runRetypeMode("promote"), { wrote: true, reloaded: "repeat me" });
  assert.deepEqual(runRetypeMode("captureOnly"), { wrote: null, reloaded: "repeat me" });
  assert.deepEqual(runRetypeMode("peerPromotedFirst"), { wrote: true, reloaded: "repeat me" });
  assert.deepEqual(runRetypeMode("duplicatePromoteRetype"), { wrote: true, reloaded: "repeat me" });
  assert.deepEqual(runRetypeMode("emptyControl"), { wrote: null, reloaded: "" });
  assert.deepEqual(runRetypeMode("duplicatePromoteEmpty"), { wrote: null, reloaded: "" });

  // Stale peer unchanged capture across promotion after sender disposed v1 must NOT resurrect.
  {
    let clock = 320_000;
    const mem = memoryStorage();
    const create = (id) => createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId: id });
    const sender = create("sp-sender");
    const stalePeer = create("sp-peer");
    const first = blankTab("t", "tok-stale");
    const saved = { ...savedTab("t", "/proj/stale.jsonl", "sid-stale"), organizationPromotedFromToken: "tok-stale" };

    sender.adoptContext(makeOrg(), { tabs: [first] });
    sender.setComposerTextForTab(first, "sent once");
    stalePeer.adoptContext(makeOrg(), { tabs: [first] });

    const sub = sender.captureComposerSubmission(first, { text: "sent once" });
    sender.noteComposerClearedForSend(first, sub);
    sender.promoteTabIdentity(first, saved);
    sender.markComposerSent(saved, { reason: "sent", submission: sub });

    stalePeer.mergeExternalStorageChange();
    stalePeer.promoteTabIdentity(first, saved);
    assert.equal(stalePeer.setComposerTextForTab(saved, "sent once"), false, "stale peer unchanged write must stay suppressed");
    stalePeer.captureWorkingCopy({ tabs: [saved], composerEntries: [["t", "sent once"]] });
    const reloaded = create("sp-reload").adoptContext(makeOrg(), { tabs: [saved] }).composerByTabId.get("t") || "";
    assert.equal(reloaded, "", "stale peer unchanged capture after promotion must not resurrect sent draft");
  }

  // Newer peer edit written before sender promotes must NOT be lost when sender stays empty.
  {
    let clock = 330_000;
    const mem = memoryStorage();
    const create = (id) => createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId: id });
    const sender = create("np-sender");
    const peer = create("np-peer");
    const first = blankTab("t", "tok-peer");
    const saved = { ...savedTab("t", "/proj/peer.jsonl", "sid-peer"), organizationPromotedFromToken: "tok-peer" };

    sender.adoptContext(makeOrg(), { tabs: [first] });
    sender.setComposerTextForTab(first, "repeat me");
    peer.adoptContext(makeOrg(), { tabs: [first] });

    const sub = sender.captureComposerSubmission(first, { text: "repeat me" });
    sender.noteComposerClearedForSend(first, sub);
    assert.equal(peer.setComposerTextForTab(first, "peer newer edit"), true);

    sender.mergeExternalStorageChange();
    assert.equal(sender.promoteTabIdentity(first, saved), true);
    assert.equal(sender.setComposerTextForTab(saved, ""), false, "sender empty flush must not delete peer newer edit");
    sender.adoptContext(makeOrg({ workspaceId: "b", activationGeneration: 2, revision: 2 }), {
      tabs: [],
      previousTabs: [saved],
      previousComposerEntries: [["t", ""]],
      savedAutomaticDraft: true,
      automaticDraft: {
        slotId: AUTOMATIC_WORKSPACE_SLOT_ID,
        revisionId: "auto-peer",
        originWorkspaceId: "ws-init",
        originActivationGeneration: 1,
      },
    });
    assert.equal(sender.markComposerSent(null, { reason: "sent", submission: sub }), true);

    const reloaded = create("np-reload").adoptContext(
      makeOrg({
        activationGeneration: 3,
        revision: 3,
        loadedRevisionId: "auto-peer",
        loadedOriginActivationGeneration: 1,
      }),
      { tabs: [saved] },
    ).composerByTabId.get("t") || "";
    assert.equal(reloaded, "peer newer edit");
  }
});

test("§7b failed A1 write retry synchronizes originating automatic revision across B2 and named A3 without clobbering named, newer peer edits, or stale no-ops", () => {
  const kinds = ["edit", "add", "composer", "delete", "discard", "clearComposer"];

  for (const variant of ["beforeReturn", "afterNamedA3", "staleMergedA3"]) {
    for (const kind of kinds) {
      let clock = 500_000;
      const mem = memoryStorage();
      const create = (instanceId) =>
        createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId });
      const online = create("online");
      const offline = create("offline");
      const tab = savedTab("t1", "/proj/s1.jsonl", "sess-1");
      const tabs = [tab];
      const org = (ws, act, rev) => makeOrg({
        workspaceId: ws,
        initialWorkspaceId: "ws-a",
        activationGeneration: act,
        revision: act + 1,
        sourceNamedWorkspaceId: rev ? "ws-a" : null,
        sourceNamedRevisionId: rev,
        loadedRevisionId: rev,
      });
      const org1 = org("ws-a", 1, "named");
      const org2 = org("ws-b", 2, null);
      const org3 = org("ws-a", 3, "named");
      const initial = { activeId: "draft:a1", records: [{ id: "draft:a1", revision: 1, updatedAt: clock, text: "named base" }] };

      online.adoptContext(makeOrg({ workspaceId: "ws-a", initialWorkspaceId: "ws-a" }), { tabs });
      online.saveStandaloneDrafts(initial);
      online.setComposerTextForTab(tab, "base composer");
      online.snapshotNamedRevision("named", {
        tabs,
        composerEntries: [["t1", "base composer"]],
        draftSnapshot: initial,
        sourceNamedWorkspaceId: "ws-a",
      });
      online.adoptContext(org1, { tabs });
      offline.adoptContext(org1, { tabs });

      const performOfflineAction = () => {
        const draft = { id: kind === "add" ? "draft:new" : "draft:a1", revision: 2, updatedAt: (clock += 10), text: "retry edit" };
        if (kind === "composer" || kind === "clearComposer") {
          return offline.setComposerTextForTab(tab, kind === "composer" ? "retry composer" : "");
        }
        if (kind === "discard") {
          return offline.markDraftDisposed("draft:a1", { reason: "discarded", revision: 1 });
        }
        if (kind === "delete") {
          return offline.saveStandaloneDrafts({ activeId: null, records: [] }, { deletedIds: ["draft:a1"] }).ok;
        }
        return offline.saveStandaloneDrafts({ activeId: draft.id, records: kind === "add" ? [...initial.records, draft] : [draft] }).ok;
      };

      if (variant === "staleMergedA3") {
        // Peer switches A1 -> B2 -> A3 BEFORE offline pane even makes its late edit/clear.
        online.adoptContext(org2, {
          tabs: [],
          previousTabs: tabs,
          previousComposerEntries: [["t1", "base composer"]],
          previousDraftSnapshot: initial,
          savedAutomaticDraft: true,
          automaticDraft: {
            slotId: AUTOMATIC_WORKSPACE_SLOT_ID,
            revisionId: "auto",
            originWorkspaceId: "ws-a",
            originActivationGeneration: 1,
          },
        });
        online.setComposerTextForTab(savedTab("t-b", "/proj/b.jsonl", "sess-b"), "B2 separate composer");
        online.adoptContext(org3, { tabs });
        online.setComposerTextForTab(tab, "A3 separate composer");
        online.saveStandaloneDrafts({ activeId: "draft:a1", records: [{ id: "draft:a1", revision: 2, updatedAt: (clock += 10), text: "A3 separate draft" }] });
        assert.ok(offline.mergeExternalStorageChange());
        mem.blockWrite(true);
        assert.equal(performOfflineAction(), false);
        mem.blockWrite(false);
        assert.equal(offline.persist(), true);
      } else {
        mem.blockWrite(true);
        assert.equal(performOfflineAction(), false);
        mem.blockWrite(false);

        online.adoptContext(org2, {
          tabs: [],
          previousTabs: tabs,
          previousComposerEntries: [["t1", "base composer"]],
          previousDraftSnapshot: initial,
          savedAutomaticDraft: true,
          automaticDraft: {
            slotId: AUTOMATIC_WORKSPACE_SLOT_ID,
            revisionId: "auto",
            originWorkspaceId: "ws-a",
            originActivationGeneration: 1,
          },
        });
        online.setComposerTextForTab(savedTab("t-b", "/proj/b.jsonl", "sess-b"), "B2 separate composer");
        if (variant === "afterNamedA3") {
          online.adoptContext(org3, { tabs });
          online.setComposerTextForTab(tab, "A3 separate composer");
          online.saveStandaloneDrafts({ activeId: "draft:a1", records: [{ id: "draft:a1", revision: 2, updatedAt: (clock += 10), text: "A3 separate draft" }] });
        }
        assert.equal(offline.persist(), true);
      }

      // 1. Current workspace (B2 or A3) stays completely isolated from retried A1 deltas.
      if (variant === "beforeReturn") {
        const b2Check = create("b2-check").adoptContext(org2, { tabs: [savedTab("t-b", "/proj/b.jsonl", "sess-b")] });
        assert.equal(b2Check.composerByTabId.get("t-b"), "B2 separate composer", `${variant}/${kind}: B2 preserved`);
      } else {
        const a3Check = create("a3-check").adoptContext(org3, { tabs });
        assert.equal(a3Check.composerByTabId.get("t1"), "A3 separate composer", `${variant}/${kind}: A3 composer preserved`);
        assert.equal(a3Check.restoredDrafts.records[0]?.text, "A3 separate draft", `${variant}/${kind}: A3 draft preserved`);
      }

      // 2. Named revision remains intact (only global discard tombstone retires draft:a1 rev 1).
      const namedReload = create("named-reload").adoptContext(
        makeOrg({
          workspaceId: "ws-a",
          initialWorkspaceId: "ws-a",
          activationGeneration: 4,
          revision: 6,
          sourceNamedWorkspaceId: "ws-a",
          sourceNamedRevisionId: "named",
          loadedRevisionId: "named",
        }),
        { tabs },
      );
      assert.equal(namedReload.composerByTabId.get("t1"), "base composer", `${variant}/${kind}: named composer untouched`);
      if (kind === "discard") {
        assert.deepEqual(namedReload.restoredDrafts.records, [], `${variant}/${kind}: global discard retires rev 1`);
      } else {
        assert.deepEqual(namedReload.restoredDrafts.records.map(r => r.text), ["named base"], `${variant}/${kind}: named draft untouched`);
      }

      // 3. Fresh automatic A1 reload reflects every retried delta including edits before capturedAt and explicit clears.
      const autoReload = create("auto-reload").adoptContext(
        makeOrg({
          workspaceId: "ws-a",
          initialWorkspaceId: "ws-a",
          activationGeneration: 5,
          revision: 7,
          loadedRevisionId: "auto",
          loadedOriginActivationGeneration: 1,
        }),
        { tabs },
      );
      const autoTexts = autoReload.restoredDrafts.records.map(r => r.text);
      const autoComposer = autoReload.composerByTabId.get("t1") || "";
      if (kind === "edit") {
        assert.deepEqual(autoTexts, ["retry edit"], `${variant}/${kind}`);
        assert.equal(autoComposer, "base composer", `${variant}/${kind}`);
      } else if (kind === "add") {
        assert.deepEqual([...autoTexts].sort(), ["named base", "retry edit"], `${variant}/${kind}`);
        assert.equal(autoComposer, "base composer", `${variant}/${kind}`);
      } else if (kind === "composer") {
        assert.deepEqual(autoTexts, ["named base"], `${variant}/${kind}`);
        assert.equal(autoComposer, "retry composer", `${variant}/${kind}`);
      } else if (kind === "delete" || kind === "discard") {
        assert.deepEqual(autoTexts, [], `${variant}/${kind}`);
        assert.equal(autoComposer, "base composer", `${variant}/${kind}`);
      } else if (kind === "clearComposer") {
        assert.deepEqual(autoTexts, ["named base"], `${variant}/${kind}`);
        assert.equal(autoComposer, "", `${variant}/${kind}`);
      }
    }
  }

  // 4. Newer peer edits, disposed versions, cross-boot/catalog/workspace isolation, and stale no-op controls.
  {
    let clock = 600_000;
    const mem = memoryStorage();
    const create = (instanceId) =>
      createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId });
    const online = create("guard-online");
    const offline = create("guard-offline");
    const noopPane = create("guard-noop");
    const tab = savedTab("t1", "/proj/g1.jsonl", "sess-g1");
    const tabs = [tab];
    const org1 = makeOrg({ workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 1, revision: 1 });
    const org2 = makeOrg({ workspaceId: "ws-b", initialWorkspaceId: "ws-a", activationGeneration: 2, revision: 2 });
    const baseDraft = { id: "draft:g1", revision: 1, updatedAt: clock, text: "base g1" };
    const baseSnap = { activeId: "draft:g1", records: [baseDraft] };

    online.adoptContext(org1, { tabs });
    online.saveStandaloneDrafts(baseSnap);
    online.setComposerTextForTab(tab, "base g1 composer");
    offline.adoptContext(org1, { tabs });
    noopPane.adoptContext(org1, { tabs });

    // Offline pane fails an older edit AND an older composer clear at earlier clock ticks.
    mem.blockWrite(true);
    const olderDraft = { id: "draft:g1", revision: 2, updatedAt: (clock += 10), text: "offline older draft" };
    assert.equal(offline.saveStandaloneDrafts({ activeId: "draft:g1", records: [olderDraft] }).ok, false);
    assert.equal(offline.setComposerTextForTab(tab, ""), false);
    mem.blockWrite(false);

    // Online peer writes NEWER edits to both draft:g1 and composer, then captures automatic A1 on switch to B2.
    const newerDraft = { id: "draft:g1", revision: 3, updatedAt: (clock += 20), text: "peer newer draft" };
    assert.equal(online.saveStandaloneDrafts({ activeId: "draft:g1", records: [newerDraft] }).ok, true);
    assert.equal(online.setComposerTextForTab(tab, "peer newer composer"), true);
    online.adoptContext(org2, {
      tabs: [],
      previousTabs: tabs,
      previousComposerEntries: [["t1", "peer newer composer"]],
      previousDraftSnapshot: { activeId: "draft:g1", records: [newerDraft] },
      savedAutomaticDraft: true,
      automaticDraft: {
        slotId: AUTOMATIC_WORKSPACE_SLOT_ID,
        revisionId: "auto-guard",
        originWorkspaceId: "ws-a",
        originActivationGeneration: 1,
      },
    });

    // Offline older retry persists, and stale noopPane flushes unchanged old snapshot/composer.
    assert.equal(offline.persist(), true);
    assert.equal(noopPane.saveStandaloneDrafts(baseSnap, { markDirty: false, deletedIds: [] }).ok, true);
    noopPane.captureWorkingCopy({ tabs, composerEntries: [["t1", "base g1 composer"]], draftSnapshot: baseSnap, markDirty: false });

    // Different boot (boot-2) with same workspaceId + activationGeneration 1 must NOT alter boot-1 automatic revision.
    const otherBoot = create("other-boot");
    otherBoot.adoptContext(makeOrg({ boot: "boot-2", workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 1, revision: 1 }), { tabs });
    otherBoot.setComposerTextForTab(tab, "boot-2 unrelated composer");
    otherBoot.saveStandaloneDrafts({ activeId: "draft:g1", records: [{ id: "draft:g1", revision: 9, updatedAt: (clock += 50), text: "boot-2 unrelated draft" }] });

    const autoCheck = create("guard-reload").adoptContext(
      makeOrg({
        boot: "boot-1",
        workspaceId: "ws-a",
        initialWorkspaceId: "ws-a",
        activationGeneration: 3,
        revision: 4,
        loadedRevisionId: "auto-guard",
        loadedOriginActivationGeneration: 1,
      }),
      { tabs },
    );
    assert.deepEqual(autoCheck.restoredDrafts.records.map(r => r.text), ["peer newer draft"], "newer peer draft must survive older retry, stale no-op, and other boot");
    assert.equal(autoCheck.composerByTabId.get("t1"), "peer newer composer", "newer peer composer must survive older clear retry, stale no-op, and other boot");
  }

  // 5. Failed edit on A1 followed by merge seeing A3 and then explicit delete/clear before persist() must NOT resurrect the earlier failed edit.
  {
    let clock = 700_000;
    const mem = memoryStorage();
    const create = (instanceId) =>
      createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId });
    const online = create("seq-online");
    const offline = create("seq-offline");
    const tab = savedTab("t1", "/proj/seq.jsonl", "sess-seq");
    const tabs = [tab];
    const org1 = makeOrg({ workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 1, revision: 1 });
    const org2 = makeOrg({ workspaceId: "ws-b", initialWorkspaceId: "ws-a", activationGeneration: 2, revision: 2 });
    const org3 = makeOrg({ workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 3, revision: 3 });
    const baseSnap = { activeId: "draft:seq1", records: [{ id: "draft:seq1", revision: 1, updatedAt: clock, text: "seq base" }] };

    online.adoptContext(org1, { tabs });
    online.saveStandaloneDrafts(baseSnap);
    online.setComposerTextForTab(tab, "seq base composer");
    offline.adoptContext(org1, { tabs });

    // Offline fails an edit on A1.
    mem.blockWrite(true);
    assert.equal(offline.saveStandaloneDrafts({
      activeId: "draft:seq1",
      records: [{ id: "draft:seq1", revision: 2, updatedAt: (clock += 10), text: "seq temp edit" }],
    }).ok, false);
    assert.equal(offline.setComposerTextForTab(tab, "seq temp composer"), false);
    mem.blockWrite(false);

    // Online leaves A1 -> B2 (automatic) -> A3.
    online.adoptContext(org2, {
      tabs: [],
      previousTabs: tabs,
      previousComposerEntries: [["t1", "seq base composer"]],
      previousDraftSnapshot: baseSnap,
      savedAutomaticDraft: true,
      automaticDraft: {
        slotId: AUTOMATIC_WORKSPACE_SLOT_ID,
        revisionId: "auto-seq",
        originWorkspaceId: "ws-a",
        originActivationGeneration: 1,
      },
    });
    online.adoptContext(org3, { tabs });

    // Offline observes A3 via storage merge, then explicitly deletes the draft and clears the composer before persisting.
    assert.ok(offline.mergeExternalStorageChange());
    assert.equal(offline.saveStandaloneDrafts({ activeId: null, records: [] }, { deletedIds: ["draft:seq1"] }).ok, true);
    assert.equal(offline.setComposerTextForTab(tab, ""), true);

    const reloaded = create("seq-reload").adoptContext(
      makeOrg({
        workspaceId: "ws-a",
        initialWorkspaceId: "ws-a",
        activationGeneration: 4,
        revision: 4,
        loadedRevisionId: "auto-seq",
        loadedOriginActivationGeneration: 1,
      }),
      { tabs },
    );
    assert.deepEqual(reloaded.restoredDrafts.records, [], "later explicit delete on stale A1 must supersede earlier failed edit");
    assert.equal(reloaded.composerByTabId.get("t1") || "", "", "later explicit clear on stale A1 must supersede earlier failed edit");
  }
});

test("same-context refresh and background close revision adoption do not promote an unsaved blank standalone draft into a saved row", async () => {
  let clock = 800_000;
  const mem = memoryStorage();
  const tabA = blankTab("t-a", "tok-a");
  let serverTabs = [tabA];
  let serverOrg = makeOrg({ workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 1, revision: 1 });

  const ui = createAppUiHarness({
    mem,
    now: () => (clock += 10),
    apiHandler: async (url) => {
      if (url === "/api/tabs") return { ok: true, data: { tabs: serverTabs, organization: serverOrg, complete: true, startupReady: true } };
      throw new Error(`Unexpected api call: ${url}`);
    },
  });

  await ui.refreshTabs();
  assert.equal(ui.activeTabId, "t-a");

  // User starts a fresh unsaved blank standalone draft and types text without navigating away.
  ui.setActiveTabId(null);
  const blankId = ui.draftConversations.ensureBlank();
  ui.restoreActiveDraft();
  const unsavedText = "Fresh unsaved client text\nkeep every character λ";
  ui.elements.promptInput.value = unsavedText;
  ui.draftConversations.edit(blankId, unsavedText);
  assert.equal(ui.draftConversations.get(blankId).saved, false);
  assert.deepEqual(ui.draftConversations.list(), []);

  // Routine same-context refreshTabs (as in refreshTabsForClose) must NOT promote the blank to saved.
  await ui.refreshTabs();
  assert.equal(ui.activeTabId, null);
  assert.equal(ui.draftConversations.activeId, blankId);
  assert.equal(ui.draftConversations.get(blankId).saved, false);
  assert.equal(ui.draftConversations.get(blankId).text, unsavedText);
  assert.equal(ui.elements.promptInput.value, unsavedText);
  assert.deepEqual(ui.draftConversations.list(), [], "same-context refresh must not create a phantom saved draft row");

  // Background close bumps organization revision and removes t-a without switching workspaces.
  serverTabs = [];
  serverOrg = { ...serverOrg, revision: 2 };
  const closeOutcome = ui.adoptWorkspaceOrganizationContext(serverOrg, {
    source: "close",
    tabsSnapshot: serverTabs,
    previousTabs: [tabA],
    allowBootChange: false,
  });
  assert.equal(closeOutcome.accepted, true);
  assert.equal(closeOutcome.transition, "revision");
  assert.equal(ui.activeTabId, null);
  assert.equal(ui.draftConversations.activeId, blankId);
  assert.equal(ui.draftConversations.get(blankId).saved, false);
  assert.equal(ui.draftConversations.get(blankId).text, unsavedText);
  assert.equal(ui.elements.promptInput.value, unsavedText);
  assert.deepEqual(ui.draftConversations.list(), [], "background close revision adoption must not create a phantom saved draft row");

  // Explicit unload capture (used before page.reload()) and workspace switches MUST still save the text.
  assert.equal(ui.captureOutgoingWorkspaceDrafts("unload"), true);
  assert.equal(ui.draftConversations.get(blankId).saved, true);
  assert.deepEqual(ui.draftConversations.list().map(item => item.text), [unsavedText]);

  const reloaded = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId: "reload-after-close" });
  const restored = reloaded.adoptContext(serverOrg, { tabs: [] });
  assert.equal(restored.restoredDrafts.activeId, blankId);
  assert.deepEqual(restored.restoredDrafts.records.map(item => item.text), [unsavedText]);

  // Named-revision save in the same activation still captures a fresh unsaved blank.
  const blankId2 = ui.draftConversations.create();
  ui.restoreActiveDraft();
  const namedText = "Named save unsaved blank";
  ui.elements.promptInput.value = namedText;
  ui.draftConversations.edit(blankId2, namedText);
  assert.equal(ui.draftConversations.get(blankId2).saved, false);
  const namedOrg = { ...serverOrg, revision: 3, sourceNamedWorkspaceId: "ws-named", sourceNamedRevisionId: "rev-named-1" };
  const namedOutcome = ui.adoptWorkspaceOrganizationContext(namedOrg, {
    source: "workspace_save",
    tabsSnapshot: [],
    previousTabs: [],
    savedRevisionId: "rev-named-1",
    allowBootChange: false,
  });
  assert.equal(namedOutcome.accepted, true);
  assert.equal(ui.draftConversations.get(blankId2).saved, true);
});

test("ownsDisplayedComposerSubmission checks version ownership without side effects and guards requireMatchingText fallback", () => {
  let clock = 500_000;
  const mem = memoryStorage();
  const orgA1 = makeOrg({ workspaceId: "ws-a", initialWorkspaceId: "ws-a", activationGeneration: 1, revision: 1 });
  const tab1 = savedTab("t1", "/work/s1.jsonl", "sess-1");

  const sender = createWorkspaceDraftStore({ storage: () => mem.storage, now: () => (clock += 10), instanceId: "own-1" });
  sender.adoptContext(orgA1, { tabs: [tab1] });
  sender.setComposerTextForTab(tab1, "/new");

  const sub1 = sender.captureComposerSubmission(tab1, { text: "/new" });
  assert.equal(sub1.version, 1);
  sender.noteComposerClearedForSend(tab1, sub1);
  sender.restoreComposerAfterSendFailure(tab1, sub1, "/new");

  // Unchanged displayed v1 matches sub1 without side effects.
  assert.equal(sender.ownsDisplayedComposerSubmission(tab1, sub1), true);

  // Editing to intermediate text (v2) then retyping /new (v3) breaks ownership for sub1.
  sender.setComposerTextForTab(tab1, "different intermediate");
  assert.equal(sender.ownsDisplayedComposerSubmission(tab1, sub1), false);
  sender.setComposerTextForTab(tab1, "/new");
  assert.equal(sender.ownsDisplayedComposerSubmission(tab1, sub1), false);

  // Confirm read-only check did not leak pending submission tracking on v3:
  // re-writing identical "/new" must stay at v3, not bump to v4.
  sender.setComposerTextForTab(tab1, "/new");
  const parsedDoc = JSON.parse(mem.storage.getItem(WORKSPACE_DRAFT_STORAGE_KEY));
  const v3Entry = Object.values(parsedDoc.catalogs["cat-1"].composerVersions).find((entry) => entry.text === "/new");
  assert.equal(v3Entry?.version, 3, "read-only ownership checks must not mark v3 pending or bump version");

  // requireMatchingText fallback refuses to steal a mismatched displayed version or unseen peer entry.
  const noMatchSub = sender.captureComposerSubmission(tab1, { text: "unrelated prompt", requireMatchingText: true });
  assert.equal(noMatchSub.lineageId, null);
  assert.equal(noMatchSub.version, 0);
  // No-lineage submission must NOT claim ownership when tab1 holds a tracked composer version.
  assert.equal(sender.ownsDisplayedComposerSubmission(tab1, noMatchSub), false);

  // Positive control: unresolved tab with no tracked version allows no-lineage fallback cleanup.
  const unresolvedTab = { id: "t-unresolved" };
  assert.equal(sender.ownsDisplayedComposerSubmission(unresolvedTab, null), true);

  // Scope mismatch rejects ownership even if lineage/version match.
  assert.equal(
    sender.ownsDisplayedComposerSubmission(tab1, { ...sub1, version: 3, activationGeneration: 2 }),
    false,
  );

  // Peer version preservation: a second pane that has not displayed a peer's newer stored entry
  // must not steal it via requireMatchingText or clear it via no-lineage fallback.
  const peerMem = memoryStorage();
  const peerA = createWorkspaceDraftStore({ storage: () => peerMem.storage, now: () => (clock += 10), instanceId: "own-peer-a" });
  const peerB = createWorkspaceDraftStore({ storage: () => peerMem.storage, now: () => (clock += 10), instanceId: "own-peer-b" });
  peerA.adoptContext(orgA1, { tabs: [tab1] });
  peerB.adoptContext(orgA1, { tabs: [tab1] });
  peerA.setComposerTextForTab(tab1, "/new");
  peerB.mergeExternalStorageChange();
  const peerFallback = peerB.captureComposerSubmission(tab1, { text: "/new", requireMatchingText: true });
  assert.equal(peerFallback.lineageId, null, "requireMatchingText must not capture undisplayed peer storage entry");
  assert.equal(peerB.ownsDisplayedComposerSubmission(tab1, peerFallback), false, "no-lineage fallback must not clear undisposed peer version");
});
