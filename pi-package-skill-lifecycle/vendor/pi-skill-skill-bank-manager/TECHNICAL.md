# Skill Bank Manager technical reference

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Compatibility and installation

The native entry targets OMP 19.2.1; the Pi entry is retained and verified with Pi 1.6.0 on Linux. Other platforms and versions are unverified. A local OMP link is user scoped and available across projects. Keep its target directory, then restart OMP after updates. Linking is not a registry-install or publication check.

The bundled audit command requires Bun. Explicit test execution requires the executable selected in the plan: npm for packages with a test script, or Bun for a skill's tests directory. These commands run in the reported package or skill directory. No runtime first-party utility dependency is required.

## Select the bank deliberately

Both hosts inspect `PI_CODING_AGENT_DIR` when set, otherwise `~/.pi/agent`. The selected directory's `settings.json` supplies skill and package filters. Global `~/.agents/skills` and project `.pi/skills` and `.agents/skills` are included in discovery. Project discovery defaults to the active working directory and can be disabled for tool requests.

Set `PI_CODING_AGENT_DIR` before starting the agent only when you intend to select that directory. OMP also uses this variable for its own configuration, models and sessions, so changing it affects more than this package. Selecting an existing bank does not copy or migrate anything. Native OMP plugin inventories, profiles and enable controls are not a complete input to this audit; reported enabled status describes the selected Pi settings, not native OMP activation.

Explicit `agentDir` and `settingsPath` controls are available to programmatic callers, described in the [contributor guide](DEVELOPMENT.md). The interactive tools retain their existing working-directory and project-discovery controls.

## Commands

| Command | Effect |
| --- | --- |
| `/skillbank-audit [output path]` | Write an audit; defaults to `/tmp/pi-skill-bank-audit.md`. |
| `/skillbank-overlap` | Display likely duplicate scopes. |
| `/skillbank-prune-plan` | Display maintenance recommendations without changing skills. |
| `skillbank-audit [output path]` | Run the bundled Bun audit command from the shell. |

Reports may contain local paths, skill descriptions and package provenance. Store and share them accordingly. An existing report at the chosen path is overwritten. Choose a report file outside your skill/package files. Invalid settings JSON or an unwritable report destination produces an error; correct the settings or choose another destination and retry.

## Test planning and execution

Ask for `skillbank_run_tests` with an optional exact skill name. Its default is plan-only, with no subprocess execution. An unknown name returns an empty plan or empty execution result; it does not select another skill. Plans may include disabled installed skills. Shared package tests appear once per plan.

Explicit `run: true` executes the planned commands. `timeoutMs` bounds each command, defaults to 120000 ms, and accepts 1000–600000 ms. Output reports the actual exit code and whether the host killed the process. A nonzero exit or killed process is not a passing test. Cancelling stops the running host operation and prevents launching further planned commands. A timeout can continue to later entries if the overall operation remains active. OMP serializes test tool calls within native tool batches; separate sessions and manual shell processes are independent.

Executing a package test grants that package's scripts the process permissions of your agent. The tool does not sandbox untrusted tests. Review the plan and package scripts first. Audit, overlap and prune do not execute those scripts or authorize skill changes.

## Interpretation and troubleshooting

Missing test, script, reference or validation metadata is a maintenance signal, not proof that a skill is defective. Scope overlap uses names and descriptions and can match related but distinct skills. Review recommendations before approving follow-up work.

If a skill is missing, confirm the selected agent directory, Pi settings, local package installation paths and project directory. An unresolved package appears in the audit; install or repair it deliberately. If OMP's native skill list differs, inspect its own configuration separately rather than treating this report as a native enablement audit.

If a test cannot start, check that npm or Bun is available and review the exact reported working directory. A cancelled run is incomplete; build a fresh plan before retrying.
