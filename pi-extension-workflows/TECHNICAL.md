# Technical reference: Workflows for Pi

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

## OMP compatibility status

Workflows is excluded from this stock OMP 19.2.1 readiness release at the user's request. The experimental OMP entry point remains in the source, but is not accepted for normal use. The Pi entry point and JSON child transport remain available. The isolated ACP/private-telemetry candidate has parent-verified corrections, but its native-start budget failed at 99/96 and native/Pi acceptance and integration remain incomplete. Both original review rounds are exhausted. This is a release-scope exclusion, not a finding that every package-only adaptation is impossible. It does not remove Pi functionality or waive Pi regression checks.

## Commands

```text
/workflow list
/workflow run <workflow-name> [json-args]
/workflow status [run-id]
/workflow pause <run-id>
/workflow resume <run-id> [json-args]
/workflow abort [run-id]
/workflow retry <run-id> <call-id>
/workflow save <run-id> --user|--project
/workflow worktrees <run-id>
/workflow apply <run-id>
/workflow cleanup <run-id>
/workflow mode once|on|off|status
/workflow format <trusted-workflow-path>
/workflow import-claude <path>
/workflow bundle export <run-id> <bundle-path>
/workflow bundle import <bundle-path> --user|--project
/workflow schedule list
/workflow schedule add <id> <workflow-name> <ISO-time> [json-args]
/workflow schedule remove <id>
/workflow schedule run-due
/workflow-setup
```

Use `/workflows` to select and inspect active or historical runs, and `/workflow-clear` to clear the visible workflow status. `format` rewrites a trusted user/project workflow, `import-claude` validates a supported Claude-shaped workflow without silent rewriting, bundles export/import portable workflow run packages, and schedules manage deferred workflow runs. Review overwrite, trust, and schedule details before using these mutating commands.

## Workflow locations

- Bundled workflows: package `workflows/`
- User workflows: `~/.pi/agent/workflows/`
- Trusted-project workflows: `.pi/workflows/`
- Run history: `~/.pi/agent/workflow-runs/`

`PI_CODING_AGENT_DIR` changes the user-level Pi directory. Project workflows are loaded only for projects Pi already trusts.

## Running and controlling work

Start with `/workflow list`, then run a workflow by name. Runs continue in the background and can be checked, paused, resumed, or stopped.

A generated workflow requires confirmation before its first run. Pi can remember approval only for the exact unchanged workflow and safety policy.

Paused runs finish work already in progress but start no new steps. Retrying is limited to the selected failed step; write actions are not retried automatically.

## Workflow Mode

`/workflow mode on` asks Pi to turn substantial requests into reusable workflows. `/workflow mode once` applies only to the next request, and `/workflow mode off` returns to normal behavior.

Workflow Mode does not grant file-writing, shell, or network access. Those abilities still require explicit user or trusted-project permission.

## Safety and permissions

- Read-only work is the default.
- File changes, shell commands, and network use start denied.
- Project permissions can narrow, but never increase, user-level permission.
- Each writing worker uses a separate Git worktree.
- Applying worktree changes to the target project requires confirmation.
- Shell access is restricted to explicitly allowed programs and simple commands.
- A program allowed to run can still have broad effects; allow only programs you trust.
- Time, token, cost, concurrency, and worker limits can stop a run.

User policy: `~/.pi/agent/workflow-policy.json`

Trusted-project policy: `.pi/workflow-policy.json`

The complete policy format and workflow-authoring interface are in the contributor guide.

## Saving and migration

Save a successful workflow explicitly:

```text
/workflow save <run-id> --user
/workflow save <run-id> --project
```

Existing files are not overwritten without confirmation. Project saves require a trusted project.

Older JSON workflows remain readable for migration but are deprecated. New workflows use JavaScript. Use the contributor guide when creating or converting workflow files.

## Experimental OMP candidate

The unaccepted candidate loads the package's OMP entry point; the commands, workflow locations, run history and policy files are the same as in Pi. Run history and policies stay under `~/.pi/agent/` (or `PI_CODING_AGENT_DIR`), so Pi and OMP share them.

Scoped diagnostic checks used OMP 19.2.1 on Linux. They do not establish readiness; complete acceptance remains open. Other platforms and OMP versions are not verified.

Each workflow step runs as a separate process with only the step's tools and the workflow's own task extension. Other OMP plugins, extensions and MCP servers are not loaded into step processes. Step conversations are kept in a temporary folder that is deleted when the step ends. OMP can retain pointers to the deleted session paths in its agent directory's `custom-session-files/` and empty ownership-lock files under `~/.omp/run/session-owners/`. These host-owned records contain no conversation text; Workflows does not delete them. OMP's own maintenance controls manage its session pointers.

Token and turn limits are enforced after every model reply. If the step stops reporting complete usage, the step fails instead of continuing unaccounted. On Linux, cleanup requires access to its process identities through `/proc`. Cancellation signals the step and its observed descendants, including commands OMP puts in separate process groups, then kills remaining owned processes after five seconds. It does not stop OMP's shared daemon; a daemon with no remaining clients normally exits after its own idle grace.

Tool names are mapped to OMP built-ins:

| Workflow tool | OMP tool |
| --- | --- |
| `read`, `grep`, `write`, `edit`, `bash`, `web_search` | same name |
| `find` | `glob` |
| `ls` | covered by `read`; `ls` alone is refused |

A step that asks for any other tool fails before it starts; tools are never dropped silently.

Differences from Pi you may notice:

- **Project trust.** OMP reports every project as trusted, so `.pi/workflows/` and `.pi/workflow-policy.json` are always loaded. Review them before opening a project.
- **Edits.** Steps use OMP's replace-style edit (`path`, `old_string`, `new_string`). Patch, hashline and other edit formats are refused. An edit must name a file that already exists, as in Pi; create new files with `write`. OMP can otherwise apply an edit of a missing file to a different file with the same name, so that edit is refused and no file changes. The check runs just before the edit, so a file another program deletes or replaces at that moment is not covered.
- **Targets.** OMP tools accept lists, `:` selectors, `@` and `~` prefixes and URLs in one argument. Every local path they name must stay inside the step's folder. URL, internal (`local://`, `skill://`, `proc://`) and resource URI targets, Windows drive paths and `..` after a wildcard are refused, as they have no Pi equivalent. OMP reads a name such as `notes:draft` as a resource URI, so it is refused too. Names OMP treats as files, such as `notes.v2:draft`, `Makefile:12` or `README:raw`, work normally. OMP expands `~user` to a folder inside your home directory, not to another user's home; the expanded path must stay inside the step's folder. An existing local `www.` search path stays local, while an absent `www.` target is refused before OMP can fetch it.
- **Shell.** Background and service shell runs (`async`, `name`, `ready`) are refused, so no step leaves processes running after it ends. Shell permission and the shell allowlist apply as in Pi. OMP normally asks before running shell commands and edits; for workflow steps the workflow answers that question itself, once per call and only after its own policy check admitted the call, because Pi has no such prompt.

## Troubleshooting

- Use `/workflow status` to find the failed or blocked step.
- Check whether the project is trusted before using project workflows.
- Review permission ceilings when writing, shell, or network actions are denied.
- Use `/workflow worktrees` before applying or cleaning isolated changes.
- A budget stop keeps partial evidence but does not automatically continue.
- In OMP, a step that fails with `Workflow task telemetry failed` lost its usage reports or received incomplete ones; retry it. Every model reply must report input, output, cache-read, cache-write and total tokens and its cost, so a missing value is never counted as zero. Replies that report an explicit zero, such as a cancelled reply, are accepted. A step refused with `is not supported for OMP workflow tasks` asks for a tool OMP does not provide.
