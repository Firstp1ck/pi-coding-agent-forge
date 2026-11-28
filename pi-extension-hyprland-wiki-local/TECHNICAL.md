# Technical reference: Hyprland Wiki Local

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

Local Hyprland Wiki retrieval tools backed by the official GitHub wiki repository:

```txt
https://github.com/hyprwm/hyprland-wiki.git
```

Repository path:

```txt
~/.hyprwiki
```

Cache path:

```txt
~/.cache/pi/hyprland-wiki-local/
├── pages.json
└── metadata.json
```

## Requirements and compatibility

The checked host versions are Pi 1.6.0 and Oh My Pi 19.2.1 on Linux. Other versions and platforms have not been verified. Git must be on your command search path. Lookup needs a nonempty `.md` or `.mdx` corpus at `~/.hyprwiki`; setup also needs network access to GitHub. There is no corpus-path setting. Keep the upstream directory layout for the built-in health checks.

OMP installation uses a local package directory with its dependencies installed:

```bash
omp plugin link /absolute/path/to/pi-extension-hyprland-wiki-local
```

The link is user-level and available across projects. Retain the linked checkout and dependencies. Start a fresh session after linking or updating the package. Removing or moving that directory breaks the link. Pi retains its npm installation flow. This version requires `@firstpick/pi-utils` 0.3.3 or later in the 0.3 series. That local utility version is not yet published, so a fresh registry installation of this release has not been verified.

## Setup

Run the command in either host:

```txt
/hyprwiki-local-setup
```

The setup command does not install OS packages. It creates/clones the wiki repository at `~/.hyprwiki` using:

```bash
git clone https://github.com/hyprwm/hyprland-wiki.git ~/.hyprwiki
```

If `~/.hyprwiki` is already a Git checkout, setup runs `git pull --ff-only` to refresh it.

Clone and update operations have a two-minute deadline. A failed operation shows a warning; inspect the checkout before retrying. Setup does not reset changes or resolve diverged branches. An existing non-Git directory is left in place and can supply Markdown files, but setup cannot update it. Back up local edits before updating the corpus.

## Registered commands

- `/hyprwiki-status` — reports repository path, Git remote/revision, page count, and cache freshness.
- `/hyprwiki-local-setup` — clones or fast-forward updates `~/.hyprwiki`.
- `/hyprwiki-smoke-test` — runs compact parser/search/extract/read checks against representative Hyprland topics.

## Registered tools

- `hyprwiki_search` — searches local Hyprland Wiki Markdown pages with query expansions, stopword/downweight tuning, compact output by default, and optional snippets.
- `hyprwiki_read` — reads a page as clean Markdown text with local path citation.
- `hyprwiki_sections` — lists extracted headings with `maxSections` and omitted-count metadata.
- `hyprwiki_extract` — extracts a named or query-relevant section with `maxSections`, truncation, and omitted-count metadata.
- `hyprwiki_related` — returns local Hyprland Wiki pages linked from a page.
- `hyprwiki_smoke_test` — runs parser/search/extract/read smoke checks.

## Routing and privacy

Hyprland topics trigger local-first guidance even when the bundled skill is not loaded. A loaded `hyprland-local` skill also enables that guidance. Custom-message continuations skip routing. In OMP, native-excluded and hidden skills do not enable the skill trigger; the interactive Firstpick Skills selector's effective selection is respected when that selector is present. Unreadable shared profiles disable the skill trigger while explicit Hyprland topics still route. Shared profiles do not filter OMP print, JSON or RPC sessions.

The package reads local Markdown and stores its index in the cache directory above. Lookups do not fetch online sources. Tool results include absolute local paths and retrieved text, which the host may send to your selected model. Setup is the only command that fetches wiki content. The package never changes your compositor settings.

## Limits and troubleshooting

If `~/.hyprwiki` is missing or empty, tools warn that `/hyprwiki-local-setup` is required and stop instead of falling back silently.

For routed prompts, a missing corpus produces setup guidance and an abort request. Run setup, check `/hyprwiki-status`, and send a new prompt. An unrelated prompt with no enabled Hyprland skill stays unaffected.

OMP shows the warning in an interactive widget until setup succeeds or a new routed prompt finds the corpus. In OMP print mode it writes the warning to standard error and aborts before contacting the provider.

Search is lexical. Broad queries can return nearby configuration topics, and lightweight Markdown link parsing is not a full website link graph. Use exact sections for evidence and check truncation or omitted-section counts. The index refreshes when the file count or newest modification time changes. If an edit preserves both, remove the package cache directory to force a rebuild.

The wiki can describe a different Hyprland release than the one installed on your machine. Check your version before applying advice. Health checks expect representative upstream paths and long window-rule content; a partial checkout can be useful while failing those checks. Local fixture verification proves tool execution and guidance delivery, not model obedience or correctness of current upstream advice. See [DEVELOPMENT.md](DEVELOPMENT.md) for the verification boundary.
