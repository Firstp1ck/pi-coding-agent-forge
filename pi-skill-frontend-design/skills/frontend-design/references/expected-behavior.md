# Expected interface behavior

[Back to the skill](../SKILL.md)

Read the checklist rows and conventions for the controls you build or change, and the application example closest to the task. Skip the rest. Do not add every pattern to every screen.

## What counts as implicit

An implicit requirement is supporting behavior needed to make the requested feature work as a person reasonably understands it. A Save button implies an actual save, accurate feedback, and a way to recover if saving fails. It does not imply cloud sync, version history, or autosave.

Use three working categories. They are a practical decision aid, not a formal industry taxonomy:

1. **Baseline usability** applies to the content and controls being built. People can read, understand, reach, and operate them using supported input methods.
2. **Feature-dependent expectations** apply only when the feature is present. A modal needs focus management. An asynchronous search needs result freshness. A form needs error recovery.
3. **Product decisions** change what the product does or promises. Follow existing requirements or ask when unresolved. Do not infer pricing, permissions, retention periods, new storage, external communications, or transaction policies from a visual brief.

Prefer evidence in this order: explicit requirements, established product behavior and domain constraints, platform and accessibility conventions, then the smallest reversible assumption. A convention does not override a safety constraint. If the existing product has an accessibility or data-loss defect, identify and fix it within scope rather than copying it blindly.

## Trigger-based behavior checklist

These are defaults for working interfaces, not a demand to expand a static mockup into an application. Preserve the project's supported platforms and stated accessibility target. The accessibility examples below are not a complete WCAG audit.

| When the interface includes... | Expected supporting behavior | Boundary to preserve |
| --- | --- | --- |
| Links and navigation | Use links for destinations and buttons for actions. Preserve normal link behavior, browser Back and Forward, and a clear current location. Keep relevant list context when returning from a detail view. | Follow existing routing conventions. Do not put sensitive values in URLs or invent persistence across sessions. |
| Text intended for reuse, such as notes, commands, identifiers, or available API keys | Provide an obvious copy action with keyboard access. A short note or value can be the control if its action is clear. Copy only the intended value, preserve meaningful whitespace, and report success only after the write succeeds. If unavailable or denied, keep the value readable/selectable and offer manual copying. | Do not make every paragraph a copy control, intercept normal text selection, execute a copied command, or copy labels or placeholder masks. Respect existing access and masking rules for secrets; do not fetch, retain, or log a sensitive value merely to add copying. |
| Forms and settings | Load actual values; distinguish unavailable data from blank defaults. Give inputs persistent labels, instructions, appropriate types and autocomplete where suitable. Allow paste and password managers. Associate errors with fields and preserve entered values after a recoverable failure. | Do not invent validation or eligibility rules. Client validation is not server validation. Do not store sensitive drafts merely to survive a reload. |
| Save, send, or other writes | Show pending, success, and failure truthfully. Prevent repeated activation while the same action is pending. Keep unsaved edits recoverable. Use confirmed results for completion claims; reconcile optimistic updates on failure. | Disabling a button is not backend deduplication. Do not blindly retry a write whose outcome is unknown or claim success from a timer. |
| Loading data | Distinguish loading, empty, error, and populated states. Give recoverable errors a useful next action. Keep previously loaded content when useful and clearly identify stale or refreshing content. Avoid abrupt layout shifts. | A failed request is not an empty result. A zero is a value, not a substitute for unavailable data. Do not invent progress percentages. |
| Search, filters, sorting, or pagination | Keep controls consistent with the displayed results. Expose active filters and a clear/reset action. Distinguish no matches from an empty collection. Ignore superseded responses; reset or clamp pagination when filtering invalidates the current page. | Follow product conventions for URL state and history. Do not add pagination, fuzzy search, saved searches, or new filter capabilities without need. |
| Dialogs, menus, tabs, or popovers | Prefer existing accessible components. Use the appropriate pattern's semantics and keyboard behavior. A modal needs an accessible name, appropriate initial focus, contained Tab navigation, Escape dismissal, and focus return to the trigger or a logical successor. | A non-modal popover must not trap focus like a modal. Do not add ARIA roles without their behavior. Closing a dialog must not silently discard significant edits. |
| Destructive or high-consequence actions | Name the affected item and consequence. Use supported undo for recoverable actions or a proportionate confirmation for irreversible/high-impact actions. Provide a safe exit and accurate completion feedback. | Do not require confirmation for every harmless change. Do not offer Undo without real restoration support or infer permission to delete production data. |
| Uploads, dragging, or reordering | Offer a file picker or non-drag action. Explain supported types and limits from the actual service. Preserve successful items when others fail. Report per-item progress or indeterminate activity honestly. | Do not promise cancellation, resumable uploads, background processing, or retry safety unless supported. Client file checks are not a security boundary. |
| Responsive layouts and varied input | Keep essential actions usable on narrow screens, with zoom, long text, and empty or large datasets. Support keyboard access, readable contrast, visible and unobscured focus, and usable pointer targets. Respect reduced motion. Provide alternatives to hover-only information and drag-only actions. | Do not remove essential functionality on mobile. A wide data table may need its own labeled horizontal scrolling region; do not force all content into a misleading card layout. |
| Status, permissions, and live updates | Expose relevant status changes to assistive technology without stealing focus for every update. Explain unavailable actions safely. Preserve current work when data refreshes; use existing conflict handling rather than silently overwriting edits. | Hidden or disabled UI is not authorization. Do not reveal private records through error messages or fabricate role and conflict-resolution rules. |
| Multi-step forms | Back returns to the appropriate previous step with still-valid answers available. Reuse information already supplied in the same process, with supported exceptions for essential re-entry, security, or invalidated data. Validation gives a reachable correction path. | In-process continuity does not authorize cross-session draft storage. Preserve existing branching and validation rules; do not infer a new retention policy. |
| Custom text inputs or keyboard shortcuts | Preserve native editing, selection, paste and undo. Respect the established multiline newline/send convention and composition-based entry; committing an IME candidate must not accidentally submit or activate an unrelated shortcut. | A shortcut must not hijack ordinary typing or browser commands. Synthetic composition events are not proof of compatibility with a real input method. |
| Hover or focus help | Make custom help reachable without a mouse, readable while the pointer moves onto it, and persistent while needed. Allow dismissal without moving focus or the pointer when it obscures content. | Do not put essential instructions only in hover content. A tooltip is not an interactive menu or dialog; choose the appropriate component when it contains actions. |
| Existing multi-select or batch actions | Show the selected set and count, an accurate mixed state for partial selection, and a way to clear selection. Make the scope of Select all clear before applying an action. Keep row controls distinct from opening a row. | Follow existing page/filter selection policy; do not invent cross-page selection, bulk operations or atomic batch guarantees. Never silently broaden the affected set. |

Use native HTML first and established project components next. Custom controls inherit the interaction obligations of the pattern they represent. A styled `div` does not become a working button just because it has a click handler.

## Conventions that are easy to break

Use these details only for the controls present in the task. They refine the checklist rather than add a feature backlog.

- **Browser navigation.** Destination links need real URLs so opening in another tab, copying the link and bookmarking keep working. Client routing must preserve supported modified-click and middle-click behavior. Back/Forward should restore relevant route and list context, not reset a user to an unrelated starting screen. Handle a directly opened route through the existing router. Do not put private drafts or secrets in URLs, and do not add a confirmation to every navigation.
- **Editing and authentication inputs.** Avoid replacing native editing with broad key handlers or rerenders that reset the caret or undo history. Ordinary multiline text fields need newlines rather than accidental submission; preserve an existing composer's declared newline/send convention and make alternate shortcuts clear. A custom Enter-to-submit handler must not treat IME candidate confirmation as submission. Support paste and password-manager filling in existing authentication flows; if a one-time code is split across fields, allow the complete code to be pasted into the supported entry path. This does not authorize adding authentication, storing credentials or changing authentication policy.
- **Steps and validation.** Preserve still-valid answers on backward/forward step movement and when correcting errors. Make previously supplied information available when it is needed again in the same process, subject to the criterion's essential/security/validity exceptions. On a rejected submit, lead users to the correction: an established error summary linked to fields, or focus on the first invalid field for a small form. Do not steal focus for each keystroke, require an error summary on every one-field form, or assume a browser unload prompt reliably preserves work.
- **Autocomplete.** Use the chosen combobox pattern's actual commitment model. For explicit-selection suggestions, arrow navigation highlights candidates, acceptance commits a value, and dismissal leaves the prior input intact unless the established interaction intentionally clears it. Automatic-selection variants have different behavior; do not implement them accidentally. Distinguish typed text, active option and committed identifier so a form does not display one item while submitting another. Preserve editing keys, an accessible no-results state, and stale-response protection. Adding free-text values or creating records is a product decision.
- **Tabs.** Keep the selected tab, visible panel and accessible state consistent. Follow the appropriate arrow-key behavior and tab-stop model; ordinary route links should remain links. Automatic activation on focus suits panels available without noticeable delay. For slow panels, use the supported manual activation pattern so arrow navigation does not trigger a series of requests. Merely moving focus must not silently save changes or discard edits in another panel.
- **Switches and choices.** Match the semantic pattern: a switch has a stable setting name and separately exposed on/off state; a button naming its next action follows a different pattern. Radio groups express one choice, checkboxes independent choices. Focus alone does not activate a setting. Keep explicit Save versus immediate-apply behavior consistent with the existing product, with truthful failure recovery. Do not turn every checkbox into an autosaving switch or cause an unexpected navigation when a value changes.
- **Familiar utility icons (personal default).** Prefer recognizable icons without permanent visible text for theme switching, pause/resume, popup closing and back to top when those actions exist. Use a coherent icon family and semantic buttons or links with accessible names; hide decorative icon shapes from assistive technology. Keep focus visible and targets usable for pointer, touch and keyboard. A next-action button's name and icon follow its action, such as Pause animation becoming Resume animation; a toggle instead keeps a stable name and exposes its state. Theme icons must distinguish the supported choices and agree with the control's meaning. A concise tooltip can help unfamiliar users when useful, following the temporary-help rules, but is not a substitute for an accessible name. Retain visible text for ambiguous or consequential actions, field labels and menu choices. This is Firstpick's presentation preference, not a claim that icon-only controls are always clearer or an instruction to invent utility features.
- **Dropdown styling and behavior.** Always integrate dropdowns with the page's typography, colors, surfaces, borders, spacing and icon treatment. Style the trigger and every authored open surface, including selected, focused, hovered and disabled states, across supported themes. Distinguish a choice picker from an action menu and preserve that pattern's keyboard navigation, commitment, cancellation and focus behavior. Keep long menus scrollable and within the viewport, with pointer and touch access. Prefer native controls or existing accessible components over a hand-built imitation. Some native open pickers are owned by the browser or operating system: style the supported surfaces and report that limit rather than claiming full visual control. If a fully styled open menu is required, use an appropriate accessible implementation supported by the project and verify its behavior. Visual consistency does not justify replacing working selection semantics with a styled list of click handlers.
- **Detail views and layout stability.** Choose how details open for the browsing task. Expanding a card in a row of peers should not push the following page away and leave unrelated cards stranded in empty space. Prefer a suitable overlay, dedicated detail route or deliberately allocated detail area when the user needs to inspect an item without disturbing the collection. An accordion is appropriate when expanding the document is the intended reading flow, not simply because it is easy to implement. Preserve the surrounding browsing context and a clear return path. A blocking overlay follows the modal rules below and contains long content without making the background page jump. Check the positions of neighboring items and the following section, page scroll and focus before opening, while open and after dismissal, including mobile and reduced motion. Do not replace every disclosure with a modal or reserve a large empty box just to hide layout movement.
- **Dismissible blocking dialogs (personal default).** When a modal blocks the underlying page, clicking its backdrop should dismiss it through the same safe exit path as Close or Cancel and return focus to its opener or a logical successor. This is Firstpick's interaction preference, not a universal accessibility requirement or a rule for every non-modal popup. Preserve the modal's Escape and explicit close controls. Only dismiss for a primary click that begins and ends outside the dialog's border box; clicks on content or padding, and drags from inside to outside, must not close it. Consume the dismissal click so it cannot also activate the page beneath. Closing never means accepting a confirmation or claiming a pending operation was canceled. If dismissal would lose significant edits or conflict with a required decision, use the established preservation/confirmation flow or keep that dialog explicitly non-dismissible rather than silently discarding work. Verify outside dismissal and focus return, inside/padding clicks, drag-out selection, unchanged underlying state, and any protected exit path that actually exists.
- **Temporary help.** Custom hover/focus content should be hoverable and remain long enough to read. If it obscures or replaces content, provide a way to dismiss it without moving the pointer or focus, such as Escape; the documented exceptions still apply. Give touch users access to necessary information through a visible or tap-operated alternative. Interactive help needs a suitable popover or dialog pattern rather than focusable controls hidden inside a tooltip. Do not require every kind of popup to close on an outside click or trap focus.
- **Tables and selected items.** Selection, row opening and row actions must have distinct targets, so checking a box does not also navigate. Expose the current sort column/direction and use the actual data type and established ordering rules, not the formatted string by accident. With existing batch actions, identify the affected set: the current page and all matching records are different scopes. Honor the established selection behavior after filtering or pagination and make remaining selections visible. Partial failures must identify which items succeeded and which still need attention; retry must not blindly repeat successful effects. Selection persistence and all-or-nothing operations depend on existing product and service guarantees.

These are scoped implementation defaults. The source notes below distinguish pattern guidance from accessibility criteria and the skill's own engineering synthesis.

## Application examples

These are realistic application scenarios, not claims about a particular vendor's implementation. Each example separates necessary supporting behavior from optional product expansion. Adapt the checks to the actual application and backend.

### Workspace notification settings

**Brief:** "Build the notification settings page for our project-management app."

The page edits email frequency and project alerts using the existing settings service and explicit Save behavior.

Expected behavior:

- Load the stored preferences before presenting them as editable truth. If loading fails, offer recovery rather than showing unchecked defaults that could overwrite real settings.
- Label each setting and show dependent controls consistently with the product's existing rules. Save the user's changes, prevent duplicate submission, and confirm success only after the service confirms it.
- On failure, retain the edited values and identify the failed save. Cancel restores the last confirmed settings, not hard-coded defaults.
- Protect significant unsaved changes on in-app navigation using the existing application's approach. Warn only when work is at risk. A browser unload prompt is not a reliable substitute for draft recovery on every platform.

Acceptance checks:

- Given saved weekly emails, when the page loads, weekly is selected. After changing to daily and forcing a save failure, daily remains editable, an error appears, and no "Saved" message appears.
- After a successful save, reload and confirm daily is still selected. Keyboard users can reach every setting and receive the save result.

Do not infer autosave, cross-device sync, browser draft storage, or a new email-delivery service. If the application already uses autosave, preserve that contract instead of adding a conflicting Save button.

### Storefront product search

**Brief:** "Add size and availability filters to the shoe catalog."

The catalog already has search, product detail routes, and paginated results.

Expected behavior:

- Keep the selected sizes, availability filter, count, and results consistent. Provide Clear filters. Return to a valid page when the previous page no longer exists.
- Distinguish "No shoes match these filters" from "Products could not be loaded." Keep filter selections after a failed request.
- If an older request finishes after a newer one, it must not replace the newer results. Do not move focus away from the search input on every update.
- Preserve useful catalog context when opening a product and returning. If the app already stores filters in the URL, keep links, reload, and Back/Forward consistent with that convention.

Acceptance checks:

- Delay the response for size 8, select size 9, then let size 8 finish last. Size 9 remains selected and its results remain visible.
- Filter from the last page to a single matching product. The product appears on a valid page rather than under a false no-results message. Clear filters restores the unfiltered view.

Do not infer saved searches, personalized recommendations, new inventory rules, or a requirement to put every keystroke into browser history.

### Cinema ticket checkout

**Brief:** "Finish the checkout for selected seats and customer details."

The application already supplies seat availability, booking rules, prices, and a payment integration.

Expected behavior:

- Keep the film, screening date and time, seats, currency, and full known price visible before the commitment. Explain any authoritative availability or price change before proceeding.
- Preserve non-sensitive entered details when validation fails. Link errors to the affected inputs and offer a clear correction path.
- Prevent repeat activation while booking is pending. Distinguish a confirmed booking, a declined transaction, and an unknown outcome after a connection failure.
- When the outcome is unknown, use the existing booking-status or payment-reconciliation flow before offering another charge. Display confirmation only from an authoritative result.

Acceptance checks:

- Double-activate the booking action and verify the frontend initiates only one submission while pending. Test the actual transaction guarantees separately; the button alone cannot guarantee exactly-once charging.
- Simulate a lost response after submission. The UI does not say "Payment failed, try again" as though no charge occurred. It explains that confirmation is pending and provides the supported status-check or support path.
- Simulate a seat becoming unavailable. The UI explains which selection needs attention and retains safe customer details.

Do not invent seat-hold duration, refund terms, fees, payment retry policy, or storage of payment credentials. Missing backend reconciliation is a dependency to report, not something a success screen can solve.

### Team administration and member removal

**Brief:** "Add a remove-member action to the team table."

The service already defines who may remove members and what removal does.

Expected behavior:

- Identify the member and workspace in the action and confirmation. Explain the actual consequence without implying that account deletion and workspace removal are the same thing.
- Use an accessible confirmation dialog for a consequential removal. Put initial focus on a safe choice when appropriate, contain keyboard focus, support Escape, and return focus sensibly.
- Keep the member visible if removal fails. After success, move focus to a logical remaining row action or table heading if the original trigger disappeared.
- Reflect known permission limits in the UI and handle a server rejection if permissions changed. The server remains authoritative.

Acceptance checks:

- Open and cancel the dialog using only the keyboard. No removal occurs and focus returns to the initiating action.
- Confirm removal and force a permission failure. The row remains, the error is understandable, and no success notice appears.

Do not infer bulk removal, an undo promise, role policy, or automatic email notifications. Do not add a confirmation dialog to every harmless table action.

### Digital asset uploads

**Brief:** "Build the file upload panel for a shared asset library."

The service supplies upload limits and accepts multiple files.

Expected behavior:

- Support file selection as well as drag and drop. Show filenames, size/type issues, and the status of each selected file.
- Keep a successful upload when another fails. Make it clear which file can be retried and avoid resubmitting successful files.
- Distinguish bytes uploaded from server-side processing if both exist. Use an indeterminate indicator when actual progress is unavailable.
- Give removal and cancellation distinct meanings. Removing a file from the visible queue does not prove an in-flight upload stopped or that a stored file was deleted.

Acceptance checks:

- Select one valid and one oversized file using the file picker. The valid file remains usable and the rejected file receives an actionable error.
- Fail one upload after another succeeds. Recovery targets only the failed file. If a timeout leaves the result unknown, follow the existing duplicate-detection or status-check behavior before retrying.

Do not infer resumable transfer, indefinite retention, public sharing, automatic compression, or background continuation after leaving the page.

### Task board with drag-and-drop movement

**Brief:** "Let users move tasks between board columns."

The board already has a move operation and defined workflow states.

Expected behavior:

- Provide a reachable "Move to" menu or equivalent non-drag control that works with both keyboard and simple pointer input. Keyboard support alone does not provide a click/tap alternative to dragging.
- Keep task labels and allowed destinations clear. Preserve focus on the moved task or a logical successor and announce the result without unnecessary focus jumps.
- If movement is optimistic, restore or reconcile the previous state when the save fails. Do not leave a card visually moved when the application knows the move was rejected.
- Use existing conflict behavior when another user changes the task. Do not silently overwrite a known newer state.

Acceptance checks:

- Move a task using only the keyboard, then repeat using click/tap controls without dragging. Both paths reach the same allowed destination.
- Reject the move at the service. The card returns to its confirmed state or a clearly explained recoverable state, with no false success message.

Do not infer new workflow states, offline synchronization, arbitrary reordering within columns, or permission to override a conflict.

## Turn expectations into evidence

For copying, use a known multiline value containing punctuation and verify that the clipboard matches it exactly, without the Copy label or surrounding UI. Exercise pointer and keyboard activation, a denied or unavailable clipboard, and repeated activation while pending. A rejected write must not say Copied, lose the text, or copy a different value through an undisclosed fallback. Use non-sensitive fixtures for these checks.

For each relevant task, record a short acceptance check in this shape:

> Given the starting state, when the user takes an action, then the observable result occurs. If the reachable failure happens, the user keeps the appropriate work and has a safe next action.

Prioritize misleading success, loss of work, inaccessible actions, duplicate side effects, and broken navigation before decorative polish. Use existing tests and browser tools to check those outcomes. Do not perform real charges, send messages, or delete user data as verification without authorization.

A screenshot can show layout and visible states. It cannot establish keyboard behavior, persistence, request ordering, or recovery. If a check cannot run, report it as unverified rather than silently treating it as passed.

Additional checks to select when their trigger exists:

| Trigger | Concrete observable check |
| --- | --- |
| Familiar utility icons | Inspect the rendered controls and their accessible names. Operate each by keyboard and pointer; verify its result and that icon, name and state still agree afterward. Check theme choices, pause/resume, popup close and back to top only where present. |
| Dropdown | Open it in each supported theme and inspect the trigger, menu, options and interaction states. Select and dismiss by keyboard and pointer, confirm the committed value or action, and check focus and viewport fit on a narrow screen. Record any platform-owned styling limit. |
| Routed list and detail | Open a real item link in another tab. In the original tab, open the item normally, then use Back/Forward and check the relevant filter, page and location context. Directly load the detail URL through the existing router. |
| Custom input or submit shortcut | Edit in the middle of text, select, paste and undo without losing the caret. Check the established newline/send convention; in an ordinary multiline field, Enter creates a newline. With a supported real IME, accept a candidate using Enter and confirm that no submission occurs. A synthetic event can check the guard only; report real IME coverage separately. |
| Existing password or code entry | Use non-sensitive test credentials with paste and a supported password manager. Paste a complete code through the supported input path. Verify no silently dropped characters or unintended submission. Never record credential values in evidence. |
| Multi-step form | Supply an answer, continue, return and correct it. The latest still-valid answer remains available on moving forward. Reject the final submit and follow its error link or focused field without losing unrelated answers. No new persistent browser storage is needed merely to pass this check. |
| Explicit-selection autocomplete | Commit A, reopen suggestions, highlight B, then dismiss. The established cancellation behavior preserves A; accept B and verify the submitted identifier is B. Also test a delayed obsolete response and no matches. |
| Tabs or switch | Navigate tabs by keyboard and verify selected state agrees with the one visible panel. In a manually activated tab set, arrows do not activate panels. Focus a switch without changing it, then use Space and verify its state changes while its setting name stays stable; reject an immediate save and check recovery. |
| Hover/focus help | Open help by keyboard, dismiss overlapping help without moving focus, and move the pointer from trigger to help without it vanishing. Verify necessary information is available on a touch-sized view without hover. |
| Existing table selection | Select one of several rows and check the mixed header state and count. Activate a row checkbox without opening the row. Filter or paginate and verify the documented selection scope before any batch action. Use benign data to force a partial failure and confirm recovery targets the appropriate items. |

## Sources and interpretation

The categories, application scenarios, request-ordering advice, and scope rules above are this skill's engineering synthesis. They are not all WCAG requirements. The following references support particular parts of the guidance:

- [Nielsen Norman Group: 10 usability heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/) supports system-status feedback, user control, consistency, error prevention, and recovery. These are evaluation heuristics, not a feature list every application must implement.
- [GOV.UK: Recover from validation errors](https://design-system.service.gov.uk/patterns/validation/) and [Error message](https://design-system.service.gov.uk/components/error-message/) support useful validation feedback and preserving both valid and invalid entered answers. Their exact component presentation is specific to that design system.
- [W3C WAI APG: Modal dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) describes modal focus placement, keyboard containment, Escape dismissal, and focus return, including exceptions when the original trigger no longer exists. It is pattern guidance, not a mandate to turn every popup into a modal.
- [W3C: Understanding status messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html) explains programmatically exposing status messages without requiring them to receive focus. Do not announce every keystroke or use assertive announcements for routine updates.
- [W3C: Understanding reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow) explains narrow/zoomed content and exceptions for content requiring a two-dimensional layout, such as some data tables.
- [W3C: Understanding dragging movements](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html) explains the single-pointer alternative to dragging, which is distinct from keyboard accessibility.

Additional primary references reviewed on 2026-11-28:

- [MDN: Anchor element](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/a#onclick_events) explains why fake links break opening, copying and bookmarking. [GOV.UK: Back link](https://design-system.service.gov.uk/components/back-link/) calls for returning to the previous page in its last-seen state. Relevant context restoration is the skill's adaptation to existing application routing, not a requirement to add new persistence.
- [W3C WAI APG: Combobox](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/) describes input editing, popup navigation, acceptance, dismissal and distinct autocomplete variants. [MDN: KeyboardEvent.isComposing](https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent/isComposing) documents composition state; avoiding unintended submit during composition is this skill's implementation guidance, not a complete cross-browser IME recipe.
- [W3C WAI APG: Tabs](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/) distinguishes automatic/manual activation and recommends automatic activation only when the panel is available without noticeable latency. [Switch](https://www.w3.org/WAI/ARIA/apg/patterns/switch/) requires a stable switch label and exposed state. These patterns do not determine the application's save policy.
- [W3C: Understanding redundant entry](https://www.w3.org/WAI/WCAG22/Understanding/redundant-entry.html) explains reusing information in the same process, its exceptions, and why it does not require storage between sessions. [GOV.UK: Error summary](https://design-system.service.gov.uk/components/error-summary/) describes focused summaries linked to invalid answers; its universal summary presentation is specific to GOV.UK, not imposed on every form here.
- [W3C: Understanding accessible authentication](https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html) discusses password-manager support and copy/paste, including verification codes. It supports accessible existing authentication flows, not inventing a new identity service or weakening security rules.
- [W3C: Understanding content on hover or focus](https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus.html) describes dismissibility, hoverability, persistence and exceptions. [Understanding on input](https://www.w3.org/WAI/WCAG22/Understanding/on-input.html) distinguishes an unexpected change of context from an ordinary in-place content update. Neither bans all dynamic interfaces.
- [IBM Carbon: Data table guidance](https://www.carbondesignsystem.com/building-blocks/core/components/data-table/guidelines) describes distinct row targets, mixed selection state, sorting and batch actions. Selection-scope clarity, data-type-correct ordering and partial-failure recovery above are this skill's engineering synthesis; Carbon's exact toolbar layout and behavior are not universal requirements.

The W3C Understanding documents explain success criteria; they are informative guidance, not the normative standard itself. Check the project's full accessibility requirements rather than claiming conformance from this checklist.
