---
name: review-extended
description: Exploratory testing of a GUI or website. Finds user workflows, records them in a shared project file, and tests normal use, mistakes, recovery and save/resume. A different agent verifies and fixes each failure, the finder rechecks it, and a fresh reviewer looks for more. Not for ordinary code reviews.
license: MIT
compatibility: Live checks need an authorized browser, GUI or device tool. Repair rounds need a harness that can delegate to separate agents (persistent resumable sessions are preferred for finder rechecks, with a fresh independent verifier fallback when sessions are stateless).
---

# Extended GUI and website review

The result is a list of reproducible failures with evidence, an honest record of what was and was not tested, and an updated workflow catalog. A **workflow** is at least two deliberate user actions towards a goal with an observable outcome.

Choose the scope from the request:

- **Discovery:** follow [workflow collection](references/workflows.md), update the catalog and stop. No live run, no repair.
- **Review only:** test and report. The checkout stays unchanged. Put the proposed catalog text in the report.
- **Review:** test, repair verified failures in the authorized project, and repeat. This does not include installing tools, publishing, deploying, redesigning the app or editing a third-party target.

## Know where writes go before you click

A local frontend can use production services. Find the actual database, storage, mail, payment and webhook destinations without printing secrets. Signup, verification and password reset can send real messages, and a disposable account does not make that harmless.

Inside a verified disposable environment, run reversible tests without asking for each one. If isolation is unclear, continue with read-only checks and mark the write probes BLOCKED with the reason. Read [runtime and safety](references/runtime-and-safety.md) before the first interaction.

## Test like a person

One separate GUI agent runs all workflows of a round, one after another, and stays available for the rechecks. The main agent does not test in parallel. If you cannot delegate or the driver is missing, report the live run as BLOCKED, unless the user accepts that you test yourself. Label that in the report.

Set a time and round budget first. Without other instructions use at most three rounds with fresh reviewers and two repair attempts per failure. Read the existing catalog and pick workflows by importance to the user, not by ease. For each one:

1. Normal pass through visible controls, then check the saved result with a fresh read. A success message proves nothing.
2. At least two more passes, each with a different plausible mistake: wrong record, invalid paste, double submit, Back, refresh, cancel, stale tab. See the [probe catalog](references/probe-catalog.md).
3. After each interruption, follow what the user can do next until a verified completion or a safe exit. Check what happened to unfinished work.

Include keyboard-only use, another viewport or zoom, and a returning user where they apply.

- Never substitute direct API calls, DOM manipulation or test hooks for the GUI journey. They are allowed as labeled diagnostics.
- After an interaction times out, look at the current state before you repeat it. The write may have happened.
- Take the expected result from requirements or domain knowledge, not from the source code. An unknown rule is a question, not a defect.
- A missing feature such as Save or Resume is a defect only if something promises it.
- Stop the affected test when an effect leaves the approved boundary. Save the evidence before cleanup.

## Repair loop

Follow the [repair and review loop](references/workflows.md#repair-and-review-loop):

1. A **different agent** reproduces each FAIL before it edits, counts the user's actions, and makes the smallest fix that fits the existing design.
2. The **original finder** (or a fresh independent verifier distinct from the fixer when the harness cannot resume prior sessions, labeled as such) repeats the same steps on the patched build, tries the recovery path again and compares the effort.
3. A **fresh reviewer** starts a new round, even if every fix passed. Give it goals and expected results, not earlier verdicts.

Stop after a complete fresh round without a FAIL, at a limit, or at a blocker. A clean later round does not close an open FAIL. If repairs were made and no fresh round finished, the outcome is INCOMPLETE.

## Catalog and report

The [shared workflow file](references/workflows.md#shared-workflow-file) is the project's existing catalog, or `docs/gui-workflows.md` under the app root. It has exactly three sections in this order: **Workflows found**, **Workflows tested**, **Potential workflows**. Ratings there are only `PASS`, `FAIL` or `FIXED`. History and evidence belong in the report.

Write the report with the [report template](references/report-template.md). Start with the outcome and the failures that hurt users most. For each finding give the steps from a known state, the expected result with its source, the observed result and how often it happened. Keep a suspected cause separate. Every planned pass is PASS, FAIL, BLOCKED or NOT RUN with evidence or a reason.

Look at each screenshot before you call a visual check PASS, and show the important ones. Say what was simulated, emulated or only read in the source. Remove your own test data, confirm it with a fresh read, and report leftovers.
