import { withFileMutationQueue, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerDocx } from "./src/extension.ts";
import { callSummary, resultSummary } from "./src/tools/render-summary.ts";

function rows(text: string) {
  return { render: () => [text], invalidate() {} };
}

export default function docxExtension(pi: ExtensionAPI): void {
  // OMP accepts native row renderers; its TUI has no legacy Text component.
  registerDocx(pi, withFileMutationQueue, (label) => ({
    renderCall: (args, theme) => rows(callSummary(label, args, theme)),
    renderResult: (result, options, theme) => rows(resultSummary(result, options, theme)),
  }), "omp");
}
