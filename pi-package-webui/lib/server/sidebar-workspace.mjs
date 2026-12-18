import path from "node:path";
import {
  WEBUI_WORKSPACE_TAB_LIMIT,
  deleteWebuiWorkspace,
  getWebuiWorkspace,
  listWebuiWorkspaces,
  saveWebuiWorkspace,
} from "../webui-workspaces.mjs";
import { sessionPathKey } from "../session-actions.mjs";
import { sessionFileMatchesRevisionSync } from "./session-file-actions.mjs";
import {
  MAX_ID_LENGTH,
  MAX_WORKSPACE_ID_LENGTH,
  assertNoDraftData,
  isNonEmptyBoundedString,
  normalizeSavedIdentity,
  transientIdentityKey,
} from "./sidebar-identity.mjs";

export const AUTOMATIC_WORKSPACE_SLOT_ID = "automatic_draft";

export const WORKSPACE_RESPONSE_HEADERS = Object.freeze({
  "cache-control": "private, no-store",
});

const ENVELOPE_KEYS = ["boot", "catalogId", "workspaceId", "activationGeneration"];

const STORE_ERROR_STATUS = Object.freeze({
  INVALID_WORKSPACE_NAME: 400,
  INVALID_WORKSPACE_ID: 400,
  INVALID_REVISION_ID: 400,
  INVALID_DRAFT_HINT: 400,
  INVALID_OUTGOING_CONTEXT: 400,
  INVALID_SWITCH_TARGET: 400,
  INVALID_SWITCH_ID: 400,
  DRAFT_DATA_FORBIDDEN: 400,
  WORKSPACE_EMPTY: 400,
  WORKSPACE_NOT_FOUND: 404,
  AUTOMATIC_DRAFT_NOT_FOUND: 404,
  WORKSPACE_NAME_CONFLICT: 409,
  WORKSPACE_LIMIT_REACHED: 409,
  WORKSPACE_REVISION_CONFLICT: 409,
  SWITCH_IN_PROGRESS: 409,
  NAMED_SAVE_IN_PROGRESS: 409,
  NAMED_SAVE_CONFLICT: 409,
  SWITCH_NOT_FOUND: 409,
  STALE_BOOT: 409,
  STALE_CATALOG: 409,
  STALE_WORKSPACE: 409,
  STALE_ACTIVATION: 409,
  STORE_READ_ONLY: 503,
  READ_FAILED: 503,
  STORE_SHUTTING_DOWN: 503,
  PRIVATE_STORE_LOCK_TIMEOUT: 503,
  LOCK_TIMEOUT: 503,
  WORKSPACE_STORE_CORRUPT: 503,
  WORKSPACE_STORE_UNSUPPORTED_VERSION: 503,
  WORKSPACE_STORE_READ_FAILED: 503,
  WORKSPACE_STORE_LIMIT_EXCEEDED: 507,
  STORAGE_LIMIT_EXCEEDED: 507,
});

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * Creates a structured HTTP error recognized by `sendError` so workspace
 * responses always use the standard `{ ok: false, error, code, data? }` shape.
 */
export function makeWorkspaceHttpError(statusCode, code, message, data) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  error.workspaceHttpError = true;
  if (data !== undefined) error.data = data;
  return error;
}

function workspaceLoadWarning(savedTabId, code, message) {
  return { savedTabId, code, message };
}

function tabSortIndex(tab) {
  return Number.isInteger(tab?.index) && tab.index > 0 ? tab.index : Number.MAX_SAFE_INTEGER;
}

function defaultWorkspaceName(openMembers, fallbackCwd) {
  const cwd = openMembers?.[0]?.cwd || fallbackCwd || "";
  const base = path.basename(cwd) || "workspace";
  return `${base} ${new Date().toISOString().slice(0, 10)}`.slice(0, 160);
}

function workspaceReplacementIntent(body, { allowAutoSave = false } = {}) {
  if (!isPlainObject(body) || body.replaceOpenTabs !== true) {
    throw makeWorkspaceHttpError(
      400,
      "INVALID_REPLACEMENT_INTENT",
      "Replacing open tabs requires replaceOpenTabs: true and one save or discard decision",
    );
  }
  const hasAutoSave = Object.hasOwn(body, "autoSaveCurrent") && body.autoSaveCurrent !== undefined;
  const hasDiscard = Object.hasOwn(body, "discardCurrent");
  const hasSave = Object.hasOwn(body, "saveCurrent");

  if (hasAutoSave) {
    if (!allowAutoSave || body.autoSaveCurrent !== true) {
      throw makeWorkspaceHttpError(400, "INVALID_REPLACEMENT_INTENT", "autoSaveCurrent must be true when supported");
    }
    if (hasDiscard || hasSave) {
      throw makeWorkspaceHttpError(
        400,
        "INVALID_REPLACEMENT_INTENT",
        "autoSaveCurrent cannot be combined with discardCurrent or saveCurrent",
      );
    }
    return { autoSaveCurrent: true };
  }

  if (hasDiscard === hasSave) {
    throw makeWorkspaceHttpError(
      400,
      "INVALID_REPLACEMENT_INTENT",
      "Choose exactly one of discardCurrent or saveCurrent when replacing open tabs",
    );
  }
  if (hasDiscard) {
    if (body.discardCurrent !== true) {
      throw makeWorkspaceHttpError(400, "INVALID_REPLACEMENT_INTENT", "discardCurrent must be true when replacing open tabs");
    }
    return { discardCurrent: true };
  }
  if (!isPlainObject(body.saveCurrent)) {
    throw makeWorkspaceHttpError(400, "INVALID_REPLACEMENT_INTENT", "saveCurrent must be an object when replacing open tabs");
  }
  return { saveCurrent: body.saveCurrent };
}

/**
 * Cohesive server-side workspace coordinator for §§7a–7c.
 *
 * - In scoped mode (`sidebarOrganization` + `sessionHistory` present), delegates
 *   persistence to `sidebarOrganizationStore` with exact catalog scoping,
 *   immutable named revisions, a single automatic draft slot outside the 20-name
 *   limit, atomic switch commits, inside-reservation identity verification, and
 *   partial-failure preservation.
 * - In legacy mode (OMP or `--no-session`), preserves the existing v1
 *   `workspaces.json` behavior unchanged.
 */
export function createSidebarWorkspaceService({
  sidebarOrganization = null,
  sessionHistory = null,
  sessionPathReservations = null,
  isStartupReady = () => true,
  isShuttingDown = () => false,
  defaultCwd = () => process.cwd(),
  agentDir = "",
  getTabs = () => [],
  getTabById = () => null,
  listTabs = () => [],
  firstTabId = () => null,
  currentSessionState = async () => ({}),
  restorableTabsForRestart = async () => [],
  tabSessionPathKey = () => "",
  verifyTabActionToken = () => true,
  closeTabsReport = async () => ({ closed: [], closedSessions: [], failed: [] }),
  openSessionOnce = async (_file, launch) => launch(),
  resolveNoProjectWorkspace = async () => ({}),
  resolveCwd = async (cwd, fallback) => cwd || fallback,
  statPath = async () => null,
  createTab = async () => { throw new Error("createTab is required"); },
  discardTab = async () => {},
  broadcastServerEvent = () => {},
  onHistoryClosed = () => {},
  sanitizeError = (error) => (error instanceof Error ? error.message : String(error)),
  formatCliError = (error) => (error instanceof Error ? error.message : String(error)),
  restoreTabLimit = WEBUI_WORKSPACE_TAB_LIMIT,
  legacyWorkspaces = {
    list: listWebuiWorkspaces,
    save: saveWebuiWorkspace,
    get: getWebuiWorkspace,
    remove: deleteWebuiWorkspace,
  },
  testHooks = {},
} = {}) {
  let switchInProgress = false;
  let switchSequence = 0;
  let pendingUncertainTransaction = null;
  let activeRecoveryPromise = null;
  const restoredSwitchIds = new Set();

  function rememberRestoredSwitch(switchId) {
    if (!switchId) return;
    if (restoredSwitchIds.has(switchId)) restoredSwitchIds.delete(switchId);
    restoredSwitchIds.add(switchId);
    while (restoredSwitchIds.size > 64) {
      restoredSwitchIds.delete(restoredSwitchIds.values().next().value);
    }
  }

  function isScopedMode() {
    return Boolean(sidebarOrganization && sidebarOrganization.getStore?.() && sessionHistory);
  }

  function getStore() {
    return sidebarOrganization?.getStore?.() || null;
  }

  function publicContext() {
    return sidebarOrganization ? sidebarOrganization.publicContext() : null;
  }

  function automaticDraftSummary() {
    return sidebarOrganization ? sidebarOrganization.automaticDraftSummary() : null;
  }

  function mapStoreError(error) {
    if (error?.workspaceHttpError) return error;
    const code = typeof error?.code === "string" ? error.code : "";
    const mappedStatus = Object.hasOwn(STORE_ERROR_STATUS, code)
      ? STORE_ERROR_STATUS[code]
      : (Number.isInteger(error?.statusCode) && error.statusCode >= 400 && error.statusCode < 600 ? error.statusCode : 500);
    const publicCode = code === "SWITCH_IN_PROGRESS" ? "WORKSPACE_SWITCH_IN_PROGRESS" : (code || "INTERNAL_ERROR");
    const includeContext = publicCode === "STORE_READ_ONLY"
      || publicCode === "STALE_BOOT"
      || publicCode === "STALE_CATALOG"
      || publicCode === "STALE_WORKSPACE"
      || publicCode === "STALE_ACTIVATION";
    const ctx = includeContext ? publicContext() : undefined;
    const message = mappedStatus >= 500 && !Object.hasOwn(STORE_ERROR_STATUS, code)
      ? sanitizeError(error)
      : (error instanceof Error ? error.message : String(error));
    return makeWorkspaceHttpError(mappedStatus, publicCode, message, ctx);
  }

  function assertNotSwitchingForRead() {
    if (!isStartupReady()) {
      throw makeWorkspaceHttpError(503, "STARTUP_INCOMPLETE", "Startup and tab restoration have not completed.", { retryable: true });
    }
    if (switchInProgress) {
      throw makeWorkspaceHttpError(503, "WORKSPACE_SWITCH_IN_PROGRESS", "A workspace switch is in progress. Retry shortly.", { retryable: true });
    }
  }

  function assertAdmittedForMutation() {
    if (!isStartupReady()) {
      throw makeWorkspaceHttpError(503, "STARTUP_INCOMPLETE", "Startup and tab restoration have not completed.");
    }
    if (isShuttingDown()) {
      throw makeWorkspaceHttpError(503, "STORE_SHUTTING_DOWN", "Pi Web UI is shutting down.");
    }
    if (switchInProgress) {
      throw makeWorkspaceHttpError(409, "WORKSPACE_SWITCH_IN_PROGRESS", "A workspace switch is in progress. Retry shortly.");
    }
  }

  function validateOptionalEnvelope(body) {
    const anyPresent = ENVELOPE_KEYS.some((key) => body?.[key] !== undefined);
    const current = publicContext();
    if (!anyPresent) {
      return { supplied: false, context: current };
    }
    if (
      !isNonEmptyBoundedString(body.boot, MAX_ID_LENGTH)
      || !isNonEmptyBoundedString(body.catalogId, 128)
      || !isNonEmptyBoundedString(body.workspaceId, MAX_WORKSPACE_ID_LENGTH)
      || !Number.isSafeInteger(body.activationGeneration)
      || body.activationGeneration < 1
    ) {
      throw makeWorkspaceHttpError(
        400,
        "INVALID_CONTEXT",
        "Workspace request requires valid boot, catalogId, workspaceId, and activationGeneration.",
      );
    }
    if (body.boot !== current.boot) {
      throw makeWorkspaceHttpError(409, "STALE_BOOT", "Server restarted; refresh workspace state.", current);
    }
    if (body.catalogId !== current.catalogId) {
      throw makeWorkspaceHttpError(409, "STALE_CATALOG", "Session catalog changed; refresh workspace state.", current);
    }
    if (body.workspaceId !== current.workspaceId) {
      throw makeWorkspaceHttpError(409, "STALE_WORKSPACE", "Active workspace changed; refresh workspace state.", current);
    }
    if (body.activationGeneration !== current.activationGeneration) {
      throw makeWorkspaceHttpError(409, "STALE_ACTIVATION", "Workspace activation changed; refresh workspace state.", current);
    }
    return { supplied: true, context: current };
  }

  function validateBooleanHint(value, fieldName) {
    if (value === undefined) return false;
    if (typeof value !== "boolean") {
      throw makeWorkspaceHttpError(400, "INVALID_DRAFT_HINT", `${fieldName} must be a boolean.`);
    }
    return value;
  }

  function openTabsUnchanged(expectedIds) {
    const live = getTabs();
    if (live.length !== expectedIds.length) return false;
    const expectedSet = new Set(expectedIds);
    return live.every((tab) => expectedSet.has(tab.id));
  }

  function validateConfirmedTabs(confirmedTabs, openTabIds) {
    if (confirmedTabs === undefined) {
      return { actionTokens: null };
    }
    if (!Array.isArray(confirmedTabs)) {
      throw makeWorkspaceHttpError(400, "INVALID_REQUEST", "confirmedTabs must be an array.");
    }
    const actionTokens = {};
    const seenIds = new Set();
    for (const item of confirmedTabs) {
      if (!isPlainObject(item) || typeof item.id !== "string" || !item.id.trim()) {
        throw makeWorkspaceHttpError(400, "INVALID_REQUEST", "Each confirmedTabs entry requires a tab id.");
      }
      const id = item.id.trim();
      if (seenIds.has(id)) {
        throw makeWorkspaceHttpError(400, "INVALID_REQUEST", "Duplicate tab id in confirmedTabs.");
      }
      seenIds.add(id);
      if (item.actionToken !== undefined) {
        if (typeof item.actionToken !== "string" || !item.actionToken.trim()) {
          throw makeWorkspaceHttpError(400, "INVALID_REQUEST", "confirmedTabs actionToken must be a non-empty string.");
        }
        actionTokens[id] = item.actionToken;
      }
    }

    if (seenIds.size !== openTabIds.length || openTabIds.some((id) => !seenIds.has(id))) {
      throw makeWorkspaceHttpError(
        409,
        "TAB_CONFIRMATION_MISMATCH",
        "Open threads changed since you confirmed switching. Review them and try again.",
        publicContext(),
      );
    }

    for (const [id, token] of Object.entries(actionTokens)) {
      const tab = getTabById(id);
      if (!tab) {
        throw makeWorkspaceHttpError(
          409,
          "TAB_CONFIRMATION_MISMATCH",
          "Open threads changed since you confirmed switching. Review them and try again.",
          publicContext(),
        );
      }
      if (!verifyTabActionToken(tab, token, { activity: true })) {
        const sameIdentity = verifyTabActionToken(tab, token, { activity: false });
        if (sameIdentity) {
          throw makeWorkspaceHttpError(
            409,
            "ACTIVITY_CHANGED",
            `${tab.title || "A thread"} activity changed since you confirmed switching. Review it and try again.`,
            publicContext(),
          );
        }
        throw makeWorkspaceHttpError(
          409,
          "TAB_CONFIRMATION_MISMATCH",
          `${tab.title || "A thread"} changed since you confirmed switching. Review it and try again.`,
          publicContext(),
        );
      }
    }
    return { actionTokens: Object.keys(actionTokens).length > 0 ? actionTokens : null };
  }

  function extractPairedPreStopSession(source) {
    if (!source || typeof source !== "object") return null;
    const file = typeof source.sessionFile === "string" ? source.sessionFile.trim() : "";
    const id = typeof source.sessionId === "string" ? source.sessionId.trim() : "";
    if (!file || !id) return null;
    return { sessionFile: file, sessionId: id };
  }

  /**
   * Captures all open tabs for scoped workspace snapshots without applying the
   * v1 30-tab truncation limit. Reconciles live identity first so verified
   * saved sessions carry `(sessionFile, sessionId)` and unsaved tabs carry
   * only their server-issued `liveToken` (never an unsaved reserved path).
   * Also returns verified pre-stop identity candidates for post-stop exit-flush checks.
   */
  async function captureScopedOpenMembersWithPreStop() {
    const liveTabs = [...getTabs()].sort(
      (left, right) => tabSortIndex(left) - tabSortIndex(right) || String(left?.title || "").localeCompare(String(right?.title || "")),
    );
    const descriptors = [];
    const preStopByTabId = new Map();
    for (const tab of liveTabs) {
      if (!tab || tab.closing) continue;
      await sidebarOrganization.awaitTabPendingWork(tab).catch(() => {});
      const state = await currentSessionState(tab).catch(() => tab.lastState || null);
      if (getTabById(tab.id) !== tab || tab.closing) continue;
      await sidebarOrganization.reconcileTabIdentity(tab, { forceValidate: true }).catch(() => {});
      const identity = sidebarOrganization.captureTabIdentitySnapshot(tab);
      const saved = identity?.saved || null;
      const transient = identity?.transient || null;
      const pairedPreStop = saved?.path && saved?.sessionId
        ? { sessionFile: saved.path, sessionId: saved.sessionId }
        : (extractPairedPreStopSession(state) || extractPairedPreStopSession(tab));
      preStopByTabId.set(tab.id, {
        tabId: tab.id,
        transient,
        saved,
        sessionFile: pairedPreStop?.sessionFile || null,
        sessionId: pairedPreStop?.sessionId || null,
        activation: identity?.activation || null,
      });
      const descriptor = {
        id: tab.id,
        ...(Number.isInteger(tab.index) && tab.index > 0 ? { index: tab.index } : {}),
        ...(typeof tab.title === "string" && tab.title.trim() ? { title: tab.title.trim() } : {}),
        ...(["explicit", "auto", "default"].includes(tab.titleSource) ? { titleSource: tab.titleSource } : {}),
        cwd: tab.cwd,
        ...(tab.workspaceKind !== undefined ? { workspaceKind: tab.workspaceKind } : {}),
        ...(tab.noProjectId !== undefined ? { noProjectId: tab.noProjectId } : {}),
        conversationStarted: tab.conversationStarted === true,
        working: identity?.activity?.working === true,
        pendingInput: identity?.activity?.pendingInput === true,
        ...(saved?.path && saved?.sessionId
          ? { sessionFile: saved.path, sessionId: saved.sessionId }
          : (transient?.token ? { liveToken: transient.token } : {})),
      };
      descriptors.push(descriptor);
    }
    return { openMembers: descriptors, preStopByTabId };
  }

  async function captureScopedOpenMembers() {
    const { openMembers } = await captureScopedOpenMembersWithPreStop();
    return openMembers;
  }

  function verifiedSavedKeyForMember(member) {
    if (!member || member.legacyPathOnly === true) return null;
    if (!member.sessionFile || !member.sessionId) return null;
    const saved = normalizeSavedIdentity({
      kind: "saved",
      path: member.sessionFile,
      sessionId: member.sessionId,
    });
    return saved ? saved.key : null;
  }

  function allocateRecoveredMemberId(baseId, usedIds) {
    const candidate = typeof baseId === "string" && baseId.trim() ? baseId.trim() : "recovered";
    if (!usedIds.has(candidate)) {
      usedIds.add(candidate);
      return candidate;
    }
    const prefix = `recovered-${candidate.replace(/[^A-Za-z0-9._:-]/g, "_").slice(0, 96)}`;
    for (let suffix = 1; suffix < 10_000; suffix += 1) {
      const next = `${prefix}-${suffix}`;
      if (!usedIds.has(next)) {
        usedIds.add(next);
        return next;
      }
    }
    const fallback = `recovered-${Date.now()}`;
    usedIds.add(fallback);
    return fallback;
  }

  /**
   * Merges eligible recovered interrupted outgoing members with verified live
   * tabs (survivors plus any newly opened tabs) without binding by path alone,
   * duplicating survivors, or resurrecting explicitly removed, settled,
   * deleted, superseded, or path-replaced identities.
   */
  async function mergeRecoveredOutgoingWithLive({
    liveMembers = [],
    preStopByTabId = null,
    activeLayout = null,
    requestedGroups = undefined,
    requestedActiveTabId = undefined,
    requestedHasLocalDraftsHint = false,
  } = {}) {
    const store = getStore();
    const recoveredMembers = Array.isArray(activeLayout?.openMembers) ? activeLayout.openMembers : [];
    const recoveredGroups = Array.isArray(activeLayout?.groups) ? activeLayout.groups : [];
    const recoveredActiveTabId = typeof activeLayout?.activeTabId === "string" ? activeLayout.activeTabId : null;
    const mergedHasLocalDraftsHint = Boolean(requestedHasLocalDraftsHint || activeLayout?.hasLocalDraftsHint === true);

    const liveBySavedKey = new Map();
    const liveByTransientToken = new Map();
    const liveIdSet = new Set();

    for (const live of liveMembers) {
      if (!live || typeof live.id !== "string") continue;
      liveIdSet.add(live.id);
      const savedKey = verifiedSavedKeyForMember(live);
      if (savedKey && !liveBySavedKey.has(savedKey)) {
        liveBySavedKey.set(savedKey, live);
      }
      const liveToken = !live.legacyPathOnly && typeof live.liveToken === "string" && live.liveToken.trim()
        ? live.liveToken.trim()
        : null;
      if (liveToken && !liveByTransientToken.has(liveToken)) {
        liveByTransientToken.set(liveToken, live);
      }
      const preStop = preStopByTabId?.get(live.id) || null;
      const preStopToken = typeof preStop?.transient?.token === "string" && preStop.transient.token.trim()
        ? preStop.transient.token.trim()
        : null;
      if (preStopToken && !liveByTransientToken.has(preStopToken)) {
        liveByTransientToken.set(preStopToken, live);
      }
    }

    const mergedMembers = [];
    const claimedLiveIds = new Set();
    const recoveredToEffectiveId = new Map();
    const recoveredOnlyEffectiveIds = new Set();
    const usedMergedIds = new Set(liveIdSet);

    const matchLiveMember = (savedKey, transientToken) => {
      if (savedKey) {
        const bySaved = liveBySavedKey.get(savedKey);
        if (bySaved && !claimedLiveIds.has(bySaved.id)) return bySaved;
      }
      if (transientToken) {
        const byTransient = liveByTransientToken.get(transientToken);
        if (byTransient && !claimedLiveIds.has(byTransient.id)) return byTransient;
      }
      return null;
    };

    for (const recMember of recoveredMembers) {
      if (!recMember || typeof recMember !== "object") continue;
      if (recMember.legacyPathOnly === true || (recMember.sessionFile && !recMember.sessionId)) continue;

      const recSavedKey = verifiedSavedKeyForMember(recMember);
      const recTransientToken = !recMember.sessionFile && typeof recMember.liveToken === "string" && recMember.liveToken.trim()
        ? recMember.liveToken.trim()
        : null;

      // 1. Pair with an already-live survivor strictly by verified saved identity
      //    or exact transient token (never by file path or tab ID alone).
      const directLive = matchLiveMember(recSavedKey, recTransientToken);
      if (directLive) {
        claimedLiveIds.add(directLive.id);
        recoveredToEffectiveId.set(recMember.id, directLive.id);
        mergedMembers.push(directLive);
        continue;
      }

      // 2. Evaluate store-level eligibility for non-live recovered stopped members.
      const elig = typeof store?.evaluateRecoveredMemberEligibility === "function"
        ? store.evaluateRecoveredMemberEligibility(recMember)
        : (recSavedKey
            ? { eligible: true, kind: "saved", key: recSavedKey, saved: normalizeSavedIdentity({ kind: "saved", path: recMember.sessionFile, sessionId: recMember.sessionId }) }
            : (recTransientToken ? { eligible: true, kind: "transient", key: transientIdentityKey(recTransientToken), token: recTransientToken } : { eligible: false }));
      if (!elig?.eligible) continue;

      // If a recovered transient promoted in the store to a saved identity that
      // is already represented by a live survivor, deduplicate onto the live tab.
      if (elig.kind === "saved" && elig.promotedFromToken) {
        const promotedLive = matchLiveMember(elig.key, null);
        if (promotedLive) {
          claimedLiveIds.add(promotedLive.id);
          recoveredToEffectiveId.set(recMember.id, promotedLive.id);
          mergedMembers.push(promotedLive);
          continue;
        }
      }

      // 3. For non-live recovered saved members, reject confirmed deletions and
      //    positive path-replacement mismatches while preserving hidden/busy rows.
      if (elig.kind === "saved" && elig.saved) {
        if (sessionPathReservations?.wasDeleted(elig.saved.pathKey)) {
          continue;
        }
        const validation = await sessionHistory.validateTarget({
          sessionPath: elig.saved.path,
          sessionId: elig.saved.sessionId,
        }).catch(() => null);
        if (
          validation
          && validation.ok !== true
          && (
            validation.reason === "id_mismatch"
            || validation.reason === "deleted"
            || validation.reason === "outside_root"
            || validation.reason === "symlink"
          )
        ) {
          continue;
        }
      }

      const effectiveId = allocateRecoveredMemberId(recMember.id, usedMergedIds);
      const retainedMember = elig.kind === "saved" && elig.promotedFromToken && elig.saved
        ? {
            ...recMember,
            id: effectiveId,
            sessionFile: elig.saved.path,
            sessionId: elig.saved.sessionId,
            conversationStarted: true,
            liveToken: elig.promotedFromToken,
          }
        : (effectiveId === recMember.id ? { ...recMember } : { ...recMember, id: effectiveId });

      recoveredToEffectiveId.set(recMember.id, effectiveId);
      recoveredOnlyEffectiveIds.add(effectiveId);
      mergedMembers.push(retainedMember);
    }

    // Append any newly opened or unmatched live tabs after recovered/matched members.
    for (const live of liveMembers) {
      if (!live || claimedLiveIds.has(live.id)) continue;
      mergedMembers.push(live);
    }

    const mergedMemberIds = new Set(mergedMembers.map((member) => member.id));

    let mergedGroups = [];
    if (requestedGroups === undefined) {
      for (const group of recoveredGroups) {
        if (!group || typeof group.title !== "string" || !group.title.trim()) continue;
        const tabIds = [];
        const seen = new Set();
        for (const oldId of Array.isArray(group.tabIds) ? group.tabIds : []) {
          const mappedId = recoveredToEffectiveId.get(oldId);
          if (!mappedId || !mergedMemberIds.has(mappedId) || seen.has(mappedId)) continue;
          seen.add(mappedId);
          tabIds.push(mappedId);
        }
        if (tabIds.length > 0) {
          mergedGroups.push({ title: group.title.trim(), tabIds });
        }
      }
    } else {
      const explicitGroups = Array.isArray(requestedGroups) ? requestedGroups : [];
      for (const group of explicitGroups) {
        if (!group || typeof group.title !== "string" || !group.title.trim()) continue;
        const tabIds = [];
        const seen = new Set();
        for (const tabId of Array.isArray(group.tabIds) ? group.tabIds : []) {
          if (typeof tabId !== "string" || !mergedMemberIds.has(tabId) || seen.has(tabId)) continue;
          seen.add(tabId);
          tabIds.push(tabId);
        }
        if (tabIds.length > 0) {
          mergedGroups.push({ title: group.title.trim(), tabIds });
        }
      }
      const alreadyGroupedRecovered = new Set();
      for (const group of mergedGroups) {
        for (const tabId of group.tabIds) {
          if (recoveredOnlyEffectiveIds.has(tabId)) alreadyGroupedRecovered.add(tabId);
        }
      }
      for (const recGroup of recoveredGroups) {
        if (!recGroup || typeof recGroup.title !== "string" || !recGroup.title.trim()) continue;
        const recMappedIds = [];
        const seenMapped = new Set();
        for (const oldId of Array.isArray(recGroup.tabIds) ? recGroup.tabIds : []) {
          const mappedId = recoveredToEffectiveId.get(oldId);
          if (!mappedId || !mergedMemberIds.has(mappedId) || seenMapped.has(mappedId)) continue;
          seenMapped.add(mappedId);
          recMappedIds.push(mappedId);
        }
        const recOnlyIds = recMappedIds.filter(
          (id) => recoveredOnlyEffectiveIds.has(id) && !alreadyGroupedRecovered.has(id),
        );
        if (recOnlyIds.length === 0) continue;
        for (const id of recOnlyIds) alreadyGroupedRecovered.add(id);

        const title = recGroup.title.trim();
        const existingGroup = mergedGroups.find((group) => group.title === title);
        if (existingGroup) {
          const allowedSet = new Set([...existingGroup.tabIds, ...recOnlyIds]);
          const ordered = [];
          const seenOrdered = new Set();
          for (const id of recMappedIds) {
            if (!allowedSet.has(id) || seenOrdered.has(id)) continue;
            seenOrdered.add(id);
            ordered.push(id);
          }
          for (const id of existingGroup.tabIds) {
            if (seenOrdered.has(id)) continue;
            seenOrdered.add(id);
            ordered.push(id);
          }
          existingGroup.tabIds = ordered;
        } else {
          mergedGroups.push({ title, tabIds: recOnlyIds });
        }
      }
    }

    let mergedActiveTabId = null;
    if (typeof requestedActiveTabId === "string" && mergedMemberIds.has(requestedActiveTabId)) {
      mergedActiveTabId = requestedActiveTabId;
    } else if (requestedActiveTabId === undefined || (requestedActiveTabId === null && liveMembers.length === 0)) {
      const mappedActive = recoveredActiveTabId ? recoveredToEffectiveId.get(recoveredActiveTabId) : null;
      if (mappedActive && mergedMemberIds.has(mappedActive)) {
        mergedActiveTabId = mappedActive;
      }
    }

    return {
      openMembers: mergedMembers,
      groups: mergedGroups,
      activeTabId: mergedActiveTabId,
      hasLocalDraftsHint: mergedHasLocalDraftsHint,
      hasUnmaterializedRecovered: recoveredOnlyEffectiveIds.size > 0,
    };
  }

  async function legacyWorkspaceLoadDescriptor(descriptor, warnings) {
    const next = { ...descriptor };
    const identity = await resolveNoProjectWorkspace(agentDir, next);
    if (identity.workspaceKind === "no-project") {
      Object.assign(next, identity);
      if (next.sessionFile && !(await statPath(next.sessionFile).catch(() => null))?.isFile()) {
        throw makeWorkspaceHttpError(400, "NO_PROJECT_SESSION_UNAVAILABLE", "No Project saved session file is unavailable");
      }
      return next;
    }
    if (next.sessionFile) {
      const sessionInfo = await statPath(next.sessionFile).catch(() => null);
      if (!sessionInfo?.isFile()) {
        delete next.sessionFile;
        warnings.push(workspaceLoadWarning(
          descriptor.id,
          "missing_session_file",
          "The saved session file is unavailable; opened a fresh session instead.",
        ));
      }
    }
    try {
      next.cwd = await resolveCwd(next.cwd, defaultCwd());
    } catch {
      next.cwd = defaultCwd();
      warnings.push(workspaceLoadWarning(
        descriptor.id,
        "missing_cwd",
        "The saved working directory is unavailable; opened in the default directory instead.",
      ));
    }
    return next;
  }

  function makeRestoreBeforeLaunchGuard(committedActivation) {
    return () => {
      if (isShuttingDown()) {
        throw makeWorkspaceHttpError(503, "STORE_SHUTTING_DOWN", "Pi Web UI is shutting down.");
      }
      const current = sidebarOrganization.getCurrentActivation();
      if (
        current.workspaceId !== committedActivation.workspaceId
        || current.activationGeneration !== committedActivation.activationGeneration
      ) {
        throw makeWorkspaceHttpError(
          409,
          "STALE_ACTIVATION",
          "Workspace activation changed before thread could launch.",
        );
      }
    };
  }

  function inspectLiveOwnerForRestore(verifiedSaved) {
    if (typeof sidebarOrganization?.inspectLiveOwnerForResume === "function") {
      return sidebarOrganization.inspectLiveOwnerForResume(verifiedSaved);
    }
    const normalized = normalizeSavedIdentity({
      kind: "saved",
      path: verifiedSaved?.path,
      sessionId: verifiedSaved?.sessionId || verifiedSaved?.id,
    });
    if (!normalized) {
      return {
        status: "conflict",
        code: "INVALID_TARGET",
        reason: "invalid_target",
        message: "Verified saved session identity is required.",
      };
    }
    const associated = getTabs().filter((tab) => {
      if (!tab) return false;
      const snap = sidebarOrganization?.captureTabIdentitySnapshot?.(tab);
      const savedKey = snap?.saved?.path ? sessionPathKey(snap.saved.path) : "";
      return tabSessionPathKey(tab) === normalized.pathKey || savedKey === normalized.pathKey;
    });
    if (associated.length === 0) return { status: "none" };
    if (associated.length > 1) {
      return {
        status: "conflict",
        code: "SESSION_IDENTITY_MISMATCH",
        reason: "multiple_owners",
        message: "Multiple open tabs reference this session file path.",
      };
    }
    const tab = associated[0];
    if (tab.closing) {
      return {
        status: "conflict",
        code: "TARGET_BUSY",
        reason: "closing",
        tab,
        message: "This conversation is closing.",
      };
    }
    if (getTabById(tab.id) !== tab) {
      return {
        status: "conflict",
        code: "STALE_IDENTITY",
        reason: "not_current_tab",
        tab,
        message: "This conversation is no longer active.",
      };
    }
    const snap = sidebarOrganization?.captureTabIdentitySnapshot?.(tab);
    const savedKey = snap?.saved?.path ? sessionPathKey(snap.saved.path) : "";
    if (snap?.saved?.sessionId === normalized.sessionId && savedKey === normalized.pathKey) {
      return {
        status: "match",
        tab,
        generation: snap.generation ?? null,
        activation: snap.activation ?? null,
        needsReconcile: false,
      };
    }
    return {
      status: "mismatch",
      code: "SESSION_IDENTITY_MISMATCH",
      reason: "saved_identity_mismatch",
      tab,
      message: "Another conversation is already open for this session file path.",
    };
  }

  async function pushRestoreRejectionWarning(member, error, warnings) {
    const code = typeof error?.code === "string" ? error.code : "";
    if (code === "TARGET_BUSY") {
      warnings.push(workspaceLoadWarning(
        member.id,
        "session_busy",
        "The saved session is currently being modified; skipped restoring it.",
      ));
      return;
    }
    if (code === "MISSING_SESSION_FILE") {
      warnings.push(workspaceLoadWarning(
        member.id,
        "missing_session_file",
        "The saved session was deleted; skipped restoring it.",
      ));
      return;
    }
    if (code === "SESSION_CHANGED") {
      const recheck = await sessionHistory.validateTarget({
        sessionPath: member.sessionFile,
        sessionId: member.sessionId,
      }).catch(() => null);
      if (recheck?.reason === "id_mismatch") {
        warnings.push(workspaceLoadWarning(
          member.id,
          "session_identity_mismatch",
          "The file at the saved session path now belongs to a different conversation; skipped restoring it so original choices and local drafts stay separate.",
        ));
        return;
      }
      if (recheck?.reason === "missing") {
        warnings.push(workspaceLoadWarning(
          member.id,
          "missing_session_file",
          "The saved session file is no longer available; skipped restoring it.",
        ));
        return;
      }
      if (recheck?.status === "busy") {
        warnings.push(workspaceLoadWarning(
          member.id,
          "session_busy",
          "The saved session is currently being modified; skipped restoring it.",
        ));
        return;
      }
      if (recheck?.status === "hidden") {
        warnings.push(workspaceLoadWarning(
          member.id,
          "missing_cwd",
          "The saved working directory is unavailable; skipped restoring this saved session.",
        ));
        return;
      }
      warnings.push(workspaceLoadWarning(
        member.id,
        "session_identity_mismatch",
        "The saved session file changed before it could be launched; skipped restoring it so original choices and local drafts stay separate.",
      ));
      return;
    }
    if (
      code === "SESSION_IDENTITY_MISMATCH"
      || code === "IDENTITY_MISMATCH"
      || code === "UNRESOLVED_SAVED_IDENTITY"
      || code === "STALE_IDENTITY"
    ) {
      warnings.push(workspaceLoadWarning(
        member.id,
        "session_identity_mismatch",
        "The opened thread did not match the saved conversation identity; skipped restoring it so original choices and local drafts stay separate.",
      ));
      return;
    }
    throw error;
  }

  /**
   * Restores a single verified saved open member inside a path reservation:
   * checks exact catalog membership, regular non-symlink file, and current
   * header session ID before any reuse or Pi launch, re-checks the validated
   * file revision and canonical identity synchronously at the spawn boundary,
   * and verifies the primed fresh owner before returning or publishing mappings.
   * Never launches, exposes, or reuses a replacement file at the same path.
   */
  async function restoreVerifiedSavedMember(member, { committedActivation, warnings }) {
    const activationGuard = makeRestoreBeforeLaunchGuard(committedActivation);
    const key = sessionPathReservations
      ? sessionPathReservations.key(member.sessionFile)
      : sessionPathKey(member.sessionFile);

    if (sessionPathReservations && key) {
      const pending = sessionPathReservations.pendingOpen(key);
      if (pending) {
        await pending.catch(() => {});
      }
      if (sessionPathReservations.isMutating(key)) {
        warnings.push(workspaceLoadWarning(
          member.id,
          "session_busy",
          "The saved session is currently being modified; skipped restoring it.",
        ));
        return null;
      }
      if (sessionPathReservations.wasDeleted(key)) {
        warnings.push(workspaceLoadWarning(
          member.id,
          "missing_session_file",
          "The saved session was deleted; skipped restoring it.",
        ));
        return null;
      }
    }

    const runInsideReservation = async () => {
      activationGuard();
      const validation = await sessionHistory.validateTarget({
        sessionPath: member.sessionFile,
        sessionId: member.sessionId,
      });
      activationGuard();

      if (
        !validation
        || validation.ok !== true
        || !validation.path
        || !validation.key
        || !validation.id
        || validation.id !== member.sessionId
        || !validation.revision
      ) {
        if (validation?.reason === "id_mismatch") {
          warnings.push(workspaceLoadWarning(
            member.id,
            "session_identity_mismatch",
            "The file at the saved session path now belongs to a different conversation; skipped restoring it so original choices and local drafts stay separate.",
          ));
        } else if (validation?.status === "hidden") {
          warnings.push(workspaceLoadWarning(
            member.id,
            "missing_cwd",
            "The saved working directory is unavailable; skipped restoring this saved session.",
          ));
        } else if (validation?.status === "busy") {
          warnings.push(workspaceLoadWarning(
            member.id,
            "session_busy",
            "The saved session is currently being modified; skipped restoring it.",
          ));
        } else if (validation?.reason === "missing") {
          warnings.push(workspaceLoadWarning(
            member.id,
            "missing_session_file",
            "The saved session file is no longer available; skipped restoring it.",
          ));
        } else {
          warnings.push(workspaceLoadWarning(
            member.id,
            "session_unavailable",
            "The saved session could not be verified in the active catalog; skipped restoring it.",
          ));
        }
        return null;
      }

      if (sessionPathReservations && validation.key !== key) {
        if (sessionPathReservations.isMutating(validation.key)) {
          warnings.push(workspaceLoadWarning(
            member.id,
            "session_busy",
            "The saved session is currently being modified; skipped restoring it.",
          ));
          return null;
        }
        if (sessionPathReservations.wasDeleted(validation.key)) {
          warnings.push(workspaceLoadWarning(
            member.id,
            "missing_session_file",
            "The saved session was deleted; skipped restoring it.",
          ));
          return null;
        }
      }

      const verifiedSaved = { path: validation.path, sessionId: validation.id };

      // Reuse the Resume live-owner verification rules before launching; never
      // reuse a mismatched, unverified, closing, or cross-activation owner.
      let existingOwner = inspectLiveOwnerForRestore(verifiedSaved);
      if (existingOwner.status === "match") {
        if (existingOwner.needsReconcile && typeof sidebarOrganization.reconcileTabIdentity === "function") {
          await sidebarOrganization.reconcileTabIdentity(existingOwner.tab, { forceValidate: true }).catch(() => {});
          activationGuard();
          existingOwner = inspectLiveOwnerForRestore(verifiedSaved);
        }
        if (
          existingOwner.status === "match"
          && !existingOwner.needsReconcile
          && existingOwner.tab
          && !existingOwner.tab.closing
          && getTabById(existingOwner.tab.id) === existingOwner.tab
          && existingOwner.activation?.workspaceId === committedActivation.workspaceId
          && existingOwner.activation?.activationGeneration === committedActivation.activationGeneration
        ) {
          return existingOwner.tab;
        }
        warnings.push(workspaceLoadWarning(
          member.id,
          "session_identity_mismatch",
          "An open thread at the saved session path belongs to a different conversation; skipped restoring it.",
        ));
        return null;
      }
      if (existingOwner.status !== "none") {
        if (existingOwner.code === "STALE_ACTIVATION") {
          throw makeWorkspaceHttpError(
            409,
            "STALE_ACTIVATION",
            existingOwner.message || "Workspace activation changed before thread could launch.",
          );
        }
        if (existingOwner.code === "TARGET_BUSY") {
          warnings.push(workspaceLoadWarning(
            member.id,
            "session_busy",
            "The saved session is currently being modified; skipped restoring it.",
          ));
          return null;
        }
        warnings.push(workspaceLoadWarning(
          member.id,
          "session_identity_mismatch",
          "An open thread at the saved session path belongs to a different conversation; skipped restoring it.",
        ));
        return null;
      }

      const noProjectIdentity = await resolveNoProjectWorkspace(agentDir, {
        cwd: validation.cwd,
        workspaceKind: member.workspaceKind,
        noProjectId: member.noProjectId,
      });
      activationGuard();
      const resolvedCwd = noProjectIdentity.workspaceKind === "no-project"
        ? validation.cwd
        : await resolveCwd(validation.cwd, defaultCwd());

      const restoredConversationKey = typeof member.liveToken === "string" && member.liveToken.trim()
        ? member.liveToken.trim()
        : null;

      // Synchronous spawn-boundary guard mirroring Resume: verifies activation,
      // reservations, canonical session path, validated file revision, and absence
      // of any conflicting live owner immediately before child creation.
      const beforeSavedLaunch = (launchCtx = null) => {
        activationGuard();
        if (
          sessionPathReservations
          && (
            (key && sessionPathReservations.isMutating(key))
            || sessionPathReservations.isMutating(validation.key)
          )
        ) {
          throw makeWorkspaceHttpError(
            409,
            "TARGET_BUSY",
            "The saved session is currently being modified; skipped restoring it.",
          );
        }
        if (
          sessionPathReservations
          && (
            (key && sessionPathReservations.wasDeleted(key))
            || sessionPathReservations.wasDeleted(validation.key)
          )
        ) {
          throw makeWorkspaceHttpError(
            409,
            "MISSING_SESSION_FILE",
            "The saved session was deleted; skipped restoring it.",
          );
        }
        if (launchCtx?.sessionFile && sessionPathKey(launchCtx.sessionFile) !== validation.key) {
          throw makeWorkspaceHttpError(
            409,
            "SESSION_IDENTITY_MISMATCH",
            "The saved session path changed before launch; skipped restoring it.",
          );
        }
        if (sessionPathKey(validation.path) !== validation.key) {
          throw makeWorkspaceHttpError(
            409,
            "SESSION_CHANGED",
            "The canonical saved session path changed before launch; skipped restoring it.",
          );
        }
        if (!sessionFileMatchesRevisionSync(validation.path, validation.revision)) {
          throw makeWorkspaceHttpError(
            409,
            "SESSION_CHANGED",
            "The saved session file changed before launch; skipped restoring it.",
          );
        }
        const liveNow = inspectLiveOwnerForRestore(verifiedSaved);
        if (liveNow.status !== "none") {
          if (liveNow.code === "STALE_ACTIVATION") {
            throw makeWorkspaceHttpError(
              409,
              "STALE_ACTIVATION",
              liveNow.message || "Workspace activation changed before thread could launch.",
            );
          }
          throw makeWorkspaceHttpError(
            409,
            liveNow.code || "SESSION_IDENTITY_MISMATCH",
            liveNow.message || "Another conversation is already open for this session file path; skipped restoring it.",
          );
        }
      };

      let tab;
      try {
        beforeSavedLaunch({ phase: "prepare", cwd: resolvedCwd, sessionFile: validation.path });
        tab = await createTab({
          id: member.id,
          index: member.index,
          title: member.title,
          titleSource: member.titleSource,
          conversationStarted: member.conversationStarted === true,
          cwd: resolvedCwd,
          workspaceKind: noProjectIdentity.workspaceKind,
          noProjectId: noProjectIdentity.noProjectId,
          sessionFile: validation.path,
          verifiedSaved,
          ...(restoredConversationKey ? { restoredConversationKey } : {}),
          organizationMode: "workspace_restore",
          allowDuringWorkspaceSwitch: true,
          beforeLaunch: beforeSavedLaunch,
        });
      } catch (error) {
        await pushRestoreRejectionWarning(member, error, warnings);
        return null;
      }

      activationGuard();
      if (!tab || tab.closing || getTabById(tab.id) !== tab) {
        warnings.push(workspaceLoadWarning(
          member.id,
          "session_identity_mismatch",
          "The opened thread closed or changed ownership before restoration finished; skipped restoring it.",
        ));
        return null;
      }

      // Verify the primed fresh owner actually matches the validated saved
      // identity before returning or publishing any idMap/baseline mappings.
      const primedState = tab.lastState && typeof tab.lastState === "object"
        ? tab.lastState
        : await currentSessionState(tab).catch(() => null);
      activationGuard();
      if (tab.closing || getTabById(tab.id) !== tab) {
        warnings.push(workspaceLoadWarning(
          member.id,
          "session_identity_mismatch",
          "The opened thread closed or changed ownership before restoration finished; skipped restoring it.",
        ));
        return null;
      }

      const rpcSessionId = typeof primedState?.sessionId === "string" && primedState.sessionId.trim()
        ? primedState.sessionId.trim()
        : null;
      const rpcSessionFile = typeof primedState?.sessionFile === "string" && primedState.sessionFile.trim()
        ? primedState.sessionFile.trim()
        : null;
      const rpcPathKey = rpcSessionFile ? sessionPathKey(rpcSessionFile) : "";
      const ownerAfter = inspectLiveOwnerForRestore(verifiedSaved);
      const ownerMatches = ownerAfter.status === "match"
        && ownerAfter.tab === tab
        && !ownerAfter.needsReconcile
        && ownerAfter.activation?.workspaceId === committedActivation.workspaceId
        && ownerAfter.activation?.activationGeneration === committedActivation.activationGeneration
        && rpcSessionId === validation.id
        && rpcPathKey === validation.key;
      if (!ownerMatches) {
        const snap = sidebarOrganization.captureTabIdentitySnapshot(tab);
        if ((!snap || snap.generation === 1) && !tab.closing && getTabById(tab.id) === tab) {
          await discardTab(tab).catch(() => {});
        }
        warnings.push(workspaceLoadWarning(
          member.id,
          "session_identity_mismatch",
          "The opened thread did not match the saved conversation identity; discarded it so original choices and local drafts stay separate.",
        ));
        return null;
      }

      return tab;
    };

    if (sessionPathReservations && key) {
      return sessionPathReservations.trackOpen(key, Promise.resolve().then(runInsideReservation));
    }
    return runInsideReservation();
  }

  async function restoreLegacyV1Member(member, { committedActivation, warnings }) {
    const beforeLaunch = makeRestoreBeforeLaunchGuard(committedActivation);
    beforeLaunch();
    const preflighted = await legacyWorkspaceLoadDescriptor(member, warnings);
    beforeLaunch();
    // Legacy path-only entries cannot prove continuity for private choices or live tokens.
    const launchProps = {
      id: preflighted.id,
      index: preflighted.index,
      title: preflighted.title,
      titleSource: preflighted.titleSource,
      conversationStarted: preflighted.conversationStarted === true,
      cwd: preflighted.cwd,
      workspaceKind: preflighted.workspaceKind,
      noProjectId: preflighted.noProjectId,
      verifiedSaved: null,
      restoredConversationKey: null,
      organizationMode: "workspace_restore",
      allowDuringWorkspaceSwitch: true,
      beforeLaunch,
    };

    const tab = preflighted.sessionFile
      ? await openSessionOnce(preflighted.sessionFile, async () => {
          beforeLaunch();
          if ((await statPath(preflighted.sessionFile).catch(() => null))?.isFile()) {
            return createTab({ ...launchProps, sessionFile: preflighted.sessionFile });
          }
          if (preflighted.workspaceKind === "no-project") {
            throw makeWorkspaceHttpError(400, "NO_PROJECT_SESSION_UNAVAILABLE", "No Project saved session file is unavailable");
          }
          warnings.push(workspaceLoadWarning(
            member.id,
            "missing_session_file",
            "The saved session file is unavailable; opened a fresh session instead.",
          ));
          return createTab(launchProps);
        })
      : await createTab(launchProps);

    if (tab && preflighted.sessionFile) {
      await sidebarOrganization.reconcileTabIdentity(tab).catch(() => {});
    }
    return tab;
  }

  async function restoreUnsavedMember(member, { destination, committedActivation, warnings }) {
    const beforeLaunch = makeRestoreBeforeLaunchGuard(committedActivation);
    beforeLaunch();
    const noProjectIdentity = await resolveNoProjectWorkspace(agentDir, {
      cwd: member.cwd,
      workspaceKind: member.workspaceKind,
      noProjectId: member.noProjectId,
    });
    beforeLaunch();
    let resolvedCwd = member.cwd;
    if (noProjectIdentity.workspaceKind !== "no-project") {
      try {
        resolvedCwd = await resolveCwd(member.cwd, defaultCwd());
      } catch {
        resolvedCwd = defaultCwd();
        warnings.push(workspaceLoadWarning(
          member.id,
          "missing_cwd",
          "The saved working directory is unavailable; opened in the default directory instead.",
        ));
      }
    }

    const restoredConversationKey = !destination.legacyV1Only
      && typeof member.liveToken === "string"
      && member.liveToken.trim()
      ? member.liveToken.trim()
      : null;

    return createTab({
      id: member.id,
      index: member.index,
      title: member.title,
      titleSource: member.titleSource,
      conversationStarted: member.conversationStarted === true,
      cwd: resolvedCwd,
      workspaceKind: noProjectIdentity.workspaceKind,
      noProjectId: noProjectIdentity.noProjectId,
      restoredConversationKey,
      organizationMode: "workspace_restore",
      allowDuringWorkspaceSwitch: true,
      beforeLaunch,
    });
  }

  /**
   * Completes destination restoration and client notification strictly once for
   * a durably committed switch transaction (used on both normal commit, immediate
   * lost-acknowledgement reconciliation, and deferred post-outage recovery).
   */
  async function completeCommittedRestore(tx, committed) {
    const store = getStore();
    const destination = committed.destination;
    const committedActivation = {
      workspaceId: committed.workspaceId,
      activationGeneration: committed.activationGeneration,
    };

    const warnings = Array.isArray(tx.warnings) ? tx.warnings.map((w) => ({ ...w })) : [];
    const idMap = {};
    const liveToBaselineIdMap = {};
    const transientBindings = [];
    let restoredCount = 0;

    if (!restoredSwitchIds.has(committed.switchId)) {
      rememberRestoredSwitch(committed.switchId);
      const beforeLaunch = makeRestoreBeforeLaunchGuard(committedActivation);
      for (const member of Array.isArray(destination.openMembers) ? destination.openMembers : []) {
        try {
          beforeLaunch();
        } catch (guardError) {
          const message = guardError?.statusCode && guardError.statusCode < 500
            ? formatCliError(guardError)
            : sanitizeError(guardError);
          warnings.push(workspaceLoadWarning(member.id, "tab_create_failed", `Could not restore this thread: ${message}`));
          break;
        }
        try {
          let tab = null;
          if (!destination.legacyV1Only && member.sessionFile && member.sessionId && !member.legacyPathOnly) {
            tab = await restoreVerifiedSavedMember(member, { committedActivation, warnings });
          } else if (destination.legacyV1Only || member.legacyPathOnly) {
            tab = await restoreLegacyV1Member(member, { committedActivation, warnings });
          } else {
            tab = await restoreUnsavedMember(member, { destination, committedActivation, warnings });
          }
          if (tab) {
            idMap[member.id] = tab.id;
            liveToBaselineIdMap[tab.id] = member.id;
            restoredCount += 1;
            if (!destination.legacyV1Only && !member.sessionFile && typeof member.liveToken === "string" && member.liveToken.trim()) {
              const snap = sidebarOrganization.captureTabIdentitySnapshot(tab);
              if (snap?.transient?.token) {
                transientBindings.push({
                  token: snap.transient.token,
                  tabId: tab.id,
                  createdAt: snap.transient.createdAt,
                  generation: snap.transient.generation,
                });
              }
            }
          }
        } catch (error) {
          const message = error?.statusCode && error.statusCode < 500
            ? formatCliError(error)
            : sanitizeError(error);
          warnings.push(workspaceLoadWarning(member.id, "tab_create_failed", `Could not restore this thread: ${message}`));
          if (error?.code === "STALE_ACTIVATION" || error?.code === "STORE_SHUTTING_DOWN") {
            break;
          }
        }
      }

      if (Object.keys(liveToBaselineIdMap).length > 0 || transientBindings.length > 0) {
        await sidebarOrganization.withStoreWrite(() => store.reconcileRestoredWorkspaceMembers({
          workspaceId: committedActivation.workspaceId,
          activationGeneration: committedActivation.activationGeneration,
          transientBindings,
          liveToBaselineIdMap,
        })).catch(() => {});
      }
    }

    const groups = (Array.isArray(destination.groups) ? destination.groups : [])
      .map((group) => ({
        title: group.title,
        tabIds: (Array.isArray(group.tabIds) ? group.tabIds : []).map((tabId) => idMap[tabId]).filter(Boolean),
      }))
      .filter((group) => group.tabIds.length > 0);
    const activeTabId = destination.activeTabId ? idMap[destination.activeTabId] || null : null;
    const expectedOpenCount = Array.isArray(destination.openMembers) ? destination.openMembers.length : 0;
    const partial = expectedOpenCount > 0 && restoredCount < expectedOpenCount;

    const listed = await store.listAllWorkspaces();
    const orgCtx = publicContext();
    const liveTabsSnapshot = listTabs();
    const savedAutomaticDraft = committed.savedAutomaticDraft !== undefined
      ? Boolean(committed.savedAutomaticDraft)
      : Boolean(tx.willSaveAutomaticDraft);
    const visibleOutgoingPromotions = Array.isArray(tx.visibleOutgoingPromotions) ? tx.visibleOutgoingPromotions : [];
    const closedIds = Array.isArray(tx.closedIds) ? tx.closedIds : [];
    const savedCurrent = tx.savedCurrent || null;

    if (pendingUncertainTransaction?.switchId === committed.switchId) {
      pendingUncertainTransaction = null;
    }

    const data = {
      tabs: liveTabsSnapshot,
      idMap,
      groups,
      activeTabId,
      warnings,
      closedIds,
      partial,
      organization: orgCtx,
      loadedRevisionId: orgCtx.loadedRevisionId,
      loadedOriginActivationGeneration: orgCtx.loadedOriginActivationGeneration,
      savedAutomaticDraft,
      automaticDraft: listed.automaticDraft,
      workspaces: listed.workspaces,
      ...(visibleOutgoingPromotions.length > 0 ? { outgoingPromotions: visibleOutgoingPromotions } : {}),
      ...(savedCurrent ? { savedCurrent } : {}),
    };

    broadcastServerEvent({
      type: "webui_workspace_loaded",
      workspaceId: committed.workspaceId,
      workspaceName: destination.name,
      targetWorkspaceId: tx.targetId ?? committed.workspaceId,
      tabCount: liveTabsSnapshot.length,
      warningCount: warnings.length,
      closedIds,
      idMap,
      groups,
      activeTabId,
      warnings,
      partial,
      tabs: liveTabsSnapshot,
      organization: orgCtx,
      loadedRevisionId: orgCtx.loadedRevisionId,
      loadedOriginActivationGeneration: orgCtx.loadedOriginActivationGeneration,
      savedAutomaticDraft,
      automaticDraft: listed.automaticDraft,
      workspaces: listed.workspaces,
      ...(visibleOutgoingPromotions.length > 0 ? { outgoingPromotions: visibleOutgoingPromotions } : {}),
      ...(savedCurrent ? { savedCurrentId: savedCurrent.workspace.id } : {}),
    });

    return data;
  }

  /**
   * Reconciles and recovers any pending/uncertain workspace switch before
   * accepting new reads or mutations. Assumes switch serialization is already
   * held when `holdingSwitchLock` is true.
   */
  async function runSwitchRecovery({ holdingSwitchLock = false } = {}) {
    if (!isScopedMode()) return { ok: true, recovered: false, resolution: "clean" };
    const store = getStore();
    if (!pendingUncertainTransaction && !store.needsSwitchRecovery?.()) {
      const status = store.getStatus();
      if (status.readOnly) {
        return {
          ok: false,
          recovered: false,
          degraded: true,
          code: status.errorCode || "STORE_READ_ONLY",
          message: "Sidebar organization storage is in non-recoverable read-only degraded mode.",
          recoverable: false,
        };
      }
      return { ok: true, recovered: false, resolution: "clean" };
    }

    const execute = async () => {
      const tx = pendingUncertainTransaction;
      const contextOverride = tx
        ? {
            switchId: tx.switchId,
            phase: tx.phase || "commit",
            fromWorkspaceId: tx.fromWorkspaceId,
            fromActivationGeneration: tx.fromActivationGeneration,
            destination: tx.destination || null,
            expectedCommit: tx.expectedCommit || null,
            ...(tx.phase === "abort"
              ? {
                  preserveStagedAutomaticDraft: Boolean(tx.preserveStagedAutomaticDraft),
                  recoverOutgoing: Boolean(tx.recoverOutgoing),
                  bumpActivationGeneration: Boolean(tx.bumpActivationGeneration),
                }
              : {}),
          }
        : null;

      const rec = await sidebarOrganization.withStoreWrite(() => store.recoverPendingSwitch(contextOverride));
      if (!rec.ok) {
        return {
          ok: false,
          recovered: false,
          degraded: true,
          code: rec.code,
          message: rec.message,
          recoverable: rec.recoverable,
        };
      }

      if (rec.resolution === "committed" && rec.commitResult) {
        pendingUncertainTransaction = null;
        if (tx && tx.switchId === rec.commitResult.switchId && !restoredSwitchIds.has(tx.switchId)) {
          const loadData = await completeCommittedRestore(tx, rec.commitResult);
          return {
            ok: true,
            recovered: true,
            resolution: "committed",
            data: loadData,
          };
        }
        sidebarOrganization.broadcastRevision(rec.commitResult.revision);
        return {
          ok: true,
          recovered: true,
          resolution: "committed",
        };
      }

      pendingUncertainTransaction = null;
      if (rec.recovered) {
        sidebarOrganization.broadcastRevision(rec.revision);
      }
      return {
        ok: true,
        recovered: Boolean(rec.recovered),
        resolution: rec.resolution,
        report: rec.report || null,
      };
    };

    if (holdingSwitchLock) {
      return execute();
    }

    if (activeRecoveryPromise) {
      return activeRecoveryPromise;
    }

    switchInProgress = true;
    switchSequence += 1;
    const promise = execute().finally(() => {
      switchSequence += 1;
      switchInProgress = false;
      if (activeRecoveryPromise === promise) {
        activeRecoveryPromise = null;
      }
    });
    activeRecoveryPromise = promise;
    return promise;
  }

  async function recoverPendingSwitch() {
    if (!isStartupReady()) {
      throw makeWorkspaceHttpError(503, "STARTUP_INCOMPLETE", "Startup and tab restoration have not completed.");
    }
    if (switchInProgress && !activeRecoveryPromise) {
      throw makeWorkspaceHttpError(409, "WORKSPACE_SWITCH_IN_PROGRESS", "A workspace switch is in progress. Retry shortly.");
    }
    return runSwitchRecovery({ holdingSwitchLock: false });
  }

  async function listWorkspaces() {
    assertNotSwitchingForRead();
    if (!isScopedMode()) {
      return { workspaces: await legacyWorkspaces.list() };
    }
    await runSwitchRecovery({ holdingSwitchLock: false });
    const store = getStore();
    try {
      const listed = await store.listAllWorkspaces();
      return {
        workspaces: listed.workspaces,
        automaticDraft: listed.automaticDraft,
        namedLimit: listed.namedLimit,
        organization: publicContext(),
        ...(listed.v1Error ? { v1Error: listed.v1Error } : {}),
        ...(listed.pendingNamedSave ? { pendingNamedSave: listed.pendingNamedSave } : {}),
      };
    } catch (error) {
      throw mapStoreError(error);
    }
  }

  async function saveWorkspace(body = {}) {
    assertAdmittedForMutation();
    if (!isPlainObject(body)) {
      throw makeWorkspaceHttpError(400, "INVALID_REQUEST", "Workspace save body must be a JSON object.");
    }

    if (!isScopedMode()) {
      if (!getTabs().length) {
        throw makeWorkspaceHttpError(400, "WORKSPACE_EMPTY", "A workspace requires at least one open thread");
      }
      const descriptors = await restorableTabsForRestart();
      if (!descriptors.length) {
        throw makeWorkspaceHttpError(400, "WORKSPACE_EMPTY", "A workspace requires at least one open thread");
      }
      let data;
      try {
        data = await legacyWorkspaces.save({
          name: body.name,
          groups: body.groups,
          activeTabId: body.activeTabId,
          overwrite: body.overwrite === true,
          tabs: descriptors,
        });
      } catch (error) {
        if (error?.code === "WORKSPACE_NAME_CONFLICT") {
          throw makeWorkspaceHttpError(409, "WORKSPACE_NAME_CONFLICT", error.message);
        }
        throw mapStoreError(error);
      }
      broadcastServerEvent({
        type: "webui_workspace_saved",
        workspaceId: data.workspace.id,
        workspaceName: data.workspace.name,
        tabCount: data.workspace.tabCount,
        evictedIds: data.evicted.map((workspace) => workspace.id),
      });
      return data;
    }

    await runSwitchRecovery({ holdingSwitchLock: false });
    const store = getStore();
    if (store.getStatus().readOnly) {
      throw makeWorkspaceHttpError(503, "STORE_READ_ONLY", "Sidebar organization storage is currently read-only.", publicContext());
    }
    if (sessionPathReservations?.hasMutations()) {
      throw makeWorkspaceHttpError(409, "TARGET_BUSY", "A conversation is being changed. Try again when it has finished.");
    }

    try {
      assertNoDraftData(body, "workspace save request");
    } catch (error) {
      throw mapStoreError(error);
    }

    const { context: envContext } = validateOptionalEnvelope(body);
    const hasLocalDraftsHint = validateBooleanHint(body.hasLocalDraftsHint, "hasLocalDraftsHint");
    validateBooleanHint(body.localDraftsDirty, "localDraftsDirty");

    const { openMembers: liveOpenMembers, preStopByTabId } = await captureScopedOpenMembersWithPreStop();
    const activeLayout = typeof store.getActiveWorkspaceLayout === "function"
      ? store.getActiveWorkspaceLayout()
      : null;
    const hasRecoveredOutgoing = activeLayout?.recoveredInterruptedOutgoing === true;
    const mergedSaveOutgoing = hasRecoveredOutgoing
      ? await mergeRecoveredOutgoingWithLive({
          liveMembers: liveOpenMembers,
          preStopByTabId,
          activeLayout,
          requestedGroups: body.groups,
          requestedActiveTabId: body.activeTabId,
          requestedHasLocalDraftsHint: hasLocalDraftsHint,
        })
      : {
          openMembers: liveOpenMembers,
          groups: Array.isArray(body.groups) ? body.groups : [],
          activeTabId: typeof body.activeTabId === "string" ? body.activeTabId : null,
          hasLocalDraftsHint,
          hasUnmaterializedRecovered: false,
        };
    const trimmedName = typeof body.name === "string" && body.name.trim()
      ? body.name.trim()
      : defaultWorkspaceName(mergedSaveOutgoing.openMembers, defaultCwd());

    let saved;
    try {
      saved = await sidebarOrganization.withStoreWrite(() => store.saveNamedWorkspace({
        name: trimmedName,
        openMembers: mergedSaveOutgoing.openMembers,
        groups: mergedSaveOutgoing.groups,
        activeTabId: mergedSaveOutgoing.activeTabId,
        hasLocalDraftsHint: mergedSaveOutgoing.hasLocalDraftsHint,
        overwrite: body.overwrite === true,
        preserveRecoveredInterruptedOutgoing: Boolean(mergedSaveOutgoing.hasUnmaterializedRecovered),
        workspaceId: envContext.workspaceId,
        activationGeneration: envContext.activationGeneration,
      }));
    } catch (error) {
      throw mapStoreError(error);
    }

    const listed = await store.listAllWorkspaces();
    const orgCtx = publicContext();
    broadcastServerEvent({
      type: "webui_workspace_saved",
      workspaceId: saved.workspace.id,
      workspaceName: saved.workspace.name,
      revisionId: saved.workspace.revisionId,
      tabCount: saved.workspace.tabCount,
      evictedIds: [],
      workspaces: listed.workspaces,
      automaticDraft: listed.automaticDraft,
      organization: orgCtx,
    });
    return {
      workspace: saved.workspace,
      workspaces: listed.workspaces,
      automaticDraft: listed.automaticDraft,
      evicted: [],
      organization: orgCtx,
    };
  }

  async function deleteWorkspace(id) {
    assertAdmittedForMutation();
    const requestedId = typeof id === "string" ? id.trim() : "";
    if (!requestedId || requestedId.includes("/")) {
      throw makeWorkspaceHttpError(404, "WORKSPACE_NOT_FOUND", "Workspace not found");
    }

    if (!isScopedMode()) {
      const data = await legacyWorkspaces.remove(requestedId);
      if (!data) throw makeWorkspaceHttpError(404, "WORKSPACE_NOT_FOUND", "Workspace not found");
      broadcastServerEvent({ type: "webui_workspace_deleted", workspaceId: data.deletedId });
      return data;
    }

    if (requestedId === AUTOMATIC_WORKSPACE_SLOT_ID) {
      throw makeWorkspaceHttpError(404, "WORKSPACE_NOT_FOUND", "Workspace not found");
    }
    await runSwitchRecovery({ holdingSwitchLock: false });
    const store = getStore();
    if (store.getStatus().readOnly) {
      throw makeWorkspaceHttpError(503, "STORE_READ_ONLY", "Sidebar organization storage is currently read-only.", publicContext());
    }

    let deleted;
    try {
      deleted = await sidebarOrganization.withStoreWrite(() => store.deleteNamedWorkspace(requestedId));
    } catch (error) {
      throw mapStoreError(error);
    }
    if (!deleted) {
      throw makeWorkspaceHttpError(404, "WORKSPACE_NOT_FOUND", "Workspace not found");
    }

    const listed = await store.listAllWorkspaces();
    const orgCtx = publicContext();
    broadcastServerEvent({
      type: "webui_workspace_deleted",
      workspaceId: deleted.deletedId,
      workspaces: listed.workspaces,
      automaticDraft: listed.automaticDraft,
      organization: orgCtx,
    });
    return {
      deletedId: deleted.deletedId,
      workspaces: listed.workspaces,
      automaticDraft: listed.automaticDraft,
      organization: orgCtx,
    };
  }

  async function loadLegacyWorkspace(id, body = {}) {
    const workspace = await legacyWorkspaces.get(id);
    if (!workspace) throw makeWorkspaceHttpError(404, "WORKSPACE_NOT_FOUND", "Workspace not found");

    const openTabIds = getTabs().map((tab) => tab.id);
    let closedIds = [];
    let savedCurrent;
    if (openTabIds.length) {
      const intent = workspaceReplacementIntent(body, { allowAutoSave: false });
      if (intent.saveCurrent) {
        const descriptors = await restorableTabsForRestart();
        const descriptorIds = new Set(descriptors.map((descriptor) => descriptor.id));
        if (descriptors.length !== openTabIds.length || openTabIds.some((tabId) => !descriptorIds.has(tabId))) {
          throw makeWorkspaceHttpError(
            400,
            "WORKSPACE_V1_OVER_TAB_LIMIT",
            `Only ${restoreTabLimit} open threads can be saved; close some threads or choose Load without saving`,
          );
        }
        try {
          savedCurrent = await legacyWorkspaces.save({
            name: intent.saveCurrent.name,
            groups: intent.saveCurrent.groups,
            activeTabId: intent.saveCurrent.activeTabId,
            overwrite: intent.saveCurrent.overwrite === true,
            tabs: descriptors,
          });
        } catch (error) {
          if (error?.code === "WORKSPACE_NAME_CONFLICT") {
            throw makeWorkspaceHttpError(409, "WORKSPACE_NAME_CONFLICT", error.message);
          }
          throw mapStoreError(error);
        }
        broadcastServerEvent({
          type: "webui_workspace_saved",
          workspaceId: savedCurrent.workspace.id,
          workspaceName: savedCurrent.workspace.name,
          tabCount: savedCurrent.workspace.tabCount,
          evictedIds: savedCurrent.evicted.map((ws) => ws.id),
        });
      }
      if (!openTabsUnchanged(openTabIds)) {
        const savedNote = savedCurrent ? "The current workspace was saved, but " : "";
        throw makeWorkspaceHttpError(409, "TAB_CONFIRMATION_MISMATCH", `${savedNote}open threads changed before the workspace could be replaced`);
      }
      const closeReport = await closeTabsReport(openTabIds, { allowEmpty: true, reason: "workspace_switch" });
      closedIds = closeReport.closed.map((tab) => tab.id);
      if (closeReport.failed.length) {
        const first = closeReport.failed[0];
        throw makeWorkspaceHttpError(
          500,
          "WORKSPACE_STOP_FAILED",
          first?.message || "Could not stop all open threads before loading the workspace.",
          {
            closedIds,
            failed: closeReport.failed,
            tabs: listTabs(),
            activeTabId: firstTabId(),
          },
        );
      }
    }

    const warnings = [];
    const idMap = {};
    for (const descriptor of workspace.tabs) {
      try {
        const preflighted = await legacyWorkspaceLoadDescriptor(descriptor, warnings);
        const tab = preflighted.sessionFile
          ? await openSessionOnce(preflighted.sessionFile, async () => {
              if ((await statPath(preflighted.sessionFile).catch(() => null))?.isFile()) {
                return createTab({ ...preflighted, allowDuringWorkspaceSwitch: true });
              }
              if (preflighted.workspaceKind === "no-project") {
                throw makeWorkspaceHttpError(400, "NO_PROJECT_SESSION_UNAVAILABLE", "No Project saved session file is unavailable");
              }
              warnings.push(workspaceLoadWarning(
                descriptor.id,
                "missing_session_file",
                "The saved session file is unavailable; opened a fresh session instead.",
              ));
              const { sessionFile: _missing, ...fresh } = preflighted;
              return createTab({ ...fresh, allowDuringWorkspaceSwitch: true });
            })
          : await createTab({ ...preflighted, allowDuringWorkspaceSwitch: true });
        idMap[descriptor.id] = tab.id;
      } catch (error) {
        warnings.push(workspaceLoadWarning(descriptor.id, "tab_create_failed", `Could not restore this thread: ${sanitizeError(error)}`));
      }
    }
    const groups = workspace.groups.map((group) => ({
      title: group.title,
      tabIds: group.tabIds.map((tabId) => idMap[tabId]).filter(Boolean),
    })).filter((group) => group.tabIds.length);
    const activeTabId = workspace.activeTabId ? idMap[workspace.activeTabId] || null : null;
    const data = {
      tabs: listTabs(),
      idMap,
      groups,
      activeTabId,
      warnings,
      closedIds,
      ...(savedCurrent ? { savedCurrent } : {}),
    };
    broadcastServerEvent({
      type: "webui_workspace_loaded",
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      tabCount: data.tabs.length,
      warningCount: warnings.length,
      closedIds,
      idMap,
      groups,
      activeTabId,
      warnings,
      ...(savedCurrent ? { savedCurrentId: savedCurrent.workspace.id } : {}),
    });
    return data;
  }

  async function loadScopedWorkspace(id, body = {}) {
    await runSwitchRecovery({ holdingSwitchLock: true });
    const store = getStore();
    if (store.getStatus().readOnly) {
      throw makeWorkspaceHttpError(503, "STORE_READ_ONLY", "Sidebar organization storage is currently read-only.", publicContext());
    }
    if (!isPlainObject(body)) {
      throw makeWorkspaceHttpError(400, "INVALID_REQUEST", "Workspace load body must be a JSON object.");
    }
    try {
      assertNoDraftData(body, "workspace load request");
    } catch (error) {
      throw mapStoreError(error);
    }

    const isAutomaticDraft = id === AUTOMATIC_WORKSPACE_SLOT_ID;
    const targetKind = isAutomaticDraft ? "automatic_draft" : "named";
    const targetId = isAutomaticDraft ? null : id;

    validateOptionalEnvelope(body);
    const hasLocalDraftsHint = validateBooleanHint(body.hasLocalDraftsHint, "hasLocalDraftsHint");
    const localDraftsDirty = validateBooleanHint(body.localDraftsDirty, "localDraftsDirty");
    let targetRevisionId = null;
    if (body.targetRevisionId !== undefined && body.targetRevisionId !== null) {
      if (!isNonEmptyBoundedString(body.targetRevisionId, 128)) {
        throw makeWorkspaceHttpError(400, "INVALID_REVISION_ID", "targetRevisionId must be a non-empty string.");
      }
      targetRevisionId = body.targetRevisionId.trim();
    }

    const openTabIds = getTabs().map((tab) => tab.id);
    let intent = { autoSaveCurrent: true };
    if (openTabIds.length > 0) {
      intent = workspaceReplacementIntent(body, { allowAutoSave: true });
    } else if (Object.hasOwn(body, "discardCurrent")) {
      if (body.discardCurrent !== true) {
        throw makeWorkspaceHttpError(400, "INVALID_REPLACEMENT_INTENT", "discardCurrent must be true when provided.");
      }
      intent = { discardCurrent: true };
    }

    // Validate confirmed tabs + action tokens BEFORE any mutation or save.
    const { actionTokens } = validateConfirmedTabs(body.confirmedTabs, openTabIds);
    const outgoingActivation = sidebarOrganization.getCurrentActivation();

    // Capture verified open members (with live identity/activity reconciliation) BEFORE staging.
    const capturedOutgoing = openTabIds.length > 0
      ? await captureScopedOpenMembersWithPreStop()
      : { openMembers: [], preStopByTabId: new Map() };
    const openMembers = capturedOutgoing.openMembers;
    const preStopByTabId = capturedOutgoing.preStopByTabId;
    const activeLayoutBeforeStage = typeof store.getActiveWorkspaceLayout === "function"
      ? store.getActiveWorkspaceLayout()
      : null;
    const hadRecoveredOutgoing = activeLayoutBeforeStage?.recoveredInterruptedOutgoing === true;

    // Revalidate that no tabs, tokens, activity, or activation drifted while capturing.
    if (!openTabsUnchanged(openTabIds)) {
      throw makeWorkspaceHttpError(
        409,
        "TAB_CONFIRMATION_MISMATCH",
        "Open threads changed before the workspace could be replaced.",
        publicContext(),
      );
    }
    validateConfirmedTabs(body.confirmedTabs, openTabIds);
    const actAfterCapture = sidebarOrganization.getCurrentActivation();
    if (
      actAfterCapture.workspaceId !== outgoingActivation.workspaceId
      || actAfterCapture.activationGeneration !== outgoingActivation.activationGeneration
    ) {
      throw makeWorkspaceHttpError(409, "STALE_ACTIVATION", "Workspace activation changed before switching.", publicContext());
    }
    if (sessionPathReservations?.hasMutations()) {
      throw makeWorkspaceHttpError(409, "TARGET_BUSY", "A conversation is being changed. Try again when it has finished.");
    }

    // Legacy explicit save-and-load compatibility: save outgoing workspace by name first.
    let savedCurrent;
    let mergedSaveCurrent = null;
    let outgoingGroups = body.groups !== undefined ? (Array.isArray(body.groups) ? body.groups : []) : undefined;
    let outgoingActiveTabId = body.activeTabId !== undefined ? (typeof body.activeTabId === "string" ? body.activeTabId : null) : undefined;
    if (intent.saveCurrent && openTabIds.length > 0) {
      const saveCurrentGroups = Array.isArray(intent.saveCurrent.groups) ? intent.saveCurrent.groups : [];
      const saveCurrentActiveTabId = typeof intent.saveCurrent.activeTabId === "string" ? intent.saveCurrent.activeTabId : null;
      mergedSaveCurrent = hadRecoveredOutgoing
        ? await mergeRecoveredOutgoingWithLive({
            liveMembers: openMembers,
            preStopByTabId,
            activeLayout: activeLayoutBeforeStage,
            requestedGroups: intent.saveCurrent.groups !== undefined ? saveCurrentGroups : undefined,
            requestedActiveTabId: intent.saveCurrent.activeTabId !== undefined ? saveCurrentActiveTabId : undefined,
            requestedHasLocalDraftsHint: hasLocalDraftsHint,
          })
        : {
            openMembers,
            groups: saveCurrentGroups,
            activeTabId: saveCurrentActiveTabId,
            hasLocalDraftsHint,
            hasUnmaterializedRecovered: false,
          };
      const saveName = typeof intent.saveCurrent.name === "string" && intent.saveCurrent.name.trim()
        ? intent.saveCurrent.name.trim()
        : defaultWorkspaceName(mergedSaveCurrent.openMembers, defaultCwd());
      outgoingGroups = mergedSaveCurrent.groups;
      outgoingActiveTabId = mergedSaveCurrent.activeTabId;
      let savedResult;
      try {
        savedResult = await sidebarOrganization.withStoreWrite(() => store.saveNamedWorkspace({
          name: saveName,
          openMembers: mergedSaveCurrent.openMembers,
          groups: mergedSaveCurrent.groups,
          activeTabId: mergedSaveCurrent.activeTabId,
          hasLocalDraftsHint: mergedSaveCurrent.hasLocalDraftsHint,
          overwrite: intent.saveCurrent.overwrite === true,
          preserveRecoveredInterruptedOutgoing: Boolean(mergedSaveCurrent.hasUnmaterializedRecovered),
          workspaceId: outgoingActivation.workspaceId,
          activationGeneration: outgoingActivation.activationGeneration,
        }));
      } catch (error) {
        throw mapStoreError(error);
      }
      const listedAfterSave = await store.listAllWorkspaces();
      const orgAfterSave = publicContext();
      savedCurrent = {
        workspace: savedResult.workspace,
        workspaces: listedAfterSave.workspaces,
        automaticDraft: listedAfterSave.automaticDraft,
        evicted: [],
        organization: orgAfterSave,
      };
      broadcastServerEvent({
        type: "webui_workspace_saved",
        workspaceId: savedResult.workspace.id,
        workspaceName: savedResult.workspace.name,
        revisionId: savedResult.workspace.revisionId,
        tabCount: savedResult.workspace.tabCount,
        evictedIds: [],
        workspaces: listedAfterSave.workspaces,
        automaticDraft: listedAfterSave.automaticDraft,
        organization: orgAfterSave,
      });

      if (!openTabsUnchanged(openTabIds)) {
        throw makeWorkspaceHttpError(
          409,
          "TAB_CONFIRMATION_MISMATCH",
          "The current workspace was saved, but open threads changed before the workspace could be replaced.",
          publicContext(),
        );
      }
      validateConfirmedTabs(body.confirmedTabs, openTabIds);
    }

    // Stage destination + outgoing recovery durably BEFORE stopping any tabs.
    const latestLayoutForStage = typeof store.getActiveWorkspaceLayout === "function"
      ? store.getActiveWorkspaceLayout()
      : activeLayoutBeforeStage;
    const stillHasRecoveredOutgoing = latestLayoutForStage?.recoveredInterruptedOutgoing === true;
    const mergedStageOutgoing = mergedSaveCurrent
      ? mergedSaveCurrent
      : stillHasRecoveredOutgoing
        ? await mergeRecoveredOutgoingWithLive({
            liveMembers: openMembers,
            preStopByTabId,
            activeLayout: latestLayoutForStage,
            requestedGroups: outgoingGroups,
            requestedActiveTabId: outgoingActiveTabId,
            requestedHasLocalDraftsHint: hasLocalDraftsHint,
          })
        : {
            openMembers,
            groups: outgoingGroups,
            activeTabId: outgoingActiveTabId,
            hasLocalDraftsHint,
          };

    let staged;
    try {
      staged = await sidebarOrganization.withStoreWrite(() => store.stageWorkspaceSwitch({
        targetKind,
        targetId,
        targetRevisionId,
        outgoingContext: {
          openMembers: mergedStageOutgoing.openMembers,
          groups: mergedStageOutgoing.groups,
          activeTabId: mergedStageOutgoing.activeTabId,
          hasLocalDraftsHint: mergedStageOutgoing.hasLocalDraftsHint,
          localDraftsDirty,
        },
        forceDiscardOutgoing: intent.discardCurrent === true,
        workspaceId: outgoingActivation.workspaceId,
        activationGeneration: outgoingActivation.activationGeneration,
      }));
    } catch (error) {
      if (error?.uncertain === true || store.getStatus().readOnly) {
        sidebarOrganization.broadcastRevision();
      }
      throw mapStoreError(error);
    }

    // Final pre-stop revalidation after staging.
    const abortWithoutDestroyingDraft = async (preserveOutgoing = false, { recoverOutgoing = false } = {}) => {
      try {
        return await sidebarOrganization.withStoreWrite(() => store.abortWorkspaceSwitch(staged.switchId, {
          preserveStagedAutomaticDraft: preserveOutgoing,
          recoverOutgoing,
        }));
      } catch (abortError) {
        if (
          abortError?.recoverable !== false
          && (abortError?.uncertain === true || (store.getStatus().readOnly && store.needsSwitchRecovery?.()))
        ) {
          pendingUncertainTransaction = {
            switchId: staged.switchId,
            phase: "abort",
            fromWorkspaceId: outgoingActivation.workspaceId,
            fromActivationGeneration: outgoingActivation.activationGeneration,
            preserveStagedAutomaticDraft: preserveOutgoing,
            recoverOutgoing,
            bumpActivationGeneration: false,
          };
          sidebarOrganization.broadcastRevision();
        }
        return { ok: false, aborted: false, savedAutomaticDraft: false, error: abortError };
      }
    };

    if (!openTabsUnchanged(openTabIds)) {
      await abortWithoutDestroyingDraft(false);
      throw makeWorkspaceHttpError(
        409,
        "TAB_CONFIRMATION_MISMATCH",
        "Open threads changed before the workspace could be replaced.",
        publicContext(),
      );
    }
    try {
      validateConfirmedTabs(body.confirmedTabs, openTabIds);
    } catch (error) {
      await abortWithoutDestroyingDraft(false);
      throw error;
    }

    await testHooks.beforeStopTabs?.({ staged, openTabIds });

    // Stop outgoing tabs with reason "workspace_switch" (no Close settlement, no Undo).
    let closedIds = [];
    let willSaveAutomaticDraft = Boolean(staged.willSaveAutomaticDraft);
    let visibleOutgoingPromotions = [];
    const stagedSavedTabIds = new Set(
      openMembers
        .filter((member) => !member.legacyPathOnly && member.sessionFile && member.sessionId)
        .map((member) => member.id),
    );
    const stagedLiveTokenByTabId = new Map(
      openMembers
        .filter((member) => !member.legacyPathOnly && !member.sessionFile && typeof member.liveToken === "string" && member.liveToken.trim())
        .map((member) => [member.id, member.liveToken.trim()]),
    );

    if (openTabIds.length > 0) {
      const closeReport = await closeTabsReport(openTabIds, {
        allowEmpty: true,
        actionTokens,
        reason: "workspace_switch",
      });
      closedIds = closeReport.closed.map((tab) => tab.id);

      // Verify any exit-flushed saved conversations against pre-stop identity
      // (requiring BOTH path and sessionId — never path alone or a replacement)
      // and persist promotions into the staged outgoing draft & working copy
      // BEFORE partial-failure abort or switch commit.
      const verifiedPromotions = [];
      const verifiedFlushedPaths = [];
      for (const closedTab of closeReport.closed) {
        if (!closedTab || stagedSavedTabIds.has(closedTab.id)) continue;
        const closedLifecycle = closedTab.closedLifecycle || null;
        const preStop = preStopByTabId.get(closedTab.id) || null;
        const transient = closedLifecycle?.preStopIdentity?.transient || preStop?.transient || null;
        if (!transient?.token) continue;
        const stagedToken = stagedLiveTokenByTabId.get(closedTab.id);
        if (stagedToken && stagedToken !== transient.token) continue;

        let candidateFile = null;
        let candidateSessionId = null;
        if (closedLifecycle?.verifiedSaved?.path && closedLifecycle?.verifiedSaved?.sessionId) {
          candidateFile = closedLifecycle.verifiedSaved.path;
          candidateSessionId = closedLifecycle.verifiedSaved.sessionId;
        } else if (closedLifecycle?.preStopIdentity?.saved?.path && closedLifecycle?.preStopIdentity?.saved?.sessionId) {
          candidateFile = closedLifecycle.preStopIdentity.saved.path;
          candidateSessionId = closedLifecycle.preStopIdentity.saved.sessionId;
        } else if (
          typeof closedLifecycle?.preStopSessionFile === "string" && closedLifecycle.preStopSessionFile.trim()
          && typeof closedLifecycle?.preStopSessionId === "string" && closedLifecycle.preStopSessionId.trim()
        ) {
          candidateFile = closedLifecycle.preStopSessionFile.trim();
          candidateSessionId = closedLifecycle.preStopSessionId.trim();
        } else if (preStop?.sessionFile && preStop?.sessionId) {
          candidateFile = preStop.sessionFile;
          candidateSessionId = preStop.sessionId;
        }
        if (!candidateFile || !candidateSessionId) continue;

        const validation = await sessionHistory.validateTarget({
          sessionPath: candidateFile,
          sessionId: candidateSessionId,
        }).catch(() => null);
        if (
          validation
          && (validation.ok === true || validation.status === "hidden")
          && validation.id === candidateSessionId
          && typeof validation.path === "string"
          && validation.path
        ) {
          verifiedPromotions.push({
            tabId: closedTab.id,
            transient,
            saved: {
              kind: "saved",
              path: validation.path,
              sessionId: validation.id,
            },
            visible: validation.ok === true,
          });
          verifiedFlushedPaths.push(validation.path);
        }
      }

      if (closeReport.closed.length > 0) {
        const closedPaths = [
          ...closeReport.closedSessions.map((item) => item.sessionPath),
          ...closeReport.closed.map((tab) => tab.closedSessionFile),
          ...verifiedFlushedPaths,
        ].filter(Boolean);
        onHistoryClosed(closedPaths);
      }

      let promotionError = null;
      if (verifiedPromotions.length > 0) {
        try {
          const promoResult = await sidebarOrganization.withStoreWrite(() => store.promotePendingSwitchOutgoingMembers({
            switchId: staged.switchId,
            promotions: verifiedPromotions.map(({ tabId, transient, saved }) => ({ tabId, transient, saved })),
          }));
          if (promoResult && typeof promoResult.willSaveAutomaticDraft === "boolean") {
            willSaveAutomaticDraft = promoResult.willSaveAutomaticDraft;
          }
          const visibleByTabId = new Set(verifiedPromotions.filter((item) => item.visible).map((item) => item.tabId));
          visibleOutgoingPromotions = (Array.isArray(promoResult?.promoted) ? promoResult.promoted : [])
            .filter((item) => visibleByTabId.has(item.tabId))
            .map((item) => ({
              tabId: item.tabId,
              previousToken: item.previousToken,
              target: { kind: "saved", path: item.saved.path, sessionId: item.saved.sessionId },
            }));
        } catch (error) {
          promotionError = error;
        }
      }

      if (closeReport.failed.length > 0) {
        // Never overwrite a selected automatic draft when stopping failed!
        // On partial stops for a non-draft target, preserve the staged outgoing draft.
        const hasRecoveredMembers = closedIds.length > 0 || stillHasRecoveredOutgoing;
        const shouldPreserveOutgoing = hasRecoveredMembers && targetKind !== "automatic_draft" && willSaveAutomaticDraft === true;
        const abortResult = await abortWithoutDestroyingDraft(shouldPreserveOutgoing, { recoverOutgoing: hasRecoveredMembers });
        const listedAfterFail = await store.listAllWorkspaces().catch(() => ({ workspaces: [], automaticDraft: automaticDraftSummary() }));
        const orgAfterFail = publicContext();
        const firstFailure = closeReport.failed[0];
        const tokenConflict = /changed since you confirmed/i.test(firstFailure?.message || "");
        const errorCode = tokenConflict ? "ACTIVITY_CHANGED" : "WORKSPACE_STOP_FAILED";
        const statusCode = tokenConflict ? 409 : 500;
        const message = closedIds.length > 0
          ? `Stopped ${closedIds.length} thread${closedIds.length === 1 ? "" : "s"}, but could not stop ${closeReport.failed.length}: ${firstFailure?.message || "stop failed"}`
          : (firstFailure?.message || "Could not stop open threads before switching workspaces.");
        throw makeWorkspaceHttpError(statusCode, errorCode, message, {
          closedIds,
          failed: closeReport.failed,
          tabs: listTabs(),
          activeTabId: firstTabId(),
          savedAutomaticDraft: Boolean(abortResult?.savedAutomaticDraft),
          automaticDraft: listedAfterFail.automaticDraft,
          workspaces: listedAfterFail.workspaces,
          organization: orgAfterFail,
          ...(visibleOutgoingPromotions.length > 0 ? { outgoingPromotions: visibleOutgoingPromotions } : {}),
          ...(promotionError ? { promotionErrorCode: mapStoreError(promotionError).code } : {}),
        });
      }

      if (promotionError) {
        const hasRecoveredMembers = closedIds.length > 0 || stillHasRecoveredOutgoing;
        const shouldPreserveOutgoing = hasRecoveredMembers && targetKind !== "automatic_draft" && willSaveAutomaticDraft === true;
        const abortResult = store.getStatus().readOnly
          ? { ok: false, aborted: false, savedAutomaticDraft: false }
          : await abortWithoutDestroyingDraft(shouldPreserveOutgoing, { recoverOutgoing: hasRecoveredMembers });
        if (
          promotionError?.recoverable !== false
          && (promotionError?.uncertain === true || (store.getStatus().readOnly && store.needsSwitchRecovery?.()))
        ) {
          pendingUncertainTransaction = {
            switchId: staged.switchId,
            phase: "promote",
            fromWorkspaceId: outgoingActivation.workspaceId,
            fromActivationGeneration: outgoingActivation.activationGeneration,
          };
        }
        if (promotionError?.uncertain === true || store.getStatus().readOnly) {
          sidebarOrganization.broadcastRevision();
        }
        const listedAfterErr = await store.listAllWorkspaces().catch(() => ({ workspaces: [], automaticDraft: automaticDraftSummary() }));
        const mapped = mapStoreError(promotionError);
        throw makeWorkspaceHttpError(mapped.statusCode, mapped.code, mapped.message, {
          closedIds,
          tabs: listTabs(),
          activeTabId: firstTabId(),
          savedAutomaticDraft: Boolean(abortResult?.savedAutomaticDraft),
          automaticDraft: listedAfterErr.automaticDraft,
          workspaces: listedAfterErr.workspaces,
          organization: publicContext(),
        });
      }
    }

    // Atomically commit active pointer, activationGeneration, and automatic draft slot.
    await testHooks.beforeCommitSwitch?.({ staged, closedIds });
    let committed;
    try {
      committed = await sidebarOrganization.withStoreWrite(() => store.commitWorkspaceSwitch(staged.switchId));
    } catch (error) {
      if (error?.code === "SIMULATED_CRASH") throw error;
      if (
        error?.recoverable !== false
        && (error?.uncertain === true || (store.getStatus().readOnly && store.needsSwitchRecovery?.()))
      ) {
        pendingUncertainTransaction = {
          switchId: staged.switchId,
          phase: "commit",
          targetId: id,
          fromWorkspaceId: outgoingActivation.workspaceId,
          fromActivationGeneration: outgoingActivation.activationGeneration,
          destination: staged.destination,
          expectedCommit: {
            workspaceId: staged.destination.workspaceId,
            activationGeneration: outgoingActivation.activationGeneration + 1,
          },
          warnings: staged.warnings,
          closedIds,
          willSaveAutomaticDraft,
          visibleOutgoingPromotions,
          savedCurrent,
        };
      }
      if (error?.recovered === true || error?.uncertain === true || error?.reconciled === true) {
        sidebarOrganization.broadcastRevision();
      }
      const listedAfterErr = await store.listAllWorkspaces().catch(() => ({ workspaces: [], automaticDraft: automaticDraftSummary() }));
      const mapped = mapStoreError(error);
      throw makeWorkspaceHttpError(mapped.statusCode, mapped.code, mapped.message, {
        closedIds,
        tabs: listTabs(),
        activeTabId: firstTabId(),
        savedAutomaticDraft: Boolean(error?.savedAutomaticDraft),
        automaticDraft: listedAfterErr.automaticDraft,
        workspaces: listedAfterErr.workspaces,
        organization: publicContext(),
        ...(error?.recovered === true ? { recovered: true, recoveryResolution: error.recoveryResolution || "rolled_back_to_source" } : {}),
        ...(error?.uncertain === true ? { uncertain: true, recoverable: error.recoverable !== false } : {}),
        ...(visibleOutgoingPromotions.length > 0 ? { outgoingPromotions: visibleOutgoingPromotions } : {}),
      });
    }

    return completeCommittedRestore({
      targetId: id,
      warnings: staged.warnings,
      closedIds,
      willSaveAutomaticDraft,
      visibleOutgoingPromotions,
      savedCurrent,
    }, committed);
  }

  function baselineMemberVerifiedKey(member) {
    if (!member || typeof member !== "object") return null;
    if (!member.legacyPathOnly && member.sessionFile && member.sessionId) {
      const saved = normalizeSavedIdentity({
        kind: "saved",
        path: member.sessionFile,
        sessionId: member.sessionId,
      });
      if (saved) return { kind: "saved", key: saved.key, token: typeof member.liveToken === "string" && member.liveToken.trim() ? member.liveToken.trim() : null };
    }
    if (!member.legacyPathOnly && !member.sessionFile && typeof member.liveToken === "string" && member.liveToken.trim()) {
      const token = member.liveToken.trim();
      return { kind: "transient", key: transientIdentityKey(token), token };
    }
    return null;
  }

  function liveTabMatchesBaselineMember(member, liveSnap, { allowUnverifiedLegacy = false, activationGeneration } = {}) {
    if (!member || !liveSnap || liveSnap.unresolved) return false;
    const expected = baselineMemberVerifiedKey(member);
    if (expected?.kind === "saved") {
      if (!liveSnap.saved?.path || !liveSnap.saved?.sessionId) return false;
      const liveSaved = normalizeSavedIdentity({
        kind: "saved",
        path: liveSnap.saved.path,
        sessionId: liveSnap.saved.sessionId,
      });
      return Boolean(liveSaved && liveSaved.key === expected.key);
    }
    if (expected?.kind === "transient") {
      // Matches either a still-unsaved tab with the same transient token OR a
      // restored unsaved tab that later promoted to its first saved session
      // without undergoing in-place replacement (which rotates the token).
      return Boolean(liveSnap.transient?.token && liveSnap.transient.token === expected.token);
    }
    if (!allowUnverifiedLegacy) return false;
    if (liveSnap.replacedSavedKey) return false;
    if (Number.isSafeInteger(liveSnap.generation) && liveSnap.generation > 1) return false;
    if (
      liveSnap.tabActivation
      && Number.isSafeInteger(activationGeneration)
      && liveSnap.tabActivation.activationGeneration !== activationGeneration
    ) {
      return false;
    }
    return true;
  }

  /**
   * Builds the authoritative restored workspace layout (`groups`, `idMap`,
   * `activeTabId`, `activationGeneration`, `workspaceId`) for `GET /api/tabs`
   * from durable working-copy layout + verified current live tab IDs.
   *
   * Matches `webui_workspace_loaded` semantics and never exposes hidden paths,
   * file paths, or private draft data.
   */
  function buildAuthoritativeWorkspaceLayout(tabList = null) {
    if (!isScopedMode()) return null;
    const store = getStore();
    if (!store || typeof store.getActiveWorkspaceLayout !== "function") return null;
    const wcLayout = store.getActiveWorkspaceLayout();
    const openMembers = Array.isArray(wcLayout.openMembers) ? wcLayout.openMembers : [];
    const baselineById = new Map(openMembers.map((member) => [member.id, member]));

    const liveIdsInResponse = Array.isArray(tabList)
      ? new Set(tabList.map((item) => item?.id).filter((id) => typeof id === "string" && id))
      : null;

    const liveSnapById = new Map();
    for (const tab of getTabs()) {
      if (!tab || tab.closing) continue;
      if (liveIdsInResponse && !liveIdsInResponse.has(tab.id)) continue;
      const snap = sidebarOrganization.captureTabIdentitySnapshot(tab);
      if (snap) liveSnapById.set(tab.id, snap);
    }

    const idMap = {};
    const claimedBaseIds = new Set();
    const claimedLiveIds = new Set();

    // 1. Honor explicit server-recorded live->baseline restore mappings when verified live continuity holds.
    for (const [liveId, baseId] of Object.entries(wcLayout.baselineMemberIdMap || {})) {
      if (claimedLiveIds.has(liveId) || claimedBaseIds.has(baseId)) continue;
      const member = baselineById.get(baseId);
      const snap = liveSnapById.get(liveId);
      if (!member || !snap) continue;
      if (!liveTabMatchesBaselineMember(member, snap, {
        allowUnverifiedLegacy: true,
        activationGeneration: wcLayout.activationGeneration,
      })) {
        continue;
      }
      idMap[baseId] = liveId;
      claimedBaseIds.add(baseId);
      claimedLiveIds.add(liveId);
    }

    // 2. Match direct IDs (e.g. after saveNamedWorkspace or supervisor restart) when verified identity matches.
    for (const member of openMembers) {
      if (claimedBaseIds.has(member.id) || claimedLiveIds.has(member.id)) continue;
      const snap = liveSnapById.get(member.id);
      if (!snap) continue;
      if (!liveTabMatchesBaselineMember(member, snap, { allowUnverifiedLegacy: false })) continue;
      idMap[member.id] = member.id;
      claimedBaseIds.add(member.id);
      claimedLiveIds.add(member.id);
    }

    // 3. Rebase remaining members by unique 1-to-1 verified saved or transient identity.
    const baseKeyCounts = new Map();
    for (const member of openMembers) {
      if (claimedBaseIds.has(member.id)) continue;
      const info = baselineMemberVerifiedKey(member);
      if (info?.key) baseKeyCounts.set(info.key, (baseKeyCounts.get(info.key) || 0) + 1);
    }
    const liveKeyCounts = new Map();
    const liveIdByUniqueKey = new Map();
    for (const [liveId, snap] of liveSnapById.entries()) {
      if (claimedLiveIds.has(liveId) || snap.unresolved) continue;
      const keys = [];
      if (snap.saved?.path && snap.saved?.sessionId) {
        const norm = normalizeSavedIdentity({ kind: "saved", path: snap.saved.path, sessionId: snap.saved.sessionId });
        if (norm) keys.push(norm.key);
      }
      if (snap.transient?.token) {
        keys.push(transientIdentityKey(snap.transient.token));
      }
      for (const key of keys) {
        liveKeyCounts.set(key, (liveKeyCounts.get(key) || 0) + 1);
        liveIdByUniqueKey.set(key, liveId);
      }
    }
    for (const member of openMembers) {
      if (claimedBaseIds.has(member.id)) continue;
      const info = baselineMemberVerifiedKey(member);
      if (!info?.key) continue;
      if (baseKeyCounts.get(info.key) !== 1 || liveKeyCounts.get(info.key) !== 1) continue;
      const liveId = liveIdByUniqueKey.get(info.key);
      if (!liveId || claimedLiveIds.has(liveId)) continue;
      const snap = liveSnapById.get(liveId);
      if (!liveTabMatchesBaselineMember(member, snap, { allowUnverifiedLegacy: false })) continue;
      idMap[member.id] = liveId;
      claimedBaseIds.add(member.id);
      claimedLiveIds.add(liveId);
    }

    const groups = (Array.isArray(wcLayout.groups) ? wcLayout.groups : [])
      .map((group) => ({
        title: group.title,
        tabIds: (Array.isArray(group.tabIds) ? group.tabIds : [])
          .map((baseTabId) => idMap[baseTabId])
          .filter((liveId) => typeof liveId === "string" && liveSnapById.has(liveId)),
      }))
      .filter((group) => group.tabIds.length > 0);
    const activeTabId = wcLayout.activeTabId && idMap[wcLayout.activeTabId] && liveSnapById.has(idMap[wcLayout.activeTabId])
      ? idMap[wcLayout.activeTabId]
      : null;

    return {
      groups,
      idMap,
      activeTabId,
      activationGeneration: wcLayout.activationGeneration,
      workspaceId: wcLayout.workspaceId,
    };
  }

  /**
   * Executes a `GET /api/tabs` reconciliation with pre- and post-await switch
   * and activation consistency guards so a switch that starts, finishes, or
   * cycles A -> B -> A during reconciliation never returns mixed or partial state.
   */
  async function readConsistentTabsSnapshot(reconcileTabsFn) {
    assertNotSwitchingForRead();
    if (isScopedMode()) {
      await runSwitchRecovery({ holdingSwitchLock: false });
    }
    const switchSeqBefore = switchSequence;
    const activationBefore = sidebarOrganization ? sidebarOrganization.getCurrentActivation() : null;
    const tabList = await reconcileTabsFn();
    assertNotSwitchingForRead();
    if (switchSequence !== switchSeqBefore) {
      throw makeWorkspaceHttpError(
        503,
        "WORKSPACE_SWITCH_IN_PROGRESS",
        "Workspace changed while reading tabs. Retry shortly.",
        { retryable: true },
      );
    }
    if (activationBefore && sidebarOrganization) {
      const activationAfter = sidebarOrganization.getCurrentActivation();
      if (
        activationAfter.boot !== activationBefore.boot
        || activationAfter.catalogId !== activationBefore.catalogId
        || activationAfter.workspaceId !== activationBefore.workspaceId
        || activationAfter.activationGeneration !== activationBefore.activationGeneration
      ) {
        throw makeWorkspaceHttpError(
          503,
          "WORKSPACE_SWITCH_IN_PROGRESS",
          "Workspace changed while reading tabs. Retry shortly.",
          { retryable: true },
        );
      }
    }
    const workspaceLayout = isScopedMode() ? buildAuthoritativeWorkspaceLayout(tabList) : null;
    return { tabs: tabList, workspaceLayout };
  }

  async function loadWorkspace(id, body = {}) {
    assertAdmittedForMutation();
    if (sessionPathReservations?.hasMutations()) {
      throw makeWorkspaceHttpError(409, "TARGET_BUSY", "A conversation is being changed. Try again when it has finished.");
    }
    const requestedId = typeof id === "string" ? id.trim() : "";
    if (!requestedId || requestedId.includes("/")) {
      throw makeWorkspaceHttpError(404, "WORKSPACE_NOT_FOUND", "Workspace not found");
    }

    // Set synchronously BEFORE any await so concurrent switches and competing
    // operations are immediately serialized and refused with 409/503.
    switchInProgress = true;
    switchSequence += 1;
    try {
      if (!isScopedMode()) {
        return await loadLegacyWorkspace(requestedId, body);
      }
      return await loadScopedWorkspace(requestedId, body);
    } finally {
      switchSequence += 1;
      switchInProgress = false;
    }
  }

  return {
    isSwitchInProgress: () => switchInProgress,
    getSwitchSequence: () => switchSequence,
    listWorkspaces,
    saveWorkspace,
    deleteWorkspace,
    loadWorkspace,
    recoverPendingSwitch,
    captureScopedOpenMembers,
    buildAuthoritativeWorkspaceLayout,
    readConsistentTabsSnapshot,
  };
}
