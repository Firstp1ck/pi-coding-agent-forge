# Extended GUI review

Review an app like a human: finish tasks, make plausible mistakes, try recovery, and check what was actually saved.

## Helpful when

- A code review passes, but you still need someone to use the app and expose broken flows.
- You want wrong clicks, repeated submissions, Back, refresh, cancellation and invalid input tested deliberately.
- You need screenshots and reproducible findings for keyboard, layout, session or recovery problems.

## What to share with Pi

Share the app URL or launch instructions, the important user tasks and expected results, and disposable test accounts/data. Mention the areas, roles or devices to focus on and any time limit. Existing project context can supply these details.

## Try asking

> Use review-extended on our local inventory app. Complete stock entry, make mistakes in the quantity form, try Cancel and repeated Save, then check the saved quantity after refresh. Also test keyboard use and a narrow layout. Use disposable records and report findings without fixing them.

In Pi, invoke it directly with `/skill:review-extended` followed by your target and scope. Other agents use their native skill invocation, such as `/review-extended` in Claude Code or `$review-extended` in Codex.

## What you'll get

- A coverage table showing what passed, failed, could not run or was excluded.
- Reproducible findings with expected and actual results, saved-state checks and relevant screenshots.
- Clear limits and a record of test-data cleanup or leftovers.

## Keep in mind

The skill needs browser or GUI tools to execute live checks. It uses background or integrated tools and never opens foreground desktop windows. A local URL does not prove disposable data: tests that could affect real records, messages or payments need an established safe boundary or authorization that covers the actual effects. This includes signup or verification used to prepare test accounts. App fixes and publication are separate work.

## Install

For a published version:

```bash
pi install npm:@firstpick/pi-skill-review-extended
```

For a local checkout:

```bash
pi install /absolute/path/to/pi-skill-review-extended
```

OMP has separate package links:

```bash
omp plugin link /absolute/path/to/pi-skill-review-extended
omp read skill://review-extended
```

Start a fresh session or use your agent's supported resource reload after installation.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for scope, compatibility, invocation, safety and troubleshooting. [DEVELOPMENT.md](DEVELOPMENT.md) covers package verification and maintenance.
