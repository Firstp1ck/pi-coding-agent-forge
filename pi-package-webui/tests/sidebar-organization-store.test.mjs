import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import {
  MAX_BATCH_ACTIONS,
  computeCatalogId,
  issueTransientIdentity,
  normalizeSavedIdentity,
  sidebarStoreFile,
} from "../lib/server/sidebar-identity.mjs";
import { createSidebarOrganizationStore } from "../lib/server/sidebar-organization-store.mjs";

const execFileAsync = promisify(execFile);
const orgModuleUrl = pathToFileURL(path.join(import.meta.dirname, "..", "lib", "server", "sidebar-organization-store.mjs")).href;

async function makeFixture(prefix = "pi-sidebar-org-") {
  const root = await mkdtemp(path.join(tmpdir(), prefix));
  const agentDir = path.join(root, "profile-a");
  const sessionRoot = path.join(root, "sessions");
  await mkdir(sessionRoot, { recursive: true });
  return { root, agentDir, sessionRoot };
}

function saved(sessionRoot, name, sessionId) {
  return { kind: "saved", path: path.join(sessionRoot, name), sessionId };
}

test("cold open on absent store does not create webui directory or files before rollout", async () => {
  const { root, agentDir, sessionRoot } = await makeFixture();
  try {
    const store = createSidebarOrganizationStore({ agentDir, sessionRoot, bootIdentity: "boot-1" });
    const status = await store.open();
    assert.equal(status.status, "ready");
    assert.equal(status.readOnly, false);
    assert.equal(status.revision, 0);
    await assert.rejects(stat(path.join(agentDir, "webui")), { code: "ENOENT" }, "open() must not create profile webui dir");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("catalog scope isolates profiles, roots, flat modes, and agents while collapsing symlink and Windows aliases", async () => {
  const { root, agentDir, sessionRoot } = await makeFixture();
  try {
    const aliasRoot = path.join(root, "sessions-alias");
    await symlink(sessionRoot, aliasRoot);
    const otherRoot = path.join(root, "sessions-other");
    await mkdir(otherRoot, { recursive: true });

    const catCanonical = computeCatalogId({ sessionRoot, profileDir: agentDir, flat: false, agent: "pi" });
    const catAlias = computeCatalogId({ sessionRoot: aliasRoot, profileDir: agentDir, flat: false, agent: "pi" });
    const catFlat = computeCatalogId({ sessionRoot, profileDir: agentDir, flat: true, agent: "pi" });
    const catOtherProfile = computeCatalogId({ sessionRoot, profileDir: path.join(root, "profile-b"), flat: false, agent: "pi" });
    const catOtherRoot = computeCatalogId({ sessionRoot: otherRoot, profileDir: agentDir, flat: false, agent: "pi" });
    const catOmp = computeCatalogId({ sessionRoot, profileDir: agentDir, flat: false, agent: "omp" });

    assert.equal(catCanonical, catAlias, "symlink alias must share catalog scope");
    assert.notEqual(catCanonical, catFlat);
    assert.notEqual(catCanonical, catOtherProfile);
    assert.notEqual(catCanonical, catOtherRoot);
    assert.notEqual(catCanonical, catOmp);

    const win1 = computeCatalogId({ sessionRoot: "C:\\Users\\Alice\\Sessions", profileDir: "C:\\Users\\Alice\\.pi", flat: false, agent: "pi" });
    const win2 = computeCatalogId({ sessionRoot: "c:/users/alice/sessions", profileDir: "c:/users/alice/.pi", flat: false, agent: "pi" });
    assert.equal(win1, win2, "Windows case and slash aliases must share catalog scope");

    const idA = normalizeSavedIdentity({ kind: "saved", path: "C:\\Sessions\\one.jsonl", sessionId: "s-1" });
    const idB = normalizeSavedIdentity({ kind: "saved", path: "c:/sessions/one.jsonl", sessionId: "s-1" });
    const idSamePathNewSession = normalizeSavedIdentity({ kind: "saved", path: "C:\\Sessions\\one.jsonl", sessionId: "s-2" });
    const idSameSessionNewPath = normalizeSavedIdentity({ kind: "saved", path: "C:\\Sessions\\two.jsonl", sessionId: "s-1" });
    assert.equal(idA.key, idB.key);
    assert.notEqual(idA.key, idSamePathNewSession.key, "replacement file at same path must have distinct identity");
    assert.notEqual(idA.key, idSameSessionNewPath.key, "colliding sessionId at different path must have distinct identity");

    assert.equal(normalizeSavedIdentity({ kind: "saved", path: path.join(sessionRoot, "reserved.jsonl"), sessionId: "s-1", reservedOnly: true }), null);
    assert.equal(normalizeSavedIdentity({ kind: "saved", path: path.join(sessionRoot, "no-id.jsonl") }), null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("actions enforce validation, batch limits, duplicate rejection, partial success, explicit clears, and restart persistence", async () => {
  const { root, agentDir, sessionRoot } = await makeFixture();
  try {
    const store = createSidebarOrganizationStore({ agentDir, sessionRoot, bootIdentity: "boot-1" });
    await store.open();
    const status = store.getStatus();
    const s1 = saved(sessionRoot, "a.jsonl", "sid-a");
    const s2 = saved(sessionRoot, "b.jsonl", "sid-b");

    // Draft data must be rejected.
    await assert.rejects(
      store.applyActions({
        boot: "boot-1",
        catalogId: store.catalogId,
        workspaceId: status.workspaceId,
        activationGeneration: status.activationGeneration,
        actions: [{ action: "pin", target: { ...s1, draftId: "draft-1" }, expectedRevision: 0 }],
      }),
      (error) => error?.code === "DRAFT_DATA_FORBIDDEN",
    );

    // Duplicate targets in one batch must fail before applying any action.
    await assert.rejects(
      store.applyActions({
        boot: "boot-1",
        catalogId: store.catalogId,
        workspaceId: status.workspaceId,
        activationGeneration: status.activationGeneration,
        actions: [
          { action: "unsettle", target: s1, expectedRevision: 0 },
          { action: "pin", target: s1, expectedRevision: 0 },
        ],
      }),
      (error) => error?.code === "DUPLICATE_TARGET",
    );
    assert.equal(store.getStatus().revision, 0, "duplicate rejection must apply zero edits");

    // Exceeding 100 actions must be rejected.
    const tooMany = Array.from({ length: MAX_BATCH_ACTIONS + 1 }, (_, i) => ({
      action: "unsettle",
      target: saved(sessionRoot, `f-${i}.jsonl`, `sid-${i}`),
      expectedRevision: 0,
    }));
    await assert.rejects(
      store.applyActions({
        boot: "boot-1",
        catalogId: store.catalogId,
        workspaceId: status.workspaceId,
        activationGeneration: status.activationGeneration,
        actions: tooMany,
      }),
      (error) => error?.code === "BATCH_LIMIT_EXCEEDED",
    );

    // Valid pin on s1, then partial batch: s1 has stale revision 0 while s2 succeeds independently.
    const firstPin = await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: status.workspaceId,
      activationGeneration: status.activationGeneration,
      actions: [{ action: "pin", target: s1, expectedRevision: 0 }],
    });
    assert.equal(firstPin.statusCode, 200);
    assert.equal(firstPin.results[0].record.pinOrder, 1);
    assert.equal(firstPin.results[0].record.revision, 1);

    const partial = await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: status.workspaceId,
      activationGeneration: status.activationGeneration,
      actions: [
        { action: "unpin", target: s1, expectedRevision: 0 }, // stale! (simulating lost Pin ack followed by Unpin)
        { action: "unsettle", target: s2, expectedRevision: 0 }, // independent valid!
      ],
    });
    assert.equal(partial.statusCode, 200);
    assert.equal(partial.partial, true);
    assert.equal(partial.results[0].ok, false);
    assert.equal(partial.results[0].code, "REVISION_CONFLICT");
    assert.equal(partial.results[0].currentRevision, 1);
    assert.equal(partial.results[0].currentState.pinOrder, 1);
    assert.equal(partial.results[1].ok, true);
    assert.equal(partial.results[1].record.place, "top");

    // All-conflict batch returns 409 without committing.
    const allConflict = await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: status.workspaceId,
      activationGeneration: status.activationGeneration,
      actions: [{ action: "unpin", target: s1, expectedRevision: 0 }],
    });
    assert.equal(allConflict.statusCode, 409);
    assert.equal(allConflict.committed, false);

    // Retry Unpin with current revision 1 -> explicit clear pinOrder: null.
    const unpinned = await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: status.workspaceId,
      activationGeneration: status.activationGeneration,
      actions: [{ action: "unpin", target: s1, expectedRevision: 1 }],
    });
    assert.equal(unpinned.statusCode, 200);
    assert.equal(unpinned.results[0].record.pinOrder, null);

    // Genuine restart into a fresh store instance must retain workspaceId, revision, and explicit clear.
    const restarted = createSidebarOrganizationStore({ agentDir, sessionRoot, bootIdentity: "boot-2" });
    await restarted.open();
    assert.equal(restarted.getStatus().workspaceId, status.workspaceId);
    const snap = restarted.getSnapshot();
    const s1Rec = snap.records.find((r) => r.sessionId === "sid-a");
    const s2Rec = snap.records.find((r) => r.sessionId === "sid-b");
    assert.equal(s1Rec.pinOrder, null, "explicit clear must survive restart");
    assert.equal(s2Rec.place, "top", "Unsettled placement must survive restart");

    // Stale boot rejected after restart.
    await assert.rejects(
      restarted.applyActions({
        boot: "boot-1",
        catalogId: restarted.catalogId,
        workspaceId: status.workspaceId,
        activationGeneration: status.activationGeneration,
        actions: [{ action: "pin", target: s1, expectedRevision: 2 }],
      }),
      (error) => error?.code === "STALE_BOOT",
    );

    // Unchanged snapshot check returns no rows.
    const unchanged = restarted.getSnapshot({ sinceRevision: snap.revision });
    assert.equal(unchanged.unchanged, true);
    assert.equal(Object.hasOwn(unchanged, "records"), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("corrupt, foreign-catalog, and future-version store files degrade read-only without overwriting disk", async () => {
  const { root, agentDir, sessionRoot } = await makeFixture();
  try {
    const catalogId = computeCatalogId({ sessionRoot, profileDir: agentDir });
    const file = sidebarStoreFile({ agentDir, catalogId });
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });

    // 1. Corrupt JSON
    await writeFile(file, "{ bad json", "utf8");
    const corruptStore = createSidebarOrganizationStore({ agentDir, sessionRoot, bootIdentity: "b1" });
    const corruptStatus = await corruptStore.open();
    assert.equal(corruptStatus.status, "degraded");
    assert.equal(corruptStatus.readOnly, true);
    assert.equal(corruptStatus.errorCode, "CORRUPT_STORE");
    await assert.rejects(
      corruptStore.applyActions({
        boot: "b1",
        catalogId,
        workspaceId: corruptStatus.workspaceId,
        activationGeneration: corruptStatus.activationGeneration,
        actions: [{ action: "pin", target: saved(sessionRoot, "a.jsonl", "s1"), expectedRevision: 0 }],
      }),
      (error) => error?.code === "STORE_READ_ONLY",
    );
    assert.equal(await readFile(file, "utf8"), "{ bad json", "corrupt file must never be overwritten");

    // 2. Future version
    const futureRaw = `${JSON.stringify({ version: 99, catalogId, futureData: true })}\n`;
    await writeFile(file, futureRaw, "utf8");
    const futureStore = createSidebarOrganizationStore({ agentDir, sessionRoot, bootIdentity: "b1" });
    const futureStatus = await futureStore.open();
    assert.equal(futureStatus.status, "degraded");
    assert.equal(futureStatus.errorCode, "UNSUPPORTED_VERSION");
    assert.equal(await readFile(file, "utf8"), futureRaw);

    // 3. Foreign catalog file copied into this path
    const foreignRaw = `${JSON.stringify({
      version: 1,
      catalogId: "cat1.foreigncatalogid00000000",
      revision: 1,
      pinSerial: 0,
      initialWorkspaceId: "ws-foreign",
      activeWorkspaceId: "ws-foreign",
      activationGeneration: 1,
      activeWorkingCopy: { workspaceId: "ws-foreign", dirty: false, hasLocalDraftsHint: false, records: {}, openMembers: [], groups: [], activeTabId: null },
      namedWorkspaces: {},
      automaticDraft: null,
      pendingNamedSave: null,
      pendingSwitch: null,
    })}\n`;
    await writeFile(file, foreignRaw, "utf8");
    const foreignStore = createSidebarOrganizationStore({ agentDir, sessionRoot, bootIdentity: "b1" });
    const foreignStatus = await foreignStore.open();
    assert.equal(foreignStatus.status, "degraded");
    assert.equal(foreignStatus.errorCode, "FOREIGN_CATALOG");
    assert.equal(await readFile(file, "utf8"), foreignRaw);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("storage record limit rejects new records without evicting existing choices", async () => {
  const { root, agentDir, sessionRoot } = await makeFixture();
  try {
    const store = createSidebarOrganizationStore({ agentDir, sessionRoot, bootIdentity: "b1", maxStoreRecords: 2 });
    await store.open();
    const st = store.getStatus();
    const res = await store.applyActions({
      boot: "b1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [
        { action: "pin", target: saved(sessionRoot, "1.jsonl", "s1"), expectedRevision: 0 },
        { action: "pin", target: saved(sessionRoot, "2.jsonl", "s2"), expectedRevision: 0 },
        { action: "pin", target: saved(sessionRoot, "3.jsonl", "s3"), expectedRevision: 0 },
      ],
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.partial, true);
    assert.equal(res.results[0].ok, true);
    assert.equal(res.results[1].ok, true);
    assert.equal(res.results[2].ok, false);
    assert.equal(res.results[2].code, "STORAGE_LIMIT_EXCEEDED");
    assert.equal(store.getSnapshot().records.length, 2, "existing choices must never be evicted");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("cross-process overlapping writers preserve independent sidebar actions", async () => {
  const { root, agentDir, sessionRoot } = await makeFixture();
  try {
    const store = createSidebarOrganizationStore({ agentDir, sessionRoot, bootIdentity: "shared-boot" });
    await store.open();
    await store.ensurePersisted();
    const st = store.getStatus();

    const script = (index) => `
      import { createSidebarOrganizationStore } from ${JSON.stringify(orgModuleUrl)};
      const store = createSidebarOrganizationStore({
        agentDir: ${JSON.stringify(agentDir)},
        sessionRoot: ${JSON.stringify(sessionRoot)},
        bootIdentity: "shared-boot",
      });
      await store.open();
      const res = await store.applyActions({
        boot: "shared-boot",
        catalogId: store.catalogId,
        workspaceId: ${JSON.stringify(st.workspaceId)},
        activationGeneration: ${st.activationGeneration},
        actions: [{
          action: "pin",
          target: { kind: "saved", path: ${JSON.stringify(path.join(sessionRoot, `p-${index}.jsonl`))}, sessionId: ${JSON.stringify(`sid-${index}`)} },
          expectedRevision: 0,
        }],
      });
      if (!res.ok) throw new Error("failed: " + JSON.stringify(res));
    `;

    await Promise.all(Array.from({ length: 5 }, (_, index) => execFileAsync(process.execPath, ["--input-type=module", "-e", script(index)])));

    const verifier = createSidebarOrganizationStore({ agentDir, sessionRoot, bootIdentity: "shared-boot" });
    await verifier.open();
    const snap = verifier.getSnapshot();
    assert.equal(snap.records.length, 5);
    assert.deepEqual(snap.records.map((r) => r.pinOrder).sort((a, b) => a - b), [1, 2, 3, 4, 5]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("fill-only server migration preserves first-accepted per field, explicit clears, oldest-first pin ordering, retries, and wake rules", async () => {
  const { root, agentDir, sessionRoot } = await makeFixture();
  try {
    const store = createSidebarOrganizationStore({ agentDir, sessionRoot, bootIdentity: "boot-m1" });
    await store.open();
    const st = store.getStatus();
    const sCleared = saved(sessionRoot, "cleared.jsonl", "s-cleared");
    const sPinOnly = saved(sessionRoot, "pin-only.jsonl", "s-pin-only");
    const sOldPin = saved(sessionRoot, "old-pin.jsonl", "s-old-pin");
    const sNewPin = saved(sessionRoot, "new-pin.jsonl", "s-new-pin");
    const sWoken = saved(sessionRoot, "woken.jsonl", "s-woken");
    const sHidden = saved(sessionRoot, "hidden.jsonl", "s-hidden");

    // Pre-existing explicit decisions before Browser A migrates:
    // 1. sCleared was pinned then explicitly unpinned (pinOrder: null) and settled.
    await store.applyActions({
      boot: "boot-m1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [
        { action: "settle", target: sCleared, expectedRevision: 0 },
        { action: "pin", target: sPinOnly, expectedRevision: 0 },
      ],
    });

    // Migration batch (oldest pin first):
    const mig = await store.applyMigrationBatch({
      boot: "boot-m1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      requireInitialWorkspace: true,
      verifyTarget: (target) => target.sessionId === "s-hidden" ? { ok: false, code: "HIDDEN" } : { ok: true },
      items: [
        // Must NOT overwrite explicit settle or explicit pinOrder: null
        { target: sCleared, place: "top", pinned: true },
        // Pin already decided, place undecided -> MUST fill underlying legacy settlement while keeping pinOrder: 1!
        { target: sPinOnly, place: "settled", pinned: true },
        // Oldest-first pins -> sOldPin gets lower pinOrder, sNewPin gets higher pinOrder (newest first when sorted desc)
        { target: sOldPin, place: "top", pinned: true },
        { target: sNewPin, place: "top", pinned: true },
        // Old settlement mark superseded by newer live work -> wakes to top!
        { target: sWoken, place: "settled", mark: { boot: "boot-old", serial: 2, at: 1000 }, activity: { working: true } },
        // Unavailable target -> deferred, not acknowledged!
        { target: sHidden, place: "top", pinned: true },
      ],
    });

    assert.equal(mig.ok, true);
    assert.equal(mig.committed, true);
    assert.equal(mig.results[0].status, "already_decided");
    assert.equal(mig.results[0].acknowledged, true);
    assert.equal(mig.results[0].record.place, "settled");
    assert.equal(mig.results[0].record.pinOrder, null);

    assert.equal(mig.results[1].status, "applied");
    assert.deepEqual(mig.results[1].appliedFields, ["place"]);
    assert.deepEqual(mig.results[1].skippedFields, ["pinOrder"]);
    assert.equal(mig.results[1].record.place, "settled");
    assert.equal(mig.results[1].record.pinOrder, 1);

    assert.ok(mig.results[3].record.pinOrder > mig.results[2].record.pinOrder, "oldest-first batch must yield higher pinOrder for newer pins");
    assert.equal(mig.results[4].record.place, "top", "old settlement mark must wake on newer work");
    assert.equal(mig.results[5].acknowledged, false);
    assert.equal(mig.results[5].status, "deferred");

    // Replaying the same pin batch after a lost ack must NOT reorder pins!
    const pinBeforeRetry = mig.results[2].record.pinOrder;
    const retry = await store.applyMigrationBatch({
      boot: "boot-m1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      items: [
        { target: sOldPin, place: "top", pinned: true },
        { target: sNewPin, place: "top", pinned: true },
      ],
    });
    assert.equal(retry.committed, false);
    assert.equal(retry.results[0].status, "already_decided");
    assert.equal(retry.results[0].record.pinOrder, pinBeforeRetry, "retry must never reorder pins");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("lifecycle primitives: promotion, retained rebinding, /clone, wake vs Settle, Close & Undo, retirement retry, and shutdown drain", async () => {
  const { root, agentDir, sessionRoot } = await makeFixture();
  try {
    const store = createSidebarOrganizationStore({ agentDir, sessionRoot, bootIdentity: "boot-1" });
    await store.open();
    const st = store.getStatus();

    // 1. Pre-upgrade live tab stays undecided; genuinely new tab persists top.
    const preUpgrade = issueTransientIdentity({ boot: "boot-1", tabId: "t-pre", createdAt: "c0", generation: 1 });
    const newLive = issueTransientIdentity({ boot: "boot-1", tabId: "t-new", createdAt: "c1", generation: 1 });
    await store.recordNewLiveConversation({ target: preUpgrade, preserveUndecided: true });
    assert.equal(store.getSnapshot().records.length, 0, "pre-upgrade tab must remain undecided for migration");
    await store.recordNewLiveConversation({ target: newLive });
    assert.equal(store.getSnapshot().records.find((r) => r.token === newLive.token).place, "top");

    // 2. Pin transient live tab, then promote on first save -> delayed transient edit gets IDENTITY_PROMOTED.
    await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{ action: "pin", target: newLive, expectedRevision: 1 }],
    });
    const promotedSaved = saved(sessionRoot, "first-save.jsonl", "sid-first");
    const promo = await store.promoteTransientToSaved({ transient: newLive, saved: promotedSaved });
    assert.equal(promo.promoted, true);
    assert.equal(promo.record.kind, "saved");
    assert.equal(promo.record.place, "top");
    assert.equal(promo.record.pinOrder, 1);

    const delayed = await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{ action: "unpin", target: newLive, expectedRevision: 2 }],
    });
    assert.equal(delayed.statusCode, 409);
    assert.equal(delayed.results[0].code, "IDENTITY_PROMOTED");
    assert.equal(delayed.results[0].promotedTo.sessionId, "sid-first");

    // 3. /clone replacement preserves saved predecessor untouched and detaches obsolete transient.
    const cloneTemp = issueTransientIdentity({ boot: "boot-1", tabId: "t-clone", createdAt: "c2", generation: 1 });
    await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{ action: "pin", target: cloneTemp, expectedRevision: 0 }],
    });
    const detachedSaved = await store.detachReplacedConversation({ previousTarget: promotedSaved });
    assert.equal(detachedSaved.preservedPredecessor, true);
    assert.ok(store.getSnapshot().records.some((r) => r.sessionId === "sid-first"));
    const detachedTransient = await store.detachReplacedConversation({ previousTarget: cloneTemp });
    assert.equal(detachedTransient.detachedTransient, true);
    const staleAfterClone = await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{ action: "unpin", target: cloneTemp, expectedRevision: 1 }],
    });
    assert.equal(staleAfterClone.statusCode, 409);
    assert.equal(staleAfterClone.results[0].code, "STALE_IDENTITY");

    // 4. Resume defaults unknown saved to settled, preserves known saved choices.
    const unknownSaved = saved(sessionRoot, "unknown.jsonl", "sid-unknown");
    const resumedUnknown = await store.recordResumeSavedConversation({ target: unknownSaved });
    assert.equal(resumedUnknown.committed, true);
    assert.equal(resumedUnknown.record.place, "settled");
    const resumedKnown = await store.recordResumeSavedConversation({ target: promotedSaved });
    assert.equal(resumedKnown.committed, false);
    assert.equal(resumedKnown.record.place, "top");

    // 5. Settle blocked by active work; wake compares completionSerial within boot & activityAt across boots.
    const activeSettle = await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{ action: "settle", target: promotedSaved, expectedRevision: promo.record.revision, activity: { working: true } }],
    });
    assert.equal(activeSettle.statusCode, 409);
    assert.equal(activeSettle.results[0].code, "CONVERSATION_ACTIVE");

    const settledOk = await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{
        action: "settle",
        target: promotedSaved,
        expectedRevision: promo.record.revision,
        mark: { boot: "boot-1", serial: 5, at: 5000 },
      }],
    });
    assert.equal(settledOk.statusCode, 200);
    // Delayed older serial must NOT wake.
    const staleWake = await store.wakeConversationIfStale({ target: promotedSaved, activity: { completionSerial: 4, activityAt: 4000 } });
    assert.equal(staleWake.woken, false);
    // Re-pin over settled so we verify wake preserves pin!
    await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{ action: "pin", target: promotedSaved, expectedRevision: settledOk.results[0].record.revision }],
    });
    const newerWake = await store.wakeConversationIfStale({ target: promotedSaved, activity: { completionSerial: 6 } });
    assert.equal(newerWake.woken, true);
    assert.equal(newerWake.record.place, "top");
    assert.ok(newerWake.record.pinOrder > 0, "wake must preserve existing pin");

    // Cross-boot wake via durable timestamp:
    const settleBeforeRestart = await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{
        action: "settle",
        target: promotedSaved,
        expectedRevision: newerWake.record.revision,
        mark: { boot: "boot-1", serial: 6, at: 6000 },
      }],
    });
    assert.equal(settleBeforeRestart.statusCode, 200);

    // Add two retained transient tabs (one will be rebound, one unmatched and dropped).
    const retainedBlank = issueTransientIdentity({ boot: "boot-1", tabId: "t-ret", createdAt: "c-ret", generation: 1 });
    const orphanBlank = issueTransientIdentity({ boot: "boot-1", tabId: "t-orphan", createdAt: "c-orp", generation: 1 });
    await store.applyActions({
      boot: "boot-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [
        { action: "pin", target: retainedBlank, expectedRevision: 0 },
        { action: "pin", target: orphanBlank, expectedRevision: 0 },
      ],
    });

    // Restart into boot-2!
    const store2 = createSidebarOrganizationStore({ agentDir, sessionRoot, bootIdentity: "boot-2" });
    await store2.open();
    const rebound = await store2.rebindRetainedTabs({
      bindings: [{ token: retainedBlank.token, tabId: "t-ret-2", createdAt: "c-ret-2", generation: 1 }],
      dropUnmatchedTransients: true,
    });
    assert.deepEqual(rebound.rebound, [retainedBlank.token]);
    assert.deepEqual(rebound.dropped, [orphanBlank.token]);
    assert.equal(store2.getSnapshot().records.some((r) => r.token === orphanBlank.token), false);
    assert.equal(store2.getSnapshot().records.find((r) => r.token === retainedBlank.token).boot, "boot-2");

    // Cross-boot wake ignores serial 999 when activityAt <= mark.at, wakes when activityAt > mark.at.
    assert.equal((await store2.wakeConversationIfStale({ target: promotedSaved, activity: { completionSerial: 999, activityAt: 6000 } })).woken, false);
    assert.equal((await store2.wakeConversationIfStale({ target: promotedSaved, activity: { completionSerial: 1, activityAt: 7000 } })).woken, true);

    // 6. Close settlement vs non-settling reasons, plus Undo validation & reopen.
    const skipClose = await store2.recordCloseSettlement({ targets: [promotedSaved], reason: "workspace_switch" });
    assert.equal(skipClose.skipped, true);
    assert.equal(store2.getSnapshot().records.find((r) => r.sessionId === "sid-first").place, "top");

    const closePin = await store2.applyActions({
      boot: "boot-2",
      catalogId: store2.catalogId,
      workspaceId: store2.getStatus().workspaceId,
      activationGeneration: store2.getStatus().activationGeneration,
      actions: [{
        action: "pin",
        target: promotedSaved,
        expectedRevision: store2.getSnapshot().records.find((r) => r.sessionId === "sid-first").revision,
      }],
    });
    assert.equal(closePin.statusCode, 200);

    const closed = await store2.recordCloseSettlement({ targets: [promotedSaved], reason: "close" });
    assert.equal(closed.committed, true);
    assert.equal(closed.undoTickets.length, 1);
    const closedRec = store2.getSnapshot().records.find((r) => r.sessionId === "sid-first");
    assert.equal(closedRec.place, "settled");
    assert.equal(closedRec.pinOrder, null);

    // Undo rejected if verifyIdentity flags replacement file.
    const badFileUndo = await store2.validateUndoReopen({
      undoTicket: closed.undoTickets[0],
      verifyIdentity: () => ({ ok: false, code: "IDENTITY_MISMATCH" }),
    });
    assert.equal(badFileUndo.ok, false);
    assert.equal(badFileUndo.statusCode, 409);

    // Valid Undo succeeds once, restores top + pin, and second Undo fails.
    const validUndo = await store2.validateUndoReopen({ undoTicket: closed.undoTickets[0] });
    assert.equal(validUndo.ok, true);
    const undone = await store2.commitUndoReopen({ undoTicket: closed.undoTickets[0], reopenedTarget: promotedSaved });
    assert.equal(undone.record.place, "top");
    assert.equal(undone.record.pinOrder, closePin.results[0].record.pinOrder);
    assert.equal((await store2.validateUndoReopen({ undoTicket: closed.undoTickets[0] })).ok, false);

    // Undo rejected if a newer edit supersedes post-close revision.
    const closedAgain = await store2.recordCloseSettlement({ targets: [promotedSaved], reason: "close" });
    await store2.applyActions({
      boot: "boot-2",
      catalogId: store2.catalogId,
      workspaceId: store2.getStatus().workspaceId,
      activationGeneration: store2.getStatus().activationGeneration,
      actions: [{ action: "unsettle", target: promotedSaved, expectedRevision: closedAgain.undoTickets[0].postCloseRevision }],
    });
    const supersededUndo = await store2.validateUndoReopen({ undoTicket: closedAgain.undoTickets[0] });
    assert.equal(supersededUndo.ok, false);
    assert.equal(supersededUndo.code, "UNDO_SUPERSEDED");

    // 7. Confirmed deletion retirement: exact (path, sessionId) only, retryable after transient error even if replaced!
    const replacementAtSamePath = saved(sessionRoot, "first-save.jsonl", "sid-replacement");
    await store2.applyActions({
      boot: "boot-2",
      catalogId: store2.catalogId,
      workspaceId: store2.getStatus().workspaceId,
      activationGeneration: store2.getStatus().activationGeneration,
      actions: [{ action: "pin", target: replacementAtSamePath, expectedRevision: 0 }],
    });
    const retired = await store2.retireDeletedConversation(promotedSaved);
    assert.equal(retired.ok, true);
    assert.equal(retired.retired, true);
    assert.equal(store2.getSnapshot().records.some((r) => r.sessionId === "sid-first"), false, "deleted identity retired");
    assert.equal(store2.getSnapshot().records.some((r) => r.sessionId === "sid-replacement"), true, "replacement at same path untouched");

    // Retryable retirement from server-owned evidence when disk write fails first, then succeeds.
    let failOnce = true;
    const flakyFs = {
      ...(await import("node:fs/promises")),
      async rename(src, dst) {
        if (failOnce && dst === path.resolve(store2.storageFile)) {
          failOnce = false;
          throw Object.assign(new Error("EIO transient"), { code: "EIO" });
        }
        const fs = await import("node:fs/promises");
        return fs.rename(src, dst);
      },
    };
    const storeFlaky = createSidebarOrganizationStore({ agentDir, sessionRoot, bootIdentity: "boot-3", fsOps: flakyFs });
    await storeFlaky.open();
    const failedRetire = await storeFlaky.retireDeletedConversation(replacementAtSamePath);
    assert.equal(failedRetire.ok, false);
    assert.equal(failedRetire.retryable, true);
    assert.equal(storeFlaky.getStatus().pendingRetirementCount, 1);
    const retried = await storeFlaky.retryPendingRetirements();
    assert.equal(retried.ok, true);
    assert.equal(retried.remainingCount, 0);
    assert.equal(storeFlaky.getSnapshot().records.some((r) => r.sessionId === "sid-replacement"), false);

    // 8. Shutdown refuses new writes and flushes final verified promotions within deadline.
    const lateBlank = issueTransientIdentity({ boot: "boot-3", tabId: "t-late", createdAt: "c-late", generation: 1 });
    await storeFlaky.applyActions({
      boot: "boot-3",
      catalogId: storeFlaky.catalogId,
      workspaceId: storeFlaky.getStatus().workspaceId,
      activationGeneration: storeFlaky.getStatus().activationGeneration,
      actions: [{ action: "pin", target: lateBlank, expectedRevision: 0 }],
    });
    const lateSaved = saved(sessionRoot, "late-flush.jsonl", "sid-late");
    const shutdown = await storeFlaky.beginShutdown({
      deadlineMs: 2_000,
      finalPromotions: [{ transient: lateBlank, saved: lateSaved }],
    });
    assert.equal(shutdown.ok, true);
    assert.equal(shutdown.promotedCount, 1);
    await assert.rejects(
      storeFlaky.applyActions({
        boot: "boot-3",
        catalogId: storeFlaky.catalogId,
        workspaceId: storeFlaky.getStatus().workspaceId,
        activationGeneration: storeFlaky.getStatus().activationGeneration,
        actions: [{ action: "pin", target: unknownSaved, expectedRevision: 1 }],
      }),
      (error) => error?.code === "STORE_SHUTTING_DOWN",
    );
    const afterShutdown = createSidebarOrganizationStore({ agentDir, sessionRoot, bootIdentity: "boot-4" });
    await afterShutdown.open();
    assert.ok(afterShutdown.getSnapshot().records.some((r) => r.sessionId === "sid-late" && r.pinOrder > 0));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("mid-flight corruption retains last good view, batch byte limit and store byte limit reject safely, and pin-only Undo preserves undefined place", async () => {
  const { root, agentDir, sessionRoot } = await makeFixture();
  try {
    const store = createSidebarOrganizationStore({ agentDir, sessionRoot, bootIdentity: "b1", maxStoreBytes: 4096 });
    await store.open();
    const st = store.getStatus();
    const sPinOnly = saved(sessionRoot, "pin-only-undo.jsonl", "sid-pin-only-undo");

    // Batch payload >256 KiB rejected before applying.
    await assert.rejects(
      store.applyActions({
        boot: "b1",
        catalogId: store.catalogId,
        workspaceId: st.workspaceId,
        activationGeneration: st.activationGeneration,
        payloadBytes: 300 * 1024,
        actions: [{ action: "pin", target: sPinOnly, expectedRevision: 0 }],
      }),
      (error) => error?.code === "BATCH_LIMIT_EXCEEDED",
    );

    // Pin-only (place === undefined) -> Close -> Undo restores pinOrder with place still undefined!
    const pinned = await store.applyActions({
      boot: "b1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{ action: "pin", target: sPinOnly, expectedRevision: 0 }],
    });
    assert.equal(pinned.results[0].record.place, undefined);
    const closed = await store.recordCloseSettlement({ targets: [sPinOnly], reason: "close" });
    const undone = await store.commitUndoReopen({ undoTicket: closed.undoTickets[0], reopenedTarget: sPinOnly });
    assert.equal(undone.record.place, undefined, "pin-only legacy settlement must keep place undefined on Undo");
    assert.equal(undone.record.pinOrder, pinned.results[0].record.pinOrder);

    // Store byte limit rejects without evicting existing record!
    const hugeActions = Array.from({ length: 20 }, (_, i) => ({
      action: "pin",
      target: saved(sessionRoot, `${"a".repeat(200)}-${i}.jsonl`, `sid-big-${i}`),
      expectedRevision: 0,
    }));
    await assert.rejects(
      store.applyActions({
        boot: "b1",
        catalogId: store.catalogId,
        workspaceId: st.workspaceId,
        activationGeneration: st.activationGeneration,
        actions: hugeActions,
      }),
      (error) => error?.code === "STORAGE_LIMIT_EXCEEDED",
    );
    assert.equal(store.getSnapshot().records.length, 1, "existing record must remain intact after byte-limit rejection");

    // Mid-flight external corruption: next write degrades read-only while retaining last good view in memory!
    await writeFile(store.storageFile, "{ corrupted-mid-flight", "utf8");
    await assert.rejects(
      store.applyActions({
        boot: "b1",
        catalogId: store.catalogId,
        workspaceId: st.workspaceId,
        activationGeneration: st.activationGeneration,
        actions: [{ action: "unpin", target: sPinOnly, expectedRevision: undone.record.revision }],
      }),
      (error) => error?.code === "STORE_READ_ONLY",
    );
    const degradedSnap = store.getSnapshot();
    assert.equal(degradedSnap.status, "degraded");
    assert.equal(degradedSnap.readOnly, true);
    assert.equal(degradedSnap.errorCode, "CORRUPT_STORE");
    assert.ok(degradedSnap.records.some((r) => r.sessionId === "sid-pin-only-undo"), "last good view must be retained in degraded mode");
    assert.equal(await readFile(store.storageFile, "utf8"), "{ corrupted-mid-flight", "corrupt file must stay untouched");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("R2-1: applyActions separates async batch verification from synchronous final live guard and preserves order, revisions, and partial success", async () => {
  const { root, agentDir, sessionRoot } = await makeFixture();
  try {
    const store = createSidebarOrganizationStore({ agentDir, sessionRoot, bootIdentity: "boot-r2-1" });
    await store.open();
    const st = store.getStatus();
    const sA = saved(sessionRoot, "a.jsonl", "sid-a");
    const sB = saved(sessionRoot, "b.jsonl", "sid-b");
    const sC = saved(sessionRoot, "c.jsonl", "sid-c");

    // Seed A (pinned + top), B (top), C (pinned + top).
    const seeded = await store.applyActions({
      boot: "boot-r2-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [
        { action: "unsettle", target: sA, expectedRevision: 0 },
        { action: "unsettle", target: sB, expectedRevision: 0 },
        { action: "unsettle", target: sC, expectedRevision: 0 },
      ],
    });
    assert.equal(seeded.statusCode, 200);
    const pinnedAC = await store.applyActions({
      boot: "boot-r2-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [
        { action: "pin", target: sA, expectedRevision: 1 },
        { action: "pin", target: sC, expectedRevision: 1 },
      ],
    });
    assert.equal(pinnedAC.statusCode, 200);
    const revA = pinnedAC.results[0].record.revision;
    const revB = seeded.results[1].record.revision;
    const revC = pinnedAC.results[1].record.revision;

    // 1. Work starts on A while B's async verifyTarget is delayed -> A must fail CONVERSATION_ACTIVE
    //    keeping pinOrder 1 and revA, while B settles with partial success. Client activity is ignored.
    const liveBySession = new Map([
      ["sid-a", { working: false, pendingInput: false, completionSerial: 1, activityAt: 1000 }],
      ["sid-b", { working: false, pendingInput: false, completionSerial: 0, activityAt: 1000 }],
      ["sid-c", { working: false, pendingInput: false, completionSerial: 3, activityAt: 3000 }],
    ]);
    let resolveBGate;
    let bGateReached;
    const bReachedPromise = new Promise((r) => { bGateReached = r; });
    const bGatePromise = new Promise((r) => { resolveBGate = r; });

    const batchPromise = store.applyActions({
      boot: "boot-r2-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [
        // Supplying stale/untrusted activity: { working: false } must be overridden by verifyLiveTarget.
        { action: "settle", target: sA, expectedRevision: revA, activity: { working: false, pendingInput: false, completionSerial: 0 } },
        { action: "settle", target: sB, expectedRevision: revB, activity: { working: false, pendingInput: false, completionSerial: 0 } },
        { action: "settle", target: sC, expectedRevision: revC, activity: { working: false, pendingInput: false, completionSerial: 0 } },
      ],
      verifyTarget: async (target) => {
        if (target.sessionId === "sid-b") {
          bGateReached();
          await bGatePromise;
        }
        return { ok: true };
      },
      verifyLiveTarget: (target) => ({
        ok: true,
        activity: { ...liveBySession.get(target.sessionId) },
      }),
    });

    await bReachedPromise;
    // After A already passed verifyTarget, A starts working and C advances completionSerial while idle.
    liveBySession.get("sid-a").working = true;
    liveBySession.get("sid-c").completionSerial = 7;
    liveBySession.get("sid-c").activityAt = 7000;
    resolveBGate();

    const batchRes = await batchPromise;
    assert.equal(batchRes.statusCode, 200);
    assert.equal(batchRes.committed, true);
    assert.equal(batchRes.partial, true);
    assert.deepEqual(batchRes.results.map((r) => r.index), [0, 1, 2]);

    assert.equal(batchRes.results[0].ok, false);
    assert.equal(batchRes.results[0].code, "CONVERSATION_ACTIVE");
    assert.equal(batchRes.results[0].currentRevision, revA);
    assert.equal(batchRes.results[0].currentState.pinOrder, 1);

    assert.equal(batchRes.results[1].ok, true);
    assert.equal(batchRes.results[1].record.place, "settled");
    assert.equal(batchRes.results[1].record.revision, revB + 1);

    assert.equal(batchRes.results[2].ok, true);
    assert.equal(batchRes.results[2].record.place, "settled");
    assert.equal(batchRes.results[2].record.mark.serial, 7, "post-await completionSerial must be recorded");
    assert.equal(batchRes.results[2].record.mark.at, 7000);

    const snap = store.getSnapshot();
    const recA = snap.records.find((r) => r.sessionId === "sid-a");
    assert.equal(recA.place, "top");
    assert.equal(recA.pinOrder, 1);
    assert.equal(recA.revision, revA);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("R2-3: rebindRetainedTabs guards workspace/activation and preserves unrelated records on retry", async () => {
  const { root, agentDir, sessionRoot } = await makeFixture();
  try {
    const store1 = createSidebarOrganizationStore({ agentDir, sessionRoot, bootIdentity: "boot-1" });
    await store1.open();
    const st1 = store1.getStatus();
    const retainedSavedT = issueTransientIdentity({ boot: "boot-1", tabId: "t-1", createdAt: "c1", generation: 1 });
    const retainedBlankT = issueTransientIdentity({ boot: "boot-1", tabId: "t-2", createdAt: "c2", generation: 1 });
    const orphanT = issueTransientIdentity({ boot: "boot-1", tabId: "t-orphan", createdAt: "c3", generation: 1 });
    const unrelatedSaved = saved(sessionRoot, "unrelated.jsonl", "sid-unrelated");

    await store1.applyActions({
      boot: "boot-1",
      catalogId: store1.catalogId,
      workspaceId: st1.workspaceId,
      activationGeneration: st1.activationGeneration,
      actions: [
        { action: "pin", target: retainedSavedT, expectedRevision: 0 },
        { action: "pin", target: retainedBlankT, expectedRevision: 0 },
        { action: "pin", target: orphanT, expectedRevision: 0 },
        { action: "pin", target: unrelatedSaved, expectedRevision: 0 },
      ],
    });

    const store2 = createSidebarOrganizationStore({ agentDir, sessionRoot, bootIdentity: "boot-2" });
    await store2.open();
    const st2 = store2.getStatus();

    // Stale activationGeneration must be rejected without mutating or dropping anything.
    await assert.rejects(
      store2.rebindRetainedTabs({
        bindings: [{ token: retainedBlankT.token, tabId: "t-2", createdAt: "c2", generation: 1 }],
        dropUnmatchedTransients: true,
        workspaceId: st2.workspaceId,
        activationGeneration: st2.activationGeneration + 1,
      }),
      (err) => err?.code === "STALE_ACTIVATION",
    );
    assert.equal(store2.getSnapshot().records.length, 4, "rejected stale rebind must not drop any record");

    // Current-boot new blank tab created before retry must survive dropUnmatchedTransients.
    const newBoot2T = issueTransientIdentity({ boot: "boot-2", tabId: "t-new", createdAt: "c4", generation: 1 });
    await store2.applyActions({
      boot: "boot-2",
      catalogId: store2.catalogId,
      workspaceId: st2.workspaceId,
      activationGeneration: st2.activationGeneration,
      actions: [{ action: "pin", target: newBoot2T, expectedRevision: 0 }],
    });

    const promotedSaved = saved(sessionRoot, "retained-1.jsonl", "sid-ret-1");
    const res = await store2.rebindRetainedTabs({
      bindings: [
        { token: retainedSavedT.token, saved: promotedSaved },
        { token: retainedBlankT.token, tabId: "t-2", createdAt: "c2", generation: 1 },
      ],
      dropUnmatchedTransients: true,
      workspaceId: st2.workspaceId,
      activationGeneration: st2.activationGeneration,
    });
    assert.deepEqual(res.promoted, [retainedSavedT.token]);
    assert.deepEqual(res.rebound, [retainedBlankT.token]);
    assert.deepEqual(res.dropped, [orphanT.token]);

    const snap = store2.getSnapshot();
    assert.equal(snap.records.find((r) => r.sessionId === "sid-ret-1")?.pinOrder, 1);
    assert.equal(snap.records.find((r) => r.kind === "transient" && r.token === retainedBlankT.token)?.boot, "boot-2");
    assert.equal(snap.records.find((r) => r.kind === "transient" && r.token === newBoot2T.token)?.boot, "boot-2");
    assert.equal(snap.records.find((r) => r.sessionId === "sid-unrelated")?.pinOrder, 4);
    assert.equal(snap.records.some((r) => r.token === orphanT.token), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("R1-1: validateUndoReopen rechecks latest state after async verifyIdentity", async () => {
  const { root, agentDir, sessionRoot } = await makeFixture();
  try {
    const store = createSidebarOrganizationStore({ agentDir, sessionRoot, bootIdentity: "boot-r1-1" });
    await store.open();
    const st = store.getStatus();
    const target = saved(sessionRoot, "undo-race.jsonl", "sid-undo-race");

    // Seed top + pinned -> close -> Undo ticket at postCloseRevision.
    await store.applyActions({
      boot: "boot-r1-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{ action: "unsettle", target, expectedRevision: 0 }],
    });
    await store.applyActions({
      boot: "boot-r1-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{ action: "pin", target, expectedRevision: 1 }],
    });
    const closed = await store.recordCloseSettlement({ targets: [target], reason: "close" });
    const ticket = closed.undoTickets[0];
    assert.equal(ticket.postCloseRevision, 3);

    // Concurrent edit during async verifyIdentity wait must reject with UNDO_SUPERSEDED.
    let gateReached;
    let releaseGate;
    const reached = new Promise((r) => { gateReached = r; });
    const gate = new Promise((r) => { releaseGate = r; });

    const validationPromise = store.validateUndoReopen({
      undoTicket: ticket,
      verifyIdentity: async () => {
        gateReached();
        await gate;
        return { ok: true };
      },
    });

    await reached;
    const remoteEdit = await store.applyActions({
      boot: "boot-r1-1",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{ action: "pin", target, expectedRevision: ticket.postCloseRevision }],
    });
    assert.equal(remoteEdit.statusCode, 200);
    releaseGate();

    const check = await validationPromise;
    assert.equal(check.ok, false, "edit during verifyIdentity wait must invalidate Undo");
    assert.equal(check.statusCode, 409);
    assert.equal(check.code, "UNDO_SUPERSEDED");
    assert.equal(check.currentState?.revision, 4);

    // Workspace switch during verifyIdentity wait must also invalidate Undo.
    const closed2 = await store.recordCloseSettlement({ targets: [target], reason: "close" });
    const ticket2 = closed2.undoTickets[0];
    let gate2Reached;
    let releaseGate2;
    const reached2 = new Promise((r) => { gate2Reached = r; });
    const gate2 = new Promise((r) => { releaseGate2 = r; });

    const switchValidation = store.validateUndoReopen({
      undoTicket: ticket2,
      verifyIdentity: async () => {
        gate2Reached();
        await gate2;
        return { ok: true };
      },
    });
    await reached2;
    const staged = await store.stageWorkspaceSwitch({ targetKind: "new_workspace" });
    await store.commitWorkspaceSwitch(staged.switchId);
    releaseGate2();

    const switchCheck = await switchValidation;
    assert.equal(switchCheck.ok, false, "workspace switch during verifyIdentity wait must invalidate Undo");
    assert.equal(switchCheck.statusCode, 409);
    assert.ok(switchCheck.code === "STALE_ACTIVATION" || switchCheck.code === "UNDO_UNAVAILABLE");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("R1-2: recordCloseSettlement guards retries with expected revisions inside store lock for saved, transient, and promotion", async () => {
  const { root, agentDir, sessionRoot } = await makeFixture();
  try {
    const store = createSidebarOrganizationStore({ agentDir, sessionRoot, bootIdentity: "boot-r1-2" });
    await store.open();
    const st = store.getStatus();
    const s1 = saved(sessionRoot, "retry-saved.jsonl", "sid-retry-saved");

    // 1. Saved thread: top + pin1 (rev 2) -> remote unpin (rev 3) + pin2 (rev 4) -> guarded retry at rev 2 conflicts!
    await store.applyActions({
      boot: "boot-r1-2",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{ action: "unsettle", target: s1, expectedRevision: 0 }],
    });
    await store.applyActions({
      boot: "boot-r1-2",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{ action: "pin", target: s1, expectedRevision: 1 }],
    });
    await store.applyActions({
      boot: "boot-r1-2",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{ action: "unpin", target: s1, expectedRevision: 2 }],
    });
    const repin = await store.applyActions({
      boot: "boot-r1-2",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{ action: "pin", target: s1, expectedRevision: 3 }],
    });
    assert.equal(repin.results[0].record.pinOrder, 2);
    assert.equal(repin.results[0].record.revision, 4);

    await assert.rejects(
      store.recordCloseSettlement({
        targets: [{ target: s1, expectedRevision: 2 }],
        reason: "close",
        workspaceId: st.workspaceId,
        activationGeneration: st.activationGeneration,
      }),
      (err) => err?.statusCode === 409 && err?.code === "REVISION_CONFLICT",
    );
    const recAfterConflict = store.getSnapshot().records.find((r) => r.sessionId === "sid-retry-saved");
    assert.equal(recAfterConflict.place, "top");
    assert.equal(recAfterConflict.pinOrder, 2);
    assert.equal(recAfterConflict.revision, 4);

    // 2. Promotion retry guard: transient rev 2 promoting to saved rev 0 -> remote edits saved to rev 1 -> conflicts!
    const tPromo = issueTransientIdentity({ boot: "boot-r1-2", tabId: "t-promo", createdAt: "c-promo", generation: 1 });
    const sPromo = saved(sessionRoot, "retry-promo.jsonl", "sid-retry-promo");
    await store.recordNewLiveConversation({ target: tPromo });
    await store.applyActions({
      boot: "boot-r1-2",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{ action: "pin", target: tPromo, expectedRevision: 1 }],
    });
    await store.applyActions({
      boot: "boot-r1-2",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{ action: "pin", target: sPromo, expectedRevision: 0 }],
    });
    await assert.rejects(
      store.recordCloseSettlement({
        targets: [{ target: sPromo, promoteFromTransient: tPromo, expectedRevision: 0, expectedTransientRevision: 2 }],
        reason: "close",
        workspaceId: st.workspaceId,
        activationGeneration: st.activationGeneration,
      }),
      (err) => err?.statusCode === 409 && err?.code === "REVISION_CONFLICT",
    );
    assert.ok(store.getSnapshot().records.find((r) => r.kind === "transient" && r.token === tPromo.token), "transient must not be deleted on conflict");
    assert.equal(store.getSnapshot().records.find((r) => r.sessionId === "sid-retry-promo")?.revision, 1);

    // 3. Matching expectedRevision succeeds cleanly.
    const tClean = issueTransientIdentity({ boot: "boot-r1-2", tabId: "t-clean", createdAt: "c-clean", generation: 1 });
    await store.recordNewLiveConversation({ target: tClean });
    const okRetry = await store.recordCloseSettlement({
      targets: [{ target: tClean, expectedRevision: 1 }],
      reason: "close",
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
    });
    assert.equal(okRetry.ok, true);
    assert.equal(okRetry.committed, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("wakeConversationIfStale supports under-lock verifyLiveTarget resampling and owner checks without spurious disk writes", async () => {
  const { root, agentDir, sessionRoot } = await makeFixture("wake-verify-live-");
  try {
    const store = createSidebarOrganizationStore({ agentDir, sessionRoot, bootIdentity: "boot-wake-live" });
    await store.open();
    const st = store.getStatus();
    const s1 = saved(sessionRoot, "wake-live.jsonl", "sid-wake-live");

    await store.recordNewLiveConversation({ target: s1 });
    const rev1 = store.getSnapshot().records.find((r) => r.sessionId === "sid-wake-live").revision;

    let releaseVerify;
    let verifyReached;
    const verifyReachedPromise = new Promise((resolve) => { verifyReached = resolve; });
    const verifyHoldPromise = new Promise((resolve) => { releaseVerify = resolve; });

    let liveState = {
      alive: true,
      working: false,
      pendingInput: false,
      completionSerial: 1,
      activityAt: 1000,
    };

    // Hold Settle inside async verifyTarget while a wake queues behind it with stale working=true.
    const settlePromise = store.applyActions({
      boot: "boot-wake-live",
      catalogId: store.catalogId,
      workspaceId: st.workspaceId,
      activationGeneration: st.activationGeneration,
      actions: [{ action: "settle", target: s1, expectedRevision: rev1 }],
      verifyTarget: async () => {
        verifyReached();
        await verifyHoldPromise;
        return { ok: true };
      },
      verifyLiveTarget: () => ({
        ok: true,
        activity: {
          working: liveState.working,
          pendingInput: liveState.pendingInput,
          completionSerial: liveState.completionSerial,
          activityAt: liveState.activityAt,
        },
      }),
    });
    await verifyReachedPromise;

    liveState.working = true;
    const queuedWakePromise = store.wakeConversationIfStale({
      target: s1,
      activity: { working: true, pendingInput: false, completionSerial: 1, activityAt: 1500 },
      verifyLiveTarget: () => {
        if (!liveState.alive) return { ok: false, reason: "closed" };
        return {
          ok: true,
          activity: {
            working: liveState.working,
            pendingInput: liveState.pendingInput,
            completionSerial: liveState.completionSerial,
            activityAt: liveState.activityAt,
          },
        };
      },
    });

    // Turn finishes before Settle releases validation.
    liveState.working = false;
    liveState.completionSerial = 2;
    liveState.activityAt = 2000;
    releaseVerify();

    const settleRes = await settlePromise;
    const wakeRes = await queuedWakePromise;
    assert.equal(settleRes.statusCode, 200);
    assert.equal(settleRes.results[0].record.place, "settled");
    assert.equal(settleRes.results[0].record.mark.serial, 2);
    assert.equal(wakeRes.ok, true);
    assert.equal(wakeRes.woken, false, "under-lock resampled idle activity must not undo newer Settle");

    const settledRev = store.getStatus().revision;
    const diskAfterSettle = await readFile(store.getStatus().storageFile, "utf8");
    assert.equal(store.getSnapshot().records.find((r) => r.sessionId === "sid-wake-live").place, "settled");

    // Stale owner rejection under lock must not wake or touch disk even when working=true.
    liveState.alive = false;
    liveState.working = true;
    const closedWake = await store.wakeConversationIfStale({
      target: s1,
      verifyLiveTarget: () => ({ ok: false, reason: "closed" }),
    });
    assert.equal(closedWake.ok, true);
    assert.equal(closedWake.woken, false);
    assert.equal(closedWake.reason, "closed");
    assert.equal(store.getStatus().revision, settledRev);
    assert.equal(await readFile(store.getStatus().storageFile, "utf8"), diskAfterSettle);

    // Positive control: live owner with newer completion serial wakes cleanly.
    liveState.alive = true;
    liveState.working = false;
    liveState.completionSerial = 3;
    liveState.activityAt = 3000;
    const newerWake = await store.wakeConversationIfStale({
      target: s1,
      verifyLiveTarget: () => ({
        ok: true,
        activity: {
          working: liveState.working,
          pendingInput: liveState.pendingInput,
          completionSerial: liveState.completionSerial,
          activityAt: liveState.activityAt,
        },
      }),
    });
    assert.equal(newerWake.ok, true);
    assert.equal(newerWake.woken, true);
    assert.equal(newerWake.record.place, "top");

    // Non-function verifyLiveTarget is rejected with 400 INVALID_ARGUMENT.
    await assert.rejects(
      store.wakeConversationIfStale({ target: s1, verifyLiveTarget: "not-a-fn" }),
      (err) => err?.statusCode === 400 && err?.code === "INVALID_ARGUMENT",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
