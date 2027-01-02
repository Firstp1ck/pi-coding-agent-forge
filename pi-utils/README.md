# Shared extension utilities

Shared building blocks for Firstpick extensions running in Pi or OMP. Most users receive this package through an extension and do not need to install it directly.

## What you can do

- Reuse file, process, text, token-estimation and configuration helpers.
- Choose resources and model profiles in searchable terminal menus.
- Read what is left of Claude, Codex, Antigravity and Google AI subscriptions in a Pi Roam plugin.
- Save session, global or exact-model resource selections with the same storage rules across supported hosts.

## Install

Package authors can add it as a normal npm dependency:

```bash
npm install @firstpick/pi-utils
```

## How to use it

Install the extension that needs these utilities, then follow that extension's command guide. In resource menus, choose a scope, edit the selection and press Ctrl+S to save. Esc goes back without saving; Ctrl+C closes the flow.

Extension authors should use the entry points for their host. Pi keeps its existing imports. OMP 19.2.1 uses the OMP selector and command entries described in the [development guide](DEVELOPMENT.md#omp-entry-points). General helpers remain available from the package root.

## Before you start

Global and model defaults are shared with Pi/WebUI by default. Saving them can affect other extensions using that configuration. Session-only changes stay in the current session.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for host requirements, storage, compatibility and troubleshooting.

## Related packages

[Tool selection](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-tools/README.md) · [Skill selection](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-setup-skills/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
