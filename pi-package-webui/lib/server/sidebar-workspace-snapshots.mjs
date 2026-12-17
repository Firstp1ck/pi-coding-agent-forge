import {
  WEBUI_WORKSPACE_TAB_LIMIT,
  computeWorkspaceV1Digest,
  isLegacyPathOnlyDescriptor,
  isV1RepresentableWorkspace,
  normalizeWorkspaceGroups,
  normalizeWorkspaceTabDescriptor,
} from "../webui-workspaces.mjs";
import {
  assertNoDraftData,
  canonicalizePathForIdentity,
  durableIdentityKey,
  normalizeSavedIdentity,
  transientIdentityKey,
} from "./sidebar-identity.mjs";

function recordKeyForOpenMember(member) {
  if (!member || typeof member !== "object") return null;
  if (member.sessionFile && member.sessionId) {
    const saved = normalizeSavedIdentity({
      kind: "saved",
      path: member.sessionFile,
      sessionId: member.sessionId,
    });
    if (saved) return saved.key;
  }
  const token = typeof member.liveToken === "string"
    ? member.liveToken.trim()
    : typeof member.transientToken === "string"
      ? member.transientToken.trim()
      : "";
  if (token) return transientIdentityKey(token);
  return null;
}

/**
 * Normalizes an open member descriptor for scoped workspace snapshots without
 * truncating past the v1 30-tab limit.
 */
export function normalizeScopedOpenMember(value, seenIds = new Set()) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  assertNoDraftData(value, "workspace open member");
  const base = normalizeWorkspaceTabDescriptor(value, seenIds);
  if (!base) return null;
  const liveToken = typeof value.liveToken === "string" && value.liveToken.trim()
    ? value.liveToken.trim().slice(0, 512)
    : undefined;
  return {
    ...base,
    ...(liveToken !== undefined ? { liveToken } : {}),
  };
}

/**
 * Captures the outgoing workspace snapshot from the active working copy and
 * server-confirmed open members:
 * - Includes all Unsettled rows (both open and saved-only) and all pins in order.
 * - Includes Working and pending-input terminals in the active set.
 * - Excludes unpinned Settled terminals and never copies unpinned Settled history.
 * - Accepts only a boolean `hasLocalDraftsHint` (never stores draft text or refs).
 * - Preserves all open members without 30-tab truncation.
 */
export function captureWorkspaceSnapshot({
  workingCopy,
  openMembers = [],
  groups = [],
  activeTabId = null,
  hasLocalDraftsHint = false,
} = {}) {
  assertNoDraftData({ openMembers, groups, activeTabId }, "workspace snapshot");
  if (typeof hasLocalDraftsHint !== "boolean") {
    throw Object.assign(new TypeError("hasLocalDraftsHint must be a boolean"), {
      code: "INVALID_DRAFT_HINT",
      statusCode: 400,
    });
  }

  const workingRecords = workingCopy?.records || {};
  const seenTabIds = new Set();
  const capturedOpenMembers = [];
  const capturedOpenKeys = new Set();

  for (const rawMember of Array.isArray(openMembers) ? openMembers : []) {
    assertNoDraftData(rawMember, "workspace open member");
    const memberKey = recordKeyForOpenMember(rawMember);
    const existingRecord = memberKey ? workingRecords[memberKey] : null;
    const isWorkingOrInput = rawMember?.working === true || rawMember?.pendingInput === true;
    const isPinned = Number.isSafeInteger(existingRecord?.pinOrder) && existingRecord.pinOrder > 0;
    const isUnpinnedSettled = !isWorkingOrInput && existingRecord?.place === "settled" && !isPinned;
    if (isUnpinnedSettled) continue;

    const normalized = normalizeScopedOpenMember(rawMember, seenTabIds);
    if (!normalized) continue;
    capturedOpenMembers.push(normalized);
    if (memberKey) capturedOpenKeys.add(memberKey);
  }

  const retainedTabIds = new Set(capturedOpenMembers.map((member) => member.id));
  const capturedGroups = normalizeWorkspaceGroups(groups, retainedTabIds, { maxGroups: null, maxTabIds: null });
  const normalizedActiveTabId = typeof activeTabId === "string" && retainedTabIds.has(activeTabId)
    ? activeTabId
    : null;

  const capturedRecords = {};
  for (const [key, record] of Object.entries(workingRecords)) {
    if (!record) continue;
    const isPinned = Number.isSafeInteger(record.pinOrder) && record.pinOrder > 0;
    const isTop = record.place === "top";
    if (!isTop && !isPinned) continue;
    capturedRecords[key] = structuredClone(record);
  }

  return {
    originWorkspaceId: workingCopy?.workspaceId || null,
    hasLocalDraftsHint: Boolean(hasLocalDraftsHint),
    records: capturedRecords,
    openMembers: capturedOpenMembers,
    openMemberKeys: [...capturedOpenKeys],
    groups: capturedGroups,
    activeTabId: normalizedActiveTabId,
  };
}

/**
 * A workspace with zero terminals is still saveable when it holds saved
 * Unsettled rows, pins, or a local-draft boolean hint.
 */
export function isSaveableWorkspaceSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== "object") return false;
  if (Array.isArray(snapshot.openMembers) && snapshot.openMembers.length > 0) return true;
  if (snapshot.records && Object.keys(snapshot.records).length > 0) return true;
  return snapshot.hasLocalDraftsHint === true;
}

/**
 * Projects a scoped workspace snapshot into a v1-compatible descriptor when
 * representable (1..30 open tabs). Zero-tab and >30-tab workspaces remain
 * scoped-only without fake tabs or silent truncation.
 */
export function buildV1Projection({ id, name, savedAt, snapshot }) {
  const openMembers = Array.isArray(snapshot?.openMembers) ? snapshot.openMembers : [];
  const check = isV1RepresentableWorkspace({ tabs: openMembers });
  if (!check.representable) {
    return {
      v1Compatible: false,
      v1IncompatibleReason: check.reason,
      v1Workspace: null,
      v1Digest: null,
    };
  }
  const v1Tabs = openMembers.map(({ liveToken: _liveToken, ...rest }) => rest);
  const v1Workspace = {
    id,
    name,
    savedAt,
    activeTabId: snapshot.activeTabId ?? null,
    tabs: v1Tabs,
    groups: Array.isArray(snapshot.groups) ? snapshot.groups.slice(0, WEBUI_WORKSPACE_TAB_LIMIT) : [],
  };
  const v1Digest = computeWorkspaceV1Digest(v1Workspace);
  if (!v1Digest) {
    return {
      v1Compatible: false,
      v1IncompatibleReason: "invalid_descriptors",
      v1Workspace: null,
      v1Digest: null,
    };
  }
  return {
    v1Compatible: true,
    v1IncompatibleReason: null,
    v1Workspace,
    v1Digest,
  };
}

export function buildLegacyV1Destination(v1Workspace) {
  const openMembers = (Array.isArray(v1Workspace?.tabs) ? v1Workspace.tabs : []).map((tab) => ({
    ...tab,
    legacyPathOnly: isLegacyPathOnlyDescriptor(tab),
  }));
  return {
    targetKind: "legacy_v1",
    workspaceId: v1Workspace.id,
    name: v1Workspace.name,
    savedAt: v1Workspace.savedAt,
    revisionId: null,
    sourceNamedWorkspaceId: null,
    sourceNamedRevisionId: null,
    legacyV1Only: true,
    hasLocalDraftsHint: false,
    records: {},
    openMembers,
    groups: Array.isArray(v1Workspace.groups) ? structuredClone(v1Workspace.groups) : [],
    activeTabId: v1Workspace.activeTabId ?? null,
  };
}

function hasExplicitActiveChoice(record) {
  if (!record) return false;
  if (record.place === "top" || record.place === "settled") return true;
  return Number.isSafeInteger(record.pinOrder) && record.pinOrder > 0;
}

function normalizeHiddenPathKeys(hiddenPathKeys) {
  const set = new Set();
  if (!hiddenPathKeys) return set;
  for (const item of hiddenPathKeys) {
    if (typeof item !== "string" || !item) continue;
    const info = canonicalizePathForIdentity(item);
    set.add(info ? info.pathKey : item);
  }
  return set;
}

/**
 * Computes saved conversations held as Unsettled (`place === "top"`) ONLY by
 * inactive workspaces (named workspaces or the automatic draft).
 *
 * Rules:
 * - An explicit choice in the active workspace takes precedence.
 * - A pin over an underlying Settled placement in an inactive workspace does
 *   NOT exclude that shared Settled row from the active workspace.
 * - Hidden paths are excluded and never published.
 */
export function computeInactiveOnlyTopIdentities({
  activeWorkingCopy,
  namedWorkspaces = {},
  automaticDraft = null,
  hiddenPathKeys = null,
} = {}) {
  const hidden = normalizeHiddenPathKeys(hiddenPathKeys);
  const activeRecords = activeWorkingCopy?.records || {};
  const excludedByKey = new Map();

  const collectFromRecords = (records) => {
    if (!records || typeof records !== "object") return;
    for (const [key, record] of Object.entries(records)) {
      if (!record || record.kind !== "saved") continue;
      if (record.place !== "top") continue;
      if (hidden.has(record.pathKey)) continue;
      if (hasExplicitActiveChoice(activeRecords[key])) continue;
      if (!excludedByKey.has(key)) {
        excludedByKey.set(key, {
          key,
          sessionId: record.sessionId,
          path: record.path,
          pathKey: record.pathKey,
        });
      }
    }
  };

  for (const named of Object.values(namedWorkspaces || {})) {
    if (!named?.snapshot?.records) continue;
    collectFromRecords(named.snapshot.records);
  }
  if (automaticDraft?.snapshot?.records) {
    collectFromRecords(automaticDraft.snapshot.records);
  }

  const list = [...excludedByKey.values()].sort((left, right) => left.key.localeCompare(right.key));
  return { list, keySet: new Set(excludedByKey.keys()) };
}

/**
 * Evaluates sidebar eligibility for one saved conversation independently of
 * full history availability.
 */
export function evaluateSavedSidebarEligibility({
  path: sessionPath,
  sessionId,
  activeWorkingCopy,
  namedWorkspaces = {},
  automaticDraft = null,
  hiddenPathKeys = null,
} = {}) {
  const saved = normalizeSavedIdentity({ kind: "saved", path: sessionPath, sessionId });
  if (!saved) {
    return { eligible: false, reason: "invalid", activeRecord: null };
  }
  const hidden = normalizeHiddenPathKeys(hiddenPathKeys);
  if (hidden.has(saved.pathKey)) {
    return { eligible: false, reason: "hidden", activeRecord: null };
  }
  const activeRecord = activeWorkingCopy?.records?.[saved.key] || null;
  if (hasExplicitActiveChoice(activeRecord)) {
    return { eligible: true, reason: "active_choice", activeRecord: structuredClone(activeRecord) };
  }
  const { keySet } = computeInactiveOnlyTopIdentities({
    activeWorkingCopy,
    namedWorkspaces,
    automaticDraft,
    hiddenPathKeys: hidden,
  });
  if (keySet.has(saved.key)) {
    return { eligible: false, reason: "inactive_workspace_top", activeRecord: null };
  }
  return { eligible: true, reason: "unassigned", activeRecord: null };
}

export function countDistinctRecords(state) {
  let total = Object.keys(state?.activeWorkingCopy?.records || {}).length;
  for (const named of Object.values(state?.namedWorkspaces || {})) {
    total += Object.keys(named?.snapshot?.records || {}).length;
  }
  if (state?.automaticDraft?.snapshot?.records) {
    total += Object.keys(state.automaticDraft.snapshot.records).length;
  }
  return total;
}

export function durableKeyFromParts(pathKey, sessionId) {
  return durableIdentityKey(pathKey, sessionId);
}
