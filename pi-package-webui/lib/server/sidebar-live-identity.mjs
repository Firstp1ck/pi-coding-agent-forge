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
  let inFlightStoreWrites = 0;
  let cachedSettledRevision = -1;
  let cachedSettledKeys = new Set();
  let lastSourceNamed = { workspaceId: null, revisionId: null };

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
    };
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

  function broadcastRevision(revision) {
    const status = store.getStatus();
    const effectiveRevision = Number.isSafeInteger(revision) ? revision : status.revision;
    cachedSettledRevision = -1;
    onOrganizationChanged({
      type: "webui_session_organization_changed",
      boot: status.boot,
      catalogId: status.catalogId,
      workspaceId: status.workspaceId,
      activationGeneration: status.activationGeneration,
      revision: effectiveRevision,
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
      pendingPromotion: null,
      firstSaveNotified: Boolean(saved),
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

  function notifyFirstSaveOnce(tab, state, savedTarget) {
    if (state.firstSaveNotified) return;
    state.firstSaveNotified = true;
    onFirstSave(tab, stripWireTarget(savedTarget));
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
    const state = identities.get(tab);
    if (state && !activationsMatch(state.activation, getCurrentActivation())) {
      state.pendingPromotion = null;
      return { ok: false, statusCode: 409, code: "STALE_IDENTITY", message: "Conversation identity is no longer active; refresh sidebar state." };
    }
    if (state?.pendingPromotion) {
      if (isPendingPromotionCurrent(tab, state)) {
        return { ok: false, statusCode: 409, code: "TARGET_BUSY", message: "This conversation is being changed. Refresh and try again." };
      }
      state.pendingPromotion = null;
    }
    return { ok: true, tab };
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
      return { ok: false, promoted: false, reason: "stale_activation" };
    }
    if (state.pendingPromotion && !isPendingPromotionCurrent(tab, state, currentActivation)) {
      state.pendingPromotion = null;
    }

    const file = tabSessionFile(tab);
    const sessionId = tabSessionId(tab);
    if (!file || !sessionId) {
      return { ok: true, promoted: false, pending: Boolean(state.pendingPromotion), target: targetForTab(tab) };
    }
    if (state.saved && !state.pendingPromotion && !forceValidate) {
      const currentKey = sessionPathKey(file);
      if (currentKey && currentKey === state.saved.pathKey && sessionId === state.saved.sessionId) {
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
      if (sameCandidate && pending.attempts >= promotionAttemptLimit) {
        const elapsed = now() - pending.lastAttemptAt;
        if (elapsed >= 0 && elapsed < retryCooldownMs) {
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
    }

    const genBefore = state.generation;
    const transientBefore = state.transient;
    const activationBefore = currentActivation;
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
      state.pendingPromotion = null;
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
      state.unresolved = false;
      notifyFirstSaveOnce(tab, state, savedTarget);
      onScheduleSupervisorMetadata(tab);
      return { ok: true, promoted, target: stripWireTarget(savedTarget) };
    }

    state.saved = savedTarget;
    state.pendingPromotion = null;
    state.unresolved = false;
    onScheduleSupervisorMetadata(tab);
    return { ok: true, promoted: false, target: stripWireTarget(savedTarget) };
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
    const bindings = [];
    const deferredRetainedPromotions = [];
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
        const validation = await sessionHistory.validateTarget({ sessionPath: file, sessionId }).catch(() => null);
        if (validation && (validation.ok === true || validation.status === "hidden")) {
          verifiedSavedTarget = normalizeSavedIdentity({
            kind: "saved",
            path: validation.path,
            sessionId: validation.id,
          });
        }
      }
      if (restoredFromSupervisor && state.hadConversationKey) {
        if (verifiedSavedTarget) {
          bindings.push({
            token: state.transient.token,
            saved: {
              kind: "saved",
              path: verifiedSavedTarget.path,
              sessionId: verifiedSavedTarget.sessionId,
            },
          });
          deferredRetainedPromotions.push({ state, savedTarget: verifiedSavedTarget });
        } else {
          bindings.push({
            token: state.transient.token,
            tabId: tab.id,
            createdAt: state.transient.createdAt,
            generation: state.generation,
          });
        }
      } else if (verifiedSavedTarget) {
        state.saved = verifiedSavedTarget;
        state.firstSaveNotified = true;
      }
    }

    let result = { ok: true, rebound: [], promoted: [], dropped: [], revision: store.getStatus().revision };
    if (!store.getStatus().readOnly) {
      try {
        result = await withStoreWrite(() => store.rebindRetainedTabs({
          bindings,
          dropUnmatchedTransients: true,
        }));
        for (const { state, savedTarget } of deferredRetainedPromotions) {
          state.saved = savedTarget;
          state.pendingPromotion = null;
          state.firstSaveNotified = true;
        }
        if (result && (result.rebound.length > 0 || result.promoted.length > 0 || result.dropped.length > 0)) {
          broadcastRevision(result.revision);
        }
      } catch (error) {
        if (!isIgnorableLifecycleStoreError(error)) throw error;
        for (const { state, savedTarget } of deferredRetainedPromotions) {
          state.pendingPromotion = {
            saved: savedTarget,
            transient: state.transient,
            generation: state.generation,
            activation: state.activation,
            attempts: 1,
            lastAttemptAt: now(),
            lastErrorCode: error.code,
          };
        }
      }
    } else {
      for (const { state, savedTarget } of deferredRetainedPromotions) {
        if (!hasTransientRecordInStore(state.transient.token)) {
          state.saved = savedTarget;
          state.pendingPromotion = null;
          state.firstSaveNotified = true;
        } else {
          state.pendingPromotion = {
            saved: savedTarget,
            transient: state.transient,
            generation: state.generation,
            activation: state.activation,
            attempts: 0,
            lastAttemptAt: now(),
            lastErrorCode: "STORE_READ_ONLY",
          };
        }
      }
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

  /**
   * Records Resume of a verified saved conversation: preserves latest placement
   * and pin under concurrent edits, defaulting unknown saved rows to Settled.
   */
  async function recordResumeTab(tab, { verifiedSaved = null } = {}) {
    const state = ensureTabIdentity(tab);
    if (!state) return { ok: false, committed: false };
    if (verifiedSaved) {
      const normalized = normalizeSavedIdentity({
        kind: "saved",
        path: verifiedSaved.path,
        sessionId: verifiedSaved.sessionId,
      });
      if (normalized) {
        state.saved = normalized;
        state.pendingPromotion = null;
        state.firstSaveNotified = true;
        state.unresolved = false;
      }
    }
    const target = state.saved;
    if (!target) return { ok: false, committed: false, code: "UNRESOLVED_SAVED_IDENTITY" };
    state.activation = getCurrentActivation();
    if (store.getStatus().readOnly) {
      return { ok: true, committed: false, revision: store.getStatus().revision };
    }
    try {
      const res = await withStoreWrite(() => store.recordResumeSavedConversation({
        target,
        workspaceId: state.activation.workspaceId,
        activationGeneration: state.activation.activationGeneration,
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

  /**
   * Captures current identity before an in-place replacement RPC (`/clone` or
   * explicit-parent `new_session`) so cancellation leaves identity intact and
   * success always detaches the predecessor even if follow-up state reads fail.
   */
  function beginInPlaceReplacement(tab) {
    const state = ensureTabIdentity(tab);
    if (!state) return null;
    state.replacementInFlight = true;
    return {
      previousTarget: internalTargetForTab(tab),
      previousFile: tabSessionFile(tab),
      previousSavedKey: state.saved?.key || state.pendingPromotion?.saved?.key || null,
      generation: state.generation,
      activation: getCurrentActivation(),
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
        state.pendingPromotion = null;
        state.firstSaveNotified = false;
        state.hadConversationKey = false;
        state.preserveUndecided = false;
        state.activation = getCurrentActivation();
        state.unresolved = !followUpStateOk;
        state.replacedSavedKey = captured?.previousSavedKey || null;

        let detachResult = null;
        if (captured?.previousTarget && !store.getStatus().readOnly) {
          try {
            detachResult = await withStoreWrite(() => store.detachReplacedConversation({
              previousTarget: captured.previousTarget,
              workspaceId: captured.activation.workspaceId,
              activationGeneration: captured.activation.activationGeneration,
            }));
            if (detachResult?.detachedTransient) {
              broadcastRevision(detachResult.revision);
            }
          } catch (error) {
            if (!isIgnorableLifecycleStoreError(error)) throw error;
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
            if (candidateSaved && captured?.previousSavedKey && candidateSaved.key === captured.previousSavedKey) {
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
          detachedTransient: Boolean(detachResult?.detachedTransient),
          preservedPredecessor: Boolean(detachResult?.preservedPredecessor),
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

  /**
   * Serializes work, pending input, completion, and app-runner wake transitions
   * per tab and against in-flight Settle writes. Always re-evaluates current
   * live server activity when executing so a delayed wake cannot resurrect a
   * newer settlement.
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

    return enqueueTabWork(tab, async () => {
      if (tabIsClosing(tab) || getTabById(tab.id) !== tab) {
        return { ok: true, woken: false, reason: "closed" };
      }
      if (state.generation !== capturedGeneration || state.unresolved) {
        return { ok: true, woken: false, reason: "stale_generation" };
      }
      if (isWorkspaceSwitchInProgress()) {
        return { ok: true, woken: false, reason: "workspace_switch" };
      }
      const currentActivation = getCurrentActivation();
      if (
        currentActivation.workspaceId !== capturedActivation.workspaceId
        || currentActivation.activationGeneration !== capturedActivation.activationGeneration
      ) {
        return { ok: true, woken: false, reason: "stale_activation" };
      }
      if (store.getStatus().readOnly) {
        return { ok: true, woken: false, reason: "degraded" };
      }
      const target = internalTargetForTab(tab);
      if (!target) {
        return { ok: true, woken: false, reason: "unresolved" };
      }
      // Skip lock acquisition when no record is settled and no store write is
      // in flight; serialize through the store lock whenever either holds.
      if (inFlightStoreWrites === 0 && !isKeySettledInCache(target.key)) {
        return { ok: true, woken: false, skipped: true, reason };
      }
      const activity = currentActivityForTab(tab);
      try {
        const res = await withStoreWrite(() => store.wakeConversationIfStale({
          target,
          activity,
          workspaceId: currentActivation.workspaceId,
          activationGeneration: currentActivation.activationGeneration,
        }));
        if (res?.woken === true) {
          broadcastRevision(res.revision);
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
    broadcastRevision,
    withStoreWrite,
    initTabIdentity,
    ensureTabIdentity,
    supervisorMetadataFields,
    internalTargetForTab,
    targetForTab,
    currentActivityForTab,
    currentActivityForTarget,
    findLiveTabForTarget,
    findLiveTabByTransientToken,
    findLiveTabPendingPromotionForSaved,
    hasPendingPromotionForTarget,
    verifyLiveTransientTarget,
    reconcileTabIdentity,
    awaitTabPendingWork,
    reconcileStartupTabs,
    recordNewLiveTab,
    recordResumeTab,
    beginInPlaceReplacement,
    abortInPlaceReplacement,
    completeInPlaceReplacement,
    noteTabStateUpdated,
    noteTabActivityEvent,
    captureTabIdentitySnapshot,
    clearTab,
  };
}
