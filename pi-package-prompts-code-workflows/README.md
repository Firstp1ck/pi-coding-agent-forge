# Code workflow skills

Adds ready-made skills for reviews, bug fixes, full plan implementation, issue work, incident triage, and landing-page design concepts in Pi, Oh My Pi (OMP), Claude Code, Codex, and Antigravity.

## What you can do

- Review code, fix bugs, and audit test quality, runtime, and consequential edge cases.
- Implement the agent's recommendations while excluding specific points.
- Implement a complete plan with delegated workers and reviews, ending in a pull request ready to merge.
- Investigate and plan issues, and triage urgent incidents.
- Reassess existing work with a DROP or CONTINUE decision before resuming it.
- Build five landing-page concepts side by side so you can compare design directions.

## Install

Install it through Pi:

```bash
pi install npm:@firstpick/pi-prompts-code-workflows
```

Restart Pi if the skills do not appear in your current session.

For OMP, link this checkout from the repository root:

```bash
omp plugin link ./pi-package-prompts-code-workflows
```

This creates a user-level link. Keep the checkout at that path and start a fresh OMP session.

For Claude Code, Codex, or Antigravity, link or copy a skill folder such as `skills/fix` into that host's user skills directory, for example `~/.claude/skills/` or `~/.codex/skills/`. See [TECHNICAL.md](TECHNICAL.md#install-on-other-hosts) for details.

## How to use it

These skills run only when you start them. The agent does not start one on its own because a task looks similar. How you start a skill depends on the host:

| Host | Example |
| --- | --- |
| Pi and OMP | `/skill:fix login rejects valid emails` |
| Claude Code and Antigravity | `/fix login rejects valid emails` |
| Codex | `$fix login rejects valid emails` |

Start a fresh session in the repository you want to work on and try `/skill:review src/storage.ts` in Pi. The examples below use the Pi form; swap in your host's form.

- `/skill:fix` — fix a reported issue end-to-end with verification.
- `/skill:test-audit [scope]` — inspect test quality and runtime. Add `--fix` to correct confirmed test defects.
- `/skill:edge-case-review [scope]` — ask Gemini Neon or latest GPT Sol (or a model you choose) to find edge cases, then independently verify its findings.
- `/skill:work-on <outcome>` — start, update, or resume work. For example, `/skill:work-on Resume the storage migration from the active plan.` Existing work gets a DROP or CONTINUE assessment before implementation.
- `/skill:implement <plan-doc or request>` — implement a whole plan, or write one from your request first, with delegated workers, risk-based review, edge-case search, and VM or GUI verification, then open a pull request without merging it.
- `/skill:incident` — triage incidents with impact, severity, mitigation, and investigation plan.
- `/skill:issue-fix` — turn an issue into root-cause analysis and implementation plan.
- `/skill:issue-new` — draft a clean maintainer-friendly issue. It returns the text and does not post it.
- `/skill:land-page` — build distinct landing-page concepts (default five at `/1` through `/5`) for your product or project, with a switcher between them.
- `/skill:recommended` — implement the agent's latest recommendations. Add recommendation numbers, labels, or short descriptions to exclude them. (`recomended` is kept as a deprecated alias.)
- `/skill:review` — review code for correctness, security, performance, and maintainability. `code-review-prompt` is a deprecated alias of the same skill. It still works, but prefer `review`; use the alias only when your host's own `/review` command takes that name first.
- `/skill:sum-issue` — get a read-only DROP or CONTINUE recommendation, verified status, and one next action for the current feature or fix.

For example, `/skill:recommended 2 "documentation changes"` implements the other recommendations but skips recommendation 2 and any documentation changes. Run `/skill:recommended` without input to implement every actionable recommendation.

`/skill:land-page` accepts optional brand, stack, or style context, such as `/skill:land-page Use the existing Next.js app and the warm neutral colors in our brand guide.` The agent inspects the project first and follows the routing conventions it finds.

Upgrading from 0.1.x? The commands were prompt templates such as `/fix`. In Pi and OMP, use `/skill:fix` now. `/skill:review` works even with the Review extension installed, and `/skill:sum-issue` now receives any context you add.

`project` has been renamed to `work-on`. Use the new name with the same request. See [resuming and assessing work](TECHNICAL.md#resuming-and-assessing-work) for DROP and CONTINUE behavior.

## Before you start

`implement` creates a branch and worktree, starts several agents, may build and delete throwaway virtual machines, and pushes a branch and opens a pull request. It never merges. Models you do not have access to are skipped, replaced, or reported as a blocker, and the final report names each change.

`land-page` edits the current frontend project. Commit or stash work you need to protect, and review all five routes before choosing a direction.

`fix` scales investigation to the failure: a focused reproduction for simple repairs, and evidence-driven diagnosis for ambiguous bugs. Before completion, it reviews the change against the issue's requirements and reports any unmet or unverified items.

`test-audit` reports findings without editing files unless you add `--fix`. `edge-case-review` is read-only and prefers Gemini Neon or latest GPT Sol through the host's delegation tools; if neither is available, it asks you which available model or approach to use instead of substituting silently.

`performance-boost` moved to its own package in 0.2.0. Install [`@firstpick/pi-skill-performance-boost`](../pi-skill-performance-boost/README.md) to keep using `/skill:performance-boost`.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, host support, compatibility, security, and troubleshooting information.

## Related packages

[Git and PR skills](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-package-prompts-git-pr/README.md) · [Feature Development Workflow](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-feature-development-workflow/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
