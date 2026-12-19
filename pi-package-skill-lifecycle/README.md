# Skill Lifecycle for Pi and OMP

Remember skill feedback, audit your skill bank, evaluate skills, and prepare disabled drafts or refinement proposals in Pi or OMP.

## What you can do

- Keep daily notes and per-skill observations in your configured Pi memory store.
- Audit installed skills and review overlap or cleanup plans.
- Evaluate skill structure, routing examples, safety guidance, and selected tests.
- Draft reusable skills, including project verification recipes, without enabling them automatically.
- Turn failure evidence into refinement proposals that require separate review.

## Install

Install it through Pi:

```bash
pi install npm:@firstpick/pi-package-skill-lifecycle
```

Restart Pi if the package does not appear in your current session.

For OMP, retain a local package directory and link it:

```bash
omp plugin link /absolute/path/to/pi-package-skill-lifecycle
```

The link is user-level across projects. Keep the directory and its dependencies available, then start a fresh OMP session. This local candidate needs utility 0.3.3, which is not yet published; fresh registry installation is not verified.

## How to use it

Run `/memory-helper-status` first to check the memory destination. Then ask your agent for the outcome you need:

- “Audit my installed skills and show duplicates or stale packages.”
- “Evaluate this skill before I enable it.”
- “Draft a reusable skill from this repeated workflow.”
- “Create a reusable verification skill for this project using its existing tests, and leave it disabled for review.”
- “Prepare a refinement proposal from this failed skill run.”

Start with `/skillbank-audit ./skill-bank-audit.md` for a read-only report. Use `skill_eval_run /path/to/draft/SKILL.md --skip-tests` from your shell to inspect an untrusted draft without executing its tests.

## Before you start

Pi and OMP share the configured Pi memory and skill bank; this package does not migrate or enumerate the whole native OMP bank. Keep credentials and private customer data out of notes, evidence, and drafts.

Drafts stay disabled. Reports and proposals do not authorize source edits, deletion, pruning, enablement, installation, or publication. Evaluator tests and explicitly requested bank test runs execute target code; inspect that code first or skip execution.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for commands, configuration, compatibility, security, and troubleshooting.

## Related packages

[Skill selection](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-setup-skills/README.md) · [Firstpick Agent Skills](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/agent-skills/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
