# Code Quality

Review maintainability, guide substantial cleanup, and collect optional local measurements.

## Helpful when

- You want a dedicated quality review or a substantial cleanup.
- You want clear control flow, meaningful abstractions and reliable error handling built into the change, not left for a later review.
- You want to improve maintainability without sacrificing behavior, security checks or useful tests.

## What to share with Pi

- The code you want reviewed or cleaned up and the behavior it needs to preserve.
- Repository conventions, relevant checks and compatibility requirements.
- Any protected files or existing work that must remain untouched.

## Try asking

> Review how `src/import` handles cancellation during retries. Which paths could leave an import running? Show the relevant code and suggest a focused cleanup. Keep this review read-only.

Use `/skill:code-quality` for dedicated quality work. Routine edits follow your project's normal coding and verification rules without loading this skill.

## What you'll get

- Findings with code references for a review, or scoped changes when you request a cleanup.
- Relevant checks and a concise account of any unresolved risks.
- Optional before/after evidence when a larger change warrants measurement.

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

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for activation, scope, scanner options, optional tools, compatibility, privacy and limitations.
