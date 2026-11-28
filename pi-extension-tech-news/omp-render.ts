type Entry = { source: string; title: string; sources?: string[]; cve?: string; severity?: string };
type Details = { entries?: Entry[] };

const labels: Record<string, string> = {
  hackernews: "Hacker News", socket: "Socket.dev Blog", dailydev: "daily.dev",
  reddit: "Reddit", twitter: "Twitter/X", vuln: "CVE Intelligence",
};

/** Keep every source visible when OMP collapses a long feed. Saved text is unchanged. */
export function newsPreview(text: string, details: Details | undefined, expanded: boolean): string {
  if (expanded || text.split("\n").length <= 12) return text;
  const entries = details?.entries;
  if (!entries?.length) return `${text.split("\n").slice(0, 12).join("\n")}\n[Ctrl+O to expand.]`;
  const sources = [...new Set(entries.map((entry) => labels[entry.source] ?? entry.source))];
  const evidence = [...new Set(entries.flatMap((entry) => entry.sources ?? []))];
  return [text.split("\n")[0], `Sources: ${sources.join(", ")}`,
    ...(evidence.length ? [`Evidence: ${evidence.join(", ")}`] : []),
    ...entries.slice(0, 6).map((entry) => `[${labels[entry.source] ?? entry.source}] ${entry.cve ? `${entry.cve}${entry.severity ? ` (${entry.severity})` : ""} — ` : ""}${entry.title}`),
    `[${entries.length} stories. Ctrl+O to expand.]`].join("\n");
}
