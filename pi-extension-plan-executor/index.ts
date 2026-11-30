import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { matchesKey } from "@earendil-works/pi-tui";
import planExecutor from "./core.ts";

export default function planExecutorExtension(pi: ExtensionAPI) {
  planExecutor(pi, matchesKey);
}
