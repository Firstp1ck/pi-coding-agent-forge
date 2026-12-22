# Troubleshooting learnings

Keep a durable, searchable record of solved problems that Pi and OMP can reuse later.

## What you can do

- Save short notes about a problem, attempted fixes, solution, and verification.
- Let your agent save a verified fix and warn it when a similar note exists.
- Search summaries and read the original notes before applying an old fix.
- Regenerate the archive index and summary with local helpers.
- Share one archive between Pi and OMP, with optional daily sync.

## Install

For Pi:

```bash
pi install npm:@firstpick/pi-package-learnings
```

For OMP, link a local checkout and keep that directory available:

```bash
omp plugin link /absolute/path/to/pi-package-learnings
```

Start a fresh session after installation. The OMP checkout needs `@firstpick/pi-utils` 0.3.3 or later in the 0.3 series.

## How to use it

1. Run `/learnings-setup --dir ~/LEARNINGS --no-timer` and review the archive directory and options. Pi saves with `Ctrl+S`; OMP has an **Apply setup** row. Escape cancels without applying.
2. After solving a problem, ask your agent to save the issue, attempted fixes, solution, and evidence as a learning.
3. When a similar problem returns, ask it to search prior learnings, or start the `ret-learnings` skill (`/skill:ret-learnings` in Pi and OMP, `/ret-learnings` in Claude Code and Antigravity, `$ret-learnings` in Codex):

```text
/skill:ret-learnings NetworkManager got a DHCP lease but no default route
```

Use `/learnings-setup --check` for a read-only health report. The `sum-learnings` skill asks the agent to refresh the summary. Both skills run only when you start them. Before 0.1.9 they were the prompts `/ret-LEARNINGS` and `/sum-LEARNINGS`. Past notes need verification against the current system.

## Before you start

Setup needs Bash and Python 3.9 or later. Both hosts intentionally use the same Pi archive configuration at `~/.pi/agent/learnings.env` and `~/.pi/agent/LEARNINGS`. Setup can replace that link and backs up an existing directory by default. Review the paths before applying.

Without `--no-timer`, setup defaults to a daily systemd user timer at 20:00. Disable it in setup when you do not want scheduled work or lack a systemd user session. Keep secrets out of notes; the agent can send retrieved content to your selected model provider.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for commands, configuration, storage, safety, and troubleshooting. Contributors can use [DEVELOPMENT.md](DEVELOPMENT.md).

## Related packages

[Local notes and rules](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-notes/README.md) · [Agent memory skills](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-package-prompts-agent-memory/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
