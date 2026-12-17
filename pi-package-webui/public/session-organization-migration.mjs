/**
 * Shared wire target validation and one-time legacy v1 sidebar migration (§8).
 *
 * Reads `pi-webui-session-organization-v1` and `pi-webui-session-shelves-v1`
 * strictly read-only, verifies matches against current visible saved/live rows,
 * merges pin-only v1 entries with underlying legacy shelf settlement marks, and
 * uploads fill-only sequential batches (oldest pin first) into the initial
 * workspace while keeping progress separate per browser and catalog.
 */

import {
  readSessionOrganizationRecord,
  sameSessionPath,
  sessionPathKey,
} from "./session-organization.mjs";
import { readSessionShelfRecord } from "./session-shelf-state.mjs";

export const SESSION_ORGANIZATION_IMPORT_PROGRESS_KEY = "pi-webui-session-organization-import-v1";
export const MAX_ORGANIZATION_BATCH_ITEMS = 100;
export const MAX_ORGANIZATION_BATCH_BYTES = 256 * 1024;
export const MAX_ID_LENGTH = 512;
export const MAX_PATH_LENGTH = 4096;

export const VALID_ORGANIZATION_ACTIONS = Object.freeze(["pin", "unpin", "settle", "unsettle"]);
export const VALID_ORGANIZATION_PLACES = Object.freeze(["top", "settled"]);

const MAX_PROGRESS_SERIALIZED_CHARS = 4 * 1024 * 1024;

const FORBIDDEN_DRAFT_KEYS = new Set([
  "draftId",
  "draftRef",
  "draftText",
  "draftTitle",
  "draftCwd",
  "drafts",
  "composerText",
  "composerDraft",
  "localDraftRef",
  "localDrafts",
  "attachments",
  "transcript",
  "messages",
]);

const textEncoder = typeof TextEncoder === "function" ? new TextEncoder() : null;

export function utf8ByteLength(text) {
  if (typeof text !== "string") return 0;
  if (textEncoder) return textEncoder.encode(text).length;
  return unescape(encodeURIComponent(text)).length;
}

function isNonEmptyBoundedString(value, maxLength) {
  return typeof value === "string"
    && value.length > 0
    && value.length <= maxLength
    && !value.includes("\u0000");
}

function createTargetError(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra });
}

/**
 * Throws if an object graph carries private browser draft references, draft
 * contents, attachments, or transcripts that must never leave the browser.
 */
export function assertNoDraftFields(value, context = "payload", seen = new WeakSet()) {
  if (!value || typeof value !== "object") return;
  if (seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) assertNoDraftFields(item, context, seen);
    return;
  }
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_DRAFT_KEYS.has(key) && value[key] !== undefined) {
      throw createTargetError(
        "DRAFT_DATA_FORBIDDEN",
        `${context} must not include private draft or transcript field ${JSON.stringify(key)}`,
        { field: key },
      );
    }
    assertNoDraftFields(value[key], context, seen);
  }
}

export function savedTargetKey(pathKey, sessionId) {
  return `saved:${sessionId}\u0000${pathKey}`;
}

export function transientTargetKey(token) {
  return `transient:${token}`;
}

export function normalizeSavedTarget(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  assertNoDraftFields(input, "saved target");
  if (input.kind !== undefined && input.kind !== "saved") return null;
  if (input.reservedOnly === true) return null;
  const sessionId = typeof input.sessionId === "string" ? input.sessionId.trim() : "";
  const rawPath = typeof input.path === "string" ? input.path : input.sessionFile;
  if (!isNonEmptyBoundedString(sessionId, MAX_ID_LENGTH)) return null;
  if (!isNonEmptyBoundedString(rawPath, MAX_PATH_LENGTH)) return null;
  const trimmedPath = rawPath.trim();
  const pathKey = sessionPathKey(trimmedPath);
  if (!pathKey) return null;
  return {
    kind: "saved",
    path: trimmedPath,
    sessionId,
    pathKey,
    key: savedTargetKey(pathKey, sessionId),
  };
}

export function normalizeTransientTarget(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  assertNoDraftFields(input, "transient target");
  if (input.kind !== undefined && input.kind !== "transient") return null;
  const token = typeof input.token === "string" ? input.token.trim() : "";
  const boot = typeof input.boot === "string" ? input.boot.trim() : "";
  const tabId = typeof input.tabId === "string" ? input.tabId.trim() : "";
  const createdAt = typeof input.createdAt === "string" ? input.createdAt.trim() : "";
  const generation = input.generation;
  if (!isNonEmptyBoundedString(token, MAX_ID_LENGTH)) return null;
  if (!isNonEmptyBoundedString(boot, MAX_ID_LENGTH)) return null;
  if (!isNonEmptyBoundedString(tabId, MAX_ID_LENGTH)) return null;
  if (!isNonEmptyBoundedString(createdAt, 128)) return null;
  if (!Number.isSafeInteger(generation) || generation < 1) return null;
  return {
    kind: "transient",
    token,
    boot,
    tabId,
    createdAt,
    generation,
    key: transientTargetKey(token),
  };
}

export function normalizeOrganizationTarget(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  assertNoDraftFields(input, "organization target");
  if (input.kind === "saved") return normalizeSavedTarget(input);
  if (input.kind === "transient") return normalizeTransientTarget(input);
  return null;
}

export function stripWireTarget(input) {
  const target = normalizeOrganizationTarget(input);
  if (!target) return null;
  if (target.kind === "saved") {
    return {
      kind: "saved",
      path: target.path,
      sessionId: target.sessionId,
    };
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

export function organizationTargetKey(input) {
  const target = normalizeOrganizationTarget(input);
  return target ? target.key : "";
}

export function transientTargetsMatch(left, right) {
  if (!left || !right) return false;
  return left.kind === "transient"
    && right.kind === "transient"
    && left.token === right.token
    && left.boot === right.boot
    && left.tabId === right.tabId
    && left.createdAt === right.createdAt
    && left.generation === right.generation;
}

export function normalizeCompletionMark(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "object" || Array.isArray(value)) return undefined;
  const boot = typeof value.boot === "string" ? value.boot.trim() : "";
  if (!isNonEmptyBoundedString(boot, MAX_ID_LENGTH)) return undefined;
  if (!Number.isSafeInteger(value.serial) || value.serial < 0) return undefined;
  let at = null;
  if (value.at !== null && value.at !== undefined) {
    if (!Number.isSafeInteger(value.at) || value.at <= 0) return undefined;
    at = value.at;
  }
  return { boot, serial: value.serial, at };
}

/** Reads both legacy browser keys strictly read-only without modifying either. */
export function readLegacyImportSources(storage) {
  const org = readSessionOrganizationRecord(storage);
  const shelf = readSessionShelfRecord(storage);
  if (org.blockedReason === "unavailable") {
    return { readable: false, reason: "unavailable", org, shelf };
  }
  if (org.blockedReason === "invalid-storage" || org.blockedReason === "future-storage") {
    return { readable: false, reason: org.blockedReason, org, shelf };
  }
  if (!org.present && shelf.blockedReason) {
    return { readable: false, reason: shelf.blockedReason, org, shelf };
  }
  return {
    readable: true,
    reason: null,
    shelfBlockedReason: shelf.blockedReason,
    org,
    shelf,
  };
}

/** Reads separate per-browser, per-catalog migration progress without overwriting newer/corrupt data. */
export function readImportProgress(storage) {
  const empty = { catalogs: {}, blockedReason: null };
  let raw;
  try {
    raw = storage?.getItem(SESSION_ORGANIZATION_IMPORT_PROGRESS_KEY) ?? null;
  } catch {
    return { ...empty, blockedReason: "unavailable" };
  }
  if (raw === null) return empty;
  if (typeof raw !== "string" || raw.length > MAX_PROGRESS_SERIALIZED_CHARS) {
    return { ...empty, blockedReason: "invalid-storage" };
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid");
    if (Number.isSafeInteger(parsed.v) && parsed.v > 1) {
      return { ...empty, blockedReason: "future-storage" };
    }
    if (parsed.v !== 1 || !parsed.catalogs || typeof parsed.catalogs !== "object" || Array.isArray(parsed.catalogs)) {
      throw new Error("invalid");
    }
    const catalogs = {};
    for (const [catalogId, bucket] of Object.entries(parsed.catalogs)) {
      if (!isNonEmptyBoundedString(catalogId, 128) || !bucket || typeof bucket !== "object" || Array.isArray(bucket)) {
        throw new Error("invalid");
      }
      if (!bucket.completed || typeof bucket.completed !== "object" || Array.isArray(bucket.completed)) {
        throw new Error("invalid");
      }
      const completed = {};
      const maxCompletedKeyLength = MAX_PATH_LENGTH + MAX_ID_LENGTH + 16;
      for (const [key, fingerprint] of Object.entries(bucket.completed)) {
        if (typeof key !== "string" || key.length === 0 || key.length > maxCompletedKeyLength
          || typeof fingerprint !== "string") {
          throw new Error("invalid");
        }
        completed[key] = fingerprint;
      }
      catalogs[catalogId] = {
        initialWorkspaceId: typeof bucket.initialWorkspaceId === "string" ? bucket.initialWorkspaceId : "",
        completed,
      };
    }
    return { catalogs, blockedReason: null };
  } catch {
    return { ...empty, blockedReason: "invalid-storage" };
  }
}

export function writeImportProgress(storage, progressState) {
  if (!progressState || progressState.blockedReason === "future-storage" || progressState.blockedReason === "invalid-storage") {
    return { ok: false, reason: progressState?.blockedReason || "invalid-storage" };
  }
  try {
    const serialized = JSON.stringify({ v: 1, catalogs: progressState.catalogs });
    if (serialized.length > MAX_PROGRESS_SERIALIZED_CHARS) {
      return { ok: false, reason: "limit" };
    }
    storage?.setItem(SESSION_ORGANIZATION_IMPORT_PROGRESS_KEY, serialized);
    return { ok: true, reason: null };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

export function migrationItemFingerprint(item) {
  return JSON.stringify([
    item.place || "",
    item.pinned === true ? 1 : 0,
    item.place === "settled" && item.mark
      ? [item.mark.boot, item.mark.serial, item.mark.at ?? null]
      : null,
  ]);
}

function defaultTabPath(tab) {
  if (!tab || typeof tab !== "object") return "";
  if (tab.organizationTarget?.kind === "saved" && typeof tab.organizationTarget.path === "string" && tab.organizationTarget.path) {
    return tab.organizationTarget.path;
  }
  return tab.historyPath || tab.sessionFile || "";
}

function defaultTabSessionId(tab) {
  if (!tab || typeof tab !== "object") return "";
  if (tab.organizationTarget?.kind === "saved" && typeof tab.organizationTarget.sessionId === "string" && tab.organizationTarget.sessionId) {
    return tab.organizationTarget.sessionId;
  }
  return typeof tab.sessionId === "string" ? tab.sessionId : "";
}

function parseShelfIdentity(rawIdentity) {
  if (typeof rawIdentity !== "string" || !rawIdentity) return null;
  try {
    const parsed = JSON.parse(rawIdentity);
    if (!Array.isArray(parsed) || parsed.length !== 2) return null;
    if (typeof parsed[0] !== "string" || typeof parsed[1] !== "string") return null;
    // Empty createdAt cannot distinguish a recycled tab ID from the original tab.
    if (!parsed[0]) return null;
    return { createdAt: parsed[0], sessionFile: parsed[1] };
  } catch {
    return null;
  }
}

/**
 * Splits wire migration items into sequential PUT payloads respecting both the
 * 100-item cap and the 256 KiB UTF-8 payload cap.
 */
export function chunkMigrationItems(
  items,
  envelope,
  {
    maxItems = MAX_ORGANIZATION_BATCH_ITEMS,
    maxBytes = MAX_ORGANIZATION_BATCH_BYTES,
  } = {},
) {
  const batches = [];
  let current = [];
  const baseEnvelope = {
    boot: envelope.boot,
    catalogId: envelope.catalogId,
    workspaceId: envelope.workspaceId,
    activationGeneration: envelope.activationGeneration,
  };

  for (const item of items) {
    const next = [...current, item];
    const bodyBytes = utf8ByteLength(JSON.stringify({ ...baseEnvelope, items: next.map(entry => entry.wireItem) }));
    if (current.length > 0 && (next.length > maxItems || bodyBytes > maxBytes)) {
      batches.push(current);
      current = [item];
      const singleBytes = utf8ByteLength(JSON.stringify({ ...baseEnvelope, items: [item.wireItem] }));
      if (singleBytes > maxBytes) {
        current = [];
      }
    } else if (current.length === 0 && bodyBytes > maxBytes) {
      continue;
    } else {
      current = next;
    }
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

/**
 * Builds a deterministic, verified migration plan for the initial workspace.
 *
 * - Never includes drafts or unverified/ambiguous/recycled/stale records.
 * - Preserves durable top placements after SIGINT even when old tabId/boot remain.
 * - Merges pin-only v1 entries with underlying verified legacy shelf settlement marks.
 * - Leaves absent v1 pins omitted (unknown) so first missing field wins on the server.
 * - Defers missing/hidden saved entries without marking them complete.
 * - Orders verified pins oldest-first across bounded sequential batches.
 */
export function planLegacyOrganizationMigration({
  orgRecord,
  shelfRecord,
  savedSessions = [],
  tabs = [],
  context,
  existingRecords = null,
  completedMap = {},
  getTabPath = defaultTabPath,
  getTabSessionId = defaultTabSessionId,
  getTabActivityAt = null,
  maxBatchItems = MAX_ORGANIZATION_BATCH_ITEMS,
  maxBatchBytes = MAX_ORGANIZATION_BATCH_BYTES,
} = {}) {
  if (!context || context.workspaceId !== context.initialWorkspaceId) {
    return {
      eligible: false,
      reason: "non-initial-workspace",
      batches: [],
      alreadyDecidedOnSnapshot: [],
      alreadyCompleted: 0,
      deferred: [],
      skipped: 0,
      draftCount: 0,
    };
  }

  const savedByPair = new Map();
  const savedList = Array.isArray(savedSessions) ? savedSessions : [];
  for (const session of savedList) {
    if (!session || typeof session !== "object") continue;
    const normalized = normalizeSavedTarget({ kind: "saved", path: session.path, sessionId: session.id });
    if (normalized && !savedByPair.has(normalized.key)) {
      savedByPair.set(normalized.key, normalized);
    }
  }

  const tabList = Array.isArray(tabs) ? tabs : [];
  const liveByScopedTabId = new Map();
  const liveByRawTabId = new Map();
  for (const tab of tabList) {
    if (!tab || typeof tab !== "object") continue;
    let target = null;
    try {
      target = normalizeOrganizationTarget(tab.organizationTarget);
    } catch {
      target = null;
    }
    if (!target) continue;
    if (target.kind === "saved" && !savedByPair.has(target.key)) {
      savedByPair.set(target.key, target);
    }
    if (target.kind === "transient" && target.boot !== context.boot) continue;
    if (!isNonEmptyBoundedString(tab.id, MAX_ID_LENGTH) || !isNonEmptyBoundedString(tab.createdAt, 128)) continue;

    const entry = { tab, target };
    const scopedId = `${tab.id}@${tab.createdAt}`;
    let scopedBucket = liveByScopedTabId.get(scopedId);
    if (!scopedBucket) liveByScopedTabId.set(scopedId, scopedBucket = []);
    scopedBucket.push(entry);

    let rawBucket = liveByRawTabId.get(tab.id);
    if (!rawBucket) liveByRawTabId.set(tab.id, rawBucket = []);
    rawBucket.push(entry);
  }

  const candidatesByKey = new Map();
  const deferredSet = new Set();
  let order = 0;
  let skipped = 0;
  let draftCount = 0;

  function ensureCandidate(target) {
    let candidate = candidatesByKey.get(target.key);
    if (!candidate) {
      candidate = {
        target,
        targetKey: target.key,
        place: undefined,
        pinned: false,
        v1Pin: null,
        mark: null,
        order: order++,
      };
      candidatesByKey.set(target.key, candidate);
    }
    return candidate;
  }

  const orgEntries = Array.isArray(orgRecord?.entries) ? orgRecord.entries : [];
  for (const entry of orgEntries) {
    if (!entry || typeof entry !== "object") {
      skipped += 1;
      continue;
    }
    if (entry.draftId) {
      draftCount += 1;
      continue;
    }
    const hasPlace = entry.place === "top" || entry.place === "settled";
    const hasPin = Number.isSafeInteger(entry.pin) && entry.pin > 0;
    if (!hasPlace && !hasPin) {
      skipped += 1;
      continue;
    }

    let verifiedTarget = null;
    const hasSavedPair = isNonEmptyBoundedString(entry.sessionId, MAX_ID_LENGTH)
      && isNonEmptyBoundedString(entry.path, MAX_PATH_LENGTH);

    if (hasSavedPair) {
      const pairKey = savedTargetKey(sessionPathKey(entry.path.trim()), entry.sessionId.trim());
      const matchedSaved = savedByPair.get(pairKey);
      if (matchedSaved) {
        verifiedTarget = matchedSaved;
      } else {
        // Saved identity may belong to a currently hidden folder or incomplete scan.
        deferredSet.add(pairKey);
        continue;
      }
    } else if (isNonEmptyBoundedString(entry.tabId, MAX_ID_LENGTH) && entry.boot === context.boot) {
      const scopedCandidates = (liveByScopedTabId.get(entry.tabId) || []).filter(({ tab }) => {
        if (entry.sessionId && getTabSessionId(tab) !== entry.sessionId) return false;
        if (entry.path && !sameSessionPath(getTabPath(tab), entry.path)) return false;
        return true;
      });
      if (scopedCandidates.length === 1) {
        verifiedTarget = scopedCandidates[0].target;
      } else {
        skipped += 1;
        continue;
      }
    } else {
      // Stale tab-only, path-only, sessionId-only without live binding, or identity-less.
      skipped += 1;
      continue;
    }

    const candidate = ensureCandidate(verifiedTarget);
    if (candidate.place === undefined && hasPlace) {
      candidate.place = entry.place;
      if (entry.place === "settled" && entry.mark) {
        const mark = normalizeCompletionMark(entry.mark);
        candidate.mark = mark || null;
      }
    }
    if (!candidate.pinned && hasPin) {
      candidate.pinned = true;
      candidate.v1Pin = entry.pin;
    }
  }

  // Merge legacy shelf settlement marks for uniquely provable live tabs.
  if (shelfRecord && !shelfRecord.blockedReason && shelfRecord.settled instanceof Map) {
    const shelfBoot = shelfRecord.initialBoot || context.boot;
    for (const shelfMark of shelfRecord.settled.values()) {
      const parsedId = parseShelfIdentity(shelfMark.identity);
      if (!parsedId) {
        skipped += 1;
        continue;
      }
      const liveMatches = (liveByRawTabId.get(shelfMark.id) || []).filter(({ tab }) => {
        if (tab.createdAt !== parsedId.createdAt) return false;
        const tabFile = typeof tab.sessionFile === "string" ? tab.sessionFile : "";
        if (!parsedId.sessionFile && !tabFile) return true;
        return Boolean(parsedId.sessionFile && tabFile && sameSessionPath(tabFile, parsedId.sessionFile));
      });
      if (liveMatches.length !== 1) {
        skipped += 1;
        continue;
      }
      const { tab, target } = liveMatches[0];
      const candidate = ensureCandidate(target);
      if (candidate.place === undefined) {
        const rawActivityAt = typeof getTabActivityAt === "function" ? getTabActivityAt(tab) : null;
        const at = Number.isSafeInteger(rawActivityAt) && rawActivityAt > 0 ? rawActivityAt : null;
        candidate.place = "settled";
        candidate.mark = {
          boot: shelfBoot,
          serial: shelfMark.completionSerial,
          at,
        };
      }
    }
  }

  const alreadyDecidedOnSnapshot = [];
  const pendingItems = [];
  let alreadyCompleted = 0;

  for (const candidate of candidatesByKey.values()) {
    if (candidate.place === undefined && !candidate.pinned) continue;
    const fingerprint = migrationItemFingerprint(candidate);
    if (completedMap && completedMap[candidate.targetKey] === fingerprint) {
      alreadyCompleted += 1;
      continue;
    }
    const existing = existingRecords instanceof Map ? (existingRecords.get(candidate.targetKey) || null) : null;
    const placeDecided = candidate.place === undefined || (existing !== null && existing.place !== undefined);
    const pinDecided = !candidate.pinned || (existing !== null && existing.pinOrder !== undefined);
    if (placeDecided && pinDecided) {
      alreadyDecidedOnSnapshot.push({ targetKey: candidate.targetKey, fingerprint });
      continue;
    }
    const wireTarget = stripWireTarget(candidate.target);
    if (!wireTarget) {
      skipped += 1;
      continue;
    }
    const wireItem = {
      target: wireTarget,
      ...(candidate.place !== undefined ? { place: candidate.place } : {}),
      ...(candidate.pinned ? { pinned: true } : {}),
      ...(candidate.place === "settled" && candidate.mark ? { mark: { ...candidate.mark } } : {}),
    };
    assertNoDraftFields(wireItem, "migration item");
    pendingItems.push({
      ...candidate,
      fingerprint,
      wireItem,
    });
  }

  // Sort pinned items oldest-first so sequential server allocation renders newest-first.
  pendingItems.sort((left, right) => {
    if (left.pinned && right.pinned) {
      return left.v1Pin !== right.v1Pin ? left.v1Pin - right.v1Pin : left.order - right.order;
    }
    if (left.pinned !== right.pinned) return left.pinned ? -1 : 1;
    return left.order - right.order;
  });

  const batches = chunkMigrationItems(pendingItems, context, {
    maxItems: maxBatchItems,
    maxBytes: maxBatchBytes,
  });

  return {
    eligible: true,
    reason: null,
    batches,
    alreadyDecidedOnSnapshot,
    alreadyCompleted,
    deferred: [...deferredSet],
    skipped,
    draftCount,
  };
}
