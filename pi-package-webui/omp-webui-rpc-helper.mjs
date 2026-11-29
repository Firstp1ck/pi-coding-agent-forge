import { SessionManager, getActiveSkills } from "@oh-my-pi/pi-coding-agent";
import { InternalUrlRouter } from "@oh-my-pi/pi-coding-agent/internal-urls";
import { expandPath, splitDelimitedPathEntry, splitMixedUrlPathList, splitPathAndSelPreferringLiteral } from "@oh-my-pi/pi-coding-agent/tools/path-utils";
import registerHelper from "./lib/webui-helper-core.mjs";
import { filterOmpSkillPrompt, loadedOmpSkills, deniedSkillRead, filterOmpToolPayload } from "./lib/omp-resources.mjs";

export default function ompWebuiHelper(omp) {
  return registerHelper(omp, {
    host: "omp",
    getSkills: (api) => loadedOmpSkills(getActiveSkills(), api.getCommands()),
    filterSkillPrompt: filterOmpSkillPrompt,
    filterToolPayload: filterOmpToolPayload,
    deniedSkillRead: async (input, cwd, catalog, enabled) => {
      const router = InternalUrlRouter.instance();
      const parts = await splitMixedUrlPathList(input, cwd, (part) => router.canResolve(part) || /^https?:\/\//i.test(part))
        ?? await splitDelimitedPathEntry(input, cwd) ?? [input];
      const targets = await Promise.all(parts.map(async (part) => {
        const normalized = router.normalize(expandPath(part));
        return router.canResolve(normalized) ? router.split(normalized).path : (await splitPathAndSelPreferringLiteral(normalized, cwd)).path;
      }));
      return targets.map((target) => deniedSkillRead(target, cwd, catalog, enabled)).find(Boolean);
    },
    executeAction: async (action, payload, ctx) => {
      if (action === "sessions-list") return { sessions: payload.sessionDir
        ? await SessionManager.list(ctx.cwd, payload.sessionDir)
        : payload.scope === "all" ? await SessionManager.listAll() : await SessionManager.list(ctx.cwd) };
      if (action === "session-entries") return { entries: ctx.sessionManager.getBranch() };
      // The Pi queue editor accesses private Pi arrays. Never mutate OMP with it.
      if (action === "queue-remove" || action === "queue-mutate") throw new Error("OMP queue editing is unavailable in Web UI; use OMP native queue controls.");
    },
  });
}
