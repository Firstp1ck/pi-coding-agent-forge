import { sessionPathKey } from "../session-actions.mjs";
import {
  issueTransientIdentity,
  normalizeSavedIdentity,
  transientIdentitiesMatch,
} from "./sidebar-identity.mjs";

const SAFE_ERROR_CODE_RE = /^[A-Z0-9_]{1,64}$/;
const MAX_CONVERSATION_KEY_LENGTH = 512;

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
} = {}) {
  if (!store) throw new TypeError("store is required");
  if (!sessionHistory) throw new TypeError("sessionHistory is required");
  if (typeof bootIdentity !== "string" || !bootIdentity) throw new TypeError("bootIdentity is required");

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
      unresolved: false,
      replacementInFlight: false,
      replacedSavedKey: null,
      hadConversationKey: Boolean(cleanedKey),
      preserveUndecided: Boolean(preserveUndecided),
      activation: getCurrentActivation(),
      activityAt: positiveIntTimestamp(now()),
      queue: Promise.resolve(),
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

  function currentActivityForTarget(target) {
    const tab = findLiveTabForTarget(target);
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
   * durable saved identity.
   */
  function reconcileTabIdentity(tab, { forceValidate = false } = {}) {
    if (!tab || tabIsClosing(tab)) return Promise.resolve({ ok: false, promoted: false, reason: "closed" });
    return enqueueTabWork(tab, async () => {
      const state = ensureTabIdentity(tab);
      if (!state || tabIsClosing(tab) || getTabById(tab.id) !== tab) {
        return { ok: false, promoted: false, reason: "closed" };
      }
      if (state.replacementInFlight || state.unresolved) {
        return {
          ok: true,
          promoted: false,
          reason: state.unresolved ? "unresolved" : "replacement_in_flight",
        };
      }
      const file = tabSessionFile(tab);
      const sessionId = tabSessionId(tab);
      if (!file || !sessionId) {
        return { ok: true, promoted: false, target: targetForTab(tab) };
      }
      if (state.saved && !forceValidate) {
        const currentKey = sessionPathKey(file);
        if (currentKey && currentKey === state.saved.pathKey && sessionId === state.saved.sessionId) {
          return { ok: true, promoted: false, target: stripWireTarget(state.saved) };
        }
      }

      const genBefore = state.generation;
      const transientBefore = state.transient;
      const activationBefore = state.activation;
      const validation = await sessionHistory.validateTarget({
        sessionPath: file,
        sessionId,
      });
      if (!validation || (validation.ok !== true && validation.status !== "hidden")) {
        return { ok: true, promoted: false, target: targetForTab(tab) };
      }
      if (tabIsClosing(tab) || getTabById(tab.id) !== tab || state.generation !== genBefore) {
        return { ok: false, promoted: false, reason: "superseded" };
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
        return { ok: true, promoted: false, target: targetForTab(tab) };
      }

      const wasSaved = Boolean(state.saved);
      let promoted = false;
      if (!wasSaved && !store.getStatus().readOnly) {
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
            return { ok: false, promoted: false, reason: "stale_activation" };
          }
          if (!isIgnorableLifecycleStoreError(error) && error?.code !== "STALE_IDENTITY") {
            throw error;
          }
        }
      }

      state.saved = savedTarget;
      state.unresolved = false;
      if (!wasSaved) {
        onFirstSave(tab, stripWireTarget(savedTarget));
      }
      onScheduleSupervisorMetadata(tab);
      return { ok: true, promoted, target: stripWireTarget(savedTarget) };
    });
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
    for (const tab of initialTabs) {
      if (!tab || tabIsClosing(tab)) continue;
      const state = ensureTabIdentity(tab);
      if (!tabSessionId(tab) && typeof probeTabState === "function") {
        await probeTabState(tab).catch(() => {});
      }
      const file = tabSessionFile(tab);
      const sessionId = tabSessionId(tab);
      if (file && sessionId && !state.saved) {
        const validation = await sessionHistory.validateTarget({ sessionPath: file, sessionId }).catch(() => null);
        if (validation && (validation.ok === true || validation.status === "hidden")) {
          const savedTarget = normalizeSavedIdentity({
            kind: "saved",
            path: validation.path,
            sessionId: validation.id,
          });
          if (savedTarget) state.saved = savedTarget;
        }
      }
      if (restoredFromSupervisor && state.hadConversationKey) {
        if (state.saved) {
          bindings.push({
            token: state.transient.token,
            saved: {
              kind: "saved",
              path: state.saved.path,
              sessionId: state.saved.sessionId,
            },
          });
        } else {
          bindings.push({
            token: state.transient.token,
            tabId: tab.id,
            createdAt: state.transient.createdAt,
            generation: state.generation,
          });
        }
      }
    }

    let result = { ok: true, rebound: [], promoted: [], dropped: [], revision: store.getStatus().revision };
    if (!store.getStatus().readOnly) {
      try {
        result = await withStoreWrite(() => store.rebindRetainedTabs({
          bindings,
          dropUnmatchedTransients: true,
        }));
        if (result && (result.rebound.length > 0 || result.promoted.length > 0 || result.dropped.length > 0)) {
          broadcastRevision(result.revision);
        }
      } catch (error) {
        if (!isIgnorableLifecycleStoreError(error)) throw error;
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
      previousSavedKey: state.saved?.key || null,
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
