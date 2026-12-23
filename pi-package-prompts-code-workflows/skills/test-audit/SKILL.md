---
name: test-audit
description: "Audit test quality and runtime; use --fix to correct confirmed test defects without weakening useful coverage."
argument-hint: "[scope/context] [--fix]"
disable-model-invocation: true
license: MIT
---

Find tests that would pass while the behavior they name is broken, tests that block harmless refactoring, and runtime that can be avoided.

Input is the text after the command, or the request in the invoking message. Without a scope, audit the current repository. The audit is read-only. Only an explicit `--fix` allows edits, and only to tests and test setup.

1. **Baseline.** Read the project instructions, the test configuration and the production code behind the tests. Record results and times for the scope, and list tests that already fail or flake. Reuse valid results while their inputs are unchanged.
2. **Suspects.** Look for assertions that cannot fail or run too early, unawaited promises, tests that only check their own mock, expected values copied from the output, a caught error that hides the failure, setup that skips the changed path, dependence on order, time or network, and leaked processes or files. A mock, a snapshot or an interaction check is fine when it protects a real contract.
3. **Proof.** For each suspect, break the named behavior on purpose and run the test. If it still passes, the defect is demonstrated. Do this in a copy or a separate worktree, never in the user's tree, and record the change and the result. Without such a run it is a suspicion. A missing test is a coverage gap, not a misleading test.
4. **Runtime.** Measure setup, compilation, execution and cleanup separately before you recommend something. A suite is often slow because of one fixture or a fixed sleep, not because it has too many tests. Recommend the smallest fix that keeps the required checks and the host's resource limits.
5. **With `--fix`,** replace a misleading check with one that fails on the broken behavior, and show both runs. Remove a test only when another one demonstrably covers the same contract. Slow, old or similar is no reason. Do not change production code, loosen an assertion, skip a test, adapt an expected value to a bug or lower a gate. If a corrected test exposes a product bug, leave it failing or unapplied and report the bug.

Report findings worst first, following the project's review criteria if it has some:

> `src/cart.test.ts:52` claims that an expired coupon is rejected. With the expiry check removed it still passes, because the promise is not awaited. An expired coupon can ship unnoticed. Await the call.

Then list unproven suspicions, coverage gaps and product defects separately, plus changes made, commands with results, comparable times before and after, and checks that could not run. Save a report file only when asked. Do not push or start hosted CI.
