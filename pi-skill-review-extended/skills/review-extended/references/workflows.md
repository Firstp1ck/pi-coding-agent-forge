# Workflow collection and execution

## Collect tasks people actually perform

Start with the user's frequent, consequential or previously troublesome tasks.
Use supplied examples, project requirements, usage guides and available demos.
Encourage the user to share a few workflows, their usual sequence, where they
leave unfinished work and what they expect when returning. Reuse a supplied
workflow catalog when one exists, checking that it still matches the target.
Do not inspect private activity histories merely to discover workflows.

Map each in-scope area using available guides, menus, screens, keyboard commands,
UI code and tests. Look beyond the common path. Check empty and populated
states, optional features, different roles and layouts, read-only tasks, edits,
navigation, cross-view interactions, alternate input methods, bulk operations,
cancel, undo, retry, interruption and return. Revisit areas with no entries.

Trace at least two purposeful user actions to an observable result. Opening
a list and scrolling to an older record qualifies. A lone click followed
by a wait does not. Count a drag, scroll gesture, shortcut or text entry once,
regardless of the number of input events. Split routes when the goal, state
change or recovery differs. Avoid padding the list with equivalent clicks.

When multiple agents help with discovery, divide the areas and have them
return actions, outcomes and supporting references to the main agent for
deduplication. This is separate from the single GUI reviewer per live round.
Select live checks by user importance, consequence and budget. Keep unrun
passes in the report as NOT RUN.

## Shared workflow file

Use one version-controlled Markdown file per target across agents, rounds and
future sessions. Follow the user's chosen path or the project's existing GUI
workflow catalog. Otherwise use `docs/gui-workflows.md` relative to the app
or package root, including in a monorepo. Keep app-specific records out of the
installed skill. Leave requirements documents alone.

The main agent reads the file before planning. Give fresh reviewers goals and
expected outcomes without earlier verdicts. A past result never proves a new run.

Keep the file minimal. Use an optional title and exactly these three sections
in order, with no subsections or run history.

1. `## Workflows found` — List supported routes in one line each. Show at
   least two user actions and the goal or result. A documented route can
   belong here before a live test. For large lists, group routes by area
   in collapsible blocks within this section.
2. `## Workflows tested` — Use a two-column table, **Workflow** and
   **Evaluation**, with one short row per distinct tested route. Use only
   `PASS` for a verified success, `FAIL` for an unresolved failure and `FIXED`
   for a failure corrected and verified by its original finder. Keep `FIXED`
   on later clean repeats. A recurrence reopens the row as `FAIL`.
3. `## Potential workflows` — List plausible combinations and recovery paths
   that still need confirmation, without ratings. Move confirmed routes to
   Workflows found and add an evaluation only after testing.

After each round or recheck, the main agent updates matching rows in place
once the writer releases the tree. Preserve unrelated entries and user edits.
Consolidate equivalent repeats. Keep blocked or unrun attempts, detailed
steps, dates, evidence and repair history in the review report. If a section
has no entries, write “None yet.” Never invent a result to fill the table.

For a discovery-only request, update found and potential routes, preserve
existing evaluations and report any unexplored areas. Do not launch live
rounds or repairs solely to fill the catalog.

Use synthetic examples and portable project links. Omit machine paths, private
data, credentials and raw logs. Verify the saved file against the evidence and
link it in the report. For review-only runs, read-only targets or unavailable
storage, provide the proposed Markdown in the report with the intended path
and reason it was not saved. Honor explicit permission to document a review
without fixing code.

## One separate reviewer owns each exploration round

Use the harness's authorized delegation mechanism. Launch one GUI agent for the
whole round and keep its identity across workflow repeats and rechecks. It needs
access to the actual target and approved driver. A separate agent means a real
delegated session, not the parent adopting a reviewer persona or launching a
shell process. The GUI agent must not delegate further.

The parent may prepare isolated fixtures and provide read-only diagnostics, but
only the assigned reviewer drives its app sessions. The parent reviews its
evidence and assembles the final report. Release the session before a repair
agent independently reproduces a failure. Never run concurrent GUI reviewers.

The brief contains the target/revision, selected workflow steps and expectations,
verified data/effect boundary, allowed roles and fixtures, driver/session
ownership, pass/time budget, evidence destination and cleanup responsibility.
Keep source edits, installs and publication outside the GUI reviewer’s scope.
Give the agent the skill and relevant runtime instructions without inventing
tool access, credentials or permission it does not have.

If delegation is prohibited, unavailable or cannot provide the required GUI
access, report execution BLOCKED. Continue collection and safe preparation;
do not silently substitute parent execution or call it a delegated review. If
the user explicitly chooses parent-only execution, honor that override and
label it in the report. If the GUI agent stops, inspect its last state and
resources before resuming it or requesting a replacement under runtime policy.
Never overlap ownership with an agent that may still be running.

## Repeat with different wrong turns

For each selected workflow, establish the normal route and completion once,
then run at least two more passes. Each repeat starts from a known state and
introduces a different plausible deviation at a named step. Where useful,
choose one correction while staying in the workflow and another interruption
that leaves it and returns. Do not count screenshots, repeated clicks within
one attempt or separate unrelated tasks as repeated workflow executions.

Keep the same user goal across repeats. For example, for stock receipt:

- Normal pass: receive 3 units into a disposable item holding 5, then reopen it
  and verify 8 units using the inventory rule supplied for the review.
- Correction pass: enter an invalid quantity, inspect the error, correct it to
  3, finish and independently verify the result from a fresh 5-unit fixture.
- Interruption pass: leave before submitting, use the available discard or
  save-draft path, return through visible controls and finish. Verify any
  promised restoration and exactly one 3-unit receipt.

Use a fresh fixture or restore only review-owned state through an authorized
path between passes. Record when retained state is intentional, such as a
returning-user pass; calculate the expected result from that starting state.
Do not repeat a consequential or damaging action just to reach the pass count.
Keep blocked/unfinished passes in the report and narrow scope before exceeding
the budget. Stop the affected pass if the effect boundary changes.

## Check interruptions through an endpoint

At each tested interruption, observe what the user can actually do next and
whether the app explains those choices. Distinguish:

- Continue or correct in place, keeping relevant input.
- Retry after failure, after checking whether the original write committed.
- Cancel or leave, with the actual effect on edits and pending work.
- Save unfinished work, then reopen it through an ordinary entry point.
- Resume later, restoring the correct record, fields and workflow position.
- Restart when continuation is unavailable, with any loss or required reentry
  made clear before the user leaves.

Exercise the relevant supported paths within the boundary. Verify saved work
after leaving and reopening or reloading, not only through a toast. For resume,
check restored fields and position, then continue to the independently expected
result without missing or duplicate effects. Distinguish browser-only drafts
from server-persisted work and same-tab continuation from a new-session return.

Do not require every app to implement Save or Resume. Report whether each is
available, absent, unknown or untested. Absence is a defect only when it violates
a requirement, established behavior or a promise in the UI. An unsupported
preference is a question or improvement suggestion. An unexplained dead end,
misleading cancellation or loss contrary to a stated retention promise needs
evidence and a reproducible finding.

Every pass ends with verified completion, verified safe exit, a reproduced
failure, or an explicit BLOCKED/NOT RUN reason. If the agent stops mid-workflow,
record its last screen, pending operations, draft/commit state and the next safe
action; do not mark the workflow complete.

## Return evidence to the parent

Return workflow and pass IDs, starting fixture state, actual actions and deviation,
visible recovery choices, final state, independent reads, screenshots and their
inspection status, reproduction counts and cleanup results. Identify simulated
backends/faults and unavailable checks. A partial handoff includes pending work
and owned sessions/processes. The parent must inspect the evidence, keep coverage
gaps explicit, show representative images and report using the report template.

## Check placement

For each reviewed workflow, ask these questions on the first pass and again
when evaluating a fix.

- Who uses this workflow, in which context and how often? Estimate how often
  they need each control. A daily task can have a setting changed only once.
- Is the action or setting in the right place? Can users reach frequent
  actions directly where they work? Do rarely used options crowd them out?
- Would a different location work better? Name the specific location and
  compare the steps, visibility and effect on other common tasks.

Use user input, task descriptions or available usage evidence. Label inferred
frequency as an estimate and say when it is unknown. Review repetitions give
no evidence of real-world frequency.

Keep frequent controls directly accessible. Put occasional actions in a
relevant menu and infrequent configuration in Settings or Advanced. Keep
urgent controls such as Stop immediately available while relevant, even if
rarely used. Preserve existing design patterns and keyboard and touch access.

## Count actions and assess alternatives

Before editing, the repair agent traces the specific failed workflow during
independent verification. Record the starting state, goal, input method,
ordered actions and actual endpoint. Count clicks, taps, scroll gestures,
drags, text entries, key presses or shortcuts and other deliberate actions
by type and in total. Count each click in a double-click, each chord once
and each continuous gesture or text entry once. Exclude fixture setup, test
instrumentation, waiting and observation. Keep retries and workarounds visible
separately.

If the attempt stops early, label the count “to failure”. Use the same
checkpoint for comparison. Never treat a failed attempt as a cheaper success.
When repeating it is unsafe, use the original evidence and mark missing counts
unknown. Never invent inputs or repeat a harmful action for a measurement.

Look for unnecessary steps, including reopening panels, reselecting work or
scrolling back. [Check placement](#check-placement), existing shortcuts and
automatic state restoration first.
Compare like starting states, inputs and outcomes. Count any work moved to
another screen. A keyboard shortcut is a separate route for a pointer user.
Fewer actions alone do not prove faster completion.

Prefer the shortest clear route that preserves the user's goal, discoverability,
accessibility, necessary choices, confirmations and recovery. Apply a supported
reduction within the authorized fix when it fits the existing UI patterns and
architecture. Otherwise explain the trade-off and keep broader redesigns out
of the repair. A correct fix can leave the action count unchanged.

On recheck, the original finder independently recounts the same route and
tries the best plausible alternative when safe. Answer these questions.

- Is this the best fit for the task and the existing design and architecture?
- Is it the most user-friendly way to complete the task, including recovery?
- Does the location fit projected usage? Would another location serve these users better?
- Is there a better way? Name the alternative, the effort saved or added and
  the reason to adopt or reject it. Say when no better route is evident.

Report new friction with evidence. Route a demonstrated regression through
the repair loop. Keep optional improvements separate from failures.

## Repair and review loop

The main agent owns delegation and the list of findings across rounds. Children
return results to the main agent and never launch the next agent. Set a deadline,
a maximum number of fresh rounds (default three) and a per-defect attempt limit
(default two). Reserve time
for rechecks and at least one fresh round after repairs. Apply the limits across
rounds, including when a previous defect recurs.

1. **Record the FAIL.** Keep the finding ID, original finder identity, revision,
   fixture, starting state, actual input sequence, independent expectation,
   observed result and captures. Finish safe independent checks on that revision.
   Release the GUI and preserve the finder for follow-up. Group duplicate symptoms of the same
   defect. Never route a preference, uncertain expectation, blocked probe or
   driver failure to a fixer as a product defect.
2. **Independently verify, then fix.** For each distinct FAIL, the main agent
   starts a fresh repair agent different from the finder. Give it the evidence,
   editable paths, approved target, test boundary and focused checks. Only one
   agent writes at a time. Before editing, it reproduces the failure on the
   current baseline in its own disposable session or a focused regression test.
   For an unsafe repeat, independently verify with safe evidence. If inconclusive,
   return the gap without editing. Before changing code, count actions and
   assess alternatives as described above.
   Make the smallest scoped correction, add regression coverage where practical
   and rerun the relevant checks. Return before/after evidence, action counts,
   alternatives, changed files, tested revision and cleanup. Release the session
   and write ownership.
3. **Return to the finder.** The main agent checks the handoff and resumes the
   exact agent that reported this FAIL. If the host harness spawns stateless
   subagents and cannot resume a prior session, spawn a fresh independent
   verifier (distinct from the fixer) with the recorded reproduction steps and
   evidence, and label the recheck as a fresh independent verifier rather than
   the original finder. The verifier reviews the diff read-only,
   confirms the patched build is loaded, repeats the original GUI steps under
   matching conditions and checks the nearby recovery path. Reopen saved state
   where relevant and inspect new screenshots. Complete the independent recount
   and usability assessment above before recording PASS, FAIL or BLOCKED
   with evidence. A fixer's checks cannot substitute for this review. If the
   same defect remains, send that evidence to another repair agent within the
   limit and return for recheck. Track new failures separately.
4. **Start the next round.** After processing the findings, the main agent
   spawns a fresh GUI reviewer with new context on the latest candidate, even
   when all rechecks passed. Give it the workflow goals, requirements, scope,
   budget and clean fixtures. Let it choose new plausible deviations without
   priming it with previous conclusions. It runs the normal and repeated passes
   and becomes the finder for its own failures. Repeat until a complete round
   finds no failures or a limit or blocker prevents further work.

If the user asks for review only, skip repairs and follow-up rounds. If a
required role, independent verifier, editable target or safe verification path is
unavailable, report the affected step as BLOCKED. Keep the original FAIL visible,
continue independent work where possible and never silently substitute the fixer
or an unlabelled reviewer for the finder. A clean later round cannot close an unresolved FAIL.
