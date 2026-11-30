# Technical reference: Tech News for Pi

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

## Install

```bash
pi install npm:@firstpick/pi-extension-tech-news
```

## Commands

- `/news` — show a small combined technology feed.
- `/news <source> <limit>` — choose a source and number of stories.
- `/news-save` — show and save the general feed.
- `/news-sec` — show security-focused news.
- `/news-sec-save` — show and save the security feed.
- `/news-setup` — configure optional signed-in sources.

In OMP, cancelling setup or changing sessions before the settings are saved discards the unfinished answers, including an answer that has just closed its dialog. Saved settings from an earlier completed setup remain in place.

Examples:

```text
/news socket 10
/news reddit 20 hot
/news dailydev 10 recent
/news twitter 20 engagement accounts=CISAgov,TheHackersNews
/news-sec 25 hot
```

General feeds are saved under `~/.pi/NEWS/GENERAL/`; security feeds use `~/.pi/NEWS/SECURITY/`. These locations intentionally remain shared by Pi and OMP. `PI_CODING_AGENT_DIR` redirects the agent environment file, but does not redirect news output.

The `news_feed` and `news_sec` tools also save their results. Each save command fetches and writes a note; repeating identical save arguments suppresses another displayed feed in the loaded extension, but still writes the requested note. Expanding or redrawing a result never saves another copy.

## OMP compatibility

The native entry supports OMP 19.2.1; the Pi entry is verified with Pi 1.6.0. Link a retained local checkout or extracted package:

```bash
omp plugin link /absolute/path/to/pi-extension-tech-news
```

Restart OMP after linking. This is a user-level link across projects. All five slash commands and both news tools keep their Pi names. Collapsed native output includes source labels; Ctrl+O expands the full result. Cancelling setup or changing sessions closes native dialogs and discards unfinished answers. Secret inputs are masked by OMP's native TUI; other frontends may have different masking support.

This version requires `@firstpick/pi-utils` 0.3.3, which is not yet published. The verified local dependency graph does not establish a fresh npm install; dependent publication must wait for that release. Other host versions and platforms remain unverified.

## Sources

The package supports Hacker News, Socket.dev Blog, Reddit, X/Twitter, Nitter, and daily.dev. Available ranking and filtering choices depend on the source.

When no source is named, Pi divides the requested result count across the enabled sources.

## daily.dev setup

Run `/news-setup`, choose daily.dev, and paste a Personal Access Token from:

<https://app.daily.dev/settings/api>

The token is stored in Pi’s global environment file, normally `~/.pi/agent/.env`. Both hosts use the same credential precedence: a nonempty process environment value wins over that file. Workspace `.env` files are not read by these lookups.

Configured browser session headers take precedence over the API token. The upvoted feed uses the browser-style service even without session headers; the recent feed uses the official token when available, otherwise anonymous access. No credentials are included in saved notes by the extension.

Browser-session authentication is an unofficial fallback that can break when daily.dev changes. Its integration details are kept in the contributor guide rather than the user reference.

## X/Twitter and Nitter

Run `/news-setup` and choose **Twitter/X + Nitter**.

- An X bearer token enables signed-in recent search.
- A Nitter address enables best-effort public fallback feeds.
- Account lists narrow the feed to selected publishers.

Public Nitter instances may rate-limit requests, block feeds, or disappear without notice.

## Reddit

Run `/news-setup`, choose Reddit, and follow the cookie prompt. Reddit session values are stored in Pi’s global environment file.

Session cookies act like passwords. Do not paste them into chat, screenshots, issues, or repository files.

## Privacy and limitations

- Signed-in source tokens and cookies are optional.
- Saved feeds may include article titles and links from third parties.
- Source availability, ranking, and rate limits can change.
- Security feeds are an aid for discovery, not a complete vulnerability scan.
- Social-media results can contain unverified claims; check original sources before acting.

## Troubleshooting

If commands are missing in OMP, confirm the linked directory still exists and start a fresh session. A combined feed keeps successful sources when another source fails; an empty or partial feed does not prove all sources are healthy. Public Nitter feeds may fail even when the rest of the feed works. Requests use the caller's abort signal when available; slash-command fetches have no package-defined timeout.
