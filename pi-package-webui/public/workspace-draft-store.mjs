import { DRAFT_LIMITS, DRAFT_STORAGE_KEY, DRAFT_TITLE_MAX_LENGTH } from "./draft-conversations.mjs";
import { SESSION_ORGANIZATION_STORAGE_KEY, sessionPathKey } from "./session-organization.mjs";

export const WORKSPACE_DRAFT_STORAGE_KEY = "pi-webui-workspace-drafts-v1";
export const AUTOMATIC_WORKSPACE_SLOT_ID = "automatic_draft";

export const WORKSPACE_DRAFT_LIMITS = Object.freeze({
  catalogs: 16,
  workspacesPerCatalog: 48,
  revisionsPerCatalog: 48,
  draftsPerScope: DRAFT_LIMITS.records,
  composersPerScope: 120,
  settledComposersPerCatalog: 120,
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
    && next.loadedRevisionId === current.loadedRevisionId;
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

function normalizeComposerEntry(entry, fallbackNow) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
  const identity = normalizeStoredIdentity(entry.identity);
  if (!identity) return null;
  if (typeof entry.text !== "string" || !entry.text.trim() || entry.text.length > WORKSPACE_DRAFT_LIMITS.text) return null;
  return {
    identity: identity.kind === "saved"
      ? { kind: "saved", path: identity.path, pathKey: identity.pathKey, sessionId: identity.sessionId }
      : { kind: "transient", token: identity.token },
    text: entry.text,
    updatedAt: safeNonNegativeInt(entry.updatedAt, fallbackNow),
    editSeq: safeNonNegativeInt(entry.editSeq, 0),
  };
}

function emptyCatalog(timestamp) {
  return {
    legacyImported: false,
    updatedAt: timestamp,
    workingCopies: {},
    revisions: {},
    settledComposers: {},
    disposedDrafts: {},
    disposedComposers: {},
  };
}

function emptyWorkingCopy(workspaceId, timestamp) {
  return {
    workspaceId,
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

function normalizeScopeDrafts(list, fallbackNow) {
  const out = [];
  const seen = new Set();
  for (const item of Array.isArray(list) ? list : []) {
    const normalized = normalizeDraftRecord(item, fallbackNow);
    if (!normalized || seen.has(normalized.id)) continue;
    seen.add(normalized.id);
    out.push(normalized);
    if (out.length >= WORKSPACE_DRAFT_LIMITS.draftsPerScope) break;
  }
  return out;
}

function normalizeScopeComposers(mapObj, fallbackNow, { savedOnly = false } = {}) {
  const out = {};
  if (!mapObj || typeof mapObj !== "object" || Array.isArray(mapObj)) return out;
  for (const [key, raw] of Object.entries(mapObj)) {
    const entry = normalizeComposerEntry(raw, fallbackNow);
    if (!entry) continue;
    const identity = normalizeStoredIdentity(entry.identity);
    if (!identity || identity.key !== key) continue;
    if (savedOnly && identity.kind !== "saved") continue;
    out[key] = entry;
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
        const drafts = normalizeScopeDrafts(rawWc.drafts, fallbackNow);
        const draftIds = new Set(drafts.map(d => d.id));
        const activeDraftId = rawWc.activeDraftId === "blank" || (typeof rawWc.activeDraftId === "string" && draftIds.has(rawWc.activeDraftId))
          ? rawWc.activeDraftId
          : null;
        cat.workingCopies[wsId] = {
          workspaceId: wsId,
          activationGeneration: Number.isSafeInteger(rawWc.activationGeneration) && rawWc.activationGeneration >= 1 ? rawWc.activationGeneration : null,
          baseRevisionId: isNonEmptyString(rawWc.baseRevisionId, 160) ? rawWc.baseRevisionId.trim() : null,
          sourceNamedWorkspaceId: isNonEmptyString(rawWc.sourceNamedWorkspaceId, 160) ? rawWc.sourceNamedWorkspaceId.trim() : null,
          sourceNamedRevisionId: isNonEmptyString(rawWc.sourceNamedRevisionId, 160) ? rawWc.sourceNamedRevisionId.trim() : null,
          dirty: rawWc.dirty === true,
          updatedAt: safeNonNegativeInt(rawWc.updatedAt, fallbackNow),
          activeDraftId,
          drafts,
          composers: normalizeScopeComposers(rawWc.composers, fallbackNow),
        };
      }
    }

    if (rawCat.revisions && typeof rawCat.revisions === "object" && !Array.isArray(rawCat.revisions)) {
      for (const [revId, rawRev] of Object.entries(rawCat.revisions)) {
        if (!isNonEmptyString(revId, 160) || !rawRev || typeof rawRev !== "object" || Array.isArray(rawRev)) continue;
        const drafts = normalizeScopeDrafts(rawRev.drafts, fallbackNow);
        const draftIds = new Set(drafts.map(d => d.id));
        const activeDraftId = rawRev.activeDraftId === "blank" || (typeof rawRev.activeDraftId === "string" && draftIds.has(rawRev.activeDraftId))
          ? rawRev.activeDraftId
          : null;
        cat.revisions[revId] = {
          revisionId: revId,
          kind: rawRev.kind === "automatic" ? "automatic" : "named",
          workspaceId: isNonEmptyString(rawRev.workspaceId, 160) ? rawRev.workspaceId.trim() : null,
          capturedAt: safeNonNegativeInt(rawRev.capturedAt, fallbackNow),
          activeDraftId,
          drafts,
          composers: normalizeScopeComposers(rawRev.composers, fallbackNow),
        };
      }
    }

    cat.settledComposers = normalizeScopeComposers(rawCat.settledComposers, fallbackNow, { savedOnly: true });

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
      for (const [identityKey, rawDisp] of Object.entries(rawCat.disposedComposers)) {
        if (!isNonEmptyString(identityKey, 4600) || !rawDisp || typeof rawDisp !== "object") continue;
        cat.disposedComposers[identityKey] = {
          reason: rawDisp.reason === "sent" ? "sent" : "cleared",
          at: safeNonNegativeInt(rawDisp.at, fallbackNow),
          editSeq: safeNonNegativeInt(rawDisp.editSeq, 0),
        };
      }
    }

    catalogs[catalogId] = cat;
  }
  return { version: 1, catalogs };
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
  if (snapshotCapturedAt !== null && disp.at >= snapshotCapturedAt) return true;
  if (disp.at >= (draft.updatedAt || 0) && disp.revision >= (draft.revision || 0)) return true;
  return false;
}

function isComposerDisposed(identityKey, entry, disposedMap, snapshotCapturedAt = null) {
  const disp = disposedMap?.[identityKey];
  if (!disp) return false;
  if (snapshotCapturedAt !== null && disp.at >= snapshotCapturedAt) {
    return (entry.updatedAt || 0) <= disp.at;
  }
  if (disp.at > (entry.updatedAt || 0)) return true;
  if (disp.at === (entry.updatedAt || 0) && disp.editSeq >= (entry.editSeq || 0)) return true;
  return false;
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
} = {}) {
  const result = {
    standaloneDrafts: [],
    activeDraftId: null,
    composerDraftsByTabId: new Map(),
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
        if (typeof entry?.draftId !== "string" || !VALID_DRAFT_ID.test(entry.draftId)) continue;
        draftMetaById.set(entry.draftId, {
          ...(typeof entry.title === "string" && entry.title.trim() && validTitle(entry.title.trim()) ? { title: entry.title.trim() } : {}),
          ...(validPinOrder(entry.pin) ? { pinOrder: entry.pin } : {}),
        });
      }
    }
  } catch {
    // Ignore unreadable legacy organization records.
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

  for (const key of [desktopStorageKey, mobileStorageKey]) {
    try {
      const raw = store.getItem(key);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed?.v === 1 && parsed.drafts && typeof parsed.drafts === "object" && !Array.isArray(parsed.drafts)) {
        for (const [tabId, text] of Object.entries(parsed.drafts)) {
          if (typeof tabId === "string" && tabId && typeof text === "string" && text.trim() && !result.composerDraftsByTabId.has(tabId)) {
            result.composerDraftsByTabId.set(tabId, text.slice(0, WORKSPACE_DRAFT_LIMITS.text));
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

  // Per-instance touched maps protect split-pane concurrent edits during read-merge-write.
  const touchedWorkingDrafts = new Map(); // `${catalogId}\0${workspaceId}` -> Map(draftId -> { deleted, record })
  const touchedWorkingComposers = new Map(); // `${catalogId}\0${workspaceId}` -> Map(identityKey -> { deleted, entry })
  const touchedSettledComposers = new Map(); // catalogId -> Map(identityKey -> { deleted, entry })
  const touchedDisposedDrafts = new Map(); // catalogId -> Map(draftId -> tombstone)
  const touchedDisposedComposers = new Map(); // catalogId -> Map(identityKey -> tombstone)
  const touchedRevisions = new Map(); // catalogId -> Map(revisionId -> revisionSnapshot)
  const touchedWorkingMeta = new Set(); // `${catalogId}\0${workspaceId}`
  const touchedCatalogImported = new Set(); // catalogId

  function getStorage() {
    return typeof storage === "function" ? storage() : storage;
  }

  function nextEditSeq() {
    editCounter += 1;
    return editCounter;
  }

  function scopeKey(catalogId, workspaceId) {
    return `${catalogId}\u0000${workspaceId}`;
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
    return targetDoc.catalogs[catalogId];
  }

  function ensureWorkingCopy(catalog, workspaceId) {
    if (!catalog.workingCopies[workspaceId]) {
      catalog.workingCopies[workspaceId] = emptyWorkingCopy(workspaceId, now());
    }
    return catalog.workingCopies[workspaceId];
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
    touchedSettledComposers.clear();
    touchedDisposedDrafts.clear();
    touchedDisposedComposers.clear();
    touchedRevisions.clear();
    touchedWorkingMeta.clear();
    touchedCatalogImported.clear();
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

      // Merge tombstones (keep newest per id/key across panes).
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

      for (const [identityKey, disp] of Object.entries(memCat.disposedComposers || {})) {
        const cur = targetCat.disposedComposers[identityKey];
        if (!cur || disp.at > cur.at || (disp.at === cur.at && disp.editSeq >= cur.editSeq)) {
          targetCat.disposedComposers[identityKey] = { ...disp };
        }
      }
      const extraDispComposers = touchedDisposedComposers.get(catalogId);
      if (extraDispComposers) {
        for (const [identityKey, disp] of extraDispComposers) {
          const cur = targetCat.disposedComposers[identityKey];
          if (!cur || disp.at > cur.at || (disp.at === cur.at && disp.editSeq >= cur.editSeq)) {
            targetCat.disposedComposers[identityKey] = { ...disp };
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

      // Merge working copies with per-draft and per-composer granularity so split panes never clobber each other.
      for (const [wsId, memWc] of Object.entries(memCat.workingCopies || {})) {
        const sk = scopeKey(catalogId, wsId);
        const draftDeltas = touchedWorkingDrafts.get(sk);
        const composerDeltas = touchedWorkingComposers.get(sk);
        const metaTouched = touchedWorkingMeta.has(sk);
        if (!draftDeltas && !composerDeltas && !metaTouched && targetCat.workingCopies[wsId]) {
          continue;
        }
        const targetWc = ensureWorkingCopy(targetCat, wsId);
        if (metaTouched) {
          if (memWc.updatedAt >= (targetWc.updatedAt || 0) || !targetWc.activationGeneration) {
            targetWc.activationGeneration = memWc.activationGeneration;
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
        targetWc.drafts = [...mergedDraftsById.values()].slice(0, WORKSPACE_DRAFT_LIMITS.draftsPerScope);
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
        pruneMapByTimestamp(targetWc.composers, WORKSPACE_DRAFT_LIMITS.composersPerScope, e => e.updatedAt);
      }

      // Bounded pruning while always protecting the active workspace and active revisions.
      const protectedWorkspaces = new Set();
      const protectedRevisions = new Set();
      if (activeContext && activeContext.catalogId === catalogId) {
        protectedWorkspaces.add(activeContext.workspaceId);
        if (activeContext.loadedRevisionId) protectedRevisions.add(activeContext.loadedRevisionId);
        if (activeContext.sourceNamedRevisionId) protectedRevisions.add(activeContext.sourceNamedRevisionId);
      }
      pruneMapByTimestamp(targetCat.workingCopies, WORKSPACE_DRAFT_LIMITS.workspacesPerCatalog, w => w.updatedAt, protectedWorkspaces);
      pruneMapByTimestamp(targetCat.revisions, WORKSPACE_DRAFT_LIMITS.revisionsPerCatalog, r => r.capturedAt, protectedRevisions);
      pruneMapByTimestamp(targetCat.settledComposers, WORKSPACE_DRAFT_LIMITS.settledComposersPerCatalog, e => e.updatedAt);
      pruneMapByTimestamp(targetCat.disposedDrafts, WORKSPACE_DRAFT_LIMITS.tombstonesPerCatalog, d => d.at);
      pruneMapByTimestamp(targetCat.disposedComposers, WORKSPACE_DRAFT_LIMITS.tombstonesPerCatalog, d => d.at);
    }

    const protectedCatalogs = new Set(activeContext ? [activeContext.catalogId] : []);
    pruneMapByTimestamp(merged.catalogs, WORKSPACE_DRAFT_LIMITS.catalogs, c => c.updatedAt, protectedCatalogs);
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

  function writeDraftSnapshotToWorkingCopy(catalogId, workspaceId, snapshot, { markDirty = true, replaceAll = true } = {}) {
    const catalog = ensureCatalog(doc, catalogId);
    const wc = ensureWorkingCopy(catalog, workspaceId);
    const ts = now();
    const sk = scopeKey(catalogId, workspaceId);
    const deltas = mapEntry(touchedWorkingDrafts, sk);

    const incoming = normalizeScopeDrafts(snapshot?.records || [], ts);
    const incomingIds = new Set(incoming.map(d => d.id));
    if (replaceAll) {
      for (const prev of wc.drafts) {
        if (!incomingIds.has(prev.id)) {
          deltas.set(prev.id, { deleted: true, at: ts });
        }
      }
    }
    const nextList = replaceAll ? [] : [...wc.drafts.filter(d => !incomingIds.has(d.id))];
    for (const draft of incoming) {
      if (isDraftDisposed(draft, catalog.disposedDrafts)) continue;
      nextList.push(draft);
      deltas.set(draft.id, { deleted: false, record: structuredClone(draft) });
    }
    wc.drafts = nextList;
    const validIds = new Set(nextList.map(d => d.id));
    if (snapshot && Object.prototype.hasOwnProperty.call(snapshot, "activeId")) {
      wc.activeDraftId = snapshot.activeId === "blank" || (typeof snapshot.activeId === "string" && validIds.has(snapshot.activeId))
        ? snapshot.activeId
        : null;
    }
    if (markDirty) wc.dirty = true;
    wc.updatedAt = ts;
    catalog.updatedAt = ts;
    touchedWorkingMeta.add(sk);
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
      if (hasText) {
        const entry = {
          identity: storedIdentity,
          text: trimmed.slice(0, WORKSPACE_DRAFT_LIMITS.text),
          updatedAt: ts,
          editSeq: nextEditSeq(),
        };
        catalog.settledComposers[identity.key] = entry;
        settledDeltas.set(identity.key, { deleted: false, entry: structuredClone(entry) });
      } else {
        delete catalog.settledComposers[identity.key];
        settledDeltas.set(identity.key, { deleted: true, at: ts });
      }
      catalog.updatedAt = ts;
      return true;
    }

    const sk = scopeKey(catalogId, workspaceId);
    const composerDeltas = mapEntry(touchedWorkingComposers, sk);
    const previous = wc.composers[identity.key];
    if (hasText) {
      const nextText = trimmed.slice(0, WORKSPACE_DRAFT_LIMITS.text);
      if (previous && previous.text === nextText) return true;
      const entry = {
        identity: storedIdentity,
        text: nextText,
        updatedAt: ts,
        editSeq: nextEditSeq(),
      };
      wc.composers[identity.key] = entry;
      composerDeltas.set(identity.key, { deleted: false, entry: structuredClone(entry) });
      if (markDirty) wc.dirty = true;
    } else if (previous) {
      delete wc.composers[identity.key];
      composerDeltas.set(identity.key, { deleted: true, at: ts });
      if (markDirty) wc.dirty = true;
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
      writeDraftSnapshotToWorkingCopy(catalogId, workspaceId, draftSnapshot, { markDirty, replaceAll: true });
    }
    const tabById = new Map((Array.isArray(tabs) ? tabs : []).filter(tab => tab?.id).map(tab => [tab.id, tab]));
    const composerMap = composerEntries instanceof Map
      ? composerEntries
      : new Map(Array.isArray(composerEntries) ? composerEntries : []);
    for (const [tabId, text] of composerMap) {
      const tab = tabById.get(tabId);
      if (!tab) continue;
      const isExcludedSettled = Boolean(excludedSettledTabIds?.has(tabId) && !pinnedTabIds?.has(tabId));
      writeComposerForTabInScope(catalogId, workspaceId, tab, text, { isExcludedSettled, markDirty });
    }
  }

  function createRevisionSnapshotFromWorkingCopy(catalogId, workspaceId, revisionId, kind) {
    if (!isNonEmptyString(revisionId, 160)) return null;
    const catalog = ensureCatalog(doc, catalogId);
    const wc = ensureWorkingCopy(catalog, workspaceId);
    const ts = now();
    const filteredDrafts = wc.drafts
      .filter(d => !isDraftDisposed(d, catalog.disposedDrafts))
      .map(d => structuredClone(d));
    const filteredComposers = {};
    for (const [key, entry] of Object.entries(wc.composers)) {
      if (!isComposerDisposed(key, entry, catalog.disposedComposers)) {
        filteredComposers[key] = structuredClone(entry);
      }
    }
    const revSnapshot = {
      revisionId: revisionId.trim(),
      kind: kind === "automatic" ? "automatic" : "named",
      workspaceId,
      capturedAt: ts,
      activeDraftId: wc.activeDraftId,
      drafts: filteredDrafts,
      composers: filteredComposers,
    };
    catalog.revisions[revSnapshot.revisionId] = revSnapshot;
    mapEntry(touchedRevisions, catalogId).set(revSnapshot.revisionId, structuredClone(revSnapshot));
    catalog.updatedAt = ts;
    return revSnapshot;
  }

  function importLegacyIntoInitialWorkspace(catalogId, workspaceId, { tabs = [], excludedSettledTabIds = null, pinnedTabIds = null, legacySources = null } = {}) {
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
      for (const draft of sources.standaloneDrafts) {
        if (existingIds.has(draft.id) || isDraftDisposed(draft, catalog.disposedDrafts)) continue;
        const normalized = normalizeDraftRecord(draft, ts);
        if (!normalized) continue;
        wc.drafts.push(normalized);
        deltas.set(normalized.id, { deleted: false, record: structuredClone(normalized) });
        existingIds.add(normalized.id);
        importedAny = true;
      }
      if (!wc.activeDraftId && sources.activeDraftId) {
        if (sources.activeDraftId === "blank" || existingIds.has(sources.activeDraftId)) {
          wc.activeDraftId = sources.activeDraftId;
        }
      }
    }

    const composerMap = sources.composerDraftsByTabId instanceof Map
      ? sources.composerDraftsByTabId
      : new Map(Object.entries(sources.composerDraftsByTabId || {}));
    for (const tab of Array.isArray(tabs) ? tabs : []) {
      const legacyText = tab?.id ? composerMap.get(tab.id) : "";
      if (typeof legacyText !== "string" || !legacyText.trim()) continue;
      const identity = resolveTabConversationIdentity(tab);
      if (!identity) continue;
      const isExcludedSettled = Boolean(excludedSettledTabIds?.has(tab.id) && !pinnedTabIds?.has(tab.id));
      if (isExcludedSettled) {
        if (identity.kind === "saved" && !catalog.settledComposers[identity.key]) {
          writeComposerForTabInScope(catalogId, workspaceId, tab, legacyText, { isExcludedSettled: true, markDirty: false });
          importedAny = true;
        }
      } else if (!wc.composers[identity.key]) {
        writeComposerForTabInScope(catalogId, workspaceId, tab, legacyText, { isExcludedSettled: false, markDirty: false });
        importedAny = true;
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

    const sameActivation = wc.activationGeneration === nextContext.activationGeneration;
    const preserveDirtyWorkingCopyOnRestart = transition === "boot"
      && wc.dirty
      && Boolean(nextContext.loadedRevisionId)
      && wc.baseRevisionId === nextContext.loadedRevisionId;
    const revSnapshot = nextContext.loadedRevisionId ? catalog.revisions[nextContext.loadedRevisionId] || null : null;

    let selectedDrafts = [];
    let selectedActiveDraftId = null;
    let selectedComposers = {};

    if (revSnapshot && !sameActivation && !preserveDirtyWorkingCopyOnRestart) {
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
      // Protect late edits flushed by a split pane into the outgoing working copy
      // after the automatic draft snapshot was captured, without leaking edits into named saves.
      if (revSnapshot.kind === "automatic" && (!revSnapshot.workspaceId || revSnapshot.workspaceId === nextContext.workspaceId)) {
        for (const [key, wcEntry] of Object.entries(wc.composers || {})) {
          if (isComposerDisposed(key, wcEntry, catalog.disposedComposers)) continue;
          if ((wcEntry.updatedAt || 0) > (revSnapshot.capturedAt || 0)) {
            const snapEntry = selectedComposers[key];
            if (!snapEntry || isNewerComposer(wcEntry, snapEntry)) {
              selectedComposers[key] = structuredClone(wcEntry);
            }
          }
        }
        const byId = new Map(selectedDrafts.map(d => [d.id, d]));
        for (const wcDraft of wc.drafts || []) {
          if (isDraftDisposed(wcDraft, catalog.disposedDrafts)) continue;
          if ((wcDraft.updatedAt || 0) > (revSnapshot.capturedAt || 0)) {
            const existing = byId.get(wcDraft.id);
            if (!existing || isNewerDraft(wcDraft, existing)) {
              byId.set(wcDraft.id, structuredClone(wcDraft));
            }
          }
        }
        selectedDrafts = [...byId.values()].slice(0, WORKSPACE_DRAFT_LIMITS.draftsPerScope);
      }
      wc.baseRevisionId = revSnapshot.revisionId;
      // An automatic draft is not yet backed by a named revision, so keep dirty true if it differs from named.
      wc.dirty = revSnapshot.kind === "automatic"
        && (selectedDrafts.length > 0 || Object.keys(selectedComposers).length > 0)
        && revSnapshot.revisionId !== nextContext.sourceNamedRevisionId;
    } else {
      // Same activation (reconnect/reload) or workspace without a local revision snapshot: keep working copy.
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
            text: liveExisting.text.slice(0, WORKSPACE_DRAFT_LIMITS.text),
            updatedAt: liveExisting.updatedAt,
            editSeq: nextEditSeq(),
          };
        }
      }
    }

    // Update working copy in memory + deltas for persistence.
    const draftDeltas = mapEntry(touchedWorkingDrafts, sk);
    const nextDraftIds = new Set(selectedDrafts.map(d => d.id));
    for (const oldDraft of wc.drafts) {
      if (!nextDraftIds.has(oldDraft.id)) draftDeltas.set(oldDraft.id, { deleted: true, at: ts });
    }
    for (const draft of selectedDrafts) {
      draftDeltas.set(draft.id, { deleted: false, record: structuredClone(draft) });
    }

    const composerDeltas = mapEntry(touchedWorkingComposers, sk);
    for (const oldKey of Object.keys(wc.composers)) {
      if (!Object.prototype.hasOwnProperty.call(selectedComposers, oldKey)) {
        composerDeltas.set(oldKey, { deleted: true, at: ts });
      }
    }
    for (const [key, entry] of Object.entries(selectedComposers)) {
      composerDeltas.set(key, { deleted: false, entry: structuredClone(entry) });
    }

    wc.drafts = selectedDrafts;
    wc.activeDraftId = selectedActiveDraftId;
    wc.composers = selectedComposers;
    wc.activationGeneration = nextContext.activationGeneration;
    wc.sourceNamedWorkspaceId = nextContext.sourceNamedWorkspaceId;
    wc.sourceNamedRevisionId = nextContext.sourceNamedRevisionId;
    wc.updatedAt = ts;
    catalog.updatedAt = ts;
    touchedWorkingMeta.add(sk);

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
      let legacyImported = false;

      // Capture outgoing drafts BEFORE changing catalog, workspace, or activation.
      if (previousContext && ["catalog", "boot", "workspace", "activation"].includes(transition)) {
        captureScopeFromLive(previousContext.catalogId, previousContext.workspaceId, {
          tabs: previousTabs,
          composerEntries: previousComposerEntries,
          draftSnapshot: previousDraftSnapshot,
          excludedSettledTabIds,
          pinnedTabIds,
          markDirty: false,
        });
        if (savedAutomaticDraft && automaticDraft?.revisionId
          && (!automaticDraft.originWorkspaceId || automaticDraft.originWorkspaceId === previousContext.workspaceId)
          && nextContext.catalogId === previousContext.catalogId) {
          createRevisionSnapshotFromWorkingCopy(
            previousContext.catalogId,
            previousContext.workspaceId,
            automaticDraft.revisionId,
            "automatic",
          );
        }
        if (savedRevisionId && nextContext.catalogId === previousContext.catalogId) {
          createRevisionSnapshotFromWorkingCopy(
            previousContext.catalogId,
            previousContext.workspaceId,
            savedRevisionId,
            "named",
          );
        }
      }

      if (transition === "same") {
        activeContext = nextContext;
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
        if (namedRev) {
          captureScopeFromLive(nextContext.catalogId, nextContext.workspaceId, {
            tabs: previousTabs.length ? previousTabs : tabs,
            composerEntries: previousComposerEntries,
            draftSnapshot: previousDraftSnapshot,
            excludedSettledTabIds,
            pinnedTabIds,
            markDirty: false,
          });
          createRevisionSnapshotFromWorkingCopy(nextContext.catalogId, nextContext.workspaceId, namedRev, "named");
          const catalog = ensureCatalog(doc, nextContext.catalogId);
          const wc = ensureWorkingCopy(catalog, nextContext.workspaceId);
          wc.baseRevisionId = namedRev;
          wc.sourceNamedWorkspaceId = nextContext.sourceNamedWorkspaceId;
          wc.sourceNamedRevisionId = namedRev;
          wc.dirty = false;
          touchedWorkingMeta.add(scopeKey(nextContext.catalogId, nextContext.workspaceId));
          persist();
        }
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

      // Import unscoped legacy drafts into the initial workspace ONLY, once per catalog (§8).
      if (nextContext.workspaceId === nextContext.initialWorkspaceId) {
        const catalog = ensureCatalog(doc, nextContext.catalogId);
        if (!catalog.legacyImported) {
          legacyImported = importLegacyIntoInitialWorkspace(nextContext.catalogId, nextContext.workspaceId, {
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
      createRevisionSnapshotFromWorkingCopy(activeContext.catalogId, activeContext.workspaceId, revisionId, "named");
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
      tabs = [],
      composerEntries = [],
      draftSnapshot = null,
      excludedSettledTabIds = null,
      pinnedTabIds = null,
    } = {}) {
      if (!activeContext || !isNonEmptyString(revisionId, 160)) return false;
      const targetWorkspaceId = originWorkspaceId || activeContext.workspaceId;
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
      createRevisionSnapshotFromWorkingCopy(activeContext.catalogId, targetWorkspaceId, revisionId, "automatic");
      return persist();
    },

    saveStandaloneDrafts(snapshot, { markDirty = true } = {}) {
      if (!activeContext) return { ok: false, error: "No active workspace context." };
      writeDraftSnapshotToWorkingCopy(activeContext.catalogId, activeContext.workspaceId, snapshot, { markDirty, replaceAll: true });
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
      const existingNext = ctx.wc.composers[nextId.key];
      if (!existingNext || isNewerComposer(prevEntry, existingNext)) {
        const promoted = {
          identity: { kind: "saved", path: nextId.path, pathKey: nextId.pathKey, sessionId: nextId.sessionId },
          text: prevEntry.text,
          updatedAt: Math.max(prevEntry.updatedAt || 0, ts),
          editSeq: nextEditSeq(),
        };
        ctx.wc.composers[nextId.key] = promoted;
        deltas.set(nextId.key, { deleted: false, entry: structuredClone(promoted) });
      }
      delete ctx.wc.composers[prevId.key];
      deltas.set(prevId.key, { deleted: true, at: ts });
      touchedWorkingMeta.add(sk);
      return persist();
    },

    /** Records a send/clear tombstone so older snapshots never resurrect sent composer text. */
    markComposerSent(tab, { reason = "sent" } = {}) {
      if (!activeContext) return false;
      const identity = resolveTabConversationIdentity(tab);
      if (!identity) return false;
      const ctx = activeCatalogAndWorkingCopy();
      if (!ctx) return false;
      const ts = now();
      const seq = nextEditSeq();
      const tombstone = { reason: reason === "cleared" ? "cleared" : "sent", at: ts, editSeq: seq };
      ctx.catalog.disposedComposers[identity.key] = tombstone;
      mapEntry(touchedDisposedComposers, ctx.catalogId).set(identity.key, tombstone);

      const sk = scopeKey(ctx.catalogId, ctx.workspaceId);
      if (ctx.wc.composers[identity.key]) {
        delete ctx.wc.composers[identity.key];
        mapEntry(touchedWorkingComposers, sk).set(identity.key, { deleted: true, at: ts });
        ctx.wc.dirty = true;
        touchedWorkingMeta.add(sk);
      }
      if (identity.kind === "saved" && ctx.catalog.settledComposers[identity.key]) {
        delete ctx.catalog.settledComposers[identity.key];
        mapEntry(touchedSettledComposers, ctx.catalogId).set(identity.key, { deleted: true, at: ts });
      }
      ctx.catalog.updatedAt = ts;
      return persist();
    },

    /** Records a send/discard tombstone so older snapshots never resurrect disposed standalone drafts. */
    markDraftDisposed(draftId, { reason = "discarded", revision = 0 } = {}) {
      if (!activeContext || !VALID_DRAFT_ID.test(String(draftId || ""))) return false;
      const ctx = activeCatalogAndWorkingCopy();
      if (!ctx) return false;
      const ts = now();
      const tombstone = {
        reason: reason === "sent" ? "sent" : "discarded",
        at: ts,
        revision: safeNonNegativeInt(revision, 0),
      };
      ctx.catalog.disposedDrafts[draftId] = tombstone;
      mapEntry(touchedDisposedDrafts, ctx.catalogId).set(draftId, tombstone);
      const sk = scopeKey(ctx.catalogId, ctx.workspaceId);
      const beforeLen = ctx.wc.drafts.length;
      ctx.wc.drafts = ctx.wc.drafts.filter(d => d.id !== draftId);
      if (ctx.wc.drafts.length !== beforeLen) {
        mapEntry(touchedWorkingDrafts, sk).set(draftId, { deleted: true, at: ts });
        ctx.wc.dirty = true;
        touchedWorkingMeta.add(sk);
      }
      if (ctx.wc.activeDraftId === draftId) ctx.wc.activeDraftId = null;
      ctx.catalog.updatedAt = ts;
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
      return {
        drafts: { activeId: ctx.wc.activeDraftId, records: drafts, error },
        composers,
      };
    },

    /**
     * Returns an accessible list of in-memory unsent drafts/composer text for
     * manual user recovery when browser storage is denied or quota-full.
     */
    getRecoverableTextSnapshot() {
      const items = [];
      for (const [catalogId, catalog] of Object.entries(doc.catalogs)) {
        for (const [wsId, wc] of Object.entries(catalog.workingCopies || {})) {
          for (const draft of wc.drafts || []) {
            if (!draft.text.trim() || isDraftDisposed(draft, catalog.disposedDrafts)) continue;
            items.push({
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
            items.push({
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
        for (const [key, entry] of Object.entries(catalog.settledComposers || {})) {
          if (!entry.text.trim() || isComposerDisposed(key, entry, catalog.disposedComposers)) continue;
          items.push({
            kind: "settled-composer",
            catalogId,
            workspaceId: null,
            id: key,
            label: entry.identity.path,
            text: entry.text,
            updatedAt: entry.updatedAt,
          });
        }
      }
      items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      return items;
    },

    persist,
  };
}
