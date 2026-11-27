import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { registerScopedResourceCommand } from "@firstpick/pi-utils/omp/scoped-resource-command";
import { registerToolsExtension } from "./src/tools-extension.ts";
import { filterOmpToolPayload } from "./src/omp-tool-payload.ts";

export default function toolsExtension(omp: ExtensionAPI) {
  return registerToolsExtension(omp as unknown as Parameters<typeof registerToolsExtension>[0], {
    host: "OMP", commandName: "firstpick-tools", registerCommand: registerScopedResourceCommand,
    filterRequest: filterOmpToolPayload,
  });
}
