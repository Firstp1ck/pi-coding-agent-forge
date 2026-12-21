# Technical reference: Extended GUI review

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Invocation and scope

`review-extended` adds interactive exploratory testing. An ordinary request to
review code keeps its existing scope. Supply a target app, user goal, expected
behavior and disposable account/data when those are not available from context.
You may limit the review by feature, role, viewport, platform or time.

| Environment | Invocation / availability |
| --- | --- |
| Pi | `/skill:review-extended` after package installation or skill discovery. Skill commands must be enabled. |
| OMP | Link the package separately; `omp read skill://review-extended` shows delivered instructions. Ask the agent to use `review-extended` in a fresh session. |
| Claude Code | `/review-extended` after the shared skill is discovered. |
| Codex | `$review-extended`, or select the skill through the client. |
| Gemini / Antigravity | Ask to use the discovered `review-extended` skill through the client's supported invocation. |
| T3 Code | Skill discovery and execution follow the selected provider's environment and current runtime. |

These are instructions, not a browser driver or command extension. Exact slash
menus differ between clients. No particular test framework or runtime package
is required. Each round uses one separate GUI reviewer. Repairs require a
different agent and a way to resume the original reviewer.

## Workflow collection and execution

A workflow takes at least two deliberate GUI actions toward one observable
goal. Opening a list and scrolling to an older message counts. A single drag
counts once, even if it generates many pointer events. Waiting for a response
or inspecting a screenshot does not count as an action.

Discovery spans short and long tasks, different input methods, alternate
layouts, optional features and recovery paths. Ask for discovery alone to
map routes from project evidence without exercising them. In a live review,
the time budget determines which of those routes the reviewer repeats.

Supply workflows you perform often or consider consequential: a goal, the usual
starting point and actions, expected saved output, and where you might leave or
return. Existing workflow catalogs, user guides and requirements can supply this
context. Inferred workflows are labeled as assumptions. The report includes the
collected catalog for reuse and identifies workflows excluded from this run.

### Control placement

The reviewer estimates how often each user group needs a control in context
and explains the basis for that estimate. Frequent actions should be directly
available where people work. Occasional actions can live in a relevant menu,
and rarely changed preferences can stay in Settings. Urgent actions such as
stopping a run should remain immediately accessible while the run is active.

The report explains whether to keep the current location or suggests a
specific alternative. The original reviewer checks placement again after a
repair. An uncertain usage estimate alone does not establish a failure.

### Shared workflow file

The main agent reads the existing catalog before selecting workflows. You can
specify a file, or use the project's existing convention. For a new catalog the
default is `docs/gui-workflows.md` inside the app or package being reviewed.
The same file travels with the project across checkouts and reviewers.

The file has exactly three sections. **Workflows found** lists supported
routes, including those awaiting a first test. **Workflows tested** gives each
tested route one evaluation — `PASS`, `FAIL` or `FIXED`. A failure stays open
until the original finder verifies the fix. **Potential workflows** lists
plausible scenarios still needing confirmation.

The main agent updates the same rows after each round and recheck. The report
links the file and keeps the detailed history. Review-only runs and targets without
write access get a proposed Markdown update in the report. You can explicitly
request documentation without code changes.

### Reviewer access

The parent agent collects and prioritizes workflows, establishes the disposable
test boundary and briefs one separate GUI agent. That same agent executes all
selected workflows and repeats sequentially. The parent reviews evidence and
reports results; it does not run another GUI exploration alongside the tester.
The tester must be able to reach the target and use the approved GUI driver.

If delegation is unavailable or prohibited, or the child cannot access the GUI,
execution is BLOCKED. Collection and safe preparation can still proceed. An
explicit user request for parent-only execution overrides the default and is
identified in the report; the agent does not silently make that substitution.

## Fixes and fresh reviews

A FAIL starts a focused repair in the authorized checkout. The main agent
assigns a different agent to verify the problem independently before editing.
The repair agent first records the actions to the point of failure. It looks
for a shorter route that fits the app's design and architecture and preserves
accessibility, user choices, confirmations and recovery.

The original finder then reviews the change and repeats the affected journey.
They count the actions again and assess which approach is easiest to use and
why. The report separates clicks, taps, scrolls, drags, text entries and
keyboard actions. It compares totals for equivalent routes and lists retries
or workarounds separately. A blocked attempt only gives a count to failure.
When safe evidence is missing, the count stays unknown.

The main agent starts a fresh GUI reviewer to look for more failures, even
when every fix passed. It stops after a complete clean round or when a stated
time, round or repair limit or a blocker prevents further work.
Unless you set other limits, that is three rounds and two repair attempts per
failure.

Ask for **review only** to leave the code untouched and skip follow-up rounds.
Missing edit access, an unavailable original finder or inconclusive verification
leaves the failure open. The report keeps the initial result, each repair and
its recheck separate. A missing fresh review leaves the result incomplete
even when all known fixes passed.

## Test depth

Each selected workflow gets a normal pass and at least two repeated passes with
a different plausible deviation on each repeat. Repeats keep the same user goal
and begin with known fixture state. A correction in place and a leave-and-return
interruption are useful distinct deviations. Time and pass budgets remain finite;
blocked or unfinished passes are reported rather than silently counted as done.
Keyboard/focus, navigation, returning users and materially different layouts are
considered where relevant.
Additional probes depend on features and tools: duplicate submits, stale edits,
slow or failed requests, roles/session expiry, imports/uploads, batch work,
exports/clipboard and user-perceived performance.

The report distinguishes PASS, FAIL, BLOCKED and NOT RUN per planned check.
Overall PASS applies only to the stated reviewed scope. Missing evidence leaves
that scope incomplete; failures and missing coverage are both reported.
Accessibility, security and release certification require their own gates.

## Interrupted work, save and resume

The review checks which visible options an interrupted user has: correct,
continue, retry, cancel, leave, save, resume or restart. Each executed pass ends
with verified completion, safe exit, a reproduced failure or an explicit coverage
gap. A disappearing error or dismissed dialog alone does not prove recovery.

When Save or Resume is offered, the tester checks retained fields and workflow
position after leaving and reopening, then continues to the expected result.
The report distinguishes browser-only drafts, server-persisted work, same-tab
continuation and a new-session return, including missing or duplicate effects.
It reports Save and Resume separately as available, absent, unknown or untested.
Their absence is a defect only when a requirement, established behavior or UI
promise calls for them; the review does not invent a retention requirement.

## Data and external effects

Use a disposable backend and synthetic records. The agent checks actual service
destinations before mutating; localhost alone is insufficient. It can perform
ordinary reversible tests without repeated questions once that boundary is
verified. Shared/live writes, real notifications/payments and pre-existing data
need authorization that covers the actual effects. Unsafe probes are blocked
individually so safe exploration can continue.

Each agent tracks its own fixture IDs and cleans up only those resources, reporting leftovers and
restoring temporary browser fault settings. It preserves user sessions and does
not reset shared databases or services.

## Visual and platform limits

Live checks require authorized integrated/headless browser, device or native GUI
tools. Foreground desktop windows are prohibited. Runtime tool routing and
fallback rules always apply; installation does not make missing tools available.
Screenshots must be inspected and displayed using the active client's supported
mechanism. Report unavailable capture or display rather than substituting a path.

Responsive resizing is web-layout evidence, not native device, touch or virtual
keyboard coverage. An accessibility tree is not a screen-reader execution test.
Injected failures are labeled; they establish only the simulated behavior.

## Troubleshooting

If the skill is missing, confirm package installation/linking and resource
selection, then reload or start a new session. Firstpick's shared setup follows
Pi's global enabled-skill selection; a skill can exist on disk and still be
disabled in other agents. OMP links remain separate from Pi links.

If a GUI tool or account is unavailable, the report identifies blocked checks
and can continue with safe inspection. A source-only review cannot become a
passed live GUI review. Supply the missing test account, approved driver or
isolated service to unlock the affected work.
