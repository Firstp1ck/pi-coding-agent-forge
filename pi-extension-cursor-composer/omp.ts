import { createAssistantMessageEventStream } from "@oh-my-pi/pi-ai";
import { jsx } from "@oh-my-pi/pi-tui";
import { truncateHead } from "@oh-my-pi/pi-coding-agent";
import { Type } from "typebox";
import { formatBytes } from "@firstpick/pi-utils/text";
import { createCursorComposerExtension } from "./core.ts";
import { DEFAULT_PROVIDER_TOOL_RESULT_MAX_BYTES, DEFAULT_PROVIDER_TOOL_RESULT_MAX_LINES } from "./context-shared.ts";
import { serializeNativeContext } from "./omp-context.ts";

export default function cursorComposerOmp(omp: any) {
  let lifecycle = new AbortController();
  const reset = () => { lifecycle.abort(); lifecycle = new AbortController(); };
  for (const event of ["session_start", "session_switch", "session_branch", "session_tree", "session_clear", "session_shutdown"]) omp.on(event, reset);
  const signalFor = (signal?: AbortSignal) => signal ? AbortSignal.any([signal, lifecycle.signal]) : lifecycle.signal;
  const extension = createCursorComposerExtension({
    createAssistantMessageEventStream, truncateHead, formatSize: formatBytes,
    DEFAULT_MAX_BYTES: DEFAULT_PROVIDER_TOOL_RESULT_MAX_BYTES,
    DEFAULT_MAX_LINES: DEFAULT_PROVIDER_TOOL_RESULT_MAX_LINES,
    StringEnum: (values: string[], options: any) => Type.Union(values.map(value => Type.Literal(value)), options),
    Text: function(text: string) { return jsx("text", { children: text }); },
    serializeProviderContextWithMetadata: serializeNativeContext,
    commandSignal: (ctx: any) => ctx.cursorComposerSignal,
    providerCwd: (options: any) => options?.cwd,
  });
  extension(new Proxy(omp, { get(target, key) {
    if (key === "registerProvider") return (name: string, config: any) => target.registerProvider(name, {
      ...config,
      // OMP resolves an environment variable name; Pi uses its own $ syntax.
      apiKey: "CURSOR_API_KEY",
      streamSimple: (model: any, context: any, options: any) => config.streamSimple(model, context, { ...options, signal: signalFor(options?.signal) }),
    });
    if (key === "registerMessageRenderer") return (name: string) => target.registerMessageRenderer(name, (message: any) => jsx("text", { children: `Cursor Composer 2.5\n${message.content}` }));
    if (key === "registerTool") return (tool: any) => target.registerTool({
      ...tool, concurrency: "exclusive",
      renderCall: (args: any) => jsx("text", { children: `cursor_composer_agent ${args.mode ?? "agent"}${args.workspaceSubdir ? ` cwd=${args.workspaceSubdir}` : ""}` }),
      renderResult: (result: any) => jsx("text", { children: result.content.filter((block: any) => block.type === "text").map((block: any) => block.text).join("\n") }),
      execute: (id: string, params: any, signal: AbortSignal, update: any, ctx: any) => {
        const combined = signalFor(signal);
        combined.throwIfAborted();
        return tool.execute(id, params, combined, update, adaptContext(ctx, combined));
      },
    });
    if (key === "registerCommand") return (name: string, command: any) => target.registerCommand(name, { ...command, handler: async (args: string, ctx: any) => {
      const signal = lifecycle.signal;
      try { return await command.handler(args, adaptContext(ctx, signal)); }
      catch (error) {
        if (signal.aborted) return;
        if (error instanceof Error && error.name === "AbortError") {
          ctx.ui.notify("Cursor Composer operation cancelled.", "warning");
          return;
        }
        throw error;
      }
    } });
    return Reflect.get(target, key);
  } }));

  function adaptContext(ctx: any, signal = lifecycle.signal) {
    const settle = async (run: () => Promise<any>, cancelUndefined = true) => {
      signal.throwIfAborted();
      const value = await run();
      signal.throwIfAborted();
      if (cancelUndefined && value === undefined) throw new DOMException("Cursor Composer operation cancelled", "AbortError");
      return value;
    };
    return { ...ctx, cursorComposerSignal: signal, ui: { ...ctx.ui,
      input: (title: string, placeholder: string) => settle(() => ctx.ui.input(title, placeholder, { signal, secret: true })),
      select: (title: string, options: string[]) => settle(() => ctx.ui.select(title, options, { signal })),
      confirm: (title: string, message: string) => settle(() => ctx.ui.confirm(title, message, { signal }), false),
      editor: (title: string, prefill: string) => settle(() => ctx.ui.editor(title, prefill, { signal })),
    } };
  }
}
