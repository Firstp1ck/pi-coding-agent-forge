# Substantial-feature guidance

Read this when the feature has dependent steps, a changed interface, stored data or more than one contributor. Use the repository's own place and format for plans, and keep one plan as the only record of what is done.

## What the plan must answer

- **Outcome and checks.** What works at the end, and the command or action that shows it.
- **Decisions.** What was chosen, why, and what is still open. An open decision blocks only the steps that depend on it; name them.
- **Slices.** Each one ends in behavior you can check, and names what it waits for. "Backend, then frontend, then tests" is not slicing, because nothing can be checked until the end.
- **What could prove the plan wrong.** Do that part early.

Slice example for project labels:

| Slice | Works at the end | Needs |
| --- | --- | --- |
| 1 | One label can be added to one project through the UI and survives a reload; a viewer gets 403 | - |
| 2 | The project list filters by label, with 10,000 projects within the agreed time | 1 |
| 3 | Bulk labeling, with per-project permission results | 1 |
| 4 | Labels appear in the export; old import files still load | 1, decision on format version |

## Changed interfaces

Write down inputs, results, errors, order and side effects, not only types. Find the consumers you cannot see in this repository: other services, saved files, scripts, older app versions. If you do not know whether they exist, ask before you change the format.

## Stored data

Plan the change in steps that can each run in production:

1. Add the new form. Old code must still work with it.
2. Write both, or fill in old records in batches that can stop and resume.
3. Switch reads and compare the results.
4. Remove the old form only when no supported version needs it.

For every step, say what happens if you go back. Reverting code does not restore data, and records written in the new form may be unreadable to the old version. Name the first step that cannot be undone, and get the user's agreement before it runs.

If intermediate states cannot work, say why, and treat the switch as one step with one check. Do not report parts of it as done.

## Several contributors

One person or agent owns the integration. Fix the shared interface before parallel work starts, and give each worker its own worktree, with one writer per tree. Run the affected checks again on the combined result.

## Review findings

Check each finding in the code. Record it as accepted, rejected with the reason, or postponed with the risk. After a fix, rerun the check that would have caught it.

## Done

Go through the outcome checks one by one, with evidence for each. List what was not run, what was left out and any temporary code or flag, with the condition for removing it.
