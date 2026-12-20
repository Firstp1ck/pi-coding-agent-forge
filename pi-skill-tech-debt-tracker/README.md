# Technical Debt Tracker

Turn recurring maintenance problems into a clear, prioritized cleanup list.

## Helpful when

- TODOs and workarounds are scattered across a project.
- The same problems keep slowing down changes.
- You need to choose what cleanup work is worth doing next.

## What to share with your agent

- Known problems, TODOs, or project files
- How each problem affects users or the team
- Time, staffing, and release constraints

## Try asking

> Turn these maintenance problems into a prioritized cleanup backlog. Explain impact, effort, dependencies, and a sensible order.

## What you’ll get

- A grouped debt inventory
- Priority based on impact and effort
- Suggested sequencing and ownership

Accepted trade-offs stay visible with reasons and revisit triggers, rather than becoming automatic cleanup work.

## Keep in mind

Priorities depend on real business and team constraints. Existing accepted trade-offs and project ownership matter more than a generic cleanup score.

A debt review returns proposals in the conversation. Updating a tracker, changing code, or creating external issues needs your authorization.

## Install

```bash
pi install npm:@firstpick/pi-skill-tech-debt-tracker
```

Restart Pi if the skill does not appear in your current session.

For OMP 19.2.1, keep a local checkout of this package and link it:

```bash
omp plugin link /path/to/pi-skill-tech-debt-tracker
```

The link is user-level and works across projects. Keep the linked checkout available and start a fresh OMP session.

## First use

Open your project in Pi or OMP. Ask it to use `tech-debt-tracker`, provide the existing debt tracker or relevant findings, and name the scope. For example:

> Use tech-debt-tracker to review these three recurring test failures and our existing debt backlog. Return evidence-backed candidates with cost of delay and effort uncertainty. Keep this review report-only; do not edit the tracker or code.

Check the evidence and proposed order before authorizing follow-up work.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Code Quality](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-code-quality/README.md) · [Repository Explorer](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-repo-explorer/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
