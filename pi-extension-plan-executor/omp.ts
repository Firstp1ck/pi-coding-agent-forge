import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import type { ExtensionAPI as PiExtensionAPI } from "@earendil-works/pi-coding-agent";
import { decodeKey } from "@oh-my-pi/pi-tui/driver/input/keys";
import planExecutor from "./core.ts";

export default function ompPlanExecutor(omp: ExtensionAPI) {
  type Handler = (event: any, ctx: ExtensionContext, canSettle?: () => boolean) => any;
  let generation = 0;
  let lifetime = new AbortController();
  type Settlement = { generation?: number; pending?: () => Promise<void> };
  let settlement: Settlement = {};
  const cancelSelection = () => {
    lifetime.abort();
    lifetime = new AbortController();
  };
  let clearSettlement: (() => void) | undefined;
  const invalidate = () => {
    generation += 1;
    cancelSelection();
    // A replacement must not wait for storage owned by the superseded run.
    settlement = {};
    clearSettlement?.();
    clearSettlement = undefined;
  };
  omp.on("agent_start", () => { generation += 1; settlement.pending = undefined; clearSettlement?.(); clearSettlement = undefined; });
  const adapted = new Proxy(omp, {
    get(target, key) {
      if (key === "registerTool") return (tool: Parameters<ExtensionAPI["registerTool"]>[0]) => {
        // OMP forwards scheduler properties through its registered-tool proxy,
        // although 19.2.1's extension ToolDefinition omits this AgentTool field.
        const native = { ...tool, concurrency: "exclusive" as const, execute: async (...args: Parameters<typeof tool.execute>) => {
          const result = await tool.execute(...args);
          if (tool.name === "stop_plan_executor") invalidate();
          return result;
        } };
        target.registerTool(native);
      };
      if (key === "registerCommand") return (name: string, command: any) => {
        target.registerCommand(name, { ...command, handler: async (args: string, ctx: ExtensionContext) => {
          if (name === "stop-plan") invalidate();
          else if (name === "execute-plan") cancelSelection();
          const signal = lifetime.signal;
          return command.handler(args, { ...ctx, ui: { ...ctx.ui,
            custom: (factory: any) => ctx.ui.custom(factory, { signal }),
          } });
        } });
      };
      if (key !== "on") return Reflect.get(target, key);
      return (event: string, handler: Handler) => {
        if (event === "agent_end") {
          target.on("agent_end", (end, ctx) => {
            if (end.willContinue) return;
            clearSettlement?.();
            const current = generation;
            // Leave OMP's final event dispatch before submitting a new turn.
            const timer = ctx.setTimeout(async () => {
              clearSettlement = undefined;
              const canSettle = () => current === generation && ctx.isIdle() && !ctx.hasPendingMessages();
              if (!canSettle()) return;
              const settle = async (): Promise<void> => {
                if (!canSettle()) return;
                const owner = settlement;
                if (owner.generation !== undefined) {
                  // Only a newer native turn needs another checklist read.
                  if (current !== owner.generation) owner.pending = settle;
                  return;
                }
                owner.generation = current;
                try {
                  await handler(end, ctx, canSettle);
                } finally {
                  owner.generation = undefined;
                  const pending = owner.pending;
                  owner.pending = undefined;
                  await pending?.();
                }
              };
              await settle();
            }, 0);
            clearSettlement = () => ctx.clearTimer(timer);
          });
          return;
        }
        const name = event === "session_before_fork" ? "session_before_branch" : event === "session_fork" ? "session_branch" : event;
        const boundary = (change: any, ctx: ExtensionContext) => { invalidate(); return handler(change, ctx); };
        (target.on as (name: string, handler: Handler) => void)(name, boundary);
        if (event === "session_start") {
          target.on("session_clear", boundary);
          target.on("session_switch", boundary);
          target.on("session_branch", boundary);
        }
      };
    },
  });
  planExecutor(adapted as unknown as PiExtensionAPI, (data, key) => {
    const decoded = decodeKey(data, { kitty: true, backspaceIsCtrl: false });
    return decoded?.kind !== "release" && decoded?.id === (key === "return" ? "enter" : key);
  }, invalidate);
}
