import { completeSimple } from "@earendil-works/pi-ai/compat";
import { getMarkdownTheme } from "@earendil-works/pi-coding-agent";
import { Markdown } from "@earendil-works/pi-tui";
import { createSessionSummaryExtension as createSummary } from "./session-summary-core.ts";

export function createSessionSummaryExtension(options = {}) {
  return createSummary({ completeFn: completeSimple, renderMarkdown: (text: string) => new Markdown(text, 1, 1, getMarkdownTheme()), ...options });
}
export default createSessionSummaryExtension();
