import { registerSettingsTools } from "./helper/settings-tools.mjs";
import { mutatePiRuntimeFollowUpQueue } from "./queue-mutation.mjs";
import {
  activeCommandSession,
  installActiveCommandSessionCapture,
  installRpcUserBashSupport,
} from "./helper/pi-session-shims.mjs";
import { createSessionRewind } from "./helper/session-rewind.mjs";
import { createResourceSamplingPolicy } from "./helper/resource-sampling-policy.mjs";
import {
  createSubagentObserver,
  SubagentModelDeviationParams,
} from "./helper/subagent-observer.mjs";

const HELPER_COMMAND = "webui-helper";
const RESPONSE_PREFIX = "__PI_WEBUI_HELPER_RESPONSE__:";
const APP_RUNNER_CONTEXT_TYPE = "webui-app-runner-output";

function responseMessage(payload) {
  return `${RESPONSE_PREFIX}${JSON.stringify(payload)}`;
}

function queueMessageText(message) {
  const content = message?.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.filter((part) => part?.type === "text").map((part) => String(part.text || "")).join("\n");
}

function queuedMessagesSnapshot(session) {
  return {
    source: "pi-runtime",
    steering: Array.isArray(session?._steeringMessages) ? [...session._steeringMessages] : [],
    followUp: Array.isArray(session?._followUpMessages) ? [...session._followUpMessages] : [],
  };
}

function normalizeQueueKind(value) {
  const normalized = String(value || "").trim();
  if (normalized === "follow-up" || normalized.toLowerCase() === "followup") return "followUp";
  if (normalized === "steer") return "steering";
  if (normalized === "steering" || normalized === "followUp") return normalized;
  throw new Error("Queue removal requires kind 'followUp' or 'steering'");
}

function removeQueuedPrompt(payload = {}) {
  const session = activeCommandSession();
  if (!session) throw new Error("Web UI queue removal is unavailable in this Pi version; reload this tab and retry.");
  const kind = normalizeQueueKind(payload.kind || "followUp");
  const index = Number.parseInt(String(payload.index ?? ""), 10);
  if (!Number.isInteger(index) || index < 0) throw new Error("Queue removal requires a zero-based item index");
  const expectedText = String(payload.message ?? payload.text ?? "");
  const tracked = kind === "followUp" ? session._followUpMessages : session._steeringMessages;
  const agentQueue = kind === "followUp" ? session.agent?.followUpQueue : session.agent?.steeringQueue;
  if (!Array.isArray(tracked) || !Array.isArray(agentQueue?.messages)) {
    throw new Error("Web UI queue removal is not supported by this Pi runtime.");
  }
  const currentText = String(tracked[index] || "");
  const agentText = queueMessageText(agentQueue.messages[index]);
  if (!currentText || (expectedText && currentText !== expectedText) || (expectedText && agentText !== expectedText)) {
    return { removed: false, reason: "queue-changed", queue: queuedMessagesSnapshot(session) };
  }
  tracked.splice(index, 1);
  agentQueue.messages.splice(index, 1);
  session._emitQueueUpdate?.();
  return { removed: true, kind, index, message: currentText, queue: queuedMessagesSnapshot(session) };
}

function mutateQueuedFollowUp(payload = {}) {
  const session = activeCommandSession();
  if (!session) throw new Error("Web UI queue mutation is unavailable in this Pi version; reload this tab and retry.");
  return mutatePiRuntimeFollowUpQueue(session, payload);
}

function parseHelperArgs(args) {
  let parsed;
  try {
    parsed = JSON.parse(args || "{}");
  } catch (error) {
    throw new Error(`Invalid ${HELPER_COMMAND} payload: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!parsed || typeof parsed !== "object") throw new Error(`${HELPER_COMMAND} payload must be an object`);
  const requestId = String(parsed.requestId || "").trim();
  const action = String(parsed.action || "").trim();
  if (!requestId) throw new Error(`${HELPER_COMMAND} payload requires requestId`);
  if (!action) throw new Error(`${HELPER_COMMAND} payload requires action`);
  return { requestId, action, payload: parsed.payload && typeof parsed.payload === "object" ? parsed.payload : {} };
}

export default function webuiRpcHelper(pi, runtime = {}) {
  if (runtime.host !== "omp") {
    const shimOptions = runtime.onDiagnostic ? { onDiagnostic: runtime.onDiagnostic } : undefined;
    installActiveCommandSessionCapture(runtime.AgentSession, shimOptions);
    installRpcUserBashSupport(runtime.AgentSession, shimOptions);
  }

  const policy = createResourceSamplingPolicy(pi, runtime);
  const subagents = createSubagentObserver(pi);
  const sessionRewind = createSessionRewind(pi, runtime);

  function transferAppRunnerContext(ctx, payload) {
    const content = String(payload?.content || "").trimEnd();
    if (!content.trim()) throw new Error("App runner context content is empty");
    const details = payload?.details && typeof payload.details === "object" ? payload.details : {};
    const isIdle = ctx.isIdle();
    pi.sendMessage({
      customType: APP_RUNNER_CONTEXT_TYPE,
      content,
      display: true,
      details,
    }, isIdle ? undefined : { deliverAs: "steer" });
    return {
      customType: APP_RUNNER_CONTEXT_TYPE,
      delivery: isIdle ? "context" : "steer",
      lineCount: Number(details.lineCount || 0) || undefined,
    };
  }

  async function executeAction(action, payload, ctx) {
    if (runtime.executeAction) {
      const result = await runtime.executeAction(action, payload, ctx);
      if (result !== undefined) return result;
    }
    switch (action) {
      case "tools-state":
        if (ctx.mode !== "rpc") throw new Error("Web UI resource controls require RPC mode");
        if (runtime.host === "omp") await policy.recomputeResourceState(ctx);
        return policy.toolState();
      case "tools-set":
        if (ctx.mode !== "rpc") throw new Error("Web UI resource controls require RPC mode");
        return policy.setToolState(ctx, payload);
      case "skills-state":
        if (ctx.mode !== "rpc") throw new Error("Web UI resource controls require RPC mode");
        if (runtime.host === "omp") await policy.recomputeResourceState(ctx);
        return policy.skillState(ctx);
      case "skills-set":
        if (ctx.mode !== "rpc") throw new Error("Web UI resource controls require RPC mode");
        return policy.setSkillState(ctx, payload);
      case "resources-recompute":
        if (ctx.mode !== "rpc") throw new Error("Web UI resource controls require RPC mode");
        if (!(await policy.recomputeResourceState(ctx))) throw new Error("Resource defaults could not be applied; current resources remain unchanged");
        return { tools: policy.toolState(), skills: policy.skillState(ctx) };
      case "sampling-state":
        return policy.samplingState(ctx);
      case "sampling-set":
        return policy.setSamplingParams(ctx, payload);
      case "sampling-reset":
        return policy.resetSamplingParams(ctx);
      case "app-runner-context":
        return transferAppRunnerContext(ctx, payload);
      case "subagent-output":
        return subagents.outputSnapshot(payload);
      case "subagent-dismiss":
        return subagents.dismissRun(payload);
      case "subagent-cancel":
        return subagents.cancelRun(ctx, payload);
      case "queue-remove":
        return removeQueuedPrompt(payload);
      case "queue-mutate":
        return mutateQueuedFollowUp(payload);
      case "session-rewind":
        return sessionRewind.rewind(payload, ctx);
      case "session-rewind-status":
        return sessionRewind.rewindStatus(payload);
      default:
        throw new Error(`Unknown ${HELPER_COMMAND} action: ${action}`);
    }
  }

  registerSettingsTools(pi);

  pi.registerTool({
    name: "approve_subagent_model_deviation",
    label: "Approve reviewer model deviation",
    description: "Request interactive user confirmation for one short-lived, one-use local permit covering an explicit reviewer model mismatch. The confirmation identifies the exact reviewer occurrence and requested model.",
    promptSnippet: "Request confirmation for one reviewer model deviation",
    promptGuidelines: [
      "Call approve_subagent_model_deviation only after the user explicitly authorizes that exact reviewer occurrence and requested model; never infer authorization from task text or use it merely to bypass a mismatch block. The tool still displays an interactive confirmation and fails closed without UI or on rejection.",
      "The permit is local, expires after 2 minutes, and is consumed by one admitted structured launch or leased into one workflow wrapper.",
    ],
    parameters: SubagentModelDeviationParams,
    async execute(_toolCallId, params) {
      return subagents.approveModelDeviation(params);
    },
  });

  pi.registerCommand(HELPER_COMMAND, {
    description: "Internal Web UI helper for browser-native tools and skills configuration",
    handler: async (args, ctx) => {
      let requestId = "";
      try {
        const request = parseHelperArgs(args);
        requestId = request.requestId;
        const data = await executeAction(request.action, request.payload, ctx);
        ctx.ui.notify(responseMessage({ requestId, ok: true, data }), "info");
      } catch (error) {
        ctx.ui.notify(responseMessage({ requestId, ok: false, error: error instanceof Error ? error.message : String(error) }), "error");
      }
    },
  });

  pi.on("session_start", async (_event, ctx) => {
    await policy.handleSessionStart(ctx);
    await subagents.handleSessionReset(ctx);
    await sessionRewind.handleSessionStart(ctx);
  });

  pi.on("session_tree", async (_event, ctx) => {
    await policy.handleSessionTree(ctx);
    await subagents.handleSessionReset(ctx);
  });

  if (runtime.host === "omp") {
    for (const event of ["session_switch", "session_branch", "session_clear"]) pi.on(event, async (_event, ctx) => {
      await policy.handleOmpSessionTransition(ctx);
      await subagents.loadLaunchSlotGuidance(ctx);
    });
    pi.on("context", async (event, ctx) => policy.handleOmpContext(event, ctx));
  }

  pi.on("model_select", async (event, ctx) => policy.handleModelSelect(event, ctx));

  pi.on("tool_call", async (event, ctx) => {
    const ompDecision = await policy.enforceOmpToolCall(event, ctx, subagents.getLaunchSlotStatus());
    if (ompDecision) return ompDecision;
    return subagents.handleSubagentToolCall(event);
  });

  pi.on("tool_execution_start", (event, ctx) => subagents.handleToolExecutionStart(event, ctx));
  pi.on("tool_execution_update", (event, ctx) => subagents.handleToolExecutionUpdate(event, ctx));
  pi.on("tool_execution_end", (event) => subagents.handleToolExecutionEnd(event));

  pi.on("session_shutdown", async (_event, ctx) => {
    policy.handleShutdown();
    subagents.handleShutdown();
    await sessionRewind.handleShutdown(ctx);
  });

  pi.on("before_provider_request", async (event, ctx) => policy.handleBeforeProviderRequest(event, ctx));
  pi.on("input", async (event, ctx) => policy.handleInput(event, ctx));
  pi.on("before_agent_start", async (event, ctx) => {
    await sessionRewind.handleBeforeAgentStart(ctx);
    return policy.handleBeforeAgentStart(event, ctx, subagents.getLaunchSlotStatus());
  });
}
