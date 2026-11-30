/** Per-assistant usage accounting and budget boundaries shared by the Pi JSON and OMP ACP task paths. */
import type { TaskContext, WorkflowUsage } from "./types.ts";

export type GenericMessage = {
  role?: string;
  content?: unknown;
  usage?: {
    input?: number;
    output?: number;
    cacheRead?: number;
    cacheWrite?: number;
    totalTokens?: number;
    cost?: { total?: number } | number;
  };
  stopReason?: string;
  errorMessage?: string;
  model?: string;
};

export type AgentBudgetStop = {
  type: "workflow_agent_budget_stop";
  reason: "max_tokens" | "max_turns";
  limit: number;
  observedTokens: number;
  turns: number;
};

export function addUsage(target: WorkflowUsage, message: GenericMessage): void {
  target.turns = (target.turns ?? 0) + 1;
  const usage = message.usage;
  if (!usage) return;
  target.input = (target.input ?? 0) + (usage.input ?? 0);
  target.output = (target.output ?? 0) + (usage.output ?? 0);
  target.cacheRead = (target.cacheRead ?? 0) + (usage.cacheRead ?? 0);
  target.cacheWrite = (target.cacheWrite ?? 0) + (usage.cacheWrite ?? 0);
  target.contextTokens = usage.totalTokens ?? target.contextTokens;
  if (typeof usage.cost === "number") target.cost = (target.cost ?? 0) + usage.cost;
  else target.cost = (target.cost ?? 0) + (usage.cost?.total ?? 0);
}

export function usageTokens(usage: WorkflowUsage): number {
  return (usage.input ?? 0) + (usage.output ?? 0) + (usage.cacheRead ?? 0) + (usage.cacheWrite ?? 0);
}

export function agentBudgetStop(usage: WorkflowUsage, context: TaskContext, message: GenericMessage): AgentBudgetStop | undefined {
  const observedTokens = usageTokens(usage);
  const turns = usage.turns ?? 0;
  const maxTokens = context.agentBudget?.maxTokens;
  if (maxTokens !== undefined && observedTokens > maxTokens) {
    return { type: "workflow_agent_budget_stop", reason: "max_tokens", limit: maxTokens, observedTokens, turns };
  }
  const maxTurns = context.agentBudget?.maxTurns;
  if (maxTurns !== undefined && turns >= maxTurns && message.stopReason !== "stop" && message.stopReason !== "error" && !message.errorMessage) {
    return { type: "workflow_agent_budget_stop", reason: "max_turns", limit: maxTurns, observedTokens, turns };
  }
  return undefined;
}

