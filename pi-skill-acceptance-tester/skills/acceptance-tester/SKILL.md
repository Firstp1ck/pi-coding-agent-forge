---
name: acceptance-tester
description: Decide whether work is ready for release, handoff or completion. Checks the agreed gates against current evidence, separates failures from missing evidence, and gives a scoped go/no-go. Not for a line-by-line comparison with a specification, which spec-vs-impl-checker does.
license: MIT
---

# Acceptance tester

The result is one verdict for a named revision, with the evidence for each gate. It recommends. It does not release, deploy, publish, or fix anything.

## Gates

Take the gates from the project: acceptance criteria, definition of done, release documentation, required CI jobs, open review findings. Look in the CI configuration as well, because a required job is a gate even if nobody mentioned it. Do not add gates from your own preferences, such as a coverage number or zero warnings. If the project defines no completion criteria, propose the missing ones and say which conclusion waits for them.

Then ask which gate this change could break without anyone noticing: upgrade from the last released version, existing data, rollback, a supported platform that CI does not cover, documentation of changed behavior. If the project promises one of these, it is a gate.

## Evidence

Record for each gate the requirement, the evidence with its revision and environment, and one status: **passed**, **failed**, **blocked/not checked**, or **not applicable with reason**.

- Check that the evidence belongs to the thing being released. Compare the revision of the CI run with the target, look for uncommitted changes, and check that the packaged artifact was built from this revision.
- A result from an earlier revision still counts when nothing relevant changed since. Show it with `git diff --stat OLD..TARGET`, and mark the result as reused. Otherwise it only tells you which check to repeat.
- Read the output, not only the exit status. Zero tests collected, skipped suites, `continue-on-error` and retried flaky tests look green.
- A test file is not a test run, and "should work" or a colleague's summary is a claim. Label inspection as inspection.
- For a failure, check whether the base revision fails too. An old failure still fails a required gate, but it needs a different owner.
- For a coverage figure, say what it measures and what it misses.

Run checks when the request allows it, focused ones first. Do not run formatters or fixers that change files.

## Verdict

- **PASS** (Go): every required gate passed with current evidence, and no blocking finding is open.
- **CONDITIONAL PASS** (Go within the conditions): the responsible person or process has already accepted a named exception, and all other gates passed. Quote who accepted what. You cannot grant this yourself. You can propose the exception to the owner.
- **FAIL** (No-Go): a required gate failed or a blocking defect remains. If evidence is missing too, the verdict is still FAIL, and the unchecked gates are listed.
- **INCOMPLETE** (No-Go): nothing failed, but required evidence, access or a decision is missing. Missing evidence never becomes a pass, and it does not prove a defect either.

## Report

First line: the verdict, the target, and the reason in one sentence.

> **INCOMPLETE, No-Go** for `v2.4.0` (`a1b2c3d`). All CI gates passed, but nobody has run the upgrade from 2.3, which the release checklist requires.

Then the gate table, verified defects, and the remaining steps in the order that clears them, each with its owner. Include accepted risks and what the verdict does not cover. Save a file only when asked or when the project's workflow requires it, in the repository's established location.

After a fix, repeat the failed gate and the gates the fix could affect.
