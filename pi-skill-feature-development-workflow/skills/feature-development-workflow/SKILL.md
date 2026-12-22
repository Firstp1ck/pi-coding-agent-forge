---
name: feature-development-workflow
description: Plan and build a substantial new feature that crosses several parts of a project, changes stored data or a public interface, or adds a second path to an existing rule. Not for bug fixes, refactors or routine features.
license: MIT
---

# Feature development workflow

The result is a feature that works end to end and breaks none of the rules the product already had. Big features usually fail in two places: a decision nobody noticed until the code was written, and a new path that skips an existing rule.

## 1. Settle what decides the design

Read the code that does the closest existing thing, its callers and its tests. Then write down:

- what a user can do afterwards, as checks you can run
- what must stay the same
- which component owns each rule the feature touches, such as permissions, limits, pricing or audit entries

Ask only questions whose answer changes the design, all at once, each with your recommendation. Typical ones: who may use it, what happens to existing data, whether old clients must keep working, and what happens when it stops halfway. Look for the answer in the repository first. For the rest, choose a sensible default and say so.

When the work has dependent steps, stored data, a public interface or several contributors, read [the substantial-feature guidance](references/COMPLEX-FEATURE-CONTRACT.md) before you plan.

## 2. Build a thin path first

Make one real action work through every layer, including storage and the permission check, before you widen any layer. It shows wrong assumptions while they are cheap. Then add cases in slices that can each be checked alone.

Use one implementation agent. Delegate only independent workstreams or when a workflow asks for it.

If the code contradicts the plan, change the plan and say what changed. Stop and ask when the change affects behavior, data or scope that the user agreed to.

## 3. Look for the bypass

For each rule from step 1, follow every new caller to the component that owns it: UI, API, bulk action, import, background job, admin tool. A copied condition passes today's tests and drifts at the next policy change.

Example: single edits call `can_edit(user, project)`. A new bulk endpoint checks `user.role != "viewer"` itself. Both reject viewers today. Next month archived projects become read-only in `can_edit`, and bulk edit still changes them. The fix is to call `can_edit` for each project, with a test for a mixed selection where one project is not allowed.

Search for the rule's terms and stored fields to find copies you did not write. Report an old bypass you find; do not fix it silently.

## 4. Verify the whole thing

Run the checks from step 1 against the integrated result. Passing parts do not prove that they fit together. Include one failure in the middle and the old behavior that had to stay.

Get an independent review when the change touches authorization, stored data, a migration or recovery. Confirm each finding in the code before you act on it.

Then report what a user can do now, what you ran and its result, which rules you checked only by reading, and what is missing. A check or review that could not run is "not run", never passed. Save the report as a file only when the user or repository requires one.

Building the feature does not include deploying, publishing or changing live data.
