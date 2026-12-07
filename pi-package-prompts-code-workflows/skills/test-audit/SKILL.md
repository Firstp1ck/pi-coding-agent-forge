---
name: test-audit
description: "Audit test quality and runtime; use --fix to correct confirmed test defects without weakening useful coverage."
argument-hint: "[scope/context] [--fix]"
disable-model-invocation: true
---

The invocation input is the text the user supplied with this skill: the words after its command (such as `/<skill>` in Claude Code, `/skill:<skill>` in Pi, or `$<skill>` in Codex) or the request in the message that invoked it. It may be empty. Expected form: `[scope/context] [--fix]`.

Audit the tests in the requested scope for false confidence, unnecessary constraints on refactoring, and avoidable runtime.

Scope and options: the invocation input

Default to a read-only audit of the current repository. An explicit `--fix` authorizes focused corrections to confirmed test defects and test setup. Follow project instructions, the host's test-review criteria, resource limits, and test-result reuse rules.

1. Read the project instructions, test configuration, documented behavior, and the production code exercised by the tests. Establish the supported contracts and a baseline with relevant test results and elapsed times. Record existing failures separately. Reuse valid results while their inputs are unchanged.
2. Check whether the tests detect the behavior they name. Look for assertions that still pass when that behavior is broken, tests that mainly confirm their own mocks, accidental dependence on implementation structure, redundant setup, and leaked processes or artifacts. Derive expected results from requirements or independent examples. Keep interaction assertions, mocks, snapshots, and structural checks when they protect a real contract.
3. Verify each suspected defect with a focused reproduction or a temporary controlled change in an isolated copy. Never alter live user state or overwrite unrelated work. Distinguish a demonstrated misleading test from an unproven coverage gap. Do not delete a test merely because it is slow, old, or similar to another one.
4. For slow checks, measure setup, compilation, test execution, and cleanup separately as relevant. Diagnose the bottleneck before repeating an expensive run. Recommend the smallest supported fix; preserve host resource limits and required checks.
5. With `--fix`, correct verified test defects, replace misleading checks with meaningful behavior checks, and remove only confirmed redundant tests whose useful contract remains covered. Do not change production behavior, weaken assertions, skip useful checks, change expected values to match a bug, or lower required gates to get green results. Report production defects for a separate fix. Re-run affected checks and compare equivalent timings when claiming a speed improvement.

Report verified findings in the host policy's review-priority order, with file and line, the contract being tested, evidence of the defect, its consequence, and the proposed correction. Keep suspected gaps and pre-existing product defects separate. Include changes made, commands and results, comparable timings, and checks that could not run. Save a separate report only when requested. Do not push, publish, or dispatch hosted CI.
