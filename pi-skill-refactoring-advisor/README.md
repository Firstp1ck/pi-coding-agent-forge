# Refactoring Advisor

> Deprecated: merged into `code-quality` (`@firstpick/pi-skill-code-quality`). This package is no longer maintained.

Improve difficult code through small steps while keeping its behavior the same.

## Helpful when

- A file or module has become too large.
- Changes are risky because responsibilities are mixed together.
- You want a cleanup plan before editing code.

## What to share with Pi

- The code or area that is hard to maintain
- Behavior that must not change
- Available tests and time constraints

## Try asking

> Plan a small, safe refactor for this module. Keep behavior unchanged and show the checks needed after each step.

## What you’ll get

- The main maintenance problems
- A sequence of small changes
- Tests, checkpoints, and rollback options

Plans preserve existing work and make migration and data-recovery limits explicit.

## Keep in mind

Refactoring should not quietly add features or change behavior. Any such choice should be handled separately.

## Install

```bash
pi install npm:@firstpick/pi-skill-refactoring-advisor
```

Restart Pi if the skill does not appear in your current session.

For OMP, link a local checkout:

```bash
omp plugin link /path/to/pi-skill-refactoring-advisor
```

This user-level link works across projects. Keep the checkout available at that path and start a fresh OMP session after linking.

In Pi or OMP, open the project you want to refactor and ask:

> Use refactoring-advisor to plan a refactor of the request parser. Preserve its public inputs, errors, and cancellation behavior. Inspect the callers and existing tests first; do not edit files yet.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Code Quality](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-code-quality/README.md) · [Technical Debt Tracker](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-tech-debt-tracker/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
