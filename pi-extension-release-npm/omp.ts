import type { ExtensionAPI, ExtensionCommandContext } from "@oh-my-pi/pi-coding-agent";
import type { ExtensionAPI as PiAPI, ExtensionCommandContext as PiContext } from "@earendil-works/pi-coding-agent";
import releaseNpm from "./core.ts";
import { openOutput, pickPackages } from "./omp-ui.ts";

/** Each native operation owns its UI answers and subprocess cancellation signal. */
export default function ompReleaseNpm(omp: ExtensionAPI) {
  const contexts = new WeakMap<object, { ctx: ExtensionCommandContext; signal: AbortSignal }>();
  let operation: AbortController | undefined;
  let task: Promise<void> | undefined;
  let cancelQueued: (() => void) | undefined;
  let current: ExtensionCommandContext | undefined;
  let core: ReturnType<typeof releaseNpm>;
  const invalidate = () => {
    operation?.abort();
    cancelQueued?.();
    cancelQueued = undefined;
    core?.closeLogs();
    current?.ui.setStatus("release-npm", undefined);
    current?.ui.setWidget("release-npm:logs", undefined);
  };
  omp.on("session_start", invalidate);
  omp.on("session_switch", invalidate);
  omp.on("session_branch", invalidate);
  omp.on("session_tree", invalidate);
  omp.on("session_clear", invalidate);
  omp.on("session_shutdown", async () => { invalidate(); await task; });

  const adapted = new Proxy(omp, { get(target, key) {
    if (key === "sendUserMessage") return (...args: Parameters<ExtensionAPI["sendUserMessage"]>) => {
      if (operation && !operation.signal.aborted) target.sendUserMessage(...args);
    };
    if (key !== "registerCommand") return Reflect.get(target, key);
    return (name: string, command: any) => target.registerCommand(name, { ...command,
      handler: (_args: string, ctx: ExtensionCommandContext) => {
        const control = ["release-toggle", "release-abort"].includes(name);
        if (!ctx.hasUI || ctx.mode !== "tui") {
          ctx.ui.notify("Release npm requires the native terminal UI for selection and publication approval. Use the standalone CLI for non-interactive releases.", "warning");
          return;
        }
        if (!control && task) {
          ctx.ui.notify("A release operation is already open. Finish or cancel it, or use /release-abort.", "warning"); return;
        }
        if (!control) { invalidate(); operation = new AbortController(); }
        const owned = control && !task ? new AbortController().signal : operation?.signal ?? new AbortController().signal;
        current = ctx;
        const active = () => !owned.aborted;
        const dialog = async <T,>(run: () => Promise<T>): Promise<T> => {
          owned.throwIfAborted(); const answer = await run(); owned.throwIfAborted(); return answer;
        };
        const mapped = { ...ctx, ui: { ...ctx.ui,
          input: (title: string, placeholder?: string) => dialog(() => ctx.ui.input(title, placeholder, { signal: owned })),
          select: (title: string, choices: string[]) => dialog(() => ctx.ui.select(title, choices, { signal: owned })),
          notify: (message: string, level?: string) => { if (active()) ctx.ui.notify(message, level === "success" ? "info" : level as "info" | "warning" | "error"); },
          setStatus: (key: string, text?: string) => { if (active()) ctx.ui.setStatus(key, text); },
          setWidget: (key: string, content?: string[], options?: any) => { if (active()) ctx.ui.setWidget(key, content, options); },
        } } as unknown as PiContext;
        contexts.set(mapped, { ctx, signal: owned });
        // Native command dispatch owns the terminal transaction. Release it before
        // awaiting a picker, child process or subsequent publication confirmation.
        let resolveTask: () => void;
        const pending = new Promise<void>(resolve => { resolveTask = resolve; });
        if (!control) {
          task = pending;
          // OMP clears managed timers during shutdown. A command cancelled before
          // its deferred callback starts must still release its reservation.
          cancelQueued = () => { resolveTask!(); if (task === pending) task = undefined; };
        }
        ctx.setTimeout(async () => {
          if (task === pending) cancelQueued = undefined;
          try {
            if (!active()) return;
            if (name === "release-abort" && task && !core.isRunning()) {
              invalidate(); ctx.ui.notify("Release operation cancelled.", "info");
            } else await command.handler(_args, mapped);
          } catch (error) {
            if (active()) ctx.ui.notify(`Release npm failed: ${String(error)}`, "error");
          } finally {
            resolveTask!();
            if (task === pending) task = undefined;
          }
        }, 0);
      },
    });
  } });
  core = releaseNpm(adapted as unknown as PiAPI, {
    node: "node",
    signal: ctx => contexts.get(ctx)!.signal,
    isKeyRelease: () => false,
    isToggle: data => data === "\x0f",
    isAbort: data => data === "\x03",
    showCheckPicker: async (mapped, packages, changed) => {
      const { ctx, signal } = contexts.get(mapped)!;
      return pickPackages(ctx, signal, { title: "Check npm packages", targets: packages, checks: true,
        label: name => `${name}${changed.has(name) ? " ● uncommitted changes" : ""}` });
    },
    showPublishPicker: async (mapped, summary, targets) => {
      const { ctx, signal } = contexts.get(mapped)!;
      return pickPackages(ctx, signal, { title: "Publish npm packages", targets, summary,
        label: target => `${target.target} · ${target.label} (${target.action})` });
    },
    openReleaseOutputWindow: (mapped, snapshot, options) => {
      const { ctx, signal } = contexts.get(mapped)!;
      return openOutput(ctx, signal, snapshot, options);
    },
  });
}
