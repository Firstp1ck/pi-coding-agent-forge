# T3 environment setup

Set up another machine to run T3 Code agents, then connect your desktop or mobile app through Tailscale HTTPS and Remote link.

## Helpful when

- You want to connect a new Linux, Mac or Windows host without rebuilding the setup checklist.
- You want to reconnect a saved phone or server using its private host registry.
- An existing install needs checking before you change its version, service or HTTPS route.

## What to share with Pi

Give the saved environment name, or the SSH address and desired Tailscale HTTPS endpoint. Say which device runs your controlling T3 app and which providers you want. Provide passwords through private credential prompts, never through the registry.

## Try asking

> Use t3-environment-setup to load my saved environment, check T3 and Tailscale, install anything missing, and give me the Remote link URL. Test the current versions before updating. Preserve the other HTTPS services.

Use `/skill:t3-environment-setup` in Pi or `$t3-environment-setup` in Codex. To save a new host, ask the agent to add its non-secret connection details to your private registry file.

## What you'll get

- A reusable saved host record and checks of SSH, Tailscale, T3, provider sign-in and service startup.
- A verified SQLite backup before configuration changes and HTTPS that preserves other services.
- Complete, ready-to-paste pairing URLs with expiry times for your desktop or mobile app by default, followed by connection checks and any remaining limits.

## Keep in mind

The registry file is private local data stored outside the package and never committed to Git. It contains no passwords or pairing credentials. macOS setup uses SSH and links you complete yourself; the agent does not operate the Mac GUI. Windows instructions are included but have not been tested on a Windows target. Package upgrades and reboots require their own requested scope.

## Install

```sh
pi install npm:@firstpick/pi-skill-t3-environment-setup
```

If you already have a local checkout, you can use `pi install /absolute/path/to/pi-skill-t3-environment-setup` instead.

For a new installation, ask the agent to save your first host (stored by default at `~/.config/t3-environment-setup/environments.env` on Linux/macOS or `%APPDATA%\t3-environment-setup\environments.env` on Windows; pass `--env-file` for a custom or legacy package-root `.env`). Start a new agent session after installing the skill. The helpers need Python 3.10+; the setup workflow also needs SSH administration or user-completed prerequisite steps.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for registry commands, platform requirements and limitations, or [DEVELOPMENT.md](DEVELOPMENT.md) for contributor checks.

## Related packages

[Network Diagnostics](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-network-diagnostics/README.md) · [Linux server audit](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-server-audit/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
