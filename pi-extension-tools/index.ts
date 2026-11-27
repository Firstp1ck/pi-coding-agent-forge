import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerScopedResourceCommand } from "@firstpick/pi-utils/scoped-resource-command";
import { registerToolsExtension } from "./src/tools-extension.ts";
import { initializeT3ResourceProfilesCompatibility } from "./src/t3-resource-profiles-compat.ts";
export { toolSourceLabel, toolResourcePresentation } from "./src/tools-extension.ts";

export default function toolsExtension(pi: ExtensionAPI) {
  registerToolsExtension(pi, { host: "Pi", commandName: "tools", registerCommand: registerScopedResourceCommand });
  return initializeT3ResourceProfilesCompatibility(pi);
}
