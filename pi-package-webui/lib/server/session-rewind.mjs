import { randomUUID } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { pathInside } from "../git-worktrees.mjs";
import {
  REWIND_CHECKPOINT_ENTRY_TYPE,
  foldersOverlap,
  isRewindCheckpoint,
  previewRewindFiles,
  requireRewindableWorktree,
  restoreRewindFiles,
} from "../rewind-checkpoints.mjs";

const REWIND_TIMEOUT_MS = 30_000;
const LISTED_PATH_LIMIT = 200;
const ATTACHMENTS_HEADER = "\n\nAttached files:\n";
const ATTACHMENT_LINE = /^- \d+\. (.+) \(([^\s(),]+), [^()]*\): (sent inline and saved at|saved at) (.+)$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const IMAGE_EXTENSIONS = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };
// Entries that only describe the session. A rewind may still go ahead when one
// of these was added after the dialog opened, because no conversation is lost.
const CONVERSATION_ENTRY_TYPES = new Set(["message", "custom_message", "compaction", "branch_summary"]);

// Server errors otherwise reach the browser with their stack.
const plainFailure = (error) => Object.assign(error, { userMessage: error.message });
const errorMessage = (error) => error?.message || String(error);

function messageText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.filter((part) => part?.type === "text").map((part) => String(part.text || "")).join("\n");
}

/** Read the attachment list that the composer adds to the end of a prompt. */
export function parseAttachedFiles(text) {
  const start = String(text || "").lastIndexOf(ATTACHMENTS_HEADER);
  if (start === -1) return [];
  const files = [];
  for (const line of text.slice(start + ATTACHMENTS_HEADER.length).split("\n")) {
    const match = line.match(ATTACHMENT_LINE);
    if (!match) break;
    files.push({ line, name: match[1], mimeType: match[2], inline: match[3].startsWith("sent inline"), path: match[4] });
  }
  return files;
}

/** Entries from the active leaf back to the first one. */
export function activeBranch(entries, leafId) {
  const byId = new Map(entries.map((entry) => [entry?.id, entry]));
  const branch = [];
  const seen = new Set();
  for (let id = leafId ?? null; id !== null && id !== undefined && !seen.has(id); ) {
    seen.add(id);
    const entry = byId.get(id);
    if (!entry) return null;
    branch.push(entry);
    id = entry.parentId;
  }
  return branch;
}

/** The checkpoint saved for this prompt, never one that belongs to an earlier turn. */
export function checkpointBefore(branch, entryId) {
  const start = branch.findIndex((entry) => entry.id === entryId);
  if (start === -1) return null;
  for (const entry of branch.slice(start + 1)) {
    if (entry.type === "custom" && entry.customType === REWIND_CHECKPOINT_ENTRY_TYPE) return entry.data;
    if (CONVERSATION_ENTRY_TYPES.has(entry.type)) return null;
  }
  return null;
}

/**
 * Rewinds an open thread to just before one of its user messages.
 *
 * The session tree lives in the agent process, so the agent makes the move.
 * This service owns the guards, the optional file restore and undoing that
 * restore when the session could not be moved.
 */
export function createSessionRewindService({
  agent,
  noSession,
  startCwd,
  uploadRoot,
  attachmentLimits,
  makeHttpError,
  currentSessionState,
  safeRpcResponse,
  sendWebuiHelperCommand,
  getOpenTabs,
  tabBusyReason,
  tabFileActivityReason,
  invalidateTabMessagesCache,
  onRewound,
  requestTimeoutMs,
  rewindTimeoutMs = REWIND_TIMEOUT_MS,
}) {
  async function readConversation(tab) {
    if (noSession) throw makeHttpError(400, "Rewinding needs saved sessions. Web UI was started with --no-session.");
    const state = await currentSessionState(tab);
    const response = await safeRpcResponse(tab, { type: "get_entries" }, requestTimeoutMs);
    if (response.success === false) throw makeHttpError(400, response.error || "The session entries could not be loaded.");
    const entries = Array.isArray(response.data?.entries) ? response.data.entries : [];
    let leafId = response.data?.leafId;
    if (leafId === undefined) {
      const tree = await safeRpcResponse(tab, { type: "get_tree" }, requestTimeoutMs);
      leafId = tree.success === false ? undefined : tree.data?.leafId;
    }
    const branch = leafId === undefined ? null : activeBranch(entries, leafId);
    if (!branch || typeof state.sessionId !== "string" || !state.sessionId) throw makeHttpError(409, "This agent version does not report the active conversation branch, so the thread cannot be rewound.");
    return { state, entries, branch, leafId: leafId ?? null, sessionId: state.sessionId };
  }

  function findUserEntry(conversation, { entryId, timestamp }) {
    const messages = conversation.branch.filter((entry) => entry.type === "message" && entry.message?.role === "user");
    let matches;
    if (entryId) matches = messages.filter((entry) => entry.id === entryId);
    else {
      if (!Number.isSafeInteger(timestamp)) throw makeHttpError(400, "A message entry ID or timestamp is required.");
      matches = messages.filter((entry) => entry.message.timestamp === timestamp);
    }
    if (matches.length !== 1) throw makeHttpError(409, "This message is no longer part of the active conversation. Reload the thread and try again.");
    return matches[0];
  }

  function busyReason(tab, state) {
    if (state.isStreaming || state.isCompacting) return "Wait for the current run or compaction to finish, then open this again.";
    if (Number(state.pendingMessageCount) > 0) return "Send or remove the queued messages first.";
    return tabBusyReason(tab);
  }

  async function fileRestoreBlocker(tab) {
    if (agent === "omp") return "File checkpoints are not available with OMP.";
    const activity = tabFileActivityReason(tab);
    if (activity) return activity;
    const root = await requireRewindableWorktree(tab.cwd);
    if (pathInside(root, await realpath(startCwd).catch(() => startCwd))) return "Files cannot be reverted in the folder Web UI was started in.";
    for (const other of getOpenTabs()) {
      if (other !== tab && await foldersOverlap(root, other.cwd)) return `“${other.title}” uses the same worktree, so its files cannot be reverted safely.`;
    }
    return "";
  }

  async function describeFiles(tab, conversation, entry, local) {
    const unavailable = (reason) => ({ available: false, reason });
    if (!local) return unavailable("Files can only be reverted from the computer that runs Web UI.");
    try {
      const blocker = await fileRestoreBlocker(tab);
      if (blocker) return unavailable(blocker);
      const checkpoint = checkpointBefore(conversation.branch, entry.id);
      if (!checkpoint) return unavailable("No file checkpoint was saved before this message.");
      if (typeof checkpoint.unavailable === "string") return unavailable(`No file checkpoint was saved before this message: ${checkpoint.unavailable}`);
      const preview = await previewRewindFiles({ cwd: tab.cwd, checkpoint, sessionId: conversation.sessionId });
      const list = (paths) => ({ count: paths.length, paths: paths.slice(0, LISTED_PATH_LIMIT) });
      return {
        available: true, checkpointId: checkpoint.id, token: preview.token, checkpointAt: checkpoint.createdAt,
        restored: list(preview.restored), deleted: list(preview.deleted), kept: list(preview.kept), stagedChanged: preview.stagedChanged,
      };
    } catch (error) {
      return unavailable(errorMessage(error));
    }
  }

  async function savedUpload(file) {
    const root = await realpath(uploadRoot).catch(() => "");
    const target = await realpath(file.path).catch(() => "");
    // The path comes from message text, so it may only name an upload.
    if (!root || !target || target === root || !pathInside(root, target)) return null;
    const info = await lstat(target);
    if (!info.isFile() || info.size === 0 || info.size > attachmentLimits.fileBytes) return null;
    return readFile(target);
  }

  function inlineImages(content) {
    if (!Array.isArray(content)) return [];
    return content.filter((part) => part?.type === "image").map((part) => {
      const mimeType = String(part.mimeType || "");
      const data = typeof part.data === "string" ? part.data : "";
      return { mimeType, data: IMAGE_EXTENSIONS[mimeType] && data.length % 4 === 0 && BASE64.test(data) ? data : "" };
    });
  }

  async function recoverAttachments(entry) {
    const listed = parseAttachedFiles(messageText(entry.message.content));
    const images = inlineImages(entry.message.content);
    const listedInline = listed.filter((file) => file.inline);
    const imagesMatchList = listedInline.length === images.length;
    const files = [];
    const missing = [];
    const recoveredLines = [];
    let totalBytes = 0;
    const add = (file) => {
      if (files.length >= attachmentLimits.files || totalBytes + file.size > attachmentLimits.totalBytes) return false;
      totalBytes += file.size;
      files.push(file);
      return true;
    };
    for (const file of listed) {
      const saved = await savedUpload(file).catch(() => null);
      const image = file.inline && imagesMatchList ? images[listedInline.indexOf(file)] : null;
      const data = saved ? saved.toString("base64") : image?.data;
      const recovered = Boolean(data) && add({ name: file.name, mimeType: saved ? file.mimeType : image.mimeType, size: Buffer.byteLength(data, "base64"), data });
      if (recovered) recoveredLines.push(file.line);
      else missing.push(file.name);
    }
    const unlisted = imagesMatchList ? [] : listedInline.length && !missing.length ? [] : images;
    for (const [index, image] of unlisted.entries()) {
      const name = `image-${index + 1}.${IMAGE_EXTENSIONS[image.mimeType] || "img"}`;
      if (!image.data || !add({ name, mimeType: image.mimeType, size: Buffer.byteLength(image.data, "base64"), data: image.data })) missing.push(name);
    }
    return { files, missing, recoveredLines };
  }

  /** What the dialog can offer for one message. Changes nothing. */
  async function preview(tab, target, { includeFiles = false, local = false } = {}) {
    const conversation = await readConversation(tab);
    const entry = findUserEntry(conversation, target);
    const reason = busyReason(tab, conversation.state);
    return {
      entryId: entry.id, sessionId: conversation.sessionId, leafId: conversation.leafId,
      session: reason ? { available: false, reason } : { available: true },
      ...(includeFiles ? { files: reason ? { available: false, reason } : await describeFiles(tab, conversation, entry, local) } : {}),
    };
  }

  /** Load a message's original attachments, so the browser holds them before anything changes. */
  async function attachments(tab, { entryId, sessionId }) {
    const conversation = await readConversation(tab);
    if (conversation.sessionId !== sessionId) throw makeHttpError(409, "This thread now shows another session. Reload it and try again.");
    return recoverAttachments(findUserEntry(conversation, { entryId }));
  }

  function assertSameConversation(conversation, body) {
    if (conversation.sessionId !== body.sessionId) throw makeHttpError(409, "This thread now shows another session. Reload it and try again.");
    const expectedLeafId = body.leafId ?? null;
    if (conversation.leafId === expectedLeafId) return;
    const position = conversation.branch.findIndex((entry) => entry.id === expectedLeafId);
    if (position === -1 || conversation.branch.slice(0, position).some((entry) => CONVERSATION_ENTRY_TYPES.has(entry.type))) {
      throw makeHttpError(409, "The conversation changed since you opened this dialog. Close it, check the thread and try again.");
    }
  }

  /** After a failed or unanswered request, find out what the agent really did. */
  async function settleOutcome(tab, conversation, entryId, requestId) {
    try {
      const status = await sendWebuiHelperCommand(tab, "session-rewind-status", { requestId });
      if (status.state === "running") return "unknown";
      const now = await readConversation(tab);
      if (now.sessionId !== conversation.sessionId) return "unknown";
      return now.branch.some((entry) => entry.id === entryId) ? "unchanged" : "rewound";
    } catch {
      return "unknown";
    }
  }

  async function moveSession(tab, conversation, entry, restored) {
    const requestId = randomUUID();
    try {
      return await sendWebuiHelperCommand(tab, "session-rewind", {
        requestId, entryId: entry.id, sessionId: conversation.sessionId, leafId: conversation.leafId,
        expiresAt: Date.now() + rewindTimeoutMs / 2, backupRef: restored?.backupRef,
      }, rewindTimeoutMs);
    } catch (error) {
      const outcome = await settleOutcome(tab, conversation, entry.id, requestId);
      if (outcome === "rewound") return { rewound: true, durable: true };
      const reason = errorMessage(error);
      if (outcome === "unknown") {
        const files = restored ? ` Your files were already reverted; their previous state is saved as ${restored.backupRef}.` : "";
        throw plainFailure(makeHttpError(502, `The agent did not confirm the rewind, so it may still happen. Reload the thread to see its state.${files} (${reason})`));
      }
      if (restored) {
        try {
          await restored.rollback();
        } catch (rollbackError) {
          throw plainFailure(makeHttpError(500, `The conversation was not rewound: ${reason} ${errorMessage(rollbackError)}`));
        }
      }
      throw makeHttpError(409, `${reason}${restored ? " Your files were put back as they were." : ""}`);
    }
  }

  async function rewind(tab, body, { local = false } = {}) {
    if (body.files !== "keep" && body.files !== "revert") throw makeHttpError(400, "files must be keep or revert");
    if (typeof body.entryId !== "string" || !body.entryId || typeof body.sessionId !== "string" || !body.sessionId) throw makeHttpError(400, "entryId and sessionId are required");
    const revert = body.files === "revert";
    if (revert && !local) throw makeHttpError(403, "Files can only be reverted from the computer that runs Web UI.");

    const conversation = await readConversation(tab);
    assertSameConversation(conversation, body);
    const entry = findUserEntry(conversation, { entryId: body.entryId });
    const reason = busyReason(tab, conversation.state);
    if (reason) throw makeHttpError(409, reason);

    let restored = null;
    if (revert) {
      try {
        const blocker = await fileRestoreBlocker(tab);
        if (blocker) throw new Error(blocker);
        const checkpoint = checkpointBefore(conversation.branch, entry.id);
        if (!isRewindCheckpoint(checkpoint) || checkpoint.id !== body.checkpointId) throw new Error("The file checkpoint for this message is no longer available. Close this dialog and try again.");
        restored = await restoreRewindFiles({ cwd: tab.cwd, checkpoint, sessionId: conversation.sessionId, token: String(body.token || "") });
      } catch (error) {
        throw makeHttpError(409, errorMessage(error));
      }
    }

    invalidateTabMessagesCache(tab);
    const moved = await moveSession(tab, conversation, entry, restored);
    invalidateTabMessagesCache(tab);
    await onRewound(tab);
    return {
      entryId: entry.id, sessionId: conversation.sessionId, durable: moved.durable !== false,
      files: restored ? { reverted: true, restored: restored.restored, deleted: restored.deleted, kept: restored.kept.length, backupRef: restored.backupRef } : { reverted: false },
    };
  }

  return { preview, attachments, rewind };
}
