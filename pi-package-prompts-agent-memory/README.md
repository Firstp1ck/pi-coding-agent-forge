# Agent memory skills

Adds reusable skills for keeping your agent's long-term memory useful and tidy in Pi, Oh My Pi (OMP), Claude Code, Codex, and Antigravity.

## What you can do

- Adds six ready-made memory-maintenance skills.
- Helps keep durable notes short and useful.
- Separates stable preferences from temporary conversation details.
- Uses Pi's normal memory locations under `~/.pi/agent/`.

## Install

Install it through Pi:

```bash
pi install npm:@firstpick/pi-prompts-agent-memory
```

Restart Pi if the skills do not appear in your current session.

With OMP, link this checkout from the repository root and start a new OMP session:

```bash
omp plugin link ./pi-package-prompts-agent-memory
```

The link is user-level and available across projects.

For Claude Code, Codex, or Antigravity, link or copy a skill folder such as `skills/update-memory` into that host's user skills directory, for example `~/.claude/skills/` or `~/.codex/skills/`. See [TECHNICAL.md](TECHNICAL.md#install-on-other-hosts) for details.

## How to use it

These skills run only when you start them. The agent does not start one on its own because a task looks similar. How you start a skill depends on the host:

| Host | Example |
| --- | --- |
| Pi and OMP | `/skill:update-memory` |
| Claude Code and Antigravity | `/update-memory` |
| Codex | `$update-memory` |

Start with `/skill:update-memory` in Pi when you want the agent to review and tidy durable memory. Confirm that the proposed notes are accurate and do not contain secrets before keeping them. The examples below use the Pi form.

- `/skill:update-memory` — promote durable, general facts from daily memory into long-term memory.
- `/skill:memory-summarize` — summarize recent daily memory into a concise context brief.
- `/skill:memory-search-context deployment preferences` — search memory for facts about a topic, with sources and confidence.
- `/skill:memory-prune` — propose a patch that removes stale, duplicate, or low-signal entries. Nothing changes until you approve it.
- `/skill:memory-rule-add` — draft a scoped rule from a repeated preference or workflow. The rule becomes active only after you approve the wording.
- `/skill:memory-session-save` — append a concise end-of-session note to daily memory.

Upgrading from 0.1.x? The commands were prompt templates named `/update-memory` and so on. In Pi and OMP, use `/skill:update-memory` now.

## Before you start

The skills read and write your Pi memory files under `~/.pi/agent/`, on every host. `update-memory` and `memory-session-save` change those files directly. `memory-prune` and `memory-rule-add` show you the change first. Do not let secrets or private details enter long-term memory.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, host support, compatibility, security, and troubleshooting information.

## Related packages

[Local notes and rules](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-notes/README.md) · [Troubleshooting history](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-package-learnings/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
