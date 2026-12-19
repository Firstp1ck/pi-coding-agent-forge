# Local NixOS and Nix documentation

Lets Pi and Oh My Pi (OMP) search local NixOS and Nix documentation before using the public web.

## What you can do

- Searches local NixOS and Nix documentation.
- Uses official documentation repositories as its source.
- Returns focused passages instead of whole manuals.
- Includes status and local-corpus checks.

## Install

Install it through Pi:

```bash
pi install npm:@firstpick/pi-extension-nixos-wiki-local
```

Restart Pi if the package does not appear in your current session.

For OMP 19.2.1, keep a local checkout with its dependencies installed, then run:

```bash
omp plugin link /absolute/path/to/pi-extension-nixos-wiki-local
```

The link is user-level and applies across projects. Retain the checkout and start a fresh OMP session.

## How to use it

Run `/nixoswiki-local-setup`, check `/nixoswiki-status`, then ask: "How do I update one flake input without updating the others?" The package asks your agent to search local official sources first.

- `/nixoswiki-status` — show docs path, page count, repository revisions, and cache timestamp.
- `/nixoswiki-local-setup` — clone/update the three official documentation sources.
- `/nixoswiki-smoke-test` — run compact parser/search/extract/read checks against representative NixOS/Nix topics.

## Before you start

Setup requires Git and network access to the three official source repositories. It writes under `~/.nixoswiki` by default and updates existing Git checkouts with fast-forward pulls. Missing documentation blocks Nix-related lookup until setup is complete. Review proposed system changes before approving them; NixOS is not assumed to be your host OS.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, configuration, compatibility, security, and troubleshooting information.

## Related packages

[Local Hyprland Wiki search](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-hyprland-wiki-local/README.md) · [Wiki extension builder](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-wiki-tools/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
