import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerSkillBankManager } from "./index";

export default function skillBankManager(api: ExtensionAPI) {
  // Native batches must not overlap user-authorized package test executions.
  registerSkillBankManager(api, { concurrency: "exclusive" });
}
