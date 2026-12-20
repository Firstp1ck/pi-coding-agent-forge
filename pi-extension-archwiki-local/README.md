# ArchWiki Local for Pi and OMP

Lets your agent search your local ArchWiki copy before reaching for the public web.

## What you can do

- Searches the ArchWiki copy installed on your computer.
- Reads focused sections instead of sending you through long pages.
- Includes guidance for Arch and common Arch-based distributions.
- Keeps local documentation available even when web search is unnecessary.
- Provides the same six lookup tools in Pi and OMP.

## Install

Install it through Pi:

```bash
pi install npm:@firstpick/pi-extension-archwiki-local
```

Restart Pi if the package does not appear in your current session.

For OMP, link a local checkout with its dependencies available:

```bash
omp plugin link /absolute/path/to/pi-extension-archwiki-local
```

This is a user-level link across projects. Keep the checkout and its dependencies, then start a fresh OMP session.

## How to use it

Run `/archwiki-local-setup` once if the local ArchWiki package is missing. After that, ask your agent an Arch Linux question normally; it searches and cites the local documentation first.

- `/archwiki-status` — reports docs path, page count, `arch-wiki-docs` package version, and cache freshness.
- `/archwiki-local-setup` — installs or updates `arch-wiki-docs`. If it cannot do that automatically, it shows the exact `pacman` command for you to run.
- `/archwiki-smoke-test` — runs compact local parser/search/extract/read checks against representative ArchWiki topics.

## Before you start

The tools read the English `arch-wiki-docs` corpus at `/usr/share/doc/arch-wiki/html/en/`. Missing or empty documentation stops ArchWiki troubleshooting. Setup can install or update a system package using root or passwordless sudo, so run it only when you intend that change.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, configuration, compatibility, security, and troubleshooting information.

## Related packages

[Local Hyprland Wiki search](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-hyprland-wiki-local/README.md) · [AUR publishing](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-release-aur/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
