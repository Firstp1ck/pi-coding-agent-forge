# Skill Refinement Loop technical reference

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Planning controls

Ask the agent to call `skill_refinement_plan` with a non-empty skill name and failure description. Supply concrete evidence, a root-cause hypothesis, patch summary, regression test proposal, and verification steps when available. Missing hypotheses are marked as needing investigation; suggested changes remain proposals.

- `dryRun=true` returns the proposal without writing memory or a proposal file.
- `writeMemory=false` saves only the proposal. The default is to append memory.
- `outputPath` selects the proposal destination, resolved relative to the current project. Leading `@` and `~/` are accepted. The default uses your operating system's temporary directory (`TMPDIR` on Linux) with a skill name and timestamp.
- `overwrite=true` permits replacing the selected proposal. The default refuses an existing path, including concurrent creation by another process. Use a separate destination for each proposal you want to retain.
- `skillPackagePath` identifies the affected package root, skill directory, or skill document. Leading `@` and `~/` are accepted. Otherwise the tool looks for the named skill in the configured Pi agent's skills directory. Location discovery adds paths to the proposal; it does not change enablement.

When memory is enabled, a proposal destination equal to the skill’s memory path is refused before either write. Choose a separate proposal path. Dry runs still preview without writing, and `writeMemory=false` saves only the selected proposal.

The tool returns at most 12,000 proposal characters in its visible result. Saved files retain the complete proposal. No evaluator or test is executed by this tool; an available `skill_eval_run` command is suggested as a later verification step. Without it, review the package's available checks and routing expectations manually.

## Bank and memory locations

Both Pi and OMP use `PI_CODING_AGENT_DIR` when set, otherwise `~/.pi/agent`. Per-skill memory is appended beneath `memory/skills/` using a normalized skill name. Repeated successful proposals preserve previous entries. Default proposal files use the operating system's temporary directory.

The target is the existing configured Pi/Agent Skills bank, not the complete native OMP catalog. No content is migrated. An explicit skill location changes proposed source paths, not the memory destination. To isolate memory, set `PI_CODING_AGENT_DIR` before starting the host. Under OMP that variable also redirects host configuration, models, and sessions; use a fully private directory for experiments.

## Safety and privacy

Evidence, corrections, hypotheses, and proposed changes are stored verbatim apart from trimming surrounding whitespace. Do not include credentials or private customer data. `dryRun` avoids local file writes by this tool, but the host session and provider can still retain the invocation and result.

Review the shared lifecycle policy before applying production changes. The planner writes only the selected proposal and optional memory note. It never applies its proposed edits or enables skills. A proposal is not approval. Keep proposal destinations separate from production skill files; explicit overwrite grants replacement of the path you supply.

An existing proposal is refused before appending memory. File creation and memory append are separate operations: if memory cannot be written after proposal creation, the call fails and the proposal may remain. Inspect both destinations before retrying. An explicit overwrite can replace an existing proposal; it does not remove older memory entries. These files are not a transactional database or an adversarial filesystem sandbox.

## Compatibility and updates

Local synthetic workflows were verified on Linux with OMP 19.2.1 and Pi 1.6.0. The existing Pi entry is used by both hosts. OMP local plugin links require the linked directory to remain available and a fresh session after changes.

This vendor needs the enclosing lifecycle bundle for its shared policy reference. A standalone vendor archive does not supply that parent policy. Install or retain the full bundle for the complete workflow.

Version 0.1.2 requires `@firstpick/pi-utils` 0.3.3 or newer within the 0.3 series. That utility version is currently unpublished in this repository's release sequence; fresh registry installation is not verified. Update the utility before releasing a dependent package. Existing storage locations and proposal format are retained; no migration is needed. Back up files you explicitly intend to overwrite.

## Troubleshooting

- **Existing proposal:** choose a new destination, review the existing file, or explicitly allow overwrite.
- **No skill path found:** supply `skillPackagePath`; planning can still proceed with unresolved paths marked in the proposal.
- **Memory appears elsewhere:** check `PI_CODING_AGENT_DIR` in the host process. OMP's native defaults are not this package's shared memory defaults.
- **No evaluator:** the fallback is deliberate. Run available checks separately before applying changes.
- **Write failure:** verify directory permissions and inspect whether the proposal was already created before retrying.
- **Missing policy:** keep the enclosing lifecycle bundle; do not assume a vendor-only link supplies its parent reference.
