// Synthetic OMP ACP task process for unit tests: speaks minimal ACP on stdio and drives the REAL workflow
// task extension through a fake extension host. Scenario from FAKE_OMP_SCENARIO (JSON).
import readline from "node:readline";
import net from "node:net";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
const args = process.argv.slice(2);
const extPath = args[args.indexOf("--trusted-extension") + 1];
const tools = (args[args.indexOf("--tools") + 1] ?? "").split(",").filter(Boolean);
const modelArg = args.includes("--model") ? args[args.indexOf("--model") + 1] : "fixture/default";
const scenario = JSON.parse(process.env.FAKE_OMP_SCENARIO ?? "{}");
if (scenario.splitTelemetry || scenario.unterminatedTelemetry) {
  const write = net.Socket.prototype.write;
  net.Socket.prototype.write = function (chunk, ...rest) {
    if (typeof chunk === "string" && chunk.includes('"kind":"assistant"')) {
      if (scenario.unterminatedTelemetry) {
        const accepted = write.call(this, chunk.slice(0, -1), ...rest);
        this.end();
        return accepted;
      }
      const bytes = Buffer.from(chunk);
      const at = bytes.indexOf(Buffer.from(scenario.splitTelemetry.text)) + scenario.splitTelemetry.offset;
      write.call(this, bytes.subarray(0, at));
      setTimeout(() => write.call(this, bytes.subarray(at), ...rest), 25);
      return true;
    }
    return write.call(this, chunk, ...rest);
  };
}
const handlers = new Map();
const pi = { on: (e, h) => { if (!handlers.has(e)) handlers.set(e, []); handlers.get(e).push(h); }, getActiveTools: () => scenario.reportTools ?? tools };
let aborted = false;
const reportedModel = scenario.reportModel ?? modelArg;
const ctx = { model: { provider: reportedModel.split("/")[0], id: reportedModel.split("/")[1] }, sessionManager: { getSessionId: () => scenario.reportSession ?? "sess-1" }, abort: () => { aborted = true; } };
const emit = async (e, ev) => { let result; for (const h of handlers.get(e) ?? []) { const r = await h(ev, ctx); if (r) result = r; } return result; };
const sessionDirIndex = args.indexOf("--session-dir");
const sessionDir = sessionDirIndex >= 0 ? args[sessionDirIndex + 1] : undefined;
// Like ACP mode, persist a session file wherever the session directory points.
if (sessionDir) (await import("node:fs")).writeFileSync(`${sessionDir}/session.jsonl`, "{}\n");
process.stderr.write(`FAKE_OMP_PID ${process.pid} SESSION_DIR=${sessionDir ?? "default"} EDIT_VARIANT=${process.env.PI_EDIT_VARIANT} AUTO_QA=${process.env.PI_AUTO_QA} POLICY=${process.env.PI_WORKFLOW_AGENT_POLICY ? "set" : "unset"}\n`);
if (scenario.sharedDaemon) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "omp-shared-daemon-fixture-"));
  await writeFile(path.join(dir, "__omp_worker_daemon"), "require('node:fs').writeFileSync('ready',String(process.pid));process.on('SIGTERM',()=>{});setInterval(()=>{},1000)");
  spawn(process.execPath, ["__omp_worker_daemon"], { cwd: dir, detached: true, stdio: "ignore" });
  let pid;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { pid = await readFile(path.join(dir, "ready"), "utf8"); break; } catch { await delay(10); }
  }
  if (!pid) throw new Error("shared daemon fixture did not start");
  process.stderr.write(`FAKE_SHARED_PID ${pid} ${dir}\n`);
}
const mod = await import(extPath);
mod.default(pi);
const send = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
const rl = readline.createInterface({ input: process.stdin });
const replies = new Map();
// OMP's ACP gate asks the client before running gated tools (bash, edit); the wire names no tool.
const askPermission = (permission) => new Promise((resolve) => {
  const id = 9000 + replies.size;
  replies.set(id, resolve);
  send({ id, method: "session/request_permission", params: { sessionId: permission.session ?? "sess-1",
    toolCall: { toolCallId: `tc-${id}`, title: "ls", ...(permission.kind ? { kind: permission.kind } : {}), status: "pending", rawInput: { command: "ls" } },
    options: [{ optionId: "allow_once", name: "Allow once", kind: "allow_once" }, { optionId: "allow_always", name: "Always allow", kind: "allow_always" },
      { optionId: "reject_once", name: "Reject", kind: "reject_once" }, { optionId: "reject_always", name: "Always reject", kind: "reject_always" }] } });
});
let ts = 1000;
const msg = (stopReason, usage, text, toolCalls = 0) => ({ role: "assistant", timestamp: scenario.sameTimestamp ? 1 : ts++, provider: ctx.model.provider, model: ctx.model.id, stopReason,
  usage: usage === null ? undefined : !Array.isArray(usage) ? usage : { input: usage[0], output: usage[1], cacheRead: usage[2], cacheWrite: 0, totalTokens: usage[0] + usage[1] + usage[2], cost: { total: usage[3] ?? 0 } },
  content: [...(text ? [{ type: "text", text }] : []), ...Array.from({ length: toolCalls }, () => ({ type: "toolCall" }))], ...(stopReason === "error" ? { errorMessage: "SYNTHETIC provider error" } : {}) });
rl.on("line", async (line) => {
  const m = JSON.parse(line);
  if (!m.method && replies.has(m.id)) { replies.get(m.id)(m); replies.delete(m.id); return; }
  if (m.method === "initialize") return send({ id: m.id, result: { protocolVersion: 1 } });
  if (m.method === "session/new") { await emit("session_start", {}); return send({ id: m.id, result: { sessionId: "sess-1" } }); }
  if (m.method === "session/cancel") { aborted = true; return; }
  if (m.method === "session/prompt") {
    await emit("agent_start", {});
    const turns = scenario.repeatTurns ? Array.from({ length: scenario.repeatTurns }, () => scenario.turns[0]) : scenario.turns ?? [];
    for (const step of turns) {
      if (step.detachedChild) {
        spawn(process.execPath, ["-e", "process.on('SIGTERM',()=>{});process.stderr.write('FAKE_OMP_CHILD_PID '+process.pid+'\\n');setInterval(()=>{},1000)"], {
          detached: true, stdio: ["ignore", "inherit", "inherit"],
        });
      }
      if (step.hang) { await new Promise((r) => setTimeout(r, step.hang)); continue; }
      if (step.selfAbort) aborted = true;
      if (aborted) { await emit("message_end", { message: msg("aborted", scenario.abortUsage ?? [0, 0, 0], "") }); break; }
      const text = step.generatedText ? `${step.generatedText.prefix ?? ""}${step.generatedText.unit.repeat(step.generatedText.repeat)}${step.generatedText.suffix ?? ""}` : step.text;
      const message = msg(step.stop ?? "toolUse", step.usage, text, step.tools ?? 0);
      await emit("assistant_message", { message });
      await emit("message_end", { message: scenario.mismatchEnd ? { ...message, stopReason: "stop" } : message });
      if (aborted) { await emit("message_end", { message: msg("aborted", [0, 0, 0], "") }); break; }
      for (let i = 0; i < (step.tools ?? 0); i++) {
        const blocked = await emit("tool_call", { toolName: step.toolName ?? "read", input: step.input ?? { path: "input.txt" } });
        if (!blocked && step.permission) {
          const reply = await askPermission(step.permission);
          const outcome = reply.result?.outcome;
          process.stderr.write(`PERMISSION ${outcome?.outcome === "selected" ? outcome.optionId : outcome?.outcome ?? "error"}\n`);
          if (outcome?.outcome !== "selected" || outcome.optionId !== "allow_once") continue;
        }
        if (!blocked) { process.stderr.write(`TOOL_EXECUTED ${step.marker ?? ""}\n`); await emit("tool_execution_start", { toolName: "read" }); await emit("tool_execution_end", { toolName: "read", isError: false, result: { content: [{ type: "text", text: "ok" }] } }); }
      }
    }
    await emit("agent_end", {});
    return send({ id: m.id, result: { stopReason: aborted ? "cancelled" : "end_turn" } });
  }
});
rl.on("close", () => process.exit(0));
if (scenario.ignoreTerm) process.on("SIGTERM", () => {});
