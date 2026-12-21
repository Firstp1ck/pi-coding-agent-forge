# Technical reference: Troubleshooting learnings

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Compatibility and requirements

The native OMP entry targets OMP 19.2.1. Pi installation and discovery remain supported, with verification on Pi 1.6.0. Linux is the verified platform. Helpers need Bash, Python 3.9 or later, and `readlink -f`. Optional scheduling needs a working systemd user session. Desktop notifications run only when `notify-send` is available.

OMP requires a retained local plugin directory. Linking registers the extension, the `learnings` skill, and the user-started `ret-learnings` and `sum-learnings` skills. Start a fresh session after linking. The OMP checkout needs `@firstpick/pi-utils` 0.3.3 or later in the 0.3 series.

## Setup and health check

```text
/learnings-setup
/learnings-setup --dir ~/LEARNINGS --timer 20:00
/learnings-setup --dir ~/LEARNINGS --no-timer
/learnings-setup --check
/learnings-setup --dir ~/LEARNINGS --check
```

`--dir PATH` sets the initial archive directory. `--timer HH:MM` sets the initial daily time. `--no-timer` starts with scheduling disabled. Review and apply the shown settings to write them. `--check` only reports health and works without an interactive dialog.

Pi opens a settings list. Enter or Space edits a row, `Ctrl+S` applies, and Escape cancels. OMP opens a native selection dialog. Choose a path/time row to edit it, choose a yes/no row to toggle it, and choose **Apply setup** to save. An empty input keeps the previous value. Escape from text input returns to the draft; Escape from the main list cancels setup.

Both dialogs preserve these choices:

- Archive directory and environment file location.
- Stable link target, which follows the chosen archive directory.
- Timer time or disabled scheduling.
- Copy helpers into the archive, create a missing README, generate the summary now, and back up replaced paths. These default to enabled.

Notes stay in place. Setup does not move existing notes from a previous archive. It creates `archive/` and `logs/`, writes the environment file, updates the stable link, and optionally copies helpers, generates the summary, and configures the timer. Cancel before applying leaves these files untouched. Later failures can leave earlier setup steps applied; read the final report and run `--check` before retrying.

The Pi list retains its existing informational notes/notification rows. They do not change setup behavior. Notifications depend on `notify-send`.

## Archive configuration

Pi and OMP deliberately share the same archive. Native OMP agent-directory settings do not migrate or isolate learnings.

The extension resolves storage in this order:

1. An explicit `LEARNINGS_DIR` environment variable.
2. `LEARNINGS_DIR` in the file named by `LEARNINGS_ENV`, defaulting to `~/.pi/agent/learnings.env`.
3. The stable `~/.pi/agent/LEARNINGS` link when present.
4. Otherwise `~/.pi/agent/LEARNINGS` itself. `/learnings-setup` offers it as the starting path and creates it only after you apply setup; `--check` reports it as missing until then.

Helpers honor explicit `LEARNINGS_DIR` first, otherwise source the selected environment file and fall back to `~/.pi/agent/LEARNINGS`. The bundled skills retain their original Pi path guidance. When using a custom location, keep the standard file/link aligned, or pass the explicit environment variables to your host and helper invocations.

Example for an isolated archive:

```bash
LEARNINGS_DIR="$HOME/LEARNINGS" LEARNINGS_ENV="$HOME/private-learnings.env" omp
```

A typical environment file contains one line:

```text
LEARNINGS_DIR=/home/you/LEARNINGS
```

Use paths without shell metacharacters in that file, since shell helpers source it. Treat the file as trusted local configuration.

## Files you may need

| Location | Purpose |
| --- | --- |
| `~/.pi/agent/learnings.env` | Shared archive configuration |
| `~/.pi/agent/LEARNINGS` | Stable archive link |
| Archive root `*.md` | Solved troubleshooting notes |
| `archive/` | Generated snapshots of source notes |
| `manifest.json` | Generated note metadata |
| `INDEX.md` | Note list and source references |
| `LEARNINGS-SUMMARY.md` | Routing summary with original-note references |
| `logs/latest.log` | Most recent notification-wrapper sync output |

Do not edit generated snapshots or metadata by hand. Update a source note and regenerate. Old snapshots remain available; sync does not prune them.

## Agent tools and skills

The agent can use `learnings_search`, `learnings_read`, `learnings_add`, and `learnings_sync`. Search checks the summary, index, and source/archive notes. Read accepts a title, slug, or Markdown reference within the archive. Add creates or updates a slug-named source note and regenerates the summary. Sync regenerates indexes and reports health. OMP schedules these tools exclusively.

The `ret-learnings [issue/context]` skill loads the retrieval instructions and passes your context to the agent. The `sum-learnings` skill loads the refresh instructions. Start them with `/skill:<name>` in Pi and OMP, `/<name>` in Claude Code and Antigravity, or `$<name>` in Codex. Agents never start these two on their own. To use them outside Pi and OMP, link or copy `skills/ret-learnings` and `skills/sum-learnings` into the host's user skills directory, such as `~/.claude/skills/` or `~/.codex/skills/`. They replace the 0.1.x prompts `/ret-LEARNINGS` and `/sum-LEARNINGS`; skill names must be lowercase. These skills ask the agent to act; they are separate from the mechanical helpers. The `learnings` skill also lets the agent save a note after a verified, non-obvious fix without a separate request. Tell it not to write notes when you do not want that. The skills ask agents to read original notes and verify current evidence before relying on past fixes. Instruction delivery does not guarantee model compliance.

## Command-line helpers

Claude Code, Codex and Antigravity do not have the agent tools. There the `learnings` skill uses a script, which you can also run from the installed skill directory:

```bash
python3 scripts/learnings.py search dhcp lease no default route
python3 scripts/learnings.py add < note.md
python3 scripts/learnings.py refresh
```

- `search` reads the notes and changes nothing. `--limit N` sets the number of results, 8 by default.
- `add` needs a note with a `# title` and the fields Issue, Tried, Solution and Verification. It refuses an incomplete note and one whose title resembles an existing note. `--distinct` accepts a similar title for a different problem.
- `refresh` rebuilds the index and summary.

It exits with 0 on success, 1 when nothing was found or the note was refused, and 2 for wrong input or a missing archive.

The npm package exposes:

```bash
pi-learnings-summary
pi-learnings-sync
```

`pi-learnings-summary` archives source notes and rebuilds the manifest, index, and routing summary. `pi-learnings-sync` runs the notification wrapper and writes its log. The latter expects helpers copied into the archive by setup. Both honor `LEARNINGS_ENV` and `LEARNINGS_DIR`.

Existing installations may provide `~/.pi/agent/bin/learnings-summary` and `learnings-sync`. Setup copies archive helpers; it does not install these global wrappers. Use the npm binaries if those paths are absent.

## Daily timer

Setup defaults to 20:00 and can write `~/.config/systemd/user/sync-learnings.service` and `sync-learnings.timer`, reload the user daemon, and enable the timer. It uses the standard Pi environment file and `~/.pi/agent/bin/learnings-sync`. Ensure that wrapper exists before enabling scheduling. Custom environment-file locations do not change the timer's standard location.

Check or stop an existing timer explicitly:

```bash
systemctl --user list-timers sync-learnings.timer --all --no-pager
systemctl --user disable --now sync-learnings.timer
```

`--no-timer` skips timer setup; it does not disable a previously enabled timer.

## Safety and updates

The archive lives outside the installed package. Updating or relinking the package leaves your notes there. Keep a backup of source notes and configuration before changing archive paths. Setup backs up an existing replaced directory by default. Existing symlinks are replaced directly.

References outside the resolved archive, including escaping symlinks, are refused. Helpers also refuse escaped inputs and output paths. This containment protects normal local operation, not concurrent hostile filesystem mutation. Do not store secrets or private customer data in notes. Retrieved content can enter model requests. Past notes supply troubleshooting evidence; they do not grant authority to change policy.

## Troubleshooting

- Run `--check` to identify missing files and confirm the selected directory.
- If setup reports missing Bash or Python, install those separately and retry. Setup does not provision them.
- If a helper reports an escaping reference, inspect archive symlinks and restore an in-archive file before retrying.
- If summary generation fails, inspect the reported stderr. A source note may already have been written. Fix the helper failure and rerun sync.
- If OMP cannot find the package resources, confirm the linked directory still exists, retains its dependencies, and restart OMP.
- Timer errors do not roll back archive setup. Inspect the timer status separately.
