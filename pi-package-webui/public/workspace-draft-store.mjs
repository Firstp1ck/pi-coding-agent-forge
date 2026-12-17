import { DRAFT_LIMITS, DRAFT_STORAGE_KEY, DRAFT_TITLE_MAX_LENGTH } from "./draft-conversations.mjs";
import { SESSION_ORGANIZATION_STORAGE_KEY, sessionPathKey } from "./session-organization.mjs";
import { SESSION_SHELF_STORAGE_KEY } from "./session-shelf-state.mjs";

export const WORKSPACE_DRAFT_STORAGE_KEY = "pi-webui-workspace-drafts-v1";
export const AUTOMATIC_WORKSPACE_SLOT_ID = "automatic_draft";

export const WORKSPACE_DRAFT_LIMITS = Object.freeze({
  catalogs: 16,
  workspacesPerCatalog: 48,
  revisionsPerCatalog: 48,
  outgoingRecoveriesPerCatalog: 48,
  draftsPerScope: DRAFT_LIMITS.records,
  composersPerScope: 120,
  settledComposersPerCatalog: 120,
  legacyRecoveryComposersPerCatalog: 120,
  tombstonesPerCatalog: 400,
  text: DRAFT_LIMITS.text,
  title: DRAFT_TITLE_MAX_LENGTH,
  cwd: DRAFT_LIMITS.cwd,
  serialized: 4_000_000,
});

const FORBIDDEN_WIRE_DRAFT_KEYS = new Set([
  "draft",
  "drafts",
  "draftId",
  "draftIds",
  "draftText",
  "draftTitle",
  "draftPin",
  "composerText",
  "composerDraft",
  "composerDrafts",
  "attachments",
  "localDraft",
  "localDrafts",
  "localDraftRefs",
  "promptInput",
]);

const VALID_DRAFT_ID = /^draft:[a-zA-Z0-9-]{1,80}$/;

function isNonEmptyString(value, maxLength = 4096) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength && !value.includes("\u0000");
}

function safeNonNegativeInt(value, fallback = 0) {
  return Number.isSafeInteger(value) && value >= 0 ? value : fallback;
}

function safePositiveInt(value) {
  return Number.isSafeInteger(value) && value >= 1 ? value : null;
}

function outgoingRecoveryKey(workspaceId, activationGeneration) {
  return `${workspaceId}\u0000${activationGeneration}`;
}

function parseTimestampMs(value) {
  if (Number.isSafeInteger(value) && value > 0) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value.trim());
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

function validCwd(cwd) {
  return typeof cwd === "string" && cwd.length <= WORKSPACE_DRAFT_LIMITS.cwd && !cwd.includes("\u0000");
}

function validTitle(title) {
  return typeof title === "string" && title.length <= WORKSPACE_DRAFT_LIMITS.title && !title.includes("\u0000");
}

function validPinOrder(pinOrder) {
  return Number.isSafeInteger(pinOrder) && pinOrder > 0;
}

function defaultInstanceId() {
  return globalThis.crypto?.randomUUID?.() || `inst-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Normalizes `data.organization` from authoritative server responses.
 * Returns null when the server does not advertise workspace organization support
 * (legacy servers, OMP, or `--no-session`).
 */
export function normalizeWorkspaceOrganizationContext(input) {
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

/**
 * Guards monotonic identity adoption against obsolete boots, activations, or revisions.
 */
export function compareWorkspaceOrganizationContext(current, incoming, { retiredBoots = null, allowBootChange = true } = {}) {
  const next = normalizeWorkspaceOrganizationContext(incoming);
  if (!next) return { accept: false, reason: "unsupported", transition: "rejected", next: null };
  if (!current) return { accept: true, reason: "initial", transition: "initial", next };
  if (next.boot !== current.boot) {
    if (!allowBootChange || retiredBoots?.has(next.boot)) {
      return { accept: false, reason: "stale_boot", transition: "rejected", next: null };
    }
    return {
      accept: true,
      reason: next.catalogId !== current.catalogId ? "catalog_and_boot_changed" : "boot_changed",
      transition: next.catalogId !== current.catalogId ? "catalog" : "boot",
      next,
    };
  }
  if (next.catalogId !== current.catalogId) {
    return { accept: true, reason: "catalog_changed", transition: "catalog", next };
  }
  if (next.activationGeneration < current.activationGeneration) {
    return { accept: false, reason: "stale_activation", transition: "rejected", next: null };
  }
  if (next.activationGeneration > current.activationGeneration) {
    return {
      accept: true,
      reason: next.workspaceId !== current.workspaceId ? "workspace_switched" : "activation_advanced",
      transition: next.workspaceId !== current.workspaceId ? "workspace" : "activation",
      next,
    };
  }
  if (next.workspaceId !== current.workspaceId) {
    return { accept: false, reason: "workspace_mismatch_same_activation", transition: "rejected", next: null };
  }
  if (next.revision < current.revision) {
    return { accept: false, reason: "stale_revision", transition: "rejected", next: null };
  }
  const unchanged = next.revision === current.revision
    && next.status === current.status
    && next.readOnly === current.readOnly
    && next.errorCode === current.errorCode
    && next.sourceNamedWorkspaceId === current.sourceNamedWorkspaceId
    && next.sourceNamedRevisionId === current.sourceNamedRevisionId
    && next.loadedRevisionId === current.loadedRevisionId
    && next.loadedOriginActivationGeneration === current.loadedOriginActivationGeneration;
  return {
    accept: true,
    reason: unchanged ? "unchanged" : "revision_updated",
    transition: unchanged ? "same" : "revision",
    next,
  };
}

export function savedConversationIdentityKey(pathKey, sessionId) {
  return `saved:${sessionId}\u0000${pathKey}`;
}

export function transientConversationIdentityKey(token) {
  return `transient:${token}`;
}

/**
 * Resolves a tab's verified conversation identity for private draft binding.
 * Requires either a verified saved identity (canonical path AND sessionId) or
 * a server-issued transient blank token. Never binds to path-only or bare tabId.
 */
export function resolveTabConversationIdentity(tab) {
  const target = tab?.organizationTarget;
  if (!target || typeof target !== "object" || Array.isArray(target)) return null;
  if (target.kind === "saved") {
    const path = typeof target.path === "string" ? target.path.trim() : "";
    const sessionId = typeof target.sessionId === "string" ? target.sessionId.trim() : "";
    const pathKey = sessionPathKey(path);
    if (!path || !pathKey || !sessionId || path.includes("\u0000") || sessionId.includes("\u0000")) return null;
    return {
      kind: "saved",
      path,
      pathKey,
      sessionId,
      key: savedConversationIdentityKey(pathKey, sessionId),
    };
  }
  if (target.kind === "transient") {
    const token = typeof target.token === "string" ? target.token.trim() : "";
    if (!token || token.includes("\u0000")) return null;
    return {
      kind: "transient",
      token,
      key: transientConversationIdentityKey(token),
    };
  }
  return null;
}

function normalizeStoredIdentity(identity) {
  if (!identity || typeof identity !== "object" || Array.isArray(identity)) return null;
  if (identity.kind === "saved") {
    const path = typeof identity.path === "string" ? identity.path.trim() : "";
    const sessionId = typeof identity.sessionId === "string" ? identity.sessionId.trim() : "";
    const pathKey = typeof identity.pathKey === "string" && identity.pathKey ? identity.pathKey : sessionPathKey(path);
    if (!path || !pathKey || !sessionId || path.includes("\u0000") || sessionId.includes("\u0000")) return null;
    return { kind: "saved", path, pathKey, sessionId, key: savedConversationIdentityKey(pathKey, sessionId) };
  }
  if (identity.kind === "transient") {
    const token = typeof identity.token === "string" ? identity.token.trim() : "";
    if (!token || token.includes("\u0000")) return null;
    return { kind: "transient", token, key: transientConversationIdentityKey(token) };
  }
  return null;
}

function normalizeDraftRecord(record, fallbackNow) {
  if (!record || typeof record !== "object" || Array.isArray(record)) return null;
  if (typeof record.id !== "string" || !VALID_DRAFT_ID.test(record.id)) return null;
  if (typeof record.text !== "string" || !record.text.trim() || record.text.length > WORKSPACE_DRAFT_LIMITS.text) return null;
  if (record.cwd !== undefined && !validCwd(record.cwd)) return null;
  if (record.title !== undefined && !validTitle(record.title)) return null;
  if (record.pinOrder !== undefined && !validPinOrder(record.pinOrder)) return null;
  const out = {
    id: record.id,
    text: record.text,
    revision: safeNonNegativeInt(record.revision, 0),
    updatedAt: safeNonNegativeInt(record.updatedAt, fallbackNow),
  };
  if (record.cwd) out.cwd = record.cwd;
  if (typeof record.title === "string" && record.title.trim()) out.title = record.title.trim();
  if (validPinOrder(record.pinOrder)) out.pinOrder = record.pinOrder;
  return out;
}

function normalizeComposerEntry(entry, fallbackNow, { allowOversizedText = false } = {}) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
  const identity = normalizeStoredIdentity(entry.identity);
  if (!identity) return null;
  if (typeof entry.text !== "string" || !entry.text.trim()) return null;
  if (!allowOversizedText && entry.text.length > WORKSPACE_DRAFT_LIMITS.text) return null;
  const out = {
    identity: identity.kind === "saved"
      ? { kind: "saved", path: identity.path, pathKey: identity.pathKey, sessionId: identity.sessionId }
      : { kind: "transient", token: identity.token },
    text: entry.text,
    updatedAt: safeNonNegativeInt(entry.updatedAt, fallbackNow),
    editSeq: safeNonNegativeInt(entry.editSeq, 0),
    version: safePositiveInt(entry.version) || 1,
  };
  if (isNonEmptyString(entry.lineageId, 160)) {
    out.lineageId = entry.lineageId.trim();
  }
  return out;
}

function emptyCatalog(timestamp) {
  return {
    legacyImported: false,
    updatedAt: timestamp,
    workingCopies: {},
    revisions: {},
    outgoingRecoveries: {},
    settledComposers: {},
    legacyRecoveryComposers: {},
    disposedDrafts: {},
    disposedComposers: {},
  };
}

function emptyWorkingCopy(workspaceId, timestamp) {
  return {
    workspaceId,
    boot: null,
    activationGeneration: null,
    baseRevisionId: null,
    sourceNamedWorkspaceId: null,
    sourceNamedRevisionId: null,
    dirty: false,
    updatedAt: timestamp,
    activeDraftId: null,
    drafts: [],
    composers: {},
  };
}

function normalizeScopeDrafts(list, fallbackNow, { strictLimits = false, allowOversizedText = false } = {}) {
  const out = [];
  const seen = new Set();
  for (const item of Array.isArray(list) ? list : []) {
    if (strictLimits && item && typeof item.text === "string" && item.text.length > WORKSPACE_DRAFT_LIMITS.text) {
      throw new Error("Scoped workspace drafts exceed this version's text limit.");
    }
    const normalized = allowOversizedText
      ? (() => {
          if (!item || typeof item !== "object" || Array.isArray(item)) return null;
          if (typeof item.id !== "string" || !VALID_DRAFT_ID.test(item.id)) return null;
          if (typeof item.text !== "string" || !item.text.trim()) return null;
          if (item.cwd !== undefined && !validCwd(item.cwd)) return null;
          if (item.title !== undefined && !validTitle(item.title)) return null;
          if (item.pinOrder !== undefined && !validPinOrder(item.pinOrder)) return null;
          const rec = {
            id: item.id,
            text: item.text,
            revision: safeNonNegativeInt(item.revision, 0),
            updatedAt: safeNonNegativeInt(item.updatedAt, fallbackNow),
          };
          if (item.cwd) rec.cwd = item.cwd;
          if (typeof item.title === "string" && item.title.trim()) rec.title = item.title.trim();
          if (validPinOrder(item.pinOrder)) rec.pinOrder = item.pinOrder;
          return rec;
        })()
      : normalizeDraftRecord(item, fallbackNow);
    if (!normalized || seen.has(normalized.id)) continue;
    seen.add(normalized.id);
    out.push(normalized);
  }
  if (strictLimits && out.length > WORKSPACE_DRAFT_LIMITS.draftsPerScope) {
    throw new Error("Scoped workspace drafts exceed this version's draft limit.");
  }
  return out;
}

function normalizeScopeComposers(mapObj, fallbackNow, { savedOnly = false, strictLimits = false, limit = WORKSPACE_DRAFT_LIMITS.composersPerScope } = {}) {
  const out = {};
  if (!mapObj || typeof mapObj !== "object" || Array.isArray(mapObj)) return out;
  for (const [key, raw] of Object.entries(mapObj)) {
    if (strictLimits && raw && typeof raw.text === "string" && raw.text.length > WORKSPACE_DRAFT_LIMITS.text) {
      throw new Error("Scoped workspace drafts exceed this version's composer text limit.");
    }
    const entry = normalizeComposerEntry(raw, fallbackNow);
    if (!entry) continue;
    const identity = normalizeStoredIdentity(entry.identity);
    if (!identity || identity.key !== key) continue;
    if (savedOnly && identity.kind !== "saved") continue;
    out[key] = entry;
  }
  if (strictLimits && Object.keys(out).length > limit) {
    throw new Error("Scoped workspace drafts exceed this version's composer limit.");
  }
  return out;
}

function decodeDocument(raw, fallbackNow) {
  if (raw.length > WORKSPACE_DRAFT_LIMITS.serialized) {
    throw new Error("Scoped workspace drafts exceed this version's storage limit.");
  }
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || parsed.version !== 1 || !parsed.catalogs || typeof parsed.catalogs !== "object" || Array.isArray(parsed.catalogs)) {
    throw new Error("Scoped workspace drafts have an unsupported or invalid format.");
  }
  const catalogs = {};
  for (const [catalogId, rawCat] of Object.entries(parsed.catalogs)) {
    if (!isNonEmptyString(catalogId, 256) || !rawCat || typeof rawCat !== "object" || Array.isArray(rawCat)) continue;
    const cat = emptyCatalog(safeNonNegativeInt(rawCat.updatedAt, fallbackNow));
    cat.legacyImported = rawCat.legacyImported === true;

    if (rawCat.workingCopies && typeof rawCat.workingCopies === "object" && !Array.isArray(rawCat.workingCopies)) {
      for (const [wsId, rawWc] of Object.entries(rawCat.workingCopies)) {
        if (!isNonEmptyString(wsId, 160) || !rawWc || typeof rawWc !== "object" || Array.isArray(rawWc)) continue;
        const drafts = normalizeScopeDrafts(rawWc.drafts, fallbackNow, { strictLimits: true });
        const draftIds = new Set(drafts.map(d => d.id));
        const activeDraftId = rawWc.activeDraftId === "blank" || (typeof rawWc.activeDraftId === "string" && draftIds.has(rawWc.activeDraftId))
          ? rawWc.activeDraftId
          : null;
        cat.workingCopies[wsId] = {
          workspaceId: wsId,
          boot: isNonEmptyString(rawWc.boot, 160) ? rawWc.boot.trim() : null,
          activationGeneration: safePositiveInt(rawWc.activationGeneration),
          baseRevisionId: isNonEmptyString(rawWc.baseRevisionId, 160) ? rawWc.baseRevisionId.trim() : null,
          sourceNamedWorkspaceId: isNonEmptyString(rawWc.sourceNamedWorkspaceId, 160) ? rawWc.sourceNamedWorkspaceId.trim() : null,
          sourceNamedRevisionId: isNonEmptyString(rawWc.sourceNamedRevisionId, 160) ? rawWc.sourceNamedRevisionId.trim() : null,
          dirty: rawWc.dirty === true,
          updatedAt: safeNonNegativeInt(rawWc.updatedAt, fallbackNow),
          activeDraftId,
          drafts,
          composers: normalizeScopeComposers(rawWc.composers, fallbackNow, { strictLimits: true }),
        };
      }
    }

    if (rawCat.revisions && typeof rawCat.revisions === "object" && !Array.isArray(rawCat.revisions)) {
      for (const [revId, rawRev] of Object.entries(rawCat.revisions)) {
        if (!isNonEmptyString(revId, 160) || !rawRev || typeof rawRev !== "object" || Array.isArray(rawRev)) continue;
        const drafts = normalizeScopeDrafts(rawRev.drafts, fallbackNow, { strictLimits: true });
        const draftIds = new Set(drafts.map(d => d.id));
        const activeDraftId = rawRev.activeDraftId === "blank" || (typeof rawRev.activeDraftId === "string" && draftIds.has(rawRev.activeDraftId))
          ? rawRev.activeDraftId
          : null;
        cat.revisions[revId] = {
          revisionId: revId,
          kind: rawRev.kind === "automatic" ? "automatic" : "named",
          workspaceId: isNonEmptyString(rawRev.workspaceId, 160) ? rawRev.workspaceId.trim() : null,
          boot: isNonEmptyString(rawRev.boot, 160) ? rawRev.boot.trim() : null,
          originActivationGeneration: safePositiveInt(rawRev.originActivationGeneration),
          capturedAt: safeNonNegativeInt(rawRev.capturedAt, fallbackNow),
          activeDraftId,
          drafts,
          composers: normalizeScopeComposers(rawRev.composers, fallbackNow, { strictLimits: true }),
        };
      }
    }

    if (rawCat.outgoingRecoveries && typeof rawCat.outgoingRecoveries === "object" && !Array.isArray(rawCat.outgoingRecoveries)) {
      for (const [recKey, rawRec] of Object.entries(rawCat.outgoingRecoveries)) {
        if (!rawRec || typeof rawRec !== "object" || Array.isArray(rawRec)) continue;
        const wsId = isNonEmptyString(rawRec.workspaceId, 160) ? rawRec.workspaceId.trim() : "";
        const actGen = safePositiveInt(rawRec.activationGeneration);
        if (!wsId || !actGen || outgoingRecoveryKey(wsId, actGen) !== recKey) continue;
        const drafts = normalizeScopeDrafts(rawRec.drafts, fallbackNow, { strictLimits: true });
        const draftIds = new Set(drafts.map(d => d.id));
        const activeDraftId = rawRec.activeDraftId === "blank" || (typeof rawRec.activeDraftId === "string" && draftIds.has(rawRec.activeDraftId))
          ? rawRec.activeDraftId
          : null;
        cat.outgoingRecoveries[recKey] = {
          workspaceId: wsId,
          boot: isNonEmptyString(rawRec.boot, 160) ? rawRec.boot.trim() : null,
          activationGeneration: actGen,
          capturedAt: safeNonNegativeInt(rawRec.capturedAt, fallbackNow),
          activeDraftId,
          drafts,
          composers: normalizeScopeComposers(rawRec.composers, fallbackNow, { strictLimits: true }),
        };
      }
    }

    cat.settledComposers = normalizeScopeComposers(rawCat.settledComposers, fallbackNow, {
      savedOnly: true,
      strictLimits: true,
      limit: WORKSPACE_DRAFT_LIMITS.settledComposersPerCatalog,
    });

    if (rawCat.legacyRecoveryComposers && typeof rawCat.legacyRecoveryComposers === "object" && !Array.isArray(rawCat.legacyRecoveryComposers)) {
      for (const [recId, rawLegacy] of Object.entries(rawCat.legacyRecoveryComposers)) {
        if (!isNonEmptyString(recId, 600) || !rawLegacy || typeof rawLegacy !== "object" || Array.isArray(rawLegacy)) continue;
        if (!isNonEmptyString(rawLegacy.tabId, 512) || typeof rawLegacy.text !== "string" || !rawLegacy.text.trim()) continue;
        if (rawLegacy.text.length > WORKSPACE_DRAFT_LIMITS.text) {
          throw new Error("Scoped workspace drafts exceed this version's text limit.");
        }
        cat.legacyRecoveryComposers[recId] = {
          id: recId,
          source: rawLegacy.source === "mobile" ? "mobile" : "desktop",
          tabId: rawLegacy.tabId.trim(),
          text: rawLegacy.text,
          savedAt: parseTimestampMs(rawLegacy.savedAt),
          capturedAt: safeNonNegativeInt(rawLegacy.capturedAt, fallbackNow),
        };
      }
    }

    if (rawCat.disposedDrafts && typeof rawCat.disposedDrafts === "object" && !Array.isArray(rawCat.disposedDrafts)) {
      for (const [draftId, rawDisp] of Object.entries(rawCat.disposedDrafts)) {
        if (!VALID_DRAFT_ID.test(draftId) || !rawDisp || typeof rawDisp !== "object") continue;
        cat.disposedDrafts[draftId] = {
          reason: rawDisp.reason === "sent" ? "sent" : "discarded",
          at: safeNonNegativeInt(rawDisp.at, fallbackNow),
          revision: safeNonNegativeInt(rawDisp.revision, 0),
        };
      }
    }

    if (rawCat.disposedComposers && typeof rawCat.disposedComposers === "object" && !Array.isArray(rawCat.disposedComposers)) {
      for (const [dispKey, rawDisp] of Object.entries(rawCat.disposedComposers)) {
        if (!isNonEmptyString(dispKey, 4600) || !rawDisp || typeof rawDisp !== "object") continue;
        const entry = {
          reason: rawDisp.reason === "sent" ? "sent" : "cleared",
          at: safeNonNegativeInt(rawDisp.at, fallbackNow),
          editSeq: safeNonNegativeInt(rawDisp.editSeq, 0),
        };
        if (isNonEmptyString(rawDisp.lineageId, 160)) entry.lineageId = rawDisp.lineageId.trim();
        if (isNonEmptyString(rawDisp.identityKey, 4600)) entry.identityKey = rawDisp.identityKey;
        if (safePositiveInt(rawDisp.maxVersion)) entry.maxVersion = safePositiveInt(rawDisp.maxVersion);
        cat.disposedComposers[dispKey] = entry;
      }
    }

    catalogs[catalogId] = cat;
  }
  const decoded = { version: 1, catalogs };
  const limitError = checkDocumentLimits(decoded);
  if (limitError) throw new Error(limitError);
  return decoded;
}

function checkScopeLimits(scope, label) {
  const drafts = Array.isArray(scope?.drafts) ? scope.drafts : [];
  if (drafts.length > WORKSPACE_DRAFT_LIMITS.draftsPerScope) {
    return `The browser workspace draft storage limit was reached (${drafts.length}/${WORKSPACE_DRAFT_LIMITS.draftsPerScope} standalone drafts in ${label}).`;
  }
  for (const draft of drafts) {
    if (typeof draft?.text === "string" && draft.text.length > WORKSPACE_DRAFT_LIMITS.text) {
      return `A standalone draft in ${label} exceeds the browser text storage limit.`;
    }
  }
  const composers = scope?.composers && typeof scope.composers === "object" ? Object.values(scope.composers) : [];
  if (composers.length > WORKSPACE_DRAFT_LIMITS.composersPerScope) {
    return `The browser workspace draft storage limit was reached (${composers.length}/${WORKSPACE_DRAFT_LIMITS.composersPerScope} thread drafts in ${label}).`;
  }
  for (const entry of composers) {
    if (typeof entry?.text === "string" && entry.text.length > WORKSPACE_DRAFT_LIMITS.text) {
      return `A thread composer draft in ${label} exceeds the browser text storage limit.`;
    }
  }
  return null;
}

function checkDocumentLimits(candidateDoc) {
  const catalogEntries = Object.entries(candidateDoc?.catalogs || {});
  if (catalogEntries.length > WORKSPACE_DRAFT_LIMITS.catalogs) {
    return `The browser workspace draft storage limit was reached (${catalogEntries.length}/${WORKSPACE_DRAFT_LIMITS.catalogs} catalogs).`;
  }
  for (const [catalogId, cat] of catalogEntries) {
    const workingCopies = Object.entries(cat.workingCopies || {});
    if (workingCopies.length > WORKSPACE_DRAFT_LIMITS.workspacesPerCatalog) {
      return `The browser workspace draft storage limit was reached (${workingCopies.length}/${WORKSPACE_DRAFT_LIMITS.workspacesPerCatalog} workspaces in catalog ${catalogId}).`;
    }
    for (const [wsId, wc] of workingCopies) {
      const err = checkScopeLimits(wc, `workspace ${wsId}`);
      if (err) return err;
    }
    const revisions = Object.entries(cat.revisions || {});
    if (revisions.length > WORKSPACE_DRAFT_LIMITS.revisionsPerCatalog) {
      return `The browser workspace draft storage limit was reached (${revisions.length}/${WORKSPACE_DRAFT_LIMITS.revisionsPerCatalog} saved workspace revisions).`;
    }
    for (const [revId, rev] of revisions) {
      const err = checkScopeLimits(rev, `revision ${revId}`);
      if (err) return err;
    }
    const recoveries = Object.entries(cat.outgoingRecoveries || {});
    if (recoveries.length > WORKSPACE_DRAFT_LIMITS.outgoingRecoveriesPerCatalog) {
      return `The browser workspace draft storage limit was reached (${recoveries.length}/${WORKSPACE_DRAFT_LIMITS.outgoingRecoveriesPerCatalog} outgoing recovery snapshots).`;
    }
    for (const [recKey, rec] of recoveries) {
      const err = checkScopeLimits(rec, `outgoing recovery ${recKey}`);
      if (err) return err;
    }
    const settled = Object.values(cat.settledComposers || {});
    if (settled.length > WORKSPACE_DRAFT_LIMITS.settledComposersPerCatalog) {
      return `The browser workspace draft storage limit was reached (${settled.length}/${WORKSPACE_DRAFT_LIMITS.settledComposersPerCatalog} settled thread drafts).`;
    }
    for (const entry of settled) {
      if (typeof entry?.text === "string" && entry.text.length > WORKSPACE_DRAFT_LIMITS.text) {
        return "A settled thread composer draft exceeds the browser text storage limit.";
      }
    }
    const legacyRec = Object.values(cat.legacyRecoveryComposers || {});
    if (legacyRec.length > WORKSPACE_DRAFT_LIMITS.legacyRecoveryComposersPerCatalog) {
      return `The browser workspace draft storage limit was reached (${legacyRec.length}/${WORKSPACE_DRAFT_LIMITS.legacyRecoveryComposersPerCatalog} legacy recovery drafts).`;
    }
    for (const entry of legacyRec) {
      if (typeof entry?.text === "string" && entry.text.length > WORKSPACE_DRAFT_LIMITS.text) {
        return "A legacy recovery draft exceeds the browser text storage limit.";
      }
    }
  }
  return null;
}

function isNewerComposer(candidate, existing) {
  if (!existing) return true;
  if (candidate.updatedAt !== existing.updatedAt) return candidate.updatedAt > existing.updatedAt;
  return (candidate.editSeq || 0) >= (existing.editSeq || 0);
}

function isNewerDraft(candidate, existing) {
  if (!existing) return true;
  if (candidate.updatedAt !== existing.updatedAt) return candidate.updatedAt > existing.updatedAt;
  return (candidate.revision || 0) >= (existing.revision || 0);
}

function isDraftDisposed(draft, disposedMap, snapshotCapturedAt = null) {
  const disp = disposedMap?.[draft.id];
  if (!disp) return false;
  const dispRev = safeNonNegativeInt(disp.revision, 0);
  const draftRev = safeNonNegativeInt(draft.revision, 0);
  if (dispRev > 0) {
    return draftRev <= dispRev;
  }
  if (snapshotCapturedAt !== null && disp.at >= snapshotCapturedAt) return true;
  return disp.at >= (draft.updatedAt || 0);
}

function isComposerDisposed(identityKey, entry, disposedMap, snapshotCapturedAt = null) {
  if (!entry || !disposedMap) return false;
  if (entry.lineageId) {
    const disp = disposedMap[entry.lineageId];
    if (!disp) return false;
    if (safePositiveInt(disp.maxVersion)) {
      return (safePositiveInt(entry.version) || 1) <= disp.maxVersion;
    }
    if (snapshotCapturedAt !== null && disp.at >= snapshotCapturedAt) {
      return (entry.updatedAt || 0) <= disp.at;
    }
    if (disp.at > (entry.updatedAt || 0)) return true;
    return disp.at === (entry.updatedAt || 0) && disp.editSeq >= (entry.editSeq || 0);
  }
  // Backward compatibility only for pre-lineage entries decoded from older v1 storage.
  const legacyDisp = disposedMap[identityKey];
  if (!legacyDisp || legacyDisp.lineageId) return false;
  if (snapshotCapturedAt !== null && legacyDisp.at >= snapshotCapturedAt) {
    return (entry.updatedAt || 0) <= legacyDisp.at;
  }
  if (legacyDisp.at > (entry.updatedAt || 0)) return true;
  return legacyDisp.at === (entry.updatedAt || 0) && legacyDisp.editSeq >= (entry.editSeq || 0);
}

function pruneMapByTimestamp(mapObj, limit, getTs, protectedKeys = new Set()) {
  const entries = Object.entries(mapObj);
  if (entries.length <= limit) return;
  entries.sort((left, right) => {
    const leftProtected = protectedKeys.has(left[0]) ? 1 : 0;
    const rightProtected = protectedKeys.has(right[0]) ? 1 : 0;
    if (leftProtected !== rightProtected) return rightProtected - leftProtected;
    return (getTs(right[1]) || 0) - (getTs(left[1]) || 0);
  });
  const keep = new Set(entries.slice(0, limit).map(([k]) => k));
  for (const key of Object.keys(mapObj)) {
    if (!keep.has(key)) delete mapObj[key];
  }
}

function scopeHasText(scope) {
  if (!scope || typeof scope !== "object") return false;
  if (Array.isArray(scope.drafts) && scope.drafts.some(d => typeof d?.text === "string" && d.text.trim().length > 0)) {
    return true;
  }
  if (scope.composers && typeof scope.composers === "object") {
    for (const entry of Object.values(scope.composers)) {
      if (typeof entry?.text === "string" && entry.text.trim().length > 0) return true;
    }
  }
  return false;
}

function catalogHasText(cat) {
  if (!cat || typeof cat !== "object") return false;
  for (const wc of Object.values(cat.workingCopies || {})) {
    if (scopeHasText(wc)) return true;
  }
  for (const rev of Object.values(cat.revisions || {})) {
    if (scopeHasText(rev)) return true;
  }
  for (const rec of Object.values(cat.outgoingRecoveries || {})) {
    if (scopeHasText(rec)) return true;
  }
  if (Object.values(cat.settledComposers || {}).some(e => typeof e?.text === "string" && e.text.trim().length > 0)) {
    return true;
  }
  if (Object.values(cat.legacyRecoveryComposers || {}).some(e => typeof e?.text === "string" && e.text.trim().length > 0)) {
    return true;
  }
  return false;
}

/**
 * Only evicts text-free containers when over limit; never silently drops unsent text.
 */
function pruneEmptyEntriesByTimestamp(mapObj, limit, getTs, hasTextFn, protectedKeys = new Set()) {
  const entries = Object.entries(mapObj);
  if (entries.length <= limit) return;
  const removable = entries
    .filter(([key, value]) => !protectedKeys.has(key) && !hasTextFn(value))
    .sort((left, right) => (getTs(left[1]) || 0) - (getTs(right[1]) || 0));
  let excess = entries.length - limit;
  for (const [key] of removable) {
    if (excess <= 0) break;
    delete mapObj[key];
    excess -= 1;
  }
}

function assertCleanWireObject(value, context = "workspace payload", seen = new Set()) {
  if (!value || typeof value !== "object") return;
  if (seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) assertCleanWireObject(item, context, seen);
    return;
  }
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_WIRE_DRAFT_KEYS.has(key) && value[key] !== undefined) {
      throw new Error(`${context} must never transmit private draft field "${key}".`);
    }
    assertCleanWireObject(value[key], context, seen);
  }
}

/**
 * Builds the contract-compliant `POST /api/workspaces` request body.
 * Transmits only boolean draft hints (`hasLocalDraftsHint`, `localDraftsDirty`)
 * on supported servers and never includes draft IDs, text, attachments, or local refs.
 */
export function buildWorkspaceSaveBody({
  name,
  overwrite = false,
  groups = [],
  activeTabId = null,
  organization = null,
  hasLocalDraftsHint = false,
  localDraftsDirty = false,
} = {}) {
  const safeGroups = (Array.isArray(groups) ? groups : [])
    .filter(group => group && typeof group.title === "string" && Array.isArray(group.tabIds))
    .map(group => ({
      title: String(group.title),
      tabIds: group.tabIds.filter(id => typeof id === "string" && id),
    }));
  const base = {
    name: String(name || "").trim(),
    groups: safeGroups,
    activeTabId: typeof activeTabId === "string" && activeTabId ? activeTabId : null,
    ...(overwrite ? { overwrite: true } : {}),
  };
  const org = normalizeWorkspaceOrganizationContext(organization);
  if (!org) {
    assertCleanWireObject(base, "workspace save payload");
    return base;
  }
  const body = {
    ...base,
    boot: org.boot,
    catalogId: org.catalogId,
    workspaceId: org.workspaceId,
    activationGeneration: org.activationGeneration,
    hasLocalDraftsHint: Boolean(hasLocalDraftsHint),
    localDraftsDirty: Boolean(localDraftsDirty),
  };
  assertCleanWireObject(body, "workspace save payload");
  return body;
}

/**
 * Builds the contract-compliant `POST /api/workspaces/:id/load` request body.
 * Preserves legacy `saveCurrent` / `discardCurrent` payloads when `organization` is absent.
 */
export function buildWorkspaceLoadBody({
  organization = null,
  groups = [],
  activeTabId = null,
  hasLocalDraftsHint = false,
  localDraftsDirty = false,
  confirmedTabs = [],
  targetRevisionId = null,
  legacyDecision = null,
} = {}) {
  const org = normalizeWorkspaceOrganizationContext(organization);
  if (!org) {
    const legacy = legacyDecision && typeof legacyDecision === "object" ? structuredClone(legacyDecision) : {};
    assertCleanWireObject(legacy, "legacy workspace load payload");
    return legacy;
  }
  const safeGroups = (Array.isArray(groups) ? groups : [])
    .filter(group => group && typeof group.title === "string" && Array.isArray(group.tabIds))
    .map(group => ({
      title: String(group.title),
      tabIds: group.tabIds.filter(id => typeof id === "string" && id),
    }));
  const safeConfirmed = (Array.isArray(confirmedTabs) ? confirmedTabs : [])
    .filter(item => item && typeof item.id === "string" && item.id)
    .map(item => ({
      id: item.id,
      ...(typeof item.actionToken === "string" && item.actionToken ? { actionToken: item.actionToken } : {}),
    }));
  const body = {
    boot: org.boot,
    catalogId: org.catalogId,
    workspaceId: org.workspaceId,
    activationGeneration: org.activationGeneration,
    groups: safeGroups,
    activeTabId: typeof activeTabId === "string" && activeTabId ? activeTabId : null,
    hasLocalDraftsHint: Boolean(hasLocalDraftsHint),
    localDraftsDirty: Boolean(localDraftsDirty),
    replaceOpenTabs: true,
    autoSaveCurrent: true,
    confirmedTabs: safeConfirmed,
    ...(typeof targetRevisionId === "string" && targetRevisionId.trim() ? { targetRevisionId: targetRevisionId.trim() } : {}),
  };
  assertCleanWireObject(body, "workspace load payload");
  return body;
}

/**
 * Reads unscoped legacy browser draft records without mutating or deleting them
 * so rollback to an older server remains intact (§8).
 */
export function readLegacyBrowserDraftSources({
  storage = () => globalThis.localStorage,
  draftStorageKey = DRAFT_STORAGE_KEY,
  desktopStorageKey = "pi-webui-composer-drafts-v1",
  mobileStorageKey = "pi-webui-mobile-continuity-v1",
  organizationStorageKey = SESSION_ORGANIZATION_STORAGE_KEY,
  shelfStorageKey = SESSION_SHELF_STORAGE_KEY,
} = {}) {
  const result = {
    standaloneDrafts: [],
    activeDraftId: null,
    composerDraftsByTabId: new Map(),
    composerDraftRecords: [],
    orgTabEvidence: [],
    shelfEvidence: null,
  };
  let store = null;
  try {
    store = typeof storage === "function" ? storage() : storage;
  } catch {
    return result;
  }
  if (!store || typeof store.getItem !== "function") return result;

  const draftMetaById = new Map();
  try {
    const rawOrg = store.getItem(organizationStorageKey);
    const parsedOrg = rawOrg ? JSON.parse(rawOrg) : null;
    if (parsedOrg?.version === 1 && Array.isArray(parsedOrg.entries)) {
      for (const entry of parsedOrg.entries) {
        if (typeof entry?.draftId === "string" && VALID_DRAFT_ID.test(entry.draftId)) {
          draftMetaById.set(entry.draftId, {
            ...(typeof entry.title === "string" && entry.title.trim() && validTitle(entry.title.trim()) ? { title: entry.title.trim() } : {}),
            ...(validPinOrder(entry.pin) ? { pinOrder: entry.pin } : {}),
          });
          continue;
        }
        if (isNonEmptyString(entry?.tabId, 1024)) {
          const path = typeof entry.path === "string" ? entry.path.trim() : "";
          const sessionId = typeof entry.sessionId === "string" ? entry.sessionId.trim() : "";
          result.orgTabEvidence.push({
            tabId: entry.tabId.trim(),
            boot: typeof entry.boot === "string" ? entry.boot.trim() : "",
            sessionId,
            path,
            pathKey: path ? sessionPathKey(path) : "",
          });
        }
      }
    }
  } catch {
    // Ignore unreadable legacy organization records.
  }

  try {
    const rawShelf = store.getItem(shelfStorageKey);
    const parsedShelf = rawShelf ? JSON.parse(rawShelf) : null;
    if (parsedShelf?.v === 1 && Array.isArray(parsedShelf.settled)) {
      const settled = [];
      for (const item of parsedShelf.settled) {
        if (!isNonEmptyString(item?.id, 512) || typeof item.identity !== "string") continue;
        try {
          const idPair = JSON.parse(item.identity);
          if (!Array.isArray(idPair) || idPair.length !== 2) continue;
          if (typeof idPair[0] !== "string" || !idPair[0] || typeof idPair[1] !== "string") continue;
          settled.push({
            id: item.id.trim(),
            createdAt: idPair[0],
            sessionFile: idPair[1],
            pathKey: idPair[1] ? sessionPathKey(idPair[1]) : "",
          });
        } catch {
          // Skip malformed shelf identity tuple.
        }
      }
      result.shelfEvidence = {
        initialBoot: typeof parsedShelf.initialBoot === "string" ? parsedShelf.initialBoot.trim() : "",
        settled,
      };
    }
  } catch {
    // Ignore unreadable legacy shelf records.
  }

  try {
    const rawDrafts = store.getItem(draftStorageKey);
    const parsedDrafts = rawDrafts ? JSON.parse(rawDrafts) : null;
    if (parsedDrafts?.version === 1 && Array.isArray(parsedDrafts.records)) {
      const seen = new Set();
      for (const record of parsedDrafts.records) {
        if (!record || typeof record.id !== "string" || !VALID_DRAFT_ID.test(record.id) || seen.has(record.id)) continue;
        if (typeof record.text !== "string" || !record.text.trim() || record.text.length > WORKSPACE_DRAFT_LIMITS.text) continue;
        seen.add(record.id);
        const meta = draftMetaById.get(record.id) || {};
        const normalized = normalizeDraftRecord({
          ...record,
          ...(meta.title ? { title: meta.title } : {}),
          ...(meta.pinOrder ? { pinOrder: meta.pinOrder } : {}),
        }, 0);
        if (normalized) result.standaloneDrafts.push(normalized);
      }
      if (parsedDrafts.activeId === "blank" || (typeof parsedDrafts.activeId === "string" && seen.has(parsedDrafts.activeId))) {
        result.activeDraftId = parsedDrafts.activeId;
      }
    }
  } catch {
    // Ignore unreadable legacy standalone drafts.
  }

  for (const [source, key] of [["desktop", desktopStorageKey], ["mobile", mobileStorageKey]]) {
    try {
      const raw = store.getItem(key);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed?.v === 1 && parsed.drafts && typeof parsed.drafts === "object" && !Array.isArray(parsed.drafts)) {
        const savedAt = parseTimestampMs(parsed.savedAt);
        for (const [tabId, text] of Object.entries(parsed.drafts)) {
          if (typeof tabId === "string" && tabId && typeof text === "string" && text.trim()) {
            const bounded = text.slice(0, WORKSPACE_DRAFT_LIMITS.text);
            if (!result.composerDraftsByTabId.has(tabId)) {
              result.composerDraftsByTabId.set(tabId, bounded);
            }
            result.composerDraftRecords.push({
              source,
              tabId,
              text: bounded,
              savedAt,
            });
          }
        }
      }
    } catch {
      // Ignore unreadable legacy composer storage.
    }
  }

  return result;
}

/**
 * Verifies positive, unambiguous continuity evidence before binding a legacy
 * bare-tabId composer draft to a live conversation. Never binds on bare tabId alone.
 */
function hasVerifiedLegacyTabContinuity(tab, context, legacyRecord, sources) {
  if (!tab || !context || !legacyRecord || !sources) return false;
  if (typeof tab.id !== "string" || !tab.id || tab.id !== legacyRecord.tabId) return false;
  const identity = resolveTabConversationIdentity(tab);
  if (!identity) return false;

  const tabCreatedAtStr = typeof tab.createdAt === "string" ? tab.createdAt.trim() : "";
  const tabCreatedMs = parseTimestampMs(tab.createdAt);
  if (legacyRecord.savedAt !== null && tabCreatedMs !== null && tabCreatedMs > legacyRecord.savedAt) {
    return false;
  }

  const orgEvidence = Array.isArray(sources.orgTabEvidence) ? sources.orgTabEvidence : [];
  const scopedTabId = tabCreatedAtStr ? `${tab.id}@${tabCreatedAtStr}` : "";
  const relatedOrg = orgEvidence.filter(e => e.tabId === tab.id || e.tabId.startsWith(`${tab.id}@`));

  let positiveProof = false;
  for (const entry of relatedOrg) {
    const exactScoped = Boolean(scopedTabId && entry.tabId === scopedTabId);
    const exactBare = entry.tabId === tab.id;
    const sameBoot = Boolean(entry.boot && entry.boot === context.boot);

    // A conflicting same-boot record for this bare tabId rejects binding.
    if (sameBoot && !exactScoped && !exactBare) {
      return false;
    }

    if (exactScoped) {
      if (entry.sessionId || entry.pathKey) {
        if (identity.kind !== "saved") return false;
        if (entry.sessionId && entry.sessionId !== identity.sessionId) return false;
        if (entry.pathKey && entry.pathKey !== identity.pathKey) return false;
        if (entry.sessionId && entry.pathKey) {
          positiveProof = true;
        } else if (sameBoot) {
          positiveProof = true;
        }
      } else if (sameBoot) {
        positiveProof = true;
      }
    } else if (exactBare && sameBoot) {
      if (entry.sessionId || entry.pathKey) {
        if (identity.kind !== "saved") return false;
        if (entry.sessionId !== identity.sessionId || entry.pathKey !== identity.pathKey) return false;
        positiveProof = true;
      }
    }
  }

  if (!positiveProof && sources.shelfEvidence && sources.shelfEvidence.initialBoot === context.boot && tabCreatedAtStr) {
    const shelfMatches = (sources.shelfEvidence.settled || []).filter(item => item.id === tab.id);
    if (shelfMatches.length === 1) {
      const mark = shelfMatches[0];
      if (mark.createdAt === tabCreatedAtStr) {
        if (!mark.sessionFile) {
          positiveProof = true;
        } else if (identity.kind === "saved" && mark.pathKey === identity.pathKey) {
          positiveProof = true;
        }
      }
    }
  }

  return positiveProof;
}

/**
 * Browser-local private draft store scoped by catalog, working workspace,
 * exact named/automatic revision, and verified conversation identity (§7b, §8).
 * Never sends draft IDs, text, attachments, or local refs to the server.
 */
export function createWorkspaceDraftStore({
  storage = () => globalThis.localStorage,
  now = Date.now,
  instanceId = defaultInstanceId(),
} = {}) {
  let activeContext = null;
  let doc = { version: 1, catalogs: {} };
  let unreadable = false;
  let error = "";
  let editCounter = 0;
  let lineageCounter = 0;

  // Per-instance touched maps protect split-pane concurrent edits during read-merge-write.
  const touchedWorkingDrafts = new Map(); // `${catalogId}\0${workspaceId}` -> Map(draftId -> { deleted, record })
  const touchedWorkingComposers = new Map(); // `${catalogId}\0${workspaceId}` -> Map(identityKey -> { deleted, entry })
  const touchedWorkingActivation = new Map(); // `${catalogId}\0${workspaceId}` -> { boot, activationGeneration }
  const touchedAuthoritativeRestores = new Map(); // `${catalogId}\0${workspaceId}` -> { boot, activationGeneration, baseRevisionId, capturedAt }
  const touchedOutgoingRecoveries = new Map(); // catalogId -> Map(recKey -> recoverySnapshot)
  const touchedSettledComposers = new Map(); // catalogId -> Map(identityKey -> { deleted, entry })
  const touchedLegacyRecovery = new Map(); // catalogId -> Map(recId -> { deleted, entry })
  const touchedDisposedDrafts = new Map(); // catalogId -> Map(draftId -> tombstone)
  const touchedDisposedComposers = new Map(); // catalogId -> Map(dispKey -> tombstone)
  const touchedRevisions = new Map(); // catalogId -> Map(revisionId -> revisionSnapshot)
  const touchedWorkingMeta = new Set(); // `${catalogId}\0${workspaceId}`
  const touchedCatalogImported = new Set(); // catalogId
  const knownRetiredBoots = new Set();

  // Per-instance knowledge maps prevent stale split panes from deleting unseen drafts
  // or resurrecting unseen edits/sends during capture.
  const lastKnownComposerTextByScope = new Map(); // `${catalogId}\0${workspaceId}` -> Map(identityKey -> text)
  const knownLocalDraftsByScope = new Map(); // `${catalogId}\0${workspaceId}` -> Map(draftId -> { revision, updatedAt })
  const recentComposerLineages = new Map(); // `${catalogId}\0${workspaceId}\0${identityKey}` -> { lineageId, version }

  function getStorage() {
    return typeof storage === "function" ? storage() : storage;
  }

  function nextEditSeq() {
    editCounter += 1;
    return editCounter;
  }

  function nextLineageId() {
    lineageCounter += 1;
    return `cl:${instanceId}:${lineageCounter}`;
  }

  function scopeKey(catalogId, workspaceId) {
    return `${catalogId}\u0000${workspaceId}`;
  }

  function recentLineageKey(catalogId, workspaceId, identityKey) {
    return `${catalogId}\u0000${workspaceId}\u0000${identityKey}`;
  }

  function mapEntry(outer, key) {
    let inner = outer.get(key);
    if (!inner) {
      inner = new Map();
      outer.set(key, inner);
    }
    return inner;
  }

  function ensureCatalog(targetDoc, catalogId) {
    if (!targetDoc.catalogs[catalogId]) {
      targetDoc.catalogs[catalogId] = emptyCatalog(now());
    }
    const cat = targetDoc.catalogs[catalogId];
    if (!cat.outgoingRecoveries) cat.outgoingRecoveries = {};
    if (!cat.legacyRecoveryComposers) cat.legacyRecoveryComposers = {};
    return cat;
  }

  function ensureWorkingCopy(catalog, workspaceId) {
    if (!catalog.workingCopies[workspaceId]) {
      catalog.workingCopies[workspaceId] = emptyWorkingCopy(workspaceId, now());
    }
    return catalog.workingCopies[workspaceId];
  }

  function isOlderActivation(candidateBoot, candidateAct, targetBoot, targetAct) {
    if (!safePositiveInt(targetAct)) return false;
    if (candidateBoot && targetBoot && candidateBoot !== targetBoot) {
      return knownRetiredBoots.has(candidateBoot) && !knownRetiredBoots.has(targetBoot);
    }
    return safePositiveInt(candidateAct) !== null && candidateAct < targetAct;
  }

  function isSameActivation(leftBoot, leftAct, rightBoot, rightAct) {
    if (!safePositiveInt(leftAct) || !safePositiveInt(rightAct)) return false;
    if (leftAct !== rightAct) return false;
    if (leftBoot && rightBoot && leftBoot !== rightBoot) return false;
    return true;
  }

  function mergeScopeSnapshotIntoRecovery(targetCat, catalogId, wsId, boot, activationGeneration, source, { recordTouched = false } = {}) {
    const actGen = safePositiveInt(activationGeneration);
    if (!wsId || !actGen || !source) return null;
    const recKey = outgoingRecoveryKey(wsId, actGen);
    const existing = targetCat.outgoingRecoveries[recKey] || null;
    const ts = Math.max(source.capturedAt || source.updatedAt || 0, existing?.capturedAt || 0, now());

    const draftsById = new Map((existing?.drafts || []).map(d => [d.id, structuredClone(d)]));
    for (const draft of source.drafts || []) {
      if (!draft?.id || !draft.text?.trim() || isDraftDisposed(draft, targetCat.disposedDrafts)) continue;
      if (isNewerDraft(draft, draftsById.get(draft.id))) {
        draftsById.set(draft.id, structuredClone(draft));
      }
    }
    for (const [id, draft] of [...draftsById]) {
      if (isDraftDisposed(draft, targetCat.disposedDrafts)) draftsById.delete(id);
    }

    const composers = existing?.composers ? structuredClone(existing.composers) : {};
    for (const [key, entry] of Object.entries(source.composers || {})) {
      if (!entry?.text?.trim() || isComposerDisposed(key, entry, targetCat.disposedComposers)) continue;
      if (isNewerComposer(entry, composers[key])) {
        composers[key] = structuredClone(entry);
      }
    }
    for (const [key, entry] of Object.entries(composers)) {
      if (isComposerDisposed(key, entry, targetCat.disposedComposers)) delete composers[key];
    }

    const nextDrafts = [...draftsById.values()];
    if (!existing && nextDrafts.length === 0 && Object.keys(composers).length === 0) {
      return null;
    }
    const validIds = new Set(nextDrafts.map(d => d.id));
    const candidateActive = source.activeDraftId ?? existing?.activeDraftId ?? null;
    const activeDraftId = candidateActive === "blank" || (typeof candidateActive === "string" && validIds.has(candidateActive))
      ? candidateActive
      : null;

    const mergedRec = {
      workspaceId: wsId,
      boot: boot || existing?.boot || null,
      activationGeneration: actGen,
      capturedAt: ts,
      activeDraftId,
      drafts: nextDrafts,
      composers,
    };
    targetCat.outgoingRecoveries[recKey] = mergedRec;
    if (recordTouched) {
      mapEntry(touchedOutgoingRecoveries, catalogId).set(recKey, structuredClone(mergedRec));
    }
    return mergedRec;
  }

  function applyDeltasIntoRecovery(targetCat, wsId, boot, activationGeneration, draftDeltas, composerDeltas, fallbackTs) {
    const actGen = safePositiveInt(activationGeneration);
    if (!wsId || !actGen) return;
    const recKey = outgoingRecoveryKey(wsId, actGen);
    let rec = targetCat.outgoingRecoveries[recKey];
    if (!rec) {
      rec = {
        workspaceId: wsId,
        boot: boot || null,
        activationGeneration: actGen,
        capturedAt: fallbackTs,
        activeDraftId: null,
        drafts: [],
        composers: {},
      };
    }
    const draftsById = new Map((rec.drafts || []).map(d => [d.id, d]));
    if (draftDeltas) {
      for (const [draftId, delta] of draftDeltas) {
        if (delta.deleted) {
          const existing = draftsById.get(draftId);
          if (!existing || delta.at >= (existing.updatedAt || 0)) {
            draftsById.delete(draftId);
          }
        } else if (delta.record && isNewerDraft(delta.record, draftsById.get(draftId))) {
          draftsById.set(draftId, structuredClone(delta.record));
        }
      }
    }
    for (const [draftId, draft] of [...draftsById]) {
      if (isDraftDisposed(draft, targetCat.disposedDrafts)) draftsById.delete(draftId);
    }
    rec.drafts = [...draftsById.values()];

    if (composerDeltas) {
      for (const [identityKey, delta] of composerDeltas) {
        if (delta.deleted) {
          const existing = rec.composers[identityKey];
          if (!existing || delta.at >= (existing.updatedAt || 0)) {
            delete rec.composers[identityKey];
          }
        } else if (delta.entry && isNewerComposer(delta.entry, rec.composers[identityKey])) {
          rec.composers[identityKey] = structuredClone(delta.entry);
        }
      }
    }
    for (const [identityKey, entry] of Object.entries(rec.composers)) {
      if (isComposerDisposed(identityKey, entry, targetCat.disposedComposers)) {
        delete rec.composers[identityKey];
      }
    }
    rec.capturedAt = Math.max(rec.capturedAt || 0, fallbackTs);
    if (rec.drafts.length > 0 || Object.keys(rec.composers).length > 0 || targetCat.outgoingRecoveries[recKey]) {
      targetCat.outgoingRecoveries[recKey] = rec;
    }
  }

  function readDiskDoc() {
    if (unreadable) return null;
    try {
      const store = getStorage();
      if (!store || typeof store.getItem !== "function") {
        throw new Error("Browser storage is unavailable.");
      }
      const raw = store.getItem(WORKSPACE_DRAFT_STORAGE_KEY);
      if (raw === null) return { version: 1, catalogs: {} };
      return decodeDocument(raw, now());
    } catch (cause) {
      unreadable = true;
      error = `Workspace drafts could not be loaded. ${cause.message || cause} Existing storage is unchanged; drafts remain recoverable in this page only.`;
      return null;
    }
  }

  function initFromStorage() {
    const loaded = readDiskDoc();
    if (loaded) doc = loaded;
  }

  function clearTouchedState() {
    touchedWorkingDrafts.clear();
    touchedWorkingComposers.clear();
    touchedWorkingActivation.clear();
    touchedAuthoritativeRestores.clear();
    touchedOutgoingRecoveries.clear();
    touchedSettledComposers.clear();
    touchedLegacyRecovery.clear();
    touchedDisposedDrafts.clear();
    touchedDisposedComposers.clear();
    touchedRevisions.clear();
    touchedWorkingMeta.clear();
    touchedCatalogImported.clear();
  }

  function syncLocalKnowledgeForScope(catalogId, workspaceId, wc) {
    const sk = scopeKey(catalogId, workspaceId);
    const knownComposers = mapEntry(lastKnownComposerTextByScope, sk);
    knownComposers.clear();
    for (const [key, entry] of Object.entries(wc.composers || {})) {
      if (entry?.text) {
        knownComposers.set(key, entry.text);
        if (entry.lineageId) {
          recentComposerLineages.set(recentLineageKey(catalogId, workspaceId, key), {
            lineageId: entry.lineageId,
            version: safePositiveInt(entry.version) || 1,
          });
        }
      }
    }
    const knownDrafts = mapEntry(knownLocalDraftsByScope, sk);
    knownDrafts.clear();
    for (const draft of wc.drafts || []) {
      knownDrafts.set(draft.id, { revision: draft.revision || 0, updatedAt: draft.updatedAt || 0 });
    }
  }

  function mergeIntoDocument(baseDoc, memoryDoc) {
    const merged = structuredClone(baseDoc);

    // Ensure every catalog present in memory exists in merged.
    for (const [catalogId, memCat] of Object.entries(memoryDoc.catalogs)) {
      const targetCat = ensureCatalog(merged, catalogId);
      if (touchedCatalogImported.has(catalogId) || memCat.legacyImported) {
        targetCat.legacyImported = targetCat.legacyImported || memCat.legacyImported;
      }
      targetCat.updatedAt = Math.max(targetCat.updatedAt || 0, memCat.updatedAt || 0);

      // Merge tombstones (keep newest per id/lineage across panes).
      for (const [draftId, disp] of Object.entries(memCat.disposedDrafts || {})) {
        const cur = targetCat.disposedDrafts[draftId];
        if (!cur || disp.at > cur.at || (disp.at === cur.at && disp.revision >= cur.revision)) {
          targetCat.disposedDrafts[draftId] = { ...disp };
        }
      }
      const extraDispDrafts = touchedDisposedDrafts.get(catalogId);
      if (extraDispDrafts) {
        for (const [draftId, disp] of extraDispDrafts) {
          const cur = targetCat.disposedDrafts[draftId];
          if (!cur || disp.at > cur.at || (disp.at === cur.at && disp.revision >= cur.revision)) {
            targetCat.disposedDrafts[draftId] = { ...disp };
          }
        }
      }

      for (const [dispKey, disp] of Object.entries(memCat.disposedComposers || {})) {
        const cur = targetCat.disposedComposers[dispKey];
        const nextMax = Math.max(safePositiveInt(cur?.maxVersion) || 0, safePositiveInt(disp?.maxVersion) || 0);
        if (!cur || disp.at > cur.at || (disp.at === cur.at && disp.editSeq >= cur.editSeq) || nextMax > (cur.maxVersion || 0)) {
          targetCat.disposedComposers[dispKey] = {
            ...disp,
            ...(nextMax > 0 ? { maxVersion: nextMax } : {}),
          };
        }
      }
      const extraDispComposers = touchedDisposedComposers.get(catalogId);
      if (extraDispComposers) {
        for (const [dispKey, disp] of extraDispComposers) {
          const cur = targetCat.disposedComposers[dispKey];
          const nextMax = Math.max(safePositiveInt(cur?.maxVersion) || 0, safePositiveInt(disp?.maxVersion) || 0);
          if (!cur || disp.at > cur.at || (disp.at === cur.at && disp.editSeq >= cur.editSeq) || nextMax > (cur.maxVersion || 0)) {
            targetCat.disposedComposers[dispKey] = {
              ...disp,
              ...(nextMax > 0 ? { maxVersion: nextMax } : {}),
            };
          }
        }
      }

      // Merge touched revisions (never clobber unrelated revisions saved by another pane).
      const revDeltas = touchedRevisions.get(catalogId);
      if (revDeltas) {
        for (const [revId, revSnap] of revDeltas) {
          const existingRev = targetCat.revisions[revId];
          if (!existingRev || revSnap.capturedAt >= existingRev.capturedAt) {
            targetCat.revisions[revId] = structuredClone(revSnap);
          }
        }
      }

      // Merge outgoing recoveries per (workspaceId, activationGeneration).
      for (const [recKey, memRec] of Object.entries(memCat.outgoingRecoveries || {})) {
        if (!targetCat.outgoingRecoveries[recKey]) {
          mergeScopeSnapshotIntoRecovery(targetCat, catalogId, memRec.workspaceId, memRec.boot, memRec.activationGeneration, memRec);
        }
      }
      const recDeltas = touchedOutgoingRecoveries.get(catalogId);
      if (recDeltas) {
        for (const [, recSnap] of recDeltas) {
          mergeScopeSnapshotIntoRecovery(targetCat, catalogId, recSnap.workspaceId, recSnap.boot, recSnap.activationGeneration, recSnap);
        }
      }

      // Merge legacy manual-recovery composers.
      for (const [recId, entry] of Object.entries(memCat.legacyRecoveryComposers || {})) {
        if (!targetCat.legacyRecoveryComposers[recId]) {
          targetCat.legacyRecoveryComposers[recId] = structuredClone(entry);
        }
      }
      const legacyDeltas = touchedLegacyRecovery.get(catalogId);
      if (legacyDeltas) {
        for (const [recId, delta] of legacyDeltas) {
          if (delta.deleted) {
            delete targetCat.legacyRecoveryComposers[recId];
          } else if (delta.entry) {
            targetCat.legacyRecoveryComposers[recId] = structuredClone(delta.entry);
          }
        }
      }

      // Merge touched settled composers.
      const settledDeltas = touchedSettledComposers.get(catalogId);
      if (settledDeltas) {
        for (const [identityKey, delta] of settledDeltas) {
          if (delta.deleted) {
            const diskEntry = targetCat.settledComposers[identityKey];
            if (!diskEntry || delta.at >= diskEntry.updatedAt) {
              delete targetCat.settledComposers[identityKey];
            }
          } else if (delta.entry && isNewerComposer(delta.entry, targetCat.settledComposers[identityKey])) {
            targetCat.settledComposers[identityKey] = structuredClone(delta.entry);
          }
        }
      }
      for (const [identityKey, entry] of Object.entries(targetCat.settledComposers)) {
        if (isComposerDisposed(identityKey, entry, targetCat.disposedComposers)) {
          delete targetCat.settledComposers[identityKey];
        }
      }

      // Merge working copies scoped by activation so authoritative restores replace older
      // activations cleanly while stale split panes never pollute newer activations.
      for (const [wsId, memWc] of Object.entries(memCat.workingCopies || {})) {
        const sk = scopeKey(catalogId, wsId);
        const draftDeltas = touchedWorkingDrafts.get(sk);
        const composerDeltas = touchedWorkingComposers.get(sk);
        const metaTouched = touchedWorkingMeta.has(sk);
        const authRestore = touchedAuthoritativeRestores.get(sk) || null;
        const editAct = touchedWorkingActivation.get(sk) || {
          boot: memWc.boot || null,
          activationGeneration: memWc.activationGeneration || null,
        };

        if (!draftDeltas && !composerDeltas && !metaTouched && !authRestore && targetCat.workingCopies[wsId]) {
          continue;
        }
        const hadDiskWc = Boolean(targetCat.workingCopies[wsId]);
        const targetWc = ensureWorkingCopy(targetCat, wsId);

        // Case 1: Stale split pane flushing edits from a STRICTLY OLDER activation than disk.
        // Never pollute the newer working copy; route late edits into the originating activation's recovery.
        if (!authRestore && hadDiskWc && isOlderActivation(editAct.boot, editAct.activationGeneration, targetWc.boot, targetWc.activationGeneration)) {
          applyDeltasIntoRecovery(
            targetCat,
            wsId,
            editAct.boot,
            editAct.activationGeneration,
            draftDeltas,
            composerDeltas,
            memWc.updatedAt || now(),
          );
          continue;
        }

        // Case 2: Authoritative explicit revision restore for a NEWER/DIFFERENT activation.
        if (authRestore) {
          const diskAlreadyAtSameActivation = hadDiskWc && isSameActivation(
            authRestore.boot,
            authRestore.activationGeneration,
            targetWc.boot,
            targetWc.activationGeneration,
          );
          if (!diskAlreadyAtSameActivation) {
            // Preserve outgoing older-activation state in independent recovery before replacing working copy.
            if (hadDiskWc && safePositiveInt(targetWc.activationGeneration)) {
              mergeScopeSnapshotIntoRecovery(targetCat, catalogId, wsId, targetWc.boot, targetWc.activationGeneration, targetWc);
            }
            const nextDrafts = (memWc.drafts || [])
              .filter(d => !isDraftDisposed(d, targetCat.disposedDrafts))
              .map(d => structuredClone(d));
            const nextDraftIds = new Set(nextDrafts.map(d => d.id));
            const nextComposers = {};
            for (const [key, entry] of Object.entries(memWc.composers || {})) {
              if (!isComposerDisposed(key, entry, targetCat.disposedComposers)) {
                nextComposers[key] = structuredClone(entry);
              }
            }
            targetWc.boot = memWc.boot || null;
            targetWc.activationGeneration = memWc.activationGeneration;
            targetWc.baseRevisionId = memWc.baseRevisionId;
            targetWc.sourceNamedWorkspaceId = memWc.sourceNamedWorkspaceId;
            targetWc.sourceNamedRevisionId = memWc.sourceNamedRevisionId;
            targetWc.dirty = memWc.dirty;
            targetWc.activeDraftId = memWc.activeDraftId === "blank" || (typeof memWc.activeDraftId === "string" && nextDraftIds.has(memWc.activeDraftId))
              ? memWc.activeDraftId
              : null;
            targetWc.drafts = nextDrafts;
            targetWc.composers = nextComposers;
            targetWc.updatedAt = Math.max(targetWc.updatedAt || 0, memWc.updatedAt || 0);
            continue;
          }
          // Disk is ALREADY at this exact activation (another pane restored & possibly edited it).
          // Protect edits made in the same activation; only fall through if this pane also has
          // explicit post-restore user edits to merge.
          if (!draftDeltas && !composerDeltas) continue;
        }

        // Case 3: Normal same-activation (or first-time) per-draft and per-composer merge.
        if (metaTouched) {
          const newerActivation = safePositiveInt(memWc.activationGeneration) !== null
            && (!safePositiveInt(targetWc.activationGeneration)
              || (memWc.boot === targetWc.boot && memWc.activationGeneration > targetWc.activationGeneration)
              || (memWc.boot && targetWc.boot && memWc.boot !== targetWc.boot && knownRetiredBoots.has(targetWc.boot)));
          if (newerActivation || memWc.updatedAt >= (targetWc.updatedAt || 0) || !targetWc.activationGeneration) {
            targetWc.boot = memWc.boot || targetWc.boot || null;
            targetWc.activationGeneration = memWc.activationGeneration ?? targetWc.activationGeneration;
            targetWc.baseRevisionId = memWc.baseRevisionId;
            targetWc.sourceNamedWorkspaceId = memWc.sourceNamedWorkspaceId;
            targetWc.sourceNamedRevisionId = memWc.sourceNamedRevisionId;
            targetWc.dirty = memWc.dirty;
            targetWc.activeDraftId = memWc.activeDraftId;
            targetWc.updatedAt = Math.max(targetWc.updatedAt || 0, memWc.updatedAt || 0);
          }
        }

        const mergedDraftsById = new Map((targetWc.drafts || []).map(d => [d.id, d]));
        if (draftDeltas) {
          for (const [draftId, delta] of draftDeltas) {
            if (delta.deleted) {
              const existing = mergedDraftsById.get(draftId);
              if (!existing || delta.at >= (existing.updatedAt || 0)) {
                mergedDraftsById.delete(draftId);
              }
            } else if (delta.record && isNewerDraft(delta.record, mergedDraftsById.get(draftId))) {
              mergedDraftsById.set(draftId, structuredClone(delta.record));
            }
          }
        }
        for (const [draftId, draft] of [...mergedDraftsById]) {
          if (isDraftDisposed(draft, targetCat.disposedDrafts)) mergedDraftsById.delete(draftId);
        }
        // Never silently truncate drafts beyond limit; persist() rejects overflow with recovery.
        targetWc.drafts = [...mergedDraftsById.values()];
        if (targetWc.activeDraftId && targetWc.activeDraftId !== "blank" && !mergedDraftsById.has(targetWc.activeDraftId)) {
          targetWc.activeDraftId = null;
        }

        if (composerDeltas) {
          for (const [identityKey, delta] of composerDeltas) {
            if (delta.deleted) {
              const existing = targetWc.composers[identityKey];
              if (!existing || delta.at >= (existing.updatedAt || 0)) {
                delete targetWc.composers[identityKey];
              }
            } else if (delta.entry && isNewerComposer(delta.entry, targetWc.composers[identityKey])) {
              targetWc.composers[identityKey] = structuredClone(delta.entry);
            }
          }
        }
        for (const [identityKey, entry] of Object.entries(targetWc.composers)) {
          if (isComposerDisposed(identityKey, entry, targetCat.disposedComposers)) {
            delete targetWc.composers[identityKey];
          }
        }

        // If an outgoing recovery already exists for this exact activation (another pane switched away
        // while this pane flushed a late edit), keep the outgoing recovery in sync too.
        if (safePositiveInt(editAct.activationGeneration)
          && targetCat.outgoingRecoveries[outgoingRecoveryKey(wsId, editAct.activationGeneration)]) {
          applyDeltasIntoRecovery(
            targetCat,
            wsId,
            editAct.boot,
            editAct.activationGeneration,
            draftDeltas,
            composerDeltas,
            memWc.updatedAt || now(),
          );
        }
      }

      // Only prune empty (text-free) containers and tombstones; never silently evict unsent text.
      const protectedWorkspaces = new Set();
      const protectedRevisions = new Set();
      if (activeContext && activeContext.catalogId === catalogId) {
        protectedWorkspaces.add(activeContext.workspaceId);
        if (activeContext.loadedRevisionId) protectedRevisions.add(activeContext.loadedRevisionId);
        if (activeContext.sourceNamedRevisionId) protectedRevisions.add(activeContext.sourceNamedRevisionId);
      }
      pruneEmptyEntriesByTimestamp(targetCat.workingCopies, WORKSPACE_DRAFT_LIMITS.workspacesPerCatalog, w => w.updatedAt, scopeHasText, protectedWorkspaces);
      pruneEmptyEntriesByTimestamp(targetCat.revisions, WORKSPACE_DRAFT_LIMITS.revisionsPerCatalog, r => r.capturedAt, scopeHasText, protectedRevisions);
      pruneEmptyEntriesByTimestamp(targetCat.outgoingRecoveries, WORKSPACE_DRAFT_LIMITS.outgoingRecoveriesPerCatalog, r => r.capturedAt, scopeHasText);
      pruneMapByTimestamp(targetCat.disposedDrafts, WORKSPACE_DRAFT_LIMITS.tombstonesPerCatalog, d => d.at);
      pruneMapByTimestamp(targetCat.disposedComposers, WORKSPACE_DRAFT_LIMITS.tombstonesPerCatalog, d => d.at);
    }

    const protectedCatalogs = new Set(activeContext ? [activeContext.catalogId] : []);
    pruneEmptyEntriesByTimestamp(merged.catalogs, WORKSPACE_DRAFT_LIMITS.catalogs, c => c.updatedAt, catalogHasText, protectedCatalogs);
    return merged;
  }

  function persist() {
    if (unreadable) return false;
    try {
      const store = getStorage();
      if (!store || typeof store.setItem !== "function") {
        throw new Error("Browser storage is unavailable.");
      }
      let baseDoc = { version: 1, catalogs: {} };
      const existingRaw = typeof store.getItem === "function" ? store.getItem(WORKSPACE_DRAFT_STORAGE_KEY) : null;
      if (existingRaw !== null) {
        try {
          baseDoc = decodeDocument(existingRaw, now());
        } catch (decodeCause) {
          unreadable = true;
          error = `Workspace drafts could not be saved because existing storage is unreadable. ${decodeCause.message || decodeCause} Drafts remain recoverable in this page only.`;
          return false;
        }
      }
      const merged = mergeIntoDocument(baseDoc, doc);
      const limitError = checkDocumentLimits(merged);
      if (limitError) {
        throw new Error(limitError);
      }
      const serialized = JSON.stringify(merged);
      if (serialized.length > WORKSPACE_DRAFT_LIMITS.serialized) {
        throw new Error("The browser workspace draft storage limit was reached.");
      }
      store.setItem(WORKSPACE_DRAFT_STORAGE_KEY, serialized);
      doc = merged;
      clearTouchedState();
      error = "";
      return true;
    } catch (cause) {
      error = `Workspace drafts could not be saved. ${cause.message || cause} Edits remain in this page only; copy them before closing or reloading.`;
      return false;
    }
  }

  function refreshFromStorageMerge() {
    if (unreadable) return false;
    try {
      const store = getStorage();
      if (!store || typeof store.getItem !== "function") return false;
      const raw = store.getItem(WORKSPACE_DRAFT_STORAGE_KEY);
      if (raw === null) return true;
      const diskDoc = decodeDocument(raw, now());
      doc = mergeIntoDocument(diskDoc, doc);
      return true;
    } catch {
      return false;
    }
  }

  function activeCatalogAndWorkingCopy() {
    if (!activeContext) return null;
    const catalog = ensureCatalog(doc, activeContext.catalogId);
    const wc = ensureWorkingCopy(catalog, activeContext.workspaceId);
    return { catalog, wc, catalogId: activeContext.catalogId, workspaceId: activeContext.workspaceId };
  }

  function writeDraftSnapshotToWorkingCopy(catalogId, workspaceId, snapshot, {
    markDirty = true,
    deletedIds = null,
    captureOnly = false,
  } = {}) {
    const catalog = ensureCatalog(doc, catalogId);
    const wc = ensureWorkingCopy(catalog, workspaceId);
    const ts = now();
    const sk = scopeKey(catalogId, workspaceId);
    const deltas = mapEntry(touchedWorkingDrafts, sk);
    const knownDrafts = mapEntry(knownLocalDraftsByScope, sk);
    const editBoot = activeContext && activeContext.catalogId === catalogId && activeContext.workspaceId === workspaceId
      ? activeContext.boot
      : wc.boot;
    const editAct = activeContext && activeContext.catalogId === catalogId && activeContext.workspaceId === workspaceId
      ? activeContext.activationGeneration
      : wc.activationGeneration;
    if (safePositiveInt(editAct)) {
      touchedWorkingActivation.set(sk, { boot: editBoot || null, activationGeneration: editAct });
    }

    const incoming = normalizeScopeDrafts(snapshot?.records || [], ts, { allowOversizedText: true });
    const incomingIds = new Set(incoming.map(d => d.id));
    const currentById = new Map((wc.drafts || []).map(d => [d.id, d]));

    // Only delete drafts that THIS pane explicitly deleted (never unseen drafts merged from storage).
    if (!captureOnly) {
      const explicitDeletes = Array.isArray(deletedIds)
        ? deletedIds
        : [...knownDrafts.keys()].filter(id => !incomingIds.has(id));
      for (const delId of explicitDeletes) {
        if (currentById.has(delId)) {
          currentById.delete(delId);
        }
        deltas.set(delId, { deleted: true, at: ts });
        knownDrafts.delete(delId);
      }
    }

    let anyChanged = false;
    for (const draft of incoming) {
      if (isDraftDisposed(draft, catalog.disposedDrafts)) continue;
      const existing = currentById.get(draft.id);
      const lastKnown = knownDrafts.get(draft.id);
      if (captureOnly) {
        // In capture mode, skip records unchanged in this pane so we never overwrite
        // newer edits or resurrect explicit deletions made by another split pane.
        if (lastKnown && lastKnown.revision === (draft.revision || 0) && lastKnown.updatedAt === (draft.updatedAt || 0)) {
          continue;
        }
        if (existing && !isNewerDraft(draft, existing)) {
          continue;
        }
      } else if (existing && !isNewerDraft(draft, existing)) {
        // Preserve a newer edit from another pane if our snapshot carries an older revision.
        continue;
      }
      currentById.set(draft.id, draft);
      deltas.set(draft.id, { deleted: false, record: structuredClone(draft) });
      knownDrafts.set(draft.id, { revision: draft.revision || 0, updatedAt: draft.updatedAt || 0 });
      anyChanged = true;
    }

    wc.drafts = [...currentById.values()];
    const validIds = new Set(wc.drafts.map(d => d.id));
    if (!captureOnly && snapshot && Object.prototype.hasOwnProperty.call(snapshot, "activeId")) {
      wc.activeDraftId = snapshot.activeId === "blank" || (typeof snapshot.activeId === "string" && validIds.has(snapshot.activeId))
        ? snapshot.activeId
        : null;
    } else if (captureOnly && !wc.activeDraftId && snapshot && Object.prototype.hasOwnProperty.call(snapshot, "activeId")) {
      if (snapshot.activeId === "blank" || (typeof snapshot.activeId === "string" && validIds.has(snapshot.activeId))) {
        wc.activeDraftId = snapshot.activeId;
      }
    }
    if (markDirty && (anyChanged || (!captureOnly && Array.isArray(deletedIds) && deletedIds.length > 0))) {
      wc.dirty = true;
    }
    if (anyChanged || !captureOnly) {
      wc.updatedAt = ts;
      catalog.updatedAt = ts;
      touchedWorkingMeta.add(sk);
    }
  }

  function writeComposerForTabInScope(catalogId, workspaceId, tab, text, { isExcludedSettled = false, markDirty = true } = {}) {
    const identity = resolveTabConversationIdentity(tab);
    if (!identity) return false;
    const catalog = ensureCatalog(doc, catalogId);
    const wc = ensureWorkingCopy(catalog, workspaceId);
    const ts = now();
    const trimmed = String(text ?? "");
    const hasText = Boolean(trimmed.trim());
    const storedIdentity = identity.kind === "saved"
      ? { kind: "saved", path: identity.path, pathKey: identity.pathKey, sessionId: identity.sessionId }
      : { kind: "transient", token: identity.token };

    if (isExcludedSettled) {
      if (identity.kind !== "saved") return false;
      const settledDeltas = mapEntry(touchedSettledComposers, catalogId);
      const prevSettled = catalog.settledComposers[identity.key];
      if (hasText) {
        if (prevSettled && prevSettled.text === trimmed) return true;
        const lineageId = prevSettled?.lineageId || nextLineageId();
        const version = prevSettled ? (safePositiveInt(prevSettled.version) || 1) + 1 : 1;
        const entry = {
          identity: storedIdentity,
          text: trimmed,
          updatedAt: ts,
          editSeq: nextEditSeq(),
          lineageId,
          version,
        };
        catalog.settledComposers[identity.key] = entry;
        settledDeltas.set(identity.key, { deleted: false, entry: structuredClone(entry) });
        recentComposerLineages.set(recentLineageKey(catalogId, workspaceId, identity.key), { lineageId, version });
      } else if (prevSettled) {
        if (prevSettled.lineageId) {
          recentComposerLineages.set(recentLineageKey(catalogId, workspaceId, identity.key), {
            lineageId: prevSettled.lineageId,
            version: safePositiveInt(prevSettled.version) || 1,
          });
        }
        delete catalog.settledComposers[identity.key];
        settledDeltas.set(identity.key, { deleted: true, at: ts });
      }
      catalog.updatedAt = ts;
      return true;
    }

    const sk = scopeKey(catalogId, workspaceId);
    const knownComposers = mapEntry(lastKnownComposerTextByScope, sk);
    const editBoot = activeContext && activeContext.catalogId === catalogId && activeContext.workspaceId === workspaceId
      ? activeContext.boot
      : wc.boot;
    const editAct = activeContext && activeContext.catalogId === catalogId && activeContext.workspaceId === workspaceId
      ? activeContext.activationGeneration
      : wc.activationGeneration;

    // If memory already observed a strictly newer activation on disk for this workspace,
    // route this stale pane's edit directly into its originating activation's outgoing recovery.
    if (isOlderActivation(editBoot, editAct, wc.boot, wc.activationGeneration)) {
      const recKey = outgoingRecoveryKey(workspaceId, editAct);
      const rec = catalog.outgoingRecoveries[recKey] || {
        workspaceId,
        boot: editBoot || null,
        activationGeneration: editAct,
        capturedAt: ts,
        activeDraftId: null,
        drafts: [],
        composers: {},
      };
      const prevRec = rec.composers[identity.key];
      if (hasText) {
        const lineageId = prevRec?.lineageId || nextLineageId();
        const version = prevRec ? (safePositiveInt(prevRec.version) || 1) + 1 : 1;
        rec.composers[identity.key] = {
          identity: storedIdentity,
          text: trimmed,
          updatedAt: ts,
          editSeq: nextEditSeq(),
          lineageId,
          version,
        };
        knownComposers.set(identity.key, trimmed);
      } else if (prevRec) {
        delete rec.composers[identity.key];
        knownComposers.set(identity.key, "");
      }
      rec.capturedAt = ts;
      catalog.outgoingRecoveries[recKey] = rec;
      mapEntry(touchedOutgoingRecoveries, catalogId).set(recKey, structuredClone(rec));
      catalog.updatedAt = ts;
      return true;
    }

    if (safePositiveInt(editAct)) {
      touchedWorkingActivation.set(sk, { boot: editBoot || null, activationGeneration: editAct });
    }
    const composerDeltas = mapEntry(touchedWorkingComposers, sk);
    const previous = wc.composers[identity.key];
    if (hasText) {
      if (previous && previous.text === trimmed) {
        knownComposers.set(identity.key, trimmed);
        return true;
      }
      const lineageId = previous?.lineageId || nextLineageId();
      const version = previous ? (safePositiveInt(previous.version) || 1) + 1 : 1;
      const entry = {
        identity: storedIdentity,
        text: trimmed,
        updatedAt: ts,
        editSeq: nextEditSeq(),
        lineageId,
        version,
      };
      wc.composers[identity.key] = entry;
      composerDeltas.set(identity.key, { deleted: false, entry: structuredClone(entry) });
      knownComposers.set(identity.key, trimmed);
      recentComposerLineages.set(recentLineageKey(catalogId, workspaceId, identity.key), { lineageId, version });
      if (markDirty) wc.dirty = true;
    } else if (previous) {
      if (previous.lineageId) {
        recentComposerLineages.set(recentLineageKey(catalogId, workspaceId, identity.key), {
          lineageId: previous.lineageId,
          version: safePositiveInt(previous.version) || 1,
        });
      }
      delete wc.composers[identity.key];
      composerDeltas.set(identity.key, { deleted: true, at: ts });
      knownComposers.set(identity.key, "");
      if (markDirty) wc.dirty = true;
    } else {
      knownComposers.set(identity.key, "");
    }
    wc.updatedAt = ts;
    catalog.updatedAt = ts;
    touchedWorkingMeta.add(sk);
    return true;
  }

  function captureScopeFromLive(catalogId, workspaceId, {
    tabs = [],
    composerEntries = [],
    draftSnapshot = null,
    excludedSettledTabIds = null,
    pinnedTabIds = null,
    markDirty = false,
  } = {}) {
    // Merge any concurrent split-pane edits from storage before snapshotting outgoing state.
    refreshFromStorageMerge();
    if (draftSnapshot) {
      writeDraftSnapshotToWorkingCopy(catalogId, workspaceId, draftSnapshot, {
        markDirty,
        deletedIds: [],
        captureOnly: true,
      });
    }
    const sk = scopeKey(catalogId, workspaceId);
    const knownComposers = mapEntry(lastKnownComposerTextByScope, sk);
    const tabById = new Map((Array.isArray(tabs) ? tabs : []).filter(tab => tab?.id).map(tab => [tab.id, tab]));
    const composerMap = composerEntries instanceof Map
      ? composerEntries
      : new Map(Array.isArray(composerEntries) ? composerEntries : []);
    for (const [tabId, text] of composerMap) {
      const tab = tabById.get(tabId);
      if (!tab) continue;
      const identity = resolveTabConversationIdentity(tab);
      if (!identity) continue;
      const nextText = String(text ?? "");
      const lastKnown = knownComposers.get(identity.key) ?? "";
      // Skip composers unchanged in this pane so stale captures never delete unseen
      // edits from another pane or resurrect prompts already sent by another pane.
      if (nextText === lastKnown) continue;
      const isExcludedSettled = Boolean(excludedSettledTabIds?.has(tabId) && !pinnedTabIds?.has(tabId));
      writeComposerForTabInScope(catalogId, workspaceId, tab, nextText, { isExcludedSettled, markDirty });
    }
  }

  function createRevisionSnapshotFromSource(catalogId, workspaceId, revisionId, kind, source, { boot = null, originActivationGeneration = null } = {}) {
    if (!isNonEmptyString(revisionId, 160) || !source) return null;
    const catalog = ensureCatalog(doc, catalogId);
    const ts = now();
    const filteredDrafts = (source.drafts || [])
      .filter(d => !isDraftDisposed(d, catalog.disposedDrafts))
      .map(d => structuredClone(d));
    const filteredComposers = {};
    for (const [key, entry] of Object.entries(source.composers || {})) {
      if (!isComposerDisposed(key, entry, catalog.disposedComposers)) {
        filteredComposers[key] = structuredClone(entry);
      }
    }
    const validIds = new Set(filteredDrafts.map(d => d.id));
    const activeDraftId = source.activeDraftId === "blank" || (typeof source.activeDraftId === "string" && validIds.has(source.activeDraftId))
      ? source.activeDraftId
      : null;
    const revSnapshot = {
      revisionId: revisionId.trim(),
      kind: kind === "automatic" ? "automatic" : "named",
      workspaceId,
      boot: boot || source.boot || null,
      originActivationGeneration: safePositiveInt(originActivationGeneration ?? source.activationGeneration),
      capturedAt: ts,
      activeDraftId,
      drafts: filteredDrafts,
      composers: filteredComposers,
    };
    catalog.revisions[revSnapshot.revisionId] = revSnapshot;
    mapEntry(touchedRevisions, catalogId).set(revSnapshot.revisionId, structuredClone(revSnapshot));
    catalog.updatedAt = ts;
    return revSnapshot;
  }

  function createRevisionSnapshotFromWorkingCopy(catalogId, workspaceId, revisionId, kind, { boot = null, originActivationGeneration = null } = {}) {
    if (!isNonEmptyString(revisionId, 160)) return null;
    const catalog = ensureCatalog(doc, catalogId);
    const wc = ensureWorkingCopy(catalog, workspaceId);
    return createRevisionSnapshotFromSource(catalogId, workspaceId, revisionId, kind, wc, {
      boot: boot || wc.boot || activeContext?.boot || null,
      originActivationGeneration: originActivationGeneration ?? wc.activationGeneration,
    });
  }

  /**
   * Binds `automaticDraft.revisionId` ONLY when provenance is positively matched
   * to an outgoing workspace + activation recovery (or explicit `savedAutomaticDraft`
   * on the direct outgoing transition).
   */
  function reconcileAutomaticDraftHint(catalogId, automaticDraft, { previousContext = null, savedAutomaticDraft = false } = {}) {
    if (!automaticDraft || typeof automaticDraft !== "object" || !isNonEmptyString(automaticDraft.revisionId, 160)) {
      return false;
    }
    const revId = automaticDraft.revisionId.trim();
    const originWs = isNonEmptyString(automaticDraft.originWorkspaceId, 160) ? automaticDraft.originWorkspaceId.trim() : null;
    const originAct = safePositiveInt(automaticDraft.originActivationGeneration);
    const catalog = ensureCatalog(doc, catalogId);

    if (originWs && originAct) {
      const rec = catalog.outgoingRecoveries[outgoingRecoveryKey(originWs, originAct)];
      if (!rec) return false;
      const existing = catalog.revisions[revId];
      if (!existing || (existing.originActivationGeneration === originAct && (rec.capturedAt || 0) >= (existing.capturedAt || 0))) {
        createRevisionSnapshotFromSource(catalogId, originWs, revId, "automatic", rec, {
          boot: rec.boot,
          originActivationGeneration: originAct,
        });
        return true;
      }
      return false;
    }

    // Fallback when server omits originActivationGeneration ONLY on the direct
    // transition that explicitly reports `savedAutomaticDraft: true`.
    if (savedAutomaticDraft && previousContext && previousContext.catalogId === catalogId
      && (!originWs || originWs === previousContext.workspaceId)) {
      const rec = catalog.outgoingRecoveries[outgoingRecoveryKey(previousContext.workspaceId, previousContext.activationGeneration)]
        || ensureWorkingCopy(catalog, previousContext.workspaceId);
      createRevisionSnapshotFromSource(catalogId, previousContext.workspaceId, revId, "automatic", rec, {
        boot: previousContext.boot,
        originActivationGeneration: previousContext.activationGeneration,
      });
      return true;
    }

    return false;
  }

  function importLegacyIntoInitialWorkspace(catalogId, workspaceId, context, { tabs = [], excludedSettledTabIds = null, pinnedTabIds = null, legacySources = null } = {}) {
    const catalog = ensureCatalog(doc, catalogId);
    if (catalog.legacyImported) return false;
    const sources = legacySources || readLegacyBrowserDraftSources({ storage: getStorage });
    const ts = now();
    const wc = ensureWorkingCopy(catalog, workspaceId);
    const sk = scopeKey(catalogId, workspaceId);
    let importedAny = false;

    if (Array.isArray(sources.standaloneDrafts) && sources.standaloneDrafts.length) {
      const existingIds = new Set(wc.drafts.map(d => d.id));
      const deltas = mapEntry(touchedWorkingDrafts, sk);
      const knownDrafts = mapEntry(knownLocalDraftsByScope, sk);
      for (const draft of sources.standaloneDrafts) {
        if (existingIds.has(draft.id) || isDraftDisposed(draft, catalog.disposedDrafts)) continue;
        const normalized = normalizeDraftRecord(draft, ts);
        if (!normalized) continue;
        wc.drafts.push(normalized);
        deltas.set(normalized.id, { deleted: false, record: structuredClone(normalized) });
        knownDrafts.set(normalized.id, { revision: normalized.revision || 0, updatedAt: normalized.updatedAt || 0 });
        existingIds.add(normalized.id);
        importedAny = true;
      }
      if (!wc.activeDraftId && sources.activeDraftId) {
        if (sources.activeDraftId === "blank" || existingIds.has(sources.activeDraftId)) {
          wc.activeDraftId = sources.activeDraftId;
        }
      }
    }

    // Build normalized list of legacy composer records from desktop/mobile legacy keys.
    const legacyRecords = Array.isArray(sources.composerDraftRecords) && sources.composerDraftRecords.length > 0
      ? sources.composerDraftRecords
      : (() => {
          const map = sources.composerDraftsByTabId instanceof Map
            ? sources.composerDraftsByTabId
            : new Map(Object.entries(sources.composerDraftsByTabId || {}));
          const list = [];
          for (const [tabId, text] of map) {
            if (typeof tabId === "string" && tabId && typeof text === "string" && text.trim()) {
              list.push({ source: "desktop", tabId, text, savedAt: null });
            }
          }
          return list;
        })();

    const liveTabList = Array.isArray(tabs) ? tabs : [];
    const tabsById = new Map();
    for (const tab of liveTabList) {
      if (!tab?.id) continue;
      let bucket = tabsById.get(tab.id);
      if (!bucket) tabsById.set(tab.id, bucket = []);
      bucket.push(tab);
    }

    const legacyRecoveryDeltas = mapEntry(touchedLegacyRecovery, catalogId);
    const boundTabIds = new Set();

    for (const record of legacyRecords) {
      if (!record?.tabId || typeof record.text !== "string" || !record.text.trim()) continue;
      const matchingTabs = tabsById.get(record.tabId) || [];
      const candidateTab = matchingTabs.length === 1 ? matchingTabs[0] : null;

      if (candidateTab && !boundTabIds.has(record.tabId) && hasVerifiedLegacyTabContinuity(candidateTab, context, record, sources)) {
        const identity = resolveTabConversationIdentity(candidateTab);
        if (identity) {
          const isExcludedSettled = Boolean(excludedSettledTabIds?.has(candidateTab.id) && !pinnedTabIds?.has(candidateTab.id));
          if (isExcludedSettled) {
            if (identity.kind === "saved" && !catalog.settledComposers[identity.key]) {
              writeComposerForTabInScope(catalogId, workspaceId, candidateTab, record.text, { isExcludedSettled: true, markDirty: false });
              importedAny = true;
            }
          } else if (!wc.composers[identity.key]) {
            writeComposerForTabInScope(catalogId, workspaceId, candidateTab, record.text, { isExcludedSettled: false, markDirty: false });
            importedAny = true;
          }
          boundTabIds.add(record.tabId);
          continue;
        }
      }

      // Without positive continuity evidence (or on missed binding), never attach to a live tab;
      // retain the legacy composer text for accessible manual recovery while keeping legacy storage untouched.
      const recId = `${record.source || "desktop"}:${record.tabId}`;
      if (!catalog.legacyRecoveryComposers[recId]) {
        const entry = {
          id: recId,
          source: record.source === "mobile" ? "mobile" : "desktop",
          tabId: record.tabId,
          text: record.text,
          savedAt: parseTimestampMs(record.savedAt),
          capturedAt: ts,
        };
        catalog.legacyRecoveryComposers[recId] = entry;
        legacyRecoveryDeltas.set(recId, { deleted: false, entry: structuredClone(entry) });
      }
    }

    catalog.legacyImported = true;
    catalog.updatedAt = ts;
    touchedCatalogImported.add(catalogId);
    touchedWorkingMeta.add(sk);
    return importedAny;
  }

  function restoreIncomingWorkspace(catalogId, nextContext, { tabs = [], existingComposerByTabId = null, transition = "workspace" } = {}) {
    const catalog = ensureCatalog(doc, catalogId);
    const wc = ensureWorkingCopy(catalog, nextContext.workspaceId);
    const sk = scopeKey(catalogId, nextContext.workspaceId);
    const ts = now();

    const sameActivation = isSameActivation(wc.boot, wc.activationGeneration, nextContext.boot, nextContext.activationGeneration);
    const isRestartSameActivation = (transition === "boot" || transition === "initial")
      && safePositiveInt(wc.activationGeneration) === nextContext.activationGeneration
      && Boolean(wc.boot && wc.boot !== nextContext.boot);
    const preserveDirtyWorkingCopyOnRestart = (transition === "boot" || isRestartSameActivation)
      && wc.dirty
      && (!nextContext.loadedRevisionId || wc.baseRevisionId === nextContext.loadedRevisionId);

    let revSnapshot = nextContext.loadedRevisionId ? catalog.revisions[nextContext.loadedRevisionId] || null : null;
    if (!revSnapshot && !sameActivation && !preserveDirtyWorkingCopyOnRestart
      && nextContext.loadedRevisionId && nextContext.loadedOriginActivationGeneration) {
      const provenRec = catalog.outgoingRecoveries[outgoingRecoveryKey(nextContext.workspaceId, nextContext.loadedOriginActivationGeneration)] || null;
      if (provenRec) {
        revSnapshot = createRevisionSnapshotFromSource(catalogId, nextContext.workspaceId, nextContext.loadedRevisionId, "automatic", provenRec, {
          boot: provenRec.boot,
          originActivationGeneration: nextContext.loadedOriginActivationGeneration,
        });
      }
    }

    let selectedDrafts = [];
    let selectedActiveDraftId = null;
    let selectedComposers = {};
    let authoritativeRestore = false;

    if (revSnapshot && !sameActivation && !preserveDirtyWorkingCopyOnRestart) {
      authoritativeRestore = true;
      // Preserve any unsent state in the previous working copy before replacing it with the explicit revision.
      if (safePositiveInt(wc.activationGeneration)) {
        mergeScopeSnapshotIntoRecovery(catalog, catalogId, nextContext.workspaceId, wc.boot, wc.activationGeneration, wc, { recordTouched: true });
      }
      // Restore exact named or automatic revision, filtering out anything sent or discarded since capture.
      selectedDrafts = revSnapshot.drafts
        .filter(d => !isDraftDisposed(d, catalog.disposedDrafts, revSnapshot.capturedAt))
        .map(d => structuredClone(d));
      const validIds = new Set(selectedDrafts.map(d => d.id));
      selectedActiveDraftId = revSnapshot.activeDraftId === "blank" || (revSnapshot.activeDraftId && validIds.has(revSnapshot.activeDraftId))
        ? revSnapshot.activeDraftId
        : null;
      for (const [key, entry] of Object.entries(revSnapshot.composers || {})) {
        if (!isComposerDisposed(key, entry, catalog.disposedComposers, revSnapshot.capturedAt)) {
          selectedComposers[key] = structuredClone(entry);
        }
      }

      // Protect late edits flushed by a split pane strictly from the ORIGINATING activation
      // of this automatic draft — never pulling in later Named A edits from other activations.
      const originAct = revSnapshot.kind === "automatic"
        ? safePositiveInt(revSnapshot.originActivationGeneration ?? nextContext.loadedOriginActivationGeneration)
        : null;
      if (revSnapshot.kind === "automatic" && originAct && (!revSnapshot.workspaceId || revSnapshot.workspaceId === nextContext.workspaceId)) {
        const lateSources = [];
        const originRec = catalog.outgoingRecoveries[outgoingRecoveryKey(nextContext.workspaceId, originAct)];
        if (originRec) lateSources.push(originRec);
        if (wc.activationGeneration === originAct && (!revSnapshot.boot || !wc.boot || wc.boot === revSnapshot.boot)) {
          lateSources.push(wc);
        }
        const byId = new Map(selectedDrafts.map(d => [d.id, d]));
        for (const lateSource of lateSources) {
          for (const [key, lateEntry] of Object.entries(lateSource.composers || {})) {
            if (isComposerDisposed(key, lateEntry, catalog.disposedComposers)) continue;
            if ((lateEntry.updatedAt || 0) > (revSnapshot.capturedAt || 0)) {
              const snapEntry = selectedComposers[key];
              if (!snapEntry || isNewerComposer(lateEntry, snapEntry)) {
                selectedComposers[key] = structuredClone(lateEntry);
              }
            }
          }
          for (const lateDraft of lateSource.drafts || []) {
            if (isDraftDisposed(lateDraft, catalog.disposedDrafts)) continue;
            if ((lateDraft.updatedAt || 0) > (revSnapshot.capturedAt || 0)) {
              const existing = byId.get(lateDraft.id);
              if (!existing || isNewerDraft(lateDraft, existing)) {
                byId.set(lateDraft.id, structuredClone(lateDraft));
              }
            }
          }
        }
        selectedDrafts = [...byId.values()];
      }

      wc.baseRevisionId = revSnapshot.revisionId;
      // An automatic draft is not yet backed by a named revision, so keep dirty true if it differs from named.
      wc.dirty = revSnapshot.kind === "automatic"
        && (selectedDrafts.length > 0 || Object.keys(selectedComposers).length > 0)
        && revSnapshot.revisionId !== nextContext.sourceNamedRevisionId;
    } else if (!sameActivation && !preserveDirtyWorkingCopyOnRestart
      && nextContext.loadedRevisionId
      && wc.baseRevisionId !== nextContext.loadedRevisionId
      && scopeHasText(wc)) {
      // Unmapped explicit revision (missing hints): never serve a different revision's working copy
      // (such as a later Named A edit) as this revision. Preserve prior working copy in outgoing recovery.
      authoritativeRestore = true;
      if (safePositiveInt(wc.activationGeneration)) {
        mergeScopeSnapshotIntoRecovery(catalog, catalogId, nextContext.workspaceId, wc.boot, wc.activationGeneration, wc, { recordTouched: true });
      }
      selectedDrafts = [];
      selectedActiveDraftId = null;
      selectedComposers = {};
      wc.baseRevisionId = nextContext.loadedRevisionId;
      wc.dirty = false;
    } else {
      // Same activation (reconnect/reload), restart preserving dirty copy, or workspace without loadedRevisionId.
      selectedDrafts = (wc.drafts || [])
        .filter(d => !isDraftDisposed(d, catalog.disposedDrafts))
        .map(d => structuredClone(d));
      const validIds = new Set(selectedDrafts.map(d => d.id));
      selectedActiveDraftId = wc.activeDraftId === "blank" || (wc.activeDraftId && validIds.has(wc.activeDraftId))
        ? wc.activeDraftId
        : null;
      for (const [key, entry] of Object.entries(wc.composers || {})) {
        if (!isComposerDisposed(key, entry, catalog.disposedComposers)) {
          selectedComposers[key] = structuredClone(entry);
        }
      }
      if (!sameActivation && nextContext.loadedRevisionId) {
        wc.baseRevisionId = nextContext.loadedRevisionId;
      }
    }

    // Protect any newer unsent composer text already typed for a live tab in this target workspace.
    if (existingComposerByTabId instanceof Map) {
      for (const tab of Array.isArray(tabs) ? tabs : []) {
        const identity = resolveTabConversationIdentity(tab);
        if (!identity) continue;
        const liveExisting = existingComposerByTabId.get(tab.id);
        if (!liveExisting || typeof liveExisting.text !== "string" || !liveExisting.text.trim()) continue;
        const fromSnap = selectedComposers[identity.key];
        if (!fromSnap || liveExisting.updatedAt > fromSnap.updatedAt) {
          selectedComposers[identity.key] = {
            identity: identity.kind === "saved"
              ? { kind: "saved", path: identity.path, pathKey: identity.pathKey, sessionId: identity.sessionId }
              : { kind: "transient", token: identity.token },
            text: liveExisting.text,
            updatedAt: liveExisting.updatedAt,
            editSeq: nextEditSeq(),
            lineageId: fromSnap?.lineageId || nextLineageId(),
            version: fromSnap ? (safePositiveInt(fromSnap.version) || 1) + 1 : 1,
          };
        }
      }
    }

    if (authoritativeRestore) {
      touchedAuthoritativeRestores.set(sk, {
        boot: nextContext.boot,
        activationGeneration: nextContext.activationGeneration,
        baseRevisionId: wc.baseRevisionId,
        capturedAt: ts,
      });
    } else if (!sameActivation) {
      // Update per-item deltas only when not an authoritative restore (which replaces wholesale).
      const draftDeltas = mapEntry(touchedWorkingDrafts, sk);
      for (const draft of selectedDrafts) {
        draftDeltas.set(draft.id, { deleted: false, record: structuredClone(draft) });
      }
      const composerDeltas = mapEntry(touchedWorkingComposers, sk);
      for (const [key, entry] of Object.entries(selectedComposers)) {
        composerDeltas.set(key, { deleted: false, entry: structuredClone(entry) });
      }
    }

    wc.boot = nextContext.boot;
    wc.drafts = selectedDrafts;
    wc.activeDraftId = selectedActiveDraftId;
    wc.composers = selectedComposers;
    wc.activationGeneration = nextContext.activationGeneration;
    wc.sourceNamedWorkspaceId = nextContext.sourceNamedWorkspaceId;
    wc.sourceNamedRevisionId = nextContext.sourceNamedRevisionId;
    wc.updatedAt = ts;
    catalog.updatedAt = ts;
    touchedWorkingActivation.set(sk, { boot: nextContext.boot, activationGeneration: nextContext.activationGeneration });
    touchedWorkingMeta.add(sk);
    syncLocalKnowledgeForScope(catalogId, nextContext.workspaceId, wc);

    // Map restored composers onto live tabs STRICTLY by verified conversation identity.
    const composerByTabId = new Map();
    for (const tab of Array.isArray(tabs) ? tabs : []) {
      const identity = resolveTabConversationIdentity(tab);
      if (!identity) continue;
      const entry = selectedComposers[identity.key]
        || (identity.kind === "saved" ? catalog.settledComposers[identity.key] : null);
      if (entry && !isComposerDisposed(identity.key, entry, catalog.disposedComposers)) {
        composerByTabId.set(tab.id, entry.text);
      }
    }

    return {
      restoredDrafts: {
        activeId: selectedActiveDraftId,
        records: selectedDrafts.map(d => structuredClone(d)),
        error,
      },
      composerByTabId,
    };
  }

  initFromStorage();

  return {
    get instanceId() { return instanceId; },
    get activeContext() { return activeContext ? { ...activeContext } : null; },
    get error() { return error; },
    get unreadable() { return unreadable; },
    get recoveryNotice() {
      const cat = activeContext ? doc.catalogs[activeContext.catalogId] : null;
      const count = cat?.legacyRecoveryComposers ? Object.keys(cat.legacyRecoveryComposers).length : 0;
      if (count <= 0) return "";
      return `${count} legacy composer draft${count === 1 ? "" : "s"} could not be matched to a verified conversation and ${count === 1 ? "is" : "are"} kept for manual recovery.`;
    },

    adoptContext(nextInput, {
      tabs = [],
      previousTabs = [],
      previousComposerEntries = [],
      previousDraftSnapshot = null,
      excludedSettledTabIds = null,
      pinnedTabIds = null,
      savedAutomaticDraft = false,
      automaticDraft = null,
      savedRevisionId = null,
      legacySources = null,
      retiredBoots = null,
      allowBootChange = true,
      existingComposerByTabId = null,
    } = {}) {
      if (retiredBoots) {
        for (const b of retiredBoots) {
          if (typeof b === "string" && b) knownRetiredBoots.add(b);
        }
      }
      const previousContext = activeContext ? { ...activeContext } : null;

      // Transitioning to unsupported/legacy server: capture outgoing drafts before unbinding.
      if (!nextInput) {
        if (previousContext) {
          captureScopeFromLive(previousContext.catalogId, previousContext.workspaceId, {
            tabs: previousTabs,
            composerEntries: previousComposerEntries,
            draftSnapshot: previousDraftSnapshot,
            excludedSettledTabIds,
            pinnedTabIds,
            markDirty: false,
          });
          const prevCat = ensureCatalog(doc, previousContext.catalogId);
          const prevWc = ensureWorkingCopy(prevCat, previousContext.workspaceId);
          mergeScopeSnapshotIntoRecovery(
            prevCat,
            previousContext.catalogId,
            previousContext.workspaceId,
            previousContext.boot,
            previousContext.activationGeneration,
            prevWc,
            { recordTouched: true },
          );
          persist();
        }
        activeContext = null;
        return {
          accepted: true,
          transition: previousContext ? "unsupported" : "same",
          previousContext,
          currentContext: null,
          restoredDrafts: null,
          composerByTabId: new Map(),
          legacyImported: false,
          error,
        };
      }

      const comparison = compareWorkspaceOrganizationContext(previousContext, nextInput, { retiredBoots, allowBootChange });
      if (!comparison.accept) {
        return {
          accepted: false,
          reason: comparison.reason,
          transition: "rejected",
          previousContext,
          currentContext: previousContext,
          restoredDrafts: null,
          composerByTabId: new Map(),
          legacyImported: false,
          error,
        };
      }

      const nextContext = comparison.next;
      const transition = comparison.transition;
      if (previousContext && nextContext.boot !== previousContext.boot && allowBootChange) {
        knownRetiredBoots.add(previousContext.boot);
      }
      let legacyImported = false;

      // Capture outgoing drafts & record independent outgoing recovery BEFORE switching.
      if (previousContext && ["catalog", "boot", "workspace", "activation"].includes(transition)) {
        captureScopeFromLive(previousContext.catalogId, previousContext.workspaceId, {
          tabs: previousTabs,
          composerEntries: previousComposerEntries,
          draftSnapshot: previousDraftSnapshot,
          excludedSettledTabIds,
          pinnedTabIds,
          markDirty: false,
        });
        const prevCat = ensureCatalog(doc, previousContext.catalogId);
        const prevWc = ensureWorkingCopy(prevCat, previousContext.workspaceId);
        mergeScopeSnapshotIntoRecovery(
          prevCat,
          previousContext.catalogId,
          previousContext.workspaceId,
          previousContext.boot,
          previousContext.activationGeneration,
          prevWc,
          { recordTouched: true },
        );
        if (automaticDraft && nextContext.catalogId === previousContext.catalogId) {
          reconcileAutomaticDraftHint(previousContext.catalogId, automaticDraft, {
            previousContext,
            savedAutomaticDraft: savedAutomaticDraft === true,
          });
        }
        if (savedRevisionId && nextContext.catalogId === previousContext.catalogId) {
          createRevisionSnapshotFromWorkingCopy(
            previousContext.catalogId,
            previousContext.workspaceId,
            savedRevisionId,
            "named",
            { boot: previousContext.boot, originActivationGeneration: previousContext.activationGeneration },
          );
        }
      }

      if (transition === "same") {
        activeContext = nextContext;
        if (automaticDraft) {
          refreshFromStorageMerge();
          if (reconcileAutomaticDraftHint(nextContext.catalogId, automaticDraft)) {
            persist();
          }
        }
        return {
          accepted: true,
          transition: "same",
          previousContext,
          currentContext: { ...activeContext },
          restoredDrafts: null,
          composerByTabId: new Map(),
          legacyImported: false,
          error,
        };
      }

      if (transition === "revision") {
        activeContext = nextContext;
        const namedRev = savedRevisionId
          || (nextContext.sourceNamedRevisionId && nextContext.sourceNamedRevisionId !== previousContext?.sourceNamedRevisionId
            ? nextContext.sourceNamedRevisionId
            : null);
        let needsPersist = false;
        if (namedRev) {
          captureScopeFromLive(nextContext.catalogId, nextContext.workspaceId, {
            tabs: previousTabs.length ? previousTabs : tabs,
            composerEntries: previousComposerEntries,
            draftSnapshot: previousDraftSnapshot,
            excludedSettledTabIds,
            pinnedTabIds,
            markDirty: false,
          });
          createRevisionSnapshotFromWorkingCopy(nextContext.catalogId, nextContext.workspaceId, namedRev, "named", {
            boot: nextContext.boot,
            originActivationGeneration: nextContext.activationGeneration,
          });
          const catalog = ensureCatalog(doc, nextContext.catalogId);
          const wc = ensureWorkingCopy(catalog, nextContext.workspaceId);
          wc.baseRevisionId = namedRev;
          wc.sourceNamedWorkspaceId = nextContext.sourceNamedWorkspaceId;
          wc.sourceNamedRevisionId = namedRev;
          wc.dirty = false;
          touchedWorkingMeta.add(scopeKey(nextContext.catalogId, nextContext.workspaceId));
          needsPersist = true;
        }
        if (automaticDraft && reconcileAutomaticDraftHint(nextContext.catalogId, automaticDraft)) {
          needsPersist = true;
        }
        if (needsPersist) persist();
        return {
          accepted: true,
          transition: "revision",
          previousContext,
          currentContext: { ...activeContext },
          restoredDrafts: null,
          composerByTabId: new Map(),
          legacyImported: false,
          error,
        };
      }

      // Initial bind, catalog change, boot change, workspace switch, or activation advance.
      refreshFromStorageMerge();
      activeContext = nextContext;

      if (automaticDraft) {
        reconcileAutomaticDraftHint(nextContext.catalogId, automaticDraft, {
          previousContext,
          savedAutomaticDraft: savedAutomaticDraft === true,
        });
      }

      // Import unscoped legacy drafts into the initial workspace ONLY, once per catalog (§8).
      if (nextContext.workspaceId === nextContext.initialWorkspaceId) {
        const catalog = ensureCatalog(doc, nextContext.catalogId);
        if (!catalog.legacyImported) {
          legacyImported = importLegacyIntoInitialWorkspace(nextContext.catalogId, nextContext.workspaceId, nextContext, {
            tabs,
            excludedSettledTabIds,
            pinnedTabIds,
            legacySources,
          });
        }
      }

      const { restoredDrafts, composerByTabId } = restoreIncomingWorkspace(nextContext.catalogId, nextContext, {
        tabs,
        existingComposerByTabId,
        transition,
      });
      persist();

      return {
        accepted: true,
        transition,
        previousContext,
        currentContext: { ...activeContext },
        restoredDrafts: { ...restoredDrafts, error },
        composerByTabId,
        legacyImported,
        error,
      };
    },

    captureWorkingCopy({
      tabs = [],
      composerEntries = [],
      draftSnapshot = null,
      excludedSettledTabIds = null,
      pinnedTabIds = null,
      markDirty = false,
    } = {}) {
      if (!activeContext) return false;
      captureScopeFromLive(activeContext.catalogId, activeContext.workspaceId, {
        tabs,
        composerEntries,
        draftSnapshot,
        excludedSettledTabIds,
        pinnedTabIds,
        markDirty,
      });
      return persist();
    },

    snapshotNamedRevision(revisionId, {
      tabs = [],
      composerEntries = [],
      draftSnapshot = null,
      excludedSettledTabIds = null,
      pinnedTabIds = null,
      sourceNamedWorkspaceId = null,
      markClean = true,
    } = {}) {
      if (!activeContext || !isNonEmptyString(revisionId, 160)) return false;
      captureScopeFromLive(activeContext.catalogId, activeContext.workspaceId, {
        tabs,
        composerEntries,
        draftSnapshot,
        excludedSettledTabIds,
        pinnedTabIds,
        markDirty: false,
      });
      createRevisionSnapshotFromWorkingCopy(activeContext.catalogId, activeContext.workspaceId, revisionId, "named", {
        boot: activeContext.boot,
        originActivationGeneration: activeContext.activationGeneration,
      });
      const catalog = ensureCatalog(doc, activeContext.catalogId);
      const wc = ensureWorkingCopy(catalog, activeContext.workspaceId);
      wc.baseRevisionId = revisionId.trim();
      wc.sourceNamedRevisionId = revisionId.trim();
      if (sourceNamedWorkspaceId) wc.sourceNamedWorkspaceId = sourceNamedWorkspaceId;
      if (markClean) wc.dirty = false;
      touchedWorkingMeta.add(scopeKey(activeContext.catalogId, activeContext.workspaceId));
      return persist();
    },

    snapshotAutomaticDraft(revisionId, {
      originWorkspaceId = null,
      originActivationGeneration = null,
      tabs = [],
      composerEntries = [],
      draftSnapshot = null,
      excludedSettledTabIds = null,
      pinnedTabIds = null,
    } = {}) {
      if (!activeContext || !isNonEmptyString(revisionId, 160)) return false;
      const targetWorkspaceId = originWorkspaceId || activeContext.workspaceId;
      const targetAct = safePositiveInt(originActivationGeneration)
        || (targetWorkspaceId === activeContext.workspaceId ? activeContext.activationGeneration : null);
      if (targetWorkspaceId === activeContext.workspaceId) {
        captureScopeFromLive(activeContext.catalogId, targetWorkspaceId, {
          tabs,
          composerEntries,
          draftSnapshot,
          excludedSettledTabIds,
          pinnedTabIds,
          markDirty: false,
        });
      }
      const catalog = ensureCatalog(doc, activeContext.catalogId);
      const source = targetAct && catalog.outgoingRecoveries[outgoingRecoveryKey(targetWorkspaceId, targetAct)]
        ? catalog.outgoingRecoveries[outgoingRecoveryKey(targetWorkspaceId, targetAct)]
        : ensureWorkingCopy(catalog, targetWorkspaceId);
      if (targetAct) {
        mergeScopeSnapshotIntoRecovery(catalog, activeContext.catalogId, targetWorkspaceId, activeContext.boot, targetAct, source, { recordTouched: true });
      }
      createRevisionSnapshotFromSource(activeContext.catalogId, targetWorkspaceId, revisionId, "automatic", source, {
        boot: source.boot || activeContext.boot,
        originActivationGeneration: targetAct,
      });
      return persist();
    },

    saveStandaloneDrafts(snapshot, { markDirty = true, deletedIds = null } = {}) {
      if (!activeContext) return { ok: false, error: "No active workspace context." };
      refreshFromStorageMerge();
      writeDraftSnapshotToWorkingCopy(activeContext.catalogId, activeContext.workspaceId, snapshot, {
        markDirty,
        deletedIds,
        captureOnly: false,
      });
      const ok = persist();
      return { ok, error };
    },

    setComposerTextForTab(tab, text, { isExcludedSettled = false, markDirty = true, flush = true } = {}) {
      if (!activeContext) return false;
      const changed = writeComposerForTabInScope(activeContext.catalogId, activeContext.workspaceId, tab, text, {
        isExcludedSettled,
        markDirty,
      });
      if (!changed) return false;
      return flush ? persist() : true;
    },

    getComposerTextForTab(tab) {
      if (!activeContext) return "";
      const identity = resolveTabConversationIdentity(tab);
      if (!identity) return "";
      const ctx = activeCatalogAndWorkingCopy();
      if (!ctx) return "";
      const entry = ctx.wc.composers[identity.key]
        || (identity.kind === "saved" ? ctx.catalog.settledComposers[identity.key] : null);
      if (!entry) return "";
      if (isComposerDisposed(identity.key, entry, ctx.catalog.disposedComposers)) return "";
      return entry.text;
    },

    /** Atomically moves local composer text when a blank terminal promotes to its first saved session. */
    promoteTabIdentity(previousTab, nextTab) {
      if (!activeContext) return false;
      const prevId = resolveTabConversationIdentity(previousTab);
      const nextId = resolveTabConversationIdentity(nextTab);
      if (!prevId || !nextId || prevId.key === nextId.key) return false;
      if (prevId.kind !== "transient" || nextId.kind !== "saved") return false;
      const ctx = activeCatalogAndWorkingCopy();
      if (!ctx) return false;
      const prevEntry = ctx.wc.composers[prevId.key];
      if (!prevEntry) return false;
      const ts = now();
      const sk = scopeKey(ctx.catalogId, ctx.workspaceId);
      const deltas = mapEntry(touchedWorkingComposers, sk);
      const knownComposers = mapEntry(lastKnownComposerTextByScope, sk);
      const existingNext = ctx.wc.composers[nextId.key];
      if (!existingNext || isNewerComposer(prevEntry, existingNext)) {
        const lineageId = prevEntry.lineageId || nextLineageId();
        const version = safePositiveInt(prevEntry.version) || 1;
        const promoted = {
          identity: { kind: "saved", path: nextId.path, pathKey: nextId.pathKey, sessionId: nextId.sessionId },
          text: prevEntry.text,
          updatedAt: Math.max(prevEntry.updatedAt || 0, ts),
          editSeq: nextEditSeq(),
          lineageId,
          version,
        };
        ctx.wc.composers[nextId.key] = promoted;
        deltas.set(nextId.key, { deleted: false, entry: structuredClone(promoted) });
        knownComposers.set(nextId.key, promoted.text);
        recentComposerLineages.set(recentLineageKey(ctx.catalogId, ctx.workspaceId, nextId.key), { lineageId, version });
      }
      delete ctx.wc.composers[prevId.key];
      deltas.set(prevId.key, { deleted: true, at: ts });
      knownComposers.delete(prevId.key);
      touchedWorkingActivation.set(sk, { boot: activeContext.boot, activationGeneration: activeContext.activationGeneration });
      touchedWorkingMeta.add(sk);
      return persist();
    },

    /**
     * Records a send/clear tombstone scoped strictly to the sent draft lineage & version
     * so older copies never resurrect while independent drafts in other workspaces survive.
     */
    markComposerSent(tab, { reason = "sent" } = {}) {
      if (!activeContext) return false;
      const identity = resolveTabConversationIdentity(tab);
      if (!identity) return false;
      const ctx = activeCatalogAndWorkingCopy();
      if (!ctx) return false;
      const ts = now();
      const seq = nextEditSeq();
      const sk = scopeKey(ctx.catalogId, ctx.workspaceId);
      const knownComposers = mapEntry(lastKnownComposerTextByScope, sk);

      const wcEntry = ctx.wc.composers[identity.key] || null;
      const settledEntry = identity.kind === "saved" ? ctx.catalog.settledComposers[identity.key] || null : null;
      const recent = recentComposerLineages.get(recentLineageKey(ctx.catalogId, ctx.workspaceId, identity.key)) || null;
      const lineageId = wcEntry?.lineageId || settledEntry?.lineageId || recent?.lineageId || null;
      const maxVersion = safePositiveInt(wcEntry?.version)
        || safePositiveInt(settledEntry?.version)
        || safePositiveInt(recent?.version)
        || 1;

      if (lineageId) {
        const prevDisp = ctx.catalog.disposedComposers[lineageId];
        const tombstone = {
          reason: reason === "cleared" ? "cleared" : "sent",
          at: ts,
          editSeq: seq,
          lineageId,
          identityKey: identity.key,
          maxVersion: Math.max(maxVersion, safePositiveInt(prevDisp?.maxVersion) || 0),
        };
        ctx.catalog.disposedComposers[lineageId] = tombstone;
        mapEntry(touchedDisposedComposers, ctx.catalogId).set(lineageId, tombstone);
      }

      if (wcEntry) {
        delete ctx.wc.composers[identity.key];
        mapEntry(touchedWorkingComposers, sk).set(identity.key, { deleted: true, at: ts });
        touchedWorkingActivation.set(sk, { boot: activeContext.boot, activationGeneration: activeContext.activationGeneration });
        ctx.wc.dirty = true;
        touchedWorkingMeta.add(sk);
      }
      if (settledEntry) {
        delete ctx.catalog.settledComposers[identity.key];
        mapEntry(touchedSettledComposers, ctx.catalogId).set(identity.key, { deleted: true, at: ts });
      }
      knownComposers.set(identity.key, "");
      recentComposerLineages.delete(recentLineageKey(ctx.catalogId, ctx.workspaceId, identity.key));
      ctx.catalog.updatedAt = ts;
      return persist();
    },

    /** Records a send/discard tombstone so older snapshots never resurrect disposed standalone drafts. */
    markDraftDisposed(draftId, { reason = "discarded", revision = 0 } = {}) {
      if (!activeContext || !VALID_DRAFT_ID.test(String(draftId || ""))) return false;
      const ctx = activeCatalogAndWorkingCopy();
      if (!ctx) return false;
      const ts = now();
      const existingDraft = ctx.wc.drafts.find(d => d.id === draftId) || null;
      const effectiveRev = Math.max(safeNonNegativeInt(revision, 0), safeNonNegativeInt(existingDraft?.revision, 0));
      const tombstone = {
        reason: reason === "sent" ? "sent" : "discarded",
        at: ts,
        revision: effectiveRev,
      };
      ctx.catalog.disposedDrafts[draftId] = tombstone;
      mapEntry(touchedDisposedDrafts, ctx.catalogId).set(draftId, tombstone);
      const sk = scopeKey(ctx.catalogId, ctx.workspaceId);
      const beforeLen = ctx.wc.drafts.length;
      ctx.wc.drafts = ctx.wc.drafts.filter(d => d.id !== draftId);
      if (ctx.wc.drafts.length !== beforeLen) {
        mapEntry(touchedWorkingDrafts, sk).set(draftId, { deleted: true, at: ts });
        mapEntry(knownLocalDraftsByScope, sk).delete(draftId);
        touchedWorkingActivation.set(sk, { boot: activeContext.boot, activationGeneration: activeContext.activationGeneration });
        ctx.wc.dirty = true;
        touchedWorkingMeta.add(sk);
      }
      if (ctx.wc.activeDraftId === draftId) ctx.wc.activeDraftId = null;
      ctx.catalog.updatedAt = ts;
      return persist();
    },

    /** Dismisses manual-recovery notice entries once copied, without touching legacy localStorage keys. */
    dismissLegacyRecovery(recId = null) {
      if (!activeContext) return false;
      const catalog = ensureCatalog(doc, activeContext.catalogId);
      const deltas = mapEntry(touchedLegacyRecovery, activeContext.catalogId);
      if (recId) {
        if (!catalog.legacyRecoveryComposers[recId]) return false;
        delete catalog.legacyRecoveryComposers[recId];
        deltas.set(recId, { deleted: true });
      } else {
        const keys = Object.keys(catalog.legacyRecoveryComposers || {});
        if (!keys.length) return false;
        for (const key of keys) {
          delete catalog.legacyRecoveryComposers[key];
          deltas.set(key, { deleted: true });
        }
      }
      return persist();
    },

    /** Returns strictly boolean hints for wire requests — never private draft data. */
    getWorkspaceDraftSignals({ activeDraftText = "", hasActiveTabComposerText = false, activeTabExcludedSettled = false } = {}) {
      if (!activeContext) return { hasLocalDraftsHint: false, localDraftsDirty: false };
      const ctx = activeCatalogAndWorkingCopy();
      if (!ctx) return { hasLocalDraftsHint: false, localDraftsDirty: false };
      const hasStandalone = ctx.wc.drafts.some(d => !isDraftDisposed(d, ctx.catalog.disposedDrafts) && d.text.trim().length > 0)
        || Boolean(String(activeDraftText || "").trim());
      const hasComposer = Object.entries(ctx.wc.composers).some(([k, e]) => !isComposerDisposed(k, e, ctx.catalog.disposedComposers) && e.text.trim().length > 0)
        || (Boolean(hasActiveTabComposerText) && !activeTabExcludedSettled);
      const hasLocalDraftsHint = hasStandalone || hasComposer;
      const baseNamedMatches = Boolean(activeContext.sourceNamedRevisionId)
        && ctx.wc.baseRevisionId === activeContext.sourceNamedRevisionId;
      const localDraftsDirty = Boolean(ctx.wc.dirty)
        || (hasLocalDraftsHint && !baseNamedMatches);
      return { hasLocalDraftsHint, localDraftsDirty };
    },

    /** Merges concurrent split-pane storage updates without clobbering active edits. */
    mergeExternalStorageChange() {
      if (!activeContext) return null;
      if (!refreshFromStorageMerge()) return null;
      const ctx = activeCatalogAndWorkingCopy();
      if (!ctx) return null;
      const drafts = ctx.wc.drafts
        .filter(d => !isDraftDisposed(d, ctx.catalog.disposedDrafts))
        .map(d => structuredClone(d));
      const composers = {};
      for (const [k, e] of Object.entries(ctx.wc.composers)) {
        if (!isComposerDisposed(k, e, ctx.catalog.disposedComposers)) {
          composers[k] = structuredClone(e);
        }
      }
      syncLocalKnowledgeForScope(ctx.catalogId, ctx.workspaceId, ctx.wc);
      return {
        drafts: { activeId: ctx.wc.activeDraftId, records: drafts, error },
        composers,
      };
    },

    /**
     * Returns an accessible list of in-memory unsent drafts/composer text for
     * manual user recovery when storage is denied, over-limit, or unverified.
     */
    getRecoverableTextSnapshot() {
      const items = [];
      const seen = new Set();
      const pushUnique = (item) => {
        const sig = `${item.kind}\u0000${item.catalogId}\u0000${item.workspaceId || ""}\u0000${item.id}\u0000${item.text}`;
        if (seen.has(sig)) return;
        seen.add(sig);
        items.push(item);
      };

      for (const [catalogId, catalog] of Object.entries(doc.catalogs)) {
        for (const [wsId, wc] of Object.entries(catalog.workingCopies || {})) {
          for (const draft of wc.drafts || []) {
            if (!draft.text.trim() || isDraftDisposed(draft, catalog.disposedDrafts)) continue;
            pushUnique({
              kind: "draft",
              catalogId,
              workspaceId: wsId,
              id: draft.id,
              label: draft.title || draft.text.trim().split(/\r?\n/)[0].slice(0, 60) || "Draft",
              cwd: draft.cwd || "",
              text: draft.text,
              updatedAt: draft.updatedAt,
            });
          }
          for (const [key, entry] of Object.entries(wc.composers || {})) {
            if (!entry.text.trim() || isComposerDisposed(key, entry, catalog.disposedComposers)) continue;
            pushUnique({
              kind: "composer",
              catalogId,
              workspaceId: wsId,
              id: key,
              label: entry.identity.kind === "saved" ? entry.identity.path : "Unsaved thread composer",
              text: entry.text,
              updatedAt: entry.updatedAt,
            });
          }
        }
        for (const [recKey, rec] of Object.entries(catalog.outgoingRecoveries || {})) {
          for (const draft of rec.drafts || []) {
            if (!draft.text.trim() || isDraftDisposed(draft, catalog.disposedDrafts)) continue;
            pushUnique({
              kind: "outgoing-draft",
              catalogId,
              workspaceId: rec.workspaceId,
              id: `${recKey}:${draft.id}`,
              label: `${draft.title || "Draft"} (${rec.workspaceId} #${rec.activationGeneration})`,
              cwd: draft.cwd || "",
              text: draft.text,
              updatedAt: draft.updatedAt,
            });
          }
          for (const [key, entry] of Object.entries(rec.composers || {})) {
            if (!entry.text.trim() || isComposerDisposed(key, entry, catalog.disposedComposers)) continue;
            pushUnique({
              kind: "outgoing-composer",
              catalogId,
              workspaceId: rec.workspaceId,
              id: `${recKey}:${key}`,
              label: `${entry.identity.kind === "saved" ? entry.identity.path : "Unsaved thread composer"} (${rec.workspaceId} #${rec.activationGeneration})`,
              text: entry.text,
              updatedAt: entry.updatedAt,
            });
          }
        }
        for (const [key, entry] of Object.entries(catalog.settledComposers || {})) {
          if (!entry.text.trim() || isComposerDisposed(key, entry, catalog.disposedComposers)) continue;
          pushUnique({
            kind: "settled-composer",
            catalogId,
            workspaceId: null,
            id: key,
            label: entry.identity.path,
            text: entry.text,
            updatedAt: entry.updatedAt,
          });
        }
        for (const [recId, entry] of Object.entries(catalog.legacyRecoveryComposers || {})) {
          if (!entry?.text?.trim()) continue;
          pushUnique({
            kind: "legacy-composer",
            catalogId,
            workspaceId: null,
            id: recId,
            label: `Legacy composer (${entry.tabId})`,
            text: entry.text,
            updatedAt: entry.savedAt || entry.capturedAt || 0,
          });
        }
      }
      items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      return items;
    },

    persist,
  };
}
