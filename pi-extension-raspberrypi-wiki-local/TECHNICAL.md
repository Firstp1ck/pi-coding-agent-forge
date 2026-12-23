# Technical reference: Raspberry Pi Wiki Local

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

Use local search and retrieval for the official Raspberry Pi Documentation corpus in Pi or OMP.

## Host compatibility

OMP 19.2.1 uses `omp plugin link /absolute/path/to/pi-extension-raspberrypi-wiki-local`. Keep that checkout in place and start a fresh session. The link is user-level and applies across projects. Pi continues to use `pi install npm:@firstpick/pi-extension-raspberrypi-wiki-local`.

Both hosts need Git for setup. Retrieval uses the same home-relative corpus and cache at `~/.cache/pi/raspberrypi-wiki-local`. No separate OMP corpus or cache is created. Automatic routing recognizes Raspberry Pi hardware and OS terms, not generic questions about the Pi coding agent.

OMP also routes when its admitted, visible `raspberrypi-local` skill is enabled. With the interactive `/firstpick-skills` selector installed, global, selected-model and current-branch skill choices apply. Unreadable active profiles disable the skill trigger; explicit Raspberry Pi topics still route. The shared selector does not apply in print, RPC or ACP mode. Hidden or excluded native skills never activate the skill trigger.

## What it registers

- Command: `/raspberrypi_wiki-status`
- Command: `/raspberrypi-wiki-local-setup`
- Command: `/raspberrypi-wiki-smoke-test` (backwards-compatible alias: `/raspberrypi_wiki-smoke-test`)
- Tools: `raspberrypi_wiki_search`, `raspberrypi_wiki_read`, `raspberrypi_wiki_sections`, `raspberrypi_wiki_extract`, `raspberrypi_wiki_related`, `raspberrypi_wiki_smoke_test`
- Skill: `raspberrypi-local`

## Corpus profile

Default local checkout path:

```txt
~/.raspberrypiwiki
```

Configured upstream repository:

```txt
https://github.com/raspberrypi/documentation
```

The upstream repository README identifies it as the source and tools used to build the public Raspberry Pi Documentation site. The build notes identify `documentation/asciidoc/` as the regular AsciiDoc documentation source. This package therefore indexes only AsciiDoc files and skips top-level build/tooling Markdown files.

Indexed files:

```txt
\.(adoc|asciidoc|asc)$
```

Parser format:

```txt
asciidoc
```

## Setup

Run inside Pi or OMP:

```txt
/raspberrypi-wiki-local-setup
```

The setup command is idempotent:

- If `~/.raspberrypiwiki` does not exist, it clones the configured repository with `--depth=1`.
- If it is an existing Git checkout, it runs `git pull --ff-only`.
- If it is a non-Git directory, it checks whether readable documentation files exist and reports the result.

Git clone and update each have a two-minute timeout. Setup does not install system packages or run sudo. A successful Git command is followed by an index check; an empty checkout remains unavailable.

Then verify:

```txt
/raspberrypi_wiki-status
/raspberrypi-wiki-smoke-test
```

## Retrieval limits

Search accepts a query, a result limit of 1 to 50 and optional snippets. Read accepts a page title, slug or absolute local path and a character limit of 1,000 to 100,000. Sections accepts a page and a limit of 1 to 300 headings. Extract accepts a page, optional exact section or query, 1,000 to 100,000 characters and 1 to 25 sections. Related accepts a page and 1 to 50 links. Smoke accepts a search limit of 3 to 10.

Use exact section headings for final evidence. Omitted-section counts and truncation flags indicate that a result is incomplete. Search vocabulary includes SSH/headless, camera, config.txt, GPIO, NVMe/bootloader, Wi-Fi and Pico terms.

## Troubleshooting and privacy

Missing docs stop a routed lookup with `/raspberrypi-wiki-local-setup` guidance. OMP keeps that warning visible in the terminal and writes guidance to stderr in print/JSON mode. Slash commands and shell input remain available so you can set up or inspect the corpus. Custom messages and revived OMP turns do not activate routing.

Search content stays on the local filesystem until tool results are sent to your selected model provider. Local paths and excerpts can appear in those requests. Setup contacts the configured official Git remote. No fallback web lookup runs automatically.

Local source and extracted-archive verification uses a synthetic corpus and a scripted loopback provider. It checks delivery and tool behavior, not real-model compliance or upstream documentation freshness. The package requires `@firstpick/pi-utils` 0.3.3 or later in the 0.3 series. See [DEVELOPMENT.md](DEVELOPMENT.md) for contributor checks.

## Notes

- Retrieval tools are read-only.
- Missing local docs fail loudly instead of silently falling back to web sources.
- Search defaults to compact output with snippets disabled unless `includeSnippets: true` is requested.
- Query extracts are section-limited by default and report omitted sections to keep token output bounded.
- Related-link output only returns local links that resolve inside the indexed documentation tree.
- Final answers should cite local documentation paths as `<path> — <section>`.
- See `references/evaluation.md` for the corpus audit, smoke-test results, caveats, and final confidence.
