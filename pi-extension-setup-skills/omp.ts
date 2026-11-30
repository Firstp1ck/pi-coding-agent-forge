import { getActiveSkills, type ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { registerScopedResourceCommand } from "@firstpick/pi-utils/omp/scoped-resource-command";
import { InternalUrlRouter } from "@oh-my-pi/pi-coding-agent/internal-urls";
import { expandPath, splitDelimitedPathEntry, splitMixedUrlPathList, splitPathAndSelPreferringLiteral } from "@oh-my-pi/pi-coding-agent/tools/path-utils";
import { setupOmpSkills } from "./omp-skills";

export default function setupSkills(pi: ExtensionAPI): void {
  setupOmpSkills(pi, getActiveSkills, registerScopedResourceCommand, async (input, cwd) => {
    const router = InternalUrlRouter.instance();
    // Native read splits mixed URL/file lists before routing, and routes URL
    // selectors without probing them as literal filesystem paths.
    const parts = await splitMixedUrlPathList(input, cwd, (part) => router.canResolve(part) || /^https?:\/\//i.test(part))
      ?? await splitDelimitedPathEntry(input, cwd) ?? [input];
    return Promise.all(parts.map(async (part) => {
      const normalized = router.normalize(expandPath(part));
      if (router.canResolve(normalized)) return router.split(normalized).path;
      return (await splitPathAndSelPreferringLiteral(normalized, cwd)).path;
    }));
  });
}
