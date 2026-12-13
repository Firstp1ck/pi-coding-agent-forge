---
name: performance-boost
description: Diagnose and fix slow code, high CPU/memory, latency or poor scaling; profile first, weigh trade-offs, and on explicit request pursue multi-x measured speedups.
argument-hint: "[workflow, files, or context] [optional speedup target]"
---

# Performance boost

Make software measurably faster or lighter without losing correctness, reliability, robustness, security, compatibility, or required functionality. Profile first, optimize second: guesses about performance are wrong more often than right, and every optimization comes with a trade-off.

The invocation input is the text the user supplied with this skill: the words after its command (such as `/<skill>` in Claude Code, `/skill:<skill>` in Pi, or `$<skill>` in Codex) or the request in the message that invoked it. When the skill loads because a task matches it, use that request. It may be empty. Expected form: `[workflow, files, or context] [optional speedup target]`.

## Choose the mode

- **Diagnose and advise (default):** slow code, high CPU or memory, latency, large data processing, poor scaling, profiling plans, or benchmark questions. Profile and advise directly in the current session; do not delegate to another model. Edit code only when the request authorizes changes.
- **Ambitious speedup:** only when the user names this skill or explicitly asks for a major, multi-x speedup of a workflow. Follow [Ambitious speedup](#ambitious-speedup), which uses Gemini Neon.

## Diagnose and advise

1. **Reproduce.** Establish the slow operation, the conditions that trigger it, the workload size, and how slowness is measured. Ask only for facts you cannot inspect.
2. **Measure.** Profile to find the actual bottleneck at the real user boundary. Pick tools from [profiling and optimization patterns](references/profiling.md) that fit the project's stack and platform; they are suggestions, not bundled tools. Distinguish cold and warm runs and external-service variability.
3. **Analyze.** Name the root cause with evidence: algorithmic scaling, I/O, repeated work, allocations, serialization, query count, contention, or rendering.
4. **Propose.** Offer two or three options and present each with the trade-off template from the reference: time and space complexity, readability, maintainability, and a proceed/defer/skip recommendation.
5. **Verify.** After an authorized change, re-measure the same workload in the same environment and check that results are unchanged.

Do not optimize without a measured problem. Leave cold paths readable, do not trade correctness for speed, and do not cargo-cult a "faster" construct without measuring it in context. The reference lists these cases in full.

Profilers, benchmarks, and load tests can consume substantial resources or affect live traffic. Run them in a controlled environment and follow the project's execution policy; ask before anything the request did not already authorize. When an optimization needs a behavior-preserving restructuring, an available code-quality skill can help plan it.

## Ambitious speedup

Improve the performance of the requested workflow massively. Start high, be ambitious with improvements, and be bold with the implementation. Aim to make the complete workflow multiple times faster without losing correctness, reliability, robustness, security, compatibility, or required functionality.

1. Read project instructions and trace the complete workflow, its callers, data, and supported behavior. Use the supplied scope or the active task's clearly identified workflow; ask if neither identifies what should become faster. Establish a reproducible baseline and a compact implementation plan with performance and behavior acceptance checks before editing.
2. Use Gemini Neon for investigation and implementation unless the user selects another model. Use the Neon version and effort the host's model guidance sets. If already running as that model, do the work directly. Otherwise follow the host's supported delegation tools, worker contracts, writer isolation, review policy, and resource limits. Read the host's Neon notes when it provides them. Report unavailable model access instead of silently substituting or claiming a Neon run. Keep consequential changes subject to the host's independent review requirements.
3. Measure where time goes before changing code. Separate setup, compilation, execution, remote calls, and artifact transfers as relevant. Measure total elapsed time at the real user boundary and inspect CPU, memory, disk work, repeated calls, and allocations where they explain the bottleneck. Use representative data and realistic large cases. Distinguish cold and warm caches, queue time, and external-service variability.
4. Choose an ambitious speedup target from the measurements, or test the supplied target. Treat it as a hypothesis, not a promised result. Look for structural gains before small local tweaks: unnecessary repeated work, poor algorithmic scaling, whole-dataset processing, excessive process or network round trips, serialization, duplicate conversions, and misplaced ownership. Consider changing the algorithm, data flow, or owning module when evidence supports a larger gain. Do not stop at the first minor improvement while a larger measured bottleneck remains.
5. Implement the highest-impact supported changes and verify them incrementally. Reuse unchanged data with correct invalidation. Keep concurrency bounded by host limits. Preserve outputs, validation, authorization, data integrity, cancellation, recovery, and intentional fallbacks. Never obtain speed by skipping required checks, reducing the workload, returning incomplete data, silently serving stale results, weakening durability, or increasing resource limits. Resolve material changes to behavior or scope before implementing them.
6. Add or reuse a reproducible benchmark and meaningful correctness checks. Compare equivalent workloads on the same environment and resource budget, with repeated samples where timing noise matters. Verify the final workflow, including its relevant failure paths. Apply valid test-result reuse. Report total-workflow speedup separately from faster individual steps; an operation-count reduction is not proof of elapsed-time improvement. If the target is unreachable or remaining gains require a material tradeoff, explain the measured limit rather than endlessly rewriting or overstating results.
7. Request an independent review using the environment's configured default reviewer and supported review tools. Resolve the reviewer from the host's current configuration or instructions rather than hard-coding a model or inheriting the implementation model. Give the reviewer the scope, behavior acceptance checks, final diff, benchmark method, before/after measurements, and correctness results. The reviewer must not edit the implementation; ask it to check behavior preservation, regressions, and whether the evidence supports the claimed speedup. Address material findings and rerun affected checks and measurements after fixes, within the host's review limits. If the default reviewer is unset or unavailable, report the review as blocked rather than silently substituting or claiming completion.

## Report

For diagnose-and-advise work, report the measured bottleneck and how it was measured, the options with their trade-offs, the recommendation, and what remains unmeasured. After an implemented change, add before/after measurements on the same workload and the correctness checks run.

For an ambitious speedup, finish with the original bottleneck, what changed and why, reproducible commands, baseline and final timings, speedup as baseline time divided by final time, relevant resource use, checks and review evidence, and remaining limits. Separate cold and warm results and name unverified claims.

Record reusable bottleneck findings in the project's existing notes only when that project keeps such notes; do not write global memory. Follow the host's branch and commit rules; do not push, publish, merge, or dispatch hosted CI unless separately authorized.
