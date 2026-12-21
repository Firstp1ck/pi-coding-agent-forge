# Subagent governance

Keep delegated AI work properly divided, isolated, reviewed, and safely recovered when something fails.

## Helpful when

- You are about to hand a bounded workstream to one or more child agents.
- More than one worker could edit the same project.
- A delegated run failed, or its results need integration and review.

## What to share with Pi or OMP

- The outcomes that need to be delivered
- Which files may be changed
- Important decisions, limits, and review requirements

## Try asking

> Split this migration between two workers in separate worktrees. Write their task contracts and tell me what each handoff must prove.

## What you’ll get

- Worker tasks with clear ownership, sequencing, and stop conditions
- A checklist for accepting handoffs and integrating results
- A check that a worker changed only the files it was given
- Safe rules for relaunching failed runs and handling reviewer findings

## Keep in mind

Routine requests stay with the main agent; this skill is meant for the moment you actually delegate. It guides delegation decisions; it is not a runtime guard and does not make unavailable agents or tools available. This package is not installed or enabled automatically, requires explicit authorization to install, and has no npm runtime dependencies.

## Install in Pi

```bash
pi install npm:@firstpick/pi-skill-subagent-governance
```

Restart Pi if the skill does not appear in your current session.

## Use it in OMP

With a local copy of this package, link it into OMP:

```bash
omp plugin link /path/to/pi-skill-subagent-governance
```

The link applies across projects for your user. Keep the checkout available and start a fresh OMP session. To check that OMP can read the instructions without launching a child:

```bash
omp read skill://subagent-governance
```

In the parent session, share the migration example above before any delegation. OMP supplies its own task tools and launch syntax. The bundled Pi execution adapter applies only to Pi.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Reviewer diversity](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-subagent-minimum-fanout/README.md) · [Small Model Reliability](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-small-modal-reliability/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
