import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import wikiToolsExtension from "./index.ts";

export default function wikiToolsOmpExtension(omp: ExtensionAPI) {
  // Native dialogs and leading tool arguments match these shared registrations.
  const api = Object.create(omp);
  api.registerTool = (tool: Parameters<ExtensionAPI["registerTool"]>[0]) => {
    omp.registerTool({ ...tool, concurrency: "exclusive" });
  };
  wikiToolsExtension(api);
}
