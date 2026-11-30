import { Text } from "@earendil-works/pi-tui";
import { callSummary, resultSummary } from "./render-summary.ts";

export function compactRenderCall(label: string) {
  return (args: Parameters<typeof callSummary>[1], theme: Parameters<typeof callSummary>[2]) => new Text(callSummary(label, args, theme), 0, 0);
}
export function compactRenderResult(...args: Parameters<typeof resultSummary>) {
  return new Text(resultSummary(...args), 0, 0);
}
