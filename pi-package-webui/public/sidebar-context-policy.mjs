/**
 * Single authoritative browser context-acceptance policy for WebUI sidebar
 * synchronization, boot observation, workspace transitions, and request
 * freshness.
 *
 * All ingress paths (tab snapshots, SSE greetings and events, health probes,
 * workspace mutations, and native Resume replies) evaluate context acceptance
 * here BEFORE performing side effects such as retiring boots, replacing tab
 * lists or saved-workspace pickers, capturing drafts, installing groups,
 * cancelling queued work, or toggling offline status.
 */

function safeNonNegativeInt(value, fallback = 0) {
  return Number.isSafeInteger(value) && value >= 0 ? value : fallback;
}

function safePositiveInt(value) {
  return Number.isSafeInteger(value) && value >= 1 ? value : null;
}

export function normalizeSidebarOrganizationContext(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const boot = typeof input.boot === "string" ? input.boot.trim() : "";
  const catalogId = typeof input.catalogId === "string" ? input.catalogId.trim() : "";
  const workspaceId = typeof input.workspaceId === "string" ? input.workspaceId.trim() : "";
  const initialWorkspaceId = typeof input.initialWorkspaceId === "string" ? input.initialWorkspaceId.trim() : workspaceId;
  const activationGeneration = input.activationGeneration;
  const revision = safeNonNegativeInt(input.revision, 0);
  if (!boot || !catalogId || !workspaceId || !Number.isSafeInteger(activationGeneration) || activationGeneration < 1) {
    return null;
  }
  const readOnly = input.readOnly === true || input.status === "degraded";
  const status = readOnly ? "degraded" : "ready";
  return {
    boot,
    catalogId,
    workspaceId,
    initialWorkspaceId: initialWorkspaceId || workspaceId,
    activationGeneration,
    revision,
    status,
    readOnly,
    errorCode: typeof input.errorCode === "string" && input.errorCode.trim() ? input.errorCode.trim() : null,
    sourceNamedWorkspaceId: typeof input.sourceNamedWorkspaceId === "string" && input.sourceNamedWorkspaceId.trim()
      ? input.sourceNamedWorkspaceId.trim()
      : null,
    sourceNamedRevisionId: typeof input.sourceNamedRevisionId === "string" && input.sourceNamedRevisionId.trim()
      ? input.sourceNamedRevisionId.trim()
      : null,
    loadedRevisionId: typeof input.loadedRevisionId === "string" && input.loadedRevisionId.trim()
      ? input.loadedRevisionId.trim()
      : null,
    loadedOriginActivationGeneration: safePositiveInt(input.loadedOriginActivationGeneration),
  };
}

export function sameSidebarContextScope(left, right) {
  if (!left || !right) return false;
  return left.boot === right.boot
    && left.catalogId === right.catalogId
    && left.workspaceId === right.workspaceId
    && left.activationGeneration === right.activationGeneration;
}

export function sidebarContextScopeKey(context) {
  if (!context) return "legacy";
  return `${context.boot}\u0000${context.catalogId}\u0000${context.workspaceId}\u0000${context.activationGeneration}`;
}

export function sidebarCatalogKey(context) {
  if (!context?.boot || !context?.catalogId) return "";
  return `${context.boot}\u0000${context.catalogId}`;
}

function isBootInRetiredSet(boot, retiredBoots) {
  if (!boot || !retiredBoots) return false;
  if (typeof retiredBoots.has === "function") return retiredBoots.has(boot);
  if (Array.isArray(retiredBoots)) {
    for (const item of retiredBoots) {
      if (item && typeof item.has === "function" && item.has(boot)) return true;
      if (item === boot) return true;
    }
  }
  return false;
}

/**
 * Evaluates whether an incoming organization context should be accepted,
 * rejected as stale, or treated as forward context drift.
 *
 * Returns:
 * - `accept`: boolean
 * - `stale`: boolean (obsolete boot, activation, or revision — ignore with zero side effects)
 * - `invalid`: boolean (malformed or unsupported context)
 * - `drift`: boolean (non-stale newer boot/catalog/activation when caller disallows switching)
 * - `reason`: machine-readable reason
 * - `transition`: "initial" | "boot" | "catalog" | "workspace" | "activation" | "revision" | "same" | "rejected"
 * - `next`: normalized context when accepted, otherwise null
 * - `retiresPreviousBoot`: true when accepting a genuine boot change from a prior boot
 */
export function evaluateSidebarContextTransition({
  current = null,
  incoming = null,
  retiredBoots = null,
  highestActivationByCatalog = null,
  allowBootChange = true,
  allowCatalogChange = true,
  allowActivationChange = true,
  allowDegradedRevisionLag = false,
} = {}) {
  const next = normalizeSidebarOrganizationContext(incoming);
  if (!next) {
    return {
      accept: false,
      stale: false,
      invalid: true,
      drift: false,
      reason: "unsupported",
      transition: "rejected",
      next: null,
      retiresPreviousBoot: false,
    };
  }

  const prev = current ? normalizeSidebarOrganizationContext(current) : null;

  if (isBootInRetiredSet(next.boot, retiredBoots)) {
    return {
      accept: false,
      stale: true,
      invalid: false,
      drift: false,
      reason: "stale_boot",
      transition: "rejected",
      next: null,
      retiresPreviousBoot: false,
    };
  }

  const highestSeenForCatalog = highestActivationByCatalog?.get?.(sidebarCatalogKey(next)) ?? 0;
  if (next.activationGeneration < highestSeenForCatalog) {
    return {
      accept: false,
      stale: true,
      invalid: false,
      drift: false,
      reason: "stale_activation",
      transition: "rejected",
      next: null,
      retiresPreviousBoot: false,
    };
  }

  if (!prev) {
    return {
      accept: true,
      stale: false,
      invalid: false,
      drift: false,
      reason: "initial",
      transition: "initial",
      next,
      retiresPreviousBoot: false,
    };
  }

  if (next.boot !== prev.boot) {
    if (!allowBootChange) {
      return {
        accept: false,
        stale: false,
        invalid: false,
        drift: true,
        reason: "boot_ahead",
        transition: "rejected",
        next: null,
        retiresPreviousBoot: false,
      };
    }
    return {
      accept: true,
      stale: false,
      invalid: false,
      drift: false,
      reason: next.catalogId !== prev.catalogId ? "catalog_and_boot_changed" : "boot_changed",
      transition: next.catalogId !== prev.catalogId ? "catalog" : "boot",
      next,
      retiresPreviousBoot: true,
    };
  }

  if (next.catalogId !== prev.catalogId) {
    if (!allowCatalogChange) {
      return {
        accept: false,
        stale: false,
        invalid: false,
        drift: true,
        reason: "catalog_ahead",
        transition: "rejected",
        next: null,
        retiresPreviousBoot: false,
      };
    }
    return {
      accept: true,
      stale: false,
      invalid: false,
      drift: false,
      reason: "catalog_changed",
      transition: "catalog",
      next,
      retiresPreviousBoot: false,
    };
  }

  if (next.activationGeneration < prev.activationGeneration) {
    return {
      accept: false,
      stale: true,
      invalid: false,
      drift: false,
      reason: "stale_activation",
      transition: "rejected",
      next: null,
      retiresPreviousBoot: false,
    };
  }

  if (next.activationGeneration > prev.activationGeneration) {
    if (!allowActivationChange) {
      return {
        accept: false,
        stale: false,
        invalid: false,
        drift: true,
        reason: "activation_ahead",
        transition: "rejected",
        next: null,
        retiresPreviousBoot: false,
      };
    }
    return {
      accept: true,
      stale: false,
      invalid: false,
      drift: false,
      reason: next.workspaceId !== prev.workspaceId ? "workspace_switched" : "activation_advanced",
      transition: next.workspaceId !== prev.workspaceId ? "workspace" : "activation",
      next,
      retiresPreviousBoot: false,
    };
  }

  if (next.workspaceId !== prev.workspaceId) {
    return {
      accept: false,
      stale: true,
      invalid: false,
      drift: true,
      reason: "workspace_mismatch_same_activation",
      transition: "rejected",
      next: null,
      retiresPreviousBoot: false,
    };
  }

  const nextDegraded = next.readOnly || next.status === "degraded";
  if (next.revision < prev.revision && !(allowDegradedRevisionLag && nextDegraded)) {
    return {
      accept: false,
      stale: true,
      invalid: false,
      drift: false,
      reason: "stale_revision",
      transition: "rejected",
      next: null,
      retiresPreviousBoot: false,
    };
  }

  const effectiveNext = next.revision < prev.revision
    ? { ...next, revision: prev.revision }
    : next;

  const unchanged = effectiveNext.revision === prev.revision
    && effectiveNext.status === prev.status
    && effectiveNext.readOnly === prev.readOnly
    && effectiveNext.errorCode === prev.errorCode
    && effectiveNext.sourceNamedWorkspaceId === prev.sourceNamedWorkspaceId
    && effectiveNext.sourceNamedRevisionId === prev.sourceNamedRevisionId
    && effectiveNext.loadedRevisionId === prev.loadedRevisionId
    && effectiveNext.loadedOriginActivationGeneration === prev.loadedOriginActivationGeneration;

  return {
    accept: true,
    stale: false,
    invalid: false,
    drift: false,
    reason: unchanged ? "unchanged" : "revision_updated",
    transition: unchanged ? "same" : "revision",
    next: effectiveNext,
    retiresPreviousBoot: false,
  };
}

/**
 * Evaluates a boot-identity observation from a health probe, tab snapshot,
 * restart poller, or SSE greeting against the current boot, retired boots,
 * and request freshness token.
 *
 * A delayed health probe started before the current boot was established can
 * never displace or retire the already-accepted boot.
 */
export function evaluateBootObservation({
  currentBoot = "",
  incomingBoot = "",
  retiredBoots = null,
  requestToken = null,
  currentBootSeq = 0,
  allowBootChange = true,
} = {}) {
  const prevBoot = typeof currentBoot === "string" ? currentBoot.trim() : "";
  const nextBoot = typeof incomingBoot === "string" ? incomingBoot.trim() : "";
  if (!nextBoot) {
    return {
      accept: false,
      stale: false,
      changed: false,
      reason: "missing_boot",
      boot: prevBoot,
      retiresPreviousBoot: false,
    };
  }

  if (isBootInRetiredSet(nextBoot, retiredBoots)) {
    return {
      accept: false,
      stale: true,
      changed: false,
      reason: "retired_boot",
      boot: prevBoot,
      retiresPreviousBoot: false,
    };
  }

  if (!prevBoot) {
    return {
      accept: true,
      stale: false,
      changed: false,
      reason: "initial_boot",
      boot: nextBoot,
      retiresPreviousBoot: false,
    };
  }

  if (nextBoot === prevBoot) {
    return {
      accept: true,
      stale: false,
      changed: false,
      reason: "same_boot",
      boot: nextBoot,
      retiresPreviousBoot: false,
    };
  }

  if (!allowBootChange) {
    return {
      accept: false,
      stale: false,
      changed: false,
      reason: "boot_change_disallowed",
      boot: prevBoot,
      retiresPreviousBoot: false,
    };
  }

  // If this observation comes from an async request started before the current
  // boot was established (or before a newer boot superseded the one it started
  // under), a disagreeing boot identity is ambiguous/stale and must not retire
  // the newer accepted boot.
  if (requestToken && typeof requestToken === "object") {
    const tokenBootSeq = Number.isSafeInteger(requestToken.bootSeq) ? requestToken.bootSeq : 0;
    const tokenBoot = typeof requestToken.boot === "string" ? requestToken.boot.trim() : "";
    if (tokenBootSeq < currentBootSeq || (tokenBoot && tokenBoot !== prevBoot)) {
      return {
        accept: false,
        stale: true,
        changed: false,
        reason: "stale_request_boot",
        boot: prevBoot,
        retiresPreviousBoot: false,
      };
    }
  }

  return {
    accept: true,
    stale: false,
    changed: true,
    reason: "boot_changed",
    boot: nextBoot,
    retiresPreviousBoot: true,
  };
}

/**
 * Returns true when a health probe error or bootless legacy health response
 * predates a newer authoritative online/boot observation and must be ignored.
 */
export function isStaleHealthProbeResult(requestToken, {
  currentBootSeq = 0,
  currentOnlineSeq = 0,
  currentObservationSeq = 0,
  currentBoot = "",
} = {}) {
  if (!requestToken || typeof requestToken !== "object") return false;
  const tokenBootSeq = Number.isSafeInteger(requestToken.bootSeq) ? requestToken.bootSeq : 0;
  const tokenOnlineSeq = Number.isSafeInteger(requestToken.onlineSeq) ? requestToken.onlineSeq : 0;
  const tokenObsSeq = Number.isSafeInteger(requestToken.observationSeq) ? requestToken.observationSeq : 0;
  const tokenBoot = typeof requestToken.boot === "string" ? requestToken.boot.trim() : "";
  if (tokenBootSeq < currentBootSeq) return true;
  if (tokenOnlineSeq < currentOnlineSeq) return true;
  if (tokenObsSeq < currentObservationSeq) return true;
  if (currentBoot && tokenBoot && tokenBoot !== currentBoot) return true;
  if (currentBoot && !tokenBoot) return true;
  return false;
}
