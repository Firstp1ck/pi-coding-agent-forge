# Technical reference: Subagent Governance

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

Portable Agent Skill package for a parent orchestrator that is about to delegate work, replace a failed delegated run, or accept delegated results. It allows one or multiple justified children, including sequential workers, while deciding which delegation shapes and evidence are admissible without duplicating any harness's mechanics or claiming runtime enforcement.

## When it applies

The skill description asks the host to load it only when the parent is about to launch, replace, or accept delegated children: writing a worker task, running concurrent writers, relaunching after a failed run, integrating child results, or dispositioning reviewer findings. Ordinary turns the parent can handle directly, such as status questions or single edits, should not load it. Direct work is the default; the skill names independent workstreams, separate-context needs, and parallel research as the usual reasons to delegate.

Version 0.1.6 removed the mandatory role-fit preflight, the fixed role catalogue, and the step-by-step workflow from the skill. The isolation, worker contract, integration, retry, and finding-disposition rules are unchanged. Pi role names remain in the Pi execution adapter. If you relied on the preflight, ask for a role mapping explicitly when you delegate.

## Governance versus mechanics

This skill controls **admissibility**: which children and outcomes are justified, how workers are planned and sequenced, who may write, what a worker must be told, what a handoff must return, when a replacement launch is legal, and how a reviewer finding is dispositioned.

The harness's own delegation documentation controls **runtime mechanics**. In Pi, the installed `pi-subagents` skill remains canonical for tool schemas, actions, execution and context modes, authoring, configuration, and error handling. In OMP, use the native host's task documentation and available tools. The bundled Pi execution adapter applies only to Pi. The package names no models. Your own choice, the agent's configuration and your local policy decide. This package supplies no OMP task syntax and makes no delegation tool available.

## Install or enable

This package is intentionally **not installed or enabled automatically**. Creation, review, and packaging change no runtime configuration, no settings file, and no active prompt policy. Model-invoked guidance is also not a runtime guard: it does not block a tool call, and any existing enforcement in the host environment remains separate and authoritative. Installing or enabling the package requires explicit authorization.

For an approved Pi installation:

```bash
pi install npm:@firstpick/pi-skill-subagent-governance
```

For an approved OMP installation from a retained local checkout:

```bash
omp plugin link /path/to/pi-skill-subagent-governance
```

OMP 19.2.1 stores this link at user level, so it is available across projects. Keep the linked directory in place. Moving or deleting it breaks the link; link the new location if you move it. Start a fresh OMP session after linking or updating the checkout. A local link follows the checkout's current files, so review changes before using an updated skill.

## Compatibility and requirements

Instruction delivery and skill discovery were checked on Linux with OMP 19.2.1 and Pi 1.6.0. The package uses the existing Pi skill manifest, which OMP also reads. It has no npm runtime dependencies or package-specific settings, credentials, or services to configure. Other platforms and host versions have not been verified here.

Use the skill in the parent orchestrator session. A child may delegate only when the parent explicitly assigned bounded fanout. The parent still needs the host's actual delegation capability, live role discovery, and applicable authorization. Reading the instructions does not establish that a model will follow them.

## Check a worker's changes yourself

Run this from the installed skill directory. It needs Python 3.9 or newer and Git:

```bash
python3 scripts/check_scope.py /path/to/worktree --base main --allow 'src/billing/**' --allow docs/billing.md
```

It lists every commit since the branch left `--base`, plus staged, unstaged and untracked files, and names the paths outside the allowed patterns. `*` stays inside one folder, `**` crosses folders, and a folder name covers its content. Ignored files are not listed. It changes nothing. It exits with 0 when all changes are inside, 1 when one is outside, and 2 for wrong input.

## Check delivery and troubleshoot

In OMP, run this read-only check from any project:

```bash
omp read skill://subagent-governance
```

It should show the full governance instructions, including the parent-only boundary and reference links. Reading the skill does not launch a child or run a model prompt. You can inspect a bundled reference the same way:

```bash
omp read skill://subagent-governance/references/RETRY-AND-RECOVERY.md
```

If the skill is missing, check that the linked checkout still exists and that you are using the same OMP user profile, then start a fresh session. If host settings or a skill selector excluded it, enable it through the host's controls before retrying. In Pi, restart after installation if discovery has not refreshed. For contributor checks and resource contracts, see [DEVELOPMENT.md](DEVELOPMENT.md).
