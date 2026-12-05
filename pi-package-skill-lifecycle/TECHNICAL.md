# Technical reference: Skill Lifecycle

Advanced user setup, configuration, compatibility, security, and troubleshooting.

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Hosts and requirements

Local verification targets Linux, Pi 1.6.0 and OMP 19.2.1; other versions and platforms are unverified. Node.js runs drafting helpers, Python 3 runs evaluation, and Bun runs the optional skill-bank audit CLI. Install the declared dependencies before using a local directory.

Install in Pi with `pi install npm:@firstpick/pi-package-skill-lifecycle`. For OMP, use `omp plugin link /absolute/path/to/pi-package-skill-lifecycle`, retain that directory and its dependencies, and start a fresh session. OMP links are user-level across projects. Utility 0.3.3 is locally available but unpublished; fresh registry installation and dependent publication remain pending.

## Commands and tools

The lifecycle is `remember → audit → evaluate → create → refine`. Ordinary application troubleshooting belongs in `@firstpick/pi-package-learnings`; general source-patch documentation belongs in `@firstpick/pi-skill-patch-md`.

| Slash command | Result |
| --- | --- |
| `/memory-helper-status` | Show memory paths and timezone before writing |
| `/remember <note>` | Append a daily note |
| `/memory-search <query>` | Search daily notes |
| `/skill-memory-add <skill> :: <note>` | Append a non-secret observation |
| `/skill-memory-read <skill>` | Read one skill's notes |
| `/skill-memory-search <query>` | Search per-skill notes |
| `/skill-memory-list` | List per-skill files, sizes, and counts |
| `/skillbank-audit [output path]` | Write an inventory report |
| `/skillbank-overlap` | Review potentially overlapping skill scopes |
| `/skillbank-prune-plan` | Produce a read-only cleanup plan |

| Agent tools | Controls and complete reference |
| --- | --- |
| `remember_note`, `memory_search`, `skill_memory_add`, `skill_memory_read`, `skill_memory_search`, `skill_memory_list` | Notes, search limits, read bounds and explicit sensitive-content override: [Memory Helper](vendor/pi-extension-memory-helper/TECHNICAL.md) |
| `skillbank_audit`, `skillbank_find_overlap`, `skillbank_prune_plan`, `skillbank_run_tests` | Configured roots, enabled filters, plan-by-default tests and timeout/cancellation limits: [Bank Manager](vendor/pi-skill-skill-bank-manager/TECHNICAL.md) |
| `skill_eval_run`, `skill_eval_all` | Target paths, enabled-only scope, output reports, test opt-out and timeouts: [Evaluator](vendor/pi-skill-skill-evaluator/TECHNICAL.md) |
| `skill_create_draft`, `skill_create_from_notes`, `skill_create_from_patch` | Reuse evidence, invocation design, output roots, skeletons and overwrite controls: [Creator](vendor/pi-skill-skill-creator/TECHNICAL.md) |
| `skill_refinement_plan` | Evidence, skill location, dry run, optional memory and overwrite controls: [Refinement](vendor/pi-skill-skill-refinement-loop/TECHNICAL.md) |

Both evaluator shell commands are installed by the parent package:

```bash
skill_eval_run /path/to/draft/SKILL.md --skip-tests
skill_eval_all --no-settings --skill-root /path/to/reviewed/skills --skip-tests
```

They exit 0 without blocking failures and 1 with blocking failures. Use `--format json`, `--json-output /path/to/report.json` or `--markdown-output /path/to/report.md` for reports. See the evaluator reference for the full option list.

## Shared storage and isolation

Both hosts keep the Pi defaults. The memory helper and refinement planner use `~/.pi/agent/memory`, with daily `YYYY-MM-DD.md` notes and `skills/<skill>.md` observations. Bank discovery uses configured Pi/Agent Skills locations and settings; it does not newly enumerate the complete native OMP catalog. No notes, skills, settings or sessions are migrated.

| Environment variable | Default and effect |
| --- | --- |
| `PI_CODING_AGENT_DIR` | Defaults to `~/.pi/agent` for these tools; selects memory and the configured bank. Under OMP it also redirects host config, models and sessions. |
| `PI_MEMORY_HELPER_TIMEZONE` | `UTC`; accepts an IANA timezone such as `Europe/Zurich` for memory-helper timestamps |
| `TMPDIR` | Operating system temporary location for default refinement proposals on Linux |

For an isolated experiment, choose a private HOME and agent directory before starting the host. Check `/memory-helper-status` before writing. There is no memory-only override. Changing a directory does not move existing records.

Creator output defaults to the configured agent's `drafts/skills`; generated skills remain outside enabled roots. Supplying a destination does not approve installation or enablement. Refinement supports `dryRun=true` for no file writes and `writeMemory=false` for a proposal without a memory append. Its proposal and memory append are separate operations; inspect both after partial failure before retrying.

Creator also supports authoring project-specific verification recipes: launch, user journeys, expected results, evidence, and cleanup. This mode reuses existing tests and requires a complete journey before claiming a verified recipe. See [Creator's verification guidance](vendor/pi-skill-skill-creator/TECHNICAL.md#project-verification-recipes) for limits and draft behavior.

## Safety and updates

Read the bundled [lifecycle policy](references/SKILL-LIFECYCLE-POLICY.md) before enablement, publishing, pruning, merging or production edits. Audits and proposals grant no approval. Generated drafts need evaluation and separate approval before enabling.

Notes and proposal inputs are local plaintext and may also appear in host/provider history. Do not include secrets. Memory Helper refuses likely sensitive per-skill notes by default; its explicit override is not a redaction guarantee. Evaluator destructive-command checks are heuristic. Evaluator tests and explicitly opted-in bank tests execute target code; inspect it first and use `skipTests=true` or `--skip-tests` for untrusted skills. Bank tests default to planning only.

OMP serializes memory write and bank test tools within native batches. This is not a cross-process file lock. Avoid simultaneous writers to the same store. Refinement does not modify production behavior or execute its proposed verification commands.

Updating or rolling back preserves storage locations and Markdown records. Keep backups before manually replacing notes, skills or proposals. The bounded bundle reviews passed, but the required Creator review remains incomplete. Package acceptance and release verification remain open; delivery does not establish model obedience or generated output quality.

## Troubleshooting

- Missing skills after linking: retain the package directory and restart. Do not enable generated drafts to repair discovery.
- Missing memory: check `/memory-helper-status`, `PI_CODING_AGENT_DIR`, timezone and the host you restarted.
- Missing bank records: review Pi roots and enabled filters. Native discovery and the configured audit bank have different scopes.
- Existing draft or proposal: review the bytes, choose another path, or explicitly authorize overwrite.
- Missing Python, Node or Bun: install the runtime needed by the command you selected.
- Failed evaluation: inspect the report before enabling. Use selected, inspected tests only.

Contributor synchronization and verification are documented in [DEVELOPMENT.md](DEVELOPMENT.md).
