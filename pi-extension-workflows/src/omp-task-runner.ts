/**
 * Runs one workflow task as a separate stock OMP process in ACP mode.
 *
 * The task process loads only the trusted workflow task extension (policy guard plus the private
 * telemetry relay), never ambient extensions or MCP servers, and keeps the authored model. ACP carries
 * the prompt and cancellation. The private channel (fd 3/4, see omp-task-protocol.ts) carries one record
 * per assistant message, which feeds the same per-assistant usage and budget rules as the Pi JSON path.
 *
 * Any missing, malformed or inconsistent channel evidence fails the task; usage is never assumed to be
 * zero. Explicit cancellation, budget stops, provider errors and telemetry faults stay distinct results.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync, readdirSync, readlinkSync, rmSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  OMP_TASK_CHANNEL_ENV,
  OMP_TASK_MAX_TOTAL_BYTES,
  formatChannelSpec,
  frameLimitBytes,
} from "./omp-task-protocol.ts";
import type { TaskContext, TaskResult, WorkflowTask, WorkflowUsage } from "./types.ts";

export const OMP_TASK_EXTENSION_PATH = fileURLToPath(new URL("./omp-task-extension.ts", import.meta.url));

const ACP_LINE_LIMIT_BYTES = 16 * 1024 * 1024;
const HANDSHAKE_TIMEOUT_MS = 30_000;
const HELLO_AFTER_SESSION_MS = 5000;

type ProcessIdentity = { pid: number; parent: number; started: string };

/** Linux start ticks distinguish an owned process from a later reuse of its PID. */
function linuxProcess(pid: number): ProcessIdentity | undefined {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    if (!/^\d+$/.test(fields[19] ?? "")) return undefined;
    return { pid, parent: Number(fields[1]), started: fields[19] };
  } catch { return undefined; } // A process may exit while its metadata is being read.
}

/**
 * OMP's shell detaches external commands into separate sessions. Remember their identities before the
 * task exits, so cancellation can reach them after reparenting and their inherited pipes cannot keep
 * `close` pending forever. Arguments are checked only for same-executable descendants, to leave
 * OMP's shared daemon alone; no arguments or environment values are retained or logged.
 */
function linuxTaskProcesses(root: number) {
  const initial = linuxProcess(root);
  if (!initial) throw new Error("the task process identity is not visible in /proc");
  const executable = readlinkSync(`/proc/${root}/exe`);
  const owned = new Map<number, ProcessIdentity>([[root, initial]]);
  const shared = new Map<number, string>();
  const isSharedDaemon = (p: ProcessIdentity) => {
    if (shared.get(p.pid) === p.started) return true;
    try {
      if (readlinkSync(`/proc/${p.pid}/exe`) !== executable) return false;
      // Stock 19.2.1 starts one per-user daemon with this exact selector. It may serve other sessions.
      return readFileSync(`/proc/${p.pid}/cmdline`, "utf8").split("\0", 3)[1] === "__omp_worker_daemon";
    } catch { return false; }
  };
  const capture = () => {
    const processes = new Map<number, ProcessIdentity>();
    for (const entry of readdirSync("/proc")) {
      if (!/^\d+$/.test(entry)) continue;
      const value = linuxProcess(Number(entry));
      if (value) processes.set(value.pid, value);
    }
    for (const p of processes.values()) {
      if (p.pid !== root && (owned.has(p.pid) || owned.has(p.parent)) && isSharedDaemon(p)) shared.set(p.pid, p.started);
    }
    const excluded = new Set([...shared].filter(([pid, started]) => processes.get(pid)?.started === started).map(([pid]) => pid));
    let changed: boolean;
    do {
      changed = false;
      for (const p of processes.values()) if (!excluded.has(p.pid) && excluded.has(p.parent)) { excluded.add(p.pid); changed = true; }
    } while (changed);
    for (const pid of excluded) owned.delete(pid);
    const live = new Set([...owned.values()].filter((p) => processes.get(p.pid)?.started === p.started).map((p) => p.pid));
    let added: boolean;
    do {
      added = false;
      for (const p of processes.values()) {
        if (!excluded.has(p.pid) && !live.has(p.pid) && live.has(p.parent)) {
          if (isSharedDaemon(p)) { shared.set(p.pid, p.started); excluded.add(p.pid); continue; }
          owned.set(p.pid, p);
          live.add(p.pid);
          added = true;
        }
      }
    } while (added);
  };
  const rootAlive = () => linuxProcess(root)?.started === initial.started;
  const hasDescendants = () => [...owned.values()].some((p) => p.pid !== root && linuxProcess(p.pid)?.started === p.started);
  const signal = (value: NodeJS.Signals) => {
    for (const p of [...owned.values()].reverse()) {
      if (p.pid === root || linuxProcess(p.pid)?.started !== p.started) continue;
      try { process.kill(p.pid, value); } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
      }
    }
  };
  capture();
  return { capture, rootAlive, hasDescendants, signal };
}

/** Pi tool names mapped to OMP built-ins with the same meaning. */
const OMP_TOOL_FOR_PI_TOOL: Record<string, string> = {
  read: "read",
  grep: "grep",
  find: "glob",
  write: "write",
  edit: "edit",
  bash: "bash",
  web_search: "web_search",
};

export type OmpBudgetStop = {
  type: "workflow_agent_budget_stop";
  reason: "max_tokens" | "max_turns";
  limit: number;
  observedTokens: number;
  turns: number;
};

export type OmpAccounting = {
  addUsage(target: WorkflowUsage, message: { usage?: Record<string, unknown>; stopReason?: string; errorMessage?: string }): void;
  budgetStop(usage: WorkflowUsage, context: TaskContext, message: { stopReason?: string; errorMessage?: string }): OmpBudgetStop | undefined;
};

export type OmpTaskRunOptions = {
  command: string;
  argsPrefix?: string[];
  tools: string[];
  outputCapBytes: number;
  terminationGraceMs: number;
  accounting: OmpAccounting;
  emit: (type: "start" | "event" | "stderr" | "exit" | "stdout", fields: Record<string, unknown>) => void;
  summaryLines: (event: any) => string[];
  display?: (command: string, args: string[]) => string;
  truncate: (text: string, cap: number) => string;
  /** Extra environment for test fixtures only; production passes the parent's environment unchanged. */
  env?: NodeJS.ProcessEnv;
  /** Test seam: receives the spawned task process (fault-injection fixtures only). */
  onSpawn?: (proc: ChildProcess) => void;
};

/**
 * Maps the task's Pi tool list to OMP tools. Pi `ls` is served by OMP `read`, which lists directories,
 * so it is accepted only when `read` is also granted; no other tool is renamed or dropped.
 */
export function mapToolsForOmp(tools: string[]): { tools: string[] } | { error: string } {
  const mapped = new Set<string>();
  for (const tool of tools) {
    if (tool === "ls") {
      if (!tools.includes("read")) return { error: "Pi tool 'ls' has no separate OMP tool; grant 'read' to list directories under OMP." };
      continue;
    }
    const target = OMP_TOOL_FOR_PI_TOOL[tool];
    if (!target) return { error: `Pi tool '${tool}' is not supported for OMP workflow tasks.` };
    mapped.add(target);
  }
  return { tools: [...mapped] };
}

function modelMatches(authored: string, reported: unknown): boolean {
  if (typeof reported !== "string") return false;
  if (authored.includes("/")) return reported === authored;
  return reported.slice(reported.indexOf("/") + 1) === authored;
}

function sameSet(left: unknown, right: string[]): boolean {
  if (!Array.isArray(left)) return false;
  const a = [...new Set(left.map(String))].sort();
  const b = [...new Set(right)].sort();
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/** The usage fields the existing per-assistant formula reads. */
const ACCOUNTED_USAGE_FIELDS = ["input", "output", "cacheRead", "cacheWrite", "totalTokens", "cost"] as const;

/**
 * Whether one assistant record carries every field the accounting formula reads as a finite, non-negative
 * number. The formula itself treats an absent field as zero, which is right for Pi's JSON events but would
 * invent usage here: a missing or malformed field on the private channel is broken evidence, not zero.
 * Explicit zeros (aborted and provider-error messages) are complete.
 */
export function completeUsage(usage: unknown): usage is { [K in (typeof ACCOUNTED_USAGE_FIELDS)[number]]: number } {
  if (!usage || typeof usage !== "object") return false;
  return ACCOUNTED_USAGE_FIELDS.every((field) => {
    const value = (usage as Record<string, unknown>)[field];
    return typeof value === "number" && Number.isFinite(value) && value >= 0;
  });
}

/**
 * Runs one task process and resolves after it and its process group have exited.
 *
 * ACP mode always persists its session and ignores `--no-session`, so each task gets a private session
 * directory that is removed afterwards, matching the Pi path's `--no-session`.
 */
export async function runOmpAcpTask(task: WorkflowTask, context: TaskContext, cwd: string, options: OmpTaskRunOptions): Promise<TaskResult> {
  const sessionDir = await mkdtemp(path.join(os.tmpdir(), "pi-workflow-omp-session-"));
  liveSessionDirs.add(sessionDir);
  ensureExitCleanup();
  try {
    return await runInSessionDir(task, context, cwd, options, sessionDir);
  } finally {
    await rm(sessionDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
    liveSessionDirs.delete(sessionDir);
  }
}

// A host that exits while a task is still being cancelled never reaches the `finally` above, and
// the session directory holds the task's conversation. Remove what is left when the host exits.
const liveSessionDirs = new Set<string>();
let exitCleanupInstalled = false;
function ensureExitCleanup(): void {
  if (exitCleanupInstalled) return;
  exitCleanupInstalled = true;
  process.once("exit", () => {
    for (const dir of liveSessionDirs) {
      try { rmSync(dir, { recursive: true, force: true }); } catch { /* best effort while exiting */ }
    }
  });
}

async function runInSessionDir(task: WorkflowTask, context: TaskContext, cwd: string, options: OmpTaskRunOptions, sessionDir: string): Promise<TaskResult> {
  const nonce = randomBytes(16).toString("hex");
  const args = [...(options.argsPrefix ?? []), "--mode", "acp", "--trusted-extension", OMP_TASK_EXTENSION_PATH, "--session-dir", sessionDir];
  if (task.model) args.push("--model", task.model);
  args.push("--tools", options.tools.join(","));

  const env: NodeJS.ProcessEnv = {
    ...(options.env ?? process.env),
    PI_AUTO_QA: "0",
    // The replace edit variant names its one target in `path`; the task guard accepts only that shape.
    PI_EDIT_VARIANT: "replace",
    [OMP_TASK_CHANNEL_ENV]: formatChannelSpec(nonce, options.outputCapBytes),
  };
  // Same policy as the Pi path, with tool names as OMP reports them. Without a policy the Pi path runs
  // unguarded too; the task extension then applies only its OMP-specific refusals.
  if (context.agentPolicy) env.PI_WORKFLOW_AGENT_POLICY = JSON.stringify({ ...context.agentPolicy, allowedTools: options.tools });
  else delete env.PI_WORKFLOW_AGENT_POLICY;

  const outputs: string[] = [];
  const rawEvents: unknown[] = [];
  const usage: WorkflowUsage = {};
  let stderr = "";
  let errorMessage: string | undefined;
  let lastStopReason: string | undefined;
  let aborted = false;
  let budgetStop: OmpBudgetStop | undefined;
  let fault: string | undefined;
  let promptResult: { stopReason?: unknown } | undefined;
  let promptSettled = false;
  let hello: any;
  let sessionId: string | undefined;
  let agentEnd: any;
  const assistants = new Map<number, { source: string; key: unknown; stopReason: unknown; ended: boolean }>();
  let frameSeq = 0;
  let frameBytes = 0;

  options.emit("start", { command: options.display ? options.display(options.command, args) : [options.command, ...args].join(" "), cwd });

  const useProcessGroup = process.platform !== "win32";
  const proc: ChildProcess = spawn(options.command, args, {
    cwd,
    shell: false,
    detached: useProcessGroup,
    stdio: ["pipe", "pipe", "pipe", "pipe", "pipe"],
    env,
  });
  const frames = proc.stdio[3] as NodeJS.ReadableStream | null;
  const acks = proc.stdio[4] as NodeJS.WritableStream | null;

  let forceKillTimer: ReturnType<typeof setTimeout> | undefined;
  let exitWaitTimer: ReturnType<typeof setTimeout> | undefined;
  let processMonitor: ReturnType<typeof setInterval> | undefined;
  let ownedProcesses: ReturnType<typeof linuxTaskProcesses> | undefined;
  let processMonitorError: string | undefined;
  if (process.platform === "linux" && proc.pid) {
    try { ownedProcesses = linuxTaskProcesses(proc.pid); } catch (error) { processMonitorError = String(error); }
  }
  let closed = false;

  const signalProcessTree = (signal: NodeJS.Signals) => {
    try { ownedProcesses?.capture(); } catch (error) {
      options.emit("stderr", { line: `failed to refresh owned task processes: ${String(error)}` });
    }
    try { ownedProcesses?.signal(signal); } catch (error) {
      options.emit("stderr", { line: `failed to send ${signal} to owned descendants: ${String(error)}` });
    }
    try {
      if (ownedProcesses && !ownedProcesses.rootAlive()) return;
      if (useProcessGroup && proc.pid) process.kill(-proc.pid, signal);
      else proc.kill(signal);
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== "ESRCH") options.emit("stderr", { line: `failed to send ${signal}: ${(error as Error).message}` });
    }
  };

  /** Owned termination: SIGTERM the task's process group now, then SIGKILL it after the grace period. */
  const terminate = () => {
    if (closed || forceKillTimer) return;
    signalProcessTree("SIGTERM");
    forceKillTimer = setTimeout(() => signalProcessTree("SIGKILL"), options.terminationGraceMs);
  };

  const failClosed = (why: string) => {
    if (!fault && !aborted && !budgetStop) {
      fault = why;
      options.emit("event", { eventType: "workflow_agent_telemetry_fault", line: `task telemetry failed: ${why}` });
    }
    terminate();
  };

  // ---- ACP client ----------------------------------------------------------------------------
  let nextRequestId = 1;
  const waiting = new Map<number, (message: any) => void>();
  const sendAcp = (message: Record<string, unknown>) => {
    try { proc.stdin?.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`); } catch { /* close handler reports the exit */ }
  };
  const request = (method: string, params: unknown): Promise<any> => {
    const id = nextRequestId++;
    return new Promise((resolve) => {
      waiting.set(id, resolve);
      sendAcp({ id, method, params });
    });
  };
  /**
   * OMP asks its ACP client before running gated tools (bash, edit). Pi has no such gate: the workflow
   * policy guard, which OMP runs first, is the authority. So a request is allowed once when it belongs to
   * this task's session, the task is still running, and the gated tool (`bash` for shell requests,
   * otherwise `edit`) was granted.
   * Everything else is cancelled, and nothing is ever remembered.
   */
  const answerPermission = (params: any): { outcome: "cancelled" } | { outcome: "selected"; optionId: string } => {
    const offered = Array.isArray(params?.options) && params.options.some((option: any) => option?.optionId === "allow_once" && option?.kind === "allow_once");
    const kind = params?.toolCall?.kind;
    const allowed = offered && !!sessionId && params?.sessionId === sessionId && !aborted && !budgetStop && !fault && !closed
      // The task's tool set is exact (checked at hello), so the only other gated tool it can hold is `edit`.
      && options.tools.includes(kind === "execute" ? "bash" : "edit");
    const outcome = allowed ? { outcome: "selected" as const, optionId: "allow_once" } : { outcome: "cancelled" as const };
    rawEvents.push({ type: "workflow_omp_permission", kind: typeof kind === "string" ? kind : null, title: String(params?.toolCall?.title ?? "").slice(0, 200), outcome: allowed ? "allow_once" : "cancelled" });
    return outcome;
  };

  const onAcpMessage = (message: any) => {
    if (message && typeof message.id === "number" && !("method" in message)) {
      const resolve = waiting.get(message.id);
      waiting.delete(message.id);
      resolve?.(message);
      return;
    }
    if (message && "id" in message && typeof message.method === "string") {
      // The task has no client file system or terminal. Permission requests come from OMP's ACP gate,
      // which runs after the policy guard admitted the call; see answerPermission.
      if (message.method === "session/request_permission") sendAcp({ id: message.id, result: { outcome: answerPermission(message.params) } });
      else sendAcp({ id: message.id, error: { code: -32601, message: `Workflow task client does not support ${message.method}` } });
    }
  };
  let stdoutBuffer = "";
  proc.stdout?.on("data", (chunk: Buffer) => {
    stdoutBuffer += chunk.toString();
    if (stdoutBuffer.length > ACP_LINE_LIMIT_BYTES) return failClosed("ACP message exceeds limit");
    let newline: number;
    while ((newline = stdoutBuffer.indexOf("\n")) >= 0) {
      const line = stdoutBuffer.slice(0, newline).trim();
      stdoutBuffer = stdoutBuffer.slice(newline + 1);
      if (!line) continue;
      let message: any;
      try { message = JSON.parse(line); } catch { options.emit("stdout", { line }); continue; }
      onAcpMessage(message);
    }
  });
  let stderrBuffer = "";
  proc.stderr?.on("data", (chunk: Buffer) => {
    const text = chunk.toString();
    if (stderr.length < 1024 * 1024) stderr += text;
    stderrBuffer += text;
    const lines = stderrBuffer.split("\n");
    stderrBuffer = lines.pop() ?? "";
    for (const line of lines) if (line.trim()) options.emit("stderr", { line: line.trimEnd() });
  });
  proc.stdin?.on("error", () => { /* reported through the exit status */ });

  // ---- private telemetry channel --------------------------------------------------------------
  const ack = (seq: number, stop = false) => {
    try { acks?.write(`${JSON.stringify({ nonce, seq, stop })}\n`); } catch { failClosed("acknowledgement write failed"); }
  };
  acks?.on("error", () => failClosed("acknowledgement channel failed"));
  let helloResolve: (() => void) | undefined;
  const helloSeen = new Promise<void>((resolve) => { helloResolve = resolve; });

  const onFrame = (frame: any) => {
    if (!frame || frame.v !== 1 || frame.nonce !== nonce || frame.pid !== proc.pid || frame.seq !== frameSeq + 1 || typeof frame.kind !== "string") {
      return failClosed("unexpected telemetry frame");
    }
    frameSeq = frame.seq;
    rawEvents.push(frame);
    let stop = false;
    switch (frame.kind) {
      case "hello":
        if (hello) return failClosed("duplicate telemetry hello");
        hello = frame;
        helloResolve?.();
        break;
      case "agent_start":
        options.emit("event", { eventType: "agent_start", line: "agent started" });
        break;
      case "assistant": {
        if (typeof frame.id !== "number" || assistants.has(frame.id)) return failClosed("duplicate assistant record");
        if (frame.source !== "assistant_message" && frame.source !== "message_end") return failClosed("unknown assistant record source");
        if (frame.source === "message_end" && frame.stopReason !== "aborted" && frame.stopReason !== "error") {
          return failClosed("assistant message ended without its finalization record");
        }
        if (!completeUsage(frame.usage)) return failClosed("assistant record has incomplete usage");
        assistants.set(frame.id, { source: frame.source, key: frame.key, stopReason: frame.stopReason, ended: frame.source === "message_end" });
        const message = {
          role: "assistant",
          usage: frame.usage,
          stopReason: frame.stopReason ?? undefined,
          errorMessage: frame.errorMessage ?? undefined,
        };
        if (typeof frame.text === "string" && frame.text) outputs.push(frame.text);
        const summary = { type: "message_end", message: { ...message, content: frame.text ? [{ type: "text", text: frame.text }] : [] } };
        for (const line of options.summaryLines(summary)) options.emit("event", { eventType: "message_end", line });
        options.accounting.addUsage(usage, message as any);
        if (message.stopReason) lastStopReason = message.stopReason;
        if (message.errorMessage) errorMessage = message.errorMessage;
        const stopForBudget = budgetStop ? undefined : options.accounting.budgetStop(usage, context, message);
        if (stopForBudget && !aborted) {
          budgetStop = stopForBudget;
          rawEvents.push(stopForBudget);
          options.emit("event", {
            eventType: stopForBudget.type,
            line: `agent ${stopForBudget.reason} limit ${stopForBudget.limit} reached after ${stopForBudget.observedTokens} tokens across ${stopForBudget.turns} turns`,
          });
          stop = true;
        }
        break;
      }
      case "assistant_end": {
        const record = assistants.get(frame.id);
        if (!record || record.ended || record.source !== "assistant_message" || record.key !== frame.key || record.stopReason !== frame.stopReason) {
          return failClosed("assistant end record does not match");
        }
        record.ended = true;
        break;
      }
      case "event": {
        const event = frame.eventType === "tool_execution_end"
          ? { type: "tool_execution_end", toolName: frame.toolName, isError: frame.isError, result: { content: [{ type: "text", text: frame.text ?? "" }] } }
          : { type: frame.eventType, toolName: frame.toolName };
        for (const line of options.summaryLines(event)) options.emit("event", { eventType: frame.eventType, line });
        break;
      }
      case "fault":
        return failClosed(`task extension reported: ${String(frame.why ?? "unknown fault").slice(0, 200)}`);
      case "agent_end":
        agentEnd = frame;
        options.emit("event", { eventType: "agent_end", line: "agent completed" });
        break;
      default:
        return failClosed(`unknown telemetry frame '${frame.kind}'`);
    }
    // Acknowledge only after the frame is accounted, so the task cannot pass a budget boundary unseen.
    ack(frame.seq, stop || aborted || !!fault);
    if (stop) terminate();
  };

  let frameBuffer: Buffer = Buffer.alloc(0);
  const frameLimit = frameLimitBytes(options.outputCapBytes);
  frames?.on("data", (chunk: Buffer) => {
    frameBytes += chunk.length;
    if (frameBytes > OMP_TASK_MAX_TOTAL_BYTES) return failClosed("telemetry exceeds its byte budget");
    // Pipe reads may split a UTF-8 code point. Decode only after assembling the entire frame.
    frameBuffer = Buffer.concat([frameBuffer, chunk]);
    let newline: number;
    while ((newline = frameBuffer.indexOf(0x0a)) >= 0) {
      const line = frameBuffer.subarray(0, newline);
      frameBuffer = frameBuffer.subarray(newline + 1);
      if (line.length > frameLimit) return failClosed("telemetry frame exceeds limit");
      let frame: any;
      try { frame = JSON.parse(line.toString("utf8")); } catch { return failClosed("malformed telemetry frame"); }
      onFrame(frame);
      if (fault) return;
    }
    if (frameBuffer.length > frameLimit) failClosed("telemetry frame exceeds limit");
  });
  frames?.on("end", () => { if (frameBuffer.length) failClosed("incomplete final telemetry frame"); });
  frames?.on("error", () => failClosed("telemetry channel failed"));
  frames?.on("close", () => { if (!promptSettled && !closed) failClosed("telemetry channel closed"); });
  options.onSpawn?.(proc);

  // ---- cancellation and settlement ------------------------------------------------------------
  const cancel = () => {
    if (aborted || budgetStop || closed) return;
    aborted = true;
    if (sessionId) sendAcp({ method: "session/cancel", params: { sessionId } });
    terminate();
  };
  let abortListener: (() => void) | undefined;
  if (context.signal) {
    abortListener = cancel;
    if (context.signal.aborted) cancel();
    else context.signal.addEventListener("abort", abortListener, { once: true });
  }

  const exit = new Promise<number>((resolve) => {
    proc.on("error", (error) => {
      stderr += error.message;
      options.emit("stderr", { line: error.message });
    });
    proc.on("exit", () => {
      // `close` waits for inherited stdio too; a detached descendant can keep it pending after exit.
      if (processMonitor) clearInterval(processMonitor);
      if (ownedProcesses?.hasDescendants()) terminate();
    });
    proc.on("close", (code, signal) => {
      closed = true;
      if (processMonitor) clearInterval(processMonitor);
      if (abortListener && context.signal) context.signal.removeEventListener("abort", abortListener);
      if (forceKillTimer) clearTimeout(forceKillTimer);
      if (exitWaitTimer) clearTimeout(exitWaitTimer);
      for (const resolveWaiting of waiting.values()) resolveWaiting(undefined);
      waiting.clear();
      helloResolve?.();
      // The task owns its whole process group; nothing it started may outlive it.
      signalProcessTree("SIGKILL");
      const finalCode = code ?? (signal ? 1 : 0);
      options.emit("exit", {
        exitCode: finalCode,
        line: budgetStop
          ? `subprocess stopped at ${budgetStop.reason} boundary`
          : aborted ? "subprocess cancelled" : fault ? "subprocess stopped after telemetry failure" : finalCode === 0 ? "subprocess completed" : `subprocess exited with code ${finalCode}`,
      });
      resolve(finalCode);
    });
  });

  const withDeadline = <T>(promise: Promise<T>, ms: number): Promise<T | "timeout"> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([promise, new Promise<"timeout">((resolve) => { timer = setTimeout(() => resolve("timeout"), ms); })])
      .finally(() => clearTimeout(timer));
  };

  const drive = async () => {
    const init = await withDeadline(request("initialize", {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    }), HANDSHAKE_TIMEOUT_MS);
    if (closed || aborted || fault) return;
    if (init === "timeout" || !init?.result) return failClosed("ACP initialize failed");
    const created = await withDeadline(request("session/new", { cwd, mcpServers: [] }), HANDSHAKE_TIMEOUT_MS);
    if (closed || aborted || fault) return;
    if (created === "timeout" || typeof created?.result?.sessionId !== "string") return failClosed("ACP session could not be created");
    sessionId = created.result.sessionId;
    if (await withDeadline(helloSeen, HELLO_AFTER_SESSION_MS) === "timeout" || !hello) return failClosed("task extension did not report its session");
    if (closed || aborted || fault) return;
    if (hello.session !== sessionId) return failClosed("task extension reported a different session");
    if (task.model && !modelMatches(task.model, hello.model)) return failClosed(`task model is ${hello.model ?? "unknown"}, not ${task.model}`);
    if (!sameSet(hello.activeTools, options.tools)) return failClosed(`task tools are ${JSON.stringify(hello.activeTools)}, not ${JSON.stringify(options.tools)}`);
    const response = await request("session/prompt", { sessionId, prompt: [{ type: "text", text: task.prompt }] });
    promptSettled = true;
    if (response?.error) {
      if (!aborted && !budgetStop) errorMessage = errorMessage ?? String(response.error.message ?? "ACP prompt failed");
    } else promptResult = response?.result;
    if (closed || aborted || budgetStop || fault) return;
    // Ordinary completion: close the channel and stdin, then fall back to owned termination.
    try { acks?.end(); } catch { /* already closed */ }
    try { proc.stdin?.end(); } catch { /* already closed */ }
    exitWaitTimer = setTimeout(terminate, options.terminationGraceMs);
  };
  if (processMonitorError) failClosed(`cannot establish task process ownership: ${processMonitorError}`);
  else {
    if (ownedProcesses) {
      processMonitor = setInterval(() => {
        try { ownedProcesses.capture(); } catch (error) { failClosed(`cannot observe task process ownership: ${String(error)}`); }
      }, 250);
      processMonitor.unref();
    }
    void drive().catch((error) => failClosed(`ACP client failed: ${(error as Error).message}`));
  }

  const exitCode = await exit;
  if (!budgetStop && !aborted && !fault && promptSettled && promptResult) {
    // The prompt is complete only when every finalized assistant was matched and the relay closed the turn.
    if (!agentEnd) fault = "task extension did not report the end of the turn";
    else if ([...assistants.values()].some((record) => !record.ended)) fault = "an assistant message has no end record";
    else if (agentEnd.assistants + agentEnd.endOnly !== assistants.size) fault = "assistant record count does not match";
    else if (agentEnd.broken) fault = `task extension reported ${agentEnd.broken}`;
    else if (promptResult.stopReason === "cancelled") fault = "task stopped without a parent request";
  }

  const output = options.truncate(outputs.join("\n\n").trim() || "(no output)", options.outputCapBytes);
  if (budgetStop) {
    const kind = budgetStop.reason === "max_tokens" ? "token" : "turn";
    return {
      ok: false,
      output,
      error: `Workflow agent ${kind} limit ${budgetStop.limit} reached after ${budgetStop.observedTokens} tokens across ${budgetStop.turns} turns.`,
      usage,
      raw: rawEvents,
    };
  }
  if (aborted) return { ok: false, output, error: "Task was aborted.", usage, raw: rawEvents };
  if (fault) return { ok: false, output, error: `Workflow task telemetry failed: ${fault}.`, usage, raw: rawEvents };
  if (!promptSettled || !promptResult) {
    return { ok: false, output, error: errorMessage || stderr.trim() || `OMP task process exited with code ${exitCode} before the prompt completed.`, usage, raw: rawEvents };
  }
  if (lastStopReason === "error" || errorMessage) {
    return { ok: false, output, error: errorMessage || "Assistant task stopped with an error.", usage, raw: rawEvents };
  }
  if (exitCode !== 0 && !forceKillTimer) {
    return { ok: false, output, error: stderr.trim() || `OMP task process exited with code ${exitCode}.`, usage, raw: rawEvents };
  }
  return { ok: true, output, usage, raw: rawEvents };
}
