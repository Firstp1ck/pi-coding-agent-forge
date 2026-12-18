# Where Pi Web UI controls belong

**Find is now in the file viewer. Queues and Agents show live work first. Workspaces groups Save, Load and Close all Threads.** Send, Attach, the current model and effort, and active run controls remain directly accessible.

## Implementation

All eight changes below are in the interface. Find shows a magnifying glass and the keyboard shortcut. Workspaces and Load prompt list use icons. The More tray keeps its icon shortcuts. The Agents summary omits the opening preference, and System shows Updates beside the versions without an extra explanation. See [tested workflows](gui-workflows.md#workflows-tested) for the results.

The original assessment below covers 387 routes in [GUI workflows](gui-workflows.md) at `8b9cc4f5`. It used the controls, guides, test definitions and desktop captures available at that revision, including the [file search](../tests/browser/project-file-composer-layout.spec.mjs) and [editor continuity](../tests/browser/project-file-buffer-integration.spec.mjs) checks. Its placement descriptions and source line numbers refer to that earlier layout.

## Original priorities

| Priority | Current placement and evidence | Proposed placement and trade-off |
| --- | --- | --- |
| 1 · Find in file | The [viewer header](../public/index.html#L721-L747) has Open in Default Editor, Save and Close. In [the keyboard handler](../public/app.js#L59373-L59380), Ctrl/Cmd+F searches the file only when focus is inside the viewer. The Files filter searches names. | Add **Find in file** by Source and Preview for searchable content. Reuse the existing search bar, focus and Escape behavior. On narrow screens, move Open in Default Editor to the file menu to make space. Keep Save and Close visible. This adds a discoverable pointer and touch entry without lengthening the keyboard route. |
| 2 · Queues | The [Queues example](../images/compact/queues.png) and [queue panel](../public/index.html#L1244-L1254) put Create prompt list, Load List and Run above pending messages, even with no list loaded. | Put pending items and their edit, reorder and remove actions first. Keep a compact Prompt lists control below them. Expand it when the queue is empty or a list is in use. This may cost one expansion for template authors while work is pending. Keep the composer queue shortcut. |
| 3 · Agents | In the [Agents panel](../public/index.html#L1180-L1232), help, Agent models, the opening preference and cleanup controls precede the live rows. The same [model editor](../public/settings-workspace.mjs#L175-L185) is available in Models and resources. | Lead with status and live agents. Move help and opening preferences to panel options. Reuse the existing Agent models editor through a settings link or a disclosure after the runs. Keep active cancellation on the affected row and preserve unsaved configuration. |
| 4 · Workspace actions | The [sidebar](../public/index.html#L251-L258) gives Close all Threads a permanent row. Save has its own icon. Load is available at startup, in the workspace overview and via [the palette](../public/app.js#L54815-L54818). | Replace the standalone Save icon with a **Workspaces** menu containing Save and Load. Put Close all Threads last, separated from them, with the existing warning. Keep New thread direct. A menu would add one click to Save and bulk close. Validate that cost with people who save workspaces often. |

### Smaller changes worth checking

- **Runner setup.** The [question-mark control](../public/index.html#L625-L635) opens configuration as well as help. Label it **Configure runners** when no commands are found. Keep the existing [System settings entry](../public/settings-workspace.mjs#L41). Do not add another launcher.
- **Cost analysis.** In [Prompt/context](../public/app.js#L38139-L38150), calibration precedes the inventory and [Start probe](../public/app.js#L37708-L37722) gets primary emphasis. Lead with the estimates and calibration status. Expand calibration actions on request. Preserve the confirmation before a probe sends a model request.
- **Maintenance.** Move idle update choices from the sidebar to System. Show a sidebar indicator for available updates, progress or unresolved failures. Preserve scope selection and [access to the running job](../TECHNICAL.md#pi-and-web-ui-updates). Selecting a scope starts work immediately.
- **Narrow screens.** In the [More tray](../TECHNICAL.md#compact-desktop-preview), prioritize routine session actions before setup and publishing. Keep optional releases in Project → Release and preserve users’ existing shortcuts. Check the order with a release maintainer before changing defaults.

The original rationale for Queues and Agents was earlier visibility. Preserve the [existing model editor](../tests/browser/compact-settings-parity-usability.spec.mjs#L406-L447) when changing its entry point. No click or time savings were measured. Compare the current and proposed routes at the same width, with the same state and input method. Verify keyboard focus order, touch access, narrow windows, existing shortcuts and confirmations before adopting a move.

## How to read the assessment

The baseline is a developer who writes prompts, switches threads, checks files and reviews changes. Frequency is estimated from when a task occurs in the [first session and daily use examples](../README.md#your-first-session) and the [user guide](../TECHNICAL.md). No usage telemetry or private histories were used.

- **Frequent** means repeated during ordinary work for the people using that feature. Keep it directly accessible in context. For example, someone dictating a prompt may need Pause repeatedly, even if most users never start voice.
- **Occasional** means a deliberate branch of a task, such as changing a workspace or editing a queued message. Use an action on the relevant object or in its menu.
- **Rare** means setup, maintenance or exceptional recovery. Prefer secondary placement for setup. Show recovery, pending decisions and Stop directly when needed, regardless of expected frequency.

Across the catalog, 101 routes look frequent, 168 occasional and 118 rare for their intended users. These counts describe the range of tasks in the catalog. They cannot tell us what share of real sessions involves each task.

Compact desktop is the starting point for this assessment. Project and Activity are Inspector tabs. Settings names follow the [settings categories](../public/settings-workspace.mjs#L3-L46). Classic, phone and tablet entries use their own controls. Availability varies by companion, role, backend and layout. The [mobile guide](../TECHNICAL.md#mobile-layout) describes the layout differences. No physical device checks were made.

## Placement by workflow

Expand an area to see the decisions. Route numbers start at 1 in each matching group of [Workflows found](gui-workflows.md#workflows-found) at the reviewed revision. Each route appears once. Related routes share a row when their expected use and placement agree. The task labels identify the routes if the catalog later changes.

<details>
<summary>Thread creation and drafts · 13 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–2, 4, 10 | Start a thread or pick its folder | Frequent | New thread, draft Workspace, No project | Keep the project choice beside the first prompt. Show the destination before Send. |
| 3, 5 | Cancel or reload a folder choice | Occasional | Folder menu and draft | Keep Escape and automatic restoration here. No recovery button is needed. |
| 6–7, 11 | Resume a draft, switch while a thread starts | Frequent | Draft row and composer | Keep drafts one click away in the session list even while history is loading. |
| 8–9 | Discard a draft or back out | Occasional | Draft menu and confirmation | Keep deletion off the row face. Name the draft in the confirmation. |
| 12 | Retry a failed first send | Rare | Restored prompt | Keep retry beside the retained text so users can check the destination. |
| 13 | Start a fresh session | Occasional | More → New session or /new | Keep distinct from New thread. Starting over has different effects across backends. |

</details>

<details>
<summary>Folder picker · 9 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–2 | Find a folder or clear the filter | Frequent | Browse search and list | Keep search, clearing and results together for repeated project selection. |
| 3–4, 8 | Enter a path, create a folder or change drive | Occasional | Path field, folder actions and Parent | Keep these beside the current location, including This PC on Windows. |
| 5–6 | Pin or unpin a location | Occasional | Folder picker | Keep pins at the point of reuse. Show frequent destinations without a trip to Settings. |
| 7, 9 | Cancel a stalled load or correct a name | Rare | Picker and folder form | Keep the last valid location available during correction. |

</details>

<details>
<summary>Sidebar and saved sessions · 14 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–3, 5 | Browse and switch saved sessions | Frequent | Working, Settled and Show more | Keep active rows direct and older history expandable. Preserve each list’s scroll position. |
| 4, 13 | Retry a load or resolve a sidebar conflict | Rare | Session list and feedback | Keep recovery beside the affected list. A full app restart is disproportionate. |
| 6 | Settle and reopen a thread | Frequent | Row action and Settled | Keep the quick settle action. Let users click the title to resume. |
| 7–11 | Unsettle, pin, unpin or dismiss actions | Occasional | Row menu and Shift+F10 | Keep organization commands on the selected row. Avoid a separate permanent icon for every action. |
| 12 | Respond to a waiting thread | Occasional | Thread row and Attention | Keep immediate access while blocked. The user should not have to inspect every thread. |
| 14 | Return to the saved list position | Occasional | Sidebar scroll restoration | Keep automatic. A separate restore command would add a step. |

</details>

<details>
<summary>Titles and groups · 9 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–3, 9 | Rename, suggest or restore a title | Occasional | Row menu → Rename | Keep suggestions inside Rename, where a user can check edits before saving. |
| 4–6 | Group and organize threads | Occasional | Sidebar drag targets and group menu | Keep grouping on the affected rows and bulk actions on the group. |
| 7 | Close a group | Rare | Group menu → Close | Keep membership review next to the group and preserve confirmation. |
| 8 | Reuse the same project | Frequent | Folder shortcut → + Thread | Keep the shortcut on the source thread. Make it discoverable with keyboard focus as well as hover. |

</details>

<details>
<summary>Closing and recovery · 9 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1 | Stop a busy run | Occasional | Busy row menu or active composer Abort | Keep Abort directly accessible during a run. Preserve the deliberate hold on Abort and distinguish it from closing a terminal. |
| 2–3 | Close an idle or last thread and undo | Occasional | Thread close and temporary Undo | Keep Undo in immediate reach while available. Leave the new draft ready for typing. |
| 4–5 | Cancel a busy close or resume its history | Rare | Close warning and Settled | Keep the consequence visible at the decision and recovery with saved sessions. |
| 6 | Close every thread | Rare | Permanent sidebar button | **Move** into a workspace actions menu. Keep the active-work warning, with Cancel readily available. |
| 7–8 | Delete a saved session or cancel | Rare | Session menu and local confirmation | Keep separate from Close. Preserve access checks, thread identity and explicit choice. |
| 9 | Retry metadata after a partial close | Rare | Partial-close feedback | Keep retry scoped to the unfinished step. Never ask users to close the thread again. |

</details>

<details>
<summary>Saved workspaces · 8 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–2, 6 | Name, replace or reload a workspace | Occasional | Sidebar Save, workspace picker and palette | **Pair** Save and Load in a workspace menu during active work. Keep overwrite confirmation and palette shortcuts. |
| 3–4, 7 | Switch saved workspaces or cancel | Occasional | Start screen, workspace overview and palette | Keep Load on the start screen. Also offer it beside Save when a conversation is open. |
| 5, 8 | Recover Automatic draft or delete a named save | Rare | Load workspace picker | Keep recovery visible among saved choices and deletion local to the selected save. |

</details>

<details>
<summary>Multiple views · 9 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–2 | Resume independent browser views | Frequent | Thread link, session list and browser tabs | Keep each window’s selected thread local. Extra workspace controls would complicate switching. |
| 3 | Share pin order across browsers | Occasional | Thread row menu | Keep one Pin action on the thread, with the result visible on both devices. |
| 4–7 | Split, close, reload or resize two panes | Occasional | Thread split action and right pane header | Keep creation on the target thread, close on its pane and restoration automatic. |
| 8–9 | Resize or reset the sidebar | Occasional | Sidebar divider | Keep dragging and double-click reset on the divider. Width belongs to this layout. |

</details>

<details>
<summary>Composer · 8 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–2, 8 | Write, revise and send a prompt | Frequent | Composer, Enter, Shift+Enter and Send | Keep typing and submission direct, including for long drafts. |
| 3–4 | Recall a prompt or recover the current draft | Frequent | Composer history keys | Keep recall local to the text field. Preserve ordinary cursor movement in multiline text. |
| 5–6 | Complete a command or path | Frequent | Inline suggestions | Keep suggestions next to the insertion point with keyboard selection. |
| 7 | Submit a shell command | Occasional | Composer ! and !! prefixes | Keep explicit syntax. A prominent shell execution toggle could change ordinary message intent. |

</details>

<details>
<summary>Attachments · 8 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–2 | Attach files, remove extras and send | Frequent | Paperclip, drop target and attachment chips | Keep direct selection and removal beside the draft. Do not require More. |
| 3–6 | Edit, discard or inspect an attachment | Occasional | Attachment chip, editor and preview | Keep edit and discard decisions scoped to that attachment. |
| 7–8 | Recover a placeholder or replace an oversized file | Rare | Draft attachment and validation feedback | Keep recovery on the affected file so users can retain the rest of the prompt. |

</details>

<details>
<summary>Running prompts and queues · 12 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–3 | Steer, queue or change this run’s behavior | Frequent | Composer → During this run and submit button | Keep both the choice and resulting verb visible during a run. Keep the persistent default secondary. |
| 4–8 | Recall, edit, cancel, reorder or remove a follow-up | Occasional | Composer Queue, Activity → Queues and shortcuts | Keep pending work beside the prompt with the fuller list in Activity. Show the live queue ahead of stored templates. |
| 9–10 | Abort or release early | Occasional | Active composer and held Escape | Keep immediately reachable only while running. Never trade the hold safeguard for a lower count. |
| 11 | Compact current context | Occasional | Context controls, Session actions and More | Prefer Session actions and the context indicator when space is tight. Keep manual compaction available there. |
| 12 | Change automatic compaction | Rare | Session details | Keep with session policy, separate from the one-time action. |

</details>

<details>
<summary>Prompt lists and commands · 12 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–3 | Create, edit, load or run prompt lists | Occasional | Activity → Queues, above queued items | **Reorder** when messages are pending. Put a Prompt lists disclosure after live work. Keep Load and Run visible for a loaded list. |
| 4 | Delete or restore a saved list | Rare | Load dialog and Undo | Keep removal local and Undo immediately available. |
| 5 | Export a conversation | Occasional | Session commands and /export | Keep in session actions, away from the primary send path. |
| 6 | Choose summary defaults | Rare | Settings → Models and resources → Summary Setup | Keep model and cadence configuration separate from reading a summary. |
| 7–9 | Read, refresh or compare summaries | Occasional | Thread Summary and /summary commands | Keep reading on the source row and the less common operations in commands. |
| 10–12 | Ask a side question or transfer its answer | Occasional | BTW by the composer and actions on the response | Keep the alternate send action conditional on the feature. Leave transfer decisions on the answer. |

</details>

<details>
<summary>Transcript · 9 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1 | Find and navigate transcript matches | Frequent | Ctrl/Cmd+F or Session actions → Search transcript | Keep the shortcut and menu access. Name the search target clearly when a file is open. |
| 2–4 | Return to live output, a prompt or copied text | Frequent | Transcript, sticky heading, jump and copy controls | Keep navigation in the scrolling content, with the jump control available when away from the end. |
| 5–6 | Copy diagram source or open an image | Occasional | Diagram and image within the reply | Keep these actions on the objects that support them. |
| 7–8 | Inspect tools and reasoning | Frequent | Output disclosures and Ctrl/Cmd+O or T | Keep single-result controls inline and bulk shortcuts available. |
| 9 | Change output processing | Rare | Settings → System | Keep the server-wide option separate from expanding a single response. |

</details>

<details>
<summary>Quotes and feedback · 12 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–5 | Reply, cite, revise or revisit a quote | Frequent | Message actions, selection and composer chips | Keep capture at the source and correction beside the outgoing draft. |
| 6–10, 12 | React, explain, resume, send or clear feedback | Occasional | Reply and tool actions, feedback tray | Keep reactions on the target and queued feedback separate from the draft. |
| 11 | Save feedback as a learning | Rare | Idle feedback tray | Keep this explicit, secondary choice scoped to selected feedback. |

</details>

<details>
<summary>Forks and branches · 9 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–2 | Fork from a reply or earlier prompt | Occasional | Reply action, Session actions and /fork | Keep the direct entry at the chosen point. Retain the picker for distant history. |
| 3–5 | Edit and retry, fork only or cancel | Occasional | Original message and revision editor | Keep both outcomes visibly distinct before submission. |
| 6 | Clone the current position | Rare | Session commands and /clone | Keep the full duplication decision secondary and confirmed. |
| 7–9 | Switch branches, summarize or return | Occasional | Session actions → Tree and /tree | Keep navigation in the tree and the optional summary beside the branch decision. |

</details>

<details>
<summary>Dialogs and decisions · 6 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–2, 4 | Answer, revise or cancel a request | Occasional | Request dialog or questionnaire | Keep controls with the question. A waiting decision needs immediate access even for infrequent users. |
| 3 | Recover an unanswered request | Rare | Attention and requesting thread | Keep the pending decision visible until answered. Opening the inbox alone should have no effect. |
| 5–6 | Inspect, search or copy a proposed script | Occasional | Workflow script preview | Keep search, wrapping and copy beside the script before the user decides. |

</details>

<details>
<summary>Models and reasoning · 11 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1, 3, 7 | Choose model or effort for this thread | Frequent | Footer Model and effort controls | Keep direct in drafts and live threads. Show whether a change applies to the next prompt. |
| 2, 4 | Find models beyond a saved scope | Occasional | Full catalog, /model or empty picker | Keep the catalog fallback in the picker. No Settings trip should be required to escape an empty list. |
| 5 | Switch picker layout | Rare | Model context menu and All tools | Keep the layout preference secondary to selecting a model. |
| 6 | Reorder model shortcuts and cycle | Occasional | Picker order and Ctrl/Cmd+P | Keep occasional ordering in the picker and frequent cycling one shortcut away. |
| 8–9, 11 | Change future defaults or sampling overrides | Rare | Settings → Models and resources | Keep advanced controls here with explicit scope labels. Distinguish current-session sampling from new-thread defaults. |
| 10 | Choose Codex speed | Occasional | Models and resources → Codex speed | For frequent switching, offer a link from the active model picker when supported. Avoid another permanent footer chip. |

</details>

<details>
<summary>Resource scopes · 13 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–5 | Configure model scope, order, patterns and inheritance | Rare | Model cycling, picker edit link or /scoped-models | Keep setup in the editor with a shortcut from the model picker. Preserve discard and scope choices. |
| 6 | Recover a conflicting save | Rare | Scope editor → Refresh | Keep recovery beside the conflict so users can inspect the new state. |
| 7, 10 | Choose session tools or skills | Occasional | Resource selectors and expandable skill tags | Keep active choices by the composer and the full list in its selector. |
| 8–9 | Set model-specific or global resources | Rare | Settings → Models and resources → Tools or Skills | Keep persistent defaults inside Setup with a visible scope. |
| 11–13 | Choose or restore system instructions and decide when to reload | Rare | Append system prompt or /append-system | Keep under Models and resources. Show restart timing with the saved choice. |

</details>

<details>
<summary>Voice · 3 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1, 3 | Start, pause, resume or end voice use | Frequent | Natural Conversation, live voice chip and End | Keep listening state, pause and End immediately accessible during speech. Keep starting the microphone explicit. |
| 2 | Choose a voice | Rare | Conversation voice or Settings → Voice | Keep the picker in Voice and available during voice use. It need not occupy space in ordinary text chat. |

</details>

<details>
<summary>Files and folders · 14 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–4 | Browse, search by name and open a file | Frequent | Inspector → Project → Files or project path | Keep tree, keyboard navigation and name filter together. Label the filter distinctly from searching inside a file. |
| 5–9 | Refresh, create or correct a path | Occasional | Files header, folder menu and name field | Keep New file and Refresh in Files. Keep subfolder creation and validation tied to the parent. |
| 10–12 | Move, rename or undo | Occasional | Entry menu, drag target and Undo | Keep both drag and menu paths. Show Undo after a move, while the change is still in view. |
| 13–14 | Cancel or confirm deletion | Rare | File or folder menu | Keep secondary and confirmed. Show the exact target before committing the change. |

</details>

<details>
<summary>File viewer · 16 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–3, 7, 16 | Edit, preview, switch away and save | Frequent | File title bar, Source and Preview, adjacent composer | Keep Save and mode controls in the viewer. Preserve unsent text and per-thread buffers automatically. |
| 4–5 | Inspect an image or launch another editor | Occasional | Image viewer, file menu and Open in Default Editor | Prioritize Find over the external launcher for searchable files. Keep the launcher easy to reach for unsupported formats. |
| 6, 8 | Protect a dirty file or return from Settings | Occasional | Replacement dialog and Inspector | Keep the decline action in the dialog and restore selection and scroll on return. |
| 9–11 | Find, step through or edit a match | Frequent | Focused viewer → Ctrl/Cmd+F | **Add** Find beside the viewer modes for pointer and touch users. Keep the shortcut, first-match selection and Escape. |
| 12 | Comment on a passage | Occasional | Selection in Source or Preview | Keep comment actions tied to intentional selection. Search navigation must leave the match visible. |
| 13–15 | Reach More or resize while viewing a file | Occasional | Composer More and viewer divider | Keep responsive stacking and the divider local. Do not force users to close a file to reach Send or More. |

</details>

<details>
<summary>Document viewer · 9 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–2, 7 | Navigate pages, scroll, zoom and fit | Frequent | Document card, thumbnails and page toolbar | Keep reading controls in the document viewer for repeated page changes. |
| 3–6, 8 | Search structure, cite, revisit or download | Occasional | Project → Documents, structure view and selected page | Keep structural search and page reference actions in the document. Preserve page and zoom on return. |
| 9 | Recover a stale document | Rare | Document card and viewer | Prefer a contextual Reopen action on the stale state if returning to the card proves cumbersome. |

</details>

<details>
<summary>Git changes · 12 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1 | Inspect earlier commits | Occasional | Repository → History | Keep history in the repository, secondary to current edits. |
| 2–5 | Review, refresh and stage individual files | Frequent | Changes list, file header and footer Changes | Keep file actions beside the relevant diff, including when the list collapses on narrow screens. |
| 6–7 | Unstage a path or change the whole staged set | Occasional | Entry menu and repository actions | Keep single-path and whole-repository scopes distinct. |
| 8–9 | Resolve a conflict or ignore a path | Rare | Affected entry and Git menu | Surface resolution on conflicted paths. Keep ignore in the path menu. |
| 10–12 | Discard changes or delete untracked files | Rare | Path actions and confirmation | Keep destructive choices away from routine staging. Retain clear cancel and target details. |

</details>

<details>
<summary>Git integration and recovery · 15 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–2 | Fetch, inspect incoming work and pull | Frequent | Changes header and incoming diff | Keep Fetch and Pull with repository status. Preserve an explicit choice before integration. |
| 3–5 | Diagnose a pull, integrate or isolate divergence | Rare | Pull error, Review changes and worktree choices | Keep these options in the divergence flow with repository context. |
| 6–8 | Continue, skip or abort integration | Rare | Active Git operation | Show recovery actions directly while blocked. Keep Skip and Abort distinct and confirmed. |
| 9–11 | Stash, inspect, apply or pop | Occasional | Git tools → Stash | Keep operations with their patch. Make the difference between Apply and Pop visible before acting. |
| 12–15 | Drop, undo, amend or recover history | Rare | Stash entry or Undo & recovery | Keep these explicit and away from routine commit actions. |

</details>

<details>
<summary>Branches and repository tools · 10 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–2 | Enter a worktree or track a branch | Frequent | Branch picker from the workspace or project | Keep the picker near the current branch for developers who switch often. |
| 3–4 | Create a worktree or cancel | Occasional | Branch picker and start-screen Branch worktree card | **De-emphasize** the start card when no repository is selected. Keep it direct with a repository and in the picker. |
| 5–7 | Switch in place, remove or prune worktrees | Rare | Advanced branch actions and worktree management | Keep maintenance separate from opening a checkout. Preserve eligibility checks and confirmation. |
| 8–10 | Update submodules, tag or check signing | Rare | Repository Git tools | Keep under the selected repository. These tasks do not need global toolbar buttons. |

</details>

<details>
<summary>Guided Git and releases · 18 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–3, 5, 7, 9 | Review, stage, compose and push | Frequent | Commit and Push, Project actions and Guided Git steps | Keep a clear project entry and the current step direct. Preserve staged review, message choice and push confirmation. |
| 4, 6, 12 | Correct a rejected review, regenerate or restart | Occasional | Guided Git review and message steps | Keep recovery beside the rejected or generated content. Preserve manual editing. |
| 8, 10–11 | Prepare a PR worktree or create a PR | Occasional | Guided Git worktree step and post-push review | Offer the next action when the branch is eligible, with a separate submission decision. |
| 13–14 | Initialize or publish a repository | Rare | Guided Git in an uninitialized or unpublished folder | Keep actions conditional on repository state with visibility and destination checks. |
| 15 | Configure generation models | Rare | Settings → Models and resources → Guided Git Setup | Keep provider defaults and fallback costs outside routine commits. |
| 16 | Launch a package release | Rare | Publish menu and Compact Project → Release | Prefer Release over early space in the composer tray. Retain an opt-in shortcut for maintainers and separate npm and AUR choices. |
| 17–18 | Inspect or abort an active release | Occasional | Active release widget | Keep log and Abort on the running release even if launch moves deeper. |

</details>

<details>
<summary>App runners · 18 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–2, 11 | Start, follow or repeat a command | Frequent | Project → Runners and run output | Keep detected commands and rerun beside the output. Preserve access from Overview. |
| 3–5, 9, 18 | Send input, EOF or another command | Occasional | Active process input and shell composer | Keep the process target visible. Keep EOF distinct from sending a line. |
| 6 | Correct rejected input | Rare | Input error and retained text | Keep retry beside the text and process identity. |
| 7–8 | Transfer or copy logs | Frequent | Runner output actions | Keep context length next to transfer so users can limit what they share. |
| 10, 12 | Stop a run or clear completed output | Occasional | Runner widget | Keep Stop visible while active and Clear available after completion. |
| 13–17 | Manage discovery paths and custom scripts | Rare | Runner info and Settings → System → Runner configuration | **Relabel** the existing project-side setup entry as Configure runners. Keep deep edits and deletion inside the dialog. |

</details>

<details>
<summary>Agents and conversations · 14 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–5 | Find a child run, inspect or copy output and return | Frequent | Activity → Agents, output viewer and terminal tab | Put live runs before presets and keep their output one selection away. Closing a view must stay distinct from stopping work. |
| 6–7 | Cancel an agent or keep it running | Occasional | Selected run and cancellation dialog | Keep Stop attached to the target, with the reason and confirmation in the dialog. |
| 8, 10 | Detach stale state or configure automatic clearing | Rare | Stale run and Agents controls | Keep Detach conditional on stale state. Group Auto-Clear with list options. |
| 9 | Clear finished runs | Occasional | Agents list | Keep cleanup secondary to live status and specific to finished runs. |
| 11–13 | Read agent exchanges | Frequent | Composer conversation tags and Activity → Conversations | Keep thread-specific shortcuts when messages exist and the full history in Activity. |
| 14 | Choose defaults for agent roles | Rare | Agent models disclosure above runs and Settings → Models and resources | **Demote** the editor below live runs or link to its existing settings entry. Keep setup reachable without obscuring progress or unsaved configuration. |

</details>

<details>
<summary>Activity and workflows · 14 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–3 | Filter events, change detail or jump to a branch | Occasional | Activity → Events and event menu | Keep the filter visible and branch navigation on the source event. |
| 4–5, 14 | Read progress, inspect phases and follow subprocess output | Frequent | Todo summary, workflow inspector and subprocess rows | Keep current progress immediately visible. Expand detail only when requested. |
| 6, 9 | Pause, resume or abort a workflow | Occasional | Active workflow inspector | Keep these controls within reach during execution and preserve Abort confirmation. |
| 7–8 | Replay or retry a failed call | Rare | Eligible run or failed agent | Show recovery on the eligible item with its scope. Keep whole-run Replay distinct from single-call Retry. |
| 10 | Save a reusable workflow | Rare | Selected workflow and scope chooser | Keep storage scope at Save, outside progress monitoring. |
| 11–13 | Restore the inspector, set Workflow Mode or inspect classification | Occasional | Inspector, composer mode control and category tag | Keep mode visible when active and an explanation on demand. Avoid showing classification detail on every message. |

</details>

<details>
<summary>Usage and costs · 7 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–2 | Check remaining allowance and pace | Frequent | Overview → Provider limits and Activity usage sections | Keep the selected provider’s summary in Overview, details and refresh with each provider. |
| 3–4 | Compare spend by date, model or session | Occasional | Usage dashboard and range controls | Keep the range with the reports. Leave the full breakdown off the conversation footer. |
| 5–6 | Inspect prompt inventory and command breakdowns | Occasional | Dashboard → Prompt/context or Command outputs | Put the selected report’s data first and retain expandable details. |
| 7 | Calibrate estimates or run a probe | Rare | Top of Prompt/context with primary Start probe | **Demote** commands into an expandable Calibration section. Keep estimate status visible and retain the request confirmation. |

</details>

<details>
<summary>Navigation and search · 8 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–3 | Find tools, pin repeats or open a full panel | Frequent | All tools, Ctrl/Cmd+K and Overview | Keep both direct entries. Use existing pins for specialized frequent actions before adding shared buttons. |
| 4 | Open a pending decision | Occasional | Attention in the rail | Keep the urgent count visible until resolved and open the originating thread directly. |
| 5–7 | Find settings, revisit a page or inspect a hint | Occasional | Settings search, browser history and focused control | Keep search available across categories. Focus a setting without silently applying changes. |
| 8 | Launch a local editor | Occasional | Overview → Open in | Keep workspace-level launch local and remember the last successful editor. Hide remote-ineligible actions. |

</details>

<details>
<summary>Desktop layout · 13 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–3, 13 | Choose or change layout and session navigation | Rare | First desktop choice, Compact Appearance or Classic Interface | Keep persistent choices in layout preferences. For repeat dismissals consider a deliberate Keep current choice. |
| 4–5, 8 | Resize or restore panels and close a narrow overlay | Occasional | Panel dividers and overlay dismissal | Keep pointer and keyboard resizing on the boundary. Make automatic collapse reversible without settings. |
| 6–7 | Rearrange the Classic Control Deck | Rare | Section headers and keyboard commands | Keep occasional customization on the header and avoid permanent move buttons. |
| 9–11 | Hide or restore controls | Rare | Context menu, Show all and Appearance → Control visibility | Keep local hide and shared recovery available even if the original control is hidden. |
| 12 | Reach secondary actions at narrow widths | Frequent | Compact More → horizontal tray | **Reorder** the default tray around session work before occasional setup and release actions. Preserve custom order and keep Send clear. |

</details>

<details>
<summary>Appearance · 7 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–2 | Select a theme or follow the system | Occasional | Appearance → Theme and Theme mode | Keep these paired. Auto avoids repeated switching. |
| 3–6 | Choose a background, customize, validate and save a theme | Rare | Appearance and Customize | Keep advanced JSON and save destination inside the editor. Preserve local preview and reset. |
| 7 | Choose footer items | Rare | Appearance → Git-footer Visibility | Keep customization secondary. The footer should show the configured information. |

</details>

<details>
<summary>Optional features and accounts · 13 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–4, 6 | Revisit migration, inspect, install or configure a companion | Rare | Settings → Features and companion cards | Keep setup and install review together. Do not displace everyday controls with installation commands. |
| 5, 13 | Recover a partial install or inspect a conflict | Rare | Installation result and affected package | Keep recovery visible until resolved, with retry limited to the failed items. |
| 7–8 | Sign in or cancel logout | Rare | Settings → Accounts | Keep account operations separate from choosing a model. Retain explicit logout confirmation. |
| 9–10 | Enable a remote companion or connect a device | Occasional | Connection → Features or Open QR-Code | Keep the setup link at the missing dependency. Display the code only on request. |
| 11–12 | Inspect workflow permissions and protected paths | Rare | Settings → System | Keep policy editors together and surface a relevant setup link on a blocked action. |

</details>

<details>
<summary>Updates, diagnostics and recovery · 13 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1–3 | Read release notes, inspect scopes or start an update | Rare | System versions and sidebar Updates | **Demote** idle maintenance to System. Reserve sidebar emphasis for a relevant update, running task or unresolved result. |
| 4 | Inspect or dismiss update progress | Occasional | Update progress and Details | Keep status and recovery reachable from the running job even if idle updates move. |
| 5 | Restart or stop the server | Rare | System → Server actions | Keep selection, Run and confirmation distinct from stopping a single run. |
| 6–7, 12–13 | Draft, correct, copy or submit an issue | Rare | Settings → Help → Report an issue | Keep review, copy and submission status inside Help. Offer a link from relevant errors without automatic submission. |
| 8–10 | Recover from a broken layout or disconnection | Rare | Startup failure and disconnected screens | Keep report copy, Classic fallback and reconnect directly available when the main shell cannot be reached. |
| 11 | Enable and follow completion notifications | Occasional | Appearance → Notifications and system notice | Keep the permission choice secondary and the return to the originating thread direct. |

</details>

<details>
<summary>Phone and tablet · 12 routes</summary>

| Routes | Task | Expected use | Current access | Placement decision |
| --- | --- | --- | --- | --- |
| 1, 4 | Change thread or read a subagent | Frequent | Current terminal, Sessions and Chat | Keep switching in the top-level session control and return directly to the selected content. |
| 2–3 | Pin or operate on filtered sessions | Occasional | Long press or row menu and v2 Sessions search | Keep visible menu access alongside long press. Make the filtered scope clear before a group action. |
| 5–6, 12 | Use secondary session actions, Git details or rotate a tablet | Occasional | More, legacy Git Details and tablet Chat | Keep secondary controls in the sheet and a clear one-step return to work. |
| 7 | Reorder the mobile deck | Rare | Edit → drag → Done | Keep Edit explicit to avoid rearranging sections during ordinary scrolling. |
| 8–9, 11 | Read progress, attach context or open a tablet file | Frequent | Todo summary, Add Context and tablet Project | Keep each action near its content and avoid extra nested sheets for repeated use. |
| 10 | Retry a failed mobile send | Rare | Failed message → Retry | Keep retry beside the failed message, with enough status to avoid duplicate sends. |

</details>

## Potential workflows

These 14 combinations still need confirmation. The locations below are proposals for testing. The numbers refer to [Potential workflows](gui-workflows.md#potential-workflows) in catalog order.

| Routes | Scenario | Expected use | Where to look first |
| --- | --- | --- | --- |
| 1–2 | Restart or reload a split workspace | Occasional | Restore the relevant panes automatically. Put any unresolved choice in the workspace picker beside the saved state. |
| 3–4 | Draft storage warning or interrupted attachment edit | Rare | Keep recovery beside the affected draft or attachment, with a clear indication of what survived. |
| 5–6 | Recall an attachment or citation | Occasional | Retain the link to the source on the chip in Queue or the recalled draft. |
| 7 | Search collapsed tool output | Frequent for log review | Reveal the matching block from transcript search and preserve the way back. |
| 8 | Reconnect while sending feedback | Rare | Show uncertain delivery in the original feedback tray before offering a retry. |
| 9 | Resume a paused spoken reply | Frequent during voice use | Keep pause and resume on the same active voice control. |
| 10 | Reopen a document after a restart | Occasional | Restore page and zoom on the document card or viewer. |
| 11 | Revisit a cancelled runner edit | Rare | Reopen the same project’s runner configuration and distinguish saved values from discarded edits. |
| 12–13 | Recover a push or issue submission | Rare | Put status on the original Guided Git step or issue review. Check the remote outcome before offering resubmission. |
| 14 | Rotate a tablet while editing | Occasional | Restore focus and selection in the file viewer without a trip through Settings. |

## What would change these recommendations

Check the assumptions with users who manage many workspaces, run prompt lists daily, frequently release packages or rely on touch. Ask them to find text inside a file, correct the next queued message, locate a running agent and restore a workspace. Record the first place they look, the inputs to completion and any wrong turns. If a specialist repeats an action often, prefer an existing pin or a contextual shortcut before giving it permanent space for everyone.
