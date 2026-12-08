# Code workflow skills

Adds ready-made skills for reviews, bug fixes, full plan implementation, issue work, incident triage, and landing-page design concepts in Pi, Oh My Pi (OMP), Claude Code, Codex, and Antigravity.

## What you can do

- Review code and fix bugs.
- Audit test quality and runtime, and check consequential edge cases with Gemini Neon.
- Pursue major performance improvements with Gemini Neon and measure the complete workflow before and after.
- Implement the agent's recommendations while excluding specific points.
- Implement a complete plan document with delegated workers, reviews, and VM or GUI verification, ending in a pull request ready to merge.
- Investigate and plan issues, and triage urgent incidents.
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
- `/skill:edge-case-review [scope]` — ask Gemini Neon to find edge cases, then independently verify its findings.
- `/skill:performance-boost [workflow] [target]` — use Gemini Neon to investigate and implement major speed improvements. For example, `/skill:performance-boost document loading aim for 10x faster`.
- `/skill:project <outcome>` — start, update, or resume a project. For example, `/skill:project Resume the storage migration from the active plan.`
- `/skill:implement <plan-doc>` — implement a whole plan with delegated workers, risk-based review, edge-case search, and VM or GUI verification, then open a pull request without merging it.
- `/skill:incident` — triage incidents with impact, severity, mitigation, and investigation plan.
- `/skill:issue-fix` — turn an issue into root-cause analysis and implementation plan.
- `/skill:issue-new` — draft a clean maintainer-friendly issue.
- `/skill:land-page` — build five landing-page concepts for a second-brain note-taking app at `/1` through `/5`, with a switcher between them.
- `/skill:recomended` — implement the agent's latest recommendations. Add recommendation numbers, labels, or short descriptions to exclude them.
- `/skill:review` — review code for correctness, security, performance, and maintainability. `code-review-prompt` is the same skill under another name; use it when your host has its own `/review` command.
- `/skill:sum-issue` — summarize current feature/fix state and next step.

For example, `/skill:recomended 2 "documentation changes"` implements the other recommendations but skips recommendation 2 and any documentation changes. Run `/skill:recomended` without input to implement every actionable recommendation.

`/skill:land-page` accepts optional brand, stack, or style context, such as `/skill:land-page Use the existing Next.js app and the warm neutral colors in our brand guide.` The agent inspects the project first and follows the routing conventions it finds.

Upgrading from 0.1.x? The commands were prompt templates such as `/fix`. In Pi and OMP, use `/skill:fix` now. `/skill:review` works even with the Review extension installed, and `/skill:sum-issue` now receives any context you add.

## Before you start

`implement` creates a branch and worktree, starts several agents, may build and delete throwaway virtual machines, and pushes a branch and opens a pull request. It never merges. Models you do not have access to are skipped or replaced, and the final report names each change.

`land-page` edits the current frontend project. Commit or stash work you need to protect, and review all five routes before choosing a direction.

`fix` scales investigation to the failure: a focused reproduction for simple repairs, and evidence-driven diagnosis for ambiguous bugs. Before completion, it reviews the change against the issue's requirements and reports any unmet or unverified items.

`test-audit` reports findings without editing files unless you add `--fix`. `edge-case-review` is read-only and needs access to Gemini Neon through the host's delegation tools. It reports missing access instead of silently choosing another model.

`performance-boost` edits the target project. A supplied speedup is a target to investigate, not a guarantee. It requires measured results and preserves the workflow's behavior, reliability, and robustness.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, host support, compatibility, security, and troubleshooting information.
