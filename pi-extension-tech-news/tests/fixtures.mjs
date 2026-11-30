// Private fetch interceptors. Production URLs and credential resolution stay intact.
export const cve = "CVE-2026-11111";
export const rejected = "CVE-2026-22222";
export const socket = { items: [{ id: "socket-1", title: "Package safety fixture", url: "https://socket.dev/blog/fixture", summary: "Independent package report." }] };
export const daily = { id: "daily-1", title: "Daily fixture", url: "https://example.test/daily", numUpvotes: 7 };
export const reddit = { data: { children: [
  { data: { id: "sticky", title: "Excluded sticky", stickied: true } },
  { data: { id: "r-1", title: "Reddit fixture", subreddit: "rust", permalink: "/r/rust/comments/fixture", url: "https://example.test/rust", score: 3 } },
] } };
export const rss = '<rss><channel><title>Fixture</title><item><title>RSS fixture</title><description>Public fixture report.</description><link>https://nitter.net/fixture/status/1</link></item></channel></rss>';

export function responseFor(url, init = {}) {
  const u = new URL(url);
  if (u.hostname === "hacker-news.firebaseio.com") {
    if (!u.pathname.includes("/item/")) return [1, 2, 3];
    const id = Number(u.pathname.match(/item\/(\d+)/)[1]);
    return { id, title: `HN fixture ${id}`, url: `https://example.test/hn/${id}`, score: 10 - id,
      // Children are deliberately present: the public feed must not crawl them.
      kids: Array.from({ length: 150 }, (_, n) => 100 + n), descendants: 150 };
  }
  if (u.hostname === "socket.dev") return socket;
  if (u.hostname === "api.daily.dev") {
    if (u.pathname.includes("/public/")) return { data: [daily] };
    const query = JSON.parse(init.body).query;
    if (query.includes("mostUpvotedFeed")) return { data: { mostUpvotedFeed: { edges: [{ node: daily }] } } };
    if (query.includes("NewsFeedDailyDevSession")) return { data: { feed: { edges: [{ node: daily }] } } };
    return { data: { latest: [daily] } };
  }
  if (u.hostname === "www.reddit.com") return reddit;
  if (u.hostname === "api.x.com") return { data: [
    { id: "low", text: "Recent low engagement", created_at: "2026-11-02T00:00:00Z", public_metrics: { like_count: 1 } },
    { id: "high", text: "Older high engagement", created_at: "2026-11-01T00:00:00Z", author_id: "author", public_metrics: { like_count: 10, reply_count: 2 } },
  ], includes: { users: [{ id: "author", username: "fixture" }] } };
  if (u.hostname === "nitter.net") return rss;
  if (u.hostname === "services.nvd.nist.gov") return { vulnerabilities: [cve, rejected, "CVE-2026-33333", "CVE-2026-44444"].map((id, i) => ({ cve: {
    id, vulnStatus: i === 3 ? "Reserved" : "Analyzed", descriptions: [{ lang: "en", value: "NVD fixture details." }],
    metrics: { cvssMetricV31: [{ cvssData: { baseSeverity: i === 2 ? "MEDIUM" : "HIGH", baseScore: i === 2 ? 5 : 8.1 } }] },
    configurations: [{ nodes: [{ cpeMatch: [{ criteria: "cpe:2.3:a:fixture:widget:1.0:*:*:*:*:*:*:*" }] }] }],
  } })) };
  if (u.hostname === "www.cisa.gov") return { vulnerabilities: [{ cveID: cve, vulnerabilityName: "KEV fixture", shortDescription: "Exploited fixture.", requiredAction: "Apply patch", vendorProject: "Fixture", product: "Widget" }] };
  if (u.hostname === "api.github.com") return [{ cve_id: cve, summary: "GitHub fixture", severity: "high", html_url: "https://github.com/advisories/GHSA-fixture", vulnerabilities: [{ package: { ecosystem: "npm", name: "widget" }, vulnerable_version_range: "<2", patched_versions: "2" }] }];
  if (u.hostname === "api.first.org") return { data: [{ cve, epss: "0.42" }] };
  if (u.hostname === "api.osv.dev") return { id: u.pathname.endsWith(cve) ? cve : rejected, summary: "OSV fixture", details: "Independent OSV details.", affected: [{ ranges: [{ events: [{ fixed: "2" }] }] }] };
  if (u.hostname === "cveawg.mitre.org") return { cveMetadata: { cveId: u.pathname.endsWith(cve) ? cve : rejected, state: u.pathname.endsWith(cve) ? "PUBLISHED" : "REJECTED" } };
  throw new Error(`UNEXPECTED PRIVATE FIXTURE URL: ${url}`);
}

export function installFetch(override) {
  const requests = [];
  globalThis.fetch = async (url, init = {}) => {
    // Keep header values private: tests assert them in memory, never log them.
    requests.push({ url: String(url), init });
    const value = override ? await override(String(url), init) : responseFor(String(url), init);
    return new Response(typeof value === "string" ? value : JSON.stringify(value), { status: 200 });
  };
  return requests;
}
