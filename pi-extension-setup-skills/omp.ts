import { getActiveSkills, type ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { registerScopedResourceCommand } from "@firstpick/pi-utils/omp/scoped-resource-command";
import { InternalUrlRouter } from "@oh-my-pi/pi-coding-agent/internal-urls";
import { expandPath, splitDelimitedPathEntry, splitPathAndSelPreferringLiteral } from "@oh-my-pi/pi-coding-agent/tools/path-utils";
import { setupOmpSkills } from "./omp-skills";

export default function setupSkills(pi: ExtensionAPI): void {
  setupOmpSkills(pi, getActiveSkills, registerScopedResourceCommand, async (input, cwd) => {
    // Use the reader's own aliases, literal-path preference and list parsing.
    const parts = await splitDelimitedPathEntry(input, cwd) ?? [input];
    return Promise.all(parts.map(async (part) => {
      const target = await splitPathAndSelPreferringLiteral(part, cwd);
      return InternalUrlRouter.instance().normalize(expandPath(target.path));
    }));
  });
}
