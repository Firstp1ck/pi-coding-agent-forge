import path from "node:path";
import {
  WEBUI_WORKSPACE_TAB_LIMIT,
  deleteWebuiWorkspace,
  getWebuiWorkspace,
  listWebuiWorkspaces,
  saveWebuiWorkspace,
} from "../webui-workspaces.mjs";
import {
  MAX_ID_LENGTH,
  MAX_WORKSPACE_ID_LENGTH,
  assertNoDraftData,
  isNonEmptyBoundedString,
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
      throw makeWorkspaceHttpError(503, "STARTUP_INCOMPLETE", "Startup and tab restoration have not completed.");
    }
    if (switchInProgress) {
      throw makeWorkspaceHttpError(503, "WORKSPACE_SWITCH_IN_PROGRESS", "A workspace switch is in progress. Retry shortly.");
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

  /**
   * Captures all open tabs for scoped workspace snapshots without applying the
   * v1 30-tab truncation limit. Reconciles live identity first so verified
   * saved sessions carry `(sessionFile, sessionId)` and unsaved tabs carry
   * only their server-issued `liveToken` (never an unsaved reserved path).
   */
  async function captureScopedOpenMembers() {
    const liveTabs = [...getTabs()].sort(
      (left, right) => tabSortIndex(left) - tabSortIndex(right) || String(left?.title || "").localeCompare(String(right?.title || "")),
    );
    const descriptors = [];
    for (const tab of liveTabs) {
      if (!tab || tab.closing) continue;
      await sidebarOrganization.awaitTabPendingWork(tab).catch(() => {});
      await currentSessionState(tab).catch(() => tab.lastState || null);
      if (getTabById(tab.id) !== tab || tab.closing) continue;
      await sidebarOrganization.reconcileTabIdentity(tab, { forceValidate: true }).catch(() => {});
      const identity = sidebarOrganization.captureTabIdentitySnapshot(tab);
      const saved = identity?.saved || null;
      const transient = identity?.transient || null;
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
    return descriptors;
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

  /**
   * Restores a single verified saved open member inside a path reservation:
   * checks exact catalog membership, regular non-symlink file, and current
   * header session ID before any reuse or Pi launch. Never launches or reuses
   * a replacement file at the same path.
   */
  async function restoreVerifiedSavedMember(member, { committedActivation, warnings }) {
    const beforeLaunch = makeRestoreBeforeLaunchGuard(committedActivation);
    const key = sessionPathReservations ? sessionPathReservations.key(member.sessionFile) : "";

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
      beforeLaunch();
      const validation = await sessionHistory.validateTarget({
        sessionPath: member.sessionFile,
        sessionId: member.sessionId,
      });
      beforeLaunch();

      if (!validation || validation.ok !== true) {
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

      // Check for an already-open tab at this canonical path and verify exact
      // sessionId + activation before reusing; never reuse a mismatched identity.
      const existing = getTabs().find((tab) => tab && !tab.closing && tabSessionPathKey(tab) === validation.key) || null;
      if (existing) {
        const snap = sidebarOrganization.captureTabIdentitySnapshot(existing);
        const existingSavedKey = snap?.saved?.path && sessionPathReservations
          ? sessionPathReservations.key(snap.saved.path)
          : "";
        if (
          snap?.saved?.sessionId === validation.id
          && existingSavedKey === validation.key
          && snap.activation?.workspaceId === committedActivation.workspaceId
          && snap.activation?.activationGeneration === committedActivation.activationGeneration
        ) {
          return existing;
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
      const resolvedCwd = noProjectIdentity.workspaceKind === "no-project"
        ? validation.cwd
        : await resolveCwd(validation.cwd, defaultCwd());

      return createTab({
        id: member.id,
        index: member.index,
        title: member.title,
        titleSource: member.titleSource,
        conversationStarted: member.conversationStarted === true,
        cwd: resolvedCwd,
        workspaceKind: noProjectIdentity.workspaceKind,
        noProjectId: noProjectIdentity.noProjectId,
        sessionFile: validation.path,
        verifiedSaved: { path: validation.path, sessionId: validation.id },
        organizationMode: "workspace_restore",
        allowDuringWorkspaceSwitch: true,
        beforeLaunch,
      });
    };

    if (sessionPathReservations && key) {
      return sessionPathReservations.trackOpen(key, Promise.resolve().then(runInsideReservation));
    }
    return runInsideReservation();
  }

  async function restoreLegacyV1Member(member, { committedActivation, warnings }) {
    const beforeLaunch = makeRestoreBeforeLaunchGuard(committedActivation);
    const preflighted = await legacyWorkspaceLoadDescriptor(member, warnings);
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
    const noProjectIdentity = await resolveNoProjectWorkspace(agentDir, {
      cwd: member.cwd,
      workspaceKind: member.workspaceKind,
      noProjectId: member.noProjectId,
    });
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

  async function listWorkspaces() {
    assertNotSwitchingForRead();
    if (!isScopedMode()) {
      return { workspaces: await legacyWorkspaces.list() };
    }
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

    const openMembers = await captureScopedOpenMembers();
    const trimmedName = typeof body.name === "string" && body.name.trim()
      ? body.name.trim()
      : defaultWorkspaceName(openMembers, defaultCwd());

    let saved;
    try {
      saved = await sidebarOrganization.withStoreWrite(() => store.saveNamedWorkspace({
        name: trimmedName,
        openMembers,
        groups: Array.isArray(body.groups) ? body.groups : [],
        activeTabId: typeof body.activeTabId === "string" ? body.activeTabId : null,
        hasLocalDraftsHint,
        overwrite: body.overwrite === true,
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
    const openMembers = openTabIds.length > 0 ? await captureScopedOpenMembers() : [];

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
    let outgoingGroups = body.groups !== undefined ? (Array.isArray(body.groups) ? body.groups : []) : undefined;
    let outgoingActiveTabId = body.activeTabId !== undefined ? (typeof body.activeTabId === "string" ? body.activeTabId : null) : undefined;
    if (intent.saveCurrent && openTabIds.length > 0) {
      const saveName = typeof intent.saveCurrent.name === "string" && intent.saveCurrent.name.trim()
        ? intent.saveCurrent.name.trim()
        : defaultWorkspaceName(openMembers, defaultCwd());
      outgoingGroups = Array.isArray(intent.saveCurrent.groups) ? intent.saveCurrent.groups : [];
      outgoingActiveTabId = typeof intent.saveCurrent.activeTabId === "string" ? intent.saveCurrent.activeTabId : null;
      let savedResult;
      try {
        savedResult = await sidebarOrganization.withStoreWrite(() => store.saveNamedWorkspace({
          name: saveName,
          openMembers,
          groups: outgoingGroups,
          activeTabId: outgoingActiveTabId,
          hasLocalDraftsHint,
          overwrite: intent.saveCurrent.overwrite === true,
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
    let staged;
    try {
      staged = await sidebarOrganization.withStoreWrite(() => store.stageWorkspaceSwitch({
        targetKind,
        targetId,
        targetRevisionId,
        outgoingContext: {
          openMembers,
          groups: outgoingGroups,
          activeTabId: outgoingActiveTabId,
          hasLocalDraftsHint,
          localDraftsDirty,
        },
        forceDiscardOutgoing: intent.discardCurrent === true,
        workspaceId: outgoingActivation.workspaceId,
        activationGeneration: outgoingActivation.activationGeneration,
      }));
    } catch (error) {
      throw mapStoreError(error);
    }

    // Final pre-stop revalidation after staging.
    const abortWithoutDestroyingDraft = async (preserveOutgoing = false) => {
      try {
        return await sidebarOrganization.withStoreWrite(() => store.abortWorkspaceSwitch(staged.switchId, {
          preserveStagedAutomaticDraft: preserveOutgoing,
        }));
      } catch {
        return null;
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
    if (openTabIds.length > 0) {
      const closeReport = await closeTabsReport(openTabIds, {
        allowEmpty: true,
        actionTokens,
        reason: "workspace_switch",
      });
      closedIds = closeReport.closed.map((tab) => tab.id);
      if (closeReport.closed.length > 0) {
        const closedPaths = [
          ...closeReport.closedSessions.map((item) => item.sessionPath),
          ...closeReport.closed.map((tab) => tab.closedSessionFile),
        ].filter(Boolean);
        onHistoryClosed(closedPaths);
      }

      if (closeReport.failed.length > 0) {
        // Never overwrite a selected automatic draft when stopping failed!
        // On partial stops for a non-draft target, preserve the staged outgoing draft.
        const shouldPreserveOutgoing = closedIds.length > 0 && targetKind !== "automatic_draft" && staged.willSaveAutomaticDraft === true;
        const abortResult = await abortWithoutDestroyingDraft(shouldPreserveOutgoing);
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
        });
      }
    }

    // Atomically commit active pointer, activationGeneration, and automatic draft slot.
    await testHooks.beforeCommitSwitch?.({ staged, closedIds });
    let committed;
    try {
      committed = await sidebarOrganization.withStoreWrite(() => store.commitWorkspaceSwitch(staged.switchId));
    } catch (error) {
      const listedAfterErr = await store.listAllWorkspaces().catch(() => ({ workspaces: [], automaticDraft: automaticDraftSummary() }));
      const mapped = mapStoreError(error);
      throw makeWorkspaceHttpError(mapped.statusCode, mapped.code, mapped.message, {
        closedIds,
        tabs: listTabs(),
        activeTabId: firstTabId(),
        savedAutomaticDraft: false,
        automaticDraft: listedAfterErr.automaticDraft,
        workspaces: listedAfterErr.workspaces,
        organization: publicContext(),
      });
    }

    const destination = committed.destination;
    const committedActivation = {
      workspaceId: committed.workspaceId,
      activationGeneration: committed.activationGeneration,
    };

    // Restore ONLY destination.openMembers (never launch saved-only metadata rows).
    const warnings = Array.isArray(staged.warnings) ? staged.warnings.map((w) => ({ ...w })) : [];
    const idMap = {};
    const liveToBaselineIdMap = {};
    const transientBindings = [];
    let restoredCount = 0;

    for (const member of Array.isArray(destination.openMembers) ? destination.openMembers : []) {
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
      }
    }

    // Rebind restored unsaved transient identities and persist live->baseline map
    // without marking the restored named workspace dirty.
    if (Object.keys(liveToBaselineIdMap).length > 0 || transientBindings.length > 0) {
      await sidebarOrganization.withStoreWrite(() => store.reconcileRestoredWorkspaceMembers({
        workspaceId: committedActivation.workspaceId,
        activationGeneration: committedActivation.activationGeneration,
        transientBindings,
        liveToBaselineIdMap,
      })).catch(() => {});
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
      savedAutomaticDraft: Boolean(staged.willSaveAutomaticDraft),
      automaticDraft: listed.automaticDraft,
      workspaces: listed.workspaces,
      ...(savedCurrent ? { savedCurrent } : {}),
    };

    broadcastServerEvent({
      type: "webui_workspace_loaded",
      workspaceId: committed.workspaceId,
      workspaceName: destination.name,
      targetWorkspaceId: id,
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
      savedAutomaticDraft: Boolean(staged.willSaveAutomaticDraft),
      automaticDraft: listed.automaticDraft,
      workspaces: listed.workspaces,
      ...(savedCurrent ? { savedCurrentId: savedCurrent.workspace.id } : {}),
    });

    return data;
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
    try {
      if (!isScopedMode()) {
        return await loadLegacyWorkspace(requestedId, body);
      }
      return await loadScopedWorkspace(requestedId, body);
    } finally {
      switchInProgress = false;
    }
  }

  return {
    isSwitchInProgress: () => switchInProgress,
    listWorkspaces,
    saveWorkspace,
    deleteWorkspace,
    loadWorkspace,
    captureScopedOpenMembers,
  };
}
