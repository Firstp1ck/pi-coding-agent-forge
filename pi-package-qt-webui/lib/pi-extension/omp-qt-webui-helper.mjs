import { SessionManager, getActiveSkills } from "@oh-my-pi/pi-coding-agent";
import { lstat, realpath, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { InternalUrlRouter } from "@oh-my-pi/pi-coding-agent/internal-urls";
import { expandPath, splitDelimitedPathEntry, splitMixedUrlPathList, splitPathAndSelPreferringLiteral } from "@oh-my-pi/pi-coding-agent/tools/path-utils";
import { deniedSkillRead, filterOmpSkillPrompt, filterOmpToolPayload, loadedOmpSkills } from "@firstpick/pi-package-webui/lib/omp-resources.mjs";
import registerHelper from "./helper-core.mjs";
import { LIMITS } from "../backend/protocol.mjs";

export default function ompQtWebUiHelper(omp) {
  return registerHelper(omp, {
    host: "omp",
    getSkills: (api) => loadedOmpSkills(getActiveSkills(), api.getCommands()),
    filterSkillPrompt: filterOmpSkillPrompt,
    filterToolPayload: filterOmpToolPayload,
    deniedSkillRead: async (input, cwd, catalog, enabled) => {
      const router = InternalUrlRouter.instance();
      const parts = await splitMixedUrlPathList(input, cwd, (part) => router.canResolve(part) || /^https?:\/\//i.test(part)) ?? await splitDelimitedPathEntry(input, cwd) ?? [input];
      for (const part of parts) {
        const normalized = router.normalize(expandPath(part));
        const target = router.canResolve(normalized) ? router.split(normalized).path : (await splitPathAndSelPreferringLiteral(normalized, cwd)).path;
        const denied = deniedSkillRead(target, cwd, catalog, enabled);
        if (denied) return denied;
      }
    },
    snapshot: async (file) => {
      // Native open may migrate a file. Only the backend's bounded, private copy is eligible.
      const root = await realpath(os.tmpdir());
      const relative = typeof file === "string" ? path.relative(root, file).split(path.sep) : [];
      if (relative.length !== 2 || !/^qt-webui-session-snapshot-[A-Za-z0-9]+$/.test(relative[0]) || relative[1] !== "session.jsonl" || await realpath(file) !== file) throw new Error("A private snapshot copy is required");
      const info = await lstat(file);
      if (!info.isFile() || info.uid !== process.getuid() || (info.mode & 0o077) !== 0 || info.size > LIMITS.maxSnapshotInputBytes) throw new Error("The private snapshot copy is not safe to open");
      const manager = await SessionManager.open(file, undefined, undefined, { suppressBreadcrumb: true, throwIfMissing: true });
      const context = manager.buildSessionContext({ transcript: true });
      const selector = context.models.default;
      const separator = typeof selector === "string" ? selector.indexOf("/") : -1;
      const model = separator > 0 ? { provider: selector.slice(0, separator), modelId: selector.slice(separator + 1) } : null;
      const projection = JSON.stringify({ sessionId: manager.getHeader()?.id, cwd: manager.getHeader()?.cwd, name: manager.getSessionName() || "", leafId: manager.getLeafId(), messages: context.messages, thinkingLevel: context.thinkingLevel || "off", model });
      if (Buffer.byteLength(projection) > LIMITS.maxSnapshotOutputBytes) throw new Error("Native snapshot projection exceeds its output limit");
      // Large transcripts do not belong in the much smaller helper-notification channel.
      await writeFile(path.join(path.dirname(file), "projection.json"), projection, { mode: 0o600, flag: "wx" });
      return { written: true };
    },
  });
}
