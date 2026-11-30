import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import type { ExtensionAPI as PiExtensionAPI } from "@earendil-works/pi-coding-agent";
import aurReview from "./index.ts";

export default function ompAurReview(omp: ExtensionAPI) {
  let lifetime = new AbortController();
  const invalidate = () => { lifetime.abort(); lifetime = new AbortController(); };
  omp.on("session_before_switch", invalidate);
  omp.on("session_before_branch", invalidate);
  omp.on("session_before_tree", invalidate);
  omp.on("session_switch", invalidate);
  omp.on("session_branch", invalidate);
  omp.on("session_tree", invalidate);
  omp.on("session_clear", invalidate);
  omp.on("session_shutdown", invalidate);
  aurReview(omp as unknown as PiExtensionAPI, { host: "omp", signal: () => lifetime.signal });
}
