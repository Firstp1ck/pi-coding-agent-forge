import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import type { ExtensionAPI as PiExtensionAPI } from "@earendil-works/pi-coding-agent";
import todoProgress from "./index.ts";

export default function ompTodoProgress(omp: ExtensionAPI) {
  type Handler = (event: any, ctx: ExtensionContext) => any;
  let generation = 0;
  let needsStart = true;
  let startHandler: Handler | undefined;
  let inputHandler: Handler | undefined;
  const seenInputs = new Set<string>();
  const inputKey = (message: any) => JSON.stringify([message.role, message.customType, message.timestamp, message.content]);
  const seedInputs = (ctx: ExtensionContext) => {
    seenInputs.clear();
    for (const entry of ctx.sessionManager.getBranch()) {
      if (entry.type === "message") seenInputs.add(inputKey(entry.message));
      else if (entry.type === "custom_message") seenInputs.add(inputKey({ ...entry, role: "custom" }));
    }
    needsStart = true;
  };
  let clearSettlement: (() => void) | undefined;
  const invalidate = () => {
    generation += 1;
    clearSettlement?.();
    clearSettlement = undefined;
  };
  for (const event of ["session_before_switch", "session_before_branch", "session_before_tree", "session_shutdown"] as const) {
    omp.on(event, invalidate);
  }
  omp.on("agent_start", () => {
    clearSettlement?.();
    clearSettlement = undefined;
  });

  const adapted = new Proxy(omp, {
    get(target, key) {
      if (key === "registerTool") return (tool: Parameters<ExtensionAPI["registerTool"]>[0]) => {
        target.registerTool({ ...tool, concurrency: "exclusive" });
      };
      if (key !== "on") return Reflect.get(target, key);
      return (event: string, handler: Handler) => {
        if (event === "agent_start") { startHandler = handler; return; }
        if (event === "message_start") {
          inputHandler = handler;
          target.on("message_start", (start, ctx) => start.message.role === "assistant" ? handler(start, ctx) : undefined);
          return;
        }
        if (event === "context") {
          target.on("context", async (context, ctx) => {
            // OMP fans message events out asynchronously. Its awaited context
            // hook is the reliable boundary before the provider sees identities.
            if (needsStart) {
              needsStart = false;
              await startHandler?.({ type: "agent_start" }, ctx);
            }
            for (const message of context.messages) {
              if (message.role !== "user" && message.role !== "custom") continue;
              if (message.role === "custom" && (message.customType === "todo-progress-context" || message.customType === "todo-progress-goal-context")) continue;
              const key = inputKey(message);
              if (seenInputs.has(key)) continue;
              seenInputs.add(key);
              await inputHandler?.({ type: "message_start", message }, ctx);
            }
            return handler(context, ctx);
          });
          return;
        }
        if (event === "agent_settled") {
          target.on("agent_end", (end, ctx) => {
            if (end.willContinue) return;
            clearSettlement?.();
            const current = generation;
            // OMP closes the run before its final extension agent_end. A managed
            // callback leaves this event dispatch before submitting the next prompt.
            const timer = ctx.setTimeout(async () => {
              clearSettlement = undefined;
              if (generation !== current || !ctx.isIdle() || ctx.hasPendingMessages()) return;
              await handler(end, ctx);
            }, 0);
            clearSettlement = () => ctx.clearTimer(timer);
          });
          return;
        }
        if (event === "agent_end") {
          target.on("agent_end", (end, ctx) => {
            if (end.willContinue) return;
            needsStart = true;
            return handler(end, ctx);
          });
          return;
        }
        if (event === "before_agent_start") {
          target.on("before_agent_start", async (start, ctx) => {
            const result = await handler({ ...start, systemPrompt: "" }, ctx);
            return result ? { ...result, systemPrompt: [...start.systemPrompt, result.systemPrompt] } : undefined;
          });
          return;
        }
        if (event === "session_start") {
          for (const restored of ["session_start", "session_switch", "session_branch"] as const) {
            target.on(restored, (change, ctx) => { invalidate(); seedInputs(ctx); return handler(change, ctx); });
          }
          return;
        }
        if (event === "session_tree") {
          target.on("session_tree", (change, ctx) => { invalidate(); seedInputs(ctx); return handler(change, ctx); });
          return;
        }
        const name = event === "session_before_fork" ? "session_before_branch" : event;
        // Pi and OMP share these event contracts; only fork was renamed.
        (target.on as (event: string, callback: Handler) => void)(name, handler);
      };
    },
  });
  todoProgress(adapted as unknown as PiExtensionAPI, "omp");
}
