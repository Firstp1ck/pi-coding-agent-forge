import { sessionPathKey } from "../session-actions.mjs";
import {
  issueTransientIdentity,
  normalizeSavedIdentity,
  transientIdentitiesMatch,
} from "./sidebar-identity.mjs";

const SAFE_ERROR_CODE_RE = /^[A-Z0-9_]{1,64}$/;
const MAX_CONVERSATION_KEY_LENGTH = 512;
const DEFAULT_MAX_PROMOTION_ATTEMPTS = 5;
const DEFAULT_PROMOTION_RETRY_COOLDOWN_MS = 5_000;
const MAX_DETACHED_PENDING_PROMOTIONS = 256;

function sanitizeErrorCode(code) {
  if (typeof code === "string" && SAFE_ERROR_CODE_RE.test(code)) return code;
  return "STORE_DEGRADED";
}

function positiveIntTimestamp(ms) {
  const value = Math.floor(Number(ms));
  return Number.isSafeInteger(value) && value > 0 ? value : 1;
}

function stripWireTarget(target) {
  if (!target) return null;
  if (target.kind === "saved") {
    return {
      kind: "saved",
      path: target.path,
      sessionId: target.sessionId,
    };
  }
  if (target.kind === "transient") {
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

function isIgnorableLifecycleStoreError(error) {
  const code = error?.code;
  return code === "STORE_READ_ONLY"
    || code === "STORE_SHUTTING_DOWN"
    || code === "STALE_WORKSPACE"
    || code === "STALE_ACTIVATION"
    || code === "STALE_BOOT"
    || code === "STALE_CATALOG"
    || code === "STORAGE_LIMIT_EXCEEDED"
    || code === "LOCK_TIMEOUT";
}

/**
 * Composable server-side service owning §5 verified live conversation identity
 * (transient generation, first-save promotion, supervisor rebind, in-place
 * replacement detachment) and §6 serialized activity wake coordination.
 *
 * Designed to be shared by HTTP organization routes and future lifecycle waves
 * (Close, Undo, deletion, workspace replacement, shutdown, and `/new`).
 */
export function createSidebarLiveIdentityService({
  store,
  sessionHistory,
  bootIdentity,
  getTabs = () => [],
  getTabById = () => null,
  tabSessionFile = () => undefined,
  tabSessionPathKeys = null,
  tabSessionId = () => null,
  tabIsClosing = (tab) => Boolean(tab?.closing),
  currentTabActivity = () => ({ working: false, pendingInput: false, completionSerial: 0, activityAt: null }),
  isWorkspaceSwitchInProgress = () => false,
  onOrganizationChanged = () => {},
  onFirstSave = () => {},
  onScheduleSupervisorMetadata = () => {},
  now = Date.now,
  maxPromotionAttempts = DEFAULT_MAX_PROMOTION_ATTEMPTS,
  promotionRetryCooldownMs = DEFAULT_PROMOTION_RETRY_COOLDOWN_MS,
} = {}) {
  if (!store) throw new TypeError("store is required");
  if (!sessionHistory) throw new TypeError("sessionHistory is required");
  if (typeof bootIdentity !== "string" || !bootIdentity) throw new TypeError("bootIdentity is required");

  const promotionAttemptLimit = Number.isSafeInteger(maxPromotionAttempts) && maxPromotionAttempts >= 1
    ? maxPromotionAttempts
    : DEFAULT_MAX_PROMOTION_ATTEMPTS;
  const retryCooldownMs = Number.isFinite(promotionRetryCooldownMs) && promotionRetryCooldownMs >= 0
    ? promotionRetryCooldownMs
    : DEFAULT_PROMOTION_RETRY_COOLDOWN_MS;

  const identities = new WeakMap();
  const detachedPendingPromotions = new Map();
  let pendingStartupRebind = null;
  let activeStartupRebindRetry = null;
  let inFlightStoreWrites = 0;
  let cachedSettledRevision = -1;
  let cachedSettledKeys = new Set();
  let lastSourceNamed = {
    workspaceId: null,
    revisionId: null,
    loadedRevisionId: null,
    loadedOriginActivationGeneration: null,
  };

  function getCurrentActivation() {
    const status = store.getStatus();
    return {
      boot: status.boot,
      catalogId: status.catalogId,
      workspaceId: status.workspaceId,
      initialWorkspaceId: status.initialWorkspaceId,
      activationGeneration: status.activationGeneration,
    };
  }

  function publicContext() {
    const status = store.getStatus();
    if (!status.readOnly) {
      // Passing sinceRevision === status.revision takes the O(1) unchanged path
      // in the store without cloning records or recomputing workspace exclusions.
      const light = store.getSnapshot({ sinceRevision: status.revision });
      lastSourceNamed = {
        workspaceId: light.sourceNamedWorkspaceId ?? null,
        revisionId: light.sourceNamedRevisionId ?? null,
        loadedRevisionId: light.loadedRevisionId ?? null,
        loadedOriginActivationGeneration: Number.isSafeInteger(light.loadedOriginActivationGeneration) && light.loadedOriginActivationGeneration >= 1
          ? light.loadedOriginActivationGeneration
          : null,
      };
    }
    return {
      boot: status.boot,
      catalogId: status.catalogId,
      workspaceId: status.workspaceId,
      initialWorkspaceId: status.initialWorkspaceId,
      activationGeneration: status.activationGeneration,
      revision: status.revision,
      status: status.readOnly ? "degraded" : "ready",
      readOnly: Boolean(status.readOnly),
      errorCode: status.readOnly ? sanitizeErrorCode(status.errorCode) : null,
      sourceNamedWorkspaceId: lastSourceNamed.workspaceId,
      sourceNamedRevisionId: lastSourceNamed.revisionId,
      loadedRevisionId: lastSourceNamed.loadedRevisionId,
      loadedOriginActivationGeneration: lastSourceNamed.loadedOriginActivationGeneration,
    };
  }

  function automaticDraftSummary() {
    return typeof store.getAutomaticDraftSummary === "function"
      ? store.getAutomaticDraftSummary()
      : null;
  }

  function refreshSettledCacheIfNeeded() {
    const status = store.getStatus();
    if (cachedSettledRevision === status.revision) return;
    const snap = store.getSnapshot({ hiddenPathKeys: new Set() });
    const next = new Set();
    if (Array.isArray(snap.records)) {
      for (const record of snap.records) {
        if (record?.place !== "settled") continue;
        if (record.kind === "saved" && record.sessionId && record.pathKey) {
          next.add(`saved:${record.sessionId}\u0000${record.pathKey}`);
        } else if (record.kind === "transient" && record.token) {
          next.add(`transient:${record.token}`);
        }
      }
    }
    cachedSettledKeys = next;
    cachedSettledRevision = status.revision;
  }

  function isKeySettledInCache(key) {
    if (!key) return false;
    refreshSettledCacheIfNeeded();
    return cachedSettledKeys.has(key);
  }

  function broadcastRevision(revision, { reason = null } = {}) {
    const status = store.getStatus();
    const effectiveRevision = Number.isSafeInteger(revision) ? revision : status.revision;
    cachedSettledRevision = -1;
    const safeReason = reason === "activity_wake" ? "activity_wake" : null;
    onOrganizationChanged({
      type: "webui_session_organization_changed",
      boot: status.boot,
      catalogId: status.catalogId,
      workspaceId: status.workspaceId,
      activationGeneration: status.activationGeneration,
      revision: effectiveRevision,
      ...(safeReason ? { reason: safeReason } : {}),
    });
  }

  async function withStoreWrite(fn) {
    inFlightStoreWrites += 1;
    try {
      return await fn();
    } finally {
      inFlightStoreWrites -= 1;
      cachedSettledRevision = -1;
    }
  }

  function initTabIdentity(tab, {
    restoredConversationKey = null,
    restoredGeneration = 1,
    verifiedSaved = null,
    preserveUndecided = false,
  } = {}) {
    if (!tab || typeof tab !== "object") return null;
    const generation = Number.isSafeInteger(restoredGeneration) && restoredGeneration >= 1 ? restoredGeneration : 1;
    const cleanedKey = typeof restoredConversationKey === "string"
      && restoredConversationKey.trim().length > 0
      && restoredConversationKey.trim().length <= MAX_CONVERSATION_KEY_LENGTH
      ? restoredConversationKey.trim()
      : undefined;
    const createdAt = typeof tab.createdAt === "string" && tab.createdAt.trim()
      ? tab.createdAt.trim()
      : new Date(now()).toISOString();
    const transient = issueTransientIdentity({
      boot: bootIdentity,
      tabId: tab.id,
      createdAt,
      generation,
      ...(cleanedKey ? { token: cleanedKey } : {}),
    });
    const saved = verifiedSaved
      ? normalizeSavedIdentity({
          kind: "saved",
          path: verifiedSaved.path,
          sessionId: verifiedSaved.sessionId,
        })
      : null;

    const state = {
      generation,
      transient,
      saved,
      promotedFromToken: saved && cleanedKey ? cleanedKey : null,
      pendingPromotion: null,
      firstSaveNotified: Boolean(saved),
      savedFileObservedAbsent: false,
      savedAbsentEpoch: 0,
      unresolved: false,
      replacementInFlight: false,
      replacedSavedKey: null,
      hadConversationKey: Boolean(cleanedKey),
      preserveUndecided: Boolean(preserveUndecided),
      activation: getCurrentActivation(),
      activityAt: positiveIntTimestamp(now()),
      queue: Promise.resolve(),
      activeReconcile: null,
      queuedReconcile: null,
    };
    identities.set(tab, state);
    return state;
  }

  function ensureTabIdentity(tab) {
    if (!tab || typeof tab !== "object") return null;
    let state = identities.get(tab);
    if (!state) state = initTabIdentity(tab);
    return state;
  }

  function internalTargetForTab(tab) {
    const state = ensureTabIdentity(tab);
    if (!state || state.unresolved) return null;
    return state.saved || state.transient;
  }

  function targetForTab(tab) {
    return stripWireTarget(internalTargetForTab(tab));
  }

  function promotedFromTokenForTab(tab) {
    const state = identities.get(tab);
    if (!state || state.unresolved || !state.saved || !state.promotedFromToken) return null;
    return state.promotedFromToken;
  }

  /**
   * Returns metadata fields safe for the RPC supervisor (never uses a key
   * containing `token`, which `RPC_SUPERVISOR_SECRET_KEY` strips).
   */
  function supervisorMetadataFields(tab) {
    const state = ensureTabIdentity(tab);
    if (!state) return {};
    return {
      conversationKey: state.transient.token,
      conversationGeneration: state.generation,
    };
  }

  function currentActivityForTab(tab) {
    const state = identities.get(tab);
    const raw = currentTabActivity(tab) || {};
    const parsedAt = Number.isSafeInteger(raw.activityAt) && raw.activityAt > 0
      ? raw.activityAt
      : (state?.activityAt || positiveIntTimestamp(now()));
    return {
      working: raw.working === true,
      pendingInput: raw.pendingInput === true,
      completionSerial: Number.isSafeInteger(raw.completionSerial) && raw.completionSerial >= 0
        ? raw.completionSerial
        : 0,
      activityAt: parsedAt,
    };
  }

  function findLiveTabForTarget(target) {
    if (!target) return null;
    for (const tab of getTabs()) {
      if (!tab || tabIsClosing(tab)) continue;
      const current = internalTargetForTab(tab);
      if (!current) continue;
      if (target.kind === "transient") {
        if (current.kind === "transient" && transientIdentitiesMatch(current, target)) {
          return tab;
        }
      } else if (target.kind === "saved") {
        if (current.kind === "saved"
          && current.pathKey === target.pathKey
          && current.sessionId === target.sessionId) {
          return tab;
        }
      }
    }
    return null;
  }

  function findLiveTabByTransientToken(token) {
    if (typeof token !== "string" || !token) return null;
    for (const tab of getTabs()) {
      if (!tab || tabIsClosing(tab)) continue;
      const state = identities.get(tab);
      if (state?.transient?.token === token) return tab;
    }
    return null;
  }

  function activationsMatch(a, b) {
    return Boolean(a && b)
      && a.boot === b.boot
      && a.catalogId === b.catalogId
      && a.workspaceId === b.workspaceId
      && a.activationGeneration === b.activationGeneration;
  }

  function hasTransientRecordInStore(token) {
    if (!token) return false;
    const snap = store.getSnapshot({ hiddenPathKeys: new Set() });
    return Array.isArray(snap.records)
      && snap.records.some((record) => record?.kind === "transient" && record.token === token);
  }

  function hasOldBootTransientsInStore() {
    const snap = store.getSnapshot({ hiddenPathKeys: new Set() });
    return Array.isArray(snap.records)
      && snap.records.some((record) => record?.kind === "transient" && record.boot !== bootIdentity);
  }

  function isRetryDeferredByCooldown(pending, force = false) {
    if (!pending || force || pending.attempts < promotionAttemptLimit) return false;
    const elapsed = now() - pending.lastAttemptAt;
    return elapsed >= 0 && elapsed < retryCooldownMs;
  }

  async function validateSavedFile(file, sessionId) {
    if (!file || !sessionId) return null;
    const validation = await sessionHistory.validateTarget({ sessionPath: file, sessionId }).catch(() => null);
    if (!validation || (validation.ok !== true && validation.status !== "hidden")) return null;
    return normalizeSavedIdentity({
      kind: "saved",
      path: validation.path,
      sessionId: validation.id,
    });
  }

  function rememberDetachedPendingPromotion(entry) {
    const token = entry?.transient?.token;
    if (!token) return;
    if (detachedPendingPromotions.has(token)) detachedPendingPromotions.delete(token);
    detachedPendingPromotions.set(token, entry);
    while (detachedPendingPromotions.size > MAX_DETACHED_PENDING_PROMOTIONS) {
      detachedPendingPromotions.delete(detachedPendingPromotions.keys().next().value);
    }
  }

  function pruneStaleDetachedPromotions(currentActivation = getCurrentActivation()) {
    for (const [token, entry] of detachedPendingPromotions) {
      if (
        !entry
        || !activationsMatch(entry.activation, currentActivation)
        || entry.transient?.generation !== entry.generation
      ) {
        detachedPendingPromotions.delete(token);
      }
    }
  }

  function pruneStaleStartupRebind(currentActivation = getCurrentActivation()) {
    if (!pendingStartupRebind) return false;
    if (!activationsMatch(pendingStartupRebind.activation, currentActivation)) {
      pendingStartupRebind = null;
      return false;
    }
    return true;
  }

  function findPendingStartupRebindEntryForTab(tab, currentActivation = getCurrentActivation()) {
    if (!tab || !pruneStaleStartupRebind(currentActivation)) return null;
    const state = identities.get(tab);
    if (!state) return null;
    const entry = pendingStartupRebind.entries.get(state.transient.token);
    if (!entry || entry.discarded || entry.detachedFromTab) return null;
    if (entry.tab !== tab || entry.generation !== state.generation) return null;
    if (!activationsMatch(state.activation, pendingStartupRebind.activation)) return null;
    return entry;
  }

  function hasPendingStartupRebindForTarget(target, currentActivation = getCurrentActivation()) {
    if (!target || !pruneStaleStartupRebind(currentActivation)) return false;
    if (target.kind === "transient") {
      const entry = pendingStartupRebind.entries.get(target.token);
      if (!entry || entry.discarded || entry.detachedFromTab) return false;
      return entry.generation === target.generation;
    }
    if (target.kind === "saved") {
      for (const entry of pendingStartupRebind.entries.values()) {
        if (entry.discarded) continue;
        if (
          entry.saved
          && entry.saved.pathKey === target.pathKey
          && entry.saved.sessionId === target.sessionId
        ) {
          return true;
        }
        if (!entry.detachedFromTab && entry.tab && !tabIsClosing(entry.tab) && getTabById(entry.tab.id) === entry.tab) {
          const file = tabSessionFile(entry.tab);
          const sid = tabSessionId(entry.tab);
          if (file && sid === target.sessionId && sessionPathKey(file) === target.pathKey) {
            return true;
          }
        }
      }
    }
    return false;
  }

  function notifyFirstSaveOnce(tab, state, savedTarget) {
    if (state.firstSaveNotified) return;
    state.firstSaveNotified = true;
    onFirstSave(tab, stripWireTarget(savedTarget));
  }

  /**
   * Marks an already-saved tab's file as observed absent so the next
   * reconciliation performs bounded path+ID verification and notifies once if
   * the exact same conversation file reappears. No-op for unsaved tabs.
   */
  function noteTabSavedFileAbsent(tab, file = null) {
    if (!tab || typeof tab !== "object" || tabIsClosing(tab) || getTabById(tab.id) !== tab) return false;
    const state = identities.get(tab);
    if (!state || !state.saved || state.unresolved || state.replacementInFlight) return false;
    const targetFile = file || tabSessionFile(tab);
    const key = targetFile ? sessionPathKey(targetFile) : "";
    if (!key || key !== state.saved.pathKey) return false;
    const currentFile = tabSessionFile(tab);
    if (currentFile && sessionPathKey(currentFile) !== state.saved.pathKey) return false;
    state.savedFileObservedAbsent = true;
    state.savedAbsentEpoch += 1;
    return true;
  }

  function isSavedFileObservedAbsent(tab, file = null) {
    if (!tab || typeof tab !== "object" || tabIsClosing(tab) || getTabById(tab.id) !== tab) return false;
    const state = identities.get(tab);
    if (!state || !state.saved || state.unresolved || state.replacementInFlight || !state.savedFileObservedAbsent) {
      return false;
    }
    if (!file) return true;
    const key = sessionPathKey(file);
    return Boolean(key && key === state.saved.pathKey);
  }

  function matchesCurrentRpcIdentity(tab, savedTarget) {
    if (!tab || !savedTarget) return false;
    const currentFile = tabSessionFile(tab);
    const currentKey = currentFile ? sessionPathKey(currentFile) : "";
    if (currentKey && currentKey !== savedTarget.pathKey) return false;
    const currentRpcId = tabSessionId(tab);
    if (currentRpcId && currentRpcId !== savedTarget.sessionId) return false;
    return true;
  }

  function isPendingPromotionCurrent(tab, state, currentActivation = getCurrentActivation()) {
    const pending = state?.pendingPromotion;
    if (!pending) return false;
    if (tabIsClosing(tab) || getTabById(tab.id) !== tab) return false;
    if (state.saved || state.unresolved || state.replacementInFlight) return false;
    if (state.generation !== pending.generation) return false;
    if (!transientIdentitiesMatch(state.transient, pending.transient)) return false;
    if (!activationsMatch(state.activation, pending.activation)) return false;
    if (!activationsMatch(currentActivation, pending.activation)) return false;
    if (!matchesCurrentRpcIdentity(tab, pending.saved)) return false;
    return true;
  }

  function findLiveTabPendingPromotionForSaved(target) {
    if (!target || target.kind !== "saved") return null;
    const currentActivation = getCurrentActivation();
    for (const tab of getTabs()) {
      if (!tab || tabIsClosing(tab)) continue;
      const state = identities.get(tab);
      if (!state || state.saved || state.unresolved || state.replacementInFlight) continue;
      if (state.pendingPromotion) {
        if (!isPendingPromotionCurrent(tab, state, currentActivation)) {
          state.pendingPromotion = null;
        } else if (
          state.pendingPromotion.saved.pathKey === target.pathKey
          && state.pendingPromotion.saved.sessionId === target.sessionId
        ) {
          return tab;
        }
      }
      if (!activationsMatch(state.activation, currentActivation)) continue;
      const file = tabSessionFile(tab);
      const sid = tabSessionId(tab);
      if (file && sid === target.sessionId && sessionPathKey(file) === target.pathKey) {
        return tab;
      }
    }
    return null;
  }

  function hasPendingPromotionForTarget(target) {
    if (!target) return false;
    const currentActivation = getCurrentActivation();
    pruneStaleDetachedPromotions(currentActivation);
    if (target.kind === "saved") {
      for (const entry of detachedPendingPromotions.values()) {
        if (entry.saved.pathKey === target.pathKey && entry.saved.sessionId === target.sessionId) {
          return true;
        }
      }
    }
    if (hasPendingStartupRebindForTarget(target, currentActivation)) {
      return true;
    }
    for (const tab of getTabs()) {
      if (!tab || tabIsClosing(tab)) continue;
      const state = identities.get(tab);
      if (!state?.pendingPromotion) continue;
      if (!isPendingPromotionCurrent(tab, state, currentActivation)) {
        state.pendingPromotion = null;
        continue;
      }
      if (target.kind === "transient" && transientIdentitiesMatch(state.pendingPromotion.transient, target)) {
        return true;
      }
      if (
        target.kind === "saved"
        && state.pendingPromotion.saved.pathKey === target.pathKey
        && state.pendingPromotion.saved.sessionId === target.sessionId
      ) {
        return true;
      }
    }
    return false;
  }

  function currentActivityForTarget(target) {
    const tab = findLiveTabForTarget(target)
      || (target?.kind === "saved" ? findLiveTabPendingPromotionForSaved(target) : null);
    if (!tab) {
      return {
        working: false,
        pendingInput: false,
        completionSerial: 0,
        activityAt: null,
      };
    }
    return currentActivityForTab(tab);
  }

  function verifyLiveTransientTarget(target) {
    if (!target || target.kind !== "transient") {
      return { ok: false, statusCode: 409, code: "STALE_IDENTITY", message: "Conversation identity is no longer active; refresh sidebar state." };
    }
    const tab = findLiveTabForTarget(target);
    if (!tab) {
      return { ok: false, statusCode: 409, code: "STALE_IDENTITY", message: "Conversation identity is no longer active; refresh sidebar state." };
    }
    const currentActivation = getCurrentActivation();
    const state = identities.get(tab);
    if (state && !activationsMatch(state.activation, currentActivation)) {
      state.pendingPromotion = null;
      return { ok: false, statusCode: 409, code: "STALE_IDENTITY", message: "Conversation identity is no longer active; refresh sidebar state." };
    }
    if (state?.replacementInFlight) {
      return { ok: false, statusCode: 409, code: "TARGET_BUSY", message: "This conversation is being changed. Refresh and try again." };
    }
    if (findPendingStartupRebindEntryForTab(tab, currentActivation)) {
      return { ok: false, statusCode: 409, code: "TARGET_BUSY", message: "This conversation is being changed. Refresh and try again." };
    }
    if (state?.pendingPromotion) {
      if (isPendingPromotionCurrent(tab, state, currentActivation)) {
        return { ok: false, statusCode: 409, code: "TARGET_BUSY", message: "This conversation is being changed. Refresh and try again." };
      }
      state.pendingPromotion = null;
    }
    return { ok: true, tab };
  }

  async function retryDetachedPendingPromotion(token, { force = false } = {}) {
    const currentActivation = getCurrentActivation();
    pruneStaleDetachedPromotions(currentActivation);
    const entry = detachedPendingPromotions.get(token);
    if (!entry) return { ok: true, promoted: false, pending: false };
    if (store.getStatus().readOnly) {
      if (!hasTransientRecordInStore(entry.transient.token)) {
        detachedPendingPromotions.delete(token);
        return { ok: true, promoted: false, pending: false };
      }
      entry.lastErrorCode = "STORE_READ_ONLY";
      return { ok: false, promoted: false, pending: true, retryDeferred: true, code: "STORE_READ_ONLY" };
    }
    if (isRetryDeferredByCooldown(entry, force)) {
      return { ok: false, promoted: false, pending: true, retryDeferred: true, code: entry.lastErrorCode };
    }
    try {
      const res = await withStoreWrite(() => store.promoteTransientToSaved({
        transient: entry.transient,
        saved: entry.saved,
        workspaceId: entry.activation.workspaceId,
        activationGeneration: entry.activation.activationGeneration,
      }));
      detachedPendingPromotions.delete(token);
      if (res?.promoted) {
        broadcastRevision(res.revision);
      }
      return { ok: true, promoted: Boolean(res?.promoted), pending: false };
    } catch (error) {
      if (
        error?.code === "STALE_WORKSPACE"
        || error?.code === "STALE_ACTIVATION"
        || error?.code === "STALE_IDENTITY"
      ) {
        detachedPendingPromotions.delete(token);
        return { ok: false, promoted: false, pending: false, code: error.code };
      }
      if (error?.code === "STORE_READ_ONLY") {
        if (!hasTransientRecordInStore(entry.transient.token)) {
          detachedPendingPromotions.delete(token);
          return { ok: true, promoted: false, pending: false };
        }
        entry.attempts += 1;
        entry.lastAttemptAt = now();
        entry.lastErrorCode = "STORE_READ_ONLY";
        return { ok: false, promoted: false, pending: true, code: "STORE_READ_ONLY" };
      }
      if (isIgnorableLifecycleStoreError(error)) {
        entry.attempts += 1;
        entry.lastAttemptAt = now();
        entry.lastErrorCode = error.code;
        return { ok: false, promoted: false, pending: true, code: error.code };
      }
      throw error;
    }
  }

  async function flushDetachedPendingPromotions({ force = false, targets = null } = {}) {
    pruneStaleDetachedPromotions();
    if (detachedPendingPromotions.size === 0) return;
    const tokens = [];
    if (Array.isArray(targets)) {
      for (const target of targets) {
        if (!target) continue;
        if (target.kind === "transient" && detachedPendingPromotions.has(target.token)) {
          tokens.push(target.token);
        } else if (target.kind === "saved") {
          for (const [token, entry] of detachedPendingPromotions) {
            if (entry.saved.pathKey === target.pathKey && entry.saved.sessionId === target.sessionId) {
              tokens.push(token);
            }
          }
        }
      }
    } else {
      tokens.push(...detachedPendingPromotions.keys());
    }
    const seen = new Set();
    for (const token of tokens) {
      if (seen.has(token)) continue;
      seen.add(token);
      await retryDetachedPendingPromotion(token, { force }).catch(() => {});
    }
  }

  async function runRetryPendingStartupRebind({ force = false } = {}) {
    if (!pendingStartupRebind) return { ok: true, pending: false };
    const pending = pendingStartupRebind;
    const currentActivation = getCurrentActivation();
    if (!activationsMatch(pending.activation, currentActivation)) {
      pendingStartupRebind = null;
      return { ok: false, pending: false, reason: "stale_activation" };
    }

    const applySavedStatesToLiveTabs = () => {
      const activationNow = getCurrentActivation();
      for (const entry of pending.entries.values()) {
        if (entry.discarded || entry.detachedFromTab || !entry.tab) continue;
        const st = identities.get(entry.tab);
        if (
          !st
          || tabIsClosing(entry.tab)
          || getTabById(entry.tab.id) !== entry.tab
          || st.generation !== entry.generation
          || st.transient.token !== entry.token
          || st.replacementInFlight
          || st.unresolved
          || !activationsMatch(st.activation, pending.activation)
          || !activationsMatch(activationNow, pending.activation)
        ) {
          continue;
        }
        if (entry.saved) {
          st.saved = entry.saved;
          st.pendingPromotion = null;
          st.savedFileObservedAbsent = false;
          st.unresolved = false;
          if (entry.savedAtStartup) {
            st.firstSaveNotified = true;
          } else {
            notifyFirstSaveOnce(entry.tab, st, entry.saved);
          }
        }
        onScheduleSupervisorMetadata(entry.tab);
      }
    };

    if (store.getStatus().readOnly) {
      const hasRelevantTransient = hasOldBootTransientsInStore()
        || [...pending.entries.values()].some((entry) => !entry.discarded && hasTransientRecordInStore(entry.token));
      if (!hasRelevantTransient) {
        applySavedStatesToLiveTabs();
        if (pendingStartupRebind === pending) pendingStartupRebind = null;
        return { ok: true, pending: false };
      }
      pending.lastErrorCode = "STORE_READ_ONLY";
      return { ok: false, pending: true, retryDeferred: true, code: "STORE_READ_ONLY" };
    }

    if (isRetryDeferredByCooldown(pending, force)) {
      return { ok: false, pending: true, retryDeferred: true, code: pending.lastErrorCode };
    }

    const bindings = [];
    let anyReplacementInFlight = false;
    for (const entry of pending.entries.values()) {
      if (entry.discarded) continue;
      const st = entry.tab ? identities.get(entry.tab) : null;
      const liveSameGen = Boolean(
        entry.tab
        && st
        && !tabIsClosing(entry.tab)
        && getTabById(entry.tab.id) === entry.tab
        && st.generation === entry.generation
        && st.transient.token === entry.token
        && !st.unresolved
        && activationsMatch(st.activation, pending.activation),
      );
      if (liveSameGen && st.replacementInFlight) {
        anyReplacementInFlight = true;
      }
      if (!entry.detachedFromTab && !entry.saved && liveSameGen && !st.replacementInFlight) {
        const file = tabSessionFile(entry.tab);
        const sid = tabSessionId(entry.tab);
        const verified = await validateSavedFile(file, sid);
        if (pendingStartupRebind !== pending || !activationsMatch(getCurrentActivation(), pending.activation)) {
          if (pendingStartupRebind === pending) pendingStartupRebind = null;
          return { ok: false, pending: false, reason: "stale_activation" };
        }
        if (
          verified
          && !tabIsClosing(entry.tab)
          && getTabById(entry.tab.id) === entry.tab
          && st.generation === entry.generation
          && !st.replacementInFlight
          && !st.unresolved
          && tabSessionFile(entry.tab) === file
          && tabSessionId(entry.tab) === sid
        ) {
          entry.saved = verified;
        }
      }

      if (entry.saved) {
        bindings.push({
          token: entry.token,
          expectedGeneration: entry.generation,
          saved: {
            kind: "saved",
            path: entry.saved.path,
            sessionId: entry.saved.sessionId,
          },
        });
      } else if (liveSameGen) {
        bindings.push({
          token: entry.token,
          tabId: entry.tab.id,
          createdAt: st.transient.createdAt,
          generation: entry.generation,
          expectedGeneration: entry.generation,
        });
      } else {
        entry.discarded = true;
      }
    }

    if (pendingStartupRebind !== pending || !activationsMatch(getCurrentActivation(), pending.activation)) {
      if (pendingStartupRebind === pending) pendingStartupRebind = null;
      return { ok: false, pending: false, reason: "stale_activation" };
    }

    let result;
    try {
      result = await withStoreWrite(() => store.rebindRetainedTabs({
        bindings,
        dropUnmatchedTransients: pending.dropUnmatchedTransients && !anyReplacementInFlight,
        workspaceId: pending.activation.workspaceId,
        activationGeneration: pending.activation.activationGeneration,
      }));
    } catch (error) {
      if (error?.code === "STALE_WORKSPACE" || error?.code === "STALE_ACTIVATION") {
        if (pendingStartupRebind === pending) pendingStartupRebind = null;
        return { ok: false, pending: false, reason: "stale_activation", code: error.code };
      }
      if (error?.code === "STORE_READ_ONLY") {
        pending.attempts += 1;
        pending.lastAttemptAt = now();
        pending.lastErrorCode = "STORE_READ_ONLY";
        const hasRelevantTransient = hasOldBootTransientsInStore()
          || [...pending.entries.values()].some((entry) => !entry.discarded && hasTransientRecordInStore(entry.token));
        if (!hasRelevantTransient) {
          applySavedStatesToLiveTabs();
          if (pendingStartupRebind === pending) pendingStartupRebind = null;
          return { ok: true, pending: false };
        }
        return { ok: false, pending: true, code: "STORE_READ_ONLY" };
      }
      if (isIgnorableLifecycleStoreError(error)) {
        pending.attempts += 1;
        pending.lastAttemptAt = now();
        pending.lastErrorCode = error.code;
        return { ok: false, pending: true, code: error.code };
      }
      throw error;
    }

    if (pendingStartupRebind === pending && !anyReplacementInFlight) {
      pendingStartupRebind = null;
    }
    applySavedStatesToLiveTabs();
    if (result && (result.rebound.length > 0 || result.promoted.length > 0 || result.dropped.length > 0)) {
      broadcastRevision(result.revision);
    }
    return { ok: true, pending: Boolean(pendingStartupRebind), result };
  }

  async function retryPendingStartupRebind({ force = false } = {}) {
    if (activeStartupRebindRetry) {
      const prev = await activeStartupRebindRetry;
      if (!force || !pendingStartupRebind) return prev;
    }
    const run = runRetryPendingStartupRebind({ force }).finally(() => {
      if (activeStartupRebindRetry === run) activeStartupRebindRetry = null;
    });
    activeStartupRebindRetry = run;
    return run;
  }

  async function reconcilePendingForTargets(targets = []) {
    if (!Array.isArray(targets) || targets.length === 0) return;
    const currentActivation = getCurrentActivation();
    let startupRetryAttempted = false;
    if (pruneStaleStartupRebind(currentActivation)) {
      const matchesStartup = targets.some((target) => hasPendingStartupRebindForTarget(target, currentActivation));
      if (matchesStartup) {
        startupRetryAttempted = true;
        await retryPendingStartupRebind().catch(() => {});
      }
    }
    await flushDetachedPendingPromotions({ targets });
    const seenTabs = new Set();
    for (const target of targets) {
      if (!target) continue;
      let liveTab = null;
      if (target.kind === "transient") {
        liveTab = findLiveTabByTransientToken(target.token);
      } else if (target.kind === "saved") {
        liveTab = findLiveTabPendingPromotionForSaved(target);
      }
      if (!liveTab || seenTabs.has(liveTab)) continue;
      // Avoid burning a second startup-rebind retry attempt in the same request.
      if (startupRetryAttempted && findPendingStartupRebindEntryForTab(liveTab, getCurrentActivation())) {
        continue;
      }
      seenTabs.add(liveTab);
      await reconcileTabIdentity(liveTab).catch(() => {});
    }
  }

  function enqueueTabWork(tab, task) {
    const state = ensureTabIdentity(tab);
    if (!state) return Promise.resolve(null);
    const run = state.queue.catch(() => {}).then(task);
    state.queue = run.catch(() => {});
    return run;
  }

  async function awaitTabPendingWork(tab) {
    const state = identities.get(tab);
    if (!state) return;
    await state.queue.catch(() => {});
  }

  /**
   * Verifies whether an unsaved live tab has persisted its first valid session
   * file on disk and atomically promotes its transient record to the verified
   * durable saved identity. Keeps promotion pending and retriable until
   * persisted so transient store failures never split tab and snapshot state.
   */
  async function runReconcileTabIdentity(tab, { forceValidate = false } = {}) {
    const state = ensureTabIdentity(tab);
    if (!state || tabIsClosing(tab) || getTabById(tab.id) !== tab) {
      if (state) state.pendingPromotion = null;
      return { ok: false, promoted: false, reason: "closed" };
    }
    if (state.replacementInFlight || state.unresolved) {
      return {
        ok: true,
        promoted: false,
        reason: state.unresolved ? "unresolved" : "replacement_in_flight",
      };
    }
    const currentActivation = getCurrentActivation();
    if (!activationsMatch(state.activation, currentActivation)) {
      state.pendingPromotion = null;
      pruneStaleStartupRebind(currentActivation);
      pruneStaleDetachedPromotions(currentActivation);
      return { ok: false, promoted: false, reason: "stale_activation" };
    }
    if (state.pendingPromotion && !isPendingPromotionCurrent(tab, state, currentActivation)) {
      state.pendingPromotion = null;
    }

    if (detachedPendingPromotions.size > 0) {
      await flushDetachedPendingPromotions({ force: forceValidate });
    }

    const startupEntry = findPendingStartupRebindEntryForTab(tab, currentActivation);
    if (startupEntry) {
      const retryRes = await retryPendingStartupRebind({ force: forceValidate });
      if (retryRes.pending) {
        if (store.getStatus().readOnly && !startupEntry.saved) {
          const verified = await validateSavedFile(tabSessionFile(tab), tabSessionId(tab));
          if (verified) {
            startupEntry.saved = verified;
            notifyFirstSaveOnce(tab, state, verified);
          }
        }
        return {
          ok: false,
          promoted: false,
          pending: true,
          ...(retryRes.retryDeferred ? { retryDeferred: true } : {}),
          code: retryRes.code,
          target: targetForTab(tab),
        };
      }
      if (!retryRes.ok) {
        return {
          ok: false,
          promoted: false,
          reason: retryRes.reason || "rebind_failed",
          ...(retryRes.code ? { code: retryRes.code } : {}),
        };
      }
      if (state.saved) {
        return {
          ok: true,
          promoted: Boolean(retryRes.result?.promoted?.includes(startupEntry.token)),
          target: stripWireTarget(state.saved),
        };
      }
    } else if (
      pruneStaleStartupRebind(currentActivation)
      && [...pendingStartupRebind.entries.values()].some((entry) => !entry.discarded && entry.detachedFromTab)
    ) {
      await retryPendingStartupRebind({ force: forceValidate }).catch(() => {});
    }

    const file = tabSessionFile(tab);
    const sessionId = tabSessionId(tab);
    if (!file || !sessionId) {
      return { ok: true, promoted: false, pending: Boolean(state.pendingPromotion), target: targetForTab(tab) };
    }
    if (state.saved) {
      const currentKey = sessionPathKey(file);
      if (!currentKey || currentKey !== state.saved.pathKey || sessionId !== state.saved.sessionId) {
        return { ok: false, promoted: false, reason: "identity_mismatch", code: "IDENTITY_MISMATCH" };
      }
      if (!state.pendingPromotion && !forceValidate && !state.savedFileObservedAbsent) {
        return { ok: true, promoted: false, target: stripWireTarget(state.saved) };
      }
    }

    if (state.pendingPromotion && !forceValidate) {
      const pending = state.pendingPromotion;
      const currentKey = sessionPathKey(file);
      const sameCandidate = currentKey === pending.saved.pathKey && sessionId === pending.saved.sessionId;
      if (sameCandidate && store.getStatus().readOnly && pending.lastErrorCode === "STORE_READ_ONLY") {
        return {
          ok: false,
          promoted: false,
          pending: true,
          retryDeferred: true,
          code: "STORE_READ_ONLY",
          target: targetForTab(tab),
        };
      }
      if (sameCandidate && isRetryDeferredByCooldown(pending, false)) {
        return {
          ok: false,
          promoted: false,
          pending: true,
          retryDeferred: true,
          code: pending.lastErrorCode,
          target: targetForTab(tab),
        };
      }
    }

    const genBefore = state.generation;
    const transientBefore = state.transient;
    const activationBefore = currentActivation;
    const observedAbsentBefore = Boolean(state.saved && state.savedFileObservedAbsent);
    const absentEpochBefore = state.savedAbsentEpoch;
    const validation = await sessionHistory.validateTarget({
      sessionPath: file,
      sessionId,
    });
    if (!validation || (validation.ok !== true && validation.status !== "hidden")) {
      return { ok: true, promoted: false, pending: Boolean(state.pendingPromotion), target: targetForTab(tab) };
    }
    if (
      tabIsClosing(tab)
      || getTabById(tab.id) !== tab
      || state.generation !== genBefore
      || state.replacementInFlight
      || state.unresolved
    ) {
      if (tabIsClosing(tab) || getTabById(tab.id) !== tab || state.generation !== genBefore) {
        state.pendingPromotion = null;
      }
      return { ok: false, promoted: false, reason: "superseded" };
    }
    if (!activationsMatch(getCurrentActivation(), activationBefore) || !activationsMatch(state.activation, activationBefore)) {
      state.pendingPromotion = null;
      return { ok: false, promoted: false, reason: "stale_activation" };
    }
    if (tabSessionFile(tab) !== file || tabSessionId(tab) !== sessionId) {
      return { ok: false, promoted: false, reason: "changed" };
    }

    const savedTarget = normalizeSavedIdentity({
      kind: "saved",
      path: validation.path,
      sessionId: validation.id,
    });
    if (!savedTarget) {
      return { ok: true, promoted: false, pending: Boolean(state.pendingPromotion), target: targetForTab(tab) };
    }

    const isTabStillCurrent = () => !tabIsClosing(tab)
      && getTabById(tab.id) === tab
      && state.generation === genBefore
      && !state.replacementInFlight
      && !state.unresolved
      && activationsMatch(getCurrentActivation(), activationBefore)
      && activationsMatch(state.activation, activationBefore)
      && tabSessionFile(tab) === file
      && tabSessionId(tab) === sessionId;

    const handleDegradedFirstSave = (incrementAttempt) => {
      if (!isTabStillCurrent()) {
        state.pendingPromotion = null;
        return { ok: false, promoted: false, reason: "superseded" };
      }
      // Degraded read-only store: ordinary tabs must still notify first save
      // for history updates, while keeping state.saved unset only if the
      // read-only snapshot already holds a transient record for this tab.
      notifyFirstSaveOnce(tab, state, savedTarget);
      if (hasTransientRecordInStore(transientBefore.token)) {
        const prevAttempts = state.pendingPromotion?.saved?.key === savedTarget.key
          && state.pendingPromotion?.generation === genBefore
          ? state.pendingPromotion.attempts
          : 0;
        state.pendingPromotion = {
          saved: savedTarget,
          transient: transientBefore,
          generation: genBefore,
          activation: activationBefore,
          attempts: prevAttempts + (incrementAttempt ? 1 : 0),
          lastAttemptAt: now(),
          lastErrorCode: "STORE_READ_ONLY",
        };
        onScheduleSupervisorMetadata(tab);
        return { ok: false, promoted: false, pending: true, code: "STORE_READ_ONLY", target: targetForTab(tab) };
      }
      state.saved = savedTarget;
      state.promotedFromToken = transientBefore.token;
      state.pendingPromotion = null;
      state.savedFileObservedAbsent = false;
      state.unresolved = false;
      onScheduleSupervisorMetadata(tab);
      return { ok: true, promoted: false, target: stripWireTarget(savedTarget) };
    };

    const wasSaved = Boolean(state.saved);
    if (!wasSaved) {
      if (store.getStatus().readOnly) {
        return handleDegradedFirstSave(false);
      }

      let promoted = false;
      try {
        const res = await withStoreWrite(() => store.promoteTransientToSaved({
          transient: transientBefore,
          saved: savedTarget,
          workspaceId: activationBefore.workspaceId,
          activationGeneration: activationBefore.activationGeneration,
        }));
        if (res?.promoted) {
          promoted = true;
          broadcastRevision(res.revision);
        }
      } catch (error) {
        if (error?.code === "STALE_WORKSPACE" || error?.code === "STALE_ACTIVATION") {
          state.pendingPromotion = null;
          return { ok: false, promoted: false, reason: "stale_activation", code: error.code };
        }
        if (error?.code === "STALE_IDENTITY") {
          state.pendingPromotion = null;
          return { ok: false, promoted: false, reason: "stale_identity", code: error.code };
        }
        if (error?.code === "STORE_READ_ONLY") {
          return handleDegradedFirstSave(true);
        }
        if (isIgnorableLifecycleStoreError(error)) {
          if (isTabStillCurrent()) {
            const prevAttempts = state.pendingPromotion?.saved?.key === savedTarget.key
              && state.pendingPromotion?.generation === genBefore
              ? state.pendingPromotion.attempts
              : 0;
            state.pendingPromotion = {
              saved: savedTarget,
              transient: transientBefore,
              generation: genBefore,
              activation: activationBefore,
              attempts: prevAttempts + 1,
              lastAttemptAt: now(),
              lastErrorCode: error.code,
            };
          } else {
            state.pendingPromotion = null;
          }
          return {
            ok: false,
            promoted: false,
            pending: Boolean(state.pendingPromotion),
            code: error.code,
            target: targetForTab(tab),
          };
        }
        throw error;
      }

      state.pendingPromotion = null;
      if (!isTabStillCurrent()) {
        return { ok: false, promoted, reason: "superseded" };
      }

      state.saved = savedTarget;
      state.promotedFromToken = transientBefore.token;
      state.savedFileObservedAbsent = false;
      state.unresolved = false;
      notifyFirstSaveOnce(tab, state, savedTarget);
      onScheduleSupervisorMetadata(tab);
      return { ok: true, promoted, target: stripWireTarget(savedTarget) };
    }

    if (
      state.saved
      && (state.saved.pathKey !== savedTarget.pathKey || state.saved.sessionId !== savedTarget.sessionId)
    ) {
      return { ok: false, promoted: false, reason: "identity_mismatch", code: "IDENTITY_MISMATCH" };
    }
    const reappeared = Boolean(
      observedAbsentBefore
      && state.savedFileObservedAbsent
      && state.savedAbsentEpoch === absentEpochBefore,
    );
    state.saved = savedTarget;
    state.pendingPromotion = null;
    state.unresolved = false;
    if (reappeared) {
      state.savedFileObservedAbsent = false;
      onFirstSave(tab, stripWireTarget(savedTarget));
    }
    onScheduleSupervisorMetadata(tab);
    return {
      ok: true,
      promoted: false,
      ...(reappeared ? { reappeared: true } : {}),
      target: stripWireTarget(savedTarget),
    };
  }

  function reconcileTabIdentity(tab, { forceValidate = false } = {}) {
    if (!tab || tabIsClosing(tab)) return Promise.resolve({ ok: false, promoted: false, reason: "closed" });
    const state = ensureTabIdentity(tab);
    if (!state) return Promise.resolve({ ok: false, promoted: false, reason: "closed" });
    if (!forceValidate && state.activeReconcile) {
      if (!state.queuedReconcile) {
        const queued = enqueueTabWork(tab, () => {
          if (state.queuedReconcile === queued) state.queuedReconcile = null;
          state.activeReconcile = queued;
          return runReconcileTabIdentity(tab, { forceValidate: false });
        }).finally(() => {
          if (state.queuedReconcile === queued) state.queuedReconcile = null;
          if (state.activeReconcile === queued) state.activeReconcile = null;
        });
        state.queuedReconcile = queued;
      }
      return state.queuedReconcile;
    }
    const run = enqueueTabWork(tab, () => runReconcileTabIdentity(tab, { forceValidate }))
      .finally(() => {
        if (state.activeReconcile === run) state.activeReconcile = null;
      });
    state.activeReconcile = run;
    return run;
  }

  /**
   * Reconciles startup tabs after supervisor hydration / restoration:
   * - Verifies whether any startup tab is already saved on disk.
   * - Rebinds retained supervisor tabs with verified `conversationKey` to the
   *   current boot (or promotes them if saved during restart).
   * - Drops unmatched transient records from previous boots once restoration
   *   is authoritative.
   * - Preserves undecided pre-upgrade tabs for legacy browser migration.
   */
  async function reconcileStartupTabs(initialTabs = [], {
    restoredFromSupervisor = false,
    probeTabState = null,
  } = {}) {
    const startupActivation = getCurrentActivation();
    const bindings = [];
    const startupEntries = new Map();
    for (const tab of initialTabs) {
      if (!tab || tabIsClosing(tab)) continue;
      const state = ensureTabIdentity(tab);
      if (!tabSessionId(tab) && typeof probeTabState === "function") {
        await probeTabState(tab).catch(() => {});
      }
      const file = tabSessionFile(tab);
      const sessionId = tabSessionId(tab);
      let verifiedSavedTarget = state.saved;
      if (file && sessionId && !verifiedSavedTarget) {
        verifiedSavedTarget = await validateSavedFile(file, sessionId);
      }
      if (restoredFromSupervisor && state.hadConversationKey) {
        if (verifiedSavedTarget) {
          bindings.push({
            token: state.transient.token,
            expectedGeneration: state.generation,
            saved: {
              kind: "saved",
              path: verifiedSavedTarget.path,
              sessionId: verifiedSavedTarget.sessionId,
            },
          });
          startupEntries.set(state.transient.token, {
            tab,
            token: state.transient.token,
            tabId: tab.id,
            createdAt: state.transient.createdAt,
            generation: state.generation,
            saved: verifiedSavedTarget,
            savedAtStartup: true,
            detachedFromTab: false,
            discarded: false,
          });
        } else {
          bindings.push({
            token: state.transient.token,
            tabId: tab.id,
            createdAt: state.transient.createdAt,
            generation: state.generation,
            expectedGeneration: state.generation,
          });
          startupEntries.set(state.transient.token, {
            tab,
            token: state.transient.token,
            tabId: tab.id,
            createdAt: state.transient.createdAt,
            generation: state.generation,
            saved: null,
            savedAtStartup: false,
            detachedFromTab: false,
            discarded: false,
          });
        }
      } else if (verifiedSavedTarget) {
        state.saved = verifiedSavedTarget;
        state.savedFileObservedAbsent = false;
        state.firstSaveNotified = true;
      }
    }

    const retainDegradedStartupEntries = (attempts) => {
      const retained = new Map();
      for (const [token, entry] of startupEntries) {
        const st = entry.tab ? identities.get(entry.tab) : null;
        if (!hasTransientRecordInStore(token)) {
          if (entry.saved && st) {
            st.saved = entry.saved;
            st.pendingPromotion = null;
            st.savedFileObservedAbsent = false;
            st.firstSaveNotified = true;
          }
        } else {
          retained.set(token, entry);
        }
      }
      if (retained.size > 0 || hasOldBootTransientsInStore()) {
        pendingStartupRebind = {
          activation: startupActivation,
          dropUnmatchedTransients: true,
          entries: retained,
          attempts,
          lastAttemptAt: now(),
          lastErrorCode: "STORE_READ_ONLY",
        };
      } else {
        pendingStartupRebind = null;
      }
    };

    let result = { ok: true, rebound: [], promoted: [], dropped: [], revision: store.getStatus().revision };
    if (!store.getStatus().readOnly) {
      try {
        result = await withStoreWrite(() => store.rebindRetainedTabs({
          bindings,
          dropUnmatchedTransients: true,
          workspaceId: startupActivation.workspaceId,
          activationGeneration: startupActivation.activationGeneration,
        }));
        pendingStartupRebind = null;
        for (const entry of startupEntries.values()) {
          if (!entry.saved) continue;
          const st = identities.get(entry.tab);
          if (st && st.generation === entry.generation && !tabIsClosing(entry.tab)) {
            st.saved = entry.saved;
            st.pendingPromotion = null;
            st.savedFileObservedAbsent = false;
            st.firstSaveNotified = true;
          }
        }
        if (result && (result.rebound.length > 0 || result.promoted.length > 0 || result.dropped.length > 0)) {
          broadcastRevision(result.revision);
        }
      } catch (error) {
        if (!isIgnorableLifecycleStoreError(error)) throw error;
        if (error?.code === "STALE_WORKSPACE" || error?.code === "STALE_ACTIVATION") {
          pendingStartupRebind = null;
        } else if (error?.code === "STORE_READ_ONLY") {
          retainDegradedStartupEntries(1);
        } else if (startupEntries.size > 0 || hasOldBootTransientsInStore()) {
          pendingStartupRebind = {
            activation: startupActivation,
            dropUnmatchedTransients: true,
            entries: startupEntries,
            attempts: 1,
            lastAttemptAt: now(),
            lastErrorCode: error.code,
          };
        }
      }
    } else {
      retainDegradedStartupEntries(0);
    }

    for (const tab of initialTabs) {
      if (tab && !tabIsClosing(tab)) onScheduleSupervisorMetadata(tab);
    }
    return result;
  }

  /**
   * Records a genuinely new live tab (or newly forked saved thread) at top
   * without overriding existing choices or preempting pre-upgrade migration.
   */
  async function recordNewLiveTab(tab, { preserveUndecided = false } = {}) {
    const state = ensureTabIdentity(tab);
    if (!state) return { ok: false, committed: false };
    state.preserveUndecided = Boolean(preserveUndecided);
    state.activation = getCurrentActivation();
    const target = internalTargetForTab(tab);
    if (!target || preserveUndecided || store.getStatus().readOnly) {
      return { ok: true, committed: false, revision: store.getStatus().revision };
    }
    try {
      const res = await withStoreWrite(() => store.recordNewLiveConversation({
        target,
        workspaceId: state.activation.workspaceId,
        activationGeneration: state.activation.activationGeneration,
        preserveUndecided: false,
      }));
      if (res?.committed) broadcastRevision(res.revision);
      return res;
    } catch (error) {
      if (isIgnorableLifecycleStoreError(error)) {
        return { ok: false, committed: false, code: error.code };
      }
      throw error;
    }
  }

  function pathKeysForTab(tab) {
    if (typeof tabSessionPathKeys === "function") {
      const provided = tabSessionPathKeys(tab);
      if (provided instanceof Set) return provided;
      if (Array.isArray(provided)) return new Set(provided.filter(Boolean));
    }
    const keys = new Set();
    const file = tabSessionFile(tab);
    const key = file ? sessionPathKey(file) : "";
    if (key) keys.add(key);
    return keys;
  }

  /**
   * Inspects live tabs associated with a verified saved file path before Resume
   * decides between reuse and launch. Never matches by path alone or mismatched
   * RPC identity, and rejects ambiguous, closing, replacing, unresolved, or
   * different-conversation live owners.
   */
  function inspectLiveOwnerForResume(verifiedSaved) {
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

    const associated = [];
    for (const tab of getTabs()) {
      if (!tab) continue;
      const state = identities.get(tab);
      if (
        pathKeysForTab(tab).has(normalized.pathKey)
        || state?.saved?.pathKey === normalized.pathKey
        || state?.pendingPromotion?.saved?.pathKey === normalized.pathKey
      ) {
        associated.push(tab);
      }
    }

    if (associated.length === 0) {
      return { status: "none" };
    }
    if (associated.length > 1) {
      return {
        status: "conflict",
        code: "SESSION_IDENTITY_MISMATCH",
        reason: "multiple_owners",
        message: "Multiple open tabs reference this session file path. Refresh the sidebar and try again.",
      };
    }

    const tab = associated[0];
    if (tabIsClosing(tab)) {
      return {
        status: "conflict",
        code: "TARGET_BUSY",
        reason: "closing",
        tab,
        message: "This conversation is closing. Try again once it has closed.",
      };
    }
    const registeredTab = getTabById(tab.id);
    if (registeredTab !== tab) {
      return {
        status: "conflict",
        code: "STALE_IDENTITY",
        reason: "not_current_tab",
        tab,
        message: "This conversation is no longer active. Refresh the sidebar and try again.",
      };
    }

    const state = identities.get(tab);
    const currentActivation = getCurrentActivation();
    if (state && !activationsMatch(state.activation, currentActivation)) {
      return {
        status: "conflict",
        code: "STALE_ACTIVATION",
        reason: "stale_activation",
        tab,
        message: "Workspace changed while checking this session. Refresh and try again.",
      };
    }
    if (state?.replacementInFlight) {
      return {
        status: "conflict",
        code: "TARGET_BUSY",
        reason: "replacement_in_flight",
        tab,
        message: "This conversation is being changed. Refresh the sidebar and try again.",
      };
    }
    if (state?.unresolved) {
      return {
        status: "conflict",
        code: "SESSION_IDENTITY_MISMATCH",
        reason: "unresolved",
        tab,
        message: "Another conversation is open at this file path with unresolved identity. Refresh the sidebar and try again.",
      };
    }

    // Never bypass a contradictory live RPC identity for existing saved,
    // pending-promotion, or unpromoted tabs.
    const currentFile = tabSessionFile(tab);
    const currentKey = currentFile ? sessionPathKey(currentFile) : "";
    const currentRpcId = tabSessionId(tab);
    if (currentRpcId && currentRpcId !== normalized.sessionId) {
      return {
        status: "mismatch",
        code: "SESSION_IDENTITY_MISMATCH",
        reason: "rpc_identity_mismatch",
        tab,
        ownerSessionId: currentRpcId,
        message: "Another conversation is already open for this session file path. Refresh the sidebar and try again.",
      };
    }
    if (currentKey && currentKey !== normalized.pathKey) {
      return {
        status: "mismatch",
        code: "SESSION_IDENTITY_MISMATCH",
        reason: "rpc_path_mismatch",
        tab,
        ownerSessionId: currentRpcId || state?.saved?.sessionId || state?.pendingPromotion?.saved?.sessionId || null,
        message: "Another conversation is already open for this session file path. Refresh the sidebar and try again.",
      };
    }

    if (state?.saved) {
      if (
        state.saved.pathKey === normalized.pathKey
        && state.saved.sessionId === normalized.sessionId
      ) {
        return {
          status: "match",
          tab,
          generation: state.generation,
          activation: state.activation,
          verifiedSaved: stripWireTarget(state.saved),
          needsReconcile: false,
        };
      }
      return {
        status: "mismatch",
        code: "SESSION_IDENTITY_MISMATCH",
        reason: "saved_identity_mismatch",
        tab,
        ownerSessionId: state.saved.sessionId,
        message: "Another conversation is already open for this session file path. Refresh the sidebar and try again.",
      };
    }

    if (state?.pendingPromotion && isPendingPromotionCurrent(tab, state, currentActivation)) {
      if (
        state.pendingPromotion.saved.pathKey === normalized.pathKey
        && state.pendingPromotion.saved.sessionId === normalized.sessionId
      ) {
        return {
          status: "match",
          tab,
          generation: state.generation,
          activation: state.activation,
          verifiedSaved: stripWireTarget(state.pendingPromotion.saved),
          needsReconcile: true,
        };
      }
      return {
        status: "mismatch",
        code: "SESSION_IDENTITY_MISMATCH",
        reason: "pending_promotion_mismatch",
        tab,
        ownerSessionId: state.pendingPromotion.saved.sessionId,
        message: "Another conversation is already open for this session file path. Refresh the sidebar and try again.",
      };
    }

    if (currentKey === normalized.pathKey && currentRpcId) {
      return {
        status: "match",
        tab,
        generation: state?.generation ?? null,
        activation: state?.activation ?? currentActivation,
        verifiedSaved: stripWireTarget(normalized),
        needsReconcile: true,
      };
    }

    return {
      status: "conflict",
      code: "SESSION_IDENTITY_MISMATCH",
      reason: "unverified_owner",
      tab,
      message: "Another unverified conversation holds this session file path. Refresh the sidebar and try again.",
    };
  }

  /**
   * Records Resume of a verified saved conversation: preserves latest placement
   * and pin under concurrent edits, defaulting unknown saved rows to Settled.
   * Refuses to relabel an already-verified live tab to a different conversation,
   * bypass a contradictory live RPC identity, or commit across a stale workspace
   * activation or in-place replacement.
   */
  async function recordResumeTab(tab, { verifiedSaved = null } = {}) {
    if (!tab || typeof tab !== "object" || tabIsClosing(tab)) {
      return { ok: false, committed: false, code: "STALE_IDENTITY" };
    }
    const existingTab = getTabById(tab.id);
    if (existingTab && existingTab !== tab) {
      return { ok: false, committed: false, code: "STALE_IDENTITY" };
    }
    const wasRegistered = existingTab === tab;
    const state = ensureTabIdentity(tab);
    if (!state) return { ok: false, committed: false };
    if (state.replacementInFlight) {
      return { ok: false, committed: false, code: "TARGET_BUSY" };
    }
    if (state.unresolved) {
      return { ok: false, committed: false, code: "UNRESOLVED_SAVED_IDENTITY" };
    }
    const currentActivation = getCurrentActivation();
    if (!activationsMatch(state.activation, currentActivation)) {
      return { ok: false, committed: false, code: "STALE_ACTIVATION" };
    }
    if (verifiedSaved) {
      const normalized = normalizeSavedIdentity({
        kind: "saved",
        path: verifiedSaved.path,
        sessionId: verifiedSaved.sessionId,
      });
      if (!normalized) {
        return { ok: false, committed: false, code: "UNRESOLVED_SAVED_IDENTITY" };
      }
      if (!matchesCurrentRpcIdentity(tab, normalized)) {
        return { ok: false, committed: false, code: "IDENTITY_MISMATCH" };
      }
      if (state.saved) {
        if (state.saved.pathKey !== normalized.pathKey || state.saved.sessionId !== normalized.sessionId) {
          return { ok: false, committed: false, code: "IDENTITY_MISMATCH" };
        }
      } else {
        if (
          state.pendingPromotion
          && isPendingPromotionCurrent(tab, state, currentActivation)
          && (
            state.pendingPromotion.saved.pathKey !== normalized.pathKey
            || state.pendingPromotion.saved.sessionId !== normalized.sessionId
          )
        ) {
          return { ok: false, committed: false, code: "IDENTITY_MISMATCH" };
        }
        state.saved = normalized;
        state.pendingPromotion = null;
        state.savedFileObservedAbsent = false;
        state.firstSaveNotified = true;
        state.unresolved = false;
      }
    }
    const target = state.saved;
    if (!target) return { ok: false, committed: false, code: "UNRESOLVED_SAVED_IDENTITY" };
    if (!matchesCurrentRpcIdentity(tab, target)) {
      return { ok: false, committed: false, code: "IDENTITY_MISMATCH" };
    }
    const expectedGeneration = state.generation;
    if (store.getStatus().readOnly) {
      return { ok: true, committed: false, revision: store.getStatus().revision };
    }
    let res;
    try {
      res = await withStoreWrite(() => store.recordResumeSavedConversation({
        target,
        workspaceId: currentActivation.workspaceId,
        activationGeneration: currentActivation.activationGeneration,
      }));
      if (res?.committed) broadcastRevision(res.revision);
    } catch (error) {
      if (isIgnorableLifecycleStoreError(error)) {
        return { ok: false, committed: false, code: error.code };
      }
      throw error;
    }

    const tabNow = getTabById(tab.id);
    const stateNow = identities.get(tab);
    const activationNow = getCurrentActivation();
    if (
      tabIsClosing(tab)
      || (wasRegistered ? tabNow !== tab : Boolean(tabNow && tabNow !== tab))
      || !stateNow
      || stateNow !== state
      || stateNow.generation !== expectedGeneration
    ) {
      return { ok: false, committed: Boolean(res?.committed), code: "STALE_IDENTITY" };
    }
    if (stateNow.replacementInFlight) {
      return { ok: false, committed: Boolean(res?.committed), code: "TARGET_BUSY" };
    }
    if (stateNow.unresolved) {
      return { ok: false, committed: Boolean(res?.committed), code: "UNRESOLVED_SAVED_IDENTITY" };
    }
    if (!activationsMatch(stateNow.activation, activationNow) || !activationsMatch(currentActivation, activationNow)) {
      return { ok: false, committed: Boolean(res?.committed), code: "STALE_ACTIVATION" };
    }
    if (
      !stateNow.saved
      || stateNow.saved.pathKey !== target.pathKey
      || stateNow.saved.sessionId !== target.sessionId
      || !matchesCurrentRpcIdentity(tab, target)
    ) {
      return { ok: false, committed: Boolean(res?.committed), code: "IDENTITY_MISMATCH" };
    }
    return res;
  }

  /**
   * Captures current identity before an in-place replacement RPC (`/clone` or
   * explicit-parent `new_session`) so cancellation leaves identity intact and
   * success always detaches the predecessor even if follow-up state reads fail.
   */
  function beginInPlaceReplacement(tab) {
    const state = ensureTabIdentity(tab);
    if (!state) return null;
    const currentActivation = getCurrentActivation();
    const currentPending = isPendingPromotionCurrent(tab, state, currentActivation)
      ? state.pendingPromotion
      : null;
    const currentStartupRebind = findPendingStartupRebindEntryForTab(tab, currentActivation);
    const verifiedSaved = currentPending?.saved || currentStartupRebind?.saved || null;
    state.replacementInFlight = true;
    return {
      previousTarget: internalTargetForTab(tab),
      previousTransient: state.transient,
      previousSaved: state.saved,
      previousFile: tabSessionFile(tab),
      previousSessionId: tabSessionId(tab),
      previousPendingPromotion: currentPending
        ? {
            saved: currentPending.saved,
            transient: currentPending.transient,
            generation: currentPending.generation,
            activation: currentPending.activation,
          }
        : null,
      previousStartupRebindToken: currentStartupRebind ? currentStartupRebind.token : null,
      previousSavedKey: state.saved?.key || verifiedSaved?.key || null,
      generation: state.generation,
      activation: currentActivation,
      tabActivation: state.activation,
    };
  }

  function abortInPlaceReplacement(tab) {
    const state = identities.get(tab);
    if (state) state.replacementInFlight = false;
  }

  async function completeInPlaceReplacement(tab, captured, {
    cancelled = false,
    followUpStateOk = false,
  } = {}) {
    if (cancelled) {
      abortInPlaceReplacement(tab);
      return { ok: true, cancelled: true, detached: false, target: targetForTab(tab) };
    }
    return enqueueTabWork(tab, async () => {
      const state = ensureTabIdentity(tab);
      if (!state || tabIsClosing(tab) || getTabById(tab.id) !== tab) {
        if (state) state.replacementInFlight = false;
        return { ok: false, cancelled: false, detached: false, reason: "closed" };
      }
      try {
        // Immediately advance generation and detach obsolete state even if
        // follow-up get_state fails, so delayed writes can never retarget the
        // successor and ambiguous edits are rejected until state resolves.
        const genBefore = state.generation;
        state.generation += 1;
        state.transient = issueTransientIdentity({
          boot: bootIdentity,
          tabId: tab.id,
          createdAt: typeof tab.createdAt === "string" && tab.createdAt.trim()
            ? tab.createdAt.trim()
            : new Date(now()).toISOString(),
          generation: state.generation,
        });
        state.saved = null;
        state.promotedFromToken = null;
        state.pendingPromotion = null;
        state.firstSaveNotified = false;
        state.savedFileObservedAbsent = false;
        state.savedAbsentEpoch = 0;
        state.hadConversationKey = false;
        state.preserveUndecided = false;
        state.activation = getCurrentActivation();
        state.unresolved = !followUpStateOk;
        state.replacedSavedKey = captured?.previousSavedKey || null;

        let detachResult = null;
        let preservedPredecessor = false;
        let detachedTransient = false;
        let pendingPredecessorPromotion = false;
        const activationNow = getCurrentActivation();
        const captureValid = Boolean(
          captured
          && captured.generation === genBefore
          && captured.activation
          && activationsMatch(captured.activation, activationNow)
          && (!captured.tabActivation || activationsMatch(captured.tabActivation, captured.activation)),
        );

        const startupRebindEntry = captured?.previousStartupRebindToken
          && pruneStaleStartupRebind(activationNow)
          ? pendingStartupRebind.entries.get(captured.previousStartupRebindToken)
          : null;

        if (
          startupRebindEntry
          && !startupRebindEntry.discarded
          && startupRebindEntry.generation === captured.generation
          && captureValid
          && activationsMatch(pendingStartupRebind.activation, captured.activation)
        ) {
          if (!startupRebindEntry.saved && captured.previousFile && captured.previousSessionId) {
            const verified = await validateSavedFile(captured.previousFile, captured.previousSessionId);
            if (verified) {
              startupRebindEntry.saved = verified;
              state.replacedSavedKey = verified.key;
            }
          }
          if (startupRebindEntry.saved) {
            startupRebindEntry.detachedFromTab = true;
            const retryRes = await retryPendingStartupRebind({ force: true });
            if (retryRes.ok) {
              preservedPredecessor = true;
              detachedTransient = Boolean(retryRes.result?.promoted?.includes(startupRebindEntry.token));
            } else if (retryRes.pending) {
              pendingPredecessorPromotion = true;
            }
          } else {
            startupRebindEntry.discarded = true;
            if (!store.getStatus().readOnly && captured.previousTarget) {
              try {
                detachResult = await withStoreWrite(() => store.detachReplacedConversation({
                  previousTarget: captured.previousTarget,
                  workspaceId: captured.activation.workspaceId,
                  activationGeneration: captured.activation.activationGeneration,
                }));
                detachedTransient = Boolean(detachResult?.detachedTransient);
                if (detachedTransient) broadcastRevision(detachResult.revision);
              } catch (error) {
                if (!isIgnorableLifecycleStoreError(error)) throw error;
              }
            }
          }
        } else {
          let verifiedPredecessorSaved = null;
          if (
            captureValid
            && captured.previousTarget?.kind === "transient"
            && captured.previousPendingPromotion
            && captured.previousPendingPromotion.generation === captured.generation
            && transientIdentitiesMatch(captured.previousPendingPromotion.transient, captured.previousTransient)
            && activationsMatch(captured.previousPendingPromotion.activation, captured.activation)
            && (
              !captured.previousFile
              || !captured.previousSessionId
              || (
                sessionPathKey(captured.previousFile) === captured.previousPendingPromotion.saved.pathKey
                && captured.previousSessionId === captured.previousPendingPromotion.saved.sessionId
              )
            )
          ) {
            verifiedPredecessorSaved = captured.previousPendingPromotion.saved;
          } else if (
            captureValid
            && captured.previousTarget?.kind === "transient"
            && captured.previousFile
            && captured.previousSessionId
          ) {
            verifiedPredecessorSaved = await validateSavedFile(captured.previousFile, captured.previousSessionId);
            if (verifiedPredecessorSaved) {
              state.replacedSavedKey = verifiedPredecessorSaved.key;
            }
          }

          if (verifiedPredecessorSaved && captured?.previousTransient) {
            if (store.getStatus().readOnly) {
              if (hasTransientRecordInStore(captured.previousTransient.token)) {
                rememberDetachedPendingPromotion({
                  transient: captured.previousTransient,
                  saved: verifiedPredecessorSaved,
                  generation: captured.generation,
                  activation: captured.activation,
                  attempts: 0,
                  lastAttemptAt: now(),
                  lastErrorCode: "STORE_READ_ONLY",
                });
                pendingPredecessorPromotion = true;
              } else {
                preservedPredecessor = true;
              }
            } else {
              try {
                const promoRes = await withStoreWrite(() => store.promoteTransientToSaved({
                  transient: captured.previousTransient,
                  saved: verifiedPredecessorSaved,
                  workspaceId: captured.activation.workspaceId,
                  activationGeneration: captured.activation.activationGeneration,
                }));
                if (promoRes?.promoted) {
                  detachedTransient = true;
                  broadcastRevision(promoRes.revision);
                }
                preservedPredecessor = true;
                try {
                  detachResult = await withStoreWrite(() => store.detachReplacedConversation({
                    previousTarget: verifiedPredecessorSaved,
                    workspaceId: captured.activation.workspaceId,
                    activationGeneration: captured.activation.activationGeneration,
                  }));
                } catch (detachError) {
                  if (!isIgnorableLifecycleStoreError(detachError)) throw detachError;
                }
              } catch (error) {
                if (
                  error?.code === "STALE_WORKSPACE"
                  || error?.code === "STALE_ACTIVATION"
                  || error?.code === "STALE_IDENTITY"
                ) {
                  // Predecessor identity or activation is already superseded; do not delete unrelated state.
                } else if (error?.code === "STORE_READ_ONLY") {
                  if (hasTransientRecordInStore(captured.previousTransient.token)) {
                    rememberDetachedPendingPromotion({
                      transient: captured.previousTransient,
                      saved: verifiedPredecessorSaved,
                      generation: captured.generation,
                      activation: captured.activation,
                      attempts: 1,
                      lastAttemptAt: now(),
                      lastErrorCode: "STORE_READ_ONLY",
                    });
                    pendingPredecessorPromotion = true;
                  }
                } else if (isIgnorableLifecycleStoreError(error)) {
                  // Retain recoverable evidence instead of detaching/deleting the unpromoted predecessor pin.
                  rememberDetachedPendingPromotion({
                    transient: captured.previousTransient,
                    saved: verifiedPredecessorSaved,
                    generation: captured.generation,
                    activation: captured.activation,
                    attempts: 1,
                    lastAttemptAt: now(),
                    lastErrorCode: error.code,
                  });
                  pendingPredecessorPromotion = true;
                } else {
                  throw error;
                }
              }
            }
          } else if (captureValid && captured.previousTarget && !store.getStatus().readOnly) {
            try {
              detachResult = await withStoreWrite(() => store.detachReplacedConversation({
                previousTarget: captured.previousTarget,
                workspaceId: captured.activation.workspaceId,
                activationGeneration: captured.activation.activationGeneration,
              }));
              detachedTransient = Boolean(detachResult?.detachedTransient);
              preservedPredecessor = Boolean(detachResult?.preservedPredecessor);
              if (detachedTransient) {
                broadcastRevision(detachResult.revision);
              }
            } catch (error) {
              if (!isIgnorableLifecycleStoreError(error)) throw error;
            }
          }
        }

        onScheduleSupervisorMetadata(tab);

        if (followUpStateOk) {
          const nextFile = tabSessionFile(tab);
          const nextSessionId = tabSessionId(tab);
          if (nextFile && nextSessionId) {
            const candidateSaved = normalizeSavedIdentity({
              kind: "saved",
              path: nextFile,
              sessionId: nextSessionId,
            });
            if (candidateSaved && state.replacedSavedKey && candidateSaved.key === state.replacedSavedKey) {
              // Follow-up state still reported the predecessor's exact identity;
              // hold unresolved rather than letting edits target the predecessor.
              state.unresolved = true;
            } else if (candidateSaved) {
              const validation = await sessionHistory.validateTarget({
                sessionPath: nextFile,
                sessionId: nextSessionId,
              }).catch(() => null);
              if (validation && (validation.ok === true || validation.status === "hidden")) {
                const verified = normalizeSavedIdentity({
                  kind: "saved",
                  path: validation.path,
                  sessionId: validation.id,
                });
                if (verified) state.saved = verified;
              }
            }
          }
          if (!state.unresolved && !store.getStatus().readOnly) {
            const nextTarget = internalTargetForTab(tab);
            if (nextTarget) {
              try {
                const newLive = await withStoreWrite(() => store.recordNewLiveConversation({
                  target: nextTarget,
                  workspaceId: state.activation.workspaceId,
                  activationGeneration: state.activation.activationGeneration,
                  preserveUndecided: false,
                }));
                if (newLive?.committed) broadcastRevision(newLive.revision);
              } catch (error) {
                if (!isIgnorableLifecycleStoreError(error)) throw error;
              }
            }
          }
        }

        return {
          ok: true,
          cancelled: false,
          detached: true,
          detachedTransient,
          preservedPredecessor,
          ...(pendingPredecessorPromotion ? { pendingPredecessorPromotion: true } : {}),
          unresolved: state.unresolved,
          target: targetForTab(tab),
        };
      } finally {
        state.replacementInFlight = false;
      }
    });
  }

  function noteTabStateUpdated(tab, stateData) {
    if (!tab || tabIsClosing(tab)) return;
    const state = ensureTabIdentity(tab);
    if (!state || state.replacementInFlight) return;
    if (state.unresolved && stateData && typeof stateData === "object") {
      const nextFile = tabSessionFile(tab);
      const nextSessionId = tabSessionId(tab);
      if (state.replacedSavedKey && nextFile && nextSessionId) {
        const candidate = normalizeSavedIdentity({ kind: "saved", path: nextFile, sessionId: nextSessionId });
        if (candidate && candidate.key === state.replacedSavedKey) {
          // Ignore stale state still reporting the replaced predecessor identity.
          return;
        }
      }
      state.unresolved = false;
      state.replacedSavedKey = null;
    }
    void reconcileTabIdentity(tab).catch(() => {});
  }

  function sameInternalTarget(a, b) {
    if (!a || !b || a.kind !== b.kind) return false;
    if (a.kind === "saved") {
      return a.pathKey === b.pathKey && a.sessionId === b.sessionId;
    }
    if (a.kind === "transient") {
      return transientIdentitiesMatch(a, b);
    }
    return false;
  }

  /**
   * Serializes work, pending input, completion, and app-runner wake transitions
   * per tab and against in-flight Settle writes. Re-verifies live tab ownership
   * and resamples live server activity under the store lock so a queued wake
   * cannot undo a newer Settle or mutate state for a stale owner.
   */
  function noteTabActivityEvent(tab, { reason = "activity", touchActivityAt = true } = {}) {
    if (!tab || tabIsClosing(tab)) return Promise.resolve({ ok: true, woken: false, reason: "closed" });
    const state = ensureTabIdentity(tab);
    if (!state) return Promise.resolve({ ok: true, woken: false, reason: "missing" });
    if (touchActivityAt) {
      state.activityAt = Math.max((state.activityAt || 0) + 1, positiveIntTimestamp(now()));
    }
    const capturedGeneration = state.generation;
    const capturedActivation = getCurrentActivation();

    const validateLiveWakeOwner = (expectedTarget = null, expectedStoreActivation = null) => {
      if (tabIsClosing(tab) || getTabById(tab.id) !== tab) {
        return { ok: false, reason: "closed" };
      }
      const currentState = identities.get(tab);
      if (!currentState || currentState !== state) {
        return { ok: false, reason: "closed" };
      }
      if (currentState.generation !== capturedGeneration) {
        return { ok: false, reason: "stale_generation" };
      }
      if (currentState.replacementInFlight) {
        return { ok: false, reason: "replacement_in_flight" };
      }
      if (currentState.unresolved) {
        return { ok: false, reason: "unresolved" };
      }
      if (isWorkspaceSwitchInProgress()) {
        return { ok: false, reason: "workspace_switch" };
      }
      const currentActivation = getCurrentActivation();
      if (
        !activationsMatch(currentActivation, capturedActivation)
        || !activationsMatch(currentState.activation, capturedActivation)
        || (expectedStoreActivation && !activationsMatch(expectedStoreActivation, capturedActivation))
      ) {
        return { ok: false, reason: "stale_activation" };
      }
      const currentTarget = internalTargetForTab(tab);
      if (!currentTarget) {
        return { ok: false, reason: "unresolved" };
      }
      if (expectedTarget && !sameInternalTarget(currentTarget, expectedTarget)) {
        return { ok: false, reason: "stale_identity" };
      }
      return {
        ok: true,
        target: currentTarget,
        activation: currentActivation,
      };
    };

    return enqueueTabWork(tab, async () => {
      const preCheck = validateLiveWakeOwner();
      if (!preCheck.ok) {
        return { ok: true, woken: false, reason: preCheck.reason };
      }
      if (store.getStatus().readOnly) {
        return { ok: true, woken: false, reason: "degraded" };
      }
      const target = preCheck.target;
      const currentActivation = preCheck.activation;
      // Skip lock acquisition when no record is settled and no store write is
      // in flight; serialize through the store lock whenever either holds.
      if (inFlightStoreWrites === 0 && !isKeySettledInCache(target.key)) {
        return { ok: true, woken: false, skipped: true, reason };
      }
      try {
        const res = await withStoreWrite(() => store.wakeConversationIfStale({
          target,
          workspaceId: currentActivation.workspaceId,
          activationGeneration: currentActivation.activationGeneration,
          verifyLiveTarget: (normalizedTarget, storeActivation) => {
            const liveCheck = validateLiveWakeOwner(normalizedTarget, storeActivation);
            if (!liveCheck.ok) {
              return { ok: false, reason: liveCheck.reason };
            }
            return {
              ok: true,
              activity: currentActivityForTab(tab),
            };
          },
        }));
        if (res?.woken === true) {
          broadcastRevision(res.revision, { reason: "activity_wake" });
        }
        return res || { ok: true, woken: false };
      } catch (error) {
        if (isIgnorableLifecycleStoreError(error)) {
          return { ok: true, woken: false, code: error.code };
        }
        throw error;
      }
    });
  }

  /**
   * Captures a consistent snapshot of a tab's current organization identity and
   * activity for downstream lifecycle helpers (Close, Undo, workspace save,
   * deletion, shutdown).
   */
  function captureTabIdentitySnapshot(tab) {
    const state = ensureTabIdentity(tab);
    if (!state) return null;
    const internalTarget = internalTargetForTab(tab);
    return {
      tabId: tab.id,
      generation: state.generation,
      unresolved: state.unresolved,
      target: stripWireTarget(internalTarget),
      internalTarget,
      transient: stripWireTarget(state.transient),
      saved: stripWireTarget(state.saved),
      promotedFromToken: state.saved && !state.unresolved ? state.promotedFromToken : null,
      replacedSavedKey: state.replacedSavedKey || null,
      tabActivation: state.activation ? { ...state.activation } : null,
      activation: getCurrentActivation(),
      activity: currentActivityForTab(tab),
    };
  }

  function clearTab(tab) {
    if (!tab || typeof tab !== "object") return;
    identities.delete(tab);
  }

  return {
    getStore: () => store,
    getCurrentActivation,
    publicContext,
    automaticDraftSummary,
    broadcastRevision,
    withStoreWrite,
    initTabIdentity,
    ensureTabIdentity,
    supervisorMetadataFields,
    internalTargetForTab,
    targetForTab,
    promotedFromTokenForTab,
    currentActivityForTab,
    currentActivityForTarget,
    findLiveTabForTarget,
    findLiveTabByTransientToken,
    findLiveTabPendingPromotionForSaved,
    hasPendingPromotionForTarget,
    verifyLiveTransientTarget,
    reconcileTabIdentity,
    reconcilePendingForTargets,
    awaitTabPendingWork,
    reconcileStartupTabs,
    inspectLiveOwnerForResume,
    recordNewLiveTab,
    recordResumeTab,
    beginInPlaceReplacement,
    abortInPlaceReplacement,
    completeInPlaceReplacement,
    noteTabStateUpdated,
    noteTabActivityEvent,
    noteTabSavedFileAbsent,
    isSavedFileObservedAbsent,
    captureTabIdentitySnapshot,
    clearTab,
  };
}
