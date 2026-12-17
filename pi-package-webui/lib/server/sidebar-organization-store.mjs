import { randomUUID } from "node:crypto";
import {
  WEBUI_WORKSPACE_LIMIT,
  computeWorkspaceV1Digest,
  deleteWebuiWorkspace,
  inspectWebuiWorkspaces,
  saveWebuiWorkspace,
  verifyWebuiWorkspaceSnapshot,
} from "../webui-workspaces.mjs";
import {
  DEFAULT_LOCK_TIMEOUT_MS,
  enqueueFileMutation,
  readStrictJsonFile,
  withPrivateFileLock,
  writeAtomicJson,
} from "./private-json-store.mjs";
import {
  MAX_BATCH_ACTIONS,
  MAX_BATCH_BYTES,
  MAX_STORE_BYTES,
  MAX_STORE_RECORDS,
  MAX_WORKSPACE_NAME_LENGTH,
  SIDEBAR_STORE_VERSION,
  VALID_ORGANIZATION_ACTIONS,
  VALID_ORGANIZATION_PLACES,
  assertNoDraftData,
  canonicalizePathForIdentity,
  computeCatalogId,
  durableIdentityKey,
  isActivityNewerThanMark,
  isNonEmptyBoundedString,
  normalizeCompletionMark,
  normalizeOrganizationTarget,
  normalizeSavedIdentity,
  normalizeTransientIdentity,
  normalizeWorkspaceId,
  sidebarStoreFile,
  transientIdentitiesMatch,
  transientIdentityKey,
} from "./sidebar-identity.mjs";
import {
  buildLegacyV1Destination,
  buildV1Projection,
  captureWorkspaceSnapshot,
  computeInactiveOnlyTopIdentities,
  countDistinctRecords,
  evaluateSavedSidebarEligibility,
  isSaveableWorkspaceSnapshot,
  normalizeScopedOpenMember,
} from "./sidebar-workspace-snapshots.mjs";

const CLOSE_SETTLEMENT_REASONS = new Set([
  "close",
  "classic_close",
  "group_close",
  "direct_delete",
  "delete_stop_fallback",
]);
const NON_SETTLING_CLOSE_REASONS = new Set(["workspace_switch", "shutdown"]);
const MAX_PROMOTION_ALIASES = 2_048;
const MAX_SUPERSEDED_TRANSIENTS = 2_048;
const MAX_UNDO_TICKETS = 256;

function storeError(statusCode, code, message, extra = {}) {
  return Object.assign(new Error(message), { statusCode, code, ...extra });
}

function nowIso(now) {
  return new Date(now()).toISOString();
}

function makeEmptyWorkingCopy(workspaceId, timestampIso) {
  return {
    workspaceId,
    createdAt: timestampIso,
    updatedAt: timestampIso,
    sourceNamedWorkspaceId: null,
    sourceNamedRevisionId: null,
    dirty: false,
    hasLocalDraftsHint: false,
    records: {},
    openMembers: [],
    groups: [],
    activeTabId: null,
  };
}

function makeInitialState(catalogId, initialWorkspaceId, timestampIso) {
  return {
    version: SIDEBAR_STORE_VERSION,
    catalogId,
    revision: 0,
    pinSerial: 0,
    initialWorkspaceId,
    activeWorkspaceId: initialWorkspaceId,
    activationGeneration: 1,
    activeWorkingCopy: makeEmptyWorkingCopy(initialWorkspaceId, timestampIso),
    namedWorkspaces: {},
    automaticDraft: null,
    pendingNamedSave: null,
    pendingSwitch: null,
  };
}

function validateRecordShape(key, record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) return false;
  assertNoDraftData(record, "stored sidebar record");
  if (record.kind === "saved") {
    const saved = normalizeSavedIdentity(record);
    if (!saved || saved.key !== key) return false;
  } else if (record.kind === "transient") {
    const transient = normalizeTransientIdentity(record);
    if (!transient || transient.key !== key) return false;
  } else {
    return false;
  }
  if (record.place !== undefined && !VALID_ORGANIZATION_PLACES.includes(record.place)) return false;
  if (record.pinOrder !== undefined && record.pinOrder !== null) {
    if (!Number.isSafeInteger(record.pinOrder) || record.pinOrder <= 0) return false;
  }
  if (record.mark !== undefined && record.mark !== null) {
    if (!normalizeCompletionMark(record.mark)) return false;
  }
  if (!Number.isSafeInteger(record.revision) || record.revision < 0) return false;
  return true;
}

function validateRecordsMap(records) {
  if (!records || typeof records !== "object" || Array.isArray(records)) return false;
  for (const [key, record] of Object.entries(records)) {
    if (!validateRecordShape(key, record)) return false;
  }
  return true;
}

function validateSnapshotShape(snapshot) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return false;
  assertNoDraftData(snapshot, "stored workspace snapshot");
  if (typeof snapshot.hasLocalDraftsHint !== "boolean") return false;
  if (!validateRecordsMap(snapshot.records)) return false;
  if (!Array.isArray(snapshot.openMembers)) return false;
  if (!Array.isArray(snapshot.groups)) return false;
  if (snapshot.activeTabId !== null && typeof snapshot.activeTabId !== "string") return false;
  return true;
}

function validatePersistedState(raw, expectedCatalogId) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, code: "CORRUPT_STORE", message: "Sidebar store must be a JSON object" };
  }
  if (Number.isSafeInteger(raw.version) && raw.version > SIDEBAR_STORE_VERSION) {
    return {
      ok: false,
      code: "UNSUPPORTED_VERSION",
      message: `Sidebar store version ${raw.version} is newer than supported version ${SIDEBAR_STORE_VERSION}`,
    };
  }
  if (raw.version !== SIDEBAR_STORE_VERSION) {
    return {
      ok: false,
      code: "CORRUPT_STORE",
      message: `Unsupported sidebar store version ${JSON.stringify(raw.version)}`,
    };
  }
  if (raw.catalogId !== expectedCatalogId) {
    return {
      ok: false,
      code: "FOREIGN_CATALOG",
      message: "Sidebar store belongs to a different catalog scope",
    };
  }
  if (!Number.isSafeInteger(raw.revision) || raw.revision < 0) {
    return { ok: false, code: "CORRUPT_STORE", message: "Invalid sidebar store revision" };
  }
  if (!Number.isSafeInteger(raw.pinSerial) || raw.pinSerial < 0) {
    return { ok: false, code: "CORRUPT_STORE", message: "Invalid sidebar store pinSerial" };
  }
  if (!Number.isSafeInteger(raw.activationGeneration) || raw.activationGeneration < 1) {
    return { ok: false, code: "CORRUPT_STORE", message: "Invalid activationGeneration" };
  }
  if (!normalizeWorkspaceId(raw.initialWorkspaceId) || !normalizeWorkspaceId(raw.activeWorkspaceId)) {
    return { ok: false, code: "CORRUPT_STORE", message: "Invalid workspace identity" };
  }
  const wc = raw.activeWorkingCopy;
  if (!wc || typeof wc !== "object" || Array.isArray(wc) || wc.workspaceId !== raw.activeWorkspaceId) {
    return { ok: false, code: "CORRUPT_STORE", message: "Invalid activeWorkingCopy" };
  }
  try {
    assertNoDraftData(raw, "stored sidebar state");
    if (typeof wc.dirty !== "boolean" || typeof wc.hasLocalDraftsHint !== "boolean") {
      return { ok: false, code: "CORRUPT_STORE", message: "Invalid activeWorkingCopy flags" };
    }
    if (!validateRecordsMap(wc.records)) {
      return { ok: false, code: "CORRUPT_STORE", message: "Invalid activeWorkingCopy records" };
    }
    if (!raw.namedWorkspaces || typeof raw.namedWorkspaces !== "object" || Array.isArray(raw.namedWorkspaces)) {
      return { ok: false, code: "CORRUPT_STORE", message: "Invalid namedWorkspaces map" };
    }
    for (const [id, named] of Object.entries(raw.namedWorkspaces)) {
      if (!named || typeof named !== "object" || named.id !== id || !isNonEmptyBoundedString(named.name, MAX_WORKSPACE_NAME_LENGTH)) {
        return { ok: false, code: "CORRUPT_STORE", message: "Invalid named workspace entry" };
      }
      if (!isNonEmptyBoundedString(named.revisionId, 128) || !validateSnapshotShape(named.snapshot)) {
        return { ok: false, code: "CORRUPT_STORE", message: "Invalid named workspace snapshot" };
      }
    }
    if (raw.automaticDraft !== null) {
      if (!raw.automaticDraft || typeof raw.automaticDraft !== "object"
        || !isNonEmptyBoundedString(raw.automaticDraft.revisionId, 128)
        || !validateSnapshotShape(raw.automaticDraft.snapshot)) {
        return { ok: false, code: "CORRUPT_STORE", message: "Invalid automaticDraft snapshot" };
      }
    }
    if (raw.pendingNamedSave !== null && raw.pendingNamedSave !== undefined) {
      if (typeof raw.pendingNamedSave !== "object" || Array.isArray(raw.pendingNamedSave)
        || !isNonEmptyBoundedString(raw.pendingNamedSave.workspaceId, 128)
        || !isNonEmptyBoundedString(raw.pendingNamedSave.revisionId, 128)) {
        return { ok: false, code: "CORRUPT_STORE", message: "Invalid pendingNamedSave" };
      }
    }
    if (raw.pendingSwitch !== null && raw.pendingSwitch !== undefined) {
      if (typeof raw.pendingSwitch !== "object" || Array.isArray(raw.pendingSwitch)
        || !isNonEmptyBoundedString(raw.pendingSwitch.switchId, 128)) {
        return { ok: false, code: "CORRUPT_STORE", message: "Invalid pendingSwitch" };
      }
    }
    if (countDistinctRecords(raw) > MAX_STORE_RECORDS) {
      return { ok: false, code: "STORAGE_LIMIT_EXCEEDED", message: "Stored record count exceeds limit" };
    }
  } catch (error) {
    return {
      ok: false,
      code: error?.code === "DRAFT_DATA_FORBIDDEN" ? "CORRUPT_STORE" : "CORRUPT_STORE",
      message: error instanceof Error ? error.message : String(error),
    };
  }
  return { ok: true, state: raw };
}

function publicRecordView(record) {
  if (!record) return null;
  const base = record.kind === "saved"
    ? {
        kind: "saved",
        sessionId: record.sessionId,
        path: record.path,
        pathKey: record.pathKey,
      }
    : {
        kind: "transient",
        token: record.token,
        boot: record.boot,
        tabId: record.tabId,
        createdAt: record.createdAt,
        generation: record.generation,
      };
  return {
    ...base,
    ...(record.place !== undefined ? { place: record.place } : {}),
    ...(record.pinOrder !== undefined ? { pinOrder: record.pinOrder } : {}),
    ...(record.mark ? { mark: { ...record.mark } } : {}),
    revision: record.revision,
  };
}

function createRecordFromTarget(target, timestampIso) {
  if (target.kind === "saved") {
    return {
      kind: "saved",
      sessionId: target.sessionId,
      path: target.path,
      pathKey: target.pathKey,
      revision: 0,
      updatedAt: timestampIso,
    };
  }
  return {
    kind: "transient",
    token: target.token,
    boot: target.boot,
    tabId: target.tabId,
    createdAt: target.createdAt,
    generation: target.generation,
    revision: 0,
    updatedAt: timestampIso,
  };
}

function workspaceSummaryFromNamed(named) {
  const openMembers = Array.isArray(named.snapshot?.openMembers) ? named.snapshot.openMembers : [];
  const savedUnsettledCount = Object.values(named.snapshot?.records || {})
    .filter((record) => record.kind === "saved" && record.place === "top").length;
  const pinCount = Object.values(named.snapshot?.records || {})
    .filter((record) => Number.isSafeInteger(record.pinOrder) && record.pinOrder > 0).length;
  return {
    id: named.id,
    name: named.name,
    savedAt: named.savedAt,
    revisionId: named.revisionId,
    originWorkspaceId: named.snapshot?.originWorkspaceId || named.id,
    tabCount: openMembers.length,
    groupCount: Array.isArray(named.snapshot?.groups) ? named.snapshot.groups.length : 0,
    cwds: [...new Set(openMembers.map((member) => member.cwd).filter(Boolean))],
    savedUnsettledCount,
    pinCount,
    hasLocalDraftsHint: named.snapshot?.hasLocalDraftsHint === true,
    v1Compatible: named.v1Compatible === true,
    v1IncompatibleReason: named.v1IncompatibleReason ?? null,
    olderClientsCanSee: named.v1Compatible === true,
    legacyV1Only: false,
    hasScopedSidebar: true,
  };
}

function automaticDraftSummary(draft) {
  if (!draft) return null;
  const openMembers = Array.isArray(draft.snapshot?.openMembers) ? draft.snapshot.openMembers : [];
  const savedUnsettledCount = Object.values(draft.snapshot?.records || {})
    .filter((record) => record.kind === "saved" && record.place === "top").length;
  const pinCount = Object.values(draft.snapshot?.records || {})
    .filter((record) => Number.isSafeInteger(record.pinOrder) && record.pinOrder > 0).length;
  return {
    slotId: "automatic_draft",
    revisionId: draft.revisionId,
    name: draft.name,
    savedAt: draft.savedAt,
    originWorkspaceId: draft.originWorkspaceId,
    sourceNamedWorkspaceId: draft.sourceNamedWorkspaceId ?? null,
    sourceNamedRevisionId: draft.sourceNamedRevisionId ?? null,
    tabCount: openMembers.length,
    groupCount: Array.isArray(draft.snapshot?.groups) ? draft.snapshot.groups.length : 0,
    cwds: [...new Set(openMembers.map((member) => member.cwd).filter(Boolean))],
    savedUnsettledCount,
    pinCount,
    hasLocalDraftsHint: draft.snapshot?.hasLocalDraftsHint === true,
  };
}

function rememberBounded(map, key, value, limit) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > limit) {
    map.delete(map.keys().next().value);
  }
}

function normalizeHiddenSet(hiddenPathKeys) {
  const hidden = new Set();
  if (!hiddenPathKeys) return hidden;
  for (const item of hiddenPathKeys) {
    if (typeof item !== "string" || !item) continue;
    const info = canonicalizePathForIdentity(item);
    hidden.add(info ? info.pathKey : item);
  }
  return hidden;
}

/**
 * Creates a catalog-scoped sidebar organization and workspace persistence store.
 *
 * Construction is pure and touches no files or directories, so callers may safely
 * construct it before or after `initializeWebuiShellRollout` checks prior use and
 * call `open()` after rollout initialization finishes.
 */
export function createSidebarOrganizationStore({
  agentDir,
  sessionRoot,
  customDir = false,
  flat = Boolean(customDir),
  agent = "pi",
  profileDir = agentDir || "",
  catalogId: explicitCatalogId,
  storageFile: explicitStorageFile,
  workspacesFile = null,
  bootIdentity = `boot_${randomUUID()}`,
  initialWorkspaceId: explicitInitialWorkspaceId,
  maxStoreRecords = MAX_STORE_RECORDS,
  maxStoreBytes = MAX_STORE_BYTES,
  lockTimeoutMs = DEFAULT_LOCK_TIMEOUT_MS,
  fsOps,
  platform = process.platform,
  now = Date.now,
  sleep,
  onCleanupError,
  testHooks = {},
} = {}) {
  const catalogId = explicitCatalogId || computeCatalogId({
    sessionRoot,
    customDir,
    flat,
    agent,
    profileDir,
  });
  const storageFile = explicitStorageFile || sidebarStoreFile({ agentDir, catalogId });
  const defaultInitialWorkspaceId = normalizeWorkspaceId(explicitInitialWorkspaceId) || `ws-init-${randomUUID()}`;

  let state = makeInitialState(catalogId, defaultInitialWorkspaceId, nowIso(now));
  let loaded = false;
  let degraded = false;
  let degradedErrorCode = null;
  let degradedErrorMessage = null;
  let acceptingWrites = true;
  let activeWritePromises = new Set();
  let lastRecoveryReport = null;

  // Boot-scoped runtime tracking for promotion reconciliation, clone detachment,
  // Undo single-use validation, and retryable confirmed-deletion retirement.
  const promotedTransients = new Map();
  const supersededTransients = new Map();
  const undoTickets = new Map();
  const pendingRetirements = new Map();

  function lockOptions(timeoutOverride) {
    return {
      timeoutMs: timeoutOverride ?? lockTimeoutMs,
      ...(fsOps ? { fsOps } : {}),
      platform,
      now,
      ...(sleep ? { sleep } : {}),
      onCleanupError,
    };
  }

  function writeOptions() {
    return {
      maxBytes: maxStoreBytes,
      indent: 2,
      ...(fsOps ? { fsOps } : {}),
      platform,
      ...(sleep ? { sleep } : {}),
      onCleanupError,
    };
  }

  function enterDegraded(code, message) {
    degraded = true;
    degradedErrorCode = code;
    degradedErrorMessage = message;
  }

  function clearDegraded() {
    degraded = false;
    degradedErrorCode = null;
    degradedErrorMessage = null;
  }

  function assertWritable({ allowDuringShutdown = false } = {}) {
    if (degraded) {
      throw storeError(503, "STORE_READ_ONLY", `Sidebar store is in read-only degraded mode (${degradedErrorCode})`, {
        degradedErrorCode,
      });
    }
    if (!allowDuringShutdown && !acceptingWrites) {
      throw storeError(503, "STORE_SHUTTING_DOWN", "Sidebar store is shutting down and no longer accepts writes");
    }
  }

  function assertEnvelopeContext({ boot, catalogId: reqCatalogId, workspaceId, activationGeneration }, currentState, {
    requireBoot = true,
    requireCatalog = true,
    requireWorkspace = true,
    requireActivation = true,
  } = {}) {
    if (requireCatalog && reqCatalogId !== catalogId) {
      throw storeError(409, "STALE_CATALOG", "Catalog scope changed; refresh sidebar state", {
        catalogId,
        boot: bootIdentity,
        workspaceId: currentState.activeWorkspaceId,
        activationGeneration: currentState.activationGeneration,
        revision: currentState.revision,
      });
    }
    if (requireBoot && boot !== bootIdentity) {
      throw storeError(409, "STALE_BOOT", "Server boot identity changed; refresh sidebar state", {
        catalogId,
        boot: bootIdentity,
        workspaceId: currentState.activeWorkspaceId,
        activationGeneration: currentState.activationGeneration,
        revision: currentState.revision,
      });
    }
    if (requireWorkspace && workspaceId !== currentState.activeWorkspaceId) {
      throw storeError(409, "STALE_WORKSPACE", "Active workspace changed; refresh sidebar state", {
        catalogId,
        boot: bootIdentity,
        workspaceId: currentState.activeWorkspaceId,
        activationGeneration: currentState.activationGeneration,
        revision: currentState.revision,
      });
    }
    if (requireActivation && activationGeneration !== currentState.activationGeneration) {
      throw storeError(409, "STALE_ACTIVATION", "Workspace activation generation changed; refresh sidebar state", {
        catalogId,
        boot: bootIdentity,
        workspaceId: currentState.activeWorkspaceId,
        activationGeneration: currentState.activationGeneration,
        revision: currentState.revision,
      });
    }
  }

  async function readDiskState() {
    const raw = await readStrictJsonFile(storageFile, { maxBytes: maxStoreBytes, fsOps });
    if (raw.status === "missing") {
      return { ok: true, missing: true, state: null };
    }
    if (raw.status === "error") {
      return {
        ok: false,
        code: raw.code,
        message: raw.error instanceof Error ? raw.error.message : String(raw.error),
      };
    }
    const validated = validatePersistedState(raw.value, catalogId);
    if (!validated.ok) return validated;
    return { ok: true, missing: false, state: validated.state };
  }

  async function persistCandidateState(candidate) {
    if (countDistinctRecords(candidate) > maxStoreRecords) {
      throw storeError(
        507,
        "STORAGE_LIMIT_EXCEEDED",
        `Sidebar store record limit (${maxStoreRecords}) reached`,
        { limit: maxStoreRecords },
      );
    }
    const validated = validatePersistedState(candidate, catalogId);
    if (!validated.ok) {
      throw storeError(500, validated.code, validated.message);
    }
    let cleanupError = null;
    const writeResult = await writeAtomicJson(storageFile, candidate, {
      ...writeOptions(),
      onCleanupError: (err) => {
        cleanupError = err;
        onCleanupError?.(err);
      },
    });
    state = candidate;
    loaded = true;
    clearDegraded();
    return { writeResult, cleanupError };
  }

  async function runSerializedWrite(operation, { allowDuringShutdown = false, timeoutMs } = {}) {
    assertWritable({ allowDuringShutdown });
    const tracked = enqueueFileMutation(storageFile, async () => {
      assertWritable({ allowDuringShutdown });
      let lockCleanupError = null;
      const result = await withPrivateFileLock(storageFile, async () => {
        assertWritable({ allowDuringShutdown });
        const disk = await readDiskState();
        if (!disk.ok) {
          enterDegraded(disk.code, disk.message);
          throw storeError(503, "STORE_READ_ONLY", `Sidebar store cannot be written (${disk.code}): ${disk.message}`, {
            degradedErrorCode: disk.code,
          });
        }
        const workingState = disk.missing ? structuredClone(state) : structuredClone(disk.state);
        const outcome = await operation(workingState, { existedOnDisk: !disk.missing });
        if (outcome?.commit === false) {
          if (!disk.missing) state = disk.state;
          loaded = true;
          return outcome.result;
        }
        const nextState = outcome?.nextState || workingState;
        const { cleanupError: writeCleanupError } = await persistCandidateState(nextState);
        if (writeCleanupError && outcome?.result && typeof outcome.result === "object") {
          outcome.result.cleanupError = writeCleanupError;
        }
        return outcome?.result;
      }, {
        ...lockOptions(timeoutMs),
        onCleanupError: (err) => {
          lockCleanupError = err;
          onCleanupError?.(err);
        },
      });
      if (lockCleanupError && result && typeof result === "object" && !result.cleanupError) {
        result.cleanupError = lockCleanupError;
      }
      return result;
    });

    activeWritePromises.add(tracked);
    try {
      return await tracked;
    } finally {
      activeWritePromises.delete(tracked);
    }
  }

  /**
   * Resolves any interrupted two-phase named save or workspace switch left on
   * disk by a previous crash, verifying against the v1 workspaces file when needed.
   */
  async function recoverPendingOperations(candidate, { timeoutMs } = {}) {
    const report = {
      recoveredNamedSave: null,
      recoveredSwitch: null,
      degradedReason: null,
    };
    let mutated = false;

    if (candidate.pendingNamedSave) {
      const pending = candidate.pendingNamedSave;
      if (pending.operation === "upsert_v1") {
        if (!workspacesFile) {
          candidate.pendingNamedSave = null;
          if (pending.previousRecord) candidate.namedWorkspaces[pending.workspaceId] = pending.previousRecord;
          else delete candidate.namedWorkspaces[pending.workspaceId];
          report.recoveredNamedSave = { workspaceId: pending.workspaceId, resolution: "rolled_back_no_v1_path" };
          mutated = true;
        } else {
          const check = await verifyWebuiWorkspaceSnapshot(workspacesFile, {
            id: pending.workspaceId,
            expectedDigest: pending.v1Digest,
          }, { fsOps });
          if (check.verified) {
            candidate.namedWorkspaces[pending.workspaceId] = pending.stagedRecord;
            if (candidate.activeWorkingCopy.workspaceId === pending.stagedRecord.snapshot?.originWorkspaceId) {
              candidate.activeWorkingCopy.sourceNamedWorkspaceId = pending.workspaceId;
              candidate.activeWorkingCopy.sourceNamedRevisionId = pending.revisionId;
              candidate.activeWorkingCopy.dirty = false;
            }
            candidate.pendingNamedSave = null;
            candidate.revision += 1;
            report.recoveredNamedSave = { workspaceId: pending.workspaceId, revisionId: pending.revisionId, resolution: "finalized" };
            mutated = true;
          } else if (check.reason === "missing" || check.reason === "digest_mismatch") {
            if (pending.previousRecord) candidate.namedWorkspaces[pending.workspaceId] = pending.previousRecord;
            else delete candidate.namedWorkspaces[pending.workspaceId];
            candidate.pendingNamedSave = null;
            candidate.revision += 1;
            report.recoveredNamedSave = { workspaceId: pending.workspaceId, revisionId: pending.revisionId, resolution: "rolled_back" };
            mutated = true;
          } else {
            report.degradedReason = check.reason || "WORKSPACE_STORE_READ_FAILED";
            return { ok: false, report };
          }
        }
      } else if (pending.operation === "remove_v1") {
        if (!workspacesFile) {
          candidate.namedWorkspaces[pending.workspaceId] = pending.stagedRecord;
          candidate.pendingNamedSave = null;
          candidate.revision += 1;
          report.recoveredNamedSave = { workspaceId: pending.workspaceId, revisionId: pending.revisionId, resolution: "finalized" };
          mutated = true;
        } else {
          const inspected = await inspectWebuiWorkspaces(workspacesFile, { fsOps });
          if (!inspected.ok) {
            report.degradedReason = inspected.errorCode;
            return { ok: false, report };
          }
          const stillInV1 = inspected.document.workspaces.some((item) => item.id === pending.workspaceId);
          if (!stillInV1) {
            candidate.namedWorkspaces[pending.workspaceId] = pending.stagedRecord;
            if (candidate.activeWorkingCopy.workspaceId === pending.stagedRecord.snapshot?.originWorkspaceId) {
              candidate.activeWorkingCopy.sourceNamedWorkspaceId = pending.workspaceId;
              candidate.activeWorkingCopy.sourceNamedRevisionId = pending.revisionId;
              candidate.activeWorkingCopy.dirty = false;
            }
            candidate.pendingNamedSave = null;
            candidate.revision += 1;
            report.recoveredNamedSave = { workspaceId: pending.workspaceId, revisionId: pending.revisionId, resolution: "finalized" };
            mutated = true;
          } else {
            if (pending.previousRecord) candidate.namedWorkspaces[pending.workspaceId] = pending.previousRecord;
            else delete candidate.namedWorkspaces[pending.workspaceId];
            candidate.pendingNamedSave = null;
            candidate.revision += 1;
            report.recoveredNamedSave = { workspaceId: pending.workspaceId, revisionId: pending.revisionId, resolution: "rolled_back" };
            mutated = true;
          }
        }
      } else {
        candidate.pendingNamedSave = null;
        report.recoveredNamedSave = { workspaceId: pending.workspaceId, resolution: "cleared" };
        mutated = true;
      }
    }

    if (candidate.pendingSwitch) {
      const pending = candidate.pendingSwitch;
      // The switch did not commit before crash: activeWorkingCopy and automaticDraft
      // are still consistent at their pre-switch values. Bump activationGeneration so
      // no stale pre-crash edit or Undo can target the old generation.
      candidate.pendingSwitch = null;
      candidate.activationGeneration += 1;
      candidate.revision += 1;
      report.recoveredSwitch = {
        switchId: pending.switchId,
        resolution: "rolled_back_to_source",
        fromWorkspaceId: pending.fromWorkspaceId,
        toTargetKind: pending.toTargetKind,
        toTargetId: pending.toTargetId ?? null,
        preservedAutomaticDraft: Boolean(candidate.automaticDraft),
      };
      mutated = true;
    }

    if (mutated) {
      await persistCandidateState(candidate);
    }
    return { ok: true, mutated, report, timeoutMs };
  }

  /**
   * Loads the store from disk without creating directories or files on ENOENT,
   * and resolves any interrupted two-phase operations left from a previous crash.
   */
  async function open() {
    const disk = await readDiskState();
    if (!disk.ok) {
      loaded = true;
      enterDegraded(disk.code, disk.message);
      return getStatus();
    }
    if (disk.missing) {
      loaded = true;
      clearDegraded();
      return getStatus();
    }
    state = structuredClone(disk.state);
    loaded = true;
    clearDegraded();

    if (state.pendingNamedSave || state.pendingSwitch) {
      try {
        await enqueueFileMutation(storageFile, () => withPrivateFileLock(storageFile, async () => {
          const latest = await readDiskState();
          if (!latest.ok) {
            enterDegraded(latest.code, latest.message);
            return;
          }
          if (latest.missing) return;
          const candidate = structuredClone(latest.state);
          const recovery = await recoverPendingOperations(candidate);
          lastRecoveryReport = recovery.report;
          if (!recovery.ok) {
            enterDegraded(recovery.report.degradedReason || "RECOVERY_FAILED", "Interrupted workspace save recovery failed");
          }
        }, lockOptions()));
      } catch (error) {
        enterDegraded(error?.code || "RECOVERY_FAILED", error instanceof Error ? error.message : String(error));
      }
    }

    return getStatus();
  }

  function getStatus() {
    return {
      status: degraded ? "degraded" : "ready",
      readOnly: degraded,
      acceptingWrites: acceptingWrites && !degraded,
      errorCode: degradedErrorCode,
      boot: bootIdentity,
      catalogId,
      storageFile,
      revision: state.revision,
      workspaceId: state.activeWorkspaceId,
      initialWorkspaceId: state.initialWorkspaceId,
      activationGeneration: state.activationGeneration,
      loaded,
      hasAutomaticDraft: Boolean(state.automaticDraft),
      pendingRetirementCount: pendingRetirements.size,
      recoveryReport: lastRecoveryReport ? structuredClone(lastRecoveryReport) : null,
    };
  }

  function getSnapshot({ sinceRevision, workspaceId, activationGeneration, hiddenPathKeys } = {}) {
    const unchanged = !degraded
      && Number.isSafeInteger(sinceRevision)
      && sinceRevision === state.revision
      && (workspaceId === undefined || workspaceId === state.activeWorkspaceId)
      && (activationGeneration === undefined || activationGeneration === state.activationGeneration);

    const base = {
      status: degraded ? "degraded" : "ready",
      readOnly: degraded,
      errorCode: degradedErrorCode,
      boot: bootIdentity,
      catalogId,
      revision: state.revision,
      workspaceId: state.activeWorkspaceId,
      initialWorkspaceId: state.initialWorkspaceId,
      activationGeneration: state.activationGeneration,
      sourceNamedWorkspaceId: state.activeWorkingCopy.sourceNamedWorkspaceId,
      sourceNamedRevisionId: state.activeWorkingCopy.sourceNamedRevisionId,
      dirty: state.activeWorkingCopy.dirty,
    };

    if (unchanged) {
      return { ...base, unchanged: true };
    }

    const hidden = normalizeHiddenSet(hiddenPathKeys);
    const records = [];
    for (const record of Object.values(state.activeWorkingCopy.records)) {
      if (record.kind === "saved" && hidden.has(record.pathKey)) continue;
      records.push(publicRecordView(record));
    }
    const { list: excludedSavedIdentities } = computeInactiveOnlyTopIdentities({
      activeWorkingCopy: state.activeWorkingCopy,
      namedWorkspaces: state.namedWorkspaces,
      automaticDraft: state.automaticDraft,
      hiddenPathKeys: hidden,
    });

    return {
      ...base,
      unchanged: false,
      records,
      excludedSavedIdentities: excludedSavedIdentities.map(({ sessionId, path: filePath, pathKey }) => ({
        sessionId,
        path: filePath,
        pathKey,
      })),
    };
  }

  function isSavedConversationEligibleForSidebar({ path: sessionPath, sessionId }, { hiddenPathKeys } = {}) {
    return evaluateSavedSidebarEligibility({
      path: sessionPath,
      sessionId,
      activeWorkingCopy: state.activeWorkingCopy,
      namedWorkspaces: state.namedWorkspaces,
      automaticDraft: state.automaticDraft,
      hiddenPathKeys,
    });
  }

  function resolveStaleTransientConflict(target) {
    const promoted = promotedTransients.get(target.token);
    if (promoted) {
      const savedRecord = state.activeWorkingCopy.records[promoted.savedKey] || null;
      return {
        statusCode: 409,
        code: "IDENTITY_PROMOTED",
        message: "Conversation has been saved; refresh sidebar and target its saved identity",
        promotedTo: {
          kind: "saved",
          sessionId: promoted.sessionId,
          path: promoted.path,
          pathKey: promoted.pathKey,
        },
        currentState: publicRecordView(savedRecord),
      };
    }
    const superseded = supersededTransients.get(target.token);
    if (superseded && superseded.generation >= target.generation) {
      return {
        statusCode: 409,
        code: "STALE_IDENTITY",
        message: "Conversation identity was replaced; refresh sidebar state",
        currentState: null,
      };
    }
    return null;
  }

  /**
   * Applies an explicit batch of organization actions (`pin`, `unpin`, `settle`,
   * `unsettle`) after caller target verification. Enforces batch caps, duplicate
   * target rejection, optimistic per-thread revisions, independent partial
   * success, explicit negative clears, and active-work settlement checks.
   */
  async function applyActions(input = {}) {
    assertWritable();
    assertNoDraftData(input, "organization action batch");
    const {
      boot,
      catalogId: reqCatalogId,
      workspaceId,
      activationGeneration,
      actions,
      payloadBytes,
      verifyTarget,
    } = input;
    if (!Array.isArray(actions) || actions.length === 0) {
      throw storeError(400, "INVALID_BATCH", "actions must be a non-empty array");
    }
    if (actions.length > MAX_BATCH_ACTIONS) {
      throw storeError(413, "BATCH_LIMIT_EXCEEDED", `Batch exceeds maximum of ${MAX_BATCH_ACTIONS} actions`, {
        limit: MAX_BATCH_ACTIONS,
      });
    }
    const measuredBytes = Number.isSafeInteger(payloadBytes)
      ? payloadBytes
      : Buffer.byteLength(JSON.stringify({ boot, catalogId: reqCatalogId, workspaceId, activationGeneration, actions }), "utf8");
    if (measuredBytes > MAX_BATCH_BYTES) {
      throw storeError(413, "BATCH_LIMIT_EXCEEDED", `Batch payload exceeds maximum of ${MAX_BATCH_BYTES} bytes`, {
        limit: MAX_BATCH_BYTES,
      });
    }

    assertEnvelopeContext({ boot, catalogId: reqCatalogId, workspaceId, activationGeneration }, state);

    // Pre-validate every item and reject duplicate targets before applying any action.
    const prepared = [];
    const seenKeys = new Set();
    for (let index = 0; index < actions.length; index += 1) {
      const item = actions[index];
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        throw storeError(400, "INVALID_ACTION", `Action at index ${index} must be an object`, { index });
      }
      if (!VALID_ORGANIZATION_ACTIONS.includes(item.action)) {
        throw storeError(400, "UNKNOWN_ACTION", `Unknown organization action ${JSON.stringify(item.action)}`, { index });
      }
      const target = normalizeOrganizationTarget(item.target);
      if (!target) {
        throw storeError(400, "INVALID_TARGET", `Action at index ${index} has an invalid target`, { index });
      }
      if (!Number.isSafeInteger(item.expectedRevision) || item.expectedRevision < 0) {
        throw storeError(400, "INVALID_REVISION", `Action at index ${index} requires a non-negative integer expectedRevision`, { index });
      }
      if (seenKeys.has(target.key)) {
        throw storeError(400, "DUPLICATE_TARGET", `Batch contains duplicate target at index ${index}`, { index });
      }
      seenKeys.add(target.key);
      let mark = null;
      if (item.mark !== undefined && item.mark !== null) {
        mark = normalizeCompletionMark(item.mark);
        if (!mark) {
          throw storeError(400, "INVALID_MARK", `Action at index ${index} has an invalid completion mark`, { index });
        }
      }
      prepared.push({
        index,
        action: item.action,
        target,
        expectedRevision: item.expectedRevision,
        mark,
        activity: item.activity || null,
      });
    }

    return runSerializedWrite(async (workingState) => {
      assertEnvelopeContext({ boot, catalogId: reqCatalogId, workspaceId, activationGeneration }, workingState);
      const wc = workingState.activeWorkingCopy;
      const timestamp = nowIso(now);
      const results = [];
      let succeededCount = 0;
      let conflictCount = 0;

      for (const item of prepared) {
        if (item.target.kind === "transient") {
          const stale = resolveStaleTransientConflict(item.target);
          if (stale) {
            conflictCount += 1;
            results.push({ ok: false, index: item.index, action: item.action, target: item.target, ...stale });
            continue;
          }
          if (item.target.boot !== bootIdentity) {
            conflictCount += 1;
            results.push({
              ok: false,
              index: item.index,
              action: item.action,
              target: item.target,
              statusCode: 409,
              code: "STALE_IDENTITY",
              message: "Transient target belongs to another boot",
              currentState: null,
            });
            continue;
          }
        }

        if (verifyTarget) {
          const verified = await verifyTarget(item.target, item.action);
          if (!verified || verified.ok !== true) {
            const statusCode = verified?.statusCode || 409;
            if (statusCode === 409) conflictCount += 1;
            results.push({
              ok: false,
              index: item.index,
              action: item.action,
              target: item.target,
              statusCode,
              code: verified?.code || "TARGET_UNAVAILABLE",
              message: verified?.message || "Target is unavailable",
              currentState: publicRecordView(wc.records[item.target.key] || null),
            });
            continue;
          }
        }

        const existing = wc.records[item.target.key] || null;
        if (existing && item.target.kind === "transient" && !transientIdentitiesMatch(existing, item.target)) {
          conflictCount += 1;
          results.push({
            ok: false,
            index: item.index,
            action: item.action,
            target: item.target,
            statusCode: 409,
            code: "STALE_IDENTITY",
            message: "Transient target generation or tab binding does not match current conversation",
            currentState: publicRecordView(existing),
          });
          continue;
        }

        const currentRevision = existing ? existing.revision : 0;
        if (item.expectedRevision !== currentRevision) {
          conflictCount += 1;
          results.push({
            ok: false,
            index: item.index,
            action: item.action,
            target: item.target,
            statusCode: 409,
            code: "REVISION_CONFLICT",
            message: "Conversation organization changed; refresh before retrying",
            expectedRevision: item.expectedRevision,
            currentRevision,
            currentState: publicRecordView(existing),
          });
          continue;
        }

        if (item.action === "settle" && (item.activity?.working === true || item.activity?.pendingInput === true)) {
          conflictCount += 1;
          results.push({
            ok: false,
            index: item.index,
            action: item.action,
            target: item.target,
            statusCode: 409,
            code: "CONVERSATION_ACTIVE",
            message: "Cannot settle a conversation while it is working or awaiting input",
            currentRevision,
            currentState: publicRecordView(existing),
          });
          continue;
        }

        if (!existing && countDistinctRecords(workingState) >= maxStoreRecords) {
          results.push({
            ok: false,
            index: item.index,
            action: item.action,
            target: item.target,
            statusCode: 507,
            code: "STORAGE_LIMIT_EXCEEDED",
            message: `Sidebar store record limit (${maxStoreRecords}) reached`,
            currentState: null,
          });
          continue;
        }

        const record = existing ? structuredClone(existing) : createRecordFromTarget(item.target, timestamp);
        if (item.action === "pin") {
          workingState.pinSerial += 1;
          record.pinOrder = workingState.pinSerial;
        } else if (item.action === "unpin") {
          record.pinOrder = null;
        } else if (item.action === "unsettle") {
          record.place = "top";
          record.mark = null;
        } else if (item.action === "settle") {
          record.place = "settled";
          record.pinOrder = null;
          if (item.mark) {
            record.mark = item.mark;
          } else if (item.activity && (Number.isSafeInteger(item.activity.completionSerial) || Number.isSafeInteger(item.activity.activityAt))) {
            record.mark = {
              boot: bootIdentity,
              serial: Number.isSafeInteger(item.activity.completionSerial) && item.activity.completionSerial >= 0
                ? item.activity.completionSerial
                : 0,
              at: Number.isSafeInteger(item.activity.activityAt) && item.activity.activityAt > 0
                ? item.activity.activityAt
                : null,
            };
          } else {
            record.mark = null;
          }
        }
        record.revision = currentRevision + 1;
        record.updatedAt = timestamp;
        wc.records[item.target.key] = record;
        succeededCount += 1;
        results.push({
          ok: true,
          index: item.index,
          action: item.action,
          target: item.target,
          statusCode: 200,
          record: publicRecordView(record),
        });
      }

      if (succeededCount === 0) {
        const statusCode = conflictCount === prepared.length
          ? 409
          : (results.find((r) => !r.ok)?.statusCode || 409);
        return {
          commit: false,
          result: {
            ok: false,
            statusCode,
            committed: false,
            partial: false,
            revision: workingState.revision,
            boot: bootIdentity,
            catalogId,
            workspaceId: workingState.activeWorkspaceId,
            activationGeneration: workingState.activationGeneration,
            results,
          },
        };
      }

      wc.dirty = true;
      wc.updatedAt = timestamp;
      workingState.revision += 1;
      return {
        commit: true,
        nextState: workingState,
        result: {
          ok: true,
          statusCode: 200,
          committed: true,
          partial: succeededCount < prepared.length,
          revision: workingState.revision,
          boot: bootIdentity,
          catalogId,
          workspaceId: workingState.activeWorkspaceId,
          activationGeneration: workingState.activationGeneration,
          results,
        },
      };
    });
  }

  /**
   * Server-side fill-only migration for legacy v1 records (§8).
   *
   * Rules:
   * - Under lock, the first accepted value for each missing field wins.
   * - Explicit negative decisions (`pinOrder: null`, `place: "settled"`) are
   *   never overwritten.
   * - Items offered with `pinned: true` are allocated pinOrder in input order
   *   (caller sorts oldest-first across bounded batches for newest-first display).
   * - Old active settlement marks respect newer live work/input/activity.
   * - Retrying already-migrated items is idempotent without reordering pins.
   */
  async function applyMigrationBatch(input = {}) {
    assertWritable();
    assertNoDraftData(input, "migration batch");
    const {
      boot,
      catalogId: reqCatalogId,
      workspaceId,
      activationGeneration,
      items,
      requireInitialWorkspace = false,
      verifyTarget,
    } = input;
    if (!Array.isArray(items) || items.length === 0) {
      throw storeError(400, "INVALID_BATCH", "migration items must be a non-empty array");
    }
    if (items.length > MAX_BATCH_ACTIONS) {
      throw storeError(413, "BATCH_LIMIT_EXCEEDED", `Migration batch exceeds maximum of ${MAX_BATCH_ACTIONS} items`, {
        limit: MAX_BATCH_ACTIONS,
      });
    }
    const measuredBytes = Buffer.byteLength(JSON.stringify(items), "utf8");
    if (measuredBytes > MAX_BATCH_BYTES) {
      throw storeError(413, "BATCH_LIMIT_EXCEEDED", `Migration payload exceeds maximum of ${MAX_BATCH_BYTES} bytes`, {
        limit: MAX_BATCH_BYTES,
      });
    }

    assertEnvelopeContext({ boot, catalogId: reqCatalogId, workspaceId, activationGeneration }, state);
    if (requireInitialWorkspace && workspaceId !== state.initialWorkspaceId) {
      throw storeError(409, "MIGRATION_NON_INITIAL_WORKSPACE", "Unscoped legacy import applies only to the initial workspace", {
        initialWorkspaceId: state.initialWorkspaceId,
        workspaceId,
      });
    }

    const prepared = [];
    const seenKeys = new Set();
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        throw storeError(400, "INVALID_MIGRATION_ITEM", `Migration item at index ${index} must be an object`, { index });
      }
      const target = normalizeOrganizationTarget(item.target);
      if (!target) {
        throw storeError(400, "INVALID_TARGET", `Migration item at index ${index} has an invalid target`, { index });
      }
      if (seenKeys.has(target.key)) {
        throw storeError(400, "DUPLICATE_TARGET", `Migration batch contains duplicate target at index ${index}`, { index });
      }
      seenKeys.add(target.key);
      if (item.place !== undefined && !VALID_ORGANIZATION_PLACES.includes(item.place)) {
        throw storeError(400, "INVALID_MIGRATION_ITEM", `Invalid place at index ${index}`, { index });
      }
      if (item.pinned !== undefined && item.pinned !== true) {
        throw storeError(400, "INVALID_MIGRATION_ITEM", "Absent v1 pin must be omitted; only pinned: true may be offered", { index });
      }
      let mark = null;
      if (item.mark !== undefined && item.mark !== null) {
        mark = normalizeCompletionMark(item.mark);
        if (!mark) throw storeError(400, "INVALID_MARK", `Invalid mark at index ${index}`, { index });
      }
      if (item.place === undefined && item.pinned !== true) {
        throw storeError(400, "INVALID_MIGRATION_ITEM", `Migration item at index ${index} must offer place or pinned`, { index });
      }
      prepared.push({
        index,
        target,
        place: item.place,
        pinned: item.pinned === true,
        mark,
        activity: item.activity || null,
      });
    }

    return runSerializedWrite(async (workingState) => {
      assertEnvelopeContext({ boot, catalogId: reqCatalogId, workspaceId, activationGeneration }, workingState);
      if (requireInitialWorkspace && workspaceId !== workingState.initialWorkspaceId) {
        throw storeError(409, "MIGRATION_NON_INITIAL_WORKSPACE", "Unscoped legacy import applies only to the initial workspace", {
          initialWorkspaceId: workingState.initialWorkspaceId,
          workspaceId,
        });
      }

      const wc = workingState.activeWorkingCopy;
      const timestamp = nowIso(now);
      const results = [];
      let changedAny = false;

      for (const item of prepared) {
        if (verifyTarget) {
          const verified = await verifyTarget(item.target, "migrate");
          if (!verified || verified.ok !== true) {
            results.push({
              ok: false,
              acknowledged: false,
              status: "deferred",
              index: item.index,
              target: item.target,
              code: verified?.code || "TARGET_UNAVAILABLE",
              message: verified?.message || "Target is not currently verifiable",
            });
            continue;
          }
        }

        const existing = wc.records[item.target.key] || null;
        if (!existing && countDistinctRecords(workingState) >= maxStoreRecords) {
          results.push({
            ok: false,
            acknowledged: false,
            status: "limit",
            index: item.index,
            target: item.target,
            code: "STORAGE_LIMIT_EXCEEDED",
            message: `Sidebar store record limit (${maxStoreRecords}) reached`,
          });
          continue;
        }

        const record = existing ? structuredClone(existing) : createRecordFromTarget(item.target, timestamp);
        const appliedFields = [];
        const skippedFields = [];

        if (item.place !== undefined) {
          if (record.place === undefined) {
            if (item.place === "settled" && item.activity && isActivityNewerThanMark(item.activity, item.mark, bootIdentity)) {
              // Old active settlement mark is superseded by newer work/input/completion.
              record.place = "top";
              record.mark = null;
              appliedFields.push("place_woken");
            } else {
              record.place = item.place;
              record.mark = item.place === "settled" ? item.mark : null;
              appliedFields.push("place");
            }
          } else {
            skippedFields.push("place");
          }
        }

        if (item.pinned) {
          if (record.pinOrder === undefined) {
            workingState.pinSerial += 1;
            record.pinOrder = workingState.pinSerial;
            appliedFields.push("pinOrder");
          } else {
            skippedFields.push("pinOrder");
          }
        }

        if (appliedFields.length > 0) {
          record.revision = (existing?.revision ?? 0) + 1;
          record.updatedAt = timestamp;
          wc.records[item.target.key] = record;
          changedAny = true;
          results.push({
            ok: true,
            acknowledged: true,
            status: "applied",
            index: item.index,
            target: item.target,
            appliedFields,
            skippedFields,
            record: publicRecordView(record),
          });
        } else {
          results.push({
            ok: true,
            acknowledged: true,
            status: "already_decided",
            index: item.index,
            target: item.target,
            appliedFields,
            skippedFields,
            record: publicRecordView(existing),
          });
        }
      }

      if (!changedAny) {
        return {
          commit: false,
          result: {
            ok: true,
            committed: false,
            revision: workingState.revision,
            boot: bootIdentity,
            catalogId,
            workspaceId: workingState.activeWorkspaceId,
            activationGeneration: workingState.activationGeneration,
            results,
          },
        };
      }

      wc.dirty = true;
      wc.updatedAt = timestamp;
      workingState.revision += 1;
      return {
        commit: true,
        nextState: workingState,
        result: {
          ok: true,
          committed: true,
          revision: workingState.revision,
          boot: bootIdentity,
          catalogId,
          workspaceId: workingState.activeWorkspaceId,
          activationGeneration: workingState.activationGeneration,
          results,
        },
      };
    });
  }

  /**
   * Atomically moves an unsaved live conversation's sidebar state and revision
   * to its verified durable saved identity on first save (§5).
   */
  async function promoteTransientToSaved({
    transient,
    saved,
    workspaceId = state.activeWorkspaceId,
    activationGeneration = state.activationGeneration,
    allowDuringShutdown = false,
    timeoutMs,
  } = {}) {
    const transientTarget = normalizeTransientIdentity(transient);
    const savedTarget = normalizeSavedIdentity(saved);
    if (!transientTarget || !savedTarget) {
      throw storeError(400, "INVALID_TARGET", "Promotion requires valid transient and saved identities");
    }

    return runSerializedWrite(async (workingState) => {
      assertEnvelopeContext({
        boot: bootIdentity,
        catalogId,
        workspaceId,
        activationGeneration,
      }, workingState, { requireBoot: false, requireCatalog: false });

      const wc = workingState.activeWorkingCopy;
      const existingTransient = wc.records[transientTarget.key] || null;
      const existingSaved = wc.records[savedTarget.key] || null;
      const timestamp = nowIso(now);

      rememberBounded(promotedTransients, transientTarget.token, {
        savedKey: savedTarget.key,
        sessionId: savedTarget.sessionId,
        path: savedTarget.path,
        pathKey: savedTarget.pathKey,
        workspaceId: workingState.activeWorkspaceId,
        activationGeneration: workingState.activationGeneration,
      }, MAX_PROMOTION_ALIASES);

      if (!existingTransient) {
        return {
          commit: false,
          result: {
            ok: true,
            promoted: false,
            revision: workingState.revision,
            record: publicRecordView(existingSaved),
          },
        };
      }

      if (!transientIdentitiesMatch(existingTransient, transientTarget)) {
        throw storeError(409, "STALE_IDENTITY", "Transient identity no longer matches stored conversation");
      }

      delete wc.records[transientTarget.key];
      const nextRecord = existingSaved
        ? structuredClone(existingSaved)
        : createRecordFromTarget(savedTarget, timestamp);
      if (nextRecord.place === undefined && existingTransient.place !== undefined) {
        nextRecord.place = existingTransient.place;
        nextRecord.mark = existingTransient.mark ? { ...existingTransient.mark } : null;
      }
      if (nextRecord.pinOrder === undefined && existingTransient.pinOrder !== undefined) {
        nextRecord.pinOrder = existingTransient.pinOrder;
      }
      nextRecord.revision = Math.max(existingSaved?.revision ?? 0, existingTransient.revision) + 1;
      nextRecord.updatedAt = timestamp;
      wc.records[savedTarget.key] = nextRecord;
      wc.dirty = true;
      wc.updatedAt = timestamp;
      workingState.revision += 1;

      return {
        commit: true,
        nextState: workingState,
        result: {
          ok: true,
          promoted: true,
          revision: workingState.revision,
          record: publicRecordView(nextRecord),
        },
      };
    }, { allowDuringShutdown, timeoutMs });
  }

  /**
   * Rebinds retained supervisor tabs with verified continuity to the current
   * boot, promotes any that saved during restart, and drops unmatched transient
   * records once restoration is authoritative (§5).
   */
  async function rebindRetainedTabs({ bindings = [], dropUnmatchedTransients = false } = {}) {
    if (!Array.isArray(bindings)) {
      throw storeError(400, "INVALID_BINDINGS", "bindings must be an array");
    }
    return runSerializedWrite(async (workingState) => {
      const wc = workingState.activeWorkingCopy;
      const timestamp = nowIso(now);
      const matchedTokens = new Set();
      let changed = false;
      const rebound = [];
      const promoted = [];
      const dropped = [];

      for (const binding of bindings) {
        const token = typeof binding?.token === "string" ? binding.token.trim() : "";
        if (!token) continue;
        const key = transientIdentityKey(token);
        const existing = wc.records[key];
        if (!existing || existing.kind !== "transient") continue;
        matchedTokens.add(token);

        if (binding.saved) {
          const savedTarget = normalizeSavedIdentity(binding.saved);
          if (!savedTarget) continue;
          delete wc.records[key];
          const existingSaved = wc.records[savedTarget.key] || null;
          const merged = existingSaved ? structuredClone(existingSaved) : createRecordFromTarget(savedTarget, timestamp);
          if (merged.place === undefined && existing.place !== undefined) {
            merged.place = existing.place;
            merged.mark = existing.mark ? { ...existing.mark } : null;
          }
          if (merged.pinOrder === undefined && existing.pinOrder !== undefined) {
            merged.pinOrder = existing.pinOrder;
          }
          merged.revision = Math.max(existingSaved?.revision ?? 0, existing.revision) + 1;
          merged.updatedAt = timestamp;
          wc.records[savedTarget.key] = merged;
          rememberBounded(promotedTransients, token, {
            savedKey: savedTarget.key,
            sessionId: savedTarget.sessionId,
            path: savedTarget.path,
            pathKey: savedTarget.pathKey,
            workspaceId: workingState.activeWorkspaceId,
            activationGeneration: workingState.activationGeneration,
          }, MAX_PROMOTION_ALIASES);
          promoted.push(token);
          changed = true;
          continue;
        }

        const nextTransient = normalizeTransientIdentity({
          kind: "transient",
          token,
          boot: bootIdentity,
          tabId: binding.tabId,
          createdAt: binding.createdAt,
          generation: binding.generation ?? existing.generation,
        });
        if (!nextTransient) continue;
        existing.boot = nextTransient.boot;
        existing.tabId = nextTransient.tabId;
        existing.createdAt = nextTransient.createdAt;
        existing.generation = nextTransient.generation;
        existing.updatedAt = timestamp;
        rebound.push(token);
        changed = true;
      }

      if (dropUnmatchedTransients) {
        for (const [key, record] of Object.entries(wc.records)) {
          if (record.kind !== "transient") continue;
          if (!matchedTokens.has(record.token) && record.boot !== bootIdentity) {
            delete wc.records[key];
            dropped.push(record.token);
            changed = true;
          }
        }
      }

      if (!changed) {
        return {
          commit: false,
          result: { ok: true, revision: workingState.revision, rebound, promoted, dropped },
        };
      }
      workingState.revision += 1;
      wc.updatedAt = timestamp;
      return {
        commit: true,
        nextState: workingState,
        result: { ok: true, revision: workingState.revision, rebound, promoted, dropped },
      };
    });
  }

  /**
   * Handles successful in-place conversation replacement such as `/clone` (§5):
   * preserves any predecessor saved conversation choices untouched, detaches
   * obsolete transient state, and ensures the successor inherits none.
   */
  async function detachReplacedConversation({
    previousTarget,
    workspaceId = state.activeWorkspaceId,
    activationGeneration = state.activationGeneration,
  } = {}) {
    const prev = normalizeOrganizationTarget(previousTarget);
    if (!prev) {
      throw storeError(400, "INVALID_TARGET", "previousTarget must be a valid saved or transient identity");
    }
    return runSerializedWrite(async (workingState) => {
      assertEnvelopeContext({
        boot: bootIdentity,
        catalogId,
        workspaceId,
        activationGeneration,
      }, workingState, { requireBoot: false, requireCatalog: false });

      if (prev.kind === "saved") {
        // Saved predecessor choices remain intact; fresh successor starts independent.
        return {
          commit: false,
          result: { ok: true, preservedPredecessor: true, detachedTransient: false, revision: workingState.revision },
        };
      }

      rememberBounded(supersededTransients, prev.token, {
        generation: prev.generation,
        at: now(),
      }, MAX_SUPERSEDED_TRANSIENTS);

      const wc = workingState.activeWorkingCopy;
      if (!wc.records[prev.key]) {
        return {
          commit: false,
          result: { ok: true, preservedPredecessor: false, detachedTransient: false, revision: workingState.revision },
        };
      }

      delete wc.records[prev.key];
      wc.dirty = true;
      wc.updatedAt = nowIso(now);
      workingState.revision += 1;
      return {
        commit: true,
        nextState: workingState,
        result: { ok: true, preservedPredecessor: false, detachedTransient: true, revision: workingState.revision },
      };
    });
  }

  /**
   * Records a newly created live conversation at top without overriding any
   * existing choice, or leaves pre-upgrade tabs undecided for migration (§5–6).
   */
  async function recordNewLiveConversation({
    target,
    workspaceId = state.activeWorkspaceId,
    activationGeneration = state.activationGeneration,
    preserveUndecided = false,
  } = {}) {
    const normalized = normalizeOrganizationTarget(target);
    if (!normalized) throw storeError(400, "INVALID_TARGET", "Valid target required");
    if (preserveUndecided) {
      return {
        ok: true,
        committed: false,
        revision: state.revision,
        record: publicRecordView(state.activeWorkingCopy.records[normalized.key] || null),
      };
    }

    return runSerializedWrite(async (workingState) => {
      assertEnvelopeContext({ boot: bootIdentity, catalogId, workspaceId, activationGeneration }, workingState, {
        requireBoot: false,
        requireCatalog: false,
      });
      const wc = workingState.activeWorkingCopy;
      const existing = wc.records[normalized.key] || null;
      if (existing && existing.place !== undefined) {
        return {
          commit: false,
          result: { ok: true, committed: false, revision: workingState.revision, record: publicRecordView(existing) },
        };
      }
      if (!existing && countDistinctRecords(workingState) >= maxStoreRecords) {
        throw storeError(507, "STORAGE_LIMIT_EXCEEDED", `Sidebar store record limit (${maxStoreRecords}) reached`);
      }
      const timestamp = nowIso(now);
      const record = existing ? structuredClone(existing) : createRecordFromTarget(normalized, timestamp);
      record.place = "top";
      record.mark = null;
      record.revision = (existing?.revision ?? 0) + 1;
      record.updatedAt = timestamp;
      wc.records[normalized.key] = record;
      wc.dirty = true;
      wc.updatedAt = timestamp;
      workingState.revision += 1;
      return {
        commit: true,
        nextState: workingState,
        result: { ok: true, committed: true, revision: workingState.revision, record: publicRecordView(record) },
      };
    });
  }

  /**
   * Preserves latest placement and pin when resuming a saved thread, defaulting
   * unknown saved threads in the active workspace to explicit Settled (§6).
   */
  async function recordResumeSavedConversation({
    target,
    workspaceId = state.activeWorkspaceId,
    activationGeneration = state.activationGeneration,
  } = {}) {
    const saved = normalizeSavedIdentity(target);
    if (!saved) throw storeError(400, "INVALID_TARGET", "Resume requires a verified saved identity");

    return runSerializedWrite(async (workingState) => {
      assertEnvelopeContext({ boot: bootIdentity, catalogId, workspaceId, activationGeneration }, workingState, {
        requireBoot: false,
        requireCatalog: false,
      });
      const wc = workingState.activeWorkingCopy;
      const existing = wc.records[saved.key] || null;
      if (existing && existing.place !== undefined) {
        return {
          commit: false,
          result: { ok: true, committed: false, revision: workingState.revision, record: publicRecordView(existing) },
        };
      }
      if (!existing && countDistinctRecords(workingState) >= maxStoreRecords) {
        throw storeError(507, "STORAGE_LIMIT_EXCEEDED", `Sidebar store record limit (${maxStoreRecords}) reached`);
      }
      const timestamp = nowIso(now);
      const record = existing ? structuredClone(existing) : createRecordFromTarget(saved, timestamp);
      record.place = "settled";
      record.mark = null;
      record.revision = (existing?.revision ?? 0) + 1;
      record.updatedAt = timestamp;
      wc.records[saved.key] = record;
      wc.dirty = true;
      wc.updatedAt = timestamp;
      workingState.revision += 1;
      return {
        commit: true,
        nextState: workingState,
        result: { ok: true, committed: true, revision: workingState.revision, record: publicRecordView(record) },
      };
    });
  }

  /**
   * Wakes a stale settlement when newer work, pending input, or completion
   * supersedes the stored mark, serialized under the same lock as Settle (§6).
   */
  async function wakeConversationIfStale({
    target,
    activity,
    workspaceId = state.activeWorkspaceId,
    activationGeneration = state.activationGeneration,
  } = {}) {
    const normalized = normalizeOrganizationTarget(target);
    if (!normalized) throw storeError(400, "INVALID_TARGET", "Valid target required");

    return runSerializedWrite(async (workingState) => {
      assertEnvelopeContext({ boot: bootIdentity, catalogId, workspaceId, activationGeneration }, workingState, {
        requireBoot: false,
        requireCatalog: false,
      });
      const wc = workingState.activeWorkingCopy;
      const existing = wc.records[normalized.key] || null;
      if (!existing || existing.place !== "settled") {
        return {
          commit: false,
          result: { ok: true, woken: false, revision: workingState.revision, record: publicRecordView(existing) },
        };
      }
      if (normalized.kind === "transient" && !transientIdentitiesMatch(existing, normalized)) {
        return {
          commit: false,
          result: { ok: true, woken: false, revision: workingState.revision, record: publicRecordView(existing) },
        };
      }
      if (!isActivityNewerThanMark(activity, existing.mark, bootIdentity)) {
        return {
          commit: false,
          result: { ok: true, woken: false, revision: workingState.revision, record: publicRecordView(existing) },
        };
      }

      const timestamp = nowIso(now);
      const next = structuredClone(existing);
      next.place = "top";
      next.mark = null;
      next.revision = existing.revision + 1;
      next.updatedAt = timestamp;
      wc.records[normalized.key] = next;
      wc.dirty = true;
      wc.updatedAt = timestamp;
      workingState.revision += 1;
      return {
        commit: true,
        nextState: workingState,
        result: { ok: true, woken: true, revision: workingState.revision, record: publicRecordView(next) },
      };
    });
  }

  /**
   * Records tab close settlement and issues bound Undo tickets (§6).
   * Explicitly skips settlement and Undo recording for `workspace_switch` and
   * `shutdown` reasons so durable placement and pins survive untouched.
   */
  async function recordCloseSettlement({
    targets = [],
    reason,
    workspaceId = state.activeWorkspaceId,
    activationGeneration = state.activationGeneration,
  } = {}) {
    if (!CLOSE_SETTLEMENT_REASONS.has(reason) && !NON_SETTLING_CLOSE_REASONS.has(reason)) {
      throw storeError(400, "INVALID_CLOSE_REASON", `Unknown close reason ${JSON.stringify(reason)}`);
    }
    if (NON_SETTLING_CLOSE_REASONS.has(reason)) {
      return {
        ok: true,
        committed: false,
        skipped: true,
        reason,
        revision: state.revision,
        undoTickets: [],
      };
    }
    if (!Array.isArray(targets) || targets.length === 0) {
      return {
        ok: true,
        committed: false,
        skipped: false,
        reason,
        revision: state.revision,
        undoTickets: [],
      };
    }

    const normalizedTargets = targets.map((item) => {
      const target = normalizeOrganizationTarget(item?.target || item);
      if (!target) throw storeError(400, "INVALID_TARGET", "Close settlement target is invalid");
      return { target, mark: item?.mark ? normalizeCompletionMark(item.mark) : null };
    });

    return runSerializedWrite(async (workingState) => {
      assertEnvelopeContext({ boot: bootIdentity, catalogId, workspaceId, activationGeneration }, workingState, {
        requireBoot: false,
        requireCatalog: false,
      });
      const wc = workingState.activeWorkingCopy;
      const timestamp = nowIso(now);
      const createdTickets = [];
      let changed = false;

      for (const { target, mark } of normalizedTargets) {
        const existing = wc.records[target.key] || null;
        const preCloseSnapshot = existing ? publicRecordView(existing) : null;
        let postCloseRevision = 0;

        if (target.kind === "saved") {
          if (!existing && countDistinctRecords(workingState) >= maxStoreRecords) {
            throw storeError(507, "STORAGE_LIMIT_EXCEEDED", `Sidebar store record limit (${maxStoreRecords}) reached`);
          }
          const next = existing ? structuredClone(existing) : createRecordFromTarget(target, timestamp);
          next.place = "settled";
          next.pinOrder = null;
          next.mark = mark || null;
          next.revision = (existing?.revision ?? 0) + 1;
          next.updatedAt = timestamp;
          wc.records[target.key] = next;
          postCloseRevision = next.revision;
          changed = true;
        } else if (existing) {
          delete wc.records[target.key];
          postCloseRevision = existing.revision;
          changed = true;
        }

        const ticket = {
          undoId: `undo_${randomUUID()}`,
          boot: bootIdentity,
          catalogId,
          workspaceId: workingState.activeWorkspaceId,
          activationGeneration: workingState.activationGeneration,
          closedIdentity: target,
          preCloseSnapshot,
          postCloseRevision,
          consumed: false,
          retired: false,
        };
        rememberBounded(undoTickets, ticket.undoId, ticket, MAX_UNDO_TICKETS);
        createdTickets.push(structuredClone(ticket));
      }

      if (changed) {
        wc.dirty = true;
        wc.updatedAt = timestamp;
        workingState.revision += 1;
      }

      return {
        commit: changed,
        nextState: workingState,
        result: {
          ok: true,
          committed: changed,
          skipped: false,
          reason,
          revision: workingState.revision,
          undoTickets: createdTickets,
        },
      };
    });
  }

  async function checkUndoTicketValid(ticketRef, workingState, { verifyIdentity } = {}) {
    const undoId = typeof ticketRef === "string" ? ticketRef : ticketRef?.undoId;
    const stored = undoId ? undoTickets.get(undoId) : null;
    if (!stored || stored.consumed || stored.retired) {
      return { ok: false, statusCode: 409, code: "UNDO_UNAVAILABLE", message: "Undo is no longer available for this close" };
    }
    if (stored.boot !== bootIdentity) {
      return { ok: false, statusCode: 409, code: "STALE_BOOT", message: "Undo expired across server restart" };
    }
    if (stored.workspaceId !== workingState.activeWorkspaceId || stored.activationGeneration !== workingState.activationGeneration) {
      return { ok: false, statusCode: 409, code: "STALE_ACTIVATION", message: "Workspace changed since close; Undo rejected" };
    }
    if (stored.closedIdentity.kind === "saved") {
      const current = workingState.activeWorkingCopy.records[stored.closedIdentity.key] || null;
      if (!current || current.revision !== stored.postCloseRevision) {
        return {
          ok: false,
          statusCode: 409,
          code: "UNDO_SUPERSEDED",
          message: "Conversation state changed since close; Undo rejected",
          currentState: publicRecordView(current),
        };
      }
    }
    if (verifyIdentity) {
      const verified = await verifyIdentity(stored.closedIdentity);
      if (!verified || verified.ok !== true) {
        return {
          ok: false,
          statusCode: verified?.statusCode || 409,
          code: verified?.code || "IDENTITY_MISMATCH",
          message: verified?.message || "Closed conversation identity no longer matches",
        };
      }
    }
    return { ok: true, ticket: stored };
  }

  /**
   * Validates an Undo ticket BEFORE launching a reopened terminal (§6).
   */
  async function validateUndoReopen({ undoTicket, verifyIdentity } = {}) {
    if (degraded) {
      return { ok: false, statusCode: 503, code: "STORE_READ_ONLY", message: "Sidebar store is read-only" };
    }
    if (!acceptingWrites) {
      return { ok: false, statusCode: 503, code: "STORE_SHUTTING_DOWN", message: "Sidebar store is shutting down" };
    }
    const check = await checkUndoTicketValid(undoTicket, state, { verifyIdentity });
    if (!check.ok) return check;
    return { ok: true, statusCode: 200, ticket: structuredClone(check.ticket) };
  }

  /**
   * Commits a validated Undo reopen: restores pre-close placement and pin onto
   * the reopened target (replacing all old identity fields and rebasing marks).
   */
  async function commitUndoReopen({ undoTicket, reopenedTarget, rebasedMark = null, verifyIdentity } = {}) {
    const target = normalizeOrganizationTarget(reopenedTarget);
    if (!target) throw storeError(400, "INVALID_TARGET", "reopenedTarget must be a valid saved or transient identity");

    return runSerializedWrite(async (workingState) => {
      const check = await checkUndoTicketValid(undoTicket, workingState, { verifyIdentity });
      if (!check.ok) {
        throw storeError(check.statusCode, check.code, check.message, {
          ...(check.currentState !== undefined ? { currentState: check.currentState } : {}),
        });
      }
      const stored = check.ticket;
      const wc = workingState.activeWorkingCopy;
      const timestamp = nowIso(now);

      if (stored.closedIdentity.kind === "transient") {
        delete wc.records[stored.closedIdentity.key];
      }
      const previousAtTarget = wc.records[target.key] || null;
      const snapshot = stored.preCloseSnapshot;

      let restoredRecord = null;
      if (!snapshot || (snapshot.place === undefined && snapshot.pinOrder === undefined)) {
        delete wc.records[target.key];
      } else {
        if (!previousAtTarget && countDistinctRecords(workingState) >= maxStoreRecords) {
          throw storeError(507, "STORAGE_LIMIT_EXCEEDED", `Sidebar store record limit (${maxStoreRecords}) reached`);
        }
        const next = createRecordFromTarget(target, timestamp);
        if (snapshot.place !== undefined) next.place = snapshot.place;
        if (snapshot.pinOrder !== undefined) {
          next.pinOrder = snapshot.pinOrder;
          if (Number.isSafeInteger(snapshot.pinOrder) && snapshot.pinOrder > workingState.pinSerial) {
            workingState.pinSerial = snapshot.pinOrder;
          }
        }
        if (next.place === "settled") {
          next.mark = rebasedMark
            ? normalizeCompletionMark(rebasedMark)
            : { boot: bootIdentity, serial: 0, at: null };
        } else {
          next.mark = null;
        }
        next.revision = Math.max(previousAtTarget?.revision ?? 0, stored.postCloseRevision) + 1;
        next.updatedAt = timestamp;
        wc.records[target.key] = next;
        restoredRecord = publicRecordView(next);
      }

      stored.consumed = true;
      wc.dirty = true;
      wc.updatedAt = timestamp;
      workingState.revision += 1;

      return {
        commit: true,
        nextState: workingState,
        result: {
          ok: true,
          committed: true,
          revision: workingState.revision,
          record: restoredRecord,
        },
      };
    });
  }

  function applyRetirementToState(workingState, savedKey) {
    let removedCount = 0;
    if (Object.hasOwn(workingState.activeWorkingCopy.records, savedKey)) {
      delete workingState.activeWorkingCopy.records[savedKey];
      removedCount += 1;
    }
    for (const named of Object.values(workingState.namedWorkspaces)) {
      if (named?.snapshot?.records && Object.hasOwn(named.snapshot.records, savedKey)) {
        delete named.snapshot.records[savedKey];
        removedCount += 1;
      }
    }
    if (workingState.automaticDraft?.snapshot?.records && Object.hasOwn(workingState.automaticDraft.snapshot.records, savedKey)) {
      delete workingState.automaticDraft.snapshot.records[savedKey];
      removedCount += 1;
    }
    for (const ticket of undoTickets.values()) {
      if (ticket.closedIdentity?.kind === "saved" && ticket.closedIdentity.key === savedKey) {
        ticket.retired = true;
      }
    }
    return removedCount;
  }

  /**
   * Retires a confirmed-deleted saved conversation across the active working
   * copy, all named workspace snapshots, the automatic draft, and Undo tickets.
   *
   * Keyed strictly by exact `(pathKey, sessionId)` and completely independent
   * of public edit validation or current file existence. Retains server-owned
   * evidence for retry if metadata persistence fails (§6).
   */
  async function retireDeletedConversation({ path: sessionPath, sessionId } = {}) {
    const saved = normalizeSavedIdentity({ kind: "saved", path: sessionPath, sessionId });
    if (!saved) {
      throw storeError(400, "INVALID_TARGET", "Confirmed deletion retirement requires canonical path and sessionId");
    }
    const evidence = {
      key: saved.key,
      sessionId: saved.sessionId,
      path: saved.path,
      pathKey: saved.pathKey,
      recordedAt: nowIso(now),
    };
    pendingRetirements.set(saved.key, evidence);

    try {
      const outcome = await runSerializedWrite(async (workingState) => {
        const removedCount = applyRetirementToState(workingState, saved.key);
        if (removedCount === 0) {
          return {
            commit: false,
            result: { ok: true, retired: false, removedCount: 0, revision: workingState.revision },
          };
        }
        workingState.revision += 1;
        return {
          commit: true,
          nextState: workingState,
          result: { ok: true, retired: true, removedCount, revision: workingState.revision },
        };
      });
      pendingRetirements.delete(saved.key);
      return outcome;
    } catch (error) {
      return {
        ok: false,
        retryable: true,
        evidence: { ...evidence },
        code: error?.code || "RETIREMENT_PERSIST_FAILED",
        error,
      };
    }
  }

  /**
   * Retries any confirmed-deletion retirements whose metadata persistence failed,
   * using server-owned exact-identity evidence without re-inspecting disk files.
   */
  async function retryPendingRetirements() {
    if (pendingRetirements.size === 0) {
      return { ok: true, retriedCount: 0, remainingCount: 0, revision: state.revision };
    }
    const entries = [...pendingRetirements.values()];
    try {
      const outcome = await runSerializedWrite(async (workingState) => {
        let totalRemoved = 0;
        for (const evidence of entries) {
          totalRemoved += applyRetirementToState(workingState, evidence.key);
        }
        if (totalRemoved > 0) {
          workingState.revision += 1;
        }
        return {
          commit: totalRemoved > 0,
          nextState: workingState,
          result: {
            ok: true,
            retriedCount: entries.length,
            removedCount: totalRemoved,
            revision: workingState.revision,
          },
        };
      });
      for (const evidence of entries) pendingRetirements.delete(evidence.key);
      return { ...outcome, remainingCount: pendingRetirements.size };
    } catch (error) {
      return {
        ok: false,
        retryable: true,
        remainingCount: pendingRetirements.size,
        code: error?.code || "RETIREMENT_PERSIST_FAILED",
        error,
      };
    }
  }

  /**
   * Lists all named workspaces across the scoped store and v1 file (verifying
   * v1 digests so changed/foreign files are flagged as legacy-only) plus the
   * separate single automatic draft slot (§7a).
   */
  async function listAllWorkspaces() {
    let v1List = [];
    let v1Error = null;
    if (workspacesFile) {
      const inspected = await inspectWebuiWorkspaces(workspacesFile, { fsOps });
      if (inspected.ok) {
        v1List = inspected.document.workspaces;
      } else {
        v1Error = { code: inspected.errorCode, message: inspected.error?.message || inspected.errorCode };
      }
    }

    const v1ById = new Map(v1List.map((ws) => [ws.id, ws]));
    const unified = [];
    const seenIds = new Set();

    for (const named of Object.values(state.namedWorkspaces)) {
      if (named.v1Compatible) {
        const v1Entry = v1ById.get(named.id);
        if (!v1Entry) {
          // Removed externally from v1 file; omit stale binding.
          continue;
        }
        const actualDigest = computeWorkspaceV1Digest(v1Entry);
        if (actualDigest !== named.v1Digest) {
          // Externally modified v1 file: expose as legacy-only without inheriting private choices.
          seenIds.add(v1Entry.id);
          unified.push({
            id: v1Entry.id,
            name: v1Entry.name,
            savedAt: v1Entry.savedAt,
            revisionId: null,
            tabCount: v1Entry.tabs.length,
            groupCount: v1Entry.groups.length,
            cwds: [...new Set(v1Entry.tabs.map((tab) => tab.cwd))],
            savedUnsettledCount: 0,
            pinCount: 0,
            hasLocalDraftsHint: false,
            v1Compatible: true,
            v1IncompatibleReason: null,
            olderClientsCanSee: true,
            legacyV1Only: true,
            hasScopedSidebar: false,
            v1ChangedExternally: true,
          });
          continue;
        }
      }
      seenIds.add(named.id);
      unified.push(workspaceSummaryFromNamed(named));
    }

    for (const v1Entry of v1List) {
      if (seenIds.has(v1Entry.id)) continue;
      seenIds.add(v1Entry.id);
      unified.push({
        id: v1Entry.id,
        name: v1Entry.name,
        savedAt: v1Entry.savedAt,
        revisionId: null,
        tabCount: v1Entry.tabs.length,
        groupCount: v1Entry.groups.length,
        cwds: [...new Set(v1Entry.tabs.map((tab) => tab.cwd))],
        savedUnsettledCount: 0,
        pinCount: 0,
        hasLocalDraftsHint: false,
        v1Compatible: true,
        v1IncompatibleReason: null,
        olderClientsCanSee: true,
        legacyV1Only: true,
        hasScopedSidebar: false,
      });
    }

    unified.sort((left, right) => Date.parse(right.savedAt) - Date.parse(left.savedAt));
    return {
      workspaces: unified,
      namedLimit: WEBUI_WORKSPACE_LIMIT,
      automaticDraft: automaticDraftSummary(state.automaticDraft),
      activeWorkspaceId: state.activeWorkspaceId,
      activationGeneration: state.activationGeneration,
      v1Error,
    };
  }

  /**
   * Explicitly saves the current workspace under a name as an immutable revision.
   *
   * - Preserves the active working copy identity so browser drafts stay attached.
   * - Editing the working copy afterwards leaves the saved revision intact.
   * - Overwrite creates a new revision under the same name.
   * - v1-representable saves (1..30 tabs) use a staged two-phase commit with
   *   v1 write + readback verification + finalize.
   * - Zero-tab and >30-tab saves stay scoped-only without fake tabs or truncation.
   * - Enforces the 20-named-workspace limit across v1 + scoped-only saves without
   *   silent eviction.
   */
  async function saveNamedWorkspace(input = {}) {
    assertWritable();
    assertNoDraftData(input, "named workspace save");
    const {
      name,
      openMembers = [],
      groups = [],
      activeTabId = null,
      hasLocalDraftsHint = false,
      overwrite = false,
      workspaceId = state.activeWorkspaceId,
      activationGeneration = state.activationGeneration,
    } = input;
    const trimmedName = typeof name === "string" ? name.trim() : "";
    if (!isNonEmptyBoundedString(trimmedName, MAX_WORKSPACE_NAME_LENGTH)) {
      throw storeError(400, "INVALID_WORKSPACE_NAME", "Workspace name is required");
    }

    const savedAt = nowIso(now);
    const revisionId = `rev-${randomUUID()}`;

    // Phase 1: Validate, check limits/conflicts, and stage in scoped store.
    const staged = await runSerializedWrite(async (workingState) => {
      assertEnvelopeContext({ boot: bootIdentity, catalogId, workspaceId, activationGeneration }, workingState, {
        requireBoot: false,
        requireCatalog: false,
      });
      if (workingState.pendingSwitch) {
        throw storeError(409, "SWITCH_IN_PROGRESS", "Cannot save named workspace while a switch is in progress");
      }
      if (workingState.pendingNamedSave) {
        throw storeError(409, "NAMED_SAVE_IN_PROGRESS", "Another named workspace save is pending recovery");
      }

      const snapshot = captureWorkspaceSnapshot({
        workingCopy: workingState.activeWorkingCopy,
        openMembers,
        groups,
        activeTabId,
        hasLocalDraftsHint,
      });
      if (!isSaveableWorkspaceSnapshot(snapshot)) {
        throw storeError(400, "WORKSPACE_EMPTY", "A workspace requires at least one open thread, saved Unsettled thread, pin, or local draft");
      }

      let v1Workspaces = [];
      if (workspacesFile) {
        const inspected = await inspectWebuiWorkspaces(workspacesFile, { fsOps });
        if (!inspected.ok) {
          throw storeError(503, inspected.errorCode, inspected.error?.message || "Cannot read v1 workspaces file");
        }
        v1Workspaces = inspected.document.workspaces;
      }

      const existingScopedByName = Object.values(workingState.namedWorkspaces).find((item) => item.name === trimmedName) || null;
      const existingV1ByName = v1Workspaces.find((item) => item.name === trimmedName) || null;
      const existingMatch = existingScopedByName || existingV1ByName;

      if (existingMatch && overwrite !== true) {
        throw storeError(409, "WORKSPACE_NAME_CONFLICT", "A workspace with that name already exists");
      }

      // Count distinct named workspaces across scoped store + legacy v1 file.
      const allNamedIds = new Set([
        ...Object.keys(workingState.namedWorkspaces),
        ...v1Workspaces.map((item) => item.id),
      ]);
      if (!existingMatch && allNamedIds.size >= WEBUI_WORKSPACE_LIMIT) {
        throw storeError(
          409,
          "WORKSPACE_LIMIT_REACHED",
          `Named workspace limit (${WEBUI_WORKSPACE_LIMIT}) reached; delete or overwrite an existing workspace`,
          { limit: WEBUI_WORKSPACE_LIMIT },
        );
      }

      const targetWorkspaceId = existingMatch ? existingMatch.id : `ws-${randomUUID()}`;
      const projection = buildV1Projection({
        id: targetWorkspaceId,
        name: trimmedName,
        savedAt,
        snapshot,
      });
      const stagedRecord = {
        id: targetWorkspaceId,
        name: trimmedName,
        savedAt,
        revisionId,
        v1Compatible: projection.v1Compatible,
        v1IncompatibleReason: projection.v1IncompatibleReason,
        v1Digest: projection.v1Digest,
        snapshot,
      };
      const previousRecord = existingScopedByName ? structuredClone(existingScopedByName) : null;

      // Estimate record budget before staging.
      const trialState = structuredClone(workingState);
      trialState.namedWorkspaces[targetWorkspaceId] = stagedRecord;
      if (countDistinctRecords(trialState) > maxStoreRecords) {
        throw storeError(507, "STORAGE_LIMIT_EXCEEDED", `Sidebar store record limit (${maxStoreRecords}) reached`);
      }

      const needsV1Write = Boolean(workspacesFile) && projection.v1Compatible;
      const needsV1Removal = Boolean(workspacesFile) && !projection.v1Compatible && Boolean(existingV1ByName);

      if (!needsV1Write && !needsV1Removal) {
        // Pure scoped-only save: commit atomically in one replacement!
        workingState.namedWorkspaces[targetWorkspaceId] = stagedRecord;
        workingState.activeWorkingCopy.sourceNamedWorkspaceId = targetWorkspaceId;
        workingState.activeWorkingCopy.sourceNamedRevisionId = revisionId;
        workingState.activeWorkingCopy.dirty = false;
        workingState.activeWorkingCopy.hasLocalDraftsHint = Boolean(hasLocalDraftsHint);
        workingState.activeWorkingCopy.updatedAt = savedAt;
        workingState.revision += 1;
        return {
          commit: true,
          nextState: workingState,
          result: {
            finalizedDirectly: true,
            workspace: workspaceSummaryFromNamed(stagedRecord),
            revision: workingState.revision,
          },
        };
      }

      workingState.pendingNamedSave = {
        operation: needsV1Write ? "upsert_v1" : "remove_v1",
        workspaceId: targetWorkspaceId,
        revisionId,
        name: trimmedName,
        savedAt,
        v1Compatible: projection.v1Compatible,
        v1Digest: projection.v1Digest,
        stagedRecord,
        previousRecord,
        startedAt: savedAt,
      };
      return {
        commit: true,
        nextState: workingState,
        result: {
          finalizedDirectly: false,
          needsV1Write,
          needsV1Removal,
          targetWorkspaceId,
          revisionId,
          projection,
          stagedRecord,
          previousRecord,
        },
      };
    });

    if (staged.finalizedDirectly) {
      return {
        ok: true,
        workspace: staged.workspace,
        revision: staged.revision,
        activeWorkspaceId: state.activeWorkspaceId,
        activationGeneration: state.activationGeneration,
      };
    }

    // Phase 2: Perform v1 descriptor write or removal and verify readback.
    try {
      await testHooks.beforeV1Write?.(staged);
      if (staged.needsV1Write) {
        await saveWebuiWorkspace({
          id: staged.targetWorkspaceId,
          name: trimmedName,
          savedAt,
          tabs: staged.projection.v1Workspace.tabs,
          groups: staged.projection.v1Workspace.groups,
          activeTabId: staged.projection.v1Workspace.activeTabId,
          overwrite: true,
          allowEviction: false,
          strictTabLimit: true,
          maxWorkspaces: WEBUI_WORKSPACE_LIMIT,
          lockOptions: lockOptions(),
        }, workspacesFile);

        await testHooks.afterV1WriteBeforeVerify?.(staged);
        const verified = await verifyWebuiWorkspaceSnapshot(workspacesFile, {
          id: staged.targetWorkspaceId,
          expectedDigest: staged.projection.v1Digest,
        }, { fsOps });
        if (!verified.verified) {
          throw storeError(500, "WORKSPACE_V1_VERIFY_FAILED", `Failed to verify v1 workspace snapshot (${verified.reason})`);
        }
      } else if (staged.needsV1Removal) {
        await deleteWebuiWorkspace(staged.targetWorkspaceId, workspacesFile, { lockOptions: lockOptions() });
      }
      await testHooks.afterV1VerifyBeforeFinalize?.(staged);
    } catch (error) {
      if (error?.code === "SIMULATED_CRASH") throw error;
      // Roll back pendingNamedSave if v1 file did not commit our revision.
      await runSerializedWrite(async (workingState) => {
        if (workingState.pendingNamedSave?.revisionId !== staged.revisionId) {
          return { commit: false, result: null };
        }
        const check = staged.needsV1Write
          ? await verifyWebuiWorkspaceSnapshot(workspacesFile, {
              id: staged.targetWorkspaceId,
              expectedDigest: staged.projection.v1Digest,
            }, { fsOps })
          : { verified: false };
        if (check.verified) {
          // v1 actually landed; leave recovery/finalization consistent.
          workingState.namedWorkspaces[staged.targetWorkspaceId] = staged.stagedRecord;
        } else if (staged.previousRecord) {
          workingState.namedWorkspaces[staged.targetWorkspaceId] = staged.previousRecord;
        } else {
          delete workingState.namedWorkspaces[staged.targetWorkspaceId];
        }
        workingState.pendingNamedSave = null;
        return { commit: true, nextState: workingState, result: null };
      }).catch(() => {});
      throw error;
    }

    // Phase 3: Finalize only this exact revision in the scoped store.
    return runSerializedWrite(async (workingState) => {
      if (workingState.pendingNamedSave?.revisionId !== staged.revisionId) {
        throw storeError(409, "NAMED_SAVE_CONFLICT", "Pending named workspace save was superseded");
      }
      workingState.namedWorkspaces[staged.targetWorkspaceId] = staged.stagedRecord;
      if (workingState.activeWorkingCopy.workspaceId === staged.stagedRecord.snapshot?.originWorkspaceId) {
        workingState.activeWorkingCopy.sourceNamedWorkspaceId = staged.targetWorkspaceId;
        workingState.activeWorkingCopy.sourceNamedRevisionId = staged.revisionId;
        workingState.activeWorkingCopy.dirty = false;
        workingState.activeWorkingCopy.hasLocalDraftsHint = Boolean(hasLocalDraftsHint);
        workingState.activeWorkingCopy.updatedAt = savedAt;
      }
      workingState.pendingNamedSave = null;
      workingState.revision += 1;
      return {
        commit: true,
        nextState: workingState,
        result: {
          ok: true,
          workspace: workspaceSummaryFromNamed(staged.stagedRecord),
          revision: workingState.revision,
          activeWorkspaceId: workingState.activeWorkspaceId,
          activationGeneration: workingState.activationGeneration,
        },
      };
    });
  }

  /**
   * Deletes a named workspace reference while leaving the active working copy,
   * automatic draft, other named revisions, and conversation files intact (§7a).
   */
  async function deleteNamedWorkspace(id) {
    assertWritable();
    const targetId = normalizeWorkspaceId(id);
    if (!targetId) return null;

    let deletedFromV1 = false;
    const scopedExisting = state.namedWorkspaces[targetId] || null;
    if (workspacesFile && (!scopedExisting || scopedExisting.v1Compatible === true)) {
      const removed = await deleteWebuiWorkspace(targetId, workspacesFile, { lockOptions: lockOptions() });
      deletedFromV1 = Boolean(removed);
    }

    return runSerializedWrite(async (workingState) => {
      const existedInScoped = Object.hasOwn(workingState.namedWorkspaces, targetId);
      if (!existedInScoped && !deletedFromV1) {
        return { commit: false, result: null };
      }
      if (existedInScoped) {
        delete workingState.namedWorkspaces[targetId];
      }
      if (workingState.activeWorkingCopy.sourceNamedWorkspaceId === targetId) {
        // Working copy stays completely intact, but is no longer backed by the deleted save.
        workingState.activeWorkingCopy.sourceNamedRevisionId = null;
        workingState.activeWorkingCopy.dirty = true;
      }
      workingState.revision += 1;
      return {
        commit: true,
        nextState: workingState,
        result: {
          ok: true,
          deletedId: targetId,
          revision: workingState.revision,
          activeWorkspaceId: workingState.activeWorkspaceId,
          activationGeneration: workingState.activationGeneration,
        },
      };
    });
  }

  /**
   * Stages a workspace switch durably BEFORE the caller stops outgoing tabs (§7a).
   *
   * - Validates and captures the destination FIRST (including when loading the
   *   automatic draft itself so the draft is never clobbered before commit).
   * - Captures outgoing unsaved/dirty sidebar into a staged automatic draft
   *   without duplicating an unchanged explicitly saved workspace.
   * - Checks storage limits before stopping any tabs.
   */
  async function stageWorkspaceSwitch(input = {}) {
    assertWritable();
    assertNoDraftData(input, "workspace switch request");
    const {
      targetKind = "named",
      targetId = null,
      outgoingContext = {},
      forceDiscardOutgoing = false,
      workspaceId = state.activeWorkspaceId,
      activationGeneration = state.activationGeneration,
    } = input;

    return runSerializedWrite(async (workingState) => {
      assertEnvelopeContext({ boot: bootIdentity, catalogId, workspaceId, activationGeneration }, workingState, {
        requireBoot: false,
        requireCatalog: false,
      });
      if (workingState.pendingSwitch) {
        throw storeError(409, "SWITCH_IN_PROGRESS", "A workspace switch is already staged");
      }
      if (workingState.pendingNamedSave) {
        throw storeError(409, "NAMED_SAVE_IN_PROGRESS", "Wait for pending named workspace save to finish");
      }

      const timestamp = nowIso(now);
      let destination = null;
      const warnings = [];

      // 1. Validate and capture destination BEFORE touching the automatic draft slot.
      if (targetKind === "automatic_draft") {
        if (!workingState.automaticDraft) {
          throw storeError(404, "AUTOMATIC_DRAFT_NOT_FOUND", "No automatic workspace draft is available");
        }
        const draft = workingState.automaticDraft;
        destination = {
          targetKind: "automatic_draft",
          workspaceId: draft.originWorkspaceId || `ws-${randomUUID()}`,
          name: draft.name,
          savedAt: draft.savedAt,
          revisionId: draft.revisionId,
          sourceNamedWorkspaceId: draft.sourceNamedWorkspaceId ?? null,
          sourceNamedRevisionId: draft.sourceNamedRevisionId ?? null,
          legacyV1Only: false,
          hasLocalDraftsHint: draft.snapshot?.hasLocalDraftsHint === true,
          records: structuredClone(draft.snapshot?.records || {}),
          openMembers: structuredClone(draft.snapshot?.openMembers || []),
          groups: structuredClone(draft.snapshot?.groups || []),
          activeTabId: draft.snapshot?.activeTabId ?? null,
        };
      } else if (targetKind === "named") {
        const requestedId = normalizeWorkspaceId(targetId);
        if (!requestedId) throw storeError(400, "INVALID_WORKSPACE_ID", "targetId is required for named workspace load");
        const scopedNamed = workingState.namedWorkspaces[requestedId] || null;
        let v1Entry = null;
        if (workspacesFile) {
          const inspected = await inspectWebuiWorkspaces(workspacesFile, { fsOps });
          if (!inspected.ok) {
            throw storeError(503, inspected.errorCode, inspected.error?.message || "Cannot read v1 workspaces file");
          }
          v1Entry = inspected.document.workspaces.find((ws) => ws.id === requestedId) || null;
        }

        if (scopedNamed && scopedNamed.v1Compatible === false) {
          destination = {
            targetKind: "named",
            workspaceId: scopedNamed.snapshot?.originWorkspaceId || scopedNamed.id,
            name: scopedNamed.name,
            savedAt: scopedNamed.savedAt,
            revisionId: scopedNamed.revisionId,
            sourceNamedWorkspaceId: scopedNamed.id,
            sourceNamedRevisionId: scopedNamed.revisionId,
            legacyV1Only: false,
            hasLocalDraftsHint: scopedNamed.snapshot?.hasLocalDraftsHint === true,
            records: structuredClone(scopedNamed.snapshot?.records || {}),
            openMembers: structuredClone(scopedNamed.snapshot?.openMembers || []),
            groups: structuredClone(scopedNamed.snapshot?.groups || []),
            activeTabId: scopedNamed.snapshot?.activeTabId ?? null,
          };
        } else if (scopedNamed && scopedNamed.v1Compatible === true) {
          if (workspacesFile && !v1Entry) {
            throw storeError(404, "WORKSPACE_NOT_FOUND", "Named workspace descriptor is missing from v1 file");
          }
          const digestMatches = !workspacesFile || computeWorkspaceV1Digest(v1Entry) === scopedNamed.v1Digest;
          if (digestMatches) {
            destination = {
              targetKind: "named",
              workspaceId: scopedNamed.snapshot?.originWorkspaceId || scopedNamed.id,
              name: scopedNamed.name,
              savedAt: scopedNamed.savedAt,
              revisionId: scopedNamed.revisionId,
              sourceNamedWorkspaceId: scopedNamed.id,
              sourceNamedRevisionId: scopedNamed.revisionId,
              legacyV1Only: false,
              hasLocalDraftsHint: scopedNamed.snapshot?.hasLocalDraftsHint === true,
              records: structuredClone(scopedNamed.snapshot?.records || {}),
              openMembers: structuredClone(scopedNamed.snapshot?.openMembers || []),
              groups: structuredClone(scopedNamed.snapshot?.groups || []),
              activeTabId: scopedNamed.snapshot?.activeTabId ?? null,
            };
          } else {
            // Externally modified legacy snapshot: NEVER inherit private scoped choices!
            warnings.push({
              code: "v1_snapshot_changed",
              message: "Workspace file changed outside this catalog; loaded v1 tabs only without inheriting private sidebar choices.",
            });
            destination = buildLegacyV1Destination(v1Entry);
          }
        } else if (v1Entry) {
          // Pure legacy v1 workspace (or from a foreign catalog): never inherit private choices.
          destination = buildLegacyV1Destination(v1Entry);
        } else {
          throw storeError(404, "WORKSPACE_NOT_FOUND", "Workspace not found");
        }
      } else if (targetKind === "new_workspace") {
        const freshId = `ws-${randomUUID()}`;
        destination = {
          targetKind: "new_workspace",
          workspaceId: freshId,
          name: "New workspace",
          savedAt: timestamp,
          revisionId: null,
          sourceNamedWorkspaceId: null,
          sourceNamedRevisionId: null,
          legacyV1Only: false,
          hasLocalDraftsHint: false,
          records: {},
          openMembers: [],
          groups: [],
          activeTabId: null,
        };
      } else {
        throw storeError(400, "INVALID_SWITCH_TARGET", `Unsupported switch targetKind ${JSON.stringify(targetKind)}`);
      }

      // 2. Capture outgoing recovery data unless outgoing is an unchanged named save.
      const wc = workingState.activeWorkingCopy;
      const backedByUnchangedNamed = !wc.dirty
        && Boolean(wc.sourceNamedWorkspaceId)
        && Boolean(wc.sourceNamedRevisionId)
        && workingState.namedWorkspaces[wc.sourceNamedWorkspaceId]?.revisionId === wc.sourceNamedRevisionId;

      let stagedAutomaticDraft = null;
      if (!forceDiscardOutgoing && !backedByUnchangedNamed) {
        const outgoingSnapshot = captureWorkspaceSnapshot({
          workingCopy: wc,
          openMembers: outgoingContext.openMembers || [],
          groups: outgoingContext.groups || [],
          activeTabId: outgoingContext.activeTabId ?? null,
          hasLocalDraftsHint: outgoingContext.hasLocalDraftsHint === true,
        });
        if (isSaveableWorkspaceSnapshot(outgoingSnapshot)) {
          const fallbackLabel = typeof outgoingContext.name === "string" && outgoingContext.name.trim()
            ? outgoingContext.name.trim().slice(0, MAX_WORKSPACE_NAME_LENGTH)
            : `Automatic draft ${timestamp.slice(0, 16).replace("T", " ")}`;
          stagedAutomaticDraft = {
            slotId: "automatic_draft",
            revisionId: `draft-${randomUUID()}`,
            savedAt: timestamp,
            name: fallbackLabel,
            originWorkspaceId: wc.workspaceId,
            sourceNamedWorkspaceId: wc.sourceNamedWorkspaceId ?? null,
            sourceNamedRevisionId: wc.sourceNamedRevisionId ?? null,
            snapshot: outgoingSnapshot,
          };
        }
      }

      const switchId = `sw-${randomUUID()}`;
      workingState.pendingSwitch = {
        switchId,
        startedAt: timestamp,
        fromWorkspaceId: wc.workspaceId,
        fromActivationGeneration: workingState.activationGeneration,
        toTargetKind: targetKind,
        toTargetId: targetId ?? null,
        toRevisionId: destination.revisionId,
        stagedDestination: destination,
        stagedAutomaticDraft,
        previousAutomaticDraft: workingState.automaticDraft ? structuredClone(workingState.automaticDraft) : null,
        phase: "staged",
      };

      // Validate post-commit record budget before allowing the caller to stop tabs.
      const simulatedPostCommit = structuredClone(workingState);
      simulatedPostCommit.activeWorkingCopy.records = structuredClone(destination.records);
      if (stagedAutomaticDraft) simulatedPostCommit.automaticDraft = stagedAutomaticDraft;
      simulatedPostCommit.pendingSwitch = null;
      if (countDistinctRecords(simulatedPostCommit) > maxStoreRecords) {
        throw storeError(507, "STORAGE_LIMIT_EXCEEDED", `Sidebar store record limit (${maxStoreRecords}) reached`);
      }

      return {
        commit: true,
        nextState: workingState,
        result: {
          ok: true,
          switchId,
          fromWorkspaceId: wc.workspaceId,
          fromActivationGeneration: workingState.activationGeneration,
          destination: structuredClone(destination),
          willSaveAutomaticDraft: Boolean(stagedAutomaticDraft),
          preservedInNamedWorkspaceId: backedByUnchangedNamed ? wc.sourceNamedWorkspaceId : null,
          stagedAutomaticDraft: automaticDraftSummary(stagedAutomaticDraft),
          warnings,
        },
      };
    });
  }

  /**
   * Commits a staged workspace switch in ONE atomic replacement: updates active
   * workspace pointer, increments activationGeneration (including A -> B -> A),
   * replaces the automatic draft slot if staged, and clears pendingSwitch (§7a).
   */
  async function commitWorkspaceSwitch(switchId) {
    assertWritable();
    if (!isNonEmptyBoundedString(switchId, 128)) {
      throw storeError(400, "INVALID_SWITCH_ID", "switchId is required");
    }

    await testHooks.beforeSwitchCommit?.(switchId);

    return runSerializedWrite(async (workingState) => {
      const pending = workingState.pendingSwitch;
      if (!pending || pending.switchId !== switchId) {
        throw storeError(409, "SWITCH_NOT_FOUND", "No matching staged workspace switch found");
      }

      const timestamp = nowIso(now);
      const dest = pending.stagedDestination;
      const nextWorkspaceId = dest.workspaceId;
      const nextGeneration = workingState.activationGeneration + 1;

      workingState.activeWorkspaceId = nextWorkspaceId;
      workingState.activationGeneration = nextGeneration;
      workingState.activeWorkingCopy = {
        workspaceId: nextWorkspaceId,
        createdAt: dest.savedAt || timestamp,
        updatedAt: timestamp,
        sourceNamedWorkspaceId: dest.sourceNamedWorkspaceId ?? null,
        sourceNamedRevisionId: dest.sourceNamedRevisionId ?? null,
        dirty: false,
        hasLocalDraftsHint: dest.hasLocalDraftsHint === true,
        records: structuredClone(dest.records || {}),
        openMembers: structuredClone(dest.openMembers || []),
        groups: structuredClone(dest.groups || []),
        activeTabId: dest.activeTabId ?? null,
      };
      if (pending.stagedAutomaticDraft) {
        workingState.automaticDraft = pending.stagedAutomaticDraft;
      }
      workingState.pendingSwitch = null;
      workingState.revision += 1;

      // Invalidate all prior Undo tickets on activation change.
      for (const ticket of undoTickets.values()) {
        ticket.retired = true;
      }

      return {
        commit: true,
        nextState: workingState,
        result: {
          ok: true,
          committed: true,
          switchId,
          workspaceId: nextWorkspaceId,
          activationGeneration: nextGeneration,
          revision: workingState.revision,
          destination: structuredClone(dest),
          automaticDraft: automaticDraftSummary(workingState.automaticDraft),
        },
      };
    });
  }

  /**
   * Aborts a staged workspace switch without changing active workspace,
   * activation generation, or the previous automatic draft (§7a).
   */
  async function abortWorkspaceSwitch(switchId) {
    assertWritable();
    if (!isNonEmptyBoundedString(switchId, 128)) {
      throw storeError(400, "INVALID_SWITCH_ID", "switchId is required");
    }
    return runSerializedWrite(async (workingState) => {
      if (!workingState.pendingSwitch || workingState.pendingSwitch.switchId !== switchId) {
        return {
          commit: false,
          result: {
            ok: true,
            aborted: false,
            workspaceId: workingState.activeWorkspaceId,
            activationGeneration: workingState.activationGeneration,
            automaticDraft: automaticDraftSummary(workingState.automaticDraft),
          },
        };
      }
      workingState.pendingSwitch = null;
      return {
        commit: true,
        nextState: workingState,
        result: {
          ok: true,
          aborted: true,
          workspaceId: workingState.activeWorkspaceId,
          activationGeneration: workingState.activationGeneration,
          automaticDraft: automaticDraftSummary(workingState.automaticDraft),
        },
      };
    });
  }

  /**
   * Stops accepting new writes, drains accepted in-flight writes, and flushes
   * any verified final first-save promotions within a bounded deadline (§6).
   */
  async function beginShutdown({ deadlineMs = 3_000, finalPromotions = [] } = {}) {
    acceptingWrites = false;
    const deadline = now() + Math.max(0, deadlineMs);
    const errors = [];
    let drained = true;

    const pending = [...activeWritePromises];
    if (pending.length > 0) {
      const remaining = Math.max(1, deadline - now());
      const waitResult = await Promise.race([
        Promise.allSettled(pending).then(() => "drained"),
        new Promise((resolve) => {
          const timer = setTimeout(() => resolve("timeout"), remaining);
          timer.unref?.();
        }),
      ]);
      if (waitResult === "timeout") drained = false;
    }

    let promotedCount = 0;
    let timedOut = !drained;
    if (!degraded && Array.isArray(finalPromotions) && finalPromotions.length > 0) {
      for (const promotion of finalPromotions) {
        const remaining = deadline - now();
        if (remaining <= 0) {
          timedOut = true;
          break;
        }
        try {
          const res = await promoteTransientToSaved({
            ...promotion,
            allowDuringShutdown: true,
            timeoutMs: remaining,
          });
          if (res.promoted) promotedCount += 1;
        } catch (error) {
          errors.push(error);
          if (error?.code === "PRIVATE_STORE_LOCK_TIMEOUT") {
            timedOut = true;
            break;
          }
        }
      }
    }

    return {
      ok: drained && !timedOut && errors.length === 0,
      drained,
      promotedCount,
      timedOut,
      errors,
      revision: state.revision,
    };
  }

  async function ensurePersisted() {
    return runSerializedWrite(async (workingState, { existedOnDisk }) => {
      if (existedOnDisk) {
        return {
          commit: false,
          result: {
            ok: true,
            created: false,
            workspaceId: workingState.activeWorkspaceId,
            activationGeneration: workingState.activationGeneration,
            revision: workingState.revision,
          },
        };
      }
      return {
        commit: true,
        nextState: workingState,
        result: {
          ok: true,
          created: true,
          workspaceId: workingState.activeWorkspaceId,
          activationGeneration: workingState.activationGeneration,
          revision: workingState.revision,
        },
      };
    });
  }

  return {
    catalogId,
    storageFile,
    bootIdentity,
    open,
    ensurePersisted,
    getStatus,
    getSnapshot,
    isSavedConversationEligibleForSidebar,
    applyActions,
    applyMigrationBatch,
    promoteTransientToSaved,
    rebindRetainedTabs,
    detachReplacedConversation,
    recordNewLiveConversation,
    recordResumeSavedConversation,
    wakeConversationIfStale,
    recordCloseSettlement,
    validateUndoReopen,
    commitUndoReopen,
    retireDeletedConversation,
    retryPendingRetirements,
    listAllWorkspaces,
    saveNamedWorkspace,
    deleteNamedWorkspace,
    stageWorkspaceSwitch,
    commitWorkspaceSwitch,
    abortWorkspaceSwitch,
    beginShutdown,
  };
}

export {
  SIDEBAR_STORE_VERSION,
  MAX_BATCH_ACTIONS,
  MAX_BATCH_BYTES,
  MAX_STORE_RECORDS,
  MAX_STORE_BYTES,
  computeCatalogId,
  sidebarStoreFile,
  normalizeScopedOpenMember,
  captureWorkspaceSnapshot,
  isSaveableWorkspaceSnapshot,
  durableIdentityKey,
};
