# Technical reference: Code workflow skills

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

Reusable Agent Skills for code review, debugging, issue planning, incident triage, plan implementation, and landing-page design concepts in any repository.

## Starting a skill

Every skill is user-started only. Pi, OMP, Claude Code, and Antigravity honor the skill's `disable-model-invocation: true` setting, and Codex reads the skill's policy file that turns off implicit invocation. The agent does not start these workflows on its own because a task resembles one.

| Host | Form |
| --- | --- |
| Pi and OMP | `/skill:<name> [input]` |
| Claude Code | `/<name> [input]` |
| Codex | `$<name> [input]` |
| Antigravity | `/<name> [input]` |

The skill reads its input from the text after the command, or from the request in the message that started it. `implement` treats a leading path as the plan document and keeps a quoted path together; any other text is the request it writes a plan for. The tables and examples below use the Pi form.

## Skill reference

| Skill | Input | Use |
| --- | --- | --- |
| `review [files/context]` | Optional | Review selected code and report prioritized findings. |
| `code-review-prompt [files/context]` | Optional | Deprecated alias of `review` under a name no known host or extension command claims. Use `review` instead. |
| `fix [issue/context]` | Optional | Diagnose and repair an issue, verify it, and review compliance with its requirements. |
| `test-audit [scope] [--fix]` | Optional | Review test quality and runtime; optionally correct confirmed test defects. |
| `edge-case-review [scope]` | Optional | Discover edge cases with Gemini Neon or latest GPT Sol (or a user-chosen model) and verify each candidate. |
| `work-on <outcome>` | Required | Start or update work; assess existing work with DROP or CONTINUE before proceeding. |
| `implement <plan-doc or request>` | Required | Implement a complete plan, written from the request when no plan is named, and open a pull request ready to merge. |
| `incident [issue/context]` | Optional | Triage impact, mitigation, and investigation. |
| `issue-fix <issue>` | Required | Analyze an issue and save a plan in the repository's folder for active plans, or `dev/ISSUES/` without one. Each issue gets its own file. |
| `issue-new <request>` | Required | Draft an issue title and body in the reply, using the repository's issue template if there is one. It does not post the issue. |
| `land-page [context]` | Optional | Build five landing-page concepts. |
| `recommended [exclusions]` | Optional | Implement the latest recommendations except supplied exclusions. (`recomended` is a deprecated alias.) |
| `sum-issue [context]` | Optional | Get a read-only DROP or CONTINUE recommendation, verified status, and next action. Defaults to the active task. |

`recommended` uses the agent's latest relevant response as its source (`recomended` remains as a deprecated alias). Every argument is an exclusion and may be a recommendation number, label, or short description:

```text
/skill:recommended 2 "skip the database migration"
```

Run it without input to implement all actionable recommendations. If the source recommendations or an exclusion are ambiguous, the skill tells the agent to ask before making changes.

## Focused bug fixes

`/skill:fix [issue or context]` first establishes the reported failure and checks the affected behavior after the smallest coherent repair. Difficult failures get a minimized reproduction and distinguishing hypotheses. If the failing environment is unavailable, the result labels inference and unverified behavior. A simple fix stays lightweight, preserves unrelated work, and does not automatically start agents or install dependencies.

## Resuming and assessing work

Use `/skill:sum-issue [context]` for a briefing, or `/skill:work-on <outcome>` to carry out work. When assessing an existing task, both check the current code, relevant plan and conversation, and live issue and PR state where available. They check whether the problem still exists and whether newer work or architecture has superseded it.

The assessment leads with one decision:

- **DROP** requires clear evidence that the goal is completed, superseded, removed, or no longer useful under current requirements. The result explains why and links a replacement when applicable.
- **CONTINUE** means the goal remains useful or there is insufficient evidence to drop it. If the implementation is outdated, the result identifies the needed rework. Another open PR or the age of the task alone is insufficient evidence to drop it.

`sum-issue` reports the problem, verified status, remaining work, one next action, and confidence or uncertainty. It may fetch relevant refs but does not edit files or carry out its recommendation. When evidence is unavailable, the report names the gap.

For existing work, `work-on` stops pursuing a DROP decision and records the evidence in an existing active plan when present. On CONTINUE, it verifies the last milestone and proceeds from the first unfinished step within the authorized scope. A materially different goal or scope needs a decision before that dependent work proceeds. New work follows the normal outcome and verification workflow.

These decisions grant no additional permission to delete resources, stop processes, close issues or PRs, post comments, rebase, push, or settle threads. Those actions follow your existing authorization and host workflow rules.

The former `project` skill is now `work-on`, with the same request format. Replace `/skill:project`, `/project`, or `$project` in your own shortcuts with the corresponding `work-on` command. The old name is not retained as an alias. If you copied skills manually, replace the old skill folder and reload or start a fresh session.

## Test audits and edge cases

`/skill:test-audit tests/storage` inspects the specified tests and the production behavior they exercise. Omit the scope to audit the current repository. The default is read-only. `/skill:test-audit tests/storage --fix` also authorizes focused test and test-setup corrections. It preserves useful regression, security, compatibility, and boundary checks. Production defects are reported for a separate fix. Timing claims require comparable workloads and environments.

`/skill:edge-case-review plans/planned/import.md` reviews a plan, diff, files, or a named workflow. Without a scope, it uses the active task's changes, or the repository's main workflows when there is no active change. It prefers Gemini Neon or latest GPT Sol through the host's delegation tools. If neither is available, it tells you and asks which available model or approach to use rather than substituting silently. The parent verifies each candidate against requirements, source, and observable behavior; candidates that cannot be reproduced remain unverified. This skill makes no project edits.

Both skills follow the host's resource limits and review rules. They return results in chat unless you request a saved report, and neither starts hosted CI, pushes, or publishes changes.

## Performance improvements

Version 0.2.0 moved `performance-boost` into its own package, `@firstpick/pi-skill-performance-boost`, and merged it with the retired Performance Optimizer skill. Install that package to keep using `/skill:performance-boost`; the ambitious Neon workflow is unchanged. Unlike the skills here, it can also load on its own for ordinary performance questions. If you copied `skills/performance-boost` from an unreleased checkout into another host's skills directory, replace it with the folder from the new package.

## Plan implementation

`/skill:implement <plan-doc or request>` reads the plan and the repository's rules, then works on a new branch in a separate worktree. If you describe the work instead of naming a plan, it first writes one in the repository's folder for active plans, or `plans/planned/`. It stops when a plan you named is missing. Ambiguous parts of the plan are asked as questions before implementation starts, through the host's native questionnaire when it has one, and again if new ambiguity appears during the run. The orchestrating agent splits the plan into waves and hands each wave to an implementation worker. Independent waves may run in parallel, with at most four agents at once.

| Role | Preferred model |
| --- | --- |
| Implementation | Claude Opus |
| Implementation review of every wave and verification of GUI findings | GPT Sol |
| Review of design and architecture questions only | GPT Astra |
| Final review of the whole pull request | GPT Sol and Claude Fable |
| Edge-case search on the plan and on each diff | Gemini Neon |
| Trying to break a GUI | GPT Terra and Claude Sonnet |

Availability is checked first. Your host's own guidance decides which model replaces a missing one. If a preferred model and fallback are unavailable, the agent asks which available model or provider to use (or whether to skip an optional slot or run single-agent). The final report lists every substitution and skipped slot.

Each wave gets at most two review rounds. A demonstrated defect in correctness, data, security, or required tests that is still open afterwards blocks the pull request and comes to you as a decision.

Changes that cannot be checked safely on the host, such as installers or partitioning, are verified in a new headless VM of the plan's target system, built for that run and deleted afterwards. GUI workflows are walked through in a preview with screenshots, never in a foreground window. Dialogs that need your own decision are listed as manual checks.

The run ends with a pushed branch and an open pull request that has passed local checks and two review passes. It does not merge, and it does not start or rerun hosted CI without your approval. A repository that forbids pull requests stops at the last step its rules allow.

## Landing-page concepts

`/skill:land-page [product, audience, count, or visual direction]` builds distinct landing-page concepts (default five at `/1` through `/5`) for the user's product or project, with a compact route switcher on every page.

Input is optional. Use it to point the agent toward existing brand files, name a preferred style, or clarify project constraints:

```text
/skill:land-page Follow docs/brand.md. Keep the existing Astro stack and avoid new dependencies.
```

The skill tells the agent to inspect the repository before making changes. It should use the established framework, route layout, components, and dependencies. It also asks the agent to avoid overwriting unrelated numbered routes and to get approval before introducing a framework or major dependency.

The exact file locations depend on the project router. The visible routes remain `/1` through `/5` whether the project uses a pages directory, an app directory, or another routing convention.

The target project must provide a frontend environment where five routes can be implemented. Available formatters, type checks, tests, builds, and browser tools determine how much verification the agent can perform.

If the skill finds existing `/1` through `/5` routes, review the conflict it reports rather than forcing an overwrite. You can also add route constraints in the input.

## Install

Pi:

```bash
pi install npm:@firstpick/pi-prompts-code-workflows
```

OMP, from the repository root of a local checkout:

```bash
omp plugin link ./pi-package-prompts-code-workflows
omp plugin list
```

The OMP link is user-level, so these skills are available in your other OMP projects too. Keep the checkout at the linked path for as long as you use it. After an update, start a fresh session so OMP discovers the current skills. Moving or removing the checkout breaks the link; link its new location before starting another session.

### Install on other hosts

Claude Code, Codex, and Antigravity load skills from a user skills directory. Link or copy each `skills/<name>` folder you want into that directory, for example `~/.claude/skills/fix` for Claude Code or `~/.codex/skills/fix` for Codex. Keep the whole folder, including `agents/openai.yaml`, which keeps Codex from starting the skill on its own. Start a new session afterwards.

A link follows updates to your checkout or installed package. A copy stays at the version you copied until you replace it.

## Review skill names

`review` and `code-review-prompt` contain the same instructions. `code-review-prompt` is deprecated: its description starts with "Deprecated alias of review; use review." so hosts that list skills point you to the canonical name. It still ships so existing habits keep working. In Pi and OMP, both are reached under `/skill:`, so `/skill:review` works even when the Review extension (`@firstpick/pi-extension-review`) registers its own `/review` or OMP's built-in reviewer owns `/review`. On hosts that start skills with a bare `/<name>`, a built-in or extension `/review` command can take that name first; use `code-review-prompt` there.

Version 0.1.8 replaced the earlier OMP-only `/firstpick-review` with `/code-review-prompt`. If you used `/firstpick-review`, use `/skill:code-review-prompt` or `/skill:review` now.

## Upgrading from 0.1.x

Versions before 0.2.0 shipped prompt templates instead of skills.

- In Pi and OMP, `/fix ...` becomes `/skill:fix ...`. The same applies to every other name.
- Claude Code, Codex, and Antigravity users who copied the old prompt files should remove them and install the skill folders as described above.
- Input after the command now reaches the skill on every host. Before, the prompts only worked reliably when typed alone in Claude Code, Codex, and Antigravity, and Pi dropped trailing context after `/sum-issue`.

## Compatibility

Skill delivery was checked on Linux on 2026-12-07 by starting one skill with an argument in each of Pi, OMP, Claude Code, Codex, and Antigravity. That check used the release-notes skill from the sibling release-docs package, which has the same format as these skills. It shows that each host loads a skill and passes its input. It does not show that a model follows the instructions. Other operating systems were not checked.

## Dependencies

No other first-party package is required. Available host tools and project dependencies determine which requested work the agent can perform. The skills are instructions, not permission enforcement. They do not guarantee model compliance or a successful fix, review, or implementation.

## Troubleshooting

- In Pi, if `/skill:<name>` is blocked or missing, open `/skills` from the Setup Skills extension and enable the skill there. Pi blocks skills that this selection excludes.
- If a skill such as `land-page` does not appear, restart the session. In Pi, check that the package appears in `pi list` and is enabled in `pi config`. In OMP, verify the link with `omp plugin list`, avoid starting OMP with `--no-extensions`, and start a fresh session.
- In Claude Code, Codex, or Antigravity, check that the skill folder sits directly in the host's skills directory and contains `SKILL.md`.
- If the agent never starts one of these workflows by itself, that is intended. Start it with the command for your host.

## Safety and privacy

Skills and the context you supply reach your configured model provider. Avoid including secrets. Repair and project skills may ask the agent to edit files; `land-page` changes the frontend project. Protect unrelated work and review proposed external effects before authorizing them.
