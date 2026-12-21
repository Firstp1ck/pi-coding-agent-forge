# Discover Software technical reference

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Requirements and compatibility

This package supplies an Agent Skills workflow and a zero-dependency Node.js helper. It installs no npm dependencies, hooks, or background services. Pi discovers the skill automatically after installation. Other Agent Skills hosts can use the instructions when they support the required tools; installation and tool names vary by host. OMP and other hosts have not been verified for this package.

Required host capabilities:

- **Node.js 20 or newer** to run the bundled discovery and gallery helper.
- **Live web search and page reading** for non-GitHub forges, builder communities, catalogues, and documentation.
- **An image-capable viewer** to inspect real task screenshots and demo frames. Without visual inspection, the workflow stops and reports the blocked gate rather than returning unverified picks.

Optional host tools (never installed automatically):

- **Authenticated GitHub CLI (`gh`)** for higher-quota, star-banded repository discovery. When absent or logged out, the helper falls back to public search.
- **Existing `yt-dlp` and FFmpeg** when extracting representative frames from public video demonstrations.

## Default filters and ranking

Every qualified recommendation passes these defaults unless you explicitly waive a filter:

- **Open-source license:** Verified from the project's actual license file. Missing, ambiguous, or source-available licenses fail the default gate.
- **Free local core workflow:** The requested workflow must run on your hardware without paid tiers or mandatory remote services. Optional paid sync or extra services are allowed when disclosed. Architecture is labelled separately as **Native**, **Local server**, or **TUI**; a browser interface served on localhost is a local server, not a native offline app.
- **Real local acquisition path (ranked):** Any real, free way to obtain and run the app locally qualifies, ranked in order of convenience:
  1. **CLI install** (preferred) — package managers, container commands, or documented terminal installs.
  2. **Release binary/package** — prebuilt `.AppImage`, `.deb`, `.rpm`, `.dmg`, or release archive downloads.
  3. **Source build** — documented compilation or build steps from public source code.
  All quoted commands are copied verbatim as complete blocks from their linked documentation section and labelled **documented, not run**.
- **Strict core feature fit:** Qualified tools must actually perform the core job requested. Useful neighboring tools that lack a required capability (such as an expense tracker without budgeting) are listed separately under **Adjacent / Partial fit** and do not count toward the qualified total.
- **Real & functional (age-neutral):** New, alpha, beta, first-release, and solo projects receive no maturity penalty. To filter out unbuilt demos or mockups, the workflow checks commit depth, releases or build artifacts, and real codebase layout, labelling projects **Shipped release** or **Early prototype**.
- **Architecture diversity:** Unless you ask exclusively for self-hosted web apps, the search explicitly includes a native desktop and terminal pass alongside local-server apps.

## Visual curation (built-in 3-tier UI filter)

Every candidate requires visual inspection of a real task screen — never a logo, title card, marketing hero, or concept mockup. Animated GIFs and multi-frame demos are preferred when available; clear still screenshots qualify as well.

Candidates are sorted into three built-in visual tiers:

- **Standout UI:** Polished, cohesive layout with strong hierarchy, spacing, and visual craft.
- **Clean & Functional:** Clear hierarchy, legible typography, consistent controls, and pleasant everyday usability.
- **Cut:** Cluttered, dated, broken layout, or generic unpolished template — excluded with a concrete visual reason.

One top-level notice states that screenshots and demo frames show visible design only and do not verify current runtime behavior, keyboard navigation, semantic accessibility, persistence, or error recovery.

## Result sizes and interactive HTML gallery

- **Minimum targets (not caps):** At least **10** distinct qualified tools for broad categories and at least **5** for niche categories. Explicit count requests override these defaults.
- **Shortfalls stay honest:** If verified candidates fall short of the minimum, the output is labelled incomplete with the actual count, shortfall, and stopping reason. Filters are never loosened and broad categories are never reclassified to hide a gap.
- **Default output:** A self-contained interactive HTML gallery (presented via your client's supported display or clickable link) paired with a concise ranked chat summary. The gallery supports side-by-side screenshot inspection with a full-size lightbox, interactive filtering (UI tier, architecture, install path, release status, text search), sorting, one-click verbatim install copying, and separate sections for adjacent tools, exclusions, and source coverage.

Before rendering, the helper can check that every listed app has its license link, install source, labels and a usable image, and that no repository appears twice. Pi runs this check for you. An app with a gap is completed or left out.

## Source coverage

Discovery uses a two-phase funnel: first harvesting 25–40 deduplicated leads before inspecting media, then bulk-fetching metadata, documentation, and screenshots for curation.

Primary search effort focuses on high-yield indie sources:

- **Code forges:** Star-banded and recent-activity GitHub searches plus indexed searches on non-GitHub forges such as Codeberg, GitLab, and SourceHut.
- **Show HN:** Recent and historical solo-developer launches.
- **Builder communities:** Targeted searches across `r/selfhosted`, `r/SideProject`, `r/opensource`, `r/coolgithubprojects`, and relevant domain subreddits.
- **Screenshot-rich catalogues:** Flathub, Homebrew Cask, F-Droid, AlternativeTo, and curated `awesome-*` lists.

**X/Twitter and Discord** are searched lightly with 1–2 fast indexed queries each and no retries on blocks. Empty or unavailable results on those platforms are expected, recorded in the coverage ledger, and never treated as a failure.

## Privacy, safety, and limits

- All discovery actions are read-only against public sources. Candidate install or build commands are never executed.
- Search terms and inspected URLs are sent to your configured search providers and the public hosts being checked; do not include private data in search prompts.
- Temporary downloaded screenshots and generated gallery files are stored in your host's scratch area. No persistent database, account, or package-specific config is created.
- Published screenshots and release metadata can lag behind the latest source code; version or platform uncertainties are disclosed when known.

## Troubleshooting

- **Skill not found:** Start a fresh Pi session after installing and confirm the package is enabled. Explicit invocation is `/skill:discover-software`.
- **GitHub rate limits:** Log in with `gh auth login` to use authenticated GitHub search quotas; otherwise the workflow falls back to unauthenticated search and public indexed results.
- **Blocked source or empty social results:** The workflow continues through accessible lanes and records the gap in the coverage ledger without retrying blocked routes.
- **Too few qualified candidates:** Review the **Adjacent / Partial fit** and **Exclusions** sections in the gallery; waive a specific default filter (such as open-source licensing or local-only operation) in a follow-up if you want to widen the scope.

## Updates and removal

Use your host's standard package manager to update or remove `@firstpick/pi-skill-discover-software`. Removing it leaves no hooks, background services, or installed candidate apps behind.
