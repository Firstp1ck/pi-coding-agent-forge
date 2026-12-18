import { randomUUID } from "node:crypto";
import {
  WEBUI_WORKSPACE_LIMIT,
  computeWorkspaceV1Digest,
  deleteWebuiWorkspace,
  inspectWebuiWorkspaces,
  isLegacyPathOnlyDescriptor,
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
  snapshotsEqualForNamedBaseline,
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
    loadedRevisionId: null,
    loadedOriginActivationGeneration: null,
    dirty: false,
    hasLocalDraftsHint: false,
    records: {},
    explicitClears: {},
    openMembers: [],
    groups: [],
    activeTabId: null,
    baselineMemberIdMap: {},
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
    lastCommittedSwitch: null,
  };
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isValidIsoTimestamp(value) {
  return isNonEmptyBoundedString(value, 128) && Number.isFinite(Date.parse(value));
}

function validateRecordShape(key, record) {
  if (!isPlainObject(record)) return false;
  assertNoDraftData(record, "stored sidebar record");
  if (record.kind === "saved") {
    const saved = normalizeSavedIdentity(record);
    if (!saved || saved.key !== key) return false;
    if (typeof record.pathKey !== "string" || record.pathKey !== saved.pathKey) return false;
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
  if (record.updatedAt !== undefined && !isValidIsoTimestamp(record.updatedAt)) return false;
  if (!Number.isSafeInteger(record.revision) || record.revision < 0) return false;
  return true;
}

function validateRecordsMap(records) {
  if (!isPlainObject(records)) return false;
  for (const [key, record] of Object.entries(records)) {
    if (!validateRecordShape(key, record)) return false;
  }
  return true;
}

function validateExplicitClearsMap(clears) {
  if (!isPlainObject(clears)) return false;
  for (const [key, entry] of Object.entries(clears)) {
    if (!isPlainObject(entry)) return false;
    assertNoDraftData(entry, "stored explicit clear");
    if (entry.kind !== "saved") return false;
    const saved = normalizeSavedIdentity(entry);
    if (!saved || saved.key !== key) return false;
    if (typeof entry.pathKey !== "string" || entry.pathKey !== saved.pathKey) return false;
    if (typeof entry.placeCleared !== "boolean" || typeof entry.pinCleared !== "boolean") return false;
    if (!entry.placeCleared && !entry.pinCleared) return false;
  }
  return true;
}

function validateOpenMembersAndLayout(openMembers, groups, activeTabId, { allowLegacyPathOnlyFlag = false } = {}) {
  if (!Array.isArray(openMembers) || !Array.isArray(groups)) return false;
  const seenTabIds = new Set();
  for (const member of openMembers) {
    if (!isPlainObject(member)) return false;
    assertNoDraftData(member, "stored workspace open member");
    if (!isNonEmptyBoundedString(member.id, 128) || member.id.trim() !== member.id) return false;
    if (!/^[A-Za-z0-9._:-]+$/.test(member.id) || seenTabIds.has(member.id)) return false;
    if (!isNonEmptyBoundedString(member.cwd, 4096) || !member.cwd.trim()) return false;
    if (member.title !== undefined && !isNonEmptyBoundedString(member.title, 160)) return false;
    if (member.titleSource !== undefined && !["explicit", "auto", "default"].includes(member.titleSource)) return false;
    if (member.workspaceKind !== undefined && !isNonEmptyBoundedString(member.workspaceKind, 128)) return false;
    if (member.noProjectId !== undefined && !isNonEmptyBoundedString(member.noProjectId, 128)) return false;
    if (typeof member.conversationStarted !== "boolean") return false;
    if (member.sessionFile !== undefined && (!isNonEmptyBoundedString(member.sessionFile, 4096) || !member.sessionFile.trim())) return false;
    if (member.sessionId !== undefined && (!isNonEmptyBoundedString(member.sessionId, 512) || !member.sessionId.trim())) return false;
    if (member.index !== undefined && (!Number.isSafeInteger(member.index) || member.index <= 0)) return false;
    if (member.liveToken !== undefined && (!isNonEmptyBoundedString(member.liveToken, 512) || !member.liveToken.trim())) return false;
    const normalized = normalizeScopedOpenMember(member, new Set());
    if (!normalized) return false;
    const pathOnly = isLegacyPathOnlyDescriptor(normalized);
    if (pathOnly && member.liveToken !== undefined) return false;
    if (member.legacyPathOnly !== undefined) {
      if (!allowLegacyPathOnlyFlag || typeof member.legacyPathOnly !== "boolean") {
        return false;
      }
      // Require persisted legacy markers to match actual path-only identity and
      // never coexist with a scoped liveToken that could rebind private metadata.
      if (member.legacyPathOnly !== pathOnly || member.liveToken !== undefined) {
        return false;
      }
    }
    seenTabIds.add(member.id);
  }

  for (const group of groups) {
    if (!isPlainObject(group)) return false;
    assertNoDraftData(group, "stored workspace group");
    if (!isNonEmptyBoundedString(group.title, 160) || !group.title.trim()) return false;
    if (!Array.isArray(group.tabIds) || group.tabIds.length === 0) return false;
    const seenGroupTabIds = new Set();
    for (const tabId of group.tabIds) {
      if (typeof tabId !== "string" || !seenTabIds.has(tabId) || seenGroupTabIds.has(tabId)) return false;
      seenGroupTabIds.add(tabId);
    }
  }

  if (activeTabId !== null && (typeof activeTabId !== "string" || !seenTabIds.has(activeTabId))) {
    return false;
  }
  return true;
}

function isValidRecordKeyString(key) {
  if (typeof key !== "string" || key.length === 0 || key.length > 4640) return false;
  if (key.startsWith("saved:")) {
    const rest = key.slice("saved:".length);
    const sep = rest.indexOf("\u0000");
    if (sep <= 0 || rest.indexOf("\u0000", sep + 1) !== -1) return false;
    const sessionId = rest.slice(0, sep);
    const pathKey = rest.slice(sep + 1);
    return isNonEmptyBoundedString(sessionId, 512) && isNonEmptyBoundedString(pathKey, 4096);
  }
  if (key.startsWith("transient:")) {
    return isNonEmptyBoundedString(key.slice("transient:".length), 512);
  }
  return false;
}

function validateSnapshotShape(snapshot) {
  if (!isPlainObject(snapshot)) return false;
  assertNoDraftData(snapshot, "stored workspace snapshot");
  if (typeof snapshot.hasLocalDraftsHint !== "boolean") return false;
  if (snapshot.originWorkspaceId !== undefined && snapshot.originWorkspaceId !== null) {
    if (normalizeWorkspaceId(snapshot.originWorkspaceId) !== snapshot.originWorkspaceId) return false;
  }
  if (!validateRecordsMap(snapshot.records)) return false;
  if (snapshot.explicitClears !== undefined && !validateExplicitClearsMap(snapshot.explicitClears)) return false;
  if (!validateOpenMembersAndLayout(snapshot.openMembers, snapshot.groups, snapshot.activeTabId, {
    allowLegacyPathOnlyFlag: true,
  })) return false;
  if (snapshot.openMemberKeys !== undefined) {
    if (!Array.isArray(snapshot.openMemberKeys)) return false;
    for (const key of snapshot.openMemberKeys) {
      if (!isValidRecordKeyString(key)) return false;
    }
  }
  return true;
}

function validateNamedWorkspaceEntry(id, named) {
  if (!isPlainObject(named)) return false;
  if (normalizeWorkspaceId(id) !== id || named.id !== id) return false;
  if (!isNonEmptyBoundedString(named.name, MAX_WORKSPACE_NAME_LENGTH)) return false;
  if (!isValidIsoTimestamp(named.savedAt)) return false;
  if (!isNonEmptyBoundedString(named.revisionId, 128)) return false;
  if (typeof named.v1Compatible !== "boolean") return false;
  if (named.v1IncompatibleReason !== null && !isNonEmptyBoundedString(named.v1IncompatibleReason, 128)) return false;
  if (named.v1Compatible) {
    if (!isNonEmptyBoundedString(named.v1Digest, 128)) return false;
  } else if (named.v1Digest !== null) {
    return false;
  }
  return validateSnapshotShape(named.snapshot);
}

function validateAutomaticDraftShape(draft) {
  if (!isPlainObject(draft)) return false;
  if (draft.slotId !== undefined && draft.slotId !== "automatic_draft") return false;
  if (!isNonEmptyBoundedString(draft.revisionId, 128)) return false;
  if (!isValidIsoTimestamp(draft.savedAt)) return false;
  if (!isNonEmptyBoundedString(draft.name, MAX_WORKSPACE_NAME_LENGTH)) return false;
  if (normalizeWorkspaceId(draft.originWorkspaceId) !== draft.originWorkspaceId) return false;
  if (draft.originActivationGeneration !== undefined && draft.originActivationGeneration !== null) {
    if (!Number.isSafeInteger(draft.originActivationGeneration) || draft.originActivationGeneration < 1) {
      return false;
    }
  }
  if (draft.sourceNamedWorkspaceId !== null && draft.sourceNamedWorkspaceId !== undefined) {
    if (normalizeWorkspaceId(draft.sourceNamedWorkspaceId) !== draft.sourceNamedWorkspaceId) return false;
  }
  if (draft.sourceNamedRevisionId !== null && draft.sourceNamedRevisionId !== undefined) {
    if (!isNonEmptyBoundedString(draft.sourceNamedRevisionId, 128)) return false;
  }
  return validateSnapshotShape(draft.snapshot);
}

function validateStagedDestination(dest) {
  if (!isPlainObject(dest)) return false;
  if (!["named", "automatic_draft", "new_workspace", "legacy_v1"].includes(dest.targetKind)) return false;
  if (normalizeWorkspaceId(dest.workspaceId) !== dest.workspaceId) return false;
  if (!isNonEmptyBoundedString(dest.name, MAX_WORKSPACE_NAME_LENGTH)) return false;
  if (!isValidIsoTimestamp(dest.savedAt)) return false;
  if (dest.revisionId !== null && !isNonEmptyBoundedString(dest.revisionId, 128)) return false;
  if (dest.sourceNamedWorkspaceId !== null && normalizeWorkspaceId(dest.sourceNamedWorkspaceId) !== dest.sourceNamedWorkspaceId) {
    return false;
  }
  if (dest.sourceNamedRevisionId !== null && !isNonEmptyBoundedString(dest.sourceNamedRevisionId, 128)) return false;
  if (dest.loadedOriginActivationGeneration !== undefined && dest.loadedOriginActivationGeneration !== null) {
    if (!Number.isSafeInteger(dest.loadedOriginActivationGeneration) || dest.loadedOriginActivationGeneration < 1) {
      return false;
    }
  }
  if (typeof dest.legacyV1Only !== "boolean") return false;
  if ((dest.targetKind === "legacy_v1") !== dest.legacyV1Only) return false;
  if (typeof dest.hasLocalDraftsHint !== "boolean") return false;
  if (!validateRecordsMap(dest.records)) return false;
  if (dest.explicitClears !== undefined && !validateExplicitClearsMap(dest.explicitClears)) return false;
  if (dest.legacyV1Only) {
    if (dest.revisionId !== null || dest.sourceNamedWorkspaceId !== null || dest.sourceNamedRevisionId !== null
      || (dest.loadedOriginActivationGeneration !== undefined && dest.loadedOriginActivationGeneration !== null)) {
      return false;
    }
    if (dest.hasLocalDraftsHint !== false) return false;
    if (Object.keys(dest.records).length > 0 || Object.keys(dest.explicitClears || {}).length > 0) {
      return false;
    }
  }
  return validateOpenMembersAndLayout(dest.openMembers, dest.groups, dest.activeTabId, {
    allowLegacyPathOnlyFlag: true,
  });
}

function validatePendingNamedSave(pending) {
  if (!isPlainObject(pending)) return false;
  if (pending.operation !== "upsert_v1" && pending.operation !== "remove_v1") return false;
  if (normalizeWorkspaceId(pending.workspaceId) !== pending.workspaceId) return false;
  if (!isNonEmptyBoundedString(pending.revisionId, 128)) return false;
  if (!isNonEmptyBoundedString(pending.name, MAX_WORKSPACE_NAME_LENGTH)) return false;
  if (!isValidIsoTimestamp(pending.savedAt)) return false;
  if (pending.startedAt !== undefined && !isValidIsoTimestamp(pending.startedAt)) return false;
  if (typeof pending.v1Compatible !== "boolean") return false;
  if (pending.operation === "upsert_v1") {
    if (!pending.v1Compatible || !isNonEmptyBoundedString(pending.v1Digest, 128)) return false;
  } else if (pending.v1Compatible || pending.v1Digest !== null) {
    return false;
  }
  if (!validateNamedWorkspaceEntry(pending.workspaceId, pending.stagedRecord)) return false;
  if (pending.stagedRecord.revisionId !== pending.revisionId || pending.stagedRecord.name !== pending.name) return false;
  if (pending.previousRecord !== null && !validateNamedWorkspaceEntry(pending.workspaceId, pending.previousRecord)) {
    return false;
  }
  if (pending.capturedStoreRevision !== undefined && (!Number.isSafeInteger(pending.capturedStoreRevision) || pending.capturedStoreRevision < 0)) {
    return false;
  }
  if (pending.capturedActivationGeneration !== undefined && (!Number.isSafeInteger(pending.capturedActivationGeneration) || pending.capturedActivationGeneration < 1)) {
    return false;
  }
  if (pending.preserveRecoveredInterruptedOutgoing !== undefined && typeof pending.preserveRecoveredInterruptedOutgoing !== "boolean") {
    return false;
  }
  return true;
}

function validatePendingSwitch(pending) {
  if (!isPlainObject(pending)) return false;
  if (!isNonEmptyBoundedString(pending.switchId, 128)) return false;
  if (!isValidIsoTimestamp(pending.startedAt)) return false;
  if (normalizeWorkspaceId(pending.fromWorkspaceId) !== pending.fromWorkspaceId) return false;
  if (!Number.isSafeInteger(pending.fromActivationGeneration) || pending.fromActivationGeneration < 1) return false;
  if (!["named", "automatic_draft", "new_workspace"].includes(pending.toTargetKind)) return false;
  if (pending.toTargetId !== null && normalizeWorkspaceId(pending.toTargetId) !== pending.toTargetId) return false;
  if (pending.toRevisionId !== null && !isNonEmptyBoundedString(pending.toRevisionId, 128)) return false;
  if (pending.phase !== "staged") return false;
  if (!validateStagedDestination(pending.stagedDestination)) return false;
  if (pending.outgoingSnapshot !== undefined && pending.outgoingSnapshot !== null && !validateSnapshotShape(pending.outgoingSnapshot)) return false;
  if (pending.forceDiscardOutgoing !== undefined && typeof pending.forceDiscardOutgoing !== "boolean") return false;
  if (pending.outgoingName !== undefined && pending.outgoingName !== null && !isNonEmptyBoundedString(pending.outgoingName, MAX_WORKSPACE_NAME_LENGTH)) return false;
  if (pending.lastPromotionId !== undefined && pending.lastPromotionId !== null && !isNonEmptyBoundedString(pending.lastPromotionId, 128)) return false;
  if (pending.stagedAutomaticDraft !== null && !validateAutomaticDraftShape(pending.stagedAutomaticDraft)) return false;
  if (pending.previousAutomaticDraft !== null && !validateAutomaticDraftShape(pending.previousAutomaticDraft)) return false;
  return true;
}

function validateLastCommittedSwitch(entry) {
  if (!isPlainObject(entry)) return false;
  assertNoDraftData(entry, "stored lastCommittedSwitch");
  if (!isNonEmptyBoundedString(entry.switchId, 128)) return false;
  if (normalizeWorkspaceId(entry.fromWorkspaceId) !== entry.fromWorkspaceId) return false;
  if (!Number.isSafeInteger(entry.fromActivationGeneration) || entry.fromActivationGeneration < 1) return false;
  if (normalizeWorkspaceId(entry.workspaceId) !== entry.workspaceId) return false;
  if (!Number.isSafeInteger(entry.activationGeneration) || entry.activationGeneration < 1) return false;
  if (!Number.isSafeInteger(entry.revision) || entry.revision < 0) return false;
  if (!isValidIsoTimestamp(entry.committedAt)) return false;
  if (typeof entry.savedAutomaticDraft !== "boolean") return false;
  if (entry.automaticDraftRevisionId !== null && !isNonEmptyBoundedString(entry.automaticDraftRevisionId, 128)) return false;
  return true;
}

function validatePersistedState(raw, expectedCatalogId) {
  if (!isPlainObject(raw)) {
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
  if (normalizeWorkspaceId(raw.initialWorkspaceId) !== raw.initialWorkspaceId
    || normalizeWorkspaceId(raw.activeWorkspaceId) !== raw.activeWorkspaceId) {
    return { ok: false, code: "CORRUPT_STORE", message: "Invalid workspace identity" };
  }
  const wc = raw.activeWorkingCopy;
  if (!isPlainObject(wc) || wc.workspaceId !== raw.activeWorkspaceId) {
    return { ok: false, code: "CORRUPT_STORE", message: "Invalid activeWorkingCopy" };
  }
  try {
    assertNoDraftData(raw, "stored sidebar state");
    if (typeof wc.dirty !== "boolean" || typeof wc.hasLocalDraftsHint !== "boolean") {
      return { ok: false, code: "CORRUPT_STORE", message: "Invalid activeWorkingCopy flags" };
    }
    if (wc.createdAt !== undefined && !isValidIsoTimestamp(wc.createdAt)) {
      return { ok: false, code: "CORRUPT_STORE", message: "Invalid activeWorkingCopy createdAt" };
    }
    if (wc.updatedAt !== undefined && !isValidIsoTimestamp(wc.updatedAt)) {
      return { ok: false, code: "CORRUPT_STORE", message: "Invalid activeWorkingCopy updatedAt" };
    }
    if (wc.sourceNamedWorkspaceId !== undefined && wc.sourceNamedWorkspaceId !== null
      && normalizeWorkspaceId(wc.sourceNamedWorkspaceId) !== wc.sourceNamedWorkspaceId) {
      return { ok: false, code: "CORRUPT_STORE", message: "Invalid activeWorkingCopy sourceNamedWorkspaceId" };
    }
    if (wc.sourceNamedRevisionId !== undefined && wc.sourceNamedRevisionId !== null
      && !isNonEmptyBoundedString(wc.sourceNamedRevisionId, 128)) {
      return { ok: false, code: "CORRUPT_STORE", message: "Invalid activeWorkingCopy sourceNamedRevisionId" };
    }
    if (wc.loadedRevisionId !== undefined && wc.loadedRevisionId !== null
      && !isNonEmptyBoundedString(wc.loadedRevisionId, 128)) {
      return { ok: false, code: "CORRUPT_STORE", message: "Invalid activeWorkingCopy loadedRevisionId" };
    }
    if (wc.loadedOriginActivationGeneration !== undefined && wc.loadedOriginActivationGeneration !== null
      && (!Number.isSafeInteger(wc.loadedOriginActivationGeneration) || wc.loadedOriginActivationGeneration < 1)) {
      return { ok: false, code: "CORRUPT_STORE", message: "Invalid activeWorkingCopy loadedOriginActivationGeneration" };
    }
    if (wc.baselineMemberIdMap !== undefined) {
      if (!isPlainObject(wc.baselineMemberIdMap)) {
        return { ok: false, code: "CORRUPT_STORE", message: "Invalid activeWorkingCopy baselineMemberIdMap" };
      }
      for (const [liveId, baseId] of Object.entries(wc.baselineMemberIdMap)) {
        if (!isNonEmptyBoundedString(liveId, 128) || !/^[A-Za-z0-9._:-]+$/.test(liveId)
          || !isNonEmptyBoundedString(baseId, 128) || !/^[A-Za-z0-9._:-]+$/.test(baseId)) {
          return { ok: false, code: "CORRUPT_STORE", message: "Invalid activeWorkingCopy baselineMemberIdMap entry" };
        }
      }
    }
    if (wc.recoveredInterruptedOutgoing !== undefined && typeof wc.recoveredInterruptedOutgoing !== "boolean") {
      return { ok: false, code: "CORRUPT_STORE", message: "Invalid activeWorkingCopy recoveredInterruptedOutgoing" };
    }
    if (!validateRecordsMap(wc.records)) {
      return { ok: false, code: "CORRUPT_STORE", message: "Invalid activeWorkingCopy records" };
    }
    if (wc.explicitClears !== undefined && !validateExplicitClearsMap(wc.explicitClears)) {
      return { ok: false, code: "CORRUPT_STORE", message: "Invalid activeWorkingCopy explicitClears" };
    }
    if (!validateOpenMembersAndLayout(wc.openMembers, wc.groups, wc.activeTabId, {
      allowLegacyPathOnlyFlag: true,
    })) {
      return { ok: false, code: "CORRUPT_STORE", message: "Invalid activeWorkingCopy layout" };
    }
    if (!isPlainObject(raw.namedWorkspaces)) {
      return { ok: false, code: "CORRUPT_STORE", message: "Invalid namedWorkspaces map" };
    }
    for (const [id, named] of Object.entries(raw.namedWorkspaces)) {
      if (!validateNamedWorkspaceEntry(id, named)) {
        return { ok: false, code: "CORRUPT_STORE", message: "Invalid named workspace entry" };
      }
    }
    if (raw.automaticDraft !== null) {
      if (!validateAutomaticDraftShape(raw.automaticDraft)) {
        return { ok: false, code: "CORRUPT_STORE", message: "Invalid automaticDraft snapshot" };
      }
    }
    if (raw.pendingNamedSave !== null && raw.pendingNamedSave !== undefined) {
      if (!validatePendingNamedSave(raw.pendingNamedSave)) {
        return { ok: false, code: "CORRUPT_STORE", message: "Invalid pendingNamedSave" };
      }
    }
    if (raw.pendingSwitch !== null && raw.pendingSwitch !== undefined) {
      if (!validatePendingSwitch(raw.pendingSwitch)) {
        return { ok: false, code: "CORRUPT_STORE", message: "Invalid pendingSwitch" };
      }
    }
    if (raw.lastCommittedSwitch !== null && raw.lastCommittedSwitch !== undefined) {
      if (!validateLastCommittedSwitch(raw.lastCommittedSwitch)) {
        return { ok: false, code: "CORRUPT_STORE", message: "Invalid lastCommittedSwitch" };
      }
    }
    if (countDistinctRecords(raw) > MAX_STORE_RECORDS) {
      return { ok: false, code: "STORAGE_LIMIT_EXCEEDED", message: "Stored record count exceeds limit" };
    }
  } catch (error) {
    return {
      ok: false,
      code: "CORRUPT_STORE",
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
    originActivationGeneration: Number.isSafeInteger(draft.originActivationGeneration) && draft.originActivationGeneration >= 1
      ? draft.originActivationGeneration
      : null,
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
  let pendingSwitchRecovery = null;
  let acceptingWrites = true;
  let shutdownDeadline = null;
  const admittedOperations = new Set();
  let lastRecoveryReport = null;

  // Boot-scoped runtime tracking for promotion reconciliation, clone detachment,
  // Undo single-use validation, and retryable confirmed-deletion retirement.
  const promotedTransients = new Map();
  const supersededTransients = new Map();
  const undoTickets = new Map();
  const pendingRetirements = new Map();

  function effectiveLockTimeoutMs(timeoutOverride) {
    if (timeoutOverride !== undefined) return timeoutOverride;
    if (shutdownDeadline !== null) {
      return Math.min(lockTimeoutMs, Math.max(1, shutdownDeadline - now()));
    }
    return lockTimeoutMs;
  }

  function lockOptions(timeoutOverride) {
    return {
      timeoutMs: effectiveLockTimeoutMs(timeoutOverride),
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

  function isPermanentDegradedCode(code) {
    return code === "CORRUPT_STORE"
      || code === "UNSUPPORTED_VERSION"
      || code === "FOREIGN_CATALOG"
      || code === "STORAGE_LIMIT_EXCEEDED";
  }

  function enterDegraded(code, message, { switchRecovery = undefined } = {}) {
    degraded = true;
    degradedErrorCode = code;
    degradedErrorMessage = message;
    if (isPermanentDegradedCode(code)) {
      pendingSwitchRecovery = null;
    } else if (switchRecovery !== undefined) {
      pendingSwitchRecovery = switchRecovery;
    }
  }

  function clearDegraded() {
    degraded = false;
    degradedErrorCode = null;
    degradedErrorMessage = null;
    pendingSwitchRecovery = null;
  }

  function retireAllUndoTickets() {
    for (const ticket of undoTickets.values()) {
      ticket.retired = true;
    }
  }

  function assertNotDegraded() {
    if (degraded) {
      throw storeError(503, "STORE_READ_ONLY", `Sidebar store is in read-only degraded mode (${degradedErrorCode})`, {
        degradedErrorCode,
      });
    }
  }

  function assertWritable({ allowDuringShutdown = false } = {}) {
    assertNotDegraded();
    if (!allowDuringShutdown && !acceptingWrites) {
      throw storeError(503, "STORE_SHUTTING_DOWN", "Sidebar store is shutting down and no longer accepts writes");
    }
  }

  /**
   * Synchronously checks write admission and registers the entire operation
   * (including multi-stage writes) in `admittedOperations` before any `await`,
   * so `beginShutdown` forbids new work while draining everything already admitted.
   */
  function runAdmittedOperation(operation, { allowDuringShutdown = false } = {}) {
    assertWritable({ allowDuringShutdown });
    const promise = (async () => operation())();
    admittedOperations.add(promise);
    promise.finally(() => {
      admittedOperations.delete(promise);
    }).catch(() => {});
    return promise;
  }

  function reconcileExplicitClearAfterMutation(wc, key, record) {
    if (!wc.explicitClears || !Object.hasOwn(wc.explicitClears, key)) return;
    if (!record) {
      delete wc.explicitClears[key];
      return;
    }
    const clear = wc.explicitClears[key];
    if (record.place === "top") clear.placeCleared = false;
    if (Number.isSafeInteger(record.pinOrder) && record.pinOrder > 0) clear.pinCleared = false;
    if (!clear.placeCleared && !clear.pinCleared) {
      delete wc.explicitClears[key];
    }
  }

  function reconcileRecoveredOutgoingFlagAfterNamedSave(wc, preserveRecoveredInterruptedOutgoing) {
    // Keep recoveredInterruptedOutgoing active across named saves and overwrites
    // while unmaterialized recovered members remain in the active working copy,
    // clearing it once all eligible members materialize or are removed.
    const hasOpenMembers = Array.isArray(wc.openMembers) && wc.openMembers.length > 0;
    if (wc.recoveredInterruptedOutgoing === true && preserveRecoveredInterruptedOutgoing !== false && hasOpenMembers) {
      wc.recoveredInterruptedOutgoing = true;
    } else {
      delete wc.recoveredInterruptedOutgoing;
    }
  }

  function applyFinalizedNamedSave(workingState, {
    workspaceId,
    revisionId,
    stagedRecord,
    savedAt,
    capturedStoreRevision,
    capturedActivationGeneration,
    preserveRecoveredInterruptedOutgoing,
  }) {
    workingState.namedWorkspaces[workspaceId] = stagedRecord;
    const wc = workingState.activeWorkingCopy;
    const originMatches = wc.workspaceId === stagedRecord.snapshot?.originWorkspaceId;
    const activationMatches = capturedActivationGeneration === undefined
      || workingState.activationGeneration === capturedActivationGeneration;
    if (originMatches && activationMatches) {
      const capturedSnapshot = captureWorkspaceSnapshot({
        workingCopy: wc,
        openMembers: stagedRecord.snapshot.openMembers,
        groups: stagedRecord.snapshot.groups,
        activeTabId: stagedRecord.snapshot.activeTabId,
        hasLocalDraftsHint: stagedRecord.snapshot.hasLocalDraftsHint,
      });
      const hasNewerEdits = (capturedStoreRevision !== undefined && workingState.revision !== capturedStoreRevision)
        || !snapshotsEqualForNamedBaseline(capturedSnapshot, stagedRecord.snapshot);
      wc.sourceNamedWorkspaceId = workspaceId;
      wc.sourceNamedRevisionId = revisionId;
      wc.loadedRevisionId = revisionId;
      wc.loadedOriginActivationGeneration = null;
      wc.baselineMemberIdMap = {};
      if (hasNewerEdits) {
        wc.dirty = true;
      } else {
        wc.dirty = false;
        wc.hasLocalDraftsHint = stagedRecord.snapshot.hasLocalDraftsHint === true;
        wc.openMembers = structuredClone(stagedRecord.snapshot.openMembers || []);
        wc.groups = structuredClone(stagedRecord.snapshot.groups || []);
        wc.activeTabId = stagedRecord.snapshot.activeTabId ?? null;
        wc.updatedAt = savedAt || stagedRecord.savedAt;
      }
      reconcileRecoveredOutgoingFlagAfterNamedSave(wc, preserveRecoveredInterruptedOutgoing);
    }
    workingState.pendingNamedSave = null;
    workingState.revision += 1;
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

  function runSerializedWrite(operation, {
    allowDuringShutdown = false,
    admitted = false,
    timeoutMs,
    onPersistError = null,
    onReadError = null,
  } = {}) {
    if (!admitted) {
      assertWritable({ allowDuringShutdown });
    } else {
      assertNotDegraded();
    }
    const tracked = enqueueFileMutation(storageFile, async () => {
      assertNotDegraded();
      let lockCleanupError = null;
      const result = await withPrivateFileLock(storageFile, async () => {
        assertNotDegraded();
        const disk = await readDiskState();
        if (!disk.ok) {
          if (typeof onReadError === "function") {
            return await onReadError(disk);
          }
          enterDegraded(disk.code, disk.message);
          throw storeError(503, "STORE_READ_ONLY", `Sidebar store cannot be written (${disk.code}): ${disk.message}`, {
            degradedErrorCode: disk.code,
          });
        }
        const workingState = disk.missing ? structuredClone(state) : structuredClone(disk.state);
        if (!workingState.activeWorkingCopy.explicitClears) {
          workingState.activeWorkingCopy.explicitClears = {};
        }
        const outcome = await operation(workingState, { existedOnDisk: !disk.missing });
        if (outcome?.commit === false) {
          if (!disk.missing) state = disk.state;
          loaded = true;
          outcome?.onCommitted?.();
          return outcome.result;
        }
        const nextState = outcome?.nextState || workingState;
        try {
          const { cleanupError: writeCleanupError } = await persistCandidateState(nextState);
          outcome?.onCommitted?.();
          if (writeCleanupError && outcome?.result && typeof outcome.result === "object") {
            outcome.result.cleanupError = writeCleanupError;
          }
          return outcome?.result;
        } catch (persistError) {
          if (typeof onPersistError === "function") {
            return await onPersistError(persistError, {
              workingState,
              nextState,
              outcome,
              existedOnDisk: !disk.missing,
            });
          }
          throw persistError;
        }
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

    if (!admitted) {
      admittedOperations.add(tracked);
      tracked.finally(() => {
        admittedOperations.delete(tracked);
      }).catch(() => {});
    }
    return tracked;
  }

  /**
   * Single shared rollback rule for clearing a staged `pendingSwitch` across
   * restart recovery (`open()`), in-process commit-failure reconciliation,
   * explicit switch aborts, and deferred recovery.
   */
  function applyPendingSwitchRollback(candidate, {
    recoverOutgoing = true,
    preserveStagedAutomaticDraft = true,
    bumpActivationGeneration = true,
    bumpRevisionOnClear = true,
  } = {}) {
    const pending = candidate?.pendingSwitch;
    if (!pending) return null;

    const recoveredOutgoing = pending.outgoingSnapshot || pending.stagedAutomaticDraft?.snapshot || null;
    let recoveredOutgoingSnapshot = false;
    let savedRecoveredAutomaticDraft = false;

    // Recover captured outgoing membership/layout onto the source working copy
    // before clearing pendingSwitch so stopped tabs (including newly opened
    // unsaved members) are never dropped, while never committing a phantom
    // destination or modifying named saves.
    if (recoverOutgoing && recoveredOutgoing && candidate.activeWorkingCopy.workspaceId === pending.fromWorkspaceId) {
      const wc = candidate.activeWorkingCopy;
      wc.openMembers = structuredClone(recoveredOutgoing.openMembers || []);
      wc.groups = structuredClone(recoveredOutgoing.groups || []);
      wc.activeTabId = recoveredOutgoing.activeTabId ?? null;
      wc.hasLocalDraftsHint = recoveredOutgoing.hasLocalDraftsHint === true;
      wc.baselineMemberIdMap = {};
      if (!wc.explicitClears) wc.explicitClears = {};
      for (const [key, rec] of Object.entries(recoveredOutgoing.records || {})) {
        if (!rec) continue;
        const existing = wc.records[key];
        if (!existing || (Number.isSafeInteger(rec.revision) && rec.revision > (existing.revision ?? 0))) {
          wc.records[key] = structuredClone(rec);
        }
        reconcileExplicitClearAfterMutation(wc, key, wc.records[key]);
      }
      for (const [key, clearEntry] of Object.entries(recoveredOutgoing.explicitClears || {})) {
        if (!clearEntry) continue;
        if (!wc.explicitClears[key] && !wc.records[key]) {
          wc.explicitClears[key] = structuredClone(clearEntry);
        }
      }
      if (pending.stagedAutomaticDraft) {
        wc.dirty = true;
      }
      wc.recoveredInterruptedOutgoing = true;
      wc.updatedAt = nowIso(now);
      recoveredOutgoingSnapshot = true;
    }

    // Preserve the staged outgoing draft into the single automatic draft slot
    // only for non-draft targets; when the user selected the existing automatic
    // draft, retain that selected slot intact while activeWorkingCopy holds the
    // recovered outgoing snapshot.
    if (
      preserveStagedAutomaticDraft
      && pending.toTargetKind !== "automatic_draft"
      && pending.stagedAutomaticDraft
      && !pending.forceDiscardOutgoing
    ) {
      const trial = structuredClone(candidate);
      trial.automaticDraft = structuredClone(pending.stagedAutomaticDraft);
      trial.pendingSwitch = null;
      if (countDistinctRecords(trial) <= maxStoreRecords) {
        candidate.automaticDraft = structuredClone(pending.stagedAutomaticDraft);
        savedRecoveredAutomaticDraft = true;
      }
    }

    candidate.pendingSwitch = null;
    if (bumpActivationGeneration) {
      candidate.activationGeneration += 1;
    }
    if (bumpRevisionOnClear || savedRecoveredAutomaticDraft || recoveredOutgoingSnapshot) {
      candidate.revision += 1;
    }

    return {
      switchId: pending.switchId,
      resolution: "rolled_back_to_source",
      fromWorkspaceId: pending.fromWorkspaceId,
      toTargetKind: pending.toTargetKind,
      toTargetId: pending.toTargetId ?? null,
      recoveredOutgoingSnapshot,
      savedRecoveredAutomaticDraft,
      preservedAutomaticDraft: Boolean(candidate.automaticDraft),
    };
  }

  function buildCommitSwitchResult(committedState, {
    switchId,
    destination = null,
    reconciledAfterError = false,
  } = {}) {
    const wc = committedState.activeWorkingCopy;
    const effectiveDestination = destination ? structuredClone(destination) : {
      targetKind: wc.loadedOriginActivationGeneration !== null
        ? "automatic_draft"
        : (wc.sourceNamedWorkspaceId ? "named" : "new_workspace"),
      workspaceId: committedState.activeWorkspaceId,
      name: "",
      savedAt: wc.createdAt || wc.updatedAt || nowIso(now),
      revisionId: wc.loadedRevisionId ?? null,
      sourceNamedWorkspaceId: wc.sourceNamedWorkspaceId ?? null,
      sourceNamedRevisionId: wc.sourceNamedRevisionId ?? null,
      loadedOriginActivationGeneration: wc.loadedOriginActivationGeneration ?? null,
      legacyV1Only: false,
      hasLocalDraftsHint: wc.hasLocalDraftsHint === true,
      records: structuredClone(wc.records || {}),
      explicitClears: structuredClone(wc.explicitClears || {}),
      openMembers: structuredClone(wc.openMembers || []),
      groups: structuredClone(wc.groups || []),
      activeTabId: wc.activeTabId ?? null,
    };
    return {
      ok: true,
      committed: true,
      ...(reconciledAfterError ? { reconciledAfterError: true } : {}),
      switchId,
      workspaceId: committedState.activeWorkspaceId,
      activationGeneration: committedState.activationGeneration,
      loadedRevisionId: wc.loadedRevisionId ?? null,
      loadedOriginActivationGeneration: wc.loadedOriginActivationGeneration ?? null,
      revision: committedState.revision,
      destination: effectiveDestination,
      automaticDraft: automaticDraftSummary(committedState.automaticDraft),
      savedAutomaticDraft: Boolean(committedState.lastCommittedSwitch?.switchId === switchId
        ? committedState.lastCommittedSwitch.savedAutomaticDraft
        : false),
    };
  }

  /**
   * Reconciles durable switch state on disk while holding the store lock.
   *
   * Decides whether a transaction committed, remains staged (requiring unified
   * rollback), was already resolved/superseded, or cannot be verified (entering
   * recoverable degraded mode without clobbering files).
   */
  async function reconcileSwitchOnDiskLocked(disk, context = {}, {
    allowRollback = true,
    rollbackOptions = null,
  } = {}) {
    const phase = context.phase || "commit";
    const switchId = context.switchId || null;

    if (!disk.ok) {
      if (isPermanentDegradedCode(disk.code)) {
        enterDegraded(disk.code, disk.message);
        return { outcome: "degraded", code: disk.code, message: disk.message, recoverable: false };
      }
      enterDegraded("SWITCH_RECOVERY_REQUIRED", disk.message, { switchRecovery: context });
      return { outcome: "degraded", code: "SWITCH_RECOVERY_REQUIRED", message: disk.message, recoverable: true };
    }

    if (disk.missing) {
      if (phase === "stage") {
        clearDegraded();
        return { outcome: "not_staged", state };
      }
      const message = "Sidebar store file is unavailable during switch reconciliation";
      enterDegraded("SWITCH_RECOVERY_REQUIRED", message, { switchRecovery: context });
      return { outcome: "degraded", code: "SWITCH_RECOVERY_REQUIRED", message, recoverable: true };
    }

    const diskState = disk.state;

    if (phase === "stage") {
      if (switchId && diskState.pendingSwitch?.switchId === switchId) {
        if (!allowRollback) {
          state = structuredClone(diskState);
          loaded = true;
          clearDegraded();
          return { outcome: "staged", state: diskState };
        }
        // Deferred recovery of an uncertain staging write (no tabs were stopped):
        // fall through to the unified pendingSwitch rollback path below.
      } else {
        state = structuredClone(diskState);
        loaded = true;
        clearDegraded();
        if (!diskState.pendingSwitch) {
          return { outcome: "not_staged", state: diskState };
        }
        return { outcome: "other_switch_in_progress", state: diskState };
      }
    }

    if (phase === "promote") {
      if (!allowRollback) {
        state = structuredClone(diskState);
        loaded = true;
        clearDegraded();
        if (
          switchId
          && diskState.pendingSwitch?.switchId === switchId
          && context.promotionId
          && diskState.pendingSwitch?.lastPromotionId === context.promotionId
        ) {
          return { outcome: "promoted", state: diskState };
        }
        if (switchId && diskState.pendingSwitch?.switchId === switchId) {
          return { outcome: "not_promoted", state: diskState };
        }
        return { outcome: "superseded", state: diskState };
      }
      // Deferred recovery after an interrupted promotion: fall through to the
      // unified pendingSwitch rollback/reconciliation path so pendingSwitch is
      // cleared (preserving any exit-flushed promotion already on disk) before
      // reporting ready.
    }

    // Check durable commit identity first: switchId + activation + revision.
    const lastCommitted = diskState.lastCommittedSwitch || null;
    if (phase !== "abort" && switchId && !diskState.pendingSwitch && lastCommitted?.switchId === switchId) {
      state = structuredClone(diskState);
      loaded = true;
      clearDegraded();
      retireAllUndoTickets();
      const expected = context.expectedCommit || null;
      const matchesActiveActivation = (!expected?.workspaceId || diskState.activeWorkspaceId === expected.workspaceId)
        && (!expected?.activationGeneration || diskState.activationGeneration === expected.activationGeneration)
        && (!Number.isSafeInteger(expected?.revision) || diskState.revision >= expected.revision);
      const report = {
        switchId,
        resolution: matchesActiveActivation ? "reconciled_committed" : "reconciled_committed_superseded",
        workspaceId: diskState.activeWorkspaceId,
        activationGeneration: diskState.activationGeneration,
        revision: diskState.revision,
        preservedAutomaticDraft: Boolean(diskState.automaticDraft),
      };
      lastRecoveryReport = {
        recoveredNamedSave: null,
        recoveredSwitch: report,
        degradedReason: null,
      };
      return {
        outcome: matchesActiveActivation ? "committed" : "committed_superseded",
        state: diskState,
        report,
      };
    }

    if (diskState.pendingSwitch) {
      if (switchId && diskState.pendingSwitch.switchId !== switchId) {
        state = structuredClone(diskState);
        loaded = true;
        clearDegraded();
        return { outcome: "other_switch_in_progress", state: diskState };
      }
      if (!allowRollback) {
        state = structuredClone(diskState);
        loaded = true;
        return { outcome: "pending", state: diskState };
      }

      const effectiveRollbackOptions = rollbackOptions || {
        recoverOutgoing: true,
        preserveStagedAutomaticDraft: true,
        bumpActivationGeneration: true,
        bumpRevisionOnClear: true,
      };
      const rolledBack = structuredClone(diskState);
      const report = applyPendingSwitchRollback(rolledBack, effectiveRollbackOptions);
      try {
        await persistCandidateState(rolledBack);
        if (effectiveRollbackOptions.bumpActivationGeneration) {
          retireAllUndoTickets();
        }
        lastRecoveryReport = {
          recoveredNamedSave: null,
          recoveredSwitch: report,
          degradedReason: null,
        };
        return { outcome: "rolled_back", state: rolledBack, report };
      } catch (rollbackError) {
        // Re-read once in case the rollback rename landed before throwing.
        const recheck = await readDiskState();
        if (
          recheck.ok
          && !recheck.missing
          && !recheck.state.pendingSwitch
          && recheck.state.activationGeneration === rolledBack.activationGeneration
          && recheck.state.revision >= rolledBack.revision
        ) {
          state = structuredClone(recheck.state);
          loaded = true;
          clearDegraded();
          if (effectiveRollbackOptions.bumpActivationGeneration) {
            retireAllUndoTickets();
          }
          lastRecoveryReport = {
            recoveredNamedSave: null,
            recoveredSwitch: report,
            degradedReason: null,
          };
          return { outcome: "rolled_back", state: recheck.state, report };
        }
        if (!recheck.ok && isPermanentDegradedCode(recheck.code)) {
          enterDegraded(recheck.code, recheck.message);
          return { outcome: "degraded", code: recheck.code, message: recheck.message, recoverable: false, cause: rollbackError };
        }
        const message = rollbackError instanceof Error ? rollbackError.message : String(rollbackError);
        enterDegraded("SWITCH_RECOVERY_REQUIRED", message, { switchRecovery: context });
        return { outcome: "degraded", code: "SWITCH_RECOVERY_REQUIRED", message, recoverable: true, cause: rollbackError };
      }
    }

    // No pendingSwitch on disk and not committed under this switchId.
    state = structuredClone(diskState);
    loaded = true;
    clearDegraded();
    if (phase === "abort") {
      return { outcome: "aborted", state: diskState };
    }
    if (
      Number.isSafeInteger(context.fromActivationGeneration)
      && diskState.activationGeneration > context.fromActivationGeneration
    ) {
      retireAllUndoTickets();
      return { outcome: "superseded", state: diskState };
    }
    return { outcome: "already_cleared", state: diskState };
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
            applyFinalizedNamedSave(candidate, {
              workspaceId: pending.workspaceId,
              revisionId: pending.revisionId,
              stagedRecord: pending.stagedRecord,
              savedAt: pending.savedAt,
              capturedStoreRevision: pending.capturedStoreRevision,
              capturedActivationGeneration: pending.capturedActivationGeneration,
              preserveRecoveredInterruptedOutgoing: pending.preserveRecoveredInterruptedOutgoing,
            });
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
          applyFinalizedNamedSave(candidate, {
            workspaceId: pending.workspaceId,
            revisionId: pending.revisionId,
            stagedRecord: pending.stagedRecord,
            savedAt: pending.savedAt,
            capturedStoreRevision: pending.capturedStoreRevision,
            capturedActivationGeneration: pending.capturedActivationGeneration,
            preserveRecoveredInterruptedOutgoing: pending.preserveRecoveredInterruptedOutgoing,
          });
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
            applyFinalizedNamedSave(candidate, {
              workspaceId: pending.workspaceId,
              revisionId: pending.revisionId,
              stagedRecord: pending.stagedRecord,
              savedAt: pending.savedAt,
              capturedStoreRevision: pending.capturedStoreRevision,
              capturedActivationGeneration: pending.capturedActivationGeneration,
              preserveRecoveredInterruptedOutgoing: pending.preserveRecoveredInterruptedOutgoing,
            });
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
      }
    }

    if (candidate.pendingSwitch) {
      report.recoveredSwitch = applyPendingSwitchRollback(candidate, {
        recoverOutgoing: true,
        preserveStagedAutomaticDraft: true,
        bumpActivationGeneration: true,
        bumpRevisionOnClear: true,
      });
      mutated = true;
    }

    if (mutated) {
      await persistCandidateState(candidate);
    }
    return { ok: true, mutated, report, timeoutMs };
  }

  function canRecoverWhileDegraded(contextOverride = null) {
    if (!degraded) return true;
    if (isPermanentDegradedCode(degradedErrorCode)) return false;
    if (pendingSwitchRecovery) return true;
    if (
      degradedErrorCode === "READ_FAILED"
      && loaded
      && state.pendingSwitch
      && (!contextOverride?.switchId || contextOverride.switchId === state.pendingSwitch.switchId)
    ) {
      return true;
    }
    return false;
  }

  /**
   * Reconciles and recovers any uncertain or interrupted workspace switch under
   * the store lock using the same rollback rules as restart recovery.
   *
   * Never clears permanent corruption/version-mismatch degraded states and never
   * clobbers files when I/O remains unavailable.
   */
  async function recoverPendingSwitch(contextOverride = null, { timeoutMs } = {}) {
    if (!canRecoverWhileDegraded(contextOverride)) {
      return {
        ok: false,
        status: "degraded",
        recovered: false,
        code: degradedErrorCode || "STORE_READ_ONLY",
        message: degradedErrorMessage || "Sidebar store is degraded",
        recoverable: false,
      };
    }

    const effectiveContext = contextOverride && typeof contextOverride === "object"
      ? {
          ...(pendingSwitchRecovery || {}),
          ...contextOverride,
          ...(pendingSwitchRecovery?.expectedCommit || contextOverride?.expectedCommit
            ? {
                expectedCommit: {
                  ...(contextOverride.expectedCommit || {}),
                  ...(pendingSwitchRecovery?.expectedCommit || {}),
                },
              }
            : {}),
        }
      : (pendingSwitchRecovery || (state.pendingSwitch
          ? {
              switchId: state.pendingSwitch.switchId,
              phase: "commit",
              fromWorkspaceId: state.pendingSwitch.fromWorkspaceId,
              fromActivationGeneration: state.pendingSwitch.fromActivationGeneration,
            }
          : null));

    if (!effectiveContext) {
      return {
        ok: true,
        status: "ready",
        recovered: false,
        resolution: "clean",
        workspaceId: state.activeWorkspaceId,
        activationGeneration: state.activationGeneration,
        revision: state.revision,
      };
    }

    const rollbackOptions = effectiveContext.phase === "stage"
      ? {
          recoverOutgoing: false,
          preserveStagedAutomaticDraft: false,
          bumpActivationGeneration: false,
          bumpRevisionOnClear: false,
        }
      : effectiveContext.phase === "abort"
        ? {
            recoverOutgoing: effectiveContext.recoverOutgoing === true,
            preserveStagedAutomaticDraft: effectiveContext.preserveStagedAutomaticDraft === true,
            bumpActivationGeneration: effectiveContext.bumpActivationGeneration === true,
            bumpRevisionOnClear: false,
          }
        : {
            recoverOutgoing: true,
            preserveStagedAutomaticDraft: true,
            bumpActivationGeneration: true,
            bumpRevisionOnClear: true,
          };

    try {
      return await enqueueFileMutation(storageFile, () => withPrivateFileLock(storageFile, async () => {
        if (!canRecoverWhileDegraded(contextOverride)) {
          return {
            ok: false,
            status: "degraded",
            recovered: false,
            code: degradedErrorCode || "STORE_READ_ONLY",
            message: degradedErrorMessage || "Sidebar store is degraded",
            recoverable: false,
          };
        }
        const disk = await readDiskState();
        const rec = await reconcileSwitchOnDiskLocked(disk, effectiveContext, {
          allowRollback: true,
          rollbackOptions,
        });
        if (rec.outcome === "degraded") {
          return {
            ok: false,
            status: "degraded",
            recovered: false,
            code: rec.code,
            message: rec.message,
            recoverable: rec.recoverable,
          };
        }
        if (rec.outcome === "committed") {
          return {
            ok: true,
            status: "ready",
            recovered: true,
            resolution: "committed",
            report: rec.report,
            commitResult: buildCommitSwitchResult(rec.state, {
              switchId: effectiveContext.switchId,
              destination: effectiveContext.destination || null,
              reconciledAfterError: true,
            }),
            workspaceId: rec.state.activeWorkspaceId,
            activationGeneration: rec.state.activationGeneration,
            revision: rec.state.revision,
          };
        }
        if (rec.outcome === "committed_superseded" || rec.outcome === "superseded") {
          return {
            ok: true,
            status: "ready",
            recovered: true,
            resolution: rec.outcome,
            report: rec.report || null,
            workspaceId: rec.state.activeWorkspaceId,
            activationGeneration: rec.state.activationGeneration,
            revision: rec.state.revision,
          };
        }
        if (rec.outcome === "rolled_back") {
          return {
            ok: true,
            status: "ready",
            recovered: true,
            resolution: "rolled_back_to_source",
            report: rec.report,
            savedAutomaticDraft: Boolean(rec.report?.savedRecoveredAutomaticDraft),
            workspaceId: rec.state.activeWorkspaceId,
            activationGeneration: rec.state.activationGeneration,
            revision: rec.state.revision,
          };
        }
        return {
          ok: true,
          status: "ready",
          recovered: rec.outcome !== "other_switch_in_progress",
          resolution: rec.outcome,
          workspaceId: rec.state.activeWorkspaceId,
          activationGeneration: rec.state.activationGeneration,
          revision: rec.state.revision,
        };
      }, lockOptions(timeoutMs)));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      enterDegraded("SWITCH_RECOVERY_REQUIRED", message, { switchRecovery: effectiveContext });
      return {
        ok: false,
        status: "degraded",
        recovered: false,
        code: "SWITCH_RECOVERY_REQUIRED",
        message,
        recoverable: true,
      };
    }
  }

  function needsSwitchRecovery() {
    return Boolean(
      pendingSwitchRecovery
      || (!degraded && state.pendingSwitch)
      || (degraded && degradedErrorCode === "READ_FAILED" && loaded && state.pendingSwitch),
    );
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
      const switchContext = state.pendingSwitch
        ? {
            switchId: state.pendingSwitch.switchId,
            phase: "commit",
            fromWorkspaceId: state.pendingSwitch.fromWorkspaceId,
            fromActivationGeneration: state.pendingSwitch.fromActivationGeneration,
          }
        : null;
      try {
        await enqueueFileMutation(storageFile, () => withPrivateFileLock(storageFile, async () => {
          const latest = await readDiskState();
          if (!latest.ok) {
            enterDegraded(latest.code, latest.message, {
              switchRecovery: switchContext && latest.code === "READ_FAILED" ? switchContext : undefined,
            });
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
        const code = error?.code || "RECOVERY_FAILED";
        enterDegraded(code, error instanceof Error ? error.message : String(error), {
          switchRecovery: switchContext && !isPermanentDegradedCode(code) ? switchContext : undefined,
        });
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
      loadedRevisionId: state.activeWorkingCopy.loadedRevisionId ?? null,
      loadedOriginActivationGeneration: state.activeWorkingCopy.loadedOriginActivationGeneration ?? null,
      loaded,
      hasAutomaticDraft: Boolean(state.automaticDraft),
      pendingSwitchRecovery: Boolean(pendingSwitchRecovery),
      pendingRetirementCount: pendingRetirements.size,
      recoveryReport: lastRecoveryReport ? structuredClone(lastRecoveryReport) : null,
    };
  }

  function getAutomaticDraftSummary() {
    return automaticDraftSummary(state.automaticDraft);
  }

  /**
   * Returns a read-only snapshot of the active workspace's durable restored
   * layout (`openMembers`, `groups`, `activeTabId`, `baselineMemberIdMap`) for
   * server-side projection onto verified live tabs.
   */
  function getActiveWorkspaceLayout() {
    const wc = state.activeWorkingCopy;
    return {
      workspaceId: state.activeWorkspaceId,
      activationGeneration: state.activationGeneration,
      openMembers: structuredClone(wc.openMembers || []),
      groups: structuredClone(wc.groups || []),
      activeTabId: wc.activeTabId ?? null,
      hasLocalDraftsHint: wc.hasLocalDraftsHint === true,
      baselineMemberIdMap: { ...(wc.baselineMemberIdMap || {}) },
      recoveredInterruptedOutgoing: wc.recoveredInterruptedOutgoing === true,
    };
  }

  function savedKeyForOpenMember(member) {
    if (!member || member.legacyPathOnly === true) return null;
    if (!member.sessionFile || !member.sessionId) return null;
    const saved = normalizeSavedIdentity({
      kind: "saved",
      path: member.sessionFile,
      sessionId: member.sessionId,
    });
    return saved ? saved.key : null;
  }

  function pruneOpenMembersInScope(scope, shouldRemove) {
    if (!scope || !Array.isArray(scope.openMembers) || scope.openMembers.length === 0) return false;
    const removedKeys = new Set();
    const nextMembers = [];
    let removed = false;
    for (const member of scope.openMembers) {
      if (member && shouldRemove(member)) {
        removed = true;
        const savedKey = savedKeyForOpenMember(member);
        if (savedKey) removedKeys.add(savedKey);
        if (!member.legacyPathOnly && !member.sessionFile && typeof member.liveToken === "string" && member.liveToken.trim()) {
          removedKeys.add(transientIdentityKey(member.liveToken.trim()));
        }
        continue;
      }
      nextMembers.push(member);
    }
    if (!removed) return false;
    scope.openMembers = nextMembers;
    const retainedIds = new Set(nextMembers.map((member) => member.id));
    if (Array.isArray(scope.groups)) {
      scope.groups = scope.groups
        .map((group) => ({
          ...group,
          tabIds: (Array.isArray(group.tabIds) ? group.tabIds : []).filter((tabId) => retainedIds.has(tabId)),
        }))
        .filter((group) => group.tabIds.length > 0);
    }
    if (scope.activeTabId && !retainedIds.has(scope.activeTabId)) {
      scope.activeTabId = null;
    }
    if (Array.isArray(scope.openMemberKeys) && removedKeys.size > 0) {
      scope.openMemberKeys = scope.openMemberKeys.filter((key) => !removedKeys.has(key));
    }
    return true;
  }

  function promoteRecoveredOpenMemberInWorkingCopy(wc, token, savedTarget) {
    if (!wc || wc.recoveredInterruptedOutgoing !== true || !Array.isArray(wc.openMembers) || !token || !savedTarget) {
      return false;
    }
    let updated = false;
    for (let i = 0; i < wc.openMembers.length; i += 1) {
      const member = wc.openMembers[i];
      if (!member || member.legacyPathOnly === true) continue;
      if (member.sessionFile && member.sessionId) continue;
      if (member.liveToken !== token) continue;
      wc.openMembers[i] = {
        ...member,
        sessionFile: savedTarget.path,
        sessionId: savedTarget.sessionId,
        conversationStarted: true,
        liveToken: token,
      };
      updated = true;
    }
    return updated;
  }

  function evaluateRecoveredMemberEligibilityInState(workingState, member) {
    if (!member || typeof member !== "object") {
      return { eligible: false, reason: "invalid" };
    }
    if (member.legacyPathOnly === true || (member.sessionFile && !member.sessionId)) {
      return { eligible: false, reason: "legacy_path_only" };
    }
    const wc = workingState?.activeWorkingCopy || null;
    const records = wc?.records || {};
    const clears = wc?.explicitClears || {};

    if (member.sessionFile && member.sessionId) {
      const saved = normalizeSavedIdentity({
        kind: "saved",
        path: member.sessionFile,
        sessionId: member.sessionId,
      });
      if (!saved) return { eligible: false, reason: "invalid_saved" };
      if (pendingRetirements.has(saved.key)) {
        return { eligible: false, reason: "retired" };
      }
      const rec = records[saved.key] || null;
      const clear = clears[saved.key] || null;
      const isPinned = Number.isSafeInteger(rec?.pinOrder) && rec.pinOrder > 0;
      if (rec?.place === "settled" && !isPinned) {
        return { eligible: false, reason: "settled_unpinned" };
      }
      if (!rec && clear?.placeCleared === true) {
        return { eligible: false, reason: "explicitly_cleared" };
      }
      return { eligible: true, kind: "saved", key: saved.key, saved };
    }

    if (typeof member.liveToken === "string" && member.liveToken.trim()) {
      const token = member.liveToken.trim();
      const key = transientIdentityKey(token);
      if (supersededTransients.has(token)) {
        return { eligible: false, reason: "superseded" };
      }
      const promoted = promotedTransients.get(token);
      if (promoted) {
        if (
          promoted.workspaceId !== workingState?.activeWorkspaceId
          || promoted.activationGeneration !== workingState?.activationGeneration
        ) {
          return { eligible: false, reason: "stale_promotion" };
        }
        const promotedSaved = normalizeSavedIdentity({
          kind: "saved",
          path: promoted.path,
          sessionId: promoted.sessionId,
        });
        if (!promotedSaved || pendingRetirements.has(promotedSaved.key)) {
          return { eligible: false, reason: "promoted_ineligible" };
        }
        const savedRec = records[promotedSaved.key] || null;
        const savedClear = clears[promotedSaved.key] || null;
        const savedPinned = Number.isSafeInteger(savedRec?.pinOrder) && savedRec.pinOrder > 0;
        if ((savedRec?.place === "settled" && !savedPinned) || (!savedRec && savedClear?.placeCleared === true)) {
          return { eligible: false, reason: "promoted_ineligible" };
        }
        return {
          eligible: true,
          kind: "saved",
          key: promotedSaved.key,
          saved: promotedSaved,
          promotedFromToken: token,
        };
      }
      const rec = records[key] || null;
      const isPinned = Number.isSafeInteger(rec?.pinOrder) && rec.pinOrder > 0;
      if (rec?.place === "settled" && !isPinned) {
        return { eligible: false, reason: "settled_unpinned" };
      }
      return { eligible: true, kind: "transient", key, token };
    }

    return { eligible: false, reason: "unverified" };
  }

  function evaluateRecoveredMemberEligibility(member) {
    return evaluateRecoveredMemberEligibilityInState(state, member);
  }

  function filterEligibleRecoveredOpenMembers(workingState, openMembers) {
    const result = [];
    for (const member of Array.isArray(openMembers) ? openMembers : []) {
      const elig = evaluateRecoveredMemberEligibilityInState(workingState, member);
      if (!elig.eligible) continue;
      if (elig.kind === "saved" && elig.promotedFromToken) {
        result.push({
          ...member,
          sessionFile: elig.saved.path,
          sessionId: elig.saved.sessionId,
          conversationStarted: true,
          liveToken: elig.promotedFromToken,
        });
      } else {
        result.push(member);
      }
    }
    return result;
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
      loadedRevisionId: state.activeWorkingCopy.loadedRevisionId ?? null,
      loadedOriginActivationGeneration: state.activeWorkingCopy.loadedOriginActivationGeneration ?? null,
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

  async function resolveStaleTransientConflictForAction(target, workingState, { hidden, verifyTarget, action }) {
    const promoted = promotedTransients.get(target.token);
    if (promoted) {
      if (promoted.workspaceId !== workingState.activeWorkspaceId
        || promoted.activationGeneration !== workingState.activationGeneration) {
        return {
          statusCode: 409,
          code: "STALE_IDENTITY",
          message: "Conversation identity belongs to a previous workspace activation; refresh sidebar state",
          currentState: null,
        };
      }
      if (hidden.has(promoted.pathKey)) {
        return {
          statusCode: 409,
          code: "TARGET_UNAVAILABLE",
          message: "Target is unavailable",
          currentState: null,
        };
      }
      const promotedTarget = {
        kind: "saved",
        sessionId: promoted.sessionId,
        path: promoted.path,
        pathKey: promoted.pathKey,
        key: promoted.savedKey,
      };
      if (verifyTarget) {
        const verifiedPromoted = await verifyTarget(promotedTarget, action);
        if (!verifiedPromoted || verifiedPromoted.ok !== true) {
          return {
            statusCode: verifiedPromoted?.statusCode || 409,
            code: verifiedPromoted?.code || "TARGET_UNAVAILABLE",
            message: verifiedPromoted?.message || "Target is unavailable",
            currentState: null,
          };
        }
      }
      const savedRecord = workingState.activeWorkingCopy.records[promoted.savedKey] || null;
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
      verifyLiveTarget,
      hiddenPathKeys,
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
    const hidden = normalizeHiddenSet(hiddenPathKeys);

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

      // Phase 1: Complete all async under-lock verification for the entire batch
      // before running final synchronous live guards or mutating workingState.
      const verificationFailures = new Array(prepared.length).fill(null);
      for (const item of prepared) {
        if (item.target.kind === "transient") {
          const stale = await resolveStaleTransientConflictForAction(item.target, workingState, {
            hidden,
            verifyTarget,
            action: item.action,
          });
          if (stale) {
            verificationFailures[item.index] = stale;
            continue;
          }
          if (item.target.boot !== bootIdentity) {
            verificationFailures[item.index] = {
              statusCode: 409,
              code: "STALE_IDENTITY",
              message: "Transient target belongs to another boot",
              currentState: null,
            };
            continue;
          }
        } else if (hidden.has(item.target.pathKey)) {
          verificationFailures[item.index] = {
            statusCode: 409,
            code: "TARGET_UNAVAILABLE",
            message: "Target is unavailable",
            currentState: null,
          };
          continue;
        }

        if (verifyTarget) {
          const verified = await verifyTarget(item.target, item.action);
          if (!verified || verified.ok !== true) {
            verificationFailures[item.index] = {
              statusCode: verified?.statusCode || 409,
              code: verified?.code || "TARGET_UNAVAILABLE",
              message: verified?.message || "Target is unavailable",
              currentState: null,
            };
            continue;
          }
        }
      }

      // Phase 2: Strictly synchronous final live guards and application so work,
      // input, completions, or identity changes during earlier awaits are observed
      // consistently before committing any target in the batch.
      for (const item of prepared) {
        const verificationFailure = verificationFailures[item.index];
        if (verificationFailure) {
          if (verificationFailure.statusCode === 409) conflictCount += 1;
          results.push({ ok: false, index: item.index, action: item.action, target: item.target, ...verificationFailure });
          continue;
        }

        let effectiveActivity = item.activity;
        if (verifyLiveTarget) {
          const liveCheck = verifyLiveTarget(item.target, item.action);
          if (!liveCheck || liveCheck.ok !== true) {
            const statusCode = liveCheck?.statusCode || 409;
            if (statusCode === 409) conflictCount += 1;
            results.push({
              ok: false,
              index: item.index,
              action: item.action,
              target: item.target,
              statusCode,
              code: liveCheck?.code || "TARGET_UNAVAILABLE",
              message: liveCheck?.message || "Target is unavailable",
              currentState: null,
            });
            continue;
          }
          if (liveCheck.activity !== undefined) {
            effectiveActivity = liveCheck.activity;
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

        if (item.action === "settle" && (effectiveActivity?.working === true || effectiveActivity?.pendingInput === true)) {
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

        if (!existing && !Object.hasOwn(wc.explicitClears || {}, item.target.key) && countDistinctRecords(workingState) >= maxStoreRecords) {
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
          } else if (effectiveActivity && (Number.isSafeInteger(effectiveActivity.completionSerial) || Number.isSafeInteger(effectiveActivity.activityAt))) {
            record.mark = {
              boot: bootIdentity,
              serial: Number.isSafeInteger(effectiveActivity.completionSerial) && effectiveActivity.completionSerial >= 0
                ? effectiveActivity.completionSerial
                : 0,
              at: Number.isSafeInteger(effectiveActivity.activityAt) && effectiveActivity.activityAt > 0
                ? effectiveActivity.activityAt
                : null,
            };
          } else {
            record.mark = null;
          }
        }
        record.revision = currentRevision + 1;
        record.updatedAt = timestamp;
        wc.records[item.target.key] = record;
        reconcileExplicitClearAfterMutation(wc, item.target.key, record);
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
   *   never overwritten, including clears carried across workspace snapshots.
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
      verifyLiveTarget,
      hiddenPathKeys,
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
    const hidden = normalizeHiddenSet(hiddenPathKeys);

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

      const verificationFailures = new Array(prepared.length).fill(null);
      for (const item of prepared) {
        if (item.target.kind === "saved" && hidden.has(item.target.pathKey)) {
          verificationFailures[item.index] = {
            code: "TARGET_UNAVAILABLE",
            message: "Target is not currently verifiable",
          };
          continue;
        }
        if (verifyTarget) {
          const verified = await verifyTarget(item.target, "migrate");
          if (!verified || verified.ok !== true) {
            verificationFailures[item.index] = {
              code: verified?.code || "TARGET_UNAVAILABLE",
              message: verified?.message || "Target is not currently verifiable",
            };
            continue;
          }
        }
      }

      for (const item of prepared) {
        const verificationFailure = verificationFailures[item.index];
        if (verificationFailure) {
          results.push({
            ok: false,
            acknowledged: false,
            status: "deferred",
            index: item.index,
            target: item.target,
            code: verificationFailure.code,
            message: verificationFailure.message,
          });
          continue;
        }

        let effectiveActivity = item.activity;
        if (verifyLiveTarget) {
          const liveCheck = verifyLiveTarget(item.target, "migrate");
          if (!liveCheck || liveCheck.ok !== true) {
            results.push({
              ok: false,
              acknowledged: false,
              status: "deferred",
              index: item.index,
              target: item.target,
              code: liveCheck?.code || "TARGET_UNAVAILABLE",
              message: liveCheck?.message || "Target is not currently verifiable",
            });
            continue;
          }
          if (liveCheck.activity !== undefined) {
            effectiveActivity = liveCheck.activity;
          }
        }

        const existing = wc.records[item.target.key] || null;
        if (item.target.kind === "transient") {
          const promoted = promotedTransients.get(item.target.token);
          const superseded = supersededTransients.get(item.target.token);
          const transientStale = Boolean(promoted)
            || Boolean(superseded && superseded.generation >= item.target.generation)
            || item.target.boot !== bootIdentity
            || (existing && !transientIdentitiesMatch(existing, item.target));
          if (transientStale) {
            results.push({
              ok: false,
              acknowledged: false,
              status: "deferred",
              index: item.index,
              target: item.target,
              code: "STALE_IDENTITY",
              message: "Transient target is no longer active",
            });
            continue;
          }
        }

        const explicitClear = wc.explicitClears?.[item.target.key] || null;
        if (!existing && !explicitClear && countDistinctRecords(workingState) >= maxStoreRecords) {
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
        const placeAlreadyDecided = record.place !== undefined || explicitClear?.placeCleared === true;
        const pinAlreadyDecided = record.pinOrder !== undefined || explicitClear?.pinCleared === true;

        if (item.place !== undefined) {
          if (!placeAlreadyDecided) {
            if (item.place === "settled" && effectiveActivity && isActivityNewerThanMark(effectiveActivity, item.mark, bootIdentity)) {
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
          if (!pinAlreadyDecided) {
            workingState.pinSerial += 1;
            record.pinOrder = workingState.pinSerial;
            appliedFields.push("pinOrder");
          } else {
            skippedFields.push("pinOrder");
          }
        }

        if (appliedFields.length > 0) {
          if (explicitClear?.pinCleared === true && record.pinOrder === undefined) {
            record.pinOrder = null;
          }
          record.revision = (existing?.revision ?? 0) + 1;
          record.updatedAt = timestamp;
          wc.records[item.target.key] = record;
          reconcileExplicitClearAfterMutation(wc, item.target.key, record);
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
      const promotionAlias = {
        savedKey: savedTarget.key,
        sessionId: savedTarget.sessionId,
        path: savedTarget.path,
        pathKey: savedTarget.pathKey,
        workspaceId: workingState.activeWorkspaceId,
        activationGeneration: workingState.activationGeneration,
      };

      if (!existingTransient) {
        const updatedOpenMember = promoteRecoveredOpenMemberInWorkingCopy(wc, transientTarget.token, savedTarget);
        if (updatedOpenMember) {
          wc.updatedAt = timestamp;
          workingState.revision += 1;
        }
        return {
          commit: updatedOpenMember,
          nextState: workingState,
          onCommitted: () => rememberBounded(promotedTransients, transientTarget.token, promotionAlias, MAX_PROMOTION_ALIASES),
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
      reconcileExplicitClearAfterMutation(wc, savedTarget.key, nextRecord);
      promoteRecoveredOpenMemberInWorkingCopy(wc, transientTarget.token, savedTarget);
      wc.dirty = true;
      wc.updatedAt = timestamp;
      workingState.revision += 1;

      return {
        commit: true,
        nextState: workingState,
        onCommitted: () => rememberBounded(promotedTransients, transientTarget.token, promotionAlias, MAX_PROMOTION_ALIASES),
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
  async function rebindRetainedTabs({
    bindings = [],
    dropUnmatchedTransients = false,
    workspaceId,
    activationGeneration,
  } = {}) {
    if (!Array.isArray(bindings)) {
      throw storeError(400, "INVALID_BINDINGS", "bindings must be an array");
    }
    return runSerializedWrite(async (workingState) => {
      if (workspaceId !== undefined || activationGeneration !== undefined) {
        assertEnvelopeContext({
          boot: bootIdentity,
          catalogId,
          workspaceId: workspaceId ?? workingState.activeWorkspaceId,
          activationGeneration: activationGeneration ?? workingState.activationGeneration,
        }, workingState, {
          requireBoot: false,
          requireCatalog: false,
          requireWorkspace: workspaceId !== undefined,
          requireActivation: activationGeneration !== undefined,
        });
      }
      const wc = workingState.activeWorkingCopy;
      const timestamp = nowIso(now);
      const matchedTokens = new Set();
      let changed = false;
      const rebound = [];
      const promoted = [];
      const promotedAliasesToRecord = [];
      const dropped = [];

      for (const binding of bindings) {
        const token = typeof binding?.token === "string" ? binding.token.trim() : "";
        if (!token) continue;
        const key = transientIdentityKey(token);
        const existing = wc.records[key];
        if (!existing || existing.kind !== "transient") continue;
        if (Number.isSafeInteger(binding.expectedGeneration) && existing.generation !== binding.expectedGeneration) {
          continue;
        }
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
          reconcileExplicitClearAfterMutation(wc, savedTarget.key, merged);
          promoteRecoveredOpenMemberInWorkingCopy(wc, token, savedTarget);
          promotedAliasesToRecord.push([token, {
            savedKey: savedTarget.key,
            sessionId: savedTarget.sessionId,
            path: savedTarget.path,
            pathKey: savedTarget.pathKey,
            workspaceId: workingState.activeWorkspaceId,
            activationGeneration: workingState.activationGeneration,
          }]);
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
        if (
          existing.boot === nextTransient.boot
          && existing.tabId === nextTransient.tabId
          && existing.createdAt === nextTransient.createdAt
          && existing.generation === nextTransient.generation
        ) {
          continue;
        }
        existing.boot = nextTransient.boot;
        existing.tabId = nextTransient.tabId;
        existing.createdAt = nextTransient.createdAt;
        existing.generation = nextTransient.generation;
        existing.updatedAt = timestamp;
        rebound.push(token);
        changed = true;
      }

      if (dropUnmatchedTransients) {
        const protectedRecoveredTokens = wc.recoveredInterruptedOutgoing === true
          ? new Set(
              (Array.isArray(wc.openMembers) ? wc.openMembers : [])
                .filter((member) => member && member.legacyPathOnly !== true && !member.sessionFile && typeof member.liveToken === "string" && member.liveToken.trim())
                .map((member) => member.liveToken.trim()),
            )
          : null;
        for (const [key, record] of Object.entries(wc.records)) {
          if (record.kind !== "transient") continue;
          if (protectedRecoveredTokens?.has(record.token)) continue;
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
        onCommitted: () => {
          for (const [token, alias] of promotedAliasesToRecord) {
            rememberBounded(promotedTransients, token, alias, MAX_PROMOTION_ALIASES);
          }
        },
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

      const wc = workingState.activeWorkingCopy;

      if (prev.kind === "saved") {
        // Saved predecessor choices remain intact; fresh successor starts independent.
        // Only prune a recovered interrupted open-member reference if this saved tab
        // underwent in-place replacement so the replaced identity is never resurrected
        // as an open member.
        const prunedOpen = wc.recoveredInterruptedOutgoing === true
          ? pruneOpenMembersInScope(wc, (member) => savedKeyForOpenMember(member) === prev.key)
          : false;
        if (prunedOpen) {
          wc.dirty = true;
          wc.updatedAt = nowIso(now);
          workingState.revision += 1;
        }
        return {
          commit: prunedOpen,
          nextState: workingState,
          result: { ok: true, preservedPredecessor: true, detachedTransient: false, revision: workingState.revision },
        };
      }

      const recordSuperseded = () => rememberBounded(supersededTransients, prev.token, {
        generation: prev.generation,
        at: now(),
      }, MAX_SUPERSEDED_TRANSIENTS);

      const prunedOpen = wc.recoveredInterruptedOutgoing === true
        ? pruneOpenMembersInScope(wc, (member) => member.legacyPathOnly !== true && !member.sessionFile && member.liveToken === prev.token)
        : false;

      if (!wc.records[prev.key] && !prunedOpen) {
        return {
          commit: false,
          onCommitted: recordSuperseded,
          result: { ok: true, preservedPredecessor: false, detachedTransient: false, revision: workingState.revision },
        };
      }

      const hadRecord = Boolean(wc.records[prev.key]);
      if (hadRecord) {
        delete wc.records[prev.key];
      }
      wc.dirty = true;
      wc.updatedAt = nowIso(now);
      workingState.revision += 1;
      return {
        commit: true,
        nextState: workingState,
        onCommitted: recordSuperseded,
        result: { ok: true, preservedPredecessor: false, detachedTransient: hadRecord, revision: workingState.revision },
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
      if (!existing && !Object.hasOwn(wc.explicitClears || {}, normalized.key) && countDistinctRecords(workingState) >= maxStoreRecords) {
        throw storeError(507, "STORAGE_LIMIT_EXCEEDED", `Sidebar store record limit (${maxStoreRecords}) reached`);
      }
      const timestamp = nowIso(now);
      const record = existing ? structuredClone(existing) : createRecordFromTarget(normalized, timestamp);
      record.place = "top";
      record.mark = null;
      record.revision = (existing?.revision ?? 0) + 1;
      record.updatedAt = timestamp;
      wc.records[normalized.key] = record;
      reconcileExplicitClearAfterMutation(wc, normalized.key, record);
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
      if (!existing && !Object.hasOwn(wc.explicitClears || {}, saved.key) && countDistinctRecords(workingState) >= maxStoreRecords) {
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
   *
   * Callers with live tab state should supply synchronous `verifyLiveTarget`
   * so owner liveness, identity, generation, activation, and live activity are
   * re-checked under the serialized store lock rather than trusting a pre-lock
   * activity snapshot.
   */
  async function wakeConversationIfStale({
    target,
    activity,
    verifyLiveTarget = null,
    workspaceId = state.activeWorkspaceId,
    activationGeneration = state.activationGeneration,
  } = {}) {
    const normalized = normalizeOrganizationTarget(target);
    if (!normalized) throw storeError(400, "INVALID_TARGET", "Valid target required");
    if (verifyLiveTarget !== null && verifyLiveTarget !== undefined && typeof verifyLiveTarget !== "function") {
      throw storeError(400, "INVALID_ARGUMENT", "verifyLiveTarget must be a function");
    }

    return runSerializedWrite(async (workingState) => {
      assertEnvelopeContext({ boot: bootIdentity, catalogId, workspaceId, activationGeneration }, workingState, {
        requireBoot: false,
        requireCatalog: false,
      });

      let effectiveActivity = activity;
      if (verifyLiveTarget) {
        const liveCheck = verifyLiveTarget(normalized, {
          boot: bootIdentity,
          catalogId,
          workspaceId: workingState.activeWorkspaceId,
          activationGeneration: workingState.activationGeneration,
        });
        if (!liveCheck || liveCheck.ok !== true) {
          return {
            commit: false,
            result: {
              ok: true,
              woken: false,
              revision: workingState.revision,
              record: null,
              ...(typeof liveCheck?.reason === "string" && liveCheck.reason ? { reason: liveCheck.reason } : {}),
            },
          };
        }
        if (liveCheck.activity !== undefined) {
          effectiveActivity = liveCheck.activity;
        }
      }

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
      if (!isActivityNewerThanMark(effectiveActivity, existing.mark, bootIdentity)) {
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
      reconcileExplicitClearAfterMutation(wc, normalized.key, next);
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
    verifyRetryTarget = null,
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
      let promoteFromTransient = null;
      if (item?.promoteFromTransient !== undefined && item?.promoteFromTransient !== null) {
        promoteFromTransient = normalizeTransientIdentity(item.promoteFromTransient);
        if (!promoteFromTransient || target.kind !== "saved") {
          throw storeError(400, "INVALID_TARGET", "Close settlement promotion requires valid transient and saved targets");
        }
      }
      let expectedRevision;
      if (item?.expectedRevision !== undefined && item?.expectedRevision !== null) {
        if (!Number.isSafeInteger(item.expectedRevision) || item.expectedRevision < 0) {
          throw storeError(400, "INVALID_REVISION", "Close settlement retry expectedRevision must be a non-negative integer");
        }
        expectedRevision = item.expectedRevision;
      }
      let expectedTransientRevision;
      if (item?.expectedTransientRevision !== undefined && item?.expectedTransientRevision !== null) {
        if (!promoteFromTransient) {
          throw storeError(400, "INVALID_REVISION", "expectedTransientRevision requires promoteFromTransient");
        }
        if (!Number.isSafeInteger(item.expectedTransientRevision) || item.expectedTransientRevision < 0) {
          throw storeError(400, "INVALID_REVISION", "Close settlement retry expectedTransientRevision must be a non-negative integer");
        }
        expectedTransientRevision = item.expectedTransientRevision;
      }
      return {
        target,
        mark: item?.mark ? normalizeCompletionMark(item.mark) : null,
        promoteFromTransient,
        expectedRevision,
        expectedTransientRevision,
      };
    });

    return runSerializedWrite(async (workingState) => {
      assertEnvelopeContext({ boot: bootIdentity, catalogId, workspaceId, activationGeneration }, workingState, {
        requireBoot: false,
        requireCatalog: false,
      });
      const wc = workingState.activeWorkingCopy;

      // Verify retry-only revision and lifecycle guards inside the store lock
      // before mutating any record so stale retries never overwrite newer edits.
      for (const { target, promoteFromTransient, expectedRevision, expectedTransientRevision } of normalizedTargets) {
        if (typeof verifyRetryTarget === "function") {
          const guard = verifyRetryTarget({ target, promoteFromTransient });
          if (!guard || guard.ok !== true) {
            throw storeError(
              guard?.statusCode || 409,
              guard?.code || "REVISION_CONFLICT",
              guard?.message || "Conversation changed since close; metadata retry rejected",
              guard?.currentState !== undefined ? { currentState: guard.currentState } : {},
            );
          }
        }
        const existing = wc.records[target.key] || null;
        if (expectedRevision !== undefined) {
          if (target.kind === "saved") {
            if (pendingRetirements.has(target.key)) {
              throw storeError(409, "REVISION_CONFLICT", "Conversation was deleted since close; metadata retry rejected", {
                currentState: null,
              });
            }
            const currentRevision = existing ? existing.revision : 0;
            if (currentRevision !== expectedRevision) {
              throw storeError(409, "REVISION_CONFLICT", "Conversation organization changed since close; metadata retry rejected", {
                expectedRevision,
                currentRevision,
                currentState: publicRecordView(existing),
              });
            }
          } else {
            if (existing && !transientIdentitiesMatch(existing, target)) {
              throw storeError(409, "STALE_IDENTITY", "Transient identity no longer matches; metadata retry rejected", {
                currentState: publicRecordView(existing),
              });
            }
            const superseded = supersededTransients.get(target.token);
            if (promotedTransients.has(target.token) || (superseded && superseded.generation >= target.generation)) {
              throw storeError(409, "REVISION_CONFLICT", "Conversation identity changed since close; metadata retry rejected", {
                currentState: publicRecordView(existing),
              });
            }
            const currentRevision = existing ? existing.revision : 0;
            if (currentRevision !== expectedRevision) {
              throw storeError(409, "REVISION_CONFLICT", "Conversation organization changed since close; metadata retry rejected", {
                expectedRevision,
                currentRevision,
                currentState: publicRecordView(existing),
              });
            }
          }
        }
        if (promoteFromTransient && expectedTransientRevision !== undefined) {
          const existingTransient = wc.records[promoteFromTransient.key] || null;
          if (existingTransient && !transientIdentitiesMatch(existingTransient, promoteFromTransient)) {
            throw storeError(409, "STALE_IDENTITY", "Transient identity no longer matches; metadata retry rejected", {
              currentState: publicRecordView(existingTransient),
            });
          }
          const superseded = supersededTransients.get(promoteFromTransient.token);
          if (promotedTransients.has(promoteFromTransient.token) || (superseded && superseded.generation >= promoteFromTransient.generation)) {
            throw storeError(409, "REVISION_CONFLICT", "Conversation was promoted or replaced since close; metadata retry rejected", {
              currentState: publicRecordView(existing),
            });
          }
          const currentTransientRevision = existingTransient ? existingTransient.revision : 0;
          if (currentTransientRevision !== expectedTransientRevision) {
            throw storeError(409, "REVISION_CONFLICT", "Conversation organization changed since close; metadata retry rejected", {
              expectedRevision: expectedTransientRevision,
              currentRevision: currentTransientRevision,
              currentState: publicRecordView(existingTransient),
            });
          }
        }
      }

      const timestamp = nowIso(now);
      const ticketsToStore = [];
      const createdTickets = [];
      const promotedAliasesToRecord = [];
      let changed = false;

      for (const { target, mark, promoteFromTransient } of normalizedTargets) {
        const existing = wc.records[target.key] || null;
        let preCloseSnapshot = existing ? publicRecordView(existing) : null;
        let postCloseRevision = 0;

        if (target.kind === "saved") {
          const existingTransient = promoteFromTransient ? wc.records[promoteFromTransient.key] || null : null;
          const matchingTransient = Boolean(existingTransient && transientIdentitiesMatch(existingTransient, promoteFromTransient));
          if (matchingTransient) {
            const mergedPre = existing ? structuredClone(existing) : createRecordFromTarget(target, timestamp);
            if (mergedPre.place === undefined && existingTransient.place !== undefined) {
              mergedPre.place = existingTransient.place;
              mergedPre.mark = existingTransient.mark ? { ...existingTransient.mark } : null;
            }
            if (mergedPre.pinOrder === undefined && existingTransient.pinOrder !== undefined) {
              mergedPre.pinOrder = existingTransient.pinOrder;
            }
            mergedPre.revision = Math.max(existing?.revision ?? 0, existingTransient.revision);
            preCloseSnapshot = (existing || mergedPre.place !== undefined || mergedPre.pinOrder !== undefined)
              ? publicRecordView(mergedPre)
              : null;
            delete wc.records[promoteFromTransient.key];
            promotedAliasesToRecord.push([promoteFromTransient.token, {
              savedKey: target.key,
              sessionId: target.sessionId,
              path: target.path,
              pathKey: target.pathKey,
              workspaceId: workingState.activeWorkspaceId,
              activationGeneration: workingState.activationGeneration,
            }]);
          }
          if (!existing && !matchingTransient && !Object.hasOwn(wc.explicitClears || {}, target.key) && countDistinctRecords(workingState) >= maxStoreRecords) {
            throw storeError(507, "STORAGE_LIMIT_EXCEEDED", `Sidebar store record limit (${maxStoreRecords}) reached`);
          }
          const next = existing ? structuredClone(existing) : createRecordFromTarget(target, timestamp);
          next.place = "settled";
          next.pinOrder = null;
          next.mark = mark || null;
          next.revision = Math.max(existing?.revision ?? 0, matchingTransient ? existingTransient.revision : 0) + 1;
          next.updatedAt = timestamp;
          wc.records[target.key] = next;
          postCloseRevision = next.revision;
          changed = true;
        } else if (existing && transientIdentitiesMatch(existing, target)) {
          delete wc.records[target.key];
          postCloseRevision = existing.revision;
          changed = true;
        }

        if (wc.recoveredInterruptedOutgoing === true) {
          const pruned = pruneOpenMembersInScope(wc, (member) => {
            if (target.kind === "saved") {
              if (savedKeyForOpenMember(member) === target.key) return true;
              if (promoteFromTransient && member.legacyPathOnly !== true && !member.sessionFile && member.liveToken === promoteFromTransient.token) {
                return true;
              }
              return false;
            }
            return member.legacyPathOnly !== true && !member.sessionFile && member.liveToken === target.token;
          });
          if (pruned) changed = true;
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
        ticketsToStore.push(ticket);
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
        onCommitted: () => {
          for (const [token, alias] of promotedAliasesToRecord) {
            rememberBounded(promotedTransients, token, alias, MAX_PROMOTION_ALIASES);
          }
          for (const ticket of ticketsToStore) {
            rememberBounded(undoTickets, ticket.undoId, ticket, MAX_UNDO_TICKETS);
          }
        },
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

  function checkUndoTicketSnapshot(ticketRef, snapshotState, { hiddenPathKeys, requireWritable = false, checkRevision = true } = {}) {
    if (requireWritable) {
      if (degraded) {
        return { ok: false, statusCode: 503, code: "STORE_READ_ONLY", message: "Sidebar store is read-only" };
      }
      if (!acceptingWrites) {
        return { ok: false, statusCode: 503, code: "STORE_SHUTTING_DOWN", message: "Sidebar store is shutting down" };
      }
    }
    const undoId = typeof ticketRef === "string" ? ticketRef : ticketRef?.undoId;
    const stored = undoId ? undoTickets.get(undoId) : null;
    if (!stored || stored.consumed || stored.retired) {
      return { ok: false, statusCode: 409, code: "UNDO_UNAVAILABLE", message: "Undo is no longer available for this close" };
    }
    if (stored.closedIdentity.kind === "saved" && pendingRetirements.has(stored.closedIdentity.key)) {
      return { ok: false, statusCode: 409, code: "UNDO_UNAVAILABLE", message: "Undo is no longer available for this deleted conversation" };
    }
    if (stored.boot !== bootIdentity) {
      return { ok: false, statusCode: 409, code: "STALE_BOOT", message: "Undo expired across server restart" };
    }
    if (stored.workspaceId !== snapshotState.activeWorkspaceId || stored.activationGeneration !== snapshotState.activationGeneration) {
      return { ok: false, statusCode: 409, code: "STALE_ACTIVATION", message: "Workspace changed since close; Undo rejected" };
    }
    const hidden = normalizeHiddenSet(hiddenPathKeys);
    if (stored.closedIdentity.kind === "saved" && hidden.has(stored.closedIdentity.pathKey)) {
      return {
        ok: false,
        statusCode: 409,
        code: "TARGET_UNAVAILABLE",
        message: "Closed conversation is unavailable",
      };
    }
    if (checkRevision && stored.closedIdentity.kind === "saved") {
      const current = snapshotState.activeWorkingCopy.records[stored.closedIdentity.key] || null;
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
    return { ok: true, ticket: stored };
  }

  async function checkUndoTicketValid(ticketRef, getState, { verifyIdentity, hiddenPathKeys, getHiddenPathKeys, requireWritable = false } = {}) {
    const readState = typeof getState === "function" ? getState : () => getState;
    const readHidden = typeof getHiddenPathKeys === "function" ? getHiddenPathKeys : () => hiddenPathKeys;
    const initial = checkUndoTicketSnapshot(ticketRef, readState(), {
      hiddenPathKeys: readHidden(),
      requireWritable,
      checkRevision: !verifyIdentity,
    });
    if (!initial.ok) return initial;
    if (verifyIdentity) {
      const verified = await verifyIdentity(initial.ticket.closedIdentity);
      if (!verified || verified.ok !== true) {
        return {
          ok: false,
          statusCode: verified?.statusCode || 409,
          code: verified?.code || "IDENTITY_MISMATCH",
          message: verified?.message || "Closed conversation identity no longer matches",
        };
      }
      // Recheck latest activation, retirement, visibility, and revision after
      // async disk verification so concurrent edits/switches never slip through.
      return checkUndoTicketSnapshot(ticketRef, readState(), {
        hiddenPathKeys: readHidden(),
        requireWritable,
        checkRevision: true,
      });
    }
    return initial;
  }

  /**
   * Synchronously validates an Undo ticket against current live store state
   * (no disk I/O), suitable as a zero-yield pre-launch guard immediately before spawn.
   */
  function validateUndoReopenSync({ undoTicket, hiddenPathKeys } = {}) {
    const check = checkUndoTicketSnapshot(undoTicket, state, { hiddenPathKeys, requireWritable: true });
    if (!check.ok) return check;
    return { ok: true, statusCode: 200, ticket: structuredClone(check.ticket) };
  }

  /**
   * Validates an Undo ticket BEFORE launching a reopened terminal (§6).
   */
  async function validateUndoReopen({ undoTicket, verifyIdentity, hiddenPathKeys, getHiddenPathKeys } = {}) {
    const check = await checkUndoTicketValid(undoTicket, () => state, {
      verifyIdentity,
      hiddenPathKeys,
      getHiddenPathKeys,
      requireWritable: true,
    });
    if (!check.ok) return check;
    return { ok: true, statusCode: 200, ticket: structuredClone(check.ticket) };
  }

  /**
   * Commits a validated Undo reopen: restores pre-close placement and pin onto
   * the reopened target (replacing all old identity fields and rebasing marks).
   */
  async function commitUndoReopen({ undoTicket, reopenedTarget, rebasedMark = null, verifyIdentity, hiddenPathKeys, getHiddenPathKeys } = {}) {
    const target = normalizeOrganizationTarget(reopenedTarget);
    if (!target) throw storeError(400, "INVALID_TARGET", "reopenedTarget must be a valid saved or transient identity");
    let normalizedRebasedMark = null;
    if (rebasedMark !== null && rebasedMark !== undefined) {
      normalizedRebasedMark = normalizeCompletionMark(rebasedMark);
      if (!normalizedRebasedMark) {
        throw storeError(400, "INVALID_MARK", "rebasedMark must be a valid completion mark");
      }
    }
    const readHidden = typeof getHiddenPathKeys === "function" ? getHiddenPathKeys : () => hiddenPathKeys;

    return runSerializedWrite(async (workingState) => {
      const check = await checkUndoTicketValid(undoTicket, () => workingState, {
        verifyIdentity,
        hiddenPathKeys,
        getHiddenPathKeys,
      });
      if (!check.ok) {
        throw storeError(check.statusCode, check.code, check.message, {
          ...(check.currentState !== undefined ? { currentState: check.currentState } : {}),
        });
      }
      const stored = check.ticket;
      if (target.kind === "saved") {
        const hidden = normalizeHiddenSet(readHidden());
        if (hidden.has(target.pathKey)) {
          throw storeError(409, "TARGET_UNAVAILABLE", "Reopened conversation is unavailable");
        }
        if (verifyIdentity && target.key !== stored.closedIdentity.key) {
          const verifiedTarget = await verifyIdentity(target);
          if (!verifiedTarget || verifiedTarget.ok !== true) {
            throw storeError(
              verifiedTarget?.statusCode || 409,
              verifiedTarget?.code || "IDENTITY_MISMATCH",
              verifiedTarget?.message || "Reopened conversation identity no longer matches",
            );
          }
          const postTargetCheck = checkUndoTicketSnapshot(undoTicket, workingState, { hiddenPathKeys: readHidden() });
          if (!postTargetCheck.ok) {
            throw storeError(postTargetCheck.statusCode, postTargetCheck.code, postTargetCheck.message, {
              ...(postTargetCheck.currentState !== undefined ? { currentState: postTargetCheck.currentState } : {}),
            });
          }
        }
      }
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
        reconcileExplicitClearAfterMutation(wc, target.key, null);
      } else {
        if (!previousAtTarget && !Object.hasOwn(wc.explicitClears || {}, target.key) && countDistinctRecords(workingState) >= maxStoreRecords) {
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
          next.mark = normalizedRebasedMark || { boot: bootIdentity, serial: 0, at: null };
        } else {
          next.mark = null;
        }
        next.revision = Math.max(previousAtTarget?.revision ?? 0, stored.postCloseRevision) + 1;
        next.updatedAt = timestamp;
        wc.records[target.key] = next;
        reconcileExplicitClearAfterMutation(wc, target.key, next);
        restoredRecord = publicRecordView(next);
      }

      wc.dirty = true;
      wc.updatedAt = timestamp;
      workingState.revision += 1;

      return {
        commit: true,
        nextState: workingState,
        onCommitted: () => {
          stored.consumed = true;
        },
        result: {
          ok: true,
          committed: true,
          revision: workingState.revision,
          record: restoredRecord,
        },
      };
    });
  }

  function removeSavedKeyFromScope(scope, savedKey) {
    let removed = false;
    if (scope?.records && Object.hasOwn(scope.records, savedKey)) {
      delete scope.records[savedKey];
      removed = true;
    }
    if (scope?.explicitClears && Object.hasOwn(scope.explicitClears, savedKey)) {
      delete scope.explicitClears[savedKey];
      removed = true;
    }
    if (pruneOpenMembersInScope(scope, (member) => savedKeyForOpenMember(member) === savedKey)) {
      removed = true;
    }
    return removed;
  }

  function applyRetirementToState(workingState, savedKey) {
    let removedCount = 0;
    if (removeSavedKeyFromScope(workingState.activeWorkingCopy, savedKey)) {
      removedCount += 1;
    }
    for (const named of Object.values(workingState.namedWorkspaces)) {
      if (removeSavedKeyFromScope(named?.snapshot, savedKey)) {
        removedCount += 1;
      }
    }
    if (removeSavedKeyFromScope(workingState.automaticDraft?.snapshot, savedKey)) {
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
    // Deletion on disk is already confirmed; invalidate matching Undo tickets
    // immediately even if metadata persistence fails and awaits retry.
    for (const ticket of undoTickets.values()) {
      if (ticket.closedIdentity?.kind === "saved" && ticket.closedIdentity.key === saved.key) {
        ticket.retired = true;
      }
    }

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
    const pendingNamedSave = state.pendingNamedSave;
    const pendingWorkspaceId = pendingNamedSave?.workspaceId || null;
    if (pendingWorkspaceId) {
      // Never expose an unfinalized/uncertain staged v1 descriptor as a legacy
      // or externally modified workspace while pendingNamedSave awaits recovery.
      seenIds.add(pendingWorkspaceId);
    }

    for (const named of Object.values(state.namedWorkspaces)) {
      if (named.id === pendingWorkspaceId) continue;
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
      ...(pendingNamedSave
        ? {
            pendingNamedSave: {
              workspaceId: pendingNamedSave.workspaceId,
              revisionId: pendingNamedSave.revisionId,
              operation: pendingNamedSave.operation,
            },
          }
        : {}),
    };
  }

  /**
   * Explicitly saves the current workspace under a name as an immutable revision.
   *
   * - Preserves the active working copy identity so browser drafts stay attached.
   * - Editing the working copy afterwards (or concurrently during v1 write) leaves
   *   the saved revision intact and keeps the working copy dirty.
   * - Overwrite creates a new revision under the same name.
   * - v1-representable saves (1..30 tabs) use a staged two-phase commit with
   *   v1 write + readback verification + finalize.
   * - Uncertain v1 write/removal verification outcomes retain `pendingNamedSave`
   *   for recovery instead of falsely rolling back.
   * - Zero-tab and >30-tab saves stay scoped-only without fake tabs or truncation.
   * - Enforces the 20-named-workspace limit across v1 + scoped-only saves without
   *   silent eviction.
   */
  async function saveNamedWorkspace(input = {}) {
    assertWritable();
    assertNoDraftData(input, "named workspace save");
    const {
      name,
      openMembers,
      groups,
      activeTabId,
      hasLocalDraftsHint,
      overwrite = false,
      preserveRecoveredInterruptedOutgoing,
      workspaceId = state.activeWorkspaceId,
      activationGeneration = state.activationGeneration,
    } = input;
    const preserveRecoveredOption = typeof preserveRecoveredInterruptedOutgoing === "boolean"
      ? preserveRecoveredInterruptedOutgoing
      : undefined;
    const trimmedName = typeof name === "string" ? name.trim() : "";
    if (!isNonEmptyBoundedString(trimmedName, MAX_WORKSPACE_NAME_LENGTH)) {
      throw storeError(400, "INVALID_WORKSPACE_NAME", "Workspace name is required");
    }

    const savedAt = nowIso(now);
    const revisionId = `rev-${randomUUID()}`;

    return runAdmittedOperation(async () => {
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

        const wc = workingState.activeWorkingCopy;
        const useRecoveredFallback = openMembers === undefined && wc.recoveredInterruptedOutgoing === true;
        const effectiveOpenMembers = openMembers !== undefined
          ? openMembers
          : (useRecoveredFallback ? filterEligibleRecoveredOpenMembers(workingState, wc.openMembers) : []);
        const effectiveGroups = groups !== undefined ? groups : (useRecoveredFallback ? wc.groups : []);
        const effectiveActiveTabId = activeTabId !== undefined ? activeTabId : (useRecoveredFallback ? wc.activeTabId : null);
        const effectiveHasLocalDraftsHint = hasLocalDraftsHint !== undefined
          ? hasLocalDraftsHint
          : (useRecoveredFallback ? wc.hasLocalDraftsHint === true : false);

        const snapshot = captureWorkspaceSnapshot({
          workingCopy: wc,
          openMembers: effectiveOpenMembers,
          groups: effectiveGroups,
          activeTabId: effectiveActiveTabId,
          hasLocalDraftsHint: effectiveHasLocalDraftsHint,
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
          workingState.activeWorkingCopy.loadedRevisionId = revisionId;
          workingState.activeWorkingCopy.loadedOriginActivationGeneration = null;
          workingState.activeWorkingCopy.baselineMemberIdMap = {};
          workingState.activeWorkingCopy.dirty = false;
          workingState.activeWorkingCopy.hasLocalDraftsHint = Boolean(effectiveHasLocalDraftsHint);
          workingState.activeWorkingCopy.openMembers = structuredClone(snapshot.openMembers);
          workingState.activeWorkingCopy.groups = structuredClone(snapshot.groups);
          workingState.activeWorkingCopy.activeTabId = snapshot.activeTabId ?? null;
          workingState.activeWorkingCopy.updatedAt = savedAt;
          reconcileRecoveredOutgoingFlagAfterNamedSave(
            workingState.activeWorkingCopy,
            preserveRecoveredOption,
          );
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

        const capturedStoreRevision = workingState.revision;
        const capturedActivationGeneration = workingState.activationGeneration;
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
          capturedStoreRevision,
          capturedActivationGeneration,
          ...(preserveRecoveredOption !== undefined
            ? { preserveRecoveredInterruptedOutgoing: preserveRecoveredOption }
            : {}),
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
            capturedStoreRevision,
            capturedActivationGeneration,
            preserveRecoveredInterruptedOutgoing: preserveRecoveredOption,
          },
        };
      }, { admitted: true });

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
            throw storeError(500, "WORKSPACE_V1_VERIFY_FAILED", `Failed to verify v1 workspace snapshot (${verified.reason})`, {
              reason: verified.reason,
            });
          }
        } else if (staged.needsV1Removal) {
          await deleteWebuiWorkspace(staged.targetWorkspaceId, workspacesFile, { lockOptions: lockOptions() });
          await testHooks.afterV1WriteBeforeVerify?.(staged);
          const inspected = await inspectWebuiWorkspaces(workspacesFile, { fsOps });
          if (!inspected.ok) {
            throw storeError(500, "WORKSPACE_V1_VERIFY_FAILED", `Failed to verify v1 workspace removal (${inspected.errorCode})`, {
              reason: inspected.errorCode,
            });
          }
          if (inspected.document.workspaces.some((item) => item.id === staged.targetWorkspaceId)) {
            throw storeError(500, "WORKSPACE_V1_VERIFY_FAILED", "Failed to verify v1 workspace removal (entry still present)", {
              reason: "still_present",
            });
          }
        }
        await testHooks.afterV1VerifyBeforeFinalize?.(staged);
      } catch (error) {
        if (error?.code === "SIMULATED_CRASH") throw error;
        // Reconcile pendingNamedSave ONLY when v1 outcome is definitively known;
        // retain pendingNamedSave for restart recovery on any uncertain read outcome.
        await runSerializedWrite(async (workingState) => {
          if (workingState.pendingNamedSave?.revisionId !== staged.revisionId) {
            return { commit: false, result: null };
          }
          if (staged.needsV1Write) {
            const check = await verifyWebuiWorkspaceSnapshot(workspacesFile, {
              id: staged.targetWorkspaceId,
              expectedDigest: staged.projection.v1Digest,
            }, { fsOps });
            if (check.verified) {
              applyFinalizedNamedSave(workingState, {
                workspaceId: staged.targetWorkspaceId,
                revisionId: staged.revisionId,
                stagedRecord: staged.stagedRecord,
                savedAt,
                capturedStoreRevision: staged.capturedStoreRevision,
                capturedActivationGeneration: staged.capturedActivationGeneration,
                preserveRecoveredInterruptedOutgoing: staged.preserveRecoveredInterruptedOutgoing,
              });
              return { commit: true, nextState: workingState, result: null };
            }
            if (check.reason === "missing" || check.reason === "digest_mismatch") {
              if (staged.previousRecord) {
                workingState.namedWorkspaces[staged.targetWorkspaceId] = staged.previousRecord;
              } else {
                delete workingState.namedWorkspaces[staged.targetWorkspaceId];
              }
              workingState.pendingNamedSave = null;
              return { commit: true, nextState: workingState, result: null };
            }
            // Unknown v1 write outcome (e.g. readFile failure): retain pendingNamedSave.
            return { commit: false, result: null };
          }

          if (staged.needsV1Removal) {
            const inspected = await inspectWebuiWorkspaces(workspacesFile, { fsOps });
            if (!inspected.ok) {
              // Unknown v1 removal outcome: retain pendingNamedSave for restart recovery.
              return { commit: false, result: null };
            }
            const stillInV1 = inspected.document.workspaces.some((item) => item.id === staged.targetWorkspaceId);
            if (!stillInV1) {
              applyFinalizedNamedSave(workingState, {
                workspaceId: staged.targetWorkspaceId,
                revisionId: staged.revisionId,
                stagedRecord: staged.stagedRecord,
                savedAt,
                capturedStoreRevision: staged.capturedStoreRevision,
                capturedActivationGeneration: staged.capturedActivationGeneration,
                preserveRecoveredInterruptedOutgoing: staged.preserveRecoveredInterruptedOutgoing,
              });
              return { commit: true, nextState: workingState, result: null };
            }
            if (staged.previousRecord) {
              workingState.namedWorkspaces[staged.targetWorkspaceId] = staged.previousRecord;
            } else {
              delete workingState.namedWorkspaces[staged.targetWorkspaceId];
            }
            workingState.pendingNamedSave = null;
            return { commit: true, nextState: workingState, result: null };
          }

          return { commit: false, result: null };
        }, { admitted: true }).catch(() => {});
        throw error;
      }

      // Phase 3: Finalize only this exact revision in the scoped store.
      return runSerializedWrite(async (workingState) => {
        if (workingState.pendingNamedSave?.revisionId !== staged.revisionId) {
          throw storeError(409, "NAMED_SAVE_CONFLICT", "Pending named workspace save was superseded");
        }
        applyFinalizedNamedSave(workingState, {
          workspaceId: staged.targetWorkspaceId,
          revisionId: staged.revisionId,
          stagedRecord: staged.stagedRecord,
          savedAt,
          capturedStoreRevision: staged.capturedStoreRevision,
          capturedActivationGeneration: staged.capturedActivationGeneration,
          preserveRecoveredInterruptedOutgoing: staged.preserveRecoveredInterruptedOutgoing,
        });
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
      }, { admitted: true });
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

    // Acquire storageFile lock before any v1 lock so pendingNamedSave is checked
    // against current disk state and staging writes from concurrent stores cannot race.
    return runSerializedWrite(async (workingState) => {
      if (workingState.pendingNamedSave?.workspaceId === targetId) {
        throw storeError(
          409,
          "NAMED_SAVE_IN_PROGRESS",
          "Cannot delete named workspace while a save for it is pending recovery",
          {
            workspaceId: targetId,
            revisionId: workingState.pendingNamedSave.revisionId,
            operation: workingState.pendingNamedSave.operation,
          },
        );
      }

      let deletedFromV1 = false;
      const scopedExisting = workingState.namedWorkspaces[targetId] || null;
      if (workspacesFile && (!scopedExisting || scopedExisting.v1Compatible === true)) {
        const removed = await deleteWebuiWorkspace(targetId, workspacesFile, { lockOptions: lockOptions() });
        deletedFromV1 = Boolean(removed);
      }

      const existedInScoped = Object.hasOwn(workingState.namedWorkspaces, targetId);
      if (!existedInScoped && !deletedFromV1) {
        return { commit: false, result: null };
      }
      if (existedInScoped) {
        delete workingState.namedWorkspaces[targetId];
      }
      if (workingState.activeWorkingCopy.sourceNamedWorkspaceId === targetId) {
        // Working copy stays completely intact, but is no longer backed by the deleted save.
        if (scopedExisting?.revisionId && workingState.activeWorkingCopy.loadedRevisionId === scopedExisting.revisionId) {
          workingState.activeWorkingCopy.loadedRevisionId = null;
        }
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
   * - Compares normalized outgoing open members, groups, active tab, draft hints
   *   (including content-free `localDraftsDirty`), records, and explicit clears
   *   against the actual named baseline.
   * - Checks storage limits before stopping any tabs.
   */
  async function stageWorkspaceSwitch(input = {}) {
    assertWritable();
    assertNoDraftData(input, "workspace switch request");
    const {
      targetKind = "named",
      targetId = null,
      targetRevisionId = null,
      outgoingContext = {},
      forceDiscardOutgoing = false,
      workspaceId = state.activeWorkspaceId,
      activationGeneration = state.activationGeneration,
    } = input;

    if (targetRevisionId !== null && targetRevisionId !== undefined && !isNonEmptyBoundedString(targetRevisionId, 128)) {
      throw storeError(400, "INVALID_REVISION_ID", "targetRevisionId must be a non-empty string");
    }
    if (outgoingContext !== undefined && (!outgoingContext || typeof outgoingContext !== "object" || Array.isArray(outgoingContext))) {
      throw storeError(400, "INVALID_OUTGOING_CONTEXT", "outgoingContext must be an object");
    }
    if (outgoingContext.hasLocalDraftsHint !== undefined && typeof outgoingContext.hasLocalDraftsHint !== "boolean") {
      throw storeError(400, "INVALID_DRAFT_HINT", "hasLocalDraftsHint must be a boolean");
    }
    if (outgoingContext.localDraftsDirty !== undefined && typeof outgoingContext.localDraftsDirty !== "boolean") {
      throw storeError(400, "INVALID_DRAFT_HINT", "localDraftsDirty must be a boolean");
    }

    const switchId = `sw-${randomUUID()}`;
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
          loadedOriginActivationGeneration: Number.isSafeInteger(draft.originActivationGeneration) && draft.originActivationGeneration >= 1
            ? draft.originActivationGeneration
            : null,
          legacyV1Only: false,
          hasLocalDraftsHint: draft.snapshot?.hasLocalDraftsHint === true,
          records: structuredClone(draft.snapshot?.records || {}),
          explicitClears: structuredClone(draft.snapshot?.explicitClears || {}),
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
            loadedOriginActivationGeneration: null,
            legacyV1Only: false,
            hasLocalDraftsHint: scopedNamed.snapshot?.hasLocalDraftsHint === true,
            records: structuredClone(scopedNamed.snapshot?.records || {}),
            explicitClears: structuredClone(scopedNamed.snapshot?.explicitClears || {}),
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
              loadedOriginActivationGeneration: null,
              legacyV1Only: false,
              hasLocalDraftsHint: scopedNamed.snapshot?.hasLocalDraftsHint === true,
              records: structuredClone(scopedNamed.snapshot?.records || {}),
              explicitClears: structuredClone(scopedNamed.snapshot?.explicitClears || {}),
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
          loadedOriginActivationGeneration: null,
          legacyV1Only: false,
          hasLocalDraftsHint: false,
          records: {},
          explicitClears: {},
          openMembers: [],
          groups: [],
          activeTabId: null,
        };
      } else {
        throw storeError(400, "INVALID_SWITCH_TARGET", `Unsupported switch targetKind ${JSON.stringify(targetKind)}`);
      }

      if (targetRevisionId && destination.revisionId !== targetRevisionId) {
        throw storeError(
          409,
          "WORKSPACE_REVISION_CONFLICT",
          "The selected workspace changed before it could be loaded; refresh and try again.",
          {
            expectedRevisionId: targetRevisionId,
            currentRevisionId: destination.revisionId ?? null,
          },
        );
      }

      // 2. Capture outgoing recovery data unless outgoing truly matches its saved named baseline.
      const wc = workingState.activeWorkingCopy;
      const effectiveOpenMembers = outgoingContext.openMembers !== undefined
        ? outgoingContext.openMembers
        : (wc.recoveredInterruptedOutgoing === true
            ? filterEligibleRecoveredOpenMembers(workingState, wc.openMembers)
            : wc.openMembers);
      const effectiveGroups = outgoingContext.groups !== undefined ? outgoingContext.groups : wc.groups;
      const effectiveActiveTabId = outgoingContext.activeTabId !== undefined ? outgoingContext.activeTabId : wc.activeTabId;
      const effectiveHasLocalDraftsHint = outgoingContext.hasLocalDraftsHint !== undefined
        ? outgoingContext.hasLocalDraftsHint
        : wc.hasLocalDraftsHint;

      const outgoingSnapshot = captureWorkspaceSnapshot({
        workingCopy: wc,
        openMembers: effectiveOpenMembers,
        groups: effectiveGroups,
        activeTabId: effectiveActiveTabId,
        hasLocalDraftsHint: effectiveHasLocalDraftsHint,
      });

      const namedBaseline = wc.sourceNamedWorkspaceId && wc.sourceNamedRevisionId
        && workingState.namedWorkspaces[wc.sourceNamedWorkspaceId]?.revisionId === wc.sourceNamedRevisionId
        ? workingState.namedWorkspaces[wc.sourceNamedWorkspaceId]
        : null;
      const backedByUnchangedNamed = Boolean(namedBaseline)
        && !wc.dirty
        && outgoingContext.localDraftsDirty !== true
        && snapshotsEqualForNamedBaseline(outgoingSnapshot, namedBaseline.snapshot, {
          liveToBaselineIdMap: wc.baselineMemberIdMap || null,
        });

      let stagedAutomaticDraft = null;
      if (!forceDiscardOutgoing && !backedByUnchangedNamed) {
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
            originActivationGeneration: workingState.activationGeneration,
            sourceNamedWorkspaceId: wc.sourceNamedWorkspaceId ?? null,
            sourceNamedRevisionId: wc.sourceNamedRevisionId ?? null,
            snapshot: outgoingSnapshot,
          };
        }
      }

      const outgoingName = typeof outgoingContext.name === "string" && outgoingContext.name.trim()
        ? outgoingContext.name.trim().slice(0, MAX_WORKSPACE_NAME_LENGTH)
        : null;
      workingState.pendingSwitch = {
        switchId,
        startedAt: timestamp,
        fromWorkspaceId: wc.workspaceId,
        fromActivationGeneration: workingState.activationGeneration,
        toTargetKind: targetKind,
        toTargetId: targetId ?? null,
        toRevisionId: destination.revisionId,
        stagedDestination: destination,
        outgoingSnapshot,
        forceDiscardOutgoing: forceDiscardOutgoing === true,
        ...(outgoingName ? { outgoingName } : {}),
        stagedAutomaticDraft,
        previousAutomaticDraft: workingState.automaticDraft ? structuredClone(workingState.automaticDraft) : null,
        phase: "staged",
      };

      // Validate post-commit record budget before allowing the caller to stop tabs.
      const simulatedPostCommit = structuredClone(workingState);
      simulatedPostCommit.activeWorkingCopy.records = structuredClone(destination.records);
      simulatedPostCommit.activeWorkingCopy.explicitClears = structuredClone(destination.explicitClears || {});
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
    }, {
      onReadError: async (disk) => {
        if (isPermanentDegradedCode(disk.code)) {
          enterDegraded(disk.code, disk.message);
          throw storeError(503, "STORE_READ_ONLY", `Sidebar store cannot be written (${disk.code}): ${disk.message}`, {
            degradedErrorCode: disk.code,
            recoverable: false,
          });
        }
        const retryDisk = await readDiskState();
        const rec = await reconcileSwitchOnDiskLocked(retryDisk, {
          switchId,
          phase: "stage",
          fromWorkspaceId: workspaceId,
          fromActivationGeneration: activationGeneration,
        }, { allowRollback: false });
        if (rec.outcome === "other_switch_in_progress") {
          throw storeError(409, "SWITCH_IN_PROGRESS", "A workspace switch is already staged");
        }
        if (rec.outcome === "degraded") {
          throw storeError(
            503,
            "STORE_READ_ONLY",
            `Workspace switch staging outcome is uncertain; storage recovery required (${rec.message})`,
            {
              degradedErrorCode: rec.code,
              uncertain: rec.recoverable === true,
              recoverable: rec.recoverable,
              originalErrorCode: disk.code || null,
            },
          );
        }
        throw storeError(503, disk.code || "READ_FAILED", disk.message, {
          recovered: true,
          recoveryResolution: rec.outcome,
        });
      },
      onPersistError: async (persistError, { outcome }) => {
        const disk = await readDiskState();
        const rec = await reconcileSwitchOnDiskLocked(disk, {
          switchId,
          phase: "stage",
          fromWorkspaceId: outcome?.result?.fromWorkspaceId || workspaceId,
          fromActivationGeneration: outcome?.result?.fromActivationGeneration || activationGeneration,
        }, { allowRollback: false });
        if (rec.outcome === "staged") {
          return { ...outcome.result, reconciledAfterError: true };
        }
        if (rec.outcome === "other_switch_in_progress") {
          throw storeError(409, "SWITCH_IN_PROGRESS", "A workspace switch is already staged");
        }
        if (rec.outcome === "degraded") {
          throw storeError(
            503,
            "STORE_READ_ONLY",
            `Workspace switch staging outcome is uncertain; storage recovery required (${rec.message})`,
            {
              degradedErrorCode: rec.code,
              uncertain: rec.recoverable === true,
              recoverable: rec.recoverable,
              originalErrorCode: persistError?.code || null,
            },
          );
        }
        throw persistError;
      },
    });
  }

  /**
   * Promotes verified exit-flushed outgoing open members and their transient
   * records inside an active staged workspace switch (updating activeWorkingCopy,
   * pendingSwitch.outgoingSnapshot, and pendingSwitch.stagedAutomaticDraft) and
   * persists atomically before commitWorkspaceSwitch or partial-failure abort.
   */
  async function promotePendingSwitchOutgoingMembers({ switchId, promotions = [] } = {}) {
    assertWritable();
    if (!isNonEmptyBoundedString(switchId, 128)) {
      throw storeError(400, "INVALID_SWITCH_ID", "switchId is required");
    }
    if (!Array.isArray(promotions) || promotions.length === 0) {
      return {
        ok: true,
        promoted: [],
        willSaveAutomaticDraft: Boolean(state.pendingSwitch?.stagedAutomaticDraft),
        stagedAutomaticDraft: automaticDraftSummary(state.pendingSwitch?.stagedAutomaticDraft || null),
        revision: state.revision,
      };
    }

    const normalizedPromotions = [];
    for (const item of promotions) {
      const tabId = typeof item?.tabId === "string" ? item.tabId.trim() : "";
      const transient = normalizeTransientIdentity(item?.transient);
      const saved = normalizeSavedIdentity(item?.saved);
      if (!tabId || !transient || !saved) continue;
      normalizedPromotions.push({ tabId, transient, saved });
    }
    if (normalizedPromotions.length === 0) {
      return {
        ok: true,
        promoted: [],
        willSaveAutomaticDraft: Boolean(state.pendingSwitch?.stagedAutomaticDraft),
        stagedAutomaticDraft: automaticDraftSummary(state.pendingSwitch?.stagedAutomaticDraft || null),
        revision: state.revision,
      };
    }

    const promoteRecordInScope = (scope, transientTarget, savedTarget, timestamp, { copyFromRecord = null } = {}) => {
      if (!scope || !isPlainObject(scope.records)) return null;
      const existingTransient = scope.records[transientTarget.key] || null;
      const existingSaved = scope.records[savedTarget.key] || null;
      const transientMatches = Boolean(existingTransient && transientIdentitiesMatch(existingTransient, transientTarget));
      if (!transientMatches && !copyFromRecord) {
        return existingSaved;
      }
      if (transientMatches) {
        delete scope.records[transientTarget.key];
      }
      const sourceRecord = transientMatches ? existingTransient : copyFromRecord;
      const nextRecord = existingSaved
        ? structuredClone(existingSaved)
        : createRecordFromTarget(savedTarget, timestamp);
      if (nextRecord.place === undefined && sourceRecord?.place !== undefined) {
        nextRecord.place = sourceRecord.place;
        nextRecord.mark = sourceRecord.mark ? { ...sourceRecord.mark } : null;
      }
      if (nextRecord.pinOrder === undefined && sourceRecord?.pinOrder !== undefined) {
        nextRecord.pinOrder = sourceRecord.pinOrder;
      }
      nextRecord.revision = Math.max(existingSaved?.revision ?? 0, sourceRecord?.revision ?? 0) + 1;
      nextRecord.updatedAt = timestamp;
      scope.records[savedTarget.key] = nextRecord;
      reconcileExplicitClearAfterMutation(scope, savedTarget.key, nextRecord);
      return nextRecord;
    };

    const promoteMemberInSnapshot = (snapshot, { tabId, transient, saved }, timestamp, promotedWorkingRecord) => {
      if (!snapshot || typeof snapshot !== "object") return false;
      let changed = false;
      if (Array.isArray(snapshot.openMembers)) {
        for (let i = 0; i < snapshot.openMembers.length; i += 1) {
          const member = snapshot.openMembers[i];
          if (!member || member.id !== tabId) continue;
          if (member.legacyPathOnly === true) continue;
          if (member.sessionFile && member.sessionId) continue;
          if (member.liveToken !== transient.token) continue;
          snapshot.openMembers[i] = {
            ...member,
            sessionFile: saved.path,
            sessionId: saved.sessionId,
            conversationStarted: true,
            // Preserve the verified pre-stop liveToken so restored saved tabs
            // maintain private browser composer continuity without path-only binding.
            liveToken: transient.token,
          };
          changed = true;
        }
      }
      if (Array.isArray(snapshot.openMemberKeys)) {
        const nextKeys = [];
        const seen = new Set();
        for (const key of snapshot.openMemberKeys) {
          const mapped = key === transient.key ? saved.key : key;
          if (!seen.has(mapped)) {
            seen.add(mapped);
            nextKeys.push(mapped);
          }
          if (mapped !== key) changed = true;
        }
        snapshot.openMemberKeys = nextKeys;
      }
      const snapshotHadTransient = Boolean(
        snapshot.records?.[transient.key] && transientIdentitiesMatch(snapshot.records[transient.key], transient),
      );
      const shouldCopyWorkingRecord = Boolean(
        !snapshotHadTransient
        && promotedWorkingRecord
        && (promotedWorkingRecord.place === "top"
          || (Number.isSafeInteger(promotedWorkingRecord.pinOrder) && promotedWorkingRecord.pinOrder > 0)),
      );
      if (snapshotHadTransient || shouldCopyWorkingRecord) {
        promoteRecordInScope(snapshot, transient, saved, timestamp, {
          copyFromRecord: shouldCopyWorkingRecord ? promotedWorkingRecord : null,
        });
        changed = true;
      }
      return changed;
    };

    const promotionId = `promo-${randomUUID()}`;
    let promoteContext = {
      switchId,
      phase: "promote",
      promotionId,
      fromWorkspaceId: state.pendingSwitch?.switchId === switchId ? state.pendingSwitch.fromWorkspaceId : state.activeWorkspaceId,
      fromActivationGeneration: state.pendingSwitch?.switchId === switchId ? state.pendingSwitch.fromActivationGeneration : state.activationGeneration,
    };
    return runSerializedWrite(async (workingState) => {
      const pending = workingState.pendingSwitch;
      if (!pending || pending.switchId !== switchId) {
        throw storeError(409, "SWITCH_NOT_FOUND", "No matching staged workspace switch found");
      }
      promoteContext = {
        switchId,
        phase: "promote",
        promotionId,
        fromWorkspaceId: pending.fromWorkspaceId,
        fromActivationGeneration: pending.fromActivationGeneration,
      };
      assertEnvelopeContext({
        boot: bootIdentity,
        catalogId,
        workspaceId: pending.fromWorkspaceId,
        activationGeneration: pending.fromActivationGeneration,
      }, workingState, {
        requireBoot: false,
        requireCatalog: false,
      });

      const wc = workingState.activeWorkingCopy;
      const timestamp = nowIso(now);
      const aliasesToRemember = [];
      const applied = [];
      let mutated = false;

      for (const { tabId, transient, saved } of normalizedPromotions) {
        const wcHadTransient = Boolean(wc.records[transient.key] && transientIdentitiesMatch(wc.records[transient.key], transient));
        const promotedWcRecord = wcHadTransient
          ? promoteRecordInScope(wc, transient, saved, timestamp)
          : (wc.records[saved.key] || null);
        if (wcHadTransient) {
          wc.dirty = true;
          wc.updatedAt = timestamp;
          mutated = true;
        }
        if (Array.isArray(wc.openMembers)) {
          for (let i = 0; i < wc.openMembers.length; i += 1) {
            const member = wc.openMembers[i];
            if (!member || member.id !== tabId || member.legacyPathOnly === true) continue;
            if (member.sessionFile && member.sessionId) continue;
            if (member.liveToken !== transient.token) continue;
            wc.openMembers[i] = {
              ...member,
              sessionFile: saved.path,
              sessionId: saved.sessionId,
              conversationStarted: true,
              liveToken: transient.token,
            };
            mutated = true;
          }
        }

        const outgoingChanged = pending.outgoingSnapshot
          ? promoteMemberInSnapshot(pending.outgoingSnapshot, { tabId, transient, saved }, timestamp, promotedWcRecord)
          : false;
        const draftChanged = pending.stagedAutomaticDraft?.snapshot
          ? promoteMemberInSnapshot(pending.stagedAutomaticDraft.snapshot, { tabId, transient, saved }, timestamp, promotedWcRecord)
          : false;

        if (wcHadTransient || outgoingChanged || draftChanged) {
          mutated = true;
          applied.push({
            tabId,
            previousToken: transient.token,
            saved: { kind: "saved", path: saved.path, sessionId: saved.sessionId },
          });
          aliasesToRemember.push([transient.token, {
            savedKey: saved.key,
            sessionId: saved.sessionId,
            path: saved.path,
            pathKey: saved.pathKey,
            workspaceId: workingState.activeWorkspaceId,
            activationGeneration: workingState.activationGeneration,
          }]);
        }
      }

      // If outgoing previously matched its named baseline (so stagedAutomaticDraft was null)
      // but an exit-flushed promotion changed it, stage the promoted outgoing draft now
      // unless the caller explicitly discarded outgoing.
      if (mutated && !pending.stagedAutomaticDraft && !pending.forceDiscardOutgoing && pending.outgoingSnapshot) {
        const namedBaseline = wc.sourceNamedWorkspaceId && wc.sourceNamedRevisionId
          && workingState.namedWorkspaces[wc.sourceNamedWorkspaceId]?.revisionId === wc.sourceNamedRevisionId
          ? workingState.namedWorkspaces[wc.sourceNamedWorkspaceId]
          : null;
        const stillMatchesNamed = Boolean(namedBaseline)
          && !wc.dirty
          && snapshotsEqualForNamedBaseline(pending.outgoingSnapshot, namedBaseline.snapshot, {
            liveToBaselineIdMap: wc.baselineMemberIdMap || null,
          });
        if (!stillMatchesNamed && isSaveableWorkspaceSnapshot(pending.outgoingSnapshot)) {
          const fallbackLabel = pending.outgoingName
            || `Automatic draft ${timestamp.slice(0, 16).replace("T", " ")}`;
          pending.stagedAutomaticDraft = {
            slotId: "automatic_draft",
            revisionId: `draft-${randomUUID()}`,
            savedAt: timestamp,
            name: fallbackLabel,
            originWorkspaceId: wc.workspaceId,
            originActivationGeneration: workingState.activationGeneration,
            sourceNamedWorkspaceId: wc.sourceNamedWorkspaceId ?? null,
            sourceNamedRevisionId: wc.sourceNamedRevisionId ?? null,
            snapshot: structuredClone(pending.outgoingSnapshot),
          };
        }
      }

      if (!mutated) {
        return {
          commit: false,
          result: {
            ok: true,
            promoted: [],
            willSaveAutomaticDraft: Boolean(pending.stagedAutomaticDraft),
            stagedAutomaticDraft: automaticDraftSummary(pending.stagedAutomaticDraft),
            revision: workingState.revision,
          },
        };
      }

      const simulatedPostCommit = structuredClone(workingState);
      simulatedPostCommit.activeWorkingCopy.records = structuredClone(pending.stagedDestination.records);
      simulatedPostCommit.activeWorkingCopy.explicitClears = structuredClone(pending.stagedDestination.explicitClears || {});
      if (pending.stagedAutomaticDraft) simulatedPostCommit.automaticDraft = pending.stagedAutomaticDraft;
      simulatedPostCommit.pendingSwitch = null;
      if (countDistinctRecords(simulatedPostCommit) > maxStoreRecords) {
        throw storeError(507, "STORAGE_LIMIT_EXCEEDED", `Sidebar store record limit (${maxStoreRecords}) reached`);
      }

      pending.lastPromotionId = promotionId;
      workingState.revision += 1;
      return {
        commit: true,
        nextState: workingState,
        onCommitted: () => {
          for (const [token, alias] of aliasesToRemember) {
            rememberBounded(promotedTransients, token, alias, MAX_PROMOTION_ALIASES);
          }
        },
        result: {
          ok: true,
          promoted: applied,
          willSaveAutomaticDraft: Boolean(pending.stagedAutomaticDraft),
          stagedAutomaticDraft: automaticDraftSummary(pending.stagedAutomaticDraft),
          revision: workingState.revision,
        },
      };
    }, {
      onReadError: async (disk) => {
        if (isPermanentDegradedCode(disk.code)) {
          enterDegraded(disk.code, disk.message);
          throw storeError(503, "STORE_READ_ONLY", `Sidebar store cannot be written (${disk.code}): ${disk.message}`, {
            degradedErrorCode: disk.code,
            recoverable: false,
          });
        }
        const retryDisk = await readDiskState();
        const rec = await reconcileSwitchOnDiskLocked(retryDisk, promoteContext, { allowRollback: false });
        if (rec.outcome === "superseded") {
          throw storeError(409, "SWITCH_NOT_FOUND", "Staged workspace switch was superseded");
        }
        if (rec.outcome === "degraded") {
          throw storeError(
            503,
            "STORE_READ_ONLY",
            `Workspace switch promotion outcome is uncertain; storage recovery required (${rec.message})`,
            {
              degradedErrorCode: rec.code,
              uncertain: rec.recoverable === true,
              recoverable: rec.recoverable,
              originalErrorCode: disk.code || null,
            },
          );
        }
        throw storeError(503, disk.code || "READ_FAILED", disk.message);
      },
      onPersistError: async (persistError, { outcome }) => {
        const disk = await readDiskState();
        const rec = await reconcileSwitchOnDiskLocked(disk, promoteContext, { allowRollback: false });
        if (rec.outcome === "promoted") {
          outcome?.onCommitted?.();
          return { ...outcome.result, reconciledAfterError: true };
        }
        if (rec.outcome === "superseded") {
          throw storeError(409, "SWITCH_NOT_FOUND", "Staged workspace switch was superseded");
        }
        if (rec.outcome === "degraded") {
          throw storeError(
            503,
            "STORE_READ_ONLY",
            `Workspace switch promotion outcome is uncertain; storage recovery required (${rec.message})`,
            {
              degradedErrorCode: rec.code,
              uncertain: rec.recoverable === true,
              recoverable: rec.recoverable,
              originalErrorCode: persistError?.code || null,
            },
          );
        }
        throw persistError;
      },
    });
  }

  /**
   * Commits a staged workspace switch in ONE atomic replacement: updates active
   * workspace pointer, increments activationGeneration (including A -> B -> A),
   * replaces the automatic draft slot if staged, records durable commit identity,
   * and clears pendingSwitch (§7a). Reconciles uncertain write errors under lock.
   */
  async function commitWorkspaceSwitch(switchId) {
    assertWritable();
    if (!isNonEmptyBoundedString(switchId, 128)) {
      throw storeError(400, "INVALID_SWITCH_ID", "switchId is required");
    }

    return runAdmittedOperation(async () => {
      let switchContext = {
        switchId,
        phase: "commit",
        fromWorkspaceId: state.pendingSwitch?.switchId === switchId ? state.pendingSwitch.fromWorkspaceId : state.activeWorkspaceId,
        fromActivationGeneration: state.pendingSwitch?.switchId === switchId ? state.pendingSwitch.fromActivationGeneration : state.activationGeneration,
        destination: state.pendingSwitch?.switchId === switchId ? structuredClone(state.pendingSwitch.stagedDestination) : null,
        expectedCommit: state.pendingSwitch?.switchId === switchId
          ? {
              workspaceId: state.pendingSwitch.stagedDestination.workspaceId,
              activationGeneration: state.activationGeneration + 1,
            }
          : null,
      };

      const handleCommitReconcileOutcome = (rec, causeError) => {
        if (rec.outcome === "committed") {
          return buildCommitSwitchResult(rec.state, {
            switchId,
            destination: switchContext.destination,
            reconciledAfterError: true,
          });
        }
        if (rec.outcome === "committed_superseded" || rec.outcome === "superseded") {
          throw storeError(
            409,
            "STALE_ACTIVATION",
            "Workspace switch was superseded by a newer activation; refresh workspace state",
            { reconciled: true, resolution: rec.outcome },
          );
        }
        if (rec.outcome === "other_switch_in_progress") {
          throw storeError(409, "SWITCH_IN_PROGRESS", "Another workspace switch is staged");
        }
        if (rec.outcome === "rolled_back") {
          throw storeError(
            causeError?.statusCode || 500,
            causeError?.code || "SWITCH_COMMIT_FAILED",
            causeError instanceof Error ? causeError.message : String(causeError),
            {
              recovered: true,
              recoveryResolution: "rolled_back_to_source",
              recoveryReport: rec.report,
              savedAutomaticDraft: Boolean(rec.report?.savedRecoveredAutomaticDraft),
            },
          );
        }
        if (rec.outcome === "already_cleared") {
          throw storeError(
            causeError?.statusCode || 500,
            causeError?.code || "SWITCH_COMMIT_FAILED",
            causeError instanceof Error ? causeError.message : String(causeError),
            {
              recovered: true,
              recoveryResolution: "already_cleared",
              savedAutomaticDraft: false,
            },
          );
        }
        throw storeError(
          503,
          "STORE_READ_ONLY",
          `Workspace switch outcome is uncertain; storage recovery required (${rec.message})`,
          {
            degradedErrorCode: rec.code,
            uncertain: rec.recoverable === true,
            recoverable: rec.recoverable,
            originalErrorCode: causeError?.code || null,
          },
        );
      };

      const commitRollbackOptions = {
        recoverOutgoing: true,
        preserveStagedAutomaticDraft: true,
        bumpActivationGeneration: true,
        bumpRevisionOnClear: true,
      };

      await testHooks.beforeSwitchCommit?.(switchId);

      try {
        return await runSerializedWrite(async (workingState) => {
          const pending = workingState.pendingSwitch;
          if (!pending || pending.switchId !== switchId) {
            throw storeError(409, "SWITCH_NOT_FOUND", "No matching staged workspace switch found");
          }

          const timestamp = nowIso(now);
          const dest = pending.stagedDestination;
          const nextWorkspaceId = dest.workspaceId;
          const nextGeneration = workingState.activationGeneration + 1;
          const nextRevision = workingState.revision + 1;

          const loadedRevisionId = dest.revisionId ?? null;
          const loadedOriginActivationGeneration = dest.targetKind === "automatic_draft"
            && Number.isSafeInteger(dest.loadedOriginActivationGeneration)
            && dest.loadedOriginActivationGeneration >= 1
            ? dest.loadedOriginActivationGeneration
            : null;

          switchContext = {
            switchId,
            phase: "commit",
            fromWorkspaceId: pending.fromWorkspaceId,
            fromActivationGeneration: pending.fromActivationGeneration,
            destination: structuredClone(dest),
            expectedCommit: {
              workspaceId: nextWorkspaceId,
              activationGeneration: nextGeneration,
              revision: nextRevision,
            },
          };

          workingState.activeWorkspaceId = nextWorkspaceId;
          workingState.activationGeneration = nextGeneration;
          workingState.activeWorkingCopy = {
            workspaceId: nextWorkspaceId,
            createdAt: dest.savedAt || timestamp,
            updatedAt: timestamp,
            sourceNamedWorkspaceId: dest.sourceNamedWorkspaceId ?? null,
            sourceNamedRevisionId: dest.sourceNamedRevisionId ?? null,
            loadedRevisionId,
            loadedOriginActivationGeneration,
            dirty: false,
            hasLocalDraftsHint: dest.hasLocalDraftsHint === true,
            records: structuredClone(dest.records || {}),
            explicitClears: structuredClone(dest.explicitClears || {}),
            openMembers: structuredClone(dest.openMembers || []),
            groups: structuredClone(dest.groups || []),
            activeTabId: dest.activeTabId ?? null,
            baselineMemberIdMap: {},
          };
          if (pending.stagedAutomaticDraft) {
            workingState.automaticDraft = pending.stagedAutomaticDraft;
          }
          workingState.pendingSwitch = null;
          workingState.revision = nextRevision;
          workingState.lastCommittedSwitch = {
            switchId,
            fromWorkspaceId: pending.fromWorkspaceId,
            fromActivationGeneration: pending.fromActivationGeneration,
            workspaceId: nextWorkspaceId,
            activationGeneration: nextGeneration,
            revision: nextRevision,
            committedAt: timestamp,
            savedAutomaticDraft: Boolean(pending.stagedAutomaticDraft),
            automaticDraftRevisionId: pending.stagedAutomaticDraft?.revisionId ?? null,
          };

          return {
            commit: true,
            nextState: workingState,
            onCommitted: () => {
              // Invalidate all prior Undo tickets ONLY after the activation change commits.
              retireAllUndoTickets();
            },
            result: buildCommitSwitchResult(workingState, { switchId, destination: dest }),
          };
        }, {
          admitted: true,
          onReadError: async (disk) => {
            if (isPermanentDegradedCode(disk.code)) {
              enterDegraded(disk.code, disk.message);
              throw storeError(503, "STORE_READ_ONLY", `Sidebar store cannot be written (${disk.code}): ${disk.message}`, {
                degradedErrorCode: disk.code,
                recoverable: false,
              });
            }
            const retryDisk = await readDiskState();
            const rec = await reconcileSwitchOnDiskLocked(retryDisk, switchContext, {
              allowRollback: true,
              rollbackOptions: commitRollbackOptions,
            });
            const readErr = storeError(503, disk.code || "READ_FAILED", disk.message);
            return handleCommitReconcileOutcome(rec, readErr);
          },
          onPersistError: async (persistError) => {
            const disk = await readDiskState();
            const rec = await reconcileSwitchOnDiskLocked(disk, switchContext, {
              allowRollback: true,
              rollbackOptions: commitRollbackOptions,
            });
            return handleCommitReconcileOutcome(rec, persistError);
          },
        });
      } catch (error) {
        if (error?.code === "SIMULATED_CRASH") throw error;
        const bypassReadOnly = error?.code === "STORE_READ_ONLY"
          && (
            error?.recoverable === false
            || isPermanentDegradedCode(error?.degradedErrorCode)
            || error?.degradedErrorCode !== "READ_FAILED"
            || state.pendingSwitch?.switchId !== switchId
          );
        if (
          error?.recovered === true
          || error?.uncertain === true
          || error?.reconciled === true
          || error?.code === "SWITCH_NOT_FOUND"
          || error?.code === "INVALID_SWITCH_ID"
          || error?.code === "STALE_ACTIVATION"
          || bypassReadOnly
          || error?.code === "SWITCH_IN_PROGRESS"
        ) {
          throw error;
        }
        // Pre-lock or lock-timeout failure while pendingSwitch may still be on disk:
        // reconcile under lock or enter recoverable degraded mode.
        const rec = await recoverPendingSwitch(switchContext);
        if (rec.ok && rec.resolution === "committed" && rec.commitResult) {
          return rec.commitResult;
        }
        if (rec.ok && rec.resolution === "rolled_back_to_source") {
          throw storeError(
            error?.statusCode || 500,
            error?.code || "SWITCH_COMMIT_FAILED",
            error instanceof Error ? error.message : String(error),
            {
              recovered: true,
              recoveryResolution: "rolled_back_to_source",
              recoveryReport: rec.report,
              savedAutomaticDraft: Boolean(rec.savedAutomaticDraft),
            },
          );
        }
        if (!rec.ok) {
          throw storeError(
            503,
            "STORE_READ_ONLY",
            `Workspace switch outcome is uncertain; storage recovery required (${rec.message})`,
            {
              degradedErrorCode: rec.code,
              uncertain: true,
              recoverable: rec.recoverable,
              originalErrorCode: error?.code || null,
            },
          );
        }
        throw error;
      }
    });
  }

  /**
   * Rebinds restored unsaved transient tabs and persists the verified
   * `liveTabId -> baselineMemberId` mapping for an active workspace activation
   * without marking the restored workspace dirty.
   */
  async function reconcileRestoredWorkspaceMembers({
    workspaceId,
    activationGeneration,
    transientBindings = [],
    liveToBaselineIdMap = {},
  } = {}) {
    assertWritable();
    return runSerializedWrite(async (workingState) => {
      assertEnvelopeContext({
        boot: bootIdentity,
        catalogId,
        workspaceId: workspaceId ?? workingState.activeWorkspaceId,
        activationGeneration: activationGeneration ?? workingState.activationGeneration,
      }, workingState, {
        requireBoot: false,
        requireCatalog: false,
      });

      const wc = workingState.activeWorkingCopy;
      const timestamp = nowIso(now);
      let recordsChanged = false;
      const rebound = [];

      for (const binding of Array.isArray(transientBindings) ? transientBindings : []) {
        const token = typeof binding?.token === "string" ? binding.token.trim() : "";
        if (!token) continue;
        const key = transientIdentityKey(token);
        const existing = wc.records[key];
        if (!existing || existing.kind !== "transient") continue;
        const nextTransient = normalizeTransientIdentity({
          kind: "transient",
          token,
          boot: bootIdentity,
          tabId: binding.tabId,
          createdAt: binding.createdAt,
          generation: binding.generation ?? existing.generation,
        });
        if (!nextTransient) continue;
        if (
          existing.boot === nextTransient.boot
          && existing.tabId === nextTransient.tabId
          && existing.createdAt === nextTransient.createdAt
          && existing.generation === nextTransient.generation
        ) {
          continue;
        }
        existing.boot = nextTransient.boot;
        existing.tabId = nextTransient.tabId;
        existing.createdAt = nextTransient.createdAt;
        existing.generation = nextTransient.generation;
        existing.updatedAt = timestamp;
        rebound.push(token);
        recordsChanged = true;
      }

      const sanitizedMap = {};
      if (isPlainObject(liveToBaselineIdMap)) {
        for (const [liveId, baseId] of Object.entries(liveToBaselineIdMap)) {
          if (isNonEmptyBoundedString(liveId, 128) && /^[A-Za-z0-9._:-]+$/.test(liveId)
            && isNonEmptyBoundedString(baseId, 128) && /^[A-Za-z0-9._:-]+$/.test(baseId)) {
            sanitizedMap[liveId] = baseId;
          }
        }
      }
      const prevMapJson = JSON.stringify(wc.baselineMemberIdMap || {});
      const nextMapJson = JSON.stringify(sanitizedMap);
      const mapChanged = prevMapJson !== nextMapJson;
      if (mapChanged) {
        wc.baselineMemberIdMap = sanitizedMap;
      }

      if (!recordsChanged && !mapChanged) {
        return {
          commit: false,
          result: { ok: true, revision: workingState.revision, rebound },
        };
      }
      if (recordsChanged) {
        workingState.revision += 1;
        wc.updatedAt = timestamp;
      }
      return {
        commit: true,
        nextState: workingState,
        result: { ok: true, revision: workingState.revision, rebound },
      };
    }, {
      onPersistError: async (persistError) => {
        const disk = await readDiskState();
        if (disk.ok && !disk.missing) {
          state = structuredClone(disk.state);
          loaded = true;
        }
        throw persistError;
      },
    });
  }

  /**
   * Aborts a staged workspace switch using the shared rollback rule (§7a).
   * When `preserveStagedAutomaticDraft` is true (partial stop failure on a
   * non-draft target), preserves the staged outgoing draft without ever
   * overwriting a selected automatic draft that failed to load.
   */
  async function abortWorkspaceSwitch(switchId, {
    preserveStagedAutomaticDraft = false,
    recoverOutgoing = false,
    bumpActivationGeneration = false,
  } = {}) {
    assertWritable();
    if (!isNonEmptyBoundedString(switchId, 128)) {
      throw storeError(400, "INVALID_SWITCH_ID", "switchId is required");
    }
    const abortContext = {
      switchId,
      phase: "abort",
      preserveStagedAutomaticDraft: preserveStagedAutomaticDraft === true,
      recoverOutgoing: recoverOutgoing === true,
      bumpActivationGeneration: bumpActivationGeneration === true,
    };
    const abortRollbackOptions = {
      recoverOutgoing: recoverOutgoing === true,
      preserveStagedAutomaticDraft: preserveStagedAutomaticDraft === true,
      bumpActivationGeneration: bumpActivationGeneration === true,
      bumpRevisionOnClear: false,
    };
    try {
      const handleAbortReconcileOutcome = (rec, causeError, outcome = null) => {
        if (rec.outcome === "aborted") {
          if (bumpActivationGeneration === true) {
            retireAllUndoTickets();
          }
          return {
            ok: true,
            aborted: true,
            reconciledAfterError: true,
            savedAutomaticDraft: Boolean(outcome?.result?.savedAutomaticDraft && rec.state.automaticDraft),
            recoveredOutgoingSnapshot: Boolean(outcome?.result?.recoveredOutgoingSnapshot),
            workspaceId: rec.state.activeWorkspaceId,
            activationGeneration: rec.state.activationGeneration,
            automaticDraft: automaticDraftSummary(rec.state.automaticDraft),
          };
        }
        if (rec.outcome === "rolled_back") {
          return {
            ok: true,
            aborted: true,
            reconciledAfterError: true,
            savedAutomaticDraft: Boolean(rec.report?.savedRecoveredAutomaticDraft),
            recoveredOutgoingSnapshot: Boolean(rec.report?.recoveredOutgoingSnapshot),
            workspaceId: rec.state.activeWorkspaceId,
            activationGeneration: rec.state.activationGeneration,
            automaticDraft: automaticDraftSummary(rec.state.automaticDraft),
          };
        }
        throw storeError(
          503,
          "STORE_READ_ONLY",
          `Workspace switch abort outcome is uncertain; storage recovery required (${rec.message})`,
          {
            degradedErrorCode: rec.code,
            uncertain: rec.recoverable === true,
            recoverable: rec.recoverable,
            originalErrorCode: causeError?.code || null,
          },
        );
      };
      return await runSerializedWrite(async (workingState) => {
        const pending = workingState.pendingSwitch;
        if (!pending || pending.switchId !== switchId) {
          return {
            commit: false,
            result: {
              ok: true,
              aborted: false,
              savedAutomaticDraft: false,
              workspaceId: workingState.activeWorkspaceId,
              activationGeneration: workingState.activationGeneration,
              automaticDraft: automaticDraftSummary(workingState.automaticDraft),
            },
          };
        }
        const report = applyPendingSwitchRollback(workingState, abortRollbackOptions);
        return {
          commit: true,
          nextState: workingState,
          onCommitted: () => {
            if (bumpActivationGeneration === true) {
              retireAllUndoTickets();
            }
          },
          result: {
            ok: true,
            aborted: true,
            savedAutomaticDraft: Boolean(report?.savedRecoveredAutomaticDraft),
            recoveredOutgoingSnapshot: Boolean(report?.recoveredOutgoingSnapshot),
            workspaceId: workingState.activeWorkspaceId,
            activationGeneration: workingState.activationGeneration,
            automaticDraft: automaticDraftSummary(workingState.automaticDraft),
          },
        };
      }, {
        onReadError: async (disk) => {
          if (isPermanentDegradedCode(disk.code)) {
            enterDegraded(disk.code, disk.message);
            throw storeError(503, "STORE_READ_ONLY", `Sidebar store cannot be written (${disk.code}): ${disk.message}`, {
              degradedErrorCode: disk.code,
              recoverable: false,
            });
          }
          const retryDisk = await readDiskState();
          const rec = await reconcileSwitchOnDiskLocked(retryDisk, abortContext, {
            allowRollback: true,
            rollbackOptions: abortRollbackOptions,
          });
          return handleAbortReconcileOutcome(rec, storeError(503, disk.code || "READ_FAILED", disk.message));
        },
        onPersistError: async (persistError, { outcome }) => {
          const disk = await readDiskState();
          const rec = await reconcileSwitchOnDiskLocked(disk, abortContext, {
            allowRollback: true,
            rollbackOptions: abortRollbackOptions,
          });
          return handleAbortReconcileOutcome(rec, persistError, outcome);
        },
      });
    } catch (error) {
      const bypassReadOnly = error?.code === "STORE_READ_ONLY"
        && (
          error?.recoverable === false
          || isPermanentDegradedCode(error?.degradedErrorCode)
          || error?.degradedErrorCode !== "READ_FAILED"
          || state.pendingSwitch?.switchId !== switchId
        );
      if (error?.uncertain === true || bypassReadOnly || error?.code === "INVALID_SWITCH_ID") {
        throw error;
      }
      const rec = await recoverPendingSwitch(abortContext);
      if (rec.ok && (rec.resolution === "rolled_back_to_source" || rec.resolution === "aborted" || rec.resolution === "already_cleared")) {
        return {
          ok: true,
          aborted: true,
          reconciledAfterError: true,
          savedAutomaticDraft: Boolean(rec.savedAutomaticDraft),
          workspaceId: rec.workspaceId,
          activationGeneration: rec.activationGeneration,
          automaticDraft: automaticDraftSummary(state.automaticDraft),
        };
      }
      throw storeError(
        503,
        "STORE_READ_ONLY",
        `Workspace switch abort outcome is uncertain; storage recovery required (${rec.message || (error instanceof Error ? error.message : String(error))})`,
        {
          degradedErrorCode: rec.code || "SWITCH_RECOVERY_REQUIRED",
          uncertain: true,
          recoverable: rec.recoverable !== false,
          originalErrorCode: error?.code || null,
        },
      );
    }
  }

  /**
   * Stops accepting new writes, drains accepted in-flight writes (including
   * queued writes and multi-stage saves), reports any failures accurately, and
   * flushes any verified final first-save promotions within a bounded deadline (§6).
   */
  async function beginShutdown({ deadlineMs = 3_000, finalPromotions = [] } = {}) {
    acceptingWrites = false;
    const deadline = now() + Math.max(0, deadlineMs);
    shutdownDeadline = shutdownDeadline === null ? deadline : Math.min(shutdownDeadline, deadline);
    const errors = [];
    let drained = true;

    const pending = [...admittedOperations];
    if (pending.length > 0) {
      const remaining = deadline - now();
      if (remaining <= 0) {
        drained = false;
      } else {
        let timer = null;
        try {
          const waitResult = await Promise.race([
            Promise.allSettled(pending).then((settled) => ({ status: "drained", settled })),
            new Promise((resolve) => {
              timer = setTimeout(() => resolve({ status: "timeout", settled: [] }), remaining);
              timer.unref?.();
            }),
          ]);
          if (waitResult.status === "timeout") {
            drained = false;
          } else {
            for (const entry of waitResult.settled) {
              if (entry.status === "rejected") {
                errors.push(entry.reason);
              }
            }
          }
        } finally {
          if (timer !== null) clearTimeout(timer);
        }
      }
    }

    let promotedCount = 0;
    let timedOut = !drained;
    if (drained && !degraded && Array.isArray(finalPromotions) && finalPromotions.length > 0) {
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
    getAutomaticDraftSummary,
    getActiveWorkspaceLayout,
    evaluateRecoveredMemberEligibility,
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
    validateUndoReopenSync,
    commitUndoReopen,
    retireDeletedConversation,
    retryPendingRetirements,
    listAllWorkspaces,
    saveNamedWorkspace,
    deleteNamedWorkspace,
    stageWorkspaceSwitch,
    promotePendingSwitchOutgoingMembers,
    commitWorkspaceSwitch,
    reconcileRestoredWorkspaceMembers,
    abortWorkspaceSwitch,
    recoverPendingSwitch,
    needsSwitchRecovery,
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
