# Discovery sources and query patterns

Use this reference alongside `SKILL.md` to run Phase 1 (wide harvest) and Phase 2 (bulk inspect and gallery rendering). Adapt queries to the live tools available; never retry blocked routes indefinitely.

## Helper script (`scripts/discover.mjs`)

Zero-dependency Node.js (>=20) CLI bundled with this skill. Always write outputs into the host's sanctioned scratch directory.

```bash
# Phase 1: GitHub star bands (10..500, 500..3000, recent emerging, native/TUI pass) + Show HN Algolia
node scripts/discover.mjs harvest \
  --query "personal budgeting" --query "envelope budget" \
  --out <scratch>/leads.json

# Phase 2: Bulk-fetch LICENSE, full README, proof-of-life, verbatim install blocks, and screenshots
node scripts/discover.mjs inspect \
  --in <scratch>/leads.json --limit 35 \
  --download-media <scratch>/media \
  --out <scratch>/inspected.json

# Sample input with every field, then a check for missing facts
node scripts/discover.mjs example
node scripts/discover.mjs check --in <scratch>/verified.json

# Render self-contained interactive HTML gallery (embeds local inspected images by default)
node scripts/discover.mjs gallery \
  --in <scratch>/verified.json \
  --out <scratch>/gallery.html
```

Pass `--web-only` to `harvest` only when the user explicitly requests self-hosted web apps exclusively.

## High-yield primary lanes

Spend ~90% of discovery effort here:

1. **Code forges (direct + indexed):**
   - **GitHub:** `discover.mjs harvest` uses authenticated `gh search repos` when `gh` is logged in (falling back to GitHub REST search) across `stars:10..500`, `stars:500..3000`, recent pushes (`stars:0..100`), plus a native/TUI pass (`desktop OR tui OR gtk OR qt OR tauri OR terminal`).
   - **Non-GitHub forges (indexed web search):** Always attempt at least one non-GitHub forge pass:
     - `site:codeberg.org <job> desktop OR app`
     - `site:gitlab.com <job> open source`
     - `site:git.sr.ht <job>`
2. **Hacker News Show HN (Algolia API):**
   - Queried automatically by `discover.mjs harvest` via `https://hn.algolia.com/api/v1/search?tags=show_hn&query=...` (free, unauthenticated JSON). Extracts linked GitHub/Codeberg/GitLab repos from post URLs and `story_text`.
3. **Targeted builder subreddits (indexed web search):**
   - `site:reddit.com/r/selfhosted <job> "I built" OR "open source"`
   - `site:reddit.com/r/SideProject OR site:reddit.com/r/opensource OR site:reddit.com/r/coolgithubprojects <job>`
   - Plus the domain's dedicated subreddit (e.g., `site:reddit.com/r/Homebrewing open source app`, `site:reddit.com/r/personalfinance open source budget`).
4. **Screenshot-rich catalogues & curated lists:**
   - Flathub (`site:flathub.org/apps <job>`), Homebrew Cask (`site:formulae.brew.sh <job>`), F-Droid (`site:f-droid.org <job>`), AlternativeTo (`site:alternativeto.net <job> open source`), and `awesome-*` lists (`site:github.com "awesome-" <job>`). Catalogue pages often supply clean task screenshots and release package links directly.

## Light, bounded X and Discord searches

Always attempt X/Twitter and Discord briefly, without sinking budget into them:

- **X / Twitter (1–2 fast indexed queries max):**
  - `site:x.com <job> "I built" OR "open source"`
- **Discord (1–2 fast indexed queries max):**
  - `site:discord.com/servers <job> open source`
  - `site:discord.com/topics <job>`
- **Zero retries on blocks.** Empty or off-topic results are normal and expected — record `Attempted (no useful results)` or `Blocked/unavailable` in the coverage ledger and move on immediately. Never require a Discord/X login or join servers.

## Query rotation & architecture diversity

Rotate vocabulary instead of anchoring to one incumbent name:
- **Job synonyms:** core workflow nouns and verbs (e.g., `envelope budget`, `brew log`, `mash recipe`, `cashflow`).
- **Native / TUI terms:** `desktop`, `GTK`, `Qt`, `Tauri`, `TUI`, `Ratatui`, `Bubbletea`, `AppImage`, `Flatpak`, `SQLite`.
- **Builder terms:** `"I built"`, `"I made"`, `"Show HN"`, `"side project"`, `"local-first"`, `"offline"`.

## Optional video / GIF frame inspection

Prefer project-hosted GIFs and screenshots returned by `discover.mjs inspect`. If a strong candidate only has a YouTube/video demo and `yt-dlp` + `ffmpeg` are already installed:
- Bound metadata lookup (~30s) and extract 3–5 distinct frames into `<scratch>/media` without downloading whole long videos (`yt-dlp --ignore-config --no-cookies --no-playlist -g ...`).
- Never install decoders or bypass bot checks; on failure, fall back to stills or exclude the candidate.

## Stopping & coverage labels

- Aim for **25–40 raw deduplicated leads** in Phase 1 before filtering and inspecting media (many leads fail licensing, feature fit, or visual quality).
- Once primary lanes plus the quick X/Discord pass are accounted for, stop when the qualified count meets the target (**>=10** broad / **>=5** niche) with architecture variety, or when two varied pivots add no new qualified tools.
- Label each lane accurately in the coverage ledger: `Direct query`, `Indexed search`, `Attempted (no useful results)`, `Blocked/unavailable`, or `Skipped`.
