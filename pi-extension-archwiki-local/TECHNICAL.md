# Technical reference: ArchWiki Local for Pi and OMP

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

Local ArchWiki retrieval tools and an Arch/Arch-based distro troubleshooting skill backed by the installed `arch-wiki-docs` package. The skill prioritizes EndeavourOS first and CachyOS second when distro-specific context matters.

Docs path:

```txt
/usr/share/doc/arch-wiki/html/en/
```

Cache path:

```txt
~/.cache/pi/archwiki-local/
├── pages.json
└── metadata.json
```

## Packaged skill

The package includes `skills/arch-linux-local/SKILL.md`, so publishing/installing the package can deliver the troubleshooting workflow and the extension together.

The skill is for Arch Linux and Arch-based distributions, not only vanilla Arch. It includes distro reference notes for EndeavourOS, CachyOS, Manjaro, Garuda Linux, Artix Linux, and BlackArch.

## Registered commands

- `/archwiki-status` — reports docs path, page count, `arch-wiki-docs` package version, and cache freshness.
- `/archwiki-local-setup` — installs `arch-wiki-docs` with `pacman` when missing, and checks `pacman -Qu arch-wiki-docs` for pending updates when already installed. If automatic install/update is not possible, it tells the user to run:

  ```bash
  sudo pacman -S arch-wiki-docs
  ```

- `/archwiki-smoke-test` — runs compact local parser/search/extract/read checks against representative ArchWiki topics.

## Registered tools

- `archwiki_search` — searches local pages with query normalization, query expansion, stopword/downweight tuning, compact output by default, and optional snippets.
- `archwiki_read` — reads a page as clean text with local path citation.
- `archwiki_sections` — lists extracted headings with `maxSections` and omitted-count metadata.
- `archwiki_extract` — extracts a named or query-relevant section with `maxSections`, truncation, and omitted-count metadata.
- `archwiki_related` — returns locally linked ArchWiki pages.
- `archwiki_smoke_test` — runs parser/search/extract/read smoke checks.

## Notes

If `/usr/share/doc/arch-wiki/html/en/` is missing or empty, ArchWiki-local prompts/tools warn that `arch-wiki-docs` is required and stop instead of falling back silently.

## Host compatibility and installation

Linux verification covers Pi 1.6.0 and OMP 19.2.1. Both hosts expose the same lookup tools, commands and packaged Arch troubleshooting skill. The corpus is the installed English HTML documentation at the fixed path above; there is no alternate-corpus setting. `pacman` is needed for automatic setup and package-version reporting, but existing HTML can be read without it.

Pi uses `pi install npm:@firstpick/pi-extension-archwiki-local`. For OMP, prepare a local checkout with its dependencies, then run `omp plugin link /absolute/path/to/pi-extension-archwiki-local`. The link applies at user level across projects. Keep that directory and its dependencies available and start a fresh OMP session after linking or updating. Linking does not install the ArchWiki corpus.

The package requires `@firstpick/pi-utils` at least 0.3.3. That version is currently a local, unpublished prerequisite. A fresh registry installation is not verified until it is published.

## Routing and privacy

Arch/Linux topics trigger local-first guidance even when the packaged skill is disabled. A loaded Arch skill also enables that guidance. In OMP, the active TUI skill selector and its session or model settings determine whether that loaded skill is enabled. Unreadable shared settings disable the skill trigger, including a pinned session selection; topic detection still works. Native host exclusions remain in effect. The selector does not apply its shared profiles in print, RPC or ACP modes. Unrelated prompts without an enabled Arch skill are unchanged; Pi custom-message continuations are unchanged.

Missing docs do not block slash commands or local shell/Python execution, including setup and exit. Extension-submitted topic requests retain a visible setup warning in OMP; a later lookup with available docs clears it.

Lookup reads local HTML and writes the cache above. It does not download documentation or send it to a separate search service. Tool results become part of your agent conversation and may be sent to your selected model provider. Setup may change system packages through `pacman`; it does not prompt for a sudo password and reports a manual command when automatic installation is unavailable.

## Updates and troubleshooting

Restart the agent after changing a linked checkout. After a corpus update, run `/archwiki-status` and `/archwiki-smoke-test`; cache freshness tracks source changes automatically. A missing or empty corpus produces an explicit setup warning. Check that `arch-wiki-docs` supplies English HTML at the documented path. A smoke check can fail against an incomplete or differently organized corpus even when individual pages are readable.

Verification uses synthetic HTML, a scripted local provider and package-manager doubles. It establishes host dispatch and local retrieval behavior, not real system installation or model compliance. Other platforms and host versions have not been verified.
