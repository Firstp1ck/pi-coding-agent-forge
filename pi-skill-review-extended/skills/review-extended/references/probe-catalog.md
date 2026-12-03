# Exploratory probe catalog

Choose probes from the product's actual controls, risks and user tasks. Each
experiment needs a starting state, deliberate action, expected outcome and a
way to inspect what happened. These are examples to adapt, not a universal
flow-by-probe matrix. Do not add missing product features to satisfy the catalog.

## Human behavior

Use these perspectives to find useful mistakes without mechanically acting out
every persona in every flow:

- A new user follows visible instructions, misses a prerequisite, or cannot find
  a useful next action in an empty state.
- A hurried user double-clicks, presses Enter then clicks, types a query quickly,
  or changes a toggle while the previous save is pending.
- A distracted user presses Back, refreshes, dismisses a dialog, switches tasks,
  or returns after a session has expired.
- A mistaken user opens the wrong record, clicks a neighboring action, pastes
  into the wrong field, chooses Cancel, then tries to resume the intended task.
- A returning user reopens a bookmark, a stale tab or a record edited elsewhere.

## Baseline checks for selected journeys

Run applicable checks on representative journeys; explain any planned check
that cannot run. A static page has no persistence probe. A mobile app may have
platform navigation rather than browser history.

| Area | Deliberate action | Observe and verify |
| --- | --- | --- |
| Orientation and empty state | Start at the ordinary entry point with fresh test state, follow visible labels, encounter an unmet prerequisite. | Main task is discoverable; required context and recovery are clear. Distinguish confusing wording from a demonstrated task blocker. |
| Completion and saved state | Perform the main task with valid data, then reload/reopen it. | Feedback matches the real outcome; saved fields/output match the independently expected result. An optimistic toast alone cannot establish persistence. |
| Wrong turn | Open the wrong record/screen, choose the wrong option, then return and correct it. | The current target and effect are understandable; recovery does not alter unrelated data or lose work contrary to the task's contract. |
| Validation and correction | Try empty/whitespace, plausible boundary values, Unicode, long text or pasted multiline input; correct the error. | Domain rules hold; errors identify the problem; valid work survives; corrected input succeeds. Use the real limits, not invented restrictions. |
| Cancel, dismiss and undo | Edit a disposable item, use Cancel/Esc/backdrop/X as offered, then inspect the record. Test Undo when present. | Cancellation matches the action's semantics; no false confirmation or unintended commit. Focus returns sensibly. Autosaved editors need their documented semantics, not an invented rollback. |
| Navigation and continuity | Back/Forward, refresh, direct entry to a known deep link, then return to completed work. | Coherent location and state; no unintended resubmission, crash, misleading draft or lost saved result. |
| Keyboard and focus | Complete a representative task with Tab/Shift+Tab, Enter/Space and appropriate Escape behavior. Open/close overlays and locate validation feedback. | Reachable controls, visible focus, logical order, an exit from overlays and focus return. Inspect accessible names/error relationships where supported. |
| Layout and content | Inspect a materially narrower viewport or zoom and realistic long content; open menus/dialogs in that state. | Primary controls, feedback and focused elements remain reachable; no clipped dialogs or obstructing sticky layers. Resize alone does not test touch or a virtual keyboard. |

## Feature-dependent failure probes

Select by consequence and likelihood. Prefer small fixtures and sequential,
controlled experiments. State unavailable accounts, drivers or fault controls.

| Trigger | Experiment | Expected-result question and verification |
| --- | --- | --- |
| A write can be repeated | Deliberately double-submit, combine Enter/click, or repeat while pending on an owned fixture. | Does one intended operation produce the documented number of effects? Check new IDs/counts after reload. Repeated increment buttons may legitimately increment twice. |
| Save can be interrupted | Navigate away/reload during a disposable save. Where permitted, delay or lose the response. | What committed, and can the UI reconcile it? Retry only after inspecting current state. Verify complete/absent/explicitly partial state according to the operation's actual contract. |
| Multiple tabs or editors | Open the same owned record twice, make different edits, save in a controlled sequence. | Does the stated conflict/last-write policy hold? Look for an untouched field silently reverting. Do not mandate a new merge policy. |
| Async search/filter/sort | Type quickly, change filters while loading, clear criteria, page/sort, and produce no results. Delay requests only with available authorized controls. | Do displayed results match the newest query and data ordering? Is failure distinct from an empty result? Check selection scope after filtering. |
| Offline/error/timeout | Use owned-session controls or a naturally reachable error, then restore connectivity and retry. | Is progress/error truthful, input retained where appropriate, and retry safe? Label injected faults and what they actually simulate. A stopped request is different from a committed write with a lost response. |
| Authentication | Sign out of a disposable session, open a protected deep link, return after expiry using approved test controls. | Is account-specific data cleared, access denied correctly and the return path coherent? Do not clear the user's personal session. |
| Roles or tenants | Use provided test roles in isolated contexts; revisit an owned resource from a lower role or stale permission state. | Does the server deny prohibited reads/writes with unchanged state, using the actual permission rule? Hidden buttons do not prove authorization. Stop at an unexpected access result; do not enumerate real data. |
| Wizard/approval/state transition | Backtrack, correct an earlier step, skip through a bookmark, or act on a stale owned item. | Are only allowed transitions committed? Are partial progress and audit records accurate? Ground sequence rules in domain evidence. |
| Imports/uploads | Use tiny generated files with wrong content/type, empty data, one invalid row, duplicates or a documented size boundary. Correct and repeat. | Compare independent row counts/fields to actual stored results and the stated atomic/partial-import rule. Check retry and cancellation; avoid executable payloads or large-file stress. |
| Batch actions or long jobs | Select a known subset, change filters, cancel/retry an owned job, include one failing fixture if safe. | Only intended items change; progress and partial results agree with actual state; retries handle completed items according to contract. Closing a dialog does not prove server cancellation. |
| Export/download/clipboard | Export known small records or copy benign multiline content; inspect the actual resulting file or clipboard where supported. Exercise denial/cancel if tools allow. | Values, row counts, locale/encoding and selection scope match independent fixture values. A changed button label does not prove a download or clipboard write. |
| Derived views | After a consequential change, compare relevant detail/list, total, search, export or audit output. | Related views agree with fixture values and domain calculations after appropriate refresh. Check only outputs the feature actually affects. |
| Locale or date/number input | Use actual supported locale formatting, Unicode names, decimal separator or a domain-relevant boundary date. | Parsing/display/storage agree with the domain example. Do not change host clock/timezone; label emulation and unsupported locale gaps. |
| Perceived performance | Observe entry load and click-to-feedback on real tasks; inspect a suspected stall, layout shift or runaway request loop. | Record elapsed observations and environment. A measured violation of an agreed limit is a defect; subjective lag without a limit is an observation to investigate. No load generation is implied. |
| Touch or assistive technology | Use available approved real/emulated device or assistive tools for affected tasks. | Check actual interaction, names, announcements, virtual keyboard/gesture access as relevant. Synthetic events or an accessibility tree do not establish screen-reader/IME/device behavior. |

## Expectations and supporting sources

Expected business behavior comes from the task's requirements, domain examples or
previous accepted behavior. General conventions can justify findings such as an
unreachable submit control or a misleading Cancel action, but not an invented
retention policy, validation limit or concurrency strategy.

The catalog is an engineering synthesis, not a certification checklist.
[W3C's WCAG 2.2 quick reference](https://www.w3.org/WAI/WCAG22/quickref/)
supports targeted keyboard, focus, reflow, naming and error checks. Consult the
applicable criterion before making a conformance claim; exploratory sampling
does not establish WCAG compliance.
[OWASP's workflow testing guidance](https://wstg.owasp.org/v4.2/4-Web_Application_Security_Testing/10-Business_Logic_Testing/06-Testing_for_the_Circumvention_of_Work_Flows/)
supports application-specific misuse cases derived from requirements. That
guidance does not authorize penetration testing or external side effects.
