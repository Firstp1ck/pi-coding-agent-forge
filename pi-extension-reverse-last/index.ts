import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { matchesKey } from "@earendil-works/pi-tui";
import reverseLastExtension from "./core.ts";

export default function reverseLastPi(pi: ExtensionAPI) {
  reverseLastExtension(pi, undefined, matchesKey);
}
