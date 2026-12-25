# Technical reference: Performance Boost

Advanced user setup, compatibility, safety, and troubleshooting information.

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Requirements and compatibility

This instruction-only skill provides a profile-first workflow, per-stack profiler suggestions for Rust, TypeScript/React, and Django/Python, a complexity table, optimization patterns with their trade-offs, and an ambitious speedup workflow. It adds no executable runtime, dependencies, or required configuration.

Profilers mentioned in the instructions must be installed separately for your language and operating system. Loading the skill does not install those tools or establish that the suggested commands fit your project. The 0.1.0 release has not been verified on OMP; the earlier Performance Optimizer and code-workflow `performance-boost` skills were.

## Modes

| Mode | Starts when | What it does |
| --- | --- | --- |
| Diagnose and advise | The agent recognizes a slow-code, CPU, memory, latency, or scaling task, or you ask for profiling advice | Reproduces the problem, measures it, names the root cause with its share of the time, and recommends a fix with its trade-offs. Works in the current session without another model. Edits code only when your request asks for a fix. |
| Ambitious speedup | You start the skill by name, or explicitly ask for a major multi-x speedup. A request for only a diagnosis, review, or plan stays read-only, even when you name the skill | Traces the complete workflow, records a baseline and plan, implements structural changes, and reports reproducible before/after timings and the speedup ratio. |

Start the skill by name with an optional workflow and target:

| Host | Example |
| --- | --- |
| Pi and OMP | `/skill:performance-boost document loading aim for 10x faster` |
| Claude Code and Antigravity | `/performance-boost document loading aim for 10x faster` |
| Codex | `$performance-boost document loading aim for 10x faster` |

Without an explicit scope, the skill uses the active task's identified workflow and asks if the target remains unclear.

## Model access in the ambitious mode

The skill defaults to Gemini Neon or the latest Claude Opus using the host's model guidance. To try the same workflow with another model, select it in the host and tell the agent to use it, for example “use the current model for investigation and implementation.” A session already using the selected model works directly. Switching to a different model requires the host's supported delegation. The skill reports missing access and asks which available model to use. The host's independent review requirements still apply.

After implementation and measurement, the ambitious mode requires an independent review by your environment's configured default reviewer. The reviewer checks that behavior is preserved and the evidence supports the speedup. Material findings are addressed, and affected checks and measurements are rerun after fixes. The host's review limits still apply. If no default reviewer is configured or available, the skill reports the review as blocked and the workflow remains incomplete.

## Results

The final report includes the original bottleneck, what changed and why, reproducible commands, baseline and final timings, the speedup as baseline time divided by final time, relevant resource use, checks, review evidence, and remaining limits. Cold and warm results are reported separately where they differ. Faster individual steps and reduced operation counts are reported separately from the complete workflow's elapsed time.

## Safety and operational limits

- The ambitious mode edits the target project. Commit or protect work you need first.
- The skill never gains speed by skipping required checks, shrinking the workload, returning incomplete or stale data, weakening durability, or raising resource limits.
- Profilers, benchmarks, and load tests can consume substantial resources or affect live traffic. Use a controlled environment and your project's execution policy; the skill does not profile or load-test a live service unless you ask for it.
- It does not push, publish, merge, or start hosted CI unless you authorize that separately.
- It writes no global memory. Do not put credentials or sensitive profile data into prompts or reports.

## Migrating from retired skills

- `performance-optimizer` (`@firstpick/pi-skill-performance-optimizer`): its profiler tables, complexity table, optimization patterns, trade-off template, and "when not to optimize" guidance are in this skill's profiling reference. The old instructions to log findings to `MEMORY.md`, to run profilers without asking, and the fixed cyclomatic-complexity limit were removed. Uninstall the old package after installing this one.
- `performance-boost` from `@firstpick/pi-prompts-code-workflows`: this skill can also load for ordinary performance questions. The current session handles those by default. If you copied the old skill folder into Claude Code, Codex, or Antigravity, replace it with this package's `skills/performance-boost` folder.

## Troubleshooting

- If the skill is missing in Pi, check that the package installation succeeded and start a fresh session.
- `@firstpick/pi-prompts-code-workflows` 0.1.9 and earlier also ship a `/performance-boost` prompt template, so you may see the workflow twice. Update the code-workflows package to 0.2.0 or later, which leaves `performance-boost` to this package. If you copied a `performance-boost` skill folder from an unreleased code-workflows checkout, remove it; two skills with the same name conflict.
- If a profiler command is unavailable, choose a tool your project and platform support. The examples are guidance, not bundled tools.

Contributor packaging and verification checks are in [DEVELOPMENT.md](DEVELOPMENT.md).
