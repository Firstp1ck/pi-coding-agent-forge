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

const MAX_SUPERSEDED_BOOTS = 64;

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function rememberBoundedSet(set, value, limit) {
  if (!value) return;
  if (set.has(value)) set.delete(value);
  set.add(value);
  while (set.size > limit) {
    set.delete(set.values().next().value);
  }
}

function hasResponseContextFields(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  return data.boot !== undefined
    || data.catalogId !== undefined
    || data.workspaceId !== undefined
    || data.activationGeneration !== undefined;
}

function responseMatchesContext(data, expectedContext) {
  if (!expectedContext) return false;
  if (!hasResponseContextFields(data)) return true;
  if (data.boot !== undefined && data.boot !== expectedContext.boot) return false;
  if (data.catalogId !== undefined && data.catalogId !== expectedContext.catalogId) return false;
  if (data.workspaceId !== undefined && data.workspaceId !== expectedContext.workspaceId) return false;
  if (data.activationGeneration !== undefined && data.activationGeneration !== expectedContext.activationGeneration) return false;
  return true;
}

function scopeCatalogKey(ctx) {
  if (!ctx) return "";
  return `${ctx.boot}\u0000${ctx.catalogId}`;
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
  let writeEpoch = 0;
  let hasFullSnapshot = false;
  let needsAuthoritativeRecovery = false;
  let loadedRevision = null;
  let highestObservedRevision = 0;
  let readError = null;

  const records = new Map();
  const recordWatermarks = new Map();
  const excludedSavedKeys = new Set();
  const threadQueues = new Map();
  const inFlightBatches = new Set();
  const conflicts = new Map();
  const conflictIdByTargetKey = new Map();
  const supersededTargetKeys = new Set();
  const supersededBoots = new Set();
  const highestActivationByCatalog = new Map();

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

  function settleOp(op, result) {
    if (!op || op.settled) return;
    op.settled = true;
    op.resolve(result);
  }

  function isContextDegraded(ctx = context) {
    return Boolean(ctx && (ctx.readOnly || ctx.status === "degraded"));
  }

  function isWriteBlocked() {
    return Boolean(isContextDegraded() || needsAuthoritativeRecovery);
  }

  function publicContextSnapshot() {
    if (!context) return null;
    return needsAuthoritativeRecovery ? { ...context, readOnly: true } : { ...context };
  }

  function effectiveTargetGlobalRevision(targetKey) {
    const wm = recordWatermarks.get(targetKey);
    const wmGlobal = wm && Number.isSafeInteger(wm.globalRevision) ? wm.globalRevision : -1;
    const snapGlobal = hasFullSnapshot && Number.isSafeInteger(loadedRevision) ? loadedRevision : -1;
    return Math.max(wmGlobal, snapGlobal);
  }

  /**
   * Single monotonic record-ingestion gate shared across snapshots, action acks,
   * conflict `currentState`, legacy migration acks, and single-record updates
   * (such as Undo). Prevents stale records or tombstones from overwriting newer
   * per-thread state and prevents deleted/superseded identities from resurrecting.
   */
  function applyMonotonicRecord({
    target: rawTarget = null,
    record = null,
    globalRevision = null,
    source = "record",
    minExpectedRevision = null,
  } = {}) {
    const target = record || rawTarget;
    if (!target || !target.key) return { accepted: false, changed: false, reason: "invalid" };
    const key = target.key;
    const incomingExact = exactIdentityKey(target);
    const hasGlobal = Number.isSafeInteger(globalRevision) && globalRevision >= 0;
    const existing = records.get(key) || null;
    const wm = recordWatermarks.get(key) || null;
    const snapGlobal = hasFullSnapshot && Number.isSafeInteger(loadedRevision) ? loadedRevision : -1;
    const wmGlobal = wm && Number.isSafeInteger(wm.globalRevision) ? wm.globalRevision : -1;
    const effectiveGlobal = Math.max(wmGlobal, snapGlobal);

    if (record !== null) {
      if (supersededTargetKeys.has(incomingExact)) {
        return { accepted: false, changed: false, reason: "superseded" };
      }
      if (record.kind === "transient" && context && record.boot !== context.boot) {
        return { accepted: false, changed: false, reason: "stale_boot_transient" };
      }

      let replacingSupersededTransient = false;
      if (existing && existing.kind === "transient" && record.kind === "transient" && !transientTargetsMatch(existing, record)) {
        if (record.generation < existing.generation) {
          return { accepted: false, changed: false, reason: "stale_generation" };
        }
        if (record.generation > existing.generation) {
          if (hasGlobal && wmGlobal >= 0 && globalRevision < wmGlobal) {
            return { accepted: false, changed: false, reason: "stale_global_revision" };
          }
          supersededTargetKeys.add(exactIdentityKey(existing));
          replacingSupersededTransient = true;
        } else {
          if (!hasGlobal || globalRevision <= effectiveGlobal) {
            return { accepted: false, changed: false, reason: "transient_mismatch" };
          }
          supersededTargetKeys.add(exactIdentityKey(existing));
          replacingSupersededTransient = true;
        }
      }

      const incomingRev = record.revision;
      if (hasGlobal) {
        if (globalRevision < effectiveGlobal) {
          return { accepted: false, changed: false, reason: "stale_global_revision" };
        }
        if (globalRevision > effectiveGlobal) {
          // A record revision can only drop across a delete-and-recreate (>= 2 global commits).
          // Guard against a global-revision-less newer record or impossible single-step regression.
          if (existing && !replacingSupersededTransient && incomingRev < existing.revision) {
            if (wmGlobal < 0 || globalRevision < wmGlobal + 2) {
              return { accepted: false, changed: false, reason: "stale_record_revision" };
            }
          }
        } else {
          // globalRevision === effectiveGlobal
          if (existing && !replacingSupersededTransient) {
            if (incomingRev < existing.revision) {
              return { accepted: false, changed: false, reason: "stale_record_revision" };
            }
            if (incomingRev === existing.revision) {
              if (source === "snapshot" && wmGlobal < globalRevision) {
                recordWatermarks.set(key, {
                  present: true,
                  recordRevision: existing.revision,
                  globalRevision,
                  exactIdentity: exactIdentityKey(existing),
                  absenceSource: null,
                });
              }
              return { accepted: false, changed: false, reason: "already_current" };
            }
          } else if (!existing) {
            // Only an authoritative full snapshot can reveal a newly-visible record at the same
            // global revision: either no per-key tombstone existed at this revision yet, or a
            // saved identity was temporarily omitted by visibility filtering in an earlier
            // snapshot (never explicitly deleted, superseded, or tombstoned by a mutation/Undo).
            const canRestoreFilteredSaved = source === "snapshot"
              && record.kind === "saved"
              && wm?.present === false
              && wm?.absenceSource === "snapshot"
              && incomingRev >= (wm.recordRevision ?? 0);
            const canRevealInSnapshot = source === "snapshot"
              && (wmGlobal < globalRevision || canRestoreFilteredSaved);
            if (!canRevealInSnapshot) {
              return { accepted: false, changed: false, reason: "stale_global_revision" };
            }
          }
        }
      } else {
        // No global revision supplied (e.g., partial conflict mock or revision-less single record).
        if (existing && !replacingSupersededTransient) {
          if (incomingRev <= existing.revision) {
            return { accepted: false, changed: false, reason: "stale_record_revision" };
          }
        } else if (!existing && wm && wm.present === false) {
          if (incomingRev <= wm.recordRevision) {
            return { accepted: false, changed: false, reason: "stale_after_tombstone" };
          }
        }
      }

      records.set(key, record);
      recordWatermarks.set(key, {
        present: true,
        recordRevision: incomingRev,
        globalRevision: hasGlobal ? Math.max(wmGlobal, globalRevision) : (wmGlobal >= 0 ? wmGlobal : null),
        exactIdentity: incomingExact,
        absenceSource: null,
      });
      recordPinOrderHighWater(record);
      return { accepted: true, changed: true, record };
    }

    // Tombstone / absence ingestion (record === null).
    if (existing && target.kind === "transient" && !transientTargetsMatch(existing, target)) {
      return { accepted: false, changed: false, reason: "transient_mismatch" };
    }

    if (hasGlobal) {
      if (globalRevision < effectiveGlobal) {
        return { accepted: false, changed: false, reason: "stale_global_revision" };
      }
      if (globalRevision === effectiveGlobal) {
        if (source === "snapshot") {
          // A full snapshot at the same global revision does not wipe a revision-less record
          // applied locally without a global revision, unless the snapshot advances past snapGlobal.
          if (existing && wmGlobal < 0 && globalRevision <= snapGlobal) {
            return { accepted: false, changed: false, reason: "preserve_revisionless_record" };
          }
        } else if (existing) {
          return { accepted: false, changed: false, reason: "stale_global_revision" };
        }
      }
    } else if (existing && Number.isSafeInteger(minExpectedRevision) && existing.revision > minExpectedRevision) {
      return { accepted: false, changed: false, reason: "stale_record_revision" };
    }

    const existed = records.delete(key);
    const prevRev = Math.max(existing?.revision ?? 0, wm?.recordRevision ?? 0);
    recordWatermarks.set(key, {
      present: false,
      recordRevision: prevRev,
      globalRevision: hasGlobal
        ? Math.max(wmGlobal, globalRevision)
        : (effectiveGlobal >= 0 ? effectiveGlobal : null),
      exactIdentity: null,
      absenceSource: source,
    });
    return { accepted: true, changed: existed, record: null };
  }

  function retireExactTarget(target, { deleted = false } = {}) {
    if (!target) return false;
    const exact = exactIdentityKey(target);
    supersededTargetKeys.add(exact);
    const existing = records.get(target.key) || null;
    let removed = false;
    if (existing && exactIdentityKey(existing) === exact) {
      records.delete(target.key);
      removed = true;
      const wm = recordWatermarks.get(target.key);
      const effectiveGlobal = effectiveTargetGlobalRevision(target.key);
      recordWatermarks.set(target.key, {
        present: false,
        recordRevision: Math.max(existing.revision, wm?.recordRevision ?? 0),
        globalRevision: effectiveGlobal >= 0 ? effectiveGlobal : null,
        exactIdentity: null,
        absenceSource: "retired",
      });
    } else if (deleted) {
      const wm = recordWatermarks.get(target.key);
      const effectiveGlobal = effectiveTargetGlobalRevision(target.key);
      recordWatermarks.set(target.key, {
        present: false,
        recordRevision: wm?.recordRevision ?? 0,
        globalRevision: effectiveGlobal >= 0 ? effectiveGlobal : null,
        exactIdentity: null,
        absenceSource: "retired",
      });
    }
    if (deleted) {
      excludedSavedKeys.delete(target.key);
    }
    return removed;
  }

  function abortInFlightBatches() {
    for (const batch of [...inFlightBatches]) {
      try {
        batch.controller.abort();
      } catch {
        // Ignore abort listener errors.
      }
    }
    inFlightBatches.clear();
  }

  function cancelAllPendingWork(reasonCode = "STALE_CONTEXT", { skipAbortRead = null, errorCode = null } = {}) {
    clearReadRetryTimer();
    if (inFlightRead && inFlightRead !== skipAbortRead) {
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
    abortInFlightBatches();
    for (const [, queue] of threadQueues) {
      for (const op of queue) {
        settleOp(op, {
          ok: false,
          cancelled: true,
          ...(op.inFlight && reasonCode === "STORE_READ_ONLY" ? { uncertain: true } : {}),
          action: op.action,
          target: op.wireTarget,
          code: reasonCode,
          ...(errorCode ? { errorCode } : {}),
          retryable: false,
          retry: null,
        });
      }
    }
    threadQueues.clear();
    conflicts.clear();
    conflictIdByTargetKey.clear();
  }

  /**
   * Single degradation handler shared by context updates, snapshots, reads,
   * mutations, migrations, and single-record updates. Retains the last good
   * view while settling all queued and in-flight promises and requiring an
   * authoritative full refresh upon recovery to `ready`.
   */
  function enterDegradedMode(degradedErrorCode, {
    skipAbortRead = null,
    sourceNamedWorkspaceId,
    sourceNamedRevisionId,
    notify = true,
  } = {}) {
    if (!context) return;
    const prevDegraded = Boolean(context.readOnly || context.status === "degraded");
    const effectiveErrorCode = degradedErrorCode || context.errorCode || "STORE_READ_ONLY";
    const hadPendingWork = threadQueues.size > 0
      || inFlightBatches.size > 0
      || Boolean(activeImport)
      || Boolean(pendingFollowUp)
      || Boolean(inFlightRead && inFlightRead !== skipAbortRead)
      || conflicts.size > 0
      || readError !== null;

    context = {
      ...context,
      status: "degraded",
      readOnly: true,
      errorCode: effectiveErrorCode,
      ...(sourceNamedWorkspaceId !== undefined ? { sourceNamedWorkspaceId } : {}),
      ...(sourceNamedRevisionId !== undefined ? { sourceNamedRevisionId } : {}),
    };
    writeEpoch += 1;
    needsAuthoritativeRecovery = true;
    readError = null;
    cancelAllPendingWork("STORE_READ_ONLY", { skipAbortRead, errorCode: effectiveErrorCode });
    if (notify && (!prevDegraded || hadPendingWork)) {
      safeNotifyChange();
    }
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
      settleOp(op, {
        ok: false,
        cancelled: true,
        reason: "CONFLICT_CANCELLED",
        action: op.action,
        target: op.wireTarget,
        code: reasonCode,
        retryable: false,
        retry: null,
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
      void refresh({ full: !hasFullSnapshot || needsAuthoritativeRecovery, reason: "retry" });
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

  function applySnapshotPayload(data, epoch, { ownedRead = null } = {}) {
    if (disposed || epoch !== contextEpoch || !context) {
      return { ok: false, stale: true, code: "STALE_CONTEXT" };
    }
    const responseContext = normalizeContext(data);
    if (!responseContext || !sameContextScope(context, responseContext)) {
      const isOlderOrSuperseded = Boolean(
        responseContext
        && (
          supersededBoots.has(responseContext.boot)
          || (responseContext.boot === context.boot
            && responseContext.catalogId === context.catalogId
            && responseContext.activationGeneration < context.activationGeneration)
        ),
      );
      if (!isOlderOrSuperseded) {
        safeNotifyContextDrift({
          reason: "snapshot_context_mismatch",
          expected: { ...context },
          actual: responseContext,
        });
      }
      return { ok: false, stale: true, code: "STALE_CONTEXT" };
    }

    if (responseContext.readOnly || responseContext.status === "degraded") {
      enterDegradedMode(responseContext.errorCode || "STORE_READ_ONLY", {
        skipAbortRead: ownedRead,
        sourceNamedWorkspaceId: responseContext.sourceNamedWorkspaceId,
        sourceNamedRevisionId: responseContext.sourceNamedRevisionId,
      });
      return { ok: true, degraded: true, revision: responseContext.revision };
    }

    const prevDegraded = isContextDegraded();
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
      if (!hasFullSnapshot || needsAuthoritativeRecovery) {
        if (prevDegraded) safeNotifyChange();
        return { ok: true, unchanged: true, needsFull: true, revision: responseContext.revision };
      }
      consecutiveReadFailures = 0;
      if (loadedRevision === null || responseContext.revision >= loadedRevision) {
        loadedRevision = responseContext.revision;
      }
      highestObservedRevision = Math.max(highestObservedRevision, responseContext.revision);
      if (prevDegraded) safeNotifyChange();
      return { ok: true, unchanged: true, revision: responseContext.revision };
    }

    if (hasFullSnapshot && loadedRevision !== null && responseContext.revision < loadedRevision) {
      if (prevDegraded) safeNotifyChange();
      return { ok: true, stale: true, revision: loadedRevision };
    }

    const incomingKeys = new Set();
    if (Array.isArray(data.records)) {
      for (const rawRecord of data.records) {
        const normalized = normalizeServerRecord(rawRecord);
        if (!normalized) continue;
        incomingKeys.add(normalized.key);
        applyMonotonicRecord({
          record: normalized,
          globalRevision: responseContext.revision,
          source: "snapshot",
        });
      }
    }
    for (const [key, existing] of [...records.entries()]) {
      if (incomingKeys.has(key)) continue;
      applyMonotonicRecord({
        target: existing,
        record: null,
        globalRevision: responseContext.revision,
        source: "snapshot",
      });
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
    // Only reopen writes once the full snapshot reaches the highest observed revision.
    const isCurrentSnapshot = responseContext.revision >= highestObservedRevision;
    if (isCurrentSnapshot) {
      needsAuthoritativeRecovery = false;
      consecutiveReadFailures = 0;
      staleCatchupCount = 0;
    }
    safeNotifyChange();
    return {
      ok: true,
      unchanged: false,
      ...(isCurrentSnapshot ? {} : { behind: true }),
      revision: responseContext.revision,
    };
  }

  function startRead({ full = false, reason = "manual" } = {}) {
    if (disposed) return Promise.resolve({ ok: false, code: "DISPOSED" });
    if (!supported || !context) return Promise.resolve({ ok: false, code: "UNSUPPORTED" });
    clearReadRetryTimer();

    const epoch = contextEpoch;
    const reqContext = { ...context };
    const useFull = full || !hasFullSnapshot || loadedRevision === null || needsAuthoritativeRecovery;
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
      let skipImmediateCatchup = false;
      try {
        const response = await api(url, { scoped: false, signal: controller.signal });
        if (disposed || epoch !== contextEpoch || inFlightRead !== owned) {
          const cancelCode = (!disposed && epoch === contextEpoch && isContextDegraded())
            ? "STORE_READ_ONLY"
            : "STALE_CONTEXT";
          return { ok: false, cancelled: true, code: cancelCode };
        }
        const data = extractEnvelopeData(response);
        const applied = applySnapshotPayload(data, epoch, { ownedRead: owned });
        if (applied.needsFull) {
          if (!owned.full) {
            if (!pendingFollowUp) pendingFollowUp = { full: true, reason: "full_required", waiters: [] };
            else pendingFollowUp.full = true;
          } else {
            skipImmediateCatchup = true;
            consecutiveReadFailures += 1;
            scheduleReadRetry(epoch);
          }
        } else if (applied.stale && needsAuthoritativeRecovery) {
          if (!(loadedRevision !== null && highestObservedRevision > loadedRevision)) {
            skipImmediateCatchup = true;
            consecutiveReadFailures += 1;
            scheduleReadRetry(epoch);
          }
        }
        return applied;
      } catch (error) {
        if (disposed || epoch !== contextEpoch || inFlightRead !== owned || isAbortError(error)) {
          const cancelCode = (!disposed && epoch === contextEpoch && isContextDegraded())
            ? "STORE_READ_ONLY"
            : "ABORTED";
          return { ok: false, cancelled: true, code: cancelCode };
        }
        const statusCode = error?.statusCode;
        const code = extractEnvelopeCode(error);
        if (statusCode === 503 && code === "STORE_READ_ONLY") {
          enterDegradedMode(
            error?.data?.data?.degradedErrorCode || error?.data?.degradedErrorCode || "STORE_READ_ONLY",
            { skipAbortRead: owned },
          );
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
        skipImmediateCatchup = true;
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
        if (!disposed && epoch === contextEpoch && supported && context && !isContextDegraded()) {
          if (pendingFollowUp) {
            const next = pendingFollowUp;
            pendingFollowUp = null;
            const followPromise = startRead({ full: next.full, reason: next.reason });
            followPromise.then(
              result => { for (const resolve of next.waiters) resolve(result); },
              err => { for (const resolve of next.waiters) resolve({ ok: false, error: err }); },
            );
          } else if (!skipImmediateCatchup && loadedRevision !== null && highestObservedRevision > loadedRevision) {
            // An SSE event or higher revision overtook the in-flight response.
            if (staleCatchupCount < MAX_IMMEDIATE_CATCHUP_CHAINS) {
              staleCatchupCount += 1;
              void startRead({ full: needsAuthoritativeRecovery, reason: "revision_catchup" });
            } else {
              consecutiveReadFailures += 1;
              scheduleReadRetry(epoch);
            }
          }
        } else if (pendingFollowUp) {
          const next = pendingFollowUp;
          pendingFollowUp = null;
          const cancelCode = (!disposed && epoch === contextEpoch && isContextDegraded())
            ? "STORE_READ_ONLY"
            : "STALE_CONTEXT";
          for (const resolve of next.waiters) resolve({ ok: false, cancelled: true, code: cancelCode });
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
    const effectiveFull = full || !hasFullSnapshot || loadedRevision === null || needsAuthoritativeRecovery;
    if (inFlightRead) {
      const mustFollowUp = reason === "uncertain_ack" || (effectiveFull && !inFlightRead.full);
      if (mustFollowUp) {
        if (!pendingFollowUp) pendingFollowUp = { full: effectiveFull, reason, waiters: [] };
        else {
          pendingFollowUp.full = pendingFollowUp.full || effectiveFull;
          pendingFollowUp.reason = reason;
        }
        return new Promise(resolve => pendingFollowUp.waiters.push(resolve));
      }
      return inFlightRead.promise;
    }
    return startRead({ full: effectiveFull, reason });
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
          if (isWriteBlocked()) {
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

  function handlePerTargetFailure(op, itemResult, epoch, responseRevision = null) {
    const code = itemResult?.code || "REVISION_CONFLICT";
    const message = itemResult?.message || "Sidebar organization conflict";
    removeHeadOp(op);
    cancelThreadDependents(op.targetKey, code);

    let appliedCurrentState = null;
    if (code === "IDENTITY_PROMOTED") {
      retireExactTarget(op.target);
      const promotedRecord = normalizeServerRecord(itemResult?.currentState);
      if (promotedRecord) {
        applyMonotonicRecord({
          record: promotedRecord,
          globalRevision: responseRevision,
          source: "conflict",
        });
        appliedCurrentState = matchingServerRecord(promotedRecord) || promotedRecord;
      }
    } else if (code === "STALE_IDENTITY") {
      retireExactTarget(op.target);
      if (!context?.readOnly && context?.status !== "degraded") {
        void refresh({ full: true, reason: "stale_identity" });
      }
    } else {
      const currentRecord = normalizeServerRecord(itemResult?.currentState);
      if (currentRecord) {
        applyMonotonicRecord({
          record: currentRecord,
          globalRevision: responseRevision,
          source: "conflict",
        });
        appliedCurrentState = matchingServerRecord(op.target);
      } else if (itemResult?.currentState === null && code === "REVISION_CONFLICT") {
        applyMonotonicRecord({
          target: op.target,
          record: null,
          globalRevision: responseRevision,
          source: "conflict",
          minExpectedRevision: op.expectedRevision,
        });
        appliedCurrentState = matchingServerRecord(op.target);
      } else {
        appliedCurrentState = matchingServerRecord(op.target);
      }
    }

    const reportedRevision = appliedCurrentState
      ? Math.max(
          appliedCurrentState.revision,
          Number.isSafeInteger(itemResult?.currentRevision) ? itemResult.currentRevision : 0,
        )
      : (Number.isSafeInteger(itemResult?.currentRevision) ? itemResult.currentRevision : null);

    const retryable = !NON_RETRYABLE_ITEM_CODES.has(code);
    const conflict = createConflictEntry({
      op,
      code,
      message,
      currentState: appliedCurrentState,
      promotedTo: itemResult?.promotedTo || null,
      currentRevision: reportedRevision,
      retryable,
      epoch,
    });
    safeNotifyConflict(conflict);
    settleOp(op, {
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

  function reconcileSettledBatchResults(activeOps, responseData, resultsArray) {
    const committed = responseData?.committed === true;
    const responseRev = Number.isSafeInteger(responseData?.revision) ? responseData.revision : null;
    const byIndex = new Map();
    for (let i = 0; i < resultsArray.length; i += 1) {
      const item = resultsArray[i];
      const idx = Number.isSafeInteger(item?.index) ? item.index : i;
      byIndex.set(idx, item);
    }

    let changed = false;
    for (let i = 0; i < activeOps.length; i += 1) {
      const op = activeOps[i];
      const itemResult = byIndex.get(i);
      if (itemResult?.ok === true) {
        const nextRecord = normalizeServerRecord(itemResult.record);
        if (nextRecord) {
          const outcome = applyMonotonicRecord({
            record: nextRecord,
            globalRevision: responseRev,
            source: "action",
          });
          if (outcome.changed) changed = true;
        }
      } else if (itemResult?.code === "IDENTITY_PROMOTED") {
        if (retireExactTarget(op.target)) changed = true;
        const promotedRecord = normalizeServerRecord(itemResult.currentState);
        if (promotedRecord) {
          const outcome = applyMonotonicRecord({
            record: promotedRecord,
            globalRevision: responseRev,
            source: "conflict",
          });
          if (outcome.changed) changed = true;
        }
      } else if (itemResult?.code === "STALE_IDENTITY") {
        if (retireExactTarget(op.target)) changed = true;
      } else if (itemResult?.currentState) {
        const currentRecord = normalizeServerRecord(itemResult.currentState);
        if (currentRecord) {
          const outcome = applyMonotonicRecord({
            record: currentRecord,
            globalRevision: responseRev,
            source: "conflict",
          });
          if (outcome.changed) changed = true;
        }
      } else if (itemResult?.currentState === null && itemResult?.code === "REVISION_CONFLICT") {
        const outcome = applyMonotonicRecord({
          target: op.target,
          record: null,
          globalRevision: responseRev,
          source: "conflict",
          minExpectedRevision: op.expectedRevision,
        });
        if (outcome.changed) changed = true;
      }
    }

    if (responseRev !== null) {
      if (!needsAuthoritativeRecovery && committed && loadedRevision !== null && responseRev === loadedRevision + 1) {
        loadedRevision = responseRev;
      }
      highestObservedRevision = Math.max(highestObservedRevision, responseRev);
    }
    if (changed) safeNotifyChange();
    if (!isContextDegraded() && loadedRevision !== null && highestObservedRevision > loadedRevision) {
      void refresh({ full: needsAuthoritativeRecovery, reason: "revision_gap" });
    }
  }

  function drainThreadQueue(targetKey) {
    if (disposed || !supported || !context || isWriteBlocked()) return;
    const queue = threadQueues.get(targetKey);
    if (!queue || queue.length === 0) return;
    const head = queue[0];
    if (head.inFlight) return;
    void dispatchBatchOps([head]);
  }

  async function dispatchBatchOps(ops) {
    const epoch = contextEpoch;
    const batchWriteEpoch = writeEpoch;
    if (disposed || !supported || !context || ops.length === 0) return;
    if (isWriteBlocked()) {
      for (const op of ops) {
        removeHeadOp(op);
        settleOp(op, {
          ok: false,
          cancelled: true,
          action: op.action,
          target: op.wireTarget,
          code: "STORE_READ_ONLY",
          errorCode: context.errorCode,
          retryable: false,
          retry: null,
        });
      }
      return;
    }
    const reqContext = { ...context };
    const activeOps = [];

    for (const op of ops) {
      if (op.epoch !== epoch || op.settled) continue;
      if (threadQueues.get(op.targetKey)?.[0] !== op) continue;
      if (supersededTargetKeys.has(exactIdentityKey(op.target))) {
        removeHeadOp(op);
        cancelThreadDependents(op.targetKey, "STALE_IDENTITY");
        settleOp(op, {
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
        settleOp(op, {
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

    const controller = new AbortController();
    const batchEntry = { controller, ops: activeOps, epoch, writeEpoch: batchWriteEpoch };
    inFlightBatches.add(batchEntry);

    let responseData = null;
    let resultsArray = null;
    try {
      const response = await api(ORGANIZATION_ENDPOINT, {
        method: "PUT",
        body,
        scoped: false,
        signal: controller.signal,
      });
      if (disposed || epoch !== contextEpoch) return;
      responseData = extractEnvelopeData(response);
      resultsArray = Array.isArray(responseData?.results) ? responseData.results : null;
    } catch (error) {
      if (disposed || epoch !== contextEpoch) return;
      if (batchWriteEpoch !== writeEpoch) {
        const statusCode = error?.statusCode;
        const errorResults = statusCode === 409 ? extractErrorResults(error) : null;
        if (errorResults) {
          const errData = extractEnvelopeData(error?.data);
          if (responseMatchesContext(errData, context)) {
            reconcileSettledBatchResults(activeOps, errData, errorResults);
          }
        }
        return;
      }
      const statusCode = error?.statusCode;
      const code = extractEnvelopeCode(error);
      const errorResults = statusCode === 409 ? extractErrorResults(error) : null;

      if (errorResults) {
        responseData = extractEnvelopeData(error?.data);
        resultsArray = errorResults;
      } else if (statusCode === 409 && CONTEXT_CONFLICT_CODES.has(code)) {
        writeEpoch += 1;
        cancelAllPendingWork(code);
        safeNotifyContextDrift({
          reason: "mutation_context_conflict",
          code,
          serverContext: normalizeContext(error?.data?.data || error?.data),
        });
        safeNotifyChange();
        return;
      } else if (statusCode === 503 && code === "STORE_READ_ONLY") {
        enterDegradedMode(
          error?.data?.data?.degradedErrorCode || error?.data?.degradedErrorCode || "STORE_READ_ONLY",
        );
        return;
      } else if (isUncertainWriteFailure(error) || isAbortError(error)) {
        await reconcileUncertainBatch(activeOps, epoch, batchWriteEpoch, error);
        return;
      } else {
        const failCode = code || "WRITE_FAILED";
        for (const op of activeOps) {
          removeHeadOp(op);
          cancelThreadDependents(op.targetKey, failCode);
          settleOp(op, {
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
    } finally {
      inFlightBatches.delete(batchEntry);
    }

    if (batchWriteEpoch !== writeEpoch) {
      if (resultsArray && responseMatchesContext(responseData, context)) {
        reconcileSettledBatchResults(activeOps, responseData, resultsArray);
      }
      return;
    }

    if (!resultsArray) {
      await reconcileUncertainBatch(activeOps, epoch, batchWriteEpoch, new Error("Malformed organization response"));
      return;
    }

    if (!responseMatchesContext(responseData, context)) {
      const responseCtx = normalizeContext(responseData);
      const isOlderOrSuperseded = Boolean(
        responseCtx
        && (
          supersededBoots.has(responseCtx.boot)
          || (responseCtx.boot === context.boot
            && responseCtx.catalogId === context.catalogId
            && responseCtx.activationGeneration < context.activationGeneration)
        ),
      );
      if (!isOlderOrSuperseded) {
        safeNotifyContextDrift({
          reason: "mutation_response_context_mismatch",
          expected: { ...context },
          actual: responseCtx,
        });
      }
      for (const op of activeOps) {
        removeHeadOp(op);
        cancelThreadDependents(op.targetKey, "STALE_CONTEXT");
        settleOp(op, {
          ok: false,
          cancelled: true,
          action: op.action,
          target: op.wireTarget,
          code: "STALE_CONTEXT",
          retryable: false,
          retry: null,
        });
      }
      safeNotifyChange();
      return;
    }

    const committed = responseData?.committed === true;
    const responseRev = Number.isSafeInteger(responseData?.revision) ? responseData.revision : null;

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
          applyMonotonicRecord({
            record: nextRecord,
            globalRevision: responseRev,
            source: "action",
          });
        }
        removeHeadOp(op);
        const currentLatest = matchingServerRecord(op.target);
        settleOp(op, {
          ok: true,
          action: op.action,
          target: op.wireTarget,
          record: clonePublicRecord(currentLatest),
        });
        threadsToDrain.push(op.targetKey);
      } else {
        handlePerTargetFailure(op, itemResult || { code: "REVISION_CONFLICT" }, epoch, responseRev);
      }
    }

    if (responseRev !== null) {
      if (committed && loadedRevision !== null && responseRev === loadedRevision + 1) {
        loadedRevision = responseRev;
      }
      highestObservedRevision = Math.max(highestObservedRevision, responseRev);
    }

    safeNotifyChange();
    for (const targetKey of threadsToDrain) {
      drainThreadQueue(targetKey);
    }
    if (loadedRevision !== null && highestObservedRevision > loadedRevision) {
      void refresh({ full: false, reason: "revision_gap" });
    }
  }

  async function reconcileUncertainBatch(activeOps, epoch, batchWriteEpoch, originalError) {
    // Never blindly replay: read authoritative server state first.
    const readOutcome = await refresh({ full: true, reason: "uncertain_ack" });
    if (disposed || epoch !== contextEpoch || batchWriteEpoch !== writeEpoch) return;
    if (readOutcome?.degraded || isWriteBlocked()) return;

    const threadsToDrain = [];
    if (!readOutcome?.ok || readOutcome?.stale) {
      for (const op of activeOps) {
        removeHeadOp(op);
        cancelThreadDependents(op.targetKey, "UNCERTAIN_OUTCOME");
        const conflict = createConflictEntry({
          op,
          code: "UNCERTAIN_OUTCOME",
          message: originalError instanceof Error ? originalError.message : "Could not confirm sidebar change.",
          currentState: matchingServerRecord(op.target),
          retryable: true,
          epoch,
        });
        safeNotifyConflict(conflict);
        settleOp(op, {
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
      const rawAtKey = records.get(op.targetKey) || null;
      const transientSuperseded = op.target.kind === "transient"
        && (supersededTargetKeys.has(exactIdentityKey(op.target))
          || Boolean(rawAtKey && !transientTargetsMatch(rawAtKey, op.target)));
      if (transientSuperseded || supersededTargetKeys.has(exactIdentityKey(op.target))) {
        supersededTargetKeys.add(exactIdentityKey(op.target));
        removeHeadOp(op);
        cancelThreadDependents(op.targetKey, "STALE_IDENTITY");
        settleOp(op, {
          ok: false,
          action: op.action,
          target: op.wireTarget,
          code: "STALE_IDENTITY",
          retryable: false,
          retry: null,
        });
        continue;
      }

      const serverRecord = matchingServerRecord(op.target);
      const baselineRev = op.baselineRecord ? op.baselineRecord.revision : 0;
      const serverRev = serverRecord ? serverRecord.revision : 0;
      const converged = hasActionConverged(op.action, op.baselineRecord, serverRecord);

      if (converged) {
        removeHeadOp(op);
        settleOp(op, {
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
        settleOp(op, {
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
      settleOp(op, {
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
    if (isWriteBlocked()) {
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
      settled: false,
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
    if (isWriteBlocked()) {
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
    const batchWriteEpoch = writeEpoch;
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
        settled: false,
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
          if (disposed || epoch !== contextEpoch || batchWriteEpoch !== writeEpoch || isWriteBlocked()) break;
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
    if (isContextDegraded()) {
      return { ran: false, reason: "degraded", imported: 0, alreadyDecided: 0, deferred: 0, skipped: 0, batches: 0 };
    }
    if (!hasFullSnapshot || needsAuthoritativeRecovery) {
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
    const importWriteEpoch = writeEpoch;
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
        if (disposed || epoch !== contextEpoch || importWriteEpoch !== writeEpoch || controller.signal.aborted || isWriteBlocked()) break;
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
          if (disposed || epoch !== contextEpoch || importWriteEpoch !== writeEpoch || controller.signal.aborted) {
            if (!disposed && epoch === contextEpoch && isWriteBlocked()) {
              stopError = { code: "STORE_READ_ONLY" };
            }
            break;
          }
          data = extractEnvelopeData(response);
        } catch (error) {
          if (disposed || epoch !== contextEpoch || importWriteEpoch !== writeEpoch || isAbortError(error)) {
            if (!disposed && epoch === contextEpoch && isWriteBlocked()) {
              stopError = { code: "STORE_READ_ONLY" };
            }
            break;
          }
          const code = extractEnvelopeCode(error);
          if (error?.statusCode === 503 && code === "STORE_READ_ONLY") {
            enterDegradedMode(
              error?.data?.data?.degradedErrorCode || error?.data?.degradedErrorCode || "STORE_READ_ONLY",
            );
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

        if (!responseMatchesContext(data, context)) {
          safeNotifyContextDrift({
            reason: "migration_response_context_mismatch",
            expected: { ...context },
            actual: normalizeContext(data),
          });
          stopError = { code: "STALE_CONTEXT" };
          break;
        }

        sentBatches += 1;
        const results = Array.isArray(data?.results) ? data.results : [];
        const responseRev = Number.isSafeInteger(data?.revision) ? data.revision : null;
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
              const outcome = applyMonotonicRecord({
                record: updatedRecord,
                globalRevision: responseRev,
                source: "migration",
              });
              if (outcome.changed) updatedAnyRecord = true;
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

        if (responseRev !== null) {
          if (data?.committed === true && loadedRevision !== null && responseRev === loadedRevision + 1) {
            loadedRevision = responseRev;
          }
          highestObservedRevision = Math.max(highestObservedRevision, responseRev);
        }
        if (updatedAnyRecord || data?.committed === true) {
          safeNotifyChange();
        }
        if (hitStorageLimit) {
          stopError = { code: "STORAGE_LIMIT_EXCEEDED" };
          break;
        }
      }

      if (loadedRevision !== null && highestObservedRevision > loadedRevision && !disposed && epoch === contextEpoch && !context?.readOnly && context?.status !== "degraded") {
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
      if (pendingImportArgs && !disposed && epoch === contextEpoch && !isWriteBlocked()) {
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
    get readOnly() { return isWriteBlocked(); },
    get context() { return publicContextSnapshot(); },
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
        readOnly: isWriteBlocked(),
        errorCode: context?.errorCode || null,
        context: publicContextSnapshot(),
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
        writeEpoch += 1;
        cancelAllPendingWork("UNSUPPORTED");
        records.clear();
        recordWatermarks.clear();
        excludedSavedKeys.clear();
        supersededTargetKeys.clear();
        deferredTargetKeys.clear();
        lastDeferredCatalogSignature = null;
        supported = false;
        context = null;
        hasFullSnapshot = false;
        needsAuthoritativeRecovery = false;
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

      if (supersededBoots.has(next.boot)) {
        return { supported, changed: false, stale: true };
      }

      if (!sameContextScope(context, next)) {
        if (context) {
          if (next.boot === context.boot && next.catalogId === context.catalogId) {
            if (next.activationGeneration < context.activationGeneration) {
              return { supported, changed: false, stale: true };
            }
            if (next.activationGeneration === context.activationGeneration) {
              safeNotifyContextDrift({
                reason: "workspace_activation_mismatch",
                expected: { ...context },
                actual: next,
              });
              return { supported, changed: false, stale: true };
            }
          }
          const highestSeenForCatalog = highestActivationByCatalog.get(scopeCatalogKey(next)) ?? 0;
          if (next.activationGeneration < highestSeenForCatalog) {
            return { supported, changed: false, stale: true };
          }
          if (next.boot !== context.boot) {
            rememberBoundedSet(supersededBoots, context.boot, MAX_SUPERSEDED_BOOTS);
          }
        }

        contextEpoch += 1;
        writeEpoch += 1;
        cancelAllPendingWork("STALE_CONTEXT");
        records.clear();
        recordWatermarks.clear();
        excludedSavedKeys.clear();
        supersededTargetKeys.clear();
        deferredTargetKeys.clear();
        lastDeferredCatalogSignature = null;
        supported = true;
        context = next;
        const catalogKey = scopeCatalogKey(next);
        highestActivationByCatalog.set(
          catalogKey,
          Math.max(highestActivationByCatalog.get(catalogKey) ?? 0, next.activationGeneration),
        );
        hasFullSnapshot = false;
        needsAuthoritativeRecovery = Boolean(next.readOnly || next.status === "degraded");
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

      const prevDegraded = isContextDegraded();
      const nextDegraded = isContextDegraded(next);
      if (!nextDegraded && next.revision < context.revision) {
        return { supported: true, changed: false, stale: true };
      }
      if (next.revision > highestObservedRevision) {
        highestObservedRevision = next.revision;
      }
      if (nextDegraded) {
        context = {
          ...context,
          revision: Math.max(context.revision, next.revision),
        };
        enterDegradedMode(next.errorCode || "STORE_READ_ONLY", {
          sourceNamedWorkspaceId: next.sourceNamedWorkspaceId,
          sourceNamedRevisionId: next.sourceNamedRevisionId,
        });
        return { supported: true, changed: false, degraded: true };
      }
      if (prevDegraded) {
        needsAuthoritativeRecovery = true;
      }
      // Clear server-degraded flags so reads and reconnects can run, while
      // `needsAuthoritativeRecovery` keeps public `readOnly` and all write gates closed
      // until a current authoritative full snapshot resolves.
      context = {
        ...context,
        status: "ready",
        readOnly: false,
        errorCode: null,
        revision: Math.max(context.revision, next.revision),
        sourceNamedWorkspaceId: next.sourceNamedWorkspaceId,
        sourceNamedRevisionId: next.sourceNamedRevisionId,
      };
      if (prevDegraded) safeNotifyChange();
      const mustForceFull = !hasFullSnapshot || needsAuthoritativeRecovery || prevDegraded;
      if (fetch && (mustForceFull || (loadedRevision !== null && highestObservedRevision > loadedRevision))) {
        void refresh({ full: mustForceFull, reason: prevDegraded ? "degraded_recovery" : "context_update" });
      }
      return { supported: true, changed: false };
    },

    applyServerRecord(rawRecord, { target: rawTarget = null, context: rawContext = null, revision = null } = {}) {
      if (disposed || !supported || !context) return false;
      if (rawContext !== null && rawContext !== undefined) {
        const nextCtx = normalizeContext(rawContext);
        if (!nextCtx) return false;
        if (!sameContextScope(context, nextCtx)) {
          const isAheadSameCatalog = !supersededBoots.has(nextCtx.boot)
            && nextCtx.boot === context.boot
            && nextCtx.catalogId === context.catalogId
            && nextCtx.activationGeneration > context.activationGeneration;
          if (isAheadSameCatalog) {
            safeNotifyContextDrift({
              reason: "record_activation_ahead",
              expected: { ...context },
              actual: nextCtx,
            });
          }
          return false;
        }
        if (nextCtx.readOnly || nextCtx.status === "degraded") {
          enterDegradedMode(nextCtx.errorCode || "STORE_READ_ONLY", {
            sourceNamedWorkspaceId: nextCtx.sourceNamedWorkspaceId,
            sourceNamedRevisionId: nextCtx.sourceNamedRevisionId,
          });
          return false;
        }
      }
      if (isWriteBlocked()) return false;

      const effectiveRev = Number.isSafeInteger(revision) && revision >= 0
        ? revision
        : (rawContext && Number.isSafeInteger(rawContext.revision) && rawContext.revision >= 0
            ? rawContext.revision
            : null);

      if (rawRecord === null) {
        if (!rawTarget) return false;
        let normalizedTarget = null;
        try {
          normalizedTarget = normalizeOrganizationTarget(rawTarget);
        } catch {
          return false;
        }
        if (!normalizedTarget) return false;
        const outcome = applyMonotonicRecord({
          target: normalizedTarget,
          record: null,
          globalRevision: effectiveRev,
          source: "single",
        });
        if (!outcome.accepted) return false;
        dismissConflictByTargetKey(normalizedTarget.key);
        if (effectiveRev !== null) {
          if (loadedRevision !== null && effectiveRev === loadedRevision + 1) loadedRevision = effectiveRev;
          highestObservedRevision = Math.max(highestObservedRevision, effectiveRev);
        }
        safeNotifyChange();
        if (loadedRevision !== null && highestObservedRevision > loadedRevision) {
          void refresh({ full: false, reason: "revision_gap" });
        }
        return true;
      }

      const normalized = normalizeServerRecord(rawRecord);
      if (!normalized) return false;
      const outcome = applyMonotonicRecord({
        record: normalized,
        globalRevision: effectiveRev,
        source: "single",
      });
      if (!outcome.accepted) return false;
      dismissConflictByTargetKey(normalized.key);
      if (effectiveRev !== null) {
        if (loadedRevision !== null && effectiveRev === loadedRevision + 1) loadedRevision = effectiveRev;
        highestObservedRevision = Math.max(highestObservedRevision, effectiveRev);
      }
      safeNotifyChange();
      if (loadedRevision !== null && highestObservedRevision > loadedRevision) {
        void refresh({ full: false, reason: "revision_gap" });
      }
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
      if (!needsAuthoritativeRecovery && event.revision <= highestObservedRevision && loadedRevision !== null && event.revision <= loadedRevision) {
        return { ignored: true, reason: "already-applied" };
      }
      highestObservedRevision = Math.max(highestObservedRevision, event.revision);
      if (loadedRevision === null || event.revision > loadedRevision || needsAuthoritativeRecovery) {
        void refresh({ full: !hasFullSnapshot || needsAuthoritativeRecovery, reason: "event" });
      }
      return { ignored: false, revision: event.revision };
    },

    handleStreamOpen({ organization = null } = {}) {
      if (disposed) return Promise.resolve({ ok: false, code: "DISPOSED" });
      if (organization) {
        const applied = this.applyOrganizationContext(organization, { fetch: false });
        if (applied?.stale) {
          return Promise.resolve({ ok: false, stale: true, code: "STALE_CONTEXT" });
        }
      }
      if (!supported || !context || context.readOnly || context.status === "degraded") {
        return Promise.resolve({ ok: false, code: supported ? "STORE_READ_ONLY" : "UNSUPPORTED" });
      }
      return refresh({ full: !hasFullSnapshot || needsAuthoritativeRecovery, reason: "reconnect" });
    },

    handleForeground() {
      if (disposed || !supported || !context || context.readOnly || context.status === "degraded") {
        return Promise.resolve({ ok: false, code: supported ? "STORE_READ_ONLY" : "UNSUPPORTED" });
      }
      return refresh({ full: !hasFullSnapshot || needsAuthoritativeRecovery, reason: "foreground" });
    },

    handleVisibilityChange(visible) {
      if (disposed) return;
      if (!visible) {
        clearReadRetryTimer();
        return;
      }
      if (supported && context && !context.readOnly && context.status !== "degraded") {
        if (!hasFullSnapshot || needsAuthoritativeRecovery || (loadedRevision !== null && highestObservedRevision > loadedRevision) || readError) {
          void refresh({ full: !hasFullSnapshot || needsAuthoritativeRecovery, reason: "foreground" });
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
      retireExactTarget(target, { deleted: false });
      dismissConflictByTargetKey(target.key);
      const queue = threadQueues.get(target.key);
      if (queue) {
        // Leave an already in-flight op to settle cleanly, but drop queued follow-ups.
        const startIndex = queue[0]?.inFlight ? 1 : 0;
        const cancelled = queue.splice(startIndex);
        if (queue.length === 0) threadQueues.delete(target.key);
        for (const op of cancelled) {
          settleOp(op, {
            ok: false,
            cancelled: true,
            action: op.action,
            target: op.wireTarget,
            code: "STALE_IDENTITY",
            retryable: false,
            retry: null,
          });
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
      retireExactTarget(target, { deleted: true });
      dismissConflictByTargetKey(target.key);
      const queue = threadQueues.get(target.key);
      if (queue) {
        const startIndex = queue[0]?.inFlight ? 1 : 0;
        const cancelled = queue.splice(startIndex);
        if (queue.length === 0) threadQueues.delete(target.key);
        for (const op of cancelled) {
          settleOp(op, {
            ok: false,
            cancelled: true,
            action: op.action,
            target: op.wireTarget,
            code: "STALE_IDENTITY",
            retryable: false,
            retry: null,
          });
        }
      }
      safeNotifyChange();
      return true;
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
      for (const record of [...records.values()]) {
        if (record.kind !== "transient") continue;
        if (isTransientSuperseded(record)) {
          retireExactTarget(record);
          changed = true;
        }
      }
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
            settleOp(op, {
              ok: false,
              cancelled: true,
              action: op.action,
              target: op.wireTarget,
              code: "STALE_IDENTITY",
              retryable: false,
              retry: null,
            });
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
      writeEpoch += 1;
      cancelAllPendingWork("DISPOSED");
    },
  };
}
