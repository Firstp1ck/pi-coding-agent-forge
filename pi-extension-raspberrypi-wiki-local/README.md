# Raspberry Pi Wiki Local

Search a local Raspberry Pi documentation collection from Pi or Oh My Pi, also called OMP.

## What you can do

- Searches a local Raspberry Pi documentation collection.
- Reads focused sections with local citations.
- Updates the local documentation through one setup command.
- Includes status and smoke-test commands.

## Install

Install it through Pi:

```bash
pi install npm:@firstpick/pi-extension-raspberrypi-wiki-local
```

Restart Pi if the package does not appear in your current session.

For OMP 19.2.1, link a retained local checkout:

```bash
omp plugin link /path/to/pi-extension-raspberrypi-wiki-local
```

Start a fresh OMP session after linking. The link applies to your user across projects, so keep the checkout at that path.

## How to use it

Run `/raspberrypi-wiki-local-setup` once. Then ask Pi a Raspberry Pi question normally and use the status command if you need to confirm the local documentation is ready.

## Before you start

The corpus lives in `~/.raspberrypiwiki`. Setup clones or updates the official documentation with Git and may use the network. Retrieval is read-only and stops with setup guidance if local docs are missing. Ask before changing boot settings, firmware, storage or wiring.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, configuration, compatibility, security, and troubleshooting information.

## Related packages

[Network Diagnostics](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-network-diagnostics/README.md) · [Backup Manager](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-backup-manager/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
