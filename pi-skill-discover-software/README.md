# Discover Software

Find lesser-known open-source apps you can run locally for free, compare their real interfaces side-by-side in an interactive HTML gallery, and get verbatim install or build commands.

## Helpful when

- Search results keep returning the same established mainstream products.
- You want hobby projects, solo-developer launches, and native or terminal tools alongside self-hosted apps.
- You want to inspect real application screens side-by-side before deciding what to install or build from source.

## What to share with Pi

- The core job you want to do and must-have features.
- Your operating system, architecture, and preferred style (native desktop app, terminal UI, local web server, or a mix).
- Tools you already know, UI styles you like, and any default filter you want to change.

## Try asking

> Find lesser-known open-source personal budgeting apps for Linux. Include native desktop and terminal tools as well as self-hosted apps, plus new solo projects. I want free local use, an appealing UI, and exact install or source-build commands linked to their documentation.

You can also start with `/skill:discover-software` to load the workflow explicitly.

## What you'll get

- An **interactive HTML gallery** (plus a short ranked chat summary) comparing inspected screenshots and demo frames side-by-side, filterable by UI tier, architecture (`Native`, `Local server`, `TUI`), install type, and release status.
- At least 10 qualified tools for broad categories or at least 5 for niche ones, with partial/adjacent tools kept in a separate footer instead of padding the list.
- Ranked acquisition paths — **CLI install** (preferred), **Release binary/package**, or **Source build** — with complete verbatim command blocks labelled "documented, not run" and linked directly to the supporting documentation section.
- Verified open-source licensing, local-use details, age-neutral proof-of-life labels (**Shipped release** vs **Early prototype**), and an honest source-coverage summary.

## Keep in mind

Your agent needs web search, page reading, image viewing, and Node.js 20+ for the bundled discovery helper. It never executes candidate install or build commands. Published screenshots show visible layout and craft only; they do not prove runtime reliability, keyboard navigation, or accessibility.

## Install

```bash
pi install npm:@firstpick/pi-skill-discover-software
```

Start a fresh session, then ask for a search like the example above. Installation adds the skill and its zero-dependency helper; it does not configure search services or API accounts.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for requirements, source coverage, filters, gallery details, privacy, and troubleshooting. Contributors can use [DEVELOPMENT.md](DEVELOPMENT.md) for implementation, testing, and release checks.
