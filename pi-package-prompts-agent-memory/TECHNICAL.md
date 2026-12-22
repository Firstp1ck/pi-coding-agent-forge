# Technical reference: Agent memory skills

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor guide](DEVELOPMENT.md)

Reusable Agent Skills for curating durable agent memory from daily and session notes.

## Skill reference

| Skill | Input | Result |
| --- | --- | --- |
| `update-memory` | Optional date range, topic, or `recent` | Promote durable, general facts from daily memory into `~/.pi/agent/MEMORY.md`. |
| `memory-summarize` | Optional date range, topic, or `recent` | Summarize recent daily memory into a concise context brief. Without input, it uses the newest daily files. |
| `memory-search-context` | Topic | Search memory for topic-specific facts with sources and confidence. Only user-approved `rule-*` notes are reported as active rules; other notes are context. |
| `memory-prune` | Optional section or topic | Propose a patch for stale, duplicate, or low-signal entries in long-term memory. The file changes only after you approve the patch. |
| `memory-rule-add` | The rule or preference | Show a draft for `~/.pi/agent/memory/notes/rule-<short-slug>.md` and write it only after you approve it, because a rule note is active as soon as it exists. The skill first checks that the agent's global instructions (for example `~/.pi/agent/AGENTS.md`), `MEMORY.md`, and existing rule notes do not already cover it. |
| `memory-session-save` | Optional summary or context | Append a concise end-of-session note to `~/.pi/agent/memory/YYYY-MM-DD.md`. |

## Starting a skill

Every skill is user-started only. Pi, OMP, Claude Code, and Antigravity honor the skill's `disable-model-invocation: true` setting, and Codex reads the skill's policy file that turns off implicit invocation. The agent does not start these workflows on its own because a task resembles one.

| Host | Form |
| --- | --- |
| Pi and OMP | `/skill:<name> [input]` |
| Claude Code | `/<name> [input]` |
| Codex | `$<name> [input]` |
| Antigravity | `/<name> [input]` |

The skill reads its input from the text after the command, or from the request in the message that started it. For example, `/skill:memory-search-context deployment preferences` in Pi and `$memory-search-context deployment preferences` in Codex search for the same topic.

## Install

Pi:

```bash
pi install npm:@firstpick/pi-prompts-agent-memory
```

OMP, from the repository root of a local checkout:

```bash
omp plugin link ./pi-package-prompts-agent-memory
omp plugin list
```

The OMP link is user-level and available across projects. Keep the checkout at the linked path and start a fresh session after linking or updating it. If you move the checkout, link its new location.

### Install on other hosts

Claude Code, Codex, and Antigravity load skills from a user skills directory. Link or copy each `skills/<name>` folder you want into that directory, for example `~/.claude/skills/update-memory` for Claude Code or `~/.codex/skills/update-memory` for Codex. Keep the whole folder, including `agents/openai.yaml`, which keeps Codex from starting the skill on its own. Start a new session afterwards.

A link follows updates to your checkout or installed package. A copy stays at the version you copied until you replace it.

## Configuration

No settings or environment variables. Daily notes are read from `~/.pi/agent/memory/` and from its monthly `YYYY-MM/` folders. The skills always use Pi's memory files under `~/.pi/agent/`, including when you start them from OMP, Claude Code, Codex, or Antigravity.

## Compatibility

Skill delivery was checked on Linux on 2026-12-07 by starting one skill with an argument in each of Pi, OMP, Claude Code, Codex, and Antigravity. That check used the release-notes skill from the sibling release-docs package, which has the same format as these skills. It shows that each host loads a skill and passes its input. It does not show that a model follows the instructions. Other operating systems were not checked.

## Upgrading from 0.1.5 or earlier

Versions before 0.1.6 shipped prompt templates instead of skills.

- In Pi and OMP, `/update-memory` becomes `/skill:update-memory`. The same applies to the other five names.
- Claude Code, Codex, and Antigravity users who copied the old prompt files should remove them and install the skill folders as described above.
- Input after the command now reaches the skill on every host. Before, the prompts only worked reliably when typed alone in Claude Code, Codex, and Antigravity.

## Security and privacy

The skills are instructions, not enforcement. Host permissions control what the agent can actually read or change. `update-memory`, `memory-prune`, `memory-rule-add`, and `memory-session-save` can edit memory files; `memory-prune` and `memory-rule-add` ask for your approval first. Memory content and your input reach your configured model provider. Keep secrets, credentials, and private customer data out of memory.

## Troubleshooting

- In Pi, if `/skill:<name>` is blocked or missing, open `/skills` from the Setup Skills extension and enable the skill there. Pi blocks skills that this selection excludes.
- If a skill does not appear, restart the session. In Pi, check that the package is listed in `pi list`. In OMP, check `omp plugin list` and confirm the checkout still exists.
- In Claude Code, Codex, or Antigravity, check that the skill folder sits directly in the host's skills directory and contains `SKILL.md`.
- If the agent never starts a memory skill by itself, that is intended. Start it with the command for your host.

For the package validator and contributor checks, see [DEVELOPMENT.md](DEVELOPMENT.md).
