# Memory Helper technical reference

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Hosts and storage

Linux verification targets Pi 1.6.0 and OMP 19.2.1. Node-compatible filesystem access and the package's declared dependencies are required. Other platforms are unverified.

Both hosts retain the shared Pi default `~/.pi/agent/memory`. Daily notes use `YYYY-MM-DD.md`; per-skill notes use `skills/<skill>.md`. Nothing automatically copies or migrates existing notes. This is a configured Pi memory helper, not an inventory of native OMP memory. Local files are unencrypted and inherit normal filesystem permissions; backup and sync tools may copy them.

| Setting | Default | Effect |
| --- | --- | --- |
| `PI_CODING_AGENT_DIR` | `~/.pi/agent` | Agent directory containing `memory`; OMP also uses this for host config, models and sessions |
| `PI_MEMORY_HELPER_TIMEZONE` | `UTC` | Timestamp timezone, using an IANA timezone such as `Europe/Zurich` |

Use `/memory-helper-status` to verify paths and timezone before writing. There is no memory-only path override. Choose an isolated agent directory when testing. Existing files remain in place when you change the directory.

## Commands

| Command | Effect |
| --- | --- |
| `/remember <note>` | Append to today's daily file |
| `/memory-search <query>` | Search top-level daily Markdown files; at most ten hits |
| `/memory-helper-status` | Display timezone, memory directory and skill memory directory |
| `/skill-memory-add <skill> :: <note>` | Append a non-secret skill note; `<skill> <note>` also works for single-word names |
| `/skill-memory-read <skill>` | Read one skill's memory, returning the last 20,000 characters when needed |
| `/skill-memory-search <query>` | Search skill memory; at most ten hits |
| `/skill-memory-list` | List up to 100 skill files with sizes, entry counts and latest timestamp |

Skill names accept `repo-explorer`, `@Repo_Explorer`, or `/skill:Repo_Explorer`. Spaces and underscores become hyphens, names become lowercase and are limited to 64 characters. Names containing `/`, `\` or `..` are rejected; callers cannot supply a file path. Search covers only this configured store, not installed skill instructions.

## Agent tool options

| Tool | Required options | Optional options |
| --- | --- | --- |
| `remember_note` | `note` | None |
| `memory_search` | `query` | `limit`: 1–50, default 10 |
| `skill_memory_add` | `skill`, `note` | `kind`: short entry label; `allowSensitive`: default false |
| `skill_memory_read` | `skill` | `maxChars`: 1,000–100,000, default 20,000 |
| `skill_memory_search` | `query` | `limit`: 1–50, default 10 |
| `skill_memory_list` | None | `limit`: 1–500, default 100 |

Read truncation keeps the tail and adds a visible marker. Search returns ranked matching lines, not whole files. Daily search does not recurse into skill memory. Empty search queries and empty skill notes fail. The daily append behavior remains permissive; review the supplied text yourself.

## Safety and concurrent use

Per-skill writes check likely private keys, credential assignments and common token formats. A refusal stores nothing. The `allowSensitive=true` override remains available only for explicitly approved sensitive text; slash commands do not expose it. Do not treat the heuristic as complete redaction. Durable observations, failure modes and next-invocation hints belong here; portable skill instructions belong in the package.

OMP serializes the two write tools within a tool batch. This does not lock files across separate host processes, commands, direct helper calls or external editors. Avoid simultaneous writers to the same store. Existing notes are appended, never silently replaced.

## Troubleshooting and updates

If memory appears missing, check `/memory-helper-status`, the agent-directory override and which host process you restarted. If a skill name fails, pass its name rather than its path. If timestamps fail, select a valid IANA timezone. For a truncation notice, request a larger `maxChars` within the documented ceiling. Filesystem permission and invalid-timezone errors require correcting configuration; retries do not migrate data.

Keep backups before manual edits. Updating or rolling back the package does not change the Markdown format. A fresh registry install of this local candidate is not yet verified: utility 0.3.3 must be published before releasing this dependent version.
