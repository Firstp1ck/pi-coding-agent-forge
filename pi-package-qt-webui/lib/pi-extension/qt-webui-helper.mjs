import { formatSkillsForPrompt } from "@earendil-works/pi-coding-agent";
import registerHelper from "./helper-core.mjs";
export { HELPER_COMMAND, RESPONSE_PREFIX } from "./helper-core.mjs";

export default function qtWebUiHelper(pi) {
  return registerHelper(pi, { host: "pi", formatSkillsForPrompt });
}
