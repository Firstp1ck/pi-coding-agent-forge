import { DRAFT_LIMITS, DRAFT_STORAGE_KEY, DRAFT_TITLE_MAX_LENGTH } from "./draft-conversations.mjs";
import { SESSION_ORGANIZATION_STORAGE_KEY, sessionPathKey } from "./session-organization.mjs";
import { SESSION_SHELF_STORAGE_KEY } from "./session-shelf-state.mjs";
import {
  evaluateSidebarContextTransition,
  normalizeSidebarOrganizationContext,
  sidebarCatalogKey,
} from "./sidebar-context-policy.mjs";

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

function normalizeDetachedSettledMap(rawObj) {
  const out = {};
  if (!rawObj || typeof rawObj !== "object" || Array.isArray(rawObj)) return out;
  for (const [key, tsVal] of Object.entries(rawObj)) {
    const parsedTs = safeNonNegativeInt(tsVal, 0);
    if (typeof key === "string" && key.trim().length > 0 && key.length <= 4600 && parsedTs > 0) {
      out[key] = parsedTs;
    }
  }
  return out;
}

function draftContentKey(draft) {
  return JSON.stringify([
    draft.id,
    draft.text,
    safeNonNegativeInt(draft.revision, 0),
    safeNonNegativeInt(draft.updatedAt, 0),
    draft.cwd || "",
    draft.title || "",
    validPinOrder(draft.pinOrder) ? draft.pinOrder : 0,
  ]);
}

function draftContentHash(draft) {
  const str = draftContentKey(draft);
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (ch + i) & 0xffff;
    h2 = Math.imul(h2, 0x01000193);
  }
  return `h1:${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}:${str.length}`;
}

function draftKnowledgeEntry(draft) {
  return {
    revision: draft.revision || 0,
    updatedAt: draft.updatedAt || 0,
    contentKey: draftContentKey(draft),
  };
}

function composerContentKey(entry) {
  const id = entry.identity;
  const idParts = id.kind === "saved"
    ? ["saved", id.sessionId, id.pathKey, id.path]
    : ["transient", id.token];
  return JSON.stringify([
    idParts,
    entry.text,
    safeNonNegativeInt(entry.updatedAt, 0),
    safeNonNegativeInt(entry.editSeq, 0),
    entry.lineageId || "",
    safePositiveInt(entry.version) || 1,
  ]);
}

function scopeContentKey(scope) {
  const drafts = [...(Array.isArray(scope?.drafts) ? scope.drafts : [])]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(draftContentKey);
  const composers = Object.entries(scope?.composers || {})
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, entry]) => [key, composerContentKey(entry)]);
  return JSON.stringify([scope?.activeDraftId || null, drafts, composers]);
}

function collectProtectedRecoveryActivations(cat, wsId) {
  // Keep at most the most recently captured automatic revision origin per boot for this
  // workspace so superseded historical automatic revisions cannot crowd out recent activations.
  const latestByBoot = new Map();
  for (const rev of Object.values(cat?.revisions || {})) {
    if (!rev || rev.kind !== "automatic" || rev.workspaceId !== wsId) continue;
    const act = safePositiveInt(rev.originActivationGeneration);
    if (!act) continue;
    const normBoot = isNonEmptyString(rev.boot, 160) ? rev.boot.trim() : null;
    const bootKey = normBoot || "";
    const prev = latestByBoot.get(bootKey);
    const revTs = safeNonNegativeInt(rev.capturedAt, 0);
    if (!prev || revTs > prev.capturedAt || (revTs === prev.capturedAt && act > prev.activationGeneration)) {
      latestByBoot.set(bootKey, { boot: normBoot, activationGeneration: act, capturedAt: revTs });
    }
  }
  if (latestByBoot.size === 0) return null;
  const protectedByAct = new Map();
  for (const entry of latestByBoot.values()) {
    let boots = protectedByAct.get(entry.activationGeneration);
    if (!boots) {
      boots = new Set();
      protectedByAct.set(entry.activationGeneration, boots);
    }
    boots.add(entry.boot);
  }
  return protectedByAct;
}

function normalizeRecoveryActivations(rawList, primaryBoot, primaryAct, { strict = false, protectedActivations = null } = {}) {
  const byAct = new Map();
  const addEntry = (boot, actGen) => {
    const act = safePositiveInt(actGen);
    if (!act) return false;
    const normBoot = isNonEmptyString(boot, 160) ? boot.trim() : null;
    const prev = byAct.get(act);
    if (!prev || (!prev.boot && normBoot) || (normBoot && prev.boot !== normBoot)) {
      byAct.set(act, { boot: normBoot, activationGeneration: act });
    }
    return true;
  };

  if (rawList !== undefined) {
    if (!Array.isArray(rawList)) {
      if (strict) throw new Error("Scoped workspace drafts have an unsupported or invalid format.");
    } else {
      if (strict && rawList.length > WORKSPACE_DRAFT_LIMITS.outgoingRecoveriesPerCatalog) {
        throw new Error("Scoped workspace drafts exceed this version's outgoing recovery reference limit.");
      }
      for (const item of rawList) {
        if (!item || typeof item !== "object" || Array.isArray(item) || !addEntry(item.boot, item.activationGeneration)) {
          if (strict) throw new Error("Scoped workspace drafts have an unsupported or invalid format.");
        }
      }
    }
  }
  if (safePositiveInt(primaryAct)) {
    const act = safePositiveInt(primaryAct);
    const normBoot = isNonEmptyString(primaryBoot, 160) ? primaryBoot.trim() : null;
    if (!byAct.has(act)) {
      byAct.set(act, { boot: normBoot, activationGeneration: act });
    }
  }
  const sorted = [...byAct.values()].sort((left, right) => {
    if (left.activationGeneration !== right.activationGeneration) {
      return left.activationGeneration - right.activationGeneration;
    }
    return (left.boot || "").localeCompare(right.boot || "");
  });
  const limit = WORKSPACE_DRAFT_LIMITS.outgoingRecoveriesPerCatalog;
  if (sorted.length <= limit) return sorted;

  // Retain the earliest activation (for long-lived stale split panes), the newest
  // activation, any active automatic revision origin, plus the most recent remaining activations.
  const keepIndices = new Set([0, sorted.length - 1]);
  if (protectedActivations && protectedActivations.size > 0) {
    const protectedIndices = [];
    for (let i = 1; i < sorted.length - 1; i += 1) {
      const item = sorted[i];
      const boots = protectedActivations.get(item.activationGeneration);
      if (boots && (boots.has(item.boot || null) || boots.has(null) || !item.boot)) {
        protectedIndices.push(i);
      }
    }
    for (const idx of protectedIndices.slice(-Math.max(0, limit - keepIndices.size))) {
      keepIndices.add(idx);
    }
  }
  for (let i = sorted.length - 2; i >= 1 && keepIndices.size < limit; i -= 1) {
    keepIndices.add(i);
  }
  return [...keepIndices].sort((a, b) => a - b).map(i => sorted[i]);
}

function getRecoveryActivations(rec) {
  if (!rec || typeof rec !== "object") return [];
  if (Array.isArray(rec.activations) && rec.activations.length > 0) return rec.activations;
  const act = safePositiveInt(rec.activationGeneration);
  return act ? [{ boot: rec.boot || null, activationGeneration: act }] : [];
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
export const normalizeWorkspaceOrganizationContext = normalizeSidebarOrganizationContext;

/**
 * Guards monotonic identity adoption against obsolete boots, activations, or revisions
 * using the single shared context-acceptance policy.
 */
export function compareWorkspaceOrganizationContext(
  current,
  incoming,
  { retiredBoots = null, highestActivationByCatalog = null, allowBootChange = true } = {},
) {
  const verdict = evaluateSidebarContextTransition({
    current,
    incoming,
    retiredBoots,
    highestActivationByCatalog,
    allowBootChange,
    allowCatalogChange: true,
    allowActivationChange: true,
    allowDegradedRevisionLag: false,
  });
  return {
    accept: verdict.accept,
    reason: verdict.reason,
    transition: verdict.transition,
    next: verdict.next,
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
    detachedSettled: {},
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

function decodeScopeDrafts(rawScope, draftPool, fallbackNow, isV2) {
  if (isV2 && rawScope.draftRefs !== undefined) {
    if (!Array.isArray(rawScope.draftRefs)) {
      throw new Error("Scoped workspace drafts have an unsupported or invalid format.");
    }
    const out = [];
    const seen = new Set();
    for (const refId of rawScope.draftRefs) {
      if (typeof refId !== "string" || !draftPool.has(refId)) {
        throw new Error("Scoped workspace drafts have a missing or invalid draft version reference.");
      }
      const record = structuredClone(draftPool.get(refId));
      if (seen.has(record.id)) continue;
      seen.add(record.id);
      out.push(record);
    }
    if (out.length > WORKSPACE_DRAFT_LIMITS.draftsPerScope) {
      throw new Error("Scoped workspace drafts exceed this version's draft limit.");
    }
    return out;
  }
  return normalizeScopeDrafts(rawScope.drafts, fallbackNow, { strictLimits: true });
}

function decodeScopeComposers(rawScope, composerPool, fallbackNow, isV2) {
  if (isV2 && rawScope.composerRefs !== undefined) {
    if (!rawScope.composerRefs || typeof rawScope.composerRefs !== "object" || Array.isArray(rawScope.composerRefs)) {
      throw new Error("Scoped workspace drafts have an unsupported or invalid format.");
    }
    const out = {};
    for (const [key, refId] of Object.entries(rawScope.composerRefs)) {
      if (typeof refId !== "string" || !composerPool.has(refId)) {
        throw new Error("Scoped workspace drafts have a missing or invalid composer version reference.");
      }
      const entry = structuredClone(composerPool.get(refId));
      const identity = normalizeStoredIdentity(entry.identity);
      if (!identity || identity.key !== key) {
        throw new Error("Scoped workspace drafts have a mismatched composer version reference.");
      }
      out[key] = entry;
    }
    if (Object.keys(out).length > WORKSPACE_DRAFT_LIMITS.composersPerScope) {
      throw new Error("Scoped workspace drafts exceed this version's composer limit.");
    }
    return out;
  }
  return normalizeScopeComposers(rawScope.composers, fallbackNow, { strictLimits: true });
}

function decodeDocument(raw, fallbackNow) {
  if (raw.length > WORKSPACE_DRAFT_LIMITS.serialized) {
    throw new Error("Scoped workspace drafts exceed this version's storage limit.");
  }
  const parsed = JSON.parse(raw);
  const isV1 = parsed?.version === 1;
  const isV2 = parsed?.version === 2;
  if (!parsed || typeof parsed !== "object" || (!isV1 && !isV2) || !parsed.catalogs || typeof parsed.catalogs !== "object" || Array.isArray(parsed.catalogs)) {
    throw new Error("Scoped workspace drafts have an unsupported or invalid format.");
  }
  const catalogs = {};
  for (const [catalogId, rawCat] of Object.entries(parsed.catalogs)) {
    if (!isNonEmptyString(catalogId, 256) || !rawCat || typeof rawCat !== "object" || Array.isArray(rawCat)) continue;
    const cat = emptyCatalog(safeNonNegativeInt(rawCat.updatedAt, fallbackNow));
    cat.legacyImported = rawCat.legacyImported === true;

    const draftPool = new Map();
    const composerPool = new Map();
    if (isV2) {
      if (rawCat.draftVersions !== undefined) {
        if (!rawCat.draftVersions || typeof rawCat.draftVersions !== "object" || Array.isArray(rawCat.draftVersions)) {
          throw new Error("Scoped workspace drafts have an unsupported or invalid format.");
        }
        for (const [vid, rawDraft] of Object.entries(rawCat.draftVersions)) {
          if (!isNonEmptyString(vid, 160)) {
            throw new Error("Scoped workspace drafts have an unsupported or invalid format.");
          }
          if (rawDraft && typeof rawDraft.text === "string" && rawDraft.text.length > WORKSPACE_DRAFT_LIMITS.text) {
            throw new Error("Scoped workspace drafts exceed this version's text limit.");
          }
          const normalized = normalizeDraftRecord(rawDraft, fallbackNow);
          if (!normalized) {
            throw new Error("Scoped workspace drafts have an unsupported or invalid format.");
          }
          draftPool.set(vid, normalized);
        }
      }
      if (rawCat.composerVersions !== undefined) {
        if (!rawCat.composerVersions || typeof rawCat.composerVersions !== "object" || Array.isArray(rawCat.composerVersions)) {
          throw new Error("Scoped workspace drafts have an unsupported or invalid format.");
        }
        for (const [vid, rawComp] of Object.entries(rawCat.composerVersions)) {
          if (!isNonEmptyString(vid, 160)) {
            throw new Error("Scoped workspace drafts have an unsupported or invalid format.");
          }
          if (rawComp && typeof rawComp.text === "string" && rawComp.text.length > WORKSPACE_DRAFT_LIMITS.text) {
            throw new Error("Scoped workspace drafts exceed this version's composer text limit.");
          }
          const normalized = normalizeComposerEntry(rawComp, fallbackNow);
          if (!normalized) {
            throw new Error("Scoped workspace drafts have an unsupported or invalid format.");
          }
          composerPool.set(vid, normalized);
        }
      }
    }

    if (rawCat.workingCopies && typeof rawCat.workingCopies === "object" && !Array.isArray(rawCat.workingCopies)) {
      for (const [wsId, rawWc] of Object.entries(rawCat.workingCopies)) {
        if (!isNonEmptyString(wsId, 160) || !rawWc || typeof rawWc !== "object" || Array.isArray(rawWc)) continue;
        const drafts = decodeScopeDrafts(rawWc, draftPool, fallbackNow, isV2);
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
          composers: decodeScopeComposers(rawWc, composerPool, fallbackNow, isV2),
          detachedSettled: normalizeDetachedSettledMap(rawWc.detachedSettled),
        };
      }
    }

    if (rawCat.revisions && typeof rawCat.revisions === "object" && !Array.isArray(rawCat.revisions)) {
      for (const [revId, rawRev] of Object.entries(rawCat.revisions)) {
        if (!isNonEmptyString(revId, 160) || !rawRev || typeof rawRev !== "object" || Array.isArray(rawRev)) continue;
        const drafts = decodeScopeDrafts(rawRev, draftPool, fallbackNow, isV2);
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
          composers: decodeScopeComposers(rawRev, composerPool, fallbackNow, isV2),
          detachedSettled: normalizeDetachedSettledMap(rawRev.detachedSettled),
        };
      }
    }

    if (rawCat.outgoingRecoveries && typeof rawCat.outgoingRecoveries === "object" && !Array.isArray(rawCat.outgoingRecoveries)) {
      const seenRecoveryActivations = new Set();
      for (const [recKey, rawRec] of Object.entries(rawCat.outgoingRecoveries)) {
        if (!rawRec || typeof rawRec !== "object" || Array.isArray(rawRec)) continue;
        const wsId = isNonEmptyString(rawRec.workspaceId, 160) ? rawRec.workspaceId.trim() : "";
        const actGen = safePositiveInt(rawRec.activationGeneration);
        if (!wsId || !actGen || outgoingRecoveryKey(wsId, actGen) !== recKey) continue;
        const boot = isNonEmptyString(rawRec.boot, 160) ? rawRec.boot.trim() : null;
        const activations = normalizeRecoveryActivations(rawRec.activations, boot, actGen, { strict: isV2 });
        if (isV2) {
          for (const act of activations) {
            const actKey = outgoingRecoveryKey(wsId, act.activationGeneration);
            if (seenRecoveryActivations.has(actKey)) {
              throw new Error("Scoped workspace drafts have duplicate outgoing recovery activation references.");
            }
            seenRecoveryActivations.add(actKey);
          }
        }
        const drafts = decodeScopeDrafts(rawRec, draftPool, fallbackNow, isV2);
        const draftIds = new Set(drafts.map(d => d.id));
        const activeDraftId = rawRec.activeDraftId === "blank" || (typeof rawRec.activeDraftId === "string" && draftIds.has(rawRec.activeDraftId))
          ? rawRec.activeDraftId
          : null;
        cat.outgoingRecoveries[recKey] = {
          workspaceId: wsId,
          boot,
          activationGeneration: actGen,
          activations,
          capturedAt: safeNonNegativeInt(rawRec.capturedAt, fallbackNow),
          activeDraftId,
          drafts,
          composers: decodeScopeComposers(rawRec, composerPool, fallbackNow, isV2),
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
        const entry = {
          reason: rawDisp.reason === "sent" ? "sent" : "discarded",
          at: safeNonNegativeInt(rawDisp.at, fallbackNow),
          revision: safeNonNegativeInt(rawDisp.revision, 0),
        };
        const maxUpdatedAt = safeNonNegativeInt(rawDisp.maxUpdatedAt, 0);
        if (maxUpdatedAt > 0) entry.maxUpdatedAt = maxUpdatedAt;
        if (isNonEmptyString(rawDisp.contentHash, 160)) entry.contentHash = rawDisp.contentHash.trim();
        cat.disposedDrafts[draftId] = entry;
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
  const decoded = { version: 2, catalogs };
  const limitError = checkDocumentLimits(decoded);
  if (limitError) throw new Error(limitError);
  return decoded;
}

/**
 * Serializes a validated in-memory document into version 2 with deduplicated
 * catalog-level draft/composer version pools linked by reference from each
 * working copy, saved revision, and outgoing recovery.
 */
function encodeDocument(sourceDoc) {
  const catalogs = {};
  for (const [catalogId, cat] of Object.entries(sourceDoc?.catalogs || {})) {
    const draftVersions = {};
    const composerVersions = {};
    const draftKeyToId = new Map();
    const composerKeyToId = new Map();
    let draftSerial = 0;
    let composerSerial = 0;

    const internDraft = (draft) => {
      const key = draftContentKey(draft);
      let vid = draftKeyToId.get(key);
      if (!vid) {
        draftSerial += 1;
        vid = `d${draftSerial}`;
        draftKeyToId.set(key, vid);
        draftVersions[vid] = structuredClone(draft);
      }
      return vid;
    };

    const internComposer = (entry) => {
      const key = composerContentKey(entry);
      let vid = composerKeyToId.get(key);
      if (!vid) {
        composerSerial += 1;
        vid = `c${composerSerial}`;
        composerKeyToId.set(key, vid);
        composerVersions[vid] = structuredClone(entry);
      }
      return vid;
    };

    const encodeComposerRefs = (composersObj) => {
      const refs = {};
      for (const [identityKey, entry] of Object.entries(composersObj || {})) {
        refs[identityKey] = internComposer(entry);
      }
      return refs;
    };

    const workingCopies = {};
    for (const [wsId, wc] of Object.entries(cat.workingCopies || {})) {
      workingCopies[wsId] = {
        workspaceId: wc.workspaceId,
        boot: wc.boot || null,
        activationGeneration: wc.activationGeneration ?? null,
        baseRevisionId: wc.baseRevisionId || null,
        sourceNamedWorkspaceId: wc.sourceNamedWorkspaceId || null,
        sourceNamedRevisionId: wc.sourceNamedRevisionId || null,
        dirty: wc.dirty === true,
        updatedAt: safeNonNegativeInt(wc.updatedAt, 0),
        activeDraftId: wc.activeDraftId ?? null,
        draftRefs: (wc.drafts || []).map(internDraft),
        composerRefs: encodeComposerRefs(wc.composers),
        detachedSettled: wc.detachedSettled || {},
      };
    }

    const revisions = {};
    for (const [revId, rev] of Object.entries(cat.revisions || {})) {
      const encodedRev = {
        revisionId: rev.revisionId,
        kind: rev.kind === "automatic" ? "automatic" : "named",
        workspaceId: rev.workspaceId || null,
        boot: rev.boot || null,
        originActivationGeneration: rev.originActivationGeneration ?? null,
        capturedAt: safeNonNegativeInt(rev.capturedAt, 0),
        activeDraftId: rev.activeDraftId ?? null,
        draftRefs: (rev.drafts || []).map(internDraft),
        composerRefs: encodeComposerRefs(rev.composers),
      };
      if (rev.detachedSettled && Object.keys(rev.detachedSettled).length > 0) {
        encodedRev.detachedSettled = rev.detachedSettled;
      }
      revisions[revId] = encodedRev;
    }

    const outgoingRecoveries = {};
    for (const [recKey, rec] of Object.entries(cat.outgoingRecoveries || {})) {
      const activations = normalizeRecoveryActivations(rec.activations, rec.boot, rec.activationGeneration, {
        protectedActivations: collectProtectedRecoveryActivations(cat, rec.workspaceId),
      });
      const encodedRec = {
        workspaceId: rec.workspaceId,
        boot: rec.boot || null,
        activationGeneration: rec.activationGeneration,
        capturedAt: safeNonNegativeInt(rec.capturedAt, 0),
        activeDraftId: rec.activeDraftId ?? null,
        draftRefs: (rec.drafts || []).map(internDraft),
        composerRefs: encodeComposerRefs(rec.composers),
      };
      if (activations.length > 1 || (activations.length === 1 && (activations[0].boot !== (rec.boot || null) || activations[0].activationGeneration !== rec.activationGeneration))) {
        encodedRec.activations = activations;
      }
      outgoingRecoveries[recKey] = encodedRec;
    }

    catalogs[catalogId] = {
      legacyImported: cat.legacyImported === true,
      updatedAt: safeNonNegativeInt(cat.updatedAt, 0),
      draftVersions,
      composerVersions,
      workingCopies,
      revisions,
      outgoingRecoveries,
      settledComposers: cat.settledComposers || {},
      legacyRecoveryComposers: cat.legacyRecoveryComposers || {},
      disposedDrafts: cat.disposedDrafts || {},
      disposedComposers: cat.disposedComposers || {},
    };
  }
  return { version: 2, catalogs };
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
      if (Array.isArray(rec.activations) && rec.activations.length > WORKSPACE_DRAFT_LIMITS.outgoingRecoveriesPerCatalog) {
        return `The browser workspace draft storage limit was reached (${rec.activations.length}/${WORKSPACE_DRAFT_LIMITS.outgoingRecoveriesPerCatalog} outgoing recovery references).`;
      }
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
  if (candidate.lineageId && existing.lineageId && candidate.lineageId === existing.lineageId) {
    const candVer = safePositiveInt(candidate.version) || 1;
    const curVer = safePositiveInt(existing.version) || 1;
    if (candVer !== curVer) return candVer > curVer;
  }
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
    if (draftRev < dispRev) return true;
    if (draftRev > dispRev) return false;
    const maxUpdatedAt = safeNonNegativeInt(disp.maxUpdatedAt, 0);
    if (maxUpdatedAt > 0 && (draft.updatedAt || 0) > maxUpdatedAt) {
      return false;
    }
    if (isNonEmptyString(disp.contentHash, 160) && draftContentHash(draft) !== disp.contentHash) {
      return false;
    }
    return true;
  }
  if (snapshotCapturedAt !== null && disp.at >= snapshotCapturedAt) return true;
  return disp.at >= (draft.updatedAt || 0);
}

function isNewerDraftTombstone(candidate, existing) {
  if (!existing) return true;
  const candRev = safeNonNegativeInt(candidate?.revision, 0);
  const curRev = safeNonNegativeInt(existing?.revision, 0);
  if (candRev !== curRev) return candRev > curRev;
  if ((candidate?.at || 0) !== (existing?.at || 0)) return (candidate?.at || 0) > (existing?.at || 0);
  const candUpdated = safeNonNegativeInt(candidate?.maxUpdatedAt, 0);
  const curUpdated = safeNonNegativeInt(existing?.maxUpdatedAt, 0);
  if (candUpdated !== curUpdated) return candUpdated > curUpdated;
  return Boolean(candidate?.contentHash && !existing?.contentHash);
}

function deletionDeltaAppliesToDraft(delta, existing) {
  if (!existing) return true;
  const maxRev = safeNonNegativeInt(delta?.maxRevision, 0);
  if (maxRev > 0) {
    const existingRev = safeNonNegativeInt(existing.revision, 0);
    if (existingRev > maxRev) return false;
    if (existingRev < maxRev) return true;
    const maxUpdatedAt = safeNonNegativeInt(delta?.maxUpdatedAt, 0);
    if (maxUpdatedAt > 0 && (existing.updatedAt || 0) > maxUpdatedAt) {
      return false;
    }
    if (isNonEmptyString(delta?.contentHash, 160) && draftContentHash(existing) !== delta.contentHash.trim()) {
      return false;
    }
    return true;
  }
  return delta.at >= (existing.updatedAt || 0);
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

function composerMatchesLineageVersion(entry, lineageId, maxVersion) {
  if (!entry || !isNonEmptyString(lineageId, 160)) return false;
  if (!isNonEmptyString(entry.lineageId, 160) || entry.lineageId.trim() !== lineageId.trim()) return false;
  const maxVer = safePositiveInt(maxVersion) || 1;
  return (safePositiveInt(entry.version) || 1) <= maxVer;
}

function deletionDeltaAppliesToComposer(delta, existing) {
  if (!existing) return true;
  if (isNonEmptyString(delta?.lineageId, 160)) {
    if (!isNonEmptyString(existing.lineageId, 160) || existing.lineageId.trim() !== delta.lineageId.trim()) {
      return false;
    }
    const maxVer = safePositiveInt(delta.maxVersion);
    const existingVer = safePositiveInt(existing.version) || 1;
    if (maxVer) {
      if (existingVer > maxVer) return false;
      if (existingVer === maxVer && Number.isSafeInteger(delta.at) && delta.at < (existing.updatedAt || 0)) {
        return false;
      }
      return true;
    }
    return delta.at >= (existing.updatedAt || 0);
  }
  if (isNonEmptyString(existing.lineageId, 160)) return false;
  return delta.at >= (existing.updatedAt || 0);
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
  let activeActivationBaseline = null;
  let doc = { version: 2, catalogs: {} };
  let unreadable = false;
  let error = "";
  let editCounter = 0;
  let lineageCounter = 0;

  // Per-instance touched maps protect split-pane concurrent edits during read-merge-write.
  const touchedWorkingDrafts = new Map(); // `${catalogId}\0${workspaceId}` -> Map(draftId -> { deleted, record })
  const touchedWorkingComposers = new Map(); // `${catalogId}\0${workspaceId}` -> Map(identityKey -> { deleted, entry, lineageId?, maxVersion? })
  const touchedWorkingDetachedSettled = new Map(); // `${catalogId}\0${workspaceId}` -> Map(identityKey -> { detached, at })
  const touchedWorkingActivation = new Map(); // `${catalogId}\0${workspaceId}` -> { boot, activationGeneration }
  const touchedAuthoritativeRestores = new Map(); // `${catalogId}\0${workspaceId}` -> { boot, activationGeneration, baseRevisionId, capturedAt }
  const touchedOutgoingRecoveries = new Map(); // catalogId -> Map(recKey -> recoverySnapshot)
  const touchedOutgoingRecoveryDeltas = new Map(); // catalogId -> Map(recKey -> { workspaceId, boot, activationGeneration, draftDeltas, composerDeltas, activeDraftIdHint, updatedAt })
  const touchedOutgoingRecoveryDeletedComposers = new Map(); // catalogId -> Map(recKey -> Map(identityKey -> { deleted, at, lineageId, maxVersion }))
  const touchedSettledComposers = new Map(); // catalogId -> Map(identityKey -> { deleted, entry, lineageId?, maxVersion? })
  const touchedLegacyRecovery = new Map(); // catalogId -> Map(recId -> { deleted, entry })
  const touchedDisposedDrafts = new Map(); // catalogId -> Map(draftId -> tombstone)
  const touchedDisposedComposers = new Map(); // catalogId -> Map(dispKey -> tombstone)
  const touchedRevisions = new Map(); // catalogId -> Map(revisionId -> revisionSnapshot)
  const touchedWorkingMeta = new Set(); // `${catalogId}\0${workspaceId}`
  const touchedCatalogImported = new Set(); // catalogId
  const knownRetiredBoots = new Set();
  const highestActivationByCatalog = new Map(); // `${boot}\0${catalogId}` -> max activationGeneration

  function normalizePromotedFromToken(rawToken) {
    if (typeof rawToken !== "string") return "";
    const trimmed = rawToken.trim();
    if (!trimmed || trimmed.length > 256 || trimmed.includes("\u0000")) return "";
    return trimmed;
  }

  function normalizeVerifiedSavedTarget(rawTarget) {
    if (!rawTarget || typeof rawTarget !== "object" || Array.isArray(rawTarget)) return null;
    const identity = resolveTabConversationIdentity({ organizationTarget: rawTarget });
    return identity?.kind === "saved" ? identity : null;
  }

  function normalizeVerifiedOutgoingPromotions(outgoingPromotions, previousTabs = []) {
    if (!Array.isArray(outgoingPromotions) || outgoingPromotions.length === 0) return [];
    const prevTabById = new Map();
    for (const tab of Array.isArray(previousTabs) ? previousTabs : []) {
      if (tab?.id) prevTabById.set(tab.id, tab);
    }
    const byToken = new Map();
    const ambiguousTokens = new Set();
    for (const item of outgoingPromotions) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const previousToken = normalizePromotedFromToken(item.previousToken);
      const savedIdentity = normalizeVerifiedSavedTarget(item.target);
      if (!previousToken || !savedIdentity) continue;
      if (typeof item.tabId === "string" && item.tabId && prevTabById.has(item.tabId)) {
        const prevIdentity = resolveTabConversationIdentity(prevTabById.get(item.tabId));
        if (prevIdentity?.kind === "transient" && prevIdentity.token !== previousToken) continue;
        if (prevIdentity?.kind === "saved" && prevIdentity.key !== savedIdentity.key) continue;
      }
      const existing = byToken.get(previousToken);
      if (existing && existing.savedIdentity.key !== savedIdentity.key) {
        ambiguousTokens.add(previousToken);
        continue;
      }
      if (!existing) {
        byToken.set(previousToken, {
          previousToken,
          transientKey: transientConversationIdentityKey(previousToken),
          savedIdentity,
        });
      }
    }
    for (const token of ambiguousTokens) byToken.delete(token);
    return [...byToken.values()];
  }

  function normalizeRestoredTabPromotions(tabList = []) {
    if (!Array.isArray(tabList) || tabList.length === 0) return [];
    const byToken = new Map();
    const ambiguousTokens = new Set();
    for (const tab of tabList) {
      if (!tab || typeof tab !== "object") continue;
      const savedIdentity = resolveTabConversationIdentity(tab);
      if (!savedIdentity || savedIdentity.kind !== "saved") continue;
      const previousToken = normalizePromotedFromToken(tab.organizationPromotedFromToken);
      if (!previousToken) continue;
      const existing = byToken.get(previousToken);
      if (existing && existing.savedIdentity.key !== savedIdentity.key) {
        ambiguousTokens.add(previousToken);
        continue;
      }
      if (!existing) {
        byToken.set(previousToken, {
          previousToken,
          transientKey: transientConversationIdentityKey(previousToken),
          savedIdentity,
        });
      }
    }
    for (const token of ambiguousTokens) byToken.delete(token);
    return [...byToken.values()];
  }

  function matchesActiveContextActivation(catalogId, workspaceId, boot, activationGeneration) {
    if (!activeContext) return false;
    if (activeContext.catalogId !== catalogId || activeContext.workspaceId !== workspaceId) return false;
    return isSameActivation(activeContext.boot, activeContext.activationGeneration, boot, activationGeneration);
  }

  function transferDisplayedComposerKnowledge(
    catalogId,
    workspaceId,
    transientKey,
    savedKey,
    {
      promotedText = null,
      promotedLineageId = null,
      promotedVersion = null,
      suppressedTexts = [],
      suppressedLineageId = null,
      suppressedVersion = null,
      existingSavedEntry = null,
    } = {},
  ) {
    if (!catalogId || !workspaceId || !transientKey || !savedKey) return;
    const sk = scopeKey(catalogId, workspaceId);
    const knownComposers = mapEntry(lastKnownComposerTextByScope, sk);
    const displayedVersions = mapEntry(displayedComposerVersionByScope, sk);
    const pendingCleared = mapEntry(pendingClearedComposerByScope, sk);
    const prevKnownText = knownComposers.has(transientKey) ? knownComposers.get(transientKey) : null;
    const prevDisplayed = displayedVersions.get(transientKey) || null;
    const prevPendingCleared = pendingCleared.get(transientKey) || null;
    const prevObservedSet = observedExternalComposerTextsByScope.get(sk)?.get(transientKey) || null;
    const prevObservedTexts = prevObservedSet ? [...prevObservedSet] : [];

    knownComposers.delete(transientKey);
    displayedVersions.delete(transientKey);
    pendingCleared.delete(transientKey);
    clearObservedExternalText(observedExternalComposerTextsByScope, sk, transientKey);

    const hasPromotedText = typeof promotedText === "string" && promotedText.trim().length > 0;
    if (hasPromotedText && prevKnownText === promotedText) {
      knownComposers.set(savedKey, promotedText);
      const nextLineage = promotedLineageId || prevDisplayed?.lineageId || null;
      const nextVersion = safePositiveInt(promotedVersion) || safePositiveInt(prevDisplayed?.version) || 1;
      if (nextLineage) {
        displayedVersions.set(savedKey, { lineageId: nextLineage, version: nextVersion, text: promotedText });
      }
      pendingCleared.delete(savedKey);
      observedExternalComposerTextsByScope.get(sk)?.get(savedKey)?.delete(promotedText);
      for (const text of prevObservedTexts) {
        if (text !== promotedText) {
          recordObservedExternalText(observedExternalComposerTextsByScope, sk, savedKey, text);
        }
      }
      return;
    }

    const hasActivePendingCleared = Boolean(
      prevPendingCleared
      && prevKnownText === ""
      && isPendingSubmissionActive(prevPendingCleared.lineageId, prevPendingCleared.version),
    );
    const matchesPendingCleared = (lin, ver) => Boolean(
      hasActivePendingCleared
      && isNonEmptyString(lin, 160)
      && lin.trim() === prevPendingCleared.lineageId
      && (safePositiveInt(ver) || 1) === prevPendingCleared.version,
    );
    const promotedMatchesPendingCleared = hasPromotedText && matchesPendingCleared(promotedLineageId, promotedVersion);
    const existingSavedMatchesPendingCleared = Boolean(
      existingSavedEntry && matchesPendingCleared(existingSavedEntry.lineageId, existingSavedEntry.version),
    );
    const suppressedMatchesPendingCleared = matchesPendingCleared(suppressedLineageId, suppressedVersion);

    if (promotedMatchesPendingCleared) {
      if (!displayedVersions.has(savedKey)) {
        knownComposers.set(savedKey, "");
        pendingCleared.set(savedKey, { ...prevPendingCleared });
      }
      observedExternalComposerTextsByScope.get(sk)?.get(savedKey)?.delete(promotedText);
      for (const text of prevObservedTexts) {
        if (text !== promotedText && knownComposers.get(savedKey) !== text) {
          recordObservedExternalText(observedExternalComposerTextsByScope, sk, savedKey, text);
        }
      }
      return;
    }

    if (hasActivePendingCleared && !displayedVersions.has(savedKey)) {
      if (!knownComposers.has(savedKey)) {
        knownComposers.set(savedKey, "");
      }
      if (!pendingCleared.has(savedKey)) {
        pendingCleared.set(savedKey, { ...prevPendingCleared });
      }
      if (existingSavedMatchesPendingCleared && typeof existingSavedEntry.text === "string") {
        observedExternalComposerTextsByScope.get(sk)?.get(savedKey)?.delete(existingSavedEntry.text);
      }
    }

    const toSuppress = [];
    if (hasPromotedText) toSuppress.push(promotedText);
    if (typeof prevKnownText === "string" && prevKnownText.trim()) toSuppress.push(prevKnownText);
    for (const text of prevObservedTexts) toSuppress.push(text);
    if (!suppressedMatchesPendingCleared) {
      for (const text of suppressedTexts) toSuppress.push(text);
    }
    for (const text of toSuppress) {
      if (
        typeof text === "string"
        && text.trim()
        && knownComposers.get(savedKey) !== text
        && !(existingSavedMatchesPendingCleared && text === existingSavedEntry.text)
      ) {
        recordObservedExternalText(observedExternalComposerTextsByScope, sk, savedKey, text);
      }
    }
  }

  function applyVerifiedPromotionsToComposerMap(
    catalog,
    composersMap,
    detachedSettledMap,
    promotions,
    ts,
    { catalogId = null, workspaceId = null, recordDeltas = false, updateDisplayedKnowledge = recordDeltas } = {},
  ) {
    if (!composersMap || !Array.isArray(promotions) || promotions.length === 0) {
      return { changed: false, deletedKeys: [], promotedKeys: [] };
    }
    let changed = false;
    const deletedKeys = [];
    const promotedKeys = [];
    const sk = catalogId && workspaceId ? scopeKey(catalogId, workspaceId) : null;
    const deltas = recordDeltas && sk ? mapEntry(touchedWorkingComposers, sk) : null;
    const detachedDeltas = recordDeltas && sk ? mapEntry(touchedWorkingDetachedSettled, sk) : null;
    const shouldUpdateKnowledge = Boolean(updateDisplayedKnowledge && sk);

    for (const promo of promotions) {
      const { transientKey, savedIdentity } = promo;
      const prevEntry = composersMap[transientKey];
      if (!prevEntry) {
        if (shouldUpdateKnowledge) {
          transferDisplayedComposerKnowledge(catalogId, workspaceId, transientKey, savedIdentity.key, {
            existingSavedEntry: composersMap[savedIdentity.key] || null,
          });
        }
        continue;
      }
      const prevLineageId = prevEntry.lineageId || null;
      const prevVersion = safePositiveInt(prevEntry.version) || 1;
      const disposed = isComposerDisposed(transientKey, prevEntry, catalog.disposedComposers)
        || isComposerDisposed(savedIdentity.key, prevEntry, catalog.disposedComposers);

      if (!disposed) {
        const existingNext = composersMap[savedIdentity.key];
        if (!existingNext || isNewerComposer(prevEntry, existingNext)) {
          const lineageId = prevLineageId || nextLineageId();
          const promoted = {
            identity: {
              kind: "saved",
              path: savedIdentity.path,
              pathKey: savedIdentity.pathKey,
              sessionId: savedIdentity.sessionId,
            },
            text: prevEntry.text,
            updatedAt: Number.isSafeInteger(prevEntry.updatedAt) && prevEntry.updatedAt > 0 ? prevEntry.updatedAt : ts,
            editSeq: nextEditSeq(),
            lineageId,
            version: prevVersion,
          };
          composersMap[savedIdentity.key] = promoted;
          if (detachedSettledMap) {
            detachedSettledMap[savedIdentity.key] = Math.max(
              detachedSettledMap[savedIdentity.key] || 0,
              promoted.updatedAt || 0,
              ts,
            );
          }
          if (deltas) deltas.set(savedIdentity.key, { deleted: false, entry: structuredClone(promoted) });
          if (detachedDeltas) detachedDeltas.set(savedIdentity.key, { detached: true, at: Math.max(promoted.updatedAt || 0, ts) });
          if (shouldUpdateKnowledge) {
            transferDisplayedComposerKnowledge(catalogId, workspaceId, transientKey, savedIdentity.key, {
              promotedText: promoted.text,
              promotedLineageId: lineageId,
              promotedVersion: prevVersion,
            });
            recentComposerLineages.set(recentLineageKey(catalogId, workspaceId, savedIdentity.key), { lineageId, version: prevVersion, target: "working" });
            recentComposerLineages.delete(recentLineageKey(catalogId, workspaceId, transientKey));
          }
          promotedKeys.push(savedIdentity.key);
        } else if (shouldUpdateKnowledge) {
          transferDisplayedComposerKnowledge(catalogId, workspaceId, transientKey, savedIdentity.key, {
            suppressedTexts: [prevEntry.text],
            suppressedLineageId: prevLineageId,
            suppressedVersion: prevVersion,
            existingSavedEntry: existingNext,
          });
        }
      } else if (shouldUpdateKnowledge) {
        transferDisplayedComposerKnowledge(catalogId, workspaceId, transientKey, savedIdentity.key, {
          suppressedTexts: [prevEntry.text],
          suppressedLineageId: prevLineageId,
          suppressedVersion: prevVersion,
        });
        recentComposerLineages.delete(recentLineageKey(catalogId, workspaceId, transientKey));
      }

      delete composersMap[transientKey];
      deletedKeys.push({ transientKey, lineageId: prevLineageId, maxVersion: prevVersion });
      if (deltas) {
        deltas.set(transientKey, { deleted: true, at: ts, lineageId: prevLineageId, maxVersion: prevVersion });
      }
      changed = true;
    }

    return { changed, deletedKeys, promotedKeys };
  }

  function recordOutgoingRecoveryDeletedComposers(catalogId, recKey, deletedKeys, ts) {
    if (!Array.isArray(deletedKeys) || deletedKeys.length === 0) return;
    const deletedMap = mapEntry(mapEntry(touchedOutgoingRecoveryDeletedComposers, catalogId), recKey);
    for (const removed of deletedKeys) {
      deletedMap.set(removed.transientKey, {
        deleted: true,
        at: ts,
        lineageId: removed.lineageId,
        maxVersion: removed.maxVersion,
      });
    }
  }

  function applyVerifiedPromotionsToOutgoingRecovery(
    catalog,
    catalogId,
    wsId,
    boot,
    activationGeneration,
    promotions,
    ts,
    { updateDisplayedKnowledge = false } = {},
  ) {
    if (!Array.isArray(promotions) || promotions.length === 0) return false;
    const shouldUpdateKnowledge = Boolean(
      updateDisplayedKnowledge && matchesActiveContextActivation(catalogId, wsId, boot, activationGeneration),
    );
    const match = findOutgoingRecoveryMatch(catalog, wsId, boot, activationGeneration);
    const hasMatch = Boolean(match?.rec && promotions.some((promo) => Boolean(match.rec.composers?.[promo.transientKey])));
    if (!match?.rec || !hasMatch) {
      // Carry matching-activation displayed knowledge even when recovery is absent or already
      // disposed/promoted so unchanged stale captures under the saved identity cannot revive it.
      if (shouldUpdateKnowledge) {
        for (const promo of promotions) {
          transferDisplayedComposerKnowledge(catalogId, wsId, promo.transientKey, promo.savedIdentity.key, {
            existingSavedEntry: match?.rec?.composers?.[promo.savedIdentity.key] || null,
          });
        }
      }
      return false;
    }
    const recKey = outgoingRecoveryKey(wsId, activationGeneration);
    if (getRecoveryActivations(match.rec).length > 1) {
      const forked = cloneRecoveryForActivationWrite(catalog, catalogId, wsId, boot, activationGeneration, ts);
      if (!forked.detachedSettled || typeof forked.detachedSettled !== "object") {
        forked.detachedSettled = normalizeDetachedSettledMap(match.rec.detachedSettled);
      }
      const outcome = applyVerifiedPromotionsToComposerMap(catalog, forked.composers, forked.detachedSettled, promotions, ts, {
        catalogId,
        workspaceId: wsId,
        recordDeltas: false,
        updateDisplayedKnowledge: shouldUpdateKnowledge,
      });
      if (!outcome.changed) return false;
      forked.capturedAt = Math.max(forked.capturedAt || 0, ts);
      upsertCoalescedRecovery(catalog, wsId, forked.boot, activationGeneration, forked);
      mapEntry(touchedOutgoingRecoveries, catalogId).set(recKey, structuredClone(forked));
      recordOutgoingRecoveryDeletedComposers(catalogId, recKey, outcome.deletedKeys, ts);
      syncActiveActivationBaselineIfMatching(catalogId, wsId, forked.boot, activationGeneration, forked);
      return true;
    }
    const rec = match.rec;
    if (!rec.detachedSettled || typeof rec.detachedSettled !== "object") rec.detachedSettled = {};
    const outcome = applyVerifiedPromotionsToComposerMap(catalog, rec.composers, rec.detachedSettled, promotions, ts, {
      catalogId,
      workspaceId: wsId,
      recordDeltas: false,
      updateDisplayedKnowledge: shouldUpdateKnowledge,
    });
    if (!outcome.changed) return false;
    const recBoot = match.activation?.boot || rec.boot || boot || null;
    rec.boot = recBoot;
    rec.capturedAt = Math.max(rec.capturedAt || 0, ts);
    upsertCoalescedRecovery(catalog, wsId, recBoot, activationGeneration, rec);
    mapEntry(touchedOutgoingRecoveries, catalogId).set(recKey, structuredClone(rec));
    recordOutgoingRecoveryDeletedComposers(catalogId, recKey, outcome.deletedKeys, ts);
    syncActiveActivationBaselineIfMatching(catalogId, wsId, recBoot, activationGeneration, rec);
    return true;
  }

  // Per-instance displayed knowledge maps remain distinct from external storage merges
  // so unchanged UI state never resurrects sent drafts or deletes unseen concurrent edits.
  const lastKnownComposerTextByScope = new Map(); // `${catalogId}\0${workspaceId}` -> Map(identityKey -> text)
  const lastKnownSettledComposerTextByCatalog = new Map(); // catalogId -> Map(identityKey -> text)
  const displayedComposerVersionByScope = new Map(); // `${catalogId}\0${workspaceId}` -> Map(identityKey -> { lineageId, version, text })
  const displayedSettledComposerVersionByCatalog = new Map(); // catalogId -> Map(identityKey -> { lineageId, version, text })
  const pendingClearedComposerByScope = new Map(); // `${catalogId}\0${workspaceId}` -> Map(identityKey -> { lineageId, version })
  const pendingComposerSubmissions = new Map(); // `${lineageId}\0${version}` -> active count
  const knownLocalDraftsByScope = new Map(); // `${catalogId}\0${workspaceId}` -> Map(draftId -> { revision, updatedAt, contentKey })
  const observedExternalComposerTextsByScope = new Map(); // `${catalogId}\0${workspaceId}` -> Map(identityKey -> Set<text>)
  const observedExternalSettledTextsByCatalog = new Map(); // catalogId -> Map(identityKey -> Set<text>)
  const observedExternalDraftsByScope = new Map(); // `${catalogId}\0${workspaceId}` -> Map(draftId -> Set<contentKey>)
  const recentComposerLineages = new Map(); // `${catalogId}\0${workspaceId}\0${identityKey}` -> { lineageId, version, target? }

  function pendingSubmissionKey(lineageId, version) {
    return `${lineageId}\u0000${version}`;
  }

  function isPendingSubmissionActive(lineageId, version) {
    if (!isNonEmptyString(lineageId, 160)) return false;
    const ver = safePositiveInt(version);
    if (!ver) return false;
    return (pendingComposerSubmissions.get(pendingSubmissionKey(lineageId.trim(), ver)) || 0) > 0;
  }

  function isComposerVersionPendingSubmission(entry) {
    if (!entry || !isNonEmptyString(entry.lineageId, 160)) return false;
    const ver = safePositiveInt(entry.version) || 1;
    return isPendingSubmissionActive(entry.lineageId, ver);
  }

  function trackPendingSubmission(lineageId, version) {
    if (!isNonEmptyString(lineageId, 160) || !safePositiveInt(version)) return;
    const key = pendingSubmissionKey(lineageId.trim(), safePositiveInt(version));
    pendingComposerSubmissions.set(key, (pendingComposerSubmissions.get(key) || 0) + 1);
  }

  function releasePendingSubmission(lineageId, version) {
    if (!isNonEmptyString(lineageId, 160) || !safePositiveInt(version)) return;
    const key = pendingSubmissionKey(lineageId.trim(), safePositiveInt(version));
    const next = (pendingComposerSubmissions.get(key) || 0) - 1;
    if (next > 0) pendingComposerSubmissions.set(key, next);
    else pendingComposerSubmissions.delete(key);
  }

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
    const wc = catalog.workingCopies[workspaceId];
    if (!wc.detachedSettled || typeof wc.detachedSettled !== "object" || Array.isArray(wc.detachedSettled)) {
      wc.detachedSettled = {};
    }
    return wc;
  }

  function recordObservedExternalText(outerMap, scopeOrCatalogKey, identityKey, text) {
    if (typeof text !== "string" || !text.trim()) return;
    const byKey = mapEntry(outerMap, scopeOrCatalogKey);
    let set = byKey.get(identityKey);
    if (!set) {
      set = new Set();
      byKey.set(identityKey, set);
    }
    set.add(text);
  }

  function clearObservedExternalText(outerMap, scopeOrCatalogKey, identityKey) {
    outerMap.get(scopeOrCatalogKey)?.delete(identityKey);
  }

  function hasObservedExternalText(outerMap, scopeOrCatalogKey, identityKey, text) {
    return Boolean(outerMap.get(scopeOrCatalogKey)?.get(identityKey)?.has(text));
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

  function workingCopyMatchesActivation(wc, boot, activationGeneration) {
    const targetAct = safePositiveInt(activationGeneration);
    const wcAct = safePositiveInt(wc?.activationGeneration);
    if (!wc || !targetAct || !wcAct || wcAct !== targetAct) return false;
    const targetBoot = isNonEmptyString(boot, 160) ? boot.trim() : null;
    const wcBoot = isNonEmptyString(wc.boot, 160) ? wc.boot.trim() : null;
    if (!targetBoot || !wcBoot) return false;
    return wcBoot === targetBoot;
  }

  function isStaleWorkingCopyEdit(editBoot, editAct, wc) {
    if (!wc || !safePositiveInt(wc.activationGeneration) || !safePositiveInt(editAct)) return false;
    if (isOlderActivation(editBoot, editAct, wc.boot, wc.activationGeneration)) return true;
    const srcBoot = isNonEmptyString(editBoot, 160) ? editBoot.trim() : null;
    const dstBoot = isNonEmptyString(wc.boot, 160) ? wc.boot.trim() : null;
    if (srcBoot && dstBoot && srcBoot !== dstBoot && !knownRetiredBoots.has(dstBoot)) {
      return true;
    }
    return false;
  }

  function cloneActivationBaseline(catalogId, workspaceId, boot, activationGeneration, source) {
    const actGen = safePositiveInt(activationGeneration);
    const normBoot = isNonEmptyString(boot, 160) ? boot.trim() : null;
    if (!catalogId || !workspaceId || !actGen || !normBoot || !source) return null;
    return {
      catalogId,
      workspaceId,
      boot: normBoot,
      activationGeneration: actGen,
      capturedAt: safeNonNegativeInt(source.capturedAt ?? source.updatedAt, 0),
      activeDraftId: source.activeDraftId ?? null,
      drafts: structuredClone(source.drafts || []),
      composers: structuredClone(source.composers || {}),
      detachedSettled: normalizeDetachedSettledMap(source.detachedSettled),
    };
  }

  function getMatchingActivationBaseline(catalogId, workspaceId, boot, activationGeneration) {
    if (!activeActivationBaseline) return null;
    const actGen = safePositiveInt(activationGeneration);
    const normBoot = isNonEmptyString(boot, 160) ? boot.trim() : null;
    if (!actGen || !normBoot) return null;
    if (activeActivationBaseline.catalogId !== catalogId
      || activeActivationBaseline.workspaceId !== workspaceId
      || activeActivationBaseline.boot !== normBoot
      || activeActivationBaseline.activationGeneration !== actGen) {
      return null;
    }
    return activeActivationBaseline;
  }

  function syncActiveActivationBaselineIfMatching(catalogId, workspaceId, boot, activationGeneration, source) {
    if (!activeContext) return;
    const actGen = safePositiveInt(activationGeneration);
    const normBoot = isNonEmptyString(boot, 160) ? boot.trim() : null;
    if (!actGen || !normBoot) return;
    if (activeContext.catalogId !== catalogId
      || activeContext.workspaceId !== workspaceId
      || activeContext.boot !== normBoot
      || activeContext.activationGeneration !== actGen) {
      return;
    }
    activeActivationBaseline = cloneActivationBaseline(catalogId, workspaceId, normBoot, actGen, source);
  }

  function captureActiveActivationBaselineFromDoc(sourceDoc = doc) {
    if (!activeContext) {
      activeActivationBaseline = null;
      return;
    }
    if (activeActivationBaseline
      && (activeActivationBaseline.catalogId !== activeContext.catalogId
        || activeActivationBaseline.workspaceId !== activeContext.workspaceId
        || activeActivationBaseline.boot !== activeContext.boot
        || activeActivationBaseline.activationGeneration !== activeContext.activationGeneration)) {
      activeActivationBaseline = null;
    }
    const cat = sourceDoc?.catalogs?.[activeContext.catalogId];
    if (!cat) return;
    const wc = cat.workingCopies?.[activeContext.workspaceId] || null;
    let source = null;
    if (workingCopyMatchesActivation(wc, activeContext.boot, activeContext.activationGeneration)) {
      source = wc;
    } else {
      const match = findOutgoingRecoveryMatch(cat, activeContext.workspaceId, activeContext.boot, activeContext.activationGeneration);
      if (match) source = match.rec;
    }
    if (!source) return;
    activeActivationBaseline = cloneActivationBaseline(
      activeContext.catalogId,
      activeContext.workspaceId,
      activeContext.boot,
      activeContext.activationGeneration,
      source,
    );
  }

  function findAutomaticRevisionForActivation(catalog, workspaceId, boot, activationGeneration) {
    const actGen = safePositiveInt(activationGeneration);
    const normBoot = isNonEmptyString(boot, 160) ? boot.trim() : null;
    if (!catalog || !workspaceId || !actGen || !normBoot) return null;
    let best = null;
    for (const rev of Object.values(catalog.revisions || {})) {
      if (!rev || rev.kind !== "automatic" || rev.workspaceId !== workspaceId) continue;
      if (safePositiveInt(rev.originActivationGeneration) !== actGen) continue;
      if (!isNonEmptyString(rev.boot, 160) || rev.boot.trim() !== normBoot) continue;
      if (!best || (rev.capturedAt || 0) >= (best.capturedAt || 0)) {
        best = rev;
      }
    }
    return best;
  }

  function findOutgoingRecoveryMatch(catalog, workspaceId, boot, activationGeneration) {
    const actGen = safePositiveInt(activationGeneration);
    if (!catalog || !workspaceId || !actGen) return null;
    const normBoot = isNonEmptyString(boot, 160) ? boot.trim() : null;
    let best = null;
    for (const [recKey, rec] of Object.entries(catalog.outgoingRecoveries || {})) {
      if (!rec || rec.workspaceId !== workspaceId) continue;
      for (const act of getRecoveryActivations(rec)) {
        if (act.activationGeneration !== actGen) continue;
        if (normBoot && act.boot && act.boot !== normBoot) continue;
        if (!best || (rec.capturedAt || 0) >= (best.rec.capturedAt || 0)) {
          best = { key: recKey, rec, activation: act };
        }
      }
    }
    return best;
  }

  function matchingOutgoingRecovery(catalog, workspaceId, boot, activationGeneration) {
    return findOutgoingRecoveryMatch(catalog, workspaceId, boot, activationGeneration)?.rec || null;
  }

  function detachActivationFromRecoveryEntry(targetCat, entryKey, actGen) {
    const rec = targetCat.outgoingRecoveries[entryKey];
    if (!rec) return;
    const remaining = getRecoveryActivations(rec).filter(item => item.activationGeneration !== actGen);
    if (remaining.length === 0) {
      delete targetCat.outgoingRecoveries[entryKey];
      return;
    }
    const primary = remaining[remaining.length - 1];
    rec.activations = remaining;
    rec.boot = primary.boot || null;
    rec.activationGeneration = primary.activationGeneration;
    const nextKey = outgoingRecoveryKey(rec.workspaceId, rec.activationGeneration);
    if (nextKey !== entryKey) {
      delete targetCat.outgoingRecoveries[entryKey];
      targetCat.outgoingRecoveries[nextKey] = rec;
    }
  }

  function upsertCoalescedRecovery(targetCat, wsId, boot, actGen, snapshot) {
    const normBoot = isNonEmptyString(boot, 160) ? boot.trim() : null;
    const existingMatch = findOutgoingRecoveryMatch(targetCat, wsId, null, actGen);
    if (existingMatch) {
      const existingBoot = existingMatch.activation?.boot || existingMatch.rec.boot || null;
      if (existingBoot && normBoot && existingBoot !== normBoot
        && isOlderActivation(normBoot, actGen, existingBoot, actGen)) {
        return existingMatch.rec;
      }
      detachActivationFromRecoveryEntry(targetCat, existingMatch.key, actGen);
    }

    if (!scopeHasText(snapshot)) {
      return null;
    }

    const sig = scopeContentKey(snapshot);
    for (const [dupKey, dupRec] of Object.entries(targetCat.outgoingRecoveries || {})) {
      if (!dupRec || dupRec.workspaceId !== wsId) continue;
      if (scopeContentKey(dupRec) !== sig) continue;
      const mergedActivations = normalizeRecoveryActivations(
        [...getRecoveryActivations(dupRec), { boot: normBoot, activationGeneration: actGen }],
        dupRec.boot,
        dupRec.activationGeneration,
        { protectedActivations: collectProtectedRecoveryActivations(targetCat, wsId) },
      );
      const primary = mergedActivations[mergedActivations.length - 1];
      dupRec.activations = mergedActivations;
      dupRec.boot = primary.boot || null;
      dupRec.activationGeneration = primary.activationGeneration;
      dupRec.capturedAt = Math.max(dupRec.capturedAt || 0, snapshot.capturedAt || 0);
      const nextKey = outgoingRecoveryKey(wsId, dupRec.activationGeneration);
      if (nextKey !== dupKey) {
        delete targetCat.outgoingRecoveries[dupKey];
        targetCat.outgoingRecoveries[nextKey] = dupRec;
      }
      return dupRec;
    }

    const newRec = {
      workspaceId: wsId,
      boot: normBoot,
      activationGeneration: actGen,
      activations: [{ boot: normBoot, activationGeneration: actGen }],
      capturedAt: snapshot.capturedAt,
      activeDraftId: snapshot.activeDraftId,
      drafts: snapshot.drafts,
      composers: snapshot.composers,
    };
    targetCat.outgoingRecoveries[outgoingRecoveryKey(wsId, actGen)] = newRec;
    return newRec;
  }

  /**
   * Returns an isolated single-activation recovery copy for copy-on-write edits
   * so late edits on one activation never mutate other activations sharing the
   * same deduplicated snapshot. When a middle activation was evicted from the
   * bounded recovery list, seeds from this pane's proven originating baseline
   * (or an exact-activation automatic revision), filtering disposed items.
   */
  function cloneRecoveryForActivationWrite(catalog, catalogId, wsId, boot, actGen, fallbackTs) {
    const normBoot = isNonEmptyString(boot, 160) ? boot.trim() : null;
    const match = findOutgoingRecoveryMatch(catalog, wsId, normBoot, actGen);
    if (match) {
      return {
        workspaceId: wsId,
        boot: normBoot || match.activation?.boot || match.rec.boot || null,
        activationGeneration: actGen,
        activations: [{ boot: normBoot || match.activation?.boot || match.rec.boot || null, activationGeneration: actGen }],
        capturedAt: Math.max(match.rec.capturedAt || 0, fallbackTs),
        activeDraftId: match.rec.activeDraftId ?? null,
        drafts: structuredClone(match.rec.drafts || []),
        composers: structuredClone(match.rec.composers || {}),
      };
    }
    const seed = getMatchingActivationBaseline(catalogId, wsId, normBoot, actGen)
      || findAutomaticRevisionForActivation(catalog, wsId, normBoot, actGen);
    if (seed) {
      const seedTs = safeNonNegativeInt(seed.capturedAt ?? seed.updatedAt, 0);
      const guardTs = seedTs > 0 ? seedTs : null;
      const drafts = (seed.drafts || [])
        .filter(d => !isDraftDisposed(d, catalog.disposedDrafts, guardTs))
        .map(d => structuredClone(d));
      const validIds = new Set(drafts.map(d => d.id));
      const composers = {};
      for (const [key, entry] of Object.entries(seed.composers || {})) {
        if (!isComposerDisposed(key, entry, catalog.disposedComposers, guardTs)) {
          composers[key] = structuredClone(entry);
        }
      }
      const activeDraftId = seed.activeDraftId === "blank" || (typeof seed.activeDraftId === "string" && validIds.has(seed.activeDraftId))
        ? seed.activeDraftId
        : null;
      const effectiveBoot = normBoot || seed.boot || null;
      return {
        workspaceId: wsId,
        boot: effectiveBoot,
        activationGeneration: actGen,
        activations: [{ boot: effectiveBoot, activationGeneration: actGen }],
        capturedAt: Math.max(seedTs, fallbackTs),
        activeDraftId,
        drafts,
        composers,
      };
    }
    return {
      workspaceId: wsId,
      boot: normBoot,
      activationGeneration: actGen,
      activations: [{ boot: normBoot, activationGeneration: actGen }],
      capturedAt: fallbackTs,
      activeDraftId: null,
      drafts: [],
      composers: {},
    };
  }

  function scrubAndCoalesceCatalog(targetCat, protectedRevisions) {
    // 0. Retire disposed drafts/composers from all working copies (including untouched ones
    //    when a delayed send ack arrives after switching workspaces).
    for (const wc of Object.values(targetCat.workingCopies || {})) {
      if (!wc || typeof wc !== "object") continue;
      wc.drafts = (wc.drafts || []).filter(d => !isDraftDisposed(d, targetCat.disposedDrafts));
      const validWcIds = new Set(wc.drafts.map(d => d.id));
      if (wc.activeDraftId && wc.activeDraftId !== "blank" && !validWcIds.has(wc.activeDraftId)) {
        wc.activeDraftId = null;
      }
      for (const [key, entry] of Object.entries(wc.composers || {})) {
        if (isComposerDisposed(key, entry, targetCat.disposedComposers)) {
          delete wc.composers[key];
        }
      }
    }

    // 1. Retire disposed drafts/composers from saved revisions while preserving detachedSettled markers.
    for (const rev of Object.values(targetCat.revisions || {})) {
      if (!rev.detachedSettled || typeof rev.detachedSettled !== "object" || Array.isArray(rev.detachedSettled)) {
        rev.detachedSettled = {};
      }
      rev.drafts = (rev.drafts || []).filter(d => !isDraftDisposed(d, targetCat.disposedDrafts, rev.capturedAt));
      const validIds = new Set(rev.drafts.map(d => d.id));
      if (rev.activeDraftId && rev.activeDraftId !== "blank" && !validIds.has(rev.activeDraftId)) {
        rev.activeDraftId = null;
      }
      for (const [key, entry] of Object.entries(rev.composers || {})) {
        if (isComposerDisposed(key, entry, targetCat.disposedComposers, rev.capturedAt)) {
          rev.detachedSettled[key] = Math.max(rev.detachedSettled[key] || 0, rev.capturedAt || 0, entry?.updatedAt || 0, 1);
          delete rev.composers[key];
        }
      }
      pruneMapByTimestamp(rev.detachedSettled, WORKSPACE_DRAFT_LIMITS.composersPerScope, tsVal => tsVal);
    }

    // 2. Retire disposed drafts/composers from outgoing recoveries, drop emptied recoveries,
    //    and coalesce any recoveries for the same workspace that now have identical content in O(N).
    const groupedByContent = new Map();
    for (const [recKey, rec] of Object.entries(targetCat.outgoingRecoveries || {})) {
      rec.drafts = (rec.drafts || []).filter(d => !isDraftDisposed(d, targetCat.disposedDrafts));
      const validIds = new Set(rec.drafts.map(d => d.id));
      if (rec.activeDraftId && rec.activeDraftId !== "blank" && !validIds.has(rec.activeDraftId)) {
        rec.activeDraftId = null;
      }
      for (const [key, entry] of Object.entries(rec.composers || {})) {
        if (isComposerDisposed(key, entry, targetCat.disposedComposers)) {
          delete rec.composers[key];
        }
      }
      delete targetCat.outgoingRecoveries[recKey];
      if (!scopeHasText(rec)) continue;
      const groupKey = `${rec.workspaceId}\u0000${scopeContentKey(rec)}`;
      const existingGroup = groupedByContent.get(groupKey);
      if (existingGroup) {
        existingGroup.activations = normalizeRecoveryActivations(
          [...getRecoveryActivations(existingGroup), ...getRecoveryActivations(rec)],
          existingGroup.boot,
          existingGroup.activationGeneration,
          { protectedActivations: collectProtectedRecoveryActivations(targetCat, rec.workspaceId) },
        );
        const primary = existingGroup.activations[existingGroup.activations.length - 1];
        existingGroup.boot = primary.boot || null;
        existingGroup.activationGeneration = primary.activationGeneration;
        existingGroup.capturedAt = Math.max(existingGroup.capturedAt || 0, rec.capturedAt || 0);
      } else {
        const normalizedActs = normalizeRecoveryActivations(getRecoveryActivations(rec), rec.boot, rec.activationGeneration, {
          protectedActivations: collectProtectedRecoveryActivations(targetCat, rec.workspaceId),
        });
        const primary = normalizedActs[normalizedActs.length - 1];
        rec.activations = normalizedActs;
        rec.boot = primary.boot || null;
        rec.activationGeneration = primary.activationGeneration;
        groupedByContent.set(groupKey, rec);
      }
    }
    for (const rec of groupedByContent.values()) {
      targetCat.outgoingRecoveries[outgoingRecoveryKey(rec.workspaceId, rec.activationGeneration)] = rec;
    }

    // 3. When over the revision cap, reclaim superseded automatic revisions whose content
    //    is already preserved identically by another remaining revision in the catalog.
    const revEntries = Object.entries(targetCat.revisions || {});
    if (revEntries.length > WORKSPACE_DRAFT_LIMITS.revisionsPerCatalog) {
      const countByKey = new Map();
      const keyByRevId = new Map();
      for (const [revId, rev] of revEntries) {
        const sig = scopeContentKey(rev);
        keyByRevId.set(revId, sig);
        countByKey.set(sig, (countByKey.get(sig) || 0) + 1);
      }
      const candidates = revEntries
        .filter(([revId, rev]) => rev.kind === "automatic" && !protectedRevisions.has(revId))
        .sort((left, right) => (left[1].capturedAt || 0) - (right[1].capturedAt || 0));
      let excess = revEntries.length - WORKSPACE_DRAFT_LIMITS.revisionsPerCatalog;
      for (const [revId] of candidates) {
        if (excess <= 0) break;
        const sig = keyByRevId.get(revId);
        if ((countByKey.get(sig) || 0) > 1) {
          delete targetCat.revisions[revId];
          countByKey.set(sig, countByKey.get(sig) - 1);
          excess -= 1;
        }
      }
    }
  }

  function readScopeForActiveContext(ctx) {
    if (!ctx || !activeContext) return null;
    if (workingCopyMatchesActivation(ctx.wc, activeContext.boot, activeContext.activationGeneration)) {
      return ctx.wc;
    }
    const rec = matchingOutgoingRecovery(ctx.catalog, ctx.workspaceId, activeContext.boot, activeContext.activationGeneration);
    if (rec) return rec;
    return getMatchingActivationBaseline(ctx.catalogId, ctx.workspaceId, activeContext.boot, activeContext.activationGeneration);
  }

  function mergeScopeSnapshotIntoRecovery(targetCat, catalogId, wsId, boot, activationGeneration, source, { recordTouched = false, deletedComposers = null } = {}) {
    const actGen = safePositiveInt(activationGeneration);
    if (!wsId || !actGen || !source) return null;
    const recKey = outgoingRecoveryKey(wsId, actGen);
    const existingMatch = findOutgoingRecoveryMatch(targetCat, wsId, null, actGen);
    let existing = existingMatch?.rec || null;
    const existingBoot = existingMatch?.activation?.boot || existing?.boot || null;
    if (existingBoot && boot && existingBoot !== boot) {
      if (isOlderActivation(boot, actGen, existingBoot, actGen)) {
        return existing;
      }
      existing = null;
    }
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
    if (deletedComposers) {
      for (const [key, delta] of deletedComposers) {
        if (deletionDeltaAppliesToComposer(delta, composers[key])) {
          delete composers[key];
        }
      }
    }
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

    const effectiveBoot = boot || existingBoot || null;
    const mergedSnapshot = {
      workspaceId: wsId,
      boot: effectiveBoot,
      activationGeneration: actGen,
      capturedAt: ts,
      activeDraftId,
      drafts: nextDrafts,
      composers,
    };
    const storedRec = upsertCoalescedRecovery(targetCat, wsId, effectiveBoot, actGen, mergedSnapshot);
    if (recordTouched) {
      mapEntry(touchedOutgoingRecoveries, catalogId).set(recKey, structuredClone(mergedSnapshot));
    }
    return storedRec;
  }

  function applyDeltasIntoRecovery(targetCat, catalogId, wsId, boot, activationGeneration, draftDeltas, composerDeltas, fallbackTs, fallbackMemWc = null) {
    const actGen = safePositiveInt(activationGeneration);
    if (!wsId || !actGen) return;
    if (!draftDeltas?.size && !composerDeltas?.size) return;
    const existingMatch = findOutgoingRecoveryMatch(targetCat, wsId, null, actGen);
    let existing = existingMatch?.rec || null;
    const existingBoot = existingMatch?.activation?.boot || existing?.boot || null;
    if (existingBoot && boot && existingBoot !== boot && isOlderActivation(boot, actGen, existingBoot, actGen)) {
      return;
    }
    if (existingBoot && boot && existingBoot !== boot) {
      existing = null;
    }
    let seed = existing;
    let seedGuardTs = null;
    if (!seed) {
      seed = (workingCopyMatchesActivation(fallbackMemWc, boot, actGen) ? fallbackMemWc : null)
        || getMatchingActivationBaseline(catalogId, wsId, boot, actGen)
        || findAutomaticRevisionForActivation(targetCat, wsId, boot, actGen);
      const seedTs = safeNonNegativeInt(seed?.capturedAt ?? seed?.updatedAt, 0);
      seedGuardTs = seedTs > 0 ? seedTs : null;
    }
    const draftsById = new Map(
      (seed?.drafts || [])
        .filter(d => !isDraftDisposed(d, targetCat.disposedDrafts, seedGuardTs))
        .map(d => [d.id, structuredClone(d)]),
    );
    if (draftDeltas) {
      for (const [draftId, delta] of draftDeltas) {
        if (delta.deleted) {
          const prev = draftsById.get(draftId);
          if (deletionDeltaAppliesToDraft(delta, prev)) {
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
    const nextDrafts = [...draftsById.values()];

    const composers = {};
    for (const [key, entry] of Object.entries(seed?.composers || {})) {
      if (!isComposerDisposed(key, entry, targetCat.disposedComposers, seedGuardTs)) {
        composers[key] = structuredClone(entry);
      }
    }
    if (composerDeltas) {
      for (const [identityKey, delta] of composerDeltas) {
        if (delta.deleted) {
          const prev = composers[identityKey];
          if (deletionDeltaAppliesToComposer(delta, prev)) {
            delete composers[identityKey];
          }
        } else if (delta.entry && isNewerComposer(delta.entry, composers[identityKey])) {
          composers[identityKey] = structuredClone(delta.entry);
        }
      }
    }
    for (const [identityKey, entry] of Object.entries(composers)) {
      if (isComposerDisposed(identityKey, entry, targetCat.disposedComposers)) {
        delete composers[identityKey];
      }
    }
    const validIds = new Set(nextDrafts.map(d => d.id));
    const candidateActive = seed?.activeDraftId ?? null;
    const activeDraftId = candidateActive === "blank" || (typeof candidateActive === "string" && validIds.has(candidateActive))
      ? candidateActive
      : null;
    const effectiveBoot = boot || existingBoot || seed?.boot || null;
    if (nextDrafts.length > 0 || Object.keys(composers).length > 0 || existingMatch) {
      upsertCoalescedRecovery(targetCat, wsId, effectiveBoot, actGen, {
        capturedAt: Math.max(existing?.capturedAt || 0, safeNonNegativeInt(seed?.capturedAt ?? seed?.updatedAt, 0), fallbackTs),
        activeDraftId,
        drafts: nextDrafts,
        composers,
      });
    }
  }

  function ensureTouchedOutgoingRecoveryDelta(catalogId, workspaceId, boot, activationGeneration) {
    const recKey = outgoingRecoveryKey(workspaceId, activationGeneration);
    const byKey = mapEntry(touchedOutgoingRecoveryDeltas, catalogId);
    let entry = byKey.get(recKey);
    if (!entry) {
      entry = {
        workspaceId,
        boot: isNonEmptyString(boot, 160) ? boot.trim() : null,
        activationGeneration,
        draftDeltas: new Map(),
        composerDeltas: new Map(),
        activeDraftIdHint: null,
        updatedAt: 0,
      };
      byKey.set(recKey, entry);
    } else if (!entry.boot && isNonEmptyString(boot, 160)) {
      entry.boot = boot.trim();
    }
    return entry;
  }

  /**
   * Synchronizes exact-provenance automatic revisions (matching catalog, workspace,
   * boot, and originating activation generation) with accepted version-aware deltas
   * including explicit clears, without mutating named revisions, newer peer edits,
   * disposed versions, or other activations.
   */
  function applyDeltasToAutomaticRevisions(
    targetCat,
    wsId,
    boot,
    activationGeneration,
    draftDeltas,
    composerDeltas,
    detachedDeltas,
    fallbackTs,
    { activeDraftIdHint = null } = {},
  ) {
    const actGen = safePositiveInt(activationGeneration);
    const normBoot = isNonEmptyString(boot, 160) ? boot.trim() : null;
    if (!targetCat || !wsId || !actGen || !normBoot) return false;
    const hasDraftDeltas = Boolean(draftDeltas && draftDeltas.size > 0);
    const hasComposerDeltas = Boolean(composerDeltas && composerDeltas.size > 0);
    const hasDetachedDeltas = Boolean(detachedDeltas && detachedDeltas.size > 0);
    if (!hasDraftDeltas && !hasComposerDeltas && !hasDetachedDeltas) return false;

    let anyRevisionChanged = false;
    for (const rev of Object.values(targetCat.revisions || {})) {
      if (!rev || rev.kind !== "automatic") continue;
      if (rev.workspaceId !== wsId) continue;
      if (safePositiveInt(rev.originActivationGeneration) !== actGen) continue;
      const revBoot = isNonEmptyString(rev.boot, 160) ? rev.boot.trim() : null;
      if (!revBoot || revBoot !== normBoot) continue;

      let revChanged = false;
      if (!rev.detachedSettled || typeof rev.detachedSettled !== "object" || Array.isArray(rev.detachedSettled)) {
        rev.detachedSettled = {};
      }

      if (hasDraftDeltas) {
        let draftsChanged = false;
        const draftsById = new Map((rev.drafts || []).map(d => [d.id, d]));
        for (const [draftId, delta] of draftDeltas) {
          if (delta.deleted) {
            const existing = draftsById.get(draftId);
            if (existing && deletionDeltaAppliesToDraft(delta, existing)) {
              draftsById.delete(draftId);
              draftsChanged = true;
            }
          } else if (delta.record && !isDraftDisposed(delta.record, targetCat.disposedDrafts)) {
            const existing = draftsById.get(draftId);
            if (!existing || (draftContentKey(existing) !== draftContentKey(delta.record) && isNewerDraft(delta.record, existing))) {
              draftsById.set(draftId, structuredClone(delta.record));
              draftsChanged = true;
            }
          }
        }
        for (const [draftId, draft] of [...draftsById]) {
          if (isDraftDisposed(draft, targetCat.disposedDrafts)) {
            draftsById.delete(draftId);
            draftsChanged = true;
          }
        }
        if (draftsChanged) {
          rev.drafts = [...draftsById.values()];
          const validIds = new Set(rev.drafts.map(d => d.id));
          if (rev.activeDraftId && rev.activeDraftId !== "blank" && !validIds.has(rev.activeDraftId)) {
            rev.activeDraftId = null;
          }
          if (!rev.activeDraftId && activeDraftIdHint
            && (activeDraftIdHint === "blank" || validIds.has(activeDraftIdHint))) {
            rev.activeDraftId = activeDraftIdHint;
          }
          revChanged = true;
        }
      }

      if (hasComposerDeltas) {
        if (!rev.composers || typeof rev.composers !== "object") rev.composers = {};
        for (const [identityKey, delta] of composerDeltas) {
          if (delta.deleted) {
            const existing = rev.composers[identityKey];
            if (existing && deletionDeltaAppliesToComposer(delta, existing)) {
              delete rev.composers[identityKey];
              rev.detachedSettled[identityKey] = Math.max(rev.detachedSettled[identityKey] || 0, delta.at || fallbackTs || 0, 1);
              revChanged = true;
            }
          } else if (delta.entry && !isComposerDisposed(identityKey, delta.entry, targetCat.disposedComposers)) {
            const existing = rev.composers[identityKey];
            if (!existing || (composerContentKey(existing) !== composerContentKey(delta.entry) && isNewerComposer(delta.entry, existing))) {
              rev.composers[identityKey] = structuredClone(delta.entry);
              rev.detachedSettled[identityKey] = Math.max(rev.detachedSettled[identityKey] || 0, delta.entry.updatedAt || fallbackTs || 0, 1);
              revChanged = true;
            }
          }
        }
        for (const [identityKey, entry] of Object.entries(rev.composers)) {
          if (isComposerDisposed(identityKey, entry, targetCat.disposedComposers)) {
            rev.detachedSettled[identityKey] = Math.max(rev.detachedSettled[identityKey] || 0, rev.capturedAt || 0, entry?.updatedAt || 0, 1);
            delete rev.composers[identityKey];
            revChanged = true;
          }
        }
      }

      if (hasDetachedDeltas) {
        for (const [identityKey, delta] of detachedDeltas) {
          const existingAt = safeNonNegativeInt(rev.detachedSettled[identityKey], 0);
          if (delta.detached) {
            if (delta.at > existingAt) {
              rev.detachedSettled[identityKey] = delta.at;
              revChanged = true;
            }
          } else if (delta.at >= existingAt && existingAt > 0) {
            delete rev.detachedSettled[identityKey];
            revChanged = true;
          }
        }
      }

      if (revChanged) {
        pruneMapByTimestamp(rev.detachedSettled, WORKSPACE_DRAFT_LIMITS.composersPerScope, tsVal => tsVal);
        anyRevisionChanged = true;
      }
    }
    return anyRevisionChanged;
  }

  function readDiskDoc() {
    if (unreadable) return null;
    try {
      const store = getStorage();
      if (!store || typeof store.getItem !== "function") {
        throw new Error("Browser storage is unavailable.");
      }
      const raw = store.getItem(WORKSPACE_DRAFT_STORAGE_KEY);
      if (raw === null) return { version: 2, catalogs: {} };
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

  function hasTouchedState() {
    return touchedWorkingDrafts.size > 0
      || touchedWorkingComposers.size > 0
      || touchedWorkingDetachedSettled.size > 0
      || touchedWorkingActivation.size > 0
      || touchedAuthoritativeRestores.size > 0
      || touchedOutgoingRecoveries.size > 0
      || touchedOutgoingRecoveryDeltas.size > 0
      || touchedOutgoingRecoveryDeletedComposers.size > 0
      || touchedSettledComposers.size > 0
      || touchedLegacyRecovery.size > 0
      || touchedDisposedDrafts.size > 0
      || touchedDisposedComposers.size > 0
      || touchedRevisions.size > 0
      || touchedWorkingMeta.size > 0
      || touchedCatalogImported.size > 0;
  }

  function clearTouchedState() {
    touchedWorkingDrafts.clear();
    touchedWorkingComposers.clear();
    touchedWorkingDetachedSettled.clear();
    touchedWorkingActivation.clear();
    touchedAuthoritativeRestores.clear();
    touchedOutgoingRecoveries.clear();
    touchedOutgoingRecoveryDeltas.clear();
    touchedOutgoingRecoveryDeletedComposers.clear();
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
    const displayedVersions = mapEntry(displayedComposerVersionByScope, sk);
    knownComposers.clear();
    displayedVersions.clear();
    pendingClearedComposerByScope.delete(sk);
    observedExternalComposerTextsByScope.delete(sk);
    for (const [key, entry] of Object.entries(wc.composers || {})) {
      if (entry?.text) {
        knownComposers.set(key, entry.text);
        if (entry.lineageId) {
          const version = safePositiveInt(entry.version) || 1;
          displayedVersions.set(key, {
            lineageId: entry.lineageId,
            version,
            text: entry.text,
          });
          recentComposerLineages.set(recentLineageKey(catalogId, workspaceId, key), {
            lineageId: entry.lineageId,
            version,
            target: "working",
          });
        }
      }
    }
    const knownDrafts = mapEntry(knownLocalDraftsByScope, sk);
    knownDrafts.clear();
    observedExternalDraftsByScope.delete(sk);
    for (const draft of wc.drafts || []) {
      knownDrafts.set(draft.id, draftKnowledgeEntry(draft));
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
        if (isNewerDraftTombstone(disp, cur)) {
          targetCat.disposedDrafts[draftId] = { ...disp };
        }
      }
      const extraDispDrafts = touchedDisposedDrafts.get(catalogId);
      if (extraDispDrafts) {
        for (const [draftId, disp] of extraDispDrafts) {
          const cur = targetCat.disposedDrafts[draftId];
          if (isNewerDraftTombstone(disp, cur)) {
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

      // Merge outgoing recoveries per (workspaceId, activationGeneration), deduplicating unchanged versions.
      for (const memRec of Object.values(memCat.outgoingRecoveries || {})) {
        for (const act of getRecoveryActivations(memRec)) {
          if (!findOutgoingRecoveryMatch(targetCat, memRec.workspaceId, null, act.activationGeneration)) {
            mergeScopeSnapshotIntoRecovery(targetCat, catalogId, memRec.workspaceId, act.boot, act.activationGeneration, memRec);
          }
        }
      }
      const recDeltas = touchedOutgoingRecoveries.get(catalogId);
      const recDeletedByKey = touchedOutgoingRecoveryDeletedComposers.get(catalogId);
      if (recDeltas) {
        for (const [recKey, recSnap] of recDeltas) {
          mergeScopeSnapshotIntoRecovery(
            targetCat,
            catalogId,
            recSnap.workspaceId,
            recSnap.boot,
            recSnap.activationGeneration,
            recSnap,
            { deletedComposers: recDeletedByKey?.get(recKey) || null },
          );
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
            if (deletionDeltaAppliesToComposer(delta, diskEntry)) {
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
        const detachedDeltas = touchedWorkingDetachedSettled.get(sk);
        const metaTouched = touchedWorkingMeta.has(sk);
        const authRestore = touchedAuthoritativeRestores.get(sk) || null;
        const editAct = touchedWorkingActivation.get(sk) || {
          boot: memWc.boot || null,
          activationGeneration: memWc.activationGeneration || null,
        };

        if (!draftDeltas && !composerDeltas && !detachedDeltas && !metaTouched && !authRestore && targetCat.workingCopies[wsId]) {
          continue;
        }
        const hadDiskWc = Boolean(targetCat.workingCopies[wsId]);
        const targetWc = ensureWorkingCopy(targetCat, wsId);

        // Case 1: Stale split pane flushing edits from a STRICTLY OLDER activation or different live boot.
        // Never pollute the newer working copy; route late edits into the originating activation's recovery
        // and any exact-provenance automatic revision.
        if (!authRestore && hadDiskWc && isStaleWorkingCopyEdit(editAct.boot, editAct.activationGeneration, targetWc)) {
          applyDeltasIntoRecovery(
            targetCat,
            catalogId,
            wsId,
            editAct.boot,
            editAct.activationGeneration,
            draftDeltas,
            composerDeltas,
            memWc.updatedAt || now(),
            memWc,
          );
          applyDeltasToAutomaticRevisions(
            targetCat,
            wsId,
            editAct.boot,
            editAct.activationGeneration,
            draftDeltas,
            composerDeltas,
            detachedDeltas,
            memWc.updatedAt || now(),
            { activeDraftIdHint: memWc.activeDraftId },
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
            targetWc.detachedSettled = { ...(memWc.detachedSettled || {}) };
            targetWc.updatedAt = Math.max(targetWc.updatedAt || 0, memWc.updatedAt || 0);
            continue;
          }
          // Disk is ALREADY at this exact activation (another pane restored & possibly edited it).
          // Protect edits made in the same activation; only fall through if this pane also has
          // explicit post-restore user edits to merge.
          if (!draftDeltas && !composerDeltas && !detachedDeltas) continue;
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
              if (deletionDeltaAppliesToDraft(delta, existing)) {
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
              if (deletionDeltaAppliesToComposer(delta, existing)) {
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
        if (detachedDeltas) {
          for (const [identityKey, delta] of detachedDeltas) {
            const existingAt = safeNonNegativeInt(targetWc.detachedSettled[identityKey], 0);
            if (delta.detached) {
              if (delta.at >= existingAt) targetWc.detachedSettled[identityKey] = delta.at;
            } else if (delta.at >= existingAt) {
              delete targetWc.detachedSettled[identityKey];
            }
          }
          pruneMapByTimestamp(targetWc.detachedSettled, WORKSPACE_DRAFT_LIMITS.composersPerScope, tsVal => tsVal);
        }

        // If an outgoing recovery or automatic revision already exists for this exact boot + activation
        // (another pane switched away while this pane flushed a late or retried edit), keep both in sync.
        if (safePositiveInt(editAct.activationGeneration)) {
          const hasMatchingRecovery = Boolean(matchingOutgoingRecovery(targetCat, wsId, editAct.boot, editAct.activationGeneration));
          const hasMatchingAutoRev = Boolean(findAutomaticRevisionForActivation(targetCat, wsId, editAct.boot, editAct.activationGeneration));
          if (hasMatchingRecovery || hasMatchingAutoRev) {
            applyDeltasIntoRecovery(
              targetCat,
              catalogId,
              wsId,
              editAct.boot,
              editAct.activationGeneration,
              draftDeltas,
              composerDeltas,
              memWc.updatedAt || now(),
              memWc,
            );
          }
          applyDeltasToAutomaticRevisions(
            targetCat,
            wsId,
            editAct.boot,
            editAct.activationGeneration,
            draftDeltas,
            composerDeltas,
            detachedDeltas,
            memWc.updatedAt || now(),
            { activeDraftIdHint: memWc.activeDraftId },
          );
        }
      }

      // Apply stale-pane recovery deltas AFTER working-copy deltas so a later stale-branch
      // edit or explicit clear supersedes any earlier queued working-copy delta for the same activation.
      const recFieldDeltas = touchedOutgoingRecoveryDeltas.get(catalogId);
      if (recFieldDeltas) {
        for (const item of recFieldDeltas.values()) {
          applyDeltasIntoRecovery(
            targetCat,
            catalogId,
            item.workspaceId,
            item.boot,
            item.activationGeneration,
            item.draftDeltas,
            item.composerDeltas,
            item.updatedAt || now(),
            null,
          );
          applyDeltasToAutomaticRevisions(
            targetCat,
            item.workspaceId,
            item.boot,
            item.activationGeneration,
            item.draftDeltas,
            item.composerDeltas,
            null,
            item.updatedAt || now(),
            { activeDraftIdHint: item.activeDraftIdHint },
          );
        }
      }

      // Only prune empty (text-free) containers, duplicate superseded automatic revisions, and tombstones;
      // never silently evict unique unsent text.
      const protectedWorkspaces = new Set();
      const protectedRevisions = new Set();
      if (activeContext && activeContext.catalogId === catalogId) {
        protectedWorkspaces.add(activeContext.workspaceId);
        if (activeContext.loadedRevisionId) protectedRevisions.add(activeContext.loadedRevisionId);
        if (activeContext.sourceNamedRevisionId) protectedRevisions.add(activeContext.sourceNamedRevisionId);
      }
      for (const wc of Object.values(targetCat.workingCopies || {})) {
        if (wc.baseRevisionId) protectedRevisions.add(wc.baseRevisionId);
        if (wc.sourceNamedRevisionId) protectedRevisions.add(wc.sourceNamedRevisionId);
      }
      scrubAndCoalesceCatalog(targetCat, protectedRevisions);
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
      let baseDoc = { version: 2, catalogs: {} };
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
      const serialized = JSON.stringify(encodeDocument(merged));
      if (serialized.length > WORKSPACE_DRAFT_LIMITS.serialized) {
        throw new Error("The browser workspace draft storage limit was reached.");
      }
      store.setItem(WORKSPACE_DRAFT_STORAGE_KEY, serialized);
      captureActiveActivationBaselineFromDoc(doc);
      doc = merged;
      captureActiveActivationBaselineFromDoc(doc);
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
      captureActiveActivationBaselineFromDoc(doc);
      doc = mergeIntoDocument(diskDoc, doc);
      captureActiveActivationBaselineFromDoc(doc);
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
    deletedGuards = null,
    captureOnly = false,
  } = {}) {
    const catalog = ensureCatalog(doc, catalogId);
    const wc = ensureWorkingCopy(catalog, workspaceId);
    const ts = now();
    const sk = scopeKey(catalogId, workspaceId);
    const knownDrafts = mapEntry(knownLocalDraftsByScope, sk);
    const editBoot = activeContext && activeContext.catalogId === catalogId && activeContext.workspaceId === workspaceId
      ? activeContext.boot
      : wc.boot;
    const editAct = activeContext && activeContext.catalogId === catalogId && activeContext.workspaceId === workspaceId
      ? activeContext.activationGeneration
      : wc.activationGeneration;

    const incoming = normalizeScopeDrafts(snapshot?.records || [], ts, { allowOversizedText: true });
    const incomingIds = new Set(incoming.map(d => d.id));

    // If disk/memory already moved this workspace to a newer activation or different live boot,
    // route only real late draft edits into this pane's originating activation recovery.
    if (isStaleWorkingCopyEdit(editBoot, editAct, wc)) {
      const rec = cloneRecoveryForActivationWrite(catalog, catalogId, workspaceId, editBoot, editAct, ts);
      const recById = new Map((rec.drafts || []).map(d => [d.id, d]));
      const stagedDraftDeltas = new Map();
      let recChanged = false;
      if (!captureOnly) {
        const explicitDeletes = Array.isArray(deletedIds)
          ? deletedIds
          : [...knownDrafts.keys()].filter(id => !incomingIds.has(id));
        for (const delId of explicitDeletes) {
          const guard = deletedGuards && typeof deletedGuards === "object" ? deletedGuards[delId] || null : null;
          const existing = recById.get(delId);
          const guardBlocked = Boolean(guard && existing && !deletionDeltaAppliesToDraft({ at: ts, ...guard }, existing));
          const hadKnown = knownDrafts.delete(delId);
          clearObservedExternalText(observedExternalDraftsByScope, sk, delId);
          if (guardBlocked) continue;
          const hadExisting = recById.delete(delId);
          if (hadExisting || hadKnown) {
            const delta = { deleted: true, at: ts };
            if (guard && safeNonNegativeInt(guard.maxRevision, 0) > 0) {
              delta.maxRevision = safeNonNegativeInt(guard.maxRevision, 0);
              if (safeNonNegativeInt(guard.maxUpdatedAt, 0) > 0) delta.maxUpdatedAt = safeNonNegativeInt(guard.maxUpdatedAt, 0);
              if (isNonEmptyString(guard.contentHash, 160)) delta.contentHash = guard.contentHash.trim();
            }
            stagedDraftDeltas.set(delId, delta);
            recChanged = true;
          }
        }
      }
      for (const draft of incoming) {
        if (isDraftDisposed(draft, catalog.disposedDrafts)) continue;
        const existing = recById.get(draft.id);
        const lastKnown = knownDrafts.get(draft.id);
        const contentKey = draftContentKey(draft);
        if (existing && draftContentKey(existing) === contentKey) {
          knownDrafts.set(draft.id, draftKnowledgeEntry(draft));
          clearObservedExternalText(observedExternalDraftsByScope, sk, draft.id);
          continue;
        }
        if ((lastKnown && lastKnown.contentKey === contentKey)
          || hasObservedExternalText(observedExternalDraftsByScope, sk, draft.id, contentKey)) {
          continue;
        }
        if (existing && !isNewerDraft(draft, existing)) {
          continue;
        }
        recById.set(draft.id, draft);
        stagedDraftDeltas.set(draft.id, { deleted: false, record: structuredClone(draft) });
        knownDrafts.set(draft.id, draftKnowledgeEntry(draft));
        clearObservedExternalText(observedExternalDraftsByScope, sk, draft.id);
        recChanged = true;
      }
      if (recChanged) {
        rec.drafts = [...recById.values()];
        const recValidIds = new Set(rec.drafts.map(d => d.id));
        if (!captureOnly && snapshot && Object.prototype.hasOwnProperty.call(snapshot, "activeId")) {
          rec.activeDraftId = snapshot.activeId === "blank" || (typeof snapshot.activeId === "string" && recValidIds.has(snapshot.activeId))
            ? snapshot.activeId
            : null;
        } else if (rec.activeDraftId && rec.activeDraftId !== "blank" && !recValidIds.has(rec.activeDraftId)) {
          rec.activeDraftId = null;
        }
        rec.capturedAt = ts;
        upsertCoalescedRecovery(catalog, workspaceId, rec.boot, editAct, rec);
        const recDeltaEntry = ensureTouchedOutgoingRecoveryDelta(catalogId, workspaceId, rec.boot, editAct);
        const priorWorkingAct = touchedWorkingActivation.get(sk);
        const clearMatchingWorkingDraft = Boolean(
          priorWorkingAct && isSameActivation(priorWorkingAct.boot, priorWorkingAct.activationGeneration, rec.boot, editAct),
        );
        const workingDraftsMap = clearMatchingWorkingDraft ? touchedWorkingDrafts.get(sk) : null;
        for (const [draftId, delta] of stagedDraftDeltas) {
          recDeltaEntry.draftDeltas.set(draftId, delta);
          workingDraftsMap?.delete(draftId);
        }
        recDeltaEntry.activeDraftIdHint = rec.activeDraftId;
        recDeltaEntry.updatedAt = ts;
        applyDeltasToAutomaticRevisions(
          catalog,
          workspaceId,
          rec.boot,
          editAct,
          stagedDraftDeltas,
          null,
          null,
          ts,
          { activeDraftIdHint: rec.activeDraftId },
        );
        syncActiveActivationBaselineIfMatching(catalogId, workspaceId, rec.boot, editAct, rec);
        catalog.updatedAt = ts;
      }
      return recChanged;
    }

    const currentById = new Map((wc.drafts || []).map(d => [d.id, d]));
    let anyDeleted = false;

    // Only delete drafts that THIS pane explicitly deleted (never unseen drafts merged from storage
    // or newer revisions protected by a version-bounded deletion guard).
    if (!captureOnly) {
      const explicitDeletes = Array.isArray(deletedIds)
        ? deletedIds
        : [...knownDrafts.keys()].filter(id => !incomingIds.has(id));
      for (const delId of explicitDeletes) {
        const guard = deletedGuards && typeof deletedGuards === "object" ? deletedGuards[delId] || null : null;
        const existing = currentById.get(delId);
        const guardBlocked = Boolean(guard && existing && !deletionDeltaAppliesToDraft({ at: ts, ...guard }, existing));
        const hadKnown = knownDrafts.delete(delId);
        clearObservedExternalText(observedExternalDraftsByScope, sk, delId);
        if (guardBlocked) {
          continue;
        }
        const hadExisting = currentById.delete(delId);
        if (hadExisting || hadKnown) {
          const delta = { deleted: true, at: ts };
          if (guard && safeNonNegativeInt(guard.maxRevision, 0) > 0) {
            delta.maxRevision = safeNonNegativeInt(guard.maxRevision, 0);
            if (safeNonNegativeInt(guard.maxUpdatedAt, 0) > 0) delta.maxUpdatedAt = safeNonNegativeInt(guard.maxUpdatedAt, 0);
            if (isNonEmptyString(guard.contentHash, 160)) delta.contentHash = guard.contentHash.trim();
          }
          mapEntry(touchedWorkingDrafts, sk).set(delId, delta);
          anyDeleted = true;
        }
      }
    }

    let anyChanged = false;
    for (const draft of incoming) {
      if (isDraftDisposed(draft, catalog.disposedDrafts)) continue;
      const existing = currentById.get(draft.id);
      const lastKnown = knownDrafts.get(draft.id);
      const contentKey = draftContentKey(draft);
      if (existing && draftContentKey(existing) === contentKey) {
        knownDrafts.set(draft.id, draftKnowledgeEntry(draft));
        clearObservedExternalText(observedExternalDraftsByScope, sk, draft.id);
        continue;
      }
      // Skip records unchanged in this pane so no-op saves/selects never mark dirty,
      // overwrite equal-clock edits, or resurrect explicit deletions from another pane.
      if ((lastKnown && lastKnown.contentKey === contentKey)
        || hasObservedExternalText(observedExternalDraftsByScope, sk, draft.id, contentKey)) {
        continue;
      }
      if (existing && !isNewerDraft(draft, existing)) {
        // Preserve a newer edit from another pane if our snapshot carries an older revision.
        continue;
      }
      currentById.set(draft.id, draft);
      mapEntry(touchedWorkingDrafts, sk).set(draft.id, { deleted: false, record: structuredClone(draft) });
      knownDrafts.set(draft.id, draftKnowledgeEntry(draft));
      clearObservedExternalText(observedExternalDraftsByScope, sk, draft.id);
      anyChanged = true;
    }

    if (anyChanged || anyDeleted) {
      wc.drafts = [...currentById.values()];
    }
    const validIds = new Set((wc.drafts || []).map(d => d.id));
    let activeIdChanged = false;
    if (!captureOnly && snapshot && Object.prototype.hasOwnProperty.call(snapshot, "activeId")) {
      const nextActiveDraftId = snapshot.activeId === "blank" || (typeof snapshot.activeId === "string" && validIds.has(snapshot.activeId))
        ? snapshot.activeId
        : null;
      if (wc.activeDraftId !== nextActiveDraftId) {
        wc.activeDraftId = nextActiveDraftId;
        activeIdChanged = true;
      }
    } else if (captureOnly && !wc.activeDraftId && snapshot && Object.prototype.hasOwnProperty.call(snapshot, "activeId")) {
      if (snapshot.activeId === "blank" || (typeof snapshot.activeId === "string" && validIds.has(snapshot.activeId))) {
        wc.activeDraftId = snapshot.activeId;
        activeIdChanged = true;
      }
    } else if (wc.activeDraftId && wc.activeDraftId !== "blank" && !validIds.has(wc.activeDraftId)) {
      wc.activeDraftId = null;
      activeIdChanged = true;
    }
    if (markDirty && (anyChanged || anyDeleted)) {
      wc.dirty = true;
    }
    const mutated = anyChanged || anyDeleted || activeIdChanged;
    if (mutated) {
      if (safePositiveInt(editAct)) {
        touchedWorkingActivation.set(sk, { boot: editBoot || null, activationGeneration: editAct });
      }
      wc.updatedAt = ts;
      catalog.updatedAt = ts;
      touchedWorkingMeta.add(sk);
      syncActiveActivationBaselineIfMatching(catalogId, workspaceId, editBoot, editAct, wc);
    }
    return mutated;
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
    const sk = scopeKey(catalogId, workspaceId);
    const editBoot = activeContext && activeContext.catalogId === catalogId && activeContext.workspaceId === workspaceId
      ? activeContext.boot
      : wc.boot;
    const editAct = activeContext && activeContext.catalogId === catalogId && activeContext.workspaceId === workspaceId
      ? activeContext.activationGeneration
      : wc.activationGeneration;

    if (isExcludedSettled) {
      if (identity.kind !== "saved") return false;
      const settledDeltas = mapEntry(touchedSettledComposers, catalogId);
      const knownSettled = mapEntry(lastKnownSettledComposerTextByCatalog, catalogId);
      const displayedSettled = mapEntry(displayedSettledComposerVersionByCatalog, catalogId);
      const prevSettled = catalog.settledComposers[identity.key];
      if (hasText) {
        if (prevSettled && prevSettled.text === trimmed && !isComposerVersionPendingSubmission(prevSettled)) {
          knownSettled.set(identity.key, trimmed);
          if (prevSettled.lineageId) {
            displayedSettled.set(identity.key, {
              lineageId: prevSettled.lineageId,
              version: safePositiveInt(prevSettled.version) || 1,
              text: trimmed,
            });
          }
          return true;
        }
        if ((knownSettled.has(identity.key) && knownSettled.get(identity.key) === trimmed)
          || hasObservedExternalText(observedExternalSettledTextsByCatalog, catalogId, identity.key, trimmed)) {
          return false;
        }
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
        knownSettled.set(identity.key, trimmed);
        displayedSettled.set(identity.key, { lineageId, version, text: trimmed });
        clearObservedExternalText(observedExternalSettledTextsByCatalog, catalogId, identity.key);
        recentComposerLineages.set(recentLineageKey(catalogId, workspaceId, identity.key), { lineageId, version, target: "settled" });
        if (!isStaleWorkingCopyEdit(editBoot, editAct, wc) && wc.detachedSettled?.[identity.key]) {
          delete wc.detachedSettled[identity.key];
          mapEntry(touchedWorkingDetachedSettled, sk).set(identity.key, { detached: false, at: ts });
          if (safePositiveInt(editAct)) {
            touchedWorkingActivation.set(sk, { boot: editBoot || null, activationGeneration: editAct });
          }
        }
      } else if (prevSettled) {
        if (knownSettled.has(identity.key) && knownSettled.get(identity.key) === "") {
          return false;
        }
        const prevLineageId = prevSettled.lineageId || null;
        const prevVersion = safePositiveInt(prevSettled.version) || 1;
        if (prevLineageId) {
          recentComposerLineages.set(recentLineageKey(catalogId, workspaceId, identity.key), {
            lineageId: prevLineageId,
            version: prevVersion,
            target: "settled",
          });
        }
        delete catalog.settledComposers[identity.key];
        settledDeltas.set(identity.key, { deleted: true, at: ts, lineageId: prevLineageId, maxVersion: prevVersion });
        knownSettled.set(identity.key, "");
        displayedSettled.delete(identity.key);
        clearObservedExternalText(observedExternalSettledTextsByCatalog, catalogId, identity.key);
      } else {
        knownSettled.set(identity.key, "");
        displayedSettled.delete(identity.key);
        clearObservedExternalText(observedExternalSettledTextsByCatalog, catalogId, identity.key);
        return false;
      }
      catalog.updatedAt = ts;
      return true;
    }

    const knownComposers = mapEntry(lastKnownComposerTextByScope, sk);
    const displayedComposers = mapEntry(displayedComposerVersionByScope, sk);

    // If memory already observed a strictly newer activation or different live boot on disk for this workspace,
    // route this stale pane's real edit directly into its originating activation's outgoing recovery.
    if (isStaleWorkingCopyEdit(editBoot, editAct, wc)) {
      const rec = cloneRecoveryForActivationWrite(catalog, catalogId, workspaceId, editBoot, editAct, ts);
      const prevRec = rec.composers[identity.key];
      let stagedComposerDelta = null;
      if (hasText) {
        if (prevRec && prevRec.text === trimmed && !isComposerVersionPendingSubmission(prevRec)) {
          knownComposers.set(identity.key, trimmed);
          pendingClearedComposerByScope.get(sk)?.delete(identity.key);
          if (prevRec.lineageId) {
            displayedComposers.set(identity.key, {
              lineageId: prevRec.lineageId,
              version: safePositiveInt(prevRec.version) || 1,
              text: trimmed,
            });
          }
          return true;
        }
        if ((knownComposers.has(identity.key) && knownComposers.get(identity.key) === trimmed)
          || hasObservedExternalText(observedExternalComposerTextsByScope, sk, identity.key, trimmed)) {
          return false;
        }
        const lineageId = prevRec?.lineageId || nextLineageId();
        const version = prevRec ? (safePositiveInt(prevRec.version) || 1) + 1 : 1;
        const nextEntry = {
          identity: storedIdentity,
          text: trimmed,
          updatedAt: ts,
          editSeq: nextEditSeq(),
          lineageId,
          version,
        };
        rec.composers[identity.key] = nextEntry;
        stagedComposerDelta = { deleted: false, entry: structuredClone(nextEntry) };
        knownComposers.set(identity.key, trimmed);
        displayedComposers.set(identity.key, { lineageId, version, text: trimmed });
        pendingClearedComposerByScope.get(sk)?.delete(identity.key);
        clearObservedExternalText(observedExternalComposerTextsByScope, sk, identity.key);
      } else if (prevRec) {
        if (knownComposers.has(identity.key) && knownComposers.get(identity.key) === "") {
          return false;
        }
        const prevLineageId = prevRec.lineageId || null;
        const prevVersion = safePositiveInt(prevRec.version) || 1;
        delete rec.composers[identity.key];
        stagedComposerDelta = { deleted: true, at: ts, lineageId: prevLineageId, maxVersion: prevVersion };
        knownComposers.set(identity.key, "");
        displayedComposers.delete(identity.key);
        pendingClearedComposerByScope.get(sk)?.delete(identity.key);
        clearObservedExternalText(observedExternalComposerTextsByScope, sk, identity.key);
      } else {
        knownComposers.set(identity.key, "");
        displayedComposers.delete(identity.key);
        clearObservedExternalText(observedExternalComposerTextsByScope, sk, identity.key);
        return false;
      }
      rec.capturedAt = ts;
      upsertCoalescedRecovery(catalog, workspaceId, rec.boot, editAct, rec);
      if (stagedComposerDelta) {
        const recDeltaEntry = ensureTouchedOutgoingRecoveryDelta(catalogId, workspaceId, rec.boot, editAct);
        recDeltaEntry.composerDeltas.set(identity.key, stagedComposerDelta);
        recDeltaEntry.updatedAt = ts;
        const priorWorkingAct = touchedWorkingActivation.get(sk);
        if (priorWorkingAct && isSameActivation(priorWorkingAct.boot, priorWorkingAct.activationGeneration, rec.boot, editAct)) {
          touchedWorkingComposers.get(sk)?.delete(identity.key);
        }
        applyDeltasToAutomaticRevisions(
          catalog,
          workspaceId,
          rec.boot,
          editAct,
          null,
          new Map([[identity.key, stagedComposerDelta]]),
          null,
          ts,
        );
      }
      syncActiveActivationBaselineIfMatching(catalogId, workspaceId, rec.boot, editAct, rec);
      catalog.updatedAt = ts;
      return true;
    }

    const composerDeltas = mapEntry(touchedWorkingComposers, sk);
    const previous = wc.composers[identity.key];
    if (hasText) {
      if (previous && previous.text === trimmed && !isComposerVersionPendingSubmission(previous)) {
        knownComposers.set(identity.key, trimmed);
        pendingClearedComposerByScope.get(sk)?.delete(identity.key);
        if (previous.lineageId) {
          displayedComposers.set(identity.key, {
            lineageId: previous.lineageId,
            version: safePositiveInt(previous.version) || 1,
            text: trimmed,
          });
        }
        return true;
      }
      // Keep displayed pane knowledge distinct from merged storage state: if another pane
      // sent or edited this thread, an unchanged flush from this pane must not resurrect it.
      if ((knownComposers.has(identity.key) && knownComposers.get(identity.key) === trimmed)
        || hasObservedExternalText(observedExternalComposerTextsByScope, sk, identity.key, trimmed)) {
        return false;
      }
      if (safePositiveInt(editAct)) {
        touchedWorkingActivation.set(sk, { boot: editBoot || null, activationGeneration: editAct });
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
      wc.detachedSettled[identity.key] = ts;
      mapEntry(touchedWorkingDetachedSettled, sk).set(identity.key, { detached: true, at: ts });
      knownComposers.set(identity.key, trimmed);
      displayedComposers.set(identity.key, { lineageId, version, text: trimmed });
      pendingClearedComposerByScope.get(sk)?.delete(identity.key);
      clearObservedExternalText(observedExternalComposerTextsByScope, sk, identity.key);
      recentComposerLineages.set(recentLineageKey(catalogId, workspaceId, identity.key), { lineageId, version, target: "working" });
      if (markDirty) wc.dirty = true;
    } else if (previous) {
      if (knownComposers.has(identity.key) && knownComposers.get(identity.key) === "") {
        return false;
      }
      if (safePositiveInt(editAct)) {
        touchedWorkingActivation.set(sk, { boot: editBoot || null, activationGeneration: editAct });
      }
      const prevLineageId = previous.lineageId || null;
      const prevVersion = safePositiveInt(previous.version) || 1;
      if (prevLineageId) {
        recentComposerLineages.set(recentLineageKey(catalogId, workspaceId, identity.key), {
          lineageId: prevLineageId,
          version: prevVersion,
          target: "working",
        });
      }
      delete wc.composers[identity.key];
      composerDeltas.set(identity.key, { deleted: true, at: ts, lineageId: prevLineageId, maxVersion: prevVersion });
      wc.detachedSettled[identity.key] = ts;
      mapEntry(touchedWorkingDetachedSettled, sk).set(identity.key, { detached: true, at: ts });
      knownComposers.set(identity.key, "");
      displayedComposers.delete(identity.key);
      pendingClearedComposerByScope.get(sk)?.delete(identity.key);
      clearObservedExternalText(observedExternalComposerTextsByScope, sk, identity.key);
      if (markDirty) wc.dirty = true;
    } else {
      knownComposers.set(identity.key, "");
      displayedComposers.delete(identity.key);
      clearObservedExternalText(observedExternalComposerTextsByScope, sk, identity.key);
      return false;
    }
    wc.updatedAt = ts;
    catalog.updatedAt = ts;
    touchedWorkingMeta.add(sk);
    syncActiveActivationBaselineIfMatching(catalogId, workspaceId, editBoot, editAct, wc);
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
    const knownSettled = mapEntry(lastKnownSettledComposerTextByCatalog, catalogId);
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
      const isExcludedSettled = Boolean(excludedSettledTabIds?.has(tabId) && !pinnedTabIds?.has(tabId));
      // Skip composers unchanged in this pane (or only observed from external merges)
      // so stale captures never delete unseen edits or resurrect prompts sent by another pane.
      if (isExcludedSettled) {
        const lastKnownSettled = knownSettled.get(identity.key) ?? "";
        if (nextText === lastKnownSettled) continue;
        if (hasObservedExternalText(observedExternalSettledTextsByCatalog, catalogId, identity.key, nextText)) continue;
      } else {
        const lastKnown = knownComposers.get(identity.key) ?? "";
        if (nextText === lastKnown) continue;
        if (hasObservedExternalText(observedExternalComposerTextsByScope, sk, identity.key, nextText)) continue;
      }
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
      detachedSettled: normalizeDetachedSettledMap(source.detachedSettled),
    };
    catalog.revisions[revSnapshot.revisionId] = revSnapshot;
    mapEntry(touchedRevisions, catalogId).set(revSnapshot.revisionId, structuredClone(revSnapshot));
    catalog.updatedAt = ts;
    return revSnapshot;
  }

  function createRevisionSnapshotFromWorkingCopy(catalogId, workspaceId, revisionId, kind, { boot = null, originActivationGeneration = null } = {}) {
    if (!isNonEmptyString(revisionId, 160)) return null;
    const catalog = ensureCatalog(doc, catalogId);
    const wc = catalog.workingCopies[workspaceId] || null;
    const expectedBoot = boot || activeContext?.boot || null;
    const expectedAct = safePositiveInt(originActivationGeneration);
    if (!workingCopyMatchesActivation(wc, expectedBoot, expectedAct)) {
      return null;
    }
    return createRevisionSnapshotFromSource(catalogId, workspaceId, revisionId, kind, wc, {
      boot: expectedBoot,
      originActivationGeneration: expectedAct,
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
      const recKey = outgoingRecoveryKey(originWs, originAct);
      const match = findOutgoingRecoveryMatch(catalog, originWs, null, originAct);
      if (!match) return false;
      const rec = match.rec;
      const matchedBoot = match.activation?.boot || rec.boot || null;
      const existing = catalog.revisions[revId];
      const recWasTouched = Boolean(
        touchedOutgoingRecoveries.get(catalogId)?.has(recKey)
        || touchedOutgoingRecoveryDeltas.get(catalogId)?.has(recKey),
      );
      if (!existing) {
        createRevisionSnapshotFromSource(catalogId, originWs, revId, "automatic", rec, {
          boot: matchedBoot,
          originActivationGeneration: originAct,
        });
        return true;
      }
      const compatibleBoot = !existing.boot || !matchedBoot || existing.boot === matchedBoot;
      if (existing.originActivationGeneration === originAct && compatibleBoot
        && (recWasTouched || (rec.capturedAt || 0) > (existing.capturedAt || 0))
        && scopeContentKey(rec) !== scopeContentKey(existing)) {
        const mergedSource = existing.detachedSettled && Object.keys(existing.detachedSettled).length > 0
          ? { ...rec, detachedSettled: { ...existing.detachedSettled, ...(rec.detachedSettled || {}) } }
          : rec;
        createRevisionSnapshotFromSource(catalogId, originWs, revId, "automatic", mergedSource, {
          boot: matchedBoot,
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
      const prevRec = matchingOutgoingRecovery(catalog, previousContext.workspaceId, previousContext.boot, previousContext.activationGeneration);
      const prevWc = catalog.workingCopies[previousContext.workspaceId] || null;
      const source = prevRec
        || (workingCopyMatchesActivation(prevWc, previousContext.boot, previousContext.activationGeneration) ? prevWc : null);
      if (!source) return false;
      createRevisionSnapshotFromSource(catalogId, previousContext.workspaceId, revId, "automatic", source, {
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
        knownDrafts.set(normalized.id, draftKnowledgeEntry(normalized));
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

    if (wc.boot && wc.boot !== nextContext.boot) {
      knownRetiredBoots.add(wc.boot);
    }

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
      const provenMatch = findOutgoingRecoveryMatch(catalog, nextContext.workspaceId, null, nextContext.loadedOriginActivationGeneration);
      if (provenMatch) {
        revSnapshot = createRevisionSnapshotFromSource(catalogId, nextContext.workspaceId, nextContext.loadedRevisionId, "automatic", provenMatch.rec, {
          boot: provenMatch.activation?.boot || provenMatch.rec.boot || null,
          originActivationGeneration: nextContext.loadedOriginActivationGeneration,
        });
      }
    }

    let selectedDrafts = [];
    let selectedActiveDraftId = null;
    let selectedComposers = {};
    let selectedDetachedSettled = {};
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
      selectedDetachedSettled = { ...(revSnapshot.detachedSettled || {}) };
      for (const [key, entry] of Object.entries(revSnapshot.composers || {})) {
        selectedDetachedSettled[key] = Math.max(selectedDetachedSettled[key] || 0, revSnapshot.capturedAt || 0, entry?.updatedAt || 0, ts);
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
        const originRec = matchingOutgoingRecovery(catalog, nextContext.workspaceId, revSnapshot.boot, originAct);
        if (originRec) lateSources.push(originRec);
        if (workingCopyMatchesActivation(wc, revSnapshot.boot, originAct)) {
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
                selectedDetachedSettled[key] = Math.max(selectedDetachedSettled[key] || 0, lateEntry.updatedAt || ts);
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
      selectedDetachedSettled = {};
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
      selectedDetachedSettled = { ...(wc.detachedSettled || {}) };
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
          selectedDetachedSettled[identity.key] = Math.max(selectedDetachedSettled[identity.key] || 0, liveExisting.updatedAt || ts);
        }
      }
    }

    // Apply verified server-provided provenance (`tab.organizationPromotedFromToken`)
    // strictly inside this restored workspace/revision scope before binding composers
    // to restored tabs. Handles missed-event / snapshot-only reloads without guessing
    // by tab ID or path and without resurrecting disposed versions.
    const restoredTabPromotions = normalizeRestoredTabPromotions(tabs);
    const promotionOutcome = restoredTabPromotions.length > 0
      ? applyVerifiedPromotionsToComposerMap(catalog, selectedComposers, selectedDetachedSettled, restoredTabPromotions, ts)
      : { changed: false, deletedKeys: [], promotedKeys: [] };

    if (authoritativeRestore) {
      touchedAuthoritativeRestores.set(sk, {
        boot: nextContext.boot,
        activationGeneration: nextContext.activationGeneration,
        baseRevisionId: wc.baseRevisionId,
        capturedAt: ts,
      });
    } else if (!sameActivation || promotionOutcome.changed) {
      // Update per-item deltas only when not an authoritative restore (which replaces wholesale).
      if (!sameActivation) {
        const draftDeltas = mapEntry(touchedWorkingDrafts, sk);
        for (const draft of selectedDrafts) {
          draftDeltas.set(draft.id, { deleted: false, record: structuredClone(draft) });
        }
      }
      const composerDeltas = mapEntry(touchedWorkingComposers, sk);
      if (!sameActivation) {
        for (const [key, entry] of Object.entries(selectedComposers)) {
          composerDeltas.set(key, { deleted: false, entry: structuredClone(entry) });
        }
      } else {
        for (const key of promotionOutcome.promotedKeys) {
          if (selectedComposers[key]) {
            composerDeltas.set(key, { deleted: false, entry: structuredClone(selectedComposers[key]) });
          }
        }
      }
      for (const removed of promotionOutcome.deletedKeys) {
        composerDeltas.set(removed.transientKey, {
          deleted: true,
          at: ts,
          lineageId: removed.lineageId,
          maxVersion: removed.maxVersion,
        });
      }
      if (promotionOutcome.promotedKeys.length > 0) {
        const detachedDeltas = mapEntry(touchedWorkingDetachedSettled, sk);
        for (const key of promotionOutcome.promotedKeys) {
          detachedDeltas.set(key, { detached: true, at: selectedDetachedSettled[key] || ts });
        }
      }
    }

    wc.boot = nextContext.boot;
    wc.drafts = selectedDrafts;
    wc.activeDraftId = selectedActiveDraftId;
    wc.composers = selectedComposers;
    wc.detachedSettled = selectedDetachedSettled;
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
    const knownComposers = mapEntry(lastKnownComposerTextByScope, sk);
    const knownSettled = mapEntry(lastKnownSettledComposerTextByCatalog, catalogId);
    for (const tab of Array.isArray(tabs) ? tabs : []) {
      const identity = resolveTabConversationIdentity(tab);
      if (!identity) continue;
      const wcEntry = selectedComposers[identity.key] || null;
      const isDetached = Boolean(selectedDetachedSettled[identity.key]);
      const settledEntry = !wcEntry && !isDetached && identity.kind === "saved"
        ? catalog.settledComposers[identity.key] || null
        : null;
      const entry = wcEntry || settledEntry;
      if (entry && !isComposerDisposed(identity.key, entry, catalog.disposedComposers)) {
        composerByTabId.set(tab.id, entry.text);
        if (settledEntry) {
          knownSettled.set(identity.key, settledEntry.text);
          if (settledEntry.lineageId) {
            mapEntry(displayedSettledComposerVersionByCatalog, catalogId).set(identity.key, {
              lineageId: settledEntry.lineageId,
              version: safePositiveInt(settledEntry.version) || 1,
              text: settledEntry.text,
            });
          }
          clearObservedExternalText(observedExternalSettledTextsByCatalog, catalogId, identity.key);
        }
      } else if (!knownComposers.has(identity.key)) {
        knownComposers.set(identity.key, "");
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
      outgoingPromotions = null,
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
          const prevWc = prevCat.workingCopies[previousContext.workspaceId] || null;
          if (workingCopyMatchesActivation(prevWc, previousContext.boot, previousContext.activationGeneration)) {
            mergeScopeSnapshotIntoRecovery(
              prevCat,
              previousContext.catalogId,
              previousContext.workspaceId,
              previousContext.boot,
              previousContext.activationGeneration,
              prevWc,
              { recordTouched: true },
            );
          }
          persist();
        }
        activeContext = null;
        activeActivationBaseline = null;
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

      const comparison = compareWorkspaceOrganizationContext(previousContext, nextInput, {
        retiredBoots: knownRetiredBoots,
        highestActivationByCatalog,
        allowBootChange,
      });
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
      const nextCatKey = sidebarCatalogKey(nextContext);
      if (nextCatKey) {
        highestActivationByCatalog.set(
          nextCatKey,
          Math.max(highestActivationByCatalog.get(nextCatKey) ?? 0, nextContext.activationGeneration),
        );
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
        const prevWc = prevCat.workingCopies[previousContext.workspaceId] || null;
        const verifiedOutgoingPromotions = normalizeVerifiedOutgoingPromotions(outgoingPromotions, previousTabs);
        if (verifiedOutgoingPromotions.length > 0) {
          const promoTs = now();
          const prevWcMatches = workingCopyMatchesActivation(prevWc, previousContext.boot, previousContext.activationGeneration);
          const prevMatchesActive = matchesActiveContextActivation(
            previousContext.catalogId,
            previousContext.workspaceId,
            previousContext.boot,
            previousContext.activationGeneration,
          );
          if (prevWcMatches) {
            applyVerifiedPromotionsToComposerMap(
              prevCat,
              prevWc.composers,
              prevWc.detachedSettled,
              verifiedOutgoingPromotions,
              promoTs,
              {
                catalogId: previousContext.catalogId,
                workspaceId: previousContext.workspaceId,
                recordDeltas: true,
                updateDisplayedKnowledge: prevMatchesActive,
              },
            );
            touchedWorkingMeta.add(scopeKey(previousContext.catalogId, previousContext.workspaceId));
          }
          applyVerifiedPromotionsToOutgoingRecovery(
            prevCat,
            previousContext.catalogId,
            previousContext.workspaceId,
            previousContext.boot,
            previousContext.activationGeneration,
            verifiedOutgoingPromotions,
            promoTs,
            { updateDisplayedKnowledge: !prevWcMatches && prevMatchesActive },
          );
        }
        if (workingCopyMatchesActivation(prevWc, previousContext.boot, previousContext.activationGeneration)) {
          mergeScopeSnapshotIntoRecovery(
            prevCat,
            previousContext.catalogId,
            previousContext.workspaceId,
            previousContext.boot,
            previousContext.activationGeneration,
            prevWc,
            { recordTouched: true },
          );
        }
        if (automaticDraft && nextContext.catalogId === previousContext.catalogId) {
          reconcileAutomaticDraftHint(previousContext.catalogId, automaticDraft, {
            previousContext,
            savedAutomaticDraft: savedAutomaticDraft === true,
          });
        }
        if (savedRevisionId && nextContext.catalogId === previousContext.catalogId) {
          const snapped = createRevisionSnapshotFromWorkingCopy(
            previousContext.catalogId,
            previousContext.workspaceId,
            savedRevisionId,
            "named",
            { boot: previousContext.boot, originActivationGeneration: previousContext.activationGeneration },
          );
          if (!snapped && isNonEmptyString(savedRevisionId, 160) && !prevCat.revisions[savedRevisionId.trim()]) {
            const prevRec = matchingOutgoingRecovery(
              prevCat,
              previousContext.workspaceId,
              previousContext.boot,
              previousContext.activationGeneration,
            );
            if (prevRec) {
              createRevisionSnapshotFromSource(previousContext.catalogId, previousContext.workspaceId, savedRevisionId, "named", prevRec, {
                boot: previousContext.boot,
                originActivationGeneration: previousContext.activationGeneration,
              });
            }
          }
        }
      }

      function applyVerifiedPromotionsToScope(catalogId, workspaceId, boot, activationGeneration, promotions) {
        if (!Array.isArray(promotions) || promotions.length === 0) return false;
        const cat = ensureCatalog(doc, catalogId);
        const wc = cat.workingCopies[workspaceId] || null;
        const ts = now();
        const shouldUpdateKnowledge = matchesActiveContextActivation(catalogId, workspaceId, boot, activationGeneration);
        if (workingCopyMatchesActivation(wc, boot, activationGeneration)) {
          const outcome = applyVerifiedPromotionsToComposerMap(
            cat,
            wc.composers,
            wc.detachedSettled,
            promotions,
            ts,
            {
              catalogId,
              workspaceId,
              recordDeltas: true,
              updateDisplayedKnowledge: shouldUpdateKnowledge,
            },
          );
          if (outcome.changed) {
            touchedWorkingMeta.add(scopeKey(catalogId, workspaceId));
            syncActiveActivationBaselineIfMatching(catalogId, workspaceId, boot, activationGeneration, wc);
            return true;
          }
          return false;
        }
        return applyVerifiedPromotionsToOutgoingRecovery(
          cat,
          catalogId,
          workspaceId,
          boot,
          activationGeneration,
          promotions,
          ts,
          { updateDisplayedKnowledge: shouldUpdateKnowledge },
        );
      }

      if (transition === "same") {
        activeContext = nextContext;
        let needsPersistSame = false;
        const sameTabPromos = normalizeRestoredTabPromotions(tabs);
        if (sameTabPromos.length > 0 || automaticDraft) {
          refreshFromStorageMerge();
        }
        if (applyVerifiedPromotionsToScope(
          nextContext.catalogId,
          nextContext.workspaceId,
          nextContext.boot,
          nextContext.activationGeneration,
          sameTabPromos,
        )) {
          needsPersistSame = true;
        }
        if (automaticDraft) {
          if (reconcileAutomaticDraftHint(nextContext.catalogId, automaticDraft)) {
            needsPersistSame = true;
          }
        }
        if (needsPersistSame) persist();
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
        const revTabPromos = normalizeRestoredTabPromotions(tabs);
        if (revTabPromos.length > 0 || namedRev || automaticDraft) {
          refreshFromStorageMerge();
        }
        if (namedRev) {
          const captureTabs = previousTabs.length ? previousTabs : tabs;
          const captureTransientKeys = new Set();
          for (const tab of Array.isArray(captureTabs) ? captureTabs : []) {
            const id = resolveTabConversationIdentity(tab);
            if (id?.kind === "transient") captureTransientKeys.add(id.key);
          }
          // Promote before capture only when captureTabs no longer carry the transient key;
          // when captureTabs still hold the pre-promotion transient identity, capture first so
          // unchanged text is skipped and real edits advance the same lineage before promotion.
          const preCapturePromos = revTabPromos.filter((promo) => !captureTransientKeys.has(promo.transientKey));
          const postCapturePromos = revTabPromos.filter((promo) => captureTransientKeys.has(promo.transientKey));
          if (applyVerifiedPromotionsToScope(
            nextContext.catalogId,
            nextContext.workspaceId,
            nextContext.boot,
            nextContext.activationGeneration,
            preCapturePromos,
          )) {
            needsPersist = true;
          }
          captureScopeFromLive(nextContext.catalogId, nextContext.workspaceId, {
            tabs: captureTabs,
            composerEntries: previousComposerEntries,
            draftSnapshot: previousDraftSnapshot,
            excludedSettledTabIds,
            pinnedTabIds,
            markDirty: false,
          });
          if (applyVerifiedPromotionsToScope(
            nextContext.catalogId,
            nextContext.workspaceId,
            nextContext.boot,
            nextContext.activationGeneration,
            postCapturePromos,
          )) {
            needsPersist = true;
          }
          const catalog = ensureCatalog(doc, nextContext.catalogId);
          const wc = catalog.workingCopies[nextContext.workspaceId] || null;
          if (workingCopyMatchesActivation(wc, nextContext.boot, nextContext.activationGeneration)) {
            createRevisionSnapshotFromWorkingCopy(nextContext.catalogId, nextContext.workspaceId, namedRev, "named", {
              boot: nextContext.boot,
              originActivationGeneration: nextContext.activationGeneration,
            });
            wc.baseRevisionId = namedRev;
            wc.sourceNamedWorkspaceId = nextContext.sourceNamedWorkspaceId;
            wc.sourceNamedRevisionId = namedRev;
            wc.dirty = false;
            touchedWorkingMeta.add(scopeKey(nextContext.catalogId, nextContext.workspaceId));
            needsPersist = true;
          } else if (isNonEmptyString(namedRev, 160) && !catalog.revisions[namedRev.trim()]) {
            const matchedRec = matchingOutgoingRecovery(
              catalog,
              nextContext.workspaceId,
              nextContext.boot,
              nextContext.activationGeneration,
            );
            if (matchedRec) {
              createRevisionSnapshotFromSource(nextContext.catalogId, nextContext.workspaceId, namedRev, "named", matchedRec, {
                boot: nextContext.boot,
                originActivationGeneration: nextContext.activationGeneration,
              });
              needsPersist = true;
            }
          }
          if (touchedOutgoingRecoveries.get(nextContext.catalogId)?.size
            || touchedOutgoingRecoveryDeltas.get(nextContext.catalogId)?.size) {
            needsPersist = true;
          }
        } else if (applyVerifiedPromotionsToScope(
          nextContext.catalogId,
          nextContext.workspaceId,
          nextContext.boot,
          nextContext.activationGeneration,
          revTabPromos,
        )) {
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
      activeActivationBaseline = null;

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
      captureActiveActivationBaselineFromDoc(doc);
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
      const catalog = ensureCatalog(doc, activeContext.catalogId);
      const wc = catalog.workingCopies[activeContext.workspaceId] || null;
      const trimmedRev = revisionId.trim();
      if (workingCopyMatchesActivation(wc, activeContext.boot, activeContext.activationGeneration)) {
        createRevisionSnapshotFromWorkingCopy(activeContext.catalogId, activeContext.workspaceId, trimmedRev, "named", {
          boot: activeContext.boot,
          originActivationGeneration: activeContext.activationGeneration,
        });
        wc.baseRevisionId = trimmedRev;
        wc.sourceNamedRevisionId = trimmedRev;
        if (sourceNamedWorkspaceId) wc.sourceNamedWorkspaceId = sourceNamedWorkspaceId;
        if (markClean) wc.dirty = false;
        touchedWorkingMeta.add(scopeKey(activeContext.catalogId, activeContext.workspaceId));
      } else if (!catalog.revisions[trimmedRev]) {
        const matchedRec = matchingOutgoingRecovery(
          catalog,
          activeContext.workspaceId,
          activeContext.boot,
          activeContext.activationGeneration,
        );
        if (matchedRec) {
          createRevisionSnapshotFromSource(activeContext.catalogId, activeContext.workspaceId, trimmedRev, "named", matchedRec, {
            boot: activeContext.boot,
            originActivationGeneration: activeContext.activationGeneration,
          });
        }
      }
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
      outgoingPromotions = null,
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
      } else {
        refreshFromStorageMerge();
      }
      const catalog = ensureCatalog(doc, activeContext.catalogId);
      const wc = catalog.workingCopies[targetWorkspaceId] || null;
      const wcMatches = workingCopyMatchesActivation(wc, activeContext.boot, targetAct);
      const verifiedPromotions = normalizeVerifiedOutgoingPromotions(outgoingPromotions, tabs);
      if (verifiedPromotions.length > 0) {
        const promoTs = now();
        const shouldUpdateKnowledge = matchesActiveContextActivation(
          activeContext.catalogId,
          targetWorkspaceId,
          activeContext.boot,
          targetAct,
        );
        if (wcMatches) {
          applyVerifiedPromotionsToComposerMap(catalog, wc.composers, wc.detachedSettled, verifiedPromotions, promoTs, {
            catalogId: activeContext.catalogId,
            workspaceId: targetWorkspaceId,
            recordDeltas: true,
            updateDisplayedKnowledge: shouldUpdateKnowledge,
          });
          touchedWorkingMeta.add(scopeKey(activeContext.catalogId, targetWorkspaceId));
        }
        if (targetAct) {
          applyVerifiedPromotionsToOutgoingRecovery(
            catalog,
            activeContext.catalogId,
            targetWorkspaceId,
            activeContext.boot,
            targetAct,
            verifiedPromotions,
            promoTs,
            { updateDisplayedKnowledge: !wcMatches && shouldUpdateKnowledge },
          );
        }
      }
      if (wcMatches && targetAct) {
        mergeScopeSnapshotIntoRecovery(catalog, activeContext.catalogId, targetWorkspaceId, activeContext.boot, targetAct, wc, { recordTouched: true });
      }
      const recMatch = targetAct
        ? findOutgoingRecoveryMatch(catalog, targetWorkspaceId, activeContext.boot, targetAct)
        : null;
      const source = recMatch?.rec || (wcMatches ? wc : null);
      if (source) {
        const trimmedRev = revisionId.trim();
        const existingRev = catalog.revisions[trimmedRev];
        const recKey = targetAct ? outgoingRecoveryKey(targetWorkspaceId, targetAct) : null;
        const recWasTouched = Boolean(
          recKey
          && (touchedOutgoingRecoveries.get(activeContext.catalogId)?.has(recKey)
            || touchedOutgoingRecoveryDeltas.get(activeContext.catalogId)?.has(recKey)),
        );
        const shouldWrite = !existingRev
          || ((wcMatches || recWasTouched || (source.capturedAt || source.updatedAt || 0) > (existingRev.capturedAt || 0))
            && scopeContentKey(source) !== scopeContentKey(existingRev));
        if (shouldWrite) {
          const mergedSource = existingRev?.detachedSettled && Object.keys(existingRev.detachedSettled).length > 0
            ? { ...source, detachedSettled: { ...existingRev.detachedSettled, ...(source.detachedSettled || {}) } }
            : source;
          createRevisionSnapshotFromSource(activeContext.catalogId, targetWorkspaceId, trimmedRev, "automatic", mergedSource, {
            boot: recMatch?.activation?.boot || source.boot || activeContext.boot,
            originActivationGeneration: targetAct,
          });
        }
      }
      return persist();
    },

    saveStandaloneDrafts(snapshot, { markDirty = true, deletedIds = null, deletedGuards = null } = {}) {
      if (!activeContext) return { ok: false, error: "No active workspace context." };
      refreshFromStorageMerge();
      const mutated = writeDraftSnapshotToWorkingCopy(activeContext.catalogId, activeContext.workspaceId, snapshot, {
        markDirty,
        deletedIds,
        deletedGuards,
        captureOnly: false,
      });
      if (!mutated && !unreadable && !error && !hasTouchedState()) {
        return { ok: true, error: "" };
      }
      const ok = persist();
      return { ok, error };
    },

    /** Records that this pane's UI adopted restored composer text for a tab (e.g. inactive tab sync). */
    noteComposerDisplayedForTab(tab, text) {
      if (!activeContext || typeof text !== "string" || !text.trim()) return false;
      const identity = resolveTabConversationIdentity(tab);
      if (!identity) return false;
      const ctx = activeCatalogAndWorkingCopy();
      if (!ctx) return false;
      const sk = scopeKey(ctx.catalogId, ctx.workspaceId);
      const activeScope = readScopeForActiveContext(ctx);
      const wcEntry = activeScope?.composers?.[identity.key] || null;
      const isDetached = Boolean(activeScope?.detachedSettled?.[identity.key]);
      const settledEntry = !wcEntry && !isDetached && identity.kind === "saved"
        ? ctx.catalog.settledComposers[identity.key] || null
        : null;
      if (wcEntry && wcEntry.text === text && !isComposerDisposed(identity.key, wcEntry, ctx.catalog.disposedComposers)) {
        mapEntry(lastKnownComposerTextByScope, sk).set(identity.key, text);
        pendingClearedComposerByScope.get(sk)?.delete(identity.key);
        clearObservedExternalText(observedExternalComposerTextsByScope, sk, identity.key);
        if (wcEntry.lineageId) {
          mapEntry(displayedComposerVersionByScope, sk).set(identity.key, {
            lineageId: wcEntry.lineageId,
            version: safePositiveInt(wcEntry.version) || 1,
            text,
          });
        }
        return true;
      }
      if (settledEntry && settledEntry.text === text && !isComposerDisposed(identity.key, settledEntry, ctx.catalog.disposedComposers)) {
        mapEntry(lastKnownSettledComposerTextByCatalog, ctx.catalogId).set(identity.key, text);
        clearObservedExternalText(observedExternalSettledTextsByCatalog, ctx.catalogId, identity.key);
        if (settledEntry.lineageId) {
          mapEntry(displayedSettledComposerVersionByCatalog, ctx.catalogId).set(identity.key, {
            lineageId: settledEntry.lineageId,
            version: safePositiveInt(settledEntry.version) || 1,
            text,
          });
        }
        return true;
      }
      return false;
    },

    /**
     * Captures an immutable composer submission reference BEFORE clearing UI or awaiting
     * network delivery, strictly scoped to this pane's displayed/owned lineage & version
     * and active workspace activation. Never steals an unseen peer edit's lineage.
     */
    captureComposerSubmission(tab, { text = undefined, isExcludedSettled = false, requireMatchingText = false } = {}) {
      if (!activeContext) return null;
      const identity = resolveTabConversationIdentity(tab);
      if (!identity) return null;
      const ctx = activeCatalogAndWorkingCopy();
      if (!ctx) return null;
      const sk = scopeKey(ctx.catalogId, ctx.workspaceId);
      const activeScope = readScopeForActiveContext(ctx);
      const wcEntry = activeScope?.composers?.[identity.key] || null;
      const isDetached = Boolean(activeScope?.detachedSettled?.[identity.key]);
      const settledEntry = identity.kind === "saved" ? ctx.catalog.settledComposers[identity.key] || null : null;
      const dispWc = displayedComposerVersionByScope.get(sk)?.get(identity.key) || null;
      const dispSettled = displayedSettledComposerVersionByCatalog.get(ctx.catalogId)?.get(identity.key) || null;
      const recent = recentComposerLineages.get(recentLineageKey(ctx.catalogId, ctx.workspaceId, identity.key)) || null;
      const hasExplicitText = typeof text === "string";
      const submittedText = hasExplicitText ? text : null;
      const matchesSubmittedText = (value) => !hasExplicitText
        || String(value ?? "").trim() === String(submittedText ?? "").trim();

      let target = "none";
      let lineageId = null;
      let version = 0;

      if (isExcludedSettled) {
        if (dispSettled?.lineageId && (!requireMatchingText || matchesSubmittedText(dispSettled.text))) {
          target = "settled";
          lineageId = dispSettled.lineageId;
          version = safePositiveInt(dispSettled.version) || 1;
        } else if (!requireMatchingText && settledEntry && (!hasExplicitText || settledEntry.text === submittedText)) {
          target = "settled";
          lineageId = settledEntry.lineageId || null;
          version = safePositiveInt(settledEntry.version) || 1;
        } else if (!requireMatchingText && recent && recent.target === "settled" && recent.lineageId) {
          target = "settled";
          lineageId = recent.lineageId;
          version = safePositiveInt(recent.version) || 1;
        }
      } else if (dispWc?.lineageId && (!requireMatchingText || matchesSubmittedText(dispWc.text))) {
        target = "working";
        lineageId = dispWc.lineageId;
        version = safePositiveInt(dispWc.version) || 1;
      } else if (dispSettled?.lineageId && !isDetached && (!requireMatchingText || matchesSubmittedText(dispSettled.text))) {
        target = "settled";
        lineageId = dispSettled.lineageId;
        version = safePositiveInt(dispSettled.version) || 1;
      } else if (!requireMatchingText && wcEntry && (!hasExplicitText || wcEntry.text === submittedText)) {
        target = "working";
        lineageId = wcEntry.lineageId || null;
        version = safePositiveInt(wcEntry.version) || 1;
      } else if (!requireMatchingText && recent?.lineageId) {
        target = recent.target === "settled" ? "settled" : "working";
        lineageId = recent.lineageId;
        version = safePositiveInt(recent.version) || 1;
      } else if (!requireMatchingText && settledEntry && !isDetached && (!hasExplicitText || settledEntry.text === submittedText)) {
        target = "settled";
        lineageId = settledEntry.lineageId || null;
        version = safePositiveInt(settledEntry.version) || 1;
      }

      if (lineageId && version > 0) {
        trackPendingSubmission(lineageId, version);
      }

      const storedIdentity = identity.kind === "saved"
        ? Object.freeze({ kind: "saved", path: identity.path, pathKey: identity.pathKey, sessionId: identity.sessionId })
        : Object.freeze({ kind: "transient", token: identity.token });

      return Object.freeze({
        catalogId: activeContext.catalogId,
        workspaceId: activeContext.workspaceId,
        boot: activeContext.boot,
        activationGeneration: activeContext.activationGeneration,
        identity: storedIdentity,
        identityKey: identity.key,
        target,
        lineageId,
        version,
        capturedAt: now(),
      });
    },

    /**
     * Read-only ownership check without pending-submission or storage side effects.
     * Returns true only when this pane's currently displayed composer state for `tab`
     * still belongs to `submission` (or, for a no-lineage fallback, when no tracked
     * displayed or stored composer version exists for that tab in the active scope).
     */
    ownsDisplayedComposerSubmission(tab, submission = null, { isExcludedSettled = false } = {}) {
      if (!activeContext) return !isNonEmptyString(submission?.lineageId, 160);
      const subCatalogId = isNonEmptyString(submission?.catalogId, 256) ? submission.catalogId.trim() : null;
      const subWorkspaceId = isNonEmptyString(submission?.workspaceId, 160) ? submission.workspaceId.trim() : null;
      const subBoot = isNonEmptyString(submission?.boot, 160) ? submission.boot.trim() : null;
      const subAct = safePositiveInt(submission?.activationGeneration);
      if (subCatalogId && subCatalogId !== activeContext.catalogId) return false;
      if (subWorkspaceId && subWorkspaceId !== activeContext.workspaceId) return false;
      if (subBoot && activeContext.boot && subBoot !== activeContext.boot) return false;
      if (subAct && activeContext.activationGeneration && subAct !== activeContext.activationGeneration) return false;

      const identity = resolveTabConversationIdentity(tab);
      const subIdentityKey = isNonEmptyString(submission?.identityKey, 4600) ? submission.identityKey : null;
      const primaryKey = identity?.key || subIdentityKey || "";
      const fallbackKey = identity?.key && subIdentityKey && subIdentityKey !== identity.key ? subIdentityKey : "";
      const catalogId = activeContext.catalogId;
      const workspaceId = activeContext.workspaceId;
      const sk = scopeKey(catalogId, workspaceId);

      const lookupDisplayed = (dispMap, knownMap) => {
        if (!dispMap) return null;
        if (primaryKey && dispMap.has(primaryKey)) return dispMap.get(primaryKey);
        if (fallbackKey && (!primaryKey || !knownMap?.has(primaryKey)) && dispMap.has(fallbackKey)) {
          return dispMap.get(fallbackKey);
        }
        return null;
      };

      const dispWc = lookupDisplayed(displayedComposerVersionByScope.get(sk), lastKnownComposerTextByScope.get(sk));
      const dispSettled = lookupDisplayed(
        displayedSettledComposerVersionByCatalog.get(catalogId),
        lastKnownSettledComposerTextByCatalog.get(catalogId),
      );
      const subLineageId = isNonEmptyString(submission?.lineageId, 160) ? submission.lineageId.trim() : null;
      const subVersion = safePositiveInt(submission?.version);

      if (subLineageId && subVersion) {
        if (!primaryKey) return false;
        const target = submission?.target === "settled"
          ? "settled"
          : submission?.target === "working"
            ? "working"
            : (isExcludedSettled ? "settled" : "working");
        if (target === "settled") {
          if (!dispSettled || !composerMatchesLineageVersion(dispSettled, subLineageId, subVersion)) return false;
          if (!isExcludedSettled && dispWc && !composerMatchesLineageVersion(dispWc, subLineageId, subVersion)) return false;
          return true;
        }
        if (!dispWc || !composerMatchesLineageVersion(dispWc, subLineageId, subVersion)) return false;
        if (isExcludedSettled && dispSettled && !composerMatchesLineageVersion(dispSettled, subLineageId, subVersion)) return false;
        return true;
      }

      // No-lineage fallback: only permit clearing when this tab has no tracked displayed
      // or undisposed stored composer version that could belong to a newer or peer edit.
      if (!primaryKey) return true;
      if (dispWc?.lineageId || dispSettled?.lineageId) return false;
      const ctx = activeCatalogAndWorkingCopy();
      if (!ctx) return true;
      const activeScope = readScopeForActiveContext(ctx);
      const wcEntry = activeScope?.composers?.[primaryKey] || (fallbackKey ? activeScope?.composers?.[fallbackKey] : null) || null;
      const wcKey = activeScope?.composers?.[primaryKey] ? primaryKey : fallbackKey;
      if (wcEntry && !isComposerDisposed(wcKey, wcEntry, ctx.catalog.disposedComposers)) return false;
      const isDetached = Boolean(activeScope?.detachedSettled?.[primaryKey] || (fallbackKey && activeScope?.detachedSettled?.[fallbackKey]));
      if (!isDetached && identity?.kind === "saved") {
        const settledEntry = ctx.catalog.settledComposers?.[primaryKey]
          || (fallbackKey ? ctx.catalog.settledComposers?.[fallbackKey] : null)
          || null;
        const settledKey = ctx.catalog.settledComposers?.[primaryKey] ? primaryKey : fallbackKey;
        if (settledEntry && !isComposerDisposed(settledKey, settledEntry, ctx.catalog.disposedComposers)) return false;
      }
      return true;
    },

    /**
     * Marks this pane's UI composer as programmatically cleared for an in-flight send
     * without deleting storage (preserving both failure recovery and peer edits).
     */
    noteComposerClearedForSend(tab, submission = null) {
      if (!activeContext) return false;
      const identity = resolveTabConversationIdentity(tab);
      const idKey = identity?.key || (isNonEmptyString(submission?.identityKey, 4600) ? submission.identityKey : "");
      if (!idKey) return false;
      const catalogId = isNonEmptyString(submission?.catalogId, 256) ? submission.catalogId : activeContext.catalogId;
      const workspaceId = isNonEmptyString(submission?.workspaceId, 160) ? submission.workspaceId : activeContext.workspaceId;
      const sk = scopeKey(catalogId, workspaceId);
      if (submission?.target === "settled") {
        mapEntry(lastKnownSettledComposerTextByCatalog, catalogId).set(idKey, "");
        displayedSettledComposerVersionByCatalog.get(catalogId)?.delete(idKey);
        clearObservedExternalText(observedExternalSettledTextsByCatalog, catalogId, idKey);
      } else {
        mapEntry(lastKnownComposerTextByScope, sk).set(idKey, "");
        displayedComposerVersionByScope.get(sk)?.delete(idKey);
        clearObservedExternalText(observedExternalComposerTextsByScope, sk, idKey);
        if (isNonEmptyString(submission?.lineageId, 160) && safePositiveInt(submission?.version)) {
          mapEntry(pendingClearedComposerByScope, sk).set(idKey, {
            lineageId: submission.lineageId.trim(),
            version: safePositiveInt(submission.version),
          });
        } else {
          pendingClearedComposerByScope.get(sk)?.delete(idKey);
        }
      }
      return true;
    },

    /**
     * Releases pending submission ownership after a failed send and restores displayed
     * lineage knowledge when the prompt input was restored without clobbering peer edits.
     */
    restoreComposerAfterSendFailure(tab, submission = null, restoredText = "") {
      if (submission?.lineageId && safePositiveInt(submission?.version)) {
        releasePendingSubmission(submission.lineageId, submission.version);
      }
      if (!activeContext) return false;
      const identity = resolveTabConversationIdentity(tab);
      const idKey = identity?.key || (isNonEmptyString(submission?.identityKey, 4600) ? submission.identityKey : "");
      if (!idKey || typeof restoredText !== "string" || !restoredText.trim()) return false;
      const catalogId = isNonEmptyString(submission?.catalogId, 256) ? submission.catalogId : activeContext.catalogId;
      const workspaceId = isNonEmptyString(submission?.workspaceId, 160) ? submission.workspaceId : activeContext.workspaceId;
      const sk = scopeKey(catalogId, workspaceId);
      const catalog = doc.catalogs[catalogId] || null;
      const wc = catalog?.workingCopies?.[workspaceId] || null;

      if (submission?.lineageId && safePositiveInt(submission?.version)) {
        const version = safePositiveInt(submission.version);
        if (submission.target === "settled") {
          const currentSettled = catalog?.settledComposers?.[idKey] || null;
          mapEntry(displayedSettledComposerVersionByCatalog, catalogId).set(idKey, {
            lineageId: submission.lineageId,
            version,
            text: restoredText,
          });
          if (currentSettled && (currentSettled.text === restoredText || (currentSettled.lineageId === submission.lineageId && (currentSettled.version || 1) > version))) {
            mapEntry(lastKnownSettledComposerTextByCatalog, catalogId).set(idKey, restoredText);
          }
        } else {
          const activeScope = workingCopyMatchesActivation(wc, submission.boot, submission.activationGeneration)
            ? wc
            : (catalog ? matchingOutgoingRecovery(catalog, workspaceId, submission.boot, submission.activationGeneration) : null);
          const currentWc = activeScope?.composers?.[idKey] || null;
          mapEntry(displayedComposerVersionByScope, sk).set(idKey, {
            lineageId: submission.lineageId,
            version,
            text: restoredText,
          });
          pendingClearedComposerByScope.get(sk)?.delete(idKey);
          if (isNonEmptyString(submission.identityKey, 4600) && submission.identityKey !== idKey) {
            pendingClearedComposerByScope.get(sk)?.delete(submission.identityKey);
          }
          if (currentWc && (currentWc.text === restoredText || (currentWc.lineageId === submission.lineageId && (currentWc.version || 1) > version))) {
            mapEntry(lastKnownComposerTextByScope, sk).set(idKey, restoredText);
          }
        }
      }
      return true;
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
      const activeScope = readScopeForActiveContext(ctx);
      const wcEntry = activeScope?.composers?.[identity.key] || null;
      const isDetached = Boolean(activeScope?.detachedSettled?.[identity.key]);
      const settledEntry = !wcEntry && !isDetached && identity.kind === "saved"
        ? ctx.catalog.settledComposers[identity.key] || null
        : null;
      const entry = wcEntry || settledEntry;
      if (!entry) return "";
      if (isComposerDisposed(identity.key, entry, ctx.catalog.disposedComposers)) return "";
      if (wcEntry) {
        const sk = scopeKey(ctx.catalogId, ctx.workspaceId);
        const known = lastKnownComposerTextByScope.get(sk)?.get(identity.key);
        if (known !== wcEntry.text && !isComposerVersionPendingSubmission(wcEntry)) {
          recordObservedExternalText(observedExternalComposerTextsByScope, sk, identity.key, wcEntry.text);
        }
      } else if (settledEntry) {
        const knownSettled = lastKnownSettledComposerTextByCatalog.get(ctx.catalogId)?.get(identity.key);
        if (knownSettled !== settledEntry.text && !isComposerVersionPendingSubmission(settledEntry)) {
          recordObservedExternalText(observedExternalSettledTextsByCatalog, ctx.catalogId, identity.key, settledEntry.text);
        }
      }
      return entry.text;
    },

    /** Atomically moves local composer text when a blank terminal promotes to its first saved session. */
    promoteTabIdentity(previousTab, nextTab) {
      if (!activeContext) return false;
      const prevId = resolveTabConversationIdentity(previousTab);
      const nextId = resolveTabConversationIdentity(nextTab);
      if (!prevId || !nextId || prevId.key === nextId.key) return false;
      if (prevId.kind !== "transient" || nextId.kind !== "saved") return false;
      return this.promoteTokenToSavedIdentity(prevId.token, {
        kind: "saved",
        path: nextId.path,
        sessionId: nextId.sessionId,
      });
    },

    /**
     * Atomically moves local composer text inside the active workspace from a
     * server-verified prior transient token (`organizationPromotedFromToken` or
     * `outgoingPromotions`) to its exact verified saved identity without
     * resurrecting disposed text or crossing workspace/catalog boundaries.
     */
    promoteTokenToSavedIdentity(previousToken, rawTarget) {
      if (!activeContext) return false;
      const token = normalizePromotedFromToken(previousToken);
      const nextId = normalizeVerifiedSavedTarget(rawTarget);
      if (!token || !nextId) return false;
      refreshFromStorageMerge();
      const ctx = activeCatalogAndWorkingCopy();
      if (!ctx) return false;
      const promotions = [{ previousToken: token, transientKey: transientConversationIdentityKey(token), savedIdentity: nextId }];
      const ts = now();
      if (workingCopyMatchesActivation(ctx.wc, activeContext.boot, activeContext.activationGeneration)) {
        const outcome = applyVerifiedPromotionsToComposerMap(
          ctx.catalog,
          ctx.wc.composers,
          ctx.wc.detachedSettled,
          promotions,
          ts,
          {
            catalogId: ctx.catalogId,
            workspaceId: ctx.workspaceId,
            recordDeltas: true,
            updateDisplayedKnowledge: true,
          },
        );
        if (!outcome.changed) return false;
        const sk = scopeKey(ctx.catalogId, ctx.workspaceId);
        touchedWorkingActivation.set(sk, { boot: activeContext.boot, activationGeneration: activeContext.activationGeneration });
        touchedWorkingMeta.add(sk);
        syncActiveActivationBaselineIfMatching(ctx.catalogId, ctx.workspaceId, activeContext.boot, activeContext.activationGeneration, ctx.wc);
        return persist();
      }
      if (applyVerifiedPromotionsToOutgoingRecovery(
        ctx.catalog,
        ctx.catalogId,
        ctx.workspaceId,
        activeContext.boot,
        activeContext.activationGeneration,
        promotions,
        ts,
        { updateDisplayedKnowledge: true },
      )) {
        return persist();
      }
      return false;
    },

    /**
     * Records a send/clear tombstone scoped strictly to the sent draft lineage & version
     * so older copies never resurrect while newer peer edits, same-pane follow-ups, and
     * independent drafts in other workspaces survive.
     */
    markComposerSent(tab, { reason = "sent", submission = null } = {}) {
      const hasSubmission = Boolean(submission && typeof submission === "object");
      if (hasSubmission && submission.lineageId && safePositiveInt(submission.version)) {
        releasePendingSubmission(submission.lineageId, submission.version);
      }
      const tabIdentity = tab ? resolveTabConversationIdentity(tab) : null;
      const subCatalogId = hasSubmission && isNonEmptyString(submission.catalogId, 256) ? submission.catalogId.trim() : null;
      const subWorkspaceId = hasSubmission && isNonEmptyString(submission.workspaceId, 160) ? submission.workspaceId.trim() : null;
      const subBoot = hasSubmission && isNonEmptyString(submission.boot, 160) ? submission.boot.trim() : null;
      const subAct = hasSubmission ? safePositiveInt(submission.activationGeneration) : null;
      const subIdentityKey = hasSubmission && isNonEmptyString(submission.identityKey, 4600) ? submission.identityKey : null;

      if (!hasSubmission && !activeContext) return false;
      const catalogId = subCatalogId || activeContext?.catalogId || null;
      const workspaceId = subWorkspaceId || activeContext?.workspaceId || null;
      const targetBoot = subBoot || activeContext?.boot || null;
      const targetAct = subAct || activeContext?.activationGeneration || null;
      if (!catalogId || !workspaceId) return false;

      const candidateKeys = [];
      if (subIdentityKey) candidateKeys.push(subIdentityKey);
      if (tabIdentity?.key && !candidateKeys.includes(tabIdentity.key)) candidateKeys.push(tabIdentity.key);
      if (!candidateKeys.length) return false;

      if (hasSubmission) {
        refreshFromStorageMerge();
      }
      const catalog = ensureCatalog(doc, catalogId);
      const wc = ensureWorkingCopy(catalog, workspaceId);
      const ts = now();
      const seq = nextEditSeq();
      const sk = scopeKey(catalogId, workspaceId);
      const knownComposers = mapEntry(lastKnownComposerTextByScope, sk);
      const knownSettled = mapEntry(lastKnownSettledComposerTextByCatalog, catalogId);
      const displayedComposers = mapEntry(displayedComposerVersionByScope, sk);
      const displayedSettled = mapEntry(displayedSettledComposerVersionByCatalog, catalogId);

      const targetMatchesWc = workingCopyMatchesActivation(wc, targetBoot, targetAct);
      const targetScope = targetMatchesWc
        ? wc
        : (matchingOutgoingRecovery(catalog, workspaceId, targetBoot, targetAct)
          || getMatchingActivationBaseline(catalogId, workspaceId, targetBoot, targetAct));
      const targetIsWorkingCopy = targetScope === wc;

      let target = null;
      let lineageId = null;
      let maxVersion = 0;

      if (hasSubmission) {
        target = submission.target === "settled"
          ? "settled"
          : submission.target === "working"
            ? "working"
            : "none";
        lineageId = isNonEmptyString(submission.lineageId, 160) ? submission.lineageId.trim() : null;
        maxVersion = safePositiveInt(submission.version) || 0;
        if (!lineageId || maxVersion <= 0) {
          // Submitted text was never persisted to a tracked lineage; leave storage untouched.
          for (const idKey of candidateKeys) {
            if (target === "settled") {
              if (!displayedSettled.has(idKey)) knownSettled.set(idKey, "");
            } else if (!displayedComposers.has(idKey)) {
              knownComposers.set(idKey, "");
            }
          }
          return true;
        }
      } else {
        const primaryKey = candidateKeys[0];
        const wcEntry = targetScope?.composers?.[primaryKey] || null;
        const isDetached = Boolean(targetScope?.detachedSettled?.[primaryKey]);
        const settledEntry = tabIdentity?.kind === "saved" ? catalog.settledComposers[primaryKey] || null : null;
        const dispWc = displayedComposers.get(primaryKey) || null;
        const dispSettled = displayedSettled.get(primaryKey) || null;
        const recent = recentComposerLineages.get(recentLineageKey(catalogId, workspaceId, primaryKey)) || null;

        if (wcEntry) {
          target = "working";
          if (dispWc?.lineageId) {
            lineageId = dispWc.lineageId;
            maxVersion = safePositiveInt(dispWc.version) || 1;
          } else {
            lineageId = wcEntry.lineageId || null;
            maxVersion = safePositiveInt(wcEntry.version) || 1;
          }
        } else if (recent) {
          target = "recent";
          lineageId = recent.lineageId || null;
          maxVersion = safePositiveInt(recent.version) || 1;
        } else if (settledEntry && !isDetached) {
          target = "settled";
          if (dispSettled?.lineageId) {
            lineageId = dispSettled.lineageId;
            maxVersion = safePositiveInt(dispSettled.version) || 1;
          } else {
            lineageId = settledEntry.lineageId || null;
            maxVersion = safePositiveInt(settledEntry.version) || 1;
          }
        }
      }

      if (lineageId) {
        const prevDisp = catalog.disposedComposers[lineageId];
        const tombstone = {
          reason: reason === "cleared" ? "cleared" : "sent",
          at: ts,
          editSeq: seq,
          lineageId,
          identityKey: tabIdentity?.key || candidateKeys[0],
          maxVersion: Math.max(maxVersion || 1, safePositiveInt(prevDisp?.maxVersion) || 0),
        };
        catalog.disposedComposers[lineageId] = tombstone;
        mapEntry(touchedDisposedComposers, catalogId).set(lineageId, tombstone);
      }

      let anyDeletedWorking = false;
      let anyDeletedSettled = false;

      for (const idKey of candidateKeys) {
        const wcEntry = targetScope?.composers?.[idKey] || null;
        const settledEntry = catalog.settledComposers[idKey] || null;

        const deleteWorking = Boolean(
          wcEntry && (lineageId
            ? composerMatchesLineageVersion(wcEntry, lineageId, maxVersion)
            : (!hasSubmission && target === "working")),
        );
        const deleteSettled = Boolean(
          settledEntry && (lineageId
            ? composerMatchesLineageVersion(settledEntry, lineageId, maxVersion)
            : (!hasSubmission && target === "settled")),
        );

        if (deleteWorking) {
          anyDeletedWorking = true;
          if (targetIsWorkingCopy) {
            delete wc.composers[idKey];
            mapEntry(touchedWorkingComposers, sk).set(idKey, {
              deleted: true,
              at: ts,
              lineageId,
              maxVersion: maxVersion || 1,
            });
            touchedWorkingActivation.set(sk, { boot: targetBoot, activationGeneration: targetAct });
            wc.dirty = true;
            touchedWorkingMeta.add(sk);
            syncActiveActivationBaselineIfMatching(catalogId, workspaceId, targetBoot, targetAct, wc);
          } else if (safePositiveInt(targetAct)) {
            const recKey = outgoingRecoveryKey(workspaceId, targetAct);
            const forkedRec = cloneRecoveryForActivationWrite(
              catalog,
              catalogId,
              workspaceId,
              targetBoot,
              targetAct,
              ts,
            );
            if (forkedRec.composers[idKey] && (!lineageId || composerMatchesLineageVersion(forkedRec.composers[idKey], lineageId, maxVersion))) {
              delete forkedRec.composers[idKey];
              forkedRec.capturedAt = ts;
              upsertCoalescedRecovery(catalog, workspaceId, forkedRec.boot, targetAct, forkedRec);
              mapEntry(touchedOutgoingRecoveries, catalogId).set(recKey, structuredClone(forkedRec));
              recordOutgoingRecoveryDeletedComposers(catalogId, recKey, [{ transientKey: idKey, lineageId, maxVersion: maxVersion || 1 }], ts);
              syncActiveActivationBaselineIfMatching(catalogId, workspaceId, forkedRec.boot, targetAct, forkedRec);
            }
          }
        }

        const wcEmptiedOrAbsent = !targetScope?.composers?.[idKey];
        if (targetIsWorkingCopy && wcEmptiedOrAbsent && (target === "working" || (target === "recent" && !deleteSettled))) {
          wc.detachedSettled[idKey] = ts;
          mapEntry(touchedWorkingDetachedSettled, sk).set(idKey, { detached: true, at: ts });
          touchedWorkingActivation.set(sk, { boot: targetBoot, activationGeneration: targetAct });
          touchedWorkingMeta.add(sk);
        }

        if (deleteSettled) {
          anyDeletedSettled = true;
          delete catalog.settledComposers[idKey];
          mapEntry(touchedSettledComposers, catalogId).set(idKey, {
            deleted: true,
            at: ts,
            lineageId,
            maxVersion: maxVersion || 1,
          });
          const curDispSettled = displayedSettled.get(idKey);
          if (!curDispSettled || !lineageId || composerMatchesLineageVersion(curDispSettled, lineageId, maxVersion)) {
            displayedSettled.delete(idKey);
            knownSettled.set(idKey, "");
            clearObservedExternalText(observedExternalSettledTextsByCatalog, catalogId, idKey);
          }
        }

        if (!deleteSettled || deleteWorking || target === "working" || target === "recent") {
          const curDispWc = displayedComposers.get(idKey);
          if (!curDispWc || !lineageId || composerMatchesLineageVersion(curDispWc, lineageId, maxVersion)) {
            displayedComposers.delete(idKey);
            knownComposers.set(idKey, "");
            clearObservedExternalText(observedExternalComposerTextsByScope, sk, idKey);
          }
          const curPending = pendingClearedComposerByScope.get(sk)?.get(idKey);
          if (curPending && (!lineageId || (curPending.lineageId === lineageId && curPending.version <= (maxVersion || 1)))) {
            pendingClearedComposerByScope.get(sk)?.delete(idKey);
          }
        }

        const rlk = recentLineageKey(catalogId, workspaceId, idKey);
        const recLin = recentComposerLineages.get(rlk);
        if (recLin && (!lineageId || (recLin.lineageId === lineageId && (safePositiveInt(recLin.version) || 1) <= (maxVersion || 1)))) {
          recentComposerLineages.delete(rlk);
        }
      }
      if (lineageId) {
        const scopePending = pendingClearedComposerByScope.get(sk);
        if (scopePending) {
          for (const [pendingKey, pendingEntry] of [...scopePending]) {
            if (pendingEntry.lineageId === lineageId && pendingEntry.version <= (maxVersion || 1)) {
              scopePending.delete(pendingKey);
            }
          }
        }
      }

      if (anyDeletedWorking || anyDeletedSettled || lineageId) {
        catalog.updatedAt = ts;
      }
      return persist();
    },

    /**
     * Captures an immutable standalone draft submission reference BEFORE clearing UI
     * or awaiting thread launch so disposal retires only this version (or older copies).
     */
    captureDraftSubmission(draftRecord) {
      if (!activeContext || !draftRecord || typeof draftRecord !== "object") return null;
      const normalized = normalizeDraftRecord(draftRecord, now());
      if (!normalized) return null;
      return Object.freeze({
        catalogId: activeContext.catalogId,
        workspaceId: activeContext.workspaceId,
        boot: activeContext.boot,
        activationGeneration: activeContext.activationGeneration,
        draftId: normalized.id,
        revision: safeNonNegativeInt(normalized.revision, 0),
        updatedAt: safeNonNegativeInt(normalized.updatedAt, 0),
        contentHash: draftContentHash(normalized),
        title: normalized.title || "",
        pinOrder: normalized.pinOrder ?? null,
        capturedAt: now(),
      });
    },

    /** Returns the active context's surviving standalone drafts snapshot. */
    getStandaloneDraftsSnapshot() {
      if (!activeContext) return { activeId: null, records: [], error };
      const ctx = activeCatalogAndWorkingCopy();
      if (!ctx) return { activeId: null, records: [], error };
      const scope = readScopeForActiveContext(ctx);
      const records = (scope?.drafts || [])
        .filter(d => !isDraftDisposed(d, ctx.catalog.disposedDrafts))
        .map(d => structuredClone(d));
      const validIds = new Set(records.map(d => d.id));
      const activeId = scope?.activeDraftId === "blank" || (typeof scope?.activeDraftId === "string" && validIds.has(scope.activeDraftId))
        ? scope.activeDraftId
        : null;
      return { activeId, records, error };
    },

    /** Returns true if a non-disposed standalone draft still exists in the active context. */
    hasLiveStandaloneDraft(draftId) {
      if (!activeContext || !VALID_DRAFT_ID.test(String(draftId || ""))) return false;
      const ctx = activeCatalogAndWorkingCopy();
      if (!ctx) return false;
      const scope = readScopeForActiveContext(ctx);
      return Boolean((scope?.drafts || []).some(d => d.id === draftId && !isDraftDisposed(d, ctx.catalog.disposedDrafts)));
    },

    /** Records a send/discard tombstone bounded strictly to the submitted/disposed draft version. */
    markDraftDisposed(draftId, { reason = "discarded", revision = 0, submission = null } = {}) {
      const hasSubmission = Boolean(submission && typeof submission === "object");
      const targetDraftId = hasSubmission && VALID_DRAFT_ID.test(String(submission.draftId || ""))
        ? submission.draftId
        : String(draftId || "");
      if (!VALID_DRAFT_ID.test(targetDraftId)) return false;
      if (!hasSubmission && !activeContext) return false;

      const catalogId = hasSubmission && isNonEmptyString(submission.catalogId, 256)
        ? submission.catalogId.trim()
        : activeContext?.catalogId || null;
      const workspaceId = hasSubmission && isNonEmptyString(submission.workspaceId, 160)
        ? submission.workspaceId.trim()
        : activeContext?.workspaceId || null;
      const targetBoot = hasSubmission && isNonEmptyString(submission.boot, 160)
        ? submission.boot.trim()
        : activeContext?.boot || null;
      const targetAct = hasSubmission
        ? (safePositiveInt(submission.activationGeneration) || activeContext?.activationGeneration || null)
        : activeContext?.activationGeneration || null;
      if (!catalogId || !workspaceId) return false;

      refreshFromStorageMerge();
      const catalog = ensureCatalog(doc, catalogId);
      const wc = ensureWorkingCopy(catalog, workspaceId);
      const ts = now();
      const targetMatchesWc = workingCopyMatchesActivation(wc, targetBoot, targetAct);
      const targetScope = targetMatchesWc
        ? wc
        : (matchingOutgoingRecovery(catalog, workspaceId, targetBoot, targetAct)
          || getMatchingActivationBaseline(catalogId, workspaceId, targetBoot, targetAct));
      const targetIsWorkingCopy = targetScope === wc;
      const existingDraft = targetScope?.drafts?.find(d => d.id === targetDraftId) || null;

      const explicitRev = hasSubmission
        ? safeNonNegativeInt(submission.revision, 0)
        : safeNonNegativeInt(revision, 0);
      // Only fall back to existingDraft.revision when NO revision or submission was supplied.
      const effectiveRev = (hasSubmission || explicitRev > 0)
        ? explicitRev
        : safeNonNegativeInt(existingDraft?.revision, 0);
      const maxUpdatedAt = hasSubmission ? safeNonNegativeInt(submission.updatedAt, 0) : 0;
      const contentHash = hasSubmission && isNonEmptyString(submission.contentHash, 160)
        ? submission.contentHash.trim()
        : "";

      const tombstone = {
        reason: reason === "sent" ? "sent" : "discarded",
        at: ts,
        revision: effectiveRev,
        ...(maxUpdatedAt > 0 ? { maxUpdatedAt } : {}),
        ...(contentHash ? { contentHash } : {}),
      };
      if (isNewerDraftTombstone(tombstone, catalog.disposedDrafts[targetDraftId])) {
        catalog.disposedDrafts[targetDraftId] = tombstone;
      }
      mapEntry(touchedDisposedDrafts, catalogId).set(targetDraftId, tombstone);

      const singleDispMap = { [targetDraftId]: tombstone };
      const shouldRemoveExisting = Boolean(existingDraft && isDraftDisposed(existingDraft, singleDispMap));
      const sk = scopeKey(catalogId, workspaceId);
      if (targetIsWorkingCopy) {
        if (shouldRemoveExisting) {
          wc.drafts = wc.drafts.filter(d => d.id !== targetDraftId);
          const delDelta = { deleted: true, at: ts };
          if (effectiveRev > 0) {
            delDelta.maxRevision = effectiveRev;
            if (maxUpdatedAt > 0) delDelta.maxUpdatedAt = maxUpdatedAt;
            if (contentHash) delDelta.contentHash = contentHash;
          }
          mapEntry(touchedWorkingDrafts, sk).set(targetDraftId, delDelta);
          mapEntry(knownLocalDraftsByScope, sk).delete(targetDraftId);
          clearObservedExternalText(observedExternalDraftsByScope, sk, targetDraftId);
          touchedWorkingActivation.set(sk, { boot: targetBoot, activationGeneration: targetAct });
          wc.dirty = true;
          touchedWorkingMeta.add(sk);
          if (wc.activeDraftId === targetDraftId) wc.activeDraftId = null;
          syncActiveActivationBaselineIfMatching(catalogId, workspaceId, targetBoot, targetAct, wc);
        } else if (!existingDraft) {
          mapEntry(knownLocalDraftsByScope, sk).delete(targetDraftId);
          if (wc.activeDraftId === targetDraftId) wc.activeDraftId = null;
        }
      } else {
        if (shouldRemoveExisting && safePositiveInt(targetAct)) {
          mapEntry(knownLocalDraftsByScope, sk).delete(targetDraftId);
          const recKey = outgoingRecoveryKey(workspaceId, targetAct);
          const forkedRec = cloneRecoveryForActivationWrite(
            catalog,
            catalogId,
            workspaceId,
            targetBoot,
            targetAct,
            ts,
          );
          forkedRec.drafts = (forkedRec.drafts || []).filter(d => !(d.id === targetDraftId && isDraftDisposed(d, singleDispMap)));
          if (forkedRec.activeDraftId === targetDraftId && !forkedRec.drafts.some(d => d.id === targetDraftId)) {
            forkedRec.activeDraftId = null;
          }
          forkedRec.capturedAt = ts;
          upsertCoalescedRecovery(catalog, workspaceId, forkedRec.boot, targetAct, forkedRec);
          mapEntry(touchedOutgoingRecoveries, catalogId).set(recKey, structuredClone(forkedRec));
          syncActiveActivationBaselineIfMatching(catalogId, workspaceId, forkedRec.boot, targetAct, forkedRec);
        }
      }
      catalog.updatedAt = ts;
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
      const scope = readScopeForActiveContext(ctx);
      const hasStandalone = (scope?.drafts || []).some(d => !isDraftDisposed(d, ctx.catalog.disposedDrafts) && d.text.trim().length > 0)
        || Boolean(String(activeDraftText || "").trim());
      const hasComposer = Object.entries(scope?.composers || {}).some(([k, e]) => !isComposerDisposed(k, e, ctx.catalog.disposedComposers) && e.text.trim().length > 0)
        || (Boolean(hasActiveTabComposerText) && !activeTabExcludedSettled);
      const hasLocalDraftsHint = hasStandalone || hasComposer;
      const baseNamedMatches = scope === ctx.wc
        && Boolean(activeContext.sourceNamedRevisionId)
        && ctx.wc.baseRevisionId === activeContext.sourceNamedRevisionId;
      const localDraftsDirty = Boolean(scope === ctx.wc && ctx.wc.dirty)
        || (hasLocalDraftsHint && !baseNamedMatches);
      return { hasLocalDraftsHint, localDraftsDirty };
    },

    /** Merges concurrent split-pane storage updates without clobbering active edits. */
    mergeExternalStorageChange() {
      if (!activeContext) return null;
      if (!refreshFromStorageMerge()) return null;
      const ctx = activeCatalogAndWorkingCopy();
      if (!ctx) return null;
      const scope = readScopeForActiveContext(ctx);
      const sk = scopeKey(ctx.catalogId, ctx.workspaceId);
      const drafts = (scope?.drafts || [])
        .filter(d => !isDraftDisposed(d, ctx.catalog.disposedDrafts))
        .map(d => {
          recordObservedExternalText(observedExternalDraftsByScope, sk, d.id, draftContentKey(d));
          return structuredClone(d);
        });
      const composers = {};
      for (const [k, e] of Object.entries(scope?.composers || {})) {
        if (!isComposerDisposed(k, e, ctx.catalog.disposedComposers)) {
          composers[k] = structuredClone(e);
          if (!isComposerVersionPendingSubmission(e)) {
            recordObservedExternalText(observedExternalComposerTextsByScope, sk, k, e.text);
          }
        }
      }
      for (const [k, e] of Object.entries(ctx.catalog.settledComposers || {})) {
        if (!isComposerDisposed(k, e, ctx.catalog.disposedComposers)) {
          if (!isComposerVersionPendingSubmission(e)) {
            recordObservedExternalText(observedExternalSettledTextsByCatalog, ctx.catalogId, k, e.text);
          }
        }
      }
      // Keep this pane's displayed knowledge maps distinct from merged disk state so an
      // unchanged UI composer/draft never resurrects externally sent or deleted text.
      return {
        drafts: { activeId: scope?.activeDraftId ?? null, records: drafts, error },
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
