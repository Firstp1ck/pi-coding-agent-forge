import { buildSessionContext, formatSkillsForPrompt } from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { estimateStableInitialPromptFromPiContext } from "@firstpick/pi-utils/initial-prompt-estimate-service";
import { createStatsExtension } from "./stats.ts";

export default function statsExtension(pi: ExtensionAPI) {
  createStatsExtension(pi, {
    registerLifecycle: (reset) => {
      pi.on("session_start", reset);
      pi.on("session_tree", reset);
      pi.on("session_shutdown", reset);
    },
    buildSessionContext,
    formatSkillsForPrompt,
    snapshot: estimateStableInitialPromptFromPiContext,
  });
}
