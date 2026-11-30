/**
 * Trusted extension loaded into each OMP workflow task process (`omp --mode acp --trusted-extension`).
 *
 * It installs the workflow policy guard and relays exact per-assistant accounting to the parent over a
 * private channel the parent created when it spawned this process: fd 3 carries newline-delimited
 * frames to the parent and fd 4 carries one acknowledgement per frame back. ACP alone reports usage only
 * at the end of a prompt and maps provider errors to `end_turn`, so the parent cannot enforce the
 * per-assistant token and turn limits without this relay.
 *
 * Every frame waits for its acknowledgement for at most ACK_TIMEOUT_MS. A missing, malformed, foreign or
 * late acknowledgement breaks the channel; a broken channel aborts the current prompt and blocks every
 * later tool call, so a stalled or lost parent cannot let the task continue unaccounted.
 */
import fs from "node:fs";
import net from "node:net";
import workflowOmpToolGuard from "./omp-tool-guard.ts";
import workflowSubprocessPolicyGuard from "./subprocess-policy-guard.ts";
import {
  OMP_TASK_ACK_TIMEOUT_MS,
  OMP_TASK_CHANNEL_ENV,
  OMP_TASK_MAX_ACK_BYTES,
  OMP_TASK_MAX_TOTAL_BYTES,
  frameLimitBytes,
  parseChannelSpec,
  textFromAssistant,
  usageFields,
  type OmpTaskAck,
} from "./omp-task-protocol.ts";

type Pending = { seq: number; resolve: (ack: OmpTaskAck | undefined) => void; timer: ReturnType<typeof setTimeout> };

export default function workflowOmpTaskExtension(pi: any) {
  // Mirrors the Pi path: the shared policy guard loads only when the workflow supplied a policy. The OMP
  // refusals always load, because OMP tools reach URLs and background processes that Pi tools cannot.
  const policyJson = process.env.PI_WORKFLOW_AGENT_POLICY;
  if (policyJson) workflowSubprocessPolicyGuard(pi);
  workflowOmpToolGuard(pi, policyJson ? String(JSON.parse(policyJson).root) : undefined);

  const spec = parseChannelSpec(process.env[OMP_TASK_CHANNEL_ENV]);
  let broken: string | undefined = "error" in spec ? spec.error : undefined;
  let writer: net.Socket | undefined;
  let ackBuffer = "";
  let seq = 0;
  let sentBytes = 0;
  let chain: Promise<unknown> = Promise.resolve();
  let pending: Pending | undefined;
  let lastCtx: any;
  let ackEnded = false;
  let pendingAssistant: { id: number; key: unknown; stopReason: unknown; usage: string } | undefined;
  let messageIds = 0;
  let assistantCount = 0;
  let endOnlyCount = 0;
  let matchedEnds = 0;

  const abortCurrent = () => {
    try { lastCtx?.abort?.(); } catch { /* the guard below still blocks every later tool call */ }
  };
  const breakChannel = (why: string) => {
    if (!broken) {
      broken = why;
      // Best effort: name the fault for the parent. The parent fails closed on the closed channel either way.
      try { if (writer && !writer.destroyed && !("error" in spec)) writer.write(`${JSON.stringify({ v: 1, nonce: spec.nonce, pid: process.pid, seq: seq + 1, kind: "fault", why })}\n`); } catch { /* channel already gone */ }
    }
    if (pending) {
      clearTimeout(pending.timer);
      const settle = pending.resolve;
      pending = undefined;
      settle(undefined);
    }
    try { writer?.end(); setTimeout(() => writer?.destroy(), 100).unref?.(); } catch { /* already closed */ }
    abortCurrent();
  };

  if (!("error" in spec)) {
    try {
      writer = new net.Socket({ fd: 3, readable: false, writable: true });
      writer.on("error", (error: NodeJS.ErrnoException) => breakChannel(`channel write failed: ${error.code ?? error.message}`));
      writer.on("close", () => breakChannel("channel closed by parent"));
      const reader = fs.createReadStream("", { fd: 4, highWaterMark: 1024, autoClose: true });
      reader.on("data", (chunk: string | Buffer) => {
        ackBuffer += chunk.toString();
        if (ackBuffer.length > OMP_TASK_MAX_ACK_BYTES * 4) return breakChannel("acknowledgement stream overflow");
        let newline: number;
        while ((newline = ackBuffer.indexOf("\n")) >= 0) {
          const line = ackBuffer.slice(0, newline);
          ackBuffer = ackBuffer.slice(newline + 1);
          let ack: OmpTaskAck;
          try { ack = JSON.parse(line); } catch { return breakChannel("malformed acknowledgement"); }
          if (!pending || typeof ack?.seq !== "number" || ack.seq !== pending.seq || ack.nonce !== spec.nonce) {
            return breakChannel("unexpected acknowledgement");
          }
          clearTimeout(pending.timer);
          const settle = pending.resolve;
          pending = undefined;
          settle(ack);
        }
      });
      reader.on("error", (error: NodeJS.ErrnoException) => breakChannel(`channel read failed: ${error.code ?? error.message}`));
      // The parent closes the acknowledgement stream when the prompt is complete; only a frame still waiting
      // for its acknowledgement, or a later frame, makes that a fault.
      reader.on("end", () => {
        ackEnded = true;
        if (pending) breakChannel("acknowledgement stream ended");
      });
    } catch (error) {
      breakChannel(`channel open failed: ${(error as Error).message}`);
    }
  }

  /** Sends one frame and waits for its acknowledgement. Resolves undefined when the channel is broken. */
  const send = (kind: string, fields: Record<string, unknown>): Promise<OmpTaskAck | undefined> => {
    const next = chain.then(() => new Promise<OmpTaskAck | undefined>((resolve) => {
      if (ackEnded) breakChannel("frame sent after the parent closed the channel");
      if (broken || !writer || "error" in spec) return resolve(undefined);
      const frameSeq = seq + 1;
      const line = `${JSON.stringify({ v: 1, nonce: spec.nonce, pid: process.pid, seq: frameSeq, kind, ...fields })}\n`;
      const bytes = Buffer.byteLength(line);
      if (bytes > frameLimitBytes(spec.outputCapBytes)) { breakChannel("frame exceeds limit"); return resolve(undefined); }
      if (sentBytes + bytes > OMP_TASK_MAX_TOTAL_BYTES) { breakChannel("channel byte budget exhausted"); return resolve(undefined); }
      seq = frameSeq;
      sentBytes += bytes;
      pending = { seq: frameSeq, resolve, timer: setTimeout(() => breakChannel("acknowledgement timed out"), OMP_TASK_ACK_TIMEOUT_MS) };
      writer.write(line);
    }));
    chain = next;
    return next;
  };

  const assistantFields = (message: any) => ({
    key: typeof message?.timestamp === "number" || typeof message?.timestamp === "string" ? message.timestamp : null,
    provider: typeof message?.provider === "string" ? message.provider : null,
    model: typeof message?.model === "string" ? message.model : null,
    stopReason: typeof message?.stopReason === "string" ? message.stopReason : null,
    usage: usageFields(message?.usage),
    errorMessage: typeof message?.errorMessage === "string" && message.errorMessage ? message.errorMessage.slice(0, 4096) : null,
    toolCalls: Array.isArray(message?.content) ? message.content.filter((block: any) => block?.type === "toolCall").length : 0,
    text: textFromAssistant(message, spec && !("error" in spec) ? spec.outputCapBytes : 0),
  });

  pi.on("tool_call", () => (broken ? { block: true, reason: `Workflow task telemetry is unavailable: ${broken}.` } : undefined));

  pi.on("session_start", async (_event: any, ctx: any) => {
    lastCtx = ctx;
    const model = ctx?.model ? `${ctx.model.provider}/${ctx.model.id}` : null;
    let activeTools: unknown = null;
    try { activeTools = pi.getActiveTools(); } catch { activeTools = null; }
    await send("hello", { session: String(ctx?.sessionManager?.getSessionId?.() ?? ""), model, activeTools });
  });

  pi.on("agent_start", async (_event: any, ctx: any) => {
    lastCtx = ctx;
    if (broken) return abortCurrent();
    await send("agent_start", {});
  });

  pi.on("before_provider_request", (_event: any, ctx: any) => {
    lastCtx = ctx;
    if (broken) abortCurrent();
    return undefined;
  });

  // Awaited by the host before tool dispatch: the parent's acknowledgement decides whether the task may continue.
  pi.on("assistant_message", async (event: any, ctx: any) => {
    lastCtx = ctx;
    const message = event?.message;
    if (pendingAssistant) breakChannel("assistant message arrived before the previous message ended");
    const fields = assistantFields(message);
    assistantCount += 1;
    const id = ++messageIds;
    pendingAssistant = { id, key: fields.key, stopReason: fields.stopReason, usage: JSON.stringify(fields.usage) };
    const ack = await send("assistant", { id, source: "assistant_message", ...fields });
    if (!ack || ack.stop) abortCurrent();
    return undefined;
  });

  // Notification only. Aborted messages reach only this event, so it completes the per-assistant record.
  pi.on("message_end", async (event: any, ctx: any) => {
    lastCtx = ctx;
    const message = event?.message;
    if (message?.role !== "assistant") return;
    const fields = assistantFields(message);
    if (pendingAssistant) {
      const expected = pendingAssistant;
      pendingAssistant = undefined;
      if (expected.key !== fields.key || expected.stopReason !== fields.stopReason || expected.usage !== JSON.stringify(fields.usage)) {
        return breakChannel("message_end does not match its assistant_message");
      }
      matchedEnds += 1;
      await send("assistant_end", { id: expected.id, key: fields.key, stopReason: fields.stopReason });
      return;
    }
    endOnlyCount += 1;
    const id = ++messageIds;
    await send("assistant", { id, source: "message_end", ...fields });
  });

  pi.on("tool_execution_start", async (event: any) => {
    await send("event", { eventType: "tool_execution_start", toolName: String(event?.toolName ?? "") });
  });
  pi.on("tool_execution_end", async (event: any) => {
    const content = Array.isArray(event?.result?.content) ? event.result.content : [];
    const text = content
      .filter((part: any) => part?.type === "text" && typeof part.text === "string")
      .map((part: any) => part.text)
      .join("\n\n")
      .slice(0, 2048);
    await send("event", { eventType: "tool_execution_end", toolName: String(event?.toolName ?? ""), isError: event?.isError === true, text });
  });

  pi.on("agent_end", async () => {
    await send("agent_end", { assistants: assistantCount, endOnly: endOnlyCount, matchedEnds, broken: broken ?? null });
  });
}
