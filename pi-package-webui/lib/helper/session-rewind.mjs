import { REWIND_CHECKPOINT_ENTRY_TYPE, REWIND_CHECKPOINT_VERSION, captureRewindCheckpoint, recordSessionPresence } from "../rewind-checkpoints.mjs";
import { supportsRewindFileMetadata } from "../rewind-file-metadata.mjs";

const REWIND_MARKER_ENTRY_TYPE = "webui-rewind";

function sameLeaf(left, right) {
  return (left ?? null) === (right ?? null);
}

/**
 * Agent-side half of "Edit & retry from here > This session".
 *
 * Moves the open session back to just before a user message, and saves a file
 * checkpoint before each prompt sent from a linked Git worktree.
 */
export function createSessionRewind(pi, runtime = {}) {
  const checkpointsSupported = runtime.host !== "omp" && supportsRewindFileMetadata();
  let checkpointsDisabledReason = "";
  let lastRequest = null;

  function persistedSessionId(ctx) {
    return ctx?.sessionManager?.getSessionFile?.() ? ctx.sessionManager.getSessionId() : "";
  }

  async function recordPresence(ctx, open) {
    if (!checkpointsSupported) return;
    const sessionId = persistedSessionId(ctx);
    if (!sessionId) return;
    // Best effort: a failed record must never stop a session from opening.
    await recordSessionPresence({ cwd: ctx.cwd, sessionId, open }).catch(() => {});
  }

  /** Runs before the user message is stored, so the entry lands on its parent chain. */
  async function handleBeforeAgentStart(ctx) {
    if (!checkpointsSupported) return;
    const sessionId = persistedSessionId(ctx);
    if (!sessionId) return;
    let data;
    try {
      if (checkpointsDisabledReason) data = { version: REWIND_CHECKPOINT_VERSION, unavailable: checkpointsDisabledReason };
      else data = await captureRewindCheckpoint({ cwd: ctx.cwd, sessionId });
    } catch (error) {
      if (error?.code === "REWIND_MAIN_WORKTREE" || error?.code === "REWIND_NOT_WORKTREE") return;
      const reason = error instanceof Error ? error.message : String(error);
      // Do not make every later prompt wait for a snapshot that cannot finish.
      if (error?.code === "REWIND_TIMEOUT") checkpointsDisabledReason = reason;
      data = { version: REWIND_CHECKPOINT_VERSION, unavailable: reason.slice(0, 500) };
    }
    try {
      pi.appendEntry(REWIND_CHECKPOINT_ENTRY_TYPE, data);
    } catch {
      // The prompt matters more than its checkpoint; the dialog will show none.
    }
  }

  async function performRewind(payload, ctx) {
    const manager = ctx.sessionManager;
    const entryId = String(payload.entryId || "");
    if (!(Date.now() <= Number(payload.expiresAt))) throw new Error("The rewind request expired before the agent could start it.");
    if (manager.getSessionId() !== payload.sessionId) throw new Error("This thread now shows another session. Reload it and try again.");
    if (!ctx.isIdle() || ctx.hasPendingMessages?.()) throw new Error("Wait for the current run and queued messages to finish before rewinding.");
    if (!sameLeaf(manager.getLeafId(), payload.leafId)) throw new Error("The conversation changed. Close this dialog, check the thread and try again.");
    const entry = manager.getEntry(entryId);
    if (entry?.type !== "message" || entry.message?.role !== "user") throw new Error("Only a saved user message can be rewound.");
    const onActiveBranch = () => manager.getBranch().some((item) => item.id === entryId);
    if (!onActiveBranch()) throw new Error("This message is no longer part of the active conversation.");

    const previousLeafId = manager.getLeafId();
    const result = await ctx.navigateTree(entryId, { summarize: false });
    if (result?.cancelled) throw new Error("An extension cancelled the rewind. The conversation did not change.");
    if (onActiveBranch()) throw new Error("The agent did not rewind the conversation.");

    // Moving back is an in-memory change. A reopened session continues from the
    // last entry in its file, so an entry at the new position makes it durable.
    let durable = true;
    try {
      pi.appendEntry(REWIND_MARKER_ENTRY_TYPE, { version: 1, requestId: payload.requestId, targetEntryId: entryId, previousLeafId, ...(payload.backupRef ? { backupRef: payload.backupRef } : {}) });
    } catch {
      durable = false;
    }
    return { rewound: true, durable, previousLeafId, leafId: manager.getLeafId() ?? null };
  }

  async function rewind(payload, ctx) {
    const requestId = String(payload?.requestId || "");
    if (!requestId) throw new Error("A rewind needs a request ID.");
    if (lastRequest?.state === "running") throw new Error("Another rewind is still running.");
    const request = lastRequest = { requestId, state: "running" };
    try {
      const result = await performRewind({ ...payload, requestId }, ctx);
      request.state = "done";
      return result;
    } catch (error) {
      request.state = "failed";
      throw error;
    }
  }

  /** Lets the server settle a request whose answer it never received. */
  function rewindStatus(payload) {
    return { state: lastRequest?.requestId === String(payload?.requestId || "") ? lastRequest.state : "unknown" };
  }

  return {
    handleSessionStart: (ctx) => recordPresence(ctx, true),
    handleShutdown: (ctx) => recordPresence(ctx, false),
    handleBeforeAgentStart,
    rewind,
    rewindStatus,
  };
}
