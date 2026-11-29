import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import type { ExtensionAPI as PiExtensionAPI } from "@earendil-works/pi-coding-agent";
import { jsx } from "@oh-my-pi/pi-tui";
import newsFeedExtension from "./core.ts";
import { newsPreview } from "./omp-render.ts";

export default function ompTechNews(omp: ExtensionAPI) {
  let setup = new AbortController();
  const cancelSetup = () => { setup.abort(); setup = new AbortController(); };
  omp.on("session_start", cancelSetup);
  omp.on("session_switch", cancelSetup);
  omp.on("session_branch", cancelSetup);
  omp.on("session_tree", cancelSetup);
  omp.on("session_clear", cancelSetup);
  omp.on("session_shutdown", cancelSetup);

  const adapted = new Proxy(omp, {
    get(target, key) {
      if (key === "registerTool") return (tool: any) => target.registerTool({
        ...tool,
        concurrency: "exclusive",
        renderResult: (result: any, options: any) => jsx("text", { children: newsPreview(
          result.content.filter((block: any) => block.type === "text").map((block: any) => block.text ?? "").join("\n"),
          result.details, options.expanded,
        ) }),
      });
      if (key === "registerCommand") return (name: string, command: any) => {
        target.registerCommand(name, { ...command, handler: async (args: string, ctx: ExtensionContext) => {
          const ui = { ...ctx.ui, notify: (message: string, level?: string) =>
            ctx.ui.notify(message, level === "success" ? "info" : level as "info" | "warning" | "error" | undefined) };
          if (name !== "news-setup") {
            // Native custom-message delivery and widget cleanup redraw the
            // status area after the handler. Let both settle before notifying.
            const notices: Array<[string, string | undefined]> = [];
            const result = await command.handler(args, { ...ctx, ui: { ...ui,
              notify: (message: string, level?: string) => { notices.push([message, level]); },
            } });
            ctx.setTimeout(() => { for (const [message, level] of notices) ui.notify(message, level); }, 0);
            return result;
          }
          cancelSetup();
          const signal = setup.signal;
          const dialog = async (run: () => Promise<string | undefined>) => {
            signal.throwIfAborted();
            const value = await run();
            // A dialog can settle in the same turn as a session change. Never
            // persist its answer or open the next dialog after that boundary.
            signal.throwIfAborted();
            if (value === undefined) throw new DOMException("News setup cancelled", "AbortError");
            return value;
          };
          try {
            await command.handler(args, { ...ctx, signal, ui: { ...ui,
              select: (title: string, options: string[]) => dialog(() => ctx.ui.select(title, options, { signal })),
              input: (title: string, placeholder?: string) => dialog(() => ctx.ui.input(title, placeholder, {
                signal, secret: !title.includes("Nitter"),
              })),
            } });
          } catch (error) {
            if (signal.aborted || (error instanceof Error && error.name === "AbortError")) {
              ctx.ui.notify("News setup cancelled.", "warning");
              return;
            }
            throw error;
          }
        } });
      };
      return Reflect.get(target, key);
    },
  });
  newsFeedExtension(adapted as unknown as PiExtensionAPI, (_text, options, message) => jsx("text", {
    children: newsPreview(String(message.content ?? "No news details available."), message.details, options.expanded),
  }));
}
