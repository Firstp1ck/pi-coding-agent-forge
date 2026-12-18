# Extended GUI review

Test everyday workflows in the GUI, fix verified failures and check that people can recover from mistakes and interruptions.

## Helpful when

- A code review passes, but you still need someone to follow your everyday workflows in the app.
- You want the same task repeated with wrong turns, cancellation, leaving and returning.
- You need evidence of safe exits, retained work, and whether Save and Resume actually work.

## What to share with Pi

Share the app URL or launch instructions, disposable test accounts/data, and a few workflows you use often. Describe where each starts, what a finished result looks like, and where you sometimes stop or make mistakes. Include any save/resume expectations, important roles or devices, and a time limit. Existing project context can supply these details; inferred workflows are labeled as assumptions.

## Try asking

> Use review-extended on our local inventory app. Collect the stock-receipt workflow, then have one separate GUI agent complete it and repeat it with an invalid quantity and an interruption before saving. Check the exit choices, whether a draft can be saved and resumed, and the final quantity after reopening. Use disposable records. Fix verified failures in the local checkout and show what happened on the recheck and fresh review.

In Pi, invoke it directly with `/skill:review-extended` followed by your target and scope. Other agents use their native skill invocation, such as `/review-extended` in Claude Code or `$review-extended` in Codex.

For findings only, add “review only, no fixes” to your request.

## What you'll get

- A reusable workflow catalog and a coverage table for the normal run and each repeat with a different deviation.
- Interruption results showing the available exits, return paths, and verified save/resume behavior.
- Reproducible findings with screenshots, expected and actual results, limits, and cleanup or leftovers.
- A separate agent verifies and fixes each failure. The original finder checks the fix, then the main agent starts a fresh GUI review for further problems.

## Keep in mind

The skill needs authorized delegation and browser or GUI tools accessible to the separate agent. Missing access is reported as blocked. It uses background or integrated tools and never opens foreground desktop windows. A local URL does not prove disposable data: tests that could affect real records, messages or payments need an established safe boundary or authorization that covers the actual effects. This includes signup or verification used to prepare test accounts. By default the repair agent can edit your authorized local project. Publishing and deployment stay outside the review.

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
