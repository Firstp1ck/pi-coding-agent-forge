# Code Quality

Review maintainability, guide substantial cleanup, and collect optional local measurements.

## Helpful when

- You want a dedicated quality review or a substantial cleanup.
- You want clearer control flow, useful abstractions, and reliable error handling while preserving behavior, security checks, and tests.
- You need a step-by-step refactor or migration plan, such as moving callers to a new API without breaking stored data.

## What to share with Pi

- The code you want reviewed or cleaned up and the behavior it needs to preserve.
- Repository conventions, relevant checks and compatibility requirements.
- Any protected files or existing work that must remain untouched.

## Try asking

> Review how `src/import` handles cancellation during retries. Which paths could leave an import running? Show the relevant code and suggest a focused cleanup. Keep this review read-only.

For a refactor plan:

> Plan how to replace our hand-rolled config parser with the new schema loader without breaking existing config files. Give me small steps with a check after each, and say what cannot be rolled back once new files are written.

Use `/skill:code-quality` for dedicated quality work. Routine edits follow your project's normal coding and verification rules without loading this skill.

## What you'll get

- Findings with code references for a review, or scoped changes when you request a cleanup.
- Relevant checks, unresolved risks, and optional before/after measurements for larger changes.
- For refactors and migrations, a plan with preserved behavior, steps, checks, and rollback limits for stored data.

## Keep in mind

An explicit review-only request stays read-only. The skill does not authorize unrelated rewrites, tool installations or automatic memory/report storage. The skill is guidance and registers no file-write hook.

The scanner is optional and remains read-only. The Git-only scanner path has current Linux evidence. Structural-tool pins have Windows x64 evidence only. Missing or partial measurements are not proof of clean code.

## Install

```bash
pi install npm:@firstpick/pi-skill-code-quality
```

Restart Pi if the skill does not appear in your current session.

For OMP 19.2.1, link a local checkout:

```bash
omp plugin link /path/to/pi-skill-code-quality
```

Keep the checkout available; the user-level link works across projects. Start OMP in your project and ask it to improve code within a specific scope, like the example above.

## Replaces Refactoring Advisor

This skill now includes the refactoring and migration workflow from the retired Refactoring Advisor skill (`@firstpick/pi-skill-refactoring-advisor`). Ask Code Quality for refactor plans instead.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for activation, scope, scanner options, optional tools, compatibility, privacy and limitations.

## Related packages

[Technical Debt Tracker](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-tech-debt-tracker/README.md) · [Architecture Review](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-architecture-review/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
