import assert from "node:assert/strict";
import * as fsPromises from "node:fs/promises";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { issueTransientIdentity } from "../lib/server/sidebar-identity.mjs";
import {
  captureWorkspaceSnapshot,
  createSidebarOrganizationStore,
  normalizeScopedOpenMember,
} from "../lib/server/sidebar-organization-store.mjs";
import { WEBUI_WORKSPACE_TAB_LIMIT, readWebuiWorkspaces, saveWebuiWorkspace } from "../lib/webui-workspaces.mjs";

async function makeFixture(prefix = "pi-sidebar-reg-") {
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

test("Finding 1A: concurrent pin during saveNamedWorkspace beforeV1Write stays dirty after finalize and crash recovery", async () => {
  const { root, agentDir, sessionRoot, projectDir, workspacesFile } = await makeFixture();
  try {
    const sA = saved(sessionRoot, "a.jsonl", "sid-a");
    const sB = saved(sessionRoot, "b.jsonl", "sid-b");
    let store;
    let injectedPin = false;

    store = createSidebarOrganizationStore({
      agentDir,
      sessionRoot,
      workspacesFile,
      bootIdentity: "boot-1",
      testHooks: {
        async beforeV1Write() {
          if (injectedPin) return;
          injectedPin = true;
          const st = store.getStatus();
          const res = await store.applyActions({
            boot: "boot-1",
            catalogId: store.catalogId,
            workspaceId: st.workspaceId,
            activationGeneration: st.activationGeneration,
            actions: [{ action: "pin", target: sB, expectedRevision: 0 }],
          });
          assert.equal(res.ok, true);
        },
      },
    });
    await store.open();
    const initial = store.getStatus();
    await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: initial.workspaceId,
      activationGeneration: initial.activationGeneration,
      actions: [{ action: "unsettle", target: sA, expectedRevision: 0 }],
    });

    const tabA = openMember("tab-a", projectDir, sessionRoot, "a.jsonl", "sid-a");
    const savedA = await store.saveNamedWorkspace({
      name: "Named A",
      openMembers: [tabA],
      activeTabId: "tab-a",
    });
    assert.equal(savedA.ok, true);
    assert.equal(injectedPin, true);

    const snapAfterSave = store.getSnapshot();
    assert.equal(snapAfterSave.dirty, true, "finalizing A must not clear dirty for edits newer than captured revision");
    assert.ok(snapAfterSave.records.some((r) => r.sessionId === "sid-b" && r.pinOrder > 0), "pin B must remain in working copy");

    // Switching away must save the newer pin B into automaticDraft instead of treating A as unchanged.
    const stageSwitch = await store.stageWorkspaceSwitch({
      targetKind: "new_workspace",
      outgoingContext: {
        openMembers: [tabA],
        activeTabId: "tab-a",
      },
    });
    assert.equal(stageSwitch.willSaveAutomaticDraft, true, "newer concurrent pin B must be preserved in automaticDraft on switch");
    assert.equal(stageSwitch.preservedInNamedWorkspaceId, null);
    await store.commitWorkspaceSwitch(stageSwitch.switchId);

    // Restart and verify Named A stays immutable (without pin B) while automaticDraft holds pin B.
    const restarted = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-2" });
    await restarted.open();
    const stageNamedA = await restarted.stageWorkspaceSwitch({ targetKind: "named", targetId: savedA.workspace.id });
    await restarted.commitWorkspaceSwitch(stageNamedA.switchId);
    assert.equal(restarted.getSnapshot().records.some((r) => r.sessionId === "sid-b"), false, "Named A must not include post-capture pin B");
    assert.ok(restarted.getSnapshot().records.some((r) => r.sessionId === "sid-a" && r.place === "top"));

    const stageDraft = await restarted.stageWorkspaceSwitch({ targetKind: "automatic_draft" });
    await restarted.commitWorkspaceSwitch(stageDraft.switchId);
    assert.ok(restarted.getSnapshot().records.some((r) => r.sessionId === "sid-b" && r.pinOrder > 0), "automaticDraft must preserve pin B");

    // Crash recovery variant: pin C during beforeV1Write then crash before finalize -> recovery preserves dirty!
    const sC = saved(sessionRoot, "c.jsonl", "sid-c");
    let crashStore;
    crashStore = createSidebarOrganizationStore({
      agentDir,
      sessionRoot,
      workspacesFile,
      bootIdentity: "boot-3",
      testHooks: {
        async beforeV1Write() {
          const st = crashStore.getStatus();
          await crashStore.applyActions({
            boot: "boot-3",
            catalogId: crashStore.catalogId,
            workspaceId: st.workspaceId,
            activationGeneration: st.activationGeneration,
            actions: [{ action: "pin", target: sC, expectedRevision: 0 }],
          });
        },
        afterV1VerifyBeforeFinalize() {
          throw Object.assign(new Error("crash before finalize"), { code: "SIMULATED_CRASH" });
        },
      },
    });
    await crashStore.open();
    await assert.rejects(
      crashStore.saveNamedWorkspace({
        name: "Named A2",
        openMembers: [tabA],
        activeTabId: "tab-a",
      }),
      (error) => error?.code === "SIMULATED_CRASH",
    );

    const recovered = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-4" });
    const recoveredStatus = await recovered.open();
    assert.equal(recoveredStatus.status, "ready");
    assert.equal(recoveredStatus.recoveryReport.recoveredNamedSave.resolution, "finalized");
    assert.equal(recovered.getSnapshot().dirty, true, "recovery finalization must preserve dirty when edits happened after capture");
    assert.ok(recovered.getSnapshot().records.some((r) => r.sessionId === "sid-c" && r.pinOrder > 0));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Finding 1B: stageWorkspaceSwitch backedByUnchangedNamed compares normalized layout, hasLocalDraftsHint, and localDraftsDirty", async () => {
  const { root, agentDir, sessionRoot, projectDir, workspacesFile } = await makeFixture();
  try {
    const store = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-1" });
    await store.open();
    const st = store.getStatus();

    const s1 = saved(sessionRoot, "t1.jsonl", "sid-1");
    const sSettled = saved(sessionRoot, "settled.jsonl", "sid-settled");
    await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [
        { action: "unsettle", target: s1, expectedRevision: 0 },
        { action: "settle", target: sSettled, expectedRevision: 0 },
      ],
    });

    const tab1 = openMember("tab-1", projectDir, sessionRoot, "t1.jsonl", "sid-1");
    const tab2 = openMember("tab-2", projectDir, sessionRoot, "t2.jsonl", "sid-2");
    const tabSettled = openMember("tab-settled", projectDir, sessionRoot, "settled.jsonl", "sid-settled");

    const baseSave = await store.saveNamedWorkspace({
      name: "Named Layout",
      openMembers: [tab1, tabSettled],
      groups: [{ title: "Group 1", tabIds: ["tab-1", "tab-settled"] }],
      activeTabId: "tab-1",
      hasLocalDraftsHint: false,
    });
    assert.equal(baseSave.ok, true);

    // 1. Truly unchanged (including an unpinned Settled terminal that normalizes away): no duplicate draft.
    const unchangedStage = await store.stageWorkspaceSwitch({
      targetKind: "new_workspace",
      outgoingContext: {
        openMembers: [tab1, tabSettled],
        groups: [{ title: "Group 1", tabIds: ["tab-1", "tab-settled"] }],
        activeTabId: "tab-1",
        hasLocalDraftsHint: false,
      },
    });
    assert.equal(unchangedStage.willSaveAutomaticDraft, false, "truly unchanged named snapshot must not duplicate into automaticDraft");
    assert.equal(unchangedStage.preservedInNamedWorkspaceId, baseSave.workspace.id);
    await store.abortWorkspaceSwitch(unchangedStage.switchId);

    // 2. Changed openMembers (added tab2): must save automaticDraft!
    const changedMembers = await store.stageWorkspaceSwitch({
      targetKind: "new_workspace",
      outgoingContext: {
        openMembers: [tab1, tab2],
        groups: [{ title: "Group 1", tabIds: ["tab-1"] }],
        activeTabId: "tab-1",
        hasLocalDraftsHint: false,
      },
    });
    assert.equal(changedMembers.willSaveAutomaticDraft, true, "changed openMembers must trigger automaticDraft");
    assert.equal(changedMembers.preservedInNamedWorkspaceId, null);
    await store.abortWorkspaceSwitch(changedMembers.switchId);

    // 3. Changed groups: must save automaticDraft!
    const changedGroups = await store.stageWorkspaceSwitch({
      targetKind: "new_workspace",
      outgoingContext: {
        openMembers: [tab1],
        groups: [{ title: "Renamed Group", tabIds: ["tab-1"] }],
        activeTabId: "tab-1",
        hasLocalDraftsHint: false,
      },
    });
    assert.equal(changedGroups.willSaveAutomaticDraft, true, "changed groups must trigger automaticDraft");
    await store.abortWorkspaceSwitch(changedGroups.switchId);

    // 4. Changed activeTabId: must save automaticDraft!
    const changedActive = await store.stageWorkspaceSwitch({
      targetKind: "new_workspace",
      outgoingContext: {
        openMembers: [tab1],
        groups: [{ title: "Group 1", tabIds: ["tab-1"] }],
        activeTabId: null,
        hasLocalDraftsHint: false,
      },
    });
    assert.equal(changedActive.willSaveAutomaticDraft, true, "changed activeTabId must trigger automaticDraft");
    await store.abortWorkspaceSwitch(changedActive.switchId);

    // 5. Changed hasLocalDraftsHint (false -> true): must save automaticDraft!
    const changedDraftPresence = await store.stageWorkspaceSwitch({
      targetKind: "new_workspace",
      outgoingContext: {
        openMembers: [tab1],
        groups: [{ title: "Group 1", tabIds: ["tab-1"] }],
        activeTabId: "tab-1",
        hasLocalDraftsHint: true,
      },
    });
    assert.equal(changedDraftPresence.willSaveAutomaticDraft, true, "hasLocalDraftsHint change must trigger automaticDraft");
    await store.abortWorkspaceSwitch(changedDraftPresence.switchId);

    // 6. Named draft-only workspace with hasLocalDraftsHint: true:
    //    - Same presence & localDraftsDirty false/omitted -> unchanged (no duplicate draft)
    //    - Same presence & content-free localDraftsDirty: true -> changed (saves automaticDraft!)
    const draftSave = await store.saveNamedWorkspace({
      name: "Named Drafts",
      openMembers: [],
      groups: [],
      activeTabId: null,
      hasLocalDraftsHint: true,
    });
    const unchangedDrafts = await store.stageWorkspaceSwitch({
      targetKind: "new_workspace",
      outgoingContext: {
        openMembers: [],
        groups: [],
        activeTabId: null,
        hasLocalDraftsHint: true,
      },
    });
    assert.equal(unchangedDrafts.willSaveAutomaticDraft, false, "unchanged draft-only named workspace must not duplicate");
    assert.equal(unchangedDrafts.preservedInNamedWorkspaceId, draftSave.workspace.id);
    await store.abortWorkspaceSwitch(unchangedDrafts.switchId);

    const dirtyDraftsSamePresence = await store.stageWorkspaceSwitch({
      targetKind: "new_workspace",
      outgoingContext: {
        openMembers: [],
        groups: [],
        activeTabId: null,
        hasLocalDraftsHint: true,
        localDraftsDirty: true,
      },
    });
    assert.equal(dirtyDraftsSamePresence.willSaveAutomaticDraft, true, "localDraftsDirty: true must preserve changed drafts despite same presence");
    assert.equal(dirtyDraftsSamePresence.preservedInNamedWorkspaceId, null);
    await store.abortWorkspaceSwitch(dirtyDraftsSamePresence.switchId);

    // Non-boolean hints rejected cleanly.
    await assert.rejects(
      store.stageWorkspaceSwitch({
        targetKind: "new_workspace",
        outgoingContext: { localDraftsDirty: "yes" },
      }),
      (error) => error?.code === "INVALID_DRAFT_HINT",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Finding 2: explicit Unpin and Settle clears survive draft-only named save, switch away/back, and restart without restoring old pin/top on migration", async () => {
  const { root, agentDir, sessionRoot, workspacesFile } = await makeFixture();
  try {
    const store = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-1" });
    await store.open();
    const initial = store.getStatus();

    const sUnpinned = saved(sessionRoot, "unpinned.jsonl", "sid-unpinned");
    const sSettled = saved(sessionRoot, "settled.jsonl", "sid-settled");

    // Explicitly Unpin sUnpinned and explicitly Settle sSettled.
    await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: initial.workspaceId,
      activationGeneration: initial.activationGeneration,
      actions: [
        { action: "unpin", target: sUnpinned, expectedRevision: 0 },
        { action: "settle", target: sSettled, expectedRevision: 0 },
      ],
    });

    // Explicit clears / Settled rows alone must NOT make an empty workspace saveable!
    await assert.rejects(
      store.saveNamedWorkspace({ name: "Empty With Clears", openMembers: [], hasLocalDraftsHint: false }),
      (error) => error?.code === "WORKSPACE_EMPTY",
    );

    // Save named draft-only workspace.
    const draftNamed = await store.saveNamedWorkspace({
      name: "Draft Only With Clears",
      openMembers: [],
      hasLocalDraftsHint: true,
    });
    assert.equal(draftNamed.ok, true);
    assert.equal(draftNamed.workspace.v1Compatible, false);
    assert.equal(draftNamed.workspace.savedUnsettledCount, 0);
    assert.equal(draftNamed.workspace.pinCount, 0);

    // Switch away to Workspace B -> verify Settled rows were not copied into membership or excluded from B.
    const toB = await store.stageWorkspaceSwitch({ targetKind: "new_workspace" });
    await store.commitWorkspaceSwitch(toB.switchId);
    assert.deepEqual(
      store.isSavedConversationEligibleForSidebar(sSettled),
      { eligible: true, reason: "unassigned", activeRecord: null },
      "explicitly settled row in A must stay eligible in B",
    );
    assert.equal(store.getSnapshot().excludedSavedIdentities.length, 0);

    // Restart server and switch back to the draft-only named workspace.
    const restarted = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-2" });
    await restarted.open();
    const backToA = await restarted.stageWorkspaceSwitch({ targetKind: "named", targetId: draftNamed.workspace.id });
    const commitA = await restarted.commitWorkspaceSwitch(backToA.switchId);
    assert.equal(commitA.workspaceId, initial.workspaceId);
    assert.deepEqual(restarted.getSnapshot().records, [], "Settled rows and explicit clears must not appear as membership records");

    // Legacy migration offering old pin/top MUST NOT restore either clear!
    const mig = await restarted.applyMigrationBatch({
      boot: "boot-2",
      catalogId: restarted.catalogId,
      workspaceId: commitA.workspaceId,
      activationGeneration: commitA.activationGeneration,
      requireInitialWorkspace: true,
      items: [
        { target: sUnpinned, pinned: true },
        { target: sSettled, place: "top", pinned: true },
      ],
    });
    assert.equal(mig.ok, true);
    assert.equal(mig.committed, false, "migration must not restore cleared pin or cleared top");
    assert.equal(mig.results[0].status, "already_decided");
    assert.deepEqual(mig.results[0].skippedFields, ["pinOrder"]);
    assert.equal(mig.results[1].status, "already_decided");
    assert.deepEqual(mig.results[1].skippedFields, ["place", "pinOrder"]);
    assert.deepEqual(restarted.getSnapshot().records, []);

    // Partial clear: sUnpinned only cleared pinOrder (not place), so migration may fill place:"top" while keeping pinOrder:null!
    const migPartial = await restarted.applyMigrationBatch({
      boot: "boot-2",
      catalogId: restarted.catalogId,
      workspaceId: commitA.workspaceId,
      activationGeneration: commitA.activationGeneration,
      requireInitialWorkspace: true,
      items: [{ target: sUnpinned, place: "top", pinned: true }],
    });
    assert.equal(migPartial.committed, true);
    assert.deepEqual(migPartial.results[0].appliedFields, ["place"]);
    assert.deepEqual(migPartial.results[0].skippedFields, ["pinOrder"]);
    assert.equal(migPartial.results[0].record.place, "top");
    assert.equal(migPartial.results[0].record.pinOrder, null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Finding 3: beginShutdown drains admitted queued writes and multi-stage saves, forbids new admission, bounds deadline, and reports failures", async () => {
  const { root, agentDir, sessionRoot, projectDir, workspacesFile } = await makeFixture();
  try {
    // 1. Admitted applyActions + recordNewLiveConversation followed immediately by beginShutdown must drain cleanly.
    const store1 = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-1" });
    await store1.open();
    const st1 = store1.getStatus();
    const s1 = saved(sessionRoot, "drain-1.jsonl", "sid-d1");
    const live1 = issueTransientIdentity({ boot: "boot-1", tabId: "t-drain", createdAt: "c-d1", generation: 1 });

    const pAct = store1.applyActions({
      boot: "boot-1",
      catalogId: store1.catalogId,
      workspaceId: st1.workspaceId,
      activationGeneration: st1.activationGeneration,
      actions: [{ action: "pin", target: s1, expectedRevision: 0 }],
    });
    const pLive = store1.recordNewLiveConversation({ target: live1 });
    const shutdown1 = await store1.beginShutdown({ deadlineMs: 2_000 });
    const [resAct, resLive] = await Promise.all([pAct, pLive]);

    assert.equal(resAct.ok, true);
    assert.equal(resAct.committed, true);
    assert.equal(resLive.ok, true);
    assert.equal(resLive.committed, true);
    assert.equal(shutdown1.ok, true);
    assert.equal(shutdown1.drained, true);
    assert.equal(shutdown1.timedOut, false);
    assert.equal(shutdown1.errors.length, 0);

    // New admissions after beginShutdown must reject immediately.
    await assert.rejects(
      store1.recordNewLiveConversation({
        target: issueTransientIdentity({ boot: "boot-1", tabId: "t-after", createdAt: "c-after", generation: 1 }),
      }),
      (error) => error?.code === "STORE_SHUTTING_DOWN",
    );

    // Verify both drained writes persisted on disk.
    const verify1 = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-2" });
    await verify1.open();
    assert.ok(verify1.getSnapshot().records.some((r) => r.sessionId === "sid-d1" && r.pinOrder === 1));
    assert.ok(verify1.getSnapshot().records.some((r) => r.token === live1.token && r.place === "top"));

    // 2. Multi-stage saveNamedWorkspace paused in beforeV1Write drains through Phase 3 on beginShutdown.
    let enteredBeforeV1;
    const enteredPromise = new Promise((resolve) => { enteredBeforeV1 = resolve; });
    let releaseBeforeV1;
    const releasePromise = new Promise((resolve) => { releaseBeforeV1 = resolve; });

    const store2 = createSidebarOrganizationStore({
      agentDir,
      sessionRoot,
      workspacesFile,
      bootIdentity: "boot-2",
      testHooks: {
        async beforeV1Write() {
          enteredBeforeV1();
          await releasePromise;
        },
      },
    });
    await store2.open();
    const pSave = store2.saveNamedWorkspace({
      name: "MultiStage Drain",
      openMembers: [openMember("tab-ms", projectDir, sessionRoot, "drain-1.jsonl", "sid-d1")],
    });
    await enteredPromise;
    const pShut2 = store2.beginShutdown({ deadlineMs: 2_000 });
    // New writes rejected while draining.
    await assert.rejects(
      store2.applyActions({
        boot: "boot-2",
        catalogId: store2.catalogId,
        workspaceId: store2.getStatus().workspaceId,
        activationGeneration: store2.getStatus().activationGeneration,
        actions: [{ action: "unsettle", target: s1, expectedRevision: 1 }],
      }),
      (error) => error?.code === "STORE_SHUTTING_DOWN",
    );
    releaseBeforeV1();
    const [saveRes, shut2] = await Promise.all([pSave, pShut2]);
    assert.equal(saveRes.ok, true);
    assert.equal(shut2.ok, true);
    assert.equal(shut2.drained, true);
    assert.equal(shut2.errors.length, 0);

    // 3. Bounded deadline timeout when admitted multi-stage save stalls past deadlineMs.
    let enteredStall;
    const enteredStallPromise = new Promise((resolve) => { enteredStall = resolve; });
    let releaseStall;
    const releaseStallPromise = new Promise((resolve) => { releaseStall = resolve; });
    const store3 = createSidebarOrganizationStore({
      agentDir,
      sessionRoot,
      workspacesFile,
      bootIdentity: "boot-3",
      testHooks: {
        async beforeV1Write() {
          enteredStall();
          await releaseStallPromise;
        },
      },
    });
    await store3.open();
    const pStalled = store3.saveNamedWorkspace({
      name: "Stalled Save",
      openMembers: [openMember("tab-stall", projectDir, sessionRoot, "drain-1.jsonl", "sid-d1")],
    });
    await enteredStallPromise;
    const started = Date.now();
    const shut3 = await store3.beginShutdown({ deadlineMs: 40 });
    const elapsed = Date.now() - started;
    assert.equal(shut3.ok, false);
    assert.equal(shut3.drained, false);
    assert.equal(shut3.timedOut, true);
    assert.ok(elapsed < 1_000, `shutdown deadline must be bounded (elapsed ${elapsed}ms)`);
    releaseStall();
    await pStalled;

    // 4. Admitted write failure is accurately reported in beginShutdown errors and ok: false.
    const failingFs = {
      ...fsPromises,
      async rename(src, dst) {
        if (dst === path.resolve(store1.storageFile)) {
          throw Object.assign(new Error("EIO write fail"), { code: "EIO" });
        }
        return fsPromises.rename(src, dst);
      },
    };
    const store4 = createSidebarOrganizationStore({
      agentDir,
      sessionRoot,
      workspacesFile,
      bootIdentity: "boot-4",
      fsOps: failingFs,
    });
    await store4.open();
    const st4 = store4.getStatus();
    const pFail = store4.applyActions({
      boot: "boot-4",
      catalogId: store4.catalogId,
      workspaceId: st4.workspaceId,
      activationGeneration: st4.activationGeneration,
      actions: [{ action: "unsettle", target: saved(sessionRoot, "fail.jsonl", "sid-fail"), expectedRevision: 0 }],
    });
    const shut4 = await store4.beginShutdown({ deadlineMs: 2_000 });
    await assert.rejects(pFail, (error) => error?.code === "EIO");
    assert.equal(shut4.ok, false);
    assert.equal(shut4.drained, true);
    assert.equal(shut4.timedOut, false);
    assert.equal(shut4.errors.length, 1);
    assert.equal(shut4.errors[0]?.code, "EIO");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Finding 4: deep persisted shape validation rejects corrupt snapshots, layout, and staged states BEFORE recovery without modifying disk", async () => {
  const { root, agentDir, sessionRoot, projectDir, workspacesFile } = await makeFixture();
  try {
    const seed = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-1" });
    await seed.open();
    const savedWs = await seed.saveNamedWorkspace({
      name: "Valid Seed",
      openMembers: [openMember("tab-1", projectDir, sessionRoot, "seed.jsonl", "sid-seed")],
      groups: [{ title: "G1", tabIds: ["tab-1"] }],
      activeTabId: "tab-1",
    });
    const validDiskState = JSON.parse(await readFile(seed.storageFile, "utf8"));
    const namedId = savedWs.workspace.id;

    const corruptCases = [
      {
        label: "named snapshot openMembers: [null]",
        mutate(doc) {
          doc.namedWorkspaces[namedId].snapshot.openMembers = [null];
        },
      },
      {
        label: "named snapshot group referencing nonexistent tabId",
        mutate(doc) {
          doc.namedWorkspaces[namedId].snapshot.groups = [{ title: "Bad", tabIds: ["missing-tab"] }];
        },
      },
      {
        label: "named snapshot activeTabId not in openMembers",
        mutate(doc) {
          doc.namedWorkspaces[namedId].snapshot.activeTabId = "ghost-tab";
        },
      },
      {
        label: "activeWorkingCopy openMembers: [null]",
        mutate(doc) {
          doc.activeWorkingCopy.openMembers = [null];
        },
      },
      {
        label: "activeWorkingCopy activeTabId not in openMembers",
        mutate(doc) {
          doc.activeWorkingCopy.activeTabId = "ghost-active";
        },
      },
      {
        label: "pendingNamedSave with corrupt stagedRecord openMembers:[null] before recovery",
        mutate(doc) {
          const badRecord = structuredClone(doc.namedWorkspaces[namedId]);
          badRecord.snapshot.openMembers = [null];
          doc.pendingNamedSave = {
            operation: "upsert_v1",
            workspaceId: namedId,
            revisionId: badRecord.revisionId,
            name: badRecord.name,
            savedAt: badRecord.savedAt,
            v1Compatible: true,
            v1Digest: badRecord.v1Digest,
            stagedRecord: badRecord,
            previousRecord: null,
            startedAt: badRecord.savedAt,
          };
        },
      },
      {
        label: "pendingNamedSave with unknown operation before recovery",
        mutate(doc) {
          const rec = structuredClone(doc.namedWorkspaces[namedId]);
          doc.pendingNamedSave = {
            operation: "unknown_op",
            workspaceId: namedId,
            revisionId: rec.revisionId,
            name: rec.name,
            savedAt: rec.savedAt,
            v1Compatible: true,
            v1Digest: rec.v1Digest,
            stagedRecord: rec,
            previousRecord: null,
          };
        },
      },
      {
        label: "pendingSwitch with corrupt stagedDestination openMembers:[null] before recovery",
        mutate(doc) {
          doc.pendingSwitch = {
            switchId: "sw-corrupt",
            startedAt: doc.activeWorkingCopy.updatedAt,
            fromWorkspaceId: doc.activeWorkspaceId,
            fromActivationGeneration: doc.activationGeneration,
            toTargetKind: "new_workspace",
            toTargetId: null,
            toRevisionId: null,
            phase: "staged",
            stagedDestination: {
              targetKind: "new_workspace",
              workspaceId: "ws-dest",
              name: "Dest",
              savedAt: doc.activeWorkingCopy.updatedAt,
              revisionId: null,
              sourceNamedWorkspaceId: null,
              sourceNamedRevisionId: null,
              legacyV1Only: false,
              hasLocalDraftsHint: false,
              records: {},
              openMembers: [null],
              groups: [],
              activeTabId: null,
            },
            stagedAutomaticDraft: null,
            previousAutomaticDraft: null,
          };
        },
      },
      {
        label: "explicitClears entry with neither placeCleared nor pinCleared",
        mutate(doc) {
          const key = `saved:sid-seed\u0000${path.join(sessionRoot, "seed.jsonl")}`;
          doc.activeWorkingCopy.explicitClears = {
            [key]: {
              kind: "saved",
              sessionId: "sid-seed",
              path: path.join(sessionRoot, "seed.jsonl"),
              pathKey: path.join(sessionRoot, "seed.jsonl"),
              placeCleared: false,
              pinCleared: false,
            },
          };
        },
      },
    ];

    for (const testCase of corruptCases) {
      const mutated = structuredClone(validDiskState);
      testCase.mutate(mutated);
      const rawBytes = `${JSON.stringify(mutated, null, 2)}\n`;
      await writeFile(seed.storageFile, rawBytes, "utf8");

      const reader = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-check" });
      const status = await reader.open();
      assert.equal(status.status, "degraded", `case "${testCase.label}" must degrade`);
      assert.equal(status.readOnly, true, `case "${testCase.label}" must be read-only`);
      assert.equal(status.errorCode, "CORRUPT_STORE", `case "${testCase.label}" must report CORRUPT_STORE`);
      assert.equal(status.recoveryReport, null, `case "${testCase.label}" must reject BEFORE recovery`);
      assert.equal(await readFile(seed.storageFile, "utf8"), rawBytes, `case "${testCase.label}" must not modify disk file`);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Finding 5: hidden/unverified targets never leak promotedTo, currentState, or record across actions, Undo, and migration while preserving valid conflicts", async () => {
  const { root, agentDir, sessionRoot } = await makeFixture();
  try {
    const store = createSidebarOrganizationStore({ agentDir, sessionRoot, bootIdentity: "boot-1" });
    await store.open();
    const st = store.getStatus();

    const live = issueTransientIdentity({ boot: "boot-1", tabId: "t-hid", createdAt: "c-hid", generation: 1 });
    const sHidden = saved(sessionRoot, "hidden-secret.jsonl", "sid-hidden-secret");
    const sVisible = saved(sessionRoot, "visible.jsonl", "sid-visible");

    await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [
        { action: "pin", target: live, expectedRevision: 0 },
        { action: "pin", target: sVisible, expectedRevision: 0 },
      ],
    });
    await store.promoteTransientToSaved({ transient: live, saved: sHidden });

    // 1. Old transient promoted to hidden saved target: verifyTarget runs BEFORE returning promotedTo/currentState.
    const verifiedTargets = [];
    const hiddenPromoRes = await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      verifyTarget: (target) => {
        verifiedTargets.push(target);
        if (target.kind === "saved" && target.sessionId === "sid-hidden-secret") {
          return { ok: false, code: "TARGET_UNAVAILABLE", message: "Hidden folder" };
        }
        return { ok: true };
      },
      actions: [{ action: "unpin", target: live, expectedRevision: 1 }],
    });
    assert.equal(hiddenPromoRes.statusCode, 409);
    assert.ok(verifiedTargets.some((t) => t.kind === "saved" && t.sessionId === "sid-hidden-secret"), "verifyTarget must be invoked on promoted saved target");
    assert.equal(hiddenPromoRes.results[0].promotedTo, undefined, "hidden promotion conflict must never expose promotedTo");
    assert.equal(hiddenPromoRes.results[0].currentState, null, "hidden promotion conflict must never expose currentState");
    assert.equal(hiddenPromoRes.results[0].record, undefined);

    // Same via hiddenPathKeys without verifyTarget.
    const hiddenPromoByPath = await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      hiddenPathKeys: [sHidden.path],
      actions: [{ action: "unpin", target: live, expectedRevision: 1 }],
    });
    assert.equal(hiddenPromoByPath.results[0].promotedTo, undefined);
    assert.equal(hiddenPromoByPath.results[0].currentState, null);

    // Valid promotion conflict (visible target) still returns promotedTo and currentState.
    const validPromoRes = await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      verifyTarget: () => ({ ok: true }),
      actions: [{ action: "unpin", target: live, expectedRevision: 1 }],
    });
    assert.equal(validPromoRes.statusCode, 409);
    assert.equal(validPromoRes.results[0].code, "IDENTITY_PROMOTED");
    assert.equal(validPromoRes.results[0].promotedTo.sessionId, "sid-hidden-secret");
    assert.equal(validPromoRes.results[0].currentState.pinOrder, 1);

    // 2. Failed saved verification in applyActions must NOT return stored record in currentState!
    const failedVerifySaved = await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      verifyTarget: () => ({ ok: false, code: "TARGET_UNAVAILABLE", message: "Unavailable" }),
      actions: [{ action: "unpin", target: sHidden, expectedRevision: 0 }],
    });
    assert.equal(failedVerifySaved.statusCode, 409);
    assert.equal(failedVerifySaved.results[0].currentState, null, "failed saved verification must not expose stored record");
    assert.equal(failedVerifySaved.results[0].record, undefined);

    // Valid revision conflict on visible target still returns currentState.
    const validRevConflict = await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      verifyTarget: () => ({ ok: true }),
      actions: [{ action: "unpin", target: sVisible, expectedRevision: 0 }],
    });
    assert.equal(validRevConflict.statusCode, 409);
    assert.equal(validRevConflict.results[0].code, "REVISION_CONFLICT");
    assert.equal(validRevConflict.results[0].currentState.pinOrder, 2);

    // 3. Undo on hidden/unverified AND superseded saved conversation must NOT expose currentState!
    const closed = await store.recordCloseSettlement({ targets: [sHidden], reason: "close" });
    const ticket = closed.undoTickets[0];
    await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{ action: "pin", target: sHidden, expectedRevision: ticket.postCloseRevision }],
    });

    const hiddenUndoValidate = await store.validateUndoReopen({
      undoTicket: ticket,
      verifyIdentity: () => ({ ok: false, code: "TARGET_UNAVAILABLE", message: "Hidden" }),
    });
    assert.equal(hiddenUndoValidate.ok, false);
    assert.equal(hiddenUndoValidate.code, "TARGET_UNAVAILABLE", "verifyIdentity must run before UNDO_SUPERSEDED");
    assert.equal(hiddenUndoValidate.currentState, undefined, "failed Undo verification must never expose currentState");
    assert.equal(hiddenUndoValidate.ticket, undefined);

    await assert.rejects(
      store.commitUndoReopen({
        undoTicket: ticket,
        reopenedTarget: sHidden,
        verifyIdentity: () => ({ ok: false, code: "TARGET_UNAVAILABLE", message: "Hidden" }),
      }),
      (error) => error?.code === "TARGET_UNAVAILABLE" && error?.currentState === undefined,
    );

    const hiddenUndoByPath = await store.validateUndoReopen({
      undoTicket: ticket,
      hiddenPathKeys: [sHidden.path],
    });
    assert.equal(hiddenUndoByPath.ok, false);
    assert.equal(hiddenUndoByPath.currentState, undefined);

    // Valid superseded Undo (visible target) still returns UNDO_SUPERSEDED with currentState.
    const validSupersededUndo = await store.validateUndoReopen({
      undoTicket: ticket,
      verifyIdentity: () => ({ ok: true }),
    });
    assert.equal(validSupersededUndo.ok, false);
    assert.equal(validSupersededUndo.code, "UNDO_SUPERSEDED");
    assert.ok(validSupersededUndo.currentState && validSupersededUndo.currentState.pinOrder > 0);

    // 4. Migration on hidden saved target or promoted transient never leaks record/currentState/promotedTo.
    const migHidden = await store.applyMigrationBatch({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      hiddenPathKeys: [sHidden.path],
      items: [
        { target: sHidden, place: "top", pinned: true },
        { target: live, place: "top", pinned: true },
      ],
    });
    assert.equal(migHidden.committed, false);
    for (const r of migHidden.results) {
      assert.equal(r.ok, false);
      assert.equal(r.status, "deferred");
      assert.equal(r.record, undefined);
      assert.equal(r.currentState, undefined);
      assert.equal(r.promotedTo, undefined);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Finding 6: uncertain v1 write and uncertain v1 removal retain pendingNamedSave, do not expose changed descriptor as legacy, and recover after restart", async () => {
  const { root, agentDir, sessionRoot, projectDir, workspacesFile } = await makeFixture();
  try {
    const s1 = saved(sessionRoot, "w1.jsonl", "sid-w1");
    let remainingV1ReadFailures = 0;
    const flakyFs = {
      ...fsPromises,
      async readFile(filePath, encoding) {
        if (path.resolve(filePath) === path.resolve(workspacesFile) && remainingV1ReadFailures > 0) {
          remainingV1ReadFailures -= 1;
          throw Object.assign(new Error("EIO transient v1 read failure"), { code: "EIO" });
        }
        return fsPromises.readFile(filePath, encoding);
      },
    };

    const store = createSidebarOrganizationStore({
      agentDir,
      sessionRoot,
      workspacesFile,
      bootIdentity: "boot-1",
      fsOps: flakyFs,
      testHooks: {
        afterV1WriteBeforeVerify() {
          // Induce 2 consecutive readFile failures on v1 (1st fails Phase 2 verify, 2nd fails catch verify).
          remainingV1ReadFailures = 2;
        },
      },
    });
    await store.open();
    const st = store.getStatus();
    await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{ action: "pin", target: s1, expectedRevision: 0 }],
    });

    // Seed initial v1-compatible named workspace cleanly (override hook with 0 failures first? No: use a separate clean store for seed).
    const cleanSeed = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-1" });
    await cleanSeed.open();
    const initialSave = await cleanSeed.saveNamedWorkspace({
      name: "Flaky WS",
      openMembers: [openMember("tab-1", projectDir, sessionRoot, "w1.jsonl", "sid-w1")],
    });
    assert.equal(initialSave.ok, true);

    // Re-open flaky store, overwrite "Flaky WS" with 2 tabs -> 2 readFile failures on v1 leave outcome unknown!
    await store.open();
    await assert.rejects(
      store.saveNamedWorkspace({
        name: "Flaky WS",
        overwrite: true,
        openMembers: [
          openMember("tab-1", projectDir, sessionRoot, "w1.jsonl", "sid-w1"),
          openMember("tab-2", projectDir, sessionRoot, "w2.jsonl", "sid-w2"),
        ],
      }),
      (error) => error?.code === "WORKSPACE_V1_VERIFY_FAILED",
    );
    assert.equal(remainingV1ReadFailures, 0, "both v1 readFile failures must have been consumed");

    // 1. pendingNamedSave MUST still be retained on disk!
    const rawAfterUncertainWrite = JSON.parse(await readFile(store.storageFile, "utf8"));
    assert.ok(rawAfterUncertainWrite.pendingNamedSave, "unknown v1 write outcome must retain pendingNamedSave on disk");
    assert.equal(rawAfterUncertainWrite.pendingNamedSave.operation, "upsert_v1");

    // 2. listAllWorkspaces BEFORE restart must NOT expose the changed v1 descriptor as legacy!
    const listBeforeRestart = await store.listAllWorkspaces();
    assert.equal(
      listBeforeRestart.workspaces.some((w) => w.id === initialSave.workspace.id && (w.legacyV1Only || w.v1ChangedExternally)),
      false,
      "changed v1 descriptor must not be exposed as legacy while pendingNamedSave awaits recovery",
    );

    // 3. Restart #1 while v1 STILL fails to read -> degrades without clearing pendingNamedSave.
    const stillUnreadableFs = {
      ...fsPromises,
      async readFile(filePath, encoding) {
        if (path.resolve(filePath) === path.resolve(workspacesFile)) {
          throw Object.assign(new Error("EIO still unreadable"), { code: "EIO" });
        }
        return fsPromises.readFile(filePath, encoding);
      },
    };
    const degradedRestart = createSidebarOrganizationStore({
      agentDir,
      sessionRoot,
      workspacesFile,
      bootIdentity: "boot-2",
      fsOps: stillUnreadableFs,
    });
    const degradedStatus = await degradedRestart.open();
    assert.equal(degradedStatus.status, "degraded");
    assert.ok(JSON.parse(await readFile(store.storageFile, "utf8")).pendingNamedSave, "failed recovery must retain pendingNamedSave");

    // 4. Restart #2 when v1 is readable again -> retries recovery and finalizes the exact revision!
    const recovered = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-3" });
    const recoveredStatus = await recovered.open();
    assert.equal(recoveredStatus.status, "ready");
    assert.equal(recoveredStatus.recoveryReport.recoveredNamedSave.resolution, "finalized");
    const listAfterRecovery = await recovered.listAllWorkspaces();
    const wsAfter = listAfterRecovery.workspaces.find((w) => w.id === initialSave.workspace.id);
    assert.ok(wsAfter);
    assert.equal(wsAfter.tabCount, 2);
    assert.equal(wsAfter.hasScopedSidebar, true);
    assert.equal(wsAfter.legacyV1Only, false);

    // 5. Uncertain v1 REMOVAL: overwrite v1-compatible "Flaky WS" with 32 tabs (needsV1Removal: true) + 2 readFile failures!
    let remainingRemovalReadFailures = 0;
    const flakyRemovalFs = {
      ...fsPromises,
      async readFile(filePath, encoding) {
        if (path.resolve(filePath) === path.resolve(workspacesFile) && remainingRemovalReadFailures > 0) {
          remainingRemovalReadFailures -= 1;
          throw Object.assign(new Error("EIO transient removal read failure"), { code: "EIO" });
        }
        return fsPromises.readFile(filePath, encoding);
      },
    };
    const removalStore = createSidebarOrganizationStore({
      agentDir,
      sessionRoot,
      workspacesFile,
      bootIdentity: "boot-4",
      fsOps: flakyRemovalFs,
      testHooks: {
        afterV1WriteBeforeVerify() {
          remainingRemovalReadFailures = 2;
        },
      },
    });
    await removalStore.open();
    const thirtyTwo = Array.from({ length: WEBUI_WORKSPACE_TAB_LIMIT + 2 }, (_, idx) =>
      openMember(`big-${idx}`, projectDir, sessionRoot, `big-${idx}.jsonl`, `sid-big-${idx}`));
    await assert.rejects(
      removalStore.saveNamedWorkspace({
        name: "Flaky WS",
        overwrite: true,
        openMembers: thirtyTwo,
      }),
      (error) => error?.code === "WORKSPACE_V1_VERIFY_FAILED",
    );
    assert.equal(remainingRemovalReadFailures, 0);

    const rawAfterUncertainRemoval = JSON.parse(await readFile(removalStore.storageFile, "utf8"));
    assert.ok(rawAfterUncertainRemoval.pendingNamedSave, "uncertain v1 removal must retain pendingNamedSave on disk");
    assert.equal(rawAfterUncertainRemoval.pendingNamedSave.operation, "remove_v1");

    const recoveredRemoval = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-5" });
    const removalStatus = await recoveredRemoval.open();
    assert.equal(removalStatus.status, "ready");
    assert.equal(removalStatus.recoveryReport.recoveredNamedSave.resolution, "finalized");
    const listAfterRemovalRecovery = await recoveredRemoval.listAllWorkspaces();
    const wsRemoved = listAfterRemovalRecovery.workspaces.find((w) => w.id === initialSave.workspace.id);
    assert.ok(wsRemoved);
    assert.equal(wsRemoved.v1Compatible, false);
    assert.equal(wsRemoved.tabCount, 32);
    assert.equal(wsRemoved.hasScopedSidebar, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Finding 7: commitUndoReopen keeps ticket valid after atomic rename failure for retry while preventing duplicate concurrent commits", async () => {
  const { root, agentDir, sessionRoot } = await makeFixture();
  try {
    let failNextRename = false;
    let storagePathRef = null;
    const flakyFs = {
      ...fsPromises,
      async rename(src, dst) {
        if (failNextRename && storagePathRef && path.resolve(dst) === path.resolve(storagePathRef)) {
          failNextRename = false;
          throw Object.assign(new Error("EIO injected rename failure"), { code: "EIO" });
        }
        return fsPromises.rename(src, dst);
      },
    };

    const store = createSidebarOrganizationStore({
      agentDir,
      sessionRoot,
      bootIdentity: "boot-1",
      fsOps: flakyFs,
    });
    storagePathRef = store.storageFile;
    await store.open();
    const st = store.getStatus();
    const s1 = saved(sessionRoot, "undo-retry.jsonl", "sid-undo-retry");

    const pinned = await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{ action: "pin", target: s1, expectedRevision: 0 }],
    });
    const closed = await store.recordCloseSettlement({ targets: [s1], reason: "close" });
    const ticket = closed.undoTickets[0];

    // 1. Inject rename failure during commitUndoReopen -> must reject AND keep ticket valid for retry!
    failNextRename = true;
    await assert.rejects(
      store.commitUndoReopen({ undoTicket: ticket, reopenedTarget: s1 }),
      (error) => error?.code === "EIO",
    );

    const stillValid = await store.validateUndoReopen({ undoTicket: ticket });
    assert.equal(stillValid.ok, true, "failed atomic rename must not consume Undo ticket");

    // 2. Concurrent commitUndoReopen retries on the same ticket -> exactly ONE succeeds, the other rejects UNDO_UNAVAILABLE!
    const [first, second] = await Promise.allSettled([
      store.commitUndoReopen({ undoTicket: ticket, reopenedTarget: s1 }),
      store.commitUndoReopen({ undoTicket: ticket, reopenedTarget: s1 }),
    ]);
    const fulfilled = [first, second].filter((r) => r.status === "fulfilled");
    const rejected = [first, second].filter((r) => r.status === "rejected");
    assert.equal(fulfilled.length, 1, "exactly one concurrent commitUndoReopen must succeed");
    assert.equal(rejected.length, 1, "duplicate concurrent commitUndoReopen must be rejected");
    assert.equal(fulfilled[0].value.record.pinOrder, pinned.results[0].record.pinOrder);
    assert.equal(rejected[0].reason?.code, "UNDO_UNAVAILABLE");

    // Ticket is now consumed.
    const afterConsume = await store.validateUndoReopen({ undoTicket: ticket });
    assert.equal(afterConsume.ok, false);
    assert.equal(afterConsume.code, "UNDO_UNAVAILABLE");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Sol R2-1: real legacy v1 stage -> commit -> restart works for path-only and blank tabs while preserving safeguards and corruption checks", async () => {
  const { root, agentDir, sessionRoot, projectDir, workspacesFile } = await makeFixture();
  try {
    const store = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-1" });
    await store.open();

    // Seed a real legacy v1 path-only workspace (sessionFile without sessionId)
    // and a real legacy v1 blank workspace (no sessionFile, no sessionId).
    const legacyPathOnlyWs = await saveWebuiWorkspace({
      name: "Legacy Path Only",
      tabs: [
        {
          id: "leg-path-1",
          title: "Legacy Tab",
          titleSource: "explicit",
          cwd: projectDir,
          conversationStarted: true,
          sessionFile: path.join(sessionRoot, "legacy-path.jsonl"),
        },
      ],
      groups: [{ title: "Legacy Group", tabIds: ["leg-path-1"] }],
      activeTabId: "leg-path-1",
    }, workspacesFile);

    const legacyBlankWs = await saveWebuiWorkspace({
      name: "Legacy Blank",
      tabs: [
        {
          id: "leg-blank-1",
          title: "Blank Tab",
          titleSource: "default",
          cwd: projectDir,
          conversationStarted: false,
        },
      ],
      activeTabId: "leg-blank-1",
    }, workspacesFile);

    const legacyMixedWs = await saveWebuiWorkspace({
      name: "Legacy Mixed",
      tabs: [
        {
          id: "mix-path",
          title: "Mixed Path",
          titleSource: "explicit",
          cwd: projectDir,
          conversationStarted: true,
          sessionFile: path.join(sessionRoot, "mixed-path.jsonl"),
        },
        {
          id: "mix-blank",
          title: "Mixed Blank",
          titleSource: "default",
          cwd: projectDir,
          conversationStarted: false,
        },
      ],
      groups: [{ title: "Both", tabIds: ["mix-path", "mix-blank"] }],
      activeTabId: "mix-path",
    }, workspacesFile);

    // 1. Path-only legacy v1: stage -> commit -> restart.
    const stagePath = await store.stageWorkspaceSwitch({
      targetKind: "named",
      targetId: legacyPathOnlyWs.workspace.id,
    });
    assert.equal(stagePath.destination.legacyV1Only, true);
    assert.equal(stagePath.destination.openMembers[0].legacyPathOnly, true);
    assert.deepEqual(stagePath.destination.records, {});

    const commitPath = await store.commitWorkspaceSwitch(stagePath.switchId);
    assert.equal(commitPath.ok, true);
    assert.equal(commitPath.workspaceId, legacyPathOnlyWs.workspace.id);
    assert.equal(commitPath.destination.openMembers[0].legacyPathOnly, true);
    assert.deepEqual(store.getSnapshot().records, [], "legacy path-only commit must not rebind private records");

    const diskAfterPath = JSON.parse(await readFile(store.storageFile, "utf8"));
    assert.equal(diskAfterPath.activeWorkingCopy.openMembers[0].legacyPathOnly, true);
    assert.equal(diskAfterPath.activeWorkingCopy.sourceNamedWorkspaceId, null);
    assert.equal(diskAfterPath.activeWorkingCopy.sourceNamedRevisionId, null);

    const restartPath = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-2" });
    const statusPath = await restartPath.open();
    assert.equal(statusPath.status, "ready", "restart after legacy path-only commit must not degrade");
    assert.equal(statusPath.readOnly, false);
    assert.equal(statusPath.workspaceId, legacyPathOnlyWs.workspace.id);
    assert.deepEqual(restartPath.getSnapshot().records, []);

    // Path-only open member must NEVER rebind to private saved or transient metadata.
    const verifiedAtSamePath = saved(sessionRoot, "legacy-path.jsonl", "sid-real");
    await restartPath.applyActions({
      boot: "boot-2",
      catalogId: restartPath.catalogId,
      workspaceId: statusPath.workspaceId,
      activationGeneration: statusPath.activationGeneration,
      actions: [{ action: "settle", target: verifiedAtSamePath, expectedRevision: 0 }],
    });
    const forgedSnapshot = captureWorkspaceSnapshot({
      workingCopy: {
        workspaceId: statusPath.workspaceId,
        records: {
          "transient:tok-stolen": {
            kind: "transient",
            token: "tok-stolen",
            boot: "boot-2",
            tabId: "leg-path-1",
            createdAt: "c1",
            generation: 1,
            place: "settled",
            pinOrder: null,
            revision: 1,
          },
        },
      },
      openMembers: [
        {
          id: "leg-path-1",
          cwd: projectDir,
          conversationStarted: true,
          sessionFile: path.join(sessionRoot, "legacy-path.jsonl"),
          liveToken: "tok-stolen",
          legacyPathOnly: true,
        },
      ],
    });
    assert.equal(forgedSnapshot.openMembers.length, 1, "path-only member must not match settled transient record via liveToken");
    assert.equal(forgedSnapshot.openMembers[0].liveToken, undefined, "normalizeScopedOpenMember must strip liveToken from path-only member");
    assert.equal(forgedSnapshot.openMembers[0].legacyPathOnly, true);
    assert.equal(forgedSnapshot.openMemberKeys.length, 0, "path-only member must never produce a private metadata record key");

    const normalizedPathOnly = normalizeScopedOpenMember({
      id: "leg-norm",
      cwd: projectDir,
      conversationStarted: true,
      sessionFile: path.join(sessionRoot, "legacy-path.jsonl"),
      liveToken: "tok-forged",
    });
    assert.equal(normalizedPathOnly.liveToken, undefined);
    assert.equal(normalizedPathOnly.legacyPathOnly, true);

    // 2. Blank legacy v1: stage -> commit -> restart.
    const stageBlank = await restartPath.stageWorkspaceSwitch({
      targetKind: "named",
      targetId: legacyBlankWs.workspace.id,
    });
    assert.equal(stageBlank.destination.legacyV1Only, true);
    assert.equal(stageBlank.destination.openMembers[0].legacyPathOnly, false);

    const commitBlank = await restartPath.commitWorkspaceSwitch(stageBlank.switchId);
    assert.equal(commitBlank.ok, true);
    assert.equal(commitBlank.workspaceId, legacyBlankWs.workspace.id);
    assert.equal(commitBlank.destination.openMembers[0].legacyPathOnly, false);

    const diskAfterBlank = JSON.parse(await readFile(store.storageFile, "utf8"));
    assert.equal(diskAfterBlank.activeWorkingCopy.openMembers[0].legacyPathOnly, false);

    const restartBlank = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-3" });
    const statusBlank = await restartBlank.open();
    assert.equal(statusBlank.status, "ready", "restart after legacy blank commit must not degrade");
    assert.equal(statusBlank.readOnly, false);
    assert.equal(statusBlank.workspaceId, legacyBlankWs.workspace.id);

    // 3. Mixed (path-only + blank) legacy v1: stage -> commit -> switch away to automaticDraft -> switch back -> restart.
    const stageMixed = await restartBlank.stageWorkspaceSwitch({
      targetKind: "named",
      targetId: legacyMixedWs.workspace.id,
    });
    const commitMixed = await restartBlank.commitWorkspaceSwitch(stageMixed.switchId);
    assert.equal(commitMixed.ok, true);
    assert.equal(commitMixed.destination.openMembers[0].legacyPathOnly, true);
    assert.equal(commitMixed.destination.openMembers[1].legacyPathOnly, false);

    const stageAway = await restartBlank.stageWorkspaceSwitch({ targetKind: "new_workspace" });
    assert.equal(stageAway.willSaveAutomaticDraft, true);
    await restartBlank.commitWorkspaceSwitch(stageAway.switchId);

    const stageBackToDraft = await restartBlank.stageWorkspaceSwitch({ targetKind: "automatic_draft" });
    const commitBackToDraft = await restartBlank.commitWorkspaceSwitch(stageBackToDraft.switchId);
    assert.equal(commitBackToDraft.destination.openMembers[0].legacyPathOnly, true);
    assert.equal(commitBackToDraft.destination.openMembers[0].sessionId, undefined);

    const restartMixed = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-4" });
    const statusMixed = await restartMixed.open();
    assert.equal(statusMixed.status, "ready");
    assert.equal(statusMixed.workspaceId, legacyMixedWs.workspace.id);

    // 4. Corruption checks for legacyPathOnly markers and path-only safeguards must remain strict.
    const validDisk = JSON.parse(await readFile(store.storageFile, "utf8"));
    const corruptLegacyCases = [
      {
        label: "non-boolean legacyPathOnly string",
        mutate(doc) {
          doc.activeWorkingCopy.openMembers = [
            {
              id: "bad-1",
              cwd: projectDir,
              conversationStarted: true,
              sessionFile: path.join(sessionRoot, "legacy-path.jsonl"),
              legacyPathOnly: "true",
            },
          ];
          doc.activeWorkingCopy.groups = [];
          doc.activeWorkingCopy.activeTabId = "bad-1";
        },
      },
      {
        label: "contradictory legacyPathOnly: false on path-only member",
        mutate(doc) {
          doc.activeWorkingCopy.openMembers = [
            {
              id: "bad-2",
              cwd: projectDir,
              conversationStarted: true,
              sessionFile: path.join(sessionRoot, "legacy-path.jsonl"),
              legacyPathOnly: false,
            },
          ];
          doc.activeWorkingCopy.groups = [];
          doc.activeWorkingCopy.activeTabId = "bad-2";
        },
      },
      {
        label: "contradictory legacyPathOnly: true on verified member with sessionId",
        mutate(doc) {
          doc.activeWorkingCopy.openMembers = [
            {
              id: "bad-3",
              cwd: projectDir,
              conversationStarted: true,
              sessionFile: path.join(sessionRoot, "legacy-path.jsonl"),
              sessionId: "sid-verified",
              legacyPathOnly: true,
            },
          ];
          doc.activeWorkingCopy.groups = [];
          doc.activeWorkingCopy.activeTabId = "bad-3";
        },
      },
      {
        label: "contradictory legacyPathOnly: true on blank member",
        mutate(doc) {
          doc.activeWorkingCopy.openMembers = [
            {
              id: "bad-4",
              cwd: projectDir,
              conversationStarted: false,
              legacyPathOnly: true,
            },
          ];
          doc.activeWorkingCopy.groups = [];
          doc.activeWorkingCopy.activeTabId = "bad-4";
        },
      },
      {
        label: "path-only member with forged liveToken and legacyPathOnly: true",
        mutate(doc) {
          doc.activeWorkingCopy.openMembers = [
            {
              id: "bad-5",
              cwd: projectDir,
              conversationStarted: true,
              sessionFile: path.join(sessionRoot, "legacy-path.jsonl"),
              liveToken: "tok-forged",
              legacyPathOnly: true,
            },
          ];
          doc.activeWorkingCopy.groups = [];
          doc.activeWorkingCopy.activeTabId = "bad-5";
        },
      },
      {
        label: "legacy blank member with forged liveToken and legacyPathOnly: false",
        mutate(doc) {
          doc.activeWorkingCopy.openMembers = [
            {
              id: "bad-6",
              cwd: projectDir,
              conversationStarted: false,
              liveToken: "tok-forged",
              legacyPathOnly: false,
            },
          ];
          doc.activeWorkingCopy.groups = [];
          doc.activeWorkingCopy.activeTabId = "bad-6";
        },
      },
      {
        label: "path-only member without legacyPathOnly flag but with forged liveToken",
        mutate(doc) {
          doc.activeWorkingCopy.openMembers = [
            {
              id: "bad-7",
              cwd: projectDir,
              conversationStarted: true,
              sessionFile: path.join(sessionRoot, "legacy-path.jsonl"),
              liveToken: "tok-forged",
            },
          ];
          doc.activeWorkingCopy.groups = [];
          doc.activeWorkingCopy.activeTabId = "bad-7";
        },
      },
      {
        label: "legacy_v1 stagedDestination carrying private records",
        mutate(doc) {
          const recKey = `saved:sid-priv\u0000${path.join(sessionRoot, "priv.jsonl")}`;
          doc.pendingSwitch = {
            switchId: "sw-forged-legacy",
            startedAt: doc.activeWorkingCopy.updatedAt,
            fromWorkspaceId: doc.activeWorkspaceId,
            fromActivationGeneration: doc.activationGeneration,
            toTargetKind: "named",
            toTargetId: "ws-forged",
            toRevisionId: null,
            phase: "staged",
            stagedDestination: {
              targetKind: "legacy_v1",
              workspaceId: "ws-forged",
              name: "Forged",
              savedAt: doc.activeWorkingCopy.updatedAt,
              revisionId: null,
              sourceNamedWorkspaceId: null,
              sourceNamedRevisionId: null,
              legacyV1Only: true,
              hasLocalDraftsHint: false,
              records: {
                [recKey]: {
                  kind: "saved",
                  sessionId: "sid-priv",
                  path: path.join(sessionRoot, "priv.jsonl"),
                  pathKey: path.join(sessionRoot, "priv.jsonl"),
                  place: "top",
                  revision: 1,
                },
              },
              explicitClears: {},
              openMembers: [
                {
                  id: "leg-x",
                  cwd: projectDir,
                  conversationStarted: true,
                  sessionFile: path.join(sessionRoot, "priv.jsonl"),
                  legacyPathOnly: true,
                },
              ],
              groups: [],
              activeTabId: "leg-x",
            },
            stagedAutomaticDraft: null,
            previousAutomaticDraft: null,
          };
        },
      },
    ];

    for (const testCase of corruptLegacyCases) {
      const mutated = structuredClone(validDisk);
      testCase.mutate(mutated);
      const rawBytes = `${JSON.stringify(mutated, null, 2)}\n`;
      await writeFile(store.storageFile, rawBytes, "utf8");

      const checker = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-check" });
      const status = await checker.open();
      assert.equal(status.status, "degraded", `case "${testCase.label}" must degrade`);
      assert.equal(status.readOnly, true, `case "${testCase.label}" must be read-only`);
      assert.equal(status.errorCode, "CORRUPT_STORE", `case "${testCase.label}" must report CORRUPT_STORE`);
      assert.equal(await readFile(store.storageFile, "utf8"), rawBytes, `case "${testCase.label}" must preserve disk file untouched`);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Sol R2-2A: deleteNamedWorkspace refuses same target while remove_v1 or upsert_v1 save is pending before touching either file, preserves unrelated workspaces, and supports retry after recovery", async () => {
  const { root, agentDir, sessionRoot, projectDir, workspacesFile } = await makeFixture();
  try {
    const clean = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-1" });
    await clean.open();
    const savedA = await clean.saveNamedWorkspace({
      name: "Named A",
      openMembers: [openMember("tab-a1", projectDir, sessionRoot, "a1.jsonl", "sid-a1")],
    });
    const savedB = await clean.saveNamedWorkspace({
      name: "Named B",
      openMembers: [openMember("tab-b1", projectDir, sessionRoot, "b1.jsonl", "sid-b1")],
    });
    assert.equal(savedA.ok, true);
    assert.equal(savedB.ok, true);

    // --- Part 1: Pending remove_v1 (overwrite Named A with draft-only revision, fail both removal-verification reads) ---
    let remainingReadFailures = 0;
    const flakyFs = {
      ...fsPromises,
      async readFile(filePath, encoding) {
        if (path.resolve(filePath) === path.resolve(workspacesFile) && remainingReadFailures > 0) {
          remainingReadFailures -= 1;
          throw Object.assign(new Error("EIO removal verify fail"), { code: "EIO" });
        }
        return fsPromises.readFile(filePath, encoding);
      },
    };
    const flakyRemoveStore = createSidebarOrganizationStore({
      agentDir,
      sessionRoot,
      workspacesFile,
      bootIdentity: "boot-1",
      fsOps: flakyFs,
      testHooks: {
        afterV1WriteBeforeVerify() {
          remainingReadFailures = 2;
        },
      },
    });
    await flakyRemoveStore.open();

    await assert.rejects(
      flakyRemoveStore.saveNamedWorkspace({
        name: "Named A",
        overwrite: true,
        openMembers: [],
        hasLocalDraftsHint: true,
      }),
      (error) => error?.code === "WORKSPACE_V1_VERIFY_FAILED",
    );
    assert.equal(remainingReadFailures, 0);

    const storeBytesBeforeRemoveDelete = await readFile(clean.storageFile, "utf8");
    const v1BytesBeforeRemoveDelete = await readFile(workspacesFile, "utf8");
    assert.equal(JSON.parse(storeBytesBeforeRemoveDelete).pendingNamedSave?.operation, "remove_v1");

    // Attempting deleteNamedWorkspace(A) MUST refuse with 409 NAMED_SAVE_IN_PROGRESS before modifying either file!
    await assert.rejects(
      flakyRemoveStore.deleteNamedWorkspace(savedA.workspace.id),
      (error) => error?.statusCode === 409 && error?.code === "NAMED_SAVE_IN_PROGRESS",
    );
    assert.equal(await readFile(clean.storageFile, "utf8"), storeBytesBeforeRemoveDelete, "storageFile must be untouched on refused delete");
    assert.equal(await readFile(workspacesFile, "utf8"), v1BytesBeforeRemoveDelete, "workspacesFile must be untouched on refused delete");

    // Restart recovers pending remove_v1 (finalizing draft-only A) and preserves unrelated B.
    const recoveredRemove = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-2" });
    const statusRemove = await recoveredRemove.open();
    assert.equal(statusRemove.status, "ready");
    assert.equal(statusRemove.recoveryReport.recoveredNamedSave.resolution, "finalized");
    const listAfterRemoveRecovery = await recoveredRemove.listAllWorkspaces();
    assert.ok(listAfterRemoveRecovery.workspaces.some((w) => w.id === savedA.workspace.id && w.v1Compatible === false && w.hasLocalDraftsHint === true));
    assert.ok(listAfterRemoveRecovery.workspaces.some((w) => w.id === savedB.workspace.id));

    // Retry deleteNamedWorkspace(A) AFTER recovery succeeds cleanly and restart does NOT restore A!
    const deletedAAfterRemove = await recoveredRemove.deleteNamedWorkspace(savedA.workspace.id);
    assert.equal(deletedAAfterRemove?.ok, true);
    assert.equal(deletedAAfterRemove?.deletedId, savedA.workspace.id);

    const afterRetryRestart1 = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-3" });
    await afterRetryRestart1.open();
    const listAfterRetry1 = await afterRetryRestart1.listAllWorkspaces();
    assert.equal(listAfterRetry1.workspaces.some((w) => w.id === savedA.workspace.id), false, "deleted A must stay gone after restart");
    assert.equal(listAfterRetry1.workspaces.some((w) => w.id === savedB.workspace.id), true, "unrelated B must remain preserved");

    // --- Part 2: Pending upsert_v1 (re-save Named A, overwrite with 2 tabs, fail both verification reads) ---
    const resavedA = await afterRetryRestart1.saveNamedWorkspace({
      name: "Named A",
      openMembers: [openMember("tab-a1", projectDir, sessionRoot, "a1.jsonl", "sid-a1")],
    });
    assert.equal(resavedA.ok, true);

    let remainingUpsertReadFailures = 0;
    const flakyUpsertFs = {
      ...fsPromises,
      async readFile(filePath, encoding) {
        if (path.resolve(filePath) === path.resolve(workspacesFile) && remainingUpsertReadFailures > 0) {
          remainingUpsertReadFailures -= 1;
          throw Object.assign(new Error("EIO upsert verify fail"), { code: "EIO" });
        }
        return fsPromises.readFile(filePath, encoding);
      },
    };
    const flakyUpsertStore = createSidebarOrganizationStore({
      agentDir,
      sessionRoot,
      workspacesFile,
      bootIdentity: "boot-3",
      fsOps: flakyUpsertFs,
      testHooks: {
        afterV1WriteBeforeVerify() {
          remainingUpsertReadFailures = 2;
        },
      },
    });
    await flakyUpsertStore.open();

    await assert.rejects(
      flakyUpsertStore.saveNamedWorkspace({
        name: "Named A",
        overwrite: true,
        openMembers: [
          openMember("tab-a1", projectDir, sessionRoot, "a1.jsonl", "sid-a1"),
          openMember("tab-a2", projectDir, sessionRoot, "a2.jsonl", "sid-a2"),
        ],
      }),
      (error) => error?.code === "WORKSPACE_V1_VERIFY_FAILED",
    );
    assert.equal(remainingUpsertReadFailures, 0);

    const storeBytesBeforeUpsertDelete = await readFile(clean.storageFile, "utf8");
    const v1BytesBeforeUpsertDelete = await readFile(workspacesFile, "utf8");
    assert.equal(JSON.parse(storeBytesBeforeUpsertDelete).pendingNamedSave?.operation, "upsert_v1");

    // Refused delete MUST NOT delete A from v1 workspaces.json before checking pendingNamedSave!
    await assert.rejects(
      flakyUpsertStore.deleteNamedWorkspace(resavedA.workspace.id),
      (error) => error?.statusCode === 409 && error?.code === "NAMED_SAVE_IN_PROGRESS",
    );
    assert.equal(await readFile(clean.storageFile, "utf8"), storeBytesBeforeUpsertDelete, "storageFile must be untouched on refused delete");
    assert.equal(await readFile(workspacesFile, "utf8"), v1BytesBeforeUpsertDelete, "workspacesFile must be untouched on refused delete");

    // Restart recovers pending upsert_v1 cleanly to the 2-tab revision (because v1 was NOT deleted!).
    const recoveredUpsert = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-4" });
    const statusUpsert = await recoveredUpsert.open();
    assert.equal(statusUpsert.status, "ready");
    assert.equal(statusUpsert.recoveryReport.recoveredNamedSave.resolution, "finalized");
    const listAfterUpsertRecovery = await recoveredUpsert.listAllWorkspaces();
    const wsARecovered = listAfterUpsertRecovery.workspaces.find((w) => w.id === resavedA.workspace.id);
    assert.ok(wsARecovered);
    assert.equal(wsARecovered.tabCount, 2, "untouched v1 entry must allow recovery to finalize 2-tab revision");
    assert.ok(listAfterUpsertRecovery.workspaces.some((w) => w.id === savedB.workspace.id));

    // Retry deleteNamedWorkspace(A) after recovery removes A from both files while preserving B.
    const deletedAAfterUpsert = await recoveredUpsert.deleteNamedWorkspace(resavedA.workspace.id);
    assert.equal(deletedAAfterUpsert?.ok, true);
    const v1AfterFinalDelete = await readWebuiWorkspaces(workspacesFile);
    assert.equal(v1AfterFinalDelete.workspaces.some((w) => w.id === resavedA.workspace.id), false);
    assert.equal(v1AfterFinalDelete.workspaces.some((w) => w.id === savedB.workspace.id), true);

    const afterRetryRestart2 = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-5" });
    await afterRetryRestart2.open();
    const listAfterRetry2 = await afterRetryRestart2.listAllWorkspaces();
    assert.equal(listAfterRetry2.workspaces.some((w) => w.id === resavedA.workspace.id), false);
    assert.equal(listAfterRetry2.workspaces.some((w) => w.id === savedB.workspace.id), true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Sol R2-2B: concurrent stores check current locked pendingNamedSave, serialize v1 deletion against staging writes without deadlock, and allow deleting unrelated workspaces", async () => {
  const { root, agentDir, sessionRoot, projectDir, workspacesFile } = await makeFixture();
  try {
    const seed = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-1" });
    await seed.open();
    const savedA = await seed.saveNamedWorkspace({
      name: "Named A",
      openMembers: [openMember("tab-a1", projectDir, sessionRoot, "a1.jsonl", "sid-a1")],
    });
    const savedB = await seed.saveNamedWorkspace({
      name: "Named B",
      openMembers: [openMember("tab-b1", projectDir, sessionRoot, "b1.jsonl", "sid-b1")],
    });
    const savedC = await seed.saveNamedWorkspace({
      name: "Named C",
      openMembers: [openMember("tab-c1", projectDir, sessionRoot, "c1.jsonl", "sid-c1")],
    });

    // 1. Concurrent store2 with STALE in-memory state (pendingNamedSave === null) vs store1 paused at beforeV1Write.
    let enteredBeforeV1;
    const enteredBeforeV1Promise = new Promise((resolve) => { enteredBeforeV1 = resolve; });
    let releaseBeforeV1;
    const releaseBeforeV1Promise = new Promise((resolve) => { releaseBeforeV1 = resolve; });

    const store1 = createSidebarOrganizationStore({
      agentDir,
      sessionRoot,
      workspacesFile,
      bootIdentity: "boot-1",
      testHooks: {
        async beforeV1Write() {
          enteredBeforeV1();
          await releaseBeforeV1Promise;
        },
      },
    });
    const store2 = createSidebarOrganizationStore({
      agentDir,
      sessionRoot,
      workspacesFile,
      bootIdentity: "boot-1",
    });
    await store1.open();
    await store2.open(); // store2 has stale in-memory pendingNamedSave: null!

    const pSaveA = store1.saveNamedWorkspace({
      name: "Named A",
      overwrite: true,
      openMembers: [
        openMember("tab-a1", projectDir, sessionRoot, "a1.jsonl", "sid-a1"),
        openMember("tab-a2", projectDir, sessionRoot, "a2.jsonl", "sid-a2"),
      ],
    });
    await enteredBeforeV1Promise;

    const storeBytesDuringStage = await readFile(seed.storageFile, "utf8");
    const v1BytesDuringStage = await readFile(workspacesFile, "utf8");

    // store2 MUST see current locked pendingNamedSave on disk and refuse deleting A without touching either file!
    await assert.rejects(
      store2.deleteNamedWorkspace(savedA.workspace.id),
      (error) => error?.statusCode === 409 && error?.code === "NAMED_SAVE_IN_PROGRESS",
    );
    assert.equal(await readFile(seed.storageFile, "utf8"), storeBytesDuringStage);
    assert.equal(await readFile(workspacesFile, "utf8"), v1BytesDuringStage);

    // Deleting UNRELATED workspace C from store2 while A is pending MUST succeed and preserve A's pendingNamedSave + B!
    const deletedC = await store2.deleteNamedWorkspace(savedC.workspace.id);
    assert.equal(deletedC?.ok, true);
    assert.equal(deletedC?.deletedId, savedC.workspace.id);
    assert.equal(JSON.parse(await readFile(seed.storageFile, "utf8")).pendingNamedSave?.workspaceId, savedA.workspace.id);

    releaseBeforeV1();
    const saveAResult = await pSaveA;
    assert.equal(saveAResult.ok, true);
    assert.equal(saveAResult.workspace.tabCount, 2);

    // Verify A finalized with 2 tabs, B preserved, C deleted from both files.
    const checkAfterPart1 = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-2" });
    await checkAfterPart1.open();
    const list1 = await checkAfterPart1.listAllWorkspaces();
    assert.equal(list1.workspaces.find((w) => w.id === savedA.workspace.id)?.tabCount, 2);
    assert.ok(list1.workspaces.some((w) => w.id === savedB.workspace.id));
    assert.equal(list1.workspaces.some((w) => w.id === savedC.workspace.id), false);

    // 2. Concurrent deleteNamedWorkspace(A) paused inside v1 rename vs store4.saveNamedWorkspace("Named A"):
    //    Consistent lock ordering (storageFile -> workspacesFile) must prevent any staging race or deadlock!
    let enteredV1DeleteRename;
    const enteredV1DeleteRenamePromise = new Promise((resolve) => { enteredV1DeleteRename = resolve; });
    let releaseV1DeleteRename;
    const releaseV1DeleteRenamePromise = new Promise((resolve) => { releaseV1DeleteRename = resolve; });
    let pauseNextV1Rename = true;

    const barrierFs = {
      ...fsPromises,
      async rename(src, dst) {
        if (pauseNextV1Rename && path.resolve(dst) === path.resolve(workspacesFile)) {
          pauseNextV1Rename = false;
          enteredV1DeleteRename();
          await releaseV1DeleteRenamePromise;
        }
        return fsPromises.rename(src, dst);
      },
    };

    const deleterStore = createSidebarOrganizationStore({
      agentDir,
      sessionRoot,
      workspacesFile,
      bootIdentity: "boot-2",
      fsOps: barrierFs,
    });
    let saverEnteredBeforeV1 = false;
    const saverStore = createSidebarOrganizationStore({
      agentDir,
      sessionRoot,
      workspacesFile,
      bootIdentity: "boot-2",
      testHooks: {
        beforeV1Write() {
          saverEnteredBeforeV1 = true;
        },
      },
    });
    await deleterStore.open();
    await saverStore.open();

    const pDeleteA = deleterStore.deleteNamedWorkspace(savedA.workspace.id);
    await enteredV1DeleteRenamePromise;

    // While deleterStore holds storageFile -> workspacesFile locks mid-delete, start saverStore.saveNamedWorkspace!
    const pConcurrentSave = saverStore.saveNamedWorkspace({
      name: "Named A",
      overwrite: true,
      openMembers: [openMember("tab-a3", projectDir, sessionRoot, "a3.jsonl", "sid-a3")],
    });
    // Give event loop a turn to confirm saverStore cannot stage pendingNamedSave while deleteNamedWorkspace is mid-v1-delete.
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(saverEnteredBeforeV1, false, "concurrent saveNamedWorkspace must wait for locked deleteNamedWorkspace instead of racing staging");

    releaseV1DeleteRename();
    const [deleteRes, concurrentSaveRes] = await Promise.all([pDeleteA, pConcurrentSave]);
    assert.equal(deleteRes?.ok, true);
    assert.equal(concurrentSaveRes?.ok, true);
    assert.equal(concurrentSaveRes.workspace.tabCount, 1);

    // Final restart check: Named A has the cleanly sequenced 1-tab save, B is preserved, no pendingNamedSave left.
    const finalCheck = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-3" });
    const finalStatus = await finalCheck.open();
    assert.equal(finalStatus.status, "ready");
    assert.equal(finalStatus.recoveryReport, null);
    const finalList = await finalCheck.listAllWorkspaces();
    const finalA = finalList.workspaces.find((w) => w.name === "Named A");
    assert.ok(finalA);
    assert.equal(finalA.tabCount, 1);
    assert.equal(finalA.hasScopedSidebar, true);
    assert.ok(finalList.workspaces.some((w) => w.id === savedB.workspace.id));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Undo post-await recheck: visibility, retirement, activation, and sync pre-launch revision guards", async () => {
  const { root, agentDir, sessionRoot, workspacesFile } = await makeFixture();
  try {
    const store = createSidebarOrganizationStore({ agentDir, sessionRoot, workspacesFile, bootIdentity: "boot-1" });
    await store.open();
    const st = store.getStatus();
    const sTarget = saved(sessionRoot, "undo-race.jsonl", "sid-undo-race");

    await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{ action: "pin", target: sTarget, expectedRevision: 0 }],
    });
    const closed = await store.recordCloseSettlement({ targets: [sTarget], reason: "close" });
    const ticket = closed.undoTickets[0];

    // Supersede revision after close so UNDO_SUPERSEDED would trigger if visibility/retirement didn't gate it.
    await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{ action: "pin", target: sTarget, expectedRevision: ticket.postCloseRevision }],
    });

    // 1. Visibility flips to hidden DURING await verifyIdentity -> post-await recheck must return TARGET_UNAVAILABLE without currentState.
    let hiddenKeys = [];
    const becameHidden = await store.validateUndoReopen({
      undoTicket: ticket,
      getHiddenPathKeys: () => hiddenKeys,
      verifyIdentity: async () => {
        hiddenKeys = [sTarget.path];
        return { ok: true };
      },
    });
    assert.equal(becameHidden.ok, false);
    assert.equal(becameHidden.code, "TARGET_UNAVAILABLE");
    assert.equal(becameHidden.currentState, undefined, "hidden post-await recheck must never expose currentState");

    // 2. Sync beforeLaunch guard enforces hidden-before-superseded AND revision guard synchronously.
    const syncHidden = store.validateUndoReopenSync({ undoTicket: ticket, hiddenPathKeys: [sTarget.path] });
    assert.equal(syncHidden.ok, false);
    assert.equal(syncHidden.code, "TARGET_UNAVAILABLE");
    assert.equal(syncHidden.currentState, undefined);

    const syncSuperseded = store.validateUndoReopenSync({ undoTicket: ticket, hiddenPathKeys: [] });
    assert.equal(syncSuperseded.ok, false);
    assert.equal(syncSuperseded.code, "UNDO_SUPERSEDED");
    assert.ok(syncSuperseded.currentState?.pinOrder > 0);

    // 3. Activation switch DURING await verifyIdentity -> post-await recheck returns STALE_ACTIVATION/UNDO_UNAVAILABLE without currentState.
    const actChanged = await store.validateUndoReopen({
      undoTicket: ticket,
      getHiddenPathKeys: () => [],
      verifyIdentity: async () => {
        const sw = await store.stageWorkspaceSwitch({ targetKind: "new_workspace" });
        await store.commitWorkspaceSwitch(sw.switchId);
        return { ok: true };
      },
    });
    assert.equal(actChanged.ok, false);
    assert.ok(actChanged.code === "UNDO_UNAVAILABLE" || actChanged.code === "STALE_ACTIVATION");
    assert.equal(actChanged.currentState, undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
