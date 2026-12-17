import { sessionPathKey } from "../session-actions.mjs";
import {
  MAX_BATCH_ACTIONS,
  MAX_BATCH_BYTES,
  MAX_ID_LENGTH,
  MAX_PATH_LENGTH,
  MAX_WORKSPACE_ID_LENGTH,
  VALID_ORGANIZATION_ACTIONS,
  VALID_ORGANIZATION_PLACES,
  assertNoDraftData,
  isNonEmptyBoundedString,
  normalizeCompletionMark,
  normalizeOrganizationTarget,
} from "./sidebar-identity.mjs";

export const ORGANIZATION_RESPONSE_HEADERS = Object.freeze({
  "cache-control": "private, no-store",
});

export const MAX_GET_BOUNDED_VALIDATIONS = 64;
const GET_VALIDATION_CONCURRENCY = 8;

const NON_NEGATIVE_INT_RE = /^(?:0|[1-9]\d*)$/;
const POSITIVE_INT_RE = /^[1-9]\d*$/;
const SAFE_ERROR_CODE_RE = /^[A-Z0-9_]{1,64}$/;

const ALLOWED_PUT_TOP_KEYS = new Set([
  "boot",
  "catalogId",
  "workspaceId",
  "activationGeneration",
  "actions",
  "items",
]);

const ALLOWED_ACTION_KEYS = new Set(["action", "target", "expectedRevision"]);
const ALLOWED_MIGRATION_ITEM_KEYS = new Set(["target", "place", "pinned", "mark"]);
const ALLOWED_SAVED_TARGET_KEYS = new Set(["kind", "path", "sessionId"]);
const ALLOWED_TRANSIENT_TARGET_KEYS = new Set(["kind", "token", "boot", "tabId", "createdAt", "generation"]);
const ALLOWED_MARK_KEYS = new Set(["boot", "serial", "at"]);

const SAFE_ERROR_MESSAGES = Object.freeze({
  STARTUP_INCOMPLETE: "Startup and tab restoration have not completed.",
  ORGANIZATION_UNSUPPORTED: "Shared sidebar organization requires persistent Pi sessions.",
  WORKSPACE_SWITCH_IN_PROGRESS: "A workspace switch is in progress. Retry shortly.",
  CATALOG_UNAVAILABLE: "Saved session catalog is temporarily unavailable. Retry shortly.",
  STORE_READ_ONLY: "Sidebar organization storage is currently read-only.",
  STORE_SHUTTING_DOWN: "Server is shutting down.",
  LOCK_TIMEOUT: "Sidebar organization storage is busy; retry shortly.",
  STORAGE_LIMIT_EXCEEDED: "Sidebar organization storage limit reached.",
  BATCH_LIMIT_EXCEEDED: "Organization batch exceeds the allowed size limit.",
  UNSUPPORTED_MEDIA_TYPE: "Sidebar organization updates require Content-Type: application/json.",
  INVALID_JSON: "Organization request body must be valid JSON.",
  INVALID_QUERY: "Invalid organization query parameters.",
  INVALID_REQUEST: "Invalid organization request body.",
  INVALID_CONTEXT: "Organization request requires valid boot, catalogId, workspaceId, and activationGeneration.",
  INVALID_BATCH: "Organization batch must be a non-empty array.",
  INVALID_ACTION: "Invalid organization action item.",
  UNKNOWN_ACTION: "Unknown organization action.",
  INVALID_TARGET: "Invalid organization target.",
  INVALID_REVISION: "expectedRevision must be a non-negative integer.",
  INVALID_MARK: "Invalid completion mark.",
  INVALID_MIGRATION_ITEM: "Invalid legacy migration item.",
  DUPLICATE_TARGET: "Batch contains duplicate targets.",
  DRAFT_DATA_FORBIDDEN: "Private draft or transcript data is not allowed in shared sidebar organization.",
  STALE_BOOT: "Server restarted; refresh sidebar organization state.",
  STALE_CATALOG: "Session catalog changed; refresh sidebar organization state.",
  STALE_WORKSPACE: "Active workspace changed; refresh sidebar organization state.",
  STALE_ACTIVATION: "Workspace activation changed; refresh sidebar organization state.",
  MIGRATION_NON_INITIAL_WORKSPACE: "Legacy import applies only to the initial workspace.",
  CONFLICT: "Sidebar organization conflict; refresh and review current state.",
  REVISION_CONFLICT: "Conversation organization changed; refresh before retrying.",
  CONVERSATION_ACTIVE: "Cannot settle a conversation while it is working or awaiting input.",
  IDENTITY_PROMOTED: "Conversation has been saved; refresh sidebar and target its saved identity.",
  STALE_IDENTITY: "Conversation identity is no longer active; refresh sidebar state.",
  TARGET_UNAVAILABLE: "Target is unavailable.",
  TARGET_BUSY: "This conversation is being changed. Refresh and try again.",
  INTERNAL_ERROR: "Sidebar organization request failed.",
});

const CONTEXT_CONFLICT_CODES = new Set([
  "STALE_BOOT",
  "STALE_CATALOG",
  "STALE_WORKSPACE",
  "STALE_ACTIVATION",
  "MIGRATION_NON_INITIAL_WORKSPACE",
]);

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function assertOnlyAllowedKeys(obj, allowed, code, message) {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      throw makeOrgHttpError(400, code, message);
    }
  }
}

export function makeOrgHttpError(statusCode, code, message, data) {
  const safeCode = typeof code === "string" && SAFE_ERROR_CODE_RE.test(code) ? code : "INTERNAL_ERROR";
  const safeMessage = message || SAFE_ERROR_MESSAGES[safeCode] || SAFE_ERROR_MESSAGES.INTERNAL_ERROR;
  const error = new Error(safeMessage);
  error.statusCode = statusCode;
  error.code = safeCode;
  error.orgHttpError = true;
  if (data !== undefined) error.data = data;
  return error;
}

export function sanitizeOrganizationTarget(target) {
  if (!isPlainObject(target)) return null;
  if (target.kind === "saved") {
    if (typeof target.path !== "string" || typeof target.sessionId !== "string") return null;
    return {
      kind: "saved",
      path: target.path,
      sessionId: target.sessionId,
    };
  }
  if (target.kind === "transient") {
    if (
      typeof target.token !== "string"
      || typeof target.boot !== "string"
      || typeof target.tabId !== "string"
      || typeof target.createdAt !== "string"
      || !Number.isSafeInteger(target.generation)
    ) {
      return null;
    }
    return {
      kind: "transient",
      token: target.token,
      boot: target.boot,
      tabId: target.tabId,
      createdAt: target.createdAt,
      generation: target.generation,
    };
  }
  return null;
}

export function sanitizeOrganizationRecord(record) {
  if (!isPlainObject(record)) return null;
  const base = sanitizeOrganizationTarget(record);
  if (!base) return null;
  const revision = Number.isSafeInteger(record.revision) && record.revision >= 0 ? record.revision : 0;
  const out = base.kind === "saved"
    ? {
        kind: "saved",
        sessionId: base.sessionId,
        path: base.path,
        pathKey: typeof record.pathKey === "string" && record.pathKey ? record.pathKey : sessionPathKey(base.path),
        revision,
      }
    : {
        kind: "transient",
        token: base.token,
        boot: base.boot,
        tabId: base.tabId,
        createdAt: base.createdAt,
        generation: base.generation,
        revision,
      };
  if (record.place === "top" || record.place === "settled") out.place = record.place;
  if (record.pinOrder === null) out.pinOrder = null;
  else if (Number.isSafeInteger(record.pinOrder) && record.pinOrder > 0) out.pinOrder = record.pinOrder;
  if (record.mark === null) {
    out.mark = null;
  } else if (isPlainObject(record.mark)) {
    const normalizedMark = normalizeCompletionMark(record.mark);
    if (normalizedMark) out.mark = normalizedMark;
  }
  return out;
}

export function sanitizeOrganizationContext(ctx) {
  if (!isPlainObject(ctx)) return null;
  const readOnly = ctx.readOnly === true || ctx.status === "degraded";
  const safeErrorCode = readOnly && typeof ctx.errorCode === "string" && SAFE_ERROR_CODE_RE.test(ctx.errorCode)
    ? ctx.errorCode
    : (readOnly ? "STORE_DEGRADED" : null);
  return {
    boot: String(ctx.boot || ""),
    catalogId: String(ctx.catalogId || ""),
    workspaceId: String(ctx.workspaceId || ""),
    initialWorkspaceId: String(ctx.initialWorkspaceId || ctx.workspaceId || ""),
    activationGeneration: Number.isSafeInteger(ctx.activationGeneration) && ctx.activationGeneration >= 1
      ? ctx.activationGeneration
      : 1,
    revision: Number.isSafeInteger(ctx.revision) && ctx.revision >= 0 ? ctx.revision : 0,
    status: readOnly ? "degraded" : "ready",
    readOnly,
    errorCode: safeErrorCode,
    sourceNamedWorkspaceId: typeof ctx.sourceNamedWorkspaceId === "string" && ctx.sourceNamedWorkspaceId
      ? ctx.sourceNamedWorkspaceId
      : null,
    sourceNamedRevisionId: typeof ctx.sourceNamedRevisionId === "string" && ctx.sourceNamedRevisionId
      ? ctx.sourceNamedRevisionId
      : null,
    loadedRevisionId: typeof ctx.loadedRevisionId === "string" && ctx.loadedRevisionId
      ? ctx.loadedRevisionId
      : null,
    loadedOriginActivationGeneration: Number.isSafeInteger(ctx.loadedOriginActivationGeneration) && ctx.loadedOriginActivationGeneration >= 1
      ? ctx.loadedOriginActivationGeneration
      : null,
  };
}

function sanitizeSafeCode(code, fallback = "CONFLICT") {
  if (typeof code === "string" && SAFE_ERROR_CODE_RE.test(code) && Object.hasOwn(SAFE_ERROR_MESSAGES, code)) {
    return code;
  }
  return fallback;
}

function sanitizeActionItemResult(item) {
  const index = Number.isSafeInteger(item?.index) ? item.index : 0;
  const action = VALID_ORGANIZATION_ACTIONS.includes(item?.action) ? item.action : "";
  const target = sanitizeOrganizationTarget(item?.target);
  if (item?.ok === true) {
    return {
      index,
      ok: true,
      action,
      target,
      record: sanitizeOrganizationRecord(item.record),
    };
  }
  const code = sanitizeSafeCode(item?.code, "CONFLICT");
  const hideCurrentState = code === "TARGET_UNAVAILABLE" || code === "TARGET_BUSY" || code === "STORAGE_LIMIT_EXCEEDED";
  const out = {
    index,
    ok: false,
    action,
    target,
    code,
    message: SAFE_ERROR_MESSAGES[code],
    currentState: hideCurrentState ? null : sanitizeOrganizationRecord(item?.currentState),
  };
  if (Number.isSafeInteger(item?.expectedRevision)) out.expectedRevision = item.expectedRevision;
  if (Number.isSafeInteger(item?.currentRevision)) out.currentRevision = item.currentRevision;
  if (code === "IDENTITY_PROMOTED" && item?.promotedTo) {
    const promoted = sanitizeOrganizationTarget(item.promotedTo);
    if (promoted) out.promotedTo = promoted;
  }
  return out;
}

function sanitizeMigrationItemResult(item) {
  const index = Number.isSafeInteger(item?.index) ? item.index : 0;
  const target = sanitizeOrganizationTarget(item?.target);
  if (item?.acknowledged === true) {
    const out = {
      index,
      ok: true,
      acknowledged: true,
      status: item.status === "applied" ? "applied" : "already_decided",
      target,
    };
    const record = sanitizeOrganizationRecord(item.record);
    if (record) out.record = record;
    return out;
  }
  const code = sanitizeSafeCode(item?.code, "TARGET_UNAVAILABLE");
  return {
    index,
    ok: false,
    acknowledged: false,
    status: item?.status === "limit" || code === "STORAGE_LIMIT_EXCEEDED" ? "limit" : "deferred",
    target,
    code,
    message: SAFE_ERROR_MESSAGES[code],
  };
}

export function sanitizeOrganizationError(error, currentContext = null) {
  const safeCtx = currentContext ? sanitizeOrganizationContext(currentContext) : null;
  if (error?.orgHttpError) {
    const payload = {
      ok: false,
      error: SAFE_ERROR_MESSAGES[error.code] || error.message || SAFE_ERROR_MESSAGES.INTERNAL_ERROR,
      code: error.code,
    };
    if (error.data !== undefined) payload.data = error.data;
    return { statusCode: error.statusCode || 400, headers: ORGANIZATION_RESPONSE_HEADERS, payload };
  }

  const rawCode = typeof error?.code === "string" ? error.code : "";
  if (rawCode === "STORE_READ_ONLY") {
    return {
      statusCode: 503,
      headers: ORGANIZATION_RESPONSE_HEADERS,
      payload: {
        ok: false,
        error: SAFE_ERROR_MESSAGES.STORE_READ_ONLY,
        code: "STORE_READ_ONLY",
        data: safeCtx ? { ...safeCtx, degradedErrorCode: safeCtx.errorCode || "STORE_DEGRADED" } : undefined,
      },
    };
  }
  if (rawCode === "STORE_SHUTTING_DOWN" || rawCode === "LOCK_TIMEOUT") {
    return {
      statusCode: 503,
      headers: ORGANIZATION_RESPONSE_HEADERS,
      payload: {
        ok: false,
        error: SAFE_ERROR_MESSAGES[rawCode],
        code: rawCode,
      },
    };
  }
  if (CONTEXT_CONFLICT_CODES.has(rawCode)) {
    return {
      statusCode: 409,
      headers: ORGANIZATION_RESPONSE_HEADERS,
      payload: {
        ok: false,
        error: SAFE_ERROR_MESSAGES[rawCode],
        code: rawCode,
        ...(safeCtx ? { data: safeCtx } : {}),
      },
    };
  }
  if (rawCode === "BATCH_LIMIT_EXCEEDED") {
    return {
      statusCode: 413,
      headers: ORGANIZATION_RESPONSE_HEADERS,
      payload: {
        ok: false,
        error: SAFE_ERROR_MESSAGES.BATCH_LIMIT_EXCEEDED,
        code: "BATCH_LIMIT_EXCEEDED",
      },
    };
  }
  if (rawCode === "STORAGE_LIMIT_EXCEEDED") {
    return {
      statusCode: 507,
      headers: ORGANIZATION_RESPONSE_HEADERS,
      payload: {
        ok: false,
        error: SAFE_ERROR_MESSAGES.STORAGE_LIMIT_EXCEEDED,
        code: "STORAGE_LIMIT_EXCEEDED",
      },
    };
  }
  if (Object.hasOwn(SAFE_ERROR_MESSAGES, rawCode)) {
    const statusCode = Number.isInteger(error?.statusCode) && error.statusCode >= 400 && error.statusCode < 600
      ? error.statusCode
      : 400;
    return {
      statusCode,
      headers: ORGANIZATION_RESPONSE_HEADERS,
      payload: {
        ok: false,
        error: SAFE_ERROR_MESSAGES[rawCode],
        code: rawCode,
      },
    };
  }
  return {
    statusCode: 500,
    headers: ORGANIZATION_RESPONSE_HEADERS,
    payload: {
      ok: false,
      error: SAFE_ERROR_MESSAGES.INTERNAL_ERROR,
      code: "INTERNAL_ERROR",
    },
  };
}

function validateStrictWireTarget(rawTarget) {
  if (!isPlainObject(rawTarget)) {
    throw makeOrgHttpError(400, "INVALID_TARGET");
  }
  if (rawTarget.kind === "saved") {
    assertOnlyAllowedKeys(rawTarget, ALLOWED_SAVED_TARGET_KEYS, "INVALID_TARGET", SAFE_ERROR_MESSAGES.INVALID_TARGET);
  } else if (rawTarget.kind === "transient") {
    assertOnlyAllowedKeys(rawTarget, ALLOWED_TRANSIENT_TARGET_KEYS, "INVALID_TARGET", SAFE_ERROR_MESSAGES.INVALID_TARGET);
  } else {
    throw makeOrgHttpError(400, "INVALID_TARGET");
  }
  const normalized = normalizeOrganizationTarget(rawTarget);
  if (!normalized) {
    throw makeOrgHttpError(400, "INVALID_TARGET");
  }
  return normalized;
}

/**
 * Validates `GET /api/session-organization` query parameters and checks
 * explicit context scope against the active server context.
 */
export function validateGetOrganizationQuery(searchParams, currentContext) {
  const sinceRaw = searchParams.get("sinceRevision");
  const boot = searchParams.get("boot");
  const catalogId = searchParams.get("catalogId");
  const workspaceId = searchParams.get("workspaceId");
  const activationRaw = searchParams.get("activationGeneration");

  let sinceRevision;
  if (sinceRaw !== null) {
    if (!NON_NEGATIVE_INT_RE.test(sinceRaw)) {
      throw makeOrgHttpError(400, "INVALID_QUERY", "sinceRevision must be a non-negative integer.");
    }
    const parsed = Number(sinceRaw);
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      throw makeOrgHttpError(400, "INVALID_QUERY", "sinceRevision must be a non-negative integer.");
    }
    sinceRevision = parsed;
  }

  let activationGeneration;
  if (activationRaw !== null) {
    if (!POSITIVE_INT_RE.test(activationRaw)) {
      throw makeOrgHttpError(400, "INVALID_QUERY", "activationGeneration must be a positive integer.");
    }
    const parsed = Number(activationRaw);
    if (!Number.isSafeInteger(parsed) || parsed < 1) {
      throw makeOrgHttpError(400, "INVALID_QUERY", "activationGeneration must be a positive integer.");
    }
    activationGeneration = parsed;
  }

  if (boot !== null && !isNonEmptyBoundedString(boot, MAX_ID_LENGTH)) {
    throw makeOrgHttpError(400, "INVALID_QUERY");
  }
  if (catalogId !== null && !isNonEmptyBoundedString(catalogId, 128)) {
    throw makeOrgHttpError(400, "INVALID_QUERY");
  }
  if (workspaceId !== null && !isNonEmptyBoundedString(workspaceId, MAX_WORKSPACE_ID_LENGTH)) {
    throw makeOrgHttpError(400, "INVALID_QUERY");
  }

  if (currentContext) {
    const safeCtx = sanitizeOrganizationContext(currentContext);
    if (boot !== null && boot !== safeCtx.boot) {
      throw makeOrgHttpError(409, "STALE_BOOT", SAFE_ERROR_MESSAGES.STALE_BOOT, safeCtx);
    }
    if (catalogId !== null && catalogId !== safeCtx.catalogId) {
      throw makeOrgHttpError(409, "STALE_CATALOG", SAFE_ERROR_MESSAGES.STALE_CATALOG, safeCtx);
    }
    if (workspaceId !== null && workspaceId !== safeCtx.workspaceId) {
      throw makeOrgHttpError(409, "STALE_WORKSPACE", SAFE_ERROR_MESSAGES.STALE_WORKSPACE, safeCtx);
    }
    if (activationGeneration !== undefined && activationGeneration !== safeCtx.activationGeneration) {
      throw makeOrgHttpError(409, "STALE_ACTIVATION", SAFE_ERROR_MESSAGES.STALE_ACTIVATION, safeCtx);
    }
  }

  return {
    sinceRevision,
    boot: boot ?? undefined,
    catalogId: catalogId ?? undefined,
    workspaceId: workspaceId ?? undefined,
    activationGeneration,
  };
}

/**
 * Validates and normalizes `PUT /api/session-organization` bodies with strict
 * DTO allowlists, byte/item caps, draft rejection, and duplicate detection.
 */
export function validatePutOrganizationBody(body, rawBytes) {
  if (Number.isSafeInteger(rawBytes) && rawBytes > MAX_BATCH_BYTES) {
    throw makeOrgHttpError(413, "BATCH_LIMIT_EXCEEDED");
  }
  if (!isPlainObject(body)) {
    throw makeOrgHttpError(400, "INVALID_REQUEST");
  }
  assertNoDraftData(body, "organization request");
  assertOnlyAllowedKeys(body, ALLOWED_PUT_TOP_KEYS, "INVALID_REQUEST", SAFE_ERROR_MESSAGES.INVALID_REQUEST);

  const hasActions = Object.hasOwn(body, "actions") && body.actions !== undefined;
  const hasItems = Object.hasOwn(body, "items") && body.items !== undefined;
  if (hasActions === hasItems) {
    throw makeOrgHttpError(400, "INVALID_REQUEST", "Provide exactly one of actions or items.");
  }

  if (
    !isNonEmptyBoundedString(body.boot, MAX_ID_LENGTH)
    || !isNonEmptyBoundedString(body.catalogId, 128)
    || !isNonEmptyBoundedString(body.workspaceId, MAX_WORKSPACE_ID_LENGTH)
    || !Number.isSafeInteger(body.activationGeneration)
    || body.activationGeneration < 1
  ) {
    throw makeOrgHttpError(400, "INVALID_CONTEXT");
  }

  const envelope = {
    boot: body.boot,
    catalogId: body.catalogId,
    workspaceId: body.workspaceId,
    activationGeneration: body.activationGeneration,
  };

  if (hasActions) {
    if (!Array.isArray(body.actions) || body.actions.length === 0) {
      throw makeOrgHttpError(400, "INVALID_BATCH");
    }
    if (body.actions.length > MAX_BATCH_ACTIONS) {
      throw makeOrgHttpError(413, "BATCH_LIMIT_EXCEEDED");
    }
    const seenKeys = new Set();
    const actions = [];
    for (let index = 0; index < body.actions.length; index += 1) {
      const item = body.actions[index];
      if (!isPlainObject(item)) throw makeOrgHttpError(400, "INVALID_ACTION");
      assertOnlyAllowedKeys(item, ALLOWED_ACTION_KEYS, "INVALID_ACTION", SAFE_ERROR_MESSAGES.INVALID_ACTION);
      if (!VALID_ORGANIZATION_ACTIONS.includes(item.action)) {
        throw makeOrgHttpError(400, "UNKNOWN_ACTION");
      }
      const target = validateStrictWireTarget(item.target);
      if (!Number.isSafeInteger(item.expectedRevision) || item.expectedRevision < 0) {
        throw makeOrgHttpError(400, "INVALID_REVISION");
      }
      if (seenKeys.has(target.key)) {
        throw makeOrgHttpError(400, "DUPLICATE_TARGET");
      }
      seenKeys.add(target.key);
      actions.push({
        action: item.action,
        target,
        expectedRevision: item.expectedRevision,
      });
    }
    return { mode: "actions", envelope, actions };
  }

  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw makeOrgHttpError(400, "INVALID_BATCH");
  }
  if (body.items.length > MAX_BATCH_ACTIONS) {
    throw makeOrgHttpError(413, "BATCH_LIMIT_EXCEEDED");
  }
  const seenKeys = new Set();
  const items = [];
  for (let index = 0; index < body.items.length; index += 1) {
    const item = body.items[index];
    if (!isPlainObject(item)) throw makeOrgHttpError(400, "INVALID_MIGRATION_ITEM");
    assertOnlyAllowedKeys(item, ALLOWED_MIGRATION_ITEM_KEYS, "INVALID_MIGRATION_ITEM", SAFE_ERROR_MESSAGES.INVALID_MIGRATION_ITEM);
    const target = validateStrictWireTarget(item.target);
    if (seenKeys.has(target.key)) {
      throw makeOrgHttpError(400, "DUPLICATE_TARGET");
    }
    seenKeys.add(target.key);
    if (item.place !== undefined && !VALID_ORGANIZATION_PLACES.includes(item.place)) {
      throw makeOrgHttpError(400, "INVALID_MIGRATION_ITEM");
    }
    if (item.pinned !== undefined && item.pinned !== true) {
      throw makeOrgHttpError(400, "INVALID_MIGRATION_ITEM");
    }
    let mark;
    if (item.mark !== undefined && item.mark !== null) {
      if (!isPlainObject(item.mark)) throw makeOrgHttpError(400, "INVALID_MARK");
      assertOnlyAllowedKeys(item.mark, ALLOWED_MARK_KEYS, "INVALID_MARK", SAFE_ERROR_MESSAGES.INVALID_MARK);
      mark = normalizeCompletionMark(item.mark);
      if (!mark) throw makeOrgHttpError(400, "INVALID_MARK");
    }
    if (item.place === undefined && item.pinned !== true) {
      throw makeOrgHttpError(400, "INVALID_MIGRATION_ITEM");
    }
    items.push({
      target,
      ...(item.place !== undefined ? { place: item.place } : {}),
      ...(item.pinned === true ? { pinned: true } : {}),
      ...(mark ? { mark } : {}),
    });
  }
  return { mode: "items", envelope, items };
}

async function mapConcurrent(items, concurrency, fn) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (nextIndex < items.length) {
      const idx = nextIndex;
      nextIndex += 1;
      results[idx] = await fn(items[idx], idx);
    }
  }));
  return results;
}

/**
 * Creates the HTTP handler service for tabless `GET`/`PUT /api/session-organization`.
 *
 * Enforces startup and workspace-switch guards, positive catalog visibility
 * verification without trusting cached hits or negative denylists alone,
 * bounded GET validation without unbounded header reads, locked server activity
 * evaluation on Settle/migration, and strict DTO allowlists on all responses.
 */
export function createSidebarOrganizationHttpService({
  store,
  sessionHistory,
  identityService,
  isStartupReady = () => true,
  isWorkspaceSwitchInProgress = () => false,
  maxGetBoundedValidations = MAX_GET_BOUNDED_VALIDATIONS,
} = {}) {
  if (!store) throw new TypeError("store is required");
  if (!sessionHistory) throw new TypeError("sessionHistory is required");
  if (!identityService) throw new TypeError("identityService is required");

  function savedCompositeKey(sessionId, pathKey) {
    return `${sessionId}\u0000${pathKey}`;
  }

  /**
   * Positively verifies which saved identities in a snapshot are currently
   * visible in the catalog, never leaking hidden or replaced rows and never
   * doing unbounded header reads on GET.
   */
  async function filterSnapshotVisibility(snapshot) {
    const rawRecords = Array.isArray(snapshot.records) ? snapshot.records : [];
    const rawExcluded = Array.isArray(snapshot.excludedSavedIdentities) ? snapshot.excludedSavedIdentities : [];

    const savedCandidates = new Map();
    for (const record of rawRecords) {
      if (record?.kind !== "saved" || !record.path || !record.sessionId) continue;
      const pk = record.pathKey || sessionPathKey(record.path);
      if (!pk) continue;
      const key = savedCompositeKey(record.sessionId, pk);
      if (!savedCandidates.has(key)) {
        savedCandidates.set(key, { path: record.path, pathKey: pk, sessionId: record.sessionId });
      }
    }
    for (const excluded of rawExcluded) {
      if (!excluded?.path || !excluded.sessionId) continue;
      const pk = excluded.pathKey || sessionPathKey(excluded.path);
      if (!pk) continue;
      const key = savedCompositeKey(excluded.sessionId, pk);
      if (!savedCandidates.has(key)) {
        savedCandidates.set(key, { path: excluded.path, pathKey: pk, sessionId: excluded.sessionId });
      }
    }

    const verifiedSavedKeys = new Set();
    if (savedCandidates.size > 0) {
      const vis = sessionHistory.catalogVisibility();
      if (vis.ready && vis.complete && !vis.stale) {
        // Complete up-to-date catalog: O(1) positive (path, id) lookup with zero disk I/O.
        for (const [key, item] of savedCandidates) {
          if (vis.hiddenPathKeys.has(item.pathKey)) continue;
          const entry = sessionHistory.findEntry(item.path);
          if (entry && entry.id === item.sessionId) {
            verifiedSavedKeys.add(key);
          }
        }
      } else {
        // Cold, stale, or incomplete catalog: never trust denylist or cache alone.
        const unverified = [];
        for (const [key, item] of savedCandidates) {
          if (vis.hiddenPathKeys.has(item.pathKey)) continue;
          unverified.push({ key, item });
        }
        if (unverified.length > 0 && unverified.length <= maxGetBoundedValidations) {
          await mapConcurrent(unverified, GET_VALIDATION_CONCURRENCY, async ({ key, item }) => {
            const v = await sessionHistory.validateTarget({
              sessionPath: item.path,
              sessionId: item.sessionId,
            }).catch(() => null);
            if (v && v.ok === true && v.id === item.sessionId && v.key === item.pathKey) {
              verifiedSavedKeys.add(key);
            }
          });
        } else if (unverified.length > maxGetBoundedValidations) {
          // Bound GET I/O for large cold/stale stores by using one coalesced catalog read.
          let catalog;
          try {
            catalog = await sessionHistory.listCatalog();
          } catch {
            throw makeOrgHttpError(503, "CATALOG_UNAVAILABLE");
          }
          const visibleIdByPathKey = new Map();
          for (const session of catalog.sessions || []) {
            if (session?.path && session?.id) {
              visibleIdByPathKey.set(sessionPathKey(session.path), session.id);
            }
          }
          for (const { key, item } of unverified) {
            if (visibleIdByPathKey.get(item.pathKey) === item.sessionId) {
              verifiedSavedKeys.add(key);
            }
          }
        }
      }
    }

    const records = [];
    for (const record of rawRecords) {
      if (record?.kind === "saved") {
        const pk = record.pathKey || sessionPathKey(record.path);
        if (!pk || !verifiedSavedKeys.has(savedCompositeKey(record.sessionId, pk))) continue;
      }
      const clean = sanitizeOrganizationRecord(record);
      if (clean) records.push(clean);
    }

    const excludedSavedIdentities = [];
    for (const excluded of rawExcluded) {
      const pk = excluded?.pathKey || (excluded?.path ? sessionPathKey(excluded.path) : "");
      if (!pk || !excluded?.sessionId || !verifiedSavedKeys.has(savedCompositeKey(excluded.sessionId, pk))) {
        continue;
      }
      excludedSavedIdentities.push({
        sessionId: excluded.sessionId,
        path: excluded.path,
        pathKey: pk,
      });
    }

    return { records, excludedSavedIdentities };
  }

  async function handleGet(url) {
    try {
      if (!isStartupReady()) {
        throw makeOrgHttpError(503, "STARTUP_INCOMPLETE");
      }
      if (isWorkspaceSwitchInProgress()) {
        throw makeOrgHttpError(503, "WORKSPACE_SWITCH_IN_PROGRESS");
      }

      const currentContext = identityService.publicContext();
      const query = validateGetOrganizationQuery(url.searchParams, currentContext);
      const vis = sessionHistory.catalogVisibility();
      const canHonorUnchanged = !currentContext.readOnly && vis.ready && vis.complete && !vis.stale;

      const snapshot = store.getSnapshot({
        sinceRevision: canHonorUnchanged ? query.sinceRevision : undefined,
        workspaceId: query.workspaceId,
        activationGeneration: query.activationGeneration,
        hiddenPathKeys: vis.hiddenPathKeys,
      });
      const responseContext = sanitizeOrganizationContext(snapshot);

      if (snapshot.unchanged === true) {
        return {
          statusCode: 200,
          headers: ORGANIZATION_RESPONSE_HEADERS,
          payload: {
            ok: true,
            data: {
              ...responseContext,
              unchanged: true,
            },
          },
        };
      }

      const { records, excludedSavedIdentities } = await filterSnapshotVisibility(snapshot);
      return {
        statusCode: 200,
        headers: ORGANIZATION_RESPONSE_HEADERS,
        payload: {
          ok: true,
          data: {
            ...responseContext,
            unchanged: false,
            records,
            excludedSavedIdentities,
          },
        },
      };
    } catch (error) {
      const ctx = isStartupReady() ? identityService.publicContext() : null;
      return sanitizeOrganizationError(error, ctx);
    }
  }

  function refreshAuthoritativeActivity(target, activityByKey) {
    if (!activityByKey || !activityByKey.has(target.key)) return;
    const liveActivity = identityService.currentActivityForTarget(target);
    const ref = activityByKey.get(target.key);
    ref.working = liveActivity.working;
    ref.pendingInput = liveActivity.pendingInput;
    ref.completionSerial = liveActivity.completionSerial;
    ref.activityAt = liveActivity.activityAt;
  }

  /**
   * Bounded single-target verification invoked inside the store lock on every
   * `PUT /api/session-organization` action or migration item. Never runs a full
   * history scan and never trusts cached hits alone.
   */
  async function verifyTargetForMutation(target, activityByKey) {
    if (target.kind === "transient") {
      const check = identityService.verifyLiveTransientTarget(target);
      if (!check.ok) {
        const code = sanitizeSafeCode(check.code, "STALE_IDENTITY");
        return {
          ok: false,
          statusCode: check.statusCode || 409,
          code,
          message: SAFE_ERROR_MESSAGES[code],
        };
      }
      refreshAuthoritativeActivity(target, activityByKey);
      return { ok: true };
    }

    if (identityService.hasPendingPromotionForTarget?.(target)) {
      return {
        ok: false,
        statusCode: 409,
        code: "TARGET_BUSY",
        message: SAFE_ERROR_MESSAGES.TARGET_BUSY,
      };
    }

    if (sessionHistory.hiddenPathKeys().has(target.pathKey)) {
      return {
        ok: false,
        statusCode: 409,
        code: "TARGET_UNAVAILABLE",
        message: SAFE_ERROR_MESSAGES.TARGET_UNAVAILABLE,
      };
    }

    const validation = await sessionHistory.validateTarget({
      sessionPath: target.path,
      sessionId: target.sessionId,
    });
    if (validation.status === "busy") {
      return {
        ok: false,
        statusCode: 409,
        code: "TARGET_BUSY",
        message: SAFE_ERROR_MESSAGES.TARGET_BUSY,
      };
    }
    if (!validation.ok || validation.id !== target.sessionId || validation.key !== target.pathKey) {
      // Treat hidden and unavailable uniformly so hidden sessions are never revealed.
      return {
        ok: false,
        statusCode: 409,
        code: "TARGET_UNAVAILABLE",
        message: SAFE_ERROR_MESSAGES.TARGET_UNAVAILABLE,
      };
    }
    if (identityService.hasPendingPromotionForTarget?.(target)) {
      return {
        ok: false,
        statusCode: 409,
        code: "TARGET_BUSY",
        message: SAFE_ERROR_MESSAGES.TARGET_BUSY,
      };
    }

    // Sample live activity immediately after all async verification completes so
    // Settle and migration marks see work, pending input, or completions that
    // started while waiting on disk validation under the store lock.
    refreshAuthoritativeActivity(target, activityByKey);
    return { ok: true };
  }

  /**
   * Synchronous final live guard invoked inside the store lock after all async
   * target verifications for a batch complete. Rechecks live identity guards
   * and samples authoritative server activity without performing disk I/O.
   */
  function recheckLiveTargetForMutation(target) {
    if (isWorkspaceSwitchInProgress()) {
      throw makeOrgHttpError(409, "WORKSPACE_SWITCH_IN_PROGRESS");
    }
    if (target.kind === "transient") {
      const check = identityService.verifyLiveTransientTarget(target);
      if (!check.ok) {
        const code = sanitizeSafeCode(check.code, "STALE_IDENTITY");
        return {
          ok: false,
          statusCode: check.statusCode || 409,
          code,
          message: SAFE_ERROR_MESSAGES[code],
        };
      }
      return { ok: true, activity: identityService.currentActivityForTarget(target) };
    }

    if (identityService.hasPendingPromotionForTarget?.(target)) {
      return {
        ok: false,
        statusCode: 409,
        code: "TARGET_BUSY",
        message: SAFE_ERROR_MESSAGES.TARGET_BUSY,
      };
    }

    if (sessionHistory.hiddenPathKeys().has(target.pathKey)) {
      return {
        ok: false,
        statusCode: 409,
        code: "TARGET_UNAVAILABLE",
        message: SAFE_ERROR_MESSAGES.TARGET_UNAVAILABLE,
      };
    }

    return { ok: true, activity: identityService.currentActivityForTarget(target) };
  }

  async function reconcilePendingPromotionsForTargets(targets) {
    if (typeof identityService.reconcilePendingForTargets === "function") {
      await identityService.reconcilePendingForTargets(targets).catch(() => {});
      return;
    }
    const seenTabs = new Set();
    for (const target of targets) {
      if (!target) continue;
      let liveTab = null;
      if (target.kind === "transient") {
        liveTab = identityService.findLiveTabByTransientToken(target.token);
      } else if (target.kind === "saved") {
        liveTab = identityService.findLiveTabPendingPromotionForSaved?.(target) || null;
      }
      if (liveTab && !seenTabs.has(liveTab)) {
        seenTabs.add(liveTab);
        await identityService.reconcileTabIdentity(liveTab).catch(() => {});
      }
    }
  }

  async function handlePut(req, rawText, rawBytes) {
    try {
      const contentType = String(req?.headers?.["content-type"] || "").split(";", 1)[0].trim().toLowerCase();
      if (contentType !== "application/json") {
        throw makeOrgHttpError(415, "UNSUPPORTED_MEDIA_TYPE");
      }
      if (!isStartupReady()) {
        throw makeOrgHttpError(503, "STARTUP_INCOMPLETE");
      }
      if (isWorkspaceSwitchInProgress()) {
        throw makeOrgHttpError(409, "WORKSPACE_SWITCH_IN_PROGRESS");
      }

      const measuredBytes = Number.isSafeInteger(rawBytes)
        ? rawBytes
        : Buffer.byteLength(String(rawText || ""), "utf8");
      if (measuredBytes > MAX_BATCH_BYTES) {
        throw makeOrgHttpError(413, "BATCH_LIMIT_EXCEEDED");
      }
      if (typeof rawText !== "string" || !rawText.trim()) {
        throw makeOrgHttpError(400, "INVALID_JSON");
      }
      let parsedBody;
      try {
        parsedBody = JSON.parse(rawText);
      } catch {
        throw makeOrgHttpError(400, "INVALID_JSON");
      }

      const validated = validatePutOrganizationBody(parsedBody, measuredBytes);

      const statusBefore = store.getStatus();
      if (statusBefore.readOnly) {
        const ctx = identityService.publicContext();
        return {
          statusCode: 503,
          headers: ORGANIZATION_RESPONSE_HEADERS,
          payload: {
            ok: false,
            error: SAFE_ERROR_MESSAGES.STORE_READ_ONLY,
            code: "STORE_READ_ONLY",
            data: { ...ctx, degradedErrorCode: ctx.errorCode || "STORE_DEGRADED" },
          },
        };
      }

      if (validated.mode === "actions") {
        await reconcilePendingPromotionsForTargets(validated.actions.map((item) => item.target));

        const actionsForStore = validated.actions.map((item) => ({
          action: item.action,
          target: sanitizeOrganizationTarget(item.target),
          expectedRevision: item.expectedRevision,
        }));

        const result = await identityService.withStoreWrite(() => store.applyActions({
          boot: validated.envelope.boot,
          catalogId: validated.envelope.catalogId,
          workspaceId: validated.envelope.workspaceId,
          activationGeneration: validated.envelope.activationGeneration,
          actions: actionsForStore,
          payloadBytes: measuredBytes,
          hiddenPathKeys: sessionHistory.hiddenPathKeys(),
          verifyTarget: (target) => verifyTargetForMutation(target),
          verifyLiveTarget: (target) => recheckLiveTargetForMutation(target),
        }));

        if (result.committed === true) {
          identityService.broadcastRevision(result.revision);
        }

        const context = identityService.publicContext();
        const sanitizedResults = (result.results || []).map(sanitizeActionItemResult);
        const data = {
          context,
          boot: context.boot,
          catalogId: context.catalogId,
          workspaceId: context.workspaceId,
          initialWorkspaceId: context.initialWorkspaceId,
          activationGeneration: context.activationGeneration,
          revision: result.revision,
          committed: Boolean(result.committed),
          partial: Boolean(result.partial),
          results: sanitizedResults,
        };

        if (!result.ok) {
          const firstFailure = sanitizedResults.find((item) => !item.ok);
          const summaryCode = firstFailure?.code && sanitizedResults.length === 1
            ? firstFailure.code
            : (result.statusCode === 507 ? "STORAGE_LIMIT_EXCEEDED" : "CONFLICT");
          return {
            statusCode: result.statusCode || 409,
            headers: ORGANIZATION_RESPONSE_HEADERS,
            payload: {
              ok: false,
              error: SAFE_ERROR_MESSAGES[summaryCode] || SAFE_ERROR_MESSAGES.CONFLICT,
              code: summaryCode,
              data,
            },
          };
        }

        return {
          statusCode: 200,
          headers: ORGANIZATION_RESPONSE_HEADERS,
          payload: { ok: true, data },
        };
      }

      // Legacy v1 fill-only migration import (`requireInitialWorkspace: true`).
      await reconcilePendingPromotionsForTargets(validated.items.map((item) => item.target));
      const itemsForStore = validated.items.map((item) => ({
        target: sanitizeOrganizationTarget(item.target),
        ...(item.place !== undefined ? { place: item.place } : {}),
        ...(item.pinned === true ? { pinned: true } : {}),
        ...(item.mark ? { mark: item.mark } : {}),
      }));

      const result = await identityService.withStoreWrite(() => store.applyMigrationBatch({
        boot: validated.envelope.boot,
        catalogId: validated.envelope.catalogId,
        workspaceId: validated.envelope.workspaceId,
        activationGeneration: validated.envelope.activationGeneration,
        items: itemsForStore,
        requireInitialWorkspace: true,
        hiddenPathKeys: sessionHistory.hiddenPathKeys(),
        verifyTarget: (target) => verifyTargetForMutation(target),
        verifyLiveTarget: (target) => recheckLiveTargetForMutation(target),
      }));

      if (result.committed === true) {
        identityService.broadcastRevision(result.revision);
      }

      const context = identityService.publicContext();
      const sanitizedResults = (result.results || []).map(sanitizeMigrationItemResult);
      const acknowledgedCount = sanitizedResults.filter((item) => item.acknowledged).length;
      return {
        statusCode: 200,
        headers: ORGANIZATION_RESPONSE_HEADERS,
        payload: {
          ok: true,
          data: {
            context,
            boot: context.boot,
            catalogId: context.catalogId,
            workspaceId: context.workspaceId,
            initialWorkspaceId: context.initialWorkspaceId,
            activationGeneration: context.activationGeneration,
            revision: result.revision,
            committed: Boolean(result.committed),
            partial: acknowledgedCount > 0 && acknowledgedCount < sanitizedResults.length,
            results: sanitizedResults,
          },
        },
      };
    } catch (error) {
      const ctx = isStartupReady() ? identityService.publicContext() : null;
      return sanitizeOrganizationError(error, ctx);
    }
  }

  return {
    handleGet,
    handlePut,
    filterSnapshotVisibility,
    verifyTargetForMutation,
  };
}
