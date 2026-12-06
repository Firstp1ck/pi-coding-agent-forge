# Code workflow prompts for Pi and OMP

Adds ready-made prompts for reviews, bug fixes, full plan implementation, issue work, incident triage, and landing-page design concepts.

## What you can do

- Reviews code and fixes bugs in Pi and Oh My Pi, also called OMP.
- Audits test quality and runtime, and checks consequential edge cases with Gemini Neon.
- Pursues major performance improvements with Gemini Neon and measures the complete workflow before and after.
- Implements the agent's recommendations while letting you exclude specific points.
- Implements a complete plan document with delegated workers, reviews, and VM or GUI verification, ending in a pull request ready to merge.
- Includes issue investigation and implementation flows.
- Provides an incident-triage prompt for urgent problems.
- Builds five landing-page concepts side by side so you can compare design directions.

## Install

Install it through Pi:

```bash
pi install npm:@firstpick/pi-prompts-code-workflows
```

Restart Pi if the package does not appear in your current session.

For OMP, link this checkout from the repository root:

```bash
omp plugin link ./pi-package-prompts-code-workflows
```

This creates a user-level link. Keep the checkout at that path and start a fresh OMP session. Use `/code-review-prompt` for this package's review prompt. OMP reserves `/review` for its built-in reviewer.

## How to use it

Start a fresh session in the repository you want to work on and try `/code-review-prompt src/storage.ts`. It works the same way in Pi and OMP. In Pi, `/review src/storage.ts` sends the same instructions unless the Review extension is installed. That extension also registers `/review`, and Pi runs extension commands before prompt templates. Use `/fix` or `/incident` for repair and triage work, with the relevant issue or error as context.

- `/fix` — fix a reported issue end-to-end with verification.
- `/test-audit [scope]` — inspect test quality and runtime. Add `--fix` to correct confirmed test defects.
- `/edge-case-review [scope]` — ask Gemini Neon to find edge cases, then independently verify its findings.
- `/performance-boost [workflow] [target]` — use Gemini Neon to investigate and implement major speed improvements. For example, `/performance-boost document loading aim for 10x faster`.
- `/project <outcome>` — start, update, or resume a project. For example, `/project Resume the storage migration from the active plan.`
- `/implement <plan-doc>` — implement a whole plan with delegated workers, risk-based review, edge-case search, and VM or GUI verification, then open a pull request without merging it.
- `/incident` — triage incidents with impact, severity, mitigation, and investigation plan.
- `/issue-fix` — turn an issue into root-cause analysis and implementation plan.
- `/issue-new` — draft a clean maintainer-friendly issue.
- `/land-page` — build five landing-page concepts for a second-brain note-taking app at `/1` through `/5`, with a switcher between them.
- `/recomended` — implement the agent's latest recommendations. Add recommendation numbers, labels, or short descriptions to exclude them.
- `/code-review-prompt` — review code for correctness, security, performance, and maintainability. Pi also accepts `/review` when no extension claims that name.
- `/sum-issue` — summarize current feature/fix state and next step.

For example, `/recomended 2 "documentation changes"` implements the other recommendations but skips recommendation 2 and any documentation changes. Run `/recomended` without arguments to implement every actionable recommendation.

`/land-page` accepts optional brand, stack, or style context, such as `/land-page Use the existing Next.js app and the warm neutral colors in our brand guide.` Pi inspects the project first and follows the routing conventions it finds.

## Before you start

`/implement` creates a branch and worktree, starts several agents, may build and delete throwaway virtual machines, and pushes a branch and opens a pull request. It never merges. Models you do not have access to are skipped or replaced, and the final report names each change.

`/land-page` edits the current frontend project. Commit or stash work you need to protect, and review all five routes before choosing a direction.

The `/fix` prompt scales investigation to the failure: a focused reproduction for simple repairs, and evidence-driven diagnosis for ambiguous bugs.

`/test-audit` reports findings without editing files unless you add `--fix`. `/edge-case-review` is read-only and needs access to Gemini Neon through the host's delegation tools. It reports missing access instead of silently choosing another model.

`/performance-boost` edits the target project. A supplied speedup is a target to investigate, not a guarantee. It requires measured results and preserves the workflow's behavior, reliability, and robustness.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, configuration, compatibility, security, and troubleshooting information.
