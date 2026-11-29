import { AgentSession, formatSkillsForPrompt } from "@earendil-works/pi-coding-agent";
import registerHelper from "./lib/webui-helper-core.mjs";

export default function webuiRpcHelper(pi) {
  return registerHelper(pi, { AgentSession, formatSkillsForPrompt });
}
