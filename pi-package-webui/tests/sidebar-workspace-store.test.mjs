import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createSidebarOrganizationStore } from "../lib/server/sidebar-organization-store.mjs";
import { WEBUI_WORKSPACE_LIMIT, WEBUI_WORKSPACE_TAB_LIMIT, readWebuiWorkspaces, saveWebuiWorkspace } from "../lib/webui-workspaces.mjs";

async function makeWorkspaceFixture(prefix = "pi-sidebar-ws-") {
  const root = await mkdtemp(path.join(tmpdir(), prefix));
  const agentDir = path.join(root, "profile");
  const sessionRoot = path.join(root, "sessions");
  const projectDir = path.join(root, "project");
  const workspacesFile = path.join(root, "config", "workspaces.json");
  await mkdir(sessionRoot, { recursive: true });
  await mkdir(projectDir, { recursive: true });
  return { root, agentDir, sessionRoot, projectDir, workspacesFile };
}

function saved(sessionRoot, file, sessionId) {
  return { kind: "saved", path: path.join(sessionRoot, file), sessionId };
}

function openMember(id, cwd, sessionRoot, file, sessionId, extra = {}) {
  return {
    id,
    title: `Tab ${id}`,
    titleSource: "explicit",
    cwd,
    conversationStarted: true,
    ...(file ? { sessionFile: path.join(sessionRoot, file) } : {}),
    ...(sessionId ? { sessionId } : {}),
    ...extra,
  };
}

test("workspace boundaries, snapshot eligibility (4 cases + hidden), immutable named save vs dirty working copy vs automatic draft across restart", async () => {
  const { root, agentDir, sessionRoot, projectDir, workspacesFile } = await makeWorkspaceFixture();
  try {
    const store = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-1" });
    await store.open();
    const initial = store.getStatus();

    const sTopOnlyInA = saved(sessionRoot, "top-a.jsonl", "sid-top-a");
    const sPinOverSettledInA = saved(sessionRoot, "pin-settled-a.jsonl", "sid-pin-settled-a");
    const sBothAB = saved(sessionRoot, "both-ab.jsonl", "sid-both-ab");
    const sUnassigned = saved(sessionRoot, "unassigned.jsonl", "sid-unassigned");
    const sSettledOpen = saved(sessionRoot, "settled-open.jsonl", "sid-settled-open");
    const sHidden = saved(sessionRoot, "hidden.jsonl", "sid-hidden");

    // Set up Workspace A:
    // - sTopOnlyInA: saved-only Unsettled (NOT in openMembers)
    // - sPinOverSettledInA: Settled + pinned
    // - sBothAB: open Unsettled + pinned
    // - sSettledOpen: open unpinned Settled (MUST be excluded from snapshot!)
    // - sHidden: saved Unsettled but hidden path
    await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: initial.workspaceId,
      activationGeneration: initial.activationGeneration,
      actions: [
        { action: "unsettle", target: sTopOnlyInA, expectedRevision: 0 },
        { action: "settle", target: sPinOverSettledInA, expectedRevision: 0 },
        { action: "unsettle", target: sBothAB, expectedRevision: 0 },
        { action: "settle", target: sSettledOpen, expectedRevision: 0 },
        { action: "unsettle", target: sHidden, expectedRevision: 0 },
      ],
    });
    await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: initial.workspaceId,
      activationGeneration: initial.activationGeneration,
      actions: [
        { action: "pin", target: sPinOverSettledInA, expectedRevision: 1 },
        { action: "pin", target: sBothAB, expectedRevision: 1 },
      ],
    });

    // Save Named A: sSettledOpen is open & unpinned Settled -> MUST NOT be captured!
    const savedA = await store.saveNamedWorkspace({
      name: "Workspace A",
      openMembers: [
        openMember("tab-both", projectDir, sessionRoot, "both-ab.jsonl", "sid-both-ab"),
        openMember("tab-settled-open", projectDir, sessionRoot, "settled-open.jsonl", "sid-settled-open"),
      ],
      groups: [{ title: "Main", tabIds: ["tab-both", "tab-settled-open"] }],
      activeTabId: "tab-both",
    });
    assert.equal(savedA.ok, true);
    assert.equal(savedA.workspace.tabCount, 1, "unpinned Settled terminal must be excluded from snapshot");
    assert.equal(savedA.workspace.v1Compatible, true);
    assert.equal(savedA.activeWorkspaceId, initial.workspaceId, "explicit save must preserve outgoing workspace identity");

    // Edit working copy AFTER Save A: add an extra Unsettled thread sExtraInDraft.
    const sExtraInDraft = saved(sessionRoot, "extra-draft.jsonl", "sid-extra");
    await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: initial.workspaceId,
      activationGeneration: initial.activationGeneration,
      actions: [{ action: "unsettle", target: sExtraInDraft, expectedRevision: 0 }],
    });

    // Switch A (dirty working copy) -> new Workspace B: dirty A goes to automaticDraft while Named A stays immutable!
    const stageToB = await store.stageWorkspaceSwitch({
      targetKind: "new_workspace",
      outgoingContext: {
        name: "Dirty A draft",
        openMembers: [openMember("tab-both", projectDir, sessionRoot, "both-ab.jsonl", "sid-both-ab")],
      },
    });
    assert.equal(stageToB.willSaveAutomaticDraft, true);
    const commitToB = await store.commitWorkspaceSwitch(stageToB.switchId);
    assert.equal(commitToB.activationGeneration, initial.activationGeneration + 1);

    // Stale edit from A's first activation must be rejected!
    await assert.rejects(
      store.applyActions({
        boot: "boot-1",
        catalogId: store.catalogId,
        workspaceId: initial.workspaceId,
        activationGeneration: initial.activationGeneration,
        actions: [{ action: "pin", target: sTopOnlyInA, expectedRevision: 1 }],
      }),
      (error) => error?.code === "STALE_WORKSPACE",
    );

    // In B, deliberately give sBothAB an explicit Settled choice (independent of A!).
    await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: commitToB.workspaceId,
      activationGeneration: commitToB.activationGeneration,
      actions: [{ action: "settle", target: sBothAB, expectedRevision: 0 }],
    });

    // Check all 4 sidebar eligibility cases + hidden path in B:
    const hiddenPathKeys = [sHidden.path];
    assert.deepEqual(
      store.isSavedConversationEligibleForSidebar(sTopOnlyInA, { hiddenPathKeys }),
      { eligible: false, reason: "inactive_workspace_top", activeRecord: null },
      "Unsettled only in inactive A must be excluded in B",
    );
    assert.deepEqual(
      store.isSavedConversationEligibleForSidebar(sPinOverSettledInA, { hiddenPathKeys }),
      { eligible: true, reason: "unassigned", activeRecord: null },
      "pin over underlying Settled in A must NOT remove shared Settled row from B",
    );
    assert.equal(
      store.isSavedConversationEligibleForSidebar(sBothAB, { hiddenPathKeys }).reason,
      "active_choice",
      "explicit choice in active B must take precedence",
    );
    assert.deepEqual(
      store.isSavedConversationEligibleForSidebar(sUnassigned, { hiddenPathKeys }),
      { eligible: true, reason: "unassigned", activeRecord: null },
      "genuinely unassigned saved session must remain eligible",
    );
    assert.deepEqual(
      store.isSavedConversationEligibleForSidebar(sHidden, { hiddenPathKeys }),
      { eligible: false, reason: "hidden", activeRecord: null },
    );

    const snapB = store.getSnapshot({ hiddenPathKeys });
    assert.ok(snapB.excludedSavedIdentities.some((item) => item.sessionId === "sid-top-a"));
    assert.equal(snapB.excludedSavedIdentities.some((item) => item.sessionId === "sid-pin-settled-a"), false);
    assert.equal(snapB.excludedSavedIdentities.some((item) => item.sessionId === "sid-both-ab"), false);
    assert.equal(snapB.excludedSavedIdentities.some((item) => item.sessionId === "sid-hidden"), false, "hidden path must never be published");

    // Genuine restart, then load Named A -> restores immutable A revision (WITHOUT sExtraInDraft!),
    // with fresh activationGeneration > initial.activationGeneration!
    const restarted = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-2" });
    await restarted.open();
    assert.equal(restarted.getStatus().workspaceId, commitToB.workspaceId);
    assert.equal(restarted.getStatus().activationGeneration, commitToB.activationGeneration);

    const stageLoadA = await restarted.stageWorkspaceSwitch({
      targetKind: "named",
      targetId: savedA.workspace.id,
      outgoingContext: {},
    });
    const commitLoadA = await restarted.commitWorkspaceSwitch(stageLoadA.switchId);
    assert.equal(commitLoadA.workspaceId, initial.workspaceId, "returning to A preserves A's stable workspace ID");
    assert.equal(commitLoadA.activationGeneration, commitToB.activationGeneration + 1, "A -> B -> A must allocate fresh activationGeneration");
    const snapNamedA = restarted.getSnapshot();
    assert.ok(snapNamedA.records.some((r) => r.sessionId === "sid-top-a" && r.place === "top"), "saved-only Unsettled row restored");
    assert.equal(commitLoadA.destination.openMembers.some((m) => m.sessionId === "sid-top-a"), false, "saved-only row stays saved-only, not launched");
    assert.equal(snapNamedA.records.some((r) => r.sessionId === "sid-extra"), false, "Named A revision must stay untouched by post-save working edits");
    assert.equal(snapNamedA.records.some((r) => r.sessionId === "sid-settled-open"), false, "unpinned Settled row was never copied into A");

    // Stale edit targeting A's FIRST activationGeneration must STILL be rejected after returning to A!
    await assert.rejects(
      restarted.applyActions({
        boot: "boot-2",
        catalogId: restarted.catalogId,
        workspaceId: initial.workspaceId,
        activationGeneration: initial.activationGeneration,
        actions: [{ action: "pin", target: sTopOnlyInA, expectedRevision: 1 }],
      }),
      (error) => error?.code === "STALE_ACTIVATION",
    );

    // Switching away from UNCHANGED Named A must NOT overwrite automaticDraft!
    const stageLoadDraft = await restarted.stageWorkspaceSwitch({
      targetKind: "automatic_draft",
      outgoingContext: {},
    });
    assert.equal(stageLoadDraft.willSaveAutomaticDraft, false, "unchanged named save must not duplicate into automaticDraft");
    assert.equal(stageLoadDraft.preservedInNamedWorkspaceId, savedA.workspace.id);
    const commitLoadDraft = await restarted.commitWorkspaceSwitch(stageLoadDraft.switchId);
    assert.ok(restarted.getSnapshot().records.some((r) => r.sessionId === "sid-extra"), "automaticDraft must restore the post-save working edits");
    assert.equal(commitLoadDraft.workspaceId, initial.workspaceId);

    // Deleting Named A leaves active working copy and automaticDraft intact!
    const deletedA = await restarted.deleteNamedWorkspace(savedA.workspace.id);
    assert.equal(deletedA.deletedId, savedA.workspace.id);
    assert.ok(restarted.getSnapshot().records.some((r) => r.sessionId === "sid-extra"), "deleting named save must keep active working copy intact");
    assert.equal(restarted.getStatus().hasAutomaticDraft, true, "deleting named save must keep automatic draft intact");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("zero-tab, draft-only boolean hint, >30 open members without truncation, and full 20-named workspace limit", async () => {
  const { root, agentDir, sessionRoot, projectDir, workspacesFile } = await makeWorkspaceFixture();
  try {
    const store = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-1" });
    await store.open();
    const st = store.getStatus();

    // Draft data must be rejected; boolean hint only!
    await assert.rejects(
      store.saveNamedWorkspace({ name: "Bad Draft", openMembers: [], draftText: "secret", hasLocalDraftsHint: true }),
      (error) => error?.code === "DRAFT_DATA_FORBIDDEN",
    );

    // Empty workspace with no tabs, no records, no draft hint rejected.
    await assert.rejects(
      store.saveNamedWorkspace({ name: "Truly Empty", openMembers: [], hasLocalDraftsHint: false }),
      (error) => error?.code === "WORKSPACE_EMPTY",
    );

    // Draft-only workspace (0 tabs, 0 records, hasLocalDraftsHint: true) saves scoped-only without fake tabs in v1!
    const draftOnly = await store.saveNamedWorkspace({
      name: "Draft Only",
      openMembers: [],
      hasLocalDraftsHint: true,
    });
    assert.equal(draftOnly.workspace.v1Compatible, false);
    assert.equal(draftOnly.workspace.v1IncompatibleReason, "zero_tabs");
    assert.equal(draftOnly.workspace.olderClientsCanSee, false);
    assert.equal(draftOnly.workspace.hasLocalDraftsHint, true);

    // >30 open members (35 tabs) saves WITHOUT truncation and does NOT write truncated v1 copy!
    const thirtyFive = Array.from({ length: WEBUI_WORKSPACE_TAB_LIMIT + 5 }, (_, idx) =>
      openMember(`tab-${idx}`, projectDir, sessionRoot, `s-${idx}.jsonl`, `sid-${idx}`));
    const overLimit = await store.saveNamedWorkspace({
      name: "Large 35",
      openMembers: thirtyFive,
      groups: [{ title: "All", tabIds: thirtyFive.map((t) => t.id) }],
      activeTabId: "tab-34",
    });
    assert.equal(overLimit.workspace.tabCount, 35, "must never silently truncate past 30 tabs");
    assert.equal(overLimit.workspace.v1Compatible, false);
    assert.equal(overLimit.workspace.v1IncompatibleReason, "over_tab_limit");
    assert.equal(overLimit.workspace.olderClientsCanSee, false);

    // v1 file should have 0 entries since neither zero-tab nor 35-tab was written there.
    const v1Doc = await readWebuiWorkspaces(workspacesFile);
    assert.equal(v1Doc.workspaces.length, 0);

    // Reloading the 35-tab workspace restores all 35 open members and activeTabId!
    const stage35 = await store.stageWorkspaceSwitch({ targetKind: "named", targetId: overLimit.workspace.id });
    const commit35 = await store.commitWorkspaceSwitch(stage35.switchId);
    assert.equal(commit35.destination.openMembers.length, 35);
    assert.equal(commit35.destination.activeTabId, "tab-34");

    // Fill up remaining 18 slots to reach the exact 20 named workspace limit (2 scoped-only + 18 v1 = 20).
    for (let index = 0; index < WEBUI_WORKSPACE_LIMIT - 2; index += 1) {
      await store.saveNamedWorkspace({
        name: `Named-${index}`,
        openMembers: [openMember(`t-${index}`, projectDir, sessionRoot, `n-${index}.jsonl`, `sn-${index}`)],
      });
    }
    const listed = await store.listAllWorkspaces();
    assert.equal(listed.workspaces.length, WEBUI_WORKSPACE_LIMIT);

    // 21st distinct named workspace must fail with WORKSPACE_LIMIT_REACHED without evicting any existing workspace.
    await assert.rejects(
      store.saveNamedWorkspace({
        name: "Overflow-21",
        openMembers: [openMember("t-ov", projectDir, sessionRoot, "ov.jsonl", "sid-ov")],
      }),
      (error) => error?.code === "WORKSPACE_LIMIT_REACHED",
    );

    // Single automaticDraft works OUTSIDE the 20 named workspaces!
    await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: store.getStatus().workspaceId,
      activationGeneration: store.getStatus().activationGeneration,
      actions: [{ action: "unsettle", target: saved(sessionRoot, "auto-outside-20.jsonl", "sid-auto20"), expectedRevision: 0 }],
    });
    const stageAuto = await store.stageWorkspaceSwitch({
      targetKind: "new_workspace",
      outgoingContext: { hasLocalDraftsHint: true },
    });
    assert.equal(stageAuto.willSaveAutomaticDraft, true);
    await store.commitWorkspaceSwitch(stageAuto.switchId);
    const listedAfterAuto = await store.listAllWorkspaces();
    assert.equal(listedAfterAuto.workspaces.length, WEBUI_WORKSPACE_LIMIT);
    assert.ok(listedAfterAuto.automaticDraft, "automaticDraft lives outside the 20 named limit");
    assert.equal(st.workspaceId !== store.getStatus().workspaceId, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("v1 compatibility and foreign, missing, or externally modified legacy workspace isolation", async () => {
  const { root, agentDir, sessionRoot, projectDir, workspacesFile } = await makeWorkspaceFixture();
  try {
    const storeA = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "b1" });
    await storeA.open();
    const sPrivate = saved(sessionRoot, "private-a.jsonl", "sid-priv-a");
    await storeA.applyActions({
      boot: "b1",
      catalogId: storeA.catalogId,
      workspaceId: storeA.getStatus().workspaceId,
      activationGeneration: storeA.getStatus().activationGeneration,
      actions: [{ action: "unsettle", target: sPrivate, expectedRevision: 0 }],
    });
    await storeA.applyActions({
      boot: "b1",
      catalogId: storeA.catalogId,
      workspaceId: storeA.getStatus().workspaceId,
      activationGeneration: storeA.getStatus().activationGeneration,
      actions: [{ action: "pin", target: sPrivate, expectedRevision: 1 }],
    });
    const savedA = await storeA.saveNamedWorkspace({
      name: "Shared Name",
      openMembers: [openMember("t1", projectDir, sessionRoot, "private-a.jsonl", "sid-priv-a")],
    });

    // Foreign catalog pointing to the same workspaces.json must NEVER inherit catalog A's private sidebar choices!
    const otherRoot = path.join(root, "other-sessions");
    await mkdir(otherRoot, { recursive: true });
    const foreignStore = createSidebarOrganizationStore({
      agentDir: path.join(root, "other-profile"),
      sessionRoot: otherRoot,
      workspacesFile,
      bootIdentity: "b2",
    });
    await foreignStore.open();
    const foreignList = await foreignStore.listAllWorkspaces();
    assert.equal(foreignList.workspaces.length, 1);
    assert.equal(foreignList.workspaces[0].legacyV1Only, true);
    assert.equal(foreignList.workspaces[0].hasScopedSidebar, false);

    const foreignStage = await foreignStore.stageWorkspaceSwitch({ targetKind: "named", targetId: savedA.workspace.id });
    assert.equal(foreignStage.destination.legacyV1Only, true);
    assert.deepEqual(foreignStage.destination.records, {}, "foreign catalog must never inherit private choices");

    // Externally modifying workspaces.json breaks v1Digest binding -> catalog A must NOT inherit stale private choices!
    const rawV1 = JSON.parse(await readFile(workspacesFile, "utf8"));
    rawV1.workspaces[0].tabs[0].title = "Tampered Externally";
    await writeFile(workspacesFile, `${JSON.stringify(rawV1, null, 2)}\n`, "utf8");

    const listAfterTamper = await storeA.listAllWorkspaces();
    assert.equal(listAfterTamper.workspaces[0].legacyV1Only, true);
    assert.equal(listAfterTamper.workspaces[0].v1ChangedExternally, true);
    const stageTampered = await storeA.stageWorkspaceSwitch({ targetKind: "named", targetId: savedA.workspace.id });
    assert.equal(stageTampered.destination.legacyV1Only, true);
    assert.deepEqual(stageTampered.destination.records, {}, "changed v1 snapshot must never inherit private choices");
    assert.ok(stageTampered.warnings.some((w) => w.code === "v1_snapshot_changed"));
    await storeA.abortWorkspaceSwitch(stageTampered.switchId);

    // Pure legacy path-only v1 entry loads cleanly with legacyPathOnly: true.
    const legacy = await saveWebuiWorkspace({
      name: "Legacy Path Only",
      tabs: [openMember("leg-1", projectDir, sessionRoot, "legacy.jsonl", undefined)],
    }, workspacesFile);
    const stageLegacy = await storeA.stageWorkspaceSwitch({ targetKind: "named", targetId: legacy.workspace.id });
    assert.equal(stageLegacy.destination.legacyV1Only, true);
    assert.equal(stageLegacy.destination.openMembers[0].legacyPathOnly, true);
    await storeA.abortWorkspaceSwitch(stageLegacy.switchId);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("crash and interruption recovery for named saves and atomic switch swaps with the automatic draft", async () => {
  const { root, agentDir, sessionRoot, projectDir, workspacesFile } = await makeWorkspaceFixture();
  try {
    // 1. Crash BEFORE v1 write during named save -> restart rolls back pendingNamedSave cleanly.
    const crashBeforeV1 = createSidebarOrganizationStore({
      agentDir,
      sessionRoot,
      workspacesFile,
      bootIdentity: "b1",
      testHooks: {
        beforeV1Write() {
          throw Object.assign(new Error("crash before v1 write"), { code: "SIMULATED_CRASH" });
        },
      },
    });
    await crashBeforeV1.open();
    await assert.rejects(
      crashBeforeV1.saveNamedWorkspace({
        name: "Crash Before V1",
        openMembers: [openMember("t1", projectDir, sessionRoot, "c1.jsonl", "sid-c1")],
      }),
      (error) => error?.code === "SIMULATED_CRASH",
    );

    const recover1 = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "b2" });
    const status1 = await recover1.open();
    assert.equal(status1.status, "ready");
    assert.equal(status1.recoveryReport.recoveredNamedSave.resolution, "rolled_back");
    assert.equal((await recover1.listAllWorkspaces()).workspaces.length, 0);

    // 2. Crash AFTER v1 write & verify BEFORE scoped finalize -> restart finalizes the exact revision!
    const crashAfterV1 = createSidebarOrganizationStore({
      agentDir,
      sessionRoot,
      workspacesFile,
      bootIdentity: "b2",
      testHooks: {
        afterV1VerifyBeforeFinalize() {
          throw Object.assign(new Error("crash after v1 write"), { code: "SIMULATED_CRASH" });
        },
      },
    });
    await crashAfterV1.open();
    await assert.rejects(
      crashAfterV1.saveNamedWorkspace({
        name: "Crash After V1",
        openMembers: [openMember("t1", projectDir, sessionRoot, "c2.jsonl", "sid-c2")],
      }),
      (error) => error?.code === "SIMULATED_CRASH",
    );

    const recover2 = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "b3" });
    const status2 = await recover2.open();
    assert.equal(status2.status, "ready");
    assert.equal(status2.recoveryReport.recoveredNamedSave.resolution, "finalized");
    const afterFinalize = await recover2.listAllWorkspaces();
    assert.equal(afterFinalize.workspaces.length, 1);
    assert.equal(afterFinalize.workspaces[0].name, "Crash After V1");
    assert.equal(afterFinalize.workspaces[0].hasScopedSidebar, true);

    // 3. Seed automaticDraft (containing sDraft), then make current workspace dirty (containing sCurrent),
    // and simulate a crash AFTER staging a swap with automaticDraft BEFORE commitWorkspaceSwitch!
    const sDraft = saved(sessionRoot, "draft-slot.jsonl", "sid-draft-slot");
    const sCurrent = saved(sessionRoot, "current-dirty.jsonl", "sid-current-dirty");
    await recover2.applyActions({
      boot: "b3",
      catalogId: recover2.catalogId,
      workspaceId: recover2.getStatus().workspaceId,
      activationGeneration: recover2.getStatus().activationGeneration,
      actions: [{ action: "unsettle", target: sDraft, expectedRevision: 0 }],
    });
    const seedStage = await recover2.stageWorkspaceSwitch({
      targetKind: "new_workspace",
      outgoingContext: { name: "Original Draft" },
    });
    await recover2.commitWorkspaceSwitch(seedStage.switchId);

    // Now current workspace has sCurrent, automaticDraft has sDraft!
    await recover2.applyActions({
      boot: "b3",
      catalogId: recover2.catalogId,
      workspaceId: recover2.getStatus().workspaceId,
      activationGeneration: recover2.getStatus().activationGeneration,
      actions: [{ action: "unsettle", target: sCurrent, expectedRevision: 0 }],
    });
    const preCrashWsId = recover2.getStatus().workspaceId;
    const preCrashGen = recover2.getStatus().activationGeneration;

    // Stage swap with automaticDraft, then simulate crash before commit!
    const stagedSwap = await recover2.stageWorkspaceSwitch({
      targetKind: "automatic_draft",
      outgoingContext: { name: "Swapped Outgoing" },
    });
    assert.equal(stagedSwap.willSaveAutomaticDraft, true);

    // Fresh process restart recovers cleanly to pre-crash workspace AND preserves Original Draft intact!
    const recover3 = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "b4" });
    const status3 = await recover3.open();
    assert.equal(status3.status, "ready");
    assert.equal(status3.recoveryReport.recoveredSwitch.resolution, "rolled_back_to_source");
    assert.equal(status3.recoveryReport.recoveredSwitch.preservedAutomaticDraft, true);
    assert.equal(status3.workspaceId, preCrashWsId);
    assert.equal(status3.activationGeneration, preCrashGen + 1, "recovery must bump activationGeneration");
    assert.ok(recover3.getSnapshot().records.some((r) => r.sessionId === "sid-current-dirty"));

    // Now perform the full atomic swap with automaticDraft and verify both sides swap atomically across restart!
    const swapStage = await recover3.stageWorkspaceSwitch({
      targetKind: "automatic_draft",
      outgoingContext: { name: "Swapped Outgoing" },
    });
    const swapCommit = await recover3.commitWorkspaceSwitch(swapStage.switchId);
    assert.equal(swapCommit.ok, true);
    assert.ok(recover3.getSnapshot().records.some((r) => r.sessionId === "sid-draft-slot"), "active workspace must now hold old automatic draft");
    assert.equal(recover3.getSnapshot().records.some((r) => r.sessionId === "sid-current-dirty"), false);

    // Restart and swap back to prove outgoing dirty workspace landed atomically in automaticDraft!
    const recover4 = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "b5" });
    await recover4.open();
    assert.ok(recover4.getSnapshot().records.some((r) => r.sessionId === "sid-draft-slot"));
    const swapBackStage = await recover4.stageWorkspaceSwitch({
      targetKind: "automatic_draft",
      outgoingContext: { name: "Back Again" },
    });
    await recover4.commitWorkspaceSwitch(swapBackStage.switchId);
    assert.ok(recover4.getSnapshot().records.some((r) => r.sessionId === "sid-current-dirty"), "automaticDraft must have preserved the swapped-out workspace");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("explicit overwrite advances revision, transitions v1-compatible save cleanly to scoped-only when >30 tabs, and confirmed deletion retires across all workspaces", async () => {
  const { root, agentDir, sessionRoot, projectDir, workspacesFile } = await makeWorkspaceFixture();
  try {
    const store = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "b1" });
    await store.open();
    const sharedDeleted = saved(sessionRoot, "to-delete.jsonl", "sid-del");
    const workingSettled = saved(sessionRoot, "working-settled.jsonl", "sid-work");
    const st = store.getStatus();

    await store.applyActions({
      boot: "b1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [
        { action: "unsettle", target: sharedDeleted, expectedRevision: 0 },
        { action: "settle", target: workingSettled, expectedRevision: 0 },
      ],
    });

    // Working terminal must be included in outgoing active set even if record says settled!
    const firstSave = await store.saveNamedWorkspace({
      name: "Growing WS",
      openMembers: [
        openMember("t1", projectDir, sessionRoot, "to-delete.jsonl", "sid-del"),
        openMember("t2", projectDir, sessionRoot, "working-settled.jsonl", "sid-work", { working: true }),
      ],
    });
    assert.equal(firstSave.workspace.tabCount, 2, "Working terminal must be preserved in outgoing snapshot");
    assert.equal(firstSave.workspace.v1Compatible, true);
    assert.equal((await readWebuiWorkspaces(workspacesFile)).workspaces.length, 1);

    // Overwrite same name with 32 tabs -> new revisionId, scoped-only, stale v1 entry removed from workspaces.json!
    const thirtyTwo = Array.from({ length: WEBUI_WORKSPACE_TAB_LIMIT + 2 }, (_, idx) =>
      openMember(`big-${idx}`, projectDir, sessionRoot, idx === 0 ? "to-delete.jsonl" : `big-${idx}.jsonl`, idx === 0 ? "sid-del" : `sid-big-${idx}`));
    const secondSave = await store.saveNamedWorkspace({
      name: "Growing WS",
      overwrite: true,
      openMembers: thirtyTwo,
    });
    assert.equal(secondSave.workspace.id, firstSave.workspace.id);
    assert.notEqual(secondSave.workspace.revisionId, firstSave.workspace.revisionId, "overwrite must create a new revisionId");
    assert.equal(secondSave.workspace.v1Compatible, false);
    assert.equal(secondSave.workspace.tabCount, 32);
    assert.equal((await readWebuiWorkspaces(workspacesFile)).workspaces.length, 0, "stale v1 copy must be removed when overwritten by >30-tab workspace");

    // Put sharedDeleted into automaticDraft as well (by dirtying and switching away, then re-opening sharedDeleted in B).
    await store.applyActions({
      boot: "b1",
      catalogId: store.catalogId,
      workspaceId: store.getStatus().workspaceId,
      activationGeneration: store.getStatus().activationGeneration,
      actions: [{ action: "pin", target: sharedDeleted, expectedRevision: 1 }],
    });
    const toB = await store.stageWorkspaceSwitch({ targetKind: "new_workspace", outgoingContext: { name: "Auto with del" } });
    await store.commitWorkspaceSwitch(toB.switchId);
    await store.applyActions({
      boot: "b1",
      catalogId: store.catalogId,
      workspaceId: store.getStatus().workspaceId,
      activationGeneration: store.getStatus().activationGeneration,
      actions: [{ action: "unsettle", target: sharedDeleted, expectedRevision: 0 }],
    });

    // Confirmed deletion must retire sharedDeleted across active working copy, named workspace, AND automaticDraft!
    const retired = await store.retireDeletedConversation(sharedDeleted);
    assert.equal(retired.ok, true);
    assert.equal(retired.removedCount, 3, "confirmed deletion must retire identity across active, named, and automaticDraft");

    const checkNamed = await store.stageWorkspaceSwitch({ targetKind: "named", targetId: secondSave.workspace.id });
    assert.equal(Object.values(checkNamed.destination.records).some((r) => r.sessionId === "sid-del"), false);
    await store.abortWorkspaceSwitch(checkNamed.switchId);

    const checkDraft = await store.stageWorkspaceSwitch({ targetKind: "automatic_draft" });
    assert.equal(Object.values(checkDraft.destination.records).some((r) => r.sessionId === "sid-del"), false);
    await store.abortWorkspaceSwitch(checkDraft.switchId);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("named A -> dirty A -> B -> named A (changed tab IDs/indices & rebound blank tab) -> automatic draft across restart preserves originActivationGeneration and loadedRevisionId without overwriting unrelated draft", async () => {
  const { root, agentDir, sessionRoot, projectDir, workspacesFile } = await makeWorkspaceFixture();
  try {
    const store = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-1" });
    await store.open();
    const initial = store.getStatus();
    assert.equal(initial.loadedRevisionId, null);
    assert.equal(initial.loadedOriginActivationGeneration, null);
    assert.equal(store.getAutomaticDraftSummary(), null);

    const sA1 = saved(sessionRoot, "a1.jsonl", "sid-a1");
    const sAExtra = saved(sessionRoot, "a-extra.jsonl", "sid-a-extra");
    const blankTarget = {
      kind: "transient",
      token: "tok-blank-a",
      boot: "boot-1",
      tabId: "orig-blank",
      createdAt: "2026-07-01T10:00:00.000Z",
      generation: 1,
    };

    await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: initial.workspaceId,
      activationGeneration: initial.activationGeneration,
      actions: [
        { action: "unsettle", target: sA1, expectedRevision: 0 },
        { action: "pin", target: blankTarget, expectedRevision: 0 },
      ],
    });

    const origSavedMember = openMember("orig-saved", projectDir, sessionRoot, "a1.jsonl", "sid-a1", { index: 1 });
    const origBlankMember = openMember("orig-blank", projectDir, sessionRoot, null, null, {
      index: 2,
      conversationStarted: false,
      liveToken: "tok-blank-a",
    });

    const savedA = await store.saveNamedWorkspace({
      name: "Named A",
      openMembers: [origSavedMember, origBlankMember],
      groups: [{ title: "Alpha Group", tabIds: ["orig-saved", "orig-blank"] }],
      activeTabId: "orig-saved",
    });
    assert.equal(savedA.ok, true);
    const snapAfterSaveA = store.getSnapshot();
    assert.equal(snapAfterSaveA.sourceNamedWorkspaceId, savedA.workspace.id);
    assert.equal(snapAfterSaveA.sourceNamedRevisionId, savedA.workspace.revisionId);
    assert.equal(snapAfterSaveA.loadedRevisionId, savedA.workspace.revisionId);
    assert.equal(snapAfterSaveA.loadedOriginActivationGeneration, null);

    // Dirty A after saving Named A.
    await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: initial.workspaceId,
      activationGeneration: initial.activationGeneration,
      actions: [{ action: "unsettle", target: sAExtra, expectedRevision: 0 }],
    });

    // Switch dirty A -> new workspace B; dirty A becomes automaticDraft with originActivationGeneration === 1.
    const toB = await store.stageWorkspaceSwitch({
      targetKind: "new_workspace",
      outgoingContext: {
        name: "Dirty A Draft",
        openMembers: [origSavedMember, origBlankMember],
        groups: [{ title: "Alpha Group", tabIds: ["orig-saved", "orig-blank"] }],
        activeTabId: "orig-saved",
      },
    });
    assert.equal(toB.willSaveAutomaticDraft, true);
    assert.equal(toB.stagedAutomaticDraft.originActivationGeneration, initial.activationGeneration);
    const commitB = await store.commitWorkspaceSwitch(toB.switchId);
    assert.equal(commitB.loadedRevisionId, null);
    assert.equal(commitB.loadedOriginActivationGeneration, null);
    assert.equal(commitB.automaticDraft.originActivationGeneration, initial.activationGeneration);
    const dirtyAutoRevisionId = commitB.automaticDraft.revisionId;

    // Restart server into boot-2.
    const restarted = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-2" });
    await restarted.open();
    assert.equal(restarted.getAutomaticDraftSummary()?.revisionId, dirtyAutoRevisionId);
    assert.equal(restarted.getAutomaticDraftSummary()?.originActivationGeneration, initial.activationGeneration);

    // Load Named A in boot-2: tabs get newly assigned live IDs and shifted indices!
    const toNamedA = await restarted.stageWorkspaceSwitch({
      targetKind: "named",
      targetId: savedA.workspace.id,
      targetRevisionId: savedA.workspace.revisionId,
      outgoingContext: { openMembers: [], groups: [], activeTabId: null },
    });
    const commitNamedA = await restarted.commitWorkspaceSwitch(toNamedA.switchId);
    assert.equal(commitNamedA.loadedRevisionId, savedA.workspace.revisionId);
    assert.equal(commitNamedA.loadedOriginActivationGeneration, null);

    // Rebind restored blank transient tab and persist live->baseline map without marking dirty.
    await restarted.reconcileRestoredWorkspaceMembers({
      workspaceId: commitNamedA.workspaceId,
      activationGeneration: commitNamedA.activationGeneration,
      transientBindings: [{
        token: "tok-blank-a",
        tabId: "reborn-blank-42",
        createdAt: "2026-07-02T12:00:00.000Z",
        generation: 1,
      }],
      liveToBaselineIdMap: {
        "reborn-saved-41": "orig-saved",
        "reborn-blank-42": "orig-blank",
      },
    });
    assert.equal(restarted.getSnapshot().dirty, false, "reconciling restored members must not mark Named A dirty");

    const rebornSaved = openMember("reborn-saved-41", projectDir, sessionRoot, "a1.jsonl", "sid-a1", {
      title: origSavedMember.title,
      index: 41,
    });
    const rebornBlank = openMember("reborn-blank-42", projectDir, sessionRoot, null, null, {
      title: origBlankMember.title,
      index: 42,
      conversationStarted: false,
      liveToken: "tok-blank-a",
    });

    // Wrong targetRevisionId must fail with 409 WORKSPACE_REVISION_CONFLICT without altering state.
    await assert.rejects(
      restarted.stageWorkspaceSwitch({
        targetKind: "automatic_draft",
        targetRevisionId: "wrong-rev",
      }),
      (error) => error?.code === "WORKSPACE_REVISION_CONFLICT" && error?.statusCode === 409,
    );

    // Leave UNCHANGED Named A (with reborn tab IDs/indices & rebound transient record) to load automatic_draft:
    // MUST NOT overwrite the unrelated dirty automatic draft!
    const toAuto = await restarted.stageWorkspaceSwitch({
      targetKind: "automatic_draft",
      targetRevisionId: dirtyAutoRevisionId,
      outgoingContext: {
        openMembers: [rebornSaved, rebornBlank],
        groups: [{ title: "Alpha Group", tabIds: ["reborn-saved-41", "reborn-blank-42"] }],
        activeTabId: "reborn-saved-41",
        hasLocalDraftsHint: false,
        localDraftsDirty: false,
      },
    });
    assert.equal(toAuto.willSaveAutomaticDraft, false, "leaving unchanged Named A with changed tab IDs/indices must NOT overwrite automaticDraft");
    assert.equal(toAuto.preservedInNamedWorkspaceId, savedA.workspace.id);

    const commitAuto = await restarted.commitWorkspaceSwitch(toAuto.switchId);
    assert.equal(commitAuto.loadedRevisionId, dirtyAutoRevisionId);
    assert.equal(commitAuto.loadedOriginActivationGeneration, initial.activationGeneration);
    assert.ok(restarted.getSnapshot().records.some((r) => r.sessionId === "sid-a-extra"), "dirty A edits restored from automaticDraft");

    // Verify loadedRevisionId & loadedOriginActivationGeneration survive another restart!
    const restarted2 = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-3" });
    await restarted2.open();
    const snapRestart2 = restarted2.getSnapshot();
    assert.equal(snapRestart2.loadedRevisionId, dirtyAutoRevisionId);
    assert.equal(snapRestart2.loadedOriginActivationGeneration, initial.activationGeneration);

    // Partial failure abort behavior:
    // 1. Non-draft target with preserveStagedAutomaticDraft: true preserves outgoing draft.
    const dirtyNewTarget = await restarted2.stageWorkspaceSwitch({
      targetKind: "named",
      targetId: savedA.workspace.id,
      outgoingContext: {
        name: "Partial Fail Outgoing",
        openMembers: [rebornSaved],
        groups: [],
        activeTabId: "reborn-saved-41",
      },
    });
    assert.equal(dirtyNewTarget.willSaveAutomaticDraft, true);
    const abortedPartial = await restarted2.abortWorkspaceSwitch(dirtyNewTarget.switchId, { preserveStagedAutomaticDraft: true });
    assert.equal(abortedPartial.aborted, true);
    assert.equal(abortedPartial.savedAutomaticDraft, true);
    assert.equal(restarted2.getAutomaticDraftSummary()?.name, "Partial Fail Outgoing");

    // 2. Automatic draft target with preserveStagedAutomaticDraft: true MUST NOT overwrite the selected automatic draft!
    const prevAutoRev = restarted2.getAutomaticDraftSummary().revisionId;
    const failedAutoLoad = await restarted2.stageWorkspaceSwitch({
      targetKind: "automatic_draft",
      outgoingContext: {
        name: "Must Not Clobber Selected Auto Draft",
        openMembers: [rebornSaved, rebornBlank],
        groups: [],
        activeTabId: "reborn-saved-41",
      },
    });
    const abortedAuto = await restarted2.abortWorkspaceSwitch(failedAutoLoad.switchId, { preserveStagedAutomaticDraft: true });
    assert.equal(abortedAuto.aborted, true);
    assert.equal(abortedAuto.savedAutomaticDraft, false);
    assert.equal(restarted2.getAutomaticDraftSummary()?.revisionId, prevAutoRev, "selected automatic draft must remain intact on failed stop");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("interrupted switch recovery after stops recovers captured outgoing new unsaved member, retains selected automatic draft, keeps single slot and named saves safe, and commits no phantom destination", async () => {
  const { root, agentDir, sessionRoot, projectDir, workspacesFile } = await makeWorkspaceFixture();
  try {
    const store = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-1" });
    await store.open();

    const sNamed = saved(sessionRoot, "named-safe.jsonl", "sid-named-safe");
    const sSelectedAuto = saved(sessionRoot, "selected-auto.jsonl", "sid-selected-auto");
    const initStatus = store.getStatus();

    // 1. Create a Named Workspace N1 that must remain completely untouched.
    await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: initStatus.workspaceId,
      activationGeneration: initStatus.activationGeneration,
      actions: [{ action: "unsettle", target: sNamed, expectedRevision: 0 }],
    });
    const savedN1 = await store.saveNamedWorkspace({
      name: "Named N1",
      openMembers: [openMember("n1-tab", projectDir, sessionRoot, "named-safe.jsonl", "sid-named-safe")],
      groups: [{ title: "Named Group", tabIds: ["n1-tab"] }],
      activeTabId: "n1-tab",
    });

    // 2. Seed an existing Automatic Draft ("Selected Auto") containing sSelectedAuto + open member.
    await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: store.getStatus().workspaceId,
      activationGeneration: store.getStatus().activationGeneration,
      actions: [{ action: "unsettle", target: sSelectedAuto, expectedRevision: 0 }],
    });
    const seedToSource = await store.stageWorkspaceSwitch({
      targetKind: "new_workspace",
      outgoingContext: {
        name: "Selected Auto",
        openMembers: [openMember("auto-tab-1", projectDir, sessionRoot, "selected-auto.jsonl", "sid-selected-auto")],
        groups: [{ title: "Auto Group", tabIds: ["auto-tab-1"] }],
        activeTabId: "auto-tab-1",
      },
    });
    const sourceCommit = await store.commitWorkspaceSwitch(seedToSource.switchId);
    const sourceWsId = sourceCommit.workspaceId;
    const selectedAutoRev = store.getAutomaticDraftSummary().revisionId;
    assert.ok(selectedAutoRev);

    // 3. In source workspace (activeWorkingCopy.openMembers is currently EMPTY on disk!),
    //    add a brand-new pinned unsaved member and stage a switch to the selected automatic draft.
    const newUnsavedTarget = {
      kind: "transient",
      token: "tok-new-unsaved-1",
      boot: "boot-1",
      tabId: "tab-new-unsaved",
      createdAt: "2026-07-01T11:00:00.000Z",
      generation: 1,
    };
    await store.recordNewLiveConversation({ target: newUnsavedTarget });
    await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: sourceWsId,
      activationGeneration: sourceCommit.activationGeneration,
      actions: [{ action: "pin", target: newUnsavedTarget, expectedRevision: 1 }],
    });

    const newUnsavedMember = openMember("tab-new-unsaved", projectDir, sessionRoot, null, null, {
      title: "Brand New Unsaved",
      conversationStarted: false,
      liveToken: "tok-new-unsaved-1",
    });
    const stagedToAuto = await store.stageWorkspaceSwitch({
      targetKind: "automatic_draft",
      targetRevisionId: selectedAutoRev,
      outgoingContext: {
        name: "Source With Unsaved",
        openMembers: [newUnsavedMember],
        groups: [{ title: "Unsaved Group", tabIds: ["tab-new-unsaved"] }],
        activeTabId: "tab-new-unsaved",
        hasLocalDraftsHint: true,
      },
    });
    assert.equal(stagedToAuto.willSaveAutomaticDraft, true);

    // Simulate crash AFTER stopping outgoing tabs, BEFORE commitWorkspaceSwitch!
    const restarted = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-2" });
    const statusAfterCrash = await restarted.open();
    assert.equal(statusAfterCrash.status, "ready");
    assert.equal(statusAfterCrash.workspaceId, sourceWsId, "must stay on source workspace (no phantom destination)");
    assert.equal(statusAfterCrash.activationGeneration, sourceCommit.activationGeneration + 1);
    assert.equal(statusAfterCrash.recoveryReport.recoveredSwitch.resolution, "rolled_back_to_source");
    assert.equal(statusAfterCrash.recoveryReport.recoveredSwitch.recoveredOutgoingSnapshot, true);
    assert.equal(statusAfterCrash.recoveryReport.recoveredSwitch.savedRecoveredAutomaticDraft, false);
    assert.equal(statusAfterCrash.recoveryReport.recoveredSwitch.preservedAutomaticDraft, true);

    // Selected existing automatic draft must remain intact (single slot, not overwritten!).
    assert.equal(restarted.getAutomaticDraftSummary()?.revisionId, selectedAutoRev);
    assert.equal(restarted.getAutomaticDraftSummary()?.name, "Selected Auto");

    // Named workspace N1 must remain untouched.
    const listedAfterCrash = await restarted.listAllWorkspaces();
    assert.equal(listedAfterCrash.workspaces.length, 1);
    assert.equal(listedAfterCrash.workspaces[0].id, savedN1.workspace.id);
    assert.equal(listedAfterCrash.workspaces[0].revisionId, savedN1.workspace.revisionId);

    // Captured outgoing membership (the new unsaved member, group, activeTabId, pin) MUST be recovered!
    const recoveredLayout = restarted.getActiveWorkspaceLayout();
    assert.equal(recoveredLayout.recoveredInterruptedOutgoing, true);
    assert.equal(recoveredLayout.openMembers.length, 1);
    assert.equal(recoveredLayout.openMembers[0].id, "tab-new-unsaved");
    assert.equal(recoveredLayout.openMembers[0].liveToken, "tok-new-unsaved-1");
    assert.deepEqual(recoveredLayout.groups, [{ title: "Unsaved Group", tabIds: ["tab-new-unsaved"] }]);
    assert.equal(recoveredLayout.activeTabId, "tab-new-unsaved");
    const recoveredSnap = restarted.getSnapshot();
    const unsavedRec = recoveredSnap.records.find((r) => r.kind === "transient" && r.token === "tok-new-unsaved-1");
    assert.ok(unsavedRec && unsavedRec.place === "top" && unsavedRec.pinOrder > 0);

    // Retrying the switch to Selected Auto after restart (with empty outgoingContext because tabs already stopped)
    // swaps Selected Auto into active AND preserves the recovered new unsaved member in the single automaticDraft slot!
    const retryStage = await restarted.stageWorkspaceSwitch({
      targetKind: "automatic_draft",
      targetRevisionId: selectedAutoRev,
      outgoingContext: {},
    });
    assert.equal(retryStage.willSaveAutomaticDraft, true);
    const retryCommit = await restarted.commitWorkspaceSwitch(retryStage.switchId);
    assert.ok(restarted.getSnapshot().records.some((r) => r.sessionId === "sid-selected-auto"), "Selected Auto loaded cleanly");
    assert.equal(retryCommit.automaticDraft.tabCount, 1);

    // Swap back to automatic_draft and verify the new unsaved member + group + activeTabId + pin survived end-to-end!
    const backStage = await restarted.stageWorkspaceSwitch({ targetKind: "automatic_draft", outgoingContext: {} });
    const backCommit = await restarted.commitWorkspaceSwitch(backStage.switchId);
    assert.equal(backCommit.destination.openMembers.length, 1);
    assert.equal(backCommit.destination.openMembers[0].liveToken, "tok-new-unsaved-1");
    assert.deepEqual(backCommit.destination.groups, [{ title: "Unsaved Group", tabIds: ["tab-new-unsaved"] }]);
    assert.equal(backCommit.destination.activeTabId, "tab-new-unsaved");
    assert.ok(restarted.getSnapshot().records.some((r) => r.kind === "transient" && r.token === "tok-new-unsaved-1" && r.pinOrder > 0));

    // 4. Also verify interrupted switch to a NAMED target recovers outgoing new unsaved member without committing phantom Named N1!
    const unsavedForNamed = {
      kind: "transient",
      token: "tok-unsaved-named-crash",
      boot: "boot-2",
      tabId: "tab-unsaved-2",
      createdAt: "2026-07-02T11:00:00.000Z",
      generation: 1,
    };
    await restarted.recordNewLiveConversation({ target: unsavedForNamed });
    const stageToNamedCrash = await restarted.stageWorkspaceSwitch({
      targetKind: "named",
      targetId: savedN1.workspace.id,
      outgoingContext: {
        name: "Interrupted Non-Draft Outgoing",
        openMembers: [openMember("tab-unsaved-2", projectDir, sessionRoot, null, null, {
          conversationStarted: false,
          liveToken: "tok-unsaved-named-crash",
        })],
        groups: [{ title: "G2", tabIds: ["tab-unsaved-2"] }],
        activeTabId: "tab-unsaved-2",
      },
    });
    assert.equal(stageToNamedCrash.willSaveAutomaticDraft, true);

    const restarted2 = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-3" });
    const statusAfterNamedCrash = await restarted2.open();
    assert.equal(statusAfterNamedCrash.workspaceId, backCommit.workspaceId, "must not commit phantom Named N1 destination");
    assert.equal(statusAfterNamedCrash.recoveryReport.recoveredSwitch.recoveredOutgoingSnapshot, true);
    assert.equal(statusAfterNamedCrash.recoveryReport.recoveredSwitch.savedRecoveredAutomaticDraft, true);
    assert.equal(restarted2.getActiveWorkspaceLayout().openMembers[0]?.liveToken, "tok-unsaved-named-crash");
    assert.equal(restarted2.getAutomaticDraftSummary()?.name, "Interrupted Non-Draft Outgoing");
    assert.equal((await restarted2.listAllWorkspaces()).workspaces.length, 1, "Named N1 untouched and single automatic draft slot preserved");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
