# Extended GUI review

Test everyday workflows in the GUI, fix verified failures and check that people can recover from mistakes and interruptions.

## Helpful when

- A code review passes, but you still need someone to follow your everyday workflows in the app.
- You want the same task repeated with wrong turns, cancellation, leaving and returning.
- You need evidence of safe exits, retained work, and whether Save and Resume actually work.
- You want to find overlooked workflows before deciding what to test.

## What to share with Pi

Share the app URL or launch instructions, disposable test accounts/data, and a few workflows you use often. Describe where each starts, what a finished result looks like, and where you sometimes stop or make mistakes. Include any save/resume expectations, important roles or devices, and a time limit. Existing project context can supply these details; inferred workflows are labeled as assumptions.

## Try asking

> Use review-extended on our local inventory app with disposable records. Receive stock normally, then try an invalid quantity and an interruption before saving. Reopen each receipt and verify the quantity. Add the tested routes to our shared workflow file so the next reviewer can repeat them.

In Pi, invoke it directly with `/skill:review-extended` followed by your target and scope. Other agents use their native skill invocation, such as `/review-extended` in Claude Code or `$review-extended` in Codex.

For findings only, add “review only, no fixes” to your request.
For an inventory only, ask “Find every GUI workflow you can in this project and update the shared file without running the app.”

To focus on effort, try “Check whether I can resume an interrupted receipt with fewer clicks while keeping the final confirmation.”

To check placement, try “We scan items all day and configure the scanner once. Are the right controls within easy reach?”

## What you'll get

- A link to your project's shared workflow file, normally `docs/gui-workflows.md`, listing workflows found, tested routes with their evaluations, and ideas for future tests.
- Interruption results showing the available exits, return paths, and verified save/resume behavior.
- Reproducible findings with screenshots, expected and actual results, limits, and cleanup or leftovers.
- A separate agent verifies and fixes each failure. The original finder checks the fix, then the main agent starts a fresh GUI review for further problems.
- For each repair, a comparison of clicks, scrolls, drags and other actions, including whether a simpler route fits the existing design.
- Placement recommendations based on who uses each feature or setting and how often.

## Keep in mind

Live reviews need authorized delegation and browser or GUI tools accessible to the separate agent. Missing access is reported as blocked. The review uses background or integrated tools and never opens foreground desktop windows. A local URL alone cannot establish that test data is disposable. Actions that could affect real records, messages or payments need an established safe boundary or authorization covering the actual effects. This includes signup or verification used to prepare test accounts. By default the repair agent can edit your authorized local project. Publishing and deployment stay outside the review.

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

## Related packages

[GUI Testing for Pi (in development)](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-gui-testing/README.md) · [Bug Reporter](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-bug-reporter/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
