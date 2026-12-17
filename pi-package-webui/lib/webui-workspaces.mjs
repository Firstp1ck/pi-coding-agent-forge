import { createHash, randomUUID } from "node:crypto";
import { homedir } from "node:os";
import path from "node:path";
import {
  enqueueFileMutation,
  readStrictJsonFile,
  withPrivateFileLock,
  writeAtomicJson,
} from "./server/private-json-store.mjs";

export const WEBUI_WORKSPACES_VERSION = 1;
export const WEBUI_WORKSPACE_LIMIT = 20;
export const WEBUI_WORKSPACE_TAB_LIMIT = 30;
export const WEBUI_WORKSPACES_MAX_BYTES = 8 * 1024 * 1024;

const WEBUI_WORKSPACES_FILE_ENV = "PI_WEBUI_WORKSPACES_FILE";

function boundedString(value, maxLength) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.includes("\u0000")) return undefined;
  return text.slice(0, maxLength);
}

function normalizedId(value, seenIds = new Set()) {
  const id = boundedString(value, 128);
  if (!id || !/^[A-Za-z0-9._:-]+$/.test(id) || seenIds.has(id)) return undefined;
  seenIds.add(id);
  return id;
}

function normalizedSavedAt(value) {
  const savedAt = boundedString(value, 128);
  return savedAt && Number.isFinite(Date.parse(savedAt)) ? savedAt : undefined;
}

function workspaceDocument(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function workspaceStoreError(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra });
}

export function webuiWorkspacesFile(env = process.env) {
  if (env[WEBUI_WORKSPACES_FILE_ENV]) return path.resolve(String(env[WEBUI_WORKSPACES_FILE_ENV]).replace(/^~(?=$|[\\/])/, homedir()));
  const configRoot = env.XDG_CONFIG_HOME || path.join(homedir(), ".config");
  return path.join(configRoot, "pi-webui", "workspaces.json");
}

export function normalizeWorkspaceTabDescriptor(value, seenIds = new Set()) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const id = normalizedId(value.id, seenIds);
  const cwd = boundedString(value.cwd || value.workspace?.cwd, 4096);
  if (!id || !cwd) return null;
  const sessionFile = boundedString(value.sessionFile || value.state?.sessionFile, 4096);
  const sessionId = boundedString(value.sessionId || value.state?.sessionId, 512);
  const descriptor = {
    id,
    title: boundedString(value.title, 160),
    titleSource: ["explicit", "auto", "default"].includes(value.titleSource) ? value.titleSource : undefined,
    cwd,
    ...(value.workspaceKind !== undefined ? { workspaceKind: value.workspaceKind } : {}),
    ...(value.noProjectId !== undefined ? { noProjectId: value.noProjectId } : {}),
    conversationStarted: value.conversationStarted === true,
    sessionFile,
    ...(sessionId !== undefined ? { sessionId } : {}),
  };
  if (Number.isInteger(value.index) && value.index > 0) descriptor.index = value.index;
  return descriptor;
}

/**
 * Legacy v1 entries record a session file path without a verified session ID
 * and therefore cannot prove continuity for private text or sidebar choices.
 */
export function isLegacyPathOnlyDescriptor(descriptor) {
  return Boolean(descriptor && typeof descriptor === "object" && descriptor.sessionFile && !descriptor.sessionId);
}

/**
 * Checks whether a tab list can be losslessly represented in the v1 workspaces file.
 */
export function isV1RepresentableWorkspace({ tabs } = {}) {
  if (!Array.isArray(tabs) || tabs.length === 0) {
    return { representable: false, reason: "zero_tabs" };
  }
  if (tabs.length > WEBUI_WORKSPACE_TAB_LIMIT) {
    return { representable: false, reason: "over_tab_limit" };
  }
  const seenIds = new Set();
  for (const item of tabs) {
    if (!normalizeWorkspaceTabDescriptor(item, seenIds)) {
      return { representable: false, reason: "invalid_descriptors" };
    }
  }
  return { representable: true, reason: null };
}

export function normalizeWorkspaceGroups(value, tabIds = new Set(), { maxGroups = WEBUI_WORKSPACE_TAB_LIMIT, maxTabIds = WEBUI_WORKSPACE_TAB_LIMIT } = {}) {
  if (!Array.isArray(value)) return [];
  const groups = [];
  const seen = new Set();
  const groupSlice = maxGroups === null ? value : value.slice(0, maxGroups);
  for (const item of groupSlice) {
    const title = boundedString(item?.title, 160);
    if (!title) continue;
    const tabIdsForGroup = [];
    const rawTabIds = Array.isArray(item?.tabIds) ? (maxTabIds === null ? item.tabIds : item.tabIds.slice(0, maxTabIds)) : [];
    for (const tabId of rawTabIds) {
      const normalized = boundedString(tabId, 128);
      if (!normalized || !tabIds.has(normalized) || tabIdsForGroup.includes(normalized)) continue;
      tabIdsForGroup.push(normalized);
    }
    if (!tabIdsForGroup.length) continue;
    const key = `${title}\u0000${tabIdsForGroup.join("\u0000")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    groups.push({ title, tabIds: tabIdsForGroup });
  }
  return groups;
}

export function normalizeWebuiWorkspace(value, seenWorkspaceIds = new Set()) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const id = normalizedId(value.id, seenWorkspaceIds);
  const name = boundedString(value.name, 160);
  const savedAt = normalizedSavedAt(value.savedAt);
  const seenTabIds = new Set();
  const tabs = (Array.isArray(value.tabs) ? value.tabs : [])
    .slice(0, WEBUI_WORKSPACE_TAB_LIMIT)
    .map((item) => normalizeWorkspaceTabDescriptor(item, seenTabIds))
    .filter(Boolean);
  if (!id || !name || !savedAt || !tabs.length) return null;
  const tabIds = new Set(tabs.map((tab) => tab.id));
  const activeTabId = boundedString(value.activeTabId, 128);
  return {
    id,
    name,
    savedAt,
    activeTabId: activeTabId && tabIds.has(activeTabId) ? activeTabId : null,
    tabs,
    groups: normalizeWorkspaceGroups(value.groups, tabIds),
  };
}

/**
 * Deterministic canonical digest of a v1 workspace snapshot. Used to bind
 * scoped sidebar data to the exact v1 revision so foreign or externally
 * modified legacy files cannot inherit private choices.
 */
export function computeWorkspaceV1Digest(workspace) {
  const normalized = normalizeWebuiWorkspace(workspace);
  if (!normalized) return null;
  const canonical = {
    version: WEBUI_WORKSPACES_VERSION,
    id: normalized.id,
    name: normalized.name,
    savedAt: normalized.savedAt,
    activeTabId: normalized.activeTabId,
    tabs: normalized.tabs.map((tab) => ({
      id: tab.id,
      title: tab.title ?? null,
      titleSource: tab.titleSource ?? null,
      cwd: tab.cwd,
      workspaceKind: tab.workspaceKind ?? null,
      noProjectId: tab.noProjectId ?? null,
      conversationStarted: tab.conversationStarted === true,
      sessionFile: tab.sessionFile ?? null,
      sessionId: tab.sessionId ?? null,
      index: tab.index ?? null,
    })),
    groups: normalized.groups.map((group) => ({
      title: group.title,
      tabIds: [...group.tabIds],
    })),
  };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

export function normalizeWebuiWorkspaces(value) {
  const source = workspaceDocument(value);
  const seenWorkspaceIds = new Set();
  const workspaces = (Array.isArray(source.workspaces) ? source.workspaces : [])
    .map((item) => normalizeWebuiWorkspace(item, seenWorkspaceIds))
    .filter(Boolean)
    .sort((left, right) => Date.parse(left.savedAt) - Date.parse(right.savedAt))
    .slice(-WEBUI_WORKSPACE_LIMIT);
  return { version: WEBUI_WORKSPACES_VERSION, workspaces };
}

export function workspaceMetadata(workspace) {
  const normalized = normalizeWebuiWorkspace(workspace);
  if (!normalized) return null;
  return {
    id: normalized.id,
    name: normalized.name,
    savedAt: normalized.savedAt,
    tabCount: normalized.tabs.length,
    groupCount: normalized.groups.length,
    cwds: [...new Set(normalized.tabs.map((tab) => tab.cwd))],
  };
}

function warningMessage(storageFile, error) {
  return `failed to read Pi Web UI workspaces at ${storageFile}; treating it as empty: ${error instanceof Error ? error.message : String(error)}`;
}

function validateParsedWorkspaceDocument(parsed) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw workspaceStoreError("WORKSPACE_STORE_CORRUPT", "workspace document must be an object");
  }
  if (parsed.version !== undefined && parsed.version !== WEBUI_WORKSPACES_VERSION) {
    throw workspaceStoreError(
      "WORKSPACE_STORE_UNSUPPORTED_VERSION",
      `unsupported workspace document version ${JSON.stringify(parsed.version)}`,
      { foundVersion: parsed.version },
    );
  }
  if (parsed.workspaces !== undefined && !Array.isArray(parsed.workspaces)) {
    throw workspaceStoreError("WORKSPACE_STORE_CORRUPT", "workspaces must be an array");
  }
  return normalizeWebuiWorkspaces(parsed);
}

/**
 * Inspects the v1 workspaces file strictly without modifying disk.
 */
export async function inspectWebuiWorkspaces(storageFile = webuiWorkspacesFile(), { fsOps } = {}) {
  const raw = await readStrictJsonFile(storageFile, { maxBytes: WEBUI_WORKSPACES_MAX_BYTES, fsOps });
  if (raw.status === "missing") {
    return { ok: true, status: "missing", errorCode: null, error: null, document: normalizeWebuiWorkspaces({}) };
  }
  if (raw.status === "error") {
    const code = raw.code === "STORAGE_LIMIT_EXCEEDED"
      ? "WORKSPACE_STORE_LIMIT_EXCEEDED"
      : raw.code === "READ_FAILED"
        ? "WORKSPACE_STORE_READ_FAILED"
        : "WORKSPACE_STORE_CORRUPT";
    const error = workspaceStoreError(
      code,
      raw.error instanceof Error ? raw.error.message : String(raw.error),
      { cause: raw.error },
    );
    return { ok: false, status: "error", errorCode: code, error, document: null };
  }
  try {
    const document = validateParsedWorkspaceDocument(raw.value);
    return { ok: true, status: "ok", errorCode: null, error: null, document };
  } catch (error) {
    const code = error?.code || "WORKSPACE_STORE_CORRUPT";
    return { ok: false, status: "error", errorCode: code, error, document: null };
  }
}

/**
 * Strictly reads the v1 workspaces file. Throws typed errors on corrupt,
 * unreadable, oversized, or unsupported-version files so callers never write
 * an empty fallback over unparseable or newer user data.
 */
export async function readWebuiWorkspacesStrict(storageFile = webuiWorkspacesFile(), options = {}) {
  const inspected = await inspectWebuiWorkspaces(storageFile, options);
  if (!inspected.ok) throw inspected.error;
  return { document: inspected.document, exists: inspected.status === "ok" };
}

async function readWorkspaceDocument(storageFile, { onWarning = console.warn, strict = false, fsOps } = {}) {
  const inspected = await inspectWebuiWorkspaces(storageFile, { fsOps });
  if (inspected.ok) return inspected.document;
  if (strict) throw inspected.error;
  onWarning?.(warningMessage(storageFile, inspected.error));
  return normalizeWebuiWorkspaces({});
}

export async function readWebuiWorkspaces(storageFile = webuiWorkspacesFile(), options = {}) {
  return readWorkspaceDocument(storageFile, options);
}

export async function listWebuiWorkspaces(storageFile = webuiWorkspacesFile(), options = {}) {
  const document = await readWorkspaceDocument(storageFile, options);
  return document.workspaces.slice().reverse().map(workspaceMetadata).filter(Boolean);
}

export async function verifyWebuiWorkspaceSnapshot(storageFile, { id, expectedDigest }, options = {}) {
  const requestedId = boundedString(id, 128);
  if (!requestedId || typeof expectedDigest !== "string" || !expectedDigest) {
    return { verified: false, reason: "invalid_arguments", workspace: null, actualDigest: null };
  }
  const inspected = await inspectWebuiWorkspaces(storageFile, options);
  if (!inspected.ok) {
    return { verified: false, reason: inspected.errorCode, workspace: null, actualDigest: null, error: inspected.error };
  }
  const workspace = inspected.document.workspaces.find((item) => item.id === requestedId) || null;
  if (!workspace) {
    return { verified: false, reason: "missing", workspace: null, actualDigest: null };
  }
  const actualDigest = computeWorkspaceV1Digest(workspace);
  return {
    verified: actualDigest === expectedDigest,
    reason: actualDigest === expectedDigest ? null : "digest_mismatch",
    workspace,
    actualDigest,
  };
}

async function writeWorkspaceDocument(document, storageFile, writeOptions = {}) {
  const normalized = normalizeWebuiWorkspaces(document);
  await writeAtomicJson(storageFile, normalized, {
    maxBytes: WEBUI_WORKSPACES_MAX_BYTES,
    indent: 2,
    ...writeOptions,
  });
  return normalized;
}

async function mutateWorkspaces(updater, storageFile, { lockOptions, writeOptions } = {}) {
  return enqueueFileMutation(storageFile, () => withPrivateFileLock(storageFile, async () => {
    const { document } = await readWebuiWorkspacesStrict(storageFile, { fsOps: lockOptions?.fsOps });
    const result = await updater(document);
    if (result?.write !== false) {
      await writeWorkspaceDocument(document, storageFile, {
        ...(lockOptions?.fsOps ? { fsOps: lockOptions.fsOps } : {}),
        ...(lockOptions?.platform ? { platform: lockOptions.platform } : {}),
        ...(lockOptions?.sleep ? { sleep: lockOptions.sleep } : {}),
        ...writeOptions,
      });
    }
    return result?.data;
  }, lockOptions));
}

function automaticWorkspaceName(tabs, savedAt) {
  const cwd = tabs[0]?.cwd || "";
  const base = path.basename(cwd) || "workspace";
  return `${base} ${savedAt.slice(0, 10)}`.slice(0, 160);
}

function normalizedNewWorkspace({
  name,
  tabs,
  groups,
  activeTabId,
  savedAt = new Date().toISOString(),
  id = `ws-${randomUUID()}`,
  strictTabLimit = false,
}) {
  const rawTabs = Array.isArray(tabs) ? tabs : [];
  if (strictTabLimit && rawTabs.length > WEBUI_WORKSPACE_TAB_LIMIT) {
    throw workspaceStoreError(
      "WORKSPACE_V1_OVER_TAB_LIMIT",
      `v1 workspace files support at most ${WEBUI_WORKSPACE_TAB_LIMIT} tabs`,
    );
  }
  const seenTabIds = new Set();
  const normalizedTabs = rawTabs
    .slice(0, WEBUI_WORKSPACE_TAB_LIMIT)
    .map((item) => normalizeWorkspaceTabDescriptor(item, seenTabIds))
    .filter(Boolean);
  if (!normalizedTabs.length) {
    throw workspaceStoreError("WORKSPACE_EMPTY", "A workspace requires at least one tab");
  }
  const tabIds = new Set(normalizedTabs.map((tab) => tab.id));
  const normalizedName = boundedString(name, 160) || automaticWorkspaceName(normalizedTabs, savedAt);
  const resolvedId = normalizedId(id) || `ws-${randomUUID()}`;
  const resolvedSavedAt = normalizedSavedAt(savedAt) || new Date().toISOString();
  return {
    id: resolvedId,
    name: normalizedName,
    savedAt: resolvedSavedAt,
    activeTabId: tabIds.has(boundedString(activeTabId, 128)) ? boundedString(activeTabId, 128) : null,
    tabs: normalizedTabs,
    groups: normalizeWorkspaceGroups(groups, tabIds),
  };
}

export async function saveWebuiWorkspace({
  name,
  tabs,
  groups,
  activeTabId,
  overwrite = false,
  id,
  savedAt,
  allowEviction = true,
  strictTabLimit = false,
  maxWorkspaces = WEBUI_WORKSPACE_LIMIT,
  lockOptions,
  writeOptions,
} = {}, storageFile = webuiWorkspacesFile()) {
  return mutateWorkspaces((document) => {
    const resolvedSavedAt = savedAt || new Date().toISOString();
    const candidate = normalizedNewWorkspace({
      name,
      tabs,
      groups,
      activeTabId,
      savedAt: resolvedSavedAt,
      id,
      strictTabLimit,
    });
    const existingIndex = document.workspaces.findIndex((workspace) => workspace.name === candidate.name);
    if (existingIndex !== -1 && overwrite !== true) {
      throw workspaceStoreError("WORKSPACE_NAME_CONFLICT", "A workspace with that name already exists");
    }
    const existing = existingIndex === -1 ? null : document.workspaces[existingIndex];
    const workspace = existing ? { ...candidate, id: id || existing.id } : candidate;
    if (existingIndex === -1 && allowEviction === false && document.workspaces.length >= maxWorkspaces) {
      throw workspaceStoreError(
        "WORKSPACE_LIMIT_REACHED",
        `Workspace limit (${maxWorkspaces}) reached; delete or overwrite an existing named workspace`,
        { limit: maxWorkspaces },
      );
    }
    const evicted = [];
    if (existingIndex !== -1) document.workspaces.splice(existingIndex, 1);
    document.workspaces.push(workspace);
    document.workspaces.sort((left, right) => Date.parse(left.savedAt) - Date.parse(right.savedAt));
    while (document.workspaces.length > maxWorkspaces) {
      const removed = document.workspaces.shift();
      const metadata = workspaceMetadata(removed);
      if (metadata) evicted.push(metadata);
    }
    return {
      data: {
        workspace: workspaceMetadata(workspace),
        v1Digest: computeWorkspaceV1Digest(workspace),
        workspaces: document.workspaces.slice().reverse().map(workspaceMetadata).filter(Boolean),
        evicted,
      },
    };
  }, storageFile, { lockOptions, writeOptions });
}

export async function getWebuiWorkspace(id, storageFile = webuiWorkspacesFile(), options = {}) {
  const requestedId = boundedString(id, 128);
  if (!requestedId) return null;
  const document = await readWorkspaceDocument(storageFile, options);
  return document.workspaces.find((workspace) => workspace.id === requestedId) || null;
}

export async function deleteWebuiWorkspace(id, storageFile = webuiWorkspacesFile(), { lockOptions, writeOptions } = {}) {
  const requestedId = boundedString(id, 128);
  if (!requestedId) return null;
  return mutateWorkspaces((document) => {
    const index = document.workspaces.findIndex((workspace) => workspace.id === requestedId);
    if (index === -1) return { write: false, data: null };
    document.workspaces.splice(index, 1);
    return {
      data: {
        deletedId: requestedId,
        workspaces: document.workspaces.slice().reverse().map(workspaceMetadata).filter(Boolean),
      },
    };
  }, storageFile, { lockOptions, writeOptions });
}
