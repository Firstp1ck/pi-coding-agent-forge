# Technical reference: Code workflow prompts for Pi and OMP

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

Reusable prompt templates for code review, debugging, issue planning, incident triage, and landing-page design concepts in any repository.

## Install

```bash
pi install npm:@firstpick/pi-prompts-code-workflows
```

## Configuration

No required configuration. After installation, type `/` to autocomplete the prompt templates. Linux delivery was verified with Pi 1.6.0 and OMP 19.2.1. Other versions and platforms have not been verified.

## Command reference

Commands accept trailing context through their argument placeholders. `/sum-issue` has fixed instructions without placeholders: OMP appends supplied context after them, while Pi keeps only the fixed instructions.

| Pi command | OMP command | Use |
| --- | --- | --- |
| `/code-review-prompt [files/context]` | Same | Review selected code and report prioritized findings. |
| `/review [files/context]` | Not available; OMP's built-in reviewer owns it | The same review template under its original Pi name. |
| `/fix [issue/context]` | Same | Diagnose and repair an issue, then verify it. |
| `/test-audit [scope] [--fix]` | Same | Review test quality and runtime; optionally correct confirmed test defects. |
| `/edge-case-review [scope]` | Same | Discover edge cases with Gemini Neon and verify each candidate. |
| `/performance-boost [workflow/context] [target]` | Same | Use Neon to implement major performance gains and verify equivalent before/after results. |
| `/project <outcome>` | Same | Start, update, or resume work. |
| `/implement <plan-doc>` | Same | Implement a complete plan and open a pull request ready to merge. |
| `/incident [issue/context]` | Same | Triage impact, mitigation, and investigation. |
| `/issue-fix <issue>` | Same | Analyze an issue and save an implementation plan. |
| `/issue-new <request>` | Same | Draft an issue title and body. |
| `/land-page [context]` | Same | Build five landing-page concepts. |
| `/recomended [exclusions]` | Same | Implement the latest recommendations except supplied exclusions. |
| `/sum-issue` | Same | Summarize the current feature or fix and its next step. |

`/recomended` uses the agent's latest relevant response as its source. Every argument is an exclusion and may be a recommendation number, label, or short description:

```text
/recomended 2 "skip the database migration"
```

Run it without arguments to implement all actionable recommendations. If the source recommendations or an exclusion are ambiguous, the prompt tells the agent to ask before making changes.

## Focused bug fixes

`/fix [issue or context]` first establishes the reported failure and checks the affected behavior after the smallest coherent repair. Difficult failures get a minimized reproduction and distinguishing hypotheses. If the failing environment is unavailable, the result labels inference and unverified behavior. A simple fix stays lightweight, preserves unrelated work, and does not automatically start agents or install dependencies.

## Test audits and edge cases

`/test-audit tests/storage` inspects the specified tests and the production behavior they exercise. Omit the scope to audit the current repository. The default is read-only. `/test-audit tests/storage --fix` also authorizes focused test and test-setup corrections. It preserves useful regression, security, compatibility, and boundary checks. Production defects are reported for a separate fix. Timing claims require comparable workloads and environments.

`/edge-case-review plans/planned/import.md` reviews a plan, diff, files, or a named workflow. Without a scope, it uses the active task's changes, or the repository's main workflows when there is no active change. The host needs supported delegation and Gemini Neon access. Firstpick's environment selects Gemini 4 Neon at high effort by default. Missing access is reported without a silent substitution. The parent verifies Neon's candidates against requirements, source, and observable behavior; candidates that cannot be reproduced remain unverified. This command makes no project edits.

Both commands follow the host's resource limits and review rules. They return results in chat unless you request a saved report, and neither starts hosted CI, pushes, or publishes changes.

## Performance improvements

`/performance-boost document loading aim for 10x faster` selects a workflow and an optional target in plain language. Without an explicit scope, it uses the active task's identified workflow and asks if the target remains unclear. The command edits the project after measuring a baseline and recording a compact plan. It seeks structural improvements that can make the complete workflow multiple times faster. It reports an unsupported target or a limiting tradeoff instead of promising a multiplier.

Gemini Neon investigates and implements the changes. Firstpick's environment selects Gemini 4 Neon at high effort by default, unless you name another model. A session already using the selected model works directly; another model needs supported delegation. Missing access is reported without a silent substitution. Consequential changes retain the host's independent review requirements.

The final result includes reproducible benchmarks, equivalent workloads and resource budgets, separate cold and warm results where relevant, and correctness evidence. Faster individual steps and reduced operation counts are reported separately from the complete workflow's elapsed time. Required checks, durability, functionality, and recovery behavior remain part of the contract. The command does not authorize pushing, publishing, merging, or starting hosted CI.

## Plan implementation

`/implement <plan-doc>` reads the plan and the repository's rules, then works on a new branch in a separate worktree. Ambiguous parts of the plan are asked as questions before implementation starts, through the host's native questionnaire when it has one, and again if new ambiguity appears during the run. The orchestrating agent splits the plan into waves and hands each wave to an implementation worker. Independent waves may run in parallel, with at most four agents at once.

| Role | Preferred model |
| --- | --- |
| Implementation | Claude Opus |
| Review of complex changes (data, security, concurrency, install or boot paths, several modules) | GPT Astra or Claude Fable |
| Review of simple changes and verification of GUI findings | GPT Sol |
| Edge-case search on the plan and on each diff | Gemini Neon |
| Trying to break a GUI | GPT Terra and Claude Sonnet |

Availability is checked first. A missing reviewer or worker is replaced by the matching model from the other provider; a missing Neon, Terra, or Sonnet slot is skipped. The final report lists every substitution and skipped slot.

Changes that cannot be checked safely on the host, such as installers or partitioning, are verified in a new headless minimal Arch Linux VM built for that run and deleted afterwards. GUI workflows are walked through in a preview with screenshots, never in a foreground window.

The run ends with a pushed branch and an open pull request that has passed local checks and two review passes. It does not merge, and it does not start or rerun hosted CI without your approval. A repository that forbids pull requests stops at the last step its rules allow.

## Landing-page concepts

`/land-page [brand, stack, or visual direction]` builds five landing-page concepts for a second-brain note-taking app. It creates routes at `/1`, `/2`, `/3`, `/4`, and `/5`, with a compact route switcher on every page.

Arguments are optional. Use them to point Pi toward existing brand files, name a preferred style, or clarify project constraints:

```text
/land-page Follow docs/brand.md. Keep the existing Astro stack and avoid new dependencies.
```

The prompt tells Pi to inspect the repository before making changes. It should use the established framework, route layout, components, and dependencies. It also asks Pi to avoid overwriting unrelated numbered routes and to get approval before introducing a framework or major dependency.

The exact file locations depend on the project router. The visible routes remain `/1` through `/5` whether the project uses a pages directory, an app directory, or another routing convention.

The target project must provide a frontend environment where five routes can be implemented. Available formatters, type checks, tests, builds, and browser tools determine how much verification Pi can perform.

If the command finds existing `/1` through `/5` routes, review the conflict it reports rather than forcing an overwrite. You can also add route constraints in the command arguments.

## Dependencies

No other first-party package is required. The bundle contributes prompt templates. Available host tools and project dependencies determine which requested work the agent can perform. The prompts are instructions, not permission enforcement. They do not guarantee model compliance or a successful fix, review, or implementation.

## Troubleshooting

If a prompt such as `/land-page` does not appear, restart Pi and type `/` to refresh prompt autocomplete. Check that the package appears in `pi list` and is enabled in `pi config`.

## Oh My Pi compatibility

From the repository root, run:

```bash
omp plugin link ./pi-package-prompts-code-workflows
omp plugin list
```

The link is user-level, so these prompts are available in your other OMP projects too. Keep the checkout at the linked path for as long as you use it. After an update, start a fresh session so OMP discovers the current resources. Moving or removing the checkout breaks the link; link its new location before starting another session.

Use `/code-review-prompt` to reach this package's review instructions. OMP 19.2.1 handles `/review` as its native reviewer, including in print mode. The other command names match Pi. If the alias is missing, verify the link, avoid starting OMP with `--no-extensions`, and start a fresh session.

## Same-named extension commands

Pi runs an extension command before a prompt template with the same name. When the Review extension (`@firstpick/pi-extension-review`) is installed, `/review` opens that extension and this package's template never reaches the model. `/code-review-prompt` always sends the template, with the same text and the same `[files/context]` argument. Both commands stay available, so you can keep the extension and still use the prompt.

Version 0.1.10 replaces the earlier OMP-only `/firstpick-review` with `/code-review-prompt`. If you typed `/firstpick-review` before, use `/code-review-prompt` now. The prompt text is unchanged.

## Safety and privacy

Prompts and the context you supply reach your configured model provider. Avoid including secrets. Repair and project commands may ask the agent to edit files; `/land-page` changes the frontend project. Protect unrelated work and review proposed external effects before authorizing them.
