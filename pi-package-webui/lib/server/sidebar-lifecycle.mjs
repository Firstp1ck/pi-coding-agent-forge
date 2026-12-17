import { randomUUID } from "node:crypto";
import { lstat, realpath, stat } from "node:fs/promises";
import { sessionPathKey } from "../session-actions.mjs";
import { normalizeSavedIdentity } from "./sidebar-identity.mjs";

export const EXPLICIT_CLIENT_CLOSE_REASONS = new Set(["close", "classic_close", "group_close"]);
export const NON_SETTLING_CLOSE_REASONS = new Set(["workspace_switch", "shutdown"]);
export const DEFAULT_SHUTDOWN_HARD_DEADLINE_MS = 4_000;

const MAX_PENDING_METADATA_RETRIES = 256;
const SAFE_ERROR_CODE_RE = /^[A-Z0-9_]{1,64}$/;

const SAFE_LIFECYCLE_MESSAGES = Object.freeze({
  WORKSPACE_SWITCH_IN_PROGRESS: "A workspace switch is in progress. Retry shortly.",
  STORE_READ_ONLY: "Sidebar organization storage is currently read-only.",
  STORE_SHUTTING_DOWN: "Pi Web UI is shutting down.",
  LOCK_TIMEOUT: "Sidebar organization storage is busy; retry metadata update shortly.",
  STORAGE_LIMIT_EXCEEDED: "Sidebar organization storage limit reached.",
  STALE_BOOT: "Server restarted; refresh sidebar state.",
  STALE_CATALOG: "Session catalog changed; refresh sidebar state.",
  STALE_WORKSPACE: "Active workspace changed; refresh sidebar state.",
  STALE_ACTIVATION: "Workspace activation changed; refresh sidebar state.",
  UNDO_UNAVAILABLE: "Undo is no longer available for this closed thread.",
  UNDO_SUPERSEDED: "Conversation organization changed since close; Undo rejected.",
  REVISION_CONFLICT: "Conversation organization changed since close; metadata retry rejected.",
  STALE_IDENTITY: "Conversation identity changed since close; refresh sidebar state.",
  IDENTITY_MISMATCH: "Closed conversation identity no longer matches; Undo rejected.",
  TARGET_UNAVAILABLE: "Closed conversation is no longer available.",
  TARGET_BUSY: "This conversation is being changed or opened. Refresh and try again.",
  ALREADY_OPEN: "This conversation is already open in a terminal.",
  REOPEN_IN_PROGRESS: "This closed thread is already being reopened.",
  METADATA_RETRY_IN_PROGRESS: "Close metadata retry is in progress for this closed thread. Retry shortly.",
  METADATA_RETRY_NOT_FOUND: "Metadata retry handle was not found or already completed.",
  METADATA_PERSIST_FAILED: "Sidebar organization metadata could not be saved; retry metadata update.",
});

function rememberBounded(map, key, value, limit) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > limit) {
    map.delete(map.keys().next().value);
  }
}

function lifecycleHttpError(statusCode, code, message, extraData = {}) {
  const safeCode = typeof code === "string" && SAFE_ERROR_CODE_RE.test(code) ? code : "INTERNAL_ERROR";
  const safeMessage = message || SAFE_LIFECYCLE_MESSAGES[safeCode] || "Lifecycle request failed.";
  const error = new Error(safeMessage);
  error.statusCode = statusCode;
  error.code = safeCode;
  error.sessionActionData = { code: safeCode, ...extraData };
  return error;
}

function classifyMetadataFailure(error) {
  const rawCode = typeof error?.code === "string" ? error.code : "";
  if (rawCode === "PRIVATE_STORE_LOCK_TIMEOUT" || rawCode === "LOCK_TIMEOUT") {
    return { statusCode: 503, code: "LOCK_TIMEOUT", message: SAFE_LIFECYCLE_MESSAGES.LOCK_TIMEOUT, retryable: true };
  }
  if (rawCode === "STORE_READ_ONLY") {
    return { statusCode: 503, code: "STORE_READ_ONLY", message: SAFE_LIFECYCLE_MESSAGES.STORE_READ_ONLY, retryable: true };
  }
  if (rawCode === "STORE_SHUTTING_DOWN") {
    return { statusCode: 503, code: "STORE_SHUTTING_DOWN", message: SAFE_LIFECYCLE_MESSAGES.STORE_SHUTTING_DOWN, retryable: false };
  }
  if (rawCode === "STORAGE_LIMIT_EXCEEDED") {
    return { statusCode: 507, code: "STORAGE_LIMIT_EXCEEDED", message: SAFE_LIFECYCLE_MESSAGES.STORAGE_LIMIT_EXCEEDED, retryable: true };
  }
  if (
    rawCode === "STALE_ACTIVATION"
    || rawCode === "STALE_WORKSPACE"
    || rawCode === "STALE_BOOT"
    || rawCode === "STALE_CATALOG"
    || rawCode === "REVISION_CONFLICT"
    || rawCode === "STALE_IDENTITY"
  ) {
    return {
      statusCode: 409,
      code: rawCode,
      message: SAFE_LIFECYCLE_MESSAGES[rawCode],
      retryable: false,
      ...(error?.currentState !== undefined ? { currentState: error.currentState } : {}),
    };
  }
  if (rawCode === "REOPEN_IN_PROGRESS") {
    return {
      statusCode: 409,
      code: "REOPEN_IN_PROGRESS",
      message: SAFE_LIFECYCLE_MESSAGES.REOPEN_IN_PROGRESS,
      retryable: true,
    };
  }
  if (rawCode === "METADATA_RETRY_IN_PROGRESS") {
    return {
      statusCode: 409,
      code: "METADATA_RETRY_IN_PROGRESS",
      message: SAFE_LIFECYCLE_MESSAGES.METADATA_RETRY_IN_PROGRESS,
      retryable: true,
    };
  }
  return {
    statusCode: 503,
    code: "METADATA_PERSIST_FAILED",
    message: SAFE_LIFECYCLE_MESSAGES.METADATA_PERSIST_FAILED,
    retryable: true,
  };
}

function raceWithTimeout(promise, timeoutMs, fallbackValue = undefined) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return Promise.resolve(fallbackValue);
  }
  let timer = null;
  return Promise.race([
    Promise.resolve(promise),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(fallbackValue), timeoutMs);
      timer.unref?.();
    }),
  ]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  });
}

function normalizeOptionalClientContext(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const ctx = {};
  if (body.boot !== undefined && body.boot !== null) ctx.boot = String(body.boot);
  if (body.catalogId !== undefined && body.catalogId !== null) ctx.catalogId = String(body.catalogId);
  if (body.workspaceId !== undefined && body.workspaceId !== null) ctx.workspaceId = String(body.workspaceId);
  if (body.activationGeneration !== undefined && body.activationGeneration !== null) {
    ctx.activationGeneration = Number(body.activationGeneration);
  }
  return Object.keys(ctx).length > 0 ? ctx : null;
}

/**
 * Server-side lifecycle coordinator for §6 Close, Undo, confirmed deletion
 * retirement, metadata-only retries, and §5/§6 bounded shutdown promotion.
 */
export function createSidebarLifecycleService({
  sidebarOrganization = null,
  sessionHistory = null,
  bootIdentity,
  sessionPathReservations = null,
  isWorkspaceSwitchInProgress = () => false,
  isShuttingDown = () => false,
  getTabs = () => [],
  liveSessionOwners = () => [],
  tabRestorableSessionFile = () => undefined,
  tabSessionId = () => null,
  probeTabState = async () => ({ ok: false }),
  openSessionOnce = async (_file, launch) => launch(),
  createTab,
  discardTab = async () => {},
  now = Date.now,
} = {}) {
  if (typeof bootIdentity !== "string" || !bootIdentity) {
    throw new TypeError("bootIdentity is required");
  }
  if (typeof createTab !== "function") {
    throw new TypeError("createTab is required");
  }

  const descriptorState = new WeakMap();
  const inFlightReopens = new WeakSet();
  const inFlightMetadataRetries = new WeakSet();
  const pendingMetadataRetries = new Map();

  function getStore() {
    return sidebarOrganization ? sidebarOrganization.getStore() : null;
  }

  function currentOrganizationContext() {
    return sidebarOrganization ? sidebarOrganization.publicContext() : null;
  }

  function normalizeClientCloseReason(rawReason, targetCount = 1) {
    const candidate = typeof rawReason === "string" ? rawReason.trim() : "";
    if (candidate && EXPLICIT_CLIENT_CLOSE_REASONS.has(candidate)) {
      return candidate;
    }
    return targetCount > 1 ? "group_close" : "close";
  }

  function isNonSettlingCloseReason(reason) {
    return NON_SETTLING_CLOSE_REASONS.has(reason);
  }

  async function capturePreStopTabContext(tab) {
    if (!sidebarOrganization || !tab) {
      return { identity: null };
    }
    await sidebarOrganization.awaitTabPendingWork(tab).catch(() => {});
    const identity = sidebarOrganization.captureTabIdentitySnapshot(tab);
    return { identity };
  }

  /**
   * Awaits exact saved-at-close verification after a confirmed terminal stop,
   * before publishing Undo or settling sidebar choices.
   */
  async function verifySavedAtClose({
    sessionFile = null,
    sessionId = null,
    preStopIdentity = null,
    verifiedSavedOverride = null,
    skipDiskValidation = false,
  } = {}) {
    if (verifiedSavedOverride && verifiedSavedOverride.path && verifiedSavedOverride.sessionId) {
      const normalized = normalizeSavedIdentity({
        kind: "saved",
        path: verifiedSavedOverride.path,
        sessionId: verifiedSavedOverride.sessionId,
      });
      return {
        savedAtClose: true,
        verifiedSaved: normalized
          ? {
              kind: "saved",
              path: normalized.path,
              pathKey: normalized.pathKey,
              sessionId: normalized.sessionId,
            }
          : {
              kind: "saved",
              path: verifiedSavedOverride.path,
              sessionId: verifiedSavedOverride.sessionId,
            },
        closedSessionPath: normalized?.path || verifiedSavedOverride.path,
      };
    }
    if (skipDiskValidation) {
      return { savedAtClose: false, verifiedSaved: null, closedSessionPath: null };
    }
    if (sessionHistory) {
      const candidatePath = sessionFile || preStopIdentity?.saved?.path || null;
      const candidateId = sessionId || preStopIdentity?.saved?.sessionId || null;
      if (candidatePath && candidateId) {
        const validation = await sessionHistory.validateTarget({
          sessionPath: candidatePath,
          sessionId: candidateId,
        }).catch(() => null);
        if (validation && (validation.ok === true || validation.status === "hidden")) {
          const normalized = normalizeSavedIdentity({
            kind: "saved",
            path: validation.path,
            sessionId: validation.id,
          });
          return {
            savedAtClose: true,
            verifiedSaved: normalized
              ? {
                  kind: "saved",
                  path: normalized.path,
                  pathKey: normalized.pathKey,
                  sessionId: normalized.sessionId,
                }
              : {
                  kind: "saved",
                  path: validation.path,
                  sessionId: validation.id,
                },
            closedSessionPath: normalized?.path || validation.path,
          };
        }
      }
      return { savedAtClose: false, verifiedSaved: null, closedSessionPath: null };
    }

    if (sessionFile) {
      const info = await stat(sessionFile).catch(() => null);
      if (info?.isFile()) {
        const resolved = await realpath(sessionFile).catch(() => sessionFile);
        return { savedAtClose: true, verifiedSaved: null, closedSessionPath: resolved };
      }
    }
    return { savedAtClose: false, verifiedSaved: null, closedSessionPath: null };
  }

  function registerClosedDescriptor(descriptor, {
    savedAtClose = false,
    verifiedSaved = null,
    preStopIdentity = null,
    reason = "close",
  } = {}) {
    if (!descriptor || isNonSettlingCloseReason(reason)) return null;
    const normalizedVerifiedSaved = verifiedSaved
      ? (normalizeSavedIdentity(verifiedSaved) || { ...verifiedSaved })
      : null;
    const activation = sidebarOrganization
      ? { ...(preStopIdentity?.activation || sidebarOrganization.getCurrentActivation()) }
      : null;
    const entry = {
      savedAtClose: Boolean(savedAtClose),
      verifiedSaved: normalizedVerifiedSaved
        ? {
            kind: "saved",
            path: normalizedVerifiedSaved.path,
            ...(normalizedVerifiedSaved.pathKey ? { pathKey: normalizedVerifiedSaved.pathKey } : {}),
            sessionId: normalizedVerifiedSaved.sessionId,
          }
        : null,
      preStopIdentity: preStopIdentity || null,
      activation,
      reason,
      undoTicket: null,
      reopened: false,
      metadataFailed: false,
      metadataRetryId: null,
    };
    descriptorState.set(descriptor, entry);
    return entry;
  }

  function getClosedDescriptorState(descriptor) {
    return descriptor ? descriptorState.get(descriptor) || null : null;
  }

  /**
   * Single reason-aware close settlement transition executed ONLY after
   * confirmed stops. Skips `workspace_switch` and `shutdown`, settles and
   * unpins surviving history, drops unsaved transient records, binds Undo
   * tickets, and exposes partial metadata failures with safe retry handles.
   */
  async function settleClosedTabs(closedTabs = [], { reason = "close" } = {}) {
    const store = getStore();
    if (!sidebarOrganization || !store) {
      return {
        ok: true,
        supported: false,
        skipped: false,
        committed: false,
        metadataFailed: false,
        organization: null,
        undoTicketsByTabId: {},
      };
    }

    if (isNonSettlingCloseReason(reason)) {
      return {
        ok: true,
        supported: true,
        skipped: true,
        committed: false,
        metadataFailed: false,
        organization: currentOrganizationContext(),
        undoTicketsByTabId: {},
      };
    }

    const grouped = new Map();
    const fallbackActivation = sidebarOrganization.getCurrentActivation();
    for (const tab of Array.isArray(closedTabs) ? closedTabs : []) {
      const lifecycle = tab?.closedLifecycle;
      if (!lifecycle) continue;
      const preStop = lifecycle.preStopIdentity;
      let target = null;
      let promoteFromTransient = null;
      if (lifecycle.verifiedSaved) {
        target = {
          kind: "saved",
          path: lifecycle.verifiedSaved.path,
          sessionId: lifecycle.verifiedSaved.sessionId,
        };
        if (!preStop?.saved && preStop?.transient) {
          promoteFromTransient = preStop.transient;
        }
      } else if (preStop && !preStop.unresolved && preStop.transient) {
        target = preStop.transient;
      } else {
        continue;
      }

      const activation = preStop?.activation || fallbackActivation;
      const groupKey = `${activation.workspaceId}\0${activation.activationGeneration}`;
      if (!grouped.has(groupKey)) {
        grouped.set(groupKey, { activation, items: [] });
      }
      grouped.get(groupKey).items.push({
        tabId: lifecycle.tabId || tab.id,
        descriptor: lifecycle.descriptor || null,
        target,
        promoteFromTransient,
        mark: lifecycle.mark || null,
      });
    }

    function snapshotRevisionsForActivation(activation) {
      const byKey = new Map();
      try {
        const snap = store.getSnapshot({ hiddenPathKeys: new Set() });
        if (
          snap
          && snap.workspaceId === activation.workspaceId
          && snap.activationGeneration === activation.activationGeneration
          && Array.isArray(snap.records)
        ) {
          for (const rec of snap.records) {
            if (!rec || !Number.isSafeInteger(rec.revision)) continue;
            if (rec.kind === "saved" && rec.sessionId && rec.pathKey) {
              byKey.set(`saved:${rec.sessionId}\u0000${rec.pathKey}`, rec.revision);
            } else if (rec.kind === "transient" && rec.token) {
              byKey.set(`transient:${rec.token}`, rec.revision);
            }
          }
        }
      } catch {
        // Best-effort snapshot; absent records default to revision 0.
      }
      return byKey;
    }

    const undoTicketsByTabId = {};
    let committedAny = false;
    let firstFailure = null;
    const failedItems = [];

    for (const { activation, items } of grouped.values()) {
      const revByKey = snapshotRevisionsForActivation(activation);
      const targets = items.map((item) => ({
        target: item.target,
        ...(item.promoteFromTransient ? { promoteFromTransient: item.promoteFromTransient } : {}),
        ...(item.mark ? { mark: item.mark } : {}),
      }));
      const retryEntries = items.map((item, idx) => {
        let expectedRevision = 0;
        if (item.target.kind === "saved") {
          const normalized = normalizeSavedIdentity(item.target);
          expectedRevision = normalized ? (revByKey.get(normalized.key) ?? 0) : 0;
        } else if (item.target.kind === "transient" && item.target.token) {
          expectedRevision = revByKey.get(`transient:${item.target.token}`) ?? 0;
        }
        const retryTarget = {
          ...targets[idx],
          expectedRevision,
          ...(item.promoteFromTransient
            ? { expectedTransientRevision: revByKey.get(`transient:${item.promoteFromTransient.token}`) ?? 0 }
            : {}),
        };
        return {
          ...item,
          retryTarget,
        };
      });
      try {
        const result = await sidebarOrganization.withStoreWrite(() => store.recordCloseSettlement({
          targets,
          reason,
          workspaceId: activation.workspaceId,
          activationGeneration: activation.activationGeneration,
        }));
        if (result?.committed) {
          committedAny = true;
          sidebarOrganization.broadcastRevision(result.revision);
        }
        const tickets = Array.isArray(result?.undoTickets) ? result.undoTickets : [];
        for (let i = 0; i < items.length; i += 1) {
          const item = items[i];
          const ticket = tickets[i] || null;
          if (ticket) {
            undoTicketsByTabId[item.tabId] = ticket;
            const state = item.descriptor ? descriptorState.get(item.descriptor) : null;
            if (state) {
              state.undoTicket = ticket;
              state.metadataFailed = false;
              state.metadataRetryId = null;
            }
          }
        }
      } catch (error) {
        const classified = classifyMetadataFailure(error);
        if (!firstFailure) firstFailure = classified;
        failedItems.push({ activation, items: retryEntries, classified });
      }
    }

    if (failedItems.length > 0) {
      let retryId = null;
      const retryableGroups = failedItems.filter((group) => group.classified.retryable);
      if (retryableGroups.length > 0) {
        retryId = `meta_${randomUUID()}`;
        rememberBounded(pendingMetadataRetries, retryId, {
          retryId,
          kind: "close_settlement",
          reason,
          groups: retryableGroups.map(({ activation, items }) => ({
            workspaceId: activation.workspaceId,
            activationGeneration: activation.activationGeneration,
            items,
          })),
        }, MAX_PENDING_METADATA_RETRIES);
      }
      for (const group of failedItems) {
        for (const item of group.items) {
          const state = item.descriptor ? descriptorState.get(item.descriptor) : null;
          if (state) {
            state.metadataFailed = true;
            state.metadataRetryId = group.classified.retryable ? retryId : null;
          }
        }
      }
      return {
        ok: false,
        supported: true,
        skipped: false,
        committed: committedAny,
        metadataFailed: true,
        organization: currentOrganizationContext(),
        undoTicketsByTabId,
        error: {
          code: firstFailure.code,
          message: firstFailure.message,
          retryable: retryableGroups.length > 0,
          retryId,
        },
      };
    }

    return {
      ok: true,
      supported: true,
      skipped: false,
      committed: committedAny,
      metadataFailed: false,
      organization: currentOrganizationContext(),
      undoTicketsByTabId,
    };
  }

  /**
   * Retires a confirmed-deleted saved conversation strictly by verified
   * `(path, sessionId)`, recording a server-owned retry handle if metadata
   * persistence fails.
   */
  async function retireDeletedIdentity({ path: sessionPath, sessionId } = {}) {
    const store = getStore();
    if (!sidebarOrganization || !store || !sessionPath || !sessionId) {
      return {
        ok: true,
        supported: Boolean(sidebarOrganization),
        retired: false,
        metadataFailed: false,
        organization: currentOrganizationContext(),
      };
    }

    const outcome = await sidebarOrganization.withStoreWrite(() => store.retireDeletedConversation({
      path: sessionPath,
      sessionId,
    }));

    if (outcome?.ok) {
      if (outcome.retired) {
        sidebarOrganization.broadcastRevision(outcome.revision);
      }
      return {
        ok: true,
        supported: true,
        retired: Boolean(outcome.retired),
        removedCount: outcome.removedCount || 0,
        metadataFailed: false,
        organization: currentOrganizationContext(),
      };
    }

    const classified = classifyMetadataFailure(outcome?.error || { code: outcome?.code });
    const retryId = `retire_${randomUUID()}`;
    rememberBounded(pendingMetadataRetries, retryId, {
      retryId,
      kind: "delete_retirement",
      evidence: outcome?.evidence || { path: sessionPath, sessionId },
    }, MAX_PENDING_METADATA_RETRIES);

    return {
      ok: false,
      supported: true,
      retired: false,
      metadataFailed: true,
      organization: currentOrganizationContext(),
      error: {
        code: classified.code,
        message: classified.message,
        retryable: true,
        retryId,
      },
    };
  }

  /**
   * Retries a failed metadata-only operation from server-owned evidence without
   * stopping any tab, unlinking any file, or trusting client paths/identities.
   */
  async function retryMetadata(retryId, { allowedKinds = null } = {}) {
    const store = getStore();
    if (!sidebarOrganization || !store) {
      throw lifecycleHttpError(400, "ORGANIZATION_UNSUPPORTED", "Shared sidebar organization is not enabled.");
    }
    if (isShuttingDown()) {
      throw lifecycleHttpError(503, "STORE_SHUTTING_DOWN");
    }
    const id = typeof retryId === "string" ? retryId.trim() : "";
    const entry = id ? pendingMetadataRetries.get(id) : null;
    if (!entry) {
      throw lifecycleHttpError(404, "METADATA_RETRY_NOT_FOUND");
    }
    if (Array.isArray(allowedKinds) && !allowedKinds.includes(entry.kind)) {
      throw lifecycleHttpError(400, "INVALID_RETRY_KIND", "Metadata retry handle does not belong to this route.");
    }

    if (entry.kind === "delete_retirement") {
      const outcome = await sidebarOrganization.withStoreWrite(() => store.retryPendingRetirements());
      if (!outcome?.ok) {
        const classified = classifyMetadataFailure(outcome?.error || { code: outcome?.code });
        throw lifecycleHttpError(classified.statusCode, classified.code, classified.message, {
          organization: currentOrganizationContext(),
          organizationMetadataPartial: true,
          organizationMetadataError: {
            code: classified.code,
            message: classified.message,
            retryable: true,
            retryId: id,
          },
        });
      }
      if (outcome.removedCount > 0) {
        sidebarOrganization.broadcastRevision(outcome.revision);
      }
      pendingMetadataRetries.delete(id);
      if (outcome.remainingCount === 0) {
        for (const [key, item] of pendingMetadataRetries) {
          if (item.kind === "delete_retirement") pendingMetadataRetries.delete(key);
        }
      }
      return {
        retried: true,
        kind: "delete_retirement",
        metadataRetryId: id,
        retriedCount: outcome.retriedCount || 0,
        removedCount: outcome.removedCount || 0,
        remainingCount: outcome.remainingCount || 0,
        organization: currentOrganizationContext(),
      };
    }

    if (isWorkspaceSwitchInProgress()) {
      throw lifecycleHttpError(409, "WORKSPACE_SWITCH_IN_PROGRESS");
    }

    let committedAny = false;
    const remainingGroups = [];
    let firstFailure = null;
    for (const group of entry.groups) {
      const remainingItems = [];
      for (const item of group.items) {
        const descriptor = item.descriptor || null;
        const verifyRetryTarget = ({ target }) => {
          const descState = descriptor ? descriptorState.get(descriptor) : null;
          if (descState?.reopened) {
            return {
              ok: false,
              statusCode: 409,
              code: "REVISION_CONFLICT",
              message: "Closed conversation was already reopened by Undo; metadata retry rejected.",
            };
          }
          if (descriptor && inFlightReopens.has(descriptor)) {
            return {
              ok: false,
              statusCode: 409,
              code: "REOPEN_IN_PROGRESS",
              message: SAFE_LIFECYCLE_MESSAGES.REOPEN_IN_PROGRESS,
            };
          }
          if (target.kind === "saved") {
            const key = target.pathKey || sessionPathKey(target.path);
            if (key && liveSessionOwners(key).length > 0) {
              return {
                ok: false,
                statusCode: 409,
                code: "REVISION_CONFLICT",
                message: "Conversation is already open again; metadata retry rejected.",
              };
            }
          }
          return { ok: true };
        };

        let markedRetry = false;
        try {
          // Enforce descriptor-specific mutual exclusion synchronously before
          // awaiting persistence through Undo ticket installation so fallback
          // Undo cannot observe a missing ticket while retry writes to disk.
          if (descriptor && inFlightReopens.has(descriptor)) {
            throw lifecycleHttpError(409, "REOPEN_IN_PROGRESS");
          }
          if (descriptor && inFlightMetadataRetries.has(descriptor)) {
            throw lifecycleHttpError(409, "METADATA_RETRY_IN_PROGRESS");
          }
          if (descriptor) {
            inFlightMetadataRetries.add(descriptor);
            markedRetry = true;
          }

          const result = await sidebarOrganization.withStoreWrite(() => store.recordCloseSettlement({
            targets: [item.retryTarget],
            reason: entry.reason,
            workspaceId: group.workspaceId,
            activationGeneration: group.activationGeneration,
            verifyRetryTarget,
          }));
          const ticket = Array.isArray(result?.undoTickets) ? result.undoTickets[0] || null : null;
          const state = descriptor ? descriptorState.get(descriptor) : null;
          if (state) {
            if (ticket) state.undoTicket = ticket;
            state.metadataFailed = false;
            state.metadataRetryId = null;
          }
          if (result?.committed) {
            committedAny = true;
            sidebarOrganization.broadcastRevision(result.revision);
          }
        } catch (error) {
          const classified = classifyMetadataFailure(error);
          if (!firstFailure) firstFailure = classified;
          if (classified.retryable) {
            remainingItems.push(item);
          } else {
            const state = descriptor ? descriptorState.get(descriptor) : null;
            if (state && state.metadataRetryId === id) {
              state.metadataRetryId = null;
            }
          }
        } finally {
          if (markedRetry) {
            inFlightMetadataRetries.delete(descriptor);
          }
        }
      }
      if (remainingItems.length > 0) {
        remainingGroups.push({
          workspaceId: group.workspaceId,
          activationGeneration: group.activationGeneration,
          items: remainingItems,
        });
      }
    }

    if (firstFailure) {
      if (remainingGroups.length > 0) {
        entry.groups = remainingGroups;
      } else {
        pendingMetadataRetries.delete(id);
      }
      throw lifecycleHttpError(firstFailure.statusCode, firstFailure.code, firstFailure.message, {
        organization: currentOrganizationContext(),
        organizationMetadataPartial: true,
        ...(firstFailure.currentState !== undefined ? { currentState: firstFailure.currentState } : {}),
        organizationMetadataError: {
          code: firstFailure.code,
          message: firstFailure.message,
          retryable: remainingGroups.length > 0,
          retryId: remainingGroups.length > 0 ? id : null,
        },
      });
    }

    pendingMetadataRetries.delete(id);
    return {
      retried: true,
      kind: "close_settlement",
      metadataRetryId: id,
      committed: committedAny,
      organization: currentOrganizationContext(),
    };
  }

  function makeSavedIdentityVerifier(onVerified = null) {
    return async (identity) => {
      if (!identity || identity.kind !== "saved") return { ok: true };
      if (!sessionHistory) return { ok: true };
      const normalized = normalizeSavedIdentity(identity);
      if (!normalized) {
        return {
          ok: false,
          statusCode: 409,
          code: "IDENTITY_MISMATCH",
          message: SAFE_LIFECYCLE_MESSAGES.IDENTITY_MISMATCH,
        };
      }
      const validation = await sessionHistory.validateTarget({
        sessionPath: normalized.path,
        sessionId: normalized.sessionId,
      }).catch(() => null);
      if (!validation) {
        return {
          ok: false,
          statusCode: 409,
          code: "TARGET_UNAVAILABLE",
          message: SAFE_LIFECYCLE_MESSAGES.TARGET_UNAVAILABLE,
        };
      }
      if (validation.status === "busy") {
        return {
          ok: false,
          statusCode: 409,
          code: "TARGET_BUSY",
          message: SAFE_LIFECYCLE_MESSAGES.TARGET_BUSY,
        };
      }
      if (validation.ok !== true || validation.id !== normalized.sessionId || validation.key !== normalized.pathKey) {
        const mismatch = validation.reason === "id_mismatch" || validation.reason === "cwd_mismatch";
        return {
          ok: false,
          statusCode: 409,
          code: mismatch ? "IDENTITY_MISMATCH" : "TARGET_UNAVAILABLE",
          message: mismatch ? SAFE_LIFECYCLE_MESSAGES.IDENTITY_MISMATCH : SAFE_LIFECYCLE_MESSAGES.TARGET_UNAVAILABLE,
        };
      }
      if (typeof onVerified === "function") {
        onVerified({
          path: validation.path,
          key: validation.key,
          id: validation.id,
          cwd: validation.cwd,
          revision: validation.revision,
        });
      }
      return { ok: true };
    };
  }

  function assertVerifiedLiveUndoOwner(tab, verifiedSaved, { expectedGeneration = null } = {}) {
    if (!sidebarOrganization || !verifiedSaved) return null;
    const live = sidebarOrganization.inspectLiveOwnerForResume(verifiedSaved);
    if (live.status !== "match" || live.tab !== tab) {
      throw lifecycleHttpError(
        409,
        live.code || "IDENTITY_MISMATCH",
        live.message || SAFE_LIFECYCLE_MESSAGES.IDENTITY_MISMATCH,
        { organization: currentOrganizationContext() },
      );
    }
    if (
      expectedGeneration !== null
      && expectedGeneration !== undefined
      && live.generation !== null
      && live.generation !== undefined
      && live.generation !== expectedGeneration
    ) {
      throw lifecycleHttpError(409, "STALE_IDENTITY", SAFE_LIFECYCLE_MESSAGES.STALE_IDENTITY, {
        organization: currentOrganizationContext(),
      });
    }
    return live;
  }

  async function joinPendingResumeForUndo({ pendingInfo, reservationKey, verifiedSaved }) {
    const meta = pendingInfo?.meta;
    if (meta?.kind !== "resume" || !meta.identityReady || !meta.resultPromise) {
      throw lifecycleHttpError(409, "TARGET_BUSY", SAFE_LIFECYCLE_MESSAGES.TARGET_BUSY, {
        ...(sidebarOrganization ? { organization: currentOrganizationContext() } : {}),
      });
    }
    if (meta.expectedSessionId && meta.expectedSessionId !== verifiedSaved.sessionId) {
      throw lifecycleHttpError(409, "IDENTITY_MISMATCH", SAFE_LIFECYCLE_MESSAGES.IDENTITY_MISMATCH, {
        ...(sidebarOrganization ? { organization: currentOrganizationContext() } : {}),
      });
    }
    let pendingIdentity;
    try {
      pendingIdentity = await meta.identityReady;
    } catch {
      throw lifecycleHttpError(409, "TARGET_BUSY", SAFE_LIFECYCLE_MESSAGES.TARGET_BUSY, {
        ...(sidebarOrganization ? { organization: currentOrganizationContext() } : {}),
      });
    }
    if (
      !pendingIdentity
      || (pendingIdentity.key && pendingIdentity.key !== reservationKey)
      || pendingIdentity.id !== verifiedSaved.sessionId
    ) {
      throw lifecycleHttpError(409, "IDENTITY_MISMATCH", SAFE_LIFECYCLE_MESSAGES.IDENTITY_MISMATCH, {
        ...(sidebarOrganization ? { organization: currentOrganizationContext() } : {}),
      });
    }
    let pendingResult;
    try {
      pendingResult = await meta.resultPromise;
    } catch (error) {
      if (error?.sessionActionData) throw error;
      throw lifecycleHttpError(
        Number.isInteger(error?.statusCode) ? error.statusCode : 409,
        typeof error?.code === "string" ? error.code : "TARGET_BUSY",
        error?.message,
        { ...(sidebarOrganization ? { organization: currentOrganizationContext() } : {}) },
      );
    }
    // Only share a genuinely concurrent fresh launch; an in-flight Resume that
    // reused an unrelated prior open retains ALREADY_OPEN protection.
    if (!pendingResult?.launched || !pendingResult.tab) {
      throw lifecycleHttpError(409, "ALREADY_OPEN", SAFE_LIFECYCLE_MESSAGES.ALREADY_OPEN, {
        ...(sidebarOrganization ? { organization: currentOrganizationContext() } : {}),
      });
    }
    return pendingResult.tab;
  }

  function assertCapturedActivationMatches(capturedActivation) {
    if (!sidebarOrganization) return;
    const current = sidebarOrganization.getCurrentActivation();
    const org = currentOrganizationContext();
    if (!capturedActivation) {
      throw lifecycleHttpError(409, "STALE_ACTIVATION", SAFE_LIFECYCLE_MESSAGES.STALE_ACTIVATION, { organization: org });
    }
    if (capturedActivation.boot !== current.boot) {
      throw lifecycleHttpError(409, "STALE_BOOT", SAFE_LIFECYCLE_MESSAGES.STALE_BOOT, { organization: org });
    }
    if (capturedActivation.catalogId !== current.catalogId) {
      throw lifecycleHttpError(409, "STALE_CATALOG", SAFE_LIFECYCLE_MESSAGES.STALE_CATALOG, { organization: org });
    }
    if (
      capturedActivation.workspaceId !== current.workspaceId
      || capturedActivation.activationGeneration !== current.activationGeneration
    ) {
      throw lifecycleHttpError(409, "STALE_ACTIVATION", SAFE_LIFECYCLE_MESSAGES.STALE_ACTIVATION, { organization: org });
    }
  }

  function assertOptionalClientContextMatches(clientCtx) {
    if (!clientCtx || !sidebarOrganization) return;
    const current = sidebarOrganization.getCurrentActivation();
    const org = currentOrganizationContext();
    if (clientCtx.boot !== undefined && clientCtx.boot !== current.boot) {
      throw lifecycleHttpError(409, "STALE_BOOT", SAFE_LIFECYCLE_MESSAGES.STALE_BOOT, { organization: org });
    }
    if (clientCtx.catalogId !== undefined && clientCtx.catalogId !== current.catalogId) {
      throw lifecycleHttpError(409, "STALE_CATALOG", SAFE_LIFECYCLE_MESSAGES.STALE_CATALOG, { organization: org });
    }
    if (clientCtx.workspaceId !== undefined && clientCtx.workspaceId !== current.workspaceId) {
      throw lifecycleHttpError(409, "STALE_WORKSPACE", SAFE_LIFECYCLE_MESSAGES.STALE_WORKSPACE, { organization: org });
    }
    if (clientCtx.activationGeneration !== undefined && clientCtx.activationGeneration !== current.activationGeneration) {
      throw lifecycleHttpError(409, "STALE_ACTIVATION", SAFE_LIFECYCLE_MESSAGES.STALE_ACTIVATION, { organization: org });
    }
  }

  /**
   * Reopens a closed tab with server-side Undo ticket validation, reservation
   * revalidation without self-conflict, race protection, mark rebasing, and
   * legacy/degraded/OMP compatibility.
   */
  async function reopenClosedTab({
    descriptor,
    body = {},
    savedClosedFallback = false,
    removeDescriptor = () => {},
  } = {}) {
    if (isShuttingDown()) {
      throw lifecycleHttpError(503, "STORE_SHUTTING_DOWN");
    }
    if (isWorkspaceSwitchInProgress()) {
      throw lifecycleHttpError(409, "WORKSPACE_SWITCH_IN_PROGRESS");
    }
    if (!descriptor) {
      throw lifecycleHttpError(404, "UNDO_UNAVAILABLE", "That closed thread can no longer be reopened");
    }
    if (inFlightReopens.has(descriptor)) {
      throw lifecycleHttpError(409, "REOPEN_IN_PROGRESS");
    }
    if (inFlightMetadataRetries.has(descriptor)) {
      throw lifecycleHttpError(409, "METADATA_RETRY_IN_PROGRESS", SAFE_LIFECYCLE_MESSAGES.METADATA_RETRY_IN_PROGRESS, {
        ...(sidebarOrganization ? { organization: currentOrganizationContext() } : {}),
      });
    }

    inFlightReopens.add(descriptor);
    try {
      const store = getStore();
      const undoState = descriptorState.get(descriptor) || null;
      const optionalClientCtx = normalizeOptionalClientContext(body);
      assertOptionalClientContextMatches(optionalClientCtx);

      // Organization-managed Undo with bound server ticket.
      if (sidebarOrganization && store && undoState?.undoTicket) {
        const undoTicket = undoState.undoTicket;
        const verifyIdentity = makeSavedIdentityVerifier();
        const getHiddenPathKeys = () => (sessionHistory ? sessionHistory.hiddenPathKeys() : new Set());
        const isSaved = Boolean(undoState.savedAtClose && undoState.verifiedSaved);
        const reservationPath = isSaved ? undoState.verifiedSaved.path : descriptor.sessionFile;
        const reservationKey = reservationPath ? sessionPathKey(reservationPath) : "";

        const throwTicketError = (check) => {
          throw lifecycleHttpError(
            check.statusCode || 409,
            check.code || "UNDO_UNAVAILABLE",
            check.message,
            {
              ...(check.currentState !== undefined ? { currentState: check.currentState } : {}),
              organization: currentOrganizationContext(),
            },
          );
        };

        const preLaunchGuard = () => {
          if (isShuttingDown()) {
            throw lifecycleHttpError(503, "STORE_SHUTTING_DOWN");
          }
          if (isWorkspaceSwitchInProgress()) {
            throw lifecycleHttpError(409, "WORKSPACE_SWITCH_IN_PROGRESS");
          }
          assertOptionalClientContextMatches(optionalClientCtx);
          if (isSaved && liveSessionOwners(reservationKey).length > 0) {
            throw lifecycleHttpError(409, "ALREADY_OPEN", SAFE_LIFECYCLE_MESSAGES.ALREADY_OPEN, {
              organization: currentOrganizationContext(),
            });
          }
          if (typeof store.validateUndoReopenSync === "function") {
            const syncCheck = store.validateUndoReopenSync({
              undoTicket,
              hiddenPathKeys: getHiddenPathKeys(),
            });
            if (!syncCheck.ok) {
              throwTicketError(syncCheck);
            }
          }
        };

        if (isSaved && sessionPathReservations && reservationKey) {
          if (sessionPathReservations.isMutating(reservationKey)) {
            throw lifecycleHttpError(409, "TARGET_BUSY", SAFE_LIFECYCLE_MESSAGES.TARGET_BUSY, {
              organization: currentOrganizationContext(),
            });
          }

          // Inspect any in-flight open synchronously BEFORE awaiting disk
          // verification so concurrent [sidebar, picker, Undo] and
          // [Undo, sidebar, picker] coordinate under one path reservation.
          const pendingInfo = sessionPathReservations.pendingOpenInfo(reservationKey);
          if (pendingInfo) {
            const preCheck = await store.validateUndoReopen({
              undoTicket,
              getHiddenPathKeys,
              verifyIdentity,
            });
            if (!preCheck.ok) throwTicketError(preCheck);

            const sharedTab = await joinPendingResumeForUndo({
              pendingInfo,
              reservationKey,
              verifiedSaved: undoState.verifiedSaved,
            });

            if (isShuttingDown()) {
              throw lifecycleHttpError(503, "STORE_SHUTTING_DOWN");
            }
            if (isWorkspaceSwitchInProgress()) {
              throw lifecycleHttpError(409, "WORKSPACE_SWITCH_IN_PROGRESS");
            }
            assertOptionalClientContextMatches(optionalClientCtx);
            await sidebarOrganization.awaitTabPendingWork(sharedTab).catch(() => {});
            const ownerBeforeCommit = assertVerifiedLiveUndoOwner(sharedTab, undoState.verifiedSaved);
            const launchGeneration = ownerBeforeCommit?.generation ?? null;

            const reopenedTarget = {
              kind: "saved",
              path: undoState.verifiedSaved.path,
              sessionId: undoState.verifiedSaved.sessionId,
            };
            const rebasedMark = {
              boot: bootIdentity,
              serial: Number.isSafeInteger(sharedTab.activity?.completionSerial) && sharedTab.activity.completionSerial >= 0
                ? sharedTab.activity.completionSerial
                : 0,
              at: null,
            };

            let commitResult;
            try {
              commitResult = await sidebarOrganization.withStoreWrite(() => store.commitUndoReopen({
                undoTicket,
                reopenedTarget,
                rebasedMark,
                getHiddenPathKeys,
                verifyIdentity,
              }));
            } catch (error) {
              // Never discard a live tab launched by a concurrent Resume caller.
              if (error?.sessionActionData) throw error;
              const status = Number.isInteger(error?.statusCode) ? error.statusCode : 409;
              const code = typeof error?.code === "string" ? error.code : "UNDO_UNAVAILABLE";
              throw lifecycleHttpError(status, code, error?.message, {
                ...(error?.currentState !== undefined ? { currentState: error.currentState } : {}),
                organization: currentOrganizationContext(),
              });
            }

            if (commitResult?.committed) {
              sidebarOrganization.broadcastRevision(commitResult.revision);
            }
            if (isShuttingDown()) {
              throw lifecycleHttpError(503, "STORE_SHUTTING_DOWN");
            }
            if (isWorkspaceSwitchInProgress()) {
              throw lifecycleHttpError(409, "WORKSPACE_SWITCH_IN_PROGRESS");
            }
            assertOptionalClientContextMatches(optionalClientCtx);
            assertVerifiedLiveUndoOwner(sharedTab, undoState.verifiedSaved, { expectedGeneration: launchGeneration });

            removeDescriptor();
            undoState.reopened = true;
            return {
              tab: sharedTab,
              organization: currentOrganizationContext(),
              organizationRecord: commitResult?.record ?? null,
            };
          }

          if (liveSessionOwners(reservationKey).length > 0) {
            const preCheck = await store.validateUndoReopen({
              undoTicket,
              getHiddenPathKeys,
              verifyIdentity,
            });
            if (!preCheck.ok) throwTicketError(preCheck);
            throw lifecycleHttpError(409, "ALREADY_OPEN", SAFE_LIFECYCLE_MESSAGES.ALREADY_OPEN, {
              organization: currentOrganizationContext(),
            });
          }

          let resolveIdentity;
          let rejectIdentity;
          let identitySettled = false;
          const identityReady = new Promise((resolve, reject) => {
            resolveIdentity = resolve;
            rejectIdentity = reject;
          });
          identityReady.catch(() => {});

          let capturedVerified = null;
          const verifyAndCapture = makeSavedIdentityVerifier((verified) => {
            capturedVerified = verified;
          });

          const undoOpenPromise = Promise.resolve().then(async () => {
            try {
              const preCheck = await store.validateUndoReopen({
                undoTicket,
                getHiddenPathKeys,
                verifyIdentity: verifyAndCapture,
              });
              if (!preCheck.ok) throwTicketError(preCheck);

              const innerCheck = await store.validateUndoReopen({
                undoTicket,
                getHiddenPathKeys,
                verifyIdentity: verifyAndCapture,
              });
              if (!innerCheck.ok) throwTicketError(innerCheck);

              preLaunchGuard();

              const verifiedForJoin = capturedVerified || {
                path: undoState.verifiedSaved.path,
                key: reservationKey,
                id: undoState.verifiedSaved.sessionId,
                cwd: descriptor.cwd,
              };
              identitySettled = true;
              resolveIdentity(verifiedForJoin);

              const tab = await createTab({
                title: descriptor.titleSource === "explicit" || descriptor.titleSource === "auto" ? descriptor.title : undefined,
                titleSource: descriptor.titleSource,
                conversationStarted: descriptor.conversationStarted,
                cwd: descriptor.cwd,
                workspaceKind: descriptor.workspaceKind,
                noProjectId: descriptor.noProjectId,
                sessionFile: verifiedForJoin.path,
                verifiedSaved: { path: verifiedForJoin.path, sessionId: verifiedForJoin.id },
                organizationMode: "undo",
                beforeLaunch: preLaunchGuard,
              });

              let commitResult = null;
              let launchGeneration = null;
              try {
                await sidebarOrganization.awaitTabPendingWork(tab).catch(() => {});
                const ownerBeforeCommit = assertVerifiedLiveUndoOwner(tab, undoState.verifiedSaved);
                launchGeneration = ownerBeforeCommit?.generation ?? null;
                const reopenedTarget = {
                  kind: "saved",
                  path: undoState.verifiedSaved.path,
                  sessionId: undoState.verifiedSaved.sessionId,
                };
                const rebasedMark = {
                  boot: bootIdentity,
                  serial: Number.isSafeInteger(tab.activity?.completionSerial) && tab.activity.completionSerial >= 0
                    ? tab.activity.completionSerial
                    : 0,
                  at: null,
                };
                commitResult = await sidebarOrganization.withStoreWrite(() => store.commitUndoReopen({
                  undoTicket,
                  reopenedTarget,
                  rebasedMark,
                  getHiddenPathKeys,
                  verifyIdentity,
                }));
              } catch (error) {
                const snap = sidebarOrganization.captureTabIdentitySnapshot(tab);
                if (!snap || snap.generation === 1) {
                  await discardTab(tab).catch(() => {});
                }
                if (error?.sessionActionData) throw error;
                const status = Number.isInteger(error?.statusCode) ? error.statusCode : 409;
                const code = typeof error?.code === "string" ? error.code : "UNDO_UNAVAILABLE";
                throw lifecycleHttpError(status, code, error?.message, {
                  ...(error?.currentState !== undefined ? { currentState: error.currentState } : {}),
                  organization: currentOrganizationContext(),
                });
              }

              if (commitResult?.committed) {
                sidebarOrganization.broadcastRevision(commitResult.revision);
              }
              if (isShuttingDown()) {
                throw lifecycleHttpError(503, "STORE_SHUTTING_DOWN");
              }
              if (isWorkspaceSwitchInProgress()) {
                throw lifecycleHttpError(409, "WORKSPACE_SWITCH_IN_PROGRESS");
              }
              assertOptionalClientContextMatches(optionalClientCtx);
              assertVerifiedLiveUndoOwner(tab, undoState.verifiedSaved, { expectedGeneration: launchGeneration });
              return { tab, commitResult };
            } catch (error) {
              if (!identitySettled) {
                identitySettled = true;
                rejectIdentity(error);
              }
              throw error;
            }
          });

          const tabPromise = undoOpenPromise.then((res) => res.tab);
          tabPromise.catch(() => {});
          sessionPathReservations.trackOpen(reservationKey, tabPromise, {
            kind: "undo",
            expectedSessionId: undoState.verifiedSaved.sessionId,
            identityReady,
          });

          const { tab: reopenedTab, commitResult } = await undoOpenPromise;
          assertVerifiedLiveUndoOwner(reopenedTab, undoState.verifiedSaved);
          removeDescriptor();
          undoState.reopened = true;
          return {
            tab: reopenedTab,
            organization: currentOrganizationContext(),
            organizationRecord: commitResult?.record ?? null,
          };
        }

        const preCheck = await store.validateUndoReopen({
          undoTicket,
          getHiddenPathKeys,
          verifyIdentity,
        });
        if (!preCheck.ok) throwTicketError(preCheck);

        if (isSaved) {
          if (sessionPathReservations?.isBusy(reservationKey)) {
            throw lifecycleHttpError(409, "TARGET_BUSY", SAFE_LIFECYCLE_MESSAGES.TARGET_BUSY, {
              organization: currentOrganizationContext(),
            });
          }
          if (liveSessionOwners(reservationKey).length > 0) {
            throw lifecycleHttpError(409, "ALREADY_OPEN", SAFE_LIFECYCLE_MESSAGES.ALREADY_OPEN, {
              organization: currentOrganizationContext(),
            });
          }
        } else if (descriptor.sessionFile) {
          if ((await lstat(descriptor.sessionFile).catch(() => null)) !== null) {
            throw lifecycleHttpError(409, "IDENTITY_MISMATCH", SAFE_LIFECYCLE_MESSAGES.IDENTITY_MISMATCH, {
              organization: currentOrganizationContext(),
            });
          }
          if (sessionPathReservations?.isBusy(reservationKey)) {
            throw lifecycleHttpError(409, "TARGET_BUSY", SAFE_LIFECYCLE_MESSAGES.TARGET_BUSY, {
              organization: currentOrganizationContext(),
            });
          }
        }

        let callbackRan = false;
        let commitResult = null;
        const reopenedTab = await openSessionOnce(reservationPath, async () => {
          callbackRan = true;
          if (isShuttingDown()) {
            throw lifecycleHttpError(503, "STORE_SHUTTING_DOWN");
          }
          if (isWorkspaceSwitchInProgress()) {
            throw lifecycleHttpError(409, "WORKSPACE_SWITCH_IN_PROGRESS");
          }
          if (isSaved) {
            if (liveSessionOwners(reservationKey).length > 0) {
              throw lifecycleHttpError(409, "ALREADY_OPEN", SAFE_LIFECYCLE_MESSAGES.ALREADY_OPEN, {
                organization: currentOrganizationContext(),
              });
            }
          } else if (descriptor.sessionFile) {
            if ((await lstat(descriptor.sessionFile).catch(() => null)) !== null) {
              throw lifecycleHttpError(409, "IDENTITY_MISMATCH", SAFE_LIFECYCLE_MESSAGES.IDENTITY_MISMATCH, {
                organization: currentOrganizationContext(),
              });
            }
          }

          // Revalidate inside the opening reservation without self-conflict
          // (openOnce registers `opening`, while validateTarget only rejects `mutating`).
          const innerCheck = await store.validateUndoReopen({
            undoTicket,
            getHiddenPathKeys,
            verifyIdentity,
          });
          if (!innerCheck.ok) throwTicketError(innerCheck);

          preLaunchGuard();

          const tab = await createTab({
            title: descriptor.titleSource === "explicit" || descriptor.titleSource === "auto" ? descriptor.title : undefined,
            titleSource: descriptor.titleSource,
            conversationStarted: descriptor.conversationStarted,
            cwd: descriptor.cwd,
            workspaceKind: descriptor.workspaceKind,
            noProjectId: descriptor.noProjectId,
            sessionFile: isSaved ? undoState.verifiedSaved.path : descriptor.sessionFile,
            verifiedSaved: isSaved
              ? { path: undoState.verifiedSaved.path, sessionId: undoState.verifiedSaved.sessionId }
              : null,
            organizationMode: "undo",
            beforeLaunch: preLaunchGuard,
          });

          try {
            await sidebarOrganization.awaitTabPendingWork(tab).catch(() => {});
            const reopenedTarget = isSaved
              ? {
                  kind: "saved",
                  path: undoState.verifiedSaved.path,
                  sessionId: undoState.verifiedSaved.sessionId,
                }
              : sidebarOrganization.internalTargetForTab(tab);

            const rebasedMark = {
              boot: bootIdentity,
              serial: Number.isSafeInteger(tab.activity?.completionSerial) && tab.activity.completionSerial >= 0
                ? tab.activity.completionSerial
                : 0,
              at: null,
            };

            commitResult = await sidebarOrganization.withStoreWrite(() => store.commitUndoReopen({
              undoTicket,
              reopenedTarget,
              rebasedMark,
              getHiddenPathKeys,
              verifyIdentity,
            }));
          } catch (error) {
            const snap = sidebarOrganization.captureTabIdentitySnapshot(tab);
            if (!snap || snap.generation === 1) {
              await discardTab(tab).catch(() => {});
            }
            if (error?.sessionActionData) throw error;
            const status = Number.isInteger(error?.statusCode) ? error.statusCode : 409;
            const code = typeof error?.code === "string" ? error.code : "UNDO_UNAVAILABLE";
            throw lifecycleHttpError(status, code, error?.message, {
              ...(error?.currentState !== undefined ? { currentState: error.currentState } : {}),
              organization: currentOrganizationContext(),
            });
          }

          if (commitResult?.committed) {
            sidebarOrganization.broadcastRevision(commitResult.revision);
          }
          return tab;
        }, { requireFile: isSaved });

        if (!callbackRan) {
          throw lifecycleHttpError(409, "ALREADY_OPEN", SAFE_LIFECYCLE_MESSAGES.ALREADY_OPEN, {
            organization: currentOrganizationContext(),
          });
        }

        removeDescriptor();
        undoState.reopened = true;
        return {
          tab: reopenedTab,
          organization: currentOrganizationContext(),
          organizationRecord: commitResult?.record ?? null,
        };
      }

      // Legacy / OMP / --no-session / degraded-at-close reopen path.
      // When shared sidebar organization is enabled, still require the exact
      // server activation captured at close regardless of optional client fields.
      const capturedActivation = undoState?.activation || undoState?.preStopIdentity?.activation || null;
      assertCapturedActivationMatches(capturedActivation);

      const isVerifiedSaved = Boolean(undoState?.savedAtClose && undoState?.verifiedSaved);
      const fallbackPath = isVerifiedSaved ? undoState.verifiedSaved.path : descriptor.sessionFile;
      const fallbackKey = fallbackPath ? sessionPathKey(fallbackPath) : "";
      const savedAtRequest = isVerifiedSaved
        || Boolean(undoState?.savedAtClose)
        || Boolean(savedClosedFallback)
        || Boolean(descriptor.sessionFile && (await stat(descriptor.sessionFile).catch(() => null))?.isFile());

      const fallbackPreLaunchGuard = () => {
        if (isShuttingDown()) {
          throw lifecycleHttpError(503, "STORE_SHUTTING_DOWN");
        }
        if (isWorkspaceSwitchInProgress()) {
          throw lifecycleHttpError(409, "WORKSPACE_SWITCH_IN_PROGRESS");
        }
        assertCapturedActivationMatches(capturedActivation);
        assertOptionalClientContextMatches(optionalClientCtx);
        if (isVerifiedSaved && fallbackKey && liveSessionOwners(fallbackKey).length > 0) {
          throw lifecycleHttpError(409, "ALREADY_OPEN", SAFE_LIFECYCLE_MESSAGES.ALREADY_OPEN, {
            ...(sidebarOrganization ? { organization: currentOrganizationContext() } : {}),
          });
        }
      };

      const orgReadOnly = Boolean(store?.getStatus().readOnly);

      if (sidebarOrganization && isVerifiedSaved && sessionPathReservations && fallbackKey) {
        if (sessionPathReservations.isMutating(fallbackKey)) {
          throw lifecycleHttpError(409, "TARGET_BUSY", SAFE_LIFECYCLE_MESSAGES.TARGET_BUSY, {
            organization: currentOrganizationContext(),
          });
        }
        const pendingInfo = sessionPathReservations.pendingOpenInfo(fallbackKey);
        if (pendingInfo) {
          if (sessionHistory) {
            const check = await makeSavedIdentityVerifier()(undoState.verifiedSaved);
            if (!check.ok) {
              throw lifecycleHttpError(check.statusCode || 409, check.code, check.message, {
                organization: currentOrganizationContext(),
              });
            }
          }
          const sharedTab = await joinPendingResumeForUndo({
            pendingInfo,
            reservationKey: fallbackKey,
            verifiedSaved: undoState.verifiedSaved,
          });
          if (isShuttingDown()) throw lifecycleHttpError(503, "STORE_SHUTTING_DOWN");
          if (isWorkspaceSwitchInProgress()) throw lifecycleHttpError(409, "WORKSPACE_SWITCH_IN_PROGRESS");
          assertCapturedActivationMatches(capturedActivation);
          assertOptionalClientContextMatches(optionalClientCtx);
          assertVerifiedLiveUndoOwner(sharedTab, undoState.verifiedSaved);
          removeDescriptor();
          if (undoState) undoState.reopened = true;
          return {
            tab: sharedTab,
            organization: currentOrganizationContext(),
            organizationRecord: null,
            ...(orgReadOnly || undoState?.metadataFailed ? { organizationMetadataPartial: true } : {}),
          };
        }

        if (liveSessionOwners(fallbackKey).length > 0) {
          if (sessionHistory) {
            const check = await makeSavedIdentityVerifier()(undoState.verifiedSaved);
            if (!check.ok) {
              throw lifecycleHttpError(check.statusCode || 409, check.code, check.message, {
                organization: currentOrganizationContext(),
              });
            }
          }
          throw lifecycleHttpError(409, "ALREADY_OPEN", SAFE_LIFECYCLE_MESSAGES.ALREADY_OPEN, {
            organization: currentOrganizationContext(),
          });
        }

        let resolveIdentity;
        let rejectIdentity;
        let identitySettled = false;
        const identityReady = new Promise((resolve, reject) => {
          resolveIdentity = resolve;
          rejectIdentity = reject;
        });
        identityReady.catch(() => {});

        let capturedVerified = null;
        const fallbackVerify = makeSavedIdentityVerifier((verified) => {
          capturedVerified = verified;
        });

        const fallbackOpenPromise = Promise.resolve().then(async () => {
          try {
            if (sessionHistory) {
              const check = await fallbackVerify(undoState.verifiedSaved);
              if (!check.ok) {
                throw lifecycleHttpError(check.statusCode || 409, check.code, check.message, {
                  organization: currentOrganizationContext(),
                });
              }
            }
            fallbackPreLaunchGuard();
            const verifiedForJoin = capturedVerified || {
              path: undoState.verifiedSaved.path,
              key: fallbackKey,
              id: undoState.verifiedSaved.sessionId,
              cwd: descriptor.cwd,
            };
            identitySettled = true;
            resolveIdentity(verifiedForJoin);

            const created = await createTab({
              title: descriptor.titleSource === "explicit" || descriptor.titleSource === "auto" ? descriptor.title : undefined,
              titleSource: descriptor.titleSource,
              conversationStarted: descriptor.conversationStarted,
              cwd: descriptor.cwd,
              workspaceKind: descriptor.workspaceKind,
              noProjectId: descriptor.noProjectId,
              sessionFile: verifiedForJoin.path,
              verifiedSaved: { path: verifiedForJoin.path, sessionId: verifiedForJoin.id },
              organizationMode: orgReadOnly ? "undo" : "resume",
              beforeLaunch: fallbackPreLaunchGuard,
            });
            assertCapturedActivationMatches(capturedActivation);
            assertOptionalClientContextMatches(optionalClientCtx);
            assertVerifiedLiveUndoOwner(created, undoState.verifiedSaved);
            return created;
          } catch (error) {
            if (!identitySettled) {
              identitySettled = true;
              rejectIdentity(error);
            }
            throw error;
          }
        });
        fallbackOpenPromise.catch(() => {});
        sessionPathReservations.trackOpen(fallbackKey, fallbackOpenPromise, {
          kind: "undo",
          expectedSessionId: undoState.verifiedSaved.sessionId,
          identityReady,
        });

        const tab = await fallbackOpenPromise;
        assertVerifiedLiveUndoOwner(tab, undoState.verifiedSaved);
        removeDescriptor();
        if (undoState) undoState.reopened = true;
        return {
          tab,
          organization: currentOrganizationContext(),
          organizationRecord: null,
          ...(orgReadOnly || undoState?.metadataFailed ? { organizationMetadataPartial: true } : {}),
        };
      }

      if (sessionHistory && isVerifiedSaved) {
        const check = await makeSavedIdentityVerifier()(undoState.verifiedSaved);
        if (!check.ok) {
          throw lifecycleHttpError(check.statusCode || 409, check.code, check.message, {
            ...(sidebarOrganization ? { organization: currentOrganizationContext() } : {}),
          });
        }
      } else if (sessionHistory && undoState && !undoState.savedAtClose && descriptor.sessionFile) {
        if ((await lstat(descriptor.sessionFile).catch(() => null)) !== null) {
          throw lifecycleHttpError(409, "IDENTITY_MISMATCH", SAFE_LIFECYCLE_MESSAGES.IDENTITY_MISMATCH, {
            ...(sidebarOrganization ? { organization: currentOrganizationContext() } : {}),
          });
        }
      }
      fallbackPreLaunchGuard();

      const tab = await openSessionOnce(
        fallbackPath,
        async () => {
          fallbackPreLaunchGuard();
          if (sessionHistory && isVerifiedSaved) {
            const inner = await makeSavedIdentityVerifier()(undoState.verifiedSaved);
            if (!inner.ok) {
              throw lifecycleHttpError(inner.statusCode || 409, inner.code, inner.message, {
                ...(sidebarOrganization ? { organization: currentOrganizationContext() } : {}),
              });
            }
          } else if (sessionHistory && undoState && !undoState.savedAtClose && descriptor.sessionFile) {
            if ((await lstat(descriptor.sessionFile).catch(() => null)) !== null) {
              throw lifecycleHttpError(409, "IDENTITY_MISMATCH", SAFE_LIFECYCLE_MESSAGES.IDENTITY_MISMATCH, {
                ...(sidebarOrganization ? { organization: currentOrganizationContext() } : {}),
              });
            }
          }
          fallbackPreLaunchGuard();
          return createTab({
            title: descriptor.titleSource === "explicit" || descriptor.titleSource === "auto" ? descriptor.title : undefined,
            titleSource: descriptor.titleSource,
            conversationStarted: descriptor.conversationStarted,
            cwd: descriptor.cwd,
            workspaceKind: descriptor.workspaceKind,
            noProjectId: descriptor.noProjectId,
            sessionFile: fallbackPath,
            ...(isVerifiedSaved
              ? { verifiedSaved: { path: undoState.verifiedSaved.path, sessionId: undoState.verifiedSaved.sessionId } }
              : {}),
            ...(sidebarOrganization
              ? { organizationMode: orgReadOnly ? "undo" : (isVerifiedSaved ? "resume" : "new") }
              : {}),
            beforeLaunch: fallbackPreLaunchGuard,
          });
        },
        { requireFile: savedAtRequest },
      );

      removeDescriptor();
      if (undoState) undoState.reopened = true;
      return {
        tab,
        ...(sidebarOrganization
          ? {
              organization: currentOrganizationContext(),
              organizationRecord: null,
              ...(orgReadOnly || undoState?.metadataFailed ? { organizationMetadataPartial: true } : {}),
            }
          : {}),
      };
    } finally {
      inFlightReopens.delete(descriptor);
    }
  }

  /**
   * Coordinates bounded shutdown across both non-preserving (`SIGINT`) and
   * preserving (`SIGTERM`/`/api/restart`) modes without running close settlement:
   * 1. Synchronously refuses new store writes and starts draining accepted writes.
   * 2. Captures live RPC identity while RPC is still reachable.
   * 3. After children stop (or supervisor detaches), validates any newly/exit-flushed
   *    files against captured identity, runs `store.beginShutdown` with verified
   *    final promotions, and flushes the history cache within the remaining deadline.
   */
  function beginShutdownSequence({
    hardDeadlineMs = DEFAULT_SHUTDOWN_HARD_DEADLINE_MS,
    rpcProbeTimeoutMs = 800,
    drainCapMs = 1_200,
    postStopReserveMs,
    launchDrainCapMs = 300,
  } = {}) {
    const startMs = now();
    const totalBudgetMs = Math.max(200, hardDeadlineMs);
    const hardDeadline = startMs + totalBudgetMs;
    const remainingMs = () => Math.max(0, hardDeadline - now());
    const effectivePostStopReserveMs = Number.isFinite(postStopReserveMs) && postStopReserveMs >= 0
      ? Math.min(postStopReserveMs, Math.floor(totalBudgetMs * 0.7))
      : Math.min(1_200, Math.max(250, Math.floor(totalBudgetMs * 0.35)));
    const effectivePreStopCapMs = Math.min(drainCapMs, Math.max(80, Math.floor(totalBudgetMs * 0.25)));
    const childStopBudgetMs = () => Math.max(0, remainingMs() - effectivePostStopReserveMs);
    const store = getStore();

    // Synchronously close write admission immediately so concurrent writes fail
    // with STORE_SHUTTING_DOWN while already-accepted writes drain.
    const drainPromise = store
      ? store.beginShutdown({ deadlineMs: Math.max(1, remainingMs()) }).catch((error) => ({
          ok: false,
          drained: false,
          promotedCount: 0,
          timedOut: false,
          errors: [error],
        }))
      : Promise.resolve({ ok: true, drained: true, promotedCount: 0, timedOut: false, errors: [] });

    let capturedCandidates = [];

    async function beforeChildStop({ drainInFlightLaunches = null } = {}) {
      const preStopDeadline = Math.min(hardDeadline - effectivePostStopReserveMs, now() + effectivePreStopCapMs);
      const preStopRemainingMs = () => Math.max(0, preStopDeadline - now());

      if (typeof drainInFlightLaunches === "function") {
        const launchBudget = Math.min(launchDrainCapMs, preStopRemainingMs());
        if (launchBudget > 0) {
          await raceWithTimeout(
            Promise.resolve().then(() => drainInFlightLaunches(launchBudget)).catch(() => {}),
            launchBudget,
          );
        }
      }

      const captureTask = (async () => {
        if (!sidebarOrganization || !sessionHistory || !store) return [];

        const storedTransientTokens = new Set();
        try {
          const snap = store.getSnapshot({ hiddenPathKeys: new Set() });
          for (const rec of snap?.records || []) {
            if (rec?.kind === "transient" && rec.token) storedTransientTokens.add(rec.token);
          }
        } catch {
          // Best-effort lookup; proceed with live tab inspection.
        }

        const openTabs = [...getTabs()].filter((tab) => tab && !tab.closing);
        const candidates = [];
        await Promise.all(openTabs.map(async (tab) => {
          try {
            const waitBudget = Math.min(300, preStopRemainingMs());
            if (waitBudget > 0) {
              await raceWithTimeout(sidebarOrganization.awaitTabPendingWork(tab).catch(() => {}), waitBudget);
            }
            const snapshot = sidebarOrganization.captureTabIdentitySnapshot(tab);
            if (!snapshot || snapshot.unresolved || !snapshot.transient) return;

            const transientStillInStore = storedTransientTokens.has(snapshot.transient.token);
            if (snapshot.saved && !transientStillInStore) return;

            let stateData = null;
            if (!snapshot.saved) {
              const probeBudget = Math.min(rpcProbeTimeoutMs, preStopRemainingMs());
              if (probeBudget > 0 && tab.rpc?.isRunning?.()) {
                const stateResult = await raceWithTimeout(
                  probeTabState(tab, probeBudget).catch(() => ({ ok: false })),
                  probeBudget,
                );
                if (stateResult?.ok && stateResult.data) {
                  stateData = stateResult.data;
                }
              }
            }

            const sessionFile = snapshot.saved?.path
              || (typeof stateData?.sessionFile === "string" && stateData.sessionFile.trim())
              || tabRestorableSessionFile(tab)
              || null;
            const sessionId = snapshot.saved?.sessionId
              || (typeof stateData?.sessionId === "string" && stateData.sessionId.trim())
              || tabSessionId(tab)
              || null;

            candidates.push({
              tabId: tab.id,
              transient: snapshot.transient,
              activation: snapshot.activation,
              sessionFile,
              sessionId,
            });
          } catch {
            // Isolate per-tab capture failures so remaining tabs still flush.
          }
        }));
        return candidates;
      })();

      const [candidates] = await Promise.all([
        captureTask,
        preStopRemainingMs() > 0 ? raceWithTimeout(drainPromise, preStopRemainingMs()) : Promise.resolve(),
      ]);
      capturedCandidates = candidates;
      return { candidates: capturedCandidates };
    }

    async function runChildStop(stopFn) {
      const budgetMs = childStopBudgetMs();
      const startedAt = now();
      if (typeof stopFn !== "function") {
        return { ok: true, timedOut: false, budgetMs, elapsedMs: 0 };
      }
      if (budgetMs <= 0) {
        return { ok: false, timedOut: true, budgetMs: 0, elapsedMs: 0 };
      }
      const outcome = await raceWithTimeout(
        Promise.resolve()
          .then(() => stopFn(budgetMs))
          .then(
            () => ({ ok: true, timedOut: false }),
            (error) => ({ ok: false, timedOut: false, error }),
          ),
        budgetMs,
        { ok: false, timedOut: true },
      );
      return {
        ...outcome,
        budgetMs,
        elapsedMs: Math.max(0, now() - startedAt),
      };
    }

    async function afterChildStop() {
      const finalPromotions = [];
      const verifiedPaths = [];

      if (sidebarOrganization && sessionHistory && capturedCandidates.length > 0 && remainingMs() > 0) {
        const rem = remainingMs();
        const verifyDeadline = now() + (rem > 160 ? Math.max(80, Math.floor(rem * 0.4)) : rem);
        await Promise.all(capturedCandidates.map(async (candidate) => {
          if (!candidate.sessionFile || !candidate.sessionId) return;
          const verifyBudget = Math.max(0, verifyDeadline - now());
          if (verifyBudget <= 0) return;
          const validation = await raceWithTimeout(
            sessionHistory.validateTarget({
              sessionPath: candidate.sessionFile,
              sessionId: candidate.sessionId,
            }).catch(() => null),
            verifyBudget,
          );
          if (validation && (validation.ok === true || validation.status === "hidden")) {
            finalPromotions.push({
              transient: candidate.transient,
              saved: {
                kind: "saved",
                path: validation.path,
                sessionId: validation.id,
              },
              workspaceId: candidate.activation.workspaceId,
              activationGeneration: candidate.activation.activationGeneration,
            });
            verifiedPaths.push(validation.path);
          }
        }));
      }

      let storeResult = { ok: true, drained: true, promotedCount: 0, timedOut: false, errors: [] };
      if (store) {
        const rem = remainingMs();
        const cacheReserve = sessionHistory && rem > 150 ? Math.min(200, Math.floor(rem * 0.25)) : 0;
        const storeBudget = Math.max(0, rem - cacheReserve);
        if (storeBudget > 0) {
          storeResult = await raceWithTimeout(
            store.beginShutdown({ deadlineMs: storeBudget, finalPromotions }).catch((error) => ({
              ok: false,
              drained: false,
              promotedCount: 0,
              timedOut: false,
              errors: [error],
            })),
            storeBudget,
            { ok: false, drained: false, promotedCount: 0, timedOut: true, errors: [] },
          );
        } else {
          storeResult = { ok: false, drained: false, promotedCount: 0, timedOut: true, errors: [] };
        }
      }

      let cacheFlushed = true;
      if (sessionHistory) {
        if (verifiedPaths.length > 0) {
          sessionHistory.invalidate(verifiedPaths);
        }
        const cacheBudget = remainingMs();
        if (cacheBudget > 0) {
          cacheFlushed = await raceWithTimeout(
            sessionHistory.flushCache().then(() => true, () => false),
            cacheBudget,
            false,
          );
        } else {
          cacheFlushed = false;
        }
      }

      return {
        storeResult,
        promotedCount: storeResult?.promotedCount || 0,
        verifiedPaths,
        cacheFlushed,
        remainingMs: remainingMs(),
      };
    }

    return {
      hardDeadline,
      postStopReserveMs: effectivePostStopReserveMs,
      remainingMs,
      childStopBudgetMs,
      beforeChildStop,
      runChildStop,
      afterChildStop,
    };
  }

  return {
    normalizeClientCloseReason,
    isNonSettlingCloseReason,
    capturePreStopTabContext,
    verifySavedAtClose,
    registerClosedDescriptor,
    getClosedDescriptorState,
    settleClosedTabs,
    retireDeletedIdentity,
    retryMetadata,
    reopenClosedTab,
    beginShutdownSequence,
    pendingMetadataRetryCount: () => pendingMetadataRetries.size,
  };
}
