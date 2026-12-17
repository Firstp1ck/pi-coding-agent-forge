/**
 * Shared sidebar organization synchronization controller for desktop and remote
 * browser clients (§4–5, §8–10).
 *
 * Keeps authoritative server records for the active (boot, catalogId,
 * workspaceId, activationGeneration) context, projects shared state plus
 * immediate local optimistic overlays without writing during rendering, queues
 * per-thread mutations with revision chaining, reconciles uncertain outcomes
 * via authoritative re-reads without blind replay, handles conflicts with
 * explicit user-triggered retries that never retarget successors, coalesces
 * reads across startup/SSE/visibility/reconnect, and runs one-time verified
 * legacy v1 imports into the initial workspace.
 */

import {
  isOrganizationMarkWoken,
  sessionPathKey,
} from "./session-organization.mjs";
import {
  MAX_ORGANIZATION_BATCH_BYTES,
  MAX_ORGANIZATION_BATCH_ITEMS,
  SESSION_ORGANIZATION_IMPORT_PROGRESS_KEY,
  VALID_ORGANIZATION_ACTIONS,
  VALID_ORGANIZATION_PLACES,
  assertNoDraftFields,
  normalizeCompletionMark,
  normalizeOrganizationTarget,
  normalizeSavedTarget,
  normalizeTransientTarget,
  organizationTargetKey,
  planLegacyOrganizationMigration,
  readImportProgress,
  readLegacyImportSources,
  savedTargetKey,
  stripWireTarget,
  transientTargetsMatch,
  utf8ByteLength,
  writeImportProgress,
} from "./session-organization-migration.mjs";

export {
  MAX_ORGANIZATION_BATCH_BYTES,
  MAX_ORGANIZATION_BATCH_ITEMS,
  SESSION_ORGANIZATION_IMPORT_PROGRESS_KEY,
  VALID_ORGANIZATION_ACTIONS,
  VALID_ORGANIZATION_PLACES,
  assertNoDraftFields,
  normalizeCompletionMark,
  normalizeOrganizationTarget,
  normalizeSavedTarget,
  normalizeTransientTarget,
  organizationTargetKey,
  planLegacyOrganizationMigration,
  readImportProgress,
  readLegacyImportSources,
  stripWireTarget,
  transientTargetsMatch,
};

export const ORGANIZATION_ENDPOINT = "/api/session-organization";

const DEFAULT_MAX_READ_RETRIES = 5;
const DEFAULT_BASE_RETRY_DELAY_MS = 1000;
const DEFAULT_MAX_RETRY_DELAY_MS = 30000;
const MAX_IMMEDIATE_CATCHUP_CHAINS = 2;

const CONTEXT_CONFLICT_CODES = new Set([
  "STALE_BOOT",
  "STALE_CATALOG",
  "STALE_WORKSPACE",
  "STALE_ACTIVATION",
  "MIGRATION_NON_INITIAL_WORKSPACE",
]);

const NON_RETRYABLE_ITEM_CODES = new Set([
  "STALE_IDENTITY",
  "TARGET_UNAVAILABLE",
  "STORAGE_LIMIT_EXCEEDED",
  "STORE_READ_ONLY",
  "STORE_SHUTTING_DOWN",
  "DRAFT_DATA_FORBIDDEN",
  "INVALID_TARGET",
  "UNKNOWN_ACTION",
]);

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isAbortError(error) {
  if (!error || typeof error !== "object") return false;
  if (error.isTimeout === true || error.code === "API_TIMEOUT" || error.name === "TimeoutError") return false;
  return error.name === "AbortError" || error.code === "ABORT_ERR";
}

function isTimeoutError(error) {
  if (!error || typeof error !== "object") return false;
  return error.isTimeout === true || error.code === "API_TIMEOUT" || error.name === "TimeoutError";
}

function extractEnvelopeCode(error) {
  return error?.data?.code || error?.data?.data?.code || error?.code || "";
}

function extractEnvelopeData(value) {
  if (!value || typeof value !== "object") return null;
  if (value.data && typeof value.data === "object" && !Array.isArray(value.data)) return value.data;
  return value;
}

function extractErrorResults(error) {
  if (Array.isArray(error?.data?.data?.results)) return error.data.data.results;
  if (Array.isArray(error?.data?.results)) return error.data.results;
  return null;
}

function isUncertainWriteFailure(error) {
  if (!error) return false;
  if (isAbortError(error)) return false;
  if (error.backendOffline === true || isTimeoutError(error)) return true;
  const status = error.statusCode;
  if (!Number.isFinite(status)) return true;
  if (status === 502 || status === 504 || status === 500) return true;
  if (status === 503) {
    const code = extractEnvelopeCode(error);
    return code !== "STORE_READ_ONLY" && code !== "STORE_SHUTTING_DOWN";
  }
  return false;
}

function normalizeContext(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const boot = typeof input.boot === "string" ? input.boot.trim() : "";
  const catalogId = typeof input.catalogId === "string" ? input.catalogId.trim() : "";
  const workspaceId = typeof input.workspaceId === "string" ? input.workspaceId.trim() : "";
  const initialWorkspaceId = typeof input.initialWorkspaceId === "string" ? input.initialWorkspaceId.trim() : workspaceId;
  const activationGeneration = input.activationGeneration;
  const revision = Number.isSafeInteger(input.revision) && input.revision >= 0 ? input.revision : 0;
  if (!boot || !catalogId || !workspaceId || !Number.isSafeInteger(activationGeneration) || activationGeneration < 1) {
    return null;
  }
  const readOnly = input.readOnly === true || input.status === "degraded";
  const status = readOnly ? "degraded" : (input.status === "ready" ? "ready" : "ready");
  return {
    boot,
    catalogId,
    workspaceId,
    initialWorkspaceId: initialWorkspaceId || workspaceId,
    activationGeneration,
    revision,
    status,
    readOnly,
    errorCode: typeof input.errorCode === "string" && input.errorCode ? input.errorCode : null,
    sourceNamedWorkspaceId: typeof input.sourceNamedWorkspaceId === "string" && input.sourceNamedWorkspaceId
      ? input.sourceNamedWorkspaceId
      : null,
    sourceNamedRevisionId: typeof input.sourceNamedRevisionId === "string" && input.sourceNamedRevisionId
      ? input.sourceNamedRevisionId
      : null,
  };
}

function exactIdentityKey(target) {
  if (!target) return "";
  if (target.kind === "saved") return target.key;
  if (target.kind === "transient") {
    return `transient:${target.token}\u0000${target.boot}\u0000${target.tabId}\u0000${target.createdAt}\u0000${target.generation}`;
  }
  return "";
}

function sameContextScope(left, right) {
  if (!left || !right) return false;
  return left.boot === right.boot
    && left.catalogId === right.catalogId
    && left.workspaceId === right.workspaceId
    && left.activationGeneration === right.activationGeneration;
}

function normalizeServerRecord(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  let target = null;
  try {
    target = normalizeOrganizationTarget(raw);
  } catch {
    return null;
  }
  if (!target) return null;
  const revision = Number.isSafeInteger(raw.revision) && raw.revision >= 0 ? raw.revision : 0;
  const record = target.kind === "saved"
    ? {
        kind: "saved",
        sessionId: target.sessionId,
        path: target.path,
        pathKey: target.pathKey,
        key: target.key,
        revision,
      }
    : {
        kind: "transient",
        token: target.token,
        boot: target.boot,
        tabId: target.tabId,
        createdAt: target.createdAt,
        generation: target.generation,
        key: target.key,
        revision,
      };
  if (raw.place === "top" || raw.place === "settled") record.place = raw.place;
  if (raw.pinOrder === null) record.pinOrder = null;
  else if (Number.isSafeInteger(raw.pinOrder) && raw.pinOrder > 0) record.pinOrder = raw.pinOrder;
  if (raw.mark !== undefined && raw.mark !== null) {
    const mark = normalizeCompletionMark(raw.mark);
    if (mark) record.mark = mark;
  } else if (raw.mark === null) {
    record.mark = null;
  }
  return record;
}

function clonePublicRecord(record) {
  if (!record) return null;
  const copy = { ...record };
  delete copy.key;
  if (record.mark) copy.mark = { ...record.mark };
  return copy;
}

/**
 * Pure optimistic state transition matching server `applyActions` semantics.
 */
export function applyOptimisticActionToRecord(record, target, action, optimisticPinOrder = 1) {
  const base = record
    ? { ...record, ...(record.mark ? { mark: { ...record.mark } } : {}) }
    : (target.kind === "saved"
      ? {
          kind: "saved",
          sessionId: target.sessionId,
          path: target.path,
          pathKey: target.pathKey,
          key: target.key,
          revision: 0,
        }
      : {
          kind: "transient",
          token: target.token,
          boot: target.boot,
          tabId: target.tabId,
          createdAt: target.createdAt,
          generation: target.generation,
          key: target.key,
          revision: 0,
        });
  if (action === "pin") {
    base.pinOrder = optimisticPinOrder;
  } else if (action === "unpin") {
    base.pinOrder = null;
  } else if (action === "unsettle") {
    base.place = "top";
    base.mark = null;
  } else if (action === "settle") {
    base.place = "settled";
    base.pinOrder = null;
  }
  return base;
}

function hasActionConverged(action, baselineRecord, serverRecord) {
  const baselineRev = baselineRecord ? baselineRecord.revision : 0;
  const serverRev = serverRecord ? serverRecord.revision : 0;
  if (action === "pin") {
    return Boolean(serverRecord && Number.isSafeInteger(serverRecord.pinOrder) && serverRecord.pinOrder > 0)
      && serverRev > baselineRev;
  }
  if (action === "unpin") {
    return Boolean(serverRecord && serverRecord.pinOrder === null)
      && (serverRev > baselineRev || baselineRecord?.pinOrder === null);
  }
  if (action === "unsettle") {
    return serverRecord?.place === "top"
      && (serverRev > baselineRev || baselineRecord?.place === "top");
  }
  if (action === "settle") {
    return serverRecord?.place === "settled"
      && !serverRecord?.pinOrder
      && (serverRev > baselineRev || (baselineRecord?.place === "settled" && !baselineRecord?.pinOrder));
  }
  return false;
}

function doesActionSupersede(nextAction, failedAction) {
  if (nextAction === "settle") return true;
  if (nextAction === "unpin" && (failedAction === "pin" || failedAction === "unpin")) return true;
  if (nextAction === "pin" && (failedAction === "unpin" || failedAction === "pin")) return true;
  if (nextAction === "unsettle" && failedAction === "unsettle") return true;
  return false;
}

function buildConditionalQuery(context, sinceRevision) {
  const params = new URLSearchParams();
  params.set("sinceRevision", String(sinceRevision));
  params.set("boot", context.boot);
  params.set("catalogId", context.catalogId);
  params.set("workspaceId", context.workspaceId);
  params.set("activationGeneration", String(context.activationGeneration));
  return `${ORGANIZATION_ENDPOINT}?${params.toString()}`;
}

function buildCatalogSignature(savedSessions = [], tabs = []) {
  const parts = [];
  if (Array.isArray(savedSessions)) {
    for (const session of savedSessions) {
      if (session?.id && session?.path) parts.push(`s:${session.id}\u0000${sessionPathKey(session.path)}`);
    }
  }
  if (Array.isArray(tabs)) {
    for (const tab of tabs) {
      const t = tab?.organizationTarget;
      if (t?.kind === "saved") parts.push(`ls:${t.sessionId}\u0000${sessionPathKey(t.path)}`);
      else if (t?.kind === "transient") parts.push(`lt:${t.token}:${t.generation}`);
    }
  }
  parts.sort();
  return parts.join("|");
}

function chunkActionOps(ops, context, { maxItems, maxBytes }) {
  const chunks = [];
  let current = [];
  const baseEnvelope = {
    boot: context.boot,
    catalogId: context.catalogId,
    workspaceId: context.workspaceId,
    activationGeneration: context.activationGeneration,
  };
  for (const op of ops) {
    const candidate = [...current, op];
    const bodyBytes = utf8ByteLength(JSON.stringify({
      ...baseEnvelope,
      actions: candidate.map(item => ({
        action: item.action,
        target: item.wireTarget,
        expectedRevision: item.expectedRevision ?? 0,
      })),
    }));
    if (current.length > 0 && (candidate.length > maxItems || bodyBytes > maxBytes)) {
      chunks.push(current);
      current = [op];
    } else {
      current = candidate;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

/**
 * Creates the browser shared sidebar organization synchronization controller.
 */
export function createSessionOrganizationSync({
  api,
  storage = null,
  localOrganization = null,
  onChange = () => {},
  onConflict = () => {},
  onContextDrift = () => {},
  onError = () => {},
  isVisible = () => true,
  setTimeout: setTimeoutImpl = globalThis.setTimeout,
  clearTimeout: clearTimeoutImpl = globalThis.clearTimeout,
  now = Date.now,
  maxReadRetries = DEFAULT_MAX_READ_RETRIES,
  baseRetryDelayMs = DEFAULT_BASE_RETRY_DELAY_MS,
  maxRetryDelayMs = DEFAULT_MAX_RETRY_DELAY_MS,
  maxBatchItems = MAX_ORGANIZATION_BATCH_ITEMS,
  maxBatchBytes = MAX_ORGANIZATION_BATCH_BYTES,
} = {}) {
  if (typeof api !== "function") {
    throw new TypeError("api must be a function");
  }

  let disposed = false;
  let supported = false;
  let context = null;
  let contextEpoch = 0;
  let hasFullSnapshot = false;
  let loadedRevision = null;
  let highestObservedRevision = 0;
  let readError = null;

  const records = new Map();
  const excludedSavedKeys = new Set();
  const threadQueues = new Map();
  const conflicts = new Map();
  const conflictIdByTargetKey = new Map();
  const supersededTargetKeys = new Set();

  let nextOpSeq = 1;
  let nextConflictSeq = 1;
  let maxKnownPinOrder = 0;
  let nextOptimisticPinOrder = 1;

  // Read coalescing and bounded retry state.
  let inFlightRead = null;
  let pendingFollowUp = null;
  let readRetryTimer = null;
  let consecutiveReadFailures = 0;
  let staleCatchupCount = 0;

  // Legacy migration state (in-memory progress mirror handles denied browser storage).
  let memoryProgressState = null;
  let activeImport = null;
  let pendingImportArgs = null;
  let lastDeferredCatalogSignature = null;
  let deferredTargetKeys = new Set();

  function safeNotifyChange() {
    try {
      onChange();
    } catch {
      // UI listener errors must never break sync invariants.
    }
  }

  function safeNotifyConflict(conflict) {
    try {
      onConflict(conflict);
    } catch {
      // Conflict listener errors must never strand queues.
    }
  }

  function safeNotifyContextDrift(info) {
    try {
      onContextDrift(info);
    } catch {
      // Listener errors must never strand state.
    }
  }

  function safeNotifyError(error) {
    try {
      onError(error);
    } catch {
      // Listener errors must never strand state.
    }
  }

  function clearReadRetryTimer() {
    if (readRetryTimer !== null) {
      clearTimeoutImpl(readRetryTimer);
      readRetryTimer = null;
    }
  }

  function allocateOptimisticPinOrder() {
    nextOptimisticPinOrder = Math.max(nextOptimisticPinOrder, maxKnownPinOrder + 1);
    const allocated = nextOptimisticPinOrder;
    nextOptimisticPinOrder += 1;
    return allocated;
  }

  function recordPinOrderHighWater(record) {
    if (record && Number.isSafeInteger(record.pinOrder) && record.pinOrder > maxKnownPinOrder) {
      maxKnownPinOrder = record.pinOrder;
    }
  }

  function dismissConflictByTargetKey(targetKey) {
    const existingId = conflictIdByTargetKey.get(targetKey);
    if (!existingId) return;
    conflictIdByTargetKey.delete(targetKey);
    conflicts.delete(existingId);
  }

  function cancelAllPendingWork(reasonCode = "STALE_CONTEXT") {
    clearReadRetryTimer();
    if (inFlightRead) {
      inFlightRead.controller.abort();
      inFlightRead = null;
    }
    if (pendingFollowUp) {
      const follow = pendingFollowUp;
      pendingFollowUp = null;
      for (const resolve of follow.waiters) {
        resolve({ ok: false, cancelled: true, code: reasonCode });
      }
    }
    if (activeImport) {
      activeImport.controller.abort();
      activeImport = null;
    }
    pendingImportArgs = null;
    for (const [, queue] of threadQueues) {
      for (const op of queue) {
        op.resolve({ ok: false, cancelled: true, code: reasonCode, retryable: false });
      }
    }
    threadQueues.clear();
    conflicts.clear();
    conflictIdByTargetKey.clear();
  }

  function cancelThreadDependents(targetKey, reasonCode) {
    const queue = threadQueues.get(targetKey);
    if (!queue || queue.length === 0) {
      threadQueues.delete(targetKey);
      return;
    }
    const remaining = queue.splice(0, queue.length);
    threadQueues.delete(targetKey);
    for (const op of remaining) {
      op.resolve({
        ok: false,
        cancelled: true,
        reason: "CONFLICT_CANCELLED",
        code: reasonCode,
        retryable: false,
      });
    }
  }

  function scheduleReadRetry(epoch) {
    if (disposed || epoch !== contextEpoch || !supported || !context || context.readOnly || context.status === "degraded") {
      return;
    }
    if (!isVisible()) return;
    if (consecutiveReadFailures > maxReadRetries) return;
    clearReadRetryTimer();
    const delay = Math.min(
      maxRetryDelayMs,
      baseRetryDelayMs * Math.pow(2, Math.max(0, consecutiveReadFailures - 1)),
    );
    readRetryTimer = setTimeoutImpl(() => {
      readRetryTimer = null;
      if (disposed || epoch !== contextEpoch || !supported || !context || context.readOnly || context.status === "degraded") {
        return;
      }
      if (!isVisible()) return;
      void refresh({ full: !hasFullSnapshot, reason: "retry" });
    }, delay);
  }

  function extractTargetFromRow(row) {
    if (!row || typeof row !== "object") return null;
    if (row.kind === "draft") return null;
    if (row.target) {
      try {
        return normalizeOrganizationTarget(row.target);
      } catch {
        return null;
      }
    }
    if (row.kind === "live" && row.tab?.organizationTarget) {
      try {
        return normalizeOrganizationTarget(row.tab.organizationTarget);
      } catch {
        return null;
      }
    }
    if (row.kind === "saved") {
      const path = row.session?.path || row.ref?.path || "";
      const sessionId = row.session?.id || row.ref?.sessionId || "";
      try {
        return normalizeSavedTarget({ kind: "saved", path, sessionId });
      } catch {
        return null;
      }
    }
    return null;
  }

  function matchingServerRecord(target) {
    if (!target) return null;
    const record = records.get(target.key) || null;
    if (!record) return null;
    if (target.kind === "transient" && !transientTargetsMatch(record, target)) return null;
    return record;
  }

  function effectiveInternalRecord(target) {
    if (!target) return null;
    let current = matchingServerRecord(target);
    const queue = threadQueues.get(target.key);
    if (!queue || queue.length === 0) return current;
    for (const op of queue) {
      if (target.kind === "transient" && !transientTargetsMatch(op.target, target)) continue;
      current = applyOptimisticActionToRecord(current, target, op.action, op.optimisticPinOrder || 1);
    }
    return current;
  }

  function applySnapshotPayload(data, epoch) {
    if (disposed || epoch !== contextEpoch || !context) {
      return { ok: false, stale: true, code: "STALE_CONTEXT" };
    }
    const responseContext = normalizeContext(data);
    if (!responseContext || !sameContextScope(context, responseContext)) {
      safeNotifyContextDrift({
        reason: "snapshot_context_mismatch",
        expected: { ...context },
        actual: responseContext,
      });
      return { ok: false, stale: true, code: "STALE_CONTEXT" };
    }

    if (responseContext.readOnly || responseContext.status === "degraded") {
      context = {
        ...context,
        status: "degraded",
        readOnly: true,
        errorCode: responseContext.errorCode || "STORE_READ_ONLY",
        sourceNamedWorkspaceId: responseContext.sourceNamedWorkspaceId,
        sourceNamedRevisionId: responseContext.sourceNamedRevisionId,
      };
      clearReadRetryTimer();
      readError = null;
      safeNotifyChange();
      return { ok: true, degraded: true, revision: responseContext.revision };
    }

    consecutiveReadFailures = 0;
    readError = null;
    context = {
      ...context,
      status: "ready",
      readOnly: false,
      errorCode: null,
      revision: Math.max(context.revision, responseContext.revision),
      sourceNamedWorkspaceId: responseContext.sourceNamedWorkspaceId,
      sourceNamedRevisionId: responseContext.sourceNamedRevisionId,
    };

    if (data.unchanged === true) {
      if (!hasFullSnapshot) {
        return { ok: true, unchanged: true, needsFull: true, revision: responseContext.revision };
      }
      if (loadedRevision === null || responseContext.revision >= loadedRevision) {
        loadedRevision = responseContext.revision;
      }
      highestObservedRevision = Math.max(highestObservedRevision, responseContext.revision);
      return { ok: true, unchanged: true, revision: responseContext.revision };
    }

    if (hasFullSnapshot && loadedRevision !== null && responseContext.revision < loadedRevision) {
      return { ok: true, stale: true, revision: loadedRevision };
    }

    records.clear();
    if (Array.isArray(data.records)) {
      for (const rawRecord of data.records) {
        const normalized = normalizeServerRecord(rawRecord);
        if (!normalized) continue;
        records.set(normalized.key, normalized);
        recordPinOrderHighWater(normalized);
      }
    }

    excludedSavedKeys.clear();
    if (Array.isArray(data.excludedSavedIdentities)) {
      for (const excluded of data.excludedSavedIdentities) {
        if (!excluded || typeof excluded !== "object") continue;
        const sessionId = typeof excluded.sessionId === "string" ? excluded.sessionId.trim() : "";
        const rawPath = typeof excluded.path === "string" ? excluded.path : "";
        const pathKey = rawPath ? sessionPathKey(rawPath) : (typeof excluded.pathKey === "string" ? excluded.pathKey : "");
        if (sessionId && pathKey) excludedSavedKeys.add(savedTargetKey(pathKey, sessionId));
      }
    }

    loadedRevision = responseContext.revision;
    highestObservedRevision = Math.max(highestObservedRevision, responseContext.revision);
    hasFullSnapshot = true;
    staleCatchupCount = 0;
    safeNotifyChange();
    return { ok: true, unchanged: false, revision: responseContext.revision };
  }

  function startRead({ full = false, reason = "manual" } = {}) {
    if (disposed) return Promise.resolve({ ok: false, code: "DISPOSED" });
    if (!supported || !context) return Promise.resolve({ ok: false, code: "UNSUPPORTED" });
    clearReadRetryTimer();

    const epoch = contextEpoch;
    const reqContext = { ...context };
    const useFull = full || !hasFullSnapshot || loadedRevision === null;
    const url = useFull ? ORGANIZATION_ENDPOINT : buildConditionalQuery(reqContext, loadedRevision);
    const controller = new AbortController();

    const owned = {
      epoch,
      controller,
      full: useFull,
      reason,
      startedAtRevision: highestObservedRevision,
      promise: null,
    };
    inFlightRead = owned;

    const promise = (async () => {
      try {
        const response = await api(url, { scoped: false, signal: controller.signal });
        if (disposed || epoch !== contextEpoch || inFlightRead !== owned) {
          return { ok: false, cancelled: true, code: "STALE_CONTEXT" };
        }
        const data = extractEnvelopeData(response);
        const applied = applySnapshotPayload(data, epoch);
        if (applied.needsFull) {
          if (!pendingFollowUp) pendingFollowUp = { full: true, reason: "full_required", waiters: [] };
          else pendingFollowUp.full = true;
        }
        return applied;
      } catch (error) {
        if (disposed || epoch !== contextEpoch || inFlightRead !== owned || isAbortError(error)) {
          return { ok: false, cancelled: true, code: "ABORTED" };
        }
        const statusCode = error?.statusCode;
        const code = extractEnvelopeCode(error);
        if (statusCode === 503 && code === "STORE_READ_ONLY") {
          context = {
            ...context,
            status: "degraded",
            readOnly: true,
            errorCode: error?.data?.data?.degradedErrorCode || error?.data?.degradedErrorCode || "STORE_READ_ONLY",
          };
          readError = null;
          safeNotifyChange();
          return { ok: true, degraded: true, code: "STORE_READ_ONLY" };
        }
        if (statusCode === 409 && CONTEXT_CONFLICT_CODES.has(code)) {
          safeNotifyContextDrift({
            reason: "read_context_conflict",
            code,
            serverContext: normalizeContext(error?.data?.data || error?.data),
          });
          return { ok: false, code, conflict: true };
        }
        consecutiveReadFailures += 1;
        readError = {
          code: code || (isTimeoutError(error) ? "API_TIMEOUT" : "READ_FAILED"),
          message: error instanceof Error ? error.message : String(error),
          at: now(),
        };
        safeNotifyError(error);
        safeNotifyChange();
        scheduleReadRetry(epoch);
        return { ok: false, code: readError.code, error };
      } finally {
        if (inFlightRead === owned) {
          inFlightRead = null;
        }
        if (!disposed && epoch === contextEpoch && supported && context && !context.readOnly && context.status !== "degraded") {
          if (pendingFollowUp) {
            const next = pendingFollowUp;
            pendingFollowUp = null;
            const followPromise = startRead({ full: next.full, reason: next.reason });
            followPromise.then(
              result => { for (const resolve of next.waiters) resolve(result); },
              err => { for (const resolve of next.waiters) resolve({ ok: false, error: err }); },
            );
          } else if (loadedRevision !== null && highestObservedRevision > loadedRevision) {
            // An SSE event or higher revision overtook the in-flight response.
            if (staleCatchupCount < MAX_IMMEDIATE_CATCHUP_CHAINS) {
              staleCatchupCount += 1;
              void startRead({ full: false, reason: "revision_catchup" });
            } else {
              consecutiveReadFailures += 1;
              scheduleReadRetry(epoch);
            }
          }
        } else if (pendingFollowUp) {
          const next = pendingFollowUp;
          pendingFollowUp = null;
          for (const resolve of next.waiters) resolve({ ok: false, cancelled: true, code: "STALE_CONTEXT" });
        }
      }
    })();

    owned.promise = promise;
    return promise;
  }

  function refresh({ full = false, reason = "manual" } = {}) {
    if (disposed) return Promise.resolve({ ok: false, code: "DISPOSED" });
    if (!supported || !context) return Promise.resolve({ ok: false, code: "UNSUPPORTED" });
    if (reason === "manual" || reason === "reconnect" || reason === "foreground") {
      staleCatchupCount = 0;
    }
    if (inFlightRead) {
      const mustFollowUp = reason === "uncertain_ack" || (full && !inFlightRead.full);
      if (mustFollowUp) {
        if (!pendingFollowUp) pendingFollowUp = { full, reason, waiters: [] };
        else {
          pendingFollowUp.full = pendingFollowUp.full || full;
          pendingFollowUp.reason = reason;
        }
        return new Promise(resolve => pendingFollowUp.waiters.push(resolve));
      }
      return inFlightRead.promise;
    }
    return startRead({ full, reason });
  }

  function createConflictEntry({
    op,
    code,
    message,
    currentState = null,
    promotedTo = null,
    currentRevision = null,
    retryable,
    epoch,
  }) {
    dismissConflictByTargetKey(op.targetKey);
    const id = `conflict-${nextConflictSeq++}`;
    let normalizedPromoted = null;
    if (promotedTo) {
      try {
        normalizedPromoted = normalizeSavedTarget(promotedTo);
      } catch {
        normalizedPromoted = null;
      }
    }
    const retryTarget = code === "IDENTITY_PROMOTED" && normalizedPromoted
      ? normalizedPromoted
      : op.target;
    const canRetry = Boolean(retryable)
      && !NON_RETRYABLE_ITEM_CODES.has(code)
      && (code === "IDENTITY_PROMOTED" ? Boolean(normalizedPromoted) : !supersededTargetKeys.has(exactIdentityKey(op.target)));

    let used = false;
    const retry = canRetry
      ? () => {
          if (used) return Promise.resolve({ ok: false, code: "CONFLICT_ALREADY_RETRIED", retryable: false });
          if (disposed || epoch !== contextEpoch || !supported || !context) {
            return Promise.resolve({ ok: false, code: "STALE_CONTEXT", retryable: false });
          }
          if (context.readOnly || context.status === "degraded") {
            return Promise.resolve({ ok: false, code: "STORE_READ_ONLY", retryable: false });
          }
          if (supersededTargetKeys.has(exactIdentityKey(retryTarget))) {
            return Promise.resolve({ ok: false, code: "STALE_IDENTITY", retryable: false });
          }
          if (retryTarget.kind === "transient" && retryTarget.boot !== context.boot) {
            return Promise.resolve({ ok: false, code: "STALE_IDENTITY", retryable: false });
          }
          used = true;
          dismissConflict(id);
          return enqueueSingleAction(op.action, retryTarget);
        }
      : null;

    const conflict = {
      id,
      code,
      message: message || "Sidebar organization changed; review current state before retrying.",
      action: op.action,
      target: op.wireTarget,
      targetKey: op.targetKey,
      currentState: clonePublicRecord(currentState),
      promotedTo: normalizedPromoted ? stripWireTarget(normalizedPromoted) : null,
      expectedRevision: op.expectedRevision ?? 0,
      currentRevision: Number.isSafeInteger(currentRevision) ? currentRevision : (currentState?.revision ?? null),
      retryable: Boolean(retry),
      retry,
      dismiss: () => dismissConflict(id),
    };
    conflicts.set(id, conflict);
    conflictIdByTargetKey.set(op.targetKey, id);
    return conflict;
  }

  function dismissConflict(id) {
    const conflict = conflicts.get(id);
    if (!conflict) return false;
    conflicts.delete(id);
    if (conflictIdByTargetKey.get(conflict.targetKey) === id) {
      conflictIdByTargetKey.delete(conflict.targetKey);
    }
    safeNotifyChange();
    return true;
  }

  function removeHeadOp(op) {
    const queue = threadQueues.get(op.targetKey);
    if (!queue) return;
    const index = queue.indexOf(op);
    if (index >= 0) queue.splice(index, 1);
    if (queue.length === 0) threadQueues.delete(op.targetKey);
  }

  function handlePerTargetFailure(op, itemResult, epoch) {
    const code = itemResult?.code || "REVISION_CONFLICT";
    const message = itemResult?.message || "Sidebar organization conflict";
    removeHeadOp(op);
    cancelThreadDependents(op.targetKey, code);

    let appliedCurrentState = null;
    if (code === "IDENTITY_PROMOTED") {
      records.delete(op.targetKey);
      supersededTargetKeys.add(exactIdentityKey(op.target));
      const promotedRecord = normalizeServerRecord(itemResult?.currentState);
      if (promotedRecord) {
        records.set(promotedRecord.key, promotedRecord);
        recordPinOrderHighWater(promotedRecord);
        appliedCurrentState = promotedRecord;
      }
    } else if (code === "STALE_IDENTITY") {
      records.delete(op.targetKey);
      supersededTargetKeys.add(exactIdentityKey(op.target));
      void refresh({ full: true, reason: "stale_identity" });
    } else {
      const currentRecord = normalizeServerRecord(itemResult?.currentState);
      if (currentRecord) {
        records.set(currentRecord.key, currentRecord);
        recordPinOrderHighWater(currentRecord);
        appliedCurrentState = currentRecord;
      } else if (itemResult?.currentState === null && code === "REVISION_CONFLICT") {
        records.delete(op.targetKey);
      }
    }

    const retryable = !NON_RETRYABLE_ITEM_CODES.has(code);
    const conflict = createConflictEntry({
      op,
      code,
      message,
      currentState: appliedCurrentState,
      promotedTo: itemResult?.promotedTo || null,
      currentRevision: itemResult?.currentRevision ?? appliedCurrentState?.revision ?? null,
      retryable,
      epoch,
    });
    safeNotifyConflict(conflict);
    op.resolve({
      ok: false,
      action: op.action,
      target: op.wireTarget,
      code,
      conflict,
      currentState: conflict.currentState,
      promotedTo: conflict.promotedTo,
      retryable: conflict.retryable,
      retry: conflict.retry,
    });
  }

  function drainThreadQueue(targetKey) {
    if (disposed || !supported || !context || context.readOnly || context.status === "degraded") return;
    const queue = threadQueues.get(targetKey);
    if (!queue || queue.length === 0) return;
    const head = queue[0];
    if (head.inFlight) return;
    void dispatchBatchOps([head]);
  }

  async function dispatchBatchOps(ops) {
    const epoch = contextEpoch;
    if (disposed || !supported || !context || ops.length === 0) return;
    const reqContext = { ...context };
    const activeOps = [];

    for (const op of ops) {
      if (op.epoch !== epoch) continue;
      if (threadQueues.get(op.targetKey)?.[0] !== op) continue;
      if (supersededTargetKeys.has(exactIdentityKey(op.target))) {
        removeHeadOp(op);
        cancelThreadDependents(op.targetKey, "STALE_IDENTITY");
        op.resolve({
          ok: false,
          action: op.action,
          target: op.wireTarget,
          code: "STALE_IDENTITY",
          retryable: false,
          retry: null,
        });
        continue;
      }
      const existing = records.get(op.targetKey) || null;
      if (existing && op.target.kind === "transient" && !transientTargetsMatch(existing, op.target)) {
        supersededTargetKeys.add(exactIdentityKey(op.target));
        removeHeadOp(op);
        cancelThreadDependents(op.targetKey, "STALE_IDENTITY");
        op.resolve({
          ok: false,
          action: op.action,
          target: op.wireTarget,
          code: "STALE_IDENTITY",
          retryable: false,
          retry: null,
        });
        continue;
      }
      op.inFlight = true;
      op.baselineRecord = existing ? { ...existing, ...(existing.mark ? { mark: { ...existing.mark } } : {}) } : null;
      op.expectedRevision = existing ? existing.revision : 0;
      activeOps.push(op);
    }

    if (activeOps.length === 0) {
      safeNotifyChange();
      return;
    }

    const body = {
      boot: reqContext.boot,
      catalogId: reqContext.catalogId,
      workspaceId: reqContext.workspaceId,
      activationGeneration: reqContext.activationGeneration,
      actions: activeOps.map(op => ({
        action: op.action,
        target: op.wireTarget,
        expectedRevision: op.expectedRevision,
      })),
    };
    assertNoDraftFields(body, "organization action batch");

    let responseData = null;
    let resultsArray = null;
    try {
      const response = await api(ORGANIZATION_ENDPOINT, {
        method: "PUT",
        body,
        scoped: false,
      });
      if (disposed || epoch !== contextEpoch) return;
      responseData = extractEnvelopeData(response);
      resultsArray = Array.isArray(responseData?.results) ? responseData.results : null;
    } catch (error) {
      if (disposed || epoch !== contextEpoch || isAbortError(error)) return;
      const statusCode = error?.statusCode;
      const code = extractEnvelopeCode(error);
      const errorResults = statusCode === 409 ? extractErrorResults(error) : null;

      if (errorResults) {
        responseData = extractEnvelopeData(error?.data);
        resultsArray = errorResults;
      } else if (statusCode === 409 && CONTEXT_CONFLICT_CODES.has(code)) {
        cancelAllPendingWork(code);
        safeNotifyContextDrift({
          reason: "mutation_context_conflict",
          code,
          serverContext: normalizeContext(error?.data?.data || error?.data),
        });
        safeNotifyChange();
        return;
      } else if (statusCode === 503 && code === "STORE_READ_ONLY") {
        context = {
          ...context,
          status: "degraded",
          readOnly: true,
          errorCode: error?.data?.data?.degradedErrorCode || error?.data?.degradedErrorCode || "STORE_READ_ONLY",
        };
        cancelAllPendingWork("STORE_READ_ONLY");
        safeNotifyChange();
        return;
      } else if (isUncertainWriteFailure(error)) {
        await reconcileUncertainBatch(activeOps, epoch, error);
        return;
      } else {
        const failCode = code || "WRITE_FAILED";
        for (const op of activeOps) {
          removeHeadOp(op);
          cancelThreadDependents(op.targetKey, failCode);
          op.resolve({
            ok: false,
            action: op.action,
            target: op.wireTarget,
            code: failCode,
            message: error instanceof Error ? error.message : String(error),
            retryable: false,
            retry: null,
          });
        }
        safeNotifyError(error);
        safeNotifyChange();
        return;
      }
    }

    if (!resultsArray) {
      await reconcileUncertainBatch(activeOps, epoch, new Error("Malformed organization response"));
      return;
    }

    const committed = responseData?.committed === true;
    const responseRev = responseData?.revision;
    if (committed && Number.isSafeInteger(responseRev)) {
      if (loadedRevision !== null && responseRev === loadedRevision + 1) {
        loadedRevision = responseRev;
      }
      highestObservedRevision = Math.max(highestObservedRevision, responseRev);
    }

    const byIndex = new Map();
    for (let i = 0; i < resultsArray.length; i += 1) {
      const item = resultsArray[i];
      const idx = Number.isSafeInteger(item?.index) ? item.index : i;
      byIndex.set(idx, item);
    }

    const threadsToDrain = [];
    for (let i = 0; i < activeOps.length; i += 1) {
      const op = activeOps[i];
      const itemResult = byIndex.get(i);
      if (itemResult?.ok === true) {
        const nextRecord = normalizeServerRecord(itemResult.record);
        if (nextRecord) {
          records.set(nextRecord.key, nextRecord);
          recordPinOrderHighWater(nextRecord);
        }
        removeHeadOp(op);
        op.resolve({
          ok: true,
          action: op.action,
          target: op.wireTarget,
          record: clonePublicRecord(nextRecord),
        });
        threadsToDrain.push(op.targetKey);
      } else {
        handlePerTargetFailure(op, itemResult || { code: "REVISION_CONFLICT" }, epoch);
      }
    }

    safeNotifyChange();
    for (const targetKey of threadsToDrain) {
      drainThreadQueue(targetKey);
    }
    if (committed && loadedRevision !== null && highestObservedRevision > loadedRevision) {
      void refresh({ full: false, reason: "revision_gap" });
    }
  }

  async function reconcileUncertainBatch(activeOps, epoch, originalError) {
    // Never blindly replay: read authoritative server state first.
    const readOutcome = await refresh({ full: true, reason: "uncertain_ack" });
    if (disposed || epoch !== contextEpoch) return;

    const threadsToDrain = [];
    if (!readOutcome?.ok) {
      for (const op of activeOps) {
        removeHeadOp(op);
        cancelThreadDependents(op.targetKey, "UNCERTAIN_OUTCOME");
        const conflict = createConflictEntry({
          op,
          code: "UNCERTAIN_OUTCOME",
          message: originalError instanceof Error ? originalError.message : "Could not confirm sidebar change.",
          currentState: records.get(op.targetKey) || null,
          retryable: true,
          epoch,
        });
        safeNotifyConflict(conflict);
        op.resolve({
          ok: false,
          action: op.action,
          target: op.wireTarget,
          code: "UNCERTAIN_OUTCOME",
          conflict,
          currentState: conflict.currentState,
          retryable: conflict.retryable,
          retry: conflict.retry,
        });
      }
      safeNotifyChange();
      return;
    }

    for (const op of activeOps) {
      const serverRecord = records.get(op.targetKey) || null;
      const baselineRev = op.baselineRecord ? op.baselineRecord.revision : 0;
      const serverRev = serverRecord ? serverRecord.revision : 0;
      const converged = hasActionConverged(op.action, op.baselineRecord, serverRecord);

      if (converged) {
        removeHeadOp(op);
        op.resolve({
          ok: true,
          converged: true,
          action: op.action,
          target: op.wireTarget,
          record: clonePublicRecord(serverRecord),
        });
        threadsToDrain.push(op.targetKey);
        continue;
      }

      const queue = threadQueues.get(op.targetKey);
      const nextOp = queue && queue[0] === op ? queue[1] : null;
      if (serverRev === baselineRev && nextOp && doesActionSupersede(nextOp.action, op.action)) {
        // Server did not commit the lost-ack op, and a queued op already supersedes it
        // (e.g. lost-ack Pin followed by queued Unpin). Advance straight to final intent.
        removeHeadOp(op);
        op.resolve({
          ok: true,
          converged: false,
          superseded: true,
          action: op.action,
          target: op.wireTarget,
          record: clonePublicRecord(serverRecord),
        });
        threadsToDrain.push(op.targetKey);
        continue;
      }

      const code = serverRev > baselineRev ? "REVISION_CONFLICT" : "UNCERTAIN_OUTCOME";
      removeHeadOp(op);
      cancelThreadDependents(op.targetKey, code);
      const conflict = createConflictEntry({
        op,
        code,
        message: code === "REVISION_CONFLICT"
          ? "Conversation organization changed while confirming your edit."
          : "Could not confirm whether the sidebar change saved. Review current state and retry if needed.",
        currentState: serverRecord,
        retryable: !supersededTargetKeys.has(exactIdentityKey(op.target)),
        epoch,
      });
      safeNotifyConflict(conflict);
      op.resolve({
        ok: false,
        action: op.action,
        target: op.wireTarget,
        code,
        conflict,
        currentState: conflict.currentState,
        retryable: conflict.retryable,
        retry: conflict.retry,
      });
    }

    safeNotifyChange();
    for (const targetKey of threadsToDrain) {
      drainThreadQueue(targetKey);
    }
  }

  function validateMutationPreconditions(action, rawTarget) {
    if (disposed) return { ok: false, code: "DISPOSED" };
    if (!supported || !context) return { ok: false, code: "UNSUPPORTED" };
    if (context.readOnly || context.status === "degraded") {
      return { ok: false, code: "STORE_READ_ONLY", errorCode: context.errorCode };
    }
    if (!VALID_ORGANIZATION_ACTIONS.includes(action)) {
      return { ok: false, code: "UNKNOWN_ACTION" };
    }
    let target = null;
    try {
      assertNoDraftFields(rawTarget, "organization action target");
      target = normalizeOrganizationTarget(rawTarget);
    } catch (error) {
      return { ok: false, code: error?.code || "DRAFT_DATA_FORBIDDEN", field: error?.field };
    }
    if (!target) return { ok: false, code: "INVALID_TARGET" };
    if (target.kind === "transient" && target.boot !== context.boot) {
      return { ok: false, code: "STALE_IDENTITY" };
    }
    if (supersededTargetKeys.has(exactIdentityKey(target))) {
      return { ok: false, code: "STALE_IDENTITY" };
    }
    return { ok: true, target, wireTarget: stripWireTarget(target) };
  }

  function enqueueSingleAction(action, rawTarget) {
    const check = validateMutationPreconditions(action, rawTarget);
    if (!check.ok) return Promise.resolve({ ...check, retryable: false, retry: null });

    dismissConflictByTargetKey(check.target.key);
    let resolveOp;
    const promise = new Promise(resolve => { resolveOp = resolve; });
    const op = {
      id: `op-${nextOpSeq++}`,
      action,
      target: check.target,
      wireTarget: check.wireTarget,
      targetKey: check.target.key,
      epoch: contextEpoch,
      optimisticPinOrder: action === "pin" ? allocateOptimisticPinOrder() : null,
      inFlight: false,
      expectedRevision: null,
      baselineRecord: null,
      resolve: resolveOp,
    };

    let queue = threadQueues.get(op.targetKey);
    if (!queue) threadQueues.set(op.targetKey, queue = []);
    queue.push(op);
    safeNotifyChange();

    if (queue.length === 1) {
      void dispatchBatchOps([op]);
    }
    return promise;
  }

  async function applyBatch(actions = []) {
    if (disposed) return { ok: false, code: "DISPOSED", committed: false, partial: false, results: [] };
    if (!supported || !context) return { ok: false, code: "UNSUPPORTED", committed: false, partial: false, results: [] };
    if (context.readOnly || context.status === "degraded") {
      return { ok: false, code: "STORE_READ_ONLY", errorCode: context.errorCode, committed: false, partial: false, results: [] };
    }
    if (!Array.isArray(actions) || actions.length === 0) {
      return { ok: false, code: "INVALID_BATCH", committed: false, partial: false, results: [] };
    }

    const prepared = [];
    const seenKeys = new Set();
    for (let index = 0; index < actions.length; index += 1) {
      const item = actions[index];
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        return { ok: false, code: "INVALID_ACTION", index, committed: false, partial: false, results: [] };
      }
      const check = validateMutationPreconditions(item.action, item.target);
      if (!check.ok) {
        return { ok: false, code: check.code, index, field: check.field, committed: false, partial: false, results: [] };
      }
      if (seenKeys.has(check.target.key)) {
        return { ok: false, code: "DUPLICATE_TARGET", index, committed: false, partial: false, results: [] };
      }
      seenKeys.add(check.target.key);
      prepared.push({ index, action: item.action, target: check.target, wireTarget: check.wireTarget });
    }

    const epoch = contextEpoch;
    const readyOps = [];
    const promises = [];

    for (const item of prepared) {
      dismissConflictByTargetKey(item.target.key);
      let resolveOp;
      const promise = new Promise(resolve => { resolveOp = resolve; });
      const op = {
        id: `op-${nextOpSeq++}`,
        action: item.action,
        target: item.target,
        wireTarget: item.wireTarget,
        targetKey: item.target.key,
        epoch,
        optimisticPinOrder: item.action === "pin" ? allocateOptimisticPinOrder() : null,
        inFlight: false,
        expectedRevision: null,
        baselineRecord: null,
        resolve: resolveOp,
      };
      let queue = threadQueues.get(op.targetKey);
      if (!queue) threadQueues.set(op.targetKey, queue = []);
      queue.push(op);
      if (queue.length === 1) readyOps.push(op);
      promises.push(promise.then(result => ({ index: item.index, ...result })));
    }

    safeNotifyChange();

    if (readyOps.length > 0) {
      const chunks = chunkActionOps(readyOps, context, { maxItems: maxBatchItems, maxBytes: maxBatchBytes });
      void (async () => {
        for (const chunk of chunks) {
          if (disposed || epoch !== contextEpoch || context?.readOnly || context?.status === "degraded") break;
          await dispatchBatchOps(chunk);
        }
      })();
    }

    const results = await Promise.all(promises);
    const succeeded = results.filter(item => item.ok).length;
    return {
      ok: succeeded > 0,
      committed: succeeded > 0,
      partial: succeeded > 0 && succeeded < results.length,
      results,
    };
  }

  function loadProgressState() {
    if (!storage) {
      if (!memoryProgressState) memoryProgressState = { catalogs: {}, blockedReason: null };
      return memoryProgressState;
    }
    const disk = readImportProgress(storage);
    if (disk.blockedReason === "future-storage" || disk.blockedReason === "invalid-storage") {
      return disk;
    }
    if (disk.blockedReason === "unavailable") {
      if (!memoryProgressState) memoryProgressState = { catalogs: {}, blockedReason: "unavailable" };
      return memoryProgressState;
    }
    if (!memoryProgressState || memoryProgressState.blockedReason) {
      memoryProgressState = disk;
    } else {
      for (const [catalogId, bucket] of Object.entries(disk.catalogs)) {
        if (!memoryProgressState.catalogs[catalogId]) {
          memoryProgressState.catalogs[catalogId] = {
            initialWorkspaceId: bucket.initialWorkspaceId,
            completed: { ...bucket.completed },
          };
        } else {
          Object.assign(memoryProgressState.catalogs[catalogId].completed, bucket.completed);
        }
      }
    }
    return memoryProgressState;
  }

  function ensureCatalogBucket(progressState, catalogId, initialWorkspaceId) {
    if (!progressState.catalogs[catalogId]) {
      progressState.catalogs[catalogId] = {
        initialWorkspaceId,
        completed: {},
      };
    }
    return progressState.catalogs[catalogId];
  }

  async function maybeRunLegacyImport(options = {}) {
    if (disposed || !supported || !context) {
      return { ran: false, reason: "unsupported", imported: 0, alreadyDecided: 0, deferred: 0, skipped: 0, batches: 0 };
    }
    if (context.readOnly || context.status === "degraded") {
      return { ran: false, reason: "degraded", imported: 0, alreadyDecided: 0, deferred: 0, skipped: 0, batches: 0 };
    }
    if (!hasFullSnapshot) {
      return { ran: false, reason: "awaiting-snapshot", imported: 0, alreadyDecided: 0, deferred: 0, skipped: 0, batches: 0 };
    }
    if (context.workspaceId !== context.initialWorkspaceId) {
      return { ran: false, reason: "non-initial-workspace", imported: 0, alreadyDecided: 0, deferred: 0, skipped: 0, batches: 0 };
    }
    if (activeImport) {
      pendingImportArgs = options;
      return activeImport.promise;
    }

    const epoch = contextEpoch;
    const reqContext = { ...context };
    const controller = new AbortController();

    const runPromise = (async () => {
      const sources = readLegacyImportSources(storage);
      if (!sources.readable) {
        return {
          ran: false,
          reason: sources.reason || "unreadable-legacy-storage",
          imported: 0,
          alreadyDecided: 0,
          deferred: 0,
          skipped: 0,
          batches: 0,
        };
      }

      const progressState = loadProgressState();
      if (progressState.blockedReason === "future-storage" || progressState.blockedReason === "invalid-storage") {
        return {
          ran: false,
          reason: progressState.blockedReason,
          imported: 0,
          alreadyDecided: 0,
          deferred: 0,
          skipped: 0,
          batches: 0,
        };
      }

      const catalogSignature = buildCatalogSignature(options.savedSessions, options.tabs);
      if (lastDeferredCatalogSignature !== null && lastDeferredCatalogSignature !== catalogSignature) {
        deferredTargetKeys.clear();
        lastDeferredCatalogSignature = null;
      }

      const bucket = ensureCatalogBucket(progressState, reqContext.catalogId, reqContext.initialWorkspaceId);
      const plan = planLegacyOrganizationMigration({
        orgRecord: sources.org,
        shelfRecord: sources.shelf,
        savedSessions: options.savedSessions,
        tabs: options.tabs,
        context: reqContext,
        existingRecords: records,
        completedMap: bucket.completed,
        getTabPath: options.getTabPath,
        getTabSessionId: options.getTabSessionId,
        getTabActivityAt: options.getTabActivityAt,
        maxBatchItems,
        maxBatchBytes,
      });

      let progressDirty = false;
      for (const decided of plan.alreadyDecidedOnSnapshot) {
        bucket.completed[decided.targetKey] = decided.fingerprint;
        progressDirty = true;
      }
      if (progressDirty) {
        writeImportProgress(storage, progressState);
      }

      // Skip items already deferred by the server for this unchanged catalog snapshot to avoid retry loops.
      const filteredBatches = [];
      let skippedDeferredInThisPass = 0;
      for (const batch of plan.batches) {
        const runnable = batch.filter(item => !deferredTargetKeys.has(item.targetKey));
        skippedDeferredInThisPass += batch.length - runnable.length;
        if (runnable.length > 0) filteredBatches.push(runnable);
      }

      if (filteredBatches.length === 0) {
        return {
          ran: progressDirty,
          reason: null,
          imported: 0,
          alreadyDecided: plan.alreadyDecidedOnSnapshot.length,
          deferred: plan.deferred.length + skippedDeferredInThisPass,
          skipped: plan.skipped,
          draftCount: plan.draftCount,
          batches: 0,
        };
      }

      let imported = 0;
      let alreadyDecided = plan.alreadyDecidedOnSnapshot.length;
      let serverDeferred = 0;
      let sentBatches = 0;
      let stopError = null;

      for (const batch of filteredBatches) {
        if (disposed || epoch !== contextEpoch || controller.signal.aborted) break;
        const body = {
          boot: reqContext.boot,
          catalogId: reqContext.catalogId,
          workspaceId: reqContext.workspaceId,
          activationGeneration: reqContext.activationGeneration,
          items: batch.map(item => item.wireItem),
        };
        assertNoDraftFields(body, "migration batch");

        let data;
        try {
          const response = await api(ORGANIZATION_ENDPOINT, {
            method: "PUT",
            body,
            scoped: false,
            signal: controller.signal,
          });
          if (disposed || epoch !== contextEpoch) break;
          data = extractEnvelopeData(response);
        } catch (error) {
          if (disposed || epoch !== contextEpoch || isAbortError(error)) break;
          const code = extractEnvelopeCode(error);
          if (error?.statusCode === 503 && code === "STORE_READ_ONLY") {
            context = {
              ...context,
              status: "degraded",
              readOnly: true,
              errorCode: error?.data?.data?.degradedErrorCode || error?.data?.degradedErrorCode || "STORE_READ_ONLY",
            };
            safeNotifyChange();
          } else if (error?.statusCode === 409 && CONTEXT_CONFLICT_CODES.has(code)) {
            safeNotifyContextDrift({
              reason: "migration_context_conflict",
              code,
              serverContext: normalizeContext(error?.data?.data || error?.data),
            });
          } else {
            safeNotifyError(error);
          }
          stopError = { code: code || "MIGRATION_FAILED", error };
          break;
        }

        sentBatches += 1;
        const results = Array.isArray(data?.results) ? data.results : [];
        let batchAcknowledgedAny = false;
        let hitStorageLimit = false;
        let updatedAnyRecord = false;

        for (let i = 0; i < batch.length; i += 1) {
          const planned = batch[i];
          const itemResult = results.find(r => r?.index === i) || results[i];
          if (itemResult?.acknowledged === true) {
            bucket.completed[planned.targetKey] = planned.fingerprint;
            batchAcknowledgedAny = true;
            if (itemResult.status === "applied") imported += 1;
            else alreadyDecided += 1;
            const updatedRecord = normalizeServerRecord(itemResult.record);
            if (updatedRecord) {
              records.set(updatedRecord.key, updatedRecord);
              recordPinOrderHighWater(updatedRecord);
              updatedAnyRecord = true;
            }
          } else {
            serverDeferred += 1;
            if (itemResult?.code === "STORAGE_LIMIT_EXCEEDED" || itemResult?.status === "limit") {
              hitStorageLimit = true;
            } else {
              deferredTargetKeys.add(planned.targetKey);
              lastDeferredCatalogSignature = catalogSignature;
            }
          }
        }

        if (batchAcknowledgedAny) {
          writeImportProgress(storage, progressState);
        }

        if (data?.committed === true && Number.isSafeInteger(data.revision)) {
          if (loadedRevision !== null && data.revision === loadedRevision + 1) {
            loadedRevision = data.revision;
          }
          highestObservedRevision = Math.max(highestObservedRevision, data.revision);
        }
        if (updatedAnyRecord || data?.committed === true) {
          safeNotifyChange();
        }
        if (hitStorageLimit) {
          stopError = { code: "STORAGE_LIMIT_EXCEEDED" };
          break;
        }
      }

      if (loadedRevision !== null && highestObservedRevision > loadedRevision && !disposed && epoch === contextEpoch) {
        void refresh({ full: false, reason: "migration_catchup" });
      }

      return {
        ran: true,
        reason: stopError?.code || null,
        imported,
        alreadyDecided,
        deferred: plan.deferred.length + skippedDeferredInThisPass + serverDeferred,
        skipped: plan.skipped,
        draftCount: plan.draftCount,
        batches: sentBatches,
        ...(stopError ? { error: stopError } : {}),
      };
    })();

    const owned = { controller, promise: runPromise };
    activeImport = owned;
    try {
      return await runPromise;
    } finally {
      if (activeImport === owned) activeImport = null;
      if (pendingImportArgs && !disposed && epoch === contextEpoch && !context?.readOnly && context?.status !== "degraded") {
        const nextArgs = pendingImportArgs;
        pendingImportArgs = null;
        void maybeRunLegacyImport(nextArgs);
      } else {
        pendingImportArgs = null;
      }
    }
  }

  return {
    get supported() { return supported; },
    get readOnly() { return Boolean(context?.readOnly || context?.status === "degraded"); },
    get context() { return context ? { ...context } : null; },
    get loadedRevision() { return loadedRevision; },
    get highestObservedRevision() { return highestObservedRevision; },
    get hasFullSnapshot() { return hasFullSnapshot; },

    getStatus() {
      let pendingCount = 0;
      for (const queue of threadQueues.values()) pendingCount += queue.length;
      return {
        supported,
        mode: supported ? "shared" : "local",
        status: !supported ? "unsupported" : (context?.status || "idle"),
        readOnly: Boolean(context?.readOnly || context?.status === "degraded"),
        errorCode: context?.errorCode || null,
        context: context ? { ...context } : null,
        loadedRevision,
        highestObservedRevision,
        hasFullSnapshot,
        pendingCount,
        conflictCount: conflicts.size,
        readError: readError ? { ...readError } : null,
      };
    },

    applyOrganizationContext(rawContext, { fetch = true } = {}) {
      if (disposed) return { supported: false, changed: false };
      if (!rawContext) {
        const wasSupported = supported;
        contextEpoch += 1;
        cancelAllPendingWork("UNSUPPORTED");
        records.clear();
        excludedSavedKeys.clear();
        supersededTargetKeys.clear();
        deferredTargetKeys.clear();
        lastDeferredCatalogSignature = null;
        supported = false;
        context = null;
        hasFullSnapshot = false;
        loadedRevision = null;
        highestObservedRevision = 0;
        consecutiveReadFailures = 0;
        staleCatchupCount = 0;
        readError = null;
        if (wasSupported) safeNotifyChange();
        return { supported: false, changed: wasSupported };
      }

      const next = normalizeContext(rawContext);
      if (!next) return { supported, changed: false, invalid: true };

      if (!sameContextScope(context, next)) {
        contextEpoch += 1;
        cancelAllPendingWork("STALE_CONTEXT");
        records.clear();
        excludedSavedKeys.clear();
        supersededTargetKeys.clear();
        deferredTargetKeys.clear();
        lastDeferredCatalogSignature = null;
        supported = true;
        context = next;
        hasFullSnapshot = false;
        loadedRevision = null;
        highestObservedRevision = next.revision;
        consecutiveReadFailures = 0;
        staleCatchupCount = 0;
        readError = null;
        maxKnownPinOrder = 0;
        nextOptimisticPinOrder = 1;
        safeNotifyChange();
        if (fetch && !next.readOnly && next.status !== "degraded") {
          void refresh({ full: true, reason: "context_change" });
        }
        return { supported: true, changed: true };
      }

      const prevDegraded = context.readOnly || context.status === "degraded";
      const nextDegraded = next.readOnly || next.status === "degraded";
      context = {
        ...context,
        status: next.status,
        readOnly: next.readOnly,
        errorCode: next.errorCode,
        revision: Math.max(context.revision, next.revision),
        sourceNamedWorkspaceId: next.sourceNamedWorkspaceId,
        sourceNamedRevisionId: next.sourceNamedRevisionId,
      };
      if (next.revision > highestObservedRevision) {
        highestObservedRevision = next.revision;
      }
      if (nextDegraded) {
        clearReadRetryTimer();
        if (activeImport) {
          activeImport.controller.abort();
          activeImport = null;
        }
        if (!prevDegraded) safeNotifyChange();
        return { supported: true, changed: false, degraded: true };
      }
      if (prevDegraded) safeNotifyChange();
      if (fetch && (!hasFullSnapshot || (loadedRevision !== null && highestObservedRevision > loadedRevision))) {
        void refresh({ full: !hasFullSnapshot, reason: "context_update" });
      }
      return { supported: true, changed: false };
    },

    applyServerRecord(rawRecord, { target: rawTarget = null, context: rawContext = null, revision = null } = {}) {
      if (disposed) return false;
      if (rawContext) {
        const nextCtx = normalizeContext(rawContext);
        if (nextCtx && !sameContextScope(context, nextCtx)) {
          this.applyOrganizationContext(nextCtx, { fetch: false });
        }
      }
      if (!supported || !context) return false;
      if (rawRecord === null && rawTarget) {
        const normalizedTarget = normalizeOrganizationTarget(rawTarget);
        if (!normalizedTarget) return false;
        records.delete(normalizedTarget.key);
        dismissConflictByTargetKey(normalizedTarget.key);
        if (Number.isSafeInteger(revision) && revision > highestObservedRevision) {
          highestObservedRevision = revision;
        }
        safeNotifyChange();
        return true;
      }
      const normalized = normalizeServerRecord(rawRecord);
      if (!normalized) return false;
      records.set(normalized.key, normalized);
      recordPinOrderHighWater(normalized);
      dismissConflictByTargetKey(normalized.key);
      if (Number.isSafeInteger(revision)) {
        if (loadedRevision !== null && revision === loadedRevision + 1) loadedRevision = revision;
        highestObservedRevision = Math.max(highestObservedRevision, revision);
      }
      safeNotifyChange();
      return true;
    },

    handleServerEvent(event) {
      if (disposed || !supported || !context || !event || typeof event !== "object") {
        return { ignored: true, reason: "unsupported" };
      }
      if (context.readOnly || context.status === "degraded") {
        return { ignored: true, reason: "degraded" };
      }
      if (!isNonEmptyString(event.boot) || !isNonEmptyString(event.catalogId)
        || !isNonEmptyString(event.workspaceId)
        || !Number.isSafeInteger(event.activationGeneration)
        || !Number.isSafeInteger(event.revision) || event.revision < 0) {
        return { ignored: true, reason: "invalid-event" };
      }
      if (event.boot !== context.boot || event.catalogId !== context.catalogId) {
        return { ignored: true, reason: "context-mismatch" };
      }
      if (event.activationGeneration < context.activationGeneration) {
        return { ignored: true, reason: "stale-activation" };
      }
      if (event.activationGeneration > context.activationGeneration) {
        safeNotifyContextDrift({ reason: "activation_ahead", event: { ...event } });
        return { ignored: true, reason: "activation-ahead" };
      }
      if (event.workspaceId !== context.workspaceId) {
        return { ignored: true, reason: "workspace-mismatch" };
      }
      if (event.revision <= highestObservedRevision && loadedRevision !== null && event.revision <= loadedRevision) {
        return { ignored: true, reason: "already-applied" };
      }
      highestObservedRevision = Math.max(highestObservedRevision, event.revision);
      if (loadedRevision === null || event.revision > loadedRevision) {
        void refresh({ full: !hasFullSnapshot, reason: "event" });
      }
      return { ignored: false, revision: event.revision };
    },

    handleStreamOpen({ organization = null } = {}) {
      if (disposed) return Promise.resolve({ ok: false, code: "DISPOSED" });
      if (organization) {
        this.applyOrganizationContext(organization, { fetch: false });
      }
      if (!supported || !context || context.readOnly || context.status === "degraded") {
        return Promise.resolve({ ok: false, code: supported ? "STORE_READ_ONLY" : "UNSUPPORTED" });
      }
      return refresh({ full: !hasFullSnapshot, reason: "reconnect" });
    },

    handleForeground() {
      if (disposed || !supported || !context || context.readOnly || context.status === "degraded") {
        return Promise.resolve({ ok: false, code: supported ? "STORE_READ_ONLY" : "UNSUPPORTED" });
      }
      return refresh({ full: !hasFullSnapshot, reason: "foreground" });
    },

    handleVisibilityChange(visible) {
      if (disposed) return;
      if (!visible) {
        clearReadRetryTimer();
        return;
      }
      if (supported && context && !context.readOnly && context.status !== "degraded") {
        if (!hasFullSnapshot || (loadedRevision !== null && highestObservedRevision > loadedRevision) || readError) {
          void refresh({ full: !hasFullSnapshot, reason: "foreground" });
        }
      }
    },

    refresh,
    maybeRunLegacyImport,

    recordFor(rawTarget) {
      let target = null;
      try {
        target = normalizeOrganizationTarget(rawTarget);
      } catch {
        return null;
      }
      return clonePublicRecord(matchingServerRecord(target));
    },

    effectiveRecordFor(rawTarget) {
      let target = null;
      try {
        target = normalizeOrganizationTarget(rawTarget);
      } catch {
        return null;
      }
      return clonePublicRecord(effectiveInternalRecord(target));
    },

    isExcluded(rawTarget) {
      let target = null;
      try {
        target = normalizeSavedTarget(rawTarget);
      } catch {
        return false;
      }
      if (!target) return false;
      if (effectiveInternalRecord(target)) return false;
      return excludedSavedKeys.has(target.key);
    },

    /**
     * Pure read-only projection of drafts, live tabs and saved rows into
     * `pinned`, `top`, `working`, `settled`, `excluded` and `byKey`.
     * Never performs any shared or local storage writes.
     */
    project(rows = [], { boot = context?.boot || null, getDraftEntry = null } = {}) {
      const output = { pinned: [], top: [], working: [], settled: [], excluded: [], byKey: new Map() };
      const input = Array.isArray(rows) ? rows : [];

      for (const row of input) {
        if (!row || typeof row !== "object") continue;

        if (row.kind === "draft") {
          const draftEntry = typeof getDraftEntry === "function"
            ? getDraftEntry(row)
            : (row.draftEntry ?? (localOrganization && row.ref ? localOrganization.entry(row.ref) : null));
          const projected = {
            row,
            section: "top",
            pin: Number.isSafeInteger(draftEntry?.pin) && draftEntry.pin > 0 ? draftEntry.pin : 0,
            title: typeof draftEntry?.title === "string" ? draftEntry.title : "",
            target: null,
            record: null,
            pending: false,
            conflict: null,
          };
          if (projected.pin) output.pinned.push(projected);
          else output.top.push(projected);
          if (row.key) output.byKey.set(row.key, projected);
          continue;
        }

        const target = extractTargetFromRow(row);
        const effective = effectiveInternalRecord(target);
        const pending = Boolean(target && threadQueues.has(target.key));
        const conflictId = target ? conflictIdByTargetKey.get(target.key) : null;
        const conflict = conflictId ? (conflicts.get(conflictId) || null) : null;

        if (row.kind === "saved") {
          // Exclude inactive-workspace-only Unsettled rows before applying the Settled fallback.
          if (target && !effective && excludedSavedKeys.has(target.key)) {
            output.excluded.push(row);
            continue;
          }
          const section = effective?.place === "top" ? "top" : "settled";
          const pin = Number.isSafeInteger(effective?.pinOrder) && effective.pinOrder > 0 ? effective.pinOrder : 0;
          const projected = {
            row,
            section,
            pin,
            title: "",
            target: target ? stripWireTarget(target) : null,
            record: clonePublicRecord(effective),
            pending,
            conflict,
          };
          if (pin) output.pinned.push(projected);
          else output[section].push(projected);
          if (row.key) output.byKey.set(row.key, projected);
          continue;
        }

        // Live row classification (no writes during rendering).
        let section;
        if (row.state === "input") section = "top";
        else if (row.state === "working") section = "working";
        else if (effective?.place === "settled") {
          section = boot && isOrganizationMarkWoken(effective, row, boot) ? "top" : "settled";
        } else if (effective?.place === "top") {
          section = "top";
        } else {
          section = "top";
        }

        const pin = Number.isSafeInteger(effective?.pinOrder) && effective.pinOrder > 0 ? effective.pinOrder : 0;
        const projected = {
          row,
          section,
          pin,
          title: "",
          target: target ? stripWireTarget(target) : null,
          record: clonePublicRecord(effective),
          pending,
          conflict,
        };
        if (pin) output.pinned.push(projected);
        else output[section].push(projected);
        if (row.key) output.byKey.set(row.key, projected);
      }

      output.pinned.sort((left, right) => right.pin - left.pin);
      return output;
    },

    pin(target) {
      return enqueueSingleAction("pin", target);
    },

    unpin(target) {
      return enqueueSingleAction("unpin", target);
    },

    settle(target) {
      return enqueueSingleAction("settle", target);
    },

    unsettle(target) {
      return enqueueSingleAction("unsettle", target);
    },

    applyBatch,

    noteSupersededTarget(rawTarget) {
      let target = null;
      try {
        target = normalizeOrganizationTarget(rawTarget);
      } catch {
        return false;
      }
      if (!target) return false;
      supersededTargetKeys.add(exactIdentityKey(target));
      dismissConflictByTargetKey(target.key);
      const queue = threadQueues.get(target.key);
      if (queue) {
        // Leave an already in-flight op to settle cleanly, but drop queued follow-ups.
        const startIndex = queue[0]?.inFlight ? 1 : 0;
        const cancelled = queue.splice(startIndex);
        if (queue.length === 0) threadQueues.delete(target.key);
        for (const op of cancelled) {
          op.resolve({ ok: false, cancelled: true, code: "STALE_IDENTITY", retryable: false, retry: null });
        }
      }
      safeNotifyChange();
      return true;
    },

    noteDeletedTarget(rawTarget) {
      let target = null;
      try {
        target = normalizeOrganizationTarget(rawTarget);
      } catch {
        return false;
      }
      if (!target) return false;
      records.delete(target.key);
      excludedSavedKeys.delete(target.key);
      return this.noteSupersededTarget(target);
    },

    reconcileLiveTargets(liveTargets = [], { complete = true } = {}) {
      const activeByTabId = new Map();
      const activeExactTransientKeys = new Set();
      for (const rawTarget of Array.isArray(liveTargets) ? liveTargets : []) {
        let target = null;
        try {
          target = normalizeOrganizationTarget(rawTarget);
        } catch {
          target = null;
        }
        if (target?.kind === "transient") {
          activeByTabId.set(target.tabId, target);
          activeExactTransientKeys.add(exactIdentityKey(target));
        }
      }
      const isTransientSuperseded = (target) => {
        if (!target || target.kind !== "transient") return false;
        const exact = exactIdentityKey(target);
        if (complete && !activeExactTransientKeys.has(exact)) return true;
        const current = activeByTabId.get(target.tabId);
        return Boolean(current && !transientTargetsMatch(current, target));
      };
      let changed = false;
      for (const conflict of [...conflicts.values()]) {
        if (conflict.target?.kind !== "transient") continue;
        if (isTransientSuperseded(conflict.target)) {
          supersededTargetKeys.add(exactIdentityKey(conflict.target));
          // Keep IDENTITY_PROMOTED conflicts valid since their retry targets the promoted saved identity.
          if (conflict.code !== "IDENTITY_PROMOTED") {
            dismissConflict(conflict.id);
          }
          changed = true;
        }
      }
      for (const [key, queue] of [...threadQueues.entries()]) {
        const first = queue[0];
        if (first?.target?.kind !== "transient") continue;
        if (isTransientSuperseded(first.target)) {
          supersededTargetKeys.add(exactIdentityKey(first.target));
          const startIndex = first.inFlight ? 1 : 0;
          const cancelled = queue.splice(startIndex);
          if (queue.length === 0) threadQueues.delete(key);
          for (const op of cancelled) {
            op.resolve({ ok: false, cancelled: true, code: "STALE_IDENTITY", retryable: false, retry: null });
          }
          changed = true;
        }
      }
      if (changed) safeNotifyChange();
      return changed;
    },

    getConflicts() {
      return [...conflicts.values()];
    },

    dismissConflict,

    clearConflicts() {
      if (conflicts.size === 0) return;
      conflicts.clear();
      conflictIdByTargetKey.clear();
      safeNotifyChange();
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      contextEpoch += 1;
      cancelAllPendingWork("DISPOSED");
    },
  };
}
