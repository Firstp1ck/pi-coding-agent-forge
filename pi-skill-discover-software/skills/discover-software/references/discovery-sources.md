# Discovery sources and query patterns

Use this reference while planning queries or following a lead. These are search ideas, not claims that any site's current API, login policy or query syntax is available. Adapt to live tools. Use the main skill for recommendation gates.

## Source families

| Surface | Places to try | Discovery and evidence strategy |
| --- | --- | --- |
| Code forges | GitHub, GitLab, Codeberg, other Forgejo/Gitea instances, SourceHut, Bitbucket | Native repository search where supported; otherwise public indexed search. Inspect README, license, releases, install docs and actual screenshots/demos. Follow mirrors to the declared canonical source. |
| Social and forums | Reddit, X/Twitter, Discord public server/topic pages; relevant Mastodon instances, Bluesky, Lemmy or Discourse communities | Seek creator announcements, development updates and demonstrations. Follow links to the actual project. Record whether the post/page was opened or only indexed, and whether its content is an original message or an automated summary. Attempt Reddit, X and Discord individually unless explicitly excluded or unavailable. |
| Launch and discussion | Show HN/Hacker News, Lobsters, Indie Hackers, relevant launch sites | Search launch descriptions and follow creator links. Comments may reveal alternate names, prior tools and niche competitors. Votes and repeated announcements do not verify claims. |
| Developer publishing | Personal blogs, Dev.to, YouTube, PeerTube and project-hosted videos | Look for "I built", "why I made", "side project", demos and development logs. Follow source links. A creator's actual demo can establish visual evidence, with provenance; a transcript cannot. |
| Catalogues and packages | Flathub, F-Droid, Homebrew, distribution registries, Winget/Scoop, language registries, relevant awesome lists | Use package metadata to discover names/platforms and documented CLI commands. Verify which maintainer owns a listing and whether the package/artifact still exists. Catalogue screenshots can provide visual evidence. Lists alone do not establish licensing or operation. |

Do not crawl every named service. Cover relevant families and pursue promising links; include at least one non-GitHub forge attempt or record why it could not be attempted. GitHub hosting is never required. Developer-owned source tarballs and other public source distributions can qualify.

## Search and media tools

Normal web search is a valid discovery route; platform APIs are optional. Select an available tool by capability and judge its actual results. A provider wrapper is not an independent index, and `site:` or domain-filtered searches remain indexed coverage even when they return long post excerpts. Inspect current schemas before calling tools; do not assume a tool exists because it is named here.

| Surface | Available route | Evidence and limitations |
| --- | --- | --- |
| Reddit | Public web search; Pi `web_search` with Brave or Exa when available | Seek creator/project announcements, then open relevant posts and follow source links. A successful search does not mean the post can be read by every fetcher. |
| X/Twitter | Brave-backed indexed search through Pi `web_search`, an available `brave_search` tool, or another relevant web index | Snippets are leads; direct reads may be blocked or empty. Verify project claims elsewhere when the original post cannot be read. |
| Discord | Public web search over `discord.com/servers` and `discord.com/topics`, followed by ordinary page reads | Public pages may show server descriptions, automated summaries or published messages. Coverage depends on server/channel eligibility and publication controls; it does not include arbitrary server history. |
| YouTube discovery | Existing `yt-dlp` public-site search; web search and project-linked demos complement it | Check the actual video identity, creator and project links. A search hit or metadata response is not visual evidence. |
| YouTube visual evidence | Existing `yt-dlp` stream resolution plus FFmpeg and an image-capable viewer, or a media tool exposing actual frames | Inspect several meaningful states from accessible media. Published demonstrations do not establish successful installation or current runtime behavior. |

Use the host's ordinary web search/open tools when they work. A second wrapper backed by the same index need not improve coverage. If results are empty, off-topic or violate a requested domain restriction, discard those results and try one genuinely different available provider within the existing budget. Keep failed attempts in the coverage ledger. Do not promise recall or future service availability from a successful request.

### Discord public content

Attempt Discord individually alongside Reddit and X within the existing social-search budget. Search `site:discord.com/servers <job or project>` and `site:discord.com/topics <job or project>` using the available web-search tool, then open relevant public pages and follow creator/project links. A Pi or Brave web-search wrapper may issue these queries when available. Do not require a Discord account, server membership, bot installation or API key, and do not join servers or use account tokens to expand coverage.

Distinguish a server description, an automated conversation summary, a published original message and an inaccessible in-app conversation. Summaries are leads and may be inaccurate; they do not verify project claims or pass the visual gate. Label coverage as indexed-only, public page opened, no useful results or blocked/unavailable, according to the actual actions. Opening a public summary is not reading the underlying message history or performing a server-wide search. Follow linked UI media and apply the normal inspection gate.

Check [Discord's feature announcement](https://discord.com/blog/making-content-from-discoverable-servers-easier-to-discover) and [current eligibility/content documentation](https://support.discord.com/hc/en-us/articles/44302319454359-Discoverable-Content-on-the-Web) when rollout or coverage matters. Only participating public channels in eligible Discoverable Servers contribute; admin/member settings and publication dates restrict which content appears. Private/restricted channels and general historical messages are outside this public route. Server eligibility describes source coverage, not a popularity or age requirement for software candidates; small-project announcements in larger communities can still be useful.

### Pi web-search adapters

[`pi-web-access`](https://github.com/nicobailon/pi-web-access#tools) provides `web_search`, `fetch_content` and `get_search_content`. Its `web_search` is a provider router, not a Reddit/X/Discord/YouTube API. Check the configured provider instead of assuming its default is suitable. Example calls when Brave is already configured:

```javascript
web_search({query: 'offline bookmark manager I built', domainFilter: ['reddit.com'], provider: 'brave', numResults: 5})
web_search({query: '"I built" "kanban"', domainFilter: ['x.com', 'twitter.com'], provider: 'brave', numResults: 5})
web_search({query: 'open source local-first demo', domainFilter: ['youtube.com'], provider: 'brave', numResults: 5})
web_search({query: 'local-first notes', domainFilter: ['discord.com'], provider: 'brave', numResults: 5})
```

Substitute the user's job and rotate vocabulary. Exa is an independent alternative through `provider: 'exa'` when available, including its keyless MCP route where supported. Keyless access is not a permanent availability guarantee. `get_search_content` pages through a stored response; it is not a fresh search or independent source. Keep the same MCP process/session when using its response IDs.

Pi-native search should use the ordinary `none` workflow, which avoids opening the curator/browser. Do not use `provider: 'all'` for routine discovery: it fans out requests and may consume multiple configured accounts. Keep provider choices bounded and use existing configuration.

Credential names differ: `pi-web-access` documents `BRAVE_API_KEY`/`braveApiKey`; the separate [`brave_search` extension](https://www.npmjs.com/package/@firstpick/pi-extension-brave-search) reads `BRAVE_SEARCH_API_KEY`. Do not assume one configures the other. Never read credentials into model-visible output or modify settings just to satisfy discovery. Prefer the tool already exposed by the active host.

[`pi-web-access` standalone MCP](https://github.com/nicobailon/pi-web-access#use-from-other-agents-mcp) and its Pi-native extension expose different capabilities. Version 0.48.0 standalone MCP excludes Pi's video prompts/frames, direct image fetches and OpenAI search through Pi's ChatGPT sign-in. Check current documentation and the actual tool schema; a Pi installation alone does not make those features callable from another host. Pi-native `fetch_content({url, timestamp: '00:30-02:15', frames: 3})` is an option only when that runtime exposes it. A generated video description is not an inspected image. Validate returned image blocks with the active image-capable tool before claiming visual verification.

### YouTube without an API key

When already installed, [`yt-dlp`](https://github.com/yt-dlp/yt-dlp#usage-and-options) can search the public site without downloading whole videos:

```bash
yt-dlp --ignore-config --no-cookies --flat-playlist --skip-download \
  --socket-timeout 10 --retries 0 --extractor-retries 0 \
  --print '%(id)s | %(title)s | %(webpage_url)s' \
  'ytsearch3:<job> local-first demo'
```

Replace the placeholder with relevant terms. Record this as **source-site search via yt-dlp (unofficial extractor)**, not the official YouTube Data API or an indexed web search. Read metadata/descriptions for promising video URLs when needed; flat results are leads and may lack creator/source details. Follow project and creator links rather than interpreting a title as proof of licensing or local operation.

For visuals, resolve a public video's stream with `yt-dlp --ignore-config --no-cookies --no-playlist -g` and a bounded video format, then seek to representative times with the existing FFmpeg. Keep signed stream URLs internal; cite the stable watch URL and frame times. Bound metadata resolution to roughly 35 seconds, each frame extraction to roughly 30 seconds, and inspect about 3–5 meaningful frames within the run budget. Use the active host's resource launcher and scratch rules. Do not download an entire long video, load browser cookies, change extractor identity to get around a block, or install missing tools. A successful metadata read does not prove stream/frame extraction works. On a restriction, 403, bot check or unavailable stream, stop that route and seek project-hosted media or inspectable stills. A thumbnail only counts if it actually shows usable real UI; a title card or promotional composite fails the visual gate.

### Optional APIs, not mandatory dependencies

- **YouTube Data API:** [`search.list`](https://developers.google.com/youtube/v3/docs/search/list) offers structured video discovery/filtering. It requires a configured Google project and credentials as described in the [getting-started guide](https://developers.google.com/youtube/v3/getting-started). It does not return demonstration frames. [`captions.download`](https://developers.google.com/youtube/v3/docs/captions/download) requires permission to edit the video's captions, so it is not a general public-transcript solution. Use a configured supported adapter if available; do not create a project/key just for a search.
- **Reddit Data API:** use an existing approved read-only connector when available. [Reddit's access documentation](https://support.reddithelp.com/hc/en-us/articles/14945211791892-Developer-Platform-Accessing-Reddit-Data) describes approval and usage requirements. Do not treat an anonymous `.json` URL, mirror or scraping proxy as a guaranteed fallback after a block.
- **X API:** an already configured [Search Posts](https://docs.x.com/x-api/posts/search/introduction) connector can provide structured results. Check the endpoint's actual time window, access requirements and pagination without turning that window into a project-age filter.
- **Grok X Search:** [`x_search`](https://docs.x.ai/developers/tools/x-search) is another documented option. Pi's [xAI adapter](https://github.com/nicobailon/pi-web-access#xai-grok) requires existing credentials and explicit `x_search` configuration; `provider: 'xai'` alone defaults to web search in version 0.48.0. Model-generated answers and cited posts require separate evidence labels. Do not enable a paid provider, change configuration, or access browser credentials automatically.

API capabilities and quotas change. Check current primary docs when using a route, respect existing access/budget limits, and report untested/unavailable routes as such. Documentation alone does not establish a working configured capability.

## Query rotation

Build short, separate queries from a few facets rather than requiring all terms in one query:

- Job words: the problem, the work object, or an action; use synonyms beyond an incumbent's name.
- Personal/local words: personal, single-user, offline, local-first, desktop, local files, SQLite, Markdown, single binary, self-hosted, localhost.
- Builder words: "I built", "I made", "side project", "hobby", "Show HN", alpha, beta, first release.
- Visual words: demo, GIF, screencast, walkthrough, terminal recording, asciinema, screenshots.
- Runtime clues where useful: Tauri, Electron, Qt, GTK, native, web, TUI. Rotate these; do not filter every search to one stack.

Examples with placeholders, to adapt rather than copy literally:

```text
<job synonyms> offline "I built"
<job> local-first demo
site:codeberg.org <job> desktop
site:gitlab.com <job> offline
site:git.sr.ht <job>
site:reddit.com <job> "open source" demo
site:x.com <job> "I built"
site:twitter.com <job> local-first
site:discord.com/servers <job> "open source"
site:discord.com/topics <job or project>
"Show HN" <job> offline
site:lobste.rs <job> desktop
<job> "why I built" source
<job> screencast open source
```

For a GitHub-specific branch, use documented live-supported qualifiers such as `in:description,readme`, `archived:false`, `created:>YYYY-MM-DD`, `pushed:>YYYY-MM-DD`, or `stars:<N`. Replace placeholders using the current date and observed result sizes. Try separate unfiltered and recent/low-star passes; include zero-star projects. Avoid imposing one star ceiling, date range, language or license family on every query. Other forges do not necessarily support GitHub syntax. Search-engine `site:` queries have partial coverage and do not count as direct source searches.

Recency bands help locate overlooked projects; they do not create a minimum project age, stable-release requirement or major ranking weight. A newly published tool can qualify immediately on the same functional, license, local-use, installation and visual evidence as any other tool. Report specific observed limitations rather than maturity assumptions.

A promising lead can supply new vocabulary, project topics, a creator's announcement, linked competitors or an authoritative package ID. Spend pivots on those rather than repeating the original SEO-friendly query. Treat a named seed as a design reference; finding it after being told its name is not blind discovery evidence.

## Proportional bounds and stopping

Count substantive discovery queries separately from source reads and media inspection; don't skip verification to meet a query quota. Batch independent retrievals where supported.

- Quick follow-up: roughly 6–10 discovery queries when new discovery is needed; reuse already inspected evidence where still applicable. This mode updates an existing result, not a substitute for a full requested list.
- Niche category: target at least 5 qualified tools; start with roughly 12–25 queries and budget primary-source and visual inspection for all 5.
- Broad/less-niche category: target at least 10 qualified tools; start with roughly 20–35 queries and budget primary-source and visual inspection for all 10. Inspect more raw leads than the target because many will fail the gates.
- Deeper discovery or an explicit count: scale the plan to the request and state the time/query bounds.

These are starting budgets, not mandatory query counts or proof of sufficient coverage. Plan a full run for up to about 30 minutes in a niche category or 45 minutes in a broad category; apply a tighter user/runtime limit first. Allocate effort to the requested constraints and adapt remaining work to actual latency. Batch independent reads and inspect sources that establish several facts together. Bound individual reads/media operations with available tool timeouts, favor short/project-hosted demos, and avoid downloading whole long videos just to inspect a few frames. Inspect about 3–5 distinct frames for a useful sequence when feasible; start with the strongest candidates. Do not exceed bounds or add agents automatically to reach a count.

Before an early stop, complete or explicitly account for: a forge lane including a non-GitHub attempt, Reddit, X, Discord, a blog/video/launch lane, and a small/recent-project pass with varied terminology. Once source coverage is accounted for, the search may stop when the declared minimum is met, or when two varied rounds add no new qualified candidates. Reaching at least 10 qualified tools for a broad category or at least 5 for a niche one satisfies the default count target without requiring further search to establish saturation. These minimums are not caps: include additional qualified matches when found, within the declared search and verification bounds. Fewer than 10 for a broad category, or fewer than 5 for a niche one, is an explicitly incomplete result. Stop at the cap even with zero results and report the actual count, shortfall and incomplete coverage. Do not relabel the category, duplicate editions or omit verification to inflate the count. Mainstream-only results call for a long-tail pivot within the existing budget, not lower standards or unbounded extensions.

## Finding installation and media evidence

Look for README installation sections, versioned docs, releases and authoritative registry/package pages. Record and return the exact page URL where each command was found, with an installation-section anchor when available; a project homepage alone is insufficient unless that page actually contains the supporting instructions. Link every source used for a multi-page install sequence. A registry is primary evidence for its own package ID/command, not necessarily for the upstream license or offline behavior. Identify community-maintained packages as such. Check the target version/architecture or documented source-build target and disclose missing details instead of filling them in.

Look for README-linked videos/GIFs, documentation galleries, release demonstrations, catalogue screenshots and creator posts. View the actual media with available image/video tools. Resolve relative image links against the correct source revision. If extracting frames, preserve a source URL and frame times/indices; prefer different meaningful UI states. An ordinary third-party screenshot is admissible visual evidence with attribution, but cannot establish installation success, licensing, offline use or current behavior. If current-version compatibility of a visual is contradicted, find applicable evidence or exclude.

## Access limitations

Prefer an available connected source tool when it can do the job; use public search/fetch when it cannot. A source-native query, an indexed search hit, an opened post and an inspected image are different observations. An indexed title or snippet may supply a lead even when the post cannot be opened; say so and verify requirements elsewhere.

After a blocked/login-gated/rate-limited response, use a supported public alternative or move on. Never invent social posts, retry indefinitely, bypass controls, or require the user to provide an account merely to complete discovery. Report skipped or inaccessible routes and actual errors concisely. No useful results is not the same as a login failure, and neither proves the absence of projects.
