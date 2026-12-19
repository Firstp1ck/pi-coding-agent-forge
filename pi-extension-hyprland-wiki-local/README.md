# Hyprland Wiki Local

Lets Pi and Oh My Pi search a local copy of the official Hyprland Wiki first.

## What you can do

- Searches a local copy of the official Hyprland Wiki.
- Returns focused sections with local source paths.
- Helps with monitors, input, rules, plugins, and common Wayland issues.
- Includes setup, status, and quick health checks.

## Install

Install it through Pi:

```bash
pi install npm:@firstpick/pi-extension-hyprland-wiki-local
```

Restart Pi if the package does not appear in your current session.

For Oh My Pi, link a local copy with its dependencies installed:

```bash
omp plugin link /absolute/path/to/pi-extension-hyprland-wiki-local
```

This creates a user-level plugin link available across projects. Keep that directory and its dependencies, then start a fresh OMP session.

## How to use it

Run `/hyprwiki-local-setup` once. Then ask Pi about a Hyprland problem normally; use `/hyprwiki-status` if you want to check the local documentation copy.

- `/hyprwiki-status` — reports repository path, Git remote/revision, page count, and cache freshness.
- `/hyprwiki-local-setup` — clones or fast-forward updates `~/.hyprwiki`.
- `/hyprwiki-smoke-test` — runs compact parser/search/extract/read checks against representative Hyprland topics.

## Before you start

Run `/hyprwiki-local-setup` once. It downloads the official Hyprland Wiki to `~/.hyprwiki` and updates that copy on later runs.

You need Git and a nonempty Markdown wiki checkout. Setup accesses GitHub and may update an existing checkout. Lookups read your local copy and return local paths; the selected model can receive retrieved text. The package does not edit Hyprland configuration or restart your session.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, configuration, compatibility, security, and troubleshooting information.

## Related packages

[Local Quickshell and Qt docs](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-quickshell-wiki-local/README.md) · [Local ArchWiki search](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-archwiki-local/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
