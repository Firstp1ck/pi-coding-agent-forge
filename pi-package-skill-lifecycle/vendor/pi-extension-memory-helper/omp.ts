import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerMemoryHelper } from "./index";

export default function memoryHelper(pi: ExtensionAPI) {
  // Native OMP schedules tool batches by concurrency, not Pi executionMode.
  registerMemoryHelper(pi, { concurrency: "exclusive" });
}
