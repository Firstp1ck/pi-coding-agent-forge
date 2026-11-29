import { selectTuiModelProfile } from "./tui-model-profile-selector.mjs";
import { selectTuiResources } from "./tui-resource-selector.mjs";
import { selectTuiSetupOption } from "./tui-setup-option-selector.mjs";
import { registerScopedResourceCommandWithSelectors } from "../scoped-resource-command-core.mjs";

export function registerScopedResourceCommand(pi, config) {
  return registerScopedResourceCommandWithSelectors(pi, config, {
    selectTuiModelProfile, selectTuiResources, selectTuiSetupOption,
  }, "OMP");
}
