import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { canonicalSessionPath, sessionPathKey } from "../session-actions.mjs";

export const SIDEBAR_STORE_VERSION = 1;
export const MAX_BATCH_ACTIONS = 100;
export const MAX_BATCH_BYTES = 256 * 1024;
export const MAX_STORE_RECORDS = 20_000;
export const MAX_STORE_BYTES = 8 * 1024 * 1024;
export const MAX_ID_LENGTH = 512;
export const MAX_PATH_LENGTH = 4096;
export const MAX_WORKSPACE_ID_LENGTH = 128;
export const MAX_WORKSPACE_NAME_LENGTH = 160;

export const VALID_ORGANIZATION_ACTIONS = Object.freeze(["pin", "unpin", "settle", "unsettle"]);
export const VALID_ORGANIZATION_PLACES = Object.freeze(["top", "settled"]);

const WINDOWS_PATH_RE = /^[a-z]:[\\/]|^\\\\/i;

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

export function createIdentityError(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra });
}

export function isNonEmptyBoundedString(value, maxLength) {
  return typeof value === "string"
    && value.length > 0
    && value.length <= maxLength
    && !value.includes("\u0000");
}

export function isWindowsStylePath(value) {
  return typeof value === "string" && WINDOWS_PATH_RE.test(value.trim());
}

/**
 * Canonicalizes a filesystem or Windows-style path into a stable display path
 * and a comparison key that collapses symlinks and Windows drive/case/separator aliases.
 */
export function canonicalizePathForIdentity(rawPath) {
  if (!isNonEmptyBoundedString(rawPath, MAX_PATH_LENGTH)) return null;
  const trimmed = rawPath.trim();
  if (!trimmed) return null;
  if (isWindowsStylePath(trimmed)) {
    const normalizedWin = path.win32.normalize(trimmed.replace(/\//g, "\\"));
    if (process.platform === "win32") {
      const canonical = canonicalSessionPath(normalizedWin) || normalizedWin;
      const key = sessionPathKey(normalizedWin) || normalizedWin.toLowerCase();
      return { canonicalPath: canonical, pathKey: key };
    }
    return {
      canonicalPath: normalizedWin,
      pathKey: normalizedWin.toLowerCase(),
    };
  }
  if (!path.isAbsolute(trimmed)) return null;
  const canonical = canonicalSessionPath(trimmed);
  const key = sessionPathKey(trimmed);
  if (!canonical || !key) return null;
  return { canonicalPath: canonical, pathKey: key };
}

/**
 * Computes an opaque, deterministic catalog identifier scoped to canonical
 * session root, flat/custom mode, agent, and profile directory.
 */
export function computeCatalogId({
  sessionRoot,
  customDir = false,
  flat = Boolean(customDir),
  agent = "pi",
  profileDir = "",
} = {}) {
  const rootInfo = canonicalizePathForIdentity(sessionRoot);
  if (!rootInfo) {
    throw createIdentityError("INVALID_CATALOG_SCOPE", "sessionRoot must be an absolute path");
  }
  const normalizedAgent = typeof agent === "string" ? agent.trim() : "";
  if (!isNonEmptyBoundedString(normalizedAgent, 128)) {
    throw createIdentityError("INVALID_CATALOG_SCOPE", "agent must be a non-empty string");
  }
  let profileKey = "";
  if (profileDir) {
    const profileInfo = canonicalizePathForIdentity(profileDir);
    if (!profileInfo) {
      throw createIdentityError("INVALID_CATALOG_SCOPE", "profileDir must be an absolute path when provided");
    }
    profileKey = profileInfo.pathKey;
  }
  const payload = JSON.stringify([
    "sidebar-catalog-v1",
    profileKey,
    rootInfo.pathKey,
    Boolean(flat || customDir),
    normalizedAgent,
  ]);
  const digest = createHash("sha256").update(payload).digest("base64url").slice(0, 24);
  return `cat1.${digest}`;
}

/**
 * Computes the private store file path under `<agentDir>/webui/` without touching
 * the filesystem, preserving `initializeWebuiShellRollout` prior-use checks.
 */
export function sidebarStoreFile({ agentDir, catalogId } = {}) {
  if (!isNonEmptyBoundedString(agentDir, MAX_PATH_LENGTH)) {
    throw createIdentityError("INVALID_STORE_PATH", "agentDir is required");
  }
  if (!isNonEmptyBoundedString(catalogId, 128) || !/^[A-Za-z0-9._-]+$/.test(catalogId)) {
    throw createIdentityError("INVALID_CATALOG_ID", "catalogId must be a safe opaque identifier");
  }
  return path.join(path.resolve(agentDir), "webui", `sidebar-organization-${catalogId}.v1.json`);
}

/**
 * Throws if an object graph carries private browser draft references, draft
 * contents, attachments, or transcripts that must never enter shared storage.
 */
export function assertNoDraftData(value, context = "payload", seen = new Set()) {
  if (!value || typeof value !== "object") return;
  if (seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) assertNoDraftData(item, context, seen);
    return;
  }
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_DRAFT_KEYS.has(key) && value[key] !== undefined) {
      throw createIdentityError(
        "DRAFT_DATA_FORBIDDEN",
        `${context} must not include private draft or transcript field ${JSON.stringify(key)}`,
        { field: key, statusCode: 400 },
      );
    }
    assertNoDraftData(value[key], context, seen);
  }
}

export function durableIdentityKey(pathKey, sessionId) {
  return `saved:${sessionId}\u0000${pathKey}`;
}

export function transientIdentityKey(token) {
  return `transient:${token}`;
}

/**
 * Normalizes a durable saved conversation identity. Both a canonical absolute
 * file path AND a verified non-empty session ID are strictly required.
 */
export function normalizeSavedIdentity(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  assertNoDraftData(input, "saved target");
  if (input.kind !== undefined && input.kind !== "saved") return null;
  if (input.reservedOnly === true) return null;
  const sessionId = typeof input.sessionId === "string" ? input.sessionId.trim() : "";
  const rawPath = typeof input.path === "string" ? input.path : input.sessionFile;
  if (!isNonEmptyBoundedString(sessionId, MAX_ID_LENGTH)) return null;
  const pathInfo = canonicalizePathForIdentity(rawPath);
  if (!pathInfo) return null;
  return {
    kind: "saved",
    sessionId,
    path: pathInfo.canonicalPath,
    pathKey: pathInfo.pathKey,
    key: durableIdentityKey(pathInfo.pathKey, sessionId),
  };
}

/**
 * Issues a server-owned transient identity for an unsaved live conversation,
 * bound to boot identity, tab creation, and conversation generation.
 */
export function issueTransientIdentity({
  boot,
  tabId,
  createdAt,
  generation = 1,
  token = `live_${randomUUID()}`,
} = {}) {
  const normalized = normalizeTransientIdentity({
    kind: "transient",
    token,
    boot,
    tabId,
    createdAt,
    generation,
  });
  if (!normalized) {
    throw createIdentityError(
      "INVALID_TRANSIENT_IDENTITY",
      "Transient identity requires boot, tabId, createdAt, positive generation, and token",
      { statusCode: 400 },
    );
  }
  return normalized;
}

export function normalizeTransientIdentity(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  assertNoDraftData(input, "transient target");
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
    key: transientIdentityKey(token),
  };
}

export function transientIdentitiesMatch(left, right) {
  if (!left || !right) return false;
  return left.kind === "transient"
    && right.kind === "transient"
    && left.token === right.token
    && left.boot === right.boot
    && left.tabId === right.tabId
    && left.createdAt === right.createdAt
    && left.generation === right.generation;
}

/**
 * Normalizes an explicit organization target (`saved` or `transient`).
 * Rejects draft fields, reserved-path-only targets, and malformed references.
 */
export function normalizeOrganizationTarget(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  assertNoDraftData(input, "organization target");
  if (input.kind === "saved") return normalizeSavedIdentity(input);
  if (input.kind === "transient") return normalizeTransientIdentity(input);
  return null;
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

/**
 * Determines whether current conversation activity supersedes an existing
 * settlement mark, comparing boot-scoped completion serials within one boot
 * and durable timestamps across restarts.
 */
export function isActivityNewerThanMark(activity, mark, currentBoot) {
  if (activity?.working === true || activity?.pendingInput === true) return true;
  if (!mark) return false;
  if (mark.boot === currentBoot) {
    return Number.isSafeInteger(activity?.completionSerial) && activity.completionSerial > mark.serial;
  }
  return Number.isSafeInteger(activity?.activityAt)
    && Number.isSafeInteger(mark.at)
    && activity.activityAt > mark.at;
}

export function normalizeWorkspaceId(value) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!isNonEmptyBoundedString(text, MAX_WORKSPACE_ID_LENGTH)) return null;
  if (!/^[A-Za-z0-9._:-]+$/.test(text)) return null;
  return text;
}
