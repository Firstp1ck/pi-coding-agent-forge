import { getAgentDir, type ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { createWebuiExtension } from "./index.ts";

export default function ompWebui(omp: ExtensionAPI) {
  return createWebuiExtension(omp as unknown as Parameters<typeof createWebuiExtension>[0], { agent: "omp", agentDir: getAgentDir() });
}
