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
  const sessionFile = typeof member.sessionFile === "string" && member.sessionFile.trim()
    ? member.sessionFile.trim()
    : typeof member.state?.sessionFile === "string" && member.state.sessionFile.trim()
      ? member.state.sessionFile.trim()
      : "";
  const sessionId = typeof member.sessionId === "string" && member.sessionId.trim()
    ? member.sessionId.trim()
    : typeof member.state?.sessionId === "string" && member.state.sessionId.trim()
      ? member.state.sessionId.trim()
      : "";
  if (sessionFile && !sessionId) return null;
  if (sessionFile && sessionId) {
    const saved = normalizeSavedIdentity({
      kind: "saved",
      path: sessionFile,
      sessionId,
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
  const pathOnly = isLegacyPathOnlyDescriptor(base);
  // Path-only legacy entries cannot prove continuity, so never attach a transient liveToken.
  const liveToken = !pathOnly && typeof value.liveToken === "string" && value.liveToken.trim()
    ? value.liveToken.trim().slice(0, 512)
    : undefined;
  return {
    ...base,
    ...(liveToken !== undefined ? { liveToken } : {}),
    ...(pathOnly ? { legacyPathOnly: true } : {}),
  };
}

function normalizeClearEntry(key, entry) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
  const saved = normalizeSavedIdentity(entry);
  if (!saved || saved.key !== key) return null;
  const placeCleared = entry.placeCleared === true;
  const pinCleared = entry.pinCleared === true;
  if (!placeCleared && !pinCleared) return null;
  return {
    kind: "saved",
    sessionId: saved.sessionId,
    path: saved.path,
    pathKey: saved.pathKey,
    placeCleared,
    pinCleared,
  };
}

/**
 * Captures explicit negative decisions (`place: "settled"` / `pinOrder: null`)
 * separately from workspace membership so they survive named/automatic snapshots,
 * workspace switches, and restarts without copying Settled rows into membership.
 */
function captureExplicitClears(workingCopy, capturedRecords) {
  const clears = new Map();
  const inherited = workingCopy?.explicitClears || {};
  for (const [key, entry] of Object.entries(inherited)) {
    const normalized = normalizeClearEntry(key, entry);
    if (normalized) clears.set(key, normalized);
  }

  const workingRecords = workingCopy?.records || {};
  for (const [key, record] of Object.entries(workingRecords)) {
    if (!record || record.kind !== "saved") continue;
    const saved = normalizeSavedIdentity(record);
    if (!saved || saved.key !== key) continue;
    const prev = clears.get(key) || null;
    const placeCleared = record.place === "settled"
      ? true
      : record.place === "top"
        ? false
        : prev?.placeCleared === true;
    const pinCleared = record.pinOrder === null
      ? true
      : (Number.isSafeInteger(record.pinOrder) && record.pinOrder > 0)
        ? false
        : prev?.pinCleared === true;

    const inCaptured = Object.hasOwn(capturedRecords, key);
    const needPlaceClear = placeCleared && (!inCaptured || capturedRecords[key]?.place !== "settled");
    const needPinClear = pinCleared && (!inCaptured || capturedRecords[key]?.pinOrder !== null);

    if (needPlaceClear || needPinClear) {
      clears.set(key, {
        kind: "saved",
        sessionId: saved.sessionId,
        path: saved.path,
        pathKey: saved.pathKey,
        placeCleared: needPlaceClear,
        pinCleared: needPinClear,
      });
    } else {
      clears.delete(key);
    }
  }

  const result = {};
  for (const key of [...clears.keys()].sort()) {
    result[key] = clears.get(key);
  }
  return result;
}

/**
 * Captures the outgoing workspace snapshot from the active working copy and
 * server-confirmed open members:
 * - Includes all Unsettled rows (both open and saved-only) and all pins in order.
 * - Includes Working and pending-input terminals in the active set.
 * - Excludes unpinned Settled terminals and never copies unpinned Settled history.
 * - Preserves explicit clears (`pinOrder: null`, `place: "settled"`) separately
 *   from membership so legacy migration never resurrects cleared choices.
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

  const explicitClears = captureExplicitClears(workingCopy, capturedRecords);

  return {
    originWorkspaceId: workingCopy?.workspaceId || null,
    hasLocalDraftsHint: Boolean(hasLocalDraftsHint),
    records: capturedRecords,
    explicitClears,
    openMembers: capturedOpenMembers,
    openMemberKeys: [...capturedOpenKeys],
    groups: capturedGroups,
    activeTabId: normalizedActiveTabId,
  };
}

function canonicalMemberProjection(member, { rebasedId = null } = {}) {
  const saved = member.sessionFile && member.sessionId && !member.legacyPathOnly
    ? normalizeSavedIdentity({ kind: "saved", path: member.sessionFile, sessionId: member.sessionId })
    : null;
  return {
    id: rebasedId ?? member.id,
    title: member.title ?? null,
    titleSource: member.titleSource ?? null,
    cwd: member.cwd,
    workspaceKind: member.workspaceKind ?? null,
    noProjectId: member.noProjectId ?? null,
    conversationStarted: member.conversationStarted === true,
    sessionFile: saved ? saved.pathKey : (member.sessionFile ?? null),
    sessionId: member.sessionId ?? null,
    // Verified saved identity supersedes any retained transient alias used for
    // local composer continuity so leaving an unchanged named workspace stays clean.
    liveToken: saved ? null : (member.liveToken ?? null),
  };
}

function canonicalRecordProjection(record) {
  const identity = record.kind === "saved"
    ? { kind: "saved", sessionId: record.sessionId, pathKey: record.pathKey }
    : {
        kind: "transient",
        token: record.token,
      };
  return {
    ...identity,
    place: record.place ?? null,
    pinOrder: record.pinOrder === undefined ? null : record.pinOrder,
    mark: record.mark
      ? { boot: record.mark.boot, serial: record.mark.serial, at: record.mark.at ?? null }
      : null,
  };
}

function logicalMemberIdentityKey(member) {
  if (!member || typeof member !== "object") return null;
  if (member.sessionFile && member.sessionId && !member.legacyPathOnly) {
    const saved = normalizeSavedIdentity({
      kind: "saved",
      path: member.sessionFile,
      sessionId: member.sessionId,
    });
    if (saved) return saved.key;
  }
  if (!member.sessionFile && typeof member.liveToken === "string" && member.liveToken.trim()) {
    return transientIdentityKey(member.liveToken.trim());
  }
  return null;
}

function membersShareLogicalContinuity(leftMember, rightMember) {
  if (!leftMember || !rightMember) return false;
  const leftKey = logicalMemberIdentityKey(leftMember);
  const rightKey = logicalMemberIdentityKey(rightMember);
  if (leftKey || rightKey) {
    return Boolean(leftKey && rightKey && leftKey === rightKey);
  }
  // Legacy path-only entries cannot prove continuity across different IDs.
  if (leftMember.sessionFile || rightMember.sessionFile) {
    return false;
  }
  return true;
}

function buildVerifiedBaselineMemberMap(leftMembers, rightMembers, liveToBaselineIdMap = null) {
  const rightById = new Map(rightMembers.map((member) => [member.id, member]));
  const claimedRightIds = new Set();
  const rebased = new Map();

  // 1. Honor explicit verified live->baseline restore mappings when logical identity still holds.
  if (liveToBaselineIdMap && typeof liveToBaselineIdMap === "object" && !Array.isArray(liveToBaselineIdMap)) {
    for (const leftMember of leftMembers) {
      const candidateRightId = liveToBaselineIdMap[leftMember.id];
      if (typeof candidateRightId !== "string" || !candidateRightId) continue;
      if (claimedRightIds.has(candidateRightId)) continue;
      const rightMember = rightById.get(candidateRightId);
      if (!rightMember) continue;
      if (!membersShareLogicalContinuity(leftMember, rightMember)) continue;
      rebased.set(leftMember.id, candidateRightId);
      claimedRightIds.add(candidateRightId);
    }
  }

  // 2. Preserve direct matching IDs when unclaimed and consistent.
  for (const leftMember of leftMembers) {
    if (rebased.has(leftMember.id)) continue;
    if (claimedRightIds.has(leftMember.id)) continue;
    const rightMember = rightById.get(leftMember.id);
    if (!rightMember) continue;
    if (membersShareLogicalContinuity(leftMember, rightMember)) {
      rebased.set(leftMember.id, leftMember.id);
      claimedRightIds.add(leftMember.id);
    }
  }

  // 3. Rebase remaining members with a 1-to-1 unique verified saved or transient identity.
  const leftKeyCounts = new Map();
  for (const member of leftMembers) {
    const key = logicalMemberIdentityKey(member);
    if (key) leftKeyCounts.set(key, (leftKeyCounts.get(key) || 0) + 1);
  }
  const rightByUniqueKey = new Map();
  const rightKeyCounts = new Map();
  for (const member of rightMembers) {
    const key = logicalMemberIdentityKey(member);
    if (!key) continue;
    rightKeyCounts.set(key, (rightKeyCounts.get(key) || 0) + 1);
    rightByUniqueKey.set(key, member);
  }
  for (const leftMember of leftMembers) {
    if (rebased.has(leftMember.id)) continue;
    const key = logicalMemberIdentityKey(leftMember);
    if (!key || leftKeyCounts.get(key) !== 1 || rightKeyCounts.get(key) !== 1) continue;
    const rightMember = rightByUniqueKey.get(key);
    if (!rightMember || claimedRightIds.has(rightMember.id)) continue;
    rebased.set(leftMember.id, rightMember.id);
    claimedRightIds.add(rightMember.id);
  }

  return rebased;
}

function canonicalSnapshotForComparison(snapshot, { memberIdMap = null } = {}) {
  const seenTabIds = new Set();
  const normalizedMembers = (Array.isArray(snapshot?.openMembers) ? snapshot.openMembers : [])
    .map((member) => normalizeScopedOpenMember(member, seenTabIds))
    .filter(Boolean);
  const retainedIds = new Set(normalizedMembers.map((member) => member.id));
  const normalizedGroups = normalizeWorkspaceGroups(snapshot?.groups, retainedIds, { maxGroups: null, maxTabIds: null });
  const normalizedActiveTabId = typeof snapshot?.activeTabId === "string" && retainedIds.has(snapshot.activeTabId)
    ? snapshot.activeTabId
    : null;

  const mapId = (id) => (memberIdMap && memberIdMap.has(id) ? memberIdMap.get(id) : id);

  const records = {};
  for (const key of Object.keys(snapshot?.records || {}).sort()) {
    const rec = snapshot.records[key];
    if (!rec) continue;
    records[key] = canonicalRecordProjection(rec);
  }

  const explicitClears = {};
  for (const key of Object.keys(snapshot?.explicitClears || {}).sort()) {
    const entry = snapshot.explicitClears[key];
    if (!entry) continue;
    explicitClears[key] = {
      placeCleared: entry.placeCleared === true,
      pinCleared: entry.pinCleared === true,
    };
  }

  return {
    hasLocalDraftsHint: snapshot?.hasLocalDraftsHint === true,
    activeTabId: normalizedActiveTabId ? mapId(normalizedActiveTabId) : null,
    openMembers: normalizedMembers.map((member) => canonicalMemberProjection(member, { rebasedId: mapId(member.id) })),
    groups: normalizedGroups.map((group) => ({ title: group.title, tabIds: group.tabIds.map(mapId) })),
    records,
    explicitClears,
  };
}

/**
 * Compares two workspace snapshots semantically (normalized open members,
 * groups, active tab, draft presence hint, membership records, and explicit
 * clears) to determine whether an outgoing working copy still matches its
 * saved named workspace baseline.
 *
 * When restored tabs received newly assigned live IDs or indices, rebases
 * logical member IDs through verified continuity (`liveToBaselineIdMap` and
 * unique verified saved/transient identities) so leaving an unchanged named
 * workspace never overwrites an unrelated automatic draft.
 */
export function snapshotsEqualForNamedBaseline(left, right, { liveToBaselineIdMap = null } = {}) {
  if (!left || !right) return false;
  const leftSeen = new Set();
  const leftMembers = (Array.isArray(left?.openMembers) ? left.openMembers : [])
    .map((member) => normalizeScopedOpenMember(member, leftSeen))
    .filter(Boolean);
  const rightSeen = new Set();
  const rightMembers = (Array.isArray(right?.openMembers) ? right.openMembers : [])
    .map((member) => normalizeScopedOpenMember(member, rightSeen))
    .filter(Boolean);
  const memberIdMap = leftMembers.length === rightMembers.length
    ? buildVerifiedBaselineMemberMap(leftMembers, rightMembers, liveToBaselineIdMap)
    : null;
  return JSON.stringify(canonicalSnapshotForComparison(left, { memberIdMap }))
    === JSON.stringify(canonicalSnapshotForComparison(right));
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
  const v1Tabs = openMembers.map(({ liveToken: _liveToken, legacyPathOnly: _legacyPathOnly, ...rest }) => rest);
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
    loadedOriginActivationGeneration: null,
    legacyV1Only: true,
    hasLocalDraftsHint: false,
    records: {},
    explicitClears: {},
    openMembers,
    groups: Array.isArray(v1Workspace.groups) ? structuredClone(v1Workspace.groups) : [],
    activeTabId: v1Workspace.activeTabId ?? null,
  };
}

function hasExplicitActiveChoice(activeWorkingCopy, key) {
  const record = activeWorkingCopy?.records?.[key];
  if (record) {
    if (record.place === "top" || record.place === "settled") return true;
    if (Number.isSafeInteger(record.pinOrder) && record.pinOrder > 0) return true;
  }
  return activeWorkingCopy?.explicitClears?.[key]?.placeCleared === true;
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
  const excludedByKey = new Map();

  const collectFromRecords = (records) => {
    if (!records || typeof records !== "object") return;
    for (const [key, record] of Object.entries(records)) {
      if (!record || record.kind !== "saved") continue;
      if (record.place !== "top") continue;
      if (hidden.has(record.pathKey)) continue;
      if (hasExplicitActiveChoice(activeWorkingCopy, key)) continue;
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
  if (hasExplicitActiveChoice(activeWorkingCopy, saved.key)) {
    return { eligible: true, reason: "active_choice", activeRecord: activeRecord ? structuredClone(activeRecord) : null };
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

function countScopeRecords(scope) {
  const keys = new Set(Object.keys(scope?.records || {}));
  for (const key of Object.keys(scope?.explicitClears || {})) {
    keys.add(key);
  }
  return keys.size;
}

export function countDistinctRecords(state) {
  let total = countScopeRecords(state?.activeWorkingCopy);
  for (const named of Object.values(state?.namedWorkspaces || {})) {
    total += countScopeRecords(named?.snapshot);
  }
  if (state?.automaticDraft?.snapshot) {
    total += countScopeRecords(state.automaticDraft.snapshot);
  }
  return total;
}

export function durableKeyFromParts(pathKey, sessionId) {
  return durableIdentityKey(pathKey, sessionId);
}
