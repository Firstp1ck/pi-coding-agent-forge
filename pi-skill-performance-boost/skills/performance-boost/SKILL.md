---
name: performance-boost
description: Diagnose and fix slow code, high CPU/memory, latency or poor scaling; profile first, weigh trade-offs, and on explicit request pursue multi-x measured speedups.
argument-hint: "[workflow, files, or context] [optional speedup target]"
license: MIT
---

# Performance boost

Make software measurably faster or lighter with unchanged results. Input is the text after the command, or the request in the invoking message.

## Choose the mode

- **Diagnose and advise (default):** find and prove the cause in the current session; do not delegate to another model. Change code only if the request asks for a fix. "Why is this slow?" is not such a request.
- **Ambitious speedup:** only when the user names this skill or explicitly asks for a major, multi-x speedup. A request for a diagnosis, a review or a plan stays read-only in the default mode, even if it names the skill.

## Diagnose and advise

1. **Reproduce** the slow operation as the user meets it, with a workload of realistic size. Ask only for facts you cannot inspect.
2. **Measure** before you name a cause. Time the whole operation, then split it until the parts explain the total. Report how much of the time your cause accounts for. Keep cold and warm runs apart, and name variation that comes from external services. If you cannot run it, call the cause a hypothesis and give the one measurement that would confirm it.
3. **Check scaling** with two or three input sizes. A nested loop over 50 items is not the problem because it looks like one.
4. **Recommend.** Offer two or three options in the trade-off table from the reference, and recommend the smallest change that removes the measured cost. If the gain is too small to notice, say "leave it".
5. **After a change,** measure the same workload in the same environment again and compare the outputs, including empty input, duplicates, order and errors.

See [profiling and optimization patterns](references/profiling.md) for tool choices, examples of useful probes, and the trade-off table.

Never profile or load-test a live service, and never start a run that can exhaust the machine, unless the user asked for that.

Example of a finding:

> The export takes 41 s for 20,000 rows, and 38 s of that are 20,001 SQL queries: `row.customer.name` at `export.py:88` loads each customer separately. Time grows linearly with rows (5,000 rows: 10 s). `select_related("customer")` makes it one query. Cost: a wider result set. Not measured yet: the time after the fix.

## Ambitious speedup

Choose the tools, probes and experiment order that fit the workflow. Reuse good measurements and tests when they cover the same workload and contract. A short phase timer can be enough. Use a profiler or a scratch harness when the cause is still unclear. The checks below define what to establish before editing and what evidence to bring back.

1. **Model.** Honor the model the user selects for investigation and implementation. An instruction to use or test the current model counts as a selection. With no selection, use Gemini Neon or the latest Claude Opus with the version and effort the host's model guidance sets. Work directly when the current model qualifies. Use the host's tools and rules for any delegation. Report unavailable model access, including when delegation is required but unavailable, and ask which available model to use instead of substituting silently. Keep the independent review separate from the implementation.
2. **Baseline.** Trace the complete workflow and name the point the user is waiting for, such as the first usable screen or the completed export. Ask if the workflow remains unclear. Establish a reproducible baseline on a realistic workload. Include larger inputs or accumulated data when size drives the cost. Record the command, revision, workload or fixture, and relevant environment and resource budget. Time the workflow as a whole, then measure enough of the expensive phases to explain the cost. When work moves earlier, later or into the background, time the affected endpoints too. Before editing, briefly note the main metric, supported behavior that must match, and the checks most likely to catch a regression from the proposed change.
3. **Target.** Take the supplied target or derive one from the measurements. Treat it as a hypothesis, not a promised result. The part you do not touch sets the limit: if 30% of the time is a remote call, removing everything else gives at most 3.3x.
4. **Change structure first.** Look for avoidable latency, CPU, memory or I/O cost. Check repeated work, per-item calls that can be batched, unnecessary allocations or copies, and independent operations that can overlap. Measure changes separately when it helps attribute a gain or catch a regression. Drop changes that do not pay. If the gain is within run-to-run variation, collect enough evidence to distinguish it or report it as inconclusive.
5. **Keep the behavior.** Never obtain speed by skipping required checks, shrinking the workload, returning incomplete or stale data, weakening durability, authorization, cancellation or recovery, or raising resource limits. Compare the baseline and candidate on cases that exercise the changed assumption at its real boundary. For a cache, state when it becomes stale and test that transition. For a batch, check ordering or partial failure when callers depend on it. Ask before a material change of behavior.
6. **Prove it.** Repeat the same workload at baseline and on the final candidate under comparable conditions and resource budgets. Report the sample count and spread for each. Say what was cold or warm, such as the process, application cache or filesystem cache. Report the complete workflow separately from single steps, simulated workloads and estimates. Use elapsed time for speedup claims because an operation-count reduction is not proof of elapsed-time improvement. Measure material trade-offs, such as peak memory when adding concurrency. If an end-to-end measurement is unavailable or the target is out of reach, state what you measured and what limits the claim.
7. **Review.** Request one independent, read-only review from the environment's default reviewer. Give them the diff, the behavior that must match, the benchmark method and results, and the assumptions worth testing against the baseline. Fix material findings, rerun affected behavior checks, and match the headline measurement to the corrected revision. If no separate reviewer is available, ask whether to run a structured self-review or report the independent review as unrun.

## Report

Lead with the result: what was slow, why, and the time before and after. State the speedup as baseline time divided by final time, for example "41.2 s → 3.1 s, 13.3x, median of 5, warm". Then give the commands to reproduce it, resource use, the correctness checks you ran, the review result, and what is not measured or only assumed.

Record reusable findings only in notes the project already keeps, never in global memory. Follow the host's branch and commit rules; do not push, publish, merge, or dispatch hosted CI unless separately authorized.
