# Upgrade Extensions for Pi and OMP

Check for npm package updates and choose which Pi extensions or Oh My Pi plugins to upgrade.

## What you can do

- Review available npm updates inside your agent session.
- Choose individual packages or explicitly update all candidates.
- See completed and failed updates, then choose whether to reload.
- Keep OMP local links and unsupported installation sources out of registry upgrades.

## Install

For Pi:

```bash
pi install npm:@firstpick/pi-extension-upgrade-extensions
```

For Oh My Pi, also called OMP:

```bash
omp plugin install @firstpick/pi-extension-upgrade-extensions
```

Restart your agent after installation. The package uses each host's own updater.

## How to use it

Run `/extensions-update` to check for updates and open the selection list. In Pi, press Space to toggle a package and Enter to start. In OMP, press Enter to toggle and Ctrl+S to start. Escape cancels either list.

Use `/extensions-update all` only when you want every candidate upgraded without a selection step. Updates run one at a time. After a successful update, choose whether to reload the current session.

## Before you start

You need npm and your host's command, `pi` or `omp`, on PATH, registry access and permission to update the installed packages. Package installation may execute dependency lifecycle scripts. Review and trust the packages you select.

Pi supports string-form `npm:` entries in its agent settings. OMP checks registry-installed npm plugins and skips local links, marketplace plugins, names shared with marketplace plugins, git sources and other unsupported sources. OMP requires version 19.2.1 or later.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for commands, requirements, compatibility, security and troubleshooting.

## Related packages

[Skill selection](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-setup-skills/README.md) · [Tool selection](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-tools/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
