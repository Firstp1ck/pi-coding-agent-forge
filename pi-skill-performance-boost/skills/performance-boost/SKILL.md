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

Profilers per stack, optimization patterns and a trade-off table are in [profiling and optimization patterns](references/profiling.md). Open it when you need a tool for Rust, TypeScript/React or Django/Python.

Never profile or load-test a live service, and never start a run that can exhaust the machine, unless the user asked for that.

Example of a finding:

> The export takes 41 s for 20,000 rows, and 38 s of that are 20,001 SQL queries: `row.customer.name` at `export.py:88` loads each customer separately. Time grows linearly with rows (5,000 rows: 10 s). `select_related("customer")` makes it one query. Cost: a wider result set. Not measured yet: the time after the fix.

## Ambitious speedup

1. **Baseline.** Trace the complete workflow, its callers and supported behavior. Ask if neither the request nor the active task says what should become faster. Establish a reproducible baseline, with cold and warm runs separate, and write down which outputs must stay identical. Then write a short plan with the performance and behavior checks before editing.
2. **Model.** Use Gemini Neon or the latest Claude Opus for investigation and implementation unless the user selects another model, with the version and effort the host's model guidance sets. If you are one of those models, do the work directly. Otherwise use the host's delegation tools and rules. Report unavailable model access and ask the user which available model to use if neither is available (or the host cannot delegate); do not substitute another model silently.
3. **Target.** Take the supplied target or derive one from the measurements. Treat it as a hypothesis, not a promised result. The part you do not touch sets the limit: if 30% of the time is a remote call, removing everything else gives at most 3.3x.
4. **Change structure first:** work that is repeated, unneeded, done per item instead of in a batch, or done in sequence without a dependency. Small local tweaks come last. Measure after each change and drop the ones that do not pay.
5. **Keep the behavior.** Never obtain speed by skipping required checks, shrinking the workload, returning incomplete or stale data, weakening durability, authorization, cancellation or recovery, or raising resource limits. A cache needs an invalidation rule you can state. Ask before a material change of behavior.
6. **Prove it.** Repeat runs on the same workload, environment and resource budget, and give the spread. Report the complete workflow separately from single steps; an operation-count reduction is not proof of elapsed-time improvement. If the target is out of reach, name the measured limit and stop.
7. **Review.** Request one independent review from the environment's default reviewer, read-only, with the diff, the outputs that must not change, the benchmark method and the numbers. Fix material findings and measure again. If no separate reviewer is available, ask the user whether to run a structured self-review pass instead (or report the independent review as unrun rather than claiming it passed).

## Report

Lead with the result: what was slow, why, and the time before and after. State the speedup as baseline time divided by final time, for example "41.2 s → 3.1 s, 13.3x, median of 5, warm". Then give the commands to reproduce it, resource use, the correctness checks you ran, the review result, and what is not measured or only assumed.

Record reusable findings only in notes the project already keeps, never in global memory. Follow the host's branch and commit rules; do not push, publish, merge, or dispatch hosted CI unless separately authorized.
