---
name: bug-reporter
description: Write a bug report or issue that a maintainer can reproduce, or retest a reported bug. Use when the user wants a bug written up, filed or tracked. Not for ordinary debugging or test failures while you work.
license: MIT
---

# Bug reporter

A maintainer should know from the first two sentences what breaks and for whom, and be able to reproduce it without asking. Everything else is optional.

## Before you write

1. Use the project's issue template if it has one (`.github/ISSUE_TEMPLATE/`, contributing guide). Its headings and severity names win over anything here.
2. Search existing issues, including closed ones, for the error text. If one matches, say so and offer the new details as a comment instead of a duplicate.
3. Reproduce it if you can, then remove steps until the bug disappears. Note the exact version or commit and how often it happens, such as "4 of 10 runs".
4. If you cannot reproduce it, write that. Keep the reporter's account as their account.

## Write it

- **Title:** the symptom and the condition. "Export drops the last row when the file has no trailing newline", not "Export broken" or a guessed cause.
- **Opening:** what happens, when, and what it costs the user.
- **Steps:** the shortest list that triggers it, starting from a state the reader can create, with real input values.
- **Expected and actual:** say where the expectation comes from (docs, spec, an earlier version). If it is only your assumption, it may be a feature request.
- **Evidence:** the exact error and the few log lines around it, as text.
- **Environment:** version or commit, OS, and settings that matter. Leave out the rest.
- **Cause:** only if you have a reason, marked as suspected, with the file and line or the commit where it started. Do not present a guess as the diagnosis.

Remove tokens, cookies, email addresses, customer data, internal hostnames and home paths from logs and screenshots before you quote them. Replace them visibly (`<token>`), so nobody thinks the value was empty.

Leave out fields you have nothing for. "N/A" and "Unknown" lines only hide the useful ones.

Give severity with the reason, in the project's labels or otherwise as Blocker, Critical, Major or Minor. Data loss, a security bypass or a blocked main task without a workaround is the top level. Rate the effect, not how hard the fix looks.

Example:

> **Export drops the last row when the CSV has no trailing newline**
>
> Importing a CSV and exporting it again loses the last row without a warning. Files saved by Excel on macOS are affected.
>
> 1. `printf 'id,name\n1,Ada\n2,Bo' > in.csv`
> 2. `app import in.csv && app export out.csv`
>
> Expected: 2 rows, as in 2.3.1. Actual: `out.csv` contains only `1,Ada`, exit code 0. Happens every time.
>
> App 2.4.0 (commit 9be1c04), Fedora 43. Workaround: add a newline at the end.
>
> Suspected cause, not confirmed: `reader.py:71` skips the final buffer. That line changed in 9be1c04.

A security bug needs a private channel. Look for `SECURITY.md` and do not draft it as a public issue.

## File it or hand it over

Writing a report does not include posting it. Show the draft, and create or edit an issue only when the user asked for that.

For several bugs in one pass, write one report per bug and an overview table on top: Bug, Severity, Module, Status, Summary. Use the tracker's numbers. Without a tracker, number them `BUG-001`, `BUG-002` and keep each number for good, including after the fix.

## Retest

Test the version that is supposed to contain the fix and name its commit. Do not pull or switch branches in the user's checkout to get it; use a separate one or ask. Run the original steps, then the closest related case. Report **fixed**, **still fails** or **not retested**. A different failure is a new bug with its own number, not a reason to keep the old one open.
