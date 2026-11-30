import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import wikiToolsExtension from "./index.ts";

export default function wikiToolsOmpExtension(omp: ExtensionAPI) {
  let pending: AbortController | undefined;
  const cancel = () => pending?.abort();
  for (const event of ["session_switch", "session_branch", "session_tree", "session_clear", "session_shutdown"] as const) omp.on(event, cancel);
  const api = Object.create(omp);
  api.registerTool = (tool: Parameters<ExtensionAPI["registerTool"]>[0]) => {
    omp.registerTool({ ...tool, concurrency: "exclusive" });
  };
  api.registerCommand = (name: string, command: Parameters<ExtensionAPI["registerCommand"]>[1]) => {
    if (name !== "wiki-create") return omp.registerCommand(name, command);
    omp.registerCommand(name, { ...command, async handler(args, ctx) {
      if (pending) {
        ctx.ui.notify("wiki-create is already open.", "warning");
        return;
      }
      pending = new AbortController();
      try { await command.handler(args, ctx); }
      finally { pending = undefined; }
    } });
  };
  wikiToolsExtension(api, () => pending?.signal);
}
