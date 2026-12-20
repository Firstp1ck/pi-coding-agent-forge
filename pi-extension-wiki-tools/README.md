# Wiki tools for Pi and OMP

Create and maintain local documentation-search extensions from a reusable template.

## What you can do

- Creates a new local-documentation search extension from a template.
- Updates existing generated extensions safely.
- Checks package structure and documentation indexes.
- Lists the templates available for new wiki packages.
- Generates packages that load in both Pi and OMP, with local search and citations.

## Install

Install it through Pi:

```bash
pi install npm:@firstpick/pi-extension-wiki-tools
```

Restart Pi if the package does not appear in your current session.

For OMP 19.2.1, link a local checkout with its dependencies available:

```bash
omp plugin link /absolute/path/to/pi-extension-wiki-tools
```

Keep that directory and start a fresh OMP session. Links are user-level and available across projects.

## How to use it

1. Run `/wiki-templates` to see the available starting points.
2. Create a package from a documentation repository:

```text
/wiki-create https://github.com/example/example-wiki.git
```

3. Review the generated package and run `/wiki-validate <folder>`.
4. Use `/wiki-update` later when you want to preview a template refresh.

Creation refuses to overwrite an existing target by default, and updates start as a preview. Format choices, unattended creation, review controls, and update options are in the technical reference.

In OMP, changing sessions cancels an open creation dialog. Reopen `/wiki-create` in the destination session to continue.

## Before you start

Use Node.js 22.18 or newer for package tooling. The generated package reads a local documentation folder. Creation does not fetch a repository. Its setup command can clone or update the configured repository when you explicitly run it. Queued agent review can propose further work; use `--yes --no-agent-review` for unattended scaffolding without that follow-up.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, configuration, compatibility, security, and troubleshooting information.

## Related packages

[Local ArchWiki search](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-archwiki-local/README.md) · [Local Raspberry Pi docs](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-raspberrypi-wiki-local/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
