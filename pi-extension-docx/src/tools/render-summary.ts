type Theme = { fg(name: string, text: string): string; bold(text: string): string };
export function callSummary(label: string, args: Record<string, unknown>, theme: Theme): string {
  return `${theme.fg("toolTitle", theme.bold(label))} ${theme.fg("muted", String(args.path ?? args.revisionId ?? args.beforePath ?? ""))}`;
}
export function resultSummary(result: { details?: Record<string, unknown>; content?: Array<{ type: string; text?: string }> }, options: { isPartial?: boolean; expanded?: boolean }, theme: Pick<Theme, "fg">): string {
  if (options.isPartial) return theme.fg("warning", "Working…");
  const details = result.details ?? {};
  const summary = [details.revisionId ? `revision ${details.revisionId}` : undefined, details.sourceSha256 ? `sha ${String(details.sourceSha256).slice(0, 12)}` : undefined, details.destinationPath ? `→ ${details.destinationPath}` : undefined, details.truncated ? `full report: ${details.artifactPath}` : undefined].filter(Boolean).join(" ") || result.content?.find((item) => item.type === "text")?.text?.split("\n")[0] || "Done";
  return theme.fg(details.ok === false ? "error" : "success", summary);
}
